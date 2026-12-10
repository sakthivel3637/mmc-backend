const express = require('express');
const { authenticate, authorizeRoles } = require('../middleware/auth.middleware');
const wardenCtrl = require('../controllers/warden.controller');

const router = express.Router();
router.use(authenticate, authorizeRoles('warden'));

router.get('/dashboard', wardenCtrl.getWardenDashboard);
router.get('/leaves', wardenCtrl.listWardenLeaves);
router.post('/leaves/:id/action', wardenCtrl.actOnWardenLeave);
router.get('/hostels', wardenCtrl.listAssignedHostels);
router.get('/students', wardenCtrl.listAssignedStudents);
router.get('/movements', wardenCtrl.listMovements);
router.post('/movements', wardenCtrl.recordMovement);
router.delete('/movements/:id', wardenCtrl.deleteMovement);

module.exports = router;
