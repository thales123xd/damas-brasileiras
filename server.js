/*
 * Damas Brasil — servidor HTTP + WebSocket sem dependências externas.
 * - Serve o site estático (HTML/CSS/JS)
 * - Salas online por link, com estado autoritativo das regras e relógio no servidor
 * Uso: node server.js  (porta padrão 3000; defina PORT para alterar)
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const E = require('./js/engine.js');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = __dirname;
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_PAYLOAD = 64 * 1024;
const DISCONNECT_CLAIM_MS = Math.max(0, Number(process.env.CLAIM_MS || 8000));
const MIN_TIME_CONTROL = Math.max(1, Number(process.env.MIN_TIME_CONTROL || 60));
const ROOM_TTL_MS = 10 * 60 * 1000;

// ------------------------------------------------------------------ contas de jogadores
// Contas ficam salvas em data/accounts.json (ou no caminho de ACCOUNTS_FILE).
// Senhas nunca são gravadas em texto puro: scrypt com sal aleatório por conta.
const ACCOUNTS_FILE = process.env.ACCOUNTS_FILE
  ? path.resolve(process.env.ACCOUNTS_FILE)
  : path.join(ROOT, 'data', 'accounts.json');
const accounts = { users: {}, sessions: {} };
const NICKNAME_RE = /^[\p{L}\p{N}_-]{3,16}$/u;
const MAX_SESSIONS_PER_USER = 20;
const hasOwn = function (obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); };

function loadAccounts() {
  try {
    const data = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, 'utf8'));
    if (data && typeof data === 'object') {
      if (data.users && typeof data.users === 'object') accounts.users = data.users;
      if (data.sessions && typeof data.sessions === 'object') accounts.sessions = data.sessions;
    }
  } catch (e) { /* arquivo ainda não existe: começa sem contas */ }
}

function saveAccounts() {
  try {
    fs.mkdirSync(path.dirname(ACCOUNTS_FILE), { recursive: true });
    const tmp = ACCOUNTS_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(accounts, null, 2), 'utf8');
    fs.renameSync(tmp, ACCOUNTS_FILE);
  } catch (e) {
    console.error('Não foi possível salvar as contas:', e.message);
  }
}

function nickKey(nickname) { return String(nickname == null ? '' : nickname).trim().toLowerCase(); }
function cleanNickname(value) { return String(value == null ? '' : value).trim(); }
function validNickname(nickname) { return NICKNAME_RE.test(nickname); }
function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), salt, 64).toString('hex');
}
function publicAccount(user) {
  return { nickname: user.nickname, createdAt: user.createdAt };
}

function createSession(key) {
  const token = crypto.randomBytes(32).toString('hex');
  accounts.sessions[token] = { nick: key, createdAt: Date.now() };
  const mine = Object.keys(accounts.sessions).filter(function (t) { return accounts.sessions[t].nick === key; });
  if (mine.length > MAX_SESSIONS_PER_USER) {
    mine.sort(function (a, b) { return accounts.sessions[a].createdAt - accounts.sessions[b].createdAt; });
    mine.slice(0, mine.length - MAX_SESSIONS_PER_USER).forEach(function (t) { delete accounts.sessions[t]; });
  }
  saveAccounts();
  return token;
}

function resolveAccount(token) {
  if (typeof token !== 'string' || !token || token.length > 200) return null;
  if (!hasOwn(accounts.sessions, token)) return null;
  const sess = accounts.sessions[token];
  if (!sess || !hasOwn(accounts.users, sess.nick)) return null;
  const user = accounts.users[sess.nick];
  return { nickname: user.nickname, key: sess.nick };
}

function accountNicknameFromToken(token) {
  const acc = resolveAccount(token);
  return acc ? acc.nickname : null;
}

function apiJson(res, status, obj) {
  if (res.writableEnded) return;
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(JSON.stringify(obj));
}

