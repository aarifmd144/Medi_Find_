import { query, withTransaction } from '../config/db.js';
import { dispatchDueMedicineReminders, escalateMissedReminders } from '../services/reminderJob.js';
import { sendDeliveryOtpSms } from '../services/smsService.js';

const OWNER_RESERVATION_STATUSES = new Set([
  'ready_for_pickup',
  'collected',
  'expired',
  'cancelled',
]);

function isSpamReview(comment) {
  const text = String(comment || '').trim();
  if (text.length < 5) return 'Review comment must be at least 5 characters';
  if (/(.)\1{5,}/.test(text)) return 'Spam detected: repeated characters';
  if (/https?:\/\/|www\./i.test(text)) return 'Spam detected: external links are not allowed';
  return null;
}

// ============================================================================
// RESERVATION TRACKING & HOME DELIVERY
// ============================================================================

export async function getCustomerReservations(req, res, next) {
  try {
    const { rows } = await query(
      `SELECT r.*,
              p.name AS pharmacy_name,
              p.address AS pharmacy_address,
              p.city AS pharmacy_city,
              p.phone AS pharmacy_phone,
              m.name AS medicine_name,
              m.strength,
              ps.unit_price,
              ps.expiry_date
       FROM reservations r
       JOIN pharmacies p ON p.id = r.pharmacy_id
       JOIN medicines m ON m.id = r.medicine_id
       LEFT JOIN pharmacy_stock ps ON ps.id = r.pharmacy_stock_id
       WHERE r.customer_id = $1
       ORDER BY r.created_at DESC`,
      [req.user.id]
    );
    return res.json({ reservations: rows });
  } catch (err) {
    return next(err);
  }
}

export async function getCustomerReservationInvoice(req, res, next) {
  try {
    const reservationId = Number(req.params.id);
    if (!Number.isInteger(reservationId) || reservationId <= 0) {
      return res.status(400).json({ error: 'Valid reservation ID is required' });
    }

    const { rows } = await query(
      `SELECT r.*,
              p.name AS pharmacy_name,
              p.address AS pharmacy_address,
              p.city AS pharmacy_city,
              p.phone AS pharmacy_phone,
              p.drug_licence_no AS pharmacy_licence,
              m.name AS medicine_name,
              m.strength,
              ps.unit_price,
              ps.expiry_date,
              u.full_name AS customer_name,
              u.email AS customer_email,
              u.phone AS customer_phone,
              u.unique_id AS customer_unique_id
       FROM reservations r
       JOIN pharmacies p ON p.id = r.pharmacy_id
       JOIN medicines m ON m.id = r.medicine_id
       JOIN users u ON u.id = r.customer_id
       LEFT JOIN pharmacy_stock ps ON ps.id = r.pharmacy_stock_id
       WHERE r.id = $1 AND r.customer_id = $2`,
      [reservationId, req.user.id]
    );

    const row = rows[0];
    if (!row) {
      return res.status(404).json({ error: 'Reservation not found' });
    }
    if (String(row.payment_status || '').toLowerCase() !== 'paid') {
      return res.status(400).json({ error: 'Digital invoice is only available for online paid orders' });
    }

    let groupRows = [row];
    if (row.order_group_id) {
      const grpRes = await query(
        `SELECT r.*,
                m.name AS medicine_name,
                m.strength,
                ps.unit_price,
                ps.expiry_date
         FROM reservations r
         JOIN medicines m ON m.id = r.medicine_id
         LEFT JOIN pharmacy_stock ps ON ps.id = r.pharmacy_stock_id
         WHERE r.order_group_id = $1 AND r.customer_id = $2
         ORDER BY r.id ASC`,
        [row.order_group_id, req.user.id]
      );
      if (grpRes.rows.length > 0) {
        groupRows = grpRes.rows;
      }
    }

    const items = groupRows.map((itemRow) => {
      const unitPrice = Number(itemRow.unit_price || 0);
      const quantity = Number(itemRow.quantity || 1);
      const totalAmount = Number((unitPrice * quantity).toFixed(2));
      return {
        medicineName: itemRow.medicine_name,
        strength: itemRow.strength || '',
        batchNo: itemRow.batch_no || null,
        expiryDate: itemRow.expiry_date || null,
        quantity,
        unitPrice,
        totalAmount,
      };
    });
    const grandTotal = Number(items.reduce((sum, it) => sum + it.totalAmount, 0).toFixed(2));
    const createdDate = row.created_at ? new Date(row.created_at) : new Date();
    const invoiceNumber = `MF-INV-${createdDate.getFullYear()}-${String(row.id).padStart(6, '0')}`;

    return res.json({
      invoice: {
        invoiceNumber,
        reservationId: row.id,
        orderGroupId: row.order_group_id || null,
        pickupCode: row.pickup_code,
        issuedAt: row.created_at,
        status: row.status,
        pharmacy: {
          name: row.pharmacy_name,
          address: row.pharmacy_address,
          city: row.pharmacy_city,
          phone: row.pharmacy_phone,
          licenceNo: row.pharmacy_licence || null,
        },
        customer: {
          name: row.customer_name,
          uniqueId: row.customer_unique_id || null,
          email: row.customer_email,
          phone: row.delivery_phone || row.customer_phone || null,
          deliveryAddress: row.delivery_requested ? row.delivery_address : null,
        },
        items,
        item: items[0],
        grandTotal,
        payment: {
          status: 'PAID',
          method: row.payment_method,
          paymentId: row.payment_id || null,
          paidAt: row.created_at,
        },
      },
    });
  } catch (err) {
    return next(err);
  }
}

