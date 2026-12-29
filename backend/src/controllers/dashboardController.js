import { query, withTransaction } from '../config/db.js';
import {
  predictAreaShortages,
  runForecastComparison,
} from '../services/forecastComparisonService.js';

export async function getCustomerDashboard(req, res, next) {
  try {
    const { rows: reservations } = await query(
      `SELECT r.id, r.quantity, r.status, r.pickup_code, r.expires_at, r.created_at,
              p.name AS pharmacy_name, m.name AS medicine_name, m.strength
       FROM reservations r
       JOIN pharmacies p ON p.id = r.pharmacy_id
       JOIN medicines m ON m.id = r.medicine_id
       WHERE r.customer_id = $1
       ORDER BY r.created_at DESC
       LIMIT 20`,
      [req.user.id]
    );

    return res.json({
      role: 'customer',
      user: req.user,
      reservations,
    });
  } catch (err) {
    return next(err);
  }
}

export async function getOwnerDashboard(req, res, next) {
  try {
    const { rows: pharmacies } = await query(
      `SELECT id, name, drug_licence_no, city, is_open, status
       FROM pharmacies
       WHERE owner_id = $1`,
      [req.user.id]
    );

    const pharmacyIds = pharmacies.map((p) => p.id);
    let stockCount = 0;
    let lowStockCount = 0;
    let activeHoldsCount = 0;
    let stockRows = [];

    if (pharmacyIds.length > 0) {
      const [countRes, lowRes, holdsRes, batchRes] = await Promise.all([
        query(
          `SELECT COUNT(DISTINCT medicine_id)::int AS total
           FROM pharmacy_stock
           WHERE pharmacy_id = ANY($1::int[]) AND status = 'active' AND quantity > 0`,
          [pharmacyIds]
        ),
        query(
          `SELECT COUNT(*)::int AS total
           FROM (
             SELECT medicine_id
             FROM pharmacy_stock
             WHERE pharmacy_id = ANY($1::int[]) AND status = 'active'
             GROUP BY medicine_id
             HAVING COALESCE(SUM(quantity), 0) <= COALESCE(MIN(low_stock_threshold), 10)
           ) t`,
          [pharmacyIds]
        ),
        query(
          `SELECT COUNT(*)::int AS total
           FROM reservations
           WHERE pharmacy_id = ANY($1::int[])
             AND status IN ('reserved', 'ready_for_pickup')`,
          [pharmacyIds]
        ),
        query(
          `SELECT ps.id,
                  m.name || COALESCE(' ' || m.strength, '') AS medicine,
                  ps.batch_no AS batch,
                  TO_CHAR(ps.expiry_date, 'YYYY-MM-DD') AS expiry,
                  ps.quantity AS units,
                  CASE
                    WHEN ps.status = 'expired' OR ps.expiry_date <= CURRENT_DATE THEN 'rejected'
                    WHEN ps.expiry_date <= CURRENT_DATE + INTERVAL '60 days' THEN 'near-expiry'
                    WHEN ps.quantity <= ps.low_stock_threshold THEN 'low-stock'
                    ELSE 'verified'
                  END AS status
           FROM pharmacy_stock ps
           JOIN medicines m ON m.id = ps.medicine_id
           WHERE ps.pharmacy_id = ANY($1::int[])
           ORDER BY ps.expiry_date ASC
           LIMIT 50`,
          [pharmacyIds]
        ),
      ]);

      stockCount = countRes.rows[0]?.total || 0;
      lowStockCount = lowRes.rows[0]?.total || 0;
      activeHoldsCount = holdsRes.rows[0]?.total || 0;
      stockRows = batchRes.rows;
    }

    return res.json({
      role: 'owner',
      user: req.user,
      pharmacies,
      stockCount,
      lowStockCount,
      activeHoldsCount,
      stockRows,
      forecastLabel: stockCount > 0 ? 'Active' : 'No data yet',
    });
  } catch (err) {
    return next(err);
  }
}

