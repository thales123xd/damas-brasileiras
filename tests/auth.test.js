'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const ROOT = path.join(__dirname, '..');
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'damas-auth-'));
const ACCOUNTS_FILE = path.join(TMP_DIR, 'accounts.json');

let serverProc = null;
let PORT = 0;

function waitUrl(url, timeoutMs) {
  const start = Date.now();
  return new Promise(function (resolve, reject) {
    (function tick() {
      fetch(url).then(function (r) { if (r.ok) resolve(); else throw new Error('status'); })
        .catch(function () {
          if (Date.now() - start > timeoutMs) return reject(new Error('timeout ' + url));
          setTimeout(tick, 80);
        });
    })();
  });
}

function startDamasServer(port) {
  PORT = port;
  return spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: Object.assign({}, process.env, {
      PORT: String(PORT), CLAIM_MS: '300', MIN_TIME_CONTROL: '1', ACCOUNTS_FILE: ACCOUNTS_FILE
    }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
}

async function restartDamasServer() {
  try { serverProc.kill(); } catch (e) { /* já encerrado */ }
  await new Promise(function (resolve) { setTimeout(resolve, 250); });
  serverProc = startDamasServer(PORT);
  await waitUrl('http://127.0.0.1:' + PORT + '/health', 6000);
}

async function postJson(pathname, body) {
  const r = await fetch('http://127.0.0.1:' + PORT + pathname, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  let data = null;
  try { data = await r.json(); } catch (e) { data = null; }
  return { status: r.status, body: data };
}

async function getJson(pathname, token) {
  const r = await fetch('http://127.0.0.1:' + PORT + pathname, {
    headers: token ? { Authorization: 'Bearer ' + token } : {}
  });
  let data = null;
  try { data = await r.json(); } catch (e) { data = null; }
  return { status: r.status, body: data };
}

test.before(async function () {
  serverProc = startDamasServer(4700 + Math.floor(Math.random() * 200));
  await waitUrl('http://127.0.0.1:' + PORT + '/health', 6000);
});

test.after(function () {
  if (serverProc) { try { serverProc.kill(); } catch (e) {} }
  try { fs.rmSync(TMP_DIR, { recursive: true, force: true }); } catch (e) {}
});

test('cadastro por apelido + senha bloqueia nome repetido (inclusive maiúsculas/minúsculas)', async function () {
  const first = await postJson('/api/register', { nickname: 'Mariasilva', password: 'senha123' });
  assert.equal(first.status, 200);
  assert.equal(first.body.ok, true);
  assert.ok(first.body.token);

  const dup1 = await postJson('/api/register', { nickname: 'mariasilva', password: 'outra123' });
  assert.equal(dup1.status, 409);
  assert.equal(dup1.body.code, 'apelido-em-uso');
  const dup2 = await postJson('/api/register', { nickname: 'MARIASILVA', password: 'outra123' });
  assert.equal(dup2.status, 409);
  assert.equal(dup2.body.code, 'apelido-em-uso');

  const login = await postJson('/api/login', { nickname: 'mariasilva', password: 'senha123' });
  assert.equal(login.status, 200);
  assert.equal(login.body.nickname, 'Mariasilva');

  const wrong = await postJson('/api/login', { nickname: 'mariasilva', password: 'errada' });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.body.code, 'credenciais-invalidas');

  const me = await getJson('/api/me', login.body.token);
  assert.equal(me.status, 200);
  assert.equal(me.body.nickname, 'Mariasilva');
  assert.equal(me.body.rating, 1200);
  assert.ok(me.body.profile);
  assert.equal('email' in me.body, false);
  assert.equal('googleLinked' in me.body, false);

  const ranking = await getJson('/api/ranking');
  assert.equal(ranking.status, 200);
  const names = ranking.body.ranking.map(function (p) { return p.nickname; });
  assert.equal(names.filter(function (n) { return n === 'Mariasilva'; }).length, 1);
});

test('contas e sessões por apelido + senha continuam válidas após reiniciar o servidor', async function () {
  const reg = await postJson('/api/register', { nickname: 'Persistente', password: 'senha123' });
  assert.equal(reg.status, 200);
  const token = reg.body.token;

  await restartDamasServer();

  const me = await getJson('/api/me', token);
  assert.equal(me.status, 200);
  assert.equal(me.body.nickname, 'Persistente');

  const login = await postJson('/api/login', { nickname: 'persistente', password: 'senha123' });
  assert.equal(login.status, 200);
  assert.equal(login.body.nickname, 'Persistente');

  const dup = await postJson('/api/register', { nickname: 'PERSISTENTE', password: 'outra123' });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.code, 'apelido-em-uso');

  const disk = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, 'utf8'));
  assert.ok(disk.users.persistente);
  assert.equal(JSON.stringify(disk).toLowerCase().includes('senha123'), false);
});

