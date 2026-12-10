const { prisma } = require('../config/database');
const { sendSuccess } = require('../utils/apiResponse');
const { NotFoundError } = require('../utils/errors');
const { wardenActOnLeave, formatLeave } = require('../services/leave.service');
const { recordAudit } = require('../services/audit.service');

const getWardenContext = async (userId) => {
  const warden = await prisma.warden.findFirst({
    where: { userId, deletedAt: null },
    include: { hostelAssignments: { where: { isActive: true } } },
  });
  if (!warden) throw new NotFoundError('Warden profile not found');
  return {
    ...warden,
    assignedHostelIds: warden.hostelAssignments.map((a) => a.hostelId),
  };
};

const getWardenDashboard = async (req, res, next) => {
  try {
    const warden = await getWardenContext(req.user.id);
    const hostelIds = warden.assignedHostelIds || [];
    const today = new Date();

    const [allocations, leaves, rooms] = await Promise.all([
      prisma.hostelAllocation.findMany({
        where: {
          status: 'ACTIVE',
          ...(hostelIds.length ? { hostelId: { in: hostelIds } } : {}),
        },
        select: { studentId: true },
      }),
      prisma.leaveApplication.findMany({
        where: hostelIds.length
          ? { student: { hostelAllocations: { some: { hostelId: { in: hostelIds }, status: 'ACTIVE' } } } }
          : {},
        take: 1000,
      }),
      prisma.hostelRoom.findMany({
        where: {
          deletedAt: null,
          ...(hostelIds.length ? { hostelId: { in: hostelIds } } : {}),
        },
      }),
    ]);

    const totalCapacity = rooms.reduce((sum, r) => sum + Number(r.bedCapacity || 0), 0);
    const totalOccupied = rooms.reduce((sum, r) => sum + Number(r.occupancy || 0), 0);

    const pendingLeaves = leaves.filter((l) => l.status === 'PENDING_WARDEN_APPROVAL').length;
    const approvedLeaves = leaves.filter((l) => l.status === 'LEAVE_GRANTED').length;
    const rejectedLeaves = leaves.filter((l) => l.status === 'WARDEN_REJECTED').length;
    const onApprovedLeave = leaves.filter(
      (l) => l.status === 'LEAVE_GRANTED' && l.startDate <= today && l.endDate >= today
    ).length;

    return sendSuccess(res, {
      data: {
        warden,
        kpis: {
          totalHostelStudents: allocations.length,
          studentsCurrentlyPresent: Math.max(0, allocations.length - onApprovedLeave),
          studentsOnApprovedLeave: onApprovedLeave,
          pendingLeaveApprovals: pendingLeaves,
          approvedLeaves,
          rejectedLeaves,
          occupancyRate: totalCapacity > 0 ? Math.round((totalOccupied / totalCapacity) * 100) : 0,
        },
      },
    });
  } catch (err) {
    return next(err);
  }
};

const listWardenLeaves = async (req, res, next) => {
  try {
    const warden = await getWardenContext(req.user.id);
    const hostelIds = warden.assignedHostelIds || [];
    const { filter = 'all' } = req.query;

    const where = {};
    if (hostelIds.length) {
      where.student = { hostelAllocations: { some: { hostelId: { in: hostelIds }, status: 'ACTIVE' } } };
    }
    if (filter === 'pending') where.status = 'PENDING_WARDEN_APPROVAL';
    else if (filter === 'approved') where.status = 'LEAVE_GRANTED';
    else if (filter === 'rejected') where.status = 'WARDEN_REJECTED';

    const items = await prisma.leaveApplication.findMany({
      where,
      take: 500,
      orderBy: { createdAt: 'desc' },
      include: {
        student: { include: { hostelAllocations: { where: { status: 'ACTIVE' }, include: { room: true } } } },
        leaveType: true,
        approvalHistory: { orderBy: { actedAt: 'asc' }, include: { actor: true } },
      },
    });

    return sendSuccess(res, { data: items.map(formatLeave) });
  } catch (err) {
    return next(err);
  }
};

const actOnWardenLeave = async (req, res, next) => {
  try {
    const warden = await getWardenContext(req.user.id);
    const updated = await wardenActOnLeave({
      user: req.user,
      warden,
      leaveId: req.params.id,
      decision: req.body.decision,
      comments: req.body.comments,
    });
    return sendSuccess(res, { message: 'Leave decision recorded', data: updated });
  } catch (err) {
    return next(err);
  }
};

