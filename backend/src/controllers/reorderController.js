import { query, withTransaction } from '../config/db.js';
import { consumeFefoStock } from '../services/fefoService.js';
import {
  compareSuppliersForMedicine,
  computeDemandForecastAndSafetyStock,
} from '../services/reorderForecastService.js';
import { broadcastStockUpdate } from '../services/wsHub.js';

async function notifyBothParties(client, { ownerUserId, supplierUserId, title, message, type = 'info' }) {
  if (ownerUserId) {
    await client.query(
      `INSERT INTO notifications (user_id, title, message, type) VALUES ($1, $2, $3, $4)`,
      [ownerUserId, title, message, type]
    );
  }
  if (supplierUserId) {
    await client.query(
      `INSERT INTO notifications (user_id, title, message, type) VALUES ($1, $2, $3, $4)`,
      [supplierUserId, title, message, type]
    );
  }
}

async function getSupplierForUser(userId) {
  const { rows } = await query(`SELECT * FROM suppliers WHERE user_id = $1 LIMIT 1`, [userId]);
  return rows[0] || null;
}

async function getPharmacyForOwner(ownerId) {
  const { rows } = await query(`SELECT * FROM pharmacies WHERE owner_id = $1 ORDER BY id ASC LIMIT 1`, [ownerId]);
  return rows[0] || null;
}

async function attachOrderItems(orders) {
  if (orders.length === 0) return [];
  const ids = orders.map((o) => o.id);
  const { rows: items } = await query(
    `SELECT poi.*, m.name AS medicine_name, m.strength, m.generic_name
     FROM purchase_order_items poi
     JOIN medicines m ON m.id = poi.medicine_id
     WHERE poi.purchase_order_id = ANY($1::int[])
     ORDER BY poi.id ASC`,
    [ids]
  );

  const byPo = new Map();
  for (const item of items) {
    if (!byPo.has(item.purchase_order_id)) byPo.set(item.purchase_order_id, []);
    byPo.get(item.purchase_order_id).push(item);
  }

  return orders.map((o) => ({
    ...o,
    items: byPo.get(o.id) || [],
  }));
}

// ============================================================================
// SUPPLIER CATALOGUE
// ============================================================================

export async function getSupplierCatalogue(req, res, next) {
  try {
    const supplier = await getSupplierForUser(req.user.id);
    if (!supplier) return res.status(404).json({ error: 'Supplier profile not found' });

    const { rows } = await query(
      `SELECT sc.*, m.name AS medicine_name, m.generic_name, m.strength, m.mrp
       FROM supplier_catalogue sc
       JOIN medicines m ON m.id = sc.medicine_id
       WHERE sc.supplier_id = $1
       ORDER BY m.name ASC`,
      [supplier.id]
    );
    return res.json({ catalogue: rows });
  } catch (err) {
    return next(err);
  }
}

export async function upsertSupplierCatalogueItem(req, res, next) {
  try {
    const supplier = await getSupplierForUser(req.user.id);
    if (!supplier) return res.status(404).json({ error: 'Supplier profile not found' });

    const {
      medicineId,
      wholesalePrice,
      minOrderQty = 1,
      availableStock = 0,
      expectedDeliveryDays = 2,
    } = req.body;

    if (!medicineId || wholesalePrice === undefined || Number(wholesalePrice) < 0) {
      return res.status(400).json({ error: 'Valid medicineId and wholesalePrice are required' });
    }

    const { rows } = await query(
      `INSERT INTO supplier_catalogue (
         supplier_id, medicine_id, wholesale_price, min_order_qty, available_stock, expected_delivery_days, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, NOW())
       ON CONFLICT (supplier_id, medicine_id) DO UPDATE SET
         wholesale_price = EXCLUDED.wholesale_price,
         min_order_qty = EXCLUDED.min_order_qty,
         available_stock = EXCLUDED.available_stock,
         expected_delivery_days = EXCLUDED.expected_delivery_days,
         updated_at = NOW()
       RETURNING *`,
      [
        supplier.id,
        Number(medicineId),
        Number(wholesalePrice),
        Math.max(1, Number.parseInt(minOrderQty, 10) || 1),
        Math.max(0, Number.parseInt(availableStock, 10) || 0),
        Math.max(0, Number.parseInt(expectedDeliveryDays, 10) || 0),
      ]
    );

    return res.status(201).json({ item: rows[0] });
  } catch (err) {
    return next(err);
  }
}

