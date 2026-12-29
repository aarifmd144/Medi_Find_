import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { query, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import {
  isDemoOrNonRoutableEmail,
  sendPasswordResetEmail,
  sendVerificationEmail,
} from '../services/emailService.js';

const PUBLIC_ROLES = new Set(['customer', 'owner', 'supplier']);
const STRONG_PASSWORD_RE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function resolveFrontendBaseUrl(req) {
  const origin = req.headers?.origin;
  if (origin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
    return origin.replace(/\/+$/, '');
  }
  return String(env.frontendUrl || 'http://localhost:5173').replace(/\/+$/, '');
}

async function createAuthActionToken(client, userId, tokenType, expiresInterval) {
  await client.query(
    `UPDATE auth_action_tokens
     SET used_at = NOW()
     WHERE user_id = $1 AND token_type = $2 AND used_at IS NULL`,
    [userId, tokenType]
  );
  const rawToken = crypto.randomBytes(32).toString('hex');
  await client.query(
    `INSERT INTO auth_action_tokens (user_id, token_type, token_hash, expires_at)
     VALUES ($1, $2, $3, NOW() + $4::interval)`,
    [userId, tokenType, hashToken(rawToken), expiresInterval]
  );
  return rawToken;
}

function formatRoleUniqueId(role, createdAt, seqNum) {
  const prefix =
    role === 'customer' ? 'CUST' : role === 'owner' ? 'OWN' : role === 'supplier' ? 'SUP' : null;
  if (!prefix) return null;
  const dateObj = createdAt ? new Date(createdAt) : new Date();
  const day = String(dateObj.getDate()).padStart(2, '0');
  const seq = String(seqNum).padStart(2, '0');
  return `${prefix}-${day}-${seq}`;
}

// Login attempt throttling: max 5 failed attempts per email+ip within 15 minutes
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;
const failedLoginMap = new Map();

export function clearLoginThrottle() {
  failedLoginMap.clear();
}

function getThrottleKey(email, ip) {
  return `${email}|${ip || 'unknown'}`;
}

function checkLoginThrottle(email, ip) {
  const key = getThrottleKey(email, ip);
  const entry = failedLoginMap.get(key);
  if (!entry) return { blocked: false };
  if (Date.now() > entry.resetAt) {
    failedLoginMap.delete(key);
    return { blocked: false };
  }
  if (entry.count >= MAX_FAILED_ATTEMPTS) {
    const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - Date.now()) / 1000));
    return { blocked: true, retryAfterSec };
  }
  return { blocked: false };
}

function recordFailedLogin(email, ip) {
  const key = getThrottleKey(email, ip);
  const existing = failedLoginMap.get(key);
  if (!existing || Date.now() > existing.resetAt) {
    failedLoginMap.set(key, { count: 1, resetAt: Date.now() + LOGIN_WINDOW_MS });
  } else {
    existing.count += 1;
  }
}

function signAccessToken(user) {
  return jwt.sign(
    { id: user.id, role: user.role, status: user.status },
    env.jwtSecret,
    { expiresIn: '15m' }
  );
}

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function setAuthCookies(res, accessToken, refreshToken) {
  const isProd = env.nodeEnv === 'production';
  res.cookie('access_token', accessToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    maxAge: 15 * 60 * 1000,
    path: '/',
  });
  if (refreshToken) {
    res.cookie('refresh_token', refreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProd,
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: '/api/auth',
    });
  }
}