export async function getSupplierDashboard(req, res, next) {
  try {
    const { rows: suppliers } = await query(
      `SELECT id, company_name, drug_licence_no, gstin, phone, address, city, status
       FROM suppliers
       WHERE user_id = $1`,
      [req.user.id]
    );

    return res.json({
      role: 'supplier',
      user: req.user,
      supplier: suppliers[0] || null,
      catalogue: [],
      incomingOrders: [],
      deliveries: [],
    });
  } catch (err) {
    return next(err);
  }
}

export async function getAdminDashboard(req, res, next) {
  try {
    const [pendingUsersRes, countsRes] = await Promise.all([
      query(
        `SELECT id, full_name, email, role, status, created_at
         FROM users
         WHERE status = 'pending'
         ORDER BY created_at DESC`
      ),
      query(
        `SELECT
           (SELECT COUNT(*)::int FROM users) AS total_users,
           (SELECT COUNT(*)::int FROM pharmacies) AS total_pharmacies,
           (SELECT COUNT(*)::int FROM suppliers) AS total_suppliers,
           (SELECT COUNT(*)::int FROM medicines) AS total_medicines`
      ),
    ]);

    return res.json({
      role: 'admin',
      user: req.user,
      pendingApprovals: pendingUsersRes.rows,
      stats: countsRes.rows[0],
    });
  } catch (err) {
    return next(err);
  }
}

export async function updateUserStatus(req, res, next) {
  try {
    const targetId = Number(req.params.id);
    const { status } = req.body;
    const allowed = new Set(['active', 'pending', 'suspended', 'rejected']);

    if (!Number.isInteger(targetId) || targetId <= 0) {
      return res.status(400).json({ error: 'Invalid user ID' });
    }
    if (!allowed.has(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }

    const updated = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `UPDATE users
         SET status = $1, updated_at = NOW()
         WHERE id = $2
         RETURNING id, full_name, email, role, status`,
        [status, targetId]
      );
      if (rows.length === 0) return null;

      const user = rows[0];
      if (user.role === 'owner') {
        const pharmacyStatus = status === 'active' ? 'verified' : status;
        await client.query(
          `UPDATE pharmacies SET status = $1, updated_at = NOW() WHERE owner_id = $2`,
          [pharmacyStatus, user.id]
        );
      } else if (user.role === 'supplier') {
        const supplierStatus = status === 'active' ? 'approved' : status;
        await client.query(
          `UPDATE suppliers SET status = $1, updated_at = NOW() WHERE user_id = $2`,
          [supplierStatus, user.id]
        );
      }

      await client.query(
        `INSERT INTO audit_log (actor_id, action, entity_type, entity_id, details, ip_address)
         VALUES ($1, 'USER_STATUS_UPDATED', 'users', $2, $3, $4)`,
        [req.user.id, user.id, JSON.stringify({ status }), req.ip || null]
      );

      return user;
    });

    if (!updated) {
      return res.status(404).json({ error: 'User not found' });
    }

    return res.json({ user: updated });
  } catch (err) {
    return next(err);
  }
}

export async function getForecastComparison(_req, res, next) {
  try {
    const { rows } = await query(
      `SELECT model_name, wape, rmse, train_days, test_days, sample_count, is_synthetic_data, features_used, evaluated_at
       FROM forecast_evaluations
       ORDER BY wape ASC`
    );
    if (rows.length === 0) {
      const fresh = await runForecastComparison();
      return res.json(fresh);
    }
    return res.json({
      isSyntheticData: true,
      dataLabel: 'Synthetic 60-day sales dataset (weekly seasonality + festival/monsoon effects)',
      models: rows.map((r) => ({
        modelName: r.model_name,
        wape: Number(r.wape),
        rmse: Number(r.rmse),
        trainDays: r.train_days,
        testDays: r.test_days,
        sampleCount: r.sample_count,
        featuresUsed: r.features_used,
        evaluatedAt: r.evaluated_at,
      })),
    });
  } catch (err) {
    return next(err);
  }
}

export async function triggerForecastComparison(_req, res, next) {
  try {
    const result = await runForecastComparison();
    return res.json(result);
  } catch (err) {
    return next(err);
  }
}

export async function getAreaShortages(_req, res, next) {
  try {
    const result = await predictAreaShortages();
    return res.json(result);
  } catch (err) {
    return next(err);
  }
}
