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
const Club = require('./lib/club.js');

// PORT (Railway/Render/Fly/Docker) ou SERVER_PORT (Bot-Hosting/HidenCloud).
const PORT = Number(process.env.PORT || process.env.SERVER_PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = __dirname;
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_PAYLOAD = 64 * 1024;
const DISCONNECT_CLAIM_MS = Math.max(0, Number(process.env.CLAIM_MS || 8000));
const MIN_TIME_CONTROL = Math.max(1, Number(process.env.MIN_TIME_CONTROL || 60));
const ROOM_TTL_MS = 10 * 60 * 1000;

// ------------------------------------------------------------------ contas de jogadores
// Contas ficam salvas em data/accounts.json (ou no caminho de ACCOUNTS_FILE /
// --accounts-file "D:\DamasBrasil\accounts.json" para guardar num SSD/pasta própria).
// Senhas nunca são gravadas em texto puro: scrypt com sal aleatório por conta.
let ACCOUNTS_FILE = process.env.ACCOUNTS_FILE
  ? path.resolve(process.env.ACCOUNTS_FILE)
  : path.join(ROOT, 'data', 'accounts.json');
(function parseAccountsFileArg() {
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--accounts-file' && argv[i + 1]) { ACCOUNTS_FILE = path.resolve(argv[i + 1]); return; }
    if (arg.indexOf('--accounts-file=') === 0) {
      const value = arg.slice('--accounts-file='.length);
      if (value) ACCOUNTS_FILE = path.resolve(value);
      return;
    }
  }
})();
const accounts = { users: {}, sessions: {}, seasons: {}, tournaments: {}, counters: {} };
const accountConns = new Map(); // chave da conta -> Set(conexões WebSocket)
const queue = [];               // fila do matchmaking
const challenges = new Map();   // desafios entre amigos
const tournamentTimers = new Map();
const NICKNAME_RE = /^[\p{L}\p{N}_-]{3,16}$/u;
const MAX_SESSIONS_PER_USER = 20;
const hasOwn = function (obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); };

function resetAccounts() {
  accounts.users = {};
  accounts.sessions = {};
  accounts.seasons = {};
  accounts.tournaments = {};
  accounts.counters = {};
  delete accounts.currentSeasonId;
}

function loadAccounts() {
  resetAccounts();
  try {
    const data = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, 'utf8'));
    if (data && typeof data === 'object') {
      if (data.users && typeof data.users === 'object') accounts.users = data.users;
      if (data.sessions && typeof data.sessions === 'object') accounts.sessions = data.sessions;
      if (data.seasons && typeof data.seasons === 'object') accounts.seasons = data.seasons;
      if (data.tournaments && typeof data.tournaments === 'object') accounts.tournaments = data.tournaments;
      if (data.counters && typeof data.counters === 'object') accounts.counters = data.counters;
      if (data.currentSeasonId) accounts.currentSeasonId = data.currentSeasonId;
    }
  } catch (e) { /* arquivo ainda não existe: começa sem contas */ }
  Club.ensureAccountsData(accounts);
}

// Troca o arquivo de contas em tempo real (usado nos testes e ao apontar para outra pasta/SSD).
function setAccountsFile(file) {
  if (!file || typeof file !== 'string') return false;
  ACCOUNTS_FILE = path.resolve(file);
  loadAccounts();
  return true;
}

function getAccountsFile() { return ACCOUNTS_FILE; }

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
  return { nickname: user.nickname, createdAt: user.createdAt, rating: user.rating };
}

function userByKey(key) {
  if (!key || !hasOwn(accounts.users, key)) return null;
  return Club.ensureUser(accounts.users[key]);
}

function ensureUserAccount(key) {
  return userByKey(key);
}

function bearerToken(req) {
  const auth = String(req.headers.authorization || '');
  return auth.indexOf('Bearer ') === 0 ? auth.slice(7).trim() : '';
}

function accountFromRequest(req, body) {
  const token = bearerToken(req) || (body && typeof body.token === 'string' ? body.token : '');
  return resolveAccount(token);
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
    'X-Content-Type-Options': 'nosniff',
    // O app de desktop carrega a interface empacotada (localhost) e pode usar um
    // servidor remoto para contas/clube; a autenticação é por token Bearer, sem cookies.
    'Access-Control-Allow-Origin': '*'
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
  Club.ensureAccountsData(accounts);
  accounts.users[key] = Club.ensureUser({ nickname: nickname, salt: salt, hash: hashPassword(password, salt), createdAt: Date.now() });
  const token = createSession(key);
  apiJson(res, 200, { ok: true, token: token, nickname: nickname, rating: accounts.users[key].rating });
}

function apiLogin(res, body) {
  const nickname = cleanNickname(body.nickname);
  const password = typeof body.password === 'string' ? body.password : '';
  const key = nickKey(nickname);
  const user = key && hasOwn(accounts.users, key) ? accounts.users[key] : null;
  if (!user || !user.hash || password.length > 200) {
    // gasto equivalente para não revelar pelo tempo de resposta se o apelido existe
    hashPassword(password.slice(0, 72) || 'x', '00000000000000000000000000000000');
    return apiJson(res, 401, { ok: false, code: 'credenciais-invalidas', message: 'Apelido ou senha incorretos.' });
  }
  const attempt = Buffer.from(hashPassword(password, user.salt), 'hex');
  const stored = Buffer.from(user.hash, 'hex');
  const ok = attempt.length === stored.length && crypto.timingSafeEqual(attempt, stored);
  if (!ok) return apiJson(res, 401, { ok: false, code: 'credenciais-invalidas', message: 'Apelido ou senha incorretos.' });
  Club.ensureUser(user);
  const token = createSession(key);
  apiJson(res, 200, { ok: true, token: token, nickname: user.nickname, rating: user.rating });
}

function apiLogout(res, body) {
  const token = typeof body.token === 'string' ? body.token : '';
  if (token && hasOwn(accounts.sessions, token)) {
    delete accounts.sessions[token];
    saveAccounts();
  }
  apiJson(res, 200, { ok: true });
}

// ------------------------------------------------------------------ clube: presença, ranking, amigos, torneios
function apiError(res, status, code, message) {
  return apiJson(res, status, { ok: false, code: code, message: message });
}

function sendToAccount(key, obj) {
  const set = accountConns.get(key);
  if (!set) return;
  for (const conn of Array.from(set)) {
    if (conn.closed) continue;
    try { conn.sendJSON(obj); } catch (e) { /* conexão encerrando */ }
  }
}

function isOnline(key) {
  const set = accountConns.get(key);
  if (!set) return false;
  for (const conn of set) { if (!conn.closed) return true; }
  return false;
}

function onlineKeySet() {
  const out = new Set();
  for (const key of accountConns.keys()) { if (isOnline(key)) out.add(key); }
  return out;
}

function broadcastPresenceToFriends(key, online) {
  const user = userByKey(key);
  if (!user) return;
  const payload = { type: 'presence-update', nickname: user.nickname, online: !!online };
  (user.friends || []).forEach(function (friendKey) { sendToAccount(friendKey, payload); });
}

function setConnAccount(conn, key) {
  const newKey = key && hasOwn(accounts.users, key) ? key : null;
  const oldKey = conn.accountKey || null;
  if (newKey === oldKey) return;
  if (oldKey) {
    const set = accountConns.get(oldKey);
    if (set) {
      set.delete(conn);
      if (!set.size) {
        accountConns.delete(oldKey);
        broadcastPresenceToFriends(oldKey, false);
      }
    }
  }
  conn.accountKey = newKey;
  if (newKey) {
    let set = accountConns.get(newKey);
    const wasOffline = !set || !set.size;
    if (!set) { set = new Set(); accountConns.set(newKey, set); }
    set.add(conn);
    if (wasOffline) broadcastPresenceToFriends(newKey, true);
    queueTournamentAdvanceAll();
  }
}

function authConnFromToken(conn, token) {
  const acc = resolveAccount(token);
  if (acc) setConnAccount(conn, acc.key);
  return acc;
}

function accountFromConnOrMsg(conn, msg) {
  let acc = null;
  if (conn.accountKey && hasOwn(accounts.users, conn.accountKey)) {
    acc = { key: conn.accountKey, nickname: accounts.users[conn.accountKey].nickname };
  }
  if (msg && typeof msg.authToken === 'string' && msg.authToken) {
    const parsed = resolveAccount(msg.authToken);
    if (parsed) { setConnAccount(conn, parsed.key); acc = parsed; }
  }
  return acc;
}

