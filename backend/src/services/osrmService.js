const OSRM_BASE_URL = 'https://router.project-osrm.org/table/v1/driving';
const OSRM_TIMEOUT_MS = 3000;
const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_OSRM_DESTINATIONS = 10;

const roadDistanceCache = new Map();

export function clearRoadDistanceCache() {
  roadDistanceCache.clear();
}

function buildCacheKey(originLat, originLng, destinations) {
  const ids = destinations.map((d) => d.pharmacyId).join(',');
  return `${originLat.toFixed(4)},${originLng.toFixed(4)}|${ids}`;
}

function buildFallbackMap(destinations) {
  const map = new Map();
  for (const dest of destinations) {
    const straight = dest.straightLineKm ?? dest.distanceKm ?? 0;
    map.set(dest.pharmacyId, {
      straightLineKm: straight,
      roadDistanceKm: straight,
      travelTimeMinutes: straight > 0 ? Math.max(1, Math.round((straight / 25) * 60)) : 1,
      approximateDistance: true,
      distanceNote: 'approximate distance',
      fromCache: false,
    });
  }
  return map;
}

/**
 * Enrich the nearest 5 to 10 pharmacies (already filtered/sorted by Haversine)
 * with road distance (km) and travel time (minutes) via a single public OSRM
 * table request. Falls back silently to Haversine on error or 3s timeout.
 */
export async function getRoadDistancesForPharmacies({
  originLat,
  originLng,
  pharmacies,
  fetchFn = globalThis.fetch,
  timeoutMs = OSRM_TIMEOUT_MS,
}) {
  if (!Number.isFinite(originLat) || !Number.isFinite(originLng) || !pharmacies.length) {
    return new Map();
  }

  // Only query OSRM for the nearest up to 10 pharmacies with valid coordinates
  const nearest = pharmacies
    .filter((p) => Number.isFinite(p.latitude) && Number.isFinite(p.longitude))
    .sort((a, b) => (a.straightLineKm ?? a.distanceKm) - (b.straightLineKm ?? b.distanceKm))
    .slice(0, MAX_OSRM_DESTINATIONS);

  if (nearest.length === 0) {
    return new Map();
  }

  const cacheKey = buildCacheKey(originLat, originLng, nearest);
  const cached = roadDistanceCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    const cachedMap = new Map();
    for (const [id, entry] of cached.data.entries()) {
      cachedMap.set(id, { ...entry, fromCache: true });
    }
    return cachedMap;
  }

  const coords = [
    `${originLng},${originLat}`,
    ...nearest.map((p) => `${p.longitude},${p.latitude}`),
  ].join(';');
  const destIndices = nearest.map((_, idx) => idx + 1).join(';');
  const url = `${OSRM_BASE_URL}/${coords}?sources=0&destinations=${destIndices}&annotations=distance,duration`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchFn(url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`OSRM HTTP ${response.status}`);
    }
    const payload = await response.json();
    const distances = payload?.distances?.[0];
    const durations = payload?.durations?.[0];

    if (!Array.isArray(distances) || !Array.isArray(durations)) {
      throw new Error('Invalid OSRM table response');
    }

    const resultMap = new Map();
    for (let i = 0; i < nearest.length; i += 1) {
      const dest = nearest[i];
      const distM = distances[i];
      const durS = durations[i];
      const straight = dest.straightLineKm ?? dest.distanceKm ?? 0;

      if (typeof distM === 'number' && Number.isFinite(distM) && typeof durS === 'number' && Number.isFinite(durS)) {
        resultMap.set(dest.pharmacyId, {
          straightLineKm: straight,
          roadDistanceKm: Math.round((distM / 1000) * 100) / 100,
          travelTimeMinutes: Math.max(1, Math.round(durS / 60)),
          approximateDistance: false,
          distanceNote: null,
          fromCache: false,
        });
      } else {
        resultMap.set(dest.pharmacyId, {
          straightLineKm: straight,
          roadDistanceKm: straight,
          travelTimeMinutes: straight > 0 ? Math.max(1, Math.round((straight / 25) * 60)) : 1,
          approximateDistance: true,
          distanceNote: 'approximate distance',
          fromCache: false,
        });
      }
    }

    roadDistanceCache.set(cacheKey, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      data: resultMap,
    });

    return resultMap;
  } catch {
    return buildFallbackMap(nearest);
  } finally {
    clearTimeout(timer);
  }
}
