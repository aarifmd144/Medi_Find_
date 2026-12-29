import { Router } from 'express';
import {
  getPrescriptionImage,
  scanPrescription,
} from '../controllers/prescriptionController.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { prescriptionUpload } from '../middleware/prescriptionUpload.js';

const router = Router();

router.post('/scan', authenticate, authorize('customer'), prescriptionUpload, scanPrescription);
router.get('/:id/image', authenticate, getPrescriptionImage);

export default router;
