import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../app.js';
import { pool } from '../config/db.js';
import { runMigrations } from '../migrations/run.js';
import { seedDemoData } from '../migrations/seed.js';
import {
  clearRoadDistanceCache,
  getRoadDistancesForPharmacies,
} from '../services/osrmService.js';

describe('OSRM Road Distance, Caching & Haversine Fallback', () => {
  beforeAll(async () => {
    await runMigrations();
    await seedDemoData();
  });

  beforeEach(() => {
    clearRoadDistanceCache();
    app.set('osrmFetch', null);
  });

  afterAll(async () => {
    app.set('osrmFetch', null);
    await pool.end();
  });

  it('queries OSRM table once for up to 10 nearest pharmacies and caches repeated lookups', async () => {
    const pharmacies = Array.from({ length: 12 }, (_, idx) => ({
      pharmacyId: idx + 1,
      latitude: 13.05 + idx * 0.005,
      longitude: 80.25 + idx * 0.005,
      straightLineKm: 0.5 + idx * 0.6,
    }));

    const mockFetch = vi.fn(async (url) => {
      // Verify only 10 destinations (+ 1 origin = 11 coordinate pairs) are sent
      const coordPart = url.split('/driving/')[1].split('?')[0];
      expect(coordPart.split(';')).toHaveLength(11);

      return {
        ok: true,
        json: async () => ({
          distances: [Array.from({ length: 10 }, (_, i) => (i + 1) * 1200)],
          durations: [Array.from({ length: 10 }, (_, i) => (i + 1) * 180)],
        }),
      };
    });

    const first = await getRoadDistancesForPharmacies({
      originLat: 13.0498,
      originLng: 80.2565,
      pharmacies,
      fetchFn: mockFetch,
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(first.size).toBe(10);
    expect(first.get(1)).toEqual({
      straightLineKm: 0.5,
      roadDistanceKm: 1.2,
      travelTimeMinutes: 3,
      approximateDistance: false,
      distanceNote: null,
      fromCache: false,
    });

    // Second call with same coordinates & pharmacies must hit cache
    const second = await getRoadDistancesForPharmacies({
      originLat: 13.0498,
      originLng: 80.2565,
      pharmacies,
      fetchFn: mockFetch,
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(second.get(1).fromCache).toBe(true);
    expect(second.get(1).roadDistanceKm).toBe(1.2);
  });

  it('falls back silently to Haversine with "approximate distance" when OSRM fails or times out', async () => {
    const pharmacies = [
      { pharmacyId: 101, latitude: 13.055, longitude: 80.26, straightLineKm: 1.8 },
    ];

    const failingFetch = vi.fn(async () => {
      throw new Error('Network error');
    });

    const errResult = await getRoadDistancesForPharmacies({
      originLat: 13.0498,
      originLng: 80.2565,
      pharmacies,
      fetchFn: failingFetch,
    });

    expect(errResult.get(101)).toMatchObject({
      straightLineKm: 1.8,
      roadDistanceKm: 1.8,
      approximateDistance: true,
      distanceNote: 'approximate distance',
    });

    // Timeout test (AbortSignal triggers when fetch hangs past timeoutMs)
    const hangingFetch = vi.fn(
      (_url, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('Aborted')));
        })
    );

    const timeoutResult = await getRoadDistancesForPharmacies({
      originLat: 13.0498,
      originLng: 80.2565,
      pharmacies,
      fetchFn: hangingFetch,
      timeoutMs: 25,
    });

    expect(timeoutResult.get(101)).toMatchObject({
      straightLineKm: 1.8,
      roadDistanceKm: 1.8,
      approximateDistance: true,
      distanceNote: 'approximate distance',
    });
  });

  it('returns road distance, travel time, straight-line distance, and fallback note from POST /api/search/multi', async () => {
    // 1. Mock OSRM success
    app.set('osrmFetch', async () => ({
      ok: true,
      json: async () => ({
        distances: [[2450, 4100, 5200, 6100, 7300, 8400]],
        durations: [[420, 780, 900, 1020, 1140, 1260]],
      }),
    }));

    const okRes = await request(app)
      .post('/api/search/multi')
      .send({
        items: [{ name: 'Paracetamol', quantity: 1 }],
        latitude: 13.0498,
        longitude: 80.2565,
        sort: 'nearest',
      });

    expect(okRes.status).toBe(200);
    expect(okRes.body.pharmacyMatches.length).toBeGreaterThanOrEqual(1);
    const firstMatch = okRes.body.pharmacyMatches[0];
    expect(firstMatch.roadDistanceKm).toBe(2.45);
    expect(firstMatch.travelTimeMinutes).toBe(7);
    expect(typeof firstMatch.straightLineKm).toBe('number');
    expect(firstMatch.approximateDistance).toBe(false);
    expect(firstMatch.distanceNote).toBeNull();

    // 2. Mock OSRM failure -> silent fallback with 'approximate distance'
    clearRoadDistanceCache();
    app.set('osrmFetch', async () => ({ ok: false, status: 503 }));

    const fallbackRes = await request(app)
      .post('/api/search/multi')
      .send({
        items: [{ name: 'Paracetamol', quantity: 1 }],
        latitude: 13.0498,
        longitude: 80.2565,
        sort: 'nearest',
      });

    expect(fallbackRes.status).toBe(200);
    const fallbackMatch = fallbackRes.body.pharmacyMatches[0];
    expect(fallbackMatch.approximateDistance).toBe(true);
    expect(fallbackMatch.distanceNote).toBe('approximate distance');
    expect(fallbackMatch.roadDistanceKm).toBe(fallbackMatch.straightLineKm);
  });
});
