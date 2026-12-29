import nodemailer from 'nodemailer';

function getTransporter() {
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!user || !pass) return null;

  const host = process.env.SMTP_HOST || 'smtp.gmail.com';
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
  });
}

const DEMO_OR_NON_ROUTABLE_DOMAINS = ['@medifind.in', '@example.com', '@example.org', '@example.net'];
const DEMO_OR_NON_ROUTABLE_TLDS = ['.local', '.test', '.invalid', '.localhost'];

export function isDemoOrNonRoutableEmail(email) {
  const normalized = String(email || '').trim().toLowerCase();
  if (!normalized.includes('@')) return false;
  return (
    DEMO_OR_NON_ROUTABLE_DOMAINS.some((domain) => normalized.endsWith(domain)) ||
    DEMO_OR_NON_ROUTABLE_TLDS.some((tld) => normalized.endsWith(tld))
  );
}

export async function sendMail({ to, subject, text, html }) {
  const recipient = String(to || '').trim();
  if (!recipient) {
    return { sent: false, reason: 'missing_recipient' };
  }

  const isTestEnv = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
  const isDemoDomain = isDemoOrNonRoutableEmail(recipient) && process.env.ALLOW_DEMO_EMAILS !== 'true';
  if (isTestEnv || isDemoDomain) {
    return { sent: false, provider: 'skipped', reason: isTestEnv ? 'test_env' : 'demo_recipient' };
  }

  const fromEmail =
    process.env.SMTP_FROM ||
    (process.env.SMTP_USER ? `MediFind <${process.env.SMTP_USER}>` : 'MediFind <alerts@medifind.in>');

  const transporter = getTransporter();
  if (transporter) {
    try {
      const info = await transporter.sendMail({
        from: fromEmail,
        to: recipient,
        subject,
        text,
        html: html || undefined,
      });
      return { sent: true, provider: 'smtp', messageId: info.messageId };
    } catch (err) {
      console.warn('[Email SMTP failed]', err.message);
      return { sent: false, provider: 'smtp', error: err.message };
    }
  }

  const resendKey = process.env.RESEND_API_KEY;
  if (resendKey) {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [recipient],
          subject,
          text,
          html: html || undefined,
        }),
      });
      if (resp.ok) {
        return { sent: true, provider: 'resend' };
      }
      return { sent: false, provider: 'resend', error: `HTTP ${resp.status}` };
    } catch (err) {
      return { sent: false, provider: 'resend', error: err.message };
    }
  }

  console.info(
    `[Email Pending SMTP Config - set SMTP_USER & SMTP_PASS in backend/.env] To: ${recipient} | Subject: ${subject} | ${text}`
  );
  return { sent: false, provider: 'unconfigured', reason: 'smtp_not_configured' };
}

export async function sendDeliveryOtpEmail({ email, customerName, pickupCode, otp, pharmacyName }) {
  if (!email || !otp) {
    return { sent: false, reason: 'missing_email_or_otp' };
  }
  const subject = `MediFind Delivery OTP for Order ${pickupCode}`;
  const text = `Hi ${customerName || 'Customer'},\n\nYour home delivery order ${pickupCode} from ${pharmacyName} has been placed.\n\nYour 6-digit Delivery OTP is: ${otp}\n\nPlease share this OTP only with the delivery person when receiving your medicines.\n\n— MediFind`;
  const html = `
    <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 10px;">
      <h2 style="color: #0f766e; margin-top: 0;">MediFind Delivery OTP</h2>
      <p>Hi ${customerName || 'Customer'},</p>
      <p>Your home delivery order <strong>${pickupCode}</strong> from <strong>${pharmacyName}</strong> has been placed.</p>
      <div style="margin: 20px 0; padding: 14px; text-align: center; border: 2px dashed #0f766e; border-radius: 8px; font-size: 28px; font-weight: 800; letter-spacing: 6px; color: #0f766e;">
        ${otp}
      </div>
      <p style="font-size: 13px; color: #475569;">Share this 6-digit OTP only with the delivery person when receiving your order.</p>
    </div>
  `;
  return sendMail({ to: email, subject, text, html });
}