function requireApiAccount(req, res, body) {
  const acc = accountFromRequest(req, body);
  if (!acc) {
    apiError(res, 401, 'nao-autenticado', 'Sessão expirada. Entre novamente.');
    return null;
  }
  return acc;
}

function publicRankingList() {
  return Club.rankUsers(accounts, onlineKeySet()).map(function (row) {
    return {
      rank: row.rank, nickname: row.nickname, rating: row.rating, peakRating: row.peakRating,
      games: row.games, wins: row.wins, losses: row.losses, draws: row.draws, winRate: row.winRate,
      currentStreak: row.currentStreak, bestStreak: row.bestStreak,
      tournamentsWon: row.tournamentsWon, title: row.title, online: row.online
    };
  });
}

function clubMePayload(key) {
  const user = userByKey(key);
  if (!user) return null;
  const ranking = Club.rankUsers(accounts, onlineKeySet());
  const mine = ranking.find(function (row) { return row.key === key; }) || { rank: null };
  const seasons = Club.seasonView(accounts);
  const current = seasons.current;
  const seasonRow = current.standings.find(function (row) { return row.nickname === user.nickname; }) || null;
  const friends = (user.friends || []).filter(function (f) { return hasOwn(accounts.users, f); }).map(function (f) {
    const fu = userByKey(f);
    return {
      nickname: fu.nickname, rating: fu.rating, online: isOnline(f),
      games: fu.stats.games, wins: fu.stats.wins, losses: fu.stats.losses, draws: fu.stats.draws,
      winRate: Club.winRate(fu.stats.wins, fu.stats.games),
      title: fu.honors.length ? fu.honors[0].label : null
    };
  }).sort(function (a, b) {
    if (a.online !== b.online) return a.online ? -1 : 1;
    if (b.rating !== a.rating) return b.rating - a.rating;
    return String(a.nickname).localeCompare(String(b.nickname));
  });
  const incomingRequests = Object.keys(user.friendRequests.incoming).filter(function (k) { return hasOwn(accounts.users, k); })
    .map(function (k) { return { nickname: accounts.users[k].nickname, at: user.friendRequests.incoming[k] }; })
    .sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
  const outgoingRequests = Object.keys(user.friendRequests.outgoing).filter(function (k) { return hasOwn(accounts.users, k); })
    .map(function (k) { return { nickname: accounts.users[k].nickname, at: user.friendRequests.outgoing[k] }; })
    .sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
  const incomingChallenges = [];
  const now = Date.now();
  for (const challenge of challenges.values()) {
    if (challenge.toKey !== key || challenge.expiresAt <= now) continue;
    const fromUser = userByKey(challenge.fromKey);
    if (!fromUser) continue;
    incomingChallenges.push({
      id: challenge.id, from: fromUser.nickname, fromRating: fromUser.rating,
      timeControl: challenge.timeControl, expiresAt: challenge.expiresAt
    });
  }
  const history = (user.history || []).slice(0, 100).map(function (entry) {
    const copy = Object.assign({}, entry);
    delete copy.opponentKey;
    return copy;
  });
  return {
    ok: true,
    profile: {
      nickname: user.nickname,
      createdAt: user.createdAt,
      rating: user.rating,
      peakRating: user.peakRating,
      rank: mine.rank,
      online: isOnline(key),
      title: user.honors.length ? user.honors[0].label : null,
      honors: user.honors.slice(0, 10),
      stats: {
        games: user.stats.games, wins: user.stats.wins, losses: user.stats.losses, draws: user.stats.draws,
        winRate: Club.winRate(user.stats.wins, user.stats.games),
        currentStreak: user.stats.currentStreak, bestStreak: user.stats.bestStreak,
        tournamentsWon: user.stats.tournamentsWon, lastPlayedAt: user.stats.lastPlayedAt
      },
      season: {
        id: current.id, name: current.name, endsAt: current.endsAt, daysLeft: current.daysLeft,
        points: seasonRow ? seasonRow.points : 0,
        rank: seasonRow ? seasonRow.rank : null,
        games: seasonRow ? seasonRow.games : 0,
        wins: seasonRow ? seasonRow.wins : 0,
        losses: seasonRow ? seasonRow.losses : 0,
        draws: seasonRow ? seasonRow.draws : 0,
        winRate: seasonRow ? seasonRow.winRate : 0
      },
      tactics: Club.tacticsView(user),
      achievements: Club.achievements(user)
    },
    history: history,
    friends: friends,
    incomingRequests: incomingRequests,
    outgoingRequests: outgoingRequests,
    challenges: incomingChallenges,
    seasons: { current: { id: current.id, name: current.name, endsAt: current.endsAt, daysLeft: current.daysLeft }, past: seasons.past }
  };
}

function publicProfilePayload(key, viewerKey) {
  const user = userByKey(key);
  if (!user) return null;
  const ranking = Club.rankUsers(accounts, onlineKeySet());
  const mine = ranking.find(function (row) { return row.key === key; }) || { rank: null };
  const seasons = Club.seasonView(accounts);
  const current = seasons.current;
  const seasonRow = current.standings.find(function (row) { return row.nickname === user.nickname; }) || null;
  let relation = 'none';
  if (viewerKey) {
    if (viewerKey === key) relation = 'self';
    else if (user.friends.indexOf(viewerKey) >= 0) relation = 'friend';
    else if (user.friendRequests.outgoing[viewerKey]) relation = 'incoming';
    else if (user.friendRequests.incoming[viewerKey]) relation = 'outgoing';
  }
  const history = (user.history || []).slice(0, 20).map(function (entry) {
    const copy = Object.assign({}, entry);
    delete copy.opponentKey;
    return copy;
  });
  return {
    ok: true,
    relation: relation,
    serverNow: Date.now(),
    profile: {
      nickname: user.nickname,
      createdAt: user.createdAt,
      rating: user.rating,
      peakRating: user.peakRating,
      rank: mine.rank,
      online: isOnline(key),
      title: user.honors.length ? user.honors[0].label : null,
      honors: user.honors.slice(0, 10),
      friendsCount: (user.friends || []).filter(function (f) { return hasOwn(accounts.users, f); }).length,
      stats: {
        games: user.stats.games, wins: user.stats.wins, losses: user.stats.losses, draws: user.stats.draws,
        winRate: Club.winRate(user.stats.wins, user.stats.games),
        currentStreak: user.stats.currentStreak, bestStreak: user.stats.bestStreak,
        tournamentsWon: user.stats.tournamentsWon, lastPlayedAt: user.stats.lastPlayedAt
      },
      season: {
        id: current.id, name: current.name, endsAt: current.endsAt, daysLeft: current.daysLeft,
        points: seasonRow ? seasonRow.points : 0,
        rank: seasonRow ? seasonRow.rank : null,
        games: seasonRow ? seasonRow.games : 0,
        wins: seasonRow ? seasonRow.wins : 0,
        losses: seasonRow ? seasonRow.losses : 0,
        draws: seasonRow ? seasonRow.draws : 0,
        winRate: seasonRow ? seasonRow.winRate : 0
      },
      tactics: Club.tacticsView(user),
      achievements: Club.achievements(user)
    },
    history: history
  };
}

function publicTournament(t) {
  const playerView = function (key) {
    const user = userByKey(key);
    if (!user) return null;
    return { nickname: user.nickname, rating: user.rating, online: isOnline(key) };
  };
  const creator = userByKey(t.createdBy);
  return {
    id: t.id,
    name: t.name,
    format: t.format || 'knockout4',
    size: t.size || 4,
    status: t.status,
    timeControl: t.timeControl,
    createdAt: t.createdAt,
    startedAt: t.startedAt || null,
    finishedAt: t.finishedAt || null,
    createdBy: creator ? creator.nickname : null,
    players: (t.players || []).map(playerView).filter(Boolean),
    champion: t.champion ? playerView(t.champion) : null,
    runnerUp: t.runnerUp ? playerView(t.runnerUp) : null,
    matches: (t.matches || []).map(function (m) {
      return {
        id: m.id,
        round: m.round,
        slot: m.slot,
        label: m.round === 2 ? 'Final' : 'Semifinal ' + (m.slot + 1),
        a: m.a ? playerView(m.a) : null,
        b: m.b ? playerView(m.b) : null,
        winner: m.winner ? playerView(m.winner) : null,
        live: !!(m.roomCode && rooms.has(m.roomCode) && rooms.get(m.roomCode).status === 'playing')
      };
    })
  };
}

