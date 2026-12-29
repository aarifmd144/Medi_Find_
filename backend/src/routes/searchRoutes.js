import { Router } from 'express';
import {
  assistantRecommend,
  checkInteractionsEndpoint,
  getMedicineSubstitutes,
  getNearbyPharmacies,
  multiMedicineSearch,
  searchPharmacies,
} from '../controllers/customerController.js';
import { getPharmacyReviews } from '../controllers/customerFeaturesController.js';

const router = Router();

router.get('/pharmacies', searchPharmacies);
router.get('/nearby', getNearbyPharmacies);
router.get('/pharmacies/:pharmacyId/reviews', getPharmacyReviews);
router.get('/substitutes', getMedicineSubstitutes);
router.post('/interactions', checkInteractionsEndpoint);
router.post('/multi', multiMedicineSearch);
router.post('/assistant', assistantRecommend);

export default router;
