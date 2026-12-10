const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
const bcrypt = require('bcryptjs');
const { prisma } = require('../config/database');

const DEPARTMENTS = [
  { code: 'ANAT', name: 'Anatomy' },
  { code: 'PHYS', name: 'Physiology' },
  { code: 'BIOC', name: 'Biochemistry' },
  { code: 'PATH', name: 'Pathology' },
  { code: 'MICR', name: 'Microbiology' },
  { code: 'PHAR', name: 'Pharmacology' },
  { code: 'FMED', name: 'Forensic Medicine' },
  { code: 'CMED', name: 'Community Medicine' },
  { code: 'GMED', name: 'General Medicine' },
  { code: 'GSUR', name: 'General Surgery' },
  { code: 'PAED', name: 'Pediatrics' },
  { code: 'OBGY', name: 'Obstetrics and Gynaecology' },
  { code: 'ORTH', name: 'Orthopaedics' },
  { code: 'ENT', name: 'ENT' },
  { code: 'OPHT', name: 'Ophthalmology' },
  { code: 'PSYC', name: 'Psychiatry' },
  { code: 'DERM', name: 'Dermatology' },
  { code: 'RESP', name: 'Respiratory Medicine' },
];

async function main() {
  console.log('Seeding Madurai Medical College PostgreSQL database...');

  // 1. Four Roles
  const rolesData = [
    { code: 'ADMIN', name: 'Administrator', description: 'Full institution control' },
    { code: 'WARDEN', name: 'Hostel Warden', description: 'Hostel & final leave approval' },
    { code: 'PARENT', name: 'Parent / Guardian', description: 'Student monitoring & level-1 leave approval' },
    { code: 'STUDENT', name: 'Medical Student', description: 'Student portal access' },
  ];
  for (const r of rolesData) {
    await prisma.role.upsert({
      where: { code: r.code },
      update: { name: r.name, description: r.description, isActive: true },
      create: r,
    });
  }
  const adminRole = await prisma.role.findUnique({ where: { code: 'ADMIN' } });

  // 2. Initial Admin Account from .env
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@mmc.edu.in').toLowerCase().trim();
  const adminUsername = process.env.ADMIN_USERNAME || 'mmc_admin';
  const adminPassword = process.env.ADMIN_PASSWORD || 'Admin@MMC2026';
  const adminName = process.env.ADMIN_NAME || 'Admin';
  const passwordHash = await bcrypt.hash(adminPassword, 10);

  const adminUser = await prisma.user.upsert({
    where: { email: adminEmail },
    update: { fullName: adminName, isActive: true },
    create: {
      username: adminUsername,
      email: adminEmail,
      fullName: adminName,
      passwordHash,
      isActive: true,
    },
  });

  await prisma.userRole.upsert({
    where: { userId_roleId: { userId: adminUser.id, roleId: adminRole.id } },
    update: {},
    create: { userId: adminUser.id, roleId: adminRole.id },
  });

  // 3. Academic Years
  const ay2025 = await prisma.academicYear.upsert({
    where: { name: '2025-2026' },
    update: { isCurrent: true, isActive: true },
    create: {
      name: '2025-2026',
      startDate: new Date('2025-08-01T00:00:00.000Z'),
      endDate: new Date('2026-07-31T00:00:00.000Z'),
      isCurrent: true,
    },
  });

  // 4. Course (MBBS)
  const mbbs = await prisma.course.upsert({
    where: { code: 'MBBS' },
    update: { name: 'Bachelor of Medicine and Bachelor of Surgery', durationYears: 5.5 },
    create: {
      code: 'MBBS',
      name: 'Bachelor of Medicine and Bachelor of Surgery',
      durationYears: 5.5,
    },
  });

  // 5. Professional Years
  const profYears = [
    { name: 'First Professional MBBS', sequence: 1 },
    { name: 'Second Professional MBBS', sequence: 2 },
    { name: 'Third Professional Part I', sequence: 3 },
    { name: 'Third Professional Part II', sequence: 4 },
    { name: 'Internship / CRRI', sequence: 5 },
  ];
  for (const py of profYears) {
    await prisma.professionalYear.upsert({
      where: { courseId_sequence: { courseId: mbbs.id, sequence: py.sequence } },
      update: { name: py.name },
      create: { courseId: mbbs.id, name: py.name, sequence: py.sequence },
    });
  }
  const firstProf = await prisma.professionalYear.findUnique({
    where: { courseId_sequence: { courseId: mbbs.id, sequence: 1 } },
  });

  // 6. Semester
  const sem1 = await prisma.semester.upsert({
    where: {
      academicYearId_professionalYearId_name: {
        academicYearId: ay2025.id,
        professionalYearId: firstProf.id,
        name: 'Semester I',
      },
    },
    update: {},
    create: {
      academicYearId: ay2025.id,
      professionalYearId: firstProf.id,
      name: 'Semester I',
      startDate: new Date('2025-08-01T00:00:00.000Z'),
      endDate: new Date('2026-01-31T00:00:00.000Z'),
    },
  });

  // 7. Medical Departments (18)
  for (const dept of DEPARTMENTS) {
    await prisma.department.upsert({
      where: { code: dept.code },
      update: { name: dept.name },
      create: dept,
    });
  }
  const anatDept = await prisma.department.findUnique({ where: { code: 'ANAT' } });
  const physDept = await prisma.department.findUnique({ where: { code: 'PHYS' } });

  // 8. Sample Subjects
  const subjects = [
    { code: 'AN101', name: 'Human Anatomy', departmentId: anatDept.id },
    { code: 'PY101', name: 'Human Physiology', departmentId: physDept.id },
  ];
  for (const s of subjects) {
    await prisma.subject.upsert({
      where: { code: s.code },
      update: { name: s.name },
      create: {
        code: s.code,
        name: s.name,
        departmentId: s.departmentId,
        courseId: mbbs.id,
        professionalYearId: firstProf.id,
      },
    });
  }

  // 9. Class & Batch
  const cls = await prisma.class.upsert({
    where: { academicYearId_name: { academicYearId: ay2025.id, name: 'MBBS Phase I - 2025' } },
    update: {},
    create: {
      name: 'MBBS Phase I - 2025',
      admissionYear: 2025,
      academicYearId: ay2025.id,
      courseId: mbbs.id,
      professionalYearId: firstProf.id,
      semesterId: sem1.id,
      departmentId: anatDept.id,
    },
  });

  await prisma.batch.upsert({
    where: { code: 'MBBS-2025-A' },
    update: {},
    create: {
      classId: cls.id,
      name: 'Batch A',
      code: 'MBBS-2025-A',
    },
  });

  // 10. Attendance Types
  const attendanceTypes = [
    { code: 'TH', name: 'Theory' },
    { code: 'PR', name: 'Practical' },
    { code: 'CL', name: 'Clinical' },
    { code: 'LB', name: 'Laboratory' },
    { code: 'CP', name: 'Clinical Posting' },
  ];
  for (const at of attendanceTypes) {
    await prisma.attendanceType.upsert({
      where: { code: at.code },
      update: { name: at.name },
      create: at,
    });
  }

  // 11. Leave Types
  const leaveTypes = [
    { name: 'Medical Leave', requiresDocument: true, maxDays: 15 },
    { name: 'Casual Leave', requiresDocument: false, maxDays: 5 },
    { name: 'Emergency Leave', requiresDocument: false, maxDays: 7 },
    { name: 'Family Emergency', requiresDocument: false, maxDays: 7 },
    { name: 'Personal Leave', requiresDocument: false, maxDays: 3 },
  ];
  for (const lt of leaveTypes) {
    await prisma.leaveType.upsert({
      where: { name: lt.name },
      update: { requiresDocument: lt.requiresDocument, maxDays: lt.maxDays },
      create: lt,
    });
  }

  // 12. Sample Hostel, Block & Rooms
  const hostel = await prisma.hostel.upsert({
    where: { name: 'Thamirabarani Men Hostel' },
    update: {},
    create: {
      name: 'Thamirabarani Men Hostel',
      type: 'BOYS',
      capacity: 250,
      address: 'Madurai Medical College Campus, Madurai',
    },
  });

  const blockA = await prisma.hostelBlock.upsert({
    where: { hostelId_name: { hostelId: hostel.id, name: 'Block A' } },
    update: {},
    create: { hostelId: hostel.id, name: 'Block A', floors: 3 },
  });

  for (const rm of ['101', '102', '103']) {
    await prisma.hostelRoom.upsert({
      where: {
        hostelId_blockId_roomNumber: { hostelId: hostel.id, blockId: blockA.id, roomNumber: rm },
      },
      update: {},
      create: {
        hostelId: hostel.id,
        blockId: blockA.id,
        floor: '1',
        roomNumber: rm,
        bedCapacity: 2,
        occupancy: 0,
        isAvailable: true,
      },
    });
  }

  // 13. System Settings
  await prisma.systemSetting.upsert({
    where: { key: 'institution_profile' },
    update: {},
    create: {
      key: 'institution_profile',
      category: 'general',
      value: {
        name: 'Madurai Medical College',
        code: 'MMC',
        timezone: 'Asia/Kolkata',
        minAttendancePercentage: 75,
        requireParentApprovalBeforeWarden: true,
      },
    },
  });

  console.log('Seed completed successfully.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