function tournamentsListPayload() {
  const all = Object.keys(accounts.tournaments).map(function (id) { return accounts.tournaments[id]; });
  const active = all.filter(function (t) { return t.status === 'open' || t.status === 'running'; })
    .sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
  const finished = all.filter(function (t) { return t.status === 'finished'; })
    .sort(function (a, b) { return (b.finishedAt || 0) - (a.finishedAt || 0); })
    .slice(0, 12);
  return active.slice(0, 30).concat(finished).map(publicTournament);
}

function activeTournamentFor(key) {
  for (const id of Object.keys(accounts.tournaments)) {
    const t = accounts.tournaments[id];
    if ((t.status === 'open' || t.status === 'running') && (t.players || []).indexOf(key) >= 0) return t;
  }
  return null;
}

function apiFriendRequest(res, acc, body) {
  const me = userByKey(acc.key);
  const nickname = cleanNickname(body.nickname);
  const targetKey = nickKey(nickname);
  if (!nickname) return apiError(res, 400, 'apelido-invalido', 'Digite o apelido do jogador.');
  if (targetKey === acc.key) return apiError(res, 400, 'amigo-si-mesmo', 'Você não pode adicionar a si mesmo.');
  const target = userByKey(targetKey);
  if (!target) return apiError(res, 404, 'jogador-nao-encontrado', 'Jogador não encontrado.');
  if (me.friends.indexOf(targetKey) >= 0) return apiError(res, 409, 'ja-sao-amigos', 'Vocês já são amigos.');
  // pedido mútuo vira amizade automaticamente
  if (target.friendRequests.outgoing[acc.key]) {
    delete target.friendRequests.outgoing[acc.key];
    delete me.friendRequests.incoming[targetKey];
    if (me.friends.indexOf(targetKey) < 0) me.friends.push(targetKey);
    if (target.friends.indexOf(acc.key) < 0) target.friends.push(acc.key);
    saveAccounts();
    sendToAccount(targetKey, { type: 'friend-accepted', by: me.nickname });
    sendToAccount(acc.key, { type: 'club-update' });
    sendToAccount(targetKey, { type: 'club-update' });
    return apiJson(res, 200, { ok: true, message: 'Agora vocês são amigos!' });
  }
  if (me.friendRequests.outgoing[targetKey]) return apiError(res, 409, 'pedido-ja-enviado', 'Você já enviou um pedido de amizade para ' + target.nickname + '.');
  const now = Date.now();
  me.friendRequests.outgoing[targetKey] = now;
  target.friendRequests.incoming[acc.key] = now;
  saveAccounts();
  sendToAccount(targetKey, { type: 'friend-request', from: me.nickname });
  sendToAccount(acc.key, { type: 'club-update' });
  return apiJson(res, 200, { ok: true, message: 'Pedido de amizade enviado para ' + target.nickname + '.' });
}

function apiFriendRespond(res, acc, body) {
  const me = userByKey(acc.key);
  const fromKey = nickKey(body.nickname);
  const requester = userByKey(fromKey);
  if (!requester) return apiError(res, 404, 'jogador-nao-encontrado', 'Jogador não encontrado.');
  if (!me.friendRequests.incoming[fromKey]) return apiError(res, 404, 'sem-pedido', 'Não há pedido de amizade desse jogador.');
  delete me.friendRequests.incoming[fromKey];
  delete requester.friendRequests.outgoing[acc.key];
  if (body.accept === true) {
    if (me.friends.indexOf(fromKey) < 0) me.friends.push(fromKey);
    if (requester.friends.indexOf(acc.key) < 0) requester.friends.push(acc.key);
  }
  saveAccounts();
  sendToAccount(acc.key, { type: 'club-update' });
  if (body.accept === true) sendToAccount(fromKey, { type: 'friend-accepted', by: me.nickname });
  else sendToAccount(fromKey, { type: 'friend-declined', by: me.nickname });
  return apiJson(res, 200, { ok: true, message: body.accept === true ? 'Pedido aceito.' : 'Pedido recusado.' });
}

function apiFriendRemove(res, acc, body) {
  const me = userByKey(acc.key);
  const otherKey = nickKey(body.nickname);
  const other = userByKey(otherKey);
  if (!other) return apiError(res, 404, 'jogador-nao-encontrado', 'Jogador não encontrado.');
  me.friends = me.friends.filter(function (k) { return k !== otherKey; });
  other.friends = other.friends.filter(function (k) { return k !== acc.key; });
  delete me.friendRequests.incoming[otherKey];
  delete me.friendRequests.outgoing[otherKey];
  delete other.friendRequests.incoming[acc.key];
  delete other.friendRequests.outgoing[acc.key];
  // desafios pendentes entre os dois deixam de valer
  for (const [id, c] of challenges) {
    if ((c.fromKey === acc.key && c.toKey === otherKey) || (c.fromKey === otherKey && c.toKey === acc.key)) challenges.delete(id);
  }
  saveAccounts();
  sendToAccount(acc.key, { type: 'club-update' });
  sendToAccount(otherKey, { type: 'club-update' });
  return apiJson(res, 200, { ok: true, message: 'Amizade removida.' });
}

function apiTournamentCreate(res, acc, body) {
  const me = userByKey(acc.key);
  if (activeTournamentFor(acc.key)) return apiError(res, 409, 'ja-em-torneio', 'Você já está inscrito em um torneio em aberto ou em andamento.');
  const ids = Object.keys(accounts.tournaments);
  if (ids.length >= 200) return apiError(res, 409, 'limite-torneios', 'Há torneios demais salvos. Aguarde a limpeza automática.');
  const timeControl = body.timeControl === 0 ? 0 : normalizeTimeControl(body.timeControl || 300);
  accounts.counters.tournaments = (Number(accounts.counters.tournaments) || 0) + 1;
  const id = 't' + accounts.counters.tournaments;
  const tournament = {
    id: id,
    name: 'Torneio Relâmpago #' + accounts.counters.tournaments,
    format: 'knockout4',
    size: 4,
    timeControl: timeControl,
    status: 'open',
    createdAt: Date.now(),
    startedAt: null,
    finishedAt: null,
    createdBy: acc.key,
    players: [acc.key],
    matches: [],
    champion: null,
    runnerUp: null
  };
  accounts.tournaments[id] = tournament;
  removeFromQueueByKey(acc.key);
  saveAccounts();
  return apiJson(res, 200, { ok: true, message: 'Torneio criado! Faltam 3 jogadores para começar.', tournament: publicTournament(tournament) });
}

function apiTournamentJoin(res, acc, body) {
  const id = String(body.id || '').trim();
  const t = accounts.tournaments[id];
  if (!t) return apiError(res, 404, 'torneio-nao-encontrado', 'Torneio não encontrado.');
  if (t.status !== 'open') return apiError(res, 409, 'torneio-fechado', 'Este torneio não está mais aceitando inscrições.');
  if (t.players.indexOf(acc.key) >= 0) return apiError(res, 409, 'ja-inscrito', 'Você já está inscrito neste torneio.');
  const other = activeTournamentFor(acc.key);
  if (other) return apiError(res, 409, 'ja-em-torneio', 'Você já está inscrito em outro torneio.');
  t.players.push(acc.key);
  removeFromQueueByKey(acc.key);
  let started = false;
  if (t.players.length >= (t.size || 4)) {
    startTournament(t);
    started = true;
  }
  saveAccounts();
  return apiJson(res, 200, {
    ok: true,
    message: started ? 'Torneio iniciado! Prepare-se para a sua partida.' : 'Inscrição confirmada. Aguardando os outros jogadores.',
    tournament: publicTournament(t)
  });
}

