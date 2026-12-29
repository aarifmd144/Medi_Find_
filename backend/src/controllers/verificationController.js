import fs from 'fs';
import path from 'path';
import { query, withTransaction } from '../config/db.js';
import { UPLOADS_ROOT } from '../middleware/upload.js';
import { extractShopPhotoExif } from '../utils/geoExif.js';

function toPublicUploadPath(file) {
  if (!file) return null;
  const rel = path.relative(UPLOADS_ROOT, file.path).replace(/\\/g, '/');
  return `/uploads/${rel}`;
}

function normalizePhotoSource(raw) {
  if (!raw) return 'camera';
  const val = String(raw).trim().toLowerCase();
  if (val === 'gallery_upload' || val === 'gallery upload' || val === 'gallery') {
    return 'gallery_upload';
  }
  return 'camera';
}

export async function submitPharmacyVerification(req, res, next) {
  try {
    const {
      name,
      drugLicenceNo,
      gstin,
      phone,
      address,
      city,
      latitude,
      longitude,
      photoSource,
    } = req.body;

    const licenceFile = req.files?.licenceDocument?.[0] || null;
    const shopPhotoFile = req.files?.shopPhoto?.[0] || null;

    const lat = Number(latitude);
    const lng = Number(longitude);

    if (!name || !drugLicenceNo || !gstin || !phone || !address || !city) {
      return res.status(400).json({
        error: 'name, drugLicenceNo, gstin, phone, address, and city are required',
      });
    }

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return res.status(400).json({
        error: 'Valid browser GPS latitude and longitude are required',
      });
    }

    if (!licenceFile) {
      return res.status(400).json({ error: 'Licence document upload (image or PDF) is required' });
    }

    if (!shopPhotoFile) {
      return res.status(400).json({ error: 'Live shop photo is required' });
    }

    const resolvedPhotoSource = normalizePhotoSource(photoSource);
    const photoBuffer = fs.readFileSync(shopPhotoFile.path);
    const exif = await extractShopPhotoExif(photoBuffer, lat, lng);

    if (exif.hasExif && exif.photoGpsDistanceM > 100) {
      fs.unlink(shopPhotoFile.path, () => {});
      fs.unlink(licenceFile.path, () => {});
      return res.status(400).json({
        error: `Location mismatch: shop photo GPS (${exif.exifLat?.toFixed(5)}, ${exif.exifLng?.toFixed(5)}) is ${Math.round(exif.photoGpsDistanceM)} m away from submitted GPS (${lat.toFixed(5)}, ${lng.toFixed(5)}). Both locations must match within 100 m to submit for verification.`,
        code: 'LOCATION_MISMATCH',
        distanceM: exif.photoGpsDistanceM,
      });
    }

    const licenceDocPath = toPublicUploadPath(licenceFile);
    const shopPhotoPath = toPublicUploadPath(shopPhotoFile);

    const result = await withTransaction(async (client) => {
      const existingRes = await client.query(
        'SELECT id, status FROM pharmacies WHERE owner_id = $1 ORDER BY id ASC LIMIT 1',
        [req.user.id]
      );

      let pharmacy;
      let isResubmit = false;

      if (existingRes.rows.length > 0) {
        isResubmit = true;
        const { rows } = await client.query(
          `UPDATE pharmacies
           SET name = $1,
               drug_licence_no = $2,
               gstin = $3,
               phone = $4,
               address = $5,
               city = $6,
               latitude = $7,
               longitude = $8,
               licence_doc_path = $9,
               shop_photo_path = $10,
               photo_source = $11,
               exif_lat = $12,
               exif_lng = $13,
               exif_timestamp = $14,
               has_exif = $15,
               photo_gps_distance_m = $16,
               exif_flag = $17,
               status = 'pending',
               rejection_reason = NULL,
               verified_by = NULL,
               verified_at = NULL,
               updated_at = NOW()
           WHERE id = $18
           RETURNING *`,
          [
            name.trim(),
            drugLicenceNo.trim(),
            gstin.trim(),
            phone.trim(),
            address.trim(),
            city.trim(),
            lat,
            lng,
            licenceDocPath,
            shopPhotoPath,
            resolvedPhotoSource,
            exif.exifLat,
            exif.exifLng,
            exif.exifTimestamp,
            exif.hasExif,
            exif.photoGpsDistanceM,
            exif.exifFlag,
            existingRes.rows[0].id,
          ]
        );
        pharmacy = rows[0];
      } else {
        const { rows } = await client.query(
          `INSERT INTO pharmacies (
             owner_id, name, drug_licence_no, gstin, phone, address, city,
             latitude, longitude, licence_doc_path, shop_photo_path, photo_source,
             exif_lat, exif_lng, exif_timestamp, has_exif, photo_gps_distance_m,
             exif_flag, status
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, 'pending')
           RETURNING *`,
          [
            req.user.id,
            name.trim(),
            drugLicenceNo.trim(),
            gstin.trim(),
            phone.trim(),
            address.trim(),
            city.trim(),
            lat,
            lng,
            licenceDocPath,
            shopPhotoPath,
            resolvedPhotoSource,
            exif.exifLat,
            exif.exifLng,
            exif.exifTimestamp,
            exif.hasExif,
            exif.photoGpsDistanceM,
            exif.exifFlag,
          ]
        );
        pharmacy = rows[0];
      }

      await client.query(
        `INSERT INTO audit_log (actor_id, action, entity_type, entity_id, target, details, ip_address)
         VALUES ($1, $2, 'pharmacies', $3, $4, $5, $6)`,
        [
          req.user.id,
          isResubmit ? 'PHARMACY_RESUBMITTED' : 'PHARMACY_SUBMITTED',
          pharmacy.id,
          `pharmacy:${pharmacy.id}`,
          JSON.stringify({
            photoSource: resolvedPhotoSource,
            hasExif: exif.hasExif,
            exifFlag: exif.exifFlag,
            photoGpsDistanceM: exif.photoGpsDistanceM,
          }),
          req.ip || null,
        ]
      );

      return { pharmacy, isResubmit };
    });

    return res.status(result.isResubmit ? 200 : 201).json({
      pharmacy: result.pharmacy,
      exifCheck: exif,
      notice:
        'EXIF metadata is a supporting check only and can be faked. An admin will make the final verification decision.',
    });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A pharmacy with this drug licence number already exists' });
    }
    return next(err);
  }
}

