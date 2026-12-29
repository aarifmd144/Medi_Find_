import { query, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { checkDrugInteractions } from '../services/drugInteractionService.js';
import { consumeFefoStock } from '../services/fefoService.js';
import { searchAgentMultiMedicine } from '../services/searchAgentTool.js';
import { getRoadDistancesForPharmacies } from '../services/osrmService.js';
import { findSubstitutesForMedicine } from '../services/substituteService.js';
import { sendDeliveryOtpEmail } from '../services/emailService.js';
import { sendDeliveryOtpSms } from '../services/smsService.js';
import { broadcastStockUpdate } from '../services/wsHub.js';
import { haversineDistanceMeters } from '../utils/geoExif.js';

/**
 * Search pharmacies & available medicine stock.
 * CRITICAL: Only pharmacies with status = 'verified' may ever appear.
 * Pending, rejected, or suspended pharmacies are strictly excluded.
 */
export async function searchPharmacies(req, res, next) {
  try {
    const q = (req.query.q || '').trim();
    const city = (req.query.city || '').trim();

    const params = [];
    const conditions = [`p.status = 'verified'`];

    if (q) {
      params.push(`%${q}%`);
      conditions.push(
        `(p.name ILIKE $${params.length} OR m.name ILIKE $${params.length} OR m.generic_name ILIKE $${params.length})`
      );
    }

    if (city) {
      params.push(`%${city}%`);
      conditions.push(`p.city ILIKE $${params.length}`);
    }

    const { rows } = await query(
      `SELECT p.id AS pharmacy_id,
              p.name AS pharmacy_name,
              p.address,
              p.city,
              p.latitude,
              p.longitude,
              p.is_open,
              p.status,
              m.id AS medicine_id,
              m.name AS medicine_name,
              m.generic_name,
              m.strength,
              ps.quantity,
              ps.unit_price
       FROM pharmacies p
       LEFT JOIN pharmacy_stock ps
         ON ps.pharmacy_id = p.id
        AND ps.quantity > 0
        AND ps.status = 'active'
        AND ps.expiry_date > CURRENT_DATE
       LEFT JOIN medicines m ON m.id = ps.medicine_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY p.name ASC, m.name ASC
       LIMIT 100`,
      params
    );

    return res.json({ results: rows });
  } catch (err) {
    return next(err);
  }
}

/**
 * Find nearby verified pharmacies sorted by distance from the patient's coordinates.
 * Optional query `q` filters by pharmacy name, address, or city.
 */
export async function getNearbyPharmacies(req, res, next) {
  try {
    const q = (req.query.q || '').trim();
    const lat = Number.parseFloat(req.query.latitude);
    const lng = Number.parseFloat(req.query.longitude);
    const hasCoords = Number.isFinite(lat) && Number.isFinite(lng);

    const params = [];
    const conditions = [`p.status = 'verified'`];

    if (q) {
      params.push(`%${q}%`);
      conditions.push(
        `(p.name ILIKE $${params.length} OR p.address ILIKE $${params.length} OR p.city ILIKE $${params.length})`
      );
    }

    const { rows } = await query(
      `SELECT p.id AS pharmacy_id,
              p.name AS pharmacy_name,
              p.address,
              p.city,
              p.latitude,
              p.longitude,
              p.is_open,
              p.status,
              COUNT(DISTINCT ps.medicine_id)::int AS available_medicines_count
       FROM pharmacies p
       LEFT JOIN pharmacy_stock ps
         ON ps.pharmacy_id = p.id
        AND ps.quantity > 0
        AND ps.status = 'active'
        AND ps.expiry_date > CURRENT_DATE
       WHERE ${conditions.join(' AND ')}
       GROUP BY p.id
       ORDER BY p.name ASC
       LIMIT 100`,
      params
    );

    const pharmacies = rows.map((row) => {
      const pLat = row.latitude !== null ? Number(row.latitude) : null;
      const pLng = row.longitude !== null ? Number(row.longitude) : null;
      const straightLineKm =
        hasCoords && Number.isFinite(pLat) && Number.isFinite(pLng)
          ? Math.round((haversineDistanceMeters(lat, lng, pLat, pLng) / 1000) * 100) / 100
          : null;
      const fallbackEta =
        straightLineKm === null
          ? null
          : straightLineKm < 0.05
            ? 0
            : Math.max(1, Math.round((straightLineKm / 25) * 60));
      return {
        pharmacyId: row.pharmacy_id,
        pharmacyName: row.pharmacy_name,
        address: row.address,
        city: row.city,
        latitude: pLat,
        longitude: pLng,
        isOpen: Boolean(row.is_open),
        verified: row.status === 'verified',
        availableMedicinesCount: row.available_medicines_count || 0,
        straightLineKm,
        roadDistanceKm: straightLineKm,
        distanceKm: straightLineKm,
        etaMinutes: fallbackEta,
        travelTimeMinutes: fallbackEta,
        approximateDistance: true,
      };
    });

    if (hasCoords) {
      const roadMap = await getRoadDistancesForPharmacies({
        originLat: lat,
        originLng: lng,
        pharmacies,
      });

      for (const ph of pharmacies) {
        const roadInfo = roadMap.get(ph.pharmacyId);
        if (roadInfo) {
          ph.roadDistanceKm = roadInfo.roadDistanceKm;
          ph.distanceKm = roadInfo.roadDistanceKm;
          ph.etaMinutes = roadInfo.travelTimeMinutes;
          ph.travelTimeMinutes = roadInfo.travelTimeMinutes;
          ph.approximateDistance = Boolean(roadInfo.approximateDistance);
          ph.distanceNote = roadInfo.distanceNote;
        }
      }

      pharmacies.sort((a, b) => {
        if (a.distanceKm === null && b.distanceKm === null) return 0;
        if (a.distanceKm === null) return 1;
        if (b.distanceKm === null) return -1;
        return a.distanceKm - b.distanceKm;
      });
    }

    return res.json({ pharmacies });
  } catch (err) {
    return next(err);
  }
}

/**
 * Create a medicine reservation for a customer.
 * CRITICAL: Refuses reservations if the target pharmacy is not 'verified'.
 */
export async function createReservation(req, res, next) {
  try {
    const {
      pharmacyId,
      medicineId,
      quantity,
      items: rawItems = null,
      prescriptionId = null,
      deliveryRequested = false,
      deliveryAddress = null,
      deliveryPreferredTime = null,
      deliveryPhone = null,
      deliveryLat = null,
      deliveryLng = null,
      paymentMethod = 'pay_at_store',
      paymentId = null,
    } = req.body;

    const normalizedItems = Array.isArray(rawItems) && rawItems.length > 0
      ? rawItems.map((item) => ({
          medicineId: Number(item?.medicineId),
          quantity: Number(item?.quantity),
        }))
      : [{ medicineId: Number(medicineId), quantity: Number(quantity) }];

    if (
      !pharmacyId ||
      normalizedItems.length === 0 ||
      normalizedItems.some((it) => !it.medicineId || !Number.isInteger(it.quantity) || it.quantity <= 0)
    ) {
      return res.status(400).json({ error: 'Valid pharmacyId, medicineId, and positive quantity are required' });
    }

    if (deliveryRequested && !String(deliveryAddress || '').trim()) {
      return res.status(400).json({ error: 'Delivery address is required when requesting home delivery' });
    }

    const reservation = await withTransaction(async (client) => {
      const phRes = await client.query(
        `SELECT id, owner_id, name, status FROM pharmacies WHERE id = $1`,
        [pharmacyId]
      );

      if (phRes.rows.length === 0) {
        return { errorStatus: 404, error: 'Pharmacy not found' };
      }

      const pharmacy = phRes.rows[0];
      if (pharmacy.status !== 'verified') {
        return {
          errorStatus: 403,
          error: 'Reservations are only allowed at verified pharmacies',
        };
      }

      let verifiedRxId = null;
      let rxExpired = false;
      let rxForbidden = false;
      if (prescriptionId) {
        const rxRes = await client.query(
          `SELECT id, customer_id, expires_at FROM prescriptions WHERE id = $1`,
          [prescriptionId]
        );
        if (rxRes.rows.length === 0 || rxRes.rows[0].customer_id !== req.user.id) {
          rxForbidden = true;
        } else if (new Date(rxRes.rows[0].expires_at).getTime() <= Date.now()) {
          rxExpired = true;
        } else {
          verifiedRxId = rxRes.rows[0].id;
        }
      }

      const orderGroupId = `ORD-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const pickupCode = `MF-${Math.floor(100000 + Math.random() * 900000)}`;
      const allowedPayments = new Set(['pay_at_store', 'cod', 'upi', 'card', 'net_banking']);
      const normalizedPayment = allowedPayments.has(String(paymentMethod || '').toLowerCase())
        ? String(paymentMethod).toLowerCase()
        : deliveryRequested
          ? 'cod'
          : 'pay_at_store';
      const paymentStatus = ['upi', 'card', 'net_banking'].includes(normalizedPayment)
        ? 'paid'
        : 'pending';
      const resolvedPaymentId =
        paymentStatus === 'paid' && paymentId ? String(paymentId).trim().slice(0, 100) : null;
      const parsedLat = Number.isFinite(Number(deliveryLat)) ? Number(deliveryLat) : null;
      const parsedLng = Number.isFinite(Number(deliveryLng)) ? Number(deliveryLng) : null;
      const deliveryOtp = deliveryRequested ? String(Math.floor(100000 + Math.random() * 900000)) : null;

      const createdRows = [];
      const itemSummaries = [];
      const stockBroadcasts = [];

      for (const item of normalizedItems) {
        const medRes = await client.query(
          `SELECT id, name, requires_prescription FROM medicines WHERE id = $1`,
          [item.medicineId]
        );
        if (medRes.rows.length === 0) {
          return { errorStatus: 404, error: 'Medicine not found' };
        }
        const med = medRes.rows[0];
        const requiresRx = Boolean(med.requires_prescription);

        let resolvedPrescriptionId = null;
        if (requiresRx) {
          if (!prescriptionId) {
            return {
              errorStatus: 400,
              error: 'This medicine is Rx-only and requires a scanned prescription linked to the reservation',
            };
          }
          if (rxForbidden) {
            return { errorStatus: 403, error: 'Invalid or unauthorized prescription' };
          }
          if (rxExpired) {
            return { errorStatus: 400, error: 'Linked prescription has expired' };
          }
          resolvedPrescriptionId = verifiedRxId;
        } else if (verifiedRxId) {
          resolvedPrescriptionId = verifiedRxId;
        }

        const fefoResult = await consumeFefoStock(client, {
          pharmacyId,
          medicineId: item.medicineId,
          quantity: item.quantity,
        });

        if (!fefoResult.ok) {
          return { errorStatus: 400, error: `Insufficient non-expired stock for ${med.name} at this pharmacy` };
        }

        const primaryBatch = fefoResult.consumedBatches[0];
        const batchSummary = fefoResult.consumedBatches.map((b) => b.batchNo).join(', ');

        const { rows } = await client.query(
          `INSERT INTO reservations (
             customer_id, pharmacy_id, medicine_id, quantity, status,
             pickup_code, order_group_id, expires_at, prescription_id, requires_prescription_at_pickup,
             pharmacy_stock_id, batch_no,
             delivery_requested, delivery_address, delivery_preferred_time, delivery_status,
             payment_method, payment_status, payment_id, delivery_phone, delivery_lat, delivery_lng,
             delivery_otp
           )
           VALUES (
             $1, $2, $3, $4, 'reserved', $5, $6,
             (NOW() AT TIME ZONE 'UTC' + INTERVAL '24 hours') AT TIME ZONE 'UTC',
             $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21
           )
           RETURNING *`,
          [
            req.user.id,
            pharmacyId,
            item.medicineId,
            item.quantity,
            pickupCode,
            orderGroupId,
            resolvedPrescriptionId,
            requiresRx,
            primaryBatch?.stockId || null,
            batchSummary,
            Boolean(deliveryRequested),
            deliveryRequested ? String(deliveryAddress).trim() : null,
            deliveryRequested && deliveryPreferredTime ? String(deliveryPreferredTime).trim() : null,
            deliveryRequested ? 'requested' : 'none',
            normalizedPayment,
            paymentStatus,
            resolvedPaymentId,
            deliveryPhone ? String(deliveryPhone).trim() : null,
            parsedLat,
            parsedLng,
            deliveryOtp,
          ]
        );

        createdRows.push(rows[0]);
        itemSummaries.push(`${item.quantity}x ${med.name}`);
        stockBroadcasts.push({
          pharmacyId: Number(pharmacyId),
          medicineId: Number(item.medicineId),
          delta: -item.quantity,
        });
      }

      const summaryText = itemSummaries.join(', ');
      await client.query(
        `INSERT INTO notifications (user_id, title, message, type)
         VALUES ($1, $2, $3, 'success'), ($4, $5, $6, 'info')`,
        [
          req.user.id,
          deliveryRequested ? `Order ${pickupCode} placed` : `Reservation ${pickupCode} reserved`,
          deliveryRequested
            ? `Ordered ${summaryText} from ${pharmacy.name} for home delivery. Your Delivery OTP is ${deliveryOtp}.`
            : `Reserved ${summaryText} at ${pharmacy.name}.`,
          pharmacy.owner_id,
          deliveryRequested ? `New delivery order ${pickupCode}` : `New reservation ${pickupCode}`,
          `Customer ${deliveryRequested ? 'ordered' : 'reserved'} ${summaryText}${deliveryRequested ? ' (Home delivery requested)' : ''}.`,
        ]
      );

      const userRow = await client.query(`SELECT email, full_name FROM users WHERE id = $1`, [req.user.id]);

      return {
        reservation: createdRows[0],
        reservations: createdRows,
        stockBroadcasts,
        pharmacyName: pharmacy.name,
        customerEmail: userRow.rows[0]?.email || req.user.email || null,
        customerName: userRow.rows[0]?.full_name || req.user.full_name || 'Customer',
      };
    });

    if (reservation.error) {
      return res.status(reservation.errorStatus).json({ error: reservation.error });
    }

    let smsResult = null;
    let emailResult = null;
    if (reservation.reservation?.delivery_requested && reservation.reservation?.delivery_otp) {
      emailResult = await sendDeliveryOtpEmail({
        email: reservation.customerEmail,
        customerName: reservation.customerName,
        pickupCode: reservation.reservation.pickup_code,
        otp: reservation.reservation.delivery_otp,
        pharmacyName: reservation.pharmacyName,
      });
      smsResult = await sendDeliveryOtpSms({
        phone: reservation.reservation.delivery_phone || req.user.phone,
        pickupCode: reservation.reservation.pickup_code,
        otp: reservation.reservation.delivery_otp,
        pharmacyName: reservation.pharmacyName,
      });
    }

    for (const sb of reservation.stockBroadcasts || []) {
      broadcastStockUpdate({
        ...sb,
        source: 'reservation',
      });
    }

    return res.status(201).json({
      reservation: reservation.reservation,
      reservations: reservation.reservations,
      sms: smsResult,
      email: emailResult,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * Multi-medicine search with local Levenshtein fuzzy matching, single-stop
 * ranking, and up-to-3 pharmacy split combination.
 */
export async function multiMedicineSearch(req, res, next) {
  try {
    const { items, latitude = null, longitude = null, sort = 'nearest' } = req.body || {};

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'items must be a non-empty array of { name, quantity }' });
    }

    const validSorts = new Set(['nearest', 'cheapest', 'fewest_stops']);
    const resolvedSort = validSorts.has(sort) ? sort : 'nearest';

    const result = await searchAgentMultiMedicine({
      items,
      latitude,
      longitude,
      sort: resolvedSort,
      osrmFetchFn: req.app.get('osrmFetch') || globalThis.fetch,
    });

    return res.json(result);
  } catch (err) {
    return next(err);
  }
}

export async function getMedicineSubstitutes(req, res, next) {
  try {
    const medicine = (req.query.medicine || '').trim();
    const quantity = Math.max(1, Number.parseInt(req.query.quantity, 10) || 1);
    const latitude = req.query.latitude !== undefined ? Number(req.query.latitude) : null;
    const longitude = req.query.longitude !== undefined ? Number(req.query.longitude) : null;

    if (!medicine) {
      return res.status(400).json({ error: 'medicine query parameter is required' });
    }

    const result = await findSubstitutesForMedicine({
      requestedName: medicine,
      requestedQuantity: quantity,
      originLat: Number.isFinite(latitude) ? latitude : null,
      originLng: Number.isFinite(longitude) ? longitude : null,
    });

    return res.json(result);
  } catch (err) {
    return next(err);
  }
}

export async function checkInteractionsEndpoint(req, res, next) {
  try {
    const medicines = Array.isArray(req.body?.medicines) ? req.body.medicines : [];
    const interactions = await checkDrugInteractions(medicines);
    return res.json({ interactions });
  } catch (err) {
    return next(err);
  }
}

const CONSULTANT_DISCLAIMER =
  'MediFind AI supports decisions only and never replaces a licensed pharmacist or doctor.';

const PEDIATRIC_RE =
  /\b(child|children|kid|kids|baby|babies|infant|infants|toddler|pediatric|paediatric|year\s*old|months?\s*old)\b|குழந்தை/i;
const EMERGENCY_RE =
  /\b(chest\s*pain|breathing\s*difficulty|shortness\s*of\s*breath|unconscious|seizure|overdose|severe\s*bleeding|anaphylaxis|heart\s*attack|stroke|emergency)\b/i;

const SYMPTOM_HINTS = [
  {
    pattern: /\b(fever|kaichal|kaychal|temperature|head\s*ache|thala\s*vali|thalai\s*vali)\b|காய்ச்சல்|தலைவலி/i,
    medicine: 'Paracetamol',
    advice:
      'For mild fever or headache, Paracetamol is commonly used. Stay hydrated and rest — please consult a doctor to verify before taking it, especially if it lasts more than 2 days.',
  },
  {
    pattern: /\b(cold|sali|runny\s*nose|sneezing|allergy|itch|rashes)\b|சளி|அலர்ஜி/i,
    medicine: 'Cetirizine',
    advice:
      'For cold, sneezing, or mild allergies, antihistamines like Cetirizine are commonly used (may cause mild drowsiness). Please verify with a doctor or pharmacist before taking it.',
  },
  {
    pattern: /\b(acidity|gas|heartburn|gastric|stomach\s*(burn|pain|ache)|vayiru\s*vali|vayar\s*vali|ulcer)\b|நெஞ்செரிச்சல்|வயிறு/i,
    medicine: 'Omeprazole',
    advice:
      'For acidity, gas, or mild stomach discomfort, acid-reducers like Omeprazole or antacids are commonly used before meals. Please verify with a doctor if pain persists.',
  },
  {
    pattern: /\b(cough|irumal|throat)\b|இருமல்/i,
    medicine: 'Azithromycin',
    advice:
      'For persistent cough or throat symptoms, warm fluids help soothe irritation. Antibiotics require a doctor’s prescription — please consult a doctor.',
  },
  {
    pattern: /\b(energy|weak|weakness|tired|tiredness|fatigue|dehydrat\w*|dizz\w*|giddiness|low\s*bp|loose\s*motion|diarrh\w*|vomit\w*|sorvu|sathu\s*illa|body\s*energy)\b|எனர்ஜி|சோர்வு|வயிற்றுப்போக்கு|வாந்தி|மயக்கம்/i,
    medicine: 'ORS',
    advice:
      'If you feel low on energy, weak, or dehydrated, drink lemon water (elumichampazham thanni with a pinch of salt/sugar), tender coconut water, or ORS (Oral Rehydration Salts) to restore fluids and electrolytes. Please consult a doctor to verify if weakness or dizziness persists.',
  },
  {
    pattern: /\b(pain|ache|vali|kai\s*vali|kaal\s*vali|udambu\s*vali|body\s*pain|body\s*ache|swelling|muscle|joint|arthritis)\b|வலி/i,
    medicine: 'Ibuprofen',
    advice:
      'For mild body, hand/leg, or joint pain, pain relievers like Ibuprofen or Paracetamol are commonly used after food. Please consult a doctor to verify before taking it.',
  },
];

const GREETING_RE = /^(hi+|hello+|hey+|hlo+|vanakkam|namaste|good\s*(morning|afternoon|evening)|வணக்கம்)[\s!.,?]*$/i;
const HELP_RE = /^(help|help\s*me|need\s*help|i\s*need\s*help|can\s*you\s*help(\s*me)?|enaku\s*help(\s*venum)?|help\s*venum|udavi|உதவி)[\s!.,?]*$/i;

const CATEGORY_SYNONYMS = {
  cardiovascular: ['bp', 'blood pressure', 'hypertension', 'heart', 'cholesterol', 'cardiac', 'ரத்த அழுத்தம்', 'இரத்த அழுத்தம்', 'பிபி', 'இதயம்', 'கொலஸ்ட்ரால்'],
  antidiabetic: ['diabetes', 'diabetic', 'sugar', 'blood sugar', 'glucose', 'insulin', 'சர்க்கரை', 'சுகர்', 'இன்சுலின்'],
  gastrointestinal: ['acidity', 'gas', 'gastric', 'heartburn', 'ulcer', 'stomach', 'reflux', 'vayiru', 'nenjerichal', 'அசிடிட்டி', 'நெஞ்செரிச்சல்', 'நெஞ்சு எரிச்சல்', 'எரிச்சல்', 'வாயு', 'வயிறு', 'ஏப்பம்'],
  respiratory: ['asthma', 'wheezing', 'inhaler', 'breathing', 'breath', 'allergic rhinitis', 'ஆஸ்துமா', 'மூச்சுத்திணறல்', 'மூச்சு', 'பிரீத்'],
  analgesic: ['fever', 'pain', 'headache', 'body pain', 'joint pain', 'swelling', 'kaichal', 'vali', 'காய்ச்சல்', 'தலைவலி', 'தலை வலி', 'வலி', 'வீக்கம்'],
  antihistamine: ['cold', 'sneeze', 'sneezing', 'allergy', 'itch', 'itching', 'rashes', 'sali', 'சளி', 'தும்மல்', 'அலர்ஜி', 'அரிப்பு', 'தடிப்பு'],
  antibiotic: ['infection', 'bacterial', 'typhoid', 'uti', 'throat infection', 'தொற்று'],
  hydration: ['dehydration', 'dizziness', 'dizzy', 'giddiness', 'vertigo', 'weakness', 'fatigue', 'vomiting', 'diarrhea', 'loose motion', 'low bp', 'mayakkam', 'thala suthal', 'thalai suthal', 'மயக்கம்', 'தலை சுற்றல்', 'தலைச்சுற்றல்', 'சோர்வு', 'வாந்தி', 'வயிற்றுப்போக்கு'],
  supplement: ['vitamin', 'deficiency', 'bone', 'calcium', 'வைட்டமின்'],
};

function findMedicinesFromData(text, allMedicines) {
  const lower = String(text || '').toLowerCase().trim();
  if (!lower) return [];
  const compactLower = lower.replace(/\s+/g, '');

  const tokens = lower
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  const scored = [];
  for (const med of allMedicines) {
    let score = 0;
    const names = [med.name, med.generic_name]
      .filter(Boolean)
      .map((n) => n.toLowerCase().trim());

    if (names.some((n) => n.length >= 3 && lower.includes(n))) {
      score += 100;
    }

    const condLower = String(med.conditions || '').toLowerCase();
    const usesLower = String(med.uses || '').toLowerCase();
    if (condLower) {
      const phrases = condLower.split(',').map((p) => p.trim()).filter(Boolean);
      for (const phrase of phrases) {
        const compactPhrase = phrase.replace(/\s+/g, '');
        if (phrase.length >= 2 && (lower.includes(phrase) || (compactPhrase.length >= 4 && compactLower.includes(compactPhrase)))) {
          score += phrase.includes(' ') ? 30 : 20;
        }
      }
    }
    if (usesLower) {
      for (const tok of tokens) {
        if (tok.length >= 4 && usesLower.includes(tok)) {
          score += 5;
        }
      }
    }

    const catKey = String(med.category || '').toLowerCase().trim();
    const catWords = CATEGORY_SYNONYMS[catKey] || [];
    for (const kw of catWords) {
      if (lower.includes(kw)) {
        score += 10;
      }
    }

    if (score > 0) {
      scored.push({ med, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.med.id - b.med.id);
  const seenNames = new Set();
  const unique = [];
  for (const item of scored) {
    const key = String(item.med.name || '').toLowerCase().trim();
    if (!seenNames.has(key)) {
      seenNames.add(key);
      unique.push(item.med);
    }
  }
  return unique;
}

async function generateGeminiAssistantPlan({ prompt, history = [], allMedicines = [] }) {
  if (!env.geminiApiKey) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const catalog = allMedicines.map((m) => ({
      name: m.name,
      generic: m.generic_name,
      category: m.category,
      strength: m.strength,
      rx: Boolean(m.requires_prescription),
      uses: m.uses || null,
      usesTa: m.uses_ta || null,
    }));

    const sanitizedHistory = Array.isArray(history)
      ? history
          .filter(
            (msg) =>
              msg &&
              (msg.role === 'user' || msg.role === 'assistant') &&
              typeof msg.content === 'string' &&
              msg.content.trim().length > 0
          )
          .slice(-6)
          .map((msg) => `${msg.role === 'user' ? 'User' : 'Assistant'}: ${msg.content.trim().slice(0, 400)}`)
          .join('\n')
      : '';

    const systemInstruction = [
      'You are MediFind AI Assistant for a pharmacy finder platform.',
      'Understand ANY user phrasing naturally (English, Tamil, or Tanglish), even if the exact wording is not in the catalog.',
      'Select up to 3 relevant medicines ONLY from the provided Medicine Catalog JSON (use their exact "name" strings in "medicineNames"). If no medicine applies (e.g., greeting, general app help, or asking about side effects without naming any medicine in the current or recent messages), return "medicineNames": [].',
      'If the user asks about side effects of a medicine (either named now or in recent conversation), include that medicine in "medicineNames" and list its common side effects as short bullet points. If they ask about side effects without naming any medicine, politely ask which medicine they mean (e.g., Paracetamol, Amoxicillin, Amlodipine).',
      'Language rule: strictly match the user’s language. If the user writes in Tamil script, write the ENTIRE reply in Tamil (use "பயன்:" and "Rx தேவை" / "OTC"). If English, write 100% in English (use "Uses:" and "Rx required" / "OTC"). If Tanglish, reply in natural Tanglish.',
      'Formatting rule: NEVER write a giant paragraph. Write 1 short intro sentence (optional), then list each medicine on its own bullet point with a blank line between bullets:',
      '• MedicineName (Strength • Rx/OTC)',
      '  பயன் / Uses: <short 1-line use>',
      'Safety: Do NOT invent stock, prices, or pharmacies (the backend will append real verified stock). Never give pediatric dosage advice. End with a short 1-line reminder to confirm with a doctor or pharmacist.',
      'Return ONLY valid JSON: { "medicineNames": string[], "reply": string }.',
    ].join(' ');

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      env.geminiModel
    )}:generateContent?key=${encodeURIComponent(env.geminiApiKey)}`;

    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text: `${systemInstruction}\n\nMedicine Catalog:\n${JSON.stringify(catalog)}\n\n${
                  sanitizedHistory ? `Recent conversation:\n${sanitizedHistory}\n\n` : ''
                }Current user message: ${prompt}`,
              },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.2,
        },
      }),
    });

    if (!resp.ok) return null;
    const data = await resp.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) return null;
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed.reply !== 'string' || !parsed.reply.trim()) return null;
    return {
      medicineNames: Array.isArray(parsed.medicineNames) ? parsed.medicineNames.map((n) => String(n).trim()).filter(Boolean) : [],
      reply: parsed.reply.trim(),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function generateOpenRouterReply({ prompt, history = [], matchedMeds, recommendations, interactions }) {
  if (!env.openRouterApiKey) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const context = {
      matchedMedicines: matchedMeds.map((m) => ({
        name: m.name,
        genericName: m.generic_name,
        category: m.category,
        strength: m.strength,
        requiresPrescription: m.requires_prescription,
        conditions: m.conditions || null,
        uses: m.uses || null,
        usesTa: m.uses_ta || null,
      })),
      verifiedPharmacyMatches: recommendations.slice(0, 5),
      interactionResultsFromDataset: interactions,
    };

    const sanitizedHistory = Array.isArray(history)
      ? history
          .filter(
            (msg) =>
              msg &&
              (msg.role === 'user' || msg.role === 'assistant') &&
              typeof msg.content === 'string' &&
              msg.content.trim().length > 0
          )
          .slice(-10)
          .map((msg) => ({
            role: msg.role,
            content: msg.content.trim().slice(0, 800),
          }))
      : [];

    const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.openRouterApiKey}`,
        'Content-Type': 'application/json',
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: env.openRouterModel,
        messages: [
          {
            role: 'system',
            content:
              'You are MediFind AI Assistant for a pharmacy finder platform. Strictly match the user’s language: if the user asks in Tamil script, reply 100% in Tamil (use Tamil labels like "பயன்:" and the provided usesTa); if the user asks in English, reply 100% in English (use "Uses:" and uses). Never mix English "Uses:" into a Tamil reply. Never write a single long paragraph: keep any reason/explanation to 1 short sentence, and list each medicine separately on its own bullet point (• Medicine Name (Strength • Rx/OTC) + use). Ground pharmacy stock and drug interactions ONLY in the provided JSON context. Never invent drug interactions. Never give pediatric dosage advice. End with a short 1-line reminder in the same language to confirm with a licensed pharmacist or doctor.',
          },
          ...sanitizedHistory,
          {
            role: 'user',
            content: `User question: ${prompt}\n\nDatabase context: ${JSON.stringify(context)}`,
          },
        ],
      }),
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    return data.choices?.[0]?.message?.content?.trim() || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function buildLocalAssistantReply({ prompt, matchedMeds, recommendations, interactions, symptomHints = [] }) {
  const sections = [];
  const isTamil = /[\u0B80-\u0BFF]/.test(prompt);

  if (matchedMeds.length > 0) {
    const header = isTamil
      ? 'உங்கள் கேள்விக்கு பொருந்தும் மருந்துகள்:'
      : 'Matching medicines from our data:';

    const bullets = matchedMeds.slice(0, 3).map((m) => {
      const rxLabel = m.requires_prescription
        ? isTamil
          ? 'Rx தேவை'
          : 'Rx required'
        : isTamil
          ? 'OTC'
          : 'OTC';
      const meta = [m.strength, rxLabel].filter(Boolean).join(' • ');
      const line1 = `• ${m.name} (${meta})`;
      const useText = isTamil ? m.uses_ta || m.uses : m.uses;
      const useLabel = isTamil ? 'பயன்' : 'Uses';
      const line2 = useText ? `  ${useLabel}: ${useText}` : '';
      return line2 ? `${line1}\n${line2}` : line1;
    });

    sections.push(`${header}\n\n${bullets.join('\n\n')}`);
  } else if (symptomHints.length > 0) {
    const uniqueAdvice = [...new Set(symptomHints.map((h) => `• ${h.advice}`))];
    sections.push(uniqueAdvice.join('\n'));
  }

  if (interactions?.hasTwoOrMore) {
    if (interactions.interactions?.length > 0) {
      const intLines = interactions.interactions
        .map((i) => `• ${i.drugA} + ${i.drugB} (${i.severity}): ${i.description}`)
        .join('\n');
      sections.push(
        isTamil ? `மருந்து இடைவினை (Interaction check):\n${intLines}` : `Interaction check:\n${intLines}`
      );
    } else {
      sections.push(
        isTamil
          ? 'மருந்து இடைவினை: நம் தரவில் தகவல் இல்லை — pharmacist அல்லது மருத்துவரிடம் சரிபார்க்கவும்.'
          : 'Interaction check: No interaction data found — please confirm with a pharmacist.'
      );
    }
  }

  if (recommendations.length > 0) {
    const top = recommendations[0];
    if (isTamil) {
      sections.push(
        `அருகிலுள்ள ${recommendations.length} verified மருந்தகங்களில் கிடைக்கிறது (உதா: ${top.pharmacy_name}, ${top.city} — ₹${Number(top.unit_price).toFixed(2)}).\nஎடுத்துக்கொள்ளும் முன் மருத்துவர் அல்லது pharmacist-டம் சரிபார்க்கவும்.`
      );
    } else {
      sections.push(
        `Available at ${recommendations.length} verified pharmac${recommendations.length === 1 ? 'y' : 'ies'} (e.g., ${top.pharmacy_name}, ${top.city} — ₹${Number(top.unit_price).toFixed(2)}).\nPlease confirm with a doctor or pharmacist before taking.`
      );
    }
  } else if (matchedMeds.length > 0 || symptomHints.length > 0) {
    sections.push(
      isTamil
        ? 'தற்போது அருகிலுள்ள verified மருந்தகங்களில் stock இல்லை. Search tab-ல் மாற்று மருந்துகளைப் (Substitutes) பார்க்கவும்.'
        : 'Currently out of stock at nearby verified pharmacies. Try the Search tab for substitutes.'
    );
  }

  if (sections.length === 0) {
    if (GREETING_RE.test(prompt)) {
      sections.push(
        isTamil
          ? 'வணக்கம்! 👋 இன்று உங்களுக்கு எப்படி உதவலாம்?'
          : 'Hi! 👋 How can I help you today?'
      );
    } else if (HELP_RE.test(prompt)) {
      sections.push(
        isTamil
          ? 'கண்டிப்பாக! அறிகுறிகள் (symptoms), மருந்து கிடைக்கும் இடங்கள், அல்லது மாற்று மருந்துகள் பற்றி கேளுங்கள்.'
          : 'Sure! What medical or medicine-related help do you need? You can ask me about symptoms, medicine availability, generic alternatives, or drug interactions.'
      );
    } else if (/\b(reserve|booking|hold|pickup|order)\b/i.test(prompt)) {
      sections.push('To reserve a medicine: search in the Find Medicines tab, choose a verified pharmacy, and click Reserve. Your pickup hold is valid for 24 hours.');
    } else if (/\b(delivery|home\s*delivery|deliver)\b/i.test(prompt)) {
      sections.push('Yes! When reserving a medicine, you can toggle "Request home delivery", enter your address and preferred time, and the pharmacy owner can accept or decline.');
    } else if (/\b(prescription|scan|rx|upload)\b/i.test(prompt)) {
      sections.push('Go to the Scan Rx tab to upload or photograph your doctor’s prescription. MediFind extracts the medicines so you can review and search verified pharmacies.');
    } else if (/\b(reminder|tablet|dose|schedule)\b/i.test(prompt)) {
      sections.push('Open the Reminders tab to set daily tablet reminders and receive in-app notifications.');
    } else {
      sections.push(
        isTamil
          ? `உங்கள் கேள்வி: "${prompt}". அறிகுறிகள் (உதா: BP, காய்ச்சல், சர்க்கரை, அசிடிட்டி, தலை சுற்றல்) அல்லது மருந்து பெயரைக் கேட்டுப் பாருங்கள்.`
          : `I received your question: "${prompt}". Try asking about a symptom (e.g., BP, fever, diabetes, acidity, dizziness) or a medicine name.`
      );
    }
  }

  return sections.join('\n\n');
}

/**
 * AI Assistant pharmacy/medicine recommendation endpoint.
 * Uses the reusable local Search Agent tool (no external API key required).
 * Enforces safety guards: always returns disclaimer, refuses pediatric dosage
 * advice, and refers emergencies to a doctor or emergency services.
 * CRITICAL: Only pharmacies with status = 'verified' may ever appear in assistant results.
 */
export async function assistantRecommend(req, res, next) {
  try {
    const prompt = (req.body?.query || req.query?.q || '').trim();
    const history = Array.isArray(req.body?.history) ? req.body.history : [];

    if (EMERGENCY_RE.test(prompt)) {
      return res.json({
        query: prompt,
        refused: true,
        safetyFlag: 'emergency_referral',
        message:
          'This sounds like a medical emergency. Please contact emergency services (108 / 112) or visit the nearest doctor immediately.',
        disclaimer: CONSULTANT_DISCLAIMER,
        recommendations: [],
      });
    }

    if (PEDIATRIC_RE.test(prompt)) {
      return res.json({
        query: prompt,
        refused: true,
        safetyFlag: 'pediatric_refusal',
        message:
          'I cannot provide dosage advice for children. Please consult a licensed doctor or pediatrician.',
        disclaimer: CONSULTANT_DISCLAIMER,
        recommendations: [],
      });
    }

    if (!prompt) {
      const { rows } = await query(
        `SELECT p.id AS pharmacy_id,
                p.name AS pharmacy_name,
                p.city,
                p.status,
                m.id AS medicine_id,
                m.name AS medicine_name,
                m.strength,
                ps.quantity,
                ps.unit_price
         FROM pharmacies p
         JOIN pharmacy_stock ps ON ps.pharmacy_id = p.id
         JOIN medicines m ON m.id = ps.medicine_id
         WHERE p.status = 'verified'
           AND ps.status = 'active'
           AND ps.expiry_date > CURRENT_DATE
           AND ps.quantity > 0
         ORDER BY ps.quantity DESC
         LIMIT 10`
      );
      return res.json({
        query: prompt,
        refused: false,
        message: 'Here are popular in-stock medicines from verified pharmacies. Ask me any question about medicines, generics, symptoms, or interactions!',
        disclaimer: CONSULTANT_DISCLAIMER,
        recommendations: rows,
      });
    }

    const isSmallTalk = GREETING_RE.test(prompt) || HELP_RE.test(prompt);

    if (isSmallTalk) {
      const llmMessage = await generateOpenRouterReply({
        prompt,
        history,
        matchedMeds: [],
        recommendations: [],
        interactions: null,
      });
      const message =
        llmMessage ||
        buildLocalAssistantReply({
          prompt,
          matchedMeds: [],
          recommendations: [],
          interactions: null,
          symptomHint: null,
        });
      return res.json({
        query: prompt,
        refused: false,
        message,
        interactions: null,
        disclaimer: CONSULTANT_DISCLAIMER,
        recommendations: [],
      });
    }

    const { rows: allMedicines } = await query(
      `SELECT id, name, generic_name, category, strength, requires_prescription, conditions, uses, uses_ta
       FROM medicines`
    );

    const geminiPlan = await generateGeminiAssistantPlan({
      prompt,
      history,
      allMedicines,
    });

    let matchedMeds = [];
    if (geminiPlan?.medicineNames?.length > 0) {
      const wanted = new Set(geminiPlan.medicineNames.map((n) => n.toLowerCase()));
      const byName = new Map();
      for (const m of allMedicines) {
        const key = String(m.name || '').toLowerCase().trim();
        if (wanted.has(key) && !byName.has(key)) {
          byName.set(key, m);
        }
      }
      matchedMeds = [...byName.values()];
    }

    if (matchedMeds.length === 0) {
      matchedMeds = findMedicinesFromData(prompt, allMedicines);
    }
    let symptomHints = SYMPTOM_HINTS.filter((h) => h.pattern.test(prompt));

    if (matchedMeds.length === 0 && symptomHints.length === 0 && history.length > 0 && !geminiPlan) {
      const priorUserText = history
        .filter((m) => m?.role === 'user' && typeof m.content === 'string')
        .slice(-2)
        .map((m) => m.content)
        .join(' ');
      if (priorUserText.trim()) {
        matchedMeds = findMedicinesFromData(priorUserText, allMedicines);
        if (symptomHints.length === 0) {
          symptomHints = SYMPTOM_HINTS.filter((h) => h.pattern.test(priorUserText));
        }
      }
    }

    const searchTerms =
      matchedMeds.length > 0
        ? matchedMeds.slice(0, 3).map((m) => ({ name: m.name, quantity: 1 }))
        : !geminiPlan && symptomHints.length > 0
          ? [...new Set(symptomHints.map((h) => h.medicine))].slice(0, 3).map((med) => ({ name: med, quantity: 1 }))
          : !geminiPlan
            ? [{ name: prompt, quantity: 1 }]
            : [];

    const searchResult =
      searchTerms.length > 0
        ? await searchAgentMultiMedicine({
            items: searchTerms,
            latitude: req.body?.latitude ?? null,
            longitude: req.body?.longitude ?? null,
            sort: 'nearest',
          })
        : { pharmacyMatches: [] };

    let recommendations = [];
    for (const ph of searchResult.pharmacyMatches) {
      for (const item of ph.items || []) {
        if (item.available) {
          recommendations.push({
            pharmacy_id: ph.pharmacyId,
            pharmacy_name: ph.pharmacyName,
            city: ph.city,
            status: 'verified',
            medicine_id: item.matchedMedicineId,
            medicine_name: item.matchedMedicineName || item.requestedName,
            quantity: item.availableQuantity || 0,
            unit_price: item.unitPrice || 0,
          });
        }
      }
    }

    if (recommendations.length === 0) {
      const { rows } = await query(
        `SELECT p.id AS pharmacy_id,
                p.name AS pharmacy_name,
                p.city,
                p.status,
                m.name AS medicine_name,
                ps.quantity,
                ps.unit_price
         FROM pharmacies p
         JOIN pharmacy_stock ps ON ps.pharmacy_id = p.id
         JOIN medicines m ON m.id = ps.medicine_id
         WHERE p.status = 'verified'
           AND ps.status = 'active'
           AND ps.expiry_date > CURRENT_DATE
           AND ps.quantity > 0
           AND p.name ILIKE $1
         ORDER BY ps.quantity DESC
         LIMIT 10`,
        [`%${prompt}%`]
      );
      recommendations = rows;
    }

    const interactions =
      matchedMeds.length >= 2
        ? await checkDrugInteractions(matchedMeds.map((m) => m.id))
        : null;

    let message = '';
    const isTamilPrompt = /[\u0B80-\u0BFF]/.test(prompt);

    if (geminiPlan?.reply) {
      const extras = [geminiPlan.reply];
      if (interactions?.hasTwoOrMore && interactions.interactions?.length > 0) {
        const intLines = interactions.interactions
          .map((i) => `• ${i.drugA} + ${i.drugB} (${i.severity}): ${i.description}`)
          .join('\n');
        extras.push(isTamilPrompt ? `மருந்து இடைவினை:\n${intLines}` : `Interaction check:\n${intLines}`);
      }
      if (recommendations.length > 0) {
        const top = recommendations[0];
        extras.push(
          isTamilPrompt
            ? `அருகிலுள்ள ${recommendations.length} verified மருந்தகங்களில் கிடைக்கிறது (உதா: ${top.pharmacy_name}, ${top.city} — ₹${Number(top.unit_price).toFixed(2)}).`
            : `Available at ${recommendations.length} verified pharmac${recommendations.length === 1 ? 'y' : 'ies'} (e.g., ${top.pharmacy_name}, ${top.city} — ₹${Number(top.unit_price).toFixed(2)}).`
        );
      } else if (matchedMeds.length > 0) {
        extras.push(
          isTamilPrompt
            ? 'தற்போது அருகிலுள்ள verified மருந்தகங்களில் stock இல்லை.'
            : 'Currently out of stock at nearby verified pharmacies.'
        );
      }
      message = extras.join('\n\n');
    } else {
      const llmMessage = await generateOpenRouterReply({
        prompt,
        history,
        matchedMeds,
        recommendations,
        interactions,
      });

      message =
        llmMessage ||
        buildLocalAssistantReply({
          prompt,
          matchedMeds,
          recommendations,
          interactions,
          symptomHints,
        });
    }

    return res.json({
      query: prompt,
      refused: false,
      message,
      interactions,
      disclaimer: CONSULTANT_DISCLAIMER,
      recommendations,
    });
  } catch (err) {
    return next(err);
  }
}
