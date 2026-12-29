import { query } from '../config/db.js';

async function getPharmacyForOwner(ownerId) {
  const { rows } = await query(
    `SELECT id, name, city FROM pharmacies WHERE owner_id = $1 LIMIT 1`,
    [ownerId]
  );
  return rows[0] || null;
}

async function fetchSuppliersWithCatalogue(pharmacyId, { onlyLinked = true } = {}) {
  const { rows: supRows } = await query(
    onlyLinked
      ? `SELECT s.id,
                s.company_name,
                s.city,
                s.phone,
                u.unique_id AS supplier_unique_id,
                u.avatar_url
         FROM pharmacy_supplier_links l
         JOIN suppliers s ON s.id = l.supplier_id
         JOIN users u ON u.id = s.user_id
         WHERE l.pharmacy_id = $1
           AND s.status = 'approved'
         ORDER BY s.id ASC`
      : `SELECT s.id,
                s.company_name,
                s.city,
                s.phone,
                u.unique_id AS supplier_unique_id,
                u.avatar_url
         FROM suppliers s
         JOIN users u ON u.id = s.user_id
         WHERE s.status = 'approved'
         ORDER BY s.id ASC`,
    onlyLinked ? [pharmacyId] : []
  );

  if (supRows.length === 0) return [];

  const supplierIds = supRows.map((s) => s.id);
  const { rows: catRows } = await query(
    `SELECT sc.supplier_id,
            sc.medicine_id,
            m.name AS medicine_name,
            m.strength,
            sc.wholesale_price,
            sc.min_order_qty,
            sc.available_stock,
            sc.expected_delivery_days
     FROM supplier_catalogue sc
     JOIN medicines m ON m.id = sc.medicine_id
     WHERE sc.supplier_id = ANY($1::int[])
     ORDER BY m.name ASC`,
    [supplierIds]
  );

  const catBySupplier = new Map();
  for (const row of catRows) {
    if (!catBySupplier.has(row.supplier_id)) {
      catBySupplier.set(row.supplier_id, []);
    }
    catBySupplier.get(row.supplier_id).push({
      medicineId: row.medicine_id,
      medicineName: row.medicine_name,
      strength: row.strength || '',
      wholesalePrice: Number(row.wholesale_price || 0),
      minOrderQty: Number(row.min_order_qty || 1),
      stockAvailable: Number(row.available_stock || 0),
      deliveryDays: Number(row.expected_delivery_days || 2),
    });
  }

  return supRows.map((s) => ({
    id: s.id,
    uniqueId: s.supplier_unique_id || `SUP-16-${String(s.id).padStart(2, '0')}`,
    companyName: s.company_name,
    city: s.city,
    phone: s.phone,
    avatarUrl: s.avatar_url || null,
    catalogue: catBySupplier.get(s.id) || [],
  }));
}

export async function getLinkedSuppliers(req, res, next) {
  try {
    const pharmacy = await getPharmacyForOwner(req.user.id);
    const allSuppliers = await fetchSuppliersWithCatalogue(pharmacy?.id, { onlyLinked: false });
    if (!pharmacy) {
      return res.json({ linkedSuppliers: allSuppliers, allSuppliers, availableSuppliers: [] });
    }

    const linkedSuppliers = await fetchSuppliersWithCatalogue(pharmacy.id, { onlyLinked: true });
    const { rows: availRows } = await query(
      `SELECT s.id,
              s.company_name,
              s.city,
              u.unique_id AS supplier_unique_id
       FROM suppliers s
       JOIN users u ON u.id = s.user_id
       WHERE s.status = 'approved'
         AND NOT EXISTS (
           SELECT 1
           FROM pharmacy_supplier_links l
           WHERE l.pharmacy_id = $1 AND l.supplier_id = s.id
         )
       ORDER BY s.id ASC`,
      [pharmacy.id]
    );

    const availableSuppliers = availRows.map((s) => ({
      id: s.id,
      uniqueId: s.supplier_unique_id || `SUP-16-${String(s.id).padStart(2, '0')}`,
      companyName: s.company_name,
      city: s.city,
    }));

    return res.json({ linkedSuppliers, allSuppliers, availableSuppliers });
  } catch (err) {
    return next(err);
  }
}

