const { prisma } = require('../config/database');
const { sendSuccess } = require('../utils/apiResponse');
const { BadRequestError, ConflictError, NotFoundError } = require('../utils/errors');
const { notifyUser } = require('../services/notification.service');
const { recordAudit } = require('../services/audit.service');
const { getInstitutionSettings } = require('../services/branding.service');

const toTitleStatus = (s) => {
  if (!s) return 'Present';
  const lower = String(s).toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
};

const markAttendance = async (req, res, next) => {
  try {
    const {
      classId,
      subjectId,
      attendanceTypeId,
      date,
      sessionName,
      records = [],
    } = req.body;

    if (!classId || !subjectId || !date || !sessionName || !Array.isArray(records) || records.length === 0) {
      throw new BadRequestError('classId, subjectId, date, sessionName, and records are required');
    }

    const sessionDate = new Date(date);
    if (Number.isNaN(sessionDate.getTime())) {
      throw new BadRequestError('Invalid attendance date');
    }

    const existingSession = await prisma.attendanceSession.findUnique({
      where: {
        classId_subjectId_sessionDate_sessionName: {
          classId,
          subjectId,
          sessionDate,
          sessionName,
        },
      },
    });
    if (existingSession) {
      throw new ConflictError('Attendance already recorded for this class, subject, date, and session');
    }

    const [cls, subject, defaultAttType] = await Promise.all([
      prisma.class.findUnique({ where: { id: classId } }),
      prisma.subject.findUnique({ where: { id: subjectId } }),
      attendanceTypeId
        ? prisma.attendanceType.findUnique({ where: { id: attendanceTypeId } })
        : prisma.attendanceType.findFirst({ where: { deletedAt: null } }),
    ]);

    if (!cls) throw new BadRequestError('Selected class not found');
    if (!subject) throw new BadRequestError('Selected subject not found');
    if (!defaultAttType) throw new BadRequestError('Please create an Attendance Type first');

    const created = await prisma.$transaction(async (tx) => {
      const session = await tx.attendanceSession.create({
        data: {
          academicYearId: cls.academicYearId,
          courseId: cls.courseId,
          professionalYearId: cls.professionalYearId,
          semesterId: cls.semesterId,
          departmentId: cls.departmentId,
          classId,
          subjectId,
          attendanceTypeId: defaultAttType.id,
          sessionDate,
          sessionName,
          markedByUserId: req.user.id,
        },
      });

      const saved = [];
      for (const rec of records) {
        const record = await tx.attendanceRecord.create({
          data: {
            sessionId: session.id,
            studentId: rec.studentId,
            status: String(rec.status || 'PRESENT').toUpperCase(),
            remarks: rec.remarks || null,
          },
        });
        saved.push(record);
      }
      return { session, saved };
    });

    // Notify parents of absent students
    for (const rec of created.saved) {
      if (rec.status === 'ABSENT') {
        const links = await prisma.parentStudent.findMany({
          where: { studentId: rec.studentId },
          include: { parent: true, student: true },
        });
        for (const link of links) {
          if (link.parent?.userId) {
            await notifyUser({
              userId: link.parent.userId,
              email: link.parent.email,
              title: 'Student Absence Alert',
              message: `${link.student.fullName} was marked Absent on ${date} (${sessionName} - ${subject.name}).`,
              type: 'attendance_absent',
              sendMail: true,
            });
          }
        }
      }
    }

    await recordAudit({
      userId: req.user.id,
      action: 'MARK_ATTENDANCE',
      entity: 'attendance_sessions',
      entityId: created.session.id,
      details: { classId, subjectId, date, sessionName, count: created.saved.length },
      ipAddress: req.ip,
    });

    return sendSuccess(res, { statusCode: 201, message: 'Attendance saved', data: created });
  } catch (err) {
    return next(err);
  }
};

const listAttendance = async (req, res, next) => {
  try {
    const { classId, subjectId, studentId, date, status } = req.query;
    const where = {};
    if (studentId) where.studentId = studentId;
    if (status) where.status = String(status).toUpperCase();
    if (classId || subjectId || date) {
      where.session = {
        ...(classId ? { classId } : {}),
        ...(subjectId ? { subjectId } : {}),
        ...(date ? { sessionDate: new Date(date) } : {}),
      };
    }

    const rows = await prisma.attendanceRecord.findMany({
      where,
      take: 2000,
      orderBy: { createdAt: 'desc' },
      include: {
        student: true,
        session: { include: { subject: true, class: true, attendanceType: true } },
      },
    });

    const items = rows.map((r) => ({
      id: r.id,
      studentId: r.student?.studentCode || r.studentId,
      studentName: r.student?.fullName || '',
      className: r.session?.class?.name || '',
      attendanceTypeName: r.session?.attendanceType?.name || '',
      date: r.session?.sessionDate ? r.session.sessionDate.toISOString().slice(0, 10) : '',
      sessionName: r.session?.sessionName || '',
      subjectName: r.session?.subject?.name || '',
      subjectId: r.session?.subjectId,
      status: toTitleStatus(r.status),
      remarks: r.remarks || '',
    }));

    const instSettings = await getInstitutionSettings();
    const minAttendancePercentage = Number(instSettings.minAttendancePercentage ?? 75);
    const total = items.length;
    const present = items.filter((i) => i.status === 'Present' || i.status === 'Late').length;
    const absent = items.filter((i) => i.status === 'Absent').length;
    const excused = items.filter((i) => i.status === 'Excused').length;
    const percentage = total > 0 ? Number(((present / total) * 100).toFixed(2)) : 0;

    return sendSuccess(res, {
      data: {
        records: items,
        summary: {
          total,
          present,
          absent,
          excused,
          percentage,
          minAttendancePercentage,
          isBelowMinimum: total > 0 && percentage < minAttendancePercentage,
        },
      },
    });
  } catch (err) {
    return next(err);
  }
};

const updateAttendanceRecord = async (req, res, next) => {
  try {
    const existing = await prisma.attendanceRecord.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new NotFoundError('Attendance record not found');

    const newStatus = String(req.body.status || existing.status).toUpperCase();
    const updated = await prisma.$transaction(async (tx) => {
      const rec = await tx.attendanceRecord.update({
        where: { id: existing.id },
        data: {
          status: newStatus,
          remarks: req.body.remarks ?? existing.remarks,
        },
      });
      await tx.attendanceModificationLog.create({
        data: {
          attendanceRecordId: existing.id,
          previousStatus: existing.status,
          newStatus,
          modifiedByUserId: req.user.id,
          reason: req.body.remarks || 'Admin update',
        },
      });
      return rec;
    });

    await recordAudit({
      userId: req.user.id,
      action: 'UPDATE_ATTENDANCE',
      entity: 'attendance_records',
      entityId: updated.id,
      ipAddress: req.ip,
    });

    return sendSuccess(res, { message: 'Attendance updated', data: updated });
  } catch (err) {
    return next(err);
  }
};

const deleteAttendanceRecord = async (req, res, next) => {
  try {
    const existing = await prisma.attendanceRecord.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new NotFoundError('Attendance record not found');

    await prisma.attendanceRecord.delete({ where: { id: existing.id } });

    await recordAudit({
      userId: req.user.id,
      action: 'DELETE_ATTENDANCE',
      entity: 'attendance_records',
      entityId: existing.id,
      ipAddress: req.ip,
    });

    return sendSuccess(res, { message: 'Attendance record deleted' });
  } catch (err) {
    return next(err);
  }
};

module.exports = { markAttendance, listAttendance, updateAttendanceRecord, deleteAttendanceRecord };
