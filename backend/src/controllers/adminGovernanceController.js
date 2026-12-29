import { query, withTransaction } from '../config/db.js';
import { predictAreaShortages } from '../services/forecastComparisonService.js';

function csvEscape(val) {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function toCsv(headers, rows) {
  const lines = [headers.map(csvEscape).join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => csvEscape(row[h])).join(','));
  }
  return lines.join('\n');
}

// ============================================================================
// 1, 2, 3. ADMIN ANALYTICS TILES, DEMAND HEATMAP, TOP SEARCHES & RESPONSE TIME
// ============================================================================

export async function getAdminAnalytics(_req, res, next) {
  try {
    const [
      phStatusRes,
      supStatusRes,
      usersCountRes,
      openCompRes,
      ordersProgressRes,
      topSearchedRes,
      missesRes,
      heatmapRes,
      respTimeRes,
      shortageRes,
    ] = await Promise.all([
      query(`SELECT status, COUNT(*)::int AS count FROM pharmacies GROUP BY status`),
      query(`SELECT status, COUNT(*)::int AS count FROM suppliers GROUP BY status`),
      query(`SELECT COUNT(*)::int AS total FROM users`),
      query(`SELECT COUNT(*)::int AS total FROM pharmacy_complaints WHERE status = 'open'`),
      query(
        `SELECT COUNT(*)::int AS total
         FROM purchase_orders
         WHERE status IN ('requested', 'quoted', 'accepted', 'dispatched')`
      ),
      query(
        `SELECT LOWER(query_text) AS medicine,
                COUNT(*)::int AS search_count,
                SUM(CASE WHEN found_stock = FALSE THEN 1 ELSE 0 END)::int AS miss_count
         FROM search_logs
         GROUP BY LOWER(query_text)
         ORDER BY search_count DESC
         LIMIT 10`
      ),
      query(
        `SELECT query_text AS medicine,
                COALESCE(area, 'Unknown') AS area,
                COUNT(*)::int AS miss_count,
                MAX(created_at) AS last_missed_at
         FROM search_logs
         WHERE found_stock = FALSE
         GROUP BY query_text, COALESCE(area, 'Unknown')
         ORDER BY miss_count DESC
         LIMIT 15`
      ),
      query(
        `SELECT COALESCE(area, 'Chennai') AS area,
                ROUND(COALESCE(latitude, 13.0498)::numeric, 3)::float AS latitude,
                ROUND(COALESCE(longitude, 80.2565)::numeric, 3)::float AS longitude,
                COUNT(*)::int AS search_count,
                SUM(CASE WHEN found_stock = FALSE THEN 1 ELSE 0 END)::int AS miss_count,
                MIN(query_text) AS sample_medicine
         FROM search_logs
         GROUP BY COALESCE(area, 'Chennai'),
                  ROUND(COALESCE(latitude, 13.0498)::numeric, 3),
                  ROUND(COALESCE(longitude, 80.2565)::numeric, 3)
         ORDER BY search_count DESC
         LIMIT 30`
      ),
      query(
        `SELECT COALESCE(
                  ROUND(AVG(EXTRACT(EPOCH FROM (updated_at - created_at)) / 60.0)::numeric, 2),
                  0
                )::float AS avg_minutes
         FROM reservations
         WHERE status IN ('ready_for_pickup', 'collected')
           AND updated_at >= created_at`
      ),
      predictAreaShortages(),
    ]);

    const pharmaciesByStatus = { pending: 0, verified: 0, rejected: 0, suspended: 0 };
    for (const r of phStatusRes.rows) pharmaciesByStatus[r.status] = r.count;

    const suppliersByStatus = { pending: 0, approved: 0, rejected: 0, suspended: 0 };
    for (const r of supStatusRes.rows) suppliersByStatus[r.status] = r.count;

    return res.json({
      tiles: {
        pharmaciesByStatus,
        suppliersByStatus,
        totalUsers: usersCountRes.rows[0]?.total || 0,
        openComplaints: openCompRes.rows[0]?.total || 0,
        ordersInProgress: ordersProgressRes.rows[0]?.total || 0,
      },
      topSearchedMedicines: topSearchedRes.rows,
      searchMisses: missesRes.rows,
      heatmapPoints: heatmapRes.rows,
      topShortages: shortageRes.shortages.slice(0, 10),
      avgReservationResponseMinutes: respTimeRes.rows[0]?.avg_minutes || 0,
    });
  } catch (err) {
    return next(err);
  }
}

