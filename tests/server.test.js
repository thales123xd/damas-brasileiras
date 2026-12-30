'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const E = require('../js/engine.js');

const ROOT = path.join(__dirname, '..');
const PORT = 4300 + Math.floor(Math.random() * 500);
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'damas-test-'));
const ACCOUNTS_FILE = path.join(TMP_DIR, 'accounts.json');
let serverProc = null;

function waitHealth(timeoutMs) {
  const start = Date.now();
  return new Promise(function (resolve, reject) {
    const tick = async function () {
      try {
        const r = await fetch('http://127.0.0.1:' + PORT + '/health');
        if (r.ok) return resolve();
      } catch (e) { /* ainda subindo */ }
      if (Date.now() - start > timeoutMs) return reject(new Error('servidor não iniciou a tempo'));
      setTimeout(tick, 80);
    };
    tick();
  });
}

test.before(async function () {
  serverProc = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { PORT: String(PORT), CLAIM_MS: '300', MIN_TIME_CONTROL: '1', ACCOUNTS_FILE: ACCOUNTS_FILE }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  await waitHealth(6000);
});

test.after(function () {
  if (serverProc) { try { serverProc.kill(); } catch (e) {} }
  try { fs.rmSync(TMP_DIR, { recursive: true, force: true }); } catch (e) {}
});

function connect(name) {
  return new Promise(function (resolve, reject) {
    const ws = new WebSocket('ws://127.0.0.1:' + PORT + '/ws');
    const queue = [];
    const waiters = [];
    const client = {
      name: name || 'cli',
      ws: ws,
      send: function (obj) { ws.send(JSON.stringify(obj)); },
      close: function () { try { ws.close(); } catch (e) {} },
      next: function (pred, timeoutMs) {
        const match = typeof pred === 'string' ? function (m) { return m.type === pred; } : pred;
        const idx = queue.findIndex(match);
        if (idx >= 0) return Promise.resolve(queue.splice(idx, 1)[0]);
        return new Promise(function (res, rej) {
          const w = { pred: match, resolve: res };
          w.timer = setTimeout(function () {
            const i = waiters.indexOf(w);
            if (i >= 0) waiters.splice(i, 1);
            rej(new Error('timeout aguardando mensagem em ' + client.name + '; fila=' + JSON.stringify(queue.slice(0, 5))));
          }, timeoutMs || 3000);
          waiters.push(w);
        });
      }
    };
    ws.addEventListener('message', function (ev) {
      const msg = JSON.parse(ev.data);
      const i = waiters.findIndex(function (w) { return w.pred(msg); });
      if (i >= 0) { const w = waiters.splice(i, 1)[0]; clearTimeout(w.timer); w.resolve(msg); }
      else queue.push(msg);
    });
    ws.addEventListener('open', function () { resolve(client); });
    ws.addEventListener('error', function () { reject(new Error('erro no WebSocket')); });
  });
}

function sendPath(client, from, to) {
  client.send({ type: 'move', path: [E.parseSquare(from), E.parseSquare(to)] });
}

test('HTTP: site estático, health check e bloqueio de arquivos internos', async function () {
  const r = await fetch('http://127.0.0.1:' + PORT + '/');
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /Damas Brasil/);
  const js = await fetch('http://127.0.0.1:' + PORT + '/js/engine.js');
  assert.equal(js.status, 200);
  const analysis = await fetch('http://127.0.0.1:' + PORT + '/js/analysis.js');
  assert.equal(analysis.status, 200);
  assert.match(await analysis.text(), /DamasAnalysis/);
  const tacticsJs = await fetch('http://127.0.0.1:' + PORT + '/js/tactics.js');
  assert.equal(tacticsJs.status, 200);
  assert.match(await tacticsJs.text(), /DamasTactics/);
  const css = await fetch('http://127.0.0.1:' + PORT + '/css/styles.css');
  assert.equal(css.status, 200);
  const bad = await fetch('http://127.0.0.1:' + PORT + '/server.js');
  assert.equal(bad.status, 404);
  const post = await fetch('http://127.0.0.1:' + PORT + '/', { method: 'POST' });
  assert.equal(post.status, 405);
  const h = await (await fetch('http://127.0.0.1:' + PORT + '/health')).json();
  assert.equal(h.ok, true);
});

test('online: criar sala, entrar, jogar, desistir e revanche com troca de cores', async function () {
  const a = await connect();
  const b = await connect();
  a.send({ type: 'create', timeControl: 300 });
  const created = await a.next('room-created');
  assert.equal(created.code.length, 5);
  assert.equal(created.yourColor, 'w');
  assert.equal(created.timeControl, 300);
  assert.equal(created.clocks.timed, true);
  assert.equal(created.clocks.baseMs, 300000);

  b.send({ type: 'join', code: created.code });
  const starts = await Promise.all([a.next('start'), b.next('start')]);
  const startA = starts[0], startB = starts[1];
  assert.equal(startA.yourColor, 'w');
  assert.equal(startB.yourColor, 'b');
  assert.equal(startA.state.turn, 1);
  assert.equal(startA.state.board.filter(function (p) { return p === 1; }).length, 12);
  assert.equal(startA.round, 1);
  assert.equal(startA.token, created.token);
  assert.ok(startB.token && startB.token !== startA.token);

  // não é a vez das pretas
  sendPath(b, 'b6', 'a5');
  assert.equal((await b.next('error')).code, 'nao-e-sua-vez');

  // lance inválido
  sendPath(a, 'c3', 'c4');
  assert.equal((await a.next('error')).code, 'lance-invalido');

  // lance legal
  sendPath(a, 'c3', 'b4');
  const states = await Promise.all([a.next('state'), b.next('state')]);
  assert.equal(states[0].state.moves.length, 1);
  assert.equal(states[0].state.turn, -1);
  assert.equal(E.squareName(states[0].state.moves[0].from), 'c3');
  assert.equal(E.squareName(states[0].state.moves[0].to), 'b4');
  assert.deepEqual(states[0].state.board, states[1].state.board);

  // agora é das pretas: brancas não podem jogar
  sendPath(a, 'd2', 'c3');
  assert.equal((await a.next('error')).code, 'nao-e-sua-vez');

  // desistência das pretas
  b.send({ type: 'resign' });
  const fins = await Promise.all([a.next('state'), b.next('state')]);
  assert.equal(fins[0].state.status, 'finished');
  assert.equal(fins[0].state.result.winner, 1);
  assert.equal(fins[0].state.result.reason, 'desistencia');
  assert.equal(fins[0].finished, true);

  // lance após o fim é recusado
  sendPath(a, 'b4', 'a5');
  const errEnd = await a.next('error');
  assert.equal(errEnd.code, 'partida-encerrada');

  // revanche: precisa dos dois votos
  b.send({ type: 'rematch' });
  await b.next('rematch-waiting');
  const offer = await a.next('rematch-offer');
  assert.equal(offer.from, 'b');
  a.send({ type: 'rematch' });
  const restarts = await Promise.all([a.next('start'), b.next('start')]);
  assert.equal(restarts[0].rematch, true);
  assert.equal(restarts[0].yourColor, 'b');
  assert.equal(restarts[1].yourColor, 'w');
  assert.equal(restarts[0].round, 2);
  assert.equal(restarts[0].state.moves.length, 0);
  assert.equal(restarts[0].state.turn, 1);

  // b agora é brancas e joga
  sendPath(b, 'c3', 'b4');
  const afterRematch = await Promise.all([a.next('state'), b.next('state')]);
  assert.equal(afterRematch[0].state.moves.length, 1);
  assert.equal(afterRematch[0].state.turn, -1);

  a.close();
  b.close();
});

