import { query } from '../config/db.js';
import { findMatchingMedicines } from '../utils/fuzzyMatch.js';
import { haversineDistanceMeters } from '../utils/geoExif.js';
import { checkDrugInteractions } from './drugInteractionService.js';
import { getRoadDistancesForPharmacies } from './osrmService.js';
import { findSubstitutesForMedicine } from './substituteService.js';

function routeDistanceKm(originLat, originLng, stops) {
  if (!Number.isFinite(originLat) || !Number.isFinite(originLng) || stops.length === 0) {
    return 0;
  }
  let totalM = 0;
  let curLat = originLat;
  let curLng = originLng;
  for (const stop of stops) {
    if (Number.isFinite(stop.latitude) && Number.isFinite(stop.longitude)) {
      totalM += haversineDistanceMeters(curLat, curLng, stop.latitude, stop.longitude);
      curLat = stop.latitude;
      curLng = stop.longitude;
    }
  }
  return Math.round((totalM / 1000) * 100) / 100;
}

function sortResults(list, sortBy) {
  const copy = [...list];
  copy.sort((a, b) => {
    if (sortBy === 'cheapest') {
      return a.totalPrice - b.totalPrice || a.distanceKm - b.distanceKm;
    }
    if (sortBy === 'fewest_stops') {
      return a.stops - b.stops || a.distanceKm - b.distanceKm || a.totalPrice - b.totalPrice;
    }
    // Default: nearest
    return a.distanceKm - b.distanceKm || a.totalPrice - b.totalPrice;
  });
  return copy;
}

/**
 * Reusable Search Agent tool for both POST /api/search/multi and the AI Assistant.
 * Operates completely locally using Levenshtein fuzzy matching (threshold 0.6)
 * without requiring any external API key.
 */
