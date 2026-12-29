import { query, withTransaction } from '../config/db.js';
import { consumeFefoStock } from '../services/fefoService.js';
import { broadcastStockUpdate } from '../services/wsHub.js';

async function getPharmacyForOwner(ownerId) {
  const { rows } = await query(
    `SELECT * FROM pharmacies WHERE owner_id = $1 ORDER BY id ASC LIMIT 1`,
    [ownerId]
  );
  return rows[0] || null;
}

export async function lookupOwnerMedicine(req, res, next) {
  try {
    const pharmacy = await getPharmacyForOwner(req.user.id);
    if (!pharmacy) return res.status(404).json({ error: 'Pharmacy not found' });

    const barcode = (req.query.barcode || '').trim();
    const q = (req.query.q || '').trim();

    if (!barcode && !q) {
      const { rows } = await query(
        `SELECT m.id, m.name, m.generic_name, m.strength, m.mrp, m.barcode,
                COALESCE(SUM(CASE WHEN ps.status = 'active' AND ps.expiry_date > CURRENT_DATE THEN ps.quantity ELSE 0 END), 0)::int AS available_stock
         FROM medicines m
         LEFT JOIN pharmacy_stock ps ON ps.medicine_id = m.id AND ps.pharmacy_id = $1
         GROUP BY m.id
         ORDER BY m.name ASC
         LIMIT 25`,
        [pharmacy.id]
      );
      return res.json({ medicines: rows });
    }

    const params = [pharmacy.id];
    let where = '';
    if (barcode) {
      params.push(barcode);
      where = `WHERE m.barcode = $2`;
    } else {
      params.push(`%${q}%`);
      where = `WHERE (m.name ILIKE $2 OR m.generic_name ILIKE $2 OR COALESCE(m.barcode, '') ILIKE $2)`;
    }

    const { rows } = await query(
      `SELECT m.id, m.name, m.generic_name, m.strength, m.mrp, m.barcode,
              COALESCE(SUM(CASE WHEN ps.status = 'active' AND ps.expiry_date > CURRENT_DATE THEN ps.quantity ELSE 0 END), 0)::int AS available_stock
       FROM medicines m
       LEFT JOIN pharmacy_stock ps ON ps.medicine_id = m.id AND ps.pharmacy_id = $1
       ${where}
       GROUP BY m.id
       ORDER BY m.name ASC
       LIMIT 20`,
      params
    );

    return res.json({ medicines: rows });
  } catch (err) {
    return next(err);
  }
}

