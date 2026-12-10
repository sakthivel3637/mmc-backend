const xlsx = require('xlsx');
const { prisma } = require('../../config/database');
const { sendSuccess, getPagination } = require('../../utils/apiResponse');
const { BadRequestError, NotFoundError, ConflictError } = require('../../utils/errors');
const { hashPassword } = require('../../utils/password');
const { recordAudit } = require('../../services/audit.service');

const formatGender = (g) => {
  if (!g) return 'Male';
  const lower = String(g).toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
};

const formatStudent = (s) => {
  if (!s) return null;
  const activeClass = (s.classAssignments || []).find((a) => a.isCurrent) || s.classAssignments?.[0] || null;
  const activeHostel = (s.hostelAllocations || []).find((h) => h.status === 'ACTIVE') || s.hostelAllocations?.[0] || null;
  return {
    ...s,
    studentId: s.studentCode,
    gender: formatGender(s.gender),
    dob: s.dateOfBirth,
    address: s.residentialAddress,
    classId: activeClass?.classId || null,
    batchName: activeClass?.class?.batchName || activeClass?.class?.name || null,
    hostelId: activeHostel?.hostelId || null,
    roomId: activeHostel?.roomId || null,
    status: s.status === 'ACTIVE' ? 'Active' : s.status,
  };
};

const resolveRole = async (tx, code) => {
  const role = await tx.role.findUnique({ where: { code } });
  if (!role) throw new BadRequestError(`Role ${code} is not seeded in database`);
  return role;
};

const makeUsername = (email) =>
  `${String(email).split('@')[0].replace(/[^a-zA-Z0-9_]/g, '_')}_${Date.now().toString().slice(-4)}`;

const resolveStudentDefaults = async (body) => {
  let semesterId = body.semesterId;
  if (!semesterId) {
    const sem = await prisma.semester.findFirst({ where: { deletedAt: null }, orderBy: { createdAt: 'asc' } });
    semesterId = sem?.id;
  }
  if (!semesterId) throw new BadRequestError('Please create a Semester in Masters before adding students.');
  return {
    semesterId,
    gender: String(body.gender || 'MALE').toUpperCase(),
    dateOfBirth: body.dob ? new Date(body.dob) : null,
    admissionDate: body.admissionDate ? new Date(body.admissionDate) : new Date(),
    emergencyContact: String(body.emergencyContact || body.phone || '0000000000'),
  };
};

// ======================== STUDENTS ========================
const listStudents = async (req, res, next) => {
  try {
    const { page, limit, skip } = getPagination(req.query);
    const { search = '', courseId, professionalYearId, departmentId, classId, status } = req.query;

    const where = { deletedAt: null };
    if (courseId) where.courseId = courseId;
    if (professionalYearId) where.professionalYearId = professionalYearId;
    if (departmentId) where.departmentId = departmentId;
    if (status) where.status = String(status).toUpperCase();
    if (classId) {
      where.classAssignments = { some: { classId, isCurrent: true } };
    }
    if (search) {
      where.OR = [
        { fullName: { contains: search, mode: 'insensitive' } },
        { studentCode: { contains: search, mode: 'insensitive' } },
        { registerNumber: { contains: search, mode: 'insensitive' } },
        { admissionNumber: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [items, total] = await Promise.all([
      prisma.student.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          classAssignments: { where: { isCurrent: true }, include: { class: true } },
          hostelAllocations: { where: { status: 'ACTIVE' } },
        },
      }),
      prisma.student.count({ where }),
    ]);

    return sendSuccess(res, {
      data: items.map(formatStudent),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
    });
  } catch (err) {
    return next(err);
  }
};

