import fs from 'fs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import app from '../app.js';
import { pool, query } from '../config/db.js';
import { runMigrations } from '../migrations/run.js';
import { seedDemoData } from '../migrations/seed.js';
import { cleanupExpiredPrescriptions } from '../services/prescriptionCleanup.js';

const SAMPLE_RX_JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01,
  0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
]);

async function login(email) {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ email, password: 'Password123!' });
  expect(res.status).toBe(200);
  return res.body.token;
}

describe('Prescription Scanning, Access Control & Retention Cleanup', () => {
  let customer1Token;
  let customer2Token;
  let fulfillingOwnerToken;
  let otherOwnerToken;
  let rxMedicineId;
  let fulfillingPharmacyId;

  beforeAll(async () => {
    await runMigrations();
    await seedDemoData();

    customer1Token = await login('anand@medifind.in');
    customer2Token = await login('priya@medifind.in');
    fulfillingOwnerToken = await login('owner1@medifind.in');
    otherOwnerToken = await login('owner2@medifind.in');

    // Find an Rx-only medicine (e.g. Amoxicillin) stocked at owner1's pharmacy
    const stockRes = await query(`
      SELECT p.id AS pharmacy_id, m.id AS medicine_id
      FROM pharmacies p
      JOIN users u ON u.id = p.owner_id
      JOIN pharmacy_stock ps ON ps.pharmacy_id = p.id AND ps.quantity > 0
      JOIN medicines m ON m.id = ps.medicine_id AND m.requires_prescription = TRUE
      WHERE u.email = 'owner1@medifind.in'
      LIMIT 1
    `);

    if (stockRes.rows.length > 0) {
      fulfillingPharmacyId = stockRes.rows[0].pharmacy_id;
      rxMedicineId = stockRes.rows[0].medicine_id;
    } else {
      const phRes = await query(`SELECT p.id FROM pharmacies p JOIN users u ON u.id = p.owner_id WHERE u.email = 'owner1@medifind.in' LIMIT 1`);
      const medRes = await query(`SELECT id FROM medicines WHERE requires_prescription = TRUE LIMIT 1`);
      fulfillingPharmacyId = phRes.rows[0].id;
      rxMedicineId = medRes.rows[0].id;
      await query(
        `INSERT INTO pharmacy_stock (pharmacy_id, medicine_id, batch_no, quantity, unit_price, expiry_date)
         VALUES ($1, $2, 'RX-TEST-BATCH', 20, 85.50, '2028-01-01')
         ON CONFLICT (pharmacy_id, medicine_id, batch_no) DO NOTHING`,
        [fulfillingPharmacyId, rxMedicineId]
      );
    }

    // Mock OCR runner for fast deterministic test without external API key
    app.set('ocrRunner', async () => 'Tab Amoxycilin 250mg twice daily\nTab Paracetamol 500mg SOS');
  });

  afterAll(async () => {
    app.set('ocrRunner', null);
    await pool.end();
  });

  it('falls back to Tesseract OCR + fuzzy match, flags low-confidence & Rx-only items, and enforces secure image access', async () => {
    // 1. Scan prescription as customer1
    const scanRes = await request(app)
      .post('/api/prescriptions/scan')
      .set('Authorization', `Bearer ${customer1Token}`)
      .attach('prescriptionImage', SAMPLE_RX_JPEG, {
        filename: 'rx.jpg',
        contentType: 'image/jpeg',
      });

    expect(scanRes.status).toBe(201);
    expect(scanRes.body.extractionMethod).toBe('tesseract_ocr');
    expect(scanRes.body.disclaimer).toMatch(/confirm with the pharmacist/i);
    expect(scanRes.body.retentionDays).toBeGreaterThanOrEqual(1);
    expect(scanRes.body.items.length).toBeGreaterThanOrEqual(2);

    const amoxItem = scanRes.body.items.find((i) => i.name.toLowerCase().includes('amoxicillin'));
    expect(amoxItem).toBeTruthy();
    expect(amoxItem.requiresPrescription).toBe(true);
    expect(amoxItem.strength).toBe('250mg');

    const prescriptionId = scanRes.body.prescriptionId;

    // 2. Reserving an Rx-only medicine WITHOUT prescriptionId is rejected
    const noRxRes = await request(app)
      .post('/api/customer/reservations')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ pharmacyId: fulfillingPharmacyId, medicineId: rxMedicineId, quantity: 1 });
    expect(noRxRes.status).toBe(400);
    expect(noRxRes.body.error).toMatch(/Rx-only/i);

    // 3. Reserving WITH prescriptionId succeeds and flags requires_prescription_at_pickup
    const withRxRes = await request(app)
      .post('/api/customer/reservations')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({
        pharmacyId: fulfillingPharmacyId,
        medicineId: rxMedicineId,
        quantity: 1,
        prescriptionId,
      });
    expect(withRxRes.status).toBe(201);
    expect(withRxRes.body.reservation.prescription_id).toBe(prescriptionId);
    expect(withRxRes.body.reservation.requires_prescription_at_pickup).toBe(true);

    // 4. Image access control:
    // - Unauthenticated -> 401
    const unauthImg = await request(app).get(`/api/prescriptions/${prescriptionId}/image`);
    expect(unauthImg.status).toBe(401);

    // - Owning customer -> 200
    const cust1Img = await request(app)
      .get(`/api/prescriptions/${prescriptionId}/image`)
      .set('Authorization', `Bearer ${customer1Token}`);
    expect(cust1Img.status).toBe(200);

    // - Fulfilling pharmacy owner -> 200
    const owner1Img = await request(app)
      .get(`/api/prescriptions/${prescriptionId}/image`)
      .set('Authorization', `Bearer ${fulfillingOwnerToken}`);
    expect(owner1Img.status).toBe(200);

    // - Other customer -> 403
    const cust2Img = await request(app)
      .get(`/api/prescriptions/${prescriptionId}/image`)
      .set('Authorization', `Bearer ${customer2Token}`);
    expect(cust2Img.status).toBe(403);

    // - Non-fulfilling pharmacy owner -> 403
    const owner2Img = await request(app)
      .get(`/api/prescriptions/${prescriptionId}/image`)
      .set('Authorization', `Bearer ${otherOwnerToken}`);
    expect(owner2Img.status).toBe(403);
  });

  it('deletes expired prescription images and rows via cleanupExpiredPrescriptions', async () => {
    const scanRes = await request(app)
      .post('/api/prescriptions/scan')
      .set('Authorization', `Bearer ${customer1Token}`)
      .attach('prescriptionImage', SAMPLE_RX_JPEG, {
        filename: 'expired-rx.jpg',
        contentType: 'image/jpeg',
      });

    expect(scanRes.status).toBe(201);
    const expiredId = scanRes.body.prescriptionId;

    const { rows } = await query(`SELECT image_path FROM prescriptions WHERE id = $1`, [expiredId]);
    const filePath = rows[0].image_path;
    expect(fs.existsSync(filePath)).toBe(true);

    // Backdate expires_at to simulate retention expiry
    await query(`UPDATE prescriptions SET expires_at = NOW() - INTERVAL '1 day' WHERE id = $1`, [expiredId]);

    const cleanupRes = await cleanupExpiredPrescriptions();
    expect(cleanupRes.deletedCount).toBeGreaterThanOrEqual(1);
    expect(fs.existsSync(filePath)).toBe(false);

    const checkDb = await query(`SELECT id FROM prescriptions WHERE id = $1`, [expiredId]);
    expect(checkDb.rows).toHaveLength(0);
  });
});