function apiTournamentLeave(res, acc, body) {
  const id = String(body.id || '').trim();
  const t = accounts.tournaments[id];
  if (!t) return apiError(res, 404, 'torneio-nao-encontrado', 'Torneio não encontrado.');
  if (t.status !== 'open') return apiError(res, 409, 'torneio-em-andamento', 'Não é possível sair de um torneio já iniciado.');
  t.players = t.players.filter(function (k) { return k !== acc.key; });
  if (!t.players.length) delete accounts.tournaments[id];
  saveAccounts();
  return apiJson(res, 200, { ok: true, message: 'Você saiu do torneio.' });
}

function apiTacticsSubmit(res, acc, body) {
  const kind = String(body.kind || '');
  let result;
  if (kind === 'daily') {
    result = Club.recordTacticsDaily(accounts, acc.key, String(body.date || ''), String(body.difficulty || ''));
  } else if (kind === 'rush') {
    result = Club.recordTacticsRush(accounts, acc.key, body.score, body.solved);
  } else {
    return apiError(res, 400, 'tipo-invalido', 'Tipo de envio inválido.');
  }
  if (!result || !result.ok) {
    return apiError(res, 400, (result && result.code) || 'envio-invalido', (result && result.message) || 'Não foi possível registrar o resultado.');
  }
  saveAccounts();
  sendToAccount(acc.key, { type: 'club-update' });
  let message;
  if (kind === 'daily') {
    if (result.firstCompletion) {
      const streak = result.tactics.dailyStreak;
      message = 'Tática do Dia concluída! Sequência de ' + streak + ' dia' + (streak === 1 ? '' : 's') + '.';
    } else if (result.newlySolved) message = 'Desafio registrado na Tática do Dia.';
    else message = 'Desafio já registrado.';
  } else {
    message = result.newBest ? 'Novo recorde no Rush Tático: ' + result.tactics.rushBest + ' pontos!' : 'Resultado do Rush Tático registrado.';
  }
  return apiJson(res, 200, {
    ok: true, message: message,
    newlySolved: !!result.newlySolved,
    completedDay: !!result.completedDay,
    firstCompletion: !!result.firstCompletion,
    newBest: !!result.newBest,
    tactics: result.tactics
  });
}

function handleApi(req, res, pathname) {
  if (pathname === '/api/me') {
    if (req.method !== 'GET') return apiError(res, 405, 'metodo-invalido', 'Método não permitido.');
    const acc = resolveAccount(bearerToken(req));
    if (!acc) return apiError(res, 401, 'nao-autenticado', 'Sessão expirada. Entre novamente.');
    const user = userByKey(acc.key);
    return apiJson(res, 200, {
      ok: true, nickname: acc.nickname, rating: user ? user.rating : Club.START_RATING,
      profile: user ? { rating: user.rating, peakRating: user.peakRating, games: user.stats.games, wins: user.stats.wins } : null
    });
  }
  if (pathname === '/api/ranking' || pathname === '/api/seasons' || pathname === '/api/tournaments' || pathname === '/api/club/me' || pathname === '/api/profile' || pathname === '/api/tactics/ranking') {
    if (req.method !== 'GET') return apiError(res, 405, 'metodo-invalido', 'Método não permitido.');
    Club.ensureAccountsData(accounts);
    if (pathname === '/api/ranking') {
      return apiJson(res, 200, { ok: true, ranking: publicRankingList() });
    }
    if (pathname === '/api/seasons') {
      const view = Club.seasonView(accounts);
      return apiJson(res, 200, { ok: true, current: view.current, past: view.past });
    }
    if (pathname === '/api/tournaments') {
      return apiJson(res, 200, { ok: true, tournaments: tournamentsListPayload(), serverNow: Date.now() });
    }
    if (pathname === '/api/tactics/ranking') {
      return apiJson(res, 200, { ok: true, ranking: Club.tacticsRanking(accounts, onlineKeySet()) });
    }
    if (pathname === '/api/profile') {
      const url = new URL(req.url, 'http://localhost');
      const nickname = cleanNickname(url.searchParams.get('nick') || '');
      if (!nickname) return apiError(res, 400, 'apelido-invalido', 'Informe o apelido do jogador.');
      const viewer = resolveAccount(bearerToken(req));
      const payload = publicProfilePayload(nickKey(nickname), viewer ? viewer.key : null);
      if (!payload) return apiError(res, 404, 'jogador-nao-encontrado', 'Jogador não encontrado.');
      return apiJson(res, 200, payload);
    }
    const acc = resolveAccount(bearerToken(req));
    if (!acc) return apiError(res, 401, 'nao-autenticado', 'Sessão expirada. Entre novamente.');
    return apiJson(res, 200, clubMePayload(acc.key));
  }
  const postRoutes = new Set([
    '/api/register', '/api/login', '/api/logout',
    '/api/friends/request', '/api/friends/respond', '/api/friends/remove',
    '/api/tournaments/create', '/api/tournaments/join', '/api/tournaments/leave',
    '/api/tactics/submit'
  ]);
  if (!postRoutes.has(pathname)) {
    return apiError(res, 404, 'nao-encontrado', 'Rota não encontrada.');
  }
  if (req.method !== 'POST') return apiError(res, 405, 'metodo-invalido', 'Método não permitido.');
  readJsonBody(req, function (err, body) {
    if (err) {
      return apiError(res, err.message === 'too-large' ? 413 : 400, 'requisicao-invalida', 'Não foi possível ler os dados enviados.');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) body = {};
    Club.ensureAccountsData(accounts);
    if (pathname === '/api/register') return apiRegister(res, body);
    if (pathname === '/api/login') return apiLogin(res, body);
    if (pathname === '/api/logout') return apiLogout(res, body);
    const acc = requireApiAccount(req, res, body);
    if (!acc) return;
    if (pathname === '/api/friends/request') return apiFriendRequest(res, acc, body);
    if (pathname === '/api/friends/respond') return apiFriendRespond(res, acc, body);
    if (pathname === '/api/friends/remove') return apiFriendRemove(res, acc, body);
    if (pathname === '/api/tournaments/create') return apiTournamentCreate(res, acc, body);
    if (pathname === '/api/tournaments/join') return apiTournamentJoin(res, acc, body);
    if (pathname === '/api/tournaments/leave') return apiTournamentLeave(res, acc, body);
    if (pathname === '/api/tactics/submit') return apiTacticsSubmit(res, acc, body);
    return apiError(res, 404, 'nao-encontrado', 'Rota não encontrada.');
  });
}

// ------------------------------------------------------------------ estáticos
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};
const STATIC_FILES = new Set([
  '/index.html', '/offline.html', '/manifest.webmanifest', '/sw.js',
  '/css/styles.css', '/js/engine.js', '/js/ai.js',
  '/js/ai-worker.js', '/js/analysis.js', '/js/audio.js', '/js/tactics.js',
  '/js/lessons.js', '/js/progress.js', '/js/app.js',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/apple-touch-icon.png', '/icons/favicon-32.png'
]);

