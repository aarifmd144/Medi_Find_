import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import app from '../app.js';
import { pool, query } from '../config/db.js';
import { runMigrations } from '../migrations/run.js';
import { seedDemoData } from '../migrations/seed.js';
import { computeDemandForecastAndSafetyStock } from '../services/reorderForecastService.js';

async function login(email) {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ email, password: 'Password123!' });
  expect(res.status).toBe(200);
  return res.body.token;
}

describe('Fast Barcode Stock Entry, POS Sales (FEFO), Forecast & Reports', () => {
  let ownerToken;
  let ownerPharmacyId;
  let createdMedId;
  const tag = String(Date.now()).slice(-5);
  const barcode = `890999${tag}`;

  beforeAll(async () => {
    await runMigrations();
    await seedDemoData();
    ownerToken = await login('owner1@medifind.in');

    const phRes = await query(
      `SELECT p.id FROM pharmacies p JOIN users u ON u.id = p.owner_id WHERE u.email = 'owner1@medifind.in' LIMIT 1`
    );
    ownerPharmacyId = phRes.rows[0].id;
  });

  afterAll(async () => {
    if (createdMedId) {
      await query(`DELETE FROM medicines WHERE id = $1`, [createdMedId]);
    }
    await pool.end();
  });

  it('adds stock via barcode, looks up by barcode, records POS sale using FEFO, feeds demand forecast, and generates reports', async () => {
    // 1. Quick-add early batch with barcode
    const addEarly = await request(app)
      .post('/api/owner/stock/quick-add')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: `PosMed${tag}`,
        genericName: 'PosGeneric',
        strength: '500mg',
        barcode,
        batchNo: `POS-EARLY-${tag}`,
        quantity: 5,
        unitPrice: 40,
        purchasePrice: 25,
        expiryDate: '2027-03-01',
      });
    expect(addEarly.status).toBe(201);
    createdMedId = addEarly.body.medicineId;

    // 2. Quick-add later batch for the same barcode
    const addLate = await request(app)
      .post('/api/owner/stock/quick-add')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        barcode,
        batchNo: `POS-LATE-${tag}`,
        quantity: 100,
        unitPrice: 40,
        purchasePrice: 25,
        expiryDate: '2028-12-01',
      });
    expect(addLate.status).toBe(201);

    // 3. Barcode lookup returns medicine with total active stock 105
    const lookupRes = await request(app)
      .get(`/api/owner/medicines/lookup?barcode=${encodeURIComponent(barcode)}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(lookupRes.status).toBe(200);
    expect(lookupRes.body.medicines).toHaveLength(1);
    expect(lookupRes.body.medicines[0].available_stock).toBe(105);

    // 4. Record POS sale of 90 units -> consumes 5 from EARLY + 85 from LATE (FEFO)
    // Also 90 units over 30 days => avgDailyDemand = 3.0 (> baseline 2.0)
    const saleRes = await request(app)
      .post('/api/owner/pos/sales')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        customerName: 'Ramesh Kumar',
        items: [{ medicineId: createdMedId, quantity: 90 }],
      });

    expect(saleRes.status).toBe(201);
    expect(saleRes.body.sale.bill_no).toMatch(/^INV-/);
    expect(Number(saleRes.body.sale.total_amount)).toBe(3600);
    expect(saleRes.body.items[0].batchSummary).toContain(`POS-EARLY-${tag} (5)`);
    expect(saleRes.body.items[0].batchSummary).toContain(`POS-LATE-${tag} (85)`);

    // 5. Sales feed the demand forecast automatically (90 / 30 = 3 units/day)
    const forecast = await computeDemandForecastAndSafetyStock({
      pharmacyId: ownerPharmacyId,
      medicineId: createdMedId,
      currentStock: 15,
    });
    expect(forecast.avgDailyDemand).toBe(3);

    // 6. Daily, weekly, and monthly sales reports include the recorded sale
    for (const period of ['daily', 'weekly', 'monthly']) {
      const repRes = await request(app)
        .get(`/api/owner/sales/report?period=${period}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(repRes.status).toBe(200);
      expect(repRes.body.period).toBe(period);
      expect(repRes.body.summary.totalRevenue).toBeGreaterThanOrEqual(3600);
      expect(repRes.body.summary.totalUnits).toBeGreaterThanOrEqual(90);
      expect(repRes.body.summary.totalBills).toBeGreaterThanOrEqual(1);
      expect(repRes.body.series.length).toBeGreaterThanOrEqual(1);
    }
  });
});
