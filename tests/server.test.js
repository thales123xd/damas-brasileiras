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
