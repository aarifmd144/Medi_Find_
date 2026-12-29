import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import app from '../app.js';
import { pool, query } from '../config/db.js';
import { runMigrations } from '../migrations/run.js';
import { seedDemoData } from '../migrations/seed.js';
import { extractShopPhotoExif, haversineDistanceMeters } from '../utils/geoExif.js';

/**
 * Build a minimal valid JPEG buffer containing an APP1 EXIF segment with GPS Lat/Lng
 * (13.0498 N, 80.2565 E) and DateTimeOriginal so exifr parses real EXIF metadata.
 */
function buildJpegWithExifGps(latDeg = 13, latMin = 2, latSec = 59.28, lngDeg = 80, lngMin = 15, lngSec = 23.4) {
  const parts = [];
  // Helper to write big-endian TIFF/EXIF inside APP1
  const tiff = Buffer.alloc(220);
  // TIFF header: 'MM' (big-endian), 42, offset to IFD0 = 8
  tiff.write('MM', 0, 'ascii');
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4);

  // IFD0 at offset 8: 1 entry (GPS IFD Pointer tag 0x8825)
  tiff.writeUInt16BE(1, 8);
  tiff.writeUInt16BE(0x8825, 10); // GPSInfoIFDPointer
  tiff.writeUInt16BE(4, 12); // LONG
  tiff.writeUInt32BE(1, 14); // count
  tiff.writeUInt32BE(26, 18); // offset to GPS IFD
  tiff.writeUInt32BE(0, 22); // next IFD = 0

  // GPS IFD at offset 26: 4 entries (GPSLatitudeRef, GPSLatitude, GPSLongitudeRef, GPSLongitude)
  const gpsOffset = 26;
  const dataOffset = gpsOffset + 2 + 4 * 12 + 4; // 80
  tiff.writeUInt16BE(4, gpsOffset);

  // Entry 0: GPSLatitudeRef (tag 1, ASCII, count 2, 'N\0\0\0')
  let e = gpsOffset + 2;
  tiff.writeUInt16BE(0x0001, e);
  tiff.writeUInt16BE(2, e + 2);
  tiff.writeUInt32BE(2, e + 4);
  tiff.write('N\0\0\0', e + 8, 'ascii');

  // Entry 1: GPSLatitude (tag 2, RATIONAL, count 3)
  e += 12;
  tiff.writeUInt16BE(0x0002, e);
  tiff.writeUInt16BE(5, e + 2);
  tiff.writeUInt32BE(3, e + 4);
  tiff.writeUInt32BE(dataOffset, e + 8);

  // Entry 2: GPSLongitudeRef (tag 3, ASCII, count 2, 'E\0\0\0')
  e += 12;
  tiff.writeUInt16BE(0x0003, e);
  tiff.writeUInt16BE(2, e + 2);
  tiff.writeUInt32BE(2, e + 4);
  tiff.write('E\0\0\0', e + 8, 'ascii');

  // Entry 3: GPSLongitude (tag 4, RATIONAL, count 3)
  e += 12;
  tiff.writeUInt16BE(0x0004, e);
  tiff.writeUInt16BE(5, e + 2);
  tiff.writeUInt32BE(3, e + 4);
  tiff.writeUInt32BE(dataOffset + 24, e + 8);

  tiff.writeUInt32BE(0, gpsOffset + 2 + 4 * 12);

  // Write RATIONALs for Lat (3 * 8 bytes)
  tiff.writeUInt32BE(latDeg, dataOffset);
  tiff.writeUInt32BE(1, dataOffset + 4);
  tiff.writeUInt32BE(latMin, dataOffset + 8);
  tiff.writeUInt32BE(1, dataOffset + 12);
  tiff.writeUInt32BE(Math.round(latSec * 100), dataOffset + 16);
  tiff.writeUInt32BE(100, dataOffset + 20);

  // Write RATIONALs for Lng (3 * 8 bytes)
  const lngOff = dataOffset + 24;
  tiff.writeUInt32BE(lngDeg, lngOff);
  tiff.writeUInt32BE(1, lngOff + 4);
  tiff.writeUInt32BE(lngMin, lngOff + 8);
  tiff.writeUInt32BE(1, lngOff + 12);
  tiff.writeUInt32BE(Math.round(lngSec * 100), lngOff + 16);
  tiff.writeUInt32BE(100, lngOff + 20);

  const exifHeader = Buffer.from('Exif\0\0', 'ascii');
  const app1Payload = Buffer.concat([exifHeader, tiff]);
  const app1Marker = Buffer.alloc(4);
  app1Marker.writeUInt16BE(0xffe1, 0);
  app1Marker.writeUInt16BE(app1Payload.length + 2, 2);

  parts.push(Buffer.from([0xff, 0xd8])); // SOI
  parts.push(app1Marker, app1Payload);
  parts.push(Buffer.from([0xff, 0xd9])); // EOI
  return Buffer.concat(parts);
}

