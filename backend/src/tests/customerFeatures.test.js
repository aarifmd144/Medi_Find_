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

describe('Customer Features: Tracking, Ownership, Delivery, Reviews, Auto-Suspend & Reminders', () => {
  let cust1Token;
  let cust2Token;
  let cust3Token;
  let owner1Token;
  let testPharmacyId;
  let testOwnerUserId;
  let nonRxMedId;
  const tag = String(Date.now()).slice(-5);

  beforeAll(async () => {
    await runMigrations();
    await seedDemoData();

    cust1Token = await login('anand@medifind.in');
    cust2Token = await login('priya@medifind.in');
    cust3Token = await login('karthik@medifind.in');
    owner1Token = await login('owner1@medifind.in');

    // Create an isolated verified pharmacy for complaint/review tests so we don't mutate owner1's pharmacy status
    const hash = await bcrypt.hash('Password123!', 10);
    const uRes = await query(
      `INSERT INTO users (full_name, email, password_hash, role, status)
       VALUES ($1, $2, $3, 'owner', 'active') RETURNING id`,
      [`CF Owner ${tag}`, `cf-owner-${tag}@medifind.in`, hash]
    );
    testOwnerUserId = uRes.rows[0].id;

    const pRes = await query(
      `INSERT INTO pharmacies (owner_id, name, drug_licence_no, gstin, phone, address, city, latitude, longitude, status)
       VALUES ($1, $2, $3, '33AAACF9999F1Z1', '+91-90000-11111', '99 CF St', 'Chennai', 13.05, 80.25, 'verified')
       RETURNING id`,
      [testOwnerUserId, `CFPharmacy_${tag}`, `CF-LIC-${tag}`]
    );
    testPharmacyId = pRes.rows[0].id;

    const mRes = await query(
      `SELECT id FROM medicines WHERE requires_prescription = FALSE LIMIT 1`
    );
    nonRxMedId = mRes.rows[0].id;

    await query(
      `INSERT INTO pharmacy_stock (pharmacy_id, medicine_id, batch_no, quantity, unit_price, expiry_date, status)
       VALUES ($1, $2, 'CF-B1', 50, 32.00, '2028-06-01', 'active')`,
      [testPharmacyId, nonRxMedId]
    );
  });

  afterAll(async () => {
    if (testOwnerUserId) {
      await query(`DELETE FROM users WHERE id = $1`, [testOwnerUserId]);
    }
    await pool.end();
  });

  it('enforces reservation ownership, tracks statuses with notifications, and handles home delivery requests', async () => {
    // 1. Customer 1 creates a reservation with home delivery requested at owner1's pharmacy
    const ph1Res = await query(
      `SELECT p.id FROM pharmacies p JOIN users u ON u.id = p.owner_id WHERE u.email = 'owner1@medifind.in' LIMIT 1`
    );
    const owner1PharmacyId = ph1Res.rows[0].id;
    await query(
      `INSERT INTO pharmacy_stock (pharmacy_id, medicine_id, batch_no, quantity, unit_price, expiry_date, status)
       VALUES ($1, $2, $3, 20, 32.00, '2028-06-01', 'active')
       ON CONFLICT (pharmacy_id, medicine_id, batch_no) DO UPDATE SET quantity = 20`,
      [owner1PharmacyId, nonRxMedId, `CF-O1-${tag}`]
    );

    const createRes = await request(app)
      .post('/api/customer/reservations')
      .set('Authorization', `Bearer ${cust1Token}`)
      .send({
        pharmacyId: owner1PharmacyId,
        medicineId: nonRxMedId,
        quantity: 1,
        deliveryRequested: true,
        deliveryAddress: '12 Marina Beach Rd, Chennai',
        deliveryPreferredTime: '6:00 PM - 8:00 PM',
      });

    expect(createRes.status).toBe(201);
    const resId = createRes.body.reservation.id;
    expect(createRes.body.reservation.status).toBe('reserved');
    expect(createRes.body.reservation.delivery_requested).toBe(true);
    expect(createRes.body.reservation.delivery_status).toBe('requested');

    // 2. Ownership enforcement: Customer 2 CANNOT see or cancel Customer 1's reservation
    const cust2List = await request(app)
      .get('/api/customer/reservations')
      .set('Authorization', `Bearer ${cust2Token}`);
    expect(cust2List.status).toBe(200);
    expect(cust2List.body.reservations.some((r) => r.id === resId)).toBe(false);

    const cust2Cancel = await request(app)
      .post(`/api/customer/reservations/${resId}/cancel`)
      .set('Authorization', `Bearer ${cust2Token}`);
    expect(cust2Cancel.status).toBe(403);

    // 3. Owner accepts home delivery and updates status: reserved -> ready_for_pickup -> collected
    const delRes = await request(app)
      .post(`/api/owner/reservations/${resId}/delivery`)
      .set('Authorization', `Bearer ${owner1Token}`)
      .send({ decision: 'accepted' });
    expect(delRes.status).toBe(200);
    expect(delRes.body.reservation.delivery_status).toBe('accepted');

    const readyRes = await request(app)
      .post(`/api/owner/reservations/${resId}/status`)
      .set('Authorization', `Bearer ${owner1Token}`)
      .send({ status: 'ready_for_pickup' });
    expect(readyRes.status).toBe(200);
    expect(readyRes.body.reservation.status).toBe('ready_for_pickup');

    const collectRes = await request(app)
      .post(`/api/owner/reservations/${resId}/status`)
      .set('Authorization', `Bearer ${owner1Token}`)
      .send({ status: 'collected' });
    expect(collectRes.status).toBe(200);
    expect(collectRes.body.reservation.status).toBe('collected');

    // 4. Notifications exist for customer
    const notifRes = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${cust1Token}`);
    expect(notifRes.status).toBe(200);
    expect(notifRes.body.notifications.some((n) => n.title.includes('Home delivery accepted'))).toBe(true);
  });

  it('allows reviews only for collected reservations, blocks duplicate/spam reviews, and auto-suspends at 3 complaints', async () => {
    // 1. Customer 2 has NO collected reservation at testPharmacyId -> 403
    const uncollectedRev = await request(app)
      .post(`/api/customer/pharmacies/${testPharmacyId}/reviews`)
      .set('Authorization', `Bearer ${cust2Token}`)
      .send({ rating: 5, comment: 'Trying to review without buying' });
    expect(uncollectedRev.status).toBe(403);

    // 2. Customer 1 reserves and marks collected at testPharmacyId
    const testOwnerToken = await login(`cf-owner-${tag}@medifind.in`);
    const rRes = await request(app)
      .post('/api/customer/reservations')
      .set('Authorization', `Bearer ${cust1Token}`)
      .send({ pharmacyId: testPharmacyId, medicineId: nonRxMedId, quantity: 1 });
    expect(rRes.status).toBe(201);

    await request(app)
      .post(`/api/owner/reservations/${rRes.body.reservation.id}/status`)
      .set('Authorization', `Bearer ${testOwnerToken}`)
      .send({ status: 'collected' });

    // Spam review blocked (repeated chars / link)
    const spamRes = await request(app)
      .post(`/api/customer/pharmacies/${testPharmacyId}/reviews`)
      .set('Authorization', `Bearer ${cust1Token}`)
      .send({ rating: 5, comment: 'aaaaaaa buy cheap meds http://spam.example' });
    expect(spamRes.status).toBe(400);

    // Valid review succeeds
    const validRev = await request(app)
      .post(`/api/customer/pharmacies/${testPharmacyId}/reviews`)
      .set('Authorization', `Bearer ${cust1Token}`)
      .send({ rating: 5, comment: 'Very helpful pharmacist and quick pickup.' });
    expect(validRev.status).toBe(201);

    // Duplicate review blocked (409)
    const dupRev = await request(app)
      .post(`/api/customer/pharmacies/${testPharmacyId}/reviews`)
      .set('Authorization', `Bearer ${cust1Token}`)
      .send({ rating: 4, comment: 'Second review attempt.' });
    expect(dupRev.status).toBe(409);

    // 3. Three open complaints auto-suspend the pharmacy
    const c1 = await request(app)
      .post(`/api/customer/pharmacies/${testPharmacyId}/report`)
      .set('Authorization', `Bearer ${cust1Token}`)
      .send({ reason: 'Overcharged above MRP' });
    expect(c1.status).toBe(201);
    expect(c1.body.autoSuspended).toBe(false);

    const c2 = await request(app)
      .post(`/api/customer/pharmacies/${testPharmacyId}/report`)
      .set('Authorization', `Bearer ${cust2Token}`)
      .send({ reason: 'Rude behaviour' });
    expect(c2.status).toBe(201);
    expect(c2.body.autoSuspended).toBe(false);

    const c3 = await request(app)
      .post(`/api/customer/pharmacies/${testPharmacyId}/report`)
      .set('Authorization', `Bearer ${cust3Token}`)
      .send({ reason: 'Sold damaged strip' });
    expect(c3.status).toBe(201);
    expect(c3.body.openComplaints).toBe(3);
    expect(c3.body.autoSuspended).toBe(true);

    const phCheck = await query(`SELECT status FROM pharmacies WHERE id = $1`, [testPharmacyId]);
    expect(phCheck.rows[0].status).toBe('suspended');
  });

  it('creates daily medicine reminders and dispatches in-app notifications', async () => {
    const remRes = await request(app)
      .post('/api/customer/reminders')
      .set('Authorization', `Bearer ${cust1Token}`)
      .send({
        medicineName: `Amoxicillin_${tag}`,
        dosage: '1 capsule after lunch',
        reminderTime: '13:00',
        totalDays: 5,
        notifyEmail: false,
      });

    expect(remRes.status).toBe(201);
    expect(remRes.body.reminder.days_remaining).toBe(5);

    const dispatchRes = await request(app)
      .post('/api/customer/reminders/dispatch')
      .set('Authorization', `Bearer ${cust1Token}`);
    expect(dispatchRes.status).toBe(200);
    expect(dispatchRes.body.sentCount).toBeGreaterThanOrEqual(1);

    const notifRes = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${cust1Token}`);
    expect(
      notifRes.body.notifications.some((n) => n.title.includes(`Amoxicillin_${tag}`))
    ).toBe(true);
  });
});