const getStudentProfile = async (req, res, next) => {
  try {
    const student = await prisma.student.findFirst({
      where: { id: req.params.id, deletedAt: null },
      include: {
        classAssignments: { where: { isCurrent: true }, include: { class: true } },
        hostelAllocations: { where: { status: 'ACTIVE' }, include: { hostel: true, room: true } },
        parentLinks: { include: { parent: true } },
        documents: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' } },
        attendanceRecords: {
          include: { session: { include: { subject: true } } },
          orderBy: { createdAt: 'desc' },
          take: 200,
        },
        leaveApplications: {
          include: { leaveType: true },
          orderBy: { createdAt: 'desc' },
          take: 50,
        },
      },
    });
    if (!student) throw new NotFoundError('Student not found');

    const activeClass = student.classAssignments[0] || null;
    const activeHostel = student.hostelAllocations[0] || null;

    return sendSuccess(res, {
      data: {
        student: formatStudent(student),
        parents: student.parentLinks.map((pl) => ({ ...pl.parent, relation: pl.relationship })),
        attendance: student.attendanceRecords.map((r) => ({
          id: r.id,
          date: r.session?.sessionDate ? r.session.sessionDate.toISOString().slice(0, 10) : '',
          sessionName: r.session?.sessionName || '',
          subjectName: r.session?.subject?.name || '',
          status: r.status,
        })),
        leaves: student.leaveApplications.map((l) => ({
          ...l,
          leaveCategory: l.leaveType?.name || 'Leave',
        })),
        documents: student.documents,
        hostel: activeHostel?.hostel || null,
        room: activeHostel?.room || null,
        classInfo: activeClass?.class || null,
      },
    });
  } catch (err) {
    return next(err);
  }
};

const createStudent = async (req, res, next) => {
  try {
    const {
      email,
      password,
      fullName,
      phone,
      studentId,
      admissionNumber,
      registerNumber,
      bloodGroup,
      address,
      academicYearId,
      courseId,
      professionalYearId,
      departmentId,
      classId,
      hostelId,
      roomId,
      parentId,
    } = req.body;

    const normalizedEmail = String(email).toLowerCase().trim();
    const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) throw new ConflictError('Email is already registered');

    const defaults = await resolveStudentDefaults(req.body);
    const passwordHash = await hashPassword(password || 'Mmc@1234');

    const created = await prisma.$transaction(async (tx) => {
      const role = await resolveRole(tx, 'STUDENT');
      const user = await tx.user.create({
        data: {
          username: makeUsername(normalizedEmail),
          fullName: String(fullName).trim(),
          email: normalizedEmail,
          phone: String(phone).trim(),
          passwordHash,
          isActive: true,
        },
      });
      await tx.userRole.create({ data: { userId: user.id, roleId: role.id } });

      const student = await tx.student.create({
        data: {
          userId: user.id,
          studentCode: String(studentId || `MMC${Date.now()}`).trim(),
          admissionNumber: String(admissionNumber || `ADM${Date.now()}`).trim(),
          registerNumber: String(registerNumber || `REG${Date.now()}`).trim(),
          fullName: String(fullName).trim(),
          gender: defaults.gender,
          dateOfBirth: defaults.dateOfBirth,
          bloodGroup: bloodGroup || null,
          phone: String(phone).trim(),
          email: normalizedEmail,
          residentialAddress: address || null,
          admissionDate: defaults.admissionDate,
          emergencyContact: defaults.emergencyContact,
          academicYearId,
          courseId,
          professionalYearId,
          semesterId: defaults.semesterId,
          departmentId,
          status: 'ACTIVE',
        },
      });

      if (classId) {
        await tx.studentClassAssignment.create({
          data: { studentId: student.id, classId, isCurrent: true },
        });
      }

      if (hostelId) {
        let targetRoomId = roomId || null;
        if (!targetRoomId) {
          const availableRoom = await tx.hostelRoom.findFirst({
            where: { hostelId, deletedAt: null, isAvailable: true },
            orderBy: { roomNumber: 'asc' },
          });
          targetRoomId = availableRoom?.id || null;
        }
        if (!targetRoomId) {
          throw new BadRequestError('No available rooms found for the selected Hostel. Please add a Room in Masters -> Rooms.');
        }
        await tx.hostelAllocation.create({
          data: { studentId: student.id, hostelId, roomId: targetRoomId, status: 'ACTIVE' },
        });
        const rm = await tx.hostelRoom.findUnique({ where: { id: targetRoomId } });
        if (rm) {
          const nextOcc = (rm.occupancy || 0) + 1;
          await tx.hostelRoom.update({
            where: { id: rm.id },
            data: { occupancy: nextOcc, isAvailable: nextOcc < rm.bedCapacity },
          });
        }
      }

      if (parentId) {
        await tx.parentStudent.create({
          data: { parentId, studentId: student.id, relationship: 'Parent', isPrimary: true },
        });
      }

      return tx.student.findUnique({
        where: { id: student.id },
        include: {
          classAssignments: { where: { isCurrent: true }, include: { class: true } },
          hostelAllocations: { where: { status: 'ACTIVE' } },
        },
      });
    });

    await recordAudit({
      userId: req.user.id,
      action: 'CREATE_STUDENT',
      entity: 'students',
      entityId: created.id,
      ipAddress: req.ip,
    });

    return sendSuccess(res, { statusCode: 201, message: 'Student created', data: formatStudent(created) });
  } catch (err) {
    return next(err);
  }
};

