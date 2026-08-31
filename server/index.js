import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import express from 'express';
import { Server } from 'socket.io';
import { attachSockets } from './socket.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const CLIENT_DIST = path.join(__dirname, '..', 'client', 'dist');

const app = express();
app.disable('x-powered-by');

app.get('/healthz', (req, res) => {
  res.json({ ok: true, uptime: process.uptime() });
});

// In production the built client is served by this same process, which is what
// makes the app a single Railway service.
if (fs.existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST, { maxAge: '1h', index: 'index.html' }));
  app.get(/^\/(?!socket\.io|healthz).*/, (req, res) => {
    res.sendFile(path.join(CLIENT_DIST, 'index.html'));
  });
} else {
  app.get('/', (req, res) => {
    res
      .status(503)
      .type('text/plain')
      .send('The client has not been built yet. Run `npm run build`, or use `npm run dev`.');
  });
}

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: process.env.CORS_ORIGIN || true, credentials: true },
  pingTimeout: 20_000,
});

const store = attachSockets(io);
const sweeper = setInterval(() => store.sweep(), 5 * 60 * 1000);
sweeper.unref();

server.listen(PORT, () => {
  console.log(`Big Two server listening on port ${PORT}`);
});

function shutdown(signal) {
  console.log(`${signal} received, shutting down.`);
  io.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

export { app, server, io, store };