test('online: reconexão por token, sala cheia e encerramento por desconexão', async function () {
  const a = await connect('a');
  const b = await connect('b');
  const c = await connect('c');
  a.send({ type: 'create', timeControl: 0 });
  const created = await a.next('room-created');
  assert.equal(created.clocks.timed, false);
  b.send({ type: 'join', code: created.code });
  await Promise.all([a.next('start'), b.next('start')]);

  // terceiro não entra em sala cheia
  c.send({ type: 'join', code: created.code });
  assert.equal((await c.next('error')).code, 'sala-indisponivel');

  // a (brancas) joga e desconecta
  sendPath(a, 'c3', 'b4');
  await Promise.all([a.next('state'), b.next('state')]);
  a.close();
  const pres = await b.next(function (m) { return m.type === 'presence' && m.connected.w === false; });
  assert.equal(pres.roomStatus, 'playing');

  // volta com o token
  const a2 = await connect('a2');
  a2.send({ type: 'join', code: created.code, token: created.token });
  const rs = await a2.next('room-state');
  assert.equal(rs.yourColor, 'w');
  assert.equal(rs.state.moves.length, 1);
  assert.equal(rs.state.status, 'playing');
  assert.equal(rs.connected.w, true);
  await b.next(function (m) { return m.type === 'presence' && m.connected.w === true; });

  // token errado não toma a vaga
  c.send({ type: 'join', code: created.code, token: 'token-invalido' });
  assert.equal((await c.next('error')).code, 'sala-indisponivel');

  // b (pretas) joga
  sendPath(b, 'b6', 'a5');
  const st = await Promise.all([a2.next('state'), b.next('state')]);
  assert.equal(st[0].state.moves.length, 2);
  assert.equal(st[0].state.turn, 1);

  // b desconecta: a tenta encerrar cedo demais e depois consegue
  b.close();
  await a2.next(function (m) { return m.type === 'presence' && m.connected.b === false; });
  a2.send({ type: 'claim' });
  assert.equal((await a2.next('error')).code, 'aguarde');
  await new Promise(function (r) { setTimeout(r, 450); });
  a2.send({ type: 'claim' });
  const fin = await a2.next(function (m) { return m.type === 'state' && m.finished === true; });
  assert.equal(fin.state.status, 'finished');
  assert.equal(fin.state.result.reason, 'desconexao');
  assert.equal(fin.state.result.winner, 1);

  a2.close();
  c.close();
});

test('online: proposta de empate — recusa e acordo', async function () {
  const a = await connect();
  const b = await connect();
  a.send({ type: 'create', timeControl: 600 });
  const created = await a.next('room-created');
  b.send({ type: 'join', code: created.code });
  await Promise.all([a.next('start'), b.next('start')]);

  a.send({ type: 'offer-draw' });
  await a.next('draw-offer-sent');
  const offer = await b.next('draw-offer');
  assert.equal(offer.from, 'w');

  // quem propôs não pode responder a própria proposta
  a.send({ type: 'draw-response', accept: true });
  assert.equal((await a.next('error')).code, 'sem-proposta');

  b.send({ type: 'draw-response', accept: false });
  const declined = await Promise.all([a.next('draw-declined'), b.next('draw-declined-ack')]);
  assert.equal(declined[0].type, 'draw-declined');

  // agora b propõe e a aceita
  b.send({ type: 'offer-draw' });
  await b.next('draw-offer-sent');
  await a.next('draw-offer');
  a.send({ type: 'draw-response', accept: true });
  const fins = await Promise.all([
    a.next(function (m) { return m.type === 'state' && m.finished === true; }),
    b.next(function (m) { return m.type === 'state' && m.finished === true; })
  ]);
  assert.equal(fins[0].state.result.reason, 'acordo');
  assert.equal(fins[0].state.result.winner, 0);
  assert.equal(fins[1].state.status, 'finished');

  a.close();
  b.close();
});

test('online: estouro de tempo encerra a partida e dá vitória ao adversário', async function () {
  const a = await connect();
  const b = await connect();
  a.send({ type: 'create', timeControl: 1 });
  const created = await a.next('room-created');
  assert.equal(created.timeControl, 1);
  assert.equal(created.clocks.baseMs, 1000);
  b.send({ type: 'join', code: created.code });
  await Promise.all([a.next('start'), b.next('start')]);
  const fin = await a.next(function (m) { return m.type === 'state' && m.finished === true; }, 4500);
  assert.equal(fin.timeout, true);
  assert.equal(fin.state.result.reason, 'tempo');
  assert.equal(fin.state.result.winner, -1);
  const finB = await b.next(function (m) { return m.type === 'state' && m.finished === true; }, 2000);
  assert.equal(finB.state.result.winner, -1);
  a.close();
  b.close();
});

