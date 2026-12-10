const express = require('express');
const { authenticate, authorizeRoles } = require('../middleware/auth.middleware');
const { createUploader } = require('../middleware/upload.middleware');
const studentCtrl = require('../controllers/student.controller');

const router = express.Router();
const leaveUploader = createUploader('leaves');

router.use(authenticate, authorizeRoles('student'));

router.get('/dashboard', studentCtrl.getStudentDashboard);
router.get('/profile', studentCtrl.getMyProfile);
router.get('/attendance', studentCtrl.getMyAttendance);
router.get('/timetable', studentCtrl.getMyTimetable);
router.get('/leaves', studentCtrl.listMyLeaves);
router.post('/leaves', leaveUploader.single('document'), studentCtrl.applyLeave);
router.post('/leaves/:id/cancel', studentCtrl.cancelLeave);

module.exports = router;