function readJsonBody(req, cb) {
  const chunks = [];
  let size = 0;
  let done = false;
  function finish(err, body) {
    if (done) return;
    done = true;
    cb(err, body);
  }
  req.on('data', function (chunk) {
    if (done) return;
    size += chunk.length;
    if (size > 8 * 1024) { finish(new Error('too-large')); return; }
    chunks.push(chunk);
  });
  req.on('end', function () {
    if (done) return;
    try {
      const text = Buffer.concat(chunks).toString('utf8');
      const body = text ? JSON.parse(text) : {};
      finish(null, body);
    } catch (e) { finish(new Error('bad-json')); }
  });
  req.on('error', function () { finish(new Error('req-error')); });
}

function apiRegister(res, body) {
  const nickname = cleanNickname(body.nickname);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!validNickname(nickname)) {
    return apiJson(res, 400, { ok: false, code: 'apelido-invalido', message: 'Apelido inválido: use de 3 a 16 caracteres entre letras, números, _ ou -, sem espaços.' });
  }
  if (password.length < 4 || password.length > 72) {
    return apiJson(res, 400, { ok: false, code: 'senha-invalida', message: 'A senha precisa ter de 4 a 72 caracteres.' });
  }
  const key = nickKey(nickname);
  if (hasOwn(accounts.users, key)) {
    return apiJson(res, 409, { ok: false, code: 'apelido-em-uso', message: 'Esse apelido já está em uso. Faça login ou escolha outro.' });
  }
  const salt = crypto.randomBytes(16).toString('hex');
  accounts.users[key] = { nickname: nickname, salt: salt, hash: hashPassword(password, salt), createdAt: Date.now() };
  const token = createSession(key);
  apiJson(res, 200, { ok: true, token: token, nickname: nickname });
}

function apiLogin(res, body) {
  const nickname = cleanNickname(body.nickname);
  const password = typeof body.password === 'string' ? body.password : '';
  const key = nickKey(nickname);
  const user = key && hasOwn(accounts.users, key) ? accounts.users[key] : null;
  if (!user || password.length > 200) {
    // gasto equivalente para não revelar pelo tempo de resposta se o apelido existe
    hashPassword(password.slice(0, 72) || 'x', '00000000000000000000000000000000');
    return apiJson(res, 401, { ok: false, code: 'credenciais-invalidas', message: 'Apelido ou senha incorretos.' });
  }
  const attempt = Buffer.from(hashPassword(password, user.salt), 'hex');
  const stored = Buffer.from(user.hash, 'hex');
  const ok = attempt.length === stored.length && crypto.timingSafeEqual(attempt, stored);
  if (!ok) return apiJson(res, 401, { ok: false, code: 'credenciais-invalidas', message: 'Apelido ou senha incorretos.' });
  const token = createSession(key);
  apiJson(res, 200, { ok: true, token: token, nickname: user.nickname });
}

function apiLogout(res, body) {
  const token = typeof body.token === 'string' ? body.token : '';
  if (token && hasOwn(accounts.sessions, token)) {
    delete accounts.sessions[token];
    saveAccounts();
  }
  apiJson(res, 200, { ok: true });
}

function handleApi(req, res, pathname) {
  if (pathname === '/api/me') {
    if (req.method !== 'GET') return apiJson(res, 405, { ok: false, code: 'metodo-invalido', message: 'Método não permitido.' });
    const auth = String(req.headers.authorization || '');
    const token = auth.indexOf('Bearer ') === 0 ? auth.slice(7).trim() : '';
    const acc = resolveAccount(token);
    if (!acc) return apiJson(res, 401, { ok: false, code: 'nao-autenticado', message: 'Sessão expirada. Entre novamente.' });
    return apiJson(res, 200, { ok: true, nickname: acc.nickname });
  }
  if (pathname !== '/api/register' && pathname !== '/api/login' && pathname !== '/api/logout') {
    return apiJson(res, 404, { ok: false, code: 'nao-encontrado', message: 'Rota não encontrada.' });
  }
  if (req.method !== 'POST') return apiJson(res, 405, { ok: false, code: 'metodo-invalido', message: 'Método não permitido.' });
  readJsonBody(req, function (err, body) {
    if (err) {
      return apiJson(res, err.message === 'too-large' ? 413 : 400, { ok: false, code: 'requisicao-invalida', message: 'Não foi possível ler os dados enviados.' });
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) body = {};
    if (pathname === '/api/register') return apiRegister(res, body);
    if (pathname === '/api/login') return apiLogin(res, body);
    if (pathname === '/api/logout') return apiLogout(res, body);
    return apiJson(res, 404, { ok: false, code: 'nao-encontrado', message: 'Rota não encontrada.' });
  });
}