const updateStudent = async (req, res, next) => {
  try {
    const existing = await prisma.student.findFirst({ where: { id: req.params.id, deletedAt: null } });
    if (!existing) throw new NotFoundError('Student not found');

    const {
      studentId,
      admissionNumber,
      registerNumber,
      fullName,
      gender,
      dob,
      bloodGroup,
      phone,
      email,
      address,
      emergencyContact,
      academicYearId,
      courseId,
      professionalYearId,
      semesterId,
      departmentId,
      classId,
      hostelId,
      roomId,
    } = req.body;

    const updated = await prisma.$transaction(async (tx) => {
      const stu = await tx.student.update({
        where: { id: existing.id },
        data: {
          ...(studentId !== undefined ? { studentCode: String(studentId).trim() } : {}),
          ...(admissionNumber !== undefined ? { admissionNumber: String(admissionNumber).trim() } : {}),
          ...(registerNumber !== undefined ? { registerNumber: String(registerNumber).trim() } : {}),
          ...(fullName !== undefined ? { fullName: String(fullName).trim() } : {}),
          ...(gender !== undefined ? { gender: String(gender).toUpperCase() } : {}),
          ...(dob !== undefined ? { dateOfBirth: dob ? new Date(dob) : null } : {}),
          ...(bloodGroup !== undefined ? { bloodGroup: bloodGroup || null } : {}),
          ...(phone !== undefined ? { phone: String(phone).trim() } : {}),
          ...(email !== undefined ? { email: String(email).toLowerCase().trim() } : {}),
          ...(address !== undefined ? { residentialAddress: address || null } : {}),
          ...(emergencyContact !== undefined ? { emergencyContact: String(emergencyContact).trim() } : {}),
          ...(academicYearId ? { academicYearId } : {}),
          ...(courseId ? { courseId } : {}),
          ...(professionalYearId ? { professionalYearId } : {}),
          ...(semesterId ? { semesterId } : {}),
          ...(departmentId ? { departmentId } : {}),
        },
      });

      if (fullName !== undefined || phone !== undefined) {
        await tx.user.update({
          where: { id: existing.userId },
          data: {
            ...(fullName !== undefined ? { fullName: String(fullName).trim() } : {}),
            ...(phone !== undefined ? { phone: String(phone).trim() } : {}),
          },
        });
      }

      if (classId) {
        await tx.studentClassAssignment.updateMany({
          where: { studentId: existing.id, isCurrent: true },
          data: { isCurrent: false },
        });
        await tx.studentClassAssignment.upsert({
          where: { studentId_classId_isCurrent: { studentId: existing.id, classId, isCurrent: true } },
          update: { isCurrent: true },
          create: { studentId: existing.id, classId, isCurrent: true },
        });
      }

      if (hostelId) {
        const currentAlloc = await tx.hostelAllocation.findFirst({
          where: { studentId: existing.id, status: 'ACTIVE' },
        });
        let targetRoomId = roomId || null;
        if (!targetRoomId) {
          if (currentAlloc && currentAlloc.hostelId === hostelId) {
            targetRoomId = currentAlloc.roomId;
          } else {
            const room = await tx.hostelRoom.findFirst({
              where: { hostelId, deletedAt: null, isAvailable: true },
              orderBy: { roomNumber: 'asc' },
            });
            targetRoomId = room?.id || null;
          }
        }
        if (!targetRoomId) {
          throw new BadRequestError('No available rooms found for the selected Hostel. Please add a Room in Masters -> Rooms.');
        }
        if (!currentAlloc || currentAlloc.hostelId !== hostelId || currentAlloc.roomId !== targetRoomId) {
          if (currentAlloc) {
            await tx.hostelAllocation.update({
              where: { id: currentAlloc.id },
              data: { status: 'TRANSFERRED', vacatedAt: new Date() },
            });
            const oldRm = await tx.hostelRoom.findUnique({ where: { id: currentAlloc.roomId } });
            if (oldRm) {
              const prevOcc = Math.max(0, (oldRm.occupancy || 0) - 1);
              await tx.hostelRoom.update({
                where: { id: oldRm.id },
                data: { occupancy: prevOcc, isAvailable: prevOcc < oldRm.bedCapacity },
              });
            }
          }
          await tx.hostelAllocation.create({
            data: { studentId: existing.id, hostelId, roomId: targetRoomId, status: 'ACTIVE' },
          });
          const newRm = await tx.hostelRoom.findUnique({ where: { id: targetRoomId } });
          if (newRm) {
            const nextOcc = (newRm.occupancy || 0) + 1;
            await tx.hostelRoom.update({
              where: { id: newRm.id },
              data: { occupancy: nextOcc, isAvailable: nextOcc < newRm.bedCapacity },
            });
          }
        }
      }

      return tx.student.findUnique({
        where: { id: stu.id },
        include: {
          classAssignments: { where: { isCurrent: true }, include: { class: true } },
          hostelAllocations: { where: { status: 'ACTIVE' } },
        },
      });
    });

    await recordAudit({
      userId: req.user.id,
      action: 'UPDATE_STUDENT',
      entity: 'students',
      entityId: updated.id,
      ipAddress: req.ip,
    });

    return sendSuccess(res, { message: 'Student updated', data: formatStudent(updated) });
  } catch (err) {
    return next(err);
  }
};

