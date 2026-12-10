const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

const rawClientUrl = process.env.CLIENT_URL || 'http://localhost:5173';
const clientUrls = rawClientUrl
  .split(',')
  .map((u) => u.trim().replace(/\/+$/, ''))
  .filter(Boolean);

module.exports = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || 'development',
  clientUrl: clientUrls[0] || 'http://localhost:5173',
  clientUrls,
  jwt: {
    secret: process.env.JWT_SECRET || 'dev-mmc-jwt-secret-change-in-production',
    expiresIn: process.env.JWT_EXPIRES_IN || '1d',
    resetSecret: process.env.JWT_RESET_SECRET || 'dev-mmc-reset-secret-change-in-production',
    resetExpiresIn: process.env.JWT_RESET_EXPIRES_IN || '15m',
  },
  smtp: {
    enabled: process.env.ENABLE_EMAIL_NOTIFICATIONS === 'true',
    host: process.env.SMTP_HOST || 'smtp.ethereal.email',
    port: Number(process.env.SMTP_PORT) || 587,
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.EMAIL_FROM || 'Madurai Medical College <noreply@mmc.edu.in>',
  },
  upload: {
    dir: process.env.UPLOAD_DIR || 'uploads',
    maxFileSizeBytes: (Number(process.env.MAX_FILE_SIZE_MB) || 5) * 1024 * 1024,
  },
};
