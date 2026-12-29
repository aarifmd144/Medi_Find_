import path from 'path';
import { fileURLToPath } from 'url';
import { pool, query, withTransaction } from '../config/db.js';
import {
  compareSuppliersForMedicine,
  computeDemandForecastAndSafetyStock,
} from './reorderForecastService.js';

/**
 * Daily job that creates DRAFT purchase orders for items predicted to run out
 * within 7 days. Drafts are NEVER sent automatically; the owner reviews and sends them.
 */
export async function generateAutoDraftOrders({ pharmacyId = null } = {}) {
  const params = [];
  let where = `WHERE p.status = 'verified'`;
  if (pharmacyId) {
    params.push(pharmacyId);
    where += ` AND p.id = $1`;
  }

  const { rows: stockRows } = await query(
    `SELECT ps.pharmacy_id,
            p.owner_id,
            p.name AS pharmacy_name,
            ps.medicine_id,
            m.name AS medicine_name,
            SUM(ps.quantity)::int AS total_quantity,
            MIN(ps.low_stock_threshold)::int AS low_stock_threshold
     FROM pharmacy_stock ps
     JOIN pharmacies p ON p.id = ps.pharmacy_id
     JOIN medicines m ON m.id = ps.medicine_id
     ${where}
     GROUP BY ps.pharmacy_id, p.owner_id, p.name, ps.medicine_id, m.name`,
    params
  );

  const createdDrafts = [];

  for (const row of stockRows) {
    const suppliers = await compareSuppliersForMedicine({
      pharmacyId: row.pharmacy_id,
      medicineId: row.medicine_id,
    });
    if (suppliers.length === 0) continue;

    const bestSupplier = suppliers[0];
    const forecast = await computeDemandForecastAndSafetyStock({
      pharmacyId: row.pharmacy_id,
      medicineId: row.medicine_id,
      currentStock: row.total_quantity,
      lowStockThreshold: row.low_stock_threshold,
      leadTimeDays: bestSupplier.expectedDeliveryDays,
      minOrderQty: bestSupplier.minOrderQty,
    });

    if (forecast.daysUntilStockout > 7) continue;

    // Skip if an active or draft PO already exists for this pharmacy & medicine
    const existingRes = await query(
      `SELECT po.id
       FROM purchase_orders po
       JOIN purchase_order_items poi ON poi.purchase_order_id = po.id
       WHERE po.pharmacy_id = $1
         AND poi.medicine_id = $2
         AND po.status IN ('draft', 'requested', 'quoted', 'accepted', 'dispatched')
       LIMIT 1`,
      [row.pharmacy_id, row.medicine_id]
    );
    if (existingRes.rows.length > 0) continue;

    const totalAmount =
      Math.round(bestSupplier.wholesalePrice * forecast.suggestedOrderQty * 100) / 100;

    const draft = await withTransaction(async (client) => {
      const history = [
        {
          status: 'draft',
          actorId: null,
          note: `Auto-drafted: predicted stockout in ${forecast.daysUntilStockout} days`,
          timestamp: new Date().toISOString(),
        },
      ];

      const poRes = await client.query(
        `INSERT INTO purchase_orders (
           pharmacy_id, supplier_id, status, total_amount, notes, status_history
         )
         VALUES ($1, $2, 'draft', $3, $4, $5)
         RETURNING *`,
        [
          row.pharmacy_id,
          bestSupplier.supplierId,
          totalAmount,
          `Auto-drafted for ${row.medicine_name} (${forecast.daysUntilStockout} days of stock left). Review before sending.`,
          JSON.stringify(history),
        ]
      );
      const po = poRes.rows[0];

      await client.query(
        `INSERT INTO purchase_order_items (purchase_order_id, medicine_id, quantity, unit_price)
         VALUES ($1, $2, $3, $4)`,
        [po.id, row.medicine_id, forecast.suggestedOrderQty, bestSupplier.wholesalePrice]
      );

      await client.query(
        `INSERT INTO notifications (user_id, title, message, type)
         VALUES ($1, $2, $3, 'info')`,
        [
          row.owner_id,
          `Draft reorder created: ${row.medicine_name}`,
          `AI forecast predicts ${row.medicine_name} will run out in ${forecast.daysUntilStockout} days. Review draft PO #${po.id} before sending.`,
        ]
      );

      return po;
    });

    createdDrafts.push(draft);
  }

  return { createdCount: createdDrafts.length, drafts: createdDrafts };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  generateAutoDraftOrders()
    .then(async (res) => {
      console.log('Auto-draft orders job complete:', { createdCount: res.createdCount });
      await pool.end();
    })
    .catch(async (err) => {
      console.error('Auto-draft orders job failed:', err);
      await pool.end();
      process.exit(1);
    });
}