export async function searchAgentMultiMedicine({
  items = [],
  latitude = null,
  longitude = null,
  sort = 'nearest',
  threshold = 0.6,
  osrmFetchFn = globalThis.fetch,
}) {
  const normalizedItems = items
    .map((item) => ({
      name: String(item.name || '').trim(),
      quantity: Math.max(1, Number.parseInt(item.quantity, 10) || 1),
    }))
    .filter((item) => item.name.length > 0);

  if (normalizedItems.length === 0) {
    return {
      items: [],
      singleStopPharmacies: [],
      bestCombination: null,
      pharmacyMatches: [],
    };
  }

  const originLat = latitude !== null && latitude !== '' ? Number(latitude) : null;
  const originLng = longitude !== null && longitude !== '' ? Number(longitude) : null;

  const [medsRes, stockRes] = await Promise.all([
    query(`SELECT id, name, generic_name, strength, mrp, requires_prescription FROM medicines`),
    query(
      `SELECT p.id AS pharmacy_id,
              p.name AS pharmacy_name,
              p.address,
              p.city,
              p.latitude,
              p.longitude,
              p.is_open,
              ps.medicine_id,
              ps.quantity,
              ps.unit_price
       FROM pharmacies p
       LEFT JOIN pharmacy_stock ps
         ON ps.pharmacy_id = p.id
        AND ps.quantity > 0
        AND ps.status = 'active'
        AND ps.expiry_date > CURRENT_DATE
       WHERE p.status = 'verified'`
    ),
  ]);

  const allMedicines = medsRes.rows;

  // Match each requested medicine name via local fuzzy matching
  const itemMatches = normalizedItems.map((reqItem) => ({
    ...reqItem,
    candidates: findMatchingMedicines(reqItem.name, allMedicines, threshold),
  }));

  // Group verified pharmacies & their stock
  const pharmacyMap = new Map();
  for (const row of stockRes.rows) {
    if (!pharmacyMap.has(row.pharmacy_id)) {
      const pLat = row.latitude != null ? Number(row.latitude) : null;
      const pLng = row.longitude != null ? Number(row.longitude) : null;
      const straightLineKm =
        Number.isFinite(originLat) && Number.isFinite(originLng) && Number.isFinite(pLat) && Number.isFinite(pLng)
          ? Math.round((haversineDistanceMeters(originLat, originLng, pLat, pLng) / 1000) * 100) / 100
          : 0;

      pharmacyMap.set(row.pharmacy_id, {
        pharmacyId: row.pharmacy_id,
        pharmacyName: row.pharmacy_name,
        address: row.address,
        city: row.city,
        latitude: pLat,
        longitude: pLng,
        isOpen: row.is_open,
        straightLineKm,
        distanceKm: straightLineKm,
        stockByMedId: new Map(),
      });
    }
    if (row.medicine_id != null) {
      const ph = pharmacyMap.get(row.pharmacy_id);
      const existing = ph.stockByMedId.get(row.medicine_id);
      const qty = Number(row.quantity) || 0;
      const unitPrice = Number(row.unit_price) || 0;
      if (!existing) {
        ph.stockByMedId.set(row.medicine_id, { quantity: qty, unitPrice });
      } else {
        ph.stockByMedId.set(row.medicine_id, {
          quantity: existing.quantity + qty,
          unitPrice: Math.min(existing.unitPrice, unitPrice),
        });
      }
    }
  }

  // Evaluate per-medicine availability for each verified pharmacy
  const pharmacyEvaluations = [];
  for (const ph of pharmacyMap.values()) {
    const itemsStatus = [];
    const missingItems = [];
    let totalPrice = 0;

    for (const itemMatch of itemMatches) {
      let bestStock = null;
      for (const candidate of itemMatch.candidates) {
        const stock = ph.stockByMedId.get(candidate.medicine.id);
        if (stock && stock.quantity >= itemMatch.quantity) {
          if (!bestStock || candidate.score > bestStock.score) {
            bestStock = {
              medicineId: candidate.medicine.id,
              medicineName: candidate.medicine.name,
              genericName: candidate.medicine.generic_name,
              strength: candidate.medicine.strength,
              requiresPrescription: Boolean(candidate.medicine.requires_prescription),
              unitPrice: stock.unitPrice,
              availableQuantity: stock.quantity,
              score: candidate.score,
            };
          }
        }
      }

      if (bestStock) {
        const lineTotal = Math.round(bestStock.unitPrice * itemMatch.quantity * 100) / 100;
        totalPrice += lineTotal;
        itemsStatus.push({
          medicineId: bestStock.medicineId,
          requestedName: itemMatch.name,
          requestedQuantity: itemMatch.quantity,
          available: true,
          matchedMedicineName: bestStock.medicineName,
          genericName: bestStock.genericName,
          strength: bestStock.strength,
          requiresPrescription: bestStock.requiresPrescription,
          availableQuantity: bestStock.availableQuantity,
          unitPrice: bestStock.unitPrice,
          lineTotal,
        });
      } else {
        missingItems.push(itemMatch.name);
        itemsStatus.push({
          medicineId: itemMatch.candidates[0]?.medicine.id || null,
          requestedName: itemMatch.name,
          requestedQuantity: itemMatch.quantity,
          available: false,
          matchedMedicineName: itemMatch.candidates[0]?.medicine.name || null,
          genericName: itemMatch.candidates[0]?.medicine.generic_name || null,
          strength: itemMatch.candidates[0]?.medicine.strength || null,
          availableQuantity: 0,
          unitPrice: null,
          lineTotal: 0,
        });
      }
    }

    pharmacyEvaluations.push({
      pharmacyId: ph.pharmacyId,
      pharmacyName: ph.pharmacyName,
      address: ph.address,
      city: ph.city,
      latitude: ph.latitude,
      longitude: ph.longitude,
      isOpen: ph.isOpen,
      straightLineKm: ph.straightLineKm,
      roadDistanceKm: ph.straightLineKm,
      travelTimeMinutes: ph.straightLineKm > 0 ? Math.max(1, Math.round((ph.straightLineKm / 25) * 60)) : 1,
      approximateDistance: true,
      distanceNote: 'approximate distance',
      distanceKm: ph.distanceKm,
      stops: 1,
      totalPrice: Math.round(totalPrice * 100) / 100,
      coveredCount: normalizedItems.length - missingItems.length,
      missingItems,
      items: itemsStatus,
    });
  }

  // Enrich the nearest 5 to 10 pharmacies with OSRM road distance and travel time
  const osrmTargetCandidates = pharmacyEvaluations.filter((p) => p.coveredCount > 0);
  const roadMap = await getRoadDistancesForPharmacies({
    originLat,
    originLng,
    pharmacies: osrmTargetCandidates.length > 0 ? osrmTargetCandidates : pharmacyEvaluations,
    fetchFn: osrmFetchFn,
  });

  for (const ph of pharmacyEvaluations) {
    const osrmInfo = roadMap.get(ph.pharmacyId);
    if (osrmInfo) {
      ph.straightLineKm = osrmInfo.straightLineKm;
      ph.roadDistanceKm = osrmInfo.roadDistanceKm;
      ph.travelTimeMinutes = osrmInfo.travelTimeMinutes;
      ph.approximateDistance = osrmInfo.approximateDistance;
      ph.distanceNote = osrmInfo.distanceNote;
      ph.distanceKm = osrmInfo.roadDistanceKm ?? osrmInfo.straightLineKm;
    }
  }

  // 3a. Single-stop pharmacies (have ALL requested medicines in required quantity)
  const singleStopPharmacies = sortResults(
    pharmacyEvaluations.filter((p) => p.missingItems.length === 0),
    sort
  );

  // 3b. Best combination (up to 3 nearby pharmacies covering all items when no single stop has all)
  let bestCombination = null;
  if (singleStopPharmacies.length === 0 && normalizedItems.length > 0) {
    const candidates = pharmacyEvaluations
      .filter((p) => p.coveredCount > 0)
      .sort((a, b) => b.coveredCount - a.coveredCount || a.distanceKm - b.distanceKm)
      .slice(0, 12);

    const comboResults = [];

    const evaluateCombo = (stops) => {
      const assignedItems = [];
      const missingItems = [];
      let totalPrice = 0;

      for (let idx = 0; idx < normalizedItems.length; idx += 1) {
        let chosen = null;
        for (const stop of stops) {
          const itemInfo = stop.items[idx];
          if (itemInfo.available) {
            if (
              !chosen ||
              (sort === 'cheapest'
                ? itemInfo.lineTotal < chosen.lineTotal
                : stop.distanceKm < chosen.stopDistanceKm)
            ) {
              chosen = {
                ...itemInfo,
                pharmacyId: stop.pharmacyId,
                pharmacyName: stop.pharmacyName,
                stopDistanceKm: stop.distanceKm,
              };
            }
          }
        }
        if (chosen) {
          totalPrice += chosen.lineTotal;
          assignedItems.push(chosen);
        } else {
          missingItems.push(normalizedItems[idx].name);
          assignedItems.push({
            requestedName: normalizedItems[idx].name,
            requestedQuantity: normalizedItems[idx].quantity,
            available: false,
            pharmacyId: null,
            pharmacyName: null,
            unitPrice: null,
            lineTotal: 0,
          });
        }
      }

      if (missingItems.length === 0) {
        const totalDistanceKm = Number.isFinite(originLat) && Number.isFinite(originLng)
          ? routeDistanceKm(originLat, originLng, stops)
          : Math.round(stops.reduce((acc, s) => acc + s.distanceKm, 0) * 100) / 100;

        comboResults.push({
          stops: stops.length,
          totalDistanceKm,
          distanceKm: totalDistanceKm,
          totalPrice: Math.round(totalPrice * 100) / 100,
          pharmacies: stops.map((s) => ({
            pharmacyId: s.pharmacyId,
            pharmacyName: s.pharmacyName,
            address: s.address,
            city: s.city,
            latitude: s.latitude,
            longitude: s.longitude,
            distanceKm: s.distanceKm,
            straightLineKm: s.straightLineKm,
            roadDistanceKm: s.roadDistanceKm,
            travelTimeMinutes: s.travelTimeMinutes,
            approximateDistance: s.approximateDistance,
            distanceNote: s.distanceNote,
          })),
          items: assignedItems,
          missingItems: [],
        });
      }
    };

    // Check 2-stop combinations first (smallest set!)
    for (let i = 0; i < candidates.length; i += 1) {
      for (let j = i + 1; j < candidates.length; j += 1) {
        evaluateCombo([candidates[i], candidates[j]]);
      }
    }

    // If no 2-stop combination covers everything, check 3-stop combinations
    if (comboResults.length === 0) {
      for (let i = 0; i < candidates.length; i += 1) {
        for (let j = i + 1; j < candidates.length; j += 1) {
          for (let k = j + 1; k < candidates.length; k += 1) {
            evaluateCombo([candidates[i], candidates[j], candidates[k]]);
          }
        }
      }
    }

    if (comboResults.length > 0) {
      bestCombination = sortResults(comboResults, sort)[0];
    }
  }

  // Suggest substitutes for any requested medicine that is out of stock nearby
  const substituteSuggestions = [];
  for (let idx = 0; idx < normalizedItems.length; idx += 1) {
    const reqItem = normalizedItems[idx];
    const hasAnyStock = pharmacyEvaluations.some((ph) => ph.items[idx]?.available);
    if (!hasAnyStock) {
      const subResult = await findSubstitutesForMedicine({
        requestedName: reqItem.name,
        requestedQuantity: reqItem.quantity,
        originLat,
        originLng,
      });
      substituteSuggestions.push(subResult);
    }
  }

  const drugInteractions =
    normalizedItems.length >= 2
      ? await checkDrugInteractions(normalizedItems.map((i) => i.name))
      : [];

  // Record search logs for admin demand heatmap & search misses (best-effort)
  for (let idx = 0; idx < normalizedItems.length; idx += 1) {
    const reqItem = normalizedItems[idx];
    const foundStock = pharmacyEvaluations.some((ph) => ph.items[idx]?.available);
    try {
      await query(
        `INSERT INTO search_logs (query_text, area, latitude, longitude, found_stock)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          reqItem.name,
          pharmacyEvaluations[0]?.city || 'Chennai',
          Number.isFinite(originLat) ? originLat : null,
          Number.isFinite(originLng) ? originLng : null,
          foundStock,
        ]
      );
    } catch {
      // Non-blocking telemetry
    }
  }

  return {
    items: normalizedItems,
    sort,
    singleStopPharmacies,
    bestCombination,
    substituteSuggestions,
    drugInteractions,
    pharmacyMatches: sortResults(
      pharmacyEvaluations.filter((p) => p.coveredCount > 0),
      sort
    ),
  };
}