const deleteStudent = async (req, res, next) => {
  try {
    const existing = await prisma.student.findFirst({ where: { id: req.params.id, deletedAt: null } });
    if (!existing) throw new NotFoundError('Student not found');

    await prisma.$transaction(async (tx) => {
      await tx.student.update({
        where: { id: existing.id },
        data: { deletedAt: new Date(), status: 'INACTIVE' },
      });
      await tx.user.update({ where: { id: existing.userId }, data: { isActive: false } });
    });

    return sendSuccess(res, { message: 'Student deactivated' });
  } catch (err) {
    return next(err);
  }
};

const bulkImportStudents = async (req, res, next) => {
  try {
    if (!req.file) throw new BadRequestError('CSV or Excel file is required');
    const workbook = xlsx.readFile(req.file.path);
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = xlsx.utils.sheet_to_json(sheet);

    const [ay, crs, py, sem, dept] = await Promise.all([
      prisma.academicYear.findFirst({ where: { deletedAt: null }, orderBy: { isCurrent: 'desc' } }),
      prisma.course.findFirst({ where: { deletedAt: null } }),
      prisma.professionalYear.findFirst({ where: { deletedAt: null } }),
      prisma.semester.findFirst({ where: { deletedAt: null } }),
      prisma.department.findFirst({ where: { deletedAt: null } }),
    ]);

    const imported = [];
    const errors = [];
    const defaultHash = await hashPassword('Mmc@1234');
    const studentRole = await prisma.role.findUnique({ where: { code: 'STUDENT' } });

    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      const email = String(row.email || row.Email || '').toLowerCase().trim();
      const fullName = row.fullName || row['Full Name'] || row.name;
      if (!email || !fullName) {
        errors.push({ row: i + 2, message: 'Missing email or fullName' });
        continue;
      }
      const exists = await prisma.user.findUnique({ where: { email } });
      if (exists) {
        errors.push({ row: i + 2, message: `Duplicate email: ${email}` });
        continue;
      }
      const stu = await prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            username: makeUsername(email),
            fullName: String(fullName).trim(),
            email,
            phone: String(row.phone || row.Phone || '0000000000'),
            passwordHash: defaultHash,
            isActive: true,
          },
        });
        if (studentRole) {
          await tx.userRole.create({ data: { userId: user.id, roleId: studentRole.id } });
        }
        return tx.student.create({
          data: {
            userId: user.id,
            studentCode: row.studentId || `MMC${Date.now()}${i}`,
            admissionNumber: row.admissionNumber || `ADM${Date.now()}${i}`,
            registerNumber: row.registerNumber || `REG${Date.now()}${i}`,
            fullName: String(fullName).trim(),
            email,
            phone: String(row.phone || row.Phone || '0000000000'),
            gender: String(row.gender || 'OTHER').toUpperCase(),
            admissionDate: new Date(),
            emergencyContact: String(row.phone || row.Phone || '0000000000'),
            academicYearId: ay.id,
            courseId: crs.id,
            professionalYearId: py.id,
            semesterId: sem.id,
            departmentId: dept.id,
            status: 'ACTIVE',
          },
        });
      });
      imported.push(stu);
    }

    return sendSuccess(res, {
      message: `Imported ${imported.length} students (${errors.length} skipped)`,
      data: { importedCount: imported.length, errors },
    });
  } catch (err) {
    return next(err);
  }
};