export async function cancelCustomerReservation(req, res, next) {
  try {
    const reservationId = Number(req.params.id);
    const updated = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT r.*, p.owner_id, p.name AS pharmacy_name, m.name AS medicine_name
         FROM reservations r
         JOIN pharmacies p ON p.id = r.pharmacy_id
         JOIN medicines m ON m.id = r.medicine_id
         WHERE r.id = $1
         FOR UPDATE`,
        [reservationId]
      );

      if (rows.length === 0) {
        throw Object.assign(new Error('Reservation not found'), { status: 404 });
      }
      const r = rows[0];
      if (r.customer_id !== req.user.id) {
        throw Object.assign(new Error('Forbidden: you can only manage your own reservations'), { status: 403 });
      }
      if (r.status === 'collected' || r.status === 'cancelled') {
        throw Object.assign(new Error(`Cannot cancel a ${r.status} reservation`), { status: 400 });
      }

      const upd = r.order_group_id
        ? await client.query(
            `UPDATE reservations
             SET status = 'cancelled',
                 delivery_status = CASE WHEN delivery_requested THEN 'declined' ELSE delivery_status END,
                 updated_at = NOW()
             WHERE order_group_id = $1 AND customer_id = $2
             RETURNING *`,
            [r.order_group_id, req.user.id]
          )
        : await client.query(
            `UPDATE reservations
             SET status = 'cancelled',
                 delivery_status = CASE WHEN delivery_requested THEN 'declined' ELSE delivery_status END,
                 updated_at = NOW()
             WHERE id = $1
             RETURNING *`,
            [r.id]
          );

      for (const cancelledRow of upd.rows) {
        if (cancelledRow.pharmacy_stock_id && Number(cancelledRow.quantity) > 0) {
          await client.query(
            `UPDATE pharmacy_stock SET quantity = quantity + $1, updated_at = NOW() WHERE id = $2`,
            [Number(cancelledRow.quantity), cancelledRow.pharmacy_stock_id]
          );
        }
      }

      await client.query(
        `INSERT INTO notifications (user_id, title, message, type)
         VALUES ($1, $2, $3, 'warning'), ($4, $5, $6, 'warning')`,
        [
          r.customer_id,
          `Reservation ${r.pickup_code} cancelled`,
          `Your reservation for ${r.medicine_name} at ${r.pharmacy_name} was cancelled.`,
          r.owner_id,
          `Reservation ${r.pickup_code} cancelled`,
          `Customer cancelled reservation for ${r.medicine_name}.`,
        ]
      );

      return upd.rows[0];
    });

    return res.json({ reservation: updated });
  } catch (err) {
    return next(err);
  }
}

export async function getOwnerReservations(req, res, next) {
  try {
    const { rows } = await query(
      `SELECT r.*,
              u.unique_id AS customer_unique_id,
              u.full_name AS customer_name,
              u.phone AS customer_phone,
              m.name AS medicine_name,
              m.strength,
              ps.expiry_date,
              ps.unit_price
       FROM reservations r
       JOIN pharmacies p ON p.id = r.pharmacy_id
       JOIN users u ON u.id = r.customer_id
       JOIN medicines m ON m.id = r.medicine_id
       LEFT JOIN pharmacy_stock ps ON ps.id = r.pharmacy_stock_id
       WHERE p.owner_id = $1
       ORDER BY r.created_at DESC`,
      [req.user.id]
    );
    return res.json({ reservations: rows });
  } catch (err) {
    return next(err);
  }
}

export async function updateOwnerReservationStatus(req, res, next) {
  try {
    const reservationId = Number(req.params.id);
    const nextStatus = String(req.body?.status || '').trim();
    if (!OWNER_RESERVATION_STATUSES.has(nextStatus)) {
      return res.status(400).json({
        error: 'Status must be ready_for_pickup, collected, expired, or cancelled',
      });
    }

    const updated = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT r.*, p.owner_id, p.name AS pharmacy_name, m.name AS medicine_name
         FROM reservations r
         JOIN pharmacies p ON p.id = r.pharmacy_id
         JOIN medicines m ON m.id = r.medicine_id
         WHERE r.id = $1
         FOR UPDATE`,
        [reservationId]
      );

      if (rows.length === 0) {
        throw Object.assign(new Error('Reservation not found'), { status: 404 });
      }
      const r = rows[0];
      if (r.owner_id !== req.user.id) {
        throw Object.assign(new Error('Forbidden'), { status: 403 });
      }

      const nextDeliveryStatus =
        nextStatus === 'cancelled' && r.delivery_requested ? 'declined' : r.delivery_status;
      const upd = r.order_group_id
        ? await client.query(
            `UPDATE reservations
             SET status = $1,
                 delivery_status = $2,
                 updated_at = NOW()
             WHERE order_group_id = $3 AND pharmacy_id = $4
             RETURNING *`,
            [nextStatus, nextDeliveryStatus, r.order_group_id, r.pharmacy_id]
          )
        : await client.query(
            `UPDATE reservations
             SET status = $1,
                 delivery_status = $2,
                 updated_at = NOW()
             WHERE id = $3
             RETURNING *`,
            [nextStatus, nextDeliveryStatus, r.id]
          );

      if (nextStatus === 'cancelled' && r.status !== 'cancelled') {
        for (const cancelledRow of upd.rows) {
          if (cancelledRow.pharmacy_stock_id && Number(cancelledRow.quantity) > 0) {
            await client.query(
              `UPDATE pharmacy_stock SET quantity = quantity + $1, updated_at = NOW() WHERE id = $2`,
              [Number(cancelledRow.quantity), cancelledRow.pharmacy_stock_id]
            );
          }
        }
      }

      const label = nextStatus.replace(/_/g, ' ');
      await client.query(
        `INSERT INTO notifications (user_id, title, message, type)
         VALUES ($1, $2, $3, 'info'), ($4, $5, $6, 'info')`,
        [
          r.customer_id,
          `Reservation ${r.pickup_code}: ${label}`,
          `Your reservation for ${r.medicine_name} at ${r.pharmacy_name} is now ${label}.`,
          r.owner_id,
          `Reservation ${r.pickup_code}: ${label}`,
          `Updated reservation for ${r.medicine_name} to ${label}.`,
        ]
      );

      return upd.rows[0];
    });

    return res.json({ reservation: updated });
  } catch (err) {
    return next(err);
  }
}

