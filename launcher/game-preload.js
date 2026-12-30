'use strict';

/*
 * Preload da janela do jogo: injeta a conta logada no launcher no localStorage
 * do site (mesmo formato que o site já usa) antes de qualquer script da página rodar.
 */
(function () {
  try {
    const args = Array.isArray(process.argv) ? process.argv : [];
    let nickname = '';
    let token = '';
    args.forEach(function (arg) {
      if (arg.indexOf('--damas-nick=') === 0) nickname = arg.slice('--damas-nick='.length);
      if (arg.indexOf('--damas-token=') === 0) token = arg.slice('--damas-token='.length);
    });
    if (!token || !nickname) return;
    let current = null;
    try { current = JSON.parse(window.localStorage.getItem('damas.account') || 'null'); } catch (e) { current = null; }
    if (!current || current.token !== token || current.nickname !== nickname) {
      window.localStorage.setItem('damas.account', JSON.stringify({ nickname: nickname, token: token }));
    }
  } catch (e) { /* localStorage indisponível: o site abre na tela de login normalmente */ }
})();
