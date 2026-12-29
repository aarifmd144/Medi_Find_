/**
 * Sends a Delivery OTP SMS via Fast2SMS (India) or Twilio when configured in .env.
 * Falls back to a clear server log when no SMS gateway credentials are present.
 */
export async function sendDeliveryOtpSms({ phone, pickupCode, otp, pharmacyName }) {
  const cleanPhone = String(phone || '').trim();
  if (!cleanPhone || !otp) {
    return { sent: false, reason: 'missing_phone_or_otp' };
  }

  const message = `MediFind: Your Delivery OTP for order ${pickupCode} (${pharmacyName}) is ${otp}. Share this only with the delivery person.`;

  const fast2smsKey = process.env.FAST2SMS_API_KEY;
  if (fast2smsKey) {
    const digitsOnly = cleanPhone.replace(/\D/g, '').slice(-10);
    try {
      const resp = await fetch('https://www.fast2sms.com/dev/bulkV2', {
        method: 'POST',
        headers: {
          authorization: fast2smsKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          route: 'q',
          message,
          language: 'english',
          flash: 0,
          numbers: digitsOnly,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data.return !== false) {
        return { sent: true, provider: 'fast2sms', data };
      }
      console.warn('[SMS Fast2SMS failed]', data);
      return { sent: false, provider: 'fast2sms', error: data.message || 'Fast2SMS error' };
    } catch (err) {
      console.warn('[SMS Fast2SMS error]', err.message);
      return { sent: false, provider: 'fast2sms', error: err.message };
    }
  }

  const sid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const fromNumber = process.env.TWILIO_FROM_NUMBER;
  if (sid && authToken && fromNumber) {
    const toE164 = cleanPhone.startsWith('+') ? cleanPhone : `+91${cleanPhone.replace(/\D/g, '').slice(-10)}`;
    try {
      const auth = Buffer.from(`${sid}:${authToken}`).toString('base64');
      const body = new URLSearchParams({
        To: toE164,
        From: fromNumber,
        Body: message,
      });
      const resp = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok) {
        return { sent: true, provider: 'twilio', sid: data.sid };
      }
      console.warn('[SMS Twilio failed]', data);
      return { sent: false, provider: 'twilio', error: data.message || 'Twilio error' };
    } catch (err) {
      console.warn('[SMS Twilio error]', err.message);
      return { sent: false, provider: 'twilio', error: err.message };
    }
  }

  console.info(`[SMS Simulated - configure FAST2SMS_API_KEY or TWILIO_* in backend/.env] To: ${cleanPhone} | ${message}`);
  return { sent: false, provider: 'simulated', reason: 'no_sms_credentials' };
}
