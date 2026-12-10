const express = require('express');
const { authenticate, authorizeRoles } = require('../middleware/auth.middleware');
const { createUploader } = require('../middleware/upload.middleware');
const dashboardCtrl = require('../controllers/admin/dashboard.controller');
const mastersCtrl = require('../controllers/admin/masters.controller');
const usersCtrl = require('../controllers/admin/users.controller');
const attendanceCtrl = require('../controllers/attendance.controller');
const timetableCtrl = require('../controllers/timetable.controller');
const opsCtrl = require('../controllers/admin/operations.controller');
const systemUsersCtrl = require('../controllers/admin/systemUsers.controller');
const auditLogsCtrl = require('../controllers/admin/auditLogs.controller');

const router = express.Router();
const importUploader = createUploader('imports');
const docUploader = createUploader('documents');

router.use(authenticate, authorizeRoles('admin'));

// Dashboard
router.get('/dashboard', dashboardCtrl.getAdminDashboard);

// 13 Master Modules
router.get('/masters/:type', mastersCtrl.listMaster);
router.post('/masters/:type', mastersCtrl.createMaster);
router.put('/masters/:type/:id', mastersCtrl.updateMaster);
router.delete('/masters/:type/:id', mastersCtrl.deleteMaster);

// Students
router.get('/students', usersCtrl.listStudents);
router.post('/students/bulk-import', importUploader.single('file'), usersCtrl.bulkImportStudents);
router.post('/students/promote', usersCtrl.promoteStudents);
router.get('/students/:id', usersCtrl.getStudentProfile);
router.post('/students', usersCtrl.createStudent);
router.put('/students/:id', usersCtrl.updateStudent);
router.delete('/students/:id', usersCtrl.deleteStudent);
router.post('/students/:id/documents', docUploader.single('file'), usersCtrl.uploadStudentDocument);

// Parents
router.get('/parents', usersCtrl.listParents);
router.post('/parents', usersCtrl.createParent);
router.put('/parents/:id', usersCtrl.updateParent);
router.post('/parents/:id/reset-password', usersCtrl.resetParentPassword);

// Wardens
router.get('/wardens', usersCtrl.listWardens);
router.post('/wardens', usersCtrl.createWarden);
router.put('/wardens/:id', usersCtrl.updateWarden);

// Attendance & Timetables
router.get('/attendance', attendanceCtrl.listAttendance);
router.post('/attendance', attendanceCtrl.markAttendance);
router.put('/attendance/:id', attendanceCtrl.updateAttendanceRecord);
router.delete('/attendance/:id', attendanceCtrl.deleteAttendanceRecord);

router.get('/timetables', timetableCtrl.listTimetables);
router.post('/timetables', timetableCtrl.createTimetableEntry);
router.put('/timetables/:id', timetableCtrl.updateTimetableEntry);
router.delete('/timetables/:id', timetableCtrl.deleteTimetableEntry);

// Leaves, Reports, Settings
router.get('/leaves', opsCtrl.listAllLeaves);
router.post('/leaves/:id/override', opsCtrl.overrideLeave);
router.get('/reports', opsCtrl.getReports);
router.get('/settings', opsCtrl.getSettings);
router.put('/settings', opsCtrl.updateSettings);

// System Users & Role Permissions
router.get('/users', systemUsersCtrl.listUsers);
router.post('/users', systemUsersCtrl.createUser);
router.put('/users/:id', systemUsersCtrl.updateUser);
router.patch('/users/:id/status', systemUsersCtrl.toggleUserStatus);
router.get('/roles/permissions', systemUsersCtrl.getRolePermissions);
router.put('/roles/:roleCode/permissions', systemUsersCtrl.saveRolePermissions);

// Audit Logs
router.get('/audit-logs', auditLogsCtrl.listAuditLogs);
router.get('/audit-logs/filters', auditLogsCtrl.getAuditLogFilters);
router.get('/audit-logs/export', auditLogsCtrl.exportAuditLogs);

module.exports = router;
