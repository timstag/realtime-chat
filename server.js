import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { Server } from 'socket.io';
import pino from 'pino';
import dotenv from 'dotenv';
import { z } from 'zod';

// Optional Redis scaling
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const USE_REDIS = process.env.USE_REDIS === 'true';
const REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6379';

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: process.env.CORS_ORIGIN || '*', methods: ['GET', 'POST'] },
  transports: ['websocket', 'polling'],
  pingInterval: 20000,
  pingTimeout: 25000
});

const log = pino({ level: process.env.LOG_LEVEL || 'info' });

app.use(helmet());
app.use(cors());
app.use(express.static(path.join(__dirname, 'public')));

// Health endpoint
app.get('/health', (_req, res) => res.json({ ok: true, ts: Date.now() }));

// Set up Redis adapter if requested
if (USE_REDIS) {
const pub = new Redis(REDIS_URL);
const sub = new Redis(REDIS_URL);
  pub.on('error', (e) => log.error(e, 'Redis pub error'));
  sub.on('error', (e) => log.error(e, 'Redis sub error'));
  await Promise.all([pub.connect?.(), sub.connect?.()].map(p => p?.catch(()=>{}))); // ioredis v5 compatibility
  io.adapter(createAdapter(pub, sub));
  log.info('Redis adapter enabled for Socket.IO');
}

// Basic in-memory presence (per instance)
const users = new Map(); // socketId -> {name, room}
const rooms = new Map(); // room -> Set(socketId)

// Message schema
const MessageSchema = z.object({
  room: z.string().min(1).max(64),
  text: z.string().min(1).max(2000),
  name: z.string().min(1).max(40)
});

const RATE_LIMIT = {
  WINDOW_MS: 3000,
  MAX_MSGS: 8
};
const msgTimestamps = new Map(); // socketId -> number[]

function rateLimited(socketId) {
  const now = Date.now();
  const arr = msgTimestamps.get(socketId) ?? [];
  const recent = arr.filter(ts => now - ts < RATE_LIMIT.WINDOW_MS);
  recent.push(now);
  msgTimestamps.set(socketId, recent);
  return recent.length > RATE_LIMIT.MAX_MSGS;
}

io.on('connection', (socket) => {
  log.info({ id: socket.id }, 'connected');

  socket.on('join', ({ name, room }) => {
    try {
      const clean = {
        name: String(name ?? '').slice(0, 40).trim() || 'anon',
        room: String(room ?? 'general').slice(0, 64).trim() || 'general'
      };
      users.set(socket.id, clean);
      if (!rooms.has(clean.room)) rooms.set(clean.room, new Set());
      rooms.get(clean.room).add(socket.id);
      socket.join(clean.room);
      socket.emit('joined', { you: clean.name, room: clean.room });
      socket.to(clean.room).emit('system', `${clean.name} joined ${clean.room}`);
      log.info({ id: socket.id, ...clean }, 'joined');
    } catch (e) {
      log.error(e);
      socket.emit('errorMsg', 'Failed to join room');
    }
  });

  socket.on('typing', (isTyping) => {
    const u = users.get(socket.id);
    if (!u) return;
    socket.to(u.room).emit('typing', { name: u.name, isTyping: !!isTyping });
  });

  socket.on('message', (payload) => {
    const u = users.get(socket.id);
    if (!u) return;
    if (rateLimited(socket.id)) {
      socket.emit('errorMsg', 'Rate limit exceeded. Slow down please.');
      return;
    }
    const parsed = MessageSchema.safeParse({ ...payload, name: u.name, room: u.room });
    if (!parsed.success) {
      socket.emit('errorMsg', 'Invalid message');
      return;
    }
    const msg = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      name: u.name,
      text: parsed.data.text,
      room: u.room,
      ts: Date.now()
    };
    io.to(u.room).emit('message', msg);
  });

  socket.on('disconnect', () => {
    const u = users.get(socket.id);
    if (u) {
      rooms.get(u.room)?.delete(socket.id);
      socket.to(u.room).emit('system', `${u.name} left`);
      if (rooms.get(u.room)?.size === 0) rooms.delete(u.room);
      users.delete(socket.id);
    }
    msgTimestamps.delete(socket.id);
    log.info({ id: socket.id }, 'disconnected');
  });
});

// Safety net
process.on('unhandledRejection', (reason) => {
  log.error({ reason }, 'unhandledRejection');
});
process.on('uncaughtException', (err) => {
  log.error({ err }, 'uncaughtException');
  process.exit(1);
});

server.listen(PORT, () => {
  log.info(`Server listening on http://localhost:${PORT}`);
  if (USE_REDIS) log.info('Scaling enabled with Redis adapter');
});
