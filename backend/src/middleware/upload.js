import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const UPLOADS_ROOT = path.resolve(__dirname, '../../uploads');
const PHARMACY_UPLOADS_DIR = path.join(UPLOADS_ROOT, 'pharmacies');
const AVATAR_UPLOADS_DIR = path.join(UPLOADS_ROOT, 'avatars');

fs.mkdirSync(PHARMACY_UPLOADS_DIR, { recursive: true });
fs.mkdirSync(AVATAR_UPLOADS_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, PHARMACY_UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.bin';
    const safeField = file.fieldname.replace(/[^a-zA-Z0-9_-]/g, '');
    cb(null, `${safeField}-${Date.now()}-${Math.round(Math.random() * 1e6)}${ext}`);
  },
});

function fileFilter(_req, file, cb) {
  if (file.fieldname === 'licenceDocument') {
    const ok = file.mimetype.startsWith('image/') || file.mimetype === 'application/pdf';
    if (!ok) return cb(new Error('Licence document must be an image or PDF'));
  } else if (file.fieldname === 'shopPhoto') {
    if (!file.mimetype.startsWith('image/')) {
      return cb(new Error('Shop photo must be an image'));
    }
  }
  return cb(null, true);
}

export const pharmacyUpload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 10 * 1024 * 1024 },
}).fields([
  { name: 'licenceDocument', maxCount: 1 },
  { name: 'shopPhoto', maxCount: 1 },
]);

const avatarStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, AVATAR_UPLOADS_DIR);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
    const userId = req.user?.id || 'user';
    cb(null, `avatar-${userId}-${Date.now()}${ext}`);
  },
});

export const avatarUpload = multer({
  storage: avatarStorage,
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) {
      return cb(new Error('Profile photo must be an image file'));
    }
    return cb(null, true);
  },
  limits: { fileSize: 5 * 1024 * 1024 },
}).single('avatar');
