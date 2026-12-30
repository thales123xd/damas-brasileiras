'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const ROOT = path.join(__dirname, '..');
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'damas-auth-'));
const ACCOUNTS_FILE = path.join(TMP_DIR, 'accounts.json');

let serverProc = null;
let mockProc = null;
let PORT = 0;
let MOCK_PORT = 0;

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

// Mock do Google: /token e /userinfo controlados por variáveis do teste.
const mockState = {
  tokenStatus: 200,
  lastTokenForm: null,
  userinfo: null,
  userinfoStatus: 200
};

function startMockGoogle() {
  return new Promise(function (resolve) {
    const srv = http.createServer(function (req, res) {
      const chunks = [];
      req.on('data', function (c) { chunks.push(c); });
      req.on('end', function () {
        const body = Buffer.concat(chunks).toString('utf8');
        if (req.method === 'POST' && req.url === '/token') {
          mockState.lastTokenForm = new URLSearchParams(body);
          if (mockState.tokenStatus !== 200) {
            res.writeHead(mockState.tokenStatus, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: 'invalid_grant' }));
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ access_token: 'token-google-123', token_type: 'Bearer' }));
        }
        if (req.method === 'GET' && req.url === '/userinfo') {
          if (req.headers.authorization !== 'Bearer token-google-123' || mockState.userinfoStatus !== 200) {
            res.writeHead(401, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: 'invalid_token' }));
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify(mockState.userinfo));
        }
        res.writeHead(404); res.end();
      });
    });
    srv.listen(0, '127.0.0.1', function () {
      MOCK_PORT = srv.address().port;
      mockProc = srv;
      resolve();
    });
  });
}

function startDamasServer(port, extraEnv) {
  PORT = port;
  return spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: Object.assign({}, process.env, {
      PORT: String(PORT), CLAIM_MS: '300', MIN_TIME_CONTROL: '1', ACCOUNTS_FILE: ACCOUNTS_FILE,
      GOOGLE_CLIENT_ID: 'cliente-teste.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: '',
      GOOGLE_TOKEN_URL: 'http://127.0.0.1:' + MOCK_PORT + '/token',
      GOOGLE_USERINFO_URL: 'http://127.0.0.1:' + MOCK_PORT + '/userinfo'
    }, extraEnv || {}),
    stdio: ['ignore', 'pipe', 'pipe']
  });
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
  return { status: r.status, body: await r.json() };
}

test.before(async function () {
  await startMockGoogle();
  serverProc = startDamasServer(4700 + Math.floor(Math.random() * 200));
  await waitUrl('http://127.0.0.1:' + PORT + '/health', 6000);
});

test.after(function () {
  if (serverProc) { try { serverProc.kill(); } catch (e) {} }
  if (mockProc) { try { mockProc.close(); } catch (e) {} }
  try { fs.rmSync(TMP_DIR, { recursive: true, force: true }); } catch (e) {}
});

test('provedores de login: Google habilitado quando GOOGLE_CLIENT_ID existe', async function () {
  const r = await getJson('/api/auth/providers');
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.password, true);
  assert.equal(r.body.google.enabled, true);
  assert.equal(r.body.google.clientId, 'cliente-teste.apps.googleusercontent.com');
  assert.match(r.body.google.authUrl, /^https:\/\/accounts\.google\.com/);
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

  const me = await getJson('/api/me', login.body.token);
  assert.equal(me.status, 200);
  assert.equal(me.body.nickname, 'Mariasilva');
  assert.equal(me.body.googleLinked, false);
  assert.equal(me.body.email, null);
});

test('login com Google cria conta nova com apelido derivado do e-mail e reutiliza no próximo login', async function () {
  mockState.tokenStatus = 200;
  mockState.userinfoStatus = 200;
  mockState.userinfo = { sub: 'google-sub-1', email: 'Maria.Silva@gmail.com', email_verified: true, name: 'Maria Silva' };

  const first = await postJson('/api/auth/google', {
    code: 'codigo-bom', codeVerifier: 'verificador-pkce', redirectUri: 'http://127.0.0.1:5555/oauth2callback'
  });
  assert.equal(first.status, 200);
  assert.equal(first.body.ok, true);
  assert.equal(first.body.created, true);
  // "mariasilva" já existe (conta por senha), então o Google recebe um apelido livre
  assert.equal(first.body.nickname, 'mariasilva2');
  assert.ok(first.body.token);
  assert.equal(mockState.lastTokenForm.get('grant_type'), 'authorization_code');
  assert.equal(mockState.lastTokenForm.get('code'), 'codigo-bom');
  assert.equal(mockState.lastTokenForm.get('code_verifier'), 'verificador-pkce');
  assert.equal(mockState.lastTokenForm.get('client_id'), 'cliente-teste.apps.googleusercontent.com');
  assert.equal(mockState.lastTokenForm.get('redirect_uri'), 'http://127.0.0.1:5555/oauth2callback');

  const me = await getJson('/api/me', first.body.token);
  assert.equal(me.status, 200);
  assert.equal(me.body.nickname, 'mariasilva2');
  assert.equal(me.body.email, 'maria.silva@gmail.com');
  assert.equal(me.body.googleLinked, true);

  // segundo login com o mesmo Google: mesma conta, sem duplicar
  const second = await postJson('/api/auth/google', {
    code: 'codigo-bom', codeVerifier: 'verificador-pkce', redirectUri: 'http://127.0.0.1:5555/oauth2callback'
  });
  assert.equal(second.status, 200);
  assert.equal(second.body.created, false);
  assert.equal(second.body.nickname, 'mariasilva2');
  assert.notEqual(second.body.token, first.body.token);

  // conta só do Google não entra por senha
  const pwd = await postJson('/api/login', { nickname: 'mariasilva2', password: 'qualquer' });
  assert.equal(pwd.status, 401);

  const ranking = await getJson('/api/ranking');
  assert.equal(ranking.status, 200);
  const names = ranking.body.ranking.map(function (p) { return p.nickname; });
  assert.equal(names.filter(function (n) { return n === 'mariasilva2'; }).length, 1);
});

