import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import app from '../app.js';
import { pool, query } from '../config/db.js';
import { runMigrations } from '../migrations/run.js';
import { seedDemoData } from '../migrations/seed.js';

const DEMO_PASSWORD = 'Password123!';

const ROLE_ENDPOINTS = {
  customer: '/api/customer/dashboard',
  owner: '/api/owner/dashboard',
  supplier: '/api/supplier/dashboard',
  admin: '/api/admin/dashboard',
};

async function loginAs(email, password = DEMO_PASSWORD) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.token;
}

describe('MediFind Backend Auth, Seed & Role Access', () => {
  const tokens = {};

  beforeAll(async () => {
    await runMigrations();
    await seedDemoData();

    tokens.admin = await loginAs('admin@medifind.in');
    tokens.customer = await loginAs('anand@medifind.in');
    tokens.owner = await loginAs('owner1@medifind.in');
    tokens.supplier = await loginAs('supplier1@medifind.in');
  });

  afterAll(async () => {
    await query(`DELETE FROM users WHERE email LIKE 'test-%@medifind.in'`);
    await pool.end();
  });

  it('seeds 1 admin, 3 customers, 6 pharmacies with owners, 3 suppliers, 25 medicines, and sample stock', async () => {
    const { rows: [counts] } = await query(`
      SELECT
        (SELECT COUNT(*)::int FROM users WHERE role = 'admin') AS admins,
        (SELECT COUNT(*)::int FROM users WHERE role = 'customer') AS customers,
        (SELECT COUNT(*)::int FROM users WHERE role = 'owner') AS owners,
        (SELECT COUNT(*)::int FROM pharmacies) AS pharmacies,
        (SELECT COUNT(*)::int FROM suppliers) AS suppliers,
        (SELECT COUNT(*)::int FROM medicines) AS medicines,
        (SELECT COUNT(*)::int FROM pharmacy_stock) AS stock
    `);

    expect(counts.admins).toBeGreaterThanOrEqual(1);
    expect(counts.customers).toBeGreaterThanOrEqual(3);
    expect(counts.owners).toBeGreaterThanOrEqual(6);
    expect(counts.pharmacies).toBeGreaterThanOrEqual(6);
    expect(counts.suppliers).toBeGreaterThanOrEqual(3);
    expect(counts.medicines).toBeGreaterThanOrEqual(25);
    expect(counts.stock).toBeGreaterThanOrEqual(30);
  });

  it('blocks self-registration as admin on /api/auth/register', async () => {
    const res = await request(app).post('/api/auth/register').send({
      fullName: 'Rogue Admin',
      email: `test-admin-${Date.now()}@medifind.in`,
      password: 'Password123!',
      role: 'admin',
    });

    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/admin/i);
  });

  it('registers customer as active, and owner/supplier as pending', async () => {
    const suffix = Date.now();

    const custRes = await request(app).post('/api/auth/register').send({
      fullName: 'Test Customer',
      email: `test-cust-${suffix}@medifind.in`,
      password: 'Password123!',
      role: 'customer',
    });
    expect(custRes.status).toBe(201);
    expect(custRes.body.user.role).toBe('customer');
    expect(custRes.body.user.status).toBe('active');
    expect(custRes.body.token).toBeTruthy();

    const ownerRes = await request(app).post('/api/auth/register').send({
      fullName: 'Test Owner',
      email: `test-owner-${suffix}@medifind.in`,
      password: 'Password123!',
      role: 'owner',
    });
    expect(ownerRes.status).toBe(201);
    expect(ownerRes.body.user.role).toBe('owner');
    expect(ownerRes.body.user.status).toBe('pending');

    const supplierRes = await request(app).post('/api/auth/register').send({
      fullName: 'Test Supplier',
      email: `test-supplier-${suffix}@medifind.in`,
      password: 'Password123!',
      role: 'supplier',
    });
    expect(supplierRes.status).toBe(201);
    expect(supplierRes.body.user.role).toBe('supplier');
    expect(supplierRes.body.user.status).toBe('pending');
  });

  it('rejects unauthenticated requests to all role routes with 401', async () => {
    for (const endpoint of Object.values(ROLE_ENDPOINTS)) {
      const res = await request(app).get(endpoint);
      expect(res.status).toBe(401);
    }
  });

  it('allows each role on its own route and refuses it with 403 on all other role routes', async () => {
    const roles = Object.keys(ROLE_ENDPOINTS);

    for (const actorRole of roles) {
      for (const targetRole of roles) {
        const res = await request(app)
          .get(ROLE_ENDPOINTS[targetRole])
          .set('Authorization', `Bearer ${tokens[actorRole]}`);

        if (actorRole === targetRole) {
          expect(res.status).toBe(200);
          expect(res.body.role).toBe(actorRole);
        } else {
          expect(res.status).toBe(403);
        }
      }
    }
  });
});