async function issueSessionTokens(client, user, res) {
  const accessToken = signAccessToken(user);
  const rawRefresh = crypto.randomBytes(40).toString('hex');
  const refreshHash = hashToken(rawRefresh);

  await client.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, NOW() + INTERVAL '7 days')`,
    [user.id, refreshHash]
  );

  setAuthCookies(res, accessToken, rawRefresh);
  return { accessToken, refreshToken: rawRefresh };
}

export async function register(req, res, next) {
  try {
    const {
      fullName,
      full_name,
      email,
      password,
      role = 'customer',
      phone = null,
      pharmacy = null,
      supplier = null,
    } = req.body;

    const resolvedName = (fullName || full_name || '').trim();
    const normalizedEmail = (email || '').trim().toLowerCase();

    if (!resolvedName || !normalizedEmail || !password) {
      return res.status(400).json({ error: 'fullName, email, and password are required' });
    }

    if (!EMAIL_RE.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address' });
    }

    const isTestEnv = env.nodeEnv === 'test' || Boolean(process.env.VITEST);
    const shouldRequireVerification = !isTestEnv || req.body?.requireEmailVerification === true;

    if (shouldRequireVerification && isDemoOrNonRoutableEmail(normalizedEmail)) {
      return res.status(400).json({
        error: 'Please enter a real, deliverable email address (demo/placeholder domains are not allowed).',
      });
    }

    if (!STRONG_PASSWORD_RE.test(password)) {
      return res.status(400).json({
        error:
          'Password must be at least 8 characters and include uppercase, lowercase, number, and special character',
      });
    }

    if (role === 'admin') {
      return res.status(403).json({ error: 'Self-registration as admin is not allowed' });
    }

    if (!PUBLIC_ROLES.has(role)) {
      return res.status(400).json({ error: 'Invalid role' });
    }

    const existing = await query('SELECT id FROM users WHERE email = $1', [normalizedEmail]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'Email is already registered' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const initialStatus = role === 'customer' ? 'active' : 'pending';
    const initialVerified = !shouldRequireVerification;

    const { user, accessToken, verificationToken } = await withTransaction(async (client) => {
      const userRes = await client.query(
        `INSERT INTO users (full_name, email, password_hash, role, status, phone, email_verified, email_verified_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, full_name, email, role, status, phone, email_verified, created_at`,
        [
          resolvedName,
          normalizedEmail,
          passwordHash,
          role,
          initialStatus,
          phone,
          initialVerified,
          initialVerified ? new Date() : null,
        ]
      );
      const created = userRes.rows[0];
      if (role === 'customer' || role === 'owner' || role === 'supplier') {
        const countRes = await client.query(
          `SELECT COUNT(*)::int AS cnt FROM users WHERE role = $1 AND id <= $2`,
          [role, created.id]
        );
        const generatedId = formatRoleUniqueId(role, created.created_at, countRes.rows[0].cnt);
        await client.query(`UPDATE users SET unique_id = $1 WHERE id = $2`, [generatedId, created.id]);
        created.unique_id = generatedId;
      }

      if (role === 'owner' && pharmacy?.name && pharmacy?.drugLicenceNo) {
        await client.query(
          `INSERT INTO pharmacies (owner_id, name, drug_licence_no, gstin, phone, address, city, latitude, longitude, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending')`,
          [
            created.id,
            pharmacy.name,
            pharmacy.drugLicenceNo,
            pharmacy.gstin || null,
            pharmacy.phone || phone || 'N/A',
            pharmacy.address || 'Pending address',
            pharmacy.city || 'Chennai',
            pharmacy.latitude ?? null,
            pharmacy.longitude ?? null,
          ]
        );
      }

      if (role === 'supplier' && supplier?.companyName && supplier?.drugLicenceNo) {
        await client.query(
          `INSERT INTO suppliers (user_id, company_name, drug_licence_no, gstin, phone, address, city, latitude, longitude, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending')`,
          [
            created.id,
            supplier.companyName,
            supplier.drugLicenceNo,
            supplier.gstin || null,
            supplier.phone || phone || 'N/A',
            supplier.address || 'Pending address',
            supplier.city || 'Chennai',
            supplier.latitude ?? null,
            supplier.longitude ?? null,
          ]
        );
      }

      await client.query(
        `INSERT INTO audit_log (actor_id, action, entity_type, entity_id, details, ip_address)
         VALUES ($1, 'USER_REGISTERED', 'users', $1, $2, $3)`,
        [created.id, JSON.stringify({ role, status: initialStatus, emailVerified: initialVerified }), req.ip || null]
      );

      if (shouldRequireVerification) {
        const rawVerifyToken = await createAuthActionToken(client, created.id, 'verify_email', '24 hours');
        return { user: created, accessToken: null, verificationToken: rawVerifyToken };
      }

      const tokens = await issueSessionTokens(client, created, res);
      return { user: created, accessToken: tokens.accessToken, verificationToken: null };
    });

    if (verificationToken) {
      const verifyUrl = `${resolveFrontendBaseUrl(req)}/verify-email?token=${verificationToken}`;
      const mailResult = await sendVerificationEmail({
        email: user.email,
        fullName: user.full_name,
        verifyUrl,
      });

      return res.status(201).json({
        requiresEmailVerification: true,
        emailSent: Boolean(mailResult?.sent),
        message: mailResult?.sent
          ? 'Account created! We sent a verification link to your email. Verify your email before signing in.'
          : 'Account created! Please verify your email before signing in.',
        user: {
          id: user.id,
          uniqueId: user.unique_id || null,
          fullName: user.full_name,
          email: user.email,
          role: user.role,
          status: user.status,
          phone: user.phone,
          emailVerified: false,
        },
      });
    }

    return res.status(201).json({
      token: accessToken,
      user: {
        id: user.id,
        uniqueId: user.unique_id || null,
        fullName: user.full_name,
        email: user.email,
        role: user.role,
        status: user.status,
        phone: user.phone,
        emailVerified: true,
      },
    });
  } catch (err) {
    return next(err);
  }
}