const server = http.createServer(function (req, res) {
  try {
    const url = new URL(req.url, 'http://localhost');
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.indexOf('/api/') === 0) {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization',
          'Access-Control-Max-Age': '600'
        });
        res.end();
        return;
      }
      handleApi(req, res, pathname);
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', 'Allow': 'GET, HEAD' });
      res.end('Método não permitido');
      return;
    }
    if (pathname === '/') pathname = '/index.html';
    if (pathname === '/health') {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*'
      });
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
    this.accountKey = null;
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
function ratingsMap(room) {
  const out = { w: null, b: null };
  ['w', 'b'].forEach(function (key) {
    const p = room.players[key];
    if (p && p.account && hasOwn(accounts.users, nickKey(p.account))) {
      out[key] = userByKey(nickKey(p.account)).rating;
    }
  });
  return out;
}
function roomAccountKey(room, key) {
  const p = room.players && room.players[key];
  if (!p || !p.account) return null;
  const k = nickKey(p.account);
  return hasOwn(accounts.users, k) ? k : null;
}
function isRatedRoom(room) {
  const wk = roomAccountKey(room, 'w');
  const bk = roomAccountKey(room, 'b');
  return !!(wk && bk && wk !== bk);
}
function roomPublicMeta(room) {
  return {
    rated: isRatedRoom(room),
    origin: room.origin || 'link',
    public: room.public !== false,
    ratings: ratingsMap(room),
    tournamentId: room.tournamentId || null,
    tournamentName: room.tournamentName || null,
    spectators: spectatorCount(room)
  };
}
function sendError(conn, code, message) {
  conn.sendJSON({ type: 'error', code: code, message: message });
}
function sendToPlayer(room, key, obj) {
  const p = room.players[key];
  if (p && p.socket && p.connected) p.socket.sendJSON(obj);
}
function sendToSpectators(room, obj) {
  if (!room.spectators || !room.spectators.size) return;
  for (const spec of room.spectators) {
    if (!spec || spec.closed) continue;
    try { spec.sendJSON(obj); } catch (e) { /* conexão encerrando */ }
  }
}
function spectatorCount(room) {
  return room && room.spectators ? room.spectators.size : 0;
}
function leaveSpectating(conn) {
  if (!conn || !conn.spectatingCode) return;
  const room = rooms.get(conn.spectatingCode);
  conn.spectatingCode = null;
  if (!room) return;
  if (room.spectators) room.spectators.delete(conn);
  room.lastActivity = Date.now();
  broadcastPresence(room);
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
  const extras = extra || {};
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
      chat: room.chat || [],
      drawOffer: null
    }, roomPublicMeta(room), extras));
  });
  // quem está assistindo também recebe o início (ex.: revanche)
  sendToSpectators(room, Object.assign({
    type: 'start',
    spectating: true,
    code: room.code,
    timeControl: room.timeControl,
    round: room.round,
    state: room.game,
    clocks: clocksSnapshot(room, now),
    connected: connectedMap(room),
    names: namesMap(room),
    drawOffer: null
  }, roomPublicMeta(room), extras));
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
  }, roomPublicMeta(room), extra || {});
  ['w', 'b'].forEach(function (key) {
    sendToPlayer(room, key, Object.assign({ yourColor: key }, payload));
  });
  sendToSpectators(room, Object.assign({}, payload, { spectating: true }));
}

function broadcastPresence(room) {
  const payload = { type: 'presence', connected: connectedMap(room), names: namesMap(room), roomStatus: room.status, rematchVotes: rematchVotes(room), spectators: spectatorCount(room) };
  ['w', 'b'].forEach(function (key) { sendToPlayer(room, key, Object.assign({ yourColor: key }, payload)); });
  sendToSpectators(room, Object.assign({}, payload, { spectating: true }));
}

function rematchVotes(room) {
  return { w: !!(room.players.w && room.players.w.rematch), b: !!(room.players.b && room.players.b.rematch) };
}

// ------------------------------------------------------------------ partidas diretas, ELO, torneios e matchmaking
function isConnBusyPlaying(conn) {
  if (!conn || !conn.roomCode) return false;
  const room = rooms.get(conn.roomCode);
  return !!(room && room.status === 'playing');
}

function isAccountInPlayingRoom(key) {
  const set = accountConns.get(key);
  if (!set) return false;
  for (const conn of set) {
    if (conn.closed) continue;
    if (isConnBusyPlaying(conn)) return true;
  }
  return false;
}

function pickConnForDirect(key) {
  const set = accountConns.get(key);
  if (!set) return null;
  for (const conn of set) {
    if (conn.closed) continue;
    if (isConnBusyPlaying(conn)) continue;
    return conn;
  }
  return null;
}

function removeFromQueueByConn(conn) {
  let removed = false;
  for (let i = queue.length - 1; i >= 0; i--) {
    if (queue[i].conn === conn) { queue.splice(i, 1); removed = true; }
  }
  return removed;
}

function removeFromQueueByKey(key) {
  for (let i = queue.length - 1; i >= 0; i--) {
    if (queue[i].key === key) queue.splice(i, 1);
  }
}

function createDirectRoom(connA, keyA, connB, keyB, opts) {
  const o = opts || {};
  if (!connA || !connB || connA.closed || connB.closed) {
    return { ok: false, code: 'jogador-offline', message: 'Um dos jogadores não está conectado.' };
  }
  if (connA === connB) return { ok: false, code: 'mesmo-jogador', message: 'Não é possível jogar contra si mesmo.' };
  if (isConnBusyPlaying(connA) || isConnBusyPlaying(connB)) {
    return { ok: false, code: 'ja-em-partida', message: 'Um dos jogadores já está em uma partida.' };
  }
  if (!keyA || !keyB || keyA === keyB) {
    return { ok: false, code: 'mesmo-jogador', message: 'Não é possível jogar contra si mesmo.' };
  }
  const userA = userByKey(keyA), userB = userByKey(keyB);
  if (!userA || !userB) return { ok: false, code: 'jogador-nao-encontrado', message: 'Jogador não encontrado.' };
  if (connA.roomCode) leaveCurrentRoom(connA, false);
  if (connB.roomCode) leaveCurrentRoom(connB, false);
  removeFromQueueByConn(connA);
  removeFromQueueByConn(connB);
  for (const [id, c] of challenges) {
    if ((c.fromKey === keyA && c.toKey === keyB) || (c.fromKey === keyB && c.toKey === keyA)) challenges.delete(id);
  }
  const aWhite = o.aWhite != null ? !!o.aWhite : (crypto.randomInt(0, 2) === 1);
  const wKey = aWhite ? keyA : keyB;
  const bKey = aWhite ? keyB : keyA;
  const wConn = aWhite ? connA : connB;
  const bConn = aWhite ? connB : connA;
  const wUser = userByKey(wKey), bUser = userByKey(bKey);
  const code = makeCode();
  const now = Date.now();
  const timeControl = normalizeTimeControl(o.timeControl);
  const room = {
    code: code,
    createdAt: now,
    lastActivity: now,
    timeControl: timeControl,
    baseMs: timeControl * 1000,
    status: 'playing',
    round: 1,
    game: E.createGame(),
    players: { w: createPlayer(wUser.nickname), b: createPlayer(bUser.nickname) },
    clocks: makeClocks(timeControl * 1000),
    drawOffer: null,
    origin: o.origin || 'link',
    public: false,
    spectators: new Set(),
    chat: [],
    recorded: false,
    tournamentId: o.tournamentId || null,
    tournamentMatchId: o.tournamentMatchId || null,
    tournamentName: o.tournamentName || null
  };
  room.clocks.runningSince = room.clocks.timed ? now : null;
  rooms.set(code, room);
  bindPlayer(room, 'w', wConn);
  bindPlayer(room, 'b', bConn);
  sendStart(room, { rematch: false });
  return { ok: true, room: room };
}

function tournamentLabel(match) {
  return match.round === 2 ? 'Final' : 'Semifinal ' + (match.slot + 1);
}

function notifyTournament(t, extra) {
  if (!t) return;
  const payload = Object.assign({ type: 'tournament-update', tournamentId: t.id }, extra || {});
  (t.players || []).forEach(function (key) { sendToAccount(key, payload); });
}

function queueTournamentAdvance(t) {
  if (!t || t.status !== 'running') return;
  if (tournamentTimers.has(t.id)) return;
  const timer = setTimeout(function () {
    tournamentTimers.delete(t.id);
    advanceTournament(accounts.tournaments[t.id]);
  }, 180);
  if (timer && timer.unref) timer.unref();
  tournamentTimers.set(t.id, timer);
}

function queueTournamentAdvanceAll() {
  for (const id of Object.keys(accounts.tournaments)) {
    const t = accounts.tournaments[id];
    if (t && t.status === 'running') queueTournamentAdvance(t);
  }
}

function startTournament(t) {
  if (!t || t.status !== 'open' || (t.players || []).length < (t.size || 4)) return false;
  const arr = t.players.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
  }
  t.status = 'running';
  t.startedAt = Date.now();
  t.matches = [
    { id: 's1', round: 1, slot: 0, a: arr[0], b: arr[1], winner: null, roomCode: null, draws: 0 },
    { id: 's2', round: 1, slot: 1, a: arr[2], b: arr[3], winner: null, roomCode: null, draws: 0 },
    { id: 'f', round: 2, slot: 0, a: null, b: null, winner: null, roomCode: null, draws: 0 }
  ];
  saveAccounts();
  notifyTournament(t, { message: 'Torneio iniciado! As semifinais vão começar.' });
  queueTournamentAdvance(t);
  return true;
}

