import path from 'path';
import { fileURLToPath } from 'url';
import { pool, query, withTransaction } from '../config/db.js';
import { sendMail, sendMedicineReminderEmail } from './emailService.js';
import { sendPushToUser } from './pushService.js';

function normalizePhoneDigits(phone) {
  return String(phone || '').replace(/[^\d]/g, '');
}

async function sendWhatsAppAlert({ phone, message }) {
  const token = process.env.WHATSAPP_CLOUD_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const digits = normalizePhoneDigits(phone);
  const waLink = digits ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}` : null;

  if (!token || !phoneNumberId || !digits) {
    return { status: 'ready_wa_link', waLink };
  }

  try {
    const res = await fetch(`https://graph.facebook.com/v20.0/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: digits,
        type: 'text',
        text: { body: message },
      }),
    });
    return { status: res.ok ? 'sent' : 'failed', waLink };
  } catch {
    return { status: 'failed', waLink };
  }
}

async function sendEmailAlert({ email, subject, message }) {
  if (!email) {
    return { status: 'logged_pending_smtp' };
  }

  const result = await sendMail({
    to: email,
    subject,
    text: message,
  });

  if (result.sent) return { status: 'sent' };
  if (result.reason === 'demo_recipient') return { status: 'skipped_demo' };
  if (result.reason === 'smtp_not_configured') return { status: 'logged_pending_smtp' };
  return { status: 'failed' };
}

/**
 * Dispatch daily in-app notifications for active medicine reminders
 * that have days_remaining > 0 and have not yet been notified today.
 */
export async function dispatchDueMedicineReminders({
  customerId = null,
  onlyAtDueTime = false,
} = {}) {
  const now = new Date();
  const currentHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  const dispatchResult = await withTransaction(async (client) => {
    const params = [];
    let customerFilter = '';
    if (customerId) {
      params.push(customerId);
      customerFilter = `AND customer_id = $1`;
    }

    const { rows: due } = await client.query(
      `SELECT *
       FROM medicine_reminders
       WHERE is_active = TRUE
         AND days_remaining > 0
         AND (last_notified_date IS NULL OR last_notified_date < CURRENT_DATE)
         ${customerFilter}
       FOR UPDATE`,
      params
    );

    let sentCount = 0;
    const dispatchedRows = [];
    for (const rem of due) {
      if (onlyAtDueTime && rem.reminder_time) {
        const [rH, rM] = String(rem.reminder_time).split(':').map(Number);
        if (Number.isFinite(rH) && Number.isFinite(rM)) {
          const remMinutes = rH * 60 + rM;
          const nowMinutes = now.getHours() * 60 + now.getMinutes();
          const diff = nowMinutes - remMinutes;
          if (diff < 0 || diff > 5) {
            continue;
          }
        } else if (String(rem.reminder_time) > currentHHMM) {
          continue;
        }
      }
      const notifRes = await client.query(
        `INSERT INTO notifications (user_id, title, message, type)
         VALUES ($1, $2, $3, 'info')
         RETURNING id`,
        [
          rem.customer_id,
          `Medicine Reminder (${rem.reminder_time}): ${rem.medicine_name}`,
          `Time to take ${rem.medicine_name} (${rem.dosage}). ${rem.days_remaining - 1} day(s) remaining in your course.`,
        ]
      );

      const nextDays = rem.days_remaining - 1;
      await client.query(
        `UPDATE medicine_reminders
         SET days_remaining = $1,
             is_active = CASE WHEN $1 <= 0 THEN FALSE ELSE TRUE END,
             last_notified_date = CURRENT_DATE,
             last_notification_id = $2,
             last_notified_at = NOW(),
             acknowledged_at = NULL,
             escalated_at = NULL
         WHERE id = $3`,
        [nextDays, notifRes.rows[0].id, rem.id]
      );
      sentCount += 1;
      dispatchedRows.push(rem);
    }

    return { sentCount, dispatchedRows };
  });

  for (const rem of dispatchResult.dispatchedRows || []) {
    await sendPushToUser(rem.customer_id, {
      title: `Medicine Reminder (${rem.reminder_time}): ${rem.medicine_name}`,
      body: `Time to take ${rem.medicine_name} (${rem.dosage}). ${Math.max(0, rem.days_remaining - 1)} day(s) remaining.`,
      tag: `medifind-reminder-${rem.id}`,
      url: '/?tab=reservations',
    });

    if (rem.notify_email === false) continue;
    const { rows: uRows } = await query(`SELECT email, full_name FROM users WHERE id = $1`, [rem.customer_id]);
    const u = uRows[0];
    if (u?.email) {
      const emailRes = await sendMedicineReminderEmail({
        email: u.email,
        customerName: u.full_name,
        medicineName: rem.medicine_name,
        dosage: rem.dosage,
        reminderTime: rem.reminder_time,
        daysRemaining: Math.max(0, rem.days_remaining - 1),
      });
      if (!emailRes?.sent) {
        console.warn(`[Reminder Email skipped/failed] to=${u.email} medicine=${rem.medicine_name}`, emailRes);
      } else {
        console.info(`[Reminder Email sent] to=${u.email} medicine=${rem.medicine_name} time=${rem.reminder_time}`);
      }
    }
  }

  const escalationResult = await escalateMissedReminders({ customerId });
  return { sentCount: dispatchResult.sentCount, ...escalationResult };
}

