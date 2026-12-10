const { prisma } = require('../../config/database');
const { sendSuccess, getPagination } = require('../../utils/apiResponse');
const { BadRequestError, NotFoundError } = require('../../utils/errors');
const { recordAudit } = require('../../services/audit.service');

const MASTER_REGISTRY = {
  'academic-years': { model: 'academicYear', searchFields: ['name'] },
  courses: { model: 'course', searchFields: ['code', 'name'] },
  'professional-years': { model: 'professionalYear', searchFields: ['name'] },
  semesters: { model: 'semester', searchFields: ['name'] },
  departments: { model: 'department', searchFields: ['code', 'name'] },
  subjects: { model: 'subject', searchFields: ['code', 'name', 'facultyName'] },
  classes: { model: 'class', searchFields: ['name', 'batchName', 'coordinatorName'] },
  'clinical-postings': { model: 'clinicalPosting', searchFields: ['postingName', 'supervisorName', 'location'] },
  'attendance-types': { model: 'attendanceType', searchFields: ['code', 'name'] },
  'leave-types': { model: 'leaveType', searchFields: ['name'] },
  hostels: { model: 'hostel', searchFields: ['name', 'address'] },
  rooms: { model: 'hostelRoom', searchFields: ['roomNumber', 'floor'] },
  'notification-templates': { model: 'notificationTemplate', searchFields: ['code', 'subject'] },
};

const resolveModel = (type) => {
  const cfg = MASTER_REGISTRY[type];
  if (!cfg) throw new BadRequestError(`Unknown master module: ${type}`);
  return { delegate: prisma[cfg.model], searchFields: cfg.searchFields, modelName: cfg.model };
};

const toDate = (val, label) => {
  const d = new Date(val);
  if (!val || Number.isNaN(d.getTime())) {
    throw new BadRequestError(`Invalid ${label || 'date'} value`);
  }
  return d;
};

const resolveDefaultFks = async () => {
  const [academicYear, course, profYear, semester, department, hostel] = await Promise.all([
    prisma.academicYear.findFirst({ where: { deletedAt: null }, orderBy: [{ isCurrent: 'desc' }, { createdAt: 'asc' }] }),
    prisma.course.findFirst({ where: { deletedAt: null }, orderBy: { createdAt: 'asc' } }),
    prisma.professionalYear.findFirst({ where: { deletedAt: null }, orderBy: { sequence: 'asc' } }),
    prisma.semester.findFirst({ where: { deletedAt: null }, orderBy: { createdAt: 'asc' } }),
    prisma.department.findFirst({ where: { deletedAt: null }, orderBy: { createdAt: 'asc' } }),
    prisma.hostel.findFirst({ where: { deletedAt: null }, orderBy: { createdAt: 'asc' } }),
  ]);
  return { academicYear, course, profYear, semester, department, hostel };
};

const ensureDefaultBatch = async (defaults) => {
  let batch = await prisma.batch.findFirst({ where: { deletedAt: null }, orderBy: { createdAt: 'asc' } });
  if (batch) return batch;

  const cls = await prisma.class.findFirst({ where: { deletedAt: null }, orderBy: { createdAt: 'asc' } });
  if (!cls) {
    throw new BadRequestError('Please create a Class before adding Clinical Postings.');
  }
  batch = await prisma.batch.create({
    data: {
      classId: cls.id,
      name: 'Default Batch',
      code: `BATCH-${Date.now().toString().slice(-6)}`,
    },
  });
  return batch;
};

const ensureDefaultBlock = async (hostelId) => {
  let block = await prisma.hostelBlock.findFirst({
    where: { hostelId, deletedAt: null },
    orderBy: { createdAt: 'asc' },
  });
  if (!block) {
    block = await prisma.hostelBlock.create({
      data: { hostelId, name: 'Block A', floors: 3 },
    });
  }
  return block;
};