export async function getOwnerPharmacy(req, res, next) {
  try {
    const { rows } = await query(
      `SELECT * FROM pharmacies WHERE owner_id = $1 ORDER BY id ASC LIMIT 1`,
      [req.user.id]
    );
    return res.json({ pharmacy: rows[0] || null });
  } catch (err) {
    return next(err);
  }
}

export async function getVerificationQueue(req, res, next) {
  try {
    const statusFilter = req.query.status || 'pending';
    const params = [];
    let whereClause = '';

    if (statusFilter !== 'all') {
      params.push(statusFilter);
      whereClause = `WHERE p.status = $1`;
    }

    const { rows } = await query(
      `SELECT p.*,
              u.full_name AS owner_name,
              u.email AS owner_email,
              u.phone AS owner_phone
       FROM pharmacies p
       JOIN users u ON u.id = p.owner_id
       ${whereClause}
       ORDER BY p.created_at ASC`,
      params
    );

    return res.json({
      pharmacies: rows,
      exifDisclaimer:
        'EXIF data can be faked or stripped. Use it as a supporting check only; the admin makes the final decision.',
    });
  } catch (err) {
    return next(err);
  }
}

export async function decidePharmacyVerification(req, res, next) {
  try {
    const pharmacyId = Number(req.params.id);
    if (!Number.isInteger(pharmacyId) || pharmacyId <= 0) {
      return res.status(400).json({ error: 'Invalid pharmacy ID' });
    }

    const rawDecision = String(req.body.decision || req.body.status || '').trim().toLowerCase();
    const decisionMap = {
      approve: 'verified',
      verified: 'verified',
      reinstate: 'verified',
      reject: 'rejected',
      rejected: 'rejected',
      suspend: 'suspended',
      suspended: 'suspended',
    };
    const nextStatus = decisionMap[rawDecision];

    if (!nextStatus) {
      return res.status(400).json({ error: 'Decision must be verified, rejected, or suspended' });
    }

    const reason = (req.body.reason || '').trim();
    if (nextStatus === 'rejected' && !reason) {
      return res.status(400).json({ error: 'A rejection reason is mandatory' });
    }

    let suspendedUntil = null;
    if (nextStatus === 'suspended') {
      if (req.body.suspendedUntil) {
        const parsed = new Date(req.body.suspendedUntil);
        if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
          return res.status(400).json({ error: 'Suspension end date must be in the future' });
        }
        suspendedUntil = parsed.toISOString();
      } else {
        const days = Math.max(1, Number.parseInt(req.body.suspendDays, 10) || 30);
        suspendedUntil = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
      }
    }

    const updated = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `UPDATE pharmacies
         SET status = $1,
             rejection_reason = $2,
             suspended_until = $3,
             suspension_reason = $4,
             verified_by = $5,
             verified_at = NOW(),
             updated_at = NOW()
         WHERE id = $6
         RETURNING *`,
        [
          nextStatus,
          nextStatus === 'rejected' ? reason : null,
          nextStatus === 'suspended' ? suspendedUntil : null,
          nextStatus === 'suspended' ? reason || 'Suspended by admin' : null,
          req.user.id,
          pharmacyId,
        ]
      );

      if (rows.length === 0) return null;
      const pharmacy = rows[0];

      if (nextStatus === 'verified') {
        await client.query(
          `UPDATE users
           SET status = 'active', suspended_until = NULL, suspension_reason = NULL, updated_at = NOW()
           WHERE id = $1`,
          [pharmacy.owner_id]
        );
      } else if (nextStatus === 'suspended') {
        await client.query(
          `UPDATE users
           SET status = 'suspended', suspended_until = $1, suspension_reason = $2, updated_at = NOW()
           WHERE id = $3`,
          [suspendedUntil, reason || 'Suspended by admin', pharmacy.owner_id]
        );
        await client.query(
          `UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
          [pharmacy.owner_id]
        );
        const untilLabel = new Date(suspendedUntil).toLocaleDateString('en-IN', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        });
        await client.query(
          `INSERT INTO notifications (user_id, title, message, type)
           VALUES ($1, $2, $3, 'warning')`,
          [
            pharmacy.owner_id,
            `Pharmacy suspended until ${untilLabel}`,
            `${pharmacy.name} has been suspended until ${untilLabel}.${reason ? ` Reason: ${reason}` : ''}`,
          ]
        );
      }

      const action = `PHARMACY_${nextStatus.toUpperCase()}`;
      const target = `pharmacy:${pharmacy.id}`;

      const auditRes = await client.query(
        `INSERT INTO audit_log (actor_id, action, entity_type, entity_id, target, reason, details, ip_address)
         VALUES ($1, $2, 'pharmacies', $3, $4, $5, $6, $7)
         RETURNING id, actor_id AS admin_id, action, target, reason, created_at AS timestamp`,
        [
          req.user.id,
          action,
          pharmacy.id,
          target,
          reason || null,
          JSON.stringify({
            pharmacyName: pharmacy.name,
            exifFlag: pharmacy.exif_flag,
            photoGpsDistanceM: pharmacy.photo_gps_distance_m,
          }),
          req.ip || null,
        ]
      );

      await client.query(
        `INSERT INTO notifications (user_id, title, message, type)
         VALUES ($1, $2, $3, $4)`,
        [
          pharmacy.owner_id,
          `Pharmacy ${nextStatus}`,
          nextStatus === 'verified'
            ? `${pharmacy.name} has been verified and is now live in customer search.`
            : `${pharmacy.name} was ${nextStatus}. Reason: ${reason || 'Contact support'}`,
          nextStatus === 'verified' ? 'success' : 'warning',
        ]
      );

      return { pharmacy, auditEntry: auditRes.rows[0] };
    });

    if (!updated) {
      return res.status(404).json({ error: 'Pharmacy not found' });
    }

    return res.json(updated);
  } catch (err) {
    return next(err);
  }
}