export async function updateSupplierCatalogueItem(req, res, next) {
  try {
    const supplier = await getSupplierForUser(req.user.id);
    if (!supplier) return res.status(404).json({ error: 'Supplier profile not found' });

    const itemId = Number(req.params.id);
    const { wholesalePrice, minOrderQty, availableStock, expectedDeliveryDays } = req.body;

    const { rows } = await query(
      `UPDATE supplier_catalogue
       SET wholesale_price = COALESCE($1, wholesale_price),
           min_order_qty = COALESCE($2, min_order_qty),
           available_stock = COALESCE($3, available_stock),
           expected_delivery_days = COALESCE($4, expected_delivery_days),
           updated_at = NOW()
       WHERE id = $5 AND supplier_id = $6
       RETURNING *`,
      [
        wholesalePrice !== undefined ? Number(wholesalePrice) : null,
        minOrderQty !== undefined ? Math.max(1, Number.parseInt(minOrderQty, 10)) : null,
        availableStock !== undefined ? Math.max(0, Number.parseInt(availableStock, 10)) : null,
        expectedDeliveryDays !== undefined ? Math.max(0, Number.parseInt(expectedDeliveryDays, 10)) : null,
        itemId,
        supplier.id,
      ]
    );

    if (rows.length === 0) return res.status(404).json({ error: 'Catalogue item not found' });
    return res.json({ item: rows[0] });
  } catch (err) {
    return next(err);
  }
}

export async function deleteSupplierCatalogueItem(req, res, next) {
  try {
    const supplier = await getSupplierForUser(req.user.id);
    if (!supplier) return res.status(404).json({ error: 'Supplier profile not found' });

    const itemId = Number(req.params.id);
    const { rowCount } = await query(
      `DELETE FROM supplier_catalogue WHERE id = $1 AND supplier_id = $2`,
      [itemId, supplier.id]
    );
    if (rowCount === 0) return res.status(404).json({ error: 'Catalogue item not found' });
    return res.json({ deleted: true });
  } catch (err) {
    return next(err);
  }
}

// ============================================================================
// OWNER: LOW STOCK + AI SUGGESTION + SUPPLIER COMPARISON + PO CREATION
// ============================================================================

export async function getOwnerLowStock(req, res, next) {
  try {
    const pharmacy = await getPharmacyForOwner(req.user.id);
    if (!pharmacy) return res.json({ items: [] });

    const { rows } = await query(
      `SELECT m.id AS medicine_id,
              m.name AS medicine_name,
              m.generic_name,
              m.strength,
              COALESCE(SUM(ps.quantity), 0)::int AS current_stock,
              COALESCE(MIN(ps.low_stock_threshold), 10)::int AS low_stock_threshold
       FROM pharmacy_stock ps
       JOIN medicines m ON m.id = ps.medicine_id
       WHERE ps.pharmacy_id = $1
       GROUP BY m.id, m.name, m.generic_name, m.strength
       HAVING COALESCE(SUM(ps.quantity), 0) <= COALESCE(MIN(ps.low_stock_threshold), 10)
       ORDER BY current_stock ASC`,
      [pharmacy.id]
    );

    const enriched = [];
    for (const row of rows) {
      const suppliers = await compareSuppliersForMedicine({
        pharmacyId: pharmacy.id,
        medicineId: row.medicine_id,
      });
      const best = suppliers[0];
      const forecast = await computeDemandForecastAndSafetyStock({
        pharmacyId: pharmacy.id,
        medicineId: row.medicine_id,
        currentStock: row.current_stock,
        lowStockThreshold: row.low_stock_threshold,
        leadTimeDays: best?.expectedDeliveryDays ?? 2,
        minOrderQty: best?.minOrderQty ?? 10,
      });
      enriched.push({
        ...row,
        forecast,
        suppliers,
      });
    }

    return res.json({ pharmacyId: pharmacy.id, items: enriched });
  } catch (err) {
    return next(err);
  }
}

export async function getSupplierComparison(req, res, next) {
  try {
    const pharmacy = await getPharmacyForOwner(req.user.id);
    if (!pharmacy) return res.status(404).json({ error: 'Pharmacy not found' });

    const medicineId = Number(req.query.medicineId);
    if (!Number.isInteger(medicineId) || medicineId <= 0) {
      return res.status(400).json({ error: 'Valid medicineId is required' });
    }

    const suppliers = await compareSuppliersForMedicine({
      pharmacyId: pharmacy.id,
      medicineId,
    });
    return res.json({ medicineId, suppliers });
  } catch (err) {
    return next(err);
  }
}