export async function quickAddStock(req, res, next) {
  try {
    const pharmacy = await getPharmacyForOwner(req.user.id);
    if (!pharmacy) return res.status(404).json({ error: 'Pharmacy not found' });

    const {
      medicineId = null,
      name = '',
      genericName = '',
      strength = '500mg',
      barcode = null,
      batchNo,
      quantity,
      unitPrice,
      purchasePrice = 0,
      expiryDate,
    } = req.body || {};

    const qty = Number.parseInt(quantity, 10);
    if (!Number.isInteger(qty) || qty <= 0) {
      return res.status(400).json({ error: 'Positive quantity is required' });
    }
    if (!batchNo || !expiryDate) {
      return res.status(400).json({ error: 'batchNo and expiryDate are required' });
    }

    const result = await withTransaction(async (client) => {
      let resolvedMedId = medicineId ? Number(medicineId) : null;
      let medMrp = unitPrice !== undefined ? Number(unitPrice) : 0;

      if (!resolvedMedId && barcode) {
        const byBarcode = await client.query(`SELECT id, mrp FROM medicines WHERE barcode = $1`, [
          barcode.trim(),
        ]);
        if (byBarcode.rows.length > 0) {
          resolvedMedId = byBarcode.rows[0].id;
          medMrp = unitPrice !== undefined ? Number(unitPrice) : Number(byBarcode.rows[0].mrp);
        }
      }

      if (!resolvedMedId) {
        if (!name.trim()) {
          throw Object.assign(new Error('Medicine name or medicineId is required'), { status: 400 });
        }
        const mRes = await client.query(
          `INSERT INTO medicines (name, generic_name, strength, mrp, barcode)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (name, strength) DO UPDATE SET
             barcode = COALESCE(EXCLUDED.barcode, medicines.barcode)
           RETURNING id, mrp`,
          [
            name.trim(),
            (genericName || name).trim(),
            strength.trim(),
            medMrp || 10,
            barcode ? barcode.trim() : null,
          ]
        );
        resolvedMedId = mRes.rows[0].id;
        medMrp = unitPrice !== undefined ? Number(unitPrice) : Number(mRes.rows[0].mrp);

        await client.query(
          `INSERT INTO medicine_compositions (medicine_id, generic_ingredient, strength)
           VALUES ($1, $2, $3)
           ON CONFLICT (medicine_id, generic_ingredient, strength) DO NOTHING`,
          [resolvedMedId, (genericName || name).trim(), strength.trim()]
        );
      } else if (barcode) {
        await client.query(
          `UPDATE medicines SET barcode = COALESCE(barcode, $1) WHERE id = $2`,
          [barcode.trim(), resolvedMedId]
        );
      }

      const finalUnitPrice = unitPrice !== undefined ? Number(unitPrice) : medMrp || 10;

      const stockRes = await client.query(
        `INSERT INTO pharmacy_stock (
           pharmacy_id, medicine_id, batch_no, quantity, unit_price, purchase_price, expiry_date, status, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', NOW())
         ON CONFLICT (pharmacy_id, medicine_id, batch_no) DO UPDATE SET
           quantity = pharmacy_stock.quantity + EXCLUDED.quantity,
           unit_price = EXCLUDED.unit_price,
           purchase_price = EXCLUDED.purchase_price,
           expiry_date = EXCLUDED.expiry_date,
           status = 'active',
           updated_at = NOW()
         RETURNING *`,
        [
          pharmacy.id,
          resolvedMedId,
          batchNo.trim(),
          qty,
          finalUnitPrice,
          Number(purchasePrice) || 0,
          expiryDate,
        ]
      );

      return { medicineId: resolvedMedId, stock: stockRes.rows[0] };
    });

    broadcastStockUpdate({
      pharmacyId: result.stock.pharmacy_id,
      medicineId: result.medicineId,
      delta: qty,
      source: 'quick_add',
    });

    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
}

export async function createPosSale(req, res, next) {
  try {
    const pharmacy = await getPharmacyForOwner(req.user.id);
    if (!pharmacy) return res.status(404).json({ error: 'Pharmacy not found' });

    const { customerName = 'Walk-in Customer', items = [] } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'At least one sale item is required' });
    }

    const result = await withTransaction(async (client) => {
      let totalAmount = 0;
      const lineItems = [];

      for (const item of items) {
        const medId = Number(item.medicineId);
        const qty = Number.parseInt(item.quantity, 10);
        if (!Number.isInteger(medId) || !Number.isInteger(qty) || qty <= 0) {
          throw Object.assign(new Error('Valid medicineId and positive quantity are required'), { status: 400 });
        }

        const medRes = await client.query(
          `SELECT id, name, strength, mrp FROM medicines WHERE id = $1`,
          [medId]
        );
        if (medRes.rows.length === 0) {
          throw Object.assign(new Error(`Medicine ${medId} not found`), { status: 404 });
        }
        const med = medRes.rows[0];

        const fefo = await consumeFefoStock(client, {
          pharmacyId: pharmacy.id,
          medicineId: medId,
          quantity: qty,
        });
        if (!fefo.ok) {
          throw Object.assign(
            new Error(`Insufficient non-expired stock for ${med.name}`),
            { status: 400 }
          );
        }

        const unitPrice = item.unitPrice !== undefined ? Number(item.unitPrice) : Number(med.mrp);
        const lineTotal = Math.round(unitPrice * qty * 100) / 100;
        totalAmount += lineTotal;

        lineItems.push({
          medicineId: med.id,
          medicineName: med.name,
          strength: med.strength,
          quantity: qty,
          unitPrice,
          lineTotal,
          batchSummary: fefo.consumedBatches.map((b) => `${b.batchNo} (${b.quantityTaken})`).join(', '),
        });
      }

      const billNo = `INV-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
      const saleRes = await client.query(
        `INSERT INTO sales (pharmacy_id, bill_no, customer_name, total_amount)
         VALUES ($1, $2, $3, $4)
         RETURNING *`,
        [pharmacy.id, billNo, customerName || 'Walk-in Customer', Math.round(totalAmount * 100) / 100]
      );
      const sale = saleRes.rows[0];

      for (const li of lineItems) {
        await client.query(
          `INSERT INTO sale_items (sale_id, medicine_id, quantity, unit_price, batch_summary)
           VALUES ($1, $2, $3, $4, $5)`,
          [sale.id, li.medicineId, li.quantity, li.unitPrice, li.batchSummary]
        );
      }

      return {
        sale: {
          ...sale,
          pharmacyName: pharmacy.name,
          pharmacyAddress: pharmacy.address,
        },
        items: lineItems,
      };
    });

    for (const li of result.items) {
      broadcastStockUpdate({
        pharmacyId: result.sale.pharmacy_id,
        medicineId: li.medicineId,
        delta: -li.quantity,
        source: 'pos_sale',
      });
    }

    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
}

export async function getSalesReport(req, res, next) {
  try {
    const pharmacy = await getPharmacyForOwner(req.user.id);
    if (!pharmacy) {
      return res.json({
        period: 'daily',
        summary: { totalRevenue: 0, totalUnits: 0, totalBills: 0 },
        series: [],
      });
    }

    const rawPeriod = String(req.query.period || 'daily').toLowerCase();
    const period = ['daily', 'weekly', 'monthly'].includes(rawPeriod) ? rawPeriod : 'daily';

    const truncUnit = period === 'monthly' ? 'month' : period === 'weekly' ? 'week' : 'day';
    const lookback =
      period === 'monthly'
        ? '12 months'
        : period === 'weekly'
          ? '12 weeks'
          : '14 days';

    const { rows } = await query(
      `SELECT TO_CHAR(DATE_TRUNC('${truncUnit}', s.created_at), 'YYYY-MM-DD') AS label,
              COALESCE(SUM(s.total_amount), 0)::numeric(12,2) AS revenue,
              COUNT(DISTINCT s.id)::int AS bills,
              COALESCE(SUM(si.quantity), 0)::int AS units
       FROM sales s
       LEFT JOIN sale_items si ON si.sale_id = s.id
       WHERE s.pharmacy_id = $1
         AND s.created_at >= NOW() - ($2)::interval
       GROUP BY DATE_TRUNC('${truncUnit}', s.created_at)
       ORDER BY DATE_TRUNC('${truncUnit}', s.created_at) ASC`,
      [pharmacy.id, lookback]
    );

    const series = rows.map((r) => ({
      label: r.label,
      revenue: Number(r.revenue),
      units: Number(r.units),
      bills: Number(r.bills),
    }));

    const summary = series.reduce(
      (acc, cur) => ({
        totalRevenue: Math.round((acc.totalRevenue + cur.revenue) * 100) / 100,
        totalUnits: acc.totalUnits + cur.units,
        totalBills: acc.totalBills + cur.bills,
      }),
      { totalRevenue: 0, totalUnits: 0, totalBills: 0 }
    );

    return res.json({ period, summary, series });
  } catch (err) {
    return next(err);
  }
}
