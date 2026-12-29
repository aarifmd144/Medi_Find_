import { Router } from 'express';
import {
  clearAllNotifications,
  deleteNotification,
  getNotifications,
  markNotificationRead,
} from '../controllers/reorderController.js';
import { authenticate } from '../middleware/auth.js';
import {
  getVapidPublicKey,
  savePushSubscription,
  sendPushToUser,
} from '../services/pushService.js';

const router = Router();

router.use(authenticate);
router.get('/', getNotifications);
router.patch('/:id/read', markNotificationRead);
router.delete('/', clearAllNotifications);
router.delete('/:id', deleteNotification);

router.get('/push-key', (req, res) => {
  return res.json({ publicKey: getVapidPublicKey() });
});

router.post('/push-subscribe', async (req, res, next) => {
  try {
    const result = await savePushSubscription(req.user.id, req.body?.subscription);
    return res.status(201).json(result);
  } catch (err) {
    if (err.message === 'Invalid push subscription payload') {
      return res.status(400).json({ error: err.message });
    }
    return next(err);
  }
});

router.post('/push-test', async (req, res, next) => {
  try {
    const result = await sendPushToUser(req.user.id, {
      title: 'MediFind Background Push',
      body: 'Push notifications work even when the MediFind tab is closed!',
      tag: `medifind-push-test-${Date.now()}`,
      url: '/',
    });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

export default router;
