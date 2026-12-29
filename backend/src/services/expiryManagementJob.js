import path from 'path';
import { fileURLToPath } from 'url';
import { pool, withTransaction } from '../config/db.js';
import { sendMail } from './emailService.js';

/**
 * Daily / periodic job:
 * 1. Marks any batch with expiry_date <= CURRENT_DATE as status = 'expired'.
 * 2. Sends per-pharmacy near-expiry notifications & emails using each pharmacy's
 *    own `expiry_alert_days` preference (fallback 30/60/90 tiers).
 * 3. Sends per-pharmacy low-stock notifications & emails using each pharmacy's
 *    `low_stock_alert_threshold`.
 */
export async function markExpiredAndAlertNearExpiry() {
  const { expiredMarked, alertsCreated, lowStockAlertsCreated, emailQueue } = await withTransaction(
    async (client) => {
      const expiredRes = await client.query(
        `UPDATE pharmacy_stock
         SET status = 'expired', updated_at = NOW()
         WHERE expiry_date <= CURRENT_DATE AND status <> 'expired'
         RETURNING id, pharmacy_id, medicine_id, batch_no, expiry_date`
      );

      const { rows: nearRows } = await client.query(
        `SELECT ps.id, ps.pharmacy_id, ps.medicine_id, ps.batch_no, ps.quantity,
                ps.expiry_date, ps.expiry_alert_tier,
                (ps.expiry_date - CURRENT_DATE) AS days_remaining,
                p.owner_id, p.name AS pharmacy_name,
                COALESCE(p.expiry_alert_days, 30) AS expiry_alert_days,
                COALESCE(p.email_alerts_enabled, TRUE) AS email_alerts_enabled,
                u.email AS owner_email, u.full_name AS owner_name,
                m.name AS medicine_name
         FROM pharmacy_stock ps
         JOIN pharmacies p ON p.id = ps.pharmacy_id
         JOIN users u ON u.id = p.owner_id
         JOIN medicines m ON m.id = ps.medicine_id
         WHERE ps.status = 'active'
           AND ps.quantity > 0
           AND ps.expiry_date > CURRENT_DATE
           AND ps.expiry_date <= CURRENT_DATE + (GREATEST(COALESCE(p.expiry_alert_days, 30), 90) || ' days')::interval`
      );

      const pendingEmails = new Map();
      const ensureBucket = (row) => {
        if (!pendingEmails.has(row.pharmacy_id)) {
          pendingEmails.set(row.pharmacy_id, {
            pharmacyName: row.pharmacy_name,
            ownerEmail: row.owner_email,
            ownerName: row.owner_name,
            emailAlertsEnabled: Boolean(row.email_alerts_enabled),
            expiryAlertDays: Number(row.expiry_alert_days) || 30,
            nearExpiry: [],
            lowStock: [],
          });
        }
        return pendingEmails.get(row.pharmacy_id);
      };

      let createdExpiryAlerts = 0;
      for (const row of nearRows) {
        const days = Number(row.days_remaining);
        const ownerWindow = Number(row.expiry_alert_days) || 30;
        const tier = days <= ownerWindow ? ownerWindow : days <= 60 ? 60 : 90;
        if (row.expiry_alert_tier !== null && Number(row.expiry_alert_tier) <= tier) {
          continue;
        }

        const suggestedAction =
          days <= ownerWindow
            ? 'Return to supplier or apply 25% discount'
            : days <= 60
              ? 'Apply 15% discount & move fast'
              : 'Move fast (prioritize FEFO display)';

        await client.query(
          `INSERT INTO notifications (user_id, title, message, type)
           VALUES ($1, $2, $3, 'warning')`,
          [
            row.owner_id,
            `Near-expiry alert (${tier}d): ${row.medicine_name}`,
            `Batch ${row.batch_no} (${row.quantity} units) at ${row.pharmacy_name} expires in ${days} days. Suggested action: ${suggestedAction}.`,
          ]
        );

        await client.query(
          `UPDATE pharmacy_stock SET expiry_alert_tier = $1 WHERE id = $2`,
          [tier, row.id]
        );
        createdExpiryAlerts += 1;

        if (days <= ownerWindow && row.email_alerts_enabled) {
          ensureBucket(row).nearExpiry.push({
            medicineName: row.medicine_name,
            batchNo: row.batch_no,
            quantity: Number(row.quantity),
            daysRemaining: days,
          });
        }
      }

      const { rows: lowRows } = await client.query(
        `SELECT ps.id, ps.pharmacy_id, ps.batch_no, ps.quantity,
                COALESCE(ps.low_stock_threshold, p.low_stock_alert_threshold, 10) AS threshold,
                p.owner_id, p.name AS pharmacy_name,
                COALESCE(p.expiry_alert_days, 30) AS expiry_alert_days,
                COALESCE(p.email_alerts_enabled, TRUE) AS email_alerts_enabled,
                u.email AS owner_email, u.full_name AS owner_name,
                m.name AS medicine_name
         FROM pharmacy_stock ps
         JOIN pharmacies p ON p.id = ps.pharmacy_id
         JOIN users u ON u.id = p.owner_id
         JOIN medicines m ON m.id = ps.medicine_id
         WHERE ps.status = 'active'
           AND ps.expiry_date > CURRENT_DATE
           AND ps.quantity <= COALESCE(ps.low_stock_threshold, p.low_stock_alert_threshold, 10)
           AND (ps.low_stock_alerted_at IS NULL OR ps.low_stock_alerted_at < NOW() - INTERVAL '24 hours')`
      );

      let createdLowAlerts = 0;
      for (const row of lowRows) {
        await client.query(
          `INSERT INTO notifications (user_id, title, message, type)
           VALUES ($1, $2, $3, 'warning')`,
          [
            row.owner_id,
            `Low-stock alert: ${row.medicine_name}`,
            `Batch ${row.batch_no} at ${row.pharmacy_name} has only ${row.quantity} units left (threshold: ${row.threshold}).`,
          ]
        );
        await client.query(
          `UPDATE pharmacy_stock SET low_stock_alerted_at = NOW() WHERE id = $1`,
          [row.id]
        );
        createdLowAlerts += 1;

        if (row.email_alerts_enabled) {
          ensureBucket(row).lowStock.push({
            medicineName: row.medicine_name,
            batchNo: row.batch_no,
            quantity: Number(row.quantity),
            threshold: Number(row.threshold),
          });
        }
      }

      return {
        expiredMarked: expiredRes.rowCount,
        alertsCreated: createdExpiryAlerts,
        lowStockAlertsCreated: createdLowAlerts,
        emailQueue: [...pendingEmails.values()],
      };
    }
  );

  let emailsSent = 0;
  for (const bucket of emailQueue) {
    if (!bucket.emailAlertsEnabled || !bucket.ownerEmail) continue;
    if (bucket.nearExpiry.length === 0 && bucket.lowStock.length === 0) continue;

    const lines = [`Hello ${bucket.ownerName || 'Pharmacy Owner'},`, '', `Stock & Expiry Alert Summary for ${bucket.pharmacyName}:`];
    if (bucket.nearExpiry.length > 0) {
      lines.push('', `Near-Expiry Batches (within ${bucket.expiryAlertDays} days):`);
      for (const item of bucket.nearExpiry) {
        lines.push(`• ${item.medicineName} (Batch ${item.batchNo}) — ${item.quantity} units left, expires in ${item.daysRemaining} days`);
      }
    }
    if (bucket.lowStock.length > 0) {
      lines.push('', 'Low-Stock Batches:');
      for (const item of bucket.lowStock) {
        lines.push(`• ${item.medicineName} (Batch ${item.batchNo}) — ${item.quantity} units left (threshold: ${item.threshold})`);
      }
    }
    lines.push('', 'Please review and restock or discount items in your MediFind Owner Dashboard.');

    const res = await sendMail({
      to: bucket.ownerEmail,
      subject: `MediFind Alert: ${bucket.pharmacyName} (${bucket.nearExpiry.length} near-expiry, ${bucket.lowStock.length} low-stock)`,
      text: lines.join('\n'),
    });
    if (res?.sent) emailsSent += 1;
  }

  return {
    expiredMarked,
    alertsCreated,
    lowStockAlertsCreated,
    emailsSent,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  markExpiredAndAlertNearExpiry()
    .then(async (res) => {
      console.log('Expiry management job complete:', res);
      await pool.end();
    })
    .catch(async (err) => {
      console.error('Expiry management job failed:', err);
      await pool.end();
      process.exit(1);
    });
}
