import jwt from 'jsonwebtoken';
import { query } from '../config/db.js';
import { env } from '../config/env.js';

export async function authenticate(req, res, next) {
  const cookieToken = req.cookies?.access_token;
  const authHeader = req.headers.authorization;
  const rawBearer =
    authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const bearerToken = rawBearer && rawBearer !== 'cookie-session' ? rawBearer : null;

  const token = cookieToken || bearerToken;
  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    const decoded = jwt.verify(token, env.jwtSecret);
    const { rows } = await query(
      `SELECT id, full_name, email, role, status, phone, suspended_until, suspension_reason, created_at
       FROM users
       WHERE id = $1`,
      [decoded.id]
    );

    if (rows.length === 0) {
      return res.status(401).json({ error: 'Invalid authentication token' });
    }

    const user = rows[0];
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

    req.user = {
      id: user.id,
      fullName: user.full_name,
      email: user.email,
      role: user.role,
      status: user.status,
      phone: user.phone,
    };
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function authorize(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: 'Forbidden: you do not have access to this resource',
      });
    }

    return next();
  };
}
