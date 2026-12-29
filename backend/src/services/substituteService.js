import { query } from '../config/db.js';
import {
  normalizeIngredient,
  normalizeStrength,
  resolveBrandToGeneric,
} from '../utils/brandMapping.js';
import { findMatchingMedicines } from '../utils/fuzzyMatch.js';
import { haversineDistanceMeters } from '../utils/geoExif.js';

export const SUBSTITUTE_DISCLAIMER =
  'Ask your pharmacist or doctor before switching brands';

const STRENGTH_TOKEN_RE = /\b(\d+(?:\.\d+)?\s*(?:mg|mcg|g|ml|iu(?:\/ml)?))\b/i;

/**
 * Find substitutes with the EXACT SAME generic ingredient and EXACT SAME strength.
 * Never suggests a different active ingredient or a different strength.
 * Ranked by availability, distance, and price.
 */
export async function findSubstitutesForMedicine({
  requestedName,
  requestedQuantity = 1,
  originLat = null,
  originLng = null,
  excludeMedicineId = null,
}) {
  const q = String(requestedName || '').trim();
  if (!q) {
    return {
      requestedName: q,
      targetIngredient: null,
      targetStrength: null,
      disclaimer: SUBSTITUTE_DISCLAIMER,
      substitutes: [],
    };
  }

  const { rows: medRows } = await query(`
    SELECT m.id, m.name, m.generic_name, m.strength, m.mrp, m.requires_prescription,
           mc.generic_ingredient, mc.strength AS comp_strength, mc.brand_aliases
    FROM medicines m
    LEFT JOIN medicine_compositions mc ON mc.medicine_id = m.id
  `);

  const strengthMatch = q.match(STRENGTH_TOKEN_RE);
  const explicitStrength = strengthMatch ? normalizeStrength(strengthMatch[1]) : null;
  const brandGeneric = resolveBrandToGeneric(q);

  let targetIngredient = brandGeneric ? normalizeIngredient(brandGeneric) : null;
  let targetStrength = explicitStrength;
  let referenceMrp = null;
  let matchedRequestedId = excludeMedicineId;

  // Match against medicines & compositions
  const matched = findMatchingMedicines(q, medRows, 0.6);
  if (matched.length > 0) {
    // Prefer exact strength match if explicitStrength was given
    const exactStrengthMatch = explicitStrength
      ? matched.find((m) => normalizeStrength(m.medicine.comp_strength || m.medicine.strength) === explicitStrength)
      : null;
    const primary = exactStrengthMatch || matched[0];
    const med = primary.medicine;

    if (!targetIngredient) {
      targetIngredient = normalizeIngredient(med.generic_ingredient || med.generic_name);
    }
    if (!targetStrength) {
      targetStrength = normalizeStrength(med.comp_strength || med.strength);
    }
    referenceMrp = Number(med.mrp) || null;
    if (!matchedRequestedId && q.toLowerCase().includes(med.name.toLowerCase())) {
      matchedRequestedId = med.id;
    }
  }

  if (!targetIngredient || !targetStrength) {
    return {
      requestedName: q,
      targetIngredient,
      targetStrength,
      disclaimer: SUBSTITUTE_DISCLAIMER,
      substitutes: [],
    };
  }

  // Query all verified pharmacies with available stock >= requestedQuantity
  const { rows: stockRows } = await query(
    `SELECT p.id AS pharmacy_id,
            p.name AS pharmacy_name,
            p.address,
            p.city,
            p.latitude,
            p.longitude,
            m.id AS medicine_id,
            m.name AS medicine_name,
            m.generic_name,
            m.manufacturer,
            m.strength,
            m.mrp,
            m.requires_prescription,
            mc.generic_ingredient,
            mc.strength AS comp_strength,
            ps.quantity,
            ps.unit_price
     FROM pharmacies p
     JOIN pharmacy_stock ps
       ON ps.pharmacy_id = p.id
      AND ps.quantity >= $1
      AND ps.status = 'active'
      AND ps.expiry_date > CURRENT_DATE
     JOIN medicines m ON m.id = ps.medicine_id
     JOIN medicine_compositions mc ON mc.medicine_id = m.id
     WHERE p.status = 'verified'`,
    [Math.max(1, Number(requestedQuantity) || 1)]
  );

  const candidates = [];
  for (const row of stockRows) {
    if (matchedRequestedId && row.medicine_id === matchedRequestedId) continue;

    const rowIngredient = normalizeIngredient(row.generic_ingredient || row.generic_name);
    const rowStrength = normalizeStrength(row.comp_strength || row.strength);

    // STRICT SAFETY CHECK: exact same generic ingredient AND exact same strength
    if (rowIngredient !== targetIngredient || rowStrength !== targetStrength) {
      continue;
    }

    const pLat = row.latitude != null ? Number(row.latitude) : null;
    const pLng = row.longitude != null ? Number(row.longitude) : null;
    const distanceKm =
      Number.isFinite(originLat) && Number.isFinite(originLng) && Number.isFinite(pLat) && Number.isFinite(pLng)
        ? Math.round((haversineDistanceMeters(originLat, originLng, pLat, pLng) / 1000) * 100) / 100
        : 0;

    const unitPrice = Number(row.unit_price);
    const basePrice = referenceMrp ?? Number(row.mrp) ?? unitPrice;
    const priceDifference = Math.round((unitPrice - basePrice) * 100) / 100;

    candidates.push({
      pharmacyId: row.pharmacy_id,
      pharmacyName: row.pharmacy_name,
      address: row.address,
      city: row.city,
      distanceKm,
      medicineId: row.medicine_id,
      medicineName: row.medicine_name,
      genericIngredient: row.generic_ingredient,
      strength: row.comp_strength || row.strength,
      manufacturer: row.manufacturer,
      requiresPrescription: Boolean(row.requires_prescription),
      availableQuantity: Number(row.quantity),
      unitPrice,
      priceDifference,
    });
  }

  // Rank by availability (higher qty first), then distance (nearest), then price (cheapest)
  candidates.sort(
    (a, b) =>
      b.availableQuantity - a.availableQuantity ||
      a.distanceKm - b.distanceKm ||
      a.unitPrice - b.unitPrice
  );

  return {
    requestedName: q,
    targetIngredient,
    targetStrength,
    disclaimer: SUBSTITUTE_DISCLAIMER,
    substitutes: candidates,
  };
}
