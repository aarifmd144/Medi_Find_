import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import app from '../app.js';
import { pool, query } from '../config/db.js';
import { runMigrations } from '../migrations/run.js';
import { seedDemoData } from '../migrations/seed.js';
import { generateAutoDraftOrders } from '../services/autoDraftOrdersJob.js';

async function login(email) {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ email, password: 'Password123!' });
  expect(res.status).toBe(200);
  return res.body.token;
}

describe('Reorder Workflow, Quotes, Notifications & Idempotent Stock Delivery', () => {
  let ownerToken;
  let supplier1Token;
  let supplier2Token;
  let ownerPharmacyId;
  let testMedId;
  let supplier1Id;
  let supplier2Id;

  beforeAll(async () => {
    await runMigrations();
    await seedDemoData();

    ownerToken = await login('owner1@medifind.in');
    supplier1Token = await login('supplier1@medifind.in');
    supplier2Token = await login('supplier2@medifind.in');

    const phRes = await query(
      `SELECT p.id FROM pharmacies p JOIN users u ON u.id = p.owner_id WHERE u.email = 'owner1@medifind.in' LIMIT 1`
    );
    ownerPharmacyId = phRes.rows[0].id;

    const s1 = await query(`SELECT s.id FROM suppliers s JOIN users u ON u.id = s.user_id WHERE u.email = 'supplier1@medifind.in' LIMIT 1`);
    const s2 = await query(`SELECT s.id FROM suppliers s JOIN users u ON u.id = s.user_id WHERE u.email = 'supplier2@medifind.in' LIMIT 1`);
    supplier1Id = s1.rows[0].id;
    supplier2Id = s2.rows[0].id;

    // Create a dedicated medicine with low stock at owner1's pharmacy
    const mRes = await query(
      `INSERT INTO medicines (name, generic_name, strength, mrp)
       VALUES ($1, 'ReorderGeneric', '500mg', 50.00) RETURNING id`,
      [`ReorderMed_${Date.now()}`]
    );
    testMedId = mRes.rows[0].id;

    await query(
      `INSERT INTO pharmacy_stock (pharmacy_id, medicine_id, batch_no, quantity, unit_price, expiry_date, low_stock_threshold)
       VALUES ($1, $2, 'INIT-LOW-1', 4, 50.00, '2028-01-01', 10)`,
      [ownerPharmacyId, testMedId]
    );
  });

  afterAll(async () => {
    if (testMedId) {
      await query(`DELETE FROM medicines WHERE id = $1`, [testMedId]);
    }
    await pool.end();
  });

  it('supports supplier catalogue CRUD and owner supplier comparison + AI suggested qty', async () => {
    // Supplier 1 adds medicine to catalogue
    const add1 = await request(app)
      .post('/api/supplier/catalogue')
      .set('Authorization', `Bearer ${supplier1Token}`)
      .send({
        medicineId: testMedId,
        wholesalePrice: 30.0,
        minOrderQty: 10,
        availableStock: 300,
        expectedDeliveryDays: 1,
      });
    expect(add1.status).toBe(201);

    // Supplier 2 adds medicine to catalogue
    const add2 = await request(app)
      .post('/api/supplier/catalogue')
      .set('Authorization', `Bearer ${supplier2Token}`)
      .send({
        medicineId: testMedId,
        wholesalePrice: 34.0,
        minOrderQty: 15,
        availableStock: 200,
        expectedDeliveryDays: 2,
      });
    expect(add2.status).toBe(201);

    // Supplier 1 updates stock
    const patchRes = await request(app)
      .patch(`/api/supplier/catalogue/${add1.body.item.id}`)
      .set('Authorization', `Bearer ${supplier1Token}`)
      .send({ availableStock: 350 });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.item.available_stock).toBe(350);

    // Owner checks low-stock with AI forecast & supplier comparison
    const lowRes = await request(app)
      .get('/api/owner/low-stock')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(lowRes.status).toBe(200);
    const lowItem = lowRes.body.items.find((i) => i.medicine_id === testMedId);
    expect(lowItem).toBeTruthy();
    expect(lowItem.forecast.suggestedOrderQty).toBeGreaterThanOrEqual(10);
    expect(lowItem.suppliers.length).toBe(2);
    expect(lowItem.suppliers[0].wholesalePrice).toBe(30);
    expect(lowItem.suppliers[0]).toHaveProperty('expectedDeliveryDays');
    expect(lowItem.suppliers[0]).toHaveProperty('distanceKm');
  });

  it('executes full PO lifecycle (RFQ -> quoted -> accepted -> dispatched -> delivered -> confirmed) and increases stock ONLY ONCE', async () => {
    const orderQty = 25;

    // 1. Owner requests quotes from both suppliers for the same item
    const rfqRes = await request(app)
      .post('/api/owner/purchase-orders')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        supplierIds: [supplier1Id, supplier2Id],
        items: [{ medicineId: testMedId, quantity: orderQty }],
        notes: 'Urgent restock',
      });
    expect(rfqRes.status).toBe(201);
    expect(rfqRes.body.rfqGroupId).toBeTruthy();
    expect(rfqRes.body.orders).toHaveLength(2);

    const poId = rfqRes.body.orders[0].id;
    expect(rfqRes.body.orders[0].status).toBe('requested');
    expect(rfqRes.body.orders[0].requested_at).toBeTruthy();

    // 2. Supplier 1 quotes
    const quoteRes = await request(app)
      .post(`/api/supplier/orders/${poId}/quote`)
      .set('Authorization', `Bearer ${supplier1Token}`)
      .send({
        items: [{ medicineId: testMedId, quotedUnitPrice: 28.5 }],
        note: 'Discounted bulk quote',
      });
    expect(quoteRes.status).toBe(200);
    expect(quoteRes.body.order.status).toBe('quoted');
    expect(quoteRes.body.order.quoted_at).toBeTruthy();
    expect(Number(quoteRes.body.order.total_amount)).toBe(28.5 * orderQty);

    // 3. Owner accepts quote
    const acceptRes = await request(app)
      .post(`/api/owner/purchase-orders/${poId}/accept-quote`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.order.status).toBe('accepted');
    expect(acceptRes.body.order.accepted_at).toBeTruthy();

    // 4. Supplier dispatches
    const dispatchRes = await request(app)
      .post(`/api/supplier/orders/${poId}/dispatch`)
      .set('Authorization', `Bearer ${supplier1Token}`);
    expect(dispatchRes.status).toBe(200);
    expect(dispatchRes.body.order.status).toBe('dispatched');
    expect(dispatchRes.body.order.dispatched_at).toBeTruthy();

    // 5. Supplier marks delivered
    const deliverRes = await request(app)
      .post(`/api/supplier/orders/${poId}/deliver`)
      .set('Authorization', `Bearer ${supplier1Token}`);
    expect(deliverRes.status).toBe(200);
    expect(deliverRes.body.order.status).toBe('delivered');
    expect(deliverRes.body.order.delivered_at).toBeTruthy();
    expect(deliverRes.body.order.status_history.length).toBeGreaterThanOrEqual(5);

    // Check stock before owner confirms delivery
    const beforeStockRes = await query(
      `SELECT COALESCE(SUM(quantity), 0)::int AS total FROM pharmacy_stock WHERE pharmacy_id = $1 AND medicine_id = $2`,
      [ownerPharmacyId, testMedId]
    );
    const stockBefore = beforeStockRes.rows[0].total;

    // 6. Owner confirms delivery with batch number & expiry date -> stock increases
    const batchNo = `BATCH-REORDER-${Date.now()}`;
    const confirm1 = await request(app)
      .post(`/api/owner/purchase-orders/${poId}/confirm-delivery`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        batches: [{ medicineId: testMedId, batchNo, expiryDate: '2029-03-31' }],
      });
    expect(confirm1.status).toBe(200);
    expect(confirm1.body.order.stock_applied).toBe(true);
    expect(confirm1.body.order.owner_confirmed_at).toBeTruthy();

    const afterStockRes = await query(
      `SELECT COALESCE(SUM(quantity), 0)::int AS total FROM pharmacy_stock WHERE pharmacy_id = $1 AND medicine_id = $2`,
      [ownerPharmacyId, testMedId]
    );
    expect(afterStockRes.rows[0].total).toBe(stockBefore + orderQty);

    // 7. Second confirm-delivery call MUST be rejected (409) and stock MUST NOT increase again
    const confirm2 = await request(app)
      .post(`/api/owner/purchase-orders/${poId}/confirm-delivery`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        batches: [{ medicineId: testMedId, batchNo, expiryDate: '2029-03-31' }],
      });
    expect(confirm2.status).toBe(409);

    const afterSecondRes = await query(
      `SELECT COALESCE(SUM(quantity), 0)::int AS total FROM pharmacy_stock WHERE pharmacy_id = $1 AND medicine_id = $2`,
      [ownerPharmacyId, testMedId]
    );
    expect(afterSecondRes.rows[0].total).toBe(stockBefore + orderQty);

    // 8. Both owner and supplier received in-app notifications
    const ownerNotifs = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(ownerNotifs.status).toBe(200);
    expect(ownerNotifs.body.notifications.length).toBeGreaterThanOrEqual(1);

    const supNotifs = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${supplier1Token}`);
    expect(supNotifs.status).toBe(200);
    expect(supNotifs.body.notifications.length).toBeGreaterThanOrEqual(1);
  });

  it('creates DRAFT purchase orders in auto-draft job and never sends them automatically', async () => {
    // Create a second low-stock medicine with 2 units (predicted stockout <= 7 days)
    const mRes = await query(
      `INSERT INTO medicines (name, generic_name, strength, mrp)
       VALUES ($1, 'DraftGeneric', '100mg', 40.00) RETURNING id`,
      [`AutoDraftMed_${Date.now()}`]
    );
    const draftMedId = mRes.rows[0].id;

    try {
      await query(
        `INSERT INTO pharmacy_stock (pharmacy_id, medicine_id, batch_no, quantity, unit_price, expiry_date, low_stock_threshold)
         VALUES ($1, $2, 'DRAFT-LOW-1', 2, 40.00, '2028-01-01', 10)`,
        [ownerPharmacyId, draftMedId]
      );
      await query(
        `INSERT INTO supplier_catalogue (supplier_id, medicine_id, wholesale_price, min_order_qty, available_stock, expected_delivery_days)
         VALUES ($1, $2, 25.00, 10, 100, 2)`,
        [supplier1Id, draftMedId]
      );

      const jobRes = await generateAutoDraftOrders({ pharmacyId: ownerPharmacyId });
      expect(jobRes.createdCount).toBeGreaterThanOrEqual(1);

      const draftPo = jobRes.drafts.find((d) => d.notes?.includes('Auto-drafted'));
      expect(draftPo).toBeTruthy();
      expect(draftPo.status).toBe('draft');
      expect(draftPo.requested_at).toBeNull();

      // Supplier must NOT see draft POs in incoming orders
      const supOrders = await request(app)
        .get('/api/supplier/orders')
        .set('Authorization', `Bearer ${supplier1Token}`);
      expect(supOrders.body.orders.some((o) => o.id === draftPo.id)).toBe(false);

      // Owner reviews and explicitly sends the draft
      const sendRes = await request(app)
        .post(`/api/owner/purchase-orders/${draftPo.id}/send`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(sendRes.status).toBe(200);
      expect(sendRes.body.order.status).toBe('requested');
      expect(sendRes.body.order.requested_at).toBeTruthy();
    } finally {
      await query(`DELETE FROM medicines WHERE id = $1`, [draftMedId]);
    }
  });
});