export async function login(req, res, next) {
  try {
    const { email, password } = req.body;
    const normalizedEmail = (email || '').trim().toLowerCase();

    if (!normalizedEmail || !password) {
      return res.status(400).json({ error: 'email and password are required' });
    }

    const throttle = checkLoginThrottle(normalizedEmail, req.ip);
    if (throttle.blocked) {
      res.setHeader('Retry-After', String(throttle.retryAfterSec));
      return res.status(429).json({
        error: 'Too many failed login attempts. Please try again later.',
      });
    }

    const { rows } = await query(
      `SELECT id, full_name, email, password_hash, role, status, phone, unique_id, age, blood_group, avatar_url, suspended_until, suspension_reason, email_verified
       FROM users
       WHERE email = $1`,
      [normalizedEmail]
    );

    if (rows.length === 0) {
      recordFailedLogin(normalizedEmail, req.ip);
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const user = rows[0];
    const passwordMatches = await bcrypt.compare(password, user.password_hash);
    if (!passwordMatches) {
      recordFailedLogin(normalizedEmail, req.ip);
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    if (!user.email_verified) {
      return res.status(403).json({
        error: 'Please verify your email address before signing in.',
        code: 'EMAIL_NOT_VERIFIED',
        email: user.email,
      });
    }

    if (user.role === 'owner' && user.status !== 'suspended') {
      const phRes = await query(
        `SELECT status, suspended_until, suspension_reason
         FROM pharmacies
         WHERE owner_id = $1
         LIMIT 1`,
        [user.id]
      );
      if (phRes.rows[0]?.status === 'suspended') {
        user.status = 'suspended';
        user.suspended_until = user.suspended_until || phRes.rows[0].suspended_until;
        user.suspension_reason = user.suspension_reason || phRes.rows[0].suspension_reason;
      }
    }

    if (user.status === 'suspended') {
      if (user.suspended_until && new Date(user.suspended_until).getTime() <= Date.now()) {
        await query(
          `UPDATE users SET status = 'active', suspended_until = NULL, suspension_reason = NULL, updated_at = NOW() WHERE id = $1`,
          [user.id]
        );
        await query(
          `UPDATE pharmacies SET status = 'verified', suspended_until = NULL, suspension_reason = NULL, updated_at = NOW() WHERE owner_id = $1 AND status = 'suspended'`,
          [user.id]
        );
        user.status = 'active';
      } else {
        const untilLabel = user.suspended_until
          ? ` until ${new Date(user.suspended_until).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`
          : '';
        return res.status(403).json({
          error: `Account is suspended${untilLabel}.${user.suspension_reason ? ` Reason: ${user.suspension_reason}` : ''}`,
        });
      }
    }
    if (user.status === 'rejected') {
      return res.status(403).json({ error: 'Account is rejected' });
    }

    failedLoginMap.delete(getThrottleKey(normalizedEmail, req.ip));

    const accessToken = await withTransaction(async (client) => {
      await client.query(
        `INSERT INTO audit_log (actor_id, action, entity_type, entity_id, details, ip_address)
         VALUES ($1, 'USER_LOGIN', 'users', $1, $2, $3)`,
        [user.id, JSON.stringify({ role: user.role }), req.ip || null]
      );
      const tokens = await issueSessionTokens(client, user, res);
      return tokens.accessToken;
    });

    return res.status(200).json({
      token: accessToken,
      user: {
        id: user.id,
        uniqueId: user.unique_id || null,
        fullName: user.full_name,
        email: user.email,
        role: user.role,
        status: user.status,
        phone: user.phone,
      },
    });
  } catch (err) {
    return next(err);
  }
}

export async function refresh(req, res, next) {
  try {
    const rawRefresh = req.cookies?.refresh_token;
    if (!rawRefresh) {
      return res.status(401).json({ error: 'Refresh token missing' });
    }

    const tokenHash = hashToken(rawRefresh);
    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT rt.id AS rt_id, rt.user_id, rt.expires_at, rt.revoked_at,
                u.id, u.full_name, u.email, u.role, u.status, u.phone, u.unique_id, u.age, u.blood_group, u.avatar_url
         FROM refresh_tokens rt
         JOIN users u ON u.id = rt.user_id
         WHERE rt.token_hash = $1
         FOR UPDATE`,
        [tokenHash]
      );

      if (rows.length === 0) return null;
      const row = rows[0];
      if (row.revoked_at || new Date(row.expires_at).getTime() <= Date.now()) {
        return null;
      }
      if (row.status === 'suspended' || row.status === 'rejected') {
        return null;
      }

      await client.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1`, [row.rt_id]);
      await issueSessionTokens(client, row, res);
      return row;
    });

    if (!result) {
      return res.status(401).json({ error: 'Invalid or expired refresh token' });
    }

    return res.json({
      user: {
        id: result.id,
        uniqueId: result.unique_id || null,
        fullName: result.full_name,
        email: result.email,
        role: result.role,
        status: result.status,
        phone: result.phone,
        age: result.age ?? null,
        bloodGroup: result.blood_group || '',
        avatarUrl: result.avatar_url || null,
      },
    });
  } catch (err) {
    return next(err);
  }
}

