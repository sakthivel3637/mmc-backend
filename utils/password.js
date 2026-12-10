const bcrypt = require('bcryptjs');

const SALT_ROUNDS = 10;

const hashPassword = async (plainText) => bcrypt.hash(plainText, SALT_ROUNDS);
const comparePassword = async (plainText, hash) => bcrypt.compare(plainText, hash);

module.exports = { hashPassword, comparePassword };