export async function getOwnerPurchaseOrders(req, res, next) {
  try {
    const pharmacy = await getPharmacyForOwner(req.user.id);
    if (!pharmacy) return res.json({ orders: [] });

    const { rows } = await query(
      `SELECT po.*, s.company_name AS supplier_name, s.city AS supplier_city
       FROM purchase_orders po
       JOIN suppliers s ON s.id = po.supplier_id
       WHERE po.pharmacy_id = $1
       ORDER BY po.created_at DESC`,
      [pharmacy.id]
    );
    const orders = await attachOrderItems(rows);
    return res.json({ orders });
  } catch (err) {
    return next(err);
  }
}

export async function createPurchaseOrder(req, res, next) {
  try {
    const pharmacy = await getPharmacyForOwner(req.user.id);
    if (!pharmacy) return res.status(404).json({ error: 'Pharmacy not found' });

    const {
      supplierId = null,
      supplierIds = null,
      items = [],
      notes = '',
      asDraft = false,
    } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'At least one item { medicineId, quantity } is required' });
    }

    const targetSupplierIds = Array.isArray(supplierIds) && supplierIds.length > 0
      ? supplierIds.map(Number)
      : supplierId
        ? [Number(supplierId)]
        : [];

    if (targetSupplierIds.length === 0) {
      return res.status(400).json({ error: 'supplierId or supplierIds is required' });
    }

    const rfqGroupId = targetSupplierIds.length > 1 ? `RFQ-${Date.now()}` : null;
    const initialStatus = asDraft ? 'draft' : 'requested';

    const createdOrders = await withTransaction(async (client) => {
      const results = [];

      for (const sId of targetSupplierIds) {
        const supRes = await client.query(
          `SELECT id, user_id, company_name FROM suppliers WHERE id = $1`,
          [sId]
        );
        if (supRes.rows.length === 0) {
          throw Object.assign(new Error(`Supplier ${sId} not found`), { status: 404 });
        }
        const supplier = supRes.rows[0];

        let totalAmount = 0;
        const resolvedItems = [];
        for (const item of items) {
          const medId = Number(item.medicineId);
          const qty = Math.max(1, Number.parseInt(item.quantity, 10) || 1);
          let unitPrice = item.unitPrice !== undefined ? Number(item.unitPrice) : null;

          if (unitPrice === null) {
            const catRes = await client.query(
              `SELECT wholesale_price FROM supplier_catalogue WHERE supplier_id = $1 AND medicine_id = $2`,
              [sId, medId]
            );
            unitPrice = catRes.rows[0] ? Number(catRes.rows[0].wholesale_price) : 0;
          }

          totalAmount += unitPrice * qty;
          resolvedItems.push({ medicineId: medId, quantity: qty, unitPrice });
        }

        const nowIso = new Date().toISOString();
        const history = [
          {
            status: initialStatus,
            actorId: req.user.id,
            note: rfqGroupId ? 'Quote requested' : 'Purchase order created',
            timestamp: nowIso,
          },
        ];

        const poRes = await client.query(
          `INSERT INTO purchase_orders (
             pharmacy_id, supplier_id, rfq_group_id, status, total_amount, notes, status_history, requested_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING *`,
          [
            pharmacy.id,
            sId,
            rfqGroupId,
            initialStatus,
            Math.round(totalAmount * 100) / 100,
            notes || null,
            JSON.stringify(history),
            initialStatus === 'requested' ? nowIso : null,
          ]
        );
        const po = poRes.rows[0];
        const dayPart = String(new Date(po.created_at || Date.now()).getDate()).padStart(2, '0');
        const orderCode = `ORD-${dayPart}-${String(po.id).padStart(2, '0')}`;
        await client.query(`UPDATE purchase_orders SET order_code = $1 WHERE id = $2`, [
          orderCode,
          po.id,
        ]);
        po.order_code = orderCode;

        for (const ri of resolvedItems) {
          await client.query(
            `INSERT INTO purchase_order_items (purchase_order_id, medicine_id, quantity, unit_price)
             VALUES ($1, $2, $3, $4)`,
            [po.id, ri.medicineId, ri.quantity, ri.unitPrice]
          );

          if (initialStatus === 'requested') {
            const catUpd = await client.query(
              `UPDATE supplier_catalogue
               SET available_stock = GREATEST(0, available_stock - $1),
                   updated_at = NOW()
               WHERE supplier_id = $2 AND medicine_id = $3
               RETURNING available_stock`,
              [ri.quantity, sId, ri.medicineId]
            );
            const remaining = catUpd.rows[0]?.available_stock;
            if (remaining !== undefined && Number(remaining) < 20) {
              await client.query(
                `INSERT INTO notifications (user_id, title, message, type)
                 VALUES ($1, $2, $3, 'warning')`,
                [
                  supplier.user_id,
                  `Low supplier stock (${remaining} left)`,
                  `A medicine in your catalogue dropped to ${remaining} units after ${pharmacy.name}'s order.`,
                ]
              );
            }
          }
        }

        if (initialStatus === 'requested') {
          await notifyBothParties(client, {
            ownerUserId: req.user.id,
            supplierUserId: supplier.user_id,
            title: `PO #${po.id} requested`,
            message: `${pharmacy.name} ${rfqGroupId ? 'requested a quote' : 'placed a purchase order'} with ${supplier.company_name}.`,
          });
        }

        results.push(po);
      }

      return attachOrderItems(results);
    });

    return res.status(201).json({
      rfqGroupId,
      orders: createdOrders,
    });
  } catch (err) {
    return next(err);
  }
}