test('online: aceita a captura de 4 peças retornando à casa de origem e3', async function () {
  const a = await connect('pdnW');
  const b = await connect('pdnB');
  a.send({ type: 'create', timeControl: 300 });
  const created = await a.next('room-created');
  b.send({ type: 'join', code: created.code });
  await Promise.all([a.next('start'), b.next('start')]);

  const pathOf = function (squares) { return squares.map(function (s) { return E.parseSquare(s); }); };
  const moves = [
    ['g3', 'h4'], ['f6', 'e5'],
    ['e3', 'd4'], ['e7', 'f6'],
    ['d4', 'c5'], ['b6', 'd4'],
    ['d2', 'e3'], ['e5', 'f4']
  ];
  for (let i = 0; i < moves.length; i++) {
    const client = i % 2 === 0 ? a : b;
    client.send({ type: 'move', path: pathOf(moves[i]) });
    await Promise.all([a.next('state'), b.next('state')]);
  }

  a.send({ type: 'move', path: pathOf(['e3', 'c5', 'e7', 'g5', 'e3']) });
  const states = await Promise.all([a.next('state'), b.next('state')]);
  const st = states[0].state;
  assert.equal(st.turn, E.BLACK);
  assert.equal(st.status, 'playing');
  assert.equal(st.board[E.parseSquare('e3')], 1);
  for (const sq of ['d4', 'd6', 'f6', 'f4']) assert.equal(st.board[E.parseSquare(sq)], 0);
  const rec = st.moves[st.moves.length - 1];
  assert.equal(rec.isCapture, true);
  assert.deepEqual(rec.captures.map(E.squareName), ['d4', 'd6', 'f6', 'f4']);
  assert.equal(rec.path[0], E.parseSquare('e3'));
  assert.equal(rec.path[rec.path.length - 1], E.parseSquare('e3'));
  a.close();
  b.close();
});

// ------------------------------------------------------------------ contas de jogadores
async function postApi(pathname, body) {
  const r = await fetch('http://127.0.0.1:' + PORT + pathname, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {})
  });
  return { status: r.status, body: await r.json() };
}

async function getMe(token) {
  const r = await fetch('http://127.0.0.1:' + PORT + '/api/me', { headers: { Authorization: 'Bearer ' + token } });
  return { status: r.status, body: await r.json() };
}

test('contas: cadastro, login, sessão, logout e senha nunca em texto puro', async function () {
  const nick = 'Maria_' + Math.floor(Math.random() * 100000);
  const reg = await postApi('/api/register', { nickname: nick, password: 'segredo123' });
  assert.equal(reg.status, 200);
  assert.equal(reg.body.ok, true);
  assert.equal(reg.body.nickname, nick);
  assert.ok(reg.body.token && reg.body.token.length >= 32);
  const token = reg.body.token;

  // sessão válida
  const me = await getMe(token);
  assert.equal(me.status, 200);
  assert.equal(me.body.nickname, nick);

  // apelido repetido (sem diferenciar maiúsculas) e validações
  const dup = await postApi('/api/register', { nickname: nick.toUpperCase(), password: 'outra123' });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.code, 'apelido-em-uso');
  assert.equal((await postApi('/api/register', { nickname: 'ab', password: 'segredo123' })).status, 400);
  assert.equal((await postApi('/api/register', { nickname: 'com espaco', password: 'segredo123' })).status, 400);
  assert.equal((await postApi('/api/register', { nickname: 'Bruno_' + Date.now(), password: '123' })).status, 400);

  // senha errada e apelido inexistente
  const badPass = await postApi('/api/login', { nickname: nick, password: 'errada999' });
  assert.equal(badPass.status, 401);
  assert.equal(badPass.body.code, 'credenciais-invalidas');
  assert.equal((await postApi('/api/login', { nickname: 'Ninguem_' + Date.now(), password: 'segredo123' })).status, 401);

  // login correto (apelido sem diferenciar maiúsculas) gera novo token
  const login = await postApi('/api/login', { nickname: nick.toLowerCase(), password: 'segredo123' });
  assert.equal(login.status, 200);
  assert.equal(login.body.nickname, nick);
  assert.notEqual(login.body.token, token);
  assert.equal((await getMe(login.body.token)).body.nickname, nick);

  // logout invalida só o token usado
  assert.equal((await postApi('/api/logout', { token: token })).status, 200);
  assert.equal((await getMe(token)).status, 401);
  assert.equal((await getMe(login.body.token)).status, 200);

  // persistência em arquivo: senha com hash + sal, token não aparece como senha
  const onDisk = fs.readFileSync(ACCOUNTS_FILE, 'utf8');
  assert.ok(!onDisk.includes('segredo123'), 'a senha não pode ser gravada em texto puro');
  const parsed = JSON.parse(onDisk);
  assert.ok(parsed.users);
  const key = Object.keys(parsed.users).find(function (k) { return parsed.users[k].nickname === nick; });
  assert.ok(key);
  assert.equal(parsed.users[key].hash.length, 128);
  assert.ok(parsed.users[key].salt.length >= 16);
  assert.ok(parsed.sessions[login.body.token]);
});

test('contas: sessões e contas sobrevivem ao reinício do servidor', async function () {
  const nick = 'Persist_' + Math.floor(Math.random() * 100000);
  const reg = await postApi('/api/register', { nickname: nick, password: 'guardada123' });
  assert.equal(reg.status, 200);
  const port2 = 4900 + Math.floor(Math.random() * 400);
  const proc2 = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { PORT: String(port2), ACCOUNTS_FILE: ACCOUNTS_FILE }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  try {
    let up = false;
    for (let i = 0; i < 60 && !up; i++) {
      try { up = (await fetch('http://127.0.0.1:' + port2 + '/health')).ok; }
      catch (e) { await new Promise(function (r) { setTimeout(r, 80); }); }
    }
    assert.ok(up, 'servidor reiniciado não subiu');
    const me = await (await fetch('http://127.0.0.1:' + port2 + '/api/me', { headers: { Authorization: 'Bearer ' + reg.body.token } })).json();
    assert.equal(me.ok, true);
    assert.equal(me.nickname, nick);
    const login = await (await fetch('http://127.0.0.1:' + port2 + '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname: nick, password: 'guardada123' })
    })).json();
    assert.equal(login.ok, true);
    assert.equal(login.nickname, nick);
  } finally {
    try { proc2.kill(); } catch (e) {}
  }
});

