const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
const { prisma, formatIST } = require('../config/database');

// Cutoff: start of yesterday (2026-12-09 00:00:00 IST)
const CUTOFF = new Date('2026-12-09T00:00:00+05:30');

const SEED_ACADEMIC_YEAR = '2025-2026';
const SEED_COURSE_CODE = 'MBBS';
const SEED_CLASS_NAME = 'MBBS Phase I - 2025';
const SEED_BATCH_CODE = 'MBBS-2025-A';
const SEED_SUBJECT_CODES = new Set(['AN101', 'PY101']);
const SEED_HOSTEL_NAME = 'Thamirabarani Men Hostel';

const tagRow = (createdAt, isSystem = false, isSeedMatch = false) => {
  if (isSystem) return 'KEEP (SYSTEM)';
  if (createdAt >= CUTOFF) return 'KEEP (RECENT)';
  if (isSeedMatch) return 'DELETE (SEEDED)';
  return 'DELETE (OLDER)';
};

async function main() {
  console.log('=== READ-ONLY DATABASE AUDIT ===');
  console.log(`Cutoff (IST): ${formatIST(CUTOFF)}\n`);

  const [
    users,
    students,
    parents,
    wardens,
    faculty,
    academicYears,
    courses,
    profYears,
    semesters,
    departments,
    subjects,
    classes,
    batches,
    hostels,
    blocks,
    rooms,
    allocations,
    movements,
    leaves,
    attSessions,
    attRecords,
    timetables,
    notifications,
    auditLogs,
  ] = await Promise.all([
    prisma.user.findMany({
      include: { userRoles: { include: { role: true } } },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.student.findMany({ orderBy: { createdAt: 'asc' } }),
    prisma.parent.findMany({ orderBy: { createdAt: 'asc' } }),
    prisma.warden.findMany({ orderBy: { createdAt: 'asc' } }),
    prisma.faculty.findMany({ orderBy: { createdAt: 'asc' } }),
    prisma.academicYear.findMany({ orderBy: { createdAt: 'asc' } }),
    prisma.course.findMany({ orderBy: { createdAt: 'asc' } }),
    prisma.professionalYear.findMany({ include: { course: true }, orderBy: { createdAt: 'asc' } }),
    prisma.semester.findMany({ include: { academicYear: true }, orderBy: { createdAt: 'asc' } }),
    prisma.department.findMany({ orderBy: { code: 'asc' } }),
    prisma.subject.findMany({ include: { department: true, course: true }, orderBy: { createdAt: 'asc' } }),
    prisma.class.findMany({ include: { academicYear: true, course: true }, orderBy: { createdAt: 'asc' } }),
    prisma.batch.findMany({ include: { class: true }, orderBy: { createdAt: 'asc' } }),
    prisma.hostel.findMany({ orderBy: { createdAt: 'asc' } }),
    prisma.hostelBlock.findMany({ include: { hostel: true }, orderBy: { createdAt: 'asc' } }),
    prisma.hostelRoom.findMany({ include: { hostel: true, block: true }, orderBy: { createdAt: 'asc' } }),
    prisma.hostelAllocation.findMany({ include: { student: true, hostel: true, room: true }, orderBy: { createdAt: 'asc' } }),
    prisma.hostelMovementRecord.findMany({ include: { student: true }, orderBy: { recordedAt: 'asc' } }),
    prisma.leaveApplication.findMany({ include: { student: true }, orderBy: { createdAt: 'asc' } }),
    prisma.attendanceSession.findMany({ orderBy: { createdAt: 'asc' } }),
    prisma.attendanceRecord.findMany({ orderBy: { createdAt: 'asc' } }),
    prisma.timetable.findMany({ include: { class: true }, orderBy: { createdAt: 'asc' } }),
    prisma.notification.findMany({ orderBy: { createdAt: 'asc' } }),
    prisma.auditLog.findMany({ orderBy: { createdAt: 'asc' } }),
  ]);

  console.log('--- TABLE COUNTS ---');
  console.table({
    users: users.length,
    students: students.length,
    parents: parents.length,
    wardens: wardens.length,
    faculty: faculty.length,
    academicYears: academicYears.length,
    courses: courses.length,
    professionalYears: profYears.length,
    semesters: semesters.length,
    departments: departments.length,
    subjects: subjects.length,
    classes: classes.length,
    batches: batches.length,
    hostels: hostels.length,
    hostelBlocks: blocks.length,
    hostelRooms: rooms.length,
    hostelAllocations: allocations.length,
    hostelMovementRecords: movements.length,
    leaveApplications: leaves.length,
    attendanceSessions: attSessions.length,
    attendanceRecords: attRecords.length,
    timetables: timetables.length,
    notifications: notifications.length,
    auditLogs: auditLogs.length,
  });

  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@mmc.edu.in').toLowerCase().trim();
  const adminUsername = process.env.ADMIN_USERNAME || 'mmc_admin';

  console.log('\n--- USERS ---');
  for (const u of users) {
    const roles = u.userRoles.map((ur) => ur.role.code).join(',');
    const isSystem = u.email === adminEmail || u.username === adminUsername;
    console.log(
      `[${tagRow(u.createdAt, isSystem)}] ${u.username} (${u.email}) | roles=${roles} | created=${formatIST(u.createdAt)} | id=${u.id}`
    );
  }

  console.log('\n--- STUDENTS / PARENTS / WARDENS / FACULTY ---');
  for (const s of students) {
    console.log(`[${tagRow(s.createdAt)}] Student: ${s.fullName} (${s.studentCode} / ${s.registerNumber}) | created=${formatIST(s.createdAt)}`);
  }
  for (const p of parents) {
    console.log(`[${tagRow(p.createdAt)}] Parent: ${p.fullName} (${p.email || p.phone}) | created=${formatIST(p.createdAt)}`);
  }
  for (const w of wardens) {
    console.log(`[${tagRow(w.createdAt)}] Warden: ${w.fullName} (${w.employeeCode}) | created=${formatIST(w.createdAt)}`);
  }
  for (const f of faculty) {
    console.log(`[${tagRow(f.createdAt)}] Faculty: ${f.fullName} (${f.employeeCode}) | created=${formatIST(f.createdAt)}`);
  }

  console.log('\n--- ACADEMICS ---');
  for (const ay of academicYears) {
    console.log(`[${tagRow(ay.createdAt, false, ay.name === SEED_ACADEMIC_YEAR)}] AcademicYear: ${ay.name} | created=${formatIST(ay.createdAt)}`);
  }
  for (const c of courses) {
    console.log(`[${tagRow(c.createdAt, false, c.code === SEED_COURSE_CODE)}] Course: ${c.code} - ${c.name} | created=${formatIST(c.createdAt)}`);
  }
  for (const py of profYears) {
    console.log(`[${tagRow(py.createdAt, false, py.course?.code === SEED_COURSE_CODE)}] ProfYear: ${py.name} (course=${py.course?.code}) | created=${formatIST(py.createdAt)}`);
  }
  for (const sem of semesters) {
    console.log(`[${tagRow(sem.createdAt, false, sem.academicYear?.name === SEED_ACADEMIC_YEAR)}] Semester: ${sem.name} (AY=${sem.academicYear?.name}) | created=${formatIST(sem.createdAt)}`);
  }
  for (const sub of subjects) {
    console.log(`[${tagRow(sub.createdAt, false, SEED_SUBJECT_CODES.has(sub.code))}] Subject: ${sub.code} - ${sub.name} | created=${formatIST(sub.createdAt)}`);
  }
  for (const cls of classes) {
    console.log(`[${tagRow(cls.createdAt, false, cls.name === SEED_CLASS_NAME)}] Class: ${cls.name} | created=${formatIST(cls.createdAt)}`);
  }
  for (const b of batches) {
    console.log(`[${tagRow(b.createdAt, false, b.code === SEED_BATCH_CODE)}] Batch: ${b.code} - ${b.name} | created=${formatIST(b.createdAt)}`);
  }

  console.log('\n--- HOSTELS & ROOMS ---');
  for (const h of hostels) {
    console.log(`[${tagRow(h.createdAt, false, h.name === SEED_HOSTEL_NAME)}] Hostel: ${h.name} (${h.type}) | created=${formatIST(h.createdAt)}`);
  }
  for (const blk of blocks) {
    console.log(`[${tagRow(blk.createdAt, false, blk.hostel?.name === SEED_HOSTEL_NAME)}] Block: ${blk.name} (hostel=${blk.hostel?.name}) | created=${formatIST(blk.createdAt)}`);
  }
  for (const rm of rooms) {
    console.log(`[${tagRow(rm.createdAt, false, rm.hostel?.name === SEED_HOSTEL_NAME)}] Room: ${rm.roomNumber} (hostel=${rm.hostel?.name}) | created=${formatIST(rm.createdAt)}`);
  }

  console.log('\n--- ACTIVITY RECORDS (ALLOCATIONS / MOVEMENTS / LEAVES / TIMETABLES) ---');
  for (const a of allocations) {
    console.log(`[${tagRow(a.createdAt)}] Allocation: ${a.student?.fullName} -> ${a.hostel?.name} / ${a.room?.roomNumber} (${a.status}) | created=${formatIST(a.createdAt)}`);
  }
  for (const m of movements) {
    console.log(`[${tagRow(m.recordedAt)}] Movement: ${m.student?.fullName} - ${m.movementType} | recorded=${formatIST(m.recordedAt)}`);
  }
  for (const l of leaves) {
    console.log(`[${tagRow(l.createdAt)}] Leave: ${l.leaveCode || l.id} (${l.student?.fullName}) [${l.status}] | created=${formatIST(l.createdAt)}`);
  }
  for (const tt of timetables) {
    console.log(`[${tagRow(tt.createdAt)}] Timetable: ${tt.class?.name || tt.classId} (active=${tt.isActive}) | created=${formatIST(tt.createdAt)}`);
  }

  // FK Safety check: do any recent students/classes/subjects reference seeded academicYear/course/hostel?
  console.log('\n--- FOREIGN-KEY SAFETY CHECK FOR RECENT RECORDS ---');
  const recentStudents = students.filter((s) => s.createdAt >= CUTOFF);
  for (const s of recentStudents) {
    const ay = academicYears.find((a) => a.id === s.academicYearId);
    const c = courses.find((cr) => cr.id === s.courseId);
    const py = profYears.find((p) => p.id === s.professionalYearId);
    console.log(
      `Recent Student "${s.fullName}" -> AY=${ay?.name || '-'} (${ay ? tagRow(ay.createdAt, false, ay.name === SEED_ACADEMIC_YEAR) : 'N/A'}), Course=${c?.code || '-'} (${c ? tagRow(c.createdAt, false, c.code === SEED_COURSE_CODE) : 'N/A'}), ProfYear=${py?.name || '-'}`
    );
  }

  const recentClasses = classes.filter((cl) => cl.createdAt >= CUTOFF);
  for (const cl of recentClasses) {
    console.log(
      `Recent Class "${cl.name}" -> AY=${cl.academicYear?.name || '-'}, Course=${cl.course?.code || '-'}`
    );
  }
}

main()
  .catch((err) => {
    console.error('Audit failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