// ------------------------------------------------------------------ estáticos
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};
const STATIC_FILES = new Set([
  '/index.html', '/css/styles.css', '/js/engine.js', '/js/ai.js',
  '/js/ai-worker.js', '/js/analysis.js', '/js/audio.js', '/js/app.js'
]);

const server = http.createServer(function (req, res) {
  try {
    const url = new URL(req.url, 'http://localhost');
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.indexOf('/api/') === 0) { handleApi(req, res, pathname); return; }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', 'Allow': 'GET, HEAD' });
      res.end('Método não permitido');
      return;
    }
    if (pathname === '/') pathname = '/index.html';
    if (pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: true, rooms: rooms.size, now: Date.now() }));
      return;
    }
    if (!STATIC_FILES.has(pathname)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Não encontrado');
      return;
    }
    const filePath = path.join(ROOT, pathname);
    fs.readFile(filePath, function (err, data) {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Não encontrado');
        return;
      }
      const ext = path.extname(pathname);
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff'
      });
      if (req.method === 'HEAD') res.end();
      else res.end(data);
    });
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Erro interno');
  }
});

// ------------------------------------------------------------------ WebSocket (RFC 6455)
const clients = new Set();

class WSConn {
  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.fragmentOpcode = 0;
    this.closed = false;
    this.alive = true;
    this.roomCode = null;
    this.colorKey = null;
  }

  sendFrame(opcode, payload) {
    if (this.closed || !this.socket.writable) return;
    const len = payload.length;
    let header;
    if (len < 126) {
      header = Buffer.alloc(2);
      header[1] = len;
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    header[0] = 0x80 | opcode;
    try {
      this.socket.write(Buffer.concat([header, payload]));
    } catch (e) { /* socket pode ter fechado */ }
  }

  sendJSON(obj) {
    this.sendFrame(0x1, Buffer.from(JSON.stringify(obj), 'utf8'));
  }

  ping() {
    this.sendFrame(0x9, Buffer.alloc(0));
  }

  close(code, reason) {
    if (this.closed) return;
    const reasonBuf = reason ? Buffer.from(String(reason).slice(0, 100), 'utf8') : Buffer.alloc(0);
    const payload = Buffer.alloc(2 + reasonBuf.length);
    payload.writeUInt16BE(code || 1000, 0);
    reasonBuf.copy(payload, 2);
    this.sendFrame(0x8, payload);
    this.closed = true;
    try { this.socket.end(); } catch (e) {}
  }

  terminate() {
    this.closed = true;
    try { this.socket.destroy(); } catch (e) {}
  }
}

function wsAccept(key) {
  return crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
}

server.on('upgrade', function (req, socket) {
  let pathname = '';
  try { pathname = new URL(req.url, 'http://localhost').pathname; } catch (e) {}
  const key = req.headers['sec-websocket-key'];
  if (pathname !== '/ws' || !key || String(req.headers.upgrade || '').toLowerCase() !== 'websocket') {
    socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }
  const headers = [
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    'Sec-WebSocket-Accept: ' + wsAccept(key),
    '\r\n'
  ];
  socket.write(headers.join('\r\n'));
  socket.setNoDelay(true);
  const conn = new WSConn(socket);
  clients.add(conn);

  socket.on('data', function (chunk) { onSocketData(conn, chunk); });
  socket.on('error', function () { handleSocketGone(conn); });
  socket.on('close', function () { handleSocketGone(conn); });
});