test('contas: apelidos aparecem nas partidas online e sobrevivem à revanche', async function () {
  const suffix = Math.floor(Math.random() * 100000);
  const regA = await postApi('/api/register', { nickname: 'Ana_' + suffix, password: 'senhaA123' });
  const regB = await postApi('/api/register', { nickname: 'Beto_' + suffix, password: 'senhaB123' });
  assert.equal(regA.status, 200);
  assert.equal(regB.status, 200);
  const a = await connect('ana');
  const b = await connect('beto');
  a.send({ type: 'create', timeControl: 300, authToken: regA.body.token });
  const created = await a.next('room-created');
  assert.equal(created.names.w, regA.body.nickname);
  assert.equal(created.names.b, null);

  b.send({ type: 'join', code: created.code, authToken: regB.body.token });
  const starts = await Promise.all([a.next('start'), b.next('start')]);
  for (const st of starts) {
    assert.equal(st.names.w, regA.body.nickname);
    assert.equal(st.names.b, regB.body.nickname);
  }

  // token inválido não vira conta: continua visitante
  const c = await connect('c');
  const d = await connect('d');
  c.send({ type: 'create', timeControl: 300, authToken: 'token-falso' });
  const created2 = await c.next('room-created');
  assert.equal(created2.names.w, null);
  d.send({ type: 'join', code: created2.code });
  const starts2 = await Promise.all([c.next('start'), d.next('start')]);
  assert.equal(starts2[0].names.w, null);
  assert.equal(starts2[0].names.b, null);
  c.close(); d.close();

  // revanche troca as cores, mas cada apelido continua com a sua conta
  a.send({ type: 'resign' });
  await a.next(function (m) { return m.type === 'state' && m.finished === true; });
  await b.next(function (m) { return m.type === 'state' && m.finished === true; });
  a.send({ type: 'rematch' });
  b.send({ type: 'rematch' });
  const rematch = await Promise.all([a.next('start'), b.next('start')]);
  const aNow = rematch.find(function (m) { return m.yourColor === 'b'; });
  const bNow = rematch.find(function (m) { return m.yourColor === 'w'; });
  assert.ok(aNow && bNow);
  assert.equal(aNow.names.b, regA.body.nickname);
  assert.equal(bNow.names.w, regB.body.nickname);

  a.close();
  b.close();
});

// ------------------------------------------------------------------ clube: ranking, amigos, ELO, fila e torneios
async function getApi(pathname, token) {
  const headers = token ? { Authorization: 'Bearer ' + token } : {};
  const r = await fetch('http://127.0.0.1:' + PORT + pathname, { headers: headers });
  return { status: r.status, body: await r.json() };
}

async function registerPlayer(prefix) {
  const suffix = Math.floor(Math.random() * 100000);
  const nickname = prefix + '_' + suffix;
  const reg = await postApi('/api/register', { nickname: nickname, password: 'senha12345' });
  assert.equal(reg.status, 200, 'cadastro de ' + nickname);
  return { nickname: reg.body.nickname, token: reg.body.token };
}

async function addFriend(a, b) {
  const req = await postApi('/api/friends/request', { token: a.token, nickname: b.nickname });
  assert.equal(req.status, 200);
  const resp = await postApi('/api/friends/respond', { token: b.token, nickname: a.nickname, accept: true });
  assert.equal(resp.status, 200);
}

test('clube: ranking, temporadas, perfil e amizade com presença', async function () {
  const ana = await registerPlayer('Joana');
  const beto = await registerPlayer('Lucas');
  await registerPlayer('Nina');

  const ranking0 = await getApi('/api/ranking');
  assert.equal(ranking0.status, 200);
  const rowA = ranking0.body.ranking.find(function (r) { return r.nickname === ana.nickname; });
  assert.ok(rowA);
  assert.equal(rowA.rating, 1200);
  assert.ok(rowA.rank >= 1);
  assert.equal((await getApi('/api/club/me')).status, 401);

  const seasons = await getApi('/api/seasons');
  assert.equal(seasons.status, 200);
  assert.match(seasons.body.current.id, /^\d{4}-\d{2}$/);
  assert.ok(Array.isArray(seasons.body.current.standings));
  assert.ok(Array.isArray(seasons.body.past));

  const me0 = await getApi('/api/club/me', ana.token);
  assert.equal(me0.status, 200);
  assert.equal(me0.body.profile.nickname, ana.nickname);
  assert.equal(me0.body.profile.rating, 1200);
  assert.equal(me0.body.profile.stats.games, 0);
  assert.equal(me0.body.profile.stats.winRate, 0);
  assert.deepEqual(me0.body.friends, []);
  assert.deepEqual(me0.body.history, []);

  // validações de amizade
  assert.equal((await postApi('/api/friends/request', { token: ana.token, nickname: ana.nickname })).body.code, 'amigo-si-mesmo');
  assert.equal((await postApi('/api/friends/request', { token: ana.token, nickname: 'Ninguem_' + Date.now() })).body.code, 'jogador-nao-encontrado');
  assert.equal((await postApi('/api/friends/request', { token: 'invalido', nickname: beto.nickname })).status, 401);

  // pedido e aceite
  assert.equal((await postApi('/api/friends/request', { token: ana.token, nickname: beto.nickname })).status, 200);
  const incoming = await getApi('/api/club/me', beto.token);
  assert.equal(incoming.body.incomingRequests.length, 1);
  assert.equal(incoming.body.incomingRequests[0].nickname, ana.nickname);
  assert.equal((await postApi('/api/friends/request', { token: ana.token, nickname: beto.nickname })).body.code, 'pedido-ja-enviado');
  assert.equal((await postApi('/api/friends/respond', { token: beto.token, nickname: ana.nickname, accept: true })).status, 200);
  const friendsA = await getApi('/api/club/me', ana.token);
  assert.equal(friendsA.body.friends.length, 1);
  assert.equal(friendsA.body.friends[0].nickname, beto.nickname);
  assert.equal(friendsA.body.friends[0].online, false);
  assert.equal((await postApi('/api/friends/request', { token: ana.token, nickname: beto.nickname })).body.code, 'ja-sao-amigos');

  // presença via WebSocket: B entra, depois A entra e B recebe a atualização
  const wsA = await connect('ana-club');
  const wsB = await connect('beto-club');
  wsB.send({ type: 'auth', token: beto.token });
  assert.equal((await wsB.next('auth-ok')).nickname, beto.nickname);
  wsA.send({ type: 'auth', token: ana.token });
  assert.equal((await wsA.next('auth-ok')).nickname, ana.nickname);
  const presence = await wsB.next(function (m) { return m.type === 'presence-update' && m.nickname === ana.nickname; });
  assert.equal(presence.online, true);
  const friendsOnline = await getApi('/api/club/me', beto.token);
  assert.equal(friendsOnline.body.friends[0].online, true);
  assert.equal(friendsOnline.body.friends[0].nickname, ana.nickname);

  // remover amizade
  assert.equal((await postApi('/api/friends/remove', { token: ana.token, nickname: beto.nickname })).status, 200);
  assert.equal((await getApi('/api/club/me', ana.token)).body.friends.length, 0);
  assert.equal((await getApi('/api/club/me', beto.token)).body.friends.length, 0);

  // desafio só entre amigos
  wsA.send({ type: 'challenge-send', nickname: beto.nickname, timeControl: 300 });
  assert.equal((await wsA.next('error')).code, 'nao-e-amigo');
  wsA.close(); wsB.close();
});

