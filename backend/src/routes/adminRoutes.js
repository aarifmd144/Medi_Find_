import { Router } from 'express';
import {
  decideSupplierVerification,
  exportAdminReportCsv,
  getAdminAnalytics,
  getAdminComplaints,
  getAuditLogs,
  getSupplierVerificationQueue,
  resolveAdminComplaint,
} from '../controllers/adminGovernanceController.js';
import {
  getAdminDashboard,
  getAreaShortages,
  getForecastComparison,
  triggerForecastComparison,
  updateUserStatus,
} from '../controllers/dashboardController.js';
import {
  decidePharmacyVerification,
  getVerificationQueue,
} from '../controllers/verificationController.js';
import { authenticate, authorize } from '../middleware/auth.js';

const router = Router();

router.use(authenticate, authorize('admin'));
router.get('/dashboard', getAdminDashboard);
router.patch('/users/:id/status', updateUserStatus);
router.get('/verification-queue', getVerificationQueue);
router.post('/pharmacies/:id/decision', decidePharmacyVerification);
router.get('/forecast-comparison', getForecastComparison);
router.post('/forecast-comparison/run', triggerForecastComparison);
router.get('/area-shortages', getAreaShortages);

router.get('/analytics', getAdminAnalytics);
router.get('/suppliers/queue', getSupplierVerificationQueue);
router.post('/suppliers/:id/decision', decideSupplierVerification);
router.get('/complaints', getAdminComplaints);
router.post('/complaints/:id/resolve', resolveAdminComplaint);
router.get('/audit-log', getAuditLogs);
router.get('/reports/export', exportAdminReportCsv);

export default router;
