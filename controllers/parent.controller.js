const { prisma } = require('../config/database');
const { sendSuccess } = require('../utils/apiResponse');
const { ForbiddenError, NotFoundError } = require('../utils/errors');
const { parentActOnLeave, formatLeave } = require('../services/leave.service');
const { getInstitutionSettings } = require('../services/branding.service');

const toTitleStatus = (s) => (s ? s.charAt(0) + s.slice(1).toLowerCase() : 'Present');

const getParentAndChildren = async (userId) => {
  const parent = await prisma.parent.findFirst({
    where: { userId, deletedAt: null },
    include: {
      studentLinks: {
        include: {
          student: {
            include: {
              classAssignments: { where: { isCurrent: true }, include: { class: true } },
            },
          },
        },
      },
    },
  });
  if (!parent) throw new NotFoundError('Parent profile not found');
  const children = parent.studentLinks.map((l) => ({
    ...l.student,
    studentId: l.student.studentCode,
    classId: l.student.classAssignments[0]?.classId || null,
  }));
  return { parent, children };
};

const assertChildAccess = (children, studentId) => {
  const child = children.find((c) => c.id === studentId);
  if (!child) throw new ForbiddenError('Access denied for this student');
  return child;
};

const getParentDashboard = async (req, res, next) => {
  try {
    const { parent, children } = await getParentAndChildren(req.user.id);
    const childIds = children.map((c) => c.id);

    const [attendanceRows, leaveRows, notifsRows] = await Promise.all([
      childIds.length
        ? prisma.attendanceRecord.findMany({ where: { studentId: { in: childIds } }, take: 2000 })
        : [],
      childIds.length
        ? prisma.leaveApplication.findMany({
            where: { studentId: { in: childIds } },
            take: 500,
            orderBy: { createdAt: 'desc' },
          })
        : [],
      prisma.notification.findMany({
        where: { userId: req.user.id },
        take: 10,
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const instSettings = await getInstitutionSettings();
    const minAttendancePercentage = Number(instSettings.minAttendancePercentage ?? 75);
    const presentCount = attendanceRows.filter((a) => a.status === 'PRESENT' || a.status === 'LATE').length;
    const attendancePct = attendanceRows.length ? Math.round((presentCount / attendanceRows.length) * 100) : 100;

    return sendSuccess(res, {
      data: {
        parent,
        children,
        kpis: {
          linkedChildrenCount: children.length,
          attendancePercentage: attendancePct,
          minAttendancePercentage,
          isBelowMinimum: attendanceRows.length > 0 && attendancePct < minAttendancePercentage,
          pendingLeaveRequests: leaveRows.filter((l) => l.status === 'PENDING_PARENT_APPROVAL').length,
          approvedLeaves: leaveRows.filter((l) => l.status === 'LEAVE_GRANTED').length,
          rejectedLeaves: leaveRows.filter((l) => ['PARENT_REJECTED', 'WARDEN_REJECTED'].includes(l.status)).length,
        },
        latestNotifications: notifsRows,
      },
    });
  } catch (err) {
    return next(err);
  }
};

const listChildren = async (req, res, next) => {
  try {
    const { children } = await getParentAndChildren(req.user.id);
    return sendSuccess(res, { data: children });
  } catch (err) {
    return next(err);
  }
};

const getChildAttendance = async (req, res, next) => {
  try {
    const { children } = await getParentAndChildren(req.user.id);
    const studentId = req.query.studentId || children[0]?.id;
    if (!studentId) {
      return sendSuccess(res, { data: { records: [], summary: { total: 0, present: 0, absent: 0, percentage: 0 } } });
    }
    assertChildAccess(children, studentId);

    const [rows, instSettings] = await Promise.all([
      prisma.attendanceRecord.findMany({
        where: { studentId },
        take: 1000,
        orderBy: { createdAt: 'desc' },
        include: { session: { include: { subject: true } } },
      }),
      getInstitutionSettings(),
    ]);

    const minAttendancePercentage = Number(instSettings.minAttendancePercentage ?? 75);
    const items = rows.map((r) => ({
      id: r.id,
      date: r.session?.sessionDate ? r.session.sessionDate.toISOString().slice(0, 10) : '',
      sessionName: r.session?.sessionName || '',
      subjectName: r.session?.subject?.name || '',
      status: toTitleStatus(r.status),
    }));

    const present = items.filter((i) => i.status === 'Present' || i.status === 'Late').length;
    const absent = items.filter((i) => i.status === 'Absent').length;
    const percentage = items.length ? Number(((present / items.length) * 100).toFixed(2)) : 0;

    return sendSuccess(res, {
      data: {
        records: items,
        summary: {
          total: items.length,
          present,
          absent,
          percentage,
          minAttendancePercentage,
          isBelowMinimum: items.length > 0 && percentage < minAttendancePercentage,
        },
      },
    });
  } catch (err) {
    return next(err);
  }
};

const getChildTimetable = async (req, res, next) => {
  try {
    const { children } = await getParentAndChildren(req.user.id);
    const studentId = req.query.studentId || children[0]?.id;
    if (!studentId) return sendSuccess(res, { data: [] });
    const child = assertChildAccess(children, studentId);
    if (!child.classId) return sendSuccess(res, { data: [] });

    const rows = await prisma.timetableEntry.findMany({
      where: { timetable: { classId: child.classId, isActive: true } },
      include: { subject: true, attendanceType: true },
      take: 200,
    });

    return sendSuccess(res, {
      data: rows.map((t) => ({
        id: t.id,
        dayOfWeek: t.dayOfWeek.charAt(0) + t.dayOfWeek.slice(1).toLowerCase(),
        startTime: t.startTime,
        endTime: t.endTime,
        subjectName: t.subject?.name || '',
        sessionType: t.attendanceType?.name || 'Theory',
        roomLocation: t.roomLocation || '',
      })),
    });
  } catch (err) {
    return next(err);
  }
};

const listChildLeaves = async (req, res, next) => {
  try {
    const { children } = await getParentAndChildren(req.user.id);
    const childIds = children.map((c) => c.id);
    if (!childIds.length) return sendSuccess(res, { data: [] });

    const items = await prisma.leaveApplication.findMany({
      where: { studentId: { in: childIds } },
      take: 500,
      orderBy: { createdAt: 'desc' },
      include: {
        student: true,
        leaveType: true,
        approvalHistory: { orderBy: { actedAt: 'asc' }, include: { actor: true } },
      },
    });
    return sendSuccess(res, { data: items.map(formatLeave) });
  } catch (err) {
    return next(err);
  }
};

const actOnChildLeave = async (req, res, next) => {
  try {
    const { parent } = await getParentAndChildren(req.user.id);
    const updated = await parentActOnLeave({
      user: req.user,
      parent,
      leaveId: req.params.id,
      decision: req.body.decision,
      comments: req.body.comments,
    });
    return sendSuccess(res, { message: 'Leave decision submitted', data: updated });
  } catch (err) {
    return next(err);
  }
};

module.exports = {
  getParentDashboard,
  listChildren,
  getChildAttendance,
  getChildTimetable,
  listChildLeaves,
  actOnChildLeave,
};