const sanitizeMasterPayload = async (type, body, isUpdate = false) => {
  const data = {};
  if (body.isActive !== undefined) data.isActive = Boolean(body.isActive);

  switch (type) {
    case 'academic-years': {
      if (body.name !== undefined) data.name = String(body.name).trim();
      if (body.startDate !== undefined) data.startDate = toDate(body.startDate, 'startDate');
      if (body.endDate !== undefined) data.endDate = toDate(body.endDate, 'endDate');
      if (body.isCurrent !== undefined) data.isCurrent = Boolean(body.isCurrent);
      break;
    }

    case 'courses': {
      if (body.code !== undefined) data.code = String(body.code).trim();
      if (body.name !== undefined) data.name = String(body.name).trim();
      if (body.durationYears !== undefined) data.durationYears = Number(body.durationYears);
      break;
    }

    case 'professional-years': {
      if (body.name !== undefined) data.name = String(body.name).trim();
      const seq = body.sequence !== undefined ? body.sequence : body.order;
      if (seq !== undefined) data.sequence = parseInt(seq, 10);
      if (body.courseId !== undefined) {
        data.courseId = body.courseId;
      } else if (!isUpdate) {
        const { course } = await resolveDefaultFks();
        if (!course) throw new BadRequestError('Please create a Course first.');
        data.courseId = course.id;
      }
      break;
    }

    case 'semesters': {
      if (body.name !== undefined) data.name = String(body.name).trim();
      if (body.startDate !== undefined) data.startDate = toDate(body.startDate, 'startDate');
      if (body.endDate !== undefined) data.endDate = toDate(body.endDate, 'endDate');
      if (!isUpdate) {
        const { academicYear, profYear } = await resolveDefaultFks();
        data.academicYearId = body.academicYearId || academicYear?.id;
        data.professionalYearId = body.professionalYearId || profYear?.id;
        if (!data.academicYearId || !data.professionalYearId) {
          throw new BadRequestError('Please create an Academic Year and Professional Year first.');
        }
      } else {
        if (body.academicYearId) data.academicYearId = body.academicYearId;
        if (body.professionalYearId) data.professionalYearId = body.professionalYearId;
      }
      break;
    }

    case 'departments': {
      if (body.code !== undefined) data.code = String(body.code).trim();
      if (body.name !== undefined) data.name = String(body.name).trim();
      break;
    }

    case 'subjects': {
      if (body.code !== undefined) data.code = String(body.code).trim();
      if (body.name !== undefined) data.name = String(body.name).trim();
      if (body.facultyName !== undefined) {
        data.facultyName = body.facultyName ? String(body.facultyName).trim() : null;
      }
      if (body.facultyId !== undefined) data.facultyId = body.facultyId || null;
      if (!isUpdate) {
        const { department, course, profYear } = await resolveDefaultFks();
        data.departmentId = body.departmentId || department?.id;
        data.courseId = body.courseId || course?.id;
        data.professionalYearId = body.professionalYearId || profYear?.id;
        if (!data.departmentId || !data.courseId || !data.professionalYearId) {
          throw new BadRequestError('Department, Course, and Professional Year must exist before creating a Subject.');
        }
      } else {
        if (body.departmentId) data.departmentId = body.departmentId;
        if (body.courseId) data.courseId = body.courseId;
        if (body.professionalYearId) data.professionalYearId = body.professionalYearId;
      }
      break;
    }

    case 'classes': {
      if (body.name !== undefined) data.name = String(body.name).trim();
      if (body.batchName !== undefined) {
        data.batchName = body.batchName ? String(body.batchName).trim() : null;
      }
      if (body.coordinatorName !== undefined) {
        data.coordinatorName = body.coordinatorName ? String(body.coordinatorName).trim() : null;
      }
      if (body.admissionYear !== undefined) {
        data.admissionYear = parseInt(body.admissionYear, 10) || new Date().getFullYear();
      }
      if (!isUpdate) {
        const { academicYear, course, profYear, semester, department } = await resolveDefaultFks();
        data.academicYearId = body.academicYearId || academicYear?.id;
        data.courseId = body.courseId || course?.id;
        data.professionalYearId = body.professionalYearId || profYear?.id;
        data.semesterId = body.semesterId || semester?.id;
        data.departmentId = body.departmentId || department?.id;
        if (!data.academicYearId || !data.courseId || !data.professionalYearId || !data.semesterId || !data.departmentId) {
          throw new BadRequestError('Academic Year, Course, Prof. Year, Semester, and Department are required.');
        }
      } else {
        if (body.academicYearId) data.academicYearId = body.academicYearId;
        if (body.courseId) data.courseId = body.courseId;
        if (body.professionalYearId) data.professionalYearId = body.professionalYearId;
        if (body.semesterId) data.semesterId = body.semesterId;
        if (body.departmentId) data.departmentId = body.departmentId;
      }
      break;
    }

    case 'clinical-postings': {
      if (body.postingName !== undefined) data.postingName = String(body.postingName).trim();
      if (body.supervisorName !== undefined) {
        data.supervisorName = body.supervisorName ? String(body.supervisorName).trim() : null;
      }
      if (body.location !== undefined) data.location = String(body.location).trim();
      if (body.startDate !== undefined) data.startDate = toDate(body.startDate, 'startDate');
      if (body.endDate !== undefined) data.endDate = toDate(body.endDate, 'endDate');
      if (!isUpdate) {
        const defaults = await resolveDefaultFks();
        data.departmentId = body.departmentId || defaults.department?.id;
        if (!data.departmentId) throw new BadRequestError('Please create a Department first.');
        if (body.batchId) {
          data.batchId = body.batchId;
        } else {
          const batch = await ensureDefaultBatch(defaults);
          data.batchId = batch.id;
        }
      } else {
        if (body.departmentId) data.departmentId = body.departmentId;
        if (body.batchId) data.batchId = body.batchId;
      }
      break;
    }

    case 'attendance-types': {
      if (body.code !== undefined) data.code = String(body.code).trim();
      if (body.name !== undefined) data.name = String(body.name).trim();
      break;
    }

    case 'leave-types': {
      if (body.name !== undefined) data.name = String(body.name).trim();
      if (body.maxDays !== undefined) {
        data.maxDays = body.maxDays === '' || body.maxDays === null ? null : parseInt(body.maxDays, 10);
      }
      if (body.requiresDocument !== undefined) data.requiresDocument = Boolean(body.requiresDocument);
      break;
    }

    case 'hostels': {
      if (body.name !== undefined) data.name = String(body.name).trim();
      if (body.type !== undefined) data.type = String(body.type).trim().toUpperCase();
      if (body.capacity !== undefined) data.capacity = parseInt(body.capacity, 10);
      if (body.address !== undefined) data.address = body.address ? String(body.address).trim() : null;
      break;
    }

    case 'rooms': {
      if (body.roomNumber !== undefined) data.roomNumber = String(body.roomNumber).trim();
      if (body.floor !== undefined) data.floor = String(body.floor).trim();
      if (body.bedCapacity !== undefined) data.bedCapacity = parseInt(body.bedCapacity, 10);
      if (body.occupancy !== undefined) data.occupancy = parseInt(body.occupancy, 10) || 0;
      if (data.bedCapacity !== undefined && data.occupancy !== undefined) {
        data.isAvailable = data.occupancy < data.bedCapacity;
      }
      if (!isUpdate) {
        const { hostel } = await resolveDefaultFks();
        data.hostelId = body.hostelId || hostel?.id;
        if (!data.hostelId) throw new BadRequestError('Please create a Hostel first.');
        if (body.blockId) {
          data.blockId = body.blockId;
        } else {
          const block = await ensureDefaultBlock(data.hostelId);
          data.blockId = block.id;
        }
      } else {
        if (body.hostelId) {
          data.hostelId = body.hostelId;
          if (!body.blockId) {
            const block = await ensureDefaultBlock(body.hostelId);
            data.blockId = block.id;
          }
        }
        if (body.blockId) data.blockId = body.blockId;
      }
      break;
    }

    case 'notification-templates': {
      if (body.code !== undefined) data.code = String(body.code).trim();
      if (body.channel !== undefined) data.channel = String(body.channel).trim().toUpperCase();
      if (body.subject !== undefined) data.subject = String(body.subject).trim();
      if (body.body !== undefined) data.body = String(body.body);
      break;
    }

    default:
      break;
  }

  return data;
};

