const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const app = require('../app');
const { prisma } = require('../config/database');

let server;
let baseUrl;

const request = async (method, path, { token = null, body = null } = {}) => {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  return { status: res.status, json };
};

describe('Madurai Medical College — PostgreSQL/Prisma RBAC, Masters, Attendance & Leave Workflow', () => {
  const suffix = Date.now().toString().slice(-6);
  const cleanup = { userIds: [], deptId: null, subjectId: null, classId: null, attTypeId: null, leaveId: null, sessionId: null };
  const tokens = {};
  let testStudentId;

  before(async () => {
    await new Promise((resolve) => {
      server = http.createServer(app).listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    try {
      if (cleanup.leaveId) {
        await prisma.leaveApprovalHistory.deleteMany({ where: { leaveApplicationId: cleanup.leaveId } });
        await prisma.leaveApplication.deleteMany({ where: { id: cleanup.leaveId } });
      }
      if (cleanup.sessionId) {
        await prisma.attendanceRecord.deleteMany({ where: { sessionId: cleanup.sessionId } });
        await prisma.attendanceSession.deleteMany({ where: { id: cleanup.sessionId } });
      }
      if (testStudentId) {
        await prisma.parentStudent.deleteMany({ where: { studentId: testStudentId } });
        await prisma.studentClassAssignment.deleteMany({ where: { studentId: testStudentId } });
        await prisma.hostelAllocation.deleteMany({ where: { studentId: testStudentId } });
        await prisma.student.deleteMany({ where: { id: testStudentId } });
      }
      if (cleanup.userIds.length) {
        await prisma.wardenHostelAssignment.deleteMany({ where: { warden: { userId: { in: cleanup.userIds } } } });
        await prisma.warden.deleteMany({ where: { userId: { in: cleanup.userIds } } });
        await prisma.parent.deleteMany({ where: { userId: { in: cleanup.userIds } } });
        await prisma.notification.deleteMany({ where: { userId: { in: cleanup.userIds } } });
        await prisma.auditLog.deleteMany({ where: { userId: { in: cleanup.userIds } } });
        await prisma.userRole.deleteMany({ where: { userId: { in: cleanup.userIds } } });
        await prisma.user.deleteMany({ where: { id: { in: cleanup.userIds } } });
      }
      if (cleanup.classId) await prisma.class.deleteMany({ where: { id: cleanup.classId } });
      if (cleanup.subjectId) await prisma.subject.deleteMany({ where: { id: cleanup.subjectId } });
      if (cleanup.attTypeId) await prisma.attendanceType.deleteMany({ where: { id: cleanup.attTypeId } });
      if (cleanup.deptId) await prisma.department.deleteMany({ where: { id: cleanup.deptId } });
    } finally {
      await new Promise((resolve) => server.close(resolve));
      await prisma.$disconnect();
    }
  });

  it('logs in seeded admin and provisions student, parent, and warden accounts', async () => {
    const adminEmail = (process.env.ADMIN_EMAIL || 'admin@mmc.edu.in').toLowerCase().trim();
    const adminPassword = process.env.ADMIN_PASSWORD || 'Admin@MMC2026';

    const adminLogin = await request('POST', '/api/auth/login', {
      body: { email: adminEmail, password: adminPassword },
    });
    assert.equal(adminLogin.status, 200);
    tokens.admin = adminLogin.json.data.token;

    const [ay, crs, py, sem, hostel] = await Promise.all([
      prisma.academicYear.findFirst({ where: { deletedAt: null }, orderBy: { isCurrent: 'desc' } }),
      prisma.course.findFirst({ where: { deletedAt: null } }),
      prisma.professionalYear.findFirst({ where: { deletedAt: null } }),
      prisma.semester.findFirst({ where: { deletedAt: null } }),
      prisma.hostel.findFirst({ where: { deletedAt: null } }),
    ]);

    const deptRes = await request('POST', '/api/admin/masters/departments', {
      token: tokens.admin,
      body: { code: `TD${suffix}`, name: `Test Dept ${suffix}` },
    });
    assert.equal(deptRes.status, 201);
    cleanup.deptId = deptRes.json.data.id;

    const subRes = await request('POST', '/api/admin/masters/subjects', {
      token: tokens.admin,
      body: { code: `TS${suffix}`, name: `Test Subject ${suffix}`, departmentId: cleanup.deptId },
    });
    assert.equal(subRes.status, 201);
    cleanup.subjectId = subRes.json.data.id;

    const clsRes = await request('POST', '/api/admin/masters/classes', {
      token: tokens.admin,
      body: {
        name: `Test Class ${suffix}`,
        batchName: `Batch ${suffix}`,
        admissionYear: 2026,
        academicYearId: ay.id,
        courseId: crs.id,
        professionalYearId: py.id,
        semesterId: sem.id,
        departmentId: cleanup.deptId,
      },
    });
    assert.equal(clsRes.status, 201);
    cleanup.classId = clsRes.json.data.id;

    const attTypeRes = await request('POST', '/api/admin/masters/attendance-types', {
      token: tokens.admin,
      body: { code: `AT${suffix}`, name: `Theory ${suffix}` },
    });
    assert.equal(attTypeRes.status, 201);
    cleanup.attTypeId = attTypeRes.json.data.id;

    const stuRes = await request('POST', '/api/admin/students', {
      token: tokens.admin,
      body: {
        studentId: `STU${suffix}`,
        admissionNumber: `ADM${suffix}`,
        registerNumber: `REG${suffix}`,
        fullName: `Test Student ${suffix}`,
        email: `student.${suffix}@mmc.edu.in`,
        phone: '9876500001',
        academicYearId: ay.id,
        courseId: crs.id,
        professionalYearId: py.id,
        semesterId: sem.id,
        departmentId: cleanup.deptId,
        classId: cleanup.classId,
        hostelId: hostel?.id,
      },
    });
    assert.equal(stuRes.status, 201);
    testStudentId = stuRes.json.data.id;
    cleanup.userIds.push(stuRes.json.data.userId);

    const parRes = await request('POST', '/api/admin/parents', {
      token: tokens.admin,
      body: {
        fullName: `Test Parent ${suffix}`,
        email: `parent.${suffix}@mmc.edu.in`,
        phone: '9876500002',
        relation: 'Father',
        studentIds: [testStudentId],
      },
    });
    assert.equal(parRes.status, 201);
    cleanup.userIds.push(parRes.json.data.userId);

    const wrdRes = await request('POST', '/api/admin/wardens', {
      token: tokens.admin,
      body: {
        employeeId: `WRD${suffix}`,
        fullName: `Test Warden ${suffix}`,
        email: `warden.${suffix}@mmc.edu.in`,
        phone: '9876500003',
        assignedHostelIds: hostel ? [hostel.id] : [],
      },
    });
    assert.equal(wrdRes.status, 201);
    cleanup.userIds.push(wrdRes.json.data.userId);

    for (const [role, email] of [
      ['student', `student.${suffix}@mmc.edu.in`],
      ['parent', `parent.${suffix}@mmc.edu.in`],
      ['warden', `warden.${suffix}@mmc.edu.in`],
    ]) {
      const login = await request('POST', '/api/auth/login', {
        body: { email, password: 'Mmc@1234' },
      });
      assert.equal(login.status, 200);
      assert.equal(login.json.data.user.role, role);
      tokens[role] = login.json.data.token;
    }
  });

  it('enforces RBAC on portal endpoints', async () => {
    const res = await request('GET', '/api/admin/dashboard', { token: tokens.student });
    assert.equal(res.status, 403);
  });

  it('marks attendance in PostgreSQL and prevents duplicate session records', async () => {
    const payload = {
      classId: cleanup.classId,
      subjectId: cleanup.subjectId,
      attendanceTypeId: cleanup.attTypeId,
      date: '2026-12-09',
      sessionName: 'Morning',
      records: [{ studentId: testStudentId, status: 'Present' }],
    };
    const first = await request('POST', '/api/admin/attendance', { token: tokens.admin, body: payload });
    assert.equal(first.status, 201);
    cleanup.sessionId = first.json.data.session.id;

    const dup = await request('POST', '/api/admin/attendance', { token: tokens.admin, body: payload });
    assert.equal(dup.status, 409);
  });

  it('executes complete Student -> Parent -> Warden leave approval workflow in PostgreSQL', async () => {
    const apply = await request('POST', '/api/student/leaves', {
      token: tokens.student,
      body: {
        leaveCategory: 'Casual Leave',
        startDate: '2026-12-20',
        endDate: '2026-12-21',
        reason: 'Family event',
        destination: 'Madurai',
        contactDuringLeave: '9876500001',
      },
    });
    assert.equal(apply.status, 201);
    assert.equal(apply.json.data.status, 'Pending Parent Approval');
    cleanup.leaveId = apply.json.data.id;

    const parentApprove = await request('POST', `/api/parent/leaves/${cleanup.leaveId}/action`, {
      token: tokens.parent,
      body: { decision: 'approve', comments: 'Approved by parent' },
    });
    assert.equal(parentApprove.status, 200);
    assert.equal(parentApprove.json.data.status, 'Pending Warden Approval');

    const wardenApprove = await request('POST', `/api/warden/leaves/${cleanup.leaveId}/action`, {
      token: tokens.warden,
      body: { decision: 'approve', comments: 'Granted by warden' },
    });
    assert.equal(wardenApprove.status, 200);
    assert.equal(wardenApprove.json.data.status, 'Leave Granted');
  });
});
