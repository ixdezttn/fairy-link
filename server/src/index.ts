import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import type { Balance, CharacterDef } from '@shared/types';
import { generateRoomCode, normalizeRoomCode, type ClientMessage, type ServerMessage } from '@shared/protocol';
import { BattleRoom } from './rooms/BattleRoom';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const configDir = path.resolve(__dirname, '../../client/public/config');
const distDir = path.resolve(__dirname, '../../client/dist');

const balance: Balance = JSON.parse(fs.readFileSync(path.join(configDir, 'balance.json'), 'utf8'));
const characters: CharacterDef[] = JSON.parse(fs.readFileSync(path.join(configDir, 'characters.json'), 'utf8'));

const PORT = Number(process.env.PORT || 2567);
const rooms = new Map<string, BattleRoom>();

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.woff2': 'font/woff2',
};

const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.svg']);

function createUniqueCode(): string {
  for (let i = 0; i < 100; i++) {
    const code = generateRoomCode();
    if (!rooms.has(code)) return code;
  }
  throw new Error('Unable to allocate room code');
}

function serveStaticFile(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): boolean {
  if (!fs.existsSync(distDir)) return false;

  const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const safePath = path.resolve(distDir, relPath);
  if (!safePath.startsWith(distDir)) return false;

  let target = safePath;
  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    // 若請求的是資源副檔名但不存在則回 404，否則回 index.html
    if (path.extname(relPath)) return false;
    target = path.join(distDir, 'index.html');
    if (!fs.existsSync(target)) return false;
  }

  const ext = path.extname(target).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const cacheControl = target.includes(`${path.sep}assets${path.sep}`)
    ? 'public, max-age=31536000, immutable'
    : 'no-cache';

  const raw = fs.readFileSync(target);
  const acceptEnc = String(req.headers['accept-encoding'] || '');
  if (COMPRESSIBLE.has(ext) && raw.length > 1024 && acceptEnc.includes('gzip')) {
    const gz = zlib.gzipSync(raw);
    res.writeHead(200, {
      'Content-Type': mime,
      'Content-Encoding': 'gzip',
      'Cache-Control': cacheControl,
      Vary: 'Accept-Encoding',
    });
    res.end(gz);
    return true;
  }

  res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': cacheControl,
  });
  res.end(raw);
  return true;
}

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }

  if (serveStaticFile(req, res, decodeURIComponent(url.pathname))) {
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

const wss = new WebSocketServer({ server });

function sendError(ws: WebSocket, code: string, message: string): void {
  const payload: ServerMessage = { type: 'error_msg', code, message };
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(payload));
}

wss.on('connection', (ws, req) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const action = url.searchParams.get('action') || 'join'; // 'create' | 'join'
  const sessionId = url.searchParams.get('sessionId') || `s_${Math.random().toString(36).slice(2, 10)}`;
  const nickname = url.searchParams.get('nickname') || 'Guest';
  const heroId = url.searchParams.get('heroId') || characters[0].id;

  let room: BattleRoom | undefined;

  if (action === 'create') {
    const code = createUniqueCode();
    room = new BattleRoom(code, balance, characters, (c) => rooms.delete(c));
    rooms.set(code, room);
  } else {
    const code = normalizeRoomCode(url.searchParams.get('code') || '');
    room = rooms.get(code);
    if (!room) {
      sendError(ws, 'ROOM_NOT_FOUND', 'Room not found');
      ws.close();
      return;
    }
    const check = room.canJoin(sessionId);
    if (!check.ok) {
      sendError(ws, check.code, check.message);
      ws.close();
      return;
    }
  }

  const targetRoom = room;
  targetRoom.addOrReconnectPlayer(sessionId, nickname, heroId, ws);

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(String(raw)) as ClientMessage;
      if (msg && typeof msg.type === 'string') {
        targetRoom.handleMessage(sessionId, msg);
      }
    } catch {
      // ignore malformed messages
    }
  });

  ws.on('close', () => {
    targetRoom.handleDisconnect(sessionId, ws);
  });
});

// 定期清理閒置超過 10 分鐘的空房間
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    if (room.isExpired(now)) {
      room.dispose();
      rooms.delete(code);
    }
  }
}, 60_000);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[Fairy Link Server] listening on http://0.0.0.0:${PORT}`);
});
