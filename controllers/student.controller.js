const { prisma } = require('../config/database');
const { sendSuccess } = require('../utils/apiResponse');
const { NotFoundError } = require('../utils/errors');
const { submitLeave, cancelLeaveByStudent, formatLeave } = require('../services/leave.service');
const { getInstitutionSettings } = require('../services/branding.service');

const toTitleStatus = (s) => (s ? s.charAt(0) + s.slice(1).toLowerCase() : 'Present');

const getStudentContext = async (userId) => {
  const student = await prisma.student.findFirst({
    where: { userId, deletedAt: null },
    include: {
      academicYear: true,
      course: true,
      professionalYear: true,
      department: true,
      classAssignments: { where: { isCurrent: true }, include: { class: true } },
      hostelAllocations: { where: { status: 'ACTIVE' }, include: { hostel: true, room: true } },
    },
  });
  if (!student) throw new NotFoundError('Student profile not found');
  return student;
};

const getStudentDashboard = async (req, res, next) => {
  try {
    const student = await getStudentContext(req.user.id);
    const activeClass = student.classAssignments[0]?.class || null;

    const [attendanceRows, leaveRows, timetableRows, notifsRows, instSettings] = await Promise.all([
      prisma.attendanceRecord.findMany({ where: { studentId: student.id }, take: 1000 }),
      prisma.leaveApplication.findMany({
        where: { studentId: student.id },
        take: 200,
        orderBy: { createdAt: 'desc' },
      }),
      activeClass
        ? prisma.timetableEntry.findMany({
            where: { timetable: { classId: activeClass.id, isActive: true } },
            include: { subject: true, attendanceType: true },
            take: 50,
          })
        : [],
      prisma.notification.findMany({
        where: { userId: req.user.id },
        take: 10,
        orderBy: { createdAt: 'desc' },
      }),
      getInstitutionSettings(),
    ]);

    const minAttendancePercentage = Number(instSettings.minAttendancePercentage ?? 75);
    const presentDays = attendanceRows.filter((a) => a.status === 'PRESENT' || a.status === 'LATE').length;
    const absentDays = attendanceRows.filter((a) => a.status === 'ABSENT').length;
    const percentage = attendanceRows.length
      ? Number(((presentDays / attendanceRows.length) * 100).toFixed(2))
      : 100;

    return sendSuccess(res, {
      data: {
        student: { ...student, studentId: student.studentCode },
        academic: {
          course: student.course,
          professionalYear: student.professionalYear,
          department: student.department,
          classInfo: activeClass,
        },
        kpis: {
          monthlyAttendancePct: percentage,
          minAttendancePercentage,
          isBelowMinimum: attendanceRows.length > 0 && percentage < minAttendancePercentage,
          totalPresentDays: presentDays,
          totalAbsentDays: absentDays,
          pendingLeaves: leaveRows.filter((l) =>
            ['PENDING_PARENT_APPROVAL', 'PENDING_WARDEN_APPROVAL'].includes(l.status)
          ).length,
          approvedLeaves: leaveRows.filter((l) => l.status === 'LEAVE_GRANTED').length,
        },
        timetable: timetableRows.map((t) => ({
          id: t.id,
          dayOfWeek: t.dayOfWeek.charAt(0) + t.dayOfWeek.slice(1).toLowerCase(),
          startTime: t.startTime,
          endTime: t.endTime,
          subjectName: t.subject?.name || '',
          sessionType: t.attendanceType?.name || 'Theory',
          roomLocation: t.roomLocation || '',
        })),
        latestNotifications: notifsRows,
      },
    });
  } catch (err) {
    return next(err);
  }
};

const getMyProfile = async (req, res, next) => {
  try {
    const student = await getStudentContext(req.user.id);
    const activeAlloc = student.hostelAllocations[0] || null;
    const activeClass = student.classAssignments[0]?.class || null;
    const docs = await prisma.studentDocument.findMany({
      where: { studentId: student.id, deletedAt: null },
      take: 50,
    });

    return sendSuccess(res, {
      data: {
        student: {
          ...student,
          studentId: student.studentCode,
          dob: student.dateOfBirth ? student.dateOfBirth.toISOString().slice(0, 10) : '',
          address: student.residentialAddress || '',
        },
        hostel: activeAlloc?.hostel || null,
        room: activeAlloc?.room || null,
        documents: docs,
        classInfo: activeClass,
      },
    });
  } catch (err) {
    return next(err);
  }
};

const getMyAttendance = async (req, res, next) => {
  try {
    const student = await getStudentContext(req.user.id);
    const [rows, instSettings] = await Promise.all([
      prisma.attendanceRecord.findMany({
        where: { studentId: student.id },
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

const getMyTimetable = async (req, res, next) => {
  try {
    const student = await getStudentContext(req.user.id);
    const activeClass = student.classAssignments[0]?.class || null;
    if (!activeClass) return sendSuccess(res, { data: [] });

    const rows = await prisma.timetableEntry.findMany({
      where: { timetable: { classId: activeClass.id, isActive: true } },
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

const listMyLeaves = async (req, res, next) => {
  try {
    const student = await getStudentContext(req.user.id);
    const items = await prisma.leaveApplication.findMany({
      where: { studentId: student.id },
      take: 200,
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

const applyLeave = async (req, res, next) => {
  try {
    const student = await getStudentContext(req.user.id);
    const documentUrl = req.file ? `/uploads/leaves/${req.file.filename}` : null;
    const created = await submitLeave({
      user: req.user,
      student,
      payload: { ...req.body, documentUrl },
    });
    return sendSuccess(res, { statusCode: 201, message: 'Leave application submitted', data: created });
  } catch (err) {
    return next(err);
  }
};

const cancelLeave = async (req, res, next) => {
  try {
    const student = await getStudentContext(req.user.id);
    const updated = await cancelLeaveByStudent({ user: req.user, student, leaveId: req.params.id });
    return sendSuccess(res, { message: 'Leave application cancelled', data: updated });
  } catch (err) {
    return next(err);
  }
};

module.exports = {
  getStudentDashboard,
  getMyProfile,
  getMyAttendance,
  getMyTimetable,
  listMyLeaves,
  applyLeave,
  cancelLeave,
};
