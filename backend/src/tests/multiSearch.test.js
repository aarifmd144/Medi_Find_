import bcrypt from 'bcryptjs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import app from '../app.js';
import { pool, query } from '../config/db.js';
import { runMigrations } from '../migrations/run.js';
import { seedDemoData } from '../migrations/seed.js';
import { levenshteinSimilarity, matchMedicineName } from '../utils/fuzzyMatch.js';

describe('Multi-Medicine Search, Fuzzy Matching & Split Combinations', () => {
  const createdUserIds = [];
  const createdMedicineIds = [];
  const shortTag = String(Date.now()).slice(-4);
  const prefix = `MS${shortTag}`;
  const medAlpha = `AlphaCure${shortTag}`;
  const medBeta = `BetaDerm${shortTag}`;
  const medBetaGeneric = `Hydrocorti${shortTag}`;
  const medGamma = `GammaCardio${shortTag}`;

  beforeAll(async () => {
    await runMigrations();
    await seedDemoData();

    const hash = await bcrypt.hash('Password123!', 10);

    // Create 3 unique medicines with distinct names for deterministic split-pharmacy testing
    const meds = [
      [medAlpha, `Analgesic${shortTag}`, '100mg', 50],
      [medBeta, medBetaGeneric, '200mg', 80],
      [medGamma, `Statin${shortTag}`, '300mg', 120],
    ];
    for (const [name, generic, strength, mrp] of meds) {
      const res = await query(
        `INSERT INTO medicines (name, generic_name, strength, mrp)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [name, generic, strength, mrp]
      );
      createdMedicineIds.push(res.rows[0].id);
    }

    // Create 3 verified pharmacies:
    // Ph1 (nearest): has Alpha + Beta (cheaper Alpha)
    // Ph2 (mid): has Gamma
    // Ph3 (far): has Alpha (more expensive)
    const pharmacies = [
      { name: `${prefix} Pharmacy One`, lat: 13.05, lng: 80.2565, lic: `${prefix}-L1` },
      { name: `${prefix} Pharmacy Two`, lat: 13.055, lng: 80.26, lic: `${prefix}-L2` },
      { name: `${prefix} Pharmacy Three`, lat: 13.08, lng: 80.28, lic: `${prefix}-L3` },
    ];

    const phIds = [];
    for (let i = 0; i < pharmacies.length; i += 1) {
      const uRes = await query(
        `INSERT INTO users (full_name, email, password_hash, role, status)
         VALUES ($1, $2, $3, 'owner', 'active')
         RETURNING id`,
        [`Owner ${i}`, `ms-owner-${prefix}-${i}@medifind.in`, hash]
      );
      createdUserIds.push(uRes.rows[0].id);

      const pRes = await query(
        `INSERT INTO pharmacies (owner_id, name, drug_licence_no, gstin, phone, address, city, latitude, longitude, status)
         VALUES ($1, $2, $3, '33AAACX1111A1Z1', '+91-90000-00001', '10 Test St', 'Chennai', $4, $5, 'verified')
         RETURNING id`,
        [uRes.rows[0].id, pharmacies[i].name, pharmacies[i].lic, pharmacies[i].lat, pharmacies[i].lng]
      );
      phIds.push(pRes.rows[0].id);
    }

    // Stock distribution so NO single pharmacy has all 3 medicines:
    // Ph1: Alpha (qty 20, Rs 45), Beta (qty 20, Rs 75)
    // Ph2: Gamma (qty 20, Rs 115)
    // Ph3: Alpha (qty 20, Rs 60)
    await query(
      `INSERT INTO pharmacy_stock (pharmacy_id, medicine_id, batch_no, quantity, unit_price, expiry_date)
       VALUES
         ($1, $4, 'B1', 20, 45.00, '2028-01-01'),
         ($1, $5, 'B2', 20, 75.00, '2028-01-01'),
         ($2, $6, 'B3', 20, 115.00, '2028-01-01'),
         ($3, $4, 'B4', 20, 60.00, '2028-01-01')`,
      [phIds[0], phIds[1], phIds[2], createdMedicineIds[0], createdMedicineIds[1], createdMedicineIds[2]]
    );
    // Mock OSRM so multi-search tests run deterministically without network latency
    app.set('osrmFetch', async () => ({ ok: false, status: 503 }));
  });

  afterAll(async () => {
    app.set('osrmFetch', null);
    if (createdUserIds.length > 0) {
      await query(`DELETE FROM users WHERE id = ANY($1::int[])`, [createdUserIds]);
    }
    if (createdMedicineIds.length > 0) {
      await query(`DELETE FROM medicines WHERE id = ANY($1::int[])`, [createdMedicineIds]);
    }
    await pool.end();
  });

  it('performs local Levenshtein fuzzy matching (~0.6 threshold) on brand and generic names without an API key', () => {
    const amox = { name: 'Amoxicillin', generic_name: 'Amoxicillin Trihydrate', strength: '250mg' };
    const para = { name: 'Paracetamol', generic_name: 'Acetaminophen', strength: '500mg' };

    expect(levenshteinSimilarity('Amoxycilin', 'Amoxicillin')).toBeGreaterThanOrEqual(0.6);
    expect(matchMedicineName('Amoxycilin', amox, 0.6).matched).toBe(true);
    expect(matchMedicineName('Acetaminophen', para, 0.6).matched).toBe(true);
    expect(matchMedicineName('Acetaminofen', para, 0.6).matched).toBe(true);
    expect(matchMedicineName('CompletelyUnrelatedDrugXYZ', para, 0.6).matched).toBe(false);
  });

  it('returns single-stop pharmacies ranked by distance and supports cheapest / fewest_stops sorting', async () => {
    // Search only Alpha (both Ph1 and Ph3 have it -> 2 single-stop pharmacies)
    const nearestRes = await request(app)
      .post('/api/search/multi')
      .send({
        items: [{ name: medAlpha, quantity: 2 }],
        latitude: 13.0498,
        longitude: 80.2565,
        sort: 'nearest',
      });

    expect(nearestRes.status).toBe(200);
    expect(nearestRes.body.singleStopPharmacies.length).toBe(2);
    expect(nearestRes.body.singleStopPharmacies[0].pharmacyName).toBe(`${prefix} Pharmacy One`);
    expect(nearestRes.body.singleStopPharmacies[0].totalPrice).toBe(90);
    expect(nearestRes.body.singleStopPharmacies[0].items[0].available).toBe(true);
    expect(nearestRes.body.singleStopPharmacies[0].missingItems).toHaveLength(0);

    const cheapestRes = await request(app)
      .post('/api/search/multi')
      .send({
        items: [{ name: medAlpha, quantity: 2 }],
        latitude: 13.0498,
        longitude: 80.2565,
        sort: 'cheapest',
      });

    expect(cheapestRes.status).toBe(200);
    expect(cheapestRes.body.singleStopPharmacies[0].totalPrice).toBe(90);
    expect(cheapestRes.body.singleStopPharmacies[1].totalPrice).toBe(120);
  });

  it('suggests the smallest combination (<= 3 stops) with total distance & price when no single pharmacy has everything', async () => {
    // Use generic name for Beta to verify brand + generic matching in multi-search
    const res = await request(app)
      .post('/api/search/multi')
      .send({
        items: [
          { name: medAlpha, quantity: 2 },
          { name: medBetaGeneric, quantity: 1 },
          { name: medGamma, quantity: 1 },
        ],
        latitude: 13.0498,
        longitude: 80.2565,
        sort: 'fewest_stops',
      });

    expect(res.status).toBe(200);
    expect(res.body.singleStopPharmacies).toHaveLength(0);
    expect(res.body.bestCombination).toBeTruthy();
    expect(res.body.bestCombination.stops).toBe(2); // Ph1 + Ph2 (smallest set <= 3)
    expect(res.body.bestCombination.totalPrice).toBe(2 * 45 + 75 + 115); // 280
    expect(res.body.bestCombination.totalDistanceKm).toBeGreaterThanOrEqual(0);
    expect(res.body.bestCombination.missingItems).toHaveLength(0);
    expect(res.body.bestCombination.items).toHaveLength(3);
    expect(res.body.bestCombination.items.every((i) => i.available)).toBe(true);

    // Partial pharmacy matches show missingItems clearly
    const ph1Match = res.body.pharmacyMatches.find((p) => p.pharmacyName === `${prefix} Pharmacy One`);
    expect(ph1Match.missingItems).toEqual([medGamma]);
  });

  it('reuses the local fuzzy search agent tool in POST /api/search/assistant without an API key', async () => {
    const res = await request(app)
      .post('/api/search/assistant')
      .send({ query: medBetaGeneric });

    expect(res.status).toBe(200);
    expect(res.body.recommendations.length).toBeGreaterThanOrEqual(1);
    expect(res.body.recommendations[0].pharmacy_name).toBe(`${prefix} Pharmacy One`);
  });
});