export async function respondToDeliveryRequest(req, res, next) {
  try {
    const reservationId = Number(req.params.id);
    const decision = String(req.body?.decision || '').trim().toLowerCase();
    const deliveryOtpInput = String(req.body?.deliveryOtp || '').trim();
    if (!['accepted', 'declined', 'out_for_delivery', 'delivered'].includes(decision)) {
      return res.status(400).json({
        error: 'decision must be accepted, declined, out_for_delivery, or delivered',
      });
    }

    const updated = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT r.*, p.owner_id, p.name AS pharmacy_name
         FROM reservations r
         JOIN pharmacies p ON p.id = r.pharmacy_id
         WHERE r.id = $1
         FOR UPDATE`,
        [reservationId]
      );

      if (rows.length === 0) {
        throw Object.assign(new Error('Reservation not found'), { status: 404 });
      }
      const r = rows[0];
      if (r.owner_id !== req.user.id) {
        throw Object.assign(new Error('Forbidden'), { status: 403 });
      }
      if (!r.delivery_requested) {
        throw Object.assign(new Error('No home delivery was requested for this reservation'), { status: 400 });
      }

      if (decision === 'delivered' && r.delivery_otp) {
        if (!/^\d{6}$/.test(deliveryOtpInput)) {
          throw Object.assign(
            new Error('Please enter a valid 6-digit numeric OTP.'),
            { status: 400 }
          );
        }
        if (deliveryOtpInput !== String(r.delivery_otp)) {
          throw Object.assign(
            new Error('Invalid Delivery OTP. Please enter the exact 6-digit OTP from the customer.'),
            { status: 400 }
          );
        }
      }

      const nextOtp =
        (decision === 'accepted' || decision === 'out_for_delivery') && !r.delivery_otp
          ? String(Math.floor(100000 + Math.random() * 900000))
          : r.delivery_otp || null;

      const nextResStatus = decision === 'delivered' ? 'collected' : r.status;
      const nextPaymentStatus = decision === 'delivered' ? 'paid' : r.payment_status;

      const upd = r.order_group_id
        ? await client.query(
            `UPDATE reservations
             SET delivery_status = $1,
                 delivery_otp = COALESCE($2, delivery_otp),
                 status = $3,
                 payment_status = $4,
                 updated_at = NOW()
             WHERE order_group_id = $5 AND pharmacy_id = $6
             RETURNING *`,
            [decision, nextOtp, nextResStatus, nextPaymentStatus, r.order_group_id, r.pharmacy_id]
          )
        : await client.query(
            `UPDATE reservations
             SET delivery_status = $1,
                 delivery_otp = COALESCE($2, delivery_otp),
                 status = $3,
                 payment_status = $4,
                 updated_at = NOW()
             WHERE id = $5
             RETURNING *`,
            [decision, nextOtp, nextResStatus, nextPaymentStatus, r.id]
          );

      const notifMsg =
        decision === 'accepted'
          ? `${r.pharmacy_name} accepted your delivery order ${r.pickup_code}. Your Delivery OTP is ${nextOtp}.`
          : decision === 'out_for_delivery'
            ? `Your order ${r.pickup_code} from ${r.pharmacy_name} is out for delivery! Share OTP ${nextOtp} on arrival.`
            : decision === 'delivered'
              ? `Order ${r.pickup_code} from ${r.pharmacy_name} has been delivered!`
              : `${r.pharmacy_name} declined your home delivery request for ${r.pickup_code}.`;

      await client.query(
        `INSERT INTO notifications (user_id, title, message, type)
         VALUES ($1, $2, $3, $4)`,
        [
          r.customer_id,
          `Order ${r.pickup_code}: ${decision.replace(/_/g, ' ')}`,
          notifMsg,
          decision === 'declined' ? 'warning' : 'success',
        ]
      );

      return { row: upd.rows[0], pharmacyName: r.pharmacy_name };
    });

    let smsResult = null;
    if (['accepted', 'out_for_delivery'].includes(decision) && updated.row?.delivery_otp) {
      smsResult = await sendDeliveryOtpSms({
        phone: updated.row.delivery_phone,
        pickupCode: updated.row.pickup_code,
        otp: updated.row.delivery_otp,
        pharmacyName: updated.pharmacyName,
      });
    }

    return res.json({ reservation: updated.row, sms: smsResult });
  } catch (err) {
    return next(err);
  }
}

// ============================================================================
// PHARMACY RATINGS & REVIEWS (COLLECTED ONLY + DUPLICATE/SPAM DETECTION)
// ============================================================================

export async function getPharmacyReviews(req, res, next) {
  try {
    const pharmacyId = Number(req.params.pharmacyId);
    const { rows } = await query(
      `SELECT pr.id, pr.rating, pr.comment, pr.created_at, u.full_name AS customer_name
       FROM pharmacy_reviews pr
       JOIN users u ON u.id = pr.customer_id
       WHERE pr.pharmacy_id = $1
       ORDER BY pr.created_at DESC`,
      [pharmacyId]
    );
    const avgRating =
      rows.length > 0
        ? Math.round((rows.reduce((s, r) => s + Number(r.rating), 0) / rows.length) * 10) / 10
        : 0;
    return res.json({ pharmacyId, averageRating: avgRating, count: rows.length, reviews: rows });
  } catch (err) {
    return next(err);
  }
}

export async function createPharmacyReview(req, res, next) {
  try {
    const pharmacyId = Number(req.params.pharmacyId);
    const rating = Number(req.body?.rating);
    const comment = String(req.body?.comment || '').trim();

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ error: 'Rating must be an integer between 1 and 5' });
    }

    const spamError = isSpamReview(comment);
    if (spamError) {
      return res.status(400).json({ error: spamError });
    }

    // Check duplicate review for this customer + pharmacy
    const dupRes = await query(
      `SELECT id FROM pharmacy_reviews WHERE customer_id = $1 AND pharmacy_id = $2`,
      [req.user.id, pharmacyId]
    );
    if (dupRes.rows.length > 0) {
      return res.status(409).json({ error: 'Duplicate review: you have already reviewed this pharmacy' });
    }

    // Check identical comment spam across any pharmacy by this customer
    const sameCommentRes = await query(
      `SELECT id FROM pharmacy_reviews WHERE customer_id = $1 AND LOWER(comment) = LOWER($2) LIMIT 1`,
      [req.user.id, comment]
    );
    if (sameCommentRes.rows.length > 0) {
      return res.status(400).json({ error: 'Spam detected: duplicate review text' });
    }

    // Require a 'collected' reservation at this pharmacy
    const collectedRes = await query(
      `SELECT id FROM reservations
       WHERE customer_id = $1 AND pharmacy_id = $2 AND status = 'collected'
       ORDER BY updated_at DESC
       LIMIT 1`,
      [req.user.id, pharmacyId]
    );
    if (collectedRes.rows.length === 0) {
      return res.status(403).json({
        error: 'Only customers with a collected reservation at this pharmacy can submit a review',
      });
    }

    const { rows } = await query(
      `INSERT INTO pharmacy_reviews (pharmacy_id, customer_id, reservation_id, rating, comment)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [pharmacyId, req.user.id, collectedRes.rows[0].id, rating, comment]
    );

    return res.status(201).json({ review: rows[0] });
  } catch (err) {
    return next(err);
  }
}

