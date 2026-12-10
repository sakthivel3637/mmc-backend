const express = require('express');
const { authenticate, authorizeRoles } = require('../middleware/auth.middleware');
const parentCtrl = require('../controllers/parent.controller');

const router = express.Router();
router.use(authenticate, authorizeRoles('parent'));

router.get('/dashboard', parentCtrl.getParentDashboard);
router.get('/children', parentCtrl.listChildren);
router.get('/attendance', parentCtrl.getChildAttendance);
router.get('/timetable', parentCtrl.getChildTimetable);
router.get('/leaves', parentCtrl.listChildLeaves);
router.post('/leaves/:id/action', parentCtrl.actOnChildLeave);

module.exports = router;
