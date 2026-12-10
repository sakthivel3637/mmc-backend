const { prisma } = require('../config/database');
const { BadRequestError } = require('../utils/errors');

const PERMISSION_MODULES = [
  { key: 'dashboard', label: 'Dashboard', actions: ['view'] },
  { key: 'students', label: 'Students', actions: ['view', 'create', 'edit', 'delete'] },
  { key: 'parents', label: 'Parents', actions: ['view', 'create', 'edit', 'delete'] },
  { key: 'wardens', label: 'Wardens', actions: ['view', 'create', 'edit', 'delete'] },
  { key: 'masters', label: 'Academic & Hostel Masters', actions: ['view', 'create', 'edit', 'delete'] },
  { key: 'attendance', label: 'Attendance', actions: ['view', 'create', 'edit'] },
  { key: 'timetable', label: 'Timetable', actions: ['view', 'create', 'edit', 'delete'] },
  { key: 'leaves', label: 'Leave Management', actions: ['view', 'create', 'edit', 'approve'] },
  { key: 'reports', label: 'Reports', actions: ['view'] },
  { key: 'settings', label: 'System Settings', actions: ['view', 'edit'] },
  { key: 'auditLogs', label: 'Audit Logs', actions: ['view', 'export'] },
  { key: 'userManagement', label: 'User Management', actions: ['view', 'create', 'edit', 'delete'] },
  { key: 'rolePermissions', label: 'Role & Permissions', actions: ['view', 'edit'] },
];

const DEFAULT_ROLE_PERMISSIONS = {
  ADMIN: {
    dashboard: { view: true },
    students: { view: true, create: true, edit: true, delete: true },
    parents: { view: true, create: true, edit: true, delete: true },
    wardens: { view: true, create: true, edit: true, delete: true },
    masters: { view: true, create: true, edit: true, delete: true },
    attendance: { view: true, create: true, edit: true },
    timetable: { view: true, create: true, edit: true, delete: true },
    leaves: { view: true, create: true, edit: true, approve: true },
    reports: { view: true },
    settings: { view: true, edit: true },
    auditLogs: { view: true, export: true },
    userManagement: { view: true, create: true, edit: true, delete: true },
    rolePermissions: { view: true, edit: true },
  },
  WARDEN: {
    dashboard: { view: true },
    students: { view: true, create: false, edit: false, delete: false },
    parents: { view: true, create: false, edit: false, delete: false },
    wardens: { view: false, create: false, edit: false, delete: false },
    masters: { view: false, create: false, edit: false, delete: false },
    attendance: { view: true, create: false, edit: false },
    timetable: { view: true, create: false, edit: false, delete: false },
    leaves: { view: true, create: false, edit: true, approve: true },
    reports: { view: true },
    settings: { view: false, edit: false },
    auditLogs: { view: false, export: false },
    userManagement: { view: false, create: false, edit: false, delete: false },
    rolePermissions: { view: false, edit: false },
  },
  PARENT: {
    dashboard: { view: true },
    students: { view: true, create: false, edit: false, delete: false },
    parents: { view: false, create: false, edit: false, delete: false },
    wardens: { view: false, create: false, edit: false, delete: false },
    masters: { view: false, create: false, edit: false, delete: false },
    attendance: { view: true, create: false, edit: false },
    timetable: { view: true, create: false, edit: false, delete: false },
    leaves: { view: true, create: false, edit: false, approve: true },
    reports: { view: false },
    settings: { view: false, edit: false },
    auditLogs: { view: false, export: false },
    userManagement: { view: false, create: false, edit: false, delete: false },
    rolePermissions: { view: false, edit: false },
  },
  STUDENT: {
    dashboard: { view: true },
    students: { view: false, create: false, edit: false, delete: false },
    parents: { view: false, create: false, edit: false, delete: false },
    wardens: { view: false, create: false, edit: false, delete: false },
    masters: { view: false, create: false, edit: false, delete: false },
    attendance: { view: true, create: false, edit: false },
    timetable: { view: true, create: false, edit: false, delete: false },
    leaves: { view: true, create: true, edit: true, approve: false },
    reports: { view: false },
    settings: { view: false, edit: false },
    auditLogs: { view: false, export: false },
    userManagement: { view: false, create: false, edit: false, delete: false },
    rolePermissions: { view: false, edit: false },
  },
};

const ROLE_PERMISSIONS_KEY = 'role_permissions';

const mergeWithDefaults = (stored = {}) => {
  const result = {};
  for (const [roleCode, defaultModules] of Object.entries(DEFAULT_ROLE_PERMISSIONS)) {
    const storedRole = stored?.[roleCode] || {};
    result[roleCode] = {};
    for (const [modKey, defaultActions] of Object.entries(defaultModules)) {
      result[roleCode][modKey] = {
        ...defaultActions,
        ...(storedRole[modKey] || {}),
      };
    }
  }
  return result;
};

const getRolePermissionsMap = async () => {
  const row = await prisma.systemSetting.findUnique({ where: { key: ROLE_PERMISSIONS_KEY } });
  return mergeWithDefaults(row?.value || {});
};

const getPermissionsForRole = async (roleCode) => {
  const code = String(roleCode || '').toUpperCase();
  const map = await getRolePermissionsMap();
  return map[code] || {};
};

const updatePermissionsForRole = async (roleCode, permissions) => {
  const code = String(roleCode || '').toUpperCase();
  if (!DEFAULT_ROLE_PERMISSIONS[code]) {
    throw new BadRequestError(`Invalid role code: ${roleCode}`);
  }

  const currentMap = await getRolePermissionsMap();
  const nextRolePerms = {};
  for (const mod of PERMISSION_MODULES) {
    nextRolePerms[mod.key] = {};
    for (const action of mod.actions) {
      nextRolePerms[mod.key][action] = Boolean(permissions?.[mod.key]?.[action]);
    }
  }

  // Ensure ADMIN cannot lock itself out of core administration
  if (code === 'ADMIN') {
    nextRolePerms.settings = { view: true, edit: true };
    nextRolePerms.rolePermissions = { view: true, edit: true };
    nextRolePerms.userManagement = {
      ...nextRolePerms.userManagement,
      view: true,
      create: true,
      edit: true,
    };
  }

  const updatedMap = {
    ...currentMap,
    [code]: nextRolePerms,
  };

  await prisma.systemSetting.upsert({
    where: { key: ROLE_PERMISSIONS_KEY },
    update: { value: updatedMap, category: 'security' },
    create: { key: ROLE_PERMISSIONS_KEY, category: 'security', value: updatedMap },
  });

  return nextRolePerms;
};

module.exports = {
  PERMISSION_MODULES,
  DEFAULT_ROLE_PERMISSIONS,
  getRolePermissionsMap,
  getPermissionsForRole,
  updatePermissionsForRole,
};
