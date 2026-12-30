'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const oauth = require('../launcher/oauth.js');

test('PKCE gera verificador e desafio S256 válidos', function () {
  const pkce = oauth.createPkce();
  assert.match(pkce.verifier, /^[A-Za-z0-9_-]{43,128}$/);
  assert.match(pkce.challenge, /^[A-Za-z0-9_-]{43}$/);
  const expected = crypto.createHash('sha256').update(pkce.verifier).digest('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  assert.equal(pkce.challenge, expected);
  assert.notEqual(oauth.createPkce().verifier, pkce.verifier);
});

test('URL de autorização do Google inclui os parâmetros OAuth esperados', function () {
  const url = new URL(oauth.buildGoogleAuthUrl({
    clientId: 'abc.apps.googleusercontent.com',
    redirectUri: 'http://127.0.0.1:4567/oauth2callback',
    state: 'estado123',
    codeChallenge: 'desafioXYZ'
  }));
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(url.searchParams.get('client_id'), 'abc.apps.googleusercontent.com');
  assert.equal(url.searchParams.get('redirect_uri'), 'http://127.0.0.1:4567/oauth2callback');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('scope'), 'openid email profile');
  assert.equal(url.searchParams.get('state'), 'estado123');
  assert.equal(url.searchParams.get('code_challenge'), 'desafioXYZ');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.throws(function () { oauth.buildGoogleAuthUrl({ redirectUri: 'http://x' }); });
});

test('normalizeServerUrl aceita apenas http(s) e remove barra final', function () {
  assert.equal(oauth.normalizeServerUrl('https://damas.exemplo.com/', 'local'), 'https://damas.exemplo.com');
  assert.equal(oauth.normalizeServerUrl('http://localhost:3000//', 'local'), 'http://localhost:3000');
  assert.equal(oauth.normalizeServerUrl('https://exemplo.com/app/', 'local'), 'https://exemplo.com/app');
  assert.equal(oauth.normalizeServerUrl('javascript:alert(1)', 'local'), 'local');
  assert.equal(oauth.normalizeServerUrl('arquivo:///c:/x', 'local'), 'local');
  assert.equal(oauth.normalizeServerUrl('', 'local'), 'local');
  assert.equal(oauth.normalizeServerUrl('nao-e-url', 'local'), 'local');
});

test('escapeHtml neutraliza caracteres perigosos', function () {
  assert.equal(oauth.escapeHtml('<img src=x onerror="a&b">'), '&lt;img src=x onerror=&quot;a&amp;b&quot;&gt;');
});
