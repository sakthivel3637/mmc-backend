const { prisma } = require('../../config/database');
const { sendSuccess } = require('../../utils/apiResponse');

const getAdminDashboard = async (req, res, next) => {
  try {
    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);
    const todayEnd = new Date();
    todayEnd.setUTCHours(23, 59, 59, 999);

    const [
      totalStudents,
      totalParents,
      totalWardens,
      totalClasses,
      totalRooms,
      allStudents,
      allDepartments,
      allProfYears,
      allLeaves,
      todayAttendance,
      recentAudits,
    ] = await Promise.all([
      prisma.student.count({ where: { deletedAt: null } }),
      prisma.parent.count({ where: { deletedAt: null } }),
      prisma.warden.count({ where: { deletedAt: null } }),
      prisma.class.count({ where: { deletedAt: null } }),
      prisma.hostelRoom.count({ where: { deletedAt: null } }),
      prisma.student.findMany({ where: { deletedAt: null }, select: { professionalYearId: true, departmentId: true, gender: true } }),
      prisma.department.findMany({ where: { deletedAt: null }, select: { id: true, name: true } }),
      prisma.professionalYear.findMany({ where: { deletedAt: null }, orderBy: { sequence: 'asc' }, select: { id: true, name: true } }),
      prisma.leaveApplication.findMany({ select: { status: true, startDate: true, endDate: true } }),
      prisma.attendanceRecord.findMany({
        where: { session: { sessionDate: { gte: todayStart, lte: todayEnd } } },
        select: { status: true },
      }),
      prisma.auditLog.findMany({
        take: 10,
        orderBy: { createdAt: 'desc' },
        include: { user: { select: { fullName: true } } },
      }),
    ]);

    const presentToday = todayAttendance.filter((a) => a.status === 'PRESENT' || a.status === 'LATE').length;
    const absentToday = todayAttendance.filter((a) => a.status === 'ABSENT').length;

    const pendingParentApprovals = allLeaves.filter((l) => l.status === 'PENDING_PARENT_APPROVAL').length;
    const pendingWardenApprovals = allLeaves.filter((l) => l.status === 'PENDING_WARDEN_APPROVAL').length;
    const activeLeaveApplications = allLeaves.filter(
      (l) => !['CANCELLED', 'COMPLETED', 'PARENT_REJECTED', 'WARDEN_REJECTED'].includes(l.status)
    ).length;
    const studentsOnLeave = allLeaves.filter(
      (l) => l.status === 'LEAVE_GRANTED' && l.startDate <= todayEnd && l.endDate >= todayStart
    ).length;

    const yearDistribution = allProfYears.map((py) => ({
      name: py.name,
      students: allStudents.filter((s) => s.professionalYearId === py.id).length,
    }));

    const departmentDistribution = allDepartments.map((d) => ({
      name: d.name,
      students: allStudents.filter((s) => s.departmentId === d.id).length,
    }));

    const genderCounts = allStudents.reduce((acc, s) => {
      const g = s.gender || 'OTHER';
      acc[g] = (acc[g] || 0) + 1;
      return acc;
    }, {});
    const genderDistribution = Object.entries(genderCounts).map(([name, value]) => ({ name, value }));

    const leaveStats = [
      'PENDING_PARENT_APPROVAL',
      'PENDING_WARDEN_APPROVAL',
      'LEAVE_GRANTED',
      'PARENT_REJECTED',
      'WARDEN_REJECTED',
      'CANCELLED',
    ].map((status) => ({
      status: status.replace(/_/g, ' '),
      count: allLeaves.filter((l) => l.status === status).length,
    }));

    return sendSuccess(res, {
      data: {
        kpis: {
          totalStudents,
          totalParents,
          totalWardens,
          totalClasses,
          totalRooms,
          presentToday,
          absentToday,
          studentsOnLeave,
          pendingParentApprovals,
          pendingWardenApprovals,
          activeLeaveApplications,
        },
        charts: {
          yearDistribution,
          departmentDistribution,
          genderDistribution,
          leaveStats,
          dailyAttendance: [
            { label: 'Present', count: presentToday },
            { label: 'Absent', count: absentToday },
            { label: 'On Leave', count: studentsOnLeave },
          ],
          monthlyAttendance: [],
        },
        recentActivities: recentAudits.map((a) => ({
          ...a,
          role: a.user?.fullName || 'System',
        })),
      },
    });
  } catch (err) {
    return next(err);
  }
};

module.exports = { getAdminDashboard };