const listMaster = async (req, res, next) => {
  try {
    const { type } = req.params;
    const { delegate, searchFields } = resolveModel(type);
    const { page, limit, skip } = getPagination(req.query);
    const { search = '', isActive } = req.query;

    const where = { deletedAt: null };
    if (isActive === 'true') where.isActive = true;
    if (isActive === 'false') where.isActive = false;
    if (search && searchFields.length > 0) {
      where.OR = searchFields.map((field) => ({
        [field]: { contains: search, mode: 'insensitive' },
      }));
    }

    const [items, total] = await Promise.all([
      delegate.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        ...(type === 'rooms' ? { include: { hostel: { select: { name: true } } } } : {}),
      }),
      delegate.count({ where }),
    ]);

    const formatted =
      type === 'rooms'
        ? items.map((r) => ({ ...r, hostelName: r.hostel?.name || '' }))
        : items;

    return sendSuccess(res, {
      data: formatted,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
    });
  } catch (err) {
    return next(err);
  }
};

const createMaster = async (req, res, next) => {
  try {
    const { type } = req.params;
    const { delegate, modelName } = resolveModel(type);
    const data = await sanitizeMasterPayload(type, req.body, false);

    if (type === 'academic-years' && data.isCurrent) {
      await prisma.academicYear.updateMany({
        where: { isCurrent: true, deletedAt: null },
        data: { isCurrent: false },
      });
    }

    const created = await delegate.create({ data });

    await recordAudit({
      userId: req.user.id,
      action: 'CREATE_MASTER',
      entity: modelName,
      entityId: created.id,
      details: data,
      ipAddress: req.ip,
    });

    return sendSuccess(res, { statusCode: 201, message: 'Created successfully', data: created });
  } catch (err) {
    return next(err);
  }
};

