import fs from 'fs';
import path from 'path';
import { query } from '../config/db.js';
import { env } from '../config/env.js';
import { checkDrugInteractions } from '../services/drugInteractionService.js';
import { extractPrescriptionMedicines } from '../services/prescriptionExtractor.js';

export const PRESCRIPTION_DISCLAIMER =
  'Extraction can be wrong — always confirm with the pharmacist.';

export async function scanPrescription(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Prescription image file is required' });
    }

    const buffer = fs.readFileSync(req.file.path);
    const ocrRunner = req.app.get('ocrRunner') || null;
    const extraction = await extractPrescriptionMedicines(buffer, req.file.mimetype, {
      ocrRunner,
    });

    const { rows } = await query(
      `INSERT INTO prescriptions (customer_id, image_path, mime_type, extraction_method, extracted_items, raw_text, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW() + ($7 || ' days')::interval)
       RETURNING id, expires_at, created_at`,
      [
        req.user.id,
        req.file.path,
        req.file.mimetype,
        extraction.extractionMethod,
        JSON.stringify(extraction.items),
        extraction.rawText,
        String(env.prescriptionRetentionDays),
      ]
    );

    const record = rows[0];
    const drugInteractions =
      extraction.items.length >= 2
        ? await checkDrugInteractions(extraction.items.map((i) => i.name))
        : [];

    return res.status(201).json({
      prescriptionId: record.id,
      extractionMethod: extraction.extractionMethod,
      rawText: extraction.rawText || '',
      warnings: extraction.warnings || [],
      items: extraction.items,
      drugInteractions,
      retentionDays: env.prescriptionRetentionDays,
      expiresAt: record.expires_at,
      disclaimer: PRESCRIPTION_DISCLAIMER,
    });
  } catch (err) {
    return next(err);
  }
}

export async function getPrescriptionImage(req, res, next) {
  try {
    const prescriptionId = Number(req.params.id);
    if (!Number.isInteger(prescriptionId) || prescriptionId <= 0) {
      return res.status(400).json({ error: 'Invalid prescription ID' });
    }

    const { rows } = await query(
      `SELECT id, customer_id, image_path, mime_type, expires_at
       FROM prescriptions
       WHERE id = $1`,
      [prescriptionId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Prescription not found' });
    }

    const rx = rows[0];
    if (new Date(rx.expires_at).getTime() <= Date.now()) {
      return res.status(410).json({ error: 'Prescription has expired' });
    }

    let authorized = rx.customer_id === req.user.id;

    if (!authorized && req.user.role === 'owner') {
      const linkRes = await query(
        `SELECT r.id
         FROM reservations r
         JOIN pharmacies p ON p.id = r.pharmacy_id
         WHERE r.prescription_id = $1 AND p.owner_id = $2
         LIMIT 1`,
        [rx.id, req.user.id]
      );
      authorized = linkRes.rows.length > 0;
    }

    if (!authorized) {
      return res.status(403).json({
        error: 'Forbidden: only the customer or fulfilling pharmacy owner can view this prescription',
      });
    }

    if (!fs.existsSync(rx.image_path)) {
      return res.status(404).json({ error: 'Prescription image file not found' });
    }

    res.type(rx.mime_type);
    return res.sendFile(path.resolve(rx.image_path));
  } catch (err) {
    return next(err);
  }
}
