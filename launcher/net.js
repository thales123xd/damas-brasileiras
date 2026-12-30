/*
 * Funções puras de rede compartilhadas entre o processo principal do Electron e os testes.
 */
'use strict';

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
  normalizeServerUrl: normalizeServerUrl
};