function handleTournamentResult(room, result, wKey, bKey) {
  const t = accounts.tournaments[room.tournamentId];
  if (!t || t.status !== 'running') return;
  const match = (t.matches || []).find(function (m) { return m.id === room.tournamentMatchId; });
  if (!match || match.winner) return;
  let winnerKey = null;
  if (result && result.winner === 1) winnerKey = wKey;
  else if (result && result.winner === -1) winnerKey = bKey;
  if (winnerKey !== match.a && winnerKey !== match.b) winnerKey = null;
  if (!winnerKey) {
    match.draws = (Number(match.draws) || 0) + 1;
    match.roomCode = null;
    if (match.draws < 2) {
      saveAccounts();
      notifyTournament(t, { message: 'Empate na ' + tournamentLabel(match) + ' — a partida será repetida.' });
      queueTournamentAdvance(t);
      return;
    }
    const ra = userByKey(match.a) ? userByKey(match.a).rating : 0;
    const rb = userByKey(match.b) ? userByKey(match.b).rating : 0;
    winnerKey = ra === rb ? match.a : (ra > rb ? match.a : match.b);
  }
  match.winner = winnerKey;
  match.roomCode = null;
  const winnerUser = userByKey(winnerKey);
  const winnerNick = winnerUser ? winnerUser.nickname : 'Jogador';
  if (match.round === 1) {
    const fin = (t.matches || []).find(function (m) { return m.round === 2; });
    if (fin) {
      if (match.slot === 0) fin.a = winnerKey;
      else fin.b = winnerKey;
    }
    saveAccounts();
    notifyTournament(t, { message: winnerNick + ' venceu a ' + tournamentLabel(match) + '.' });
    queueTournamentAdvance(t);
  } else {
    t.champion = winnerKey;
    t.runnerUp = winnerKey === match.a ? match.b : match.a;
    t.status = 'finished';
    t.finishedAt = Date.now();
    if (winnerUser) {
      winnerUser.stats.tournamentsWon = (Number(winnerUser.stats.tournamentsWon) || 0) + 1;
      winnerUser.honors.unshift({
        type: 'tournament',
        tournamentId: t.id,
        label: 'Campeão — ' + t.name,
        at: Date.now()
      });
      if (winnerUser.honors.length > Club.MAX_HONORS) winnerUser.honors.length = Club.MAX_HONORS;
    }
    saveAccounts();
    notifyTournament(t, { message: winnerNick + ' é o campeão do ' + t.name + '!' });
  }
}

function advanceTournament(t) {
  if (!t || t.status !== 'running') return;
  let changed = false;
  for (const match of (t.matches || [])) {
    if (match.winner || !match.a || !match.b) continue;
    if (match.roomCode) {
      const existing = rooms.get(match.roomCode);
      if (existing) continue;
      match.roomCode = null;
      changed = true;
    }
    const connA = pickConnForDirect(match.a);
    const connB = pickConnForDirect(match.b);
    if (!connA || !connB) continue;
    const res = createDirectRoom(connA, match.a, connB, match.b, {
      origin: 'tournament',
      timeControl: t.timeControl,
      tournamentId: t.id,
      tournamentMatchId: match.id,
      tournamentName: t.name
    });
    if (res.ok) {
      match.roomCode = res.room.code;
      changed = true;
    }
  }
  if (changed) saveAccounts();
}

function recordFinishedGame(room) {
  if (!room || room.recorded) return null;
  room.recorded = true;
  const result = (room.game && room.game.result) || { winner: 0, reason: 'fim' };
  const wKey = roomAccountKey(room, 'w');
  const bKey = roomAccountKey(room, 'b');
  let info = null;
  try {
    Club.ensureAccountsData(accounts);
    info = Club.recordOnlineGame(accounts, {
      wKey: wKey,
      bKey: bKey,
      wNick: (room.players.w && room.players.w.account) || null,
      bNick: (room.players.b && room.players.b.account) || null,
      winner: result.winner,
      reason: result.reason,
      moves: room.game.moves ? room.game.moves.length : 0,
      timeControl: room.timeControl,
      origin: room.origin || 'link',
      tournamentId: room.tournamentId || null,
      tournamentName: room.tournamentName || null
    });
    saveAccounts();
  } catch (err) {
    console.error('Erro ao registrar partida:', err.message);
  }
  if (wKey) sendToAccount(wKey, { type: 'club-update' });
  if (bKey) sendToAccount(bKey, { type: 'club-update' });
  if (room.tournamentId && room.tournamentMatchId) {
    try { handleTournamentResult(room, result, wKey, bKey); }
    catch (err) { console.error('Erro no torneio:', err.message); }
  }
  return info;
}

function finishGame(room, result, extra) {
  room.game = E.finish(room.game, result);
  room.status = 'finished';
  room.clocks.runningSince = null;
  room.drawOffer = null;
  const recorded = recordFinishedGame(room);
  broadcastState(room, Object.assign({ finished: true, ratingChanges: recorded ? recorded.changes : null }, extra || {}));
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
    const recorded = recordFinishedGame(room);
    broadcastState(room, { finished: true, timeout: true, ratingChanges: recorded ? recorded.changes : null });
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
      case 'lobby': return handleLobby(conn);
      case 'spectate': return handleSpectate(conn, msg);
      case 'chat': return handleChat(conn, msg);
      case 'move': return handleMove(conn, msg);
      case 'resign': return handleResign(conn);
      case 'offer-draw': return handleOfferDraw(conn);
      case 'draw-response': return handleDrawResponse(conn, msg);
      case 'rematch': return handleRematch(conn);
      case 'claim': return handleClaim(conn);
      case 'leave': return handleLeave(conn);
      case 'auth': return handleAuth(conn, msg);
      case 'queue-join': return handleQueueJoin(conn, msg);
      case 'queue-leave': return handleQueueLeave(conn);
      case 'challenge-send': return handleChallengeSend(conn, msg);
      case 'challenge-respond': return handleChallengeRespond(conn, msg);
      case 'challenge-cancel': return handleChallengeCancel(conn, msg);
      case 'ping': conn.sendJSON({ type: 'pong', now: Date.now() }); return;
      default: return;
    }
  } catch (err) {
    sendError(conn, 'erro-interno', 'Não foi possível processar a ação.');
  }
}

function leaveCurrentRoom(conn, silent) {
  leaveSpectating(conn);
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
  queueTournamentAdvanceAll();
}

function handleSocketGone(conn) {
  if (!clients.has(conn)) return;
  clients.delete(conn);
  conn.closed = true;
  removeFromQueueByConn(conn);
  leaveCurrentRoom(conn, false);
  setConnAccount(conn, null);
}

function handleAuth(conn, msg) {
  const acc = authConnFromToken(conn, msg.token);
  if (!acc) return sendError(conn, 'nao-autenticado', 'Sessão expirada. Entre novamente.');
  conn.sendJSON({ type: 'auth-ok', nickname: acc.nickname });
}

function handleCreate(conn, msg) {
  if (conn.roomCode) leaveCurrentRoom(conn, false);
  leaveSpectating(conn);
  removeFromQueueByConn(conn);
  const timeControl = normalizeTimeControl(msg.timeControl);
  const isPublic = msg.public !== false;
  const acc = accountFromConnOrMsg(conn, msg);
  const account = acc ? acc.nickname : null;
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
    drawOffer: null,
    origin: 'link',
    public: isPublic,
    spectators: new Set(),
    chat: [],
    recorded: false
  };
  rooms.set(code, room);
  bindPlayer(room, 'w', conn);
  conn.sendJSON({
    type: 'room-created',
    code: code,
    yourColor: 'w',
    token: room.players.w.token,
    timeControl: timeControl,
    public: isPublic,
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
      chat: room.chat || [],
      drawOffer: room.drawOffer,
      rematchVotes: rematchVotes(room)
    });
  }
  broadcastPresence(room);
}

// ------------------------------------------------------------------ lobby público, espectadores e chat
function publicRoomEntry(room) {
  const names = namesMap(room);
  return {
    code: room.code,
    status: room.status,
    timeControl: room.timeControl,
    createdAt: room.createdAt,
    host: names.w,
    guest: names.b,
    rated: isRatedRoom(room),
    spectators: spectatorCount(room),
    connected: connectedMap(room)
  };
}

