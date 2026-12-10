const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const config = require('../config/env');

let io = null;

const initSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: config.clientUrls,
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error('Unauthorized socket connection'));
    try {
      const decoded = jwt.verify(token, config.jwt.secret);
      socket.user = decoded;
      return next();
    } catch (err) {
      return next(new Error('Invalid socket token'));
    }
  });

  io.on('connection', (socket) => {
    const { id, role } = socket.user;
    if (id) socket.join(`user:${id}`);
    if (role) socket.join(`role:${String(role).toLowerCase()}`);

    socket.on('disconnect', () => {});
  });

  return io;
};

const emitToUser = (userId, event, payload) => {
  if (io && userId) {
    io.to(`user:${userId}`).emit(event, payload);
  }
};

const emitToRole = (role, event, payload) => {
  if (io && role) {
    io.to(`role:${String(role).toLowerCase()}`).emit(event, payload);
  }
};

module.exports = { initSocket, emitToUser, emitToRole };
