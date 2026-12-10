const express = require('express');
const { authenticate, authorizeRoles } = require('../middleware/auth.middleware');
const notifCtrl = require('../controllers/notifications.controller');

const router = express.Router();
router.use(authenticate);

router.get('/', notifCtrl.listMyNotifications);
router.get('/unread-count', notifCtrl.getUnreadCount);
router.put('/:id/read', notifCtrl.markRead);
router.post('/mark-all-read', notifCtrl.markAllRead);

router.get('/announcements', notifCtrl.listAnnouncements);
router.post('/announcements', authorizeRoles('admin', 'warden'), notifCtrl.createAnnouncement);
router.delete('/announcements/:id', authorizeRoles('admin', 'warden'), notifCtrl.deleteAnnouncement);

module.exports = router;
