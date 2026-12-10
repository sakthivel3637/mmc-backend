const http = require('http');
const app = require('./app');
const config = require('./config/env');
const { initSocket } = require('./sockets');

const server = http.createServer(app);
initSocket(server);

server.listen(config.port, () => {
  console.log(`Madurai Medical College API running on http://localhost:${config.port}`);
});
