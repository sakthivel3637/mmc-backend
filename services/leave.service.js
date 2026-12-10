const { prisma } = require('../config/database');
const { BadRequestError, ForbiddenError, NotFoundError, ConflictError } = require('../utils/errors');
const { notifyUser, notifyRole } = require('./notification.service');
const { recordAudit } = require('./audit.service');

const STATUS_LABEL = {
  DRAFT: 'Draft',
  PENDING_PARENT_APPROVAL: 'Pending Parent Approval',
  PARENT_APPROVED: 'Parent Approved',
  PARENT_REJECTED: 'Parent Rejected',
  PENDING_WARDEN_APPROVAL: 'Pending Warden Approval',
  WARDEN_APPROVED: 'Warden Approved',
  WARDEN_REJECTED: 'Warden Rejected',
  LEAVE_GRANTED: 'Leave Granted',
  CANCELLED: 'Cancelled',
  COMPLETED: 'Completed',
};

const LABEL_TO_STATUS = Object.fromEntries(
  Object.entries(STATUS_LABEL).map(([k, v]) => [v, k])
);

const ACTIVE_ENUM_STATUSES = [
  'PENDING_PARENT_APPROVAL',
  'PARENT_APPROVED',
  'PENDING_WARDEN_APPROVAL',
  'WARDEN_APPROVED',
  'LEAVE_GRANTED',
];

const formatLeave = (l) => {
  if (!l) return null;
  const activeAlloc = (l.student?.hostelAllocations || [])[0] || null;
  const history = l.approvalHistory || [];
  const parentEntry = history.find((h) => h.action === 'PARENT_APPROVED' || h.action === 'PARENT_REJECTED');
  const wardenEntry = history.find((h) => h.action === 'WARDEN_APPROVED' || h.action === 'WARDEN_REJECTED');

  let parentDecision = 'Pending';
  if (parentEntry?.action === 'PARENT_APPROVED' || ['PENDING_WARDEN_APPROVAL', 'WARDEN_APPROVED', 'WARDEN_REJECTED', 'LEAVE_GRANTED'].includes(l.status)) {
    parentDecision = 'Approved';
  } else if (parentEntry?.action === 'PARENT_REJECTED' || l.status === 'PARENT_REJECTED') {
    parentDecision = 'Rejected';
  }

  let wardenDecision = 'Pending';
  if (wardenEntry?.action === 'WARDEN_APPROVED' || l.status === 'LEAVE_GRANTED') {
    wardenDecision = 'Approved';
  } else if (wardenEntry?.action === 'WARDEN_REJECTED' || l.status === 'WARDEN_REJECTED') {
    wardenDecision = 'Rejected';
  }

  return {
    ...l,
    studentName: l.student?.fullName || '',
    registerNumber: l.student?.registerNumber || '',
    roomNumber: activeAlloc?.room?.roomNumber || '',
    leaveTypeName: l.leaveType?.name || 'Leave',
    leaveCategory: l.leaveType?.name || 'Leave',
    startDate: l.startDate ? l.startDate.toISOString().slice(0, 10) : '',
    endDate: l.endDate ? l.endDate.toISOString().slice(0, 10) : '',
    status: STATUS_LABEL[l.status] || l.status,
    parentDecision,
    parentComments: parentEntry?.comments || '',
    wardenDecision,
    wardenComments: wardenEntry?.comments || '',
    history: history.map((h) => ({
      ...h,
      actorName: h.actor?.fullName || h.actorRole,
    })),
  };
};

const calcDays = (startDate, endDate) => {
  const s = new Date(startDate);
  const e = new Date(endDate);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) {
    throw new BadRequestError('Invalid start or end date');
  }
  return Math.floor((e - s) / (1000 * 60 * 60 * 24)) + 1;
};

