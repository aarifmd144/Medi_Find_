import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import app from '../app.js';
import { pool, query } from '../config/db.js';
import { runMigrations } from '../migrations/run.js';
import { seedDemoData } from '../migrations/seed.js';
import { markExpiredAndAlertNearExpiry } from '../services/expiryManagementJob.js';

async function login(email) {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ email, password: 'Password123!' });
  expect(res.status).toBe(200);
  return res.body.token;
}

describe('Batch & Expiry Management (FEFO, Expired Blocking & Near-Expiry Alerts)', () => {
  let ownerToken;
  let customerToken;
  let ownerPharmacyId;
  let fefoMedId;
  let expiredMedId;
  const tag = String(Date.now()).slice(-4);
  const expiredMedName = `ExpiredOnly${tag}`;

  beforeAll(async () => {
    await runMigrations();
    await seedDemoData();
    app.set('osrmFetch', async () => ({ ok: false, status: 503 }));

    ownerToken = await login('owner1@medifind.in');
    customerToken = await login('anand@medifind.in');

    const phRes = await query(
      `SELECT p.id FROM pharmacies p JOIN users u ON u.id = p.owner_id WHERE u.email = 'owner1@medifind.in' LIMIT 1`
    );
    ownerPharmacyId = phRes.rows[0].id;

    const m1 = await query(
      `INSERT INTO medicines (name, generic_name, strength, mrp, requires_prescription)
       VALUES ($1, 'FefoGeneric', '500mg', 30.00, FALSE) RETURNING id`,
      [`FefoMed${tag}`]
    );
    fefoMedId = m1.rows[0].id;

    const m2 = await query(
      `INSERT INTO medicines (name, generic_name, strength, mrp, requires_prescription)
       VALUES ($1, 'ExpiredGeneric', '250mg', 20.00, FALSE) RETURNING id`,
      [expiredMedName]
    );
    expiredMedId = m2.rows[0].id;

    // Seed FEFO batches:
    // Batch-Early: expires in 20 days, qty 3
    // Batch-Mid: expires in 50 days, qty 5
    // Batch-Late: expires in 120 days, qty 10
    await query(
      `INSERT INTO pharmacy_stock (pharmacy_id, medicine_id, batch_no, quantity, unit_price, purchase_price, expiry_date, status)
       VALUES
         ($1, $2, 'BATCH-EARLY', 3, 30.00, 20.00, CURRENT_DATE + INTERVAL '20 days', 'active'),
         ($1, $2, 'BATCH-MID', 5, 30.00, 20.00, CURRENT_DATE + INTERVAL '50 days', 'active'),
         ($1, $2, 'BATCH-LATE', 10, 30.00, 20.00, CURRENT_DATE + INTERVAL '120 days', 'active'),
         ($1, $3, 'BATCH-EXPIRED', 50, 20.00, 12.00, CURRENT_DATE - INTERVAL '2 days', 'active')`,
      [ownerPharmacyId, fefoMedId, expiredMedId]
    );
  });

  afterAll(async () => {
    app.set('osrmFetch', null);
    if (fefoMedId) await query(`DELETE FROM medicines WHERE id = $1`, [fefoMedId]);
    if (expiredMedId) await query(`DELETE FROM medicines WHERE id = $1`, [expiredMedId]);
    await pool.end();
  });

  it('consumes earliest-expiring non-expired batch first (FEFO) on reservation and sale', async () => {
    // Reserve 5 units: must take 3 from BATCH-EARLY + 2 from BATCH-MID
    const res = await request(app)
      .post('/api/customer/reservations')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ pharmacyId: ownerPharmacyId, medicineId: fefoMedId, quantity: 5 });

    expect(res.status).toBe(201);
    expect(res.body.reservation.batch_no).toBe('BATCH-EARLY, BATCH-MID');

    const checkAfterRes = await query(
      `SELECT batch_no, quantity FROM pharmacy_stock
       WHERE pharmacy_id = $1 AND medicine_id = $2
       ORDER BY expiry_date ASC`,
      [ownerPharmacyId, fefoMedId]
    );
    expect(checkAfterRes.rows).toEqual([
      { batch_no: 'BATCH-EARLY', quantity: 0 },
      { batch_no: 'BATCH-MID', quantity: 3 },
      { batch_no: 'BATCH-LATE', quantity: 10 },
    ]);

    // Owner records sale of 4 units: must take remaining 3 from BATCH-MID + 1 from BATCH-LATE
    const saleRes = await request(app)
      .post('/api/owner/sales')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ medicineId: fefoMedId, quantity: 4 });
    expect(saleRes.status).toBe(200);
    expect(saleRes.body.consumedBatches.map((b) => b.batchNo)).toEqual(['BATCH-MID', 'BATCH-LATE']);

    const checkAfterSale = await query(
      `SELECT batch_no, quantity FROM pharmacy_stock
       WHERE pharmacy_id = $1 AND medicine_id = $2
       ORDER BY expiry_date ASC`,
      [ownerPharmacyId, fefoMedId]
    );
    expect(checkAfterSale.rows).toEqual([
      { batch_no: 'BATCH-EARLY', quantity: 0 },
      { batch_no: 'BATCH-MID', quantity: 0 },
      { batch_no: 'BATCH-LATE', quantity: 9 },
    ]);
  });

  it('never shows or sells expired batches and marks them expired via daily job + sends near-expiry alerts', async () => {
    // 1. Expired batch must NOT appear in customer search or multi-search
    const searchRes = await request(app).get(`/api/search/pharmacies?q=${encodeURIComponent(expiredMedName)}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.results).toHaveLength(0);

    const multiRes = await request(app)
      .post('/api/search/multi')
      .send({ items: [{ name: expiredMedName, quantity: 1 }], latitude: 13.0498, longitude: 80.2565 });
    expect(multiRes.status).toBe(200);
    expect(multiRes.body.singleStopPharmacies).toHaveLength(0);
    expect(multiRes.body.pharmacyMatches).toHaveLength(0);

    // 2. Expired batch must NOT be reservable or sellable
    const resAttempt = await request(app)
      .post('/api/customer/reservations')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ pharmacyId: ownerPharmacyId, medicineId: expiredMedId, quantity: 1 });
    expect(resAttempt.status).toBe(400);

    const saleAttempt = await request(app)
      .post('/api/owner/sales')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ medicineId: expiredMedId, quantity: 1 });
    expect(saleAttempt.status).toBe(400);

    // 3. Add a 25-day near-expiry batch to test daily job alerts & 30/60/90-day owner list
    await query(
      `INSERT INTO pharmacy_stock (pharmacy_id, medicine_id, batch_no, quantity, unit_price, purchase_price, expiry_date, status)
       VALUES ($1, $2, 'BATCH-NEAR-25', 6, 30.00, 19.50, CURRENT_DATE + INTERVAL '25 days', 'active')`,
      [ownerPharmacyId, fefoMedId]
    );

    const jobRes = await markExpiredAndAlertNearExpiry();
    expect(jobRes.expiredMarked).toBeGreaterThanOrEqual(1);
    expect(jobRes.alertsCreated).toBeGreaterThanOrEqual(1);

    const expRow = await query(
      `SELECT status FROM pharmacy_stock WHERE pharmacy_id = $1 AND medicine_id = $2 AND batch_no = 'BATCH-EXPIRED'`,
      [ownerPharmacyId, expiredMedId]
    );
    expect(expRow.rows[0].status).toBe('expired');

    // 4. Owner near-expiry list (30/60/90 days) returns BATCH-NEAR-25 with suggested action
    const near30 = await request(app)
      .get('/api/owner/near-expiry?days=30')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(near30.status).toBe(200);
    const nearItem = near30.body.items.find((i) => i.batch_no === 'BATCH-NEAR-25');
    expect(nearItem).toBeTruthy();
    expect(nearItem.suggestedAction).toMatch(/return to supplier|discount/i);

    // 5. Owner notifications include near-expiry alert
    const notifRes = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(notifRes.status).toBe(200);
    expect(notifRes.body.notifications.some((n) => n.title.includes('Near-expiry alert'))).toBe(true);
  });
});
