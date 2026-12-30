'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('../launcher/net.js');

test('normalizeServerUrl aceita apenas http(s) e remove barra final', function () {
  assert.equal(net.normalizeServerUrl('https://damas.exemplo.com/', 'local'), 'https://damas.exemplo.com');
  assert.equal(net.normalizeServerUrl('http://localhost:3000//', 'local'), 'http://localhost:3000');
  assert.equal(net.normalizeServerUrl('https://exemplo.com/app/', 'local'), 'https://exemplo.com/app');
  assert.equal(net.normalizeServerUrl('javascript:alert(1)', 'local'), 'local');
  assert.equal(net.normalizeServerUrl('arquivo:///c:/x', 'local'), 'local');
  assert.equal(net.normalizeServerUrl('', 'local'), 'local');
  assert.equal(net.normalizeServerUrl('nao-e-url', 'local'), 'local');
  assert.equal(net.normalizeServerUrl(null, 'local'), 'local');
});

test('app de desktop carrega a interface empacotada e aceita servidor remoto só para dados', function () {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.join(__dirname, '..');
  const preload = fs.readFileSync(path.join(root, 'launcher', 'game-preload.js'), 'utf8');
  const main = fs.readFileSync(path.join(root, 'launcher', 'main.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'js', 'app.js'), 'utf8');
  assert.match(preload, /damasApp/);
  assert.match(preload, /damas-api-base/);
  assert.match(preload, /app-win-controls/);
  assert.match(main, /frame:\s*false/);
  assert.match(main, /--damas-api-base=/);
  assert.match(app, /APP_API_BASE/);
  assert.match(app, /apiPath\('\/health'\)/);
});

test('launcher permite escolher a pasta das contas no SSD e trocar o arquivo em tempo real', function () {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.join(__dirname, '..');
  const main = fs.readFileSync(path.join(root, 'launcher', 'main.js'), 'utf8');
  const preload = fs.readFileSync(path.join(root, 'launcher', 'preload.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'launcher', 'index.html'), 'utf8');
  const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  assert.match(main, /dataDir/);
  assert.match(main, /choose-data-folder/);
  assert.match(main, /showOpenDialog/);
  assert.match(main, /setAccountsFile/);
  assert.match(preload, /chooseDataFolder/);
  assert.match(html, /btnChooseDataFolder/);
  assert.match(server, /--accounts-file/);
  assert.match(server, /function setAccountsFile/);
});

test('launcher não expõe mais API de login com Google', function () {
  const fs = require('node:fs');
  const path = require('node:path');
  const dir = path.join(__dirname, '..', 'launcher');
  const preload = fs.readFileSync(path.join(dir, 'preload.js'), 'utf8');
  const main = fs.readFileSync(path.join(dir, 'main.js'), 'utf8');
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  const renderer = fs.readFileSync(path.join(dir, 'launcher.js'), 'utf8');
  for (const source of [preload, main, html, renderer]) {
    assert.equal(/google|oauth2callback|btnGoogle/i.test(source), false);
  }
  assert.equal(fs.existsSync(path.join(dir, 'oauth.js')), false);
});
