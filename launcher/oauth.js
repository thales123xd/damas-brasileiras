/*
 * Funções puras compartilhadas entre o processo principal do Electron e os testes:
 * PKCE, URL de autorização do Google e validação do endereço do servidor.
 */
'use strict';

const crypto = require('crypto');

function base64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function createPkce() {
  const verifier = base64url(crypto.randomBytes(48)); // 64 caracteres URL-safe
  const challenge = base64url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier: verifier, challenge: challenge };
}

function createState() {
  return base64url(crypto.randomBytes(18));
}

function buildGoogleAuthUrl(opts) {
  const o = opts || {};
  if (!o.clientId) throw new Error('clientId obrigatório');
  if (!o.redirectUri) throw new Error('redirectUri obrigatório');
  const url = new URL(o.authUrl || 'https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', o.clientId);
  url.searchParams.set('redirect_uri', o.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', o.scope || 'openid email profile');
  url.searchParams.set('state', o.state || '');
  url.searchParams.set('code_challenge', o.codeChallenge || '');
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('access_type', 'online');
  url.searchParams.set('prompt', 'select_account');
  return url.toString();
}

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Aceita apenas http(s) e devolve a URL sem barra no final; vazio => fallback.
function normalizeServerUrl(raw, fallback) {
  const text = String(raw == null ? '' : raw).trim();
  if (!text) return fallback || '';
  let parsed;
  try { parsed = new URL(text); } catch (e) { return fallback || ''; }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return fallback || '';
  return parsed.origin + parsed.pathname.replace(/\/+$/, '');
}

module.exports = {
  base64url: base64url,
  createPkce: createPkce,
  createState: createState,
  buildGoogleAuthUrl: buildGoogleAuthUrl,
  escapeHtml: escapeHtml,
  normalizeServerUrl: normalizeServerUrl
};