function handleLobby(conn) {
  const list = [];
  for (const room of rooms.values()) {
    if (room.public === false) continue;
    if (room.status !== 'waiting' && room.status !== 'playing') continue;
    if (room.status === 'waiting' && (!room.players.w || !room.players.w.connected)) continue;
    list.push(publicRoomEntry(room));
  }
  list.sort(function (a, b) {
    if (a.status !== b.status) return a.status === 'waiting' ? -1 : 1;
    return b.createdAt - a.createdAt;
  });
  conn.sendJSON({ type: 'lobby', rooms: list.slice(0, 40), now: Date.now() });
}

function handleSpectate(conn, msg) {
  const code = normalizeCode(msg.code);
  const room = rooms.get(code);
  if (!room) return sendError(conn, 'sala-nao-encontrada', 'Sala não encontrada ou já encerrada.');
  if (conn.roomCode) leaveCurrentRoom(conn, false);
  removeFromQueueByConn(conn);
  leaveSpectating(conn);
  if (!room.spectators) room.spectators = new Set();
  room.spectators.add(conn);
  conn.spectatingCode = code;
  room.lastActivity = Date.now();
  const now = Date.now();
  room.clocks.serverNow = now;
  conn.sendJSON(Object.assign({
    type: 'spectating',
    spectating: true,
    code: room.code,
    status: room.status,
    timeControl: room.timeControl,
    baseMs: room.baseMs,
    round: room.round,
    state: room.game,
    clocks: clocksSnapshot(room, now),
    connected: connectedMap(room),
    names: namesMap(room),
    drawOffer: room.drawOffer,
    chat: room.chat || [],
    rematchVotes: rematchVotes(room)
  }, roomPublicMeta(room)));
  broadcastPresence(room);
}

function handleChat(conn, msg) {
  let room = null, from = null, color = null, isSpectator = false;
  if (conn.roomCode) {
    const r = rooms.get(conn.roomCode);
    const p = r && r.players && r.players[conn.colorKey];
    if (p && p.socket === conn) {
      room = r; from = p.account || 'Visitante'; color = conn.colorKey;
    }
  }
  if (!room && conn.spectatingCode) {
    const r = rooms.get(conn.spectatingCode);
    if (r && r.spectators && r.spectators.has(conn)) {
      room = r; color = 'spec'; isSpectator = true;
      const acc = conn.accountKey ? userByKey(conn.accountKey) : null;
      from = acc ? acc.nickname : 'Espectador';
    }
  }
  if (!room) return sendError(conn, 'sem-sala', 'Você não está em uma sala.');
  const now = Date.now();
  if (conn.lastChatAt && now - conn.lastChatAt < 400) return;
  const text = String(msg.text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240);
  if (!text) return;
  conn.lastChatAt = now;
  const entry = { from: from, color: color, spectator: isSpectator, text: text, at: now };
  if (!room.chat) room.chat = [];
  room.chat.push(entry);
  if (room.chat.length > 60) room.chat.splice(0, room.chat.length - 60);
  room.lastActivity = now;
  const payload = { type: 'chat', from: from, color: color, spectator: isSpectator, text: text, at: now };
  ['w', 'b'].forEach(function (key) { sendToPlayer(room, key, payload); });
  sendToSpectators(room, payload);
}

function handleJoin(conn, msg) {
  const code = normalizeCode(msg.code);
  const room = rooms.get(code);
  if (!room) return sendError(conn, 'sala-nao-encontrada', 'Sala não encontrada. Confira o código ou crie uma nova sala.');
  leaveSpectating(conn);
  const now = Date.now();
  const token = typeof msg.token === 'string' ? msg.token : null;
  const acc = accountFromConnOrMsg(conn, msg);
  const account = acc ? acc.nickname : null;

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
  room.origin = 'link';
  room.recorded = false;
  room.tournamentId = null;
  room.tournamentMatchId = null;
  room.tournamentName = null;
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
  let recorded = null;
  if (room.game.status === 'finished') {
    room.status = 'finished';
    room.clocks.runningSince = null;
    recorded = recordFinishedGame(room);
  } else {
    room.clocks.runningSince = room.clocks.timed ? now : null;
  }
  room.clocks.serverNow = now;
  broadcastState(room, { finished: room.status === 'finished', ratingChanges: recorded ? recorded.changes : null });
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
  if (room.tournamentId) return sendError(conn, 'torneio-sem-revanche', 'Partidas de torneio não têm revanche.');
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
    room.recorded = false;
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
  removeFromQueueByConn(conn);
  leaveCurrentRoom(conn, false);
  conn.sendJSON({ type: 'left' });
}

// ------------------------------------------------------------------ matchmaking e desafios
function connectionAccount(conn, msg) {
  return accountFromConnOrMsg(conn, msg);
}

function removeQueueEntry(entry) {
  const idx = queue.indexOf(entry);
  if (idx >= 0) queue.splice(idx, 1);
}

function tryMatchmaking() {
  const now = Date.now();
  for (let i = queue.length - 1; i >= 0; i--) {
    const e = queue[i];
    if (e.conn.closed || e.conn !== queue[i].conn) queue.splice(i, 1);
  }
  for (let i = 0; i < queue.length; i++) {
    const a = queue[i];
    if (!a || a.conn.closed) continue;
    for (let j = i + 1; j < queue.length; j++) {
      const b = queue[j];
      if (!b || b.conn.closed) continue;
      if (a.key === b.key) continue;
      if (a.timeControl !== b.timeControl) continue;
      const waitedA = Math.max(0, now - a.joinedAt);
      const waitedB = Math.max(0, now - b.joinedAt);
      const waited = Math.max(waitedA, waitedB);
      const maxGap = Math.min(4000, 80 + Math.floor(waited / 5000) * 80);
      if (Math.abs(a.rating - b.rating) > maxGap) continue;
      const res = createDirectRoom(a.conn, a.key, b.conn, b.key, {
        origin: 'matchmaking', timeControl: a.timeControl
      });
      if (!res.ok) {
        // um dos dois ficou ocupado: remove os dois da fila e tenta de novo
        removeQueueEntry(a);
        removeQueueEntry(b);
        sendError(a.conn, res.code || 'fila-indisponivel', res.message || 'Não foi possível iniciar a partida.');
        sendError(b.conn, res.code || 'fila-indisponivel', res.message || 'Não foi possível iniciar a partida.');
        return tryMatchmaking();
      }
      removeQueueEntry(a);
      removeQueueEntry(b);
      return true;
    }
  }
  return false;
}

function handleQueueJoin(conn, msg) {
  const acc = connectionAccount(conn, msg);
  if (!acc) return sendError(conn, 'nao-autenticado', 'Entre na sua conta para jogar partidas ranqueadas.');
  if (isConnBusyPlaying(conn)) return sendError(conn, 'ja-em-partida', 'Você já está em uma partida.');
  if (activeTournamentFor(acc.key)) return sendError(conn, 'ja-em-torneio', 'Você está inscrito em um torneio em andamento.');
  const timeControl = normalizeTimeControl(msg.timeControl) || 300;
  const existing = queue.find(function (e) { return e.key === acc.key; });
  if (existing) {
    if (existing.conn !== conn) { existing.conn = conn; }
    existing.timeControl = timeControl;
    return conn.sendJSON({ type: 'queue-state', queued: true, timeControl: timeControl, position: queue.filter(function (e) { return e.timeControl === timeControl; }).indexOf(existing) + 1, players: queue.filter(function (e) { return e.timeControl === timeControl; }).length });
  }
  const user = userByKey(acc.key);
  const entry = {
    conn: conn, key: acc.key, nickname: acc.nickname, rating: user ? user.rating : Club.START_RATING,
    timeControl: timeControl, joinedAt: Date.now()
  };
  queue.push(entry);
  const waiting = queue.filter(function (e) { return e.timeControl === timeControl; });
  conn.sendJSON({ type: 'queue-state', queued: true, timeControl: timeControl, position: waiting.indexOf(entry) + 1, players: waiting.length });
  tryMatchmaking();
}

function handleQueueLeave(conn) {
  const removed = removeFromQueueByConn(conn);
  conn.sendJSON({ type: 'queue-state', queued: false, removed: removed });
}