export async function linkSupplierToPharmacy(req, res, next) {
  try {
    const pharmacy = await getPharmacyForOwner(req.user.id);
    if (!pharmacy) {
      return res.status(404).json({ error: 'Pharmacy profile not found. Submit verification first.' });
    }

    const { supplierId, supplierUniqueId } = req.body || {};
    const normalizedCode = typeof supplierUniqueId === 'string' ? supplierUniqueId.trim().toUpperCase() : '';

    let supQuery;
    if (normalizedCode) {
      supQuery = await query(
        `SELECT s.id, s.company_name, s.status, u.unique_id
         FROM suppliers s
         JOIN users u ON u.id = s.user_id
         WHERE UPPER(u.unique_id) = $1`,
        [normalizedCode]
      );
    } else if (supplierId) {
      supQuery = await query(
        `SELECT s.id, s.company_name, s.status, u.unique_id
         FROM suppliers s
         JOIN users u ON u.id = s.user_id
         WHERE s.id = $1`,
        [Number(supplierId)]
      );
    } else {
      return res.status(400).json({ error: 'Supplier ID (e.g. SUP-16-01) is required' });
    }

    if (supQuery.rows.length === 0) {
      return res.status(404).json({ error: 'Supplier not found with that ID' });
    }

    const target = supQuery.rows[0];
    if (target.status !== 'approved') {
      return res.status(400).json({ error: 'Only approved suppliers can be linked' });
    }

    await query(
      `INSERT INTO pharmacy_supplier_links (pharmacy_id, supplier_id, linked_by)
       VALUES ($1, $2, $3)
       ON CONFLICT (pharmacy_id, supplier_id) DO NOTHING`,
      [pharmacy.id, target.id, req.user.id]
    );

    const linkedSuppliers = await fetchSuppliersWithCatalogue(pharmacy.id, { onlyLinked: true });
    return res.status(201).json({
      message: `${target.company_name} (${target.unique_id || target.id}) linked`,
      linkedSuppliers,
    });
  } catch (err) {
    return next(err);
  }
}

export async function aiRecommendSupplierOrder(req, res, next) {
  try {
    const pharmacy = await getPharmacyForOwner(req.user.id);
    if (!pharmacy) {
      return res.status(404).json({ error: 'Pharmacy not found' });
    }

    const linkedSuppliers = await fetchSuppliersWithCatalogue(pharmacy.id, { onlyLinked: true });
    if (linkedSuppliers.length === 0) {
      return res.status(400).json({
        error: 'No linked suppliers found. Link a supplier ID (e.g. SUP-16-01) first.',
      });
    }

    const promptText = String(req.body?.prompt || '').trim().toLowerCase();

    // Check pharmacy stock to prioritize low-stock medicines
    const { rows: stockRows } = await query(
      `SELECT medicine_id, COALESCE(SUM(quantity), 0)::int AS total_qty
       FROM stock
       WHERE pharmacy_id = $1
       GROUP BY medicine_id`,
      [pharmacy.id]
    );
    const stockMap = new Map(stockRows.map((r) => [r.medicine_id, r.total_qty]));

    const candidates = [];
    for (const sup of linkedSuppliers) {
      for (const item of sup.catalogue) {
        if (item.stockAvailable <= 0) continue;
        const currentQty = stockMap.get(item.medicineId) ?? 0;
        const medNameLower = item.medicineName.toLowerCase();
        const supNameLower = sup.companyName.toLowerCase();
        const supIdLower = sup.uniqueId.toLowerCase();

        let score = 0;
        if (promptText) {
          if (medNameLower.includes(promptText) || promptText.includes(medNameLower.split(' ')[0])) {
            score += 100;
          }
          if (promptText.includes(supIdLower) || promptText.includes(supNameLower.split(' ')[0])) {
            score += 50;
          }
        }
        // Prefer low-stock medicines, lower wholesale price, and faster delivery
        if (currentQty <= 20) score += 40;
        else if (currentQty <= 50) score += 20;
        score += Math.max(0, 30 - item.deliveryDays * 5);
        score += Math.max(0, 20 - item.wholesalePrice * 0.2);

        candidates.push({ sup, item, currentQty, score });
      }
    }

    if (candidates.length === 0) {
      return res.status(400).json({
        error: 'Linked suppliers have no available catalogue items right now.',
      });
    }

    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0];
    const qtyMatch = promptText.match(/\b(\d{1,4})\b/);
    const requestedQty = qtyMatch ? Number(qtyMatch[1]) : null;
    const quantity = Math.max(
      best.item.minOrderQty,
      requestedQty || (best.currentQty <= 20 ? 50 : 30)
    );
    const estimatedTotal = Number((quantity * best.item.wholesalePrice).toFixed(2));

    return res.json({
      recommendation: {
        supplierId: best.sup.id,
        supplierUniqueId: best.sup.uniqueId,
        companyName: best.sup.companyName,
        medicineId: best.item.medicineId,
        medicineName: best.item.medicineName,
        strength: best.item.strength,
        quantity,
        unitPrice: best.item.wholesalePrice,
        estimatedTotal,
        deliveryDays: best.item.deliveryDays,
        reason: `AI selected linked supplier ${best.sup.companyName} (${best.sup.uniqueId}) for ${best.item.medicineName} (current stock: ${best.currentQty} units, Rs. ${best.item.wholesalePrice.toFixed(2)}/unit, ${best.item.deliveryDays}-day delivery).`,
      },
    });
  } catch (err) {
    return next(err);
  }
}
