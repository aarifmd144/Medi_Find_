import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import multer from 'multer';
import { query } from './config/db.js';
import { env } from './config/env.js';
import { apiRateLimiter, authRateLimiter, sanitizeInput } from './middleware/security.js';
import { UPLOADS_ROOT } from './middleware/upload.js';
import adminRoutes from './routes/adminRoutes.js';
import authRoutes from './routes/authRoutes.js';
import customerRoutes from './routes/customerRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import ownerRoutes from './routes/ownerRoutes.js';
import prescriptionRoutes from './routes/prescriptionRoutes.js';
import searchRoutes from './routes/searchRoutes.js';
import supplierRoutes from './routes/supplierRoutes.js';

const LAN_ORIGIN_RE =
  /^https?:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+)(:\d+)?$/;

function isAllowedCorsOrigin(origin) {
  if (!origin) return true;
  const configured = String(env.corsOrigin || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (configured.includes(origin)) return true;
  if (env.nodeEnv !== 'production' && LAN_ORIGIN_RE.test(origin)) return true;
  return false;
}

export function createApp() {
  const app = express();

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );
  app.use(
    cors({
      origin: (origin, callback) => {
        if (isAllowedCorsOrigin(origin)) {
          return callback(null, true);
        }
        return callback(Object.assign(new Error('CORS origin not allowed'), { status: 403 }));
      },
      credentials: true,
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use(sanitizeInput);
  app.use('/api', apiRateLimiter);
  app.use('/uploads', express.static(UPLOADS_ROOT));

  app.get('/api/health', async (_req, res) => {
    try {
      await query('SELECT 1');
      res.json({ status: 'ok', database: 'connected' });
    } catch (err) {
      res.status(503).json({ status: 'error', database: 'disconnected', message: err.message });
    }
  });

  app.use('/api/auth', authRateLimiter, authRoutes);
  app.use('/api/search', searchRoutes);
  app.use('/api/prescriptions', prescriptionRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/customer', customerRoutes);
  app.use('/api/owner', ownerRoutes);
  app.use('/api/supplier', supplierRoutes);
  app.use('/api/admin', adminRoutes);

  app.use((_req, res) => {
    res.status(404).json({ error: 'Route not found' });
  });

  app.use((err, _req, res, _next) => {
    if (err instanceof multer.MulterError) {
      const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      return res.status(status).json({ error: err.message });
    }
    const status = err.status || 500;
    if (status >= 500) {
      console.error(err);
    }
    return res.status(status).json({ error: err.message || 'Internal server error' });
  });

  return app;
}

const app = createApp();
export default app;
