import http from 'http';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import app from '../app.js';
import { pool, query } from '../config/db.js';
import { clearLoginThrottle } from '../controllers/authController.js';
import { runMigrations } from '../migrations/run.js';
import { seedDemoData } from '../migrations/seed.js';
import { attachStockWebSocket, broadcastStockUpdate } from '../services/wsHub.js';

describe('Security Hardening, Cookie Auth, Defect Fixes & WebSocket Stock', () => {
  beforeAll(async () => {
    await runMigrations();
    await seedDemoData();
  });

  beforeEach(() => {
    clearLoginThrottle();
  });

  afterAll(async () => {
    await query(`DELETE FROM users WHERE email LIKE 'hardening-%@medifind.in'`);
    await pool.end();
  });

  it('sets helmet security headers, rejects disallowed CORS origins, and sanitizes <script> inputs', async () => {
    const healthRes = await request(app).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers['x-content-type-options']).toBe('nosniff');

    const badCors = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil.example.com');
    expect(badCors.status).toBe(403);

    // Sanitizes script tags from request body
    const regRes = await request(app).post('/api/auth/register').send({
      fullName: '<script>alert(1)</script>Clean User',
      email: `hardening-san-${Date.now()}@medifind.in`,
      password: 'Password123!',
      role: 'customer',
    });
    expect(regRes.status).toBe(201);
    expect(regRes.body.user.fullName).toBe('Clean User');
  });

  it('enforces strong password rules and throttles repeated failed login attempts with 429', async () => {
    const weakRes = await request(app).post('/api/auth/register').send({
      fullName: 'Weak Pass',
      email: `hardening-weak-${Date.now()}@medifind.in`,
      password: 'weak',
      role: 'customer',
    });
    expect(weakRes.status).toBe(400);

    // 5 failed logins -> 6th attempt throttled with 429
    const email = `hardening-throttle-${Date.now()}@medifind.in`;
    for (let i = 0; i < 5; i += 1) {
      const fail = await request(app)
        .post('/api/auth/login')
        .send({ email, password: 'WrongPassword1!' });
      expect(fail.status).toBe(401);
    }

    const throttled = await request(app)
      .post('/api/auth/login')
      .send({ email, password: 'WrongPassword1!' });
    expect(throttled.status).toBe(429);
    expect(throttled.headers['retry-after']).toBeTruthy();
  });

  it('authenticates via HTTP-only cookies, rotates refresh tokens, and revokes on logout', async () => {
    const agent = request.agent(app);

    const loginRes = await agent
      .post('/api/auth/login')
      .send({ email: 'anand@medifind.in', password: 'Password123!' });
    expect(loginRes.status).toBe(200);

    const cookies = loginRes.headers['set-cookie'] || [];
    expect(cookies.some((c) => c.startsWith('access_token=') && c.includes('HttpOnly'))).toBe(true);
    expect(cookies.some((c) => c.startsWith('refresh_token=') && c.includes('HttpOnly'))).toBe(true);

    // /me works using HTTP-only cookie without Authorization header
    const meRes = await agent.get('/api/auth/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe('anand@medifind.in');

    // Refresh rotates token
    const refRes = await agent.post('/api/auth/refresh');
    expect(refRes.status).toBe(200);
    expect(refRes.body.user.email).toBe('anand@medifind.in');

    // Logout revokes token & clears cookies
    const outRes = await agent.post('/api/auth/logout');
    expect(outRes.status).toBe(200);

    const afterLogout = await agent.get('/api/auth/me');
    expect(afterLogout.status).toBe(401);
  });

  it('fixes UTC 24h pickup deadline and case-insensitive SQL fallback search', async () => {
    const searchRes = await request(app).get('/api/search/pharmacies?q=pArAcEtAmOl');
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.results.length).toBeGreaterThanOrEqual(1);

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'anand@medifind.in', password: 'Password123!' });
    const token = loginRes.body.token;

    const phRes = await query(
      `SELECT p.id AS pharmacy_id, ps.medicine_id
       FROM pharmacies p
       JOIN pharmacy_stock ps ON ps.pharmacy_id = p.id AND ps.quantity >= 1 AND ps.status = 'active' AND ps.expiry_date > CURRENT_DATE
       JOIN medicines m ON m.id = ps.medicine_id AND m.requires_prescription = FALSE
       WHERE p.status = 'verified'
       LIMIT 1`
    );

    const resCreate = await request(app)
      .post('/api/customer/reservations')
      .set('Authorization', `Bearer ${token}`)
      .send({
        pharmacyId: phRes.rows[0].pharmacy_id,
        medicineId: phRes.rows[0].medicine_id,
        quantity: 1,
      });
    expect(resCreate.status).toBe(201);

    const createdMs = new Date(resCreate.body.reservation.created_at).getTime();
    const expiresMs = new Date(resCreate.body.reservation.expires_at).getTime();
    const diffHours = Math.round((expiresMs - createdMs) / (1000 * 60 * 60));
    expect(diffHours).toBe(24);
  });

  it('broadcasts real-time stock updates over WebSocket /ws/stock', async () => {
    const server = http.createServer(app);
    const wss = attachStockWebSocket(server);

    await new Promise((resolve) => server.listen(0, resolve));
    const { port } = server.address();

    try {
      const received = await new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/stock`);
        ws.on('message', (raw) => {
          const msg = JSON.parse(raw.toString());
          if (msg.type === 'CONNECTED') {
            broadcastStockUpdate({ pharmacyId: 1, medicineId: 2, delta: -3, source: 'test' });
          } else if (msg.type === 'STOCK_UPDATED') {
            ws.close();
            resolve(msg);
          }
        });
        ws.on('error', reject);
      });

      expect(received.type).toBe('STOCK_UPDATED');
      expect(received.pharmacyId).toBe(1);
      expect(received.medicineId).toBe(2);
      expect(received.delta).toBe(-3);
    } finally {
      wss.close();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
