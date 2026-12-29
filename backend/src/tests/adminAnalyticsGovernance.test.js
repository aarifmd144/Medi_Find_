import bcrypt from 'bcryptjs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import app from '../app.js';
import { pool, query } from '../config/db.js';
import { runMigrations } from '../migrations/run.js';
import { seedDemoData } from '../migrations/seed.js';

async function login(email) {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ email, password: 'Password123!' });
  expect(res.status).toBe(200);
  return res.body.token;
}

describe('Admin Analytics, Supplier Queue, Complaints, Audit Log & CSV Export', () => {
  let adminToken;
  let adminId;
  let pendingSupUserId;
  let pendingSupplierId;
  const tag = String(Date.now()).slice(-5);

  beforeAll(async () => {
    await runMigrations();
    await seedDemoData();
    app.set('osrmFetch', async () => ({ ok: false, status: 503 }));

    adminToken = await login('admin@medifind.in');
    const aRes = await query(`SELECT id FROM users WHERE email = 'admin@medifind.in'`);
    adminId = aRes.rows[0].id;

    // Create a pending supplier for verification queue testing
    const hash = await bcrypt.hash('Password123!', 10);
    const uRes = await query(
      `INSERT INTO users (full_name, email, password_hash, role, status)
       VALUES ($1, $2, $3, 'supplier', 'pending') RETURNING id`,
      [`SupQueue_${tag}`, `supq-${tag}@medifind.in`, hash]
    );
    pendingSupUserId = uRes.rows[0].id;

    const sRes = await query(
      `INSERT INTO suppliers (user_id, company_name, drug_licence_no, gstin, phone, address, city, status)
       VALUES ($1, $2, $3, '33AAACQ1111A1Z1', '+91-90000-22222', '10 Queue Rd', 'Chennai', 'pending')
       RETURNING id`,
      [pendingSupUserId, `QueuePharma_${tag}`, `SUP-Q-${tag}`]
    );
    pendingSupplierId = sRes.rows[0].id;
  });

  afterAll(async () => {
    app.set('osrmFetch', null);
    if (pendingSupUserId) {
      await query(`DELETE FROM users WHERE id = $1`, [pendingSupUserId]);
    }
    await pool.end();
  });

  it('returns analytics tiles, demand heatmap, search misses, top searched, shortages & response time', async () => {
    // Trigger 1 hit search and 1 miss search
    await request(app)
      .post('/api/search/multi')
      .send({ items: [{ name: 'Paracetamol', quantity: 1 }], latitude: 13.0498, longitude: 80.2565 });
    await request(app)
      .post('/api/search/multi')
      .send({ items: [{ name: `NonExistentDrug_${tag}`, quantity: 1 }], latitude: 13.0498, longitude: 80.2565 });

    const res = await request(app)
      .get('/api/admin/analytics')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.tiles.pharmaciesByStatus).toHaveProperty('verified');
    expect(res.body.tiles.suppliersByStatus).toHaveProperty('approved');
    expect(res.body.tiles.totalUsers).toBeGreaterThanOrEqual(10);
    expect(typeof res.body.tiles.openComplaints).toBe('number');
    expect(typeof res.body.tiles.ordersInProgress).toBe('number');
    expect(res.body.topSearchedMedicines.length).toBeGreaterThanOrEqual(1);
    expect(res.body.searchMisses.some((m) => m.medicine.includes(`NonExistentDrug_${tag}`))).toBe(true);
    expect(res.body.heatmapPoints.length).toBeGreaterThanOrEqual(1);
    expect(typeof res.body.avgReservationResponseMinutes).toBe('number');
  });

  it('handles supplier verification queue (approve & reject with mandatory reason)', async () => {
    const qRes = await request(app)
      .get('/api/admin/suppliers/queue?status=pending')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(qRes.status).toBe(200);
    expect(qRes.body.suppliers.some((s) => s.id === pendingSupplierId)).toBe(true);

    // Reject without reason -> 400
    const badReject = await request(app)
      .post(`/api/admin/suppliers/${pendingSupplierId}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'rejected', reason: '' });
    expect(badReject.status).toBe(400);

    // Reject with reason -> 200
    const rejectRes = await request(app)
      .post(`/api/admin/suppliers/${pendingSupplierId}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'rejected', reason: 'Incomplete GSTIN document' });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.supplier.status).toBe('rejected');

    // Approve -> 200
    const approveRes = await request(app)
      .post(`/api/admin/suppliers/${pendingSupplierId}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'approved' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.supplier.status).toBe('approved');
  });

  it('manages complaints, filters audit logs by admin/action/date, and exports CSV reports', async () => {
    const custToken = await login('anand@medifind.in');
    const phRes = await query(`SELECT id FROM pharmacies WHERE status = 'verified' LIMIT 1`);
    const phId = phRes.rows[0].id;

    const compRes = await request(app)
      .post(`/api/customer/pharmacies/${phId}/report`)
      .set('Authorization', `Bearer ${custToken}`)
      .send({ reason: `Governance test complaint ${tag}` });
    expect(compRes.status).toBe(201);
    const complaintId = compRes.body.complaint.id;

    const listComp = await request(app)
      .get('/api/admin/complaints?status=open')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listComp.status).toBe(200);
    expect(listComp.body.complaints.some((c) => c.id === complaintId)).toBe(true);

    const resComp = await request(app)
      .post(`/api/admin/complaints/${complaintId}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'resolved', note: 'Reviewed with owner' });
    expect(resComp.status).toBe(200);
    expect(resComp.body.complaint.status).toBe('resolved');

    // Audit log filtering by adminId, action, and date
    const today = new Date().toISOString().slice(0, 10);
    const auditRes = await request(app)
      .get(`/api/admin/audit-log?adminId=${adminId}&action=COMPLAINT_RESOLVED&from=${today}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.logs.length).toBeGreaterThanOrEqual(1);
    expect(auditRes.body.logs[0].action).toBe('COMPLAINT_RESOLVED');

    // CSV exports
    for (const type of ['analytics', 'audit', 'complaints', 'shortages']) {
      const csvRes = await request(app)
        .get(`/api/admin/reports/export?type=${type}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(csvRes.status).toBe(200);
      expect(csvRes.headers['content-type']).toMatch(/text\/csv/);
      expect(csvRes.text.split('\n').length).toBeGreaterThanOrEqual(1);
    }
  });
});