/**
 * Escalate unacknowledged medicine reminders to family members via WhatsApp / Email.
 */
export async function escalateMissedReminders({
  customerId = null,
  reminderId = null,
  force = false,
} = {}) {
  const params = [];
  const clauses = [`r.acknowledged_at IS NULL`, `(n.id IS NULL OR n.is_read = FALSE)`];

  if (!force) {
    clauses.push(`r.escalated_at IS NULL`);
    clauses.push(`r.last_notified_at IS NOT NULL`);
    clauses.push(`NOW() - r.last_notified_at >= (r.escalate_after_minutes || ' minutes')::interval`);
  }
  if (customerId) {
    params.push(customerId);
    clauses.push(`r.customer_id = $${params.length}`);
  }
  if (reminderId) {
    params.push(reminderId);
    clauses.push(`r.id = $${params.length}`);
  }

  const { rows: missed } = await query(
    `SELECT r.*, u.full_name AS customer_name
     FROM medicine_reminders r
     JOIN users u ON u.id = r.customer_id
     LEFT JOIN notifications n ON n.id = r.last_notification_id
     WHERE ${clauses.join(' AND ')}`,
    params
  );

  let escalatedCount = 0;
  const alerts = [];

  for (const rem of missed) {
    const { rows: contacts } = await query(
      `SELECT * FROM customer_family_contacts WHERE customer_id = $1 ORDER BY id ASC`,
      [rem.customer_id]
    );

    if (contacts.length === 0) continue;

    const alertText = `MediFind Alert: ${rem.customer_name} has not seen/acknowledged their medicine reminder for ${rem.medicine_name} (${rem.dosage}) at ${rem.reminder_time}. Please remind them to take it.`;

    for (const c of contacts) {
      if (c.notify_whatsapp && c.phone) {
        const wa = await sendWhatsAppAlert({ phone: c.phone, message: alertText });
        await query(
          `INSERT INTO reminder_escalation_logs
             (reminder_id, customer_id, contact_name, contact_phone, contact_email, channel, status, message)
           VALUES ($1, $2, $3, $4, $5, 'whatsapp', $6, $7)`,
          [rem.id, rem.customer_id, c.name, c.phone, c.email || null, wa.status, alertText]
        );
        alerts.push({
          contactName: c.name,
          phone: c.phone,
          channel: 'whatsapp',
          status: wa.status,
          waLink: wa.waLink,
        });
      }

      if (c.notify_email && c.email) {
        const em = await sendEmailAlert({
          email: c.email,
          subject: `MediFind Alert: Missed Medicine Reminder (${rem.medicine_name})`,
          message: alertText,
        });
        await query(
          `INSERT INTO reminder_escalation_logs
             (reminder_id, customer_id, contact_name, contact_phone, contact_email, channel, status, message)
           VALUES ($1, $2, $3, $4, $5, 'email', $6, $7)`,
          [rem.id, rem.customer_id, c.name, c.phone, c.email, em.status, alertText]
        );
        alerts.push({
          contactName: c.name,
          email: c.email,
          channel: 'email',
          status: em.status,
        });
      }
    }

    await query(`UPDATE medicine_reminders SET escalated_at = NOW() WHERE id = $1`, [rem.id]);
    escalatedCount += 1;
  }

  return { escalatedCount, alerts };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  dispatchDueMedicineReminders()
    .then(async (res) => {
      console.log('Medicine reminders dispatch complete:', res);
      await pool.end();
    })
    .catch(async (err) => {
      console.error('Medicine reminders dispatch failed:', err);
      await pool.end();
      process.exit(1);
    });
}