export async function logout(req, res, next) {
  try {
    const rawRefresh = req.cookies?.refresh_token;
    if (rawRefresh) {
      await query(
        `UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1`,
        [hashToken(rawRefresh)]
      );
    }
    res.clearCookie('access_token', { path: '/' });
    res.clearCookie('refresh_token', { path: '/api/auth' });
    return res.json({ loggedOut: true });
  } catch (err) {
    return next(err);
  }
}

export async function me(req, res, next) {
  try {
    const { rows } = await query(
      `SELECT id, full_name, email, role, status, phone, unique_id, age, blood_group, avatar_url, email_verified
       FROM users
       WHERE id = $1`,
      [req.user.id]
    );
    if (rows.length === 0) {
      return res.status(200).json({ user: req.user });
    }
    const u = rows[0];
    return res.status(200).json({
      user: {
        id: u.id,
        uniqueId: u.unique_id || null,
        fullName: u.full_name,
        email: u.email,
        role: u.role,
        status: u.status,
        phone: u.phone,
        age: u.age ?? null,
        bloodGroup: u.blood_group || '',
        avatarUrl: u.avatar_url || null,
        emailVerified: Boolean(u.email_verified),
      },
    });
  } catch (err) {
    return next(err);
  }
}

export async function verifyEmail(req, res, next) {
  try {
    const rawToken = String(req.query?.token || req.body?.token || '').trim();
    if (!rawToken) {
      return res.status(400).json({ error: 'Verification token is required' });
    }

    const tokenHash = hashToken(rawToken);
    const verifiedUser = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT t.id AS token_id, t.user_id, t.expires_at, t.used_at, u.email, u.full_name, u.email_verified
         FROM auth_action_tokens t
         JOIN users u ON u.id = t.user_id
         WHERE t.token_hash = $1 AND t.token_type = 'verify_email'
         FOR UPDATE`,
        [tokenHash]
      );

      if (rows.length === 0) return { error: 'Invalid verification link', status: 400 };
      const row = rows[0];
      if (row.used_at) return { error: 'This verification link has already been used', status: 400 };
      if (new Date(row.expires_at).getTime() <= Date.now()) {
        return { error: 'This verification link has expired. Please request a new one.', status: 400 };
      }

      await client.query(`UPDATE auth_action_tokens SET used_at = NOW() WHERE id = $1`, [row.token_id]);
      await client.query(
        `UPDATE users
         SET email_verified = TRUE,
             email_verified_at = COALESCE(email_verified_at, NOW()),
             updated_at = NOW()
         WHERE id = $1`,
        [row.user_id]
      );
      await client.query(
        `INSERT INTO audit_log (actor_id, action, entity_type, entity_id, details, ip_address)
         VALUES ($1, 'EMAIL_VERIFIED', 'users', $1, $2, $3)`,
        [row.user_id, JSON.stringify({ email: row.email }), req.ip || null]
      );

      return { email: row.email, fullName: row.full_name };
    });

    if (verifiedUser.error) {
      return res.status(verifiedUser.status).json({ error: verifiedUser.error });
    }

    return res.status(200).json({
      verified: true,
      email: verifiedUser.email,
      message: 'Email verified successfully! You can now sign in.',
    });
  } catch (err) {
    return next(err);
  }
}

export async function resendVerification(req, res, next) {
  try {
    const normalizedEmail = String(req.body?.email || '').trim().toLowerCase();
    if (!normalizedEmail || !EMAIL_RE.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address' });
    }

    const { rows } = await query(
      `SELECT id, full_name, email, email_verified FROM users WHERE email = $1`,
      [normalizedEmail]
    );

    if (rows.length > 0 && !rows[0].email_verified) {
      const user = rows[0];
      const rawToken = await withTransaction(async (client) => {
        return createAuthActionToken(client, user.id, 'verify_email', '24 hours');
      });
      const verifyUrl = `${resolveFrontendBaseUrl(req)}/verify-email?token=${rawToken}`;
      await sendVerificationEmail({
        email: user.email,
        fullName: user.full_name,
        verifyUrl,
      });
    }

    return res.status(200).json({
      sent: true,
      message: 'If an unverified account exists for this email, a new verification link has been sent.',
    });
  } catch (err) {
    return next(err);
  }
}

export async function forgotPassword(req, res, next) {
  try {
    const normalizedEmail = String(req.body?.email || '').trim().toLowerCase();
    if (!normalizedEmail || !EMAIL_RE.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address' });
    }

    const { rows } = await query(
      `SELECT id, full_name, email, status, email_verified FROM users WHERE email = $1`,
      [normalizedEmail]
    );

    if (rows.length > 0) {
      const user = rows[0];
      if (!user.email_verified) {
        return res.status(403).json({
          error: 'Please verify your email address first before resetting your password.',
          code: 'EMAIL_NOT_VERIFIED',
          email: user.email,
        });
      }

      if (user.status !== 'rejected') {
        const rawToken = await withTransaction(async (client) => {
          return createAuthActionToken(client, user.id, 'reset_password', '1 hour');
        });
        const resetUrl = `${resolveFrontendBaseUrl(req)}/reset-password?token=${rawToken}`;
        await sendPasswordResetEmail({
          email: user.email,
          fullName: user.full_name,
          resetUrl,
        });
      }
    }

    return res.status(200).json({
      sent: true,
      message: 'If a verified account exists for this email, a password reset link has been sent.',
    });
  } catch (err) {
    return next(err);
  }
}

export async function resetPassword(req, res, next) {
  try {
    const rawToken = String(req.body?.token || '').trim();
    const password = String(req.body?.password || '');

    if (!rawToken || !password) {
      return res.status(400).json({ error: 'Reset token and new password are required' });
    }

    if (!STRONG_PASSWORD_RE.test(password)) {
      return res.status(400).json({
        error:
          'Password must be at least 8 characters and include uppercase, lowercase, number, and special character',
      });
    }

    const tokenHash = hashToken(rawToken);
    const passwordHash = await bcrypt.hash(password, 10);

    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT t.id AS token_id, t.user_id, t.expires_at, t.used_at
         FROM auth_action_tokens t
         WHERE t.token_hash = $1 AND t.token_type = 'reset_password'
         FOR UPDATE`,
        [tokenHash]
      );

      if (rows.length === 0) return { error: 'Invalid password reset link', status: 400 };
      const row = rows[0];
      if (row.used_at) return { error: 'This password reset link has already been used', status: 400 };
      if (new Date(row.expires_at).getTime() <= Date.now()) {
        return { error: 'This password reset link has expired. Please request a new one.', status: 400 };
      }

      await client.query(`UPDATE auth_action_tokens SET used_at = NOW() WHERE id = $1`, [row.token_id]);
      await client.query(
        `UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2`,
        [passwordHash, row.user_id]
      );
      await client.query(
        `UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
        [row.user_id]
      );
      await client.query(
        `INSERT INTO audit_log (actor_id, action, entity_type, entity_id, details, ip_address)
         VALUES ($1, 'PASSWORD_RESET', 'users', $1, $2, $3)`,
        [row.user_id, JSON.stringify({ method: 'email_link' }), req.ip || null]
      );

      return { ok: true };
    });

    if (result.error) {
      return res.status(result.status).json({ error: result.error });
    }

    return res.status(200).json({
      reset: true,
      message: 'Password reset successful. You can now sign in with your new password.',
    });
  } catch (err) {
    return next(err);
  }
}

export function googleAuthConfig(_req, res) {
  return res.status(200).json({
    enabled: Boolean(env.googleClientId),
    clientId: env.googleClientId || null,
  });
}

export async function googleLogin(req, res, next) {
  try {
    if (!env.googleClientId) {
      return res.status(503).json({
        error: 'Google Sign-In is not configured on the server yet (missing GOOGLE_CLIENT_ID).',
      });
    }

    const credential = String(req.body?.credential || '').trim();
    if (!credential) {
      return res.status(400).json({ error: 'Google ID token (credential) is required' });
    }

    const tokenInfoRes = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`
    );
    if (!tokenInfoRes.ok) {
      return res.status(401).json({ error: 'Invalid Google sign-in token' });
    }
    const payload = await tokenInfoRes.json();

    const isVerified = payload.email_verified === 'true' || payload.email_verified === true;
    if (!payload.sub || !payload.email || !isVerified || payload.aud !== env.googleClientId) {
      return res.status(401).json({ error: 'Google token verification failed' });
    }

    const normalizedEmail = String(payload.email).trim().toLowerCase();
    const fullName = String(payload.name || normalizedEmail.split('@')[0]).trim();
    const pictureUrl = payload.picture ? String(payload.picture) : null;

    const existingRes = await query(
      `SELECT id, full_name, email, role, status, phone, unique_id, age, blood_group, avatar_url, suspended_until, suspension_reason, auth_provider, google_sub
       FROM users
       WHERE google_sub = $1 OR email = $2
       LIMIT 1`,
      [payload.sub, normalizedEmail]
    );

    let user = existingRes.rows[0] || null;
    if (user) {
      if (user.status === 'suspended') {
        if (user.suspended_until && new Date(user.suspended_until).getTime() <= Date.now()) {
          await query(
            `UPDATE users SET status = 'active', suspended_until = NULL, suspension_reason = NULL, updated_at = NOW() WHERE id = $1`,
            [user.id]
          );
          user.status = 'active';
        } else {
          return res.status(403).json({
            error: `Account is suspended.${user.suspension_reason ? ` Reason: ${user.suspension_reason}` : ''}`,
          });
        }
      }
      if (user.status === 'rejected') {
        return res.status(403).json({ error: 'Account is rejected' });
      }

      const accessToken = await withTransaction(async (client) => {
        await client.query(
          `UPDATE users
           SET google_sub = COALESCE(google_sub, $1),
               email_verified = TRUE,
               email_verified_at = COALESCE(email_verified_at, NOW()),
               auth_provider = CASE WHEN auth_provider = 'local' THEN 'both' ELSE auth_provider END,
               avatar_url = COALESCE(avatar_url, $2),
               updated_at = NOW()
           WHERE id = $3`,
          [payload.sub, pictureUrl, user.id]
        );
        await client.query(
          `INSERT INTO audit_log (actor_id, action, entity_type, entity_id, details, ip_address)
           VALUES ($1, 'USER_LOGIN_GOOGLE', 'users', $1, $2, $3)`,
          [user.id, JSON.stringify({ role: user.role }), req.ip || null]
        );
        const tokens = await issueSessionTokens(client, user, res);
        return tokens.accessToken;
      });

      return res.status(200).json({
        token: accessToken,
        user: {
          id: user.id,
          uniqueId: user.unique_id || null,
          fullName: user.full_name,
          email: user.email,
          role: user.role,
          status: user.status,
          phone: user.phone,
          avatarUrl: user.avatar_url || pictureUrl,
          emailVerified: true,
        },
      });
    }

    const randomPasswordHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);
    const requestedRole = req.body?.role ? String(req.body.role).trim() : '';

    if (!requestedRole) {
      return res.status(200).json({
        requiresRoleSelection: true,
        googleProfile: {
          email: normalizedEmail,
          fullName,
          avatarUrl: pictureUrl,
        },
      });
    }

    if (requestedRole === 'admin') {
      return res.status(403).json({ error: 'Self-registration as admin is not allowed' });
    }
    if (!PUBLIC_ROLES.has(requestedRole)) {
      return res.status(400).json({ error: 'Invalid role' });
    }

    const initialStatus = requestedRole === 'customer' ? 'active' : 'pending';

    const { created, accessToken } = await withTransaction(async (client) => {
      const insertRes = await client.query(
        `INSERT INTO users (full_name, email, password_hash, role, status, email_verified, email_verified_at, auth_provider, google_sub, avatar_url)
         VALUES ($1, $2, $3, $4, $5, TRUE, NOW(), 'google', $6, $7)
         RETURNING id, full_name, email, role, status, phone, avatar_url, created_at`,
        [fullName, normalizedEmail, randomPasswordHash, requestedRole, initialStatus, payload.sub, pictureUrl]
      );
      const newUser = insertRes.rows[0];
      const countRes = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM users WHERE role = $1 AND id <= $2`,
        [requestedRole, newUser.id]
      );
      const generatedId = formatRoleUniqueId(requestedRole, newUser.created_at, countRes.rows[0].cnt);
      await client.query(`UPDATE users SET unique_id = $1 WHERE id = $2`, [generatedId, newUser.id]);
      newUser.unique_id = generatedId;

      await client.query(
        `INSERT INTO audit_log (actor_id, action, entity_type, entity_id, details, ip_address)
         VALUES ($1, 'USER_REGISTERED_GOOGLE', 'users', $1, $2, $3)`,
        [newUser.id, JSON.stringify({ role: requestedRole, status: initialStatus, provider: 'google' }), req.ip || null]
      );
      const tokens = await issueSessionTokens(client, newUser, res);
      return { created: newUser, accessToken: tokens.accessToken };
    });

    return res.status(200).json({
      token: accessToken,
      user: {
        id: created.id,
        uniqueId: created.unique_id || null,
        fullName: created.full_name,
        email: created.email,
        role: created.role,
        status: created.status,
        phone: created.phone,
        avatarUrl: created.avatar_url || null,
        emailVerified: true,
      },
    });
  } catch (err) {
    return next(err);
  }
}