test('clube: desafio entre amigos, partida valendo ELO e histórico', async function () {
  const ana = await registerPlayer('Duda');
  const beto = await registerPlayer('Rafa');
  await addFriend(ana, beto);
  const wsA = await connect('ana-duel');
  const wsB = await connect('beto-duel');
  wsA.send({ type: 'auth', token: ana.token });
  wsB.send({ type: 'auth', token: beto.token });
  await Promise.all([wsA.next('auth-ok'), wsB.next('auth-ok')]);

  // recusa de desafio
  wsA.send({ type: 'challenge-send', nickname: beto.nickname, timeControl: 300 });
  const sent = await wsA.next('challenge-sent');
  const challenge = await wsB.next('challenge');
  assert.equal(challenge.from, ana.nickname);
  assert.equal(challenge.timeControl, 300);
  wsB.send({ type: 'challenge-respond', id: challenge.id, accept: false });
  assert.equal((await wsA.next('challenge-declined')).id, sent.id);
  await wsB.next('challenge-answered');

  // aceite inicia a partida ranqueada
  wsA.send({ type: 'challenge-send', nickname: beto.nickname, timeControl: 300 });
  const sent2 = await wsA.next('challenge-sent');
  const ch2 = await wsB.next('challenge');
  wsB.send({ type: 'challenge-respond', id: ch2.id, accept: true });
  const starts = await Promise.all([wsA.next('start'), wsB.next('start')]);
  assert.equal(starts[0].code, starts[1].code);
  assert.equal(starts[0].rated, true);
  assert.equal(starts[0].origin, 'challenge');
  const white = starts[0].yourColor === 'w' ? wsA : wsB;
  const black = starts[0].yourColor === 'w' ? wsB : wsA;
  const whiteName = white === wsA ? ana.nickname : beto.nickname;
  const blackName = white === wsA ? beto.nickname : ana.nickname;
  assert.equal(starts[0].names.w, whiteName);
  assert.equal(starts[0].names.b, blackName);
  assert.ok(sent2.id);

  // pretas desistem: brancas vencem e ganham ELO
  black.send({ type: 'resign' });
  const fins = await Promise.all([
    white.next(function (m) { return m.type === 'state' && m.finished === true; }),
    black.next(function (m) { return m.type === 'state' && m.finished === true; })
  ]);
  assert.equal(fins[0].state.result.winner, 1);
  assert.ok(fins[0].ratingChanges && fins[0].ratingChanges.w);
  const delta = fins[0].ratingChanges.w.delta;
  assert.ok(delta > 0);
  assert.equal(fins[1].ratingChanges.b.delta, -delta);

  const winnerToken = white === wsA ? ana.token : beto.token;
  const loserToken = white === wsA ? beto.token : ana.token;
  const winnerName = white === wsA ? ana.nickname : beto.nickname;
  const loserName = white === wsA ? beto.nickname : ana.nickname;
  const meW = await getApi('/api/club/me', winnerToken);
  assert.equal(meW.body.profile.rating, 1200 + delta);
  assert.equal(meW.body.profile.peakRating, 1200 + delta);
  assert.equal(meW.body.profile.stats.games, 1);
  assert.equal(meW.body.profile.stats.wins, 1);
  assert.equal(meW.body.profile.stats.winRate, 100);
  assert.equal(meW.body.profile.stats.currentStreak, 1);
  assert.equal(meW.body.profile.season.points, 3);
  assert.equal(meW.body.profile.season.wins, 1);
  assert.equal(meW.body.history.length, 1);
  assert.equal(meW.body.history[0].result, 'win');
  assert.equal(meW.body.history[0].opponent, loserName);
  assert.equal(meW.body.history[0].ratingChange, delta);
  assert.equal(meW.body.history[0].mode, 'challenge');
  assert.equal(meW.body.history[0].rated, true);

  const meL = await getApi('/api/club/me', loserToken);
  assert.equal(meL.body.profile.rating, 1200 - delta);
  assert.equal(meL.body.profile.stats.losses, 1);
  assert.equal(meL.body.profile.stats.currentStreak, 0);
  assert.equal(meL.body.history[0].result, 'loss');
  assert.equal(meL.body.history[0].opponent, winnerName);
  assert.equal(meL.body.history[0].ratingChange, -delta);

  const ranking = (await getApi('/api/ranking')).body.ranking;
  const rw = ranking.find(function (r) { return r.nickname === winnerName; });
  const rl = ranking.find(function (r) { return r.nickname === loserName; });
  assert.equal(rw.rating, 1200 + delta);
  assert.equal(rw.games, 1);
  assert.equal(rw.wins, 1);
  assert.equal(rw.winRate, 100);
  assert.equal(rw.currentStreak, 1);
  assert.equal(rl.rating, 1200 - delta);
  assert.ok(rw.rank < rl.rank);
  assert.ok(rw.online);

  const seasons = (await getApi('/api/seasons')).body;
  const standW = seasons.current.standings.find(function (r) { return r.nickname === winnerName; });
  assert.ok(standW);
  assert.equal(standW.points, 3);
  assert.equal(standW.wins, 1);

  // persistência em disco: partida e ELO gravados
  const disk = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, 'utf8'));
  assert.ok(disk.seasons && disk.currentSeasonId);
  assert.ok(Object.values(disk.users).some(function (u) { return u.history && u.history.length > 0 && u.rating !== 1200; }));

  wsA.close(); wsB.close();
});