function onSocketData(conn, chunk) {
  if (conn.closed) return;
  conn.alive = true;
  conn.buffer = conn.buffer.length ? Buffer.concat([conn.buffer, chunk]) : chunk;
  while (conn.buffer.length >= 2) {
    const b0 = conn.buffer[0];
    const b1 = conn.buffer[1];
    const fin = (b0 & 0x80) !== 0;
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let len = b1 & 0x7f;
    let offset = 2;
    if (len === 126) {
      if (conn.buffer.length < 4) return;
      len = conn.buffer.readUInt16BE(2);
      offset = 4;
    } else if (len === 127) {
      if (conn.buffer.length < 10) return;
      const big = conn.buffer.readBigUInt64BE(2);
      if (big > BigInt(MAX_PAYLOAD)) { conn.close(1009, 'Mensagem muito grande'); return; }
      len = Number(big);
      offset = 10;
    }
    if (len > MAX_PAYLOAD) { conn.close(1009, 'Mensagem muito grande'); return; }
    let maskKey = null;
    if (masked) {
      if (conn.buffer.length < offset + 4) return;
      maskKey = conn.buffer.subarray(offset, offset + 4);
      offset += 4;
    }
    if (conn.buffer.length < offset + len) return;
    let payload = Buffer.from(conn.buffer.subarray(offset, offset + len));
    conn.buffer = conn.buffer.subarray(offset + len);
    if (masked) {
      for (let i = 0; i < payload.length; i++) payload[i] ^= maskKey[i % 4];
    }
    if (opcode === 0x8) { // close
      if (!conn.closed) {
        const code = payload.length >= 2 ? payload.readUInt16BE(0) : 1000;
        conn.close(code, '');
      }
      handleSocketGone(conn);
      return;
    }
    if (opcode === 0x9) { conn.sendFrame(0xA, payload); continue; } // ping -> pong
    if (opcode === 0xA) { conn.alive = true; continue; } // pong
    if (opcode === 0x1 || opcode === 0x2 || opcode === 0x0) {
      if (opcode !== 0x0) {
        conn.fragmentOpcode = opcode;
        conn.fragments = [];
      }
      conn.fragments.push(payload);
      const total = conn.fragments.reduce(function (a, b) { return a + b.length; }, 0);
      if (total > MAX_PAYLOAD) { conn.close(1009, 'Mensagem muito grande'); return; }
      if (fin) {
        const full = Buffer.concat(conn.fragments);
        const op = conn.fragmentOpcode;
        conn.fragments = [];
        conn.fragmentOpcode = 0;
        if (op === 0x1) onMessage(conn, full.toString('utf8'));
      }
    }
  }
}

// ------------------------------------------------------------------ salas
const rooms = new Map();
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function keyFromTurn(turn) { return turn === 1 ? 'w' : 'b'; }
function colorFromKey(key) { return key === 'w' ? 1 : -1; }
function opponentKey(key) { return key === 'w' ? 'b' : 'w'; }

function makeCode() {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    for (let i = 0; i < 5; i++) code += CODE_CHARS[crypto.randomInt(0, CODE_CHARS.length)];
    if (!rooms.has(code)) return code;
  }
  throw new Error('Não foi possível gerar código de sala');
}
function makeToken() { return crypto.randomBytes(18).toString('hex'); }
function normalizeCode(value) {
  return String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
}
function normalizeTimeControl(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  // aceita apenas valores entre MIN_TIME_CONTROL (1 minuto) e 2 horas, em segundos
  return Math.round(Math.min(7200, Math.max(MIN_TIME_CONTROL, n)));
}

function makeClocks(baseMs) {
  return { timed: baseMs > 0, baseMs: baseMs, remaining: { w: baseMs, b: baseMs }, runningSince: null, serverNow: Date.now() };
}
function clocksSnapshot(room, now) {
  return {
    timed: room.clocks.timed,
    baseMs: room.clocks.baseMs,
    remaining: { w: room.clocks.remaining.w, b: room.clocks.remaining.b },
    runningSince: room.clocks.runningSince,
    serverNow: now || Date.now()
  };
}
function connectedMap(room) {
  return { w: !!(room.players.w && room.players.w.connected), b: !!(room.players.b && room.players.b.connected) };
}
// Apelido da conta de cada jogador na sala (null para quem joga como visitante).
function namesMap(room) {
  return {
    w: room.players.w && room.players.w.account ? room.players.w.account : null,
    b: room.players.b && room.players.b.account ? room.players.b.account : null
  };
}
function sendError(conn, code, message) {
  conn.sendJSON({ type: 'error', code: code, message: message });
}
function sendToPlayer(room, key, obj) {
  const p = room.players[key];
  if (p && p.socket && p.connected) p.socket.sendJSON(obj);
}

