import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pool, withTransaction } from '../config/db.js';

export async function cleanupExpiredPrescriptions() {
  return withTransaction(async (client) => {
    const { rows: expired } = await client.query(
      `SELECT id, image_path FROM prescriptions WHERE expires_at <= NOW()`
    );

    for (const row of expired) {
      if (row.image_path && fs.existsSync(row.image_path)) {
        try {
          fs.unlinkSync(row.image_path);
        } catch {
          // Ignore file-already-removed errors
        }
      }
    }

    if (expired.length > 0) {
      const ids = expired.map((r) => r.id);
      await client.query(`DELETE FROM prescriptions WHERE id = ANY($1::int[])`, [ids]);
      await client.query(
        `INSERT INTO audit_log (actor_id, action, entity_type, target, reason, details)
         VALUES (NULL, 'PRESCRIPTIONS_CLEANUP', 'prescriptions', 'prescriptions', 'Retention period expired', $1)`,
        [JSON.stringify({ deletedCount: expired.length, deletedIds: ids })]
      );
    }

    return { deletedCount: expired.length };
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  cleanupExpiredPrescriptions()
    .then(async (res) => {
      console.log('Prescription cleanup complete:', res);
      await pool.end();
    })
    .catch(async (err) => {
      console.error('Prescription cleanup failed:', err);
      await pool.end();
      process.exit(1);
    });
}
