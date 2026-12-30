'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const E = require('../js/engine.js');

const ROOT = path.join(__dirname, '..');
const PORT = 4900 + Math.floor(Math.random() * 400);
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'damas-social-'));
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

test('PWA e novos arquivos estáticos são servidos com o tipo e o conteúdo certos', async function () {
  const manifestRes = await fetch('http://127.0.0.1:' + PORT + '/manifest.webmanifest');
  assert.equal(manifestRes.status, 200);
  const manifest = await manifestRes.json();
  assert.equal(manifest.short_name, 'Damas Brasil');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.length >= 2);
  const sw = await fetch('http://127.0.0.1:' + PORT + '/sw.js');
  assert.equal(sw.status, 200);
  assert.match(await sw.text(), /CORE_ASSETS/);
  const offline = await fetch('http://127.0.0.1:' + PORT + '/offline.html');
  assert.equal(offline.status, 200);
  const lessons = await fetch('http://127.0.0.1:' + PORT + '/js/lessons.js');
  assert.equal(lessons.status, 200);
  assert.match(await lessons.text(), /DamasLessons/);
  const progress = await fetch('http://127.0.0.1:' + PORT + '/js/progress.js');
  assert.equal(progress.status, 200);
  assert.match(await progress.text(), /DamasProgress/);
  const icon = await fetch('http://127.0.0.1:' + PORT + '/icons/icon-192.png');
  assert.equal(icon.status, 200);
  assert.match(icon.headers.get('content-type') || '', /image\/png/);
  const html = await (await fetch('http://127.0.0.1:' + PORT + '/')).text();
  assert.match(html, /id="learnScreen"/);
  assert.match(html, /id="lobbyList"/);
  assert.match(html, /id="chatPanel"/);
  assert.match(html, /manifest\.webmanifest/);
});

test('lobby público: salas privadas ficam de fora e salas públicas aparecem para entrar ou assistir', async function () {
  const host = await connect('host');
  const guest = await connect('guest');
  const watcher = await connect('watcher');

  // sala privada não aparece no lobby
  host.send({ type: 'create', timeControl: 300, public: false });
  const priv = await host.next('room-created');
  assert.equal(priv.public, false);
  watcher.send({ type: 'lobby' });
  let lobby = await watcher.next('lobby');
  assert.equal(lobby.rooms.some(function (r) { return r.code === priv.code; }), false);

  // sala pública vazia aparece aguardando adversário
  host.send({ type: 'create', timeControl: 180, public: true });
  const pub = await host.next('room-created');
  assert.equal(pub.public, true);
  watcher.send({ type: 'lobby' });
  lobby = await watcher.next('lobby');
  const entry = lobby.rooms.find(function (r) { return r.code === pub.code; });
  assert.ok(entry, 'sala pública deveria aparecer no lobby');
  assert.equal(entry.status, 'waiting');
  assert.equal(entry.timeControl, 180);
  assert.equal(entry.guest, null);
  assert.equal(entry.spectators, 0);
  assert.equal(entry.connected.w, true);

  // convidado entra e a sala passa a "playing"
  guest.send({ type: 'join', code: pub.code });
  const starts = await Promise.all([host.next('start'), guest.next('start')]);
  assert.equal(starts[0].public, true);
  watcher.send({ type: 'lobby' });
  lobby = await watcher.next('lobby');
  const playing = lobby.rooms.find(function (r) { return r.code === pub.code; });
  assert.ok(playing);
  assert.equal(playing.status, 'playing');
  assert.equal(playing.connected.b, true);
  assert.equal(playing.connected.w, true);

  host.send({ type: 'leave' });
  guest.close();
  watcher.close();
});