function createPlayer(account) {
  return { token: makeToken(), socket: null, connected: false, disconnectedAt: null, rematch: false, account: account || null };
}

function bindPlayer(room, key, conn) {
  const player = room.players[key];
  if (player.socket && player.socket !== conn) {
    const old = player.socket;
    old.roomCode = null;
    old.colorKey = null;
    old.close(4001, 'Reconectado em outra aba');
  }
  player.socket = conn;
  player.connected = true;
  player.disconnectedAt = null;
  conn.roomCode = room.code;
  conn.colorKey = key;
}

function sendStart(room, extra) {
  const now = Date.now();
  room.clocks.serverNow = now;
  ['w', 'b'].forEach(function (key) {
    const p = room.players[key];
    if (!p || !p.socket || !p.connected) return;
    p.socket.sendJSON(Object.assign({
      type: 'start',
      code: room.code,
      yourColor: key,
      token: p.token,
      timeControl: room.timeControl,
      round: room.round,
      state: room.game,
      clocks: clocksSnapshot(room, now),
      connected: connectedMap(room),
      names: namesMap(room),
      drawOffer: null
    }, extra || {}));
  });
}

function broadcastState(room, extra) {
  const now = Date.now();
  room.clocks.serverNow = now;
  const payload = Object.assign({
    type: 'state',
    state: room.game,
    clocks: clocksSnapshot(room, now),
    connected: connectedMap(room),
    names: namesMap(room),
    drawOffer: room.drawOffer
  }, extra || {});
  ['w', 'b'].forEach(function (key) {
    sendToPlayer(room, key, Object.assign({ yourColor: key }, payload));
  });
}

function broadcastPresence(room) {
  const payload = { type: 'presence', connected: connectedMap(room), names: namesMap(room), roomStatus: room.status, rematchVotes: rematchVotes(room) };
  ['w', 'b'].forEach(function (key) { sendToPlayer(room, key, Object.assign({ yourColor: key }, payload)); });
}

function rematchVotes(room) {
  return { w: !!(room.players.w && room.players.w.rematch), b: !!(room.players.b && room.players.b.rematch) };
}

function finishGame(room, result, extra) {
  room.game = E.finish(room.game, result);
  room.status = 'finished';
  room.clocks.runningSince = null;
  room.drawOffer = null;
  broadcastState(room, Object.assign({ finished: true }, extra || {}));
}

// Já aplica o tempo decorrido ao jogador da vez e encerra por tempo se a bandeira caiu.
function settleAndCheckTimeout(room, now) {
  if (room.status !== 'playing' || !room.clocks.timed || room.clocks.runningSince == null) return false;
  const key = keyFromTurn(room.game.turn);
  const elapsed = Math.max(0, now - room.clocks.runningSince);
  room.clocks.remaining[key] = Math.max(0, room.clocks.remaining[key] - elapsed);
  room.clocks.runningSince = now;
  room.clocks.serverNow = now;
  if (room.clocks.remaining[key] <= 0) {
    room.game = E.timeout(room.game, colorFromKey(key));
    room.status = 'finished';
    room.clocks.runningSince = null;
    room.drawOffer = null;
    broadcastState(room, { finished: true, timeout: true });
    return true;
  }
  return false;
}

// ------------------------------------------------------------------ mensagens
function onMessage(conn, text) {
  let msg;
  try { msg = JSON.parse(text); } catch (e) { return; }
  if (!msg || typeof msg.type !== 'string') return;
  try {
    switch (msg.type) {
      case 'create': return handleCreate(conn, msg);
      case 'join': return handleJoin(conn, msg);
      case 'move': return handleMove(conn, msg);
      case 'resign': return handleResign(conn);
      case 'offer-draw': return handleOfferDraw(conn);
      case 'draw-response': return handleDrawResponse(conn, msg);
      case 'rematch': return handleRematch(conn);
      case 'claim': return handleClaim(conn);
      case 'leave': return handleLeave(conn);
      case 'ping': conn.sendJSON({ type: 'pong', now: Date.now() }); return;
      default: return;
    }
  } catch (err) {
    sendError(conn, 'erro-interno', 'Não foi possível processar a ação.');
  }
}