async function transitionOrderStatus({ poId, nextStatus, actorUserId, actorRole, note = '', extraUpdate = null }) {
  return withTransaction(async (client) => {
    const poRes = await client.query(
      `SELECT po.*, p.owner_id, p.name AS pharmacy_name, s.user_id AS supplier_user_id, s.company_name
       FROM purchase_orders po
       JOIN pharmacies p ON p.id = po.pharmacy_id
       JOIN suppliers s ON s.id = po.supplier_id
       WHERE po.id = $1
       FOR UPDATE`,
      [poId]
    );
    if (poRes.rows.length === 0) {
      throw Object.assign(new Error('Purchase order not found'), { status: 404 });
    }
    const po = poRes.rows[0];

    if (actorRole === 'owner' && po.owner_id !== actorUserId) {
      throw Object.assign(new Error('Forbidden'), { status: 403 });
    }
    if (actorRole === 'supplier' && po.supplier_user_id !== actorUserId) {
      throw Object.assign(new Error('Forbidden'), { status: 403 });
    }

    const nowIso = new Date().toISOString();
    const history = Array.isArray(po.status_history) ? [...po.status_history] : [];
    history.push({ status: nextStatus, actorId: actorUserId, note, timestamp: nowIso });

    const tsColMap = {
      requested: 'requested_at',
      quoted: 'quoted_at',
      accepted: 'accepted_at',
      rejected: 'rejected_at',
      dispatched: 'dispatched_at',
      delivered: 'delivered_at',
      cancelled: 'cancelled_at',
    };
    const tsCol = tsColMap[nextStatus];
    const tsSet = tsCol ? `, ${tsCol} = NOW()` : '';

    let totalAmount = Number(po.total_amount);
    if (extraUpdate?.quotedItems) {
      totalAmount = 0;
      for (const qi of extraUpdate.quotedItems) {
        const price = Number(qi.quotedUnitPrice);
        await client.query(
          `UPDATE purchase_order_items
           SET quoted_unit_price = $1
           WHERE purchase_order_id = $2 AND medicine_id = $3`,
          [price, po.id, Number(qi.medicineId)]
        );
      }
      const { rows: itemRows } = await client.query(
        `SELECT quantity, COALESCE(quoted_unit_price, unit_price) AS effective_price
         FROM purchase_order_items WHERE purchase_order_id = $1`,
        [po.id]
      );
      totalAmount = itemRows.reduce((sum, r) => sum + Number(r.effective_price) * Number(r.quantity), 0);
      totalAmount = Math.round(totalAmount * 100) / 100;
    }

    const generatedDeliveryCode =
      (nextStatus === 'accepted' || nextStatus === 'dispatched' || nextStatus === 'delivered') &&
      !po.delivery_code
        ? `DEL-${Math.floor(100000 + Math.random() * 900000)}`
        : po.delivery_code || null;

    if (po.status === 'draft' && nextStatus === 'requested') {
      const { rows: draftItems } = await client.query(
        `SELECT medicine_id, quantity FROM purchase_order_items WHERE purchase_order_id = $1`,
        [po.id]
      );
      for (const di of draftItems) {
        await client.query(
          `UPDATE supplier_catalogue
           SET available_stock = GREATEST(0, available_stock - $1),
               updated_at = NOW()
           WHERE supplier_id = $2 AND medicine_id = $3`,
          [di.quantity, po.supplier_id, di.medicine_id]
        );
      }
    } else if (
      (nextStatus === 'rejected' || nextStatus === 'cancelled') &&
      po.status !== 'draft' &&
      po.status !== 'rejected' &&
      po.status !== 'cancelled'
    ) {
      const { rows: restoreItems } = await client.query(
        `SELECT medicine_id, quantity FROM purchase_order_items WHERE purchase_order_id = $1`,
        [po.id]
      );
      for (const ri of restoreItems) {
        await client.query(
          `UPDATE supplier_catalogue
           SET available_stock = available_stock + $1,
               updated_at = NOW()
           WHERE supplier_id = $2 AND medicine_id = $3`,
          [ri.quantity, po.supplier_id, ri.medicine_id]
        );
      }
    }

    const { rows: updatedRows } = await client.query(
      `UPDATE purchase_orders
       SET status = $1,
           total_amount = $2,
           rejection_reason = COALESCE($3, rejection_reason),
           status_history = $4,
           delivery_code = COALESCE($6, delivery_code),
           updated_at = NOW()
           ${tsSet}
       WHERE id = $5
       RETURNING *`,
      [
        nextStatus,
        totalAmount,
        nextStatus === 'rejected' ? note || 'Rejected' : null,
        JSON.stringify(history),
        po.id,
        generatedDeliveryCode,
      ]
    );

    await notifyBothParties(client, {
      ownerUserId: po.owner_id,
      supplierUserId: po.supplier_user_id,
      title: `PO #${po.id} ${nextStatus}`,
      message: `Order #${po.id} (${po.pharmacy_name} ↔ ${po.company_name}) is now ${nextStatus}.${note ? ` Note: ${note}` : ''}`,
      type: nextStatus === 'rejected' || nextStatus === 'cancelled' ? 'warning' : 'success',
    });

    const [withItems] = await attachOrderItems([updatedRows[0]]);
    return withItems;
  });
}