export async function sendVerificationEmail({ email, fullName, verifyUrl }) {
  if (!email || !verifyUrl) {
    return { sent: false, reason: 'missing_email_or_url' };
  }
  const subject = 'Verify your MediFind email address';
  const text = `Hi ${fullName || 'there'},\n\nPlease verify your email address to activate your MediFind login:\n${verifyUrl}\n\nThis link expires in 24 hours.\n\n— MediFind`;
  const html = `
    <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 10px;">
      <h2 style="color: #0f766e; margin-top: 0;">Verify your email</h2>
      <p>Hi ${fullName || 'there'},</p>
      <p>Click the button below to verify your email address and sign in to MediFind:</p>
      <p style="margin: 24px 0;">
        <a href="${verifyUrl}" style="background-color: #0f766e; color: #ffffff; padding: 12px 20px; border-radius: 8px; text-decoration: none; font-weight: 600;">
          Verify Email Address
        </a>
      </p>
      <p style="font-size: 12px; color: #64748b; word-break: break-all;">Or copy this link: ${verifyUrl}</p>
      <p style="font-size: 12px; color: #64748b;">This link expires in 24 hours.</p>
    </div>
  `;
  return sendMail({ to: email, subject, text, html });
}

export async function sendPasswordResetEmail({ email, fullName, resetUrl }) {
  if (!email || !resetUrl) {
    return { sent: false, reason: 'missing_email_or_url' };
  }
  const subject = 'Reset your MediFind password';
  const text = `Hi ${fullName || 'there'},\n\nWe received a request to reset your MediFind password. Open this link to set a new password:\n${resetUrl}\n\nThis link expires in 1 hour. If you did not request this, you can safely ignore this email.\n\n— MediFind`;
  const html = `
    <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 10px;">
      <h2 style="color: #0f766e; margin-top: 0;">Reset your password</h2>
      <p>Hi ${fullName || 'there'},</p>
      <p>Click the button below to choose a new password for your MediFind account:</p>
      <p style="margin: 24px 0;">
        <a href="${resetUrl}" style="background-color: #0f766e; color: #ffffff; padding: 12px 20px; border-radius: 8px; text-decoration: none; font-weight: 600;">
          Reset Password
        </a>
      </p>
      <p style="font-size: 12px; color: #64748b; word-break: break-all;">Or copy this link: ${resetUrl}</p>
      <p style="font-size: 12px; color: #64748b;">This link expires in 1 hour. If you didn't request a password reset, ignore this email.</p>
    </div>
  `;
  return sendMail({ to: email, subject, text, html });
}

export async function sendMedicineReminderEmail({
  email,
  customerName,
  medicineName,
  dosage,
  reminderTime,
  daysRemaining,
}) {
  if (!email) {
    return { sent: false, reason: 'missing_email' };
  }
  const subject = `MediFind Medicine Reminder: ${medicineName} (${reminderTime})`;
  const text = `Hi ${customerName || 'Customer'},\n\nIt's time to take your medicine:\n• Medicine: ${medicineName}\n• Dosage: ${dosage}\n• Scheduled Time: ${reminderTime}\n• Days Remaining: ${daysRemaining}\n\nStay healthy!\n— MediFind`;
  const html = `
    <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 10px;">
      <h2 style="color: #0f766e; margin-top: 0;">Daily Medicine Reminder</h2>
      <p>Hi ${customerName || 'Customer'},</p>
      <p>It's time to take your scheduled medicine:</p>
      <ul style="line-height: 1.7;">
        <li><strong>Medicine:</strong> ${medicineName}</li>
        <li><strong>Dosage:</strong> ${dosage}</li>
        <li><strong>Time:</strong> ${reminderTime}</li>
        <li><strong>Days remaining:</strong> ${daysRemaining}</li>
      </ul>
      <p style="font-size: 13px; color: #475569;">— MediFind</p>
    </div>
  `;
  return sendMail({ to: email, subject, text, html });
}