// ============================================================================
// 4. SUPPLIER VERIFICATION QUEUE
// ============================================================================

export async function getSupplierVerificationQueue(req, res, next) {
  try {
    const statusFilter = req.query.status || 'pending';
    const params = [];
    let where = '';
    if (statusFilter !== 'all') {
      params.push(statusFilter);
      where = `WHERE s.status = $1`;
    }

    const { rows } = await query(
      `SELECT s.*, u.full_name AS contact_name, u.email AS contact_email
       FROM suppliers s
       JOIN users u ON u.id = s.user_id
       ${where}
       ORDER BY s.created_at ASC`,
      params
    );

    return res.json({ suppliers: rows });
  } catch (err) {
    return next(err);
  }
}

export async function decideSupplierVerification(req, res, next) {
  try {
    const supplierId = Number(req.params.id);
    const rawDecision = String(req.body?.decision || req.body?.status || '').trim().toLowerCase();
    const map = {
      approve: 'approved',
      approved: 'approved',
      reject: 'rejected',
      rejected: 'rejected',
      suspend: 'suspended',
      suspended: 'suspended',
    };
    const nextStatus = map[rawDecision];
    if (!nextStatus) {
      return res.status(400).json({ error: 'Decision must be approved, rejected, or suspended' });
    }

    const reason = (req.body?.reason || '').trim();
    if (nextStatus === 'rejected' && !reason) {
      return res.status(400).json({ error: 'A rejection reason is mandatory' });
    }

    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `UPDATE suppliers
         SET status = $1, updated_at = NOW()
         WHERE id = $2
         RETURNING *`,
        [nextStatus, supplierId]
      );
      if (rows.length === 0) return null;
      const supplier = rows[0];

      const userStatus = nextStatus === 'approved' ? 'active' : nextStatus;
      await client.query(`UPDATE users SET status = $1, updated_at = NOW() WHERE id = $2`, [
        userStatus,
        supplier.user_id,
      ]);

      const action = `SUPPLIER_${nextStatus.toUpperCase()}`;
      const auditRes = await client.query(
        `INSERT INTO audit_log (actor_id, action, entity_type, entity_id, target, reason, details, ip_address)
         VALUES ($1, $2, 'suppliers', $3, $4, $5, $6, $7)
         RETURNING *`,
        [
          req.user.id,
          action,
          supplier.id,
          `supplier:${supplier.id}`,
          reason || null,
          JSON.stringify({ companyName: supplier.company_name }),
          req.ip || null,
        ]
      );

      await client.query(
        `INSERT INTO notifications (user_id, title, message, type)
         VALUES ($1, $2, $3, $4)`,
        [
          supplier.user_id,
          `Supplier account ${nextStatus}`,
          nextStatus === 'approved'
            ? `${supplier.company_name} has been approved and can now receive pharmacy orders.`
            : `${supplier.company_name} was ${nextStatus}. Reason: ${reason || 'Contact admin'}`,
          nextStatus === 'approved' ? 'success' : 'warning',
        ]
      );

      return { supplier, auditEntry: auditRes.rows[0] };
    });

    if (!result) return res.status(404).json({ error: 'Supplier not found' });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
}

// ============================================================================
// 5. COMPLAINT MANAGEMENT
// ============================================================================

export async function getAdminComplaints(req, res, next) {
  try {
    const statusFilter = req.query.status || 'all';
    const params = [];
    let where = '';
    if (statusFilter !== 'all') {
      params.push(statusFilter);
      where = `WHERE pc.status = $1`;
    }

    const { rows } = await query(
      `SELECT pc.*,
              p.name AS pharmacy_name,
              p.status AS pharmacy_status,
              u.full_name AS customer_name,
              u.email AS customer_email
       FROM pharmacy_complaints pc
       JOIN pharmacies p ON p.id = pc.pharmacy_id
       JOIN users u ON u.id = pc.customer_id
       ${where}
       ORDER BY pc.created_at DESC`,
      params
    );

    return res.json({ complaints: rows });
  } catch (err) {
    return next(err);
  }
}