export async function sendDraftPurchaseOrder(req, res, next) {
  try {
    const order = await transitionOrderStatus({
      poId: Number(req.params.id),
      nextStatus: 'requested',
      actorUserId: req.user.id,
      actorRole: 'owner',
      note: 'Draft reviewed and sent by owner',
    });
    return res.json({ order });
  } catch (err) {
    return next(err);
  }
}

export async function acceptQuotePurchaseOrder(req, res, next) {
  try {
    const order = await transitionOrderStatus({
      poId: Number(req.params.id),
      nextStatus: 'accepted',
      actorUserId: req.user.id,
      actorRole: 'owner',
      note: 'Quote accepted by owner',
    });
    return res.json({ order });
  } catch (err) {
    return next(err);
  }
}

export async function cancelPurchaseOrder(req, res, next) {
  try {
    const order = await transitionOrderStatus({
      poId: Number(req.params.id),
      nextStatus: 'cancelled',
      actorUserId: req.user.id,
      actorRole: 'owner',
      note: req.body?.reason || 'Cancelled by owner',
    });
    return res.json({ order });
  } catch (err) {
    return next(err);
  }
}

/**
 * Owner confirms delivery and enters batch_no + expiry_date per item.
 * Increases pharmacy_stock in a transaction, guarded by stock_applied = FALSE
 * so stock can NEVER be increased twice for the same purchase order.
 */