test('espectadores: assistem em tempo real, contam na presença, conversam no chat e saem da sala', async function () {
  const a = await connect('a');
  const b = await connect('b');
  const spec = await connect('spec');
  const spec2 = await connect('spec2');
  a.send({ type: 'create', timeControl: 0, public: true });
  const created = await a.next('room-created');
  b.send({ type: 'join', code: created.code });
  await Promise.all([a.next('start'), b.next('start')]);

  // assistir a uma sala inexistente devolve erro
  spec.send({ type: 'spectate', code: 'ZZZZZ' });
  assert.equal((await spec.next('error')).code, 'sala-nao-encontrada');

  spec.send({ type: 'spectate', code: created.code });
  const spectating = await spec.next('spectating');
  assert.equal(spectating.code, created.code);
  assert.equal(spectating.status, 'playing');
  assert.equal(spectating.spectating, true);
  assert.equal(spectating.state.turn, 1);
  assert.equal(spectating.spectators, 1);
  assert.equal(typeof spectating.names, 'object');
  await a.next(function (m) { return m.type === 'presence' && m.spectators === 1; });
  await b.next(function (m) { return m.type === 'presence' && m.spectators === 1; });

  // espectador não pode jogar nem desistir
  spec.send({ type: 'move', path: [E.parseSquare('c3'), E.parseSquare('b4')] });
  assert.equal((await spec.next('error')).code, 'sem-sala');
  spec.send({ type: 'resign' });
  assert.equal((await spec.next('error')).code, 'sem-sala');

  // lance dos jogadores chega ao espectador
  a.send({ type: 'move', path: [E.parseSquare('c3'), E.parseSquare('b4')] });
  const states = await Promise.all([a.next('state'), b.next('state'), spec.next(function (m) { return m.type === 'state' && m.spectating === true; })]);
  assert.equal(states[2].state.moves.length, 1);
  assert.equal(states[2].state.turn, -1);

  // chat: jogador e espectador conversam entre si
  a.send({ type: 'chat', text: 'Boa partida!' });
  const chatA = await a.next('chat');
  assert.equal(chatA.text, 'Boa partida!');
  assert.equal(chatA.color, 'w');
  assert.equal(chatA.spectator, false);
  await b.next(function (m) { return m.type === 'chat' && m.text === 'Boa partida!'; });
  await spec.next(function (m) { return m.type === 'chat' && m.text === 'Boa partida!'; });

  spec.send({ type: 'chat', text: 'Jogada forte!' });
  const chatSpec = await spec.next('chat');
  assert.equal(chatSpec.spectator, true);
  assert.equal(chatSpec.color, 'spec');
  assert.ok(chatSpec.from);
  await a.next(function (m) { return m.type === 'chat' && m.text === 'Jogada forte!'; });
  await b.next(function (m) { return m.type === 'chat' && m.text === 'Jogada forte!'; });

  // segundo espectador entra, lê o histórico do chat e incrementa a contagem
  spec2.send({ type: 'spectate', code: created.code });
  const spec2Msg = await spec2.next('spectating');
  assert.equal(spec2Msg.spectators, 2);
  assert.equal(Array.isArray(spec2Msg.chat), true);
  assert.equal(spec2Msg.chat.some(function (c) { return c.text === 'Boa partida!'; }), true);
  await spec.next(function (m) { return m.type === 'presence' && m.spectators === 2; });

  // espectador sai: jogadores recebem presença com contagem menor
  spec2.send({ type: 'leave' });
  await a.next(function (m) { return m.type === 'presence' && m.spectators === 1; });
  spec.send({ type: 'leave' });
  await a.next(function (m) { return m.type === 'presence' && m.spectators === 0; });

  // mensagem de chat muito longa é cortada e vazia é ignorada (respeitando o intervalo mínimo)
  await new Promise(function (r) { setTimeout(r, 450); });
  a.send({ type: 'chat', text: '   ' });
  a.send({ type: 'chat', text: 'x'.repeat(400) });
  const longChat = await b.next(function (m) { return m.type === 'chat' && m.text.length > 0; });
  assert.equal(longChat.text.length, 240);

  a.close(); b.close(); spec.close(); spec2.close();
});

test('espectador não fica preso à sala: pode voltar ao lobby e assistir outra sala', async function () {
  const a = await connect('a');
  const b = await connect('b');
  const spec = await connect('spec');
  a.send({ type: 'create', timeControl: 0, public: true });
  const created = await a.next('room-created');
  b.send({ type: 'join', code: created.code });
  await Promise.all([a.next('start'), b.next('start')]);
  spec.send({ type: 'spectate', code: created.code });
  await spec.next('spectating');
  spec.send({ type: 'leave' });
  await spec.next('left');
  await a.next(function (m) { return m.type === 'presence' && m.spectators === 0; });
  // depois de sair, não está mais em sala: chat é recusado
  spec.send({ type: 'chat', text: 'oi' });
  assert.equal((await spec.next('error')).code, 'sem-sala');
  // e consegue assistir de novo
  spec.send({ type: 'spectate', code: created.code });
  const again = await spec.next('spectating');
  assert.equal(again.code, created.code);
  assert.equal(again.spectators, 1);
  a.close(); b.close(); spec.close();
});
