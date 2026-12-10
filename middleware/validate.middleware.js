const { validationResult } = require('express-validator');
const { BadRequestError } = require('../utils/errors');

const validateRequest = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const formatted = errors.array().map((e) => ({
      field: e.path || e.param,
      message: e.msg,
    }));
    return next(new BadRequestError('Validation failed', formatted));
  }
  return next();
};

module.exports = { validateRequest };
