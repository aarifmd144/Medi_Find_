import { Router } from 'express';
import {
  getOwnerReservations,
  respondToDeliveryRequest,
  updateOwnerReservationStatus,
} from '../controllers/customerFeaturesController.js';
import { getAreaShortages, getOwnerDashboard } from '../controllers/dashboardController.js';
import {
  createPosSale,
  getSalesReport,
  lookupOwnerMedicine,
  quickAddStock,
} from '../controllers/posController.js';
import {
  acceptQuotePurchaseOrder,
  cancelPurchaseOrder,
  confirmDeliveryAndRestock,
  createPurchaseOrder,
  getOwnerLowStock,
  getOwnerNearExpiry,
  getOwnerAlertSettings,
  updateOwnerAlertSettings,
  getOwnerPurchaseOrders,
  getSupplierComparison,
  recordOwnerSale,
  sendDraftPurchaseOrder,
} from '../controllers/reorderController.js';
import {
  getOwnerPharmacy,
  submitPharmacyVerification,
} from '../controllers/verificationController.js';
import {
  changeCustomerPassword,
  getCustomerProfile,
  updateCustomerProfile,
  uploadCustomerAvatar,
} from '../controllers/customerProfileController.js';
import {
  aiRecommendSupplierOrder,
  getLinkedSuppliers,
  linkSupplierToPharmacy,
} from '../controllers/supplierLinkController.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { avatarUpload, pharmacyUpload } from '../middleware/upload.js';

const router = Router();

router.use(authenticate, authorize('owner'));
router.get('/dashboard', getOwnerDashboard);
router.get('/profile', getCustomerProfile);
router.put('/profile', updateCustomerProfile);
router.post('/profile/avatar', avatarUpload, uploadCustomerAvatar);
router.post('/change-password', changeCustomerPassword);
router.get('/pharmacy', getOwnerPharmacy);
router.post('/pharmacy', pharmacyUpload, submitPharmacyVerification);

router.get('/low-stock', getOwnerLowStock);
router.get('/area-shortages', getAreaShortages);
router.get('/near-expiry', getOwnerNearExpiry);
router.get('/alert-settings', getOwnerAlertSettings);
router.put('/alert-settings', updateOwnerAlertSettings);
router.get('/reservations', getOwnerReservations);
router.post('/reservations/:id/status', updateOwnerReservationStatus);
router.post('/reservations/:id/delivery', respondToDeliveryRequest);
router.post('/sales', recordOwnerSale);
router.get('/medicines/lookup', lookupOwnerMedicine);
router.post('/stock/quick-add', quickAddStock);
router.post('/pos/sales', createPosSale);
router.get('/sales/report', getSalesReport);
router.get('/suppliers/compare', getSupplierComparison);
router.get('/suppliers/linked', getLinkedSuppliers);
router.post('/suppliers/link', linkSupplierToPharmacy);
router.post('/suppliers/ai-recommend', aiRecommendSupplierOrder);
router.get('/purchase-orders', getOwnerPurchaseOrders);
router.post('/purchase-orders', createPurchaseOrder);
router.post('/purchase-orders/:id/send', sendDraftPurchaseOrder);
router.post('/purchase-orders/:id/accept-quote', acceptQuotePurchaseOrder);
router.post('/purchase-orders/:id/cancel', cancelPurchaseOrder);
router.post('/purchase-orders/:id/confirm-delivery', confirmDeliveryAndRestock);

export default router;