const updateMaster = async (req, res, next) => {
  try {
    const { type, id } = req.params;
    const { delegate, modelName } = resolveModel(type);
    const existing = await delegate.findUnique({ where: { id } });
    if (!existing) throw new NotFoundError('Record not found');

    const data = await sanitizeMasterPayload(type, req.body, true);

    if (type === 'academic-years' && data.isCurrent) {
      await prisma.academicYear.updateMany({
        where: { isCurrent: true, deletedAt: null, id: { not: id } },
        data: { isCurrent: false },
      });
    }

    const updated = await delegate.update({ where: { id }, data });

    await recordAudit({
      userId: req.user.id,
      action: 'UPDATE_MASTER',
      entity: modelName,
      entityId: id,
      details: data,
      ipAddress: req.ip,
    });

    return sendSuccess(res, { message: 'Updated successfully', data: updated });
  } catch (err) {
    return next(err);
  }
};

const deleteMaster = async (req, res, next) => {
  try {
    const { type, id } = req.params;
    const { delegate, modelName } = resolveModel(type);
    const existing = await delegate.findUnique({ where: { id } });
    if (!existing) throw new NotFoundError('Record not found');

    await delegate.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
    });

    await recordAudit({
      userId: req.user.id,
      action: 'DELETE_MASTER',
      entity: modelName,
      entityId: id,
      ipAddress: req.ip,
    });

    return sendSuccess(res, { message: 'Deleted successfully' });
  } catch (err) {
    return next(err);
  }
};

module.exports = { listMaster, createMaster, updateMaster, deleteMaster };
