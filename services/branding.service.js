const { prisma } = require('../config/database');

const DEFAULT_BRANDING = {
  institutionName: 'Madurai Medical College',
  shortName: 'MMC',
  subtitle: 'Student, Academic, Hostel & Leave Management System',
};

const DEFAULT_SETTINGS = {
  ...DEFAULT_BRANDING,
  address: '',
  minAttendancePercentage: 75,
  requireParentApprovalBeforeWarden: true,
};

/**
 * Normalize institution_profile JSON so legacy keys (name/code) and current keys
 * (institutionName/shortName/subtitle) resolve consistently.
 */
const normalizeSettings = (raw = {}) => {
  const source = raw && typeof raw === 'object' ? raw : {};
  return {
    ...DEFAULT_SETTINGS,
    ...source,
    institutionName: String(source.institutionName || source.name || DEFAULT_BRANDING.institutionName).trim(),
    shortName: String(source.shortName || source.code || DEFAULT_BRANDING.shortName).trim(),
    subtitle: String(source.subtitle || DEFAULT_BRANDING.subtitle).trim(),
  };
};

const getInstitutionSettings = async () => {
  const row = await prisma.systemSetting.findUnique({ where: { key: 'institution_profile' } });
  return normalizeSettings(row?.value);
};

const getPublicBranding = async () => {
  const settings = await getInstitutionSettings();
  return {
    institutionName: settings.institutionName,
    shortName: settings.shortName,
    subtitle: settings.subtitle,
  };
};

module.exports = {
  DEFAULT_BRANDING,
  DEFAULT_SETTINGS,
  normalizeSettings,
  getInstitutionSettings,
  getPublicBranding,
};