export async function confirmDeliveryAndRestock(req, res, next) {
  try {
    const poId = Number(req.params.id);
    const { batches = [], deliveryCode } = req.body || {};

    const result = await withTransaction(async (client) => {
      const poRes = await client.query(
        `SELECT po.*, p.owner_id, p.name AS pharmacy_name, s.user_id AS supplier_user_id, s.company_name
         FROM purchase_orders po
         JOIN pharmacies p ON p.id = po.pharmacy_id
         JOIN suppliers s ON s.id = po.supplier_id
         WHERE po.id = $1
         FOR UPDATE`,
        [poId]
      );
      if (poRes.rows.length === 0) {
        throw Object.assign(new Error('Purchase order not found'), { status: 404 });
      }
      const po = poRes.rows[0];
      if (po.owner_id !== req.user.id) {
        throw Object.assign(new Error('Forbidden'), { status: 403 });
      }
      if (!['accepted', 'dispatched', 'delivered'].includes(po.status)) {
        throw Object.assign(
          new Error('Order must be accepted by supplier before confirming delivery'),
          { status: 400 }
        );
      }
      if (po.stock_applied) {
        throw Object.assign(new Error('Delivery already confirmed and stock already applied for this order'), { status: 409 });
      }
      if (po.delivery_code && deliveryCode !== undefined) {
        const normalizedCode = String(deliveryCode || '').trim().toUpperCase();
        if (!normalizedCode || normalizedCode !== po.delivery_code.toUpperCase()) {
          throw Object.assign(
            new Error('Invalid Delivery ID. Please enter the exact Delivery ID provided by the supplier.'),
            { status: 400 }
          );
        }
      }

      const { rows: poItems } = await client.query(
        `SELECT poi.*, m.mrp
         FROM purchase_order_items poi
         JOIN medicines m ON m.id = poi.medicine_id
         WHERE poi.purchase_order_id = $1`,
        [po.id]
      );

      const batchMap = new Map(batches.map((b) => [Number(b.medicineId), b]));

      for (const item of poItems) {
        const batchInfo = batchMap.get(item.medicine_id);
        const batchNo = (batchInfo?.batchNo || `PO-${po.id}-M${item.medicine_id}`).trim();
        const expiryDate = batchInfo?.expiryDate || '2028-06-30';
        const purchasePrice = Number(item.quoted_unit_price ?? item.unit_price ?? 0);
        const retailPrice = Number(item.mrp) || purchasePrice || 10;

        await client.query(
          `UPDATE purchase_order_items
           SET batch_no = $1, expiry_date = $2
           WHERE id = $3`,
          [batchNo, expiryDate, item.id]
        );

        await client.query(
          `INSERT INTO pharmacy_stock (
             pharmacy_id, medicine_id, batch_no, quantity, unit_price, purchase_price, expiry_date, status, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', NOW())
           ON CONFLICT (pharmacy_id, medicine_id, batch_no) DO UPDATE SET
             quantity = pharmacy_stock.quantity + EXCLUDED.quantity,
             purchase_price = EXCLUDED.purchase_price,
             expiry_date = EXCLUDED.expiry_date,
             status = 'active',
             updated_at = NOW()`,
          [po.pharmacy_id, item.medicine_id, batchNo, item.quantity, retailPrice, purchasePrice, expiryDate]
        );
      }

      const nowIso = new Date().toISOString();
      const history = Array.isArray(po.status_history) ? [...po.status_history] : [];
      history.push({
        status: 'confirmed_received',
        actorId: req.user.id,
        note: 'Owner confirmed delivery and updated pharmacy stock',
        timestamp: nowIso,
      });

      const { rows: updatedRows } = await client.query(
        `UPDATE purchase_orders
         SET status = 'delivered',
             delivered_at = COALESCE(delivered_at, NOW()),
             stock_applied = TRUE,
             owner_confirmed_at = NOW(),
             status_history = $1,
             updated_at = NOW()
         WHERE id = $2
         RETURNING *`,
        [JSON.stringify(history), po.id]
      );

      await notifyBothParties(client, {
        ownerUserId: po.owner_id,
        supplierUserId: po.supplier_user_id,
        title: `PO #${po.id} receipt confirmed`,
        message: `${po.pharmacy_name} confirmed receipt of PO #${po.id} and added items to inventory.`,
        type: 'success',
      });

      const [withItems] = await attachOrderItems([updatedRows[0]]);
      return withItems;
    });

    for (const it of result.items || []) {
      broadcastStockUpdate({
        pharmacyId: result.pharmacy_id,
        medicineId: it.medicine_id,
        delta: it.quantity,
        source: 'po_delivery',
      });
    }

    return res.json({ order: result });
  } catch (err) {
    return next(err);
  }
}

// ============================================================================
// SUPPLIER: INCOMING ORDERS & LIFECYCLE
// ============================================================================

export async function getSupplierOrders(req, res, next) {
  try {
    const supplier = await getSupplierForUser(req.user.id);
    if (!supplier) return res.status(404).json({ error: 'Supplier profile not found' });

    const { rows } = await query(
      `SELECT po.*, p.name AS pharmacy_name, p.city AS pharmacy_city, p.address AS pharmacy_address
       FROM purchase_orders po
       JOIN pharmacies p ON p.id = po.pharmacy_id
       WHERE po.supplier_id = $1 AND po.status <> 'draft'
       ORDER BY po.created_at DESC`,
      [supplier.id]
    );
    const orders = await attachOrderItems(rows);
    return res.json({ orders });
  } catch (err) {
    return next(err);
  }
}

