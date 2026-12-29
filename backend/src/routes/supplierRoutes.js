import { Router } from 'express';
import { getSupplierDashboard } from '../controllers/dashboardController.js';
import {
  acceptPurchaseOrder,
  deleteSupplierCatalogueItem,
  deliverPurchaseOrder,
  dispatchPurchaseOrder,
  getSupplierCatalogue,
  getSupplierOrders,
  quotePurchaseOrder,
  rejectPurchaseOrder,
  updateSupplierCatalogueItem,
  upsertSupplierCatalogueItem,
} from '../controllers/reorderController.js';
import { authenticate, authorize } from '../middleware/auth.js';

const router = Router();

router.use(authenticate, authorize('supplier'));
router.get('/dashboard', getSupplierDashboard);

router.get('/catalogue', getSupplierCatalogue);
router.post('/catalogue', upsertSupplierCatalogueItem);
router.patch('/catalogue/:id', updateSupplierCatalogueItem);
router.delete('/catalogue/:id', deleteSupplierCatalogueItem);

router.get('/orders', getSupplierOrders);
router.post('/orders/:id/quote', quotePurchaseOrder);
router.post('/orders/:id/accept', acceptPurchaseOrder);
router.post('/orders/:id/reject', rejectPurchaseOrder);
router.post('/orders/:id/dispatch', dispatchPurchaseOrder);
router.post('/orders/:id/deliver', deliverPurchaseOrder);

export default router;