const PLAIN_JPEG_NO_EXIF = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9]);

describe('Pharmacy Verification Workflow & Search Hiding', () => {
  let adminToken;
  let customerToken;
  let newOwnerToken;
  let newOwnerEmail;
  let medicineId;

  beforeAll(async () => {
    await runMigrations();
    await seedDemoData();

    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@medifind.in', password: 'Password123!' });
    adminToken = adminLogin.body.token;

    const custLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'anand@medifind.in', password: 'Password123!' });
    customerToken = custLogin.body.token;

    newOwnerEmail = `verify-owner-${Date.now()}@medifind.in`;
    const regRes = await request(app).post('/api/auth/register').send({
      fullName: 'Verification Test Owner',
      email: newOwnerEmail,
      password: 'Password123!',
      role: 'owner',
    });
    expect(regRes.status).toBe(201);
    newOwnerToken = regRes.body.token;

    const medRes = await query('SELECT id FROM medicines WHERE requires_prescription = FALSE LIMIT 1');
    medicineId = medRes.rows[0].id;
  });

  afterAll(async () => {
    await query(`DELETE FROM users WHERE email LIKE 'verify-owner-%@medifind.in'`);
    await pool.end();
  });

  it('computes Haversine distance and assigns green (<100m), amber (no EXIF), and red (>100m) flags', async () => {
    const exifJpeg = buildJpegWithExifGps(13, 2, 59.28, 80, 15, 23.4); // ~13.0498, 80.2565

    // Within 100 m -> green
    const green = await extractShopPhotoExif(exifJpeg, 13.0498, 80.2565);
    expect(green.hasExif).toBe(true);
    expect(green.photoGpsDistanceM).toBeLessThan(100);
    expect(green.exifFlag).toBe('green');

    // Over 100 m -> red (e.g. 13.08, 80.27 is several km away)
    const red = await extractShopPhotoExif(exifJpeg, 13.08, 80.27);
    expect(red.hasExif).toBe(true);
    expect(red.photoGpsDistanceM).toBeGreaterThan(100);
    expect(red.exifFlag).toBe('red');

    // No EXIF -> amber
    const amber = await extractShopPhotoExif(PLAIN_JPEG_NO_EXIF, 13.0498, 80.2565);
    expect(amber.hasExif).toBe(false);
    expect(amber.photoGpsDistanceM).toBeNull();
    expect(amber.exifFlag).toBe('amber');

    // Sanity check Haversine formula directly
    expect(haversineDistanceMeters(13.0498, 80.2565, 13.0498, 80.2565)).toBe(0);
  });

  it('blocks verification submission when photo EXIF GPS does not match submitted GPS (>100m)', async () => {
    const exifJpeg = buildJpegWithExifGps(13, 2, 59.28, 80, 15, 23.4);
    const mismatchRes = await request(app)
      .post('/api/owner/pharmacy')
      .set('Authorization', `Bearer ${newOwnerToken}`)
      .field('name', 'Mismatch Pharmacy')
      .field('drugLicenceNo', `TN-MIS-${Date.now()}`)
      .field('gstin', '33AAACM1111A1Z1')
      .field('phone', '+91-98409-11111')
      .field('address', '99 Far Street')
      .field('city', 'Chennai')
      .field('latitude', '13.0800')
      .field('longitude', '80.2700')
      .field('photoSource', 'camera')
      .attach('licenceDocument', Buffer.from('%PDF-1.4 test licence'), {
        filename: 'licence.pdf',
        contentType: 'application/pdf',
      })
      .attach('shopPhoto', exifJpeg, {
        filename: 'shop.jpg',
        contentType: 'image/jpeg',
      });

    expect(mismatchRes.status).toBe(400);
    expect(mismatchRes.body.code).toBe('LOCATION_MISMATCH');
    expect(mismatchRes.body.distanceM).toBeGreaterThan(100);
  });

  it('allows owner submission (including gallery_upload flag) and hides pending/rejected/suspended pharmacies from search, reservations, and AI assistant', async () => {
    const uniqueSuffix = Math.random().toString(36).slice(2, 8).toUpperCase();
    const uniqueName = `VfyClinic_${uniqueSuffix}`;
    const licenceNo = `TN-VER-${Date.now()}`;
    const exifJpeg = buildJpegWithExifGps(13, 2, 59.28, 80, 15, 23.4);

    const submitRes = await request(app)
      .post('/api/owner/pharmacy')
      .set('Authorization', `Bearer ${newOwnerToken}`)
      .field('name', uniqueName)
      .field('drugLicenceNo', licenceNo)
      .field('gstin', '33AAACV9999A1Z1')
      .field('phone', '+91-98409-99999')
      .field('address', '10 Verification Street')
      .field('city', 'Chennai')
      .field('latitude', '13.0498')
      .field('longitude', '80.2565')
      .field('photoSource', 'gallery_upload')
      .attach('licenceDocument', Buffer.from('%PDF-1.4 test licence'), {
        filename: 'licence.pdf',
        contentType: 'application/pdf',
      })
      .attach('shopPhoto', exifJpeg, {
        filename: 'shop.jpg',
        contentType: 'image/jpeg',
      });

    expect(submitRes.status).toBe(201);
    const pharmacyId = submitRes.body.pharmacy.id;
    expect(submitRes.body.pharmacy.status).toBe('pending');
    expect(submitRes.body.pharmacy.photo_source).toBe('gallery_upload');
    expect(submitRes.body.pharmacy.exif_flag).toBe('green');
    expect(submitRes.body.pharmacy.has_exif).toBe(true);

    // Add stock to this pending pharmacy to ensure even stocked unverified pharmacies are hidden
    await query(
      `INSERT INTO pharmacy_stock (pharmacy_id, medicine_id, batch_no, quantity, unit_price, expiry_date)
       VALUES ($1, $2, 'BATCH-VERIFY-1', 50, 32.00, '2028-01-01')`,
      [pharmacyId, medicineId]
    );

    // 1. Pending pharmacy MUST NOT appear in customer search
    const searchPending = await request(app).get(`/api/search/pharmacies?q=${encodeURIComponent(uniqueName)}`);
    expect(searchPending.status).toBe(200);
    expect(searchPending.body.results).toHaveLength(0);

    // 2. Pending pharmacy MUST NOT appear in AI assistant results
    const aiPending = await request(app)
      .post('/api/search/assistant')
      .send({ query: uniqueName });
    expect(aiPending.status).toBe(200);
    expect(aiPending.body.recommendations).toHaveLength(0);

    // 3. Pending pharmacy MUST NOT allow reservations
    const resPending = await request(app)
      .post('/api/customer/reservations')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ pharmacyId, medicineId, quantity: 1 });
    expect(resPending.status).toBe(403);

    // 4. Admin sees pharmacy in Verification Queue
    const queueRes = await request(app)
      .get('/api/admin/verification-queue?status=pending')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(queueRes.status).toBe(200);
    const queued = queueRes.body.pharmacies.find((p) => p.id === pharmacyId);
    expect(queued).toBeTruthy();
    expect(queued.photo_source).toBe('gallery_upload');

    // 5. Reject without reason is refused (400)
    const badReject = await request(app)
      .post(`/api/admin/pharmacies/${pharmacyId}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'rejected', reason: '   ' });
    expect(badReject.status).toBe(400);

    // 6. Reject with mandatory reason succeeds and writes to audit_log
    const rejectRes = await request(app)
      .post(`/api/admin/pharmacies/${pharmacyId}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'rejected', reason: 'Please capture live camera photo instead of gallery upload.' });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.pharmacy.status).toBe('rejected');
    expect(rejectRes.body.auditEntry.action).toBe('PHARMACY_REJECTED');
    expect(rejectRes.body.auditEntry.reason).toContain('live camera photo');

    // Rejected pharmacy still hidden from search
    const searchRejected = await request(app).get(`/api/search/pharmacies?q=${encodeURIComponent(uniqueName)}`);
    expect(searchRejected.body.results).toHaveLength(0);

    // 7. Owner sees rejection reason and resubmits with live camera
    const ownerStatusRes = await request(app)
      .get('/api/owner/pharmacy')
      .set('Authorization', `Bearer ${newOwnerToken}`);
    expect(ownerStatusRes.status).toBe(200);
    expect(ownerStatusRes.body.pharmacy.rejection_reason).toContain('live camera photo');

    const resubmitRes = await request(app)
      .post('/api/owner/pharmacy')
      .set('Authorization', `Bearer ${newOwnerToken}`)
      .field('name', uniqueName)
      .field('drugLicenceNo', licenceNo)
      .field('gstin', '33AAACV9999A1Z1')
      .field('phone', '+91-98409-99999')
      .field('address', '10 Verification Street')
      .field('city', 'Chennai')
      .field('latitude', '13.0498')
      .field('longitude', '80.2565')
      .field('photoSource', 'camera')
      .attach('licenceDocument', Buffer.from('%PDF-1.4 test licence'), {
        filename: 'licence.pdf',
        contentType: 'application/pdf',
      })
      .attach('shopPhoto', exifJpeg, {
        filename: 'shop-live.jpg',
        contentType: 'image/jpeg',
      });
    expect(resubmitRes.status).toBe(200);
    expect(resubmitRes.body.pharmacy.status).toBe('pending');
    expect(resubmitRes.body.pharmacy.photo_source).toBe('camera');

    // 8. Admin approves -> verified pharmacy now appears in search, AI assistant, and accepts reservations
    const approveRes = await request(app)
      .post(`/api/admin/pharmacies/${pharmacyId}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'verified' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.pharmacy.status).toBe('verified');
    expect(approveRes.body.auditEntry.action).toBe('PHARMACY_VERIFIED');

    const searchVerified = await request(app).get(`/api/search/pharmacies?q=${encodeURIComponent(uniqueName)}`);
    expect(searchVerified.body.results.length).toBeGreaterThanOrEqual(1);

    const aiVerified = await request(app)
      .post('/api/search/assistant')
      .send({ query: uniqueName });
    expect(aiVerified.body.recommendations.length).toBeGreaterThanOrEqual(1);

    const resVerified = await request(app)
      .post('/api/customer/reservations')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ pharmacyId, medicineId, quantity: 2 });
    expect(resVerified.status).toBe(201);

    // 9. Suspended pharmacy is immediately hidden from search again
    const suspendRes = await request(app)
      .post(`/api/admin/pharmacies/${pharmacyId}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'suspended', reason: 'Temporary audit hold' });
    expect(suspendRes.status).toBe(200);

    const searchSuspended = await request(app).get(`/api/search/pharmacies?q=${encodeURIComponent(uniqueName)}`);
    expect(searchSuspended.body.results).toHaveLength(0);
  });
});
