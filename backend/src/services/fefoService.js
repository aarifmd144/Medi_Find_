/**
 * Consume stock using FEFO (First-Expired, First-Out) within an active DB transaction.
 * Strictly ignores expired batches (status = 'expired' or expiry_date <= CURRENT_DATE).
 */
export async function consumeFefoStock(client, { pharmacyId, medicineId, quantity }) {
  const { rows: batches } = await client.query(
    `SELECT id, batch_no, quantity, expiry_date
     FROM pharmacy_stock
     WHERE pharmacy_id = $1
       AND medicine_id = $2
       AND status = 'active'
       AND expiry_date > CURRENT_DATE
       AND quantity > 0
     ORDER BY expiry_date ASC, id ASC
     FOR UPDATE`,
    [pharmacyId, medicineId]
  );

  const totalAvailable = batches.reduce((sum, b) => sum + Number(b.quantity), 0);
  if (totalAvailable < quantity) {
    return { ok: false, totalAvailable, consumedBatches: [] };
  }

  let remaining = quantity;
  const consumedBatches = [];

  for (const batch of batches) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, Number(batch.quantity));
    await client.query(
      `UPDATE pharmacy_stock
       SET quantity = quantity - $1, updated_at = NOW()
       WHERE id = $2`,
      [take, batch.id]
    );
    consumedBatches.push({
      stockId: batch.id,
      batchNo: batch.batch_no,
      quantityTaken: take,
      expiryDate: batch.expiry_date,
    });
    remaining -= take;
  }

  return { ok: true, totalAvailable, consumedBatches };
}