function leaveCurrentRoom(conn, silent) {
  if (!conn.roomCode) return;
  const room = rooms.get(conn.roomCode);
  const key = conn.colorKey;
  conn.roomCode = null;
  conn.colorKey = null;
  if (!room) return;
  const player = room.players[key];
  if (player && player.socket === conn) {
    player.socket = null;
    player.connected = false;
    player.disconnectedAt = Date.now();
  }
  room.lastActivity = Date.now();
  if (!silent) broadcastPresence(room);
}

function handleSocketGone(conn) {
  if (!clients.has(conn)) return;
  clients.delete(conn);
  conn.closed = true;
  leaveCurrentRoom(conn, false);
}

function handleCreate(conn, msg) {
  if (conn.roomCode) leaveCurrentRoom(conn, false);
  const timeControl = normalizeTimeControl(msg.timeControl);
  const account = accountNicknameFromToken(msg.authToken);
  const code = makeCode();
  const room = {
    code: code,
    createdAt: Date.now(),
    lastActivity: Date.now(),
    timeControl: timeControl,
    baseMs: timeControl * 1000,
    status: 'waiting',
    round: 0,
    game: E.createGame(),
    players: { w: createPlayer(account), b: null },
    clocks: makeClocks(timeControl * 1000),
    drawOffer: null
  };
  rooms.set(code, room);
  bindPlayer(room, 'w', conn);
  conn.sendJSON({
    type: 'room-created',
    code: code,
    yourColor: 'w',
    token: room.players.w.token,
    timeControl: timeControl,
    clocks: clocksSnapshot(room),
    names: namesMap(room)
  });
}

function findPlayerKeyByToken(room, token) {
  if (!token) return null;
  for (const key of ['w', 'b']) {
    const p = room.players[key];
    if (p && p.token === token) return key;
  }
  return null;
}

// Reconecta um jogador que já ocupa uma vaga na sala (pelo token da sala ou pela conta).
function resumePlayer(conn, room, key, now) {
  if (conn.roomCode && conn.roomCode !== room.code) leaveCurrentRoom(conn, false);
  bindPlayer(room, key, conn);
  room.lastActivity = now;
  const player = room.players[key];
  if (room.status === 'waiting') {
    conn.sendJSON({
      type: 'room-created', code: room.code, yourColor: key, token: player.token,
      timeControl: room.timeControl, clocks: clocksSnapshot(room, now),
      names: namesMap(room), reconnected: true
    });
  } else {
    conn.sendJSON({
      type: 'room-state',
      code: room.code,
      yourColor: key,
      token: player.token,
      timeControl: room.timeControl,
      round: room.round,
      status: room.status,
      state: room.game,
      clocks: clocksSnapshot(room, now),
      connected: connectedMap(room),
      names: namesMap(room),
      drawOffer: room.drawOffer,
      rematchVotes: rematchVotes(room)
    });
  }
  broadcastPresence(room);
}

function handleJoin(conn, msg) {
  const code = normalizeCode(msg.code);
  const room = rooms.get(code);
  if (!room) return sendError(conn, 'sala-nao-encontrada', 'Sala não encontrada. Confira o código ou crie uma nova sala.');
  const now = Date.now();
  const token = typeof msg.token === 'string' ? msg.token : null;
  const account = accountNicknameFromToken(msg.authToken);

  // reconexão de jogador já participante pelo token da sala
  const existingKey = findPlayerKeyByToken(room, token);
  if (existingKey) {
    const player = room.players[existingKey];
    if (account && !player.account) player.account = account;
    resumePlayer(conn, room, existingKey, now);
    return;
  }

  // reconexão pela conta: o apelido logado já ocupa uma vaga (outro aparelho ou aba)
  if (account) {
    const key2 = nickKey(account);
    for (const key of ['w', 'b']) {
      const p = room.players[key];
      if (p && p.account && nickKey(p.account) === key2) {
        resumePlayer(conn, room, key, now);
        return;
      }
    }
  }

  // nova entrada como pretas
  if (room.players.b) {
    return sendError(conn, 'sala-indisponivel', room.status === 'waiting' ? 'Sala cheia.' : 'Esta sala já está em andamento.');
  }
  if (room.status !== 'waiting') {
    return sendError(conn, 'sala-indisponivel', 'Esta sala já está em andamento.');
  }
  if (conn.roomCode && conn.roomCode !== room.code) leaveCurrentRoom(conn, false);
  room.players.b = createPlayer(account);
  bindPlayer(room, 'b', conn);
  room.status = 'playing';
  room.round = 1;
  room.game = E.createGame();
  room.clocks = makeClocks(room.baseMs);
  room.clocks.runningSince = room.clocks.timed ? now : null;
  room.drawOffer = null;
  room.lastActivity = now;
  sendStart(room, { rematch: false });
}

