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