export async function resolveAdminComplaint(req, res, next) {
  try {
    const complaintId = Number(req.params.id);
    const nextStatus = String(req.body?.status || 'resolved').trim().toLowerCase();
    const note = String(req.body?.note || '').trim();

    if (!['resolved', 'dismissed'].includes(nextStatus)) {
      return res.status(400).json({ error: 'status must be resolved or dismissed' });
    }

    const updated = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `UPDATE pharmacy_complaints SET status = $1 WHERE id = $2 RETURNING *`,
        [nextStatus, complaintId]
      );
      if (rows.length === 0) return null;

      await client.query(
        `INSERT INTO audit_log (actor_id, action, entity_type, entity_id, target, reason, details)
         VALUES ($1, $2, 'pharmacy_complaints', $3, $4, $5, $6)`,
        [
          req.user.id,
          `COMPLAINT_${nextStatus.toUpperCase()}`,
          complaintId,
          `complaint:${complaintId}`,
          note || `Complaint marked ${nextStatus}`,
          JSON.stringify({ pharmacyId: rows[0].pharmacy_id }),
        ]
      );

      return rows[0];
    });

    if (!updated) return res.status(404).json({ error: 'Complaint not found' });
    return res.json({ complaint: updated });
  } catch (err) {
    return next(err);
  }
}

// ============================================================================
// 6. AUDIT LOG VIEWER (FILTER BY ADMIN, ACTION, DATE)
// ============================================================================

export async function getAuditLogs(req, res, next) {
  try {
    const { adminId, action, from, to } = req.query;
    const params = [];
    const conditions = [];

    if (adminId) {
      params.push(Number(adminId));
      conditions.push(`al.actor_id = $${params.length}`);
    }
    if (action) {
      params.push(`%${action.trim()}%`);
      conditions.push(`al.action ILIKE $${params.length}`);
    }
    if (from) {
      params.push(from);
      conditions.push(`al.created_at >= $${params.length}::timestamptz`);
    }
    if (to) {
      params.push(to);
      conditions.push(`al.created_at <= $${params.length}::timestamptz`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await query(
      `SELECT al.id,
              al.actor_id AS admin_id,
              u.full_name AS admin_name,
              u.email AS admin_email,
              al.action,
              al.entity_type,
              al.entity_id,
              al.target,
              al.reason,
              al.details,
              al.created_at AS timestamp
       FROM audit_log al
       LEFT JOIN users u ON u.id = al.actor_id
       ${where}
       ORDER BY al.created_at DESC
       LIMIT 200`,
      params
    );

    return res.json({ logs: rows });
  } catch (err) {
    return next(err);
  }
}

// ============================================================================
// 7. EXPORT REPORTS AS CSV
// ============================================================================

export async function exportAdminReportCsv(req, res, next) {
  try {
    const type = String(req.query.type || 'analytics').toLowerCase();
    let csv = '';

    if (type === 'audit') {
      const { rows } = await query(
        `SELECT al.id, al.actor_id AS admin_id, u.email AS admin_email, al.action, al.target, al.reason, al.created_at AS timestamp
         FROM audit_log al
         LEFT JOIN users u ON u.id = al.actor_id
         ORDER BY al.created_at DESC
         LIMIT 500`
      );
      csv = toCsv(['id', 'admin_id', 'admin_email', 'action', 'target', 'reason', 'timestamp'], rows);
    } else if (type === 'complaints') {
      const { rows } = await query(
        `SELECT pc.id, p.name AS pharmacy_name, p.status AS pharmacy_status, pc.reason, pc.status, pc.created_at
         FROM pharmacy_complaints pc
         JOIN pharmacies p ON p.id = pc.pharmacy_id
         ORDER BY pc.created_at DESC`
      );
      csv = toCsv(['id', 'pharmacy_name', 'pharmacy_status', 'reason', 'status', 'created_at'], rows);
    } else if (type === 'shortages') {
      const { shortages } = await predictAreaShortages();
      csv = toCsv(
        ['area', 'medicineId', 'medicineName', 'strength', 'totalAreaStock', 'predicted7dDemand', 'shortageUnits', 'severity'],
        shortages
      );
    } else {
      const { rows } = await query(
        `SELECT LOWER(query_text) AS medicine,
                COUNT(*)::int AS search_count,
                SUM(CASE WHEN found_stock = FALSE THEN 1 ELSE 0 END)::int AS miss_count
         FROM search_logs
         GROUP BY LOWER(query_text)
         ORDER BY search_count DESC`
      );
      csv = toCsv(['medicine', 'search_count', 'miss_count'], rows);
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="medifind-${type}-report.csv"`);
    return res.status(200).send(csv);
  } catch (err) {
    return next(err);
  }
}