test('rotas do antigo login com Google não existem mais', async function () {
  const providers = await getJson('/api/auth/providers');
  assert.equal(providers.status, 404);
  assert.equal(providers.body.code, 'nao-encontrado');

  const google = await postJson('/api/auth/google', {
    code: 'codigo-qualquer', codeVerifier: 'v', redirectUri: 'http://127.0.0.1:5555/oauth2callback'
  });
  assert.equal(google.status, 404);
  assert.equal(google.body.code, 'nao-encontrado');
});

test('API e /health liberam CORS para o app de desktop usar servidor remoto', async function () {
  const preflight = await fetch('http://127.0.0.1:' + PORT + '/api/login', {
    method: 'OPTIONS',
    headers: { Origin: 'http://localhost:55555', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type, authorization' }
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), '*');
  assert.match(preflight.headers.get('access-control-allow-headers') || '', /authorization/i);

  const login = await fetch('http://127.0.0.1:' + PORT + '/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:55555' },
    body: JSON.stringify({ nickname: 'Mariasilva', password: 'senha123' })
  });
  assert.equal(login.status, 200);
  assert.equal(login.headers.get('access-control-allow-origin'), '*');

  const health = await fetch('http://127.0.0.1:' + PORT + '/health', { headers: { Origin: 'http://localhost:55555' } });
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('access-control-allow-origin'), '*');
});

test('servidor grava todas as contas no arquivo indicado por --accounts-file (SSD/pasta própria)', async function () {
  const customDir = path.join(TMP_DIR, 'ssd-contas');
  fs.mkdirSync(customDir, { recursive: true });
  const customFile = path.join(customDir, 'accounts.json');
  const ignoredFile = path.join(TMP_DIR, 'nao-usar.json');
  const port = 4900 + Math.floor(Math.random() * 200);
  const proc = spawn(process.execPath, ['server.js', '--accounts-file', customFile], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { PORT: String(port), CLAIM_MS: '300', MIN_TIME_CONTROL: '1', ACCOUNTS_FILE: ignoredFile }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  try {
    await waitUrl('http://127.0.0.1:' + port + '/health', 6000);
    const r = await fetch('http://127.0.0.1:' + port + '/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname: 'NoSSD', password: 'senha123' })
    });
    const body = await r.json();
    assert.equal(r.status, 200);
    assert.equal(body.ok, true);
    const disk = JSON.parse(fs.readFileSync(customFile, 'utf8'));
    assert.ok(disk.users.nossd);
    assert.equal(fs.existsSync(ignoredFile), false);
  } finally {
    try { proc.kill(); } catch (e) {}
  }
});

test('cadastro recusa apelido inválido e senha curta', async function () {
  const badNick = await postJson('/api/register', { nickname: 'ab', password: 'senha123' });
  assert.equal(badNick.status, 400);
  assert.equal(badNick.body.code, 'apelido-invalido');

  const badPass = await postJson('/api/register', { nickname: 'Valido123', password: '123' });
  assert.equal(badPass.status, 400);
  assert.equal(badPass.body.code, 'senha-invalida');
});