test('login com Google recusa código inválido, e-mail não verificado e redirect suspeito', async function () {
  mockState.tokenStatus = 400;
  const bad = await postJson('/api/auth/google', {
    code: 'codigo-ruim', codeVerifier: 'v', redirectUri: 'http://127.0.0.1:5555/oauth2callback'
  });
  assert.equal(bad.status, 401);
  assert.equal(bad.body.code, 'google-recusado');

  mockState.tokenStatus = 200;
  mockState.userinfoStatus = 200;
  mockState.userinfo = { sub: 'google-sub-2', email: 'semverificado@gmail.com', email_verified: false };
  const unverified = await postJson('/api/auth/google', {
    code: 'codigo-bom', codeVerifier: 'v', redirectUri: 'http://127.0.0.1:5555/oauth2callback'
  });
  assert.equal(unverified.status, 401);
  assert.equal(unverified.body.code, 'google-recusado');

  const suspicious = await postJson('/api/auth/google', {
    code: 'codigo-bom', codeVerifier: 'v', redirectUri: 'https://site-malicioso.example/oauth2callback'
  });
  assert.equal(suspicious.status, 400);
  assert.equal(suspicious.body.code, 'oauth-invalido');

  const missing = await postJson('/api/auth/google', { redirectUri: 'http://127.0.0.1:5555/oauth2callback' });
  assert.equal(missing.status, 400);
  assert.equal(missing.body.code, 'oauth-invalido');
});

test('contas e sessões do Google continuam válidas após reiniciar o servidor', async function () {
  mockState.tokenStatus = 200;
  mockState.userinfoStatus = 200;
  mockState.userinfo = { sub: 'google-sub-3', email: 'persistente@gmail.com', email_verified: true, name: 'Persistente' };

  const reg = await postJson('/api/auth/google', {
    code: 'codigo-bom', codeVerifier: 'v', redirectUri: 'http://127.0.0.1:5666/oauth2callback'
  });
  assert.equal(reg.status, 200);
  assert.equal(reg.body.nickname, 'persistente');
  const token = reg.body.token;

  try { serverProc.kill(); } catch (e) {}
  await new Promise(function (resolve) { setTimeout(resolve, 250); });
  serverProc = startDamasServer(PORT);
  await new Promise(function (resolve, reject) {
    const start = Date.now();
    (function tick() {
      fetch('http://127.0.0.1:' + PORT + '/health').then(function (r) { if (r.ok) resolve(); else throw new Error(); })
        .catch(function () {
          if (Date.now() - start > 6000) return reject(new Error('servidor não voltou'));
          setTimeout(tick, 100);
        });
    })();
  });

  const me = await getJson('/api/me', token);
  assert.equal(me.status, 200);
  assert.equal(me.body.nickname, 'persistente');
  assert.equal(me.body.email, 'persistente@gmail.com');
  assert.equal(me.body.googleLinked, true);

  const again = await postJson('/api/auth/google', {
    code: 'codigo-bom', codeVerifier: 'v', redirectUri: 'http://127.0.0.1:5666/oauth2callback'
  });
  assert.equal(again.status, 200);
  assert.equal(again.body.created, false);
  assert.equal(again.body.nickname, 'persistente');
});

test('sem GOOGLE_CLIENT_ID o provedor Google fica desabilitado e a rota responde 503', async function () {
  const port = PORT + 300;
  const file = path.join(TMP_DIR, 'no-google.json');
  const proc = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: Object.assign({}, process.env, {
      PORT: String(port), ACCOUNTS_FILE: file, GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: ''
    }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  try {
    await waitUrl('http://127.0.0.1:' + port + '/health', 6000);
    const prov = await (await fetch('http://127.0.0.1:' + port + '/api/auth/providers')).json();
    assert.equal(prov.google.enabled, false);
    assert.equal(prov.password, true);
    const r = await fetch('http://127.0.0.1:' + port + '/api/auth/google', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'x', redirectUri: 'http://127.0.0.1:1/oauth2callback' })
    });
    assert.equal(r.status, 503);
    const body = await r.json();
    assert.equal(body.code, 'google-indisponivel');
  } finally {
    try { proc.kill(); } catch (e) {}
  }
});