// ============================================================================
// REPORT A PHARMACY (AUTO-SUSPEND AT 3 OPEN COMPLAINTS)
// ============================================================================

export async function reportPharmacy(req, res, next) {
  try {
    const pharmacyId = Number(req.params.pharmacyId);
    const reason = String(req.body?.reason || '').trim();
    const details = String(req.body?.details || '').trim();

    if (!reason) {
      return res.status(400).json({ error: 'Complaint reason is required' });
    }

    const result = await withTransaction(async (client) => {
      const phRes = await client.query(
        `SELECT id, owner_id, name, status FROM pharmacies WHERE id = $1 FOR UPDATE`,
        [pharmacyId]
      );
      if (phRes.rows.length === 0) {
        throw Object.assign(new Error('Pharmacy not found'), { status: 404 });
      }
      const pharmacy = phRes.rows[0];

      const compRes = await client.query(
        `INSERT INTO pharmacy_complaints (pharmacy_id, customer_id, reason, details, status)
         VALUES ($1, $2, $3, $4, 'open')
         RETURNING *`,
        [pharmacyId, req.user.id, reason, details || null]
      );

      const countRes = await client.query(
        `SELECT COUNT(*)::int AS open_count
         FROM pharmacy_complaints
         WHERE pharmacy_id = $1 AND status = 'open'`,
        [pharmacyId]
      );
      const openComplaints = countRes.rows[0].open_count;
      let autoSuspended = false;

      const adminRes = await client.query(`SELECT id FROM users WHERE role = 'admin'`);
      for (const admin of adminRes.rows) {
        await client.query(
          `INSERT INTO notifications (user_id, title, message, type)
           VALUES ($1, $2, $3, 'warning')`,
          [
            admin.id,
            `Customer report: ${pharmacy.name}`,
            `Reason: ${reason}${details ? ` — ${details}` : ''} (${openComplaints} open report${openComplaints === 1 ? '' : 's'})`,
          ]
        );
      }

      if (openComplaints >= 3 && pharmacy.status !== 'suspended') {
        autoSuspended = true;
        const autoUntil = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
        await client.query(
          `UPDATE pharmacies
           SET status = 'suspended', suspended_until = $2, suspension_reason = $3, updated_at = NOW()
           WHERE id = $1`,
          [pharmacyId, autoUntil, `Reached ${openComplaints} open customer complaints`]
        );
        await client.query(
          `UPDATE users
           SET status = 'suspended', suspended_until = $2, suspension_reason = $3, updated_at = NOW()
           WHERE id = $1`,
          [pharmacy.owner_id, autoUntil, `Reached ${openComplaints} open customer complaints`]
        );

        await client.query(
          `INSERT INTO audit_log (actor_id, action, entity_type, entity_id, target, reason, details)
           VALUES ($1, 'PHARMACY_AUTO_SUSPENDED', 'pharmacies', $2, $3, $4, $5)`,
          [
            req.user.id,
            pharmacyId,
            `pharmacy:${pharmacyId}`,
            `Reached ${openComplaints} open customer complaints`,
            JSON.stringify({ openComplaints, latestReason: reason }),
          ]
        );

        await client.query(
          `INSERT INTO notifications (user_id, title, message, type)
           VALUES ($1, $2, $3, 'warning')`,
          [
            pharmacy.owner_id,
            `Pharmacy suspended: ${pharmacy.name}`,
            `${pharmacy.name} was automatically suspended after reaching ${openComplaints} open customer complaints and is pending admin review.`,
          ]
        );

        const adminRes = await client.query(`SELECT id FROM users WHERE role = 'admin'`);
        for (const admin of adminRes.rows) {
          await client.query(
            `INSERT INTO notifications (user_id, title, message, type)
             VALUES ($1, $2, $3, 'warning')`,
            [
              admin.id,
              `Auto-suspended pharmacy: ${pharmacy.name}`,
              `${pharmacy.name} reached ${openComplaints} open complaints and requires admin review.`,
            ]
          );
        }
      }

      return {
        complaint: compRes.rows[0],
        openComplaints,
        autoSuspended,
      };
    });

    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
}

// ============================================================================
// MEDICINE REMINDERS
// ============================================================================

export async function getCustomerReminders(req, res, next) {
  try {
    const { rows } = await query(
      `SELECT * FROM medicine_reminders WHERE customer_id = $1 ORDER BY created_at DESC`,
      [req.user.id]
    );
    return res.json({ reminders: rows });
  } catch (err) {
    return next(err);
  }
}

export async function createMedicineReminder(req, res, next) {
  try {
    const {
      medicineName,
      dosage = '1 tablet',
      reminderTime = '09:00',
      reminderTimes,
      totalDays = 7,
      notifyEmail = true,
    } = req.body || {};

    if (!String(medicineName || '').trim()) {
      return res.status(400).json({ error: 'medicineName is required' });
    }
    const days = Math.max(1, Number.parseInt(totalDays, 10) || 7);
    const shouldNotifyEmail = Boolean(notifyEmail);

    const rawTimes = Array.isArray(reminderTimes) && reminderTimes.length > 0
      ? reminderTimes
      : [reminderTime];
    const uniqueTimes = [...new Set(
      rawTimes.map((t) => String(t || '').trim()).filter(Boolean)
    )];
    if (uniqueTimes.length === 0) {
      uniqueTimes.push('09:00');
    }

    const created = [];
    for (const timeStr of uniqueTimes) {
      const { rows } = await query(
        `INSERT INTO medicine_reminders (
           customer_id, medicine_name, dosage, reminder_time, total_days, days_remaining, notify_email
         )
         VALUES ($1, $2, $3, $4, $5, $5, $6)
         RETURNING *`,
        [req.user.id, medicineName.trim(), dosage.trim(), timeStr, days, shouldNotifyEmail]
      );
      created.push(rows[0]);
    }

    return res.status(201).json({ reminder: created[0], reminders: created });
  } catch (err) {
    return next(err);
  }
}

export async function updateMedicineReminder(req, res, next) {
  try {
    const reminderId = Number(req.params.id);
    const { reminderTime, dosage, notifyEmail, isActive } = req.body || {};

    const existing = await query(
      `SELECT * FROM medicine_reminders WHERE id = $1`,
      [reminderId]
    );
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Reminder not found' });
    }
    if (existing.rows[0].customer_id !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const cur = existing.rows[0];
    const nextTime = reminderTime !== undefined ? String(reminderTime).trim() : cur.reminder_time;
    if (!nextTime) {
      return res.status(400).json({ error: 'reminderTime cannot be empty' });
    }
    const nextDosage = dosage !== undefined ? String(dosage).trim() || cur.dosage : cur.dosage;
    const nextNotifyEmail = notifyEmail !== undefined ? Boolean(notifyEmail) : cur.notify_email;
    const nextActive = isActive !== undefined ? Boolean(isActive) : cur.is_active;

    // If the user changed the reminder time to a time later today, allow it to trigger today
    const now = new Date();
    const currentHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const timeChanged = nextTime !== cur.reminder_time;
    const shouldResetToday = timeChanged && nextTime >= currentHHMM;

    const { rows } = await query(
      `UPDATE medicine_reminders
       SET reminder_time = $1,
           dosage = $2,
           notify_email = $3,
           is_active = $4,
           last_notified_date = CASE WHEN $5 THEN NULL ELSE last_notified_date END,
           acknowledged_at = CASE WHEN $6 THEN NULL ELSE acknowledged_at END,
           escalated_at = CASE WHEN $6 THEN NULL ELSE escalated_at END
       WHERE id = $7 AND customer_id = $8
       RETURNING *`,
      [nextTime, nextDosage, nextNotifyEmail, nextActive, shouldResetToday, timeChanged, reminderId, req.user.id]
    );

    return res.json({ reminder: rows[0] });
  } catch (err) {
    return next(err);
  }
}

export async function deleteMedicineReminder(req, res, next) {
  try {
    const reminderId = Number(req.params.id);
    const { rows } = await query(`SELECT customer_id FROM medicine_reminders WHERE id = $1`, [
      reminderId,
    ]);
    if (rows.length === 0) return res.status(404).json({ error: 'Reminder not found' });
    if (rows[0].customer_id !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    await query(`DELETE FROM medicine_reminders WHERE id = $1`, [reminderId]);
    return res.json({ deleted: true });
  } catch (err) {
    return next(err);
  }
}

export async function triggerCustomerReminders(req, res, next) {
  try {
    const result = await dispatchDueMedicineReminders({ customerId: req.user.id });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
}

export async function acknowledgeMedicineReminder(req, res, next) {
  try {
    const reminderId = Number(req.params.id);
    const { rows } = await query(
      `UPDATE medicine_reminders
       SET acknowledged_at = NOW()
       WHERE id = $1 AND customer_id = $2
       RETURNING *`,
      [reminderId, req.user.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Reminder not found' });
    if (rows[0].last_notification_id) {
      await query(`UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2`, [
        rows[0].last_notification_id,
        req.user.id,
      ]);
    }
    return res.json({ reminder: rows[0] });
  } catch (err) {
    return next(err);
  }
}

export async function escalateMedicineReminder(req, res, next) {
  try {
    const reminderId = Number(req.params.id);
    const result = await escalateMissedReminders({
      customerId: req.user.id,
      reminderId,
      force: true,
    });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
}

export async function getFamilyContacts(req, res, next) {
  try {
    const [contactsRes, logsRes] = await Promise.all([
      query(
        `SELECT * FROM customer_family_contacts WHERE customer_id = $1 ORDER BY id ASC`,
        [req.user.id]
      ),
      query(
        `SELECT * FROM reminder_escalation_logs WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 20`,
        [req.user.id]
      ),
    ]);
    return res.json({
      contacts: contactsRes.rows,
      escalationLogs: logsRes.rows,
    });
  } catch (err) {
    return next(err);
  }
}

export async function addFamilyContact(req, res, next) {
  try {
    const { name, relation = '', phone, email = '', notifyWhatsapp = true, notifyEmail = true } =
      req.body || {};
    const trimmedName = String(name || '').trim();
    const trimmedPhone = String(phone || '').trim();
    const trimmedEmail = String(email || '').trim();

    if (!trimmedName || !trimmedPhone) {
      return res.status(400).json({ error: 'Family member name and phone number are required' });
    }

    const { rows } = await query(
      `INSERT INTO customer_family_contacts
         (customer_id, name, relation, phone, email, notify_whatsapp, notify_email)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [
        req.user.id,
        trimmedName,
        String(relation || '').trim() || null,
        trimmedPhone,
        trimmedEmail || null,
        Boolean(notifyWhatsapp),
        Boolean(notifyEmail),
      ]
    );
    return res.status(201).json({ contact: rows[0] });
  } catch (err) {
    return next(err);
  }
}

export async function deleteFamilyContact(req, res, next) {
  try {
    const contactId = Number(req.params.id);
    const { rows } = await query(
      `DELETE FROM customer_family_contacts WHERE id = $1 AND customer_id = $2 RETURNING id`,
      [contactId, req.user.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Contact not found' });
    return res.json({ deleted: true });
  } catch (err) {
    return next(err);
  }
}