const submitLeave = async ({ user, student, payload }) => {
  const { leaveTypeId, leaveCategory, startDate, endDate, reason, contactDuringLeave, destination, documentUrl = null } = payload;
  const numberOfDays = calcDays(startDate, endDate);
  const sDate = new Date(startDate);
  const eDate = new Date(endDate);

  const existingLeaves = await prisma.leaveApplication.findMany({
    where: {
      studentId: student.id,
      status: { in: ACTIVE_ENUM_STATUSES },
    },
  });
  const overlaps = existingLeaves.some((l) => !(eDate < l.startDate || sDate > l.endDate));
  if (overlaps) {
    throw new ConflictError('You already have an active or pending leave overlapping these dates');
  }

  let leaveType = leaveTypeId
    ? await prisma.leaveType.findUnique({ where: { id: leaveTypeId } })
    : null;
  if (!leaveType && leaveCategory) {
    leaveType = await prisma.leaveType.findFirst({
      where: { name: { contains: leaveCategory, mode: 'insensitive' }, deletedAt: null },
    });
  }
  if (!leaveType) {
    leaveType = await prisma.leaveType.findFirst({ where: { deletedAt: null } });
  }
  if (!leaveType) throw new BadRequestError('Leave type not found');

  const ref = `MMC-LV-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;

  const created = await prisma.$transaction(async (tx) => {
    const app = await tx.leaveApplication.create({
      data: {
        referenceNumber: ref,
        studentId: student.id,
        leaveTypeId: leaveType.id,
        startDate: sDate,
        endDate: eDate,
        numberOfDays,
        reason,
        contactDuringLeave: contactDuringLeave || student.phone,
        destination: destination || '',
        status: 'PENDING_PARENT_APPROVAL',
      },
    });

    if (documentUrl) {
      await tx.leaveAttachment.create({
        data: {
          leaveApplicationId: app.id,
          fileName: documentUrl.split('/').pop() || 'attachment',
          fileUrl: documentUrl,
        },
      });
    }

    await tx.leaveApprovalHistory.create({
      data: {
        leaveApplicationId: app.id,
        stage: 'Student Applied',
        action: 'SUBMITTED',
        actorUserId: user.id,
        actorRole: 'STUDENT',
        comments: reason,
      },
    });

    return tx.leaveApplication.findUnique({
      where: { id: app.id },
      include: { student: true, leaveType: true, approvalHistory: { include: { actor: true } } },
    });
  });

  // Notify linked parents
  const parentLinks = await prisma.parentStudent.findMany({
    where: { studentId: student.id },
    include: { parent: true },
  });
  for (const link of parentLinks) {
    if (link.parent?.userId) {
      await notifyUser({
        userId: link.parent.userId,
        email: link.parent.email,
        title: `Leave Approval Needed: ${student.fullName}`,
        message: `${student.fullName} applied for ${leaveType.name} (${startDate} to ${endDate}).`,
        type: 'leave_submitted',
        sendMail: true,
      });
    }
  }

  await recordAudit({
    userId: user.id,
    action: 'SUBMIT_LEAVE',
    entity: 'leave_applications',
    entityId: created.id,
  });

  return formatLeave(created);
};

const parentActOnLeave = async ({ user, parent, leaveId, decision, comments = '' }) => {
  const leave = await prisma.leaveApplication.findUnique({
    where: { id: leaveId },
    include: { student: true, leaveType: true },
  });
  if (!leave) throw new NotFoundError('Leave application not found');

  const link = await prisma.parentStudent.findFirst({
    where: { parentId: parent.id, studentId: leave.studentId },
  });
  if (!link) throw new ForbiddenError('You are not authorized to act on this student leave');
  if (leave.status !== 'PENDING_PARENT_APPROVAL') {
    throw new BadRequestError(`Leave is already in status: ${STATUS_LABEL[leave.status] || leave.status}`);
  }

  const isApprove = decision === 'approve';
  const nextStatus = isApprove ? 'PENDING_WARDEN_APPROVAL' : 'PARENT_REJECTED';

  const updated = await prisma.$transaction(async (tx) => {
    await tx.leaveApplication.update({
      where: { id: leave.id },
      data: {
        status: nextStatus,
        parentActionAt: new Date(),
      },
    });

    await tx.leaveApprovalHistory.create({
      data: {
        leaveApplicationId: leave.id,
        stage: 'Parent Review',
        action: isApprove ? 'PARENT_APPROVED' : 'PARENT_REJECTED',
        actorUserId: user.id,
        actorRole: 'PARENT',
        comments: comments || (isApprove ? 'Approved by parent' : 'Rejected by parent'),
      },
    });

    if (isApprove) {
      await tx.leaveApprovalHistory.create({
        data: {
          leaveApplicationId: leave.id,
          stage: 'Forwarded to Warden',
          action: 'FORWARDED_TO_WARDEN',
          actorUserId: user.id,
          actorRole: 'PARENT',
          comments: 'Awaiting hostel warden approval',
        },
      });
    }

    return tx.leaveApplication.findUnique({
      where: { id: leave.id },
      include: { student: true, leaveType: true, approvalHistory: { include: { actor: true } } },
    });
  });

  if (leave.student?.userId) {
    await notifyUser({
      userId: leave.student.userId,
      email: leave.student.email,
      title: isApprove ? 'Parent Approved Leave — Forwarded to Warden' : 'Leave Rejected by Parent',
      message: `Your leave ${leave.referenceNumber} was ${isApprove ? 'approved by your parent and sent to the Warden' : 'rejected by your parent'}.`,
      type: 'leave_parent_decision',
      sendMail: true,
    });
  }

  if (isApprove) {
    const activeAlloc = await prisma.hostelAllocation.findFirst({
      where: { studentId: leave.studentId, status: 'ACTIVE' },
    });
    if (activeAlloc) {
      const wardenAssignments = await prisma.wardenHostelAssignment.findMany({
        where: { hostelId: activeAlloc.hostelId, isActive: true },
        include: { warden: true },
      });
      for (const wa of wardenAssignments) {
        if (wa.warden?.userId) {
          await notifyUser({
            userId: wa.warden.userId,
            email: wa.warden.email,
            title: `Final Leave Approval Pending: ${leave.student.fullName}`,
            message: `Parent approved leave ${leave.referenceNumber}. Please review.`,
            type: 'leave_warden_pending',
            sendMail: true,
          });
        }
      }
    }
  }

  return formatLeave(updated);
};

const wardenActOnLeave = async ({ user, warden, leaveId, decision, comments = '' }) => {
  const leave = await prisma.leaveApplication.findUnique({
    where: { id: leaveId },
    include: { student: true, leaveType: true },
  });
  if (!leave) throw new NotFoundError('Leave application not found');
  if (leave.status !== 'PENDING_WARDEN_APPROVAL') {
    throw new BadRequestError(`Leave is not awaiting warden approval (current: ${STATUS_LABEL[leave.status] || leave.status})`);
  }

  const isApprove = decision === 'approve';
  const nextStatus = isApprove ? 'LEAVE_GRANTED' : 'WARDEN_REJECTED';

  const updated = await prisma.$transaction(async (tx) => {
    await tx.leaveApplication.update({
      where: { id: leave.id },
      data: {
        status: nextStatus,
        wardenActionAt: new Date(),
        ...(isApprove ? { grantedAt: new Date() } : {}),
      },
    });

    await tx.leaveApprovalHistory.create({
      data: {
        leaveApplicationId: leave.id,
        stage: 'Warden Final Review',
        action: isApprove ? 'WARDEN_APPROVED' : 'WARDEN_REJECTED',
        actorUserId: user.id,
        actorRole: 'WARDEN',
        comments: comments || (isApprove ? 'Leave granted by warden' : 'Rejected by warden'),
      },
    });

    return tx.leaveApplication.findUnique({
      where: { id: leave.id },
      include: { student: true, leaveType: true, approvalHistory: { include: { actor: true } } },
    });
  });

  if (leave.student?.userId) {
    await notifyUser({
      userId: leave.student.userId,
      email: leave.student.email,
      title: isApprove ? 'Leave Granted' : 'Leave Rejected by Warden',
      message: `Your leave ${leave.referenceNumber} has been ${isApprove ? 'GRANTED' : 'REJECTED'} by Warden ${warden.fullName}.`,
      type: 'leave_final_decision',
      sendMail: true,
    });
  }

  if (isApprove) {
    await notifyRole({
      role: 'admin',
      title: `Leave Granted: ${leave.student?.fullName || 'Student'}`,
      message: `Warden ${warden.fullName} granted leave ${leave.referenceNumber} for ${leave.student?.fullName || 'student'}.`,
      type: 'leave_granted',
      meta: { leaveId: leave.id, referenceNumber: leave.referenceNumber, studentId: leave.studentId },
    });
  }

  return formatLeave(updated);
};

const cancelLeaveByStudent = async ({ user, student, leaveId }) => {
  const leave = await prisma.leaveApplication.findUnique({ where: { id: leaveId } });
  if (!leave || leave.studentId !== student.id) throw new NotFoundError('Leave application not found');
  if (['CANCELLED', 'PARENT_REJECTED', 'WARDEN_REJECTED'].includes(leave.status)) {
    throw new BadRequestError('Leave cannot be cancelled in its current status');
  }

  const updated = await prisma.$transaction(async (tx) => {
    await tx.leaveApplication.update({
      where: { id: leave.id },
      data: { status: 'CANCELLED' },
    });
    await tx.leaveCancellation.upsert({
      where: { leaveApplicationId: leave.id },
      update: { cancelledByUserId: user.id, reason: 'Cancelled by student' },
      create: { leaveApplicationId: leave.id, cancelledByUserId: user.id, reason: 'Cancelled by student' },
    });
    await tx.leaveApprovalHistory.create({
      data: {
        leaveApplicationId: leave.id,
        stage: 'Student Cancellation',
        action: 'CANCELLED',
        actorUserId: user.id,
        actorRole: 'STUDENT',
        comments: 'Cancelled by student',
      },
    });
    return tx.leaveApplication.findUnique({
      where: { id: leave.id },
      include: { student: true, leaveType: true, approvalHistory: { include: { actor: true } } },
    });
  });

  return formatLeave(updated);
};

const adminOverrideLeave = async ({ user, leaveId, status, comments = '' }) => {
  const leave = await prisma.leaveApplication.findUnique({ where: { id: leaveId } });
  if (!leave) throw new NotFoundError('Leave application not found');

  const enumStatus = LABEL_TO_STATUS[status] || String(status).toUpperCase().replace(/\s+/g, '_');

  const updated = await prisma.$transaction(async (tx) => {
    await tx.leaveApplication.update({
      where: { id: leave.id },
      data: {
        status: enumStatus,
        overrideByUserId: user.id,
        overrideReason: comments,
        ...(enumStatus === 'LEAVE_GRANTED' ? { grantedAt: new Date() } : {}),
      },
    });
    await tx.leaveApprovalHistory.create({
      data: {
        leaveApplicationId: leave.id,
        stage: 'Admin Override',
        action: 'ADMIN_OVERRIDE',
        actorUserId: user.id,
        actorRole: 'ADMIN',
        comments: comments || `Overridden to ${status}`,
      },
    });
    return tx.leaveApplication.findUnique({
      where: { id: leave.id },
      include: { student: true, leaveType: true, approvalHistory: { include: { actor: true } } },
    });
  });

  await recordAudit({
    userId: user.id,
    action: 'ADMIN_LEAVE_OVERRIDE',
    entity: 'leave_applications',
    entityId: leave.id,
    details: { status: enumStatus, comments },
  });

  return formatLeave(updated);
};

module.exports = {
  submitLeave,
  parentActOnLeave,
  wardenActOnLeave,
  cancelLeaveByStudent,
  adminOverrideLeave,
  formatLeave,
};