test('clube: matchmaking por tempo e ELO aproximado', async function () {
  const p1 = await registerPlayer('Fila');
  const p2 = await registerPlayer('Fila');
  const ws1 = await connect('fila1');
  const ws2 = await connect('fila2');
  ws1.send({ type: 'auth', token: p1.token });
  ws2.send({ type: 'auth', token: p2.token });
  await Promise.all([ws1.next('auth-ok'), ws2.next('auth-ok')]);

  // visitante não entra na fila
  const anon = await connect('anon-fila');
  anon.send({ type: 'queue-join', timeControl: 300 });
  assert.equal((await anon.next('error')).code, 'nao-autenticado');
  anon.close();

  // entra e sai da fila
  ws1.send({ type: 'queue-join', timeControl: 300 });
  const q1 = await ws1.next('queue-state');
  assert.equal(q1.queued, true);
  assert.equal(q1.timeControl, 300);
  assert.equal(q1.players, 1);
  ws1.send({ type: 'queue-leave' });
  const left = await ws1.next(function (m) { return m.type === 'queue-state' && m.queued === false; });
  assert.equal(left.removed, true);

  // dois jogadores na mesma fila começam a partida
  ws1.send({ type: 'queue-join', timeControl: 300 });
  await ws1.next(function (m) { return m.type === 'queue-state' && m.queued === true; });
  ws2.send({ type: 'queue-join', timeControl: 300 });
  const starts = await Promise.all([ws1.next('start'), ws2.next('start')]);
  assert.equal(starts[0].code, starts[1].code);
  assert.equal(starts[0].origin, 'matchmaking');
  assert.equal(starts[0].rated, true);
  assert.equal(starts[0].timeControl, 300);
  const white = starts[0].yourColor === 'w' ? ws1 : ws2;
  const black = starts[0].yourColor === 'w' ? ws2 : ws1;
  assert.equal(starts[0].names.w, white === ws1 ? p1.nickname : p2.nickname);
  assert.equal(starts[0].names.b, white === ws1 ? p2.nickname : p1.nickname);

  // empate por acordo: meio ponto e ELO inalterado entre iguais
  white.send({ type: 'offer-draw' });
  await black.next('draw-offer');
  black.send({ type: 'draw-response', accept: true });
  const fins = await Promise.all([
    white.next(function (m) { return m.type === 'state' && m.finished === true; }),
    black.next(function (m) { return m.type === 'state' && m.finished === true; })
  ]);
  assert.equal(fins[0].state.result.winner, 0);
  assert.equal(fins[0].ratingChanges.w.delta, 0);
  assert.equal(fins[0].ratingChanges.b.delta, 0);

  const me1 = await getApi('/api/club/me', p1.token);
  assert.equal(me1.body.profile.stats.draws, 1);
  assert.equal(me1.body.profile.stats.games, 1);
  assert.equal(me1.body.profile.stats.winRate, 0);
  assert.equal(me1.body.profile.season.points, 1);
  assert.equal(me1.body.history[0].mode, 'matchmaking');
  assert.equal(me1.body.history[0].result, 'draw');

  ws1.close(); ws2.close();
});

test('clube: torneio mata-mata de 4 jogadores, semifinais, final e campeão', async function () {
  const players = [];
  for (let i = 0; i < 4; i++) players.push(await registerPlayer('T' + i));
  const clients = [];
  for (let i = 0; i < 4; i++) clients.push(await connect('torneio-' + i));
  for (let i = 0; i < 4; i++) {
    clients[i].send({ type: 'auth', token: players[i].token });
    await clients[i].next('auth-ok');
  }

  const created = await postApi('/api/tournaments/create', { token: players[0].token, timeControl: 300 });
  assert.equal(created.status, 200);
  const tid = created.body.tournament.id;
  assert.equal(created.body.tournament.status, 'open');
  assert.equal(created.body.tournament.players.length, 1);
  // já inscrito não cria outro
  assert.equal((await postApi('/api/tournaments/create', { token: players[0].token })).body.code, 'ja-em-torneio');

  for (let i = 1; i <= 2; i++) {
    const joined = await postApi('/api/tournaments/join', { token: players[i].token, id: tid });
    assert.equal(joined.status, 200);
    assert.equal(joined.body.tournament.status, 'open');
  }
  const listed = await getApi('/api/tournaments');
  assert.ok(listed.body.tournaments.some(function (t) { return t.id === tid && t.status === 'open'; }));

  const last = await postApi('/api/tournaments/join', { token: players[3].token, id: tid });
  assert.equal(last.status, 200);
  assert.equal(last.body.tournament.status, 'running');
  assert.equal(last.body.tournament.matches.length, 3);

  // semifinais: todos recebem 'start'; pretas de cada sala desistem
  const semis = await Promise.all(clients.map(function (c) { return c.next('start', 5000); }));
  const codes = Array.from(new Set(semis.map(function (s) { return s.code; })));
  assert.equal(codes.length, 2);
  const winners = [];
  for (const code of codes) {
    const idx = semis.findIndex(function (s) { return s.code === code && s.yourColor === 'b'; });
    assert.ok(idx >= 0);
    const wIdx = semis.findIndex(function (s) { return s.code === code && s.yourColor === 'w'; });
    winners.push(clients[wIdx]);
    clients[idx].send({ type: 'resign' });
  }
  await Promise.all(clients.map(function (c) { return c.next(function (m) { return m.type === 'state' && m.finished === true; }, 5000); }));

  // final começa entre os vencedores
  const finalStarts = await Promise.all(winners.map(function (c) { return c.next('start', 5000); }));
  assert.equal(finalStarts[0].code, finalStarts[1].code);
  assert.equal(finalStarts[0].tournamentId, tid);
  assert.equal(finalStarts[0].origin, 'tournament');
  assert.match(finalStarts[0].tournamentName, /Torneio Relâmpago/);
  const finalBlackIdx = finalStarts.findIndex(function (s) { return s.yourColor === 'b'; });
  const championClient = winners[1 - finalBlackIdx];
  const championStart = finalStarts[1 - finalBlackIdx];
  const championPlayerIdx = clients.indexOf(championClient);
  const champion = players[championPlayerIdx];
  const runner = players[clients.indexOf(winners[finalBlackIdx])];
  assert.ok(championStart);

  winners[finalBlackIdx].send({ type: 'resign' });
  await Promise.all(winners.map(function (c) { return c.next(function (m) { return m.type === 'state' && m.finished === true; }, 5000); }));

  // atualização do torneio chega aos jogadores
  const update = await championClient.next(function (m) { return m.type === 'tournament-update' && /campeão/.test(m.message || ''); }, 5000);
  assert.equal(update.tournamentId, tid);

  const tours = (await getApi('/api/tournaments')).body.tournaments;
  const done = tours.find(function (t) { return t.id === tid; });
  assert.equal(done.status, 'finished');
  assert.equal(done.champion.nickname, champion.nickname);
  assert.equal(done.runnerUp.nickname, runner.nickname);
  const finalMatch = done.matches.find(function (m) { return m.round === 2; });
  assert.equal(finalMatch.winner.nickname, champion.nickname);

  const champMe = await getApi('/api/club/me', champion.token);
  assert.equal(champMe.body.profile.stats.tournamentsWon, 1);
  assert.equal(champMe.body.profile.stats.games, 2);
  assert.equal(champMe.body.profile.stats.wins, 2);
  assert.ok(champMe.body.profile.honors.some(function (h) { return h.type === 'tournament' && /Campeão/.test(h.label); }));
  assert.ok(champMe.body.profile.title);
  assert.equal(champMe.body.history.length, 2);
  assert.ok(champMe.body.history.every(function (h) { return h.mode === 'tournament' && h.tournamentId === tid; }));

  const rank = (await getApi('/api/ranking')).body.ranking;
  const champRank = rank.find(function (r) { return r.nickname === champion.nickname; });
  assert.ok(champRank.rating > 1200);
  assert.equal(champRank.tournamentsWon, 1);
  assert.ok(champRank.title);

  for (const c of clients) c.close();
});

