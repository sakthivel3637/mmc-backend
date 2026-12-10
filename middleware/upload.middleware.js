const multer = require('multer');
const path = require('path');
const fs = require('fs');
const config = require('../config/env');
const { BadRequestError } = require('../utils/errors');

const ensureDir = (dirPath) => {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
};

const createStorage = (subFolder = 'general') => {
  return multer.diskStorage({
    destination: (req, file, cb) => {
      const target = path.resolve(__dirname, '..', config.upload.dir, subFolder);
      ensureDir(target);
      cb(null, target);
    },
    filename: (req, file, cb) => {
      const safeExt = path.extname(file.originalname).toLowerCase();
      const unique = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
      cb(null, `${unique}${safeExt}`);
    },
  });
};

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  'text/csv',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

const fileFilter = (req, file, cb) => {
  if (ALLOWED_MIME_TYPES.has(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new BadRequestError(`Unsupported file type: ${file.mimetype}`), false);
  }
};

const createUploader = (subFolder = 'general') =>
  multer({
    storage: createStorage(subFolder),
    limits: { fileSize: config.upload.maxFileSizeBytes },
    fileFilter,
  });

module.exports = { createUploader };
