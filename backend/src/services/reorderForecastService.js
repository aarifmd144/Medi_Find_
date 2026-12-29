import { query } from '../config/db.js';
import { haversineDistanceMeters } from '../utils/geoExif.js';

/**
 * AI Demand Forecast & Safety Stock tool.
 * Computes average daily demand from 30-day reservation velocity (with a
 * minimum baseline), safety stock, days until stockout, and suggested reorder qty.
 */
export async function computeDemandForecastAndSafetyStock({
  pharmacyId,
  medicineId,
  currentStock = 0,
  lowStockThreshold = 10,
  leadTimeDays = 2,
  minOrderQty = 10,
}) {
  const [resRow, salesRow] = await Promise.all([
    query(
      `SELECT COALESCE(SUM(quantity), 0)::int AS reserved_30d
       FROM reservations
       WHERE pharmacy_id = $1
         AND medicine_id = $2
         AND created_at >= NOW() - INTERVAL '30 days'
         AND status <> 'cancelled'`,
      [pharmacyId, medicineId]
    ),
    query(
      `SELECT COALESCE(SUM(si.quantity), 0)::int AS sold_30d
       FROM sale_items si
       JOIN sales s ON s.id = si.sale_id
       WHERE s.pharmacy_id = $1
         AND si.medicine_id = $2
         AND s.created_at >= NOW() - INTERVAL '30 days'`,
      [pharmacyId, medicineId]
    ),
  ]);

  const reserved30d = Number(resRow.rows[0]?.reserved_30d || 0);
  const sold30d = Number(salesRow.rows[0]?.sold_30d || 0);
  const total30dDemand = reserved30d + sold30d;
  // Baseline daily demand: at least 2 units/day for active SKUs, or 30-day velocity (reservations + POS sales)
  const avgDailyDemand = Math.max(2, Math.round((total30dDemand / 30) * 100) / 100);
  const safetyStock = Math.max(lowStockThreshold, Math.ceil(avgDailyDemand * (leadTimeDays + 1)));
  const daysUntilStockout =
    avgDailyDemand > 0 ? Math.round((currentStock / avgDailyDemand) * 10) / 10 : 999;

  // Target 14-day cover + safety stock minus current stock
  const rawOrderQty = Math.ceil(avgDailyDemand * 14 + safetyStock - currentStock);
  const suggestedOrderQty = Math.max(minOrderQty, rawOrderQty > 0 ? rawOrderQty : minOrderQty);

  return {
    avgDailyDemand,
    safetyStock,
    daysUntilStockout,
    suggestedOrderQty,
  };
}

/**
 * Compare approved suppliers carrying a given medicine by wholesale price,
 * expected delivery days, and distance from the pharmacy.
 */
export async function compareSuppliersForMedicine({ pharmacyId, medicineId }) {
  const [phRes, catRes] = await Promise.all([
    query(`SELECT id, latitude, longitude FROM pharmacies WHERE id = $1`, [pharmacyId]),
    query(
      `SELECT sc.id AS catalogue_id,
              sc.supplier_id,
              sc.medicine_id,
              sc.wholesale_price,
              sc.min_order_qty,
              sc.available_stock,
              sc.expected_delivery_days,
              s.company_name,
              s.city,
              s.latitude,
              s.longitude
       FROM supplier_catalogue sc
       JOIN suppliers s ON s.id = sc.supplier_id
       WHERE sc.medicine_id = $1 AND s.status = 'approved' AND sc.available_stock > 0`,
      [medicineId]
    ),
  ]);

  const phLat = phRes.rows[0]?.latitude != null ? Number(phRes.rows[0].latitude) : null;
  const phLng = phRes.rows[0]?.longitude != null ? Number(phRes.rows[0].longitude) : null;

  return catRes.rows
    .map((row) => {
      const sLat = row.latitude != null ? Number(row.latitude) : null;
      const sLng = row.longitude != null ? Number(row.longitude) : null;
      const distanceKm =
        Number.isFinite(phLat) && Number.isFinite(phLng) && Number.isFinite(sLat) && Number.isFinite(sLng)
          ? Math.round((haversineDistanceMeters(phLat, phLng, sLat, sLng) / 1000) * 100) / 100
          : 0;

      return {
        catalogueId: row.catalogue_id,
        supplierId: row.supplier_id,
        companyName: row.company_name,
        city: row.city,
        wholesalePrice: Number(row.wholesale_price),
        minOrderQty: Number(row.min_order_qty),
        availableStock: Number(row.available_stock),
        expectedDeliveryDays: Number(row.expected_delivery_days),
        distanceKm,
      };
    })
    .sort(
      (a, b) =>
        a.wholesalePrice - b.wholesalePrice ||
        a.expectedDeliveryDays - b.expectedDeliveryDays ||
        a.distanceKm - b.distanceKm
    );
}