const uploadStudentDocument = async (req, res, next) => {
  try {
    if (!req.file) throw new BadRequestError('Document file is required');
    const student = await prisma.student.findFirst({ where: { id: req.params.id, deletedAt: null } });
    if (!student) throw new NotFoundError('Student not found');

    const doc = await prisma.studentDocument.create({
      data: {
        studentId: student.id,
        title: req.body.title || req.file.originalname,
        category: req.body.category || 'General',
        fileUrl: `/uploads/documents/${req.file.filename}`,
      },
    });

    return sendSuccess(res, { statusCode: 201, message: 'Document uploaded', data: doc });
  } catch (err) {
    return next(err);
  }
};

const promoteStudents = async (req, res, next) => {
  try {
    const { studentIds = [], targetAcademicYearId, targetProfessionalYearId, targetSemesterId } = req.body;
    if (!Array.isArray(studentIds) || studentIds.length === 0) {
      throw new BadRequestError('Select at least one student to promote');
    }

    await prisma.student.updateMany({
      where: { id: { in: studentIds } },
      data: {
        ...(targetAcademicYearId ? { academicYearId: targetAcademicYearId } : {}),
        ...(targetProfessionalYearId ? { professionalYearId: targetProfessionalYearId } : {}),
        ...(targetSemesterId ? { semesterId: targetSemesterId } : {}),
      },
    });

    await recordAudit({
      userId: req.user.id,
      action: 'PROMOTE_STUDENTS',
      entity: 'students',
      details: { count: studentIds.length, targetAcademicYearId, targetProfessionalYearId },
      ipAddress: req.ip,
    });

    return sendSuccess(res, { message: `Promoted ${studentIds.length} students` });
  } catch (err) {
    return next(err);
  }
};

