import { Router } from 'express';
import { createReservation } from '../controllers/customerController.js';
import {
  changeCustomerPassword,
  deleteCustomerAccount,
  getCustomerProfile,
  updateCustomerProfile,
  uploadCustomerAvatar,
} from '../controllers/customerProfileController.js';
import {
  acknowledgeMedicineReminder,
  addFamilyContact,
  cancelCustomerReservation,
  createMedicineReminder,
  createPharmacyReview,
  deleteFamilyContact,
  deleteMedicineReminder,
  escalateMedicineReminder,
  getCustomerReminders,
  getCustomerReservationInvoice,
  getCustomerReservations,
  getFamilyContacts,
  reportPharmacy,
  triggerCustomerReminders,
  updateMedicineReminder,
} from '../controllers/customerFeaturesController.js';
import { getCustomerDashboard } from '../controllers/dashboardController.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { avatarUpload } from '../middleware/upload.js';

const router = Router();

router.use(authenticate, authorize('customer'));
router.get('/dashboard', getCustomerDashboard);

router.get('/profile', getCustomerProfile);
router.put('/profile', updateCustomerProfile);
router.delete('/profile', deleteCustomerAccount);
router.delete('/account', deleteCustomerAccount);
router.post('/profile/avatar', avatarUpload, uploadCustomerAvatar);
router.post('/change-password', changeCustomerPassword);

router.get('/reservations', getCustomerReservations);
router.get('/reservations/:id/invoice', getCustomerReservationInvoice);
router.post('/reservations', createReservation);
router.post('/reservations/:id/cancel', cancelCustomerReservation);

router.post('/pharmacies/:pharmacyId/reviews', createPharmacyReview);
router.post('/pharmacies/:pharmacyId/report', reportPharmacy);

router.get('/reminders', getCustomerReminders);
router.post('/reminders', createMedicineReminder);
router.patch('/reminders/:id', updateMedicineReminder);
router.post('/reminders/dispatch', triggerCustomerReminders);
router.post('/reminders/:id/acknowledge', acknowledgeMedicineReminder);
router.post('/reminders/:id/escalate', escalateMedicineReminder);
router.delete('/reminders/:id', deleteMedicineReminder);

router.get('/family-contacts', getFamilyContacts);
router.post('/family-contacts', addFamilyContact);
router.delete('/family-contacts/:id', deleteFamilyContact);

export default router;