export async function quotePurchaseOrder(req, res, next) {
  try {
    const { items = [], note = 'Quote submitted' } = req.body || {};
    const order = await transitionOrderStatus({
      poId: Number(req.params.id),
      nextStatus: 'quoted',
      actorUserId: req.user.id,
      actorRole: 'supplier',
      note,
      extraUpdate: { quotedItems: items },
    });
    return res.json({ order });
  } catch (err) {
    return next(err);
  }
}

export async function acceptPurchaseOrder(req, res, next) {
  try {
    const order = await transitionOrderStatus({
      poId: Number(req.params.id),
      nextStatus: 'accepted',
      actorUserId: req.user.id,
      actorRole: 'supplier',
      note: req.body?.note || 'Accepted by supplier',
    });
    return res.json({ order });
  } catch (err) {
    return next(err);
  }
}

export async function rejectPurchaseOrder(req, res, next) {
  try {
    const reason = (req.body?.reason || '').trim();
    if (!reason) return res.status(400).json({ error: 'Rejection reason is required' });
    const order = await transitionOrderStatus({
      poId: Number(req.params.id),
      nextStatus: 'rejected',
      actorUserId: req.user.id,
      actorRole: 'supplier',
      note: reason,
    });
    return res.json({ order });
  } catch (err) {
    return next(err);
  }
}

export async function dispatchPurchaseOrder(req, res, next) {
  try {
    const order = await transitionOrderStatus({
      poId: Number(req.params.id),
      nextStatus: 'dispatched',
      actorUserId: req.user.id,
      actorRole: 'supplier',
      note: req.body?.note || 'Dispatched from warehouse',
    });
    return res.json({ order });
  } catch (err) {
    return next(err);
  }
}

export async function deliverPurchaseOrder(req, res, next) {
  try {
    const order = await transitionOrderStatus({
      poId: Number(req.params.id),
      nextStatus: 'delivered',
      actorUserId: req.user.id,
      actorRole: 'supplier',
      note: req.body?.note || 'Delivered to pharmacy',
    });
    return res.json({ order });
  } catch (err) {
    return next(err);
  }
}

// ============================================================================
// IN-APP NOTIFICATIONS
// ============================================================================

export async function getNotifications(req, res, next) {
  try {
    const { rows } = await query(
      `SELECT id, title, message, type, is_read, created_at
       FROM notifications
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 30`,
      [req.user.id]
    );
    return res.json({ notifications: rows });
  } catch (err) {
    return next(err);
  }
}

