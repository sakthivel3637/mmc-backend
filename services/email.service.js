const config = require('../config/env');

let transporter = null;

const getTransporter = () => {
  if (!config.smtp.enabled) return null;
  if (transporter) return transporter;
  if (!config.smtp.user || !config.smtp.pass) {
    return null;
  }
  // eslint-disable-next-line global-require
  const nodemailer = require('nodemailer');
  transporter = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: {
      user: config.smtp.user,
      pass: config.smtp.pass,
    },
  });
  return transporter;
};

/**
 * Sends an email when ENABLE_EMAIL_NOTIFICATIONS=true and SMTP is configured.
 */
const sendEmail = async ({ to, subject, html, text }) => {
  if (!config.smtp.enabled) {
    return { queued: false, disabled: true };
  }

  const mailer = getTransporter();
  if (!mailer) {
    return { queued: false, fallback: true };
  }

  const info = await mailer.sendMail({
    from: config.smtp.from,
    to,
    subject,
    text,
    html,
  });
  return { queued: true, messageId: info.messageId };
};

module.exports = { sendEmail };