// ------------------------------------------------------------------ academia tática, perfil público e conquistas
test('tática e perfil: envio diário/rush, ranking, perfil público, relação de amizade e conquistas', async function () {
  const ana = await registerPlayer('Tatica');
  const beto = await registerPlayer('Rush');
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

  // perfil público sem autenticação e validações
  assert.equal((await getApi('/api/profile')).status, 400);
  assert.equal((await getApi('/api/profile?nick=Ninguem_' + Date.now())).status, 404);
  const pub = await getApi('/api/profile?nick=' + encodeURIComponent(ana.nickname.toLowerCase()));
  assert.equal(pub.status, 200);
  assert.equal(pub.body.ok, true);
  assert.equal(pub.body.relation, 'none');
  assert.equal(pub.body.profile.nickname, ana.nickname);
  assert.equal(pub.body.profile.rating, 1200);
  assert.equal(pub.body.profile.achievements.length, 14);
  assert.ok(pub.body.profile.achievements.every(function (b) { return b.unlocked === false; }));
  assert.equal(pub.body.profile.tactics.totalSolved, 0);
  assert.equal(pub.body.profile.tactics.rushBest, 0);
  assert.ok(Array.isArray(pub.body.history));
  assert.equal(pub.body.history.every(function (h) { return !('opponentKey' in h); }), true);

  // envios exigem conta
  assert.equal((await postApi('/api/tactics/submit', { kind: 'daily', date: today, difficulty: 'easy' })).status, 401);
  assert.equal((await postApi('/api/tactics/submit', { token: ana.token, kind: 'outro' })).status, 400);
  const badDate = await postApi('/api/tactics/submit', { token: ana.token, kind: 'daily', date: '2000-01-01', difficulty: 'easy' });
  assert.equal(badDate.status, 400);
  assert.equal(badDate.body.code, 'data-invalida');
  const badDiff = await postApi('/api/tactics/submit', { token: ana.token, kind: 'daily', date: today, difficulty: 'turbo' });
  assert.equal(badDiff.status, 400);
  assert.equal(badDiff.body.code, 'dificuldade-invalida');

  // tática do dia: fácil, repetição, médio e difícil completam o dia
  let r = await postApi('/api/tactics/submit', { token: ana.token, kind: 'daily', date: today, difficulty: 'easy' });
  assert.equal(r.status, 200);
  assert.equal(r.body.newlySolved, true);
  assert.equal(r.body.completedDay, false);
  assert.equal(r.body.tactics.totalSolved, 1);
  assert.equal(r.body.tactics.dailyCompletedToday, false);
  r = await postApi('/api/tactics/submit', { token: ana.token, kind: 'daily', date: today, difficulty: 'easy' });
  assert.equal(r.status, 200);
  assert.equal(r.body.newlySolved, false);
  assert.equal(r.body.tactics.totalSolved, 1);
  await postApi('/api/tactics/submit', { token: ana.token, kind: 'daily', date: today, difficulty: 'medium' });
  r = await postApi('/api/tactics/submit', { token: ana.token, kind: 'daily', date: today, difficulty: 'hard' });
  assert.equal(r.status, 200);
  assert.equal(r.body.newlySolved, true);
  assert.equal(r.body.completedDay, true);
  assert.equal(r.body.firstCompletion, true);
  assert.equal(r.body.tactics.dailyCompletedToday, true);
  assert.equal(r.body.tactics.dailyStreak, 1);
  assert.equal(r.body.tactics.totalSolved, 3);

  // dia anterior completo (tolerância de fuso) eleva a sequência para 2
  for (const diff of ['easy', 'medium', 'hard']) {
    await postApi('/api/tactics/submit', { token: ana.token, kind: 'daily', date: yesterday, difficulty: diff });
  }
  let me = await getApi('/api/club/me', ana.token);
  assert.equal(me.status, 200);
  assert.equal(me.body.profile.tactics.totalSolved, 6);
  assert.equal(me.body.profile.tactics.dailyStreak, 2);
  assert.equal(me.body.profile.tactics.dailySolvedDays, 2);
  assert.equal(me.body.profile.achievements.length, 14);
  const tatico = me.body.profile.achievements.find(function (b) { return b.id === 'tatico-25'; });
  assert.equal(tatico.unlocked, false);
  assert.equal(tatico.progress.current, 6);
  assert.equal(tatico.progress.target, 25);

  // Rush: validação, recorde e ranking público
  const badRush = await postApi('/api/tactics/submit', { token: ana.token, kind: 'rush', score: 50, solved: 0 });
  assert.equal(badRush.status, 400);
  assert.equal(badRush.body.code, 'pontuacao-invalida');
  assert.equal((await postApi('/api/tactics/submit', { token: ana.token, kind: 'rush', score: -1, solved: 2 })).status, 400);
  r = await postApi('/api/tactics/submit', { token: ana.token, kind: 'rush', score: 480, solved: 3 });
  assert.equal(r.status, 200);
  assert.equal(r.body.newBest, true);
  assert.equal(r.body.tactics.rushBest, 480);
  assert.equal(r.body.tactics.totalSolved, 9);
  assert.equal(r.body.tactics.rushRuns, 1);
  r = await postApi('/api/tactics/submit', { token: ana.token, kind: 'rush', score: 320, solved: 2 });
  assert.equal(r.status, 200);
  assert.equal(r.body.newBest, false);
  assert.equal(r.body.tactics.rushBest, 480);
  assert.equal(r.body.tactics.totalSolved, 11);

  let tr = await getApi('/api/tactics/ranking');
  assert.equal(tr.status, 200);
  let row = tr.body.ranking.find(function (x) { return x.nickname === ana.nickname; });
  assert.ok(row);
  assert.equal(row.rushBest, 480);
  assert.equal(row.totalSolved, 11);
  assert.equal(row.dailyStreak, 2);
  assert.equal(row.online, false);
  assert.equal(tr.body.ranking.some(function (x) { return x.nickname === beto.nickname; }), false);
  // ranking é público e ordenado por recorde no Rush
  r = await postApi('/api/tactics/submit', { token: beto.token, kind: 'rush', score: 900, solved: 4 });
  assert.equal(r.status, 200);
  tr = await getApi('/api/tactics/ranking');
  const idxA = tr.body.ranking.findIndex(function (x) { return x.nickname === ana.nickname; });
  const idxB = tr.body.ranking.findIndex(function (x) { return x.nickname === beto.nickname; });
  assert.ok(idxB >= 0 && idxA > idxB, 'Beto (900) fica à frente de Ana (480)');

  // perfil público reflete tática, conquistas e relação de amizade
  const pubAna = await getApi('/api/profile?nick=' + encodeURIComponent(ana.nickname), ana.token);
  assert.equal(pubAna.status, 200);
  assert.equal(pubAna.body.relation, 'self');
  assert.equal(pubAna.body.profile.tactics.rushBest, 480);
  assert.equal(pubAna.body.profile.tactics.totalSolved, 11);
  assert.equal(pubAna.body.profile.achievements.length, 14);
  const pubBetoAnon = await getApi('/api/profile?nick=' + encodeURIComponent(beto.nickname));
  assert.equal(pubBetoAnon.body.relation, 'none');
  assert.equal(pubBetoAnon.body.profile.tactics.rushBest, 900);

  // pedido de amizade: outgoing para quem enviou, incoming para quem recebeu
  const req = await postApi('/api/friends/request', { token: ana.token, nickname: beto.nickname });
  assert.equal(req.status, 200);
  const profBetoFromAna = await getApi('/api/profile?nick=' + encodeURIComponent(beto.nickname), ana.token);
  assert.equal(profBetoFromAna.body.relation, 'outgoing');
  const profAnaFromBeto = await getApi('/api/profile?nick=' + encodeURIComponent(ana.nickname), beto.token);
  assert.equal(profAnaFromBeto.body.relation, 'incoming');
  // token inválido no perfil não derruba a consulta pública
  const profAnonWithBadToken = await getApi('/api/profile?nick=' + encodeURIComponent(ana.nickname), 'token-invalido');
  assert.equal(profAnonWithBadToken.status, 200);
  assert.equal(profAnonWithBadToken.body.relation, 'none');
  const resp = await postApi('/api/friends/respond', { token: beto.token, nickname: ana.nickname, accept: true });
  assert.equal(resp.status, 200);
  const friendView = await getApi('/api/profile?nick=' + encodeURIComponent(beto.nickname), ana.token);
  assert.equal(friendView.body.relation, 'friend');
  assert.equal(friendView.body.profile.friendsCount, 1);
});