// ======================== PARENTS ========================
const listParents = async (req, res, next) => {
  try {
    const { page, limit, skip } = getPagination(req.query);
    const { search = '' } = req.query;
    const where = { deletedAt: null };
    if (search) {
      where.OR = [
        { fullName: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [items, total] = await Promise.all([
      prisma.parent.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: { studentLinks: true },
      }),
      prisma.parent.count({ where }),
    ]);

    const enriched = items.map((p) => ({
      ...p,
      relation: p.studentLinks[0]?.relationship || 'Parent',
      linkedStudentIds: p.studentLinks.map((l) => l.studentId),
    }));

    return sendSuccess(res, {
      data: enriched,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
    });
  } catch (err) {
    return next(err);
  }
};

const createParent = async (req, res, next) => {
  try {
    const { email, password, fullName, phone, emergencyContact, relation = 'Parent', studentIds = [] } = req.body;
    const normalizedEmail = String(email).toLowerCase().trim();
    if (await prisma.user.findUnique({ where: { email: normalizedEmail } })) {
      throw new ConflictError('Email is already registered');
    }

    const passwordHash = await hashPassword(password || 'Mmc@1234');
    const created = await prisma.$transaction(async (tx) => {
      const role = await resolveRole(tx, 'PARENT');
      const user = await tx.user.create({
        data: {
          username: makeUsername(normalizedEmail),
          fullName: String(fullName).trim(),
          email: normalizedEmail,
          phone: String(phone).trim(),
          passwordHash,
          isActive: true,
        },
      });
      await tx.userRole.create({ data: { userId: user.id, roleId: role.id } });

      const parent = await tx.parent.create({
        data: {
          userId: user.id,
          fullName: String(fullName).trim(),
          email: normalizedEmail,
          phone: String(phone).trim(),
          emergencyContact: emergencyContact || null,
        },
      });

      for (let i = 0; i < studentIds.length; i += 1) {
        await tx.parentStudent.create({
          data: {
            parentId: parent.id,
            studentId: studentIds[i],
            relationship: relation || 'Parent',
            isPrimary: i === 0,
          },
        });
      }

      return parent;
    });

    return sendSuccess(res, { statusCode: 201, message: 'Parent account created', data: created });
  } catch (err) {
    return next(err);
  }
};

const updateParent = async (req, res, next) => {
  try {
    const existing = await prisma.parent.findFirst({ where: { id: req.params.id, deletedAt: null } });
    if (!existing) throw new NotFoundError('Parent not found');

    const { fullName, phone, emergencyContact, relation = 'Parent', studentIds } = req.body;
    const updated = await prisma.$transaction(async (tx) => {
      const parent = await tx.parent.update({
        where: { id: existing.id },
        data: {
          ...(fullName !== undefined ? { fullName: String(fullName).trim() } : {}),
          ...(phone !== undefined ? { phone: String(phone).trim() } : {}),
          ...(emergencyContact !== undefined ? { emergencyContact: emergencyContact || null } : {}),
        },
      });

      if (fullName !== undefined || phone !== undefined) {
        await tx.user.update({
          where: { id: existing.userId },
          data: {
            ...(fullName !== undefined ? { fullName: String(fullName).trim() } : {}),
            ...(phone !== undefined ? { phone: String(phone).trim() } : {}),
          },
        });
      }

      if (Array.isArray(studentIds)) {
        await tx.parentStudent.deleteMany({ where: { parentId: parent.id } });
        for (let i = 0; i < studentIds.length; i += 1) {
          await tx.parentStudent.create({
            data: { parentId: parent.id, studentId: studentIds[i], relationship: relation || 'Parent', isPrimary: i === 0 },
          });
        }
      }
      return parent;
    });

    return sendSuccess(res, { message: 'Parent updated', data: updated });
  } catch (err) {
    return next(err);
  }
};

const resetParentPassword = async (req, res, next) => {
  try {
    const parent = await prisma.parent.findFirst({ where: { id: req.params.id, deletedAt: null } });
    if (!parent) throw new NotFoundError('Parent not found');
    const newPassword = req.body.newPassword || 'Mmc@1234';
    await prisma.user.update({
      where: { id: parent.userId },
      data: { passwordHash: await hashPassword(newPassword) },
    });
    return sendSuccess(res, { message: 'Parent password reset successfully' });
  } catch (err) {
    return next(err);
  }
};

// ======================== WARDENS ========================
const listWardens = async (req, res, next) => {
  try {
    const { page, limit, skip } = getPagination(req.query);
    const { search = '' } = req.query;
    const where = { deletedAt: null };
    if (search) {
      where.OR = [
        { fullName: { contains: search, mode: 'insensitive' } },
        { employeeId: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [items, total] = await Promise.all([
      prisma.warden.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: { hostelAssignments: { where: { isActive: true } } },
      }),
      prisma.warden.count({ where }),
    ]);

    const enriched = items.map((w) => ({
      ...w,
      assignedHostelIds: w.hostelAssignments.map((a) => a.hostelId),
    }));

    return sendSuccess(res, {
      data: enriched,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
    });
  } catch (err) {
    return next(err);
  }
};

const createWarden = async (req, res, next) => {
  try {
    const { email, password, employeeId, fullName, phone, assignedHostelIds = [] } = req.body;
    const normalizedEmail = String(email).toLowerCase().trim();
    if (await prisma.user.findUnique({ where: { email: normalizedEmail } })) {
      throw new ConflictError('Email is already registered');
    }

    const passwordHash = await hashPassword(password || 'Mmc@1234');
    const created = await prisma.$transaction(async (tx) => {
      const role = await resolveRole(tx, 'WARDEN');
      const user = await tx.user.create({
        data: {
          username: makeUsername(normalizedEmail),
          fullName: String(fullName).trim(),
          email: normalizedEmail,
          phone: String(phone).trim(),
          passwordHash,
          isActive: true,
        },
      });
      await tx.userRole.create({ data: { userId: user.id, roleId: role.id } });

      const warden = await tx.warden.create({
        data: {
          userId: user.id,
          employeeId: String(employeeId).trim(),
          fullName: String(fullName).trim(),
          email: normalizedEmail,
          phone: String(phone).trim(),
          isActive: true,
        },
      });

      for (let i = 0; i < assignedHostelIds.length; i += 1) {
        await tx.wardenHostelAssignment.create({
          data: {
            wardenId: warden.id,
            hostelId: assignedHostelIds[i],
            isPrimary: i === 0,
            isActive: true,
          },
        });
      }

      return warden;
    });

    return sendSuccess(res, { statusCode: 201, message: 'Warden created', data: created });
  } catch (err) {
    return next(err);
  }
};

const updateWarden = async (req, res, next) => {
  try {
    const existing = await prisma.warden.findFirst({ where: { id: req.params.id, deletedAt: null } });
    if (!existing) throw new NotFoundError('Warden not found');

    const { employeeId, fullName, phone, assignedHostelIds } = req.body;
    const updated = await prisma.$transaction(async (tx) => {
      const warden = await tx.warden.update({
        where: { id: existing.id },
        data: {
          ...(employeeId !== undefined ? { employeeId: String(employeeId).trim() } : {}),
          ...(fullName !== undefined ? { fullName: String(fullName).trim() } : {}),
          ...(phone !== undefined ? { phone: String(phone).trim() } : {}),
        },
      });

      if (fullName !== undefined || phone !== undefined) {
        await tx.user.update({
          where: { id: existing.userId },
          data: {
            ...(fullName !== undefined ? { fullName: String(fullName).trim() } : {}),
            ...(phone !== undefined ? { phone: String(phone).trim() } : {}),
          },
        });
      }

      if (Array.isArray(assignedHostelIds)) {
        await tx.wardenHostelAssignment.deleteMany({ where: { wardenId: warden.id } });
        for (let i = 0; i < assignedHostelIds.length; i += 1) {
          await tx.wardenHostelAssignment.create({
            data: {
              wardenId: warden.id,
              hostelId: assignedHostelIds[i],
              isPrimary: i === 0,
              isActive: true,
            },
          });
        }
      }
      return warden;
    });

    return sendSuccess(res, { message: 'Warden updated', data: updated });
  } catch (err) {
    return next(err);
  }
};

module.exports = {
  listStudents,
  getStudentProfile,
  createStudent,
  updateStudent,
  deleteStudent,
  bulkImportStudents,
  uploadStudentDocument,
  promoteStudents,
  listParents,
  createParent,
  updateParent,
  resetParentPassword,
  listWardens,
  createWarden,
  updateWarden,
};