const listAssignedHostels = async (req, res, next) => {
  try {
    const warden = await getWardenContext(req.user.id);
    const hostelIds = warden.assignedHostelIds || [];
    const hostelWhere = { deletedAt: null, ...(hostelIds.length ? { id: { in: hostelIds } } : {}) };

    const [hostels, blocks, rooms] = await Promise.all([
      prisma.hostel.findMany({ where: hostelWhere, take: 100 }),
      prisma.hostelBlock.findMany({
        where: { deletedAt: null, ...(hostelIds.length ? { hostelId: { in: hostelIds } } : {}) },
        take: 200,
      }),
      prisma.hostelRoom.findMany({
        where: { deletedAt: null, ...(hostelIds.length ? { hostelId: { in: hostelIds } } : {}) },
        take: 500,
      }),
    ]);

    return sendSuccess(res, { data: { hostels, blocks, rooms } });
  } catch (err) {
    return next(err);
  }
};

const listAssignedStudents = async (req, res, next) => {
  try {
    const warden = await getWardenContext(req.user.id);
    const hostelIds = warden.assignedHostelIds || [];
    const rows = await prisma.student.findMany({
      where: {
        deletedAt: null,
        ...(hostelIds.length
          ? { hostelAllocations: { some: { hostelId: { in: hostelIds }, status: 'ACTIVE' } } }
          : {}),
      },
      take: 1000,
    });
    return sendSuccess(res, { data: rows });
  } catch (err) {
    return next(err);
  }
};

const recordMovement = async (req, res, next) => {
  try {
    const warden = await getWardenContext(req.user.id);
    const typeMap = {
      'Check-in': 'CHECK_IN',
      'Check-out': 'CHECK_OUT',
      'Late Return': 'LATE_RETURN',
    };
    const movementType = typeMap[req.body.type] || String(req.body.type || 'CHECK_OUT').toUpperCase().replace('-', '_');

    const record = await prisma.hostelMovementRecord.create({
      data: {
        studentId: req.body.studentId,
        wardenId: warden.id,
        movementType,
        remarks: req.body.remarks || null,
      },
      include: { student: true },
    });

    await recordAudit({
      userId: req.user?.id,
      action: 'RECORD_HOSTEL_MOVEMENT',
      entity: 'HostelMovementRecord',
      entityId: record.id,
      details: {
        studentId: record.studentId,
        studentName: record.student?.fullName,
        movementType: record.movementType,
        remarks: record.remarks,
      },
      ipAddress: req.ip,
    });

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Movement recorded',
      data: {
        ...record,
        studentName: record.student?.fullName || '',
        type: req.body.type || record.movementType,
        timestamp: record.recordedAt,
      },
    });
  } catch (err) {
    return next(err);
  }
};

const listMovements = async (req, res, next) => {
  try {
    const rows = await prisma.hostelMovementRecord.findMany({
      take: 200,
      orderBy: { recordedAt: 'desc' },
      include: { student: true },
    });
    const labelMap = {
      CHECK_IN: 'Check-in',
      CHECK_OUT: 'Check-out',
      LATE_RETURN: 'Late Return',
    };
    return sendSuccess(res, {
      data: rows.map((r) => ({
        ...r,
        studentName: r.student?.fullName || '',
        registerNumber: r.student?.registerNumber || '',
        type: labelMap[r.movementType] || r.movementType,
        timestamp: r.recordedAt,
      })),
    });
  } catch (err) {
    return next(err);
  }
};

const deleteMovement = async (req, res, next) => {
  try {
    await getWardenContext(req.user.id);
    const existing = await prisma.hostelMovementRecord.findUnique({
      where: { id: req.params.id },
    });
    if (!existing) {
      throw new NotFoundError('Movement record not found');
    }
    await prisma.hostelMovementRecord.delete({ where: { id: req.params.id } });
    await recordAudit({
      userId: req.user?.id,
      action: 'DELETE_HOSTEL_MOVEMENT',
      entity: 'HostelMovementRecord',
      entityId: existing.id,
      details: { studentId: existing.studentId, movementType: existing.movementType },
      ipAddress: req.ip,
    });
    return sendSuccess(res, { message: 'Movement record deleted' });
  } catch (err) {
    return next(err);
  }
};

module.exports = {
  getWardenDashboard,
  listWardenLeaves,
  actOnWardenLeave,
  listAssignedHostels,
  listAssignedStudents,
  recordMovement,
  listMovements,
  deleteMovement,
};
