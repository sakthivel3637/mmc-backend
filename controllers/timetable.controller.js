const { prisma } = require('../config/database');
const { sendSuccess } = require('../utils/apiResponse');
const { BadRequestError, NotFoundError } = require('../utils/errors');
const { recordAudit } = require('../services/audit.service');

const formatDay = (d) => (d ? d.charAt(0) + d.slice(1).toLowerCase() : 'Monday');

const formatEntry = (e) => ({
  id: e.id,
  classId: e.timetable?.classId,
  dayOfWeek: formatDay(e.dayOfWeek),
  startTime: e.startTime,
  endTime: e.endTime,
  subjectId: e.subjectId,
  subjectName: e.subject?.name || '',
  facultyName: e.facultyName || e.faculty?.fullName || '',
  sessionType: e.attendanceType?.name || 'Theory',
  roomLocation: e.roomLocation || '',
});

const listTimetables = async (req, res, next) => {
  try {
    const { classId, dayOfWeek } = req.query;
    const where = {};
    if (dayOfWeek) where.dayOfWeek = String(dayOfWeek).toUpperCase();
    if (classId) where.timetable = { classId };

    const entries = await prisma.timetableEntry.findMany({
      where,
      take: 500,
      orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
      include: {
        timetable: true,
        subject: true,
        faculty: true,
        attendanceType: true,
      },
    });

    return sendSuccess(res, { data: entries.map(formatEntry) });
  } catch (err) {
    return next(err);
  }
};

const createTimetableEntry = async (req, res, next) => {
  try {
    const { classId, dayOfWeek, startTime, endTime, subjectId, facultyName, sessionType, roomLocation } = req.body;
    const cls = await prisma.class.findUnique({ where: { id: classId } });
    if (!cls) throw new BadRequestError('Selected class not found');

    let timetable = await prisma.timetable.findFirst({
      where: { classId, isActive: true, deletedAt: null },
    });
    if (!timetable) {
      timetable = await prisma.timetable.create({
        data: {
          academicYearId: cls.academicYearId,
          semesterId: cls.semesterId,
          classId,
          name: `${cls.name} Timetable`,
          effectiveFrom: new Date(),
        },
      });
    }

    let attType = await prisma.attendanceType.findFirst({
      where: {
        deletedAt: null,
        name: { contains: sessionType || 'Theory', mode: 'insensitive' },
      },
    });
    if (!attType) {
      attType = await prisma.attendanceType.findFirst({ where: { deletedAt: null } });
    }
    if (!attType) throw new BadRequestError('Please create an Attendance Type first.');

    const entry = await prisma.timetableEntry.create({
      data: {
        timetableId: timetable.id,
        dayOfWeek: String(dayOfWeek || 'MONDAY').toUpperCase(),
        startTime: String(startTime).trim(),
        endTime: String(endTime).trim(),
        subjectId,
        facultyName: facultyName ? String(facultyName).trim() : null,
        attendanceTypeId: attType.id,
        roomLocation: roomLocation || null,
      },
      include: {
        timetable: true,
        subject: true,
        faculty: true,
        attendanceType: true,
      },
    });

    await recordAudit({
      userId: req.user?.id,
      action: 'CREATE_TIMETABLE_ENTRY',
      entity: 'TimetableEntry',
      entityId: entry.id,
      details: {
        classId,
        dayOfWeek: entry.dayOfWeek,
        startTime: entry.startTime,
        endTime: entry.endTime,
        subjectName: entry.subject?.name,
      },
      ipAddress: req.ip,
    });

    return sendSuccess(res, { statusCode: 201, message: 'Timetable entry added', data: formatEntry(entry) });
  } catch (err) {
    return next(err);
  }
};

const updateTimetableEntry = async (req, res, next) => {
  try {
    const existing = await prisma.timetableEntry.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new NotFoundError('Timetable entry not found');

    const { dayOfWeek, startTime, endTime, subjectId, facultyName, roomLocation } = req.body;
    const updated = await prisma.timetableEntry.update({
      where: { id: existing.id },
      data: {
        ...(dayOfWeek ? { dayOfWeek: String(dayOfWeek).toUpperCase() } : {}),
        ...(startTime ? { startTime } : {}),
        ...(endTime ? { endTime } : {}),
        ...(subjectId ? { subjectId } : {}),
        ...(facultyName !== undefined ? { facultyName: facultyName ? String(facultyName).trim() : null } : {}),
        ...(roomLocation !== undefined ? { roomLocation } : {}),
      },
      include: { timetable: true, subject: true, faculty: true, attendanceType: true },
    });

    await recordAudit({
      userId: req.user?.id,
      action: 'UPDATE_TIMETABLE_ENTRY',
      entity: 'TimetableEntry',
      entityId: updated.id,
      details: {
        dayOfWeek: updated.dayOfWeek,
        startTime: updated.startTime,
        endTime: updated.endTime,
        subjectName: updated.subject?.name,
      },
      ipAddress: req.ip,
    });

    return sendSuccess(res, { message: 'Timetable entry updated', data: formatEntry(updated) });
  } catch (err) {
    return next(err);
  }
};

const deleteTimetableEntry = async (req, res, next) => {
  try {
    const existing = await prisma.timetableEntry.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new NotFoundError('Timetable entry not found');
    await prisma.timetableEntry.delete({ where: { id: existing.id } });
    await recordAudit({
      userId: req.user?.id,
      action: 'DELETE_TIMETABLE_ENTRY',
      entity: 'TimetableEntry',
      entityId: existing.id,
      details: { dayOfWeek: existing.dayOfWeek, startTime: existing.startTime, endTime: existing.endTime },
      ipAddress: req.ip,
    });
    return sendSuccess(res, { message: 'Timetable entry deleted' });
  } catch (err) {
    return next(err);
  }
};

module.exports = {
  listTimetables,
  createTimetableEntry,
  updateTimetableEntry,
  deleteTimetableEntry,
};
