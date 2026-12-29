import { createRequire } from 'module';
import { query } from '../config/db.js';

const require = createRequire(import.meta.url);
const webpush = require('web-push');

let vapidConfigured = false;

function ensureVapidConfigured() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || 'mailto:alerts@medifind.in';
  if (!publicKey || !privateKey) return false;
  if (!vapidConfigured) {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    vapidConfigured = true;
  }
  return true;
}

export function getVapidPublicKey() {
  return process.env.VAPID_PUBLIC_KEY || '';
}

export async function savePushSubscription(userId, subscription) {
  const endpoint = String(subscription?.endpoint || '').trim();
  const p256dh = String(subscription?.keys?.p256dh || '').trim();
  const auth = String(subscription?.keys?.auth || '').trim();
  if (!endpoint || !p256dh || !auth) {
    throw new Error('Invalid push subscription payload');
  }
  await query(
    `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, updated_at)
     VALUES ($1, $2, $3, $4, NOW())
     ON CONFLICT (endpoint)
     DO UPDATE SET user_id = EXCLUDED.user_id,
                   p256dh = EXCLUDED.p256dh,
                   auth = EXCLUDED.auth,
                   updated_at = NOW()`,
    [userId, endpoint, p256dh, auth]
  );
  return { saved: true };
}

export async function sendPushToUser(userId, { title, body, tag, url = '/' }) {
  if (process.env.NODE_ENV === 'test' || process.env.VITEST) {
    return { sent: 0, skipped: true };
  }
  if (!ensureVapidConfigured()) {
    return { sent: 0, reason: 'vapid_not_configured' };
  }

  const { rows } = await query(
    `SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = $1`,
    [userId]
  );
  if (rows.length === 0) {
    return { sent: 0, reason: 'no_subscriptions' };
  }

  const payload = JSON.stringify({
    title: title || 'MediFind',
    body: body || '',
    tag: tag || 'medifind-notification',
    url,
  });

  let sent = 0;
  for (const sub of rows) {
    try {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        },
        payload
      );
      sent += 1;
    } catch (err) {
      if (err?.statusCode === 404 || err?.statusCode === 410) {
        await query(`DELETE FROM push_subscriptions WHERE id = $1`, [sub.id]);
      } else {
        console.warn('[Web Push failed]', err?.statusCode || err?.message);
      }
    }
  }
  return { sent };
}
