import bcrypt from 'bcryptjs';
import { query } from '../config/db.js';

const STRONG_PASSWORD_RE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;
const VALID_BLOOD_GROUPS = new Set(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']);

export function formatCustomerId(userId, role = 'customer', createdAt = null) {
  const prefix = role === 'owner' ? 'OWN' : 'CUST';
  const dateObj = createdAt ? new Date(createdAt) : new Date();
  const day = String(dateObj.getDate()).padStart(2, '0');
  const seq = String(userId).padStart(2, '0');
  return `${prefix}-${day}-${seq}`;
}

function mapProfileRow(row) {
  const uniqueId = row.unique_id || formatCustomerId(row.id, row.role, row.created_at);
  return {
    id: row.id,
    uniqueId,
    customerId: uniqueId,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone || '',
    age: row.age ?? null,
    bloodGroup: row.blood_group || '',
    avatarUrl: row.avatar_url || null,
    role: row.role,
    status: row.status,
    createdAt: row.created_at,
  };
}

export async function getCustomerProfile(req, res, next) {
  try {
    const { rows } = await query(
      `SELECT id, unique_id, full_name, email, phone, age, blood_group, avatar_url, role, status, created_at
       FROM users
       WHERE id = $1`,
      [req.user.id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }
    return res.json({ profile: mapProfileRow(rows[0]) });
  } catch (err) {
    return next(err);
  }
}

export async function updateCustomerProfile(req, res, next) {
  try {
    const { fullName, phone, age, bloodGroup } = req.body;
    const trimmedName = typeof fullName === 'string' ? fullName.trim() : '';
    if (!trimmedName) {
      return res.status(400).json({ error: 'Full name is required' });
    }

    let parsedAge = null;
    if (age !== undefined && age !== null && String(age).trim() !== '') {
      parsedAge = Number(age);
      if (!Number.isInteger(parsedAge) || parsedAge < 1 || parsedAge > 120) {
        return res.status(400).json({ error: 'Age must be a whole number between 1 and 120' });
      }
    }

    const normalizedBloodGroup = typeof bloodGroup === 'string' ? bloodGroup.trim().toUpperCase() : '';
    if (normalizedBloodGroup && !VALID_BLOOD_GROUPS.has(normalizedBloodGroup)) {
      return res.status(400).json({ error: 'Invalid blood group' });
    }

    const normalizedPhone = typeof phone === 'string' ? phone.trim() : null;

    const { rows } = await query(
      `UPDATE users
       SET full_name = $1,
           phone = $2,
           age = $3,
           blood_group = $4,
           updated_at = NOW()
       WHERE id = $5
       RETURNING id, unique_id, full_name, email, phone, age, blood_group, avatar_url, role, status, created_at`,
      [trimmedName, normalizedPhone || null, parsedAge, normalizedBloodGroup || null, req.user.id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    return res.json({ profile: mapProfileRow(rows[0]) });
  } catch (err) {
    return next(err);
  }
}

export async function uploadCustomerAvatar(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Please select an image file to upload' });
    }

    const avatarUrl = `/uploads/avatars/${req.file.filename}`;
    const { rows } = await query(
      `UPDATE users
       SET avatar_url = $1,
           updated_at = NOW()
       WHERE id = $2
       RETURNING id, unique_id, full_name, email, phone, age, blood_group, avatar_url, role, status, created_at`,
      [avatarUrl, req.user.id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    return res.json({ profile: mapProfileRow(rows[0]) });
  } catch (err) {
    return next(err);
  }
}

export async function changeCustomerPassword(req, res, next) {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Current password and new password are required' });
    }
    if (!STRONG_PASSWORD_RE.test(newPassword)) {
      return res.status(400).json({
        error:
          'New password must be at least 8 characters and include uppercase, lowercase, number, and special character',
      });
    }

    const { rows } = await query(
      `SELECT id, password_hash FROM users WHERE id = $1`,
      [req.user.id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    const matches = await bcrypt.compare(currentPassword, rows[0].password_hash);
    if (!matches) {
      return res.status(401).json({ error: 'Current password is incorrect' });
    }

    const nextHash = await bcrypt.hash(newPassword, 10);
    await query(
      `UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2`,
      [nextHash, req.user.id]
    );

    return res.json({ message: 'Password updated successfully' });
  } catch (err) {
    return next(err);
  }
}

export async function deleteCustomerAccount(req, res, next) {
  try {
    const { rowCount } = await query(
      `DELETE FROM users WHERE id = $1 AND role = 'customer'`,
      [req.user.id]
    );
    if (rowCount === 0) {
      return res.status(404).json({ error: 'Customer account not found' });
    }

    res.clearCookie('access_token', { path: '/' });
    res.clearCookie('refresh_token', { path: '/api/auth' });

    return res.json({ message: 'Account and all associated data deleted permanently' });
  } catch (err) {
    return next(err);
  }
}