test('tática: contas antigas sem campo tactics são normalizadas ao carregar o servidor', async function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'damas-legacy-'));
  const file = path.join(dir, 'accounts.json');
  const legacy = {
    users: {
      velho: {
        nickname: 'Velho', salt: 'x', hash: 'y', createdAt: 1, rating: 1320,
        stats: { games: 3, wins: 2, losses: 1, draws: 0, currentStreak: 1, bestStreak: 2 },
        history: [{ opponent: 'Alguém', result: 'win', at: 10, opponentKey: 'segredo' }],
        friends: [], friendRequests: { incoming: {}, outgoing: {} }
      }
    },
    sessions: {},
    tournaments: {},
    seasons: {},
    counters: {}
  };
  fs.writeFileSync(file, JSON.stringify(legacy), 'utf8');
  const port2 = 5300 + Math.floor(Math.random() * 400);
  const proc2 = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { PORT: String(port2), ACCOUNTS_FILE: file }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  try {
    let up = false;
    for (let i = 0; i < 60 && !up; i++) {
      try { up = (await fetch('http://127.0.0.1:' + port2 + '/health')).ok; }
      catch (e) { await new Promise(function (r) { setTimeout(r, 80); }); }
    }
    assert.ok(up, 'servidor com conta antiga subiu');
    const profile = await (await fetch('http://127.0.0.1:' + port2 + '/api/profile?nick=Velho')).json();
    assert.equal(profile.ok, true);
    assert.equal(profile.profile.rating, 1320);
    assert.equal(profile.profile.tactics.totalSolved, 0);
    assert.equal(profile.profile.tactics.rushBest, 0);
    assert.equal(profile.profile.achievements.length, 14);
    assert.equal(profile.profile.achievements.find(function (b) { return b.id === 'primeira-vitoria'; }).unlocked, true);
    assert.equal(profile.history.length, 1);
    assert.equal('opponentKey' in profile.history[0], false);
  } finally {
    try { proc2.kill(); } catch (e) {}
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
  }
});
