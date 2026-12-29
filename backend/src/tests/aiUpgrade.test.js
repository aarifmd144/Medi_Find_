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

describe('AI Service Upgrade: Interactions, Tamil, Safety, Forecasting & Area Shortages', () => {
  let adminToken;

  beforeAll(async () => {
    await runMigrations();
    await seedDemoData();
    app.set('osrmFetch', async () => ({ ok: false, status: 503 }));
    adminToken = await login('admin@medifind.in');
  });

  afterAll(async () => {
    app.set('osrmFetch', null);
    await pool.end();
  });

  it('checks drug interactions from openFDA/RxNorm dataset and returns "no information available" for unknown pairs', async () => {
    const res = await request(app)
      .post('/api/search/interactions')
      .send({ medicines: ['Clopidogrel', 'Omeprazole', 'Paracetamol'] });

    expect(res.status).toBe(200);
    const known = res.body.interactions.find(
      (i) => i.ingredients.includes('clopidogrel') && i.ingredients.includes('omeprazole')
    );
    expect(known).toBeTruthy();
    expect(known.status).toBe('interaction_found');
    expect(known.severity).toBe('major');
    expect(known.source).toMatch(/openFDA/i);

    const unknown = res.body.interactions.find(
      (i) => i.ingredients.includes('paracetamol') && i.ingredients.includes('omeprazole')
    );
    expect(unknown).toBeTruthy();
    expect(unknown.status).toBe('no_information');
    expect(unknown.description).toBe('no information available');
    expect(unknown.description).not.toMatch(/safe/i);
  });

  it('maps Tamil phrases ("kaichal mathirai" and Tamil script) to Paracetamol in search', async () => {
    const translitRes = await request(app)
      .post('/api/search/multi')
      .send({
        items: [{ name: 'kaichal mathirai', quantity: 1 }],
        latitude: 13.0498,
        longitude: 80.2565,
      });

    expect(translitRes.status).toBe(200);
    expect(translitRes.body.pharmacyMatches.length).toBeGreaterThanOrEqual(1);
    expect(translitRes.body.pharmacyMatches[0].items[0].matchedMedicineName).toBe('Paracetamol');

    const tamilRes = await request(app)
      .post('/api/search/multi')
      .send({
        items: [{ name: 'காய்ச்சல் மாத்திரை', quantity: 1 }],
        latitude: 13.0498,
        longitude: 80.2565,
      });

    expect(tamilRes.status).toBe(200);
    expect(tamilRes.body.pharmacyMatches.length).toBeGreaterThanOrEqual(1);
    expect(tamilRes.body.pharmacyMatches[0].items[0].matchedMedicineName).toBe('Paracetamol');
  });

  it('enforces consultant safety: always includes disclaimer, refuses child dosage, and refers emergencies', async () => {
    const childRes = await request(app)
      .post('/api/search/assistant')
      .send({ query: 'What is the Paracetamol dosage for a 4 year old child?' });

    expect(childRes.status).toBe(200);
    expect(childRes.body.refused).toBe(true);
    expect(childRes.body.safetyFlag).toBe('pediatric_refusal');
    expect(childRes.body.message).toMatch(/doctor|pediatrician/i);
    expect(childRes.body.disclaimer).toMatch(/never replaces a licensed pharmacist or doctor/i);

    const emergencyRes = await request(app)
      .post('/api/search/assistant')
      .send({ query: 'Patient has severe chest pain and breathing difficulty' });

    expect(emergencyRes.status).toBe(200);
    expect(emergencyRes.body.refused).toBe(true);
    expect(emergencyRes.body.safetyFlag).toBe('emergency_referral');
    expect(emergencyRes.body.message).toMatch(/emergency|doctor/i);
    expect(emergencyRes.body.disclaimer).toMatch(/never replaces a licensed pharmacist or doctor/i);
  });

  it('evaluates Least-Squares Trend, ARIMA, and Gradient Boosting on 60-day synthetic sales using WAPE & RMSE and predicts area shortages', async () => {
    const fcRes = await request(app)
      .post('/api/admin/forecast-comparison/run')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(fcRes.status).toBe(200);
    expect(fcRes.body.isSyntheticData).toBe(true);
    expect(fcRes.body.trainDays + fcRes.body.testDays).toBe(60);
    expect(fcRes.body.models).toHaveLength(3);

    const names = fcRes.body.models.map((m) => m.modelName);
    expect(names).toEqual(['least_squares_trend', 'arima_seasonal', 'gradient_boosting']);
    for (const model of fcRes.body.models) {
      expect(typeof model.wape).toBe('number');
      expect(typeof model.rmse).toBe('number');
    }

    // Verify stored in forecast_evaluations table
    const dbEval = await query(`SELECT COUNT(*)::int AS cnt FROM forecast_evaluations WHERE is_synthetic_data = TRUE`);
    expect(dbEval.rows[0].cnt).toBe(3);

    // Area shortage prediction returns flagged items for the next 7 days
    const shRes = await request(app)
      .get('/api/admin/area-shortages')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(shRes.status).toBe(200);
    expect(Array.isArray(shRes.body.shortages)).toBe(true);
    expect(shRes.body.shortages.length).toBeGreaterThanOrEqual(1);
    expect(shRes.body.shortages[0]).toHaveProperty('area');
    expect(shRes.body.shortages[0]).toHaveProperty('totalAreaStock');
    expect(shRes.body.shortages[0]).toHaveProperty('predicted7dDemand');
  });
});