export async function markNotificationRead(req, res, next) {
  try {
    const { rows } = await query(
      `UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2 RETURNING *`,
      [Number(req.params.id), req.user.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Notification not found' });
    return res.json({ notification: rows[0] });
  } catch (err) {
    return next(err);
  }
}

export async function clearAllNotifications(req, res, next) {
  try {
    await query(`DELETE FROM notifications WHERE user_id = $1`, [req.user.id]);
    return res.json({ cleared: true });
  } catch (err) {
    return next(err);
  }
}

export async function deleteNotification(req, res, next) {
  try {
    const { rows } = await query(
      `DELETE FROM notifications WHERE id = $1 AND user_id = $2 RETURNING id`,
      [Number(req.params.id), req.user.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Notification not found' });
    return res.json({ deleted: true });
  } catch (err) {
    return next(err);
  }
}

// ============================================================================
// OWNER: NEAR-EXPIRY LIST (30/60/90 DAYS) & FEFO SALE
// ============================================================================

export async function getOwnerNearExpiry(req, res, next) {
  try {
    const pharmacy = await getPharmacyForOwner(req.user.id);
    if (!pharmacy) return res.json({ items: [] });

    const parsedDays = Number.parseInt(req.query.days, 10);
    const windowDays = Number.isFinite(parsedDays) && parsedDays >= 1 ? Math.min(365, parsedDays) : 90;

    const { rows } = await query(
      `SELECT ps.id,
              ps.batch_no,
              ps.quantity,
              ps.unit_price,
              ps.purchase_price,
              ps.expiry_date,
              (ps.expiry_date - CURRENT_DATE)::int AS days_remaining,
              m.id AS medicine_id,
              m.name AS medicine_name,
              m.strength
       FROM pharmacy_stock ps
       JOIN medicines m ON m.id = ps.medicine_id
       WHERE ps.pharmacy_id = $1
         AND ps.status = 'active'
         AND ps.quantity > 0
         AND ps.expiry_date > CURRENT_DATE
         AND ps.expiry_date <= CURRENT_DATE + ($2 || ' days')::interval
       ORDER BY ps.expiry_date ASC`,
      [pharmacy.id, String(windowDays)]
    );

    const items = rows.map((row) => {
      const days = Number(row.days_remaining);
      const suggestedAction =
        days <= 30
          ? 'Return to supplier or apply discount'
          : days <= 60
            ? 'Apply discount & move fast'
            : 'Move fast';
      return {
        ...row,
        suggestedAction,
      };
    });

    return res.json({ windowDays, items });
  } catch (err) {
    return next(err);
  }
}

export async function recordOwnerSale(req, res, next) {
  try {
    const pharmacy = await getPharmacyForOwner(req.user.id);
    if (!pharmacy) return res.status(404).json({ error: 'Pharmacy not found' });

    const { medicineId, quantity } = req.body || {};
    const qty = Number(quantity);
    if (!medicineId || !Number.isInteger(qty) || qty <= 0) {
      return res.status(400).json({ error: 'Valid medicineId and positive quantity are required' });
    }

    const result = await withTransaction(async (client) => {
      const fefo = await consumeFefoStock(client, {
        pharmacyId: pharmacy.id,
        medicineId: Number(medicineId),
        quantity: qty,
      });
      if (!fefo.ok) {
        return { errorStatus: 400, error: 'Insufficient non-expired stock for sale' };
      }
      return { consumedBatches: fefo.consumedBatches };
    });

    if (result.error) {
      return res.status(result.errorStatus).json({ error: result.error });
    }
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

export async function getOwnerAlertSettings(req, res, next) {
  try {
    const pharmacy = await getPharmacyForOwner(req.user.id);
    if (!pharmacy) return res.status(404).json({ error: 'Pharmacy not found' });

    const { rows } = await query(
      `SELECT id, name, expiry_alert_days, low_stock_alert_threshold, email_alerts_enabled
       FROM pharmacies
       WHERE id = $1`,
      [pharmacy.id]
    );
    const row = rows[0];
    return res.json({
      pharmacyId: row.id,
      pharmacyName: row.name,
      expiryAlertDays: Number(row.expiry_alert_days) || 30,
      lowStockAlertThreshold: Number(row.low_stock_alert_threshold) || 10,
      emailAlertsEnabled: Boolean(row.email_alerts_enabled),
    });
  } catch (err) {
    return next(err);
  }
}

export async function updateOwnerAlertSettings(req, res, next) {
  try {
    const pharmacy = await getPharmacyForOwner(req.user.id);
    if (!pharmacy) return res.status(404).json({ error: 'Pharmacy not found' });

    const expiryAlertDays = Number.parseInt(req.body?.expiryAlertDays, 10);
    const lowStockAlertThreshold = Number.parseInt(req.body?.lowStockAlertThreshold, 10);
    const emailAlertsEnabled = req.body?.emailAlertsEnabled !== false;

    if (!Number.isFinite(expiryAlertDays) || expiryAlertDays < 1 || expiryAlertDays > 365) {
      return res.status(400).json({ error: 'expiryAlertDays must be between 1 and 365' });
    }
    if (!Number.isFinite(lowStockAlertThreshold) || lowStockAlertThreshold < 1 || lowStockAlertThreshold > 1000) {
      return res.status(400).json({ error: 'lowStockAlertThreshold must be between 1 and 1000' });
    }

    const { rows } = await query(
      `UPDATE pharmacies
       SET expiry_alert_days = $1,
           low_stock_alert_threshold = $2,
           email_alerts_enabled = $3,
           updated_at = NOW()
       WHERE id = $4
       RETURNING id, name, expiry_alert_days, low_stock_alert_threshold, email_alerts_enabled`,
      [expiryAlertDays, lowStockAlertThreshold, emailAlertsEnabled, pharmacy.id]
    );
    const updated = rows[0];
    return res.json({
      pharmacyId: updated.id,
      pharmacyName: updated.name,
      expiryAlertDays: Number(updated.expiry_alert_days),
      lowStockAlertThreshold: Number(updated.low_stock_alert_threshold),
      emailAlertsEnabled: Boolean(updated.email_alerts_enabled),
    });
  } catch (err) {
    return next(err);
  }
}
