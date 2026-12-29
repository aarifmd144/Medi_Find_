import exifr from 'exifr';

const EARTH_RADIUS_M = 6371000;

function toRadians(deg) {
  return (deg * Math.PI) / 180;
}

/**
 * Compute great-circle distance in metres between two WGS84 coordinates.
 */
export function haversineDistanceMeters(lat1, lng1, lat2, lng2) {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_M * c * 100) / 100;
}

/**
 * Extract EXIF GPS coordinates and timestamp from a shop photo buffer and
 * compare against the owner's submitted GPS coordinates.
 *
 * NOTE: EXIF data can be faked, edited, or stripped by devices/messaging apps.
 * This check is strictly a supporting signal for the admin; the admin always
 * makes the final verification decision.
 */
export async function extractShopPhotoExif(buffer, submittedLat, submittedLng) {
  let parsed = null;
  try {
    parsed = await exifr.parse(buffer, { gps: true, tiff: true, exif: true });
  } catch {
    parsed = null;
  }

  const exifLat = Number(parsed?.latitude);
  const exifLng = Number(parsed?.longitude);
  const hasExif = Number.isFinite(exifLat) && Number.isFinite(exifLng);

  const rawTimestamp = parsed?.DateTimeOriginal || parsed?.CreateDate || parsed?.ModifyDate || null;
  let exifTimestamp = null;
  if (rawTimestamp instanceof Date && !Number.isNaN(rawTimestamp.getTime())) {
    exifTimestamp = rawTimestamp.toISOString();
  } else if (typeof rawTimestamp === 'string' && rawTimestamp.trim()) {
    const d = new Date(rawTimestamp);
    if (!Number.isNaN(d.getTime())) exifTimestamp = d.toISOString();
  }

  if (!hasExif) {
    return {
      hasExif: false,
      exifLat: null,
      exifLng: null,
      exifTimestamp,
      photoGpsDistanceM: null,
      exifFlag: 'amber',
    };
  }

  const distanceM = haversineDistanceMeters(submittedLat, submittedLng, exifLat, exifLng);
  const exifFlag = distanceM <= 100 ? 'green' : 'red';

  return {
    hasExif: true,
    exifLat,
    exifLng,
    exifTimestamp,
    photoGpsDistanceM: distanceM,
    exifFlag,
  };
}
