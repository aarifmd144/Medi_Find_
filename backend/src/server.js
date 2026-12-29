import os from 'os';
import app from './app.js';
import { pool } from './config/db.js';
import { env } from './config/env.js';
import { generateAutoDraftOrders } from './services/autoDraftOrdersJob.js';
import { markExpiredAndAlertNearExpiry } from './services/expiryManagementJob.js';
import { cleanupExpiredPrescriptions } from './services/prescriptionCleanup.js';
import { dispatchDueMedicineReminders } from './services/reminderJob.js';
import { attachStockWebSocket } from './services/wsHub.js';

const server = app.listen(env.port, '0.0.0.0', () => {
  console.log(`MediFind backend listening on http://localhost:${env.port}`);
  const nets = os.networkInterfaces();
  for (const entries of Object.values(nets)) {
    for (const net of entries || []) {
      if (net.family === 'IPv4' && !net.internal) {
        console.log(`MediFind backend network URL: http://${net.address}:${env.port}`);
      }
    }
  }
});

const wss = attachStockWebSocket(server);

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${env.port} is already in use. Stop the other process using port ${env.port} or change PORT in .env.`);
    process.exit(1);
  }
  throw err;
});

const cleanupTimer = setInterval(() => {
  cleanupExpiredPrescriptions().catch((err) => {
    console.error('Scheduled prescription cleanup failed:', err);
  });
  generateAutoDraftOrders().catch((err) => {
    console.error('Scheduled auto-draft orders job failed:', err);
  });
  markExpiredAndAlertNearExpiry().catch((err) => {
    console.error('Scheduled expiry management job failed:', err);
  });
}, 24 * 60 * 60 * 1000);
cleanupTimer.unref();

const reminderTimer = setInterval(() => {
  dispatchDueMedicineReminders({ onlyAtDueTime: true }).catch((err) => {
    console.error('Scheduled medicine reminders dispatch failed:', err);
  });
}, 60 * 1000);
reminderTimer.unref();

function shutdown() {
  clearInterval(cleanupTimer);
  clearInterval(reminderTimer);
  wss?.close();
  server.closeAllConnections?.();
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