function requireRoom(conn) {
  if (!conn.roomCode) { sendError(conn, 'sem-sala', 'Você não está em uma sala.'); return null; }
  const room = rooms.get(conn.roomCode);
  if (!room) { sendError(conn, 'sem-sala', 'Sala não encontrada.'); return null; }
  const key = conn.colorKey;
  const player = room.players[key];
  if (!player || player.socket !== conn) { sendError(conn, 'sem-sala', 'Conexão não pertence a esta sala.'); return null; }
  return { room: room, key: key };
}

function handleMove(conn, msg) {
  const ctx = requireRoom(conn); if (!ctx) return;
  const room = ctx.room, key = ctx.key;
  if (room.status !== 'playing') return sendError(conn, 'partida-encerrada', 'A partida não está em andamento.');
  const now = Date.now();
  room.lastActivity = now;
  if (settleAndCheckTimeout(room, now)) return;
  if (keyFromTurn(room.game.turn) !== key) return sendError(conn, 'nao-e-sua-vez', 'Agora é a vez do adversário.');
  const path = Array.isArray(msg.path) ? msg.path.map(Number) : null;
  if (!path || path.length < 2) return sendError(conn, 'lance-invalido', 'Lance inválido.');
  const played = E.playPath(room.game, path);
  if (!played) return sendError(conn, 'lance-invalido', 'Lance inválido ou captura obrigatória não respeitada.');
  room.game = played.state;
  room.drawOffer = null;
  if (room.game.status === 'finished') {
    room.status = 'finished';
    room.clocks.runningSince = null;
  } else {
    room.clocks.runningSince = room.clocks.timed ? now : null;
  }
  room.clocks.serverNow = now;
  broadcastState(room, { finished: room.status === 'finished' });
}

function handleResign(conn) {
  const ctx = requireRoom(conn); if (!ctx) return;
  const room = ctx.room, key = ctx.key;
  if (room.status !== 'playing') return sendError(conn, 'partida-encerrada', 'A partida não está em andamento.');
  const now = Date.now();
  if (settleAndCheckTimeout(room, now)) return;
  finishGame(room, { winner: colorFromKey(opponentKey(key)), reason: 'desistencia' }, { resignedBy: key });
}

function handleOfferDraw(conn) {
  const ctx = requireRoom(conn); if (!ctx) return;
  const room = ctx.room, key = ctx.key;
  if (room.status !== 'playing') return sendError(conn, 'partida-encerrada', 'A partida não está em andamento.');
  const now = Date.now();
  if (settleAndCheckTimeout(room, now)) return;
  const other = opponentKey(key);
  room.drawOffer = { from: key, at: now };
  room.lastActivity = now;
  sendToPlayer(room, other, { type: 'draw-offer', from: key });
  conn.sendJSON({ type: 'draw-offer-sent' });
}

function handleDrawResponse(conn, msg) {
  const ctx = requireRoom(conn); if (!ctx) return;
  const room = ctx.room, key = ctx.key;
  if (room.status !== 'playing' || !room.drawOffer || room.drawOffer.from === key) {
    return sendError(conn, 'sem-proposta', 'Não há proposta de empate para responder.');
  }
  room.lastActivity = Date.now();
  if (settleAndCheckTimeout(room, Date.now())) return;
  if (msg.accept === true) {
    finishGame(room, { winner: 0, reason: 'acordo' });
  } else {
    room.drawOffer = null;
    sendToPlayer(room, opponentKey(key), { type: 'draw-declined' });
    conn.sendJSON({ type: 'draw-declined-ack' });
  }
}

