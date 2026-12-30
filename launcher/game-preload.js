'use strict';

/*
 * Preload da janela do jogo no app Electron:
 * - injeta a conta logada no launcher no localStorage (mesmo formato que o site já usa)
 * - informa à interface empacotada qual servidor usar para contas/clube/online
 *   (vazio = servidor local embutido; preenchido = servidor remoto configurado)
 * - monta a barra de janela nativa (arrastar, minimizar, maximizar, fechar)
 */
(function () {
  const electron = require('electron');
  const contextBridge = electron.contextBridge;
  const ipcRenderer = electron.ipcRenderer;
  const args = Array.isArray(process.argv) ? process.argv : [];
  let nickname = '';
  let token = '';
  let apiBase = '';
  args.forEach(function (arg) {
    if (arg.indexOf('--damas-nick=') === 0) nickname = arg.slice('--damas-nick='.length);
    if (arg.indexOf('--damas-token=') === 0) token = arg.slice('--damas-token='.length);
    if (arg.indexOf('--damas-api-base=') === 0) apiBase = arg.slice('--damas-api-base='.length);
  });

  try {
    if (token && nickname) {
      let current = null;
      try { current = JSON.parse(window.localStorage.getItem('damas.account') || 'null'); } catch (e) { current = null; }
      if (!current || current.token !== token || current.nickname !== nickname) {
        window.localStorage.setItem('damas.account', JSON.stringify({ nickname: nickname, token: token }));
      }
    }
  } catch (e) { /* localStorage indisponível: o jogo abre na tela de conta normalmente */ }

  try {
    contextBridge.exposeInMainWorld('damasApp', {
      isApp: true,
      apiBase: apiBase || ''
    });
  } catch (e) { /* bridge indisponível */ }

  const ICONS = {
    min: '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M1 6h10" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>',
    max: '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><rect x="1.5" y="1.5" width="9" height="9" rx="1" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>',
    close: '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M1.5 1.5l9 9M10.5 1.5l-9 9" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>'
  };

  function makeButton(cls, title, icon, channel) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'app-win-btn ' + cls;
    btn.title = title;
    btn.setAttribute('aria-label', title);
    btn.innerHTML = icon;
    btn.addEventListener('click', function () { ipcRenderer.send(channel); });
    return btn;
  }

  function mountWindowChrome() {
    try {
      if (document.getElementById('appWinControls')) return;
      document.body.classList.add('damas-electron');
      const topbar = document.getElementById('topbar');
      if (!topbar) return;
      const wrap = document.createElement('div');
      wrap.id = 'appWinControls';
      wrap.className = 'app-win-controls';
      wrap.setAttribute('role', 'group');
      wrap.setAttribute('aria-label', 'Controles da janela');
      wrap.appendChild(makeButton('min', 'Minimizar', ICONS.min, 'win:minimize'));
      wrap.appendChild(makeButton('max', 'Maximizar ou restaurar', ICONS.max, 'win:toggle-maximize'));
      wrap.appendChild(makeButton('close', 'Fechar', ICONS.close, 'win:close'));
      topbar.appendChild(wrap);
      topbar.addEventListener('dblclick', function (ev) {
        const t = ev.target;
        if (t && t.closest && t.closest('button, a, input, select, textarea')) return;
        ipcRenderer.send('win:toggle-maximize');
      });
    } catch (e) { /* sem chrome customizado: janela continua utilizável */ }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountWindowChrome);
  else mountWindowChrome();
})();