function handleChallengeSend(conn, msg) {
  const acc = connectionAccount(conn, msg);
  if (!acc) return sendError(conn, 'nao-autenticado', 'Entre na sua conta para desafiar amigos.');
  const me = userByKey(acc.key);
  const targetKey = nickKey(msg.nickname);
  const target = userByKey(targetKey);
  if (!target) return sendError(conn, 'jogador-nao-encontrado', 'Jogador não encontrado.');
  if (targetKey === acc.key) return sendError(conn, 'desafio-si-mesmo', 'Você não pode desafiar a si mesmo.');
  if (me.friends.indexOf(targetKey) < 0) return sendError(conn, 'nao-e-amigo', 'Só é possível desafiar amigos.');
  if (isConnBusyPlaying(conn)) return sendError(conn, 'ja-em-partida', 'Você já está em uma partida.');
  const targetConn = pickConnForDirect(targetKey);
  if (!targetConn) return sendError(conn, 'jogador-offline', 'Seu amigo não está disponível para jogar agora.');
  const timeControl = normalizeTimeControl(msg.timeControl) || 300;
  let existing = null;
  for (const c of challenges.values()) {
    if (c.fromKey === acc.key && c.toKey === targetKey && c.expiresAt > Date.now()) { existing = c; break; }
  }
  const now = Date.now();
  const id = existing ? existing.id : ('c' + crypto.randomBytes(6).toString('hex'));
  const challenge = {
    id: id, fromKey: acc.key, toKey: targetKey, timeControl: timeControl,
    createdAt: now, expiresAt: now + 30000
  };
  challenges.set(id, challenge);
  sendToAccount(targetKey, {
    type: 'challenge', id: id, from: me.nickname, fromRating: me.rating,
    timeControl: timeControl, expiresAt: challenge.expiresAt
  });
  conn.sendJSON({ type: 'challenge-sent', id: id, to: target.nickname, timeControl: timeControl, expiresAt: challenge.expiresAt });
}

function handleChallengeRespond(conn, msg) {
  const acc = connectionAccount(conn, msg);
  if (!acc) return sendError(conn, 'nao-autenticado', 'Entre na sua conta para responder desafios.');
  const id = typeof msg.id === 'string' ? msg.id : '';
  const challenge = challenges.get(id);
  if (!challenge) return sendError(conn, 'desafio-expirado', 'Este desafio não está mais disponível.');
  if (challenge.toKey !== acc.key) return sendError(conn, 'desafio-invalido', 'Este desafio não é para você.');
  if (challenge.expiresAt <= Date.now()) {
    challenges.delete(id);
    return sendError(conn, 'desafio-expirado', 'O desafio expirou.');
  }
  const me = userByKey(acc.key);
  const from = userByKey(challenge.fromKey);
  if (msg.accept !== true) {
    challenges.delete(id);
    sendToAccount(challenge.fromKey, { type: 'challenge-declined', id: id, by: me ? me.nickname : acc.nickname });
    return conn.sendJSON({ type: 'challenge-answered', id: id, accepted: false });
  }
  const fromConn = pickConnForDirect(challenge.fromKey);
  const toConn = pickConnForDirect(challenge.toKey);
  if (!fromConn) {
    challenges.delete(id);
    return sendError(conn, 'jogador-offline', 'Seu amigo não está mais disponível.');
  }
  if (isConnBusyPlaying(conn)) return sendError(conn, 'ja-em-partida', 'Você já está em uma partida.');
  const res = createDirectRoom(fromConn, challenge.fromKey, toConn, challenge.toKey, {
    origin: 'challenge', timeControl: challenge.timeControl
  });
  if (!res.ok) {
    challenges.delete(id);
    return sendError(conn, res.code || 'desafio-indisponivel', res.message || 'Não foi possível iniciar a partida.');
  }
  challenges.delete(id);
  return conn.sendJSON({ type: 'challenge-answered', id: id, accepted: true });
}

function handleChallengeCancel(conn, msg) {
  const acc = connectionAccount(conn, msg);
  if (!acc) return sendError(conn, 'nao-autenticado', 'Entre na sua conta.');
  const id = typeof msg.id === 'string' ? msg.id : '';
  const challenge = challenges.get(id);
  if (!challenge) return conn.sendJSON({ type: 'challenge-cancelled', id: id });
  if (challenge.fromKey !== acc.key && challenge.toKey !== acc.key) {
    return sendError(conn, 'desafio-invalido', 'Este desafio não é seu.');
  }
  challenges.delete(id);
  if (challenge.fromKey !== acc.key) {
    sendToAccount(challenge.fromKey, { type: 'challenge-declined', id: id, by: acc.nickname });
  }
  return conn.sendJSON({ type: 'challenge-cancelled', id: id });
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
  // matchmaking: aumenta a tolerância de rating com o tempo de espera
  tryMatchmaking();
  const now = Date.now();
  for (const [id, challenge] of challenges) {
    if (!challenge || challenge.expiresAt <= now) {
      challenges.delete(id);
      sendToAccount(challenge.fromKey, { type: 'challenge-expired', id: id });
      sendToAccount(challenge.toKey, { type: 'challenge-expired', id: id });
    }
  }
}, 2000);

setInterval(function () {
  // limpeza de salas antigas ou abandonadas
  const now = Date.now();
  for (const [code, room] of rooms) {
    // Espectadores contam como presença: uma partida assistida não é abandonada.
    if (room.spectators) {
      for (const spec of Array.from(room.spectators)) { if (!spec || spec.closed) room.spectators.delete(spec); }
    }
    const anyConnected = ['w', 'b'].some(function (k) { return room.players[k] && room.players[k].connected; }) || spectatorCount(room) > 0;
    const staleNoPlayers = !anyConnected && now - room.lastActivity > ROOM_TTL_MS;
    const waitingAbandoned = room.status === 'waiting' && !anyConnected && now - room.createdAt > 2 * 60 * 1000;
    const bothGone = !anyConnected && now - room.lastActivity > 3 * 60 * 1000;
    if (staleNoPlayers || waitingAbandoned || bothGone) {
      if (room.spectators) {
        for (const spec of room.spectators) {
          if (spec) { spec.spectatingCode = null; sendError(spec, 'sem-sala', 'A sala que você assistia foi encerrada.'); }
        }
      }
      rooms.delete(code);
    }
  }
}, 15000);

// heartbeat WebSocket (detecta conexões mortas)
let heartbeatTimer = null;
function startHeartbeat() {
  if (heartbeatTimer) return;
  heartbeatTimer = setInterval(function () {
    for (const conn of clients) {
      if (!conn.alive) { handleSocketGone(conn); conn.terminate(); continue; }
      conn.alive = false;
      conn.ping();
    }
  }, 30000);
  if (heartbeatTimer.unref) heartbeatTimer.unref();
}

// Inicia o servidor HTTP + WebSocket (porta e host opcionais; usado também pelos testes).
function startServer(port, host) {
  loadAccounts();
  const listenPort = Number.isFinite(Number(port)) ? Number(port) : PORT;
  const listenHost = host || HOST;
  return new Promise(function (resolve, reject) {
    function onError(err) {
      server.removeListener('listening', onListening);
      reject(err);
    }
    function onListening() {
      server.removeListener('error', onError);
      startHeartbeat();
      const addr = server.address();
      const actualPort = addr && typeof addr === 'object' ? addr.port : listenPort;
      console.log('Damas Brasil rodando em http://localhost:' + actualPort);
      resolve({ port: actualPort, host: listenHost, url: 'http://localhost:' + actualPort });
    }
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(listenPort, listenHost);
  });
}

function stopServer() {
  if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
  for (const conn of clients) { try { conn.close(1001, 'Servidor encerrando'); } catch (e) {} }
  return new Promise(function (resolve) {
    if (!server.listening) return resolve();
    server.close(function () { resolve(); });
    setTimeout(resolve, 800).unref();
  });
}

// encerramento gracioso (somente quando executado diretamente com "node server.js")
function shutdown() {
  stopServer().then(function () { process.exit(0); });
  setTimeout(function () { process.exit(0); }, 1000).unref();
}

if (require.main === module) {
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  startServer(PORT, HOST).catch(function (err) {
    console.error('Não foi possível iniciar o servidor:', err && err.message ? err.message : err);
    process.exit(1);
  });
}

module.exports = {
  server: server,
  startServer: startServer,
  stopServer: stopServer,
  loadAccounts: loadAccounts,
  saveAccounts: saveAccounts,
  setAccountsFile: setAccountsFile,
  getAccountsFile: getAccountsFile,
  accounts: accounts
};