function handleRematch(conn) {
  const ctx = requireRoom(conn); if (!ctx) return;
  const room = ctx.room, key = ctx.key;
  if (room.status !== 'finished') return sendError(conn, 'partida-em-andamento', 'A revanche só pode ser pedida depois do fim da partida.');
  const other = opponentKey(key);
  if (!room.players[other] || !room.players[other].connected) {
    return sendError(conn, 'adversario-offline', 'O adversário não está conectado para aceitar a revanche.');
  }
  const player = room.players[key];
  const firstVote = !player.rematch;
  player.rematch = true;
  room.lastActivity = Date.now();
  const votes = rematchVotes(room);
  if (votes.w && votes.b) {
    // troca as cores: quem era brancas passa a pretas e vice-versa
    const oldW = room.players.w, oldB = room.players.b;
    room.players.w = oldB; room.players.b = oldW;
    oldW.rematch = false; oldB.rematch = false;
    if (oldW.socket) oldW.socket.colorKey = 'b';
    if (oldB.socket) oldB.socket.colorKey = 'w';
    room.round += 1;
    room.status = 'playing';
    room.game = E.createGame();
    room.clocks = makeClocks(room.baseMs);
    room.clocks.runningSince = room.clocks.timed ? Date.now() : null;
    room.drawOffer = null;
    sendStart(room, { rematch: true });
  } else {
    if (firstVote) sendToPlayer(room, other, { type: 'rematch-offer', from: key });
    conn.sendJSON({ type: 'rematch-waiting' });
  }
}

function handleClaim(conn) {
  const ctx = requireRoom(conn); if (!ctx) return;
  const room = ctx.room, key = ctx.key;
  if (room.status !== 'playing') return sendError(conn, 'partida-encerrada', 'A partida não está em andamento.');
  const other = room.players[opponentKey(key)];
  const now = Date.now();
  if (other && other.connected) return sendError(conn, 'adversario-online', 'O adversário está conectado.');
  if (!other || !other.disconnectedAt || now - other.disconnectedAt < DISCONNECT_CLAIM_MS) {
    return sendError(conn, 'aguarde', 'Aguarde alguns segundos para encerrar por desconexão.');
  }
  finishGame(room, { winner: colorFromKey(key), reason: 'desconexao' }, { claimedBy: key });
}

function handleLeave(conn) {
  leaveCurrentRoom(conn, false);
  conn.sendJSON({ type: 'left' });
}

// ------------------------------------------------------------------ timers
setInterval(function () {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.status === 'playing' && room.clocks.timed && room.clocks.runningSince != null) {
      const key = keyFromTurn(room.game.turn);
      if (now - room.clocks.runningSince >= room.clocks.remaining[key]) {
        settleAndCheckTimeout(room, now);
      }
    }
  }
}, 200);

setInterval(function () {
  // limpeza de salas antigas ou abandonadas
  const now = Date.now();
  for (const [code, room] of rooms) {
    const anyConnected = ['w', 'b'].some(function (k) { return room.players[k] && room.players[k].connected; });
    const staleNoPlayers = !anyConnected && now - room.lastActivity > ROOM_TTL_MS;
    const waitingAbandoned = room.status === 'waiting' && !anyConnected && now - room.createdAt > 2 * 60 * 1000;
    const bothGone = !anyConnected && now - room.lastActivity > 3 * 60 * 1000;
    if (staleNoPlayers || waitingAbandoned || bothGone) {
      rooms.delete(code);
    }
  }
}, 15000);

// heartbeat WebSocket (detecta conexões mortas)
setInterval(function () {
  for (const conn of clients) {
    if (!conn.alive) { handleSocketGone(conn); conn.terminate(); continue; }
    conn.alive = false;
    conn.ping();
  }
}, 30000);

// encerramento gracioso
function shutdown() {
  for (const conn of clients) conn.close(1001, 'Servidor encerrando');
  server.close(function () { process.exit(0); });
  setTimeout(function () { process.exit(0); }, 800);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

loadAccounts();

server.listen(PORT, HOST, function () {
  console.log('Damas Brasil rodando em http://localhost:' + PORT);
});
