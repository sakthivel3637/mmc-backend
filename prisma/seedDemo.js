const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
const bcrypt = require('bcryptjs');
const { prisma } = require('../config/database');

const DEMO_PASSWORD = process.env.DEMO_USER_PASSWORD || 'Demo@MMC2026';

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

function daysAgoDate(days) {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - days);
  return d;
}

function daysFromNowDate(days) {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

async function upsertUserWithRole({ username, email, phone, fullName, passwordHash, roleId }) {
  const normalizedEmail = email.toLowerCase().trim();
  let user = await prisma.user.findFirst({
    where: { OR: [{ email: normalizedEmail }, { username }] },
  });
  if (!user) {
    user = await prisma.user.create({
      data: {
        username,
        email: normalizedEmail,
        phone,
        fullName,
        passwordHash,
        isActive: true,
      },
    });
  }
  await prisma.userRole.upsert({
    where: { userId_roleId: { userId: user.id, roleId } },
    update: {},
    create: { userId: user.id, roleId },
  });
  return user;
}

async function main() {
  console.log('Seeding comprehensive demo data for Madurai Medical College...');
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);

  // 1. Roles
  const rolesData = [
    { code: 'ADMIN', name: 'Administrator', description: 'Full institution control' },
    { code: 'WARDEN', name: 'Hostel Warden', description: 'Hostel & final leave approval' },
    { code: 'PARENT', name: 'Parent / Guardian', description: 'Student monitoring & level-1 leave approval' },
    { code: 'STUDENT', name: 'Medical Student', description: 'Student portal access' },
  ];
  const roleMap = {};
  for (const r of rolesData) {
    roleMap[r.code] = await prisma.role.upsert({
      where: { code: r.code },
      update: { name: r.name, description: r.description, isActive: true },
      create: r,
    });
  }

  // 2. Admin & Academic Dean User
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@mmc.edu.in').toLowerCase().trim();
  const adminUser = await upsertUserWithRole({
    username: process.env.ADMIN_USERNAME || 'mmc_admin',
    email: adminEmail,
    phone: '9842100001',
    fullName: process.env.ADMIN_NAME || 'Admin',
    passwordHash: await bcrypt.hash(process.env.ADMIN_PASSWORD || 'Admin@MMC2026', 10),
    roleId: roleMap.ADMIN.id,
  });

  await upsertUserWithRole({
    username: 'dean_academics',
    email: 'dean.academics@mmc.edu.in',
    phone: '9842100002',
    fullName: 'Dr. R. Subramanian (Dean)',
    passwordHash,
    roleId: roleMap.ADMIN.id,
  });

  // 3. Academic Years
  const ay2025 = await prisma.academicYear.upsert({
    where: { name: '2025-2026' },
    update: { isActive: true },
    create: {
      name: '2025-2026',
      startDate: new Date('2025-08-01T00:00:00.000Z'),
      endDate: new Date('2026-07-31T00:00:00.000Z'),
      isCurrent: false,
    },
  });

  const ay2026 = await prisma.academicYear.upsert({
    where: { name: '2026-2027' },
    update: { isCurrent: true, isActive: true },
    create: {
      name: '2026-2027',
      startDate: new Date('2026-08-01T00:00:00.000Z'),
      endDate: new Date('2027-07-31T00:00:00.000Z'),
      isCurrent: true,
    },
  });

  await prisma.academicYear.upsert({
    where: { name: '2027-2028' },
    update: { isActive: true },
    create: {
      name: '2027-2028',
      startDate: new Date('2027-08-01T00:00:00.000Z'),
      endDate: new Date('2028-07-31T00:00:00.000Z'),
      isCurrent: false,
    },
  });

  // 4. Courses
  const mbbs = await prisma.course.upsert({
    where: { code: 'MBBS' },
    update: { isActive: true },
    create: {
      code: 'MBBS',
      name: 'Bachelor of Medicine and Bachelor of Surgery',
      durationYears: 5.5,
    },
  });

  await prisma.course.upsert({
    where: { code: 'MD-GM' },
    update: { isActive: true },
    create: {
      code: 'MD-GM',
      name: 'Doctor of Medicine - General Medicine',
      durationYears: 3.0,
    },
  });

  await prisma.course.upsert({
    where: { code: 'MS-GS' },
    update: { isActive: true },
    create: {
      code: 'MS-GS',
      name: 'Master of Surgery - General Surgery',
      durationYears: 3.0,
    },
  });

  // 5. Professional Years for MBBS (preserve existing sequence 1 if already named differently)
  const desiredProfYears = [
    { name: 'First Professional MBBS', sequence: 1 },
    { name: 'Second Professional MBBS', sequence: 2 },
    { name: 'Third Professional Part I', sequence: 3 },
    { name: 'Third Professional Part II', sequence: 4 },
    { name: 'Internship / CRRI', sequence: 5 },
  ];
  const profMap = {};
  for (const py of desiredProfYears) {
    let existing = await prisma.professionalYear.findUnique({
      where: { courseId_sequence: { courseId: mbbs.id, sequence: py.sequence } },
    });
    if (!existing) {
      existing = await prisma.professionalYear.findUnique({
        where: { courseId_name: { courseId: mbbs.id, name: py.name } },
      });
    }
    if (!existing) {
      existing = await prisma.professionalYear.create({
        data: { courseId: mbbs.id, name: py.name, sequence: py.sequence },
      });
    }
    profMap[py.sequence] = existing;
  }

  // 6. Semesters for 2026-2027
  const sem1 = await prisma.semester.upsert({
    where: {
      academicYearId_professionalYearId_name: {
        academicYearId: ay2026.id,
        professionalYearId: profMap[1].id,
        name: 'Semester I (2026)',
      },
    },
    update: {},
    create: {
      academicYearId: ay2026.id,
      professionalYearId: profMap[1].id,
      name: 'Semester I (2026)',
      startDate: new Date('2026-08-01T00:00:00.000Z'),
      endDate: new Date('2027-01-31T00:00:00.000Z'),
    },
  });

  const sem2 = await prisma.semester.upsert({
    where: {
      academicYearId_professionalYearId_name: {
        academicYearId: ay2026.id,
        professionalYearId: profMap[2].id,
        name: 'Semester III (Phase II)',
      },
    },
    update: {},
    create: {
      academicYearId: ay2026.id,
      professionalYearId: profMap[2].id,
      name: 'Semester III (Phase II)',
      startDate: new Date('2026-08-01T00:00:00.000Z'),
      endDate: new Date('2027-01-31T00:00:00.000Z'),
    },
  });

  // 7. Departments (18)
  const deptMap = {};
  for (const d of DEPARTMENTS) {
    deptMap[d.code] = await prisma.department.upsert({
      where: { code: d.code },
      update: { name: d.name, isActive: true },
      create: d,
    });
  }

  // 8. Faculty (8)
  const facultySpecs = [
    { employeeId: 'FAC-ANAT-01', fullName: 'Dr. S. Venkatesh', designation: 'Professor & HOD', dept: 'ANAT', email: 'venkatesh.anat@mmc.edu.in', phone: '9842110001' },
    { employeeId: 'FAC-PHYS-01', fullName: 'Dr. K. Meenakshi', designation: 'Professor', dept: 'PHYS', email: 'meenakshi.phys@mmc.edu.in', phone: '9842110002' },
    { employeeId: 'FAC-BIOC-01', fullName: 'Dr. R. Balasubramanian', designation: 'Associate Professor', dept: 'BIOC', email: 'bala.bioc@mmc.edu.in', phone: '9842110003' },
    { employeeId: 'FAC-PATH-01', fullName: 'Dr. P. Lakshmi', designation: 'Professor & HOD', dept: 'PATH', email: 'lakshmi.path@mmc.edu.in', phone: '9842110004' },
    { employeeId: 'FAC-PHAR-01', fullName: 'Dr. M. Senthil Kumar', designation: 'Associate Professor', dept: 'PHAR', email: 'senthil.phar@mmc.edu.in', phone: '9842110005' },
    { employeeId: 'FAC-MICR-01', fullName: 'Dr. A. Rajendran', designation: 'Assistant Professor', dept: 'MICR', email: 'rajendran.micr@mmc.edu.in', phone: '9842110006' },
    { employeeId: 'FAC-GMED-01', fullName: 'Dr. V. Krishnan', designation: 'Senior Consultant & Prof.', dept: 'GMED', email: 'krishnan.gmed@mmc.edu.in', phone: '9842110007' },
    { employeeId: 'FAC-GSUR-01', fullName: 'Dr. N. Kavitha', designation: 'Professor of Surgery', dept: 'GSUR', email: 'kavitha.gsur@mmc.edu.in', phone: '9842110008' },
  ];
  const facultyMap = {};
  for (const f of facultySpecs) {
    facultyMap[f.employeeId] = await prisma.faculty.upsert({
      where: { employeeId: f.employeeId },
      update: { fullName: f.fullName, designation: f.designation, departmentId: deptMap[f.dept].id },
      create: {
        employeeId: f.employeeId,
        fullName: f.fullName,
        designation: f.designation,
        departmentId: deptMap[f.dept].id,
        email: f.email,
        phone: f.phone,
      },
    });
  }

  // 9. Subjects (8)
  const subjectSpecs = [
    { code: 'ANAT-101', name: 'Gross Anatomy & Osteology', dept: 'ANAT', prof: 1, fac: 'FAC-ANAT-01' },
    { code: 'PHYS-101', name: 'Human Physiology', dept: 'PHYS', prof: 1, fac: 'FAC-PHYS-01' },
    { code: 'BIOC-101', name: 'Clinical Biochemistry', dept: 'BIOC', prof: 1, fac: 'FAC-BIOC-01' },
    { code: 'PATH-201', name: 'General & Systemic Pathology', dept: 'PATH', prof: 2, fac: 'FAC-PATH-01' },
    { code: 'PHAR-201', name: 'Clinical Pharmacology', dept: 'PHAR', prof: 2, fac: 'FAC-PHAR-01' },
    { code: 'MICR-201', name: 'Medical Microbiology', dept: 'MICR', prof: 2, fac: 'FAC-MICR-01' },
    { code: 'GMED-301', name: 'Internal Medicine', dept: 'GMED', prof: 3, fac: 'FAC-GMED-01' },
    { code: 'GSUR-301', name: 'General Surgery', dept: 'GSUR', prof: 3, fac: 'FAC-GSUR-01' },
  ];
  const subjectMap = {};
  for (const s of subjectSpecs) {
    const fac = facultyMap[s.fac];
    subjectMap[s.code] = await prisma.subject.upsert({
      where: { code: s.code },
      update: { facultyId: fac.id, facultyName: fac.fullName },
      create: {
        code: s.code,
        name: s.name,
        departmentId: deptMap[s.dept].id,
        courseId: mbbs.id,
        professionalYearId: profMap[s.prof].id,
        facultyId: fac.id,
        facultyName: fac.fullName,
      },
    });
  }

  // 10. Classes & Batches
  const classSpecs = [
    {
      name: 'MBBS 2026 Batch A',
      batchName: 'Batch A',
      batchCode: 'MBBS-2026-A',
      admissionYear: 2026,
      ay: ay2026,
      prof: profMap[1],
      sem: sem1,
      dept: deptMap.ANAT,
      fac: facultyMap['FAC-ANAT-01'],
    },
    {
      name: 'MBBS 2026 Batch B',
      batchName: 'Batch B',
      batchCode: 'MBBS-2026-B',
      admissionYear: 2026,
      ay: ay2026,
      prof: profMap[1],
      sem: sem1,
      dept: deptMap.PHYS,
      fac: facultyMap['FAC-PHYS-01'],
    },
    {
      name: 'MBBS 2025 Phase II',
      batchName: 'Phase II - Batch A',
      batchCode: 'MBBS-2025-II-A',
      admissionYear: 2025,
      ay: ay2026,
      prof: profMap[2],
      sem: sem2,
      dept: deptMap.PATH,
      fac: facultyMap['FAC-PATH-01'],
    },
  ];
  const classMap = {};
  const batchMap = {};
  for (const c of classSpecs) {
    const cls = await prisma.class.upsert({
      where: { academicYearId_name: { academicYearId: c.ay.id, name: c.name } },
      update: {
        batchName: c.batchName,
        coordinatorId: c.fac.id,
        coordinatorName: c.fac.fullName,
      },
      create: {
        name: c.name,
        batchName: c.batchName,
        admissionYear: c.admissionYear,
        academicYearId: c.ay.id,
        courseId: mbbs.id,
        professionalYearId: c.prof.id,
        semesterId: c.sem.id,
        departmentId: c.dept.id,
        coordinatorId: c.fac.id,
        coordinatorName: c.fac.fullName,
      },
    });
    classMap[c.name] = cls;

    const batch = await prisma.batch.upsert({
      where: { code: c.batchCode },
      update: { classId: cls.id, name: c.batchName },
      create: {
        classId: cls.id,
        name: c.batchName,
        code: c.batchCode,
      },
    });
    batchMap[c.name] = batch;
  }

  // 11. Attendance Types & Leave Types
  const attendanceTypes = [
    { code: 'TH', name: 'Theory' },
    { code: 'PR', name: 'Practical' },
    { code: 'CL', name: 'Clinical' },
    { code: 'LB', name: 'Laboratory' },
    { code: 'CP', name: 'Clinical Posting' },
  ];
  const attTypeMap = {};
  for (const at of attendanceTypes) {
    attTypeMap[at.code] = await prisma.attendanceType.upsert({
      where: { code: at.code },
      update: { name: at.name },
      create: at,
    });
  }

  const leaveTypes = [
    { name: 'Medical Leave', requiresDocument: true, maxDays: 15 },
    { name: 'Casual Leave', requiresDocument: false, maxDays: 5 },
    { name: 'Emergency Leave', requiresDocument: false, maxDays: 7 },
    { name: 'Family Emergency', requiresDocument: false, maxDays: 7 },
    { name: 'Personal Leave', requiresDocument: false, maxDays: 3 },
  ];
  const leaveTypeMap = {};
  for (const lt of leaveTypes) {
    leaveTypeMap[lt.name] = await prisma.leaveType.upsert({
      where: { name: lt.name },
      update: { requiresDocument: lt.requiresDocument, maxDays: lt.maxDays },
      create: lt,
    });
  }

  // 12. Hostels, Blocks, Rooms
  const hostelSpecs = [
    {
      name: 'Vaigai Men Hostel',
      type: 'BOYS',
      capacity: 250,
      address: 'MMC North Campus, Madurai',
      blocks: [{ name: 'Block A', floors: 3 }, { name: 'Block B', floors: 3 }],
      rooms: [
        { block: 'Block A', floor: '2', roomNumber: 'V-201', bedCapacity: 2 },
        { block: 'Block A', floor: '2', roomNumber: 'V-202', bedCapacity: 2 },
        { block: 'Block A', floor: '2', roomNumber: 'V-203', bedCapacity: 2 },
        { block: 'Block B', floor: '1', roomNumber: 'V-101', bedCapacity: 3 },
        { block: 'Block B', floor: '1', roomNumber: 'V-102', bedCapacity: 3 },
      ],
    },
    {
      name: 'Cauvery Women Hostel',
      type: 'GIRLS',
      capacity: 220,
      address: 'MMC East Campus, Madurai',
      blocks: [{ name: 'Block A', floors: 3 }, { name: 'Block B', floors: 2 }],
      rooms: [
        { block: 'Block A', floor: '1', roomNumber: 'C-101', bedCapacity: 2 },
        { block: 'Block A', floor: '1', roomNumber: 'C-102', bedCapacity: 2 },
        { block: 'Block A', floor: '2', roomNumber: 'C-201', bedCapacity: 2 },
        { block: 'Block B', floor: '1', roomNumber: 'C-301', bedCapacity: 3 },
      ],
    },
    {
      name: 'CRRI Interns Hostel',
      type: 'CRRI',
      capacity: 120,
      address: 'Government Rajaji Hospital Annex, Madurai',
      blocks: [{ name: 'Block A', floors: 2 }],
      rooms: [
        { block: 'Block A', floor: '1', roomNumber: 'I-101', bedCapacity: 1 },
        { block: 'Block A', floor: '1', roomNumber: 'I-102', bedCapacity: 1 },
        { block: 'Block A', floor: '2', roomNumber: 'I-201', bedCapacity: 2 },
      ],
    },
  ];

  const hostelMap = {};
  const roomMap = {};
  for (const h of hostelSpecs) {
    const hostel = await prisma.hostel.upsert({
      where: { name: h.name },
      update: { type: h.type, capacity: h.capacity, address: h.address },
      create: { name: h.name, type: h.type, capacity: h.capacity, address: h.address },
    });
    hostelMap[h.name] = hostel;

    const blkMap = {};
    for (const b of h.blocks) {
      blkMap[b.name] = await prisma.hostelBlock.upsert({
        where: { hostelId_name: { hostelId: hostel.id, name: b.name } },
        update: { floors: b.floors },
        create: { hostelId: hostel.id, name: b.name, floors: b.floors },
      });
    }

    for (const rm of h.rooms) {
      const blk = blkMap[rm.block];
      const room = await prisma.hostelRoom.upsert({
        where: { hostelId_blockId_roomNumber: { hostelId: hostel.id, blockId: blk.id, roomNumber: rm.roomNumber } },
        update: { bedCapacity: rm.bedCapacity },
        create: {
          hostelId: hostel.id,
          blockId: blk.id,
          floor: rm.floor,
          roomNumber: rm.roomNumber,
          bedCapacity: rm.bedCapacity,
          occupancy: 0,
          isAvailable: true,
        },
      });
      roomMap[rm.roomNumber] = room;
    }
  }

  // 13. Wardens
  const wardenSpecs = [
    {
      username: 'warden_vaigai_0132',
      email: 'warden.vaigai@mmc.edu.in',
      employeeId: 'WRD-2026-01',
      fullName: 'Mr. M. Muruganandam',
      phone: '9842120001',
      hostelName: 'Vaigai Men Hostel',
    },
    {
      username: 'warden_cauvery',
      email: 'warden.cauvery@mmc.edu.in',
      employeeId: 'WRD-2026-02',
      fullName: 'Mrs. S. Selvi',
      phone: '9842120002',
      hostelName: 'Cauvery Women Hostel',
    },
    {
      username: 'warden_crri',
      email: 'warden.crri@mmc.edu.in',
      employeeId: 'WRD-2026-03',
      fullName: 'Mr. K. Pandian',
      phone: '9842120003',
      hostelName: 'CRRI Interns Hostel',
    },
  ];
  const wardenMap = {};
  for (const w of wardenSpecs) {
    let warden = await prisma.warden.findUnique({ where: { email: w.email } });
    if (!warden) {
      const user = await upsertUserWithRole({
        username: w.username,
        email: w.email,
        phone: w.phone,
        fullName: w.fullName,
        passwordHash,
        roleId: roleMap.WARDEN.id,
      });
      warden = await prisma.warden.create({
        data: {
          userId: user.id,
          employeeId: w.employeeId,
          fullName: w.fullName,
          email: w.email,
          phone: w.phone,
        },
      });
    }
    wardenMap[w.hostelName] = warden;

    const hostel = hostelMap[w.hostelName];
    const existingAssign = await prisma.wardenHostelAssignment.findFirst({
      where: { wardenId: warden.id, hostelId: hostel.id },
    });
    if (!existingAssign) {
      await prisma.wardenHostelAssignment.create({
        data: { wardenId: warden.id, hostelId: hostel.id, isPrimary: true, isActive: true },
      });
    }
  }

  // 14. Students & Parents (12 Demo Students)
  const studentSpecs = [
    { code: 'MMC26002', reg: 'REG2026002', adm: 'ADM2026002', name: 'Ananya Krishnan', gender: 'FEMALE', blood: 'O+', className: 'MBBS 2026 Batch A', hostel: 'Cauvery Women Hostel', room: 'C-101', parentName: 'Mr. K. Krishnan', rel: 'Father', parentOcc: 'Civil Engineer' },
    { code: 'MMC26003', reg: 'REG2026003', adm: 'ADM2026003', name: 'Vikramaditya S', gender: 'MALE', blood: 'A+', className: 'MBBS 2026 Batch A', hostel: 'Vaigai Men Hostel', room: 'V-202', parentName: 'Mrs. L. Sundari', rel: 'Mother', parentOcc: 'School Principal' },
    { code: 'MMC26004', reg: 'REG2026004', adm: 'ADM2026004', name: 'Priyadharshini M', gender: 'FEMALE', blood: 'B+', className: 'MBBS 2026 Batch A', hostel: 'Cauvery Women Hostel', room: 'C-101', parentName: 'Mr. M. Muthukumar', rel: 'Father', parentOcc: 'Bank Manager' },
    { code: 'MMC26005', reg: 'REG2026005', adm: 'ADM2026005', name: 'Arjun Narayanan', gender: 'MALE', blood: 'AB+', className: 'MBBS 2026 Batch A', hostel: 'Vaigai Men Hostel', room: 'V-202', parentName: 'Dr. S. Narayanan', rel: 'Father', parentOcc: 'Physician' },
    { code: 'MMC26006', reg: 'REG2026006', adm: 'ADM2026006', name: 'Divya Bharathi R', gender: 'FEMALE', blood: 'O-', className: 'MBBS 2026 Batch A', hostel: 'Cauvery Women Hostel', room: 'C-102', parentName: 'Mr. R. Rajkumar', rel: 'Father', parentOcc: 'Businessman' },
    { code: 'MMC26007', reg: 'REG2026007', adm: 'ADM2026007', name: 'Siddharth Ramesh', gender: 'MALE', blood: 'B+', className: 'MBBS 2026 Batch B', hostel: 'Vaigai Men Hostel', room: 'V-203', parentName: 'Mrs. G. Ramesh', rel: 'Mother', parentOcc: 'Professor' },
    { code: 'MMC26008', reg: 'REG2026008', adm: 'ADM2026008', name: 'Keerthana V', gender: 'FEMALE', blood: 'A+', className: 'MBBS 2026 Batch B', hostel: 'Cauvery Women Hostel', room: 'C-102', parentName: 'Mr. V. Velmurugan', rel: 'Father', parentOcc: 'Advocate' },
    { code: 'MMC26009', reg: 'REG2026009', adm: 'ADM2026009', name: 'Pranav Subramanian', gender: 'MALE', blood: 'O+', className: 'MBBS 2026 Batch B', hostel: 'Vaigai Men Hostel', room: 'V-203', parentName: 'Mr. S. Subramanian', rel: 'Father', parentOcc: 'Chartered Accountant' },
    { code: 'MMC26010', reg: 'REG2026010', adm: 'ADM2026010', name: 'Nandhini B', gender: 'FEMALE', blood: 'B-', className: 'MBBS 2026 Batch B', hostel: 'Cauvery Women Hostel', room: 'C-201', parentName: 'Mrs. K. Bhuvaneswari', rel: 'Mother', parentOcc: 'Govt. Officer' },
    { code: 'MMC25011', reg: 'REG2025011', adm: 'ADM2025011', name: 'Harishankar T', gender: 'MALE', blood: 'A-', className: 'MBBS 2025 Phase II', hostel: 'Vaigai Men Hostel', room: 'V-101', parentName: 'Mr. T. Thirumalai', rel: 'Father', parentOcc: 'Agriculturist' },
    { code: 'MMC25012', reg: 'REG2025012', adm: 'ADM2025012', name: 'Meera Sundaram', gender: 'FEMALE', blood: 'O+', className: 'MBBS 2025 Phase II', hostel: 'Cauvery Women Hostel', room: 'C-201', parentName: 'Mrs. R. Sundaram', rel: 'Mother', parentOcc: 'Architect' },
    { code: 'MMC25013', reg: 'REG2025013', adm: 'ADM2025013', name: 'Rohan Chakravarthy', gender: 'MALE', blood: 'AB-', className: 'MBBS 2025 Phase II', hostel: 'Vaigai Men Hostel', room: 'V-101', parentName: 'Dr. C. Chakravarthy', rel: 'Father', parentOcc: 'Surgeon' },
  ];

  const createdStudents = [];
  for (let i = 0; i < studentSpecs.length; i += 1) {
    const s = studentSpecs[i];
    const slug = s.code.toLowerCase();
    const stuEmail = `${slug}@mmc.edu.in`;
    const parEmail = `parent.${slug}@mmc.edu.in`;
    const cls = classMap[s.className];
    const batch = batchMap[s.className];

    let student = await prisma.student.findUnique({ where: { studentCode: s.code } });
    if (!student) {
      const stuUser = await upsertUserWithRole({
        username: `stu_${slug}`,
        email: stuEmail,
        phone: `98422000${String(i + 10).padStart(2, '0')}`,
        fullName: s.name,
        passwordHash,
        roleId: roleMap.STUDENT.id,
      });

      student = await prisma.student.create({
        data: {
          userId: stuUser.id,
          studentCode: s.code,
          admissionNumber: s.adm,
          registerNumber: s.reg,
          fullName: s.name,
          gender: s.gender,
          dateOfBirth: new Date('2007-05-14T00:00:00.000Z'),
          bloodGroup: s.blood,
          phone: `98422000${String(i + 10).padStart(2, '0')}`,
          email: stuEmail,
          residentialAddress: `${i + 12}, KK Nagar, Madurai - 625020`,
          admissionDate: new Date('2026-08-01T00:00:00.000Z'),
          emergencyContact: `98423000${String(i + 10).padStart(2, '0')}`,
          academicYearId: ay2026.id,
          courseId: mbbs.id,
          professionalYearId: cls.professionalYearId,
          semesterId: cls.semesterId,
          departmentId: cls.departmentId,
          status: 'ACTIVE',
        },
      });
    }
    createdStudents.push({ student, spec: s, cls, batch });

    // Class Assignment
    const existingClassAssign = await prisma.studentClassAssignment.findFirst({
      where: { studentId: student.id, classId: cls.id, isCurrent: true },
    });
    if (!existingClassAssign) {
      await prisma.studentClassAssignment.create({
        data: { studentId: student.id, classId: cls.id, batchId: batch.id, isCurrent: true },
      });
    }

    // Parent & Link
    let parent = await prisma.parent.findUnique({ where: { email: parEmail } });
    if (!parent) {
      const parUser = await upsertUserWithRole({
        username: `par_${slug}`,
        email: parEmail,
        phone: `98423000${String(i + 10).padStart(2, '0')}`,
        fullName: s.parentName,
        passwordHash,
        roleId: roleMap.PARENT.id,
      });
      parent = await prisma.parent.create({
        data: {
          userId: parUser.id,
          fullName: s.parentName,
          email: parEmail,
          phone: `98423000${String(i + 10).padStart(2, '0')}`,
          emergencyContact: `98424000${String(i + 10).padStart(2, '0')}`,
          occupation: s.parentOcc,
          address: `${i + 12}, KK Nagar, Madurai - 625020`,
        },
      });
    }

    await prisma.parentStudent.upsert({
      where: { parentId_studentId: { parentId: parent.id, studentId: student.id } },
      update: { relationship: s.rel, isPrimary: true },
      create: { parentId: parent.id, studentId: student.id, relationship: s.rel, isPrimary: true },
    });

    // Hostel Allocation
    const existingAlloc = await prisma.hostelAllocation.findFirst({
      where: { studentId: student.id, status: 'ACTIVE' },
    });
    if (!existingAlloc) {
      const hostel = hostelMap[s.hostel];
      const room = roomMap[s.room];
      await prisma.hostelAllocation.create({
        data: {
          studentId: student.id,
          hostelId: hostel.id,
          roomId: room.id,
          bedNumber: `B${(i % room.bedCapacity) + 1}`,
          status: 'ACTIVE',
        },
      });
      const updatedOcc = room.occupancy + 1;
      room.occupancy = updatedOcc;
      await prisma.hostelRoom.update({
        where: { id: room.id },
        data: { occupancy: updatedOcc, isAvailable: updatedOcc < room.bedCapacity },
      });
    }
  }

  // 15. Clinical Postings (4)
  const postingSpecs = [
    {
      postingName: 'General Medicine Ward-4 Rotation',
      dept: 'GMED',
      batchName: 'MBBS 2025 Phase II',
      fac: 'FAC-GMED-01',
      location: 'GRH Medicine Ward-4',
      startDate: daysAgoDate(10),
      endDate: daysFromNowDate(20),
    },
    {
      postingName: 'General Surgery OT & Ward-2',
      dept: 'GSUR',
      batchName: 'MBBS 2025 Phase II',
      fac: 'FAC-GSUR-01',
      location: 'GRH Surgical Block OT-2',
      startDate: daysAgoDate(5),
      endDate: daysFromNowDate(25),
    },
    {
      postingName: 'Early Clinical Exposure - Anatomy Lab',
      dept: 'ANAT',
      batchName: 'MBBS 2026 Batch A',
      fac: 'FAC-ANAT-01',
      location: 'Dissection Hall & Museum',
      startDate: daysAgoDate(7),
      endDate: daysFromNowDate(14),
    },
    {
      postingName: 'Clinical Physiology Lab Posting',
      dept: 'PHYS',
      batchName: 'MBBS 2026 Batch B',
      fac: 'FAC-PHYS-01',
      location: 'Hematology & Amphibian Lab',
      startDate: daysAgoDate(3),
      endDate: daysFromNowDate(18),
    },
  ];
  for (const p of postingSpecs) {
    const existing = await prisma.clinicalPosting.findFirst({ where: { postingName: p.postingName } });
    if (!existing) {
      const fac = facultyMap[p.fac];
      const posting = await prisma.clinicalPosting.create({
        data: {
          departmentId: deptMap[p.dept].id,
          batchId: batchMap[p.batchName].id,
          supervisorId: fac.id,
          supervisorName: fac.fullName,
          postingName: p.postingName,
          location: p.location,
          startDate: p.startDate,
          endDate: p.endDate,
        },
      });
      const batchStudents = createdStudents.filter((cs) => cs.spec.className === p.batchName);
      for (const bs of batchStudents) {
        await prisma.postingStudentAssignment.upsert({
          where: { clinicalPostingId_studentId: { clinicalPostingId: posting.id, studentId: bs.student.id } },
          update: {},
          create: { clinicalPostingId: posting.id, studentId: bs.student.id, remarks: 'Assigned for Dec 2026 rotation' },
        });
      }
    }
  }

  // 16. Timetables & Entries
  const timetableConfigs = [
    {
      name: 'MBBS 2026 Batch A - Sem I Timetable',
      className: 'MBBS 2026 Batch A',
      entries: [
        { day: 'MONDAY', start: '09:00', end: '10:00', subj: 'ANAT-101', type: 'TH', room: 'Lecture Hall 1' },
        { day: 'MONDAY', start: '10:15', end: '12:15', subj: 'PHYS-101', type: 'PR', room: 'Physiology Lab' },
        { day: 'TUESDAY', start: '09:00', end: '10:00', subj: 'BIOC-101', type: 'TH', room: 'Lecture Hall 1' },
        { day: 'WEDNESDAY', start: '09:00', end: '11:00', subj: 'ANAT-101', type: 'PR', room: 'Dissection Hall' },
        { day: 'THURSDAY', start: '10:00', end: '11:00', subj: 'PHYS-101', type: 'TH', room: 'Lecture Hall 2' },
        { day: 'FRIDAY', start: '09:00', end: '11:00', subj: 'BIOC-101', type: 'LB', room: 'Biochemistry Lab' },
        { day: 'SATURDAY', start: '09:00', end: '10:30', subj: 'ANAT-101', type: 'TH', room: 'Lecture Hall 1' },
      ],
    },
    {
      name: 'MBBS 2026 Batch B - Sem I Timetable',
      className: 'MBBS 2026 Batch B',
      entries: [
        { day: 'MONDAY', start: '09:00', end: '10:00', subj: 'PHYS-101', type: 'TH', room: 'Lecture Hall 2' },
        { day: 'TUESDAY', start: '10:00', end: '12:00', subj: 'ANAT-101', type: 'PR', room: 'Dissection Hall' },
        { day: 'WEDNESDAY', start: '09:00', end: '10:00', subj: 'BIOC-101', type: 'TH', room: 'Lecture Hall 2' },
        { day: 'THURSDAY', start: '11:00', end: '13:00', subj: 'PHYS-101', type: 'PR', room: 'Physiology Lab' },
        { day: 'FRIDAY', start: '09:00', end: '10:00', subj: 'ANAT-101', type: 'TH', room: 'Lecture Hall 2' },
      ],
    },
    {
      name: 'MBBS 2025 Phase II - Sem III Timetable',
      className: 'MBBS 2025 Phase II',
      entries: [
        { day: 'MONDAY', start: '09:00', end: '10:00', subj: 'PATH-201', type: 'TH', room: 'Pathology Hall' },
        { day: 'TUESDAY', start: '09:00', end: '12:00', subj: 'GMED-301', type: 'CP', room: 'GRH Ward-4' },
        { day: 'WEDNESDAY', start: '10:00', end: '11:00', subj: 'PHAR-201', type: 'TH', room: 'Pharmacology Hall' },
        { day: 'THURSDAY', start: '09:00', end: '11:00', subj: 'MICR-201', type: 'LB', room: 'Microbiology Lab' },
        { day: 'FRIDAY', start: '09:00', end: '12:00', subj: 'GSUR-301', type: 'CP', room: 'GRH Surgical Ward' },
      ],
    },
  ];
  for (const ttCfg of timetableConfigs) {
    const cls = classMap[ttCfg.className];
    const batch = batchMap[ttCfg.className];
    let tt = await prisma.timetable.findFirst({ where: { name: ttCfg.name } });
    if (!tt) {
      tt = await prisma.timetable.create({
        data: {
          academicYearId: ay2026.id,
          semesterId: cls.semesterId,
          classId: cls.id,
          batchId: batch.id,
          name: ttCfg.name,
          effectiveFrom: new Date('2026-08-01T00:00:00.000Z'),
          isActive: true,
        },
      });
    }
    for (const e of ttCfg.entries) {
      const subj = subjectMap[e.subj];
      await prisma.timetableEntry.upsert({
        where: { timetableId_dayOfWeek_startTime: { timetableId: tt.id, dayOfWeek: e.day, startTime: e.start } },
        update: {},
        create: {
          timetableId: tt.id,
          dayOfWeek: e.day,
          startTime: e.start,
          endTime: e.end,
          subjectId: subj.id,
          facultyId: subj.facultyId,
          facultyName: subj.facultyName,
          attendanceTypeId: attTypeMap[e.type].id,
          roomLocation: e.room,
        },
      });
    }
  }

  // 17. Attendance Sessions & Records (last 10 days, including today)
  const sessionBlueprints = [
    { className: 'MBBS 2026 Batch A', subj: 'ANAT-101', type: 'TH', daysAgo: 9, name: 'Morning Lecture' },
    { className: 'MBBS 2026 Batch A', subj: 'PHYS-101', type: 'PR', daysAgo: 7, name: 'Afternoon Lab' },
    { className: 'MBBS 2026 Batch A', subj: 'BIOC-101', type: 'TH', daysAgo: 5, name: 'Morning Lecture' },
    { className: 'MBBS 2026 Batch A', subj: 'ANAT-101', type: 'PR', daysAgo: 2, name: 'Dissection Session' },
    { className: 'MBBS 2026 Batch A', subj: 'PHYS-101', type: 'TH', daysAgo: 0, name: 'Morning Lecture' },
    { className: 'MBBS 2026 Batch B', subj: 'PHYS-101', type: 'TH', daysAgo: 6, name: 'Morning Lecture' },
    { className: 'MBBS 2026 Batch B', subj: 'ANAT-101', type: 'PR', daysAgo: 3, name: 'Dissection Session' },
    { className: 'MBBS 2026 Batch B', subj: 'BIOC-101', type: 'TH', daysAgo: 0, name: 'Morning Lecture' },
    { className: 'MBBS 2025 Phase II', subj: 'PATH-201', type: 'TH', daysAgo: 4, name: 'Morning Lecture' },
    { className: 'MBBS 2025 Phase II', subj: 'GMED-301', type: 'CP', daysAgo: 1, name: 'Ward Rounds' },
    { className: 'MBBS 2025 Phase II', subj: 'PHAR-201', type: 'TH', daysAgo: 0, name: 'Morning Lecture' },
  ];

  // Low-attendance demo students for defaulter list
  const lowAttendanceCodes = new Set(['MMC26003', 'MMC25011']);

  for (let idx = 0; idx < sessionBlueprints.length; idx += 1) {
    const sb = sessionBlueprints[idx];
    const cls = classMap[sb.className];
    const batch = batchMap[sb.className];
    const subj = subjectMap[sb.subj];
    const sessionDate = daysAgoDate(sb.daysAgo);

    const session = await prisma.attendanceSession.upsert({
      where: {
        classId_subjectId_sessionDate_sessionName: {
          classId: cls.id,
          subjectId: subj.id,
          sessionDate,
          sessionName: sb.name,
        },
      },
      update: {},
      create: {
        academicYearId: ay2026.id,
        courseId: mbbs.id,
        professionalYearId: cls.professionalYearId,
        semesterId: cls.semesterId,
        departmentId: subj.departmentId,
        classId: cls.id,
        batchId: batch.id,
        subjectId: subj.id,
        attendanceTypeId: attTypeMap[sb.type].id,
        sessionDate,
        sessionName: sb.name,
        markedByUserId: adminUser.id,
      },
    });

    const classStudents = createdStudents.filter((cs) => cs.spec.className === sb.className);
    for (let sIdx = 0; sIdx < classStudents.length; sIdx += 1) {
      const st = classStudents[sIdx].student;
      let status = 'PRESENT';
      if (lowAttendanceCodes.has(st.studentCode) && idx % 2 === 0) {
        status = 'ABSENT';
      } else if ((idx + sIdx) % 7 === 0) {
        status = 'LATE';
      } else if ((idx + sIdx) % 11 === 0) {
        status = 'EXCUSED';
      }
      await prisma.attendanceRecord.upsert({
        where: { sessionId_studentId: { sessionId: session.id, studentId: st.id } },
        update: {},
        create: {
          sessionId: session.id,
          studentId: st.id,
          status,
          remarks: status === 'ABSENT' ? 'Uninformed absence' : null,
        },
      });
    }
  }

  // 18. Leave Applications & Approval History (8)
  const leaveSpecs = [
    { ref: 'LV-2026-1001', stuIdx: 0, type: 'Casual Leave', start: 2, end: 3, days: 2, reason: 'Attending sister engagement ceremony in Chennai', dest: 'Chennai', status: 'PENDING_PARENT_APPROVAL' },
    { ref: 'LV-2026-1002', stuIdx: 1, type: 'Medical Leave', start: 1, end: 4, days: 4, reason: 'Viral fever and advised bed rest by RMO', dest: 'Madurai Home', status: 'PENDING_PARENT_APPROVAL' },
    { ref: 'LV-2026-1003', stuIdx: 2, type: 'Family Emergency', start: 1, end: 2, days: 2, reason: 'Grandfather hospitalized in Coimbatore', dest: 'Coimbatore', status: 'PENDING_WARDEN_APPROVAL' },
    { ref: 'LV-2026-1004', stuIdx: 3, type: 'Personal Leave', start: 3, end: 4, days: 2, reason: 'Passport renewal appointment at Madurai PSK', dest: 'Madurai', status: 'PENDING_WARDEN_APPROVAL' },
    { ref: 'LV-2026-1005', stuIdx: 4, type: 'Medical Leave', start: -5, end: -3, days: 3, reason: 'Dental extraction recovery', dest: 'Trichy', status: 'LEAVE_GRANTED' },
    { ref: 'LV-2026-1006', stuIdx: 5, type: 'Casual Leave', start: -4, end: -2, days: 3, reason: 'Family temple festival', dest: 'Thanjavur', status: 'LEAVE_GRANTED' },
    { ref: 'LV-2026-1007', stuIdx: 6, type: 'Personal Leave', start: 2, end: 5, days: 4, reason: 'Outstation trip with friends', dest: 'Kodaikanal', status: 'PARENT_REJECTED' },
    { ref: 'LV-2026-1008', stuIdx: 9, type: 'Casual Leave', start: 1, end: 3, days: 3, reason: 'Personal work during clinical posting', dest: 'Salem', status: 'WARDEN_REJECTED' },
  ];

  for (const lv of leaveSpecs) {
    const existing = await prisma.leaveApplication.findUnique({ where: { referenceNumber: lv.ref } });
    if (!existing) {
      const cs = createdStudents[lv.stuIdx];
      const st = cs.student;
      const warden = wardenMap[cs.spec.hostel];
      const parentLink = await prisma.parentStudent.findFirst({
        where: { studentId: st.id },
        include: { parent: true },
      });

      const app = await prisma.leaveApplication.create({
        data: {
          referenceNumber: lv.ref,
          studentId: st.id,
          leaveTypeId: leaveTypeMap[lv.type].id,
          startDate: lv.start >= 0 ? daysFromNowDate(lv.start) : daysAgoDate(Math.abs(lv.start)),
          endDate: lv.end >= 0 ? daysFromNowDate(lv.end) : daysAgoDate(Math.abs(lv.end)),
          numberOfDays: lv.days,
          reason: lv.reason,
          contactDuringLeave: st.phone,
          destination: lv.dest,
          status: lv.status,
          parentActionAt: ['PENDING_WARDEN_APPROVAL', 'LEAVE_GRANTED', 'PARENT_REJECTED', 'WARDEN_REJECTED'].includes(lv.status) ? new Date() : null,
          wardenActionAt: ['LEAVE_GRANTED', 'WARDEN_REJECTED'].includes(lv.status) ? new Date() : null,
          grantedAt: lv.status === 'LEAVE_GRANTED' ? new Date() : null,
        },
      });

      await prisma.leaveApprovalHistory.create({
        data: {
          leaveApplicationId: app.id,
          stage: 'SUBMITTED',
          action: 'SUBMITTED',
          actorUserId: st.userId,
          actorRole: 'STUDENT',
          comments: 'Submitted via Student Portal',
        },
      });

      if (['PENDING_WARDEN_APPROVAL', 'LEAVE_GRANTED', 'WARDEN_REJECTED'].includes(lv.status) && parentLink) {
        await prisma.leaveApprovalHistory.create({
          data: {
            leaveApplicationId: app.id,
            stage: 'PARENT_REVIEW',
            action: 'PARENT_APPROVED',
            actorUserId: parentLink.parent.userId,
            actorRole: 'PARENT',
            comments: 'Approved by parent/guardian',
          },
        });
      } else if (lv.status === 'PARENT_REJECTED' && parentLink) {
        await prisma.leaveApprovalHistory.create({
          data: {
            leaveApplicationId: app.id,
            stage: 'PARENT_REVIEW',
            action: 'PARENT_REJECTED',
            actorUserId: parentLink.parent.userId,
            actorRole: 'PARENT',
            comments: 'Classes are ongoing; cannot approve trip',
          },
        });
      }

      if (lv.status === 'LEAVE_GRANTED' && warden) {
        await prisma.leaveApprovalHistory.create({
          data: {
            leaveApplicationId: app.id,
            stage: 'WARDEN_REVIEW',
            action: 'LEAVE_GRANTED',
            actorUserId: warden.userId,
            actorRole: 'WARDEN',
            comments: 'Hostel gate pass issued',
          },
        });
      } else if (lv.status === 'WARDEN_REJECTED' && warden) {
        await prisma.leaveApprovalHistory.create({
          data: {
            leaveApplicationId: app.id,
            stage: 'WARDEN_REVIEW',
            action: 'WARDEN_REJECTED',
            actorUserId: warden.userId,
            actorRole: 'WARDEN',
            comments: 'Clinical posting attendance is below threshold',
          },
        });
      }
    }
  }

  // 19. Hostel Movement Records (6)
  const existingMovements = await prisma.hostelMovementRecord.count();
  if (existingMovements < 5) {
    const movSpecs = [
      { stuIdx: 0, type: 'CHECK_OUT', remarks: 'Local outing to library' },
      { stuIdx: 0, type: 'CHECK_IN', remarks: 'Returned before curfew' },
      { stuIdx: 4, type: 'CHECK_OUT', remarks: 'Approved Medical Leave' },
      { stuIdx: 5, type: 'CHECK_OUT', remarks: 'Approved Casual Leave' },
      { stuIdx: 2, type: 'LATE_RETURN', remarks: 'Returned 20 mins after 8:30 PM curfew' },
    ];
    for (const m of movSpecs) {
      const cs = createdStudents[m.stuIdx];
      const warden = wardenMap[cs.spec.hostel];
      await prisma.hostelMovementRecord.create({
        data: {
          studentId: cs.student.id,
          wardenId: warden.id,
          movementType: m.type,
          remarks: m.remarks,
        },
      });
    }
  }

  // 20. Notification Templates (5)
  const templates = [
    { code: 'LEAVE_SUBMITTED', channel: 'IN_APP', subject: 'New Leave Request Submitted', body: 'Student {{studentName}} submitted leave {{referenceNumber}} for {{days}} day(s).' },
    { code: 'LEAVE_PARENT_APPROVED', channel: 'EMAIL', subject: 'Leave Approved by Parent', body: 'Parent approved leave {{referenceNumber}}. Forwarded to Hostel Warden.' },
    { code: 'LEAVE_WARDEN_APPROVED', channel: 'EMAIL', subject: 'Hostel Leave Granted', body: 'Warden approved leave {{referenceNumber}}. Gate pass is active.' },
    { code: 'LOW_ATTENDANCE_ALERT', channel: 'EMAIL', subject: 'Attendance Below 75% Warning', body: 'Attendance for {{studentName}} has dropped below the NMC 75% minimum.' },
    { code: 'HOSTEL_CURFEW_ALERT', channel: 'IN_APP', subject: 'Hostel Late Return Alert', body: 'Student {{studentName}} recorded a late return at {{time}}.' },
  ];
  for (const t of templates) {
    await prisma.notificationTemplate.upsert({
      where: { code: t.code },
      update: { subject: t.subject, body: t.body },
      create: t,
    });
  }

  // 21. Announcements (4)
  const announcementSpecs = [
    { title: 'MBBS Phase I Internal Assessment Schedule', message: 'First Internal Assessment for Anatomy, Physiology & Biochemistry begins on 22 Dec 2026.', role: 'STUDENT' },
    { title: 'Clinical Posting Roster - December 2026', message: 'Phase II & III students must report to GRH respective wards by 8:30 AM sharp.', role: 'STUDENT' },
    { title: 'Hostel Biometric Curfew Reminder', message: 'All hostel residents must check in before 8:30 PM. Late returns require warden approval.', role: 'WARDEN' },
    { title: 'Parent-Faculty Review Meeting', message: 'Online attendance & academic progress review scheduled for 19 Dec 2026 at 10:00 AM.', role: 'PARENT' },
  ];
  for (const a of announcementSpecs) {
    const existing = await prisma.announcement.findFirst({ where: { title: a.title } });
    if (!existing) {
      await prisma.announcement.create({
        data: {
          title: a.title,
          message: a.message,
          targetRoleId: roleMap[a.role].id,
          createdByUserId: adminUser.id,
          publishedAt: new Date(),
          isActive: true,
        },
      });
    }
  }

  // 22. Admin Notifications (if sparse)
  const adminNotifCount = await prisma.notification.count({ where: { userId: adminUser.id } });
  if (adminNotifCount < 4) {
    const adminNotifs = [
      { title: '2 Leave Requests Pending Warden Action', message: 'Priyadharshini M and Arjun Narayanan have parent-approved leaves awaiting warden review.', type: 'LEAVE_PENDING' },
      { title: 'Low Attendance Alert (2 Students)', message: 'Vikramaditya S and Harishankar T are currently below 75% attendance.', type: 'ATTENDANCE_ALERT' },
      { title: 'Clinical Posting Active', message: '4 clinical postings are active across GRH Medicine, Surgery, Anatomy, and Physiology.', type: 'CLINICAL_POSTING' },
    ];
    for (const n of adminNotifs) {
      await prisma.notification.create({
        data: {
          userId: adminUser.id,
          title: n.title,
          message: n.message,
          type: n.type,
          isRead: false,
        },
      });
    }
  }

  // 23. System Settings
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

  console.log('Demo seed completed successfully!');
  console.log(`Default demo user password: ${DEMO_PASSWORD}`);
}

main()
  .catch((err) => {
    console.error('Demo seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
