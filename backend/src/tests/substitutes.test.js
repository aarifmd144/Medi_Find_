import bcrypt from 'bcryptjs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import app from '../app.js';
import { pool, query } from '../config/db.js';
import { runMigrations } from '../migrations/run.js';
import { seedDemoData } from '../migrations/seed.js';
import { resolveBrandToGeneric } from '../utils/brandMapping.js';

describe('Substitute Suggestions & Safety Rules', () => {
  const createdUserIds = [];
  const createdMedicineIds = [];
  const tag = String(Date.now()).slice(-3);
  const outOfStockBrand = `CalpolBr${tag}`;
  const validSubName = `AceGen${tag}`;
  const wrongStrengthName = `Ace650_${tag}`;
  const wrongIngredientName = `Ibu500_${tag}`;
  const uniqueIngredient = `Paracetamol_${tag}`;
  const otherIngredient = `Ibuprofen_${tag}`;

  beforeAll(async () => {
    await runMigrations();
    await seedDemoData();
    app.set('osrmFetch', async () => ({ ok: false, status: 503 }));

    const hash = await bcrypt.hash('Password123!', 10);

    // 1. Verified pharmacy (near) + 1. Unverified pending pharmacy
    const phIds = [];
    for (let i = 0; i < 2; i += 1) {
      const uRes = await query(
        `INSERT INTO users (full_name, email, password_hash, role, status)
         VALUES ($1, $2, $3, 'owner', 'active') RETURNING id`,
        [`Sub Owner ${i}`, `sub-owner-${tag}-${i}@medifind.in`, hash]
      );
      createdUserIds.push(uRes.rows[0].id);

      const pRes = await query(
        `INSERT INTO pharmacies (owner_id, name, drug_licence_no, gstin, phone, address, city, latitude, longitude, status)
         VALUES ($1, $2, $3, '33AAACS9999A1Z1', '+91-90000-00002', '20 Sub St', 'Chennai', $4, $5, $6)
         RETURNING id`,
        [
          uRes.rows[0].id,
          `SubPharmacy${tag}_${i}`,
          `SUB-LIC-${tag}-${i}`,
          13.05 + i * 0.01,
          80.2565 + i * 0.01,
          i === 0 ? 'verified' : 'pending',
        ]
      );
      phIds.push(pRes.rows[0].id);
    }

    // 2. Create medicines + compositions
    const medDefs = [
      { name: outOfStockBrand, ing: uniqueIngredient, strength: '500mg', mrp: 40.0 },
      { name: validSubName, ing: uniqueIngredient, strength: '500mg', mrp: 22.0 },
      { name: wrongStrengthName, ing: uniqueIngredient, strength: '650mg', mrp: 28.0 },
      { name: wrongIngredientName, ing: otherIngredient, strength: '500mg', mrp: 25.0 },
    ];

    for (const def of medDefs) {
      const mRes = await query(
        `INSERT INTO medicines (name, generic_name, strength, mrp, requires_prescription)
         VALUES ($1, $2, $3, $4, FALSE) RETURNING id`,
        [def.name, def.ing, def.strength, def.mrp]
      );
      const medId = mRes.rows[0].id;
      createdMedicineIds.push(medId);

      await query(
        `INSERT INTO medicine_compositions (medicine_id, generic_ingredient, strength, brand_aliases)
         VALUES ($1, $2, $3, $4)`,
        [medId, def.ing, def.strength, def.name === outOfStockBrand ? ['calpol', 'dolo'] : []]
      );
    }

    // 3. Stock:
    // - outOfStockBrand has NO stock anywhere
    // - validSubName stocked at verified pharmacy phIds[0] (qty 30, Rs 22.00) AND pending pharmacy phIds[1] (qty 100, Rs 10.00)
    // - wrongStrengthName stocked at verified pharmacy phIds[0] (qty 50, Rs 28.00)
    // - wrongIngredientName stocked at verified pharmacy phIds[0] (qty 50, Rs 25.00)
    await query(
      `INSERT INTO pharmacy_stock (pharmacy_id, medicine_id, batch_no, quantity, unit_price, expiry_date)
       VALUES
         ($1, $3, 'SUB-B1', 30, 22.00, '2028-01-01'),
         ($2, $3, 'SUB-B2', 100, 10.00, '2028-01-01'),
         ($1, $4, 'SUB-B3', 50, 28.00, '2028-01-01'),
         ($1, $5, 'SUB-B4', 50, 25.00, '2028-01-01')`,
      [phIds[0], phIds[1], createdMedicineIds[1], createdMedicineIds[2], createdMedicineIds[3]]
    );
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

  it('maps common Indian brands (Calpol, Dolo) to Paracetamol', () => {
    expect(resolveBrandToGeneric('Calpol')).toBe('Paracetamol');
    expect(resolveBrandToGeneric('Dolo 650mg')).toBe('Paracetamol');
    expect(resolveBrandToGeneric('Mox 250mg')).toBe('Amoxicillin');
  });

  it('suggests only same-ingredient, same-strength verified substitutes with price difference and disclaimer', async () => {
    const res = await request(app).get(
      `/api/search/substitutes?medicine=${encodeURIComponent(outOfStockBrand)}&quantity=2&latitude=13.0498&longitude=80.2565`
    );

    expect(res.status).toBe(200);
    expect(res.body.disclaimer).toBe('Ask your pharmacist or doctor before switching brands');
    expect(res.body.substitutes).toHaveLength(1);

    const sub = res.body.substitutes[0];
    expect(sub.medicineName).toBe(validSubName);
    expect(sub.strength).toBe('500mg');
    expect(sub.pharmacyName).toBe(`SubPharmacy${tag}_0`); // verified only, pending excluded
    expect(sub.unitPrice).toBe(22);
    expect(sub.priceDifference).toBe(-18); // 22 - 40

    // Ensure wrong strength and wrong active ingredient are NEVER suggested
    const names = res.body.substitutes.map((s) => s.medicineName);
    expect(names).not.toContain(wrongStrengthName);
    expect(names).not.toContain(wrongIngredientName);
  });

  it('returns substituteSuggestions inside POST /api/search/multi when a medicine is out of stock nearby', async () => {
    const res = await request(app)
      .post('/api/search/multi')
      .send({
        items: [{ name: outOfStockBrand, quantity: 1 }],
        latitude: 13.0498,
        longitude: 80.2565,
      });

    expect(res.status).toBe(200);
    expect(res.body.singleStopPharmacies).toHaveLength(0);
    expect(res.body.substituteSuggestions).toHaveLength(1);
    expect(res.body.substituteSuggestions[0].disclaimer).toBe(
      'Ask your pharmacist or doctor before switching brands'
    );
    expect(res.body.substituteSuggestions[0].substitutes[0].medicineName).toBe(validSubName);
  });
});
