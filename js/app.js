/* ==========================================================================
   Damas Brasil — aplicação (interface, jogo local/CPU e cliente online)
   ========================================================================== */
(function () {
  'use strict';

  const E = window.DamasEngine;
  const AI = window.DamasAI;
  const Analysis = window.DamasAnalysis;
  const Sound = window.DamasSound;

  // ------------------------------------------------------------------ utilidades
  const $ = function (sel, root) { return (root || document).querySelector(sel); };
  const $$ = function (sel, root) { return Array.from((root || document).querySelectorAll(sel)); };
  function escapeHTML(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function keyToColor(key) { return key === 'w' ? 1 : -1; }
  function colorToKey(color) { return color === 1 ? 'w' : 'b'; }
  function colorName(color) { return color === 1 ? 'brancas' : 'pretas'; }
  function colorNameCap(color) { return color === 1 ? 'Brancas' : 'Pretas'; }
  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
  function nowPerf() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  function setText(el, text) { if (el && el.textContent !== text) el.textContent = text; }

  const CROWN_SVG = '<svg class="crown" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18h18l-1.4-9-4.4 3.7L12 5l-3.2 7.7L4.4 9z" fill="#f0b94f" stroke="#7a4e0d" stroke-width="1.1" stroke-linejoin="round"/><rect x="3.2" y="18.6" width="17.6" height="2.4" rx="1.1" fill="#f6d88a" stroke="#7a4e0d" stroke-width="1"/></svg>';
  const LEVEL_NAMES = { easy: 'Fácil', medium: 'Médio', hard: 'Difícil', master: 'Mestre', coach: 'Treinador' };
  const CPU_TIME_LIMITS = { medium: 650, hard: 1500, coach: 850, master: 2200 };
  const CPU_MIN_DELAY = { easy: 480, medium: 420, hard: 260, coach: 420, master: 220 };
  const TIME_LABELS = { 0: 'Sem limite', 300: '5 min', 600: '10 min', 900: '15 min', 1800: '30 min' };

  // ------------------------------------------------------------------ preferências
  const store = {
    get: function (key, fallback) {
      try { const v = localStorage.getItem(key); return v === null ? fallback : v; } catch (e) { return fallback; }
    },
    set: function (key, value) {
      try { localStorage.setItem(key, String(value)); } catch (e) { /* modo privado */ }
    }
  };
  const session = {
    get: function (key) { try { return sessionStorage.getItem(key); } catch (e) { return null; } },
    set: function (key, value) { try { sessionStorage.setItem(key, value); } catch (e) {} },
    remove: function (key) { try { sessionStorage.removeItem(key); } catch (e) {} }
  };

  const settings = {
    time: Number(store.get('damas.time', 600)),
    level: store.get('damas.level', 'medium'),
    color: Number(store.get('damas.color', 1)),
    sound: store.get('damas.sound', '1') !== '0'
  };
  if ([300, 600, 900, 1800, 0].indexOf(settings.time) < 0) settings.time = 600;
  if (!LEVEL_NAMES[settings.level]) settings.level = 'medium';
  if (settings.color !== 1 && settings.color !== -1) settings.color = 1;

  function loadStoredAccount() {
    try {
      const v = JSON.parse(store.get('damas.account', 'null'));
      if (v && typeof v.token === 'string' && typeof v.nickname === 'string' && v.token) return { nickname: v.nickname, token: v.token };
    } catch (e) { /* valor inválido */ }
    return { nickname: null, token: null };
  }

  // ------------------------------------------------------------------ estado global
  const app = {
    screen: 'home',
    mode: null,               // 'local' | 'cpu' | 'online'
    game: null,               // estado do motor
    clock: null,              // relógio local/CPU
    undoStack: [],
    hint: null,
    hintTimer: null,
    resultSoundPlayedFor: null,
    account: loadStoredAccount(), // conta do jogador (apelido + token de sessão)
    view: {
      perspective: 1,
      squares: new Map(),
      pieceEls: new Map(),
      idBoard: new Array(64).fill(0),
      nextId: 1,
      selectedFrom: null,
      prefix: [],
      candidates: [],
      legalMoves: [],
      movesByFrom: new Map(),
      captureRequired: false,
      maxCaptures: 0,
      minorCaptureExists: false,
      animToken: 0,
      valid: false
    },
    cpu: {
      level: 'medium', humanColor: 1, cpuColor: -1, thinking: false, reqId: 0, timer: null,
      thinkSeq: 0, worker: null, workerFailed: false, workerSeq: 0, pending: new Map()
    },
    online: {
      ws: null, connectPromise: null, connected: false, intentionalClose: false,
      roomCode: null, myColor: 1, token: null, timeControl: 600, status: 'idle',
      round: 0, movePending: false, clocks: null, drawOffer: null, rematchRequested: false,
      rematchOpponentRequested: false, rematchVotes: { w: false, b: false },
      connectedMap: { w: true, b: true }, opponentDisconnectedAt: null,
      names: { w: null, b: null }, rated: false, origin: 'link', ratings: { w: null, b: null }, ratingChanges: null,
      tournamentId: null, tournamentName: null, clubRetryTimer: null,
      reconnectAttempts: 0, pending: null, serverOffline: undefined, needsRejoin: false,
      reconnectTimer: null, lastDiscShown: null
    },
    analysis: {
      token: null, running: false, result: null, error: null,
      progress: { done: 0, total: 0 }
    },
    club: {
      tab: 'ranking', data: null, ranking: null, seasons: null, tournaments: null,
      loading: false, needsRefresh: false, error: null, challenges: [], sentChallenge: null
    },
    queue: { queued: false, joining: false, timeControl: 0, since: 0, position: 0, players: 0 },
    moveRatings: [],
    coach: { seq: 0, pending: false, last: null },
    gameId: 0,
    modal: null,
    confirmCallback: null,
    clockUi: { lastTickSecond: null, lastTickColor: null }
  };

  // ------------------------------------------------------------------ toasts
  function toast(message, type, duration) {
    const wrap = $('#toastWrap');
    if (!wrap) return;
    const el = document.createElement('div');
    el.className = 'toast ' + (type || 'info');
    const icons = { error: '!', success: '✓', info: 'i', warn: '!' };
    el.innerHTML = '<span class="toast-ico" aria-hidden="true">' + (icons[type] || 'i') + '</span><span>' + escapeHTML(message) + '</span>';
    wrap.appendChild(el);
    while (wrap.children.length > 3) wrap.removeChild(wrap.firstElementChild);
    setTimeout(function () {
      el.classList.add('out');
      setTimeout(function () { if (el.parentNode === wrap) wrap.removeChild(el); }, 260);
    }, duration || 3200);
  }

  function setHint(text, tone, ms) {
    app.hint = { text: text, tone: tone || 'danger' };
    clearTimeout(app.hintTimer);
    app.hintTimer = setTimeout(function () {
      app.hint = null;
      if (app.screen === 'game') renderStatus();
    }, ms || 2600);
    if (app.screen === 'game') renderStatus();
  }
  function clearHint() {
    clearTimeout(app.hintTimer);
    app.hint = null;
  }

  // ------------------------------------------------------------------ modais
  function openModal(html, opts) {
    const options = opts || {};
    const root = $('#modalRoot');
    app.modal = {
      dismissible: options.dismissible !== false,
      onDismiss: options.onDismiss || null,
      label: options.label || 'Janela'
    };
    root.innerHTML = '<div class="modal-card ' + (options.cardClass || '') + '" role="dialog" aria-modal="true" aria-label="' + escapeHTML(app.modal.label) + '">' + html + '</div>';
    root.hidden = false;
    document.body.classList.add('modal-open');
    setTimeout(function () {
      const focusEl = root.querySelector('[data-autofocus]') || root.querySelector('button, input, [tabindex]');
      if (focusEl) { try { focusEl.focus({ preventScroll: true }); } catch (e) { focusEl.focus(); } }
    }, 30);
  }

  function closeModal(byUser) {
    const root = $('#modalRoot');
    if (!root || root.hidden) return;
    const m = app.modal;
    root.hidden = true;
    root.innerHTML = '';
    document.body.classList.remove('modal-open');
    app.modal = null;
    if (byUser && m && typeof m.onDismiss === 'function') m.onDismiss();
  }

  function rulesModalHtml() {
    return '' +
      '<div class="modal-head">' +
        '<div><span class="eyebrow">Regras oficiais · 64 casas</span><h2>Damas brasileiras, sem dúvida</h2></div>' +
        '<button class="icon-close" type="button" data-modal-close aria-label="Fechar regras">×</button>' +
      '</div>' +
      '<p class="modal-lead">As regras abaixo seguem a modalidade brasileira de 64 casas: captura obrigatória, Lei da Maioria, dama voadora e as contagens de empate da CBJD.</p>' +
      '<div class="rules-toc" aria-hidden="true"><span>Tabuleiro</span><span>Movimento</span><span>Captura</span><span>Lei da Maioria</span><span>Promoção</span><span>Empates</span></div>' +
      '<div class="rule-block"><h3><span class="rule-num">1</span>Tabuleiro e objetivo</h3>' +
        '<p>Joga-se em um tabuleiro de 8×8 casas, apenas nas casas escuras, com <strong>12 pedras para cada lado</strong>. A grande diagonal escura (a1–h8) fica à esquerda de cada jogador. As brancas começam.</p>' +
        '<p>O objetivo é <strong>capturar todas as peças adversárias ou deixá-las sem nenhum movimento</strong>. Não existe “sopro”: quem deixou de capturar não perde a peça por isso — o lance simplesmente é irregular.</p></div>' +
      '<div class="rule-block"><h3><span class="rule-num">2</span>Movimento da pedra e da dama</h3>' +
        '<p><strong>Pedra:</strong> anda uma casa por vez na diagonal, só para frente. Para capturar, pode saltar para frente ou para trás.</p>' +
        '<p><strong>Dama:</strong> a dama voadora corre qualquer número de casas livres na diagonal, para frente e para trás. Para capturar, salta uma peça adversária a qualquer distância e pode pousar em qualquer casa livre depois dela.</p></div>' +
      '<div class="rule-block"><h3><span class="rule-num">3</span>Captura obrigatória e Lei da Maioria</h3>' +
        '<p>Se houver pelo menos uma captura, ela é <strong>obrigatória</strong>: nenhum movimento simples é permitido.</p>' +
        '<p>Quando existem várias sequências possíveis, é obrigatório escolher a que <strong>captura o maior número de peças</strong> — é a Lei da Maioria. Pedra e dama valem o mesmo nessa contagem; a qualidade da peça não desempata.</p>' +
        '<p>Na captura em cadeia, as peças capturadas <strong>só saem do tabuleiro no fim do lance</strong>. É permitido passar mais de uma vez pela mesma casa vazia, mas não capturar a mesma peça duas vezes. A dama pode parar em qualquer casa livre após a última peça capturada.</p></div>' +
      '<div class="rule-block"><h3><span class="rule-num">4</span>Promoção a dama</h3>' +
        '<p>A pedra é promovida quando <strong>termina o lance parando na última linha</strong> do lado adversário. Se durante uma captura em cadeia ela apenas passar pela linha de coroação e continuar capturando, <strong>não é promovida</strong> e segue como pedra até o fim do lance; se terminar a captura nessa linha, aí sim vira dama.</p></div>' +
      '<div class="rule-block"><h3><span class="rule-num">5</span>Fim da partida e empates</h3>' +
        '<p>Vence quem capturar todas as peças adversárias ou deixar o adversário sem movimentos. O tempo esgotado e a desistência também dão a vitória ao adversário.</p>' +
        '<p>A partida é declarada empatada automaticamente nestes casos:</p>' +
        '<ul>' +
          '<li><strong>20 lances de cada lado</strong> só com damas, sem captura e sem movimento de pedra.</li>' +
          '<li><strong>Repetição:</strong> a mesma posição, com o mesmo lado a jogar, aparece pela terceira vez.</li>' +
          '<li><strong>Finais regulamentares:</strong> dama contra dama após 2 lances de cada lado; e finais de 5 lances de cada lado — 2 damas contra 2 damas, 2 damas contra 1 dama, 2 damas contra dama e pedra, dama e pedra contra dama, dama e pedra contra dama e pedra, e 3 peças (3 damas, 2 damas + pedra ou 1 dama + 2 pedras) contra uma dama isolada na grande diagonal.</li>' +
          '<li><strong>Acordo</strong> entre os jogadores.</li>' +
        '</ul>' +
        '<p>Nos finais de 5 lances, movimento de pedra ou captura não reiniciam a contagem enquanto a posição permanecer nesse tipo de final.</p></div>' +
      '<div class="rule-block"><h3><span class="rule-num">6</span>Notação e PGN</h3>' +
        '<p>Os lances usam notação algébrica: <strong>c3-d4</strong> para movimento simples e <strong>c3xe5xg7</strong> para capturas, indicando todas as casas de pouso. O botão <strong>Baixar PGN</strong> exporta a partida em PDN (Portable Draughts Notation, GameType 26 — damas brasileiras), o formato “PGN” das damas.</p></div>' +
      '<div class="modal-actions"><button class="btn primary" type="button" data-modal-close data-autofocus>Entendi, vamos jogar</button></div>';
  }

  function showRulesModal() {
    Sound.init();
    openModal(rulesModalHtml(), { label: 'Regras das damas brasileiras', cardClass: '' });
  }

  function showConfirm(opts) {
    const o = opts || {};
    app.confirmCallback = o.onConfirm || null;
    openModal(
      '<div class="modal-head">' +
        '<div><span class="eyebrow">' + escapeHTML(o.eyebrow || 'Confirmação') + '</span><h2>' + escapeHTML(o.title || 'Tem certeza?') + '</h2></div>' +
        '<button class="icon-close" type="button" data-modal-close aria-label="Fechar">×</button>' +
      '</div>' +
      '<p class="confirm-text">' + escapeHTML(o.text || '') + '</p>' +
      '<div class="confirm-actions">' +
        '<button class="btn ghost" type="button" data-modal-close>' + escapeHTML(o.cancelLabel || 'Cancelar') + '</button>' +
        '<button class="btn ' + (o.danger ? 'danger' : 'primary') + '" type="button" data-action="confirm-yes" data-autofocus>' + escapeHTML(o.confirmLabel || 'Confirmar') + '</button>' +
      '</div>',
      { label: o.title || 'Confirmação', cardClass: 'narrow' }
    );
  }

  // ------------------------------------------------------------------ tabuleiro: helpers visuais
  function visualCoords(idx, perspective) {
    const r = idx >> 3, f = idx & 7;
    if (perspective === 1) return { row: 7 - r, col: f };
    return { row: r, col: 7 - f };
  }
  function pieceTransform(idx, perspective) {
    const v = visualCoords(idx, perspective);
    return 'translate(' + (v.col * 100) + '%, ' + (v.row * 100) + '%)';
  }
  function pieceInnerHTML() {
    return '<div class="piece-disc">' + CROWN_SVG + '</div>';
  }
  function pieceClassList(piece, extra) {
    const cl = ['piece', piece > 0 ? 'white' : 'black'];
    if (Math.abs(piece) === 2) cl.push('king');
    if (extra) for (let i = 0; i < extra.length; i++) cl.push(extra[i]);
    return cl.join(' ');
  }

  function buildHeroBoard() {
    const el = $('#heroBoard');
    if (!el) return;
    const board = E.createInitialBoard();
    const frag = document.createDocumentFragment();
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const r = 7 - row, f = col;
        const idx = r * 8 + f;
        const sq = document.createElement('div');
        sq.className = 'sq' + (((r + f) & 1) === 0 ? ' dark' : '');
        if (row === 7) { const c = document.createElement('span'); c.className = 'coord coord-file'; c.textContent = E.FILES[col]; sq.appendChild(c); }
        if (col === 0) { const c = document.createElement('span'); c.className = 'coord coord-rank'; c.textContent = String(8 - row); sq.appendChild(c); }
        if (board[idx] !== 0) {
          const piece = document.createElement('div');
          piece.className = pieceClassList(board[idx], ['hero-piece']);
          piece.style.transform = pieceTransform(idx, 1);
          piece.innerHTML = pieceInnerHTML();
          frag.appendChild(piece);
          sq.style.position = 'relative';
        }
        frag.appendChild(sq);
      }
    }
    const layer = document.createElement('div');
    layer.className = 'pieces-layer';
    // peças precisam ficar na camada absoluta; reordena: primeiro casas, depois camada
    const squaresFrag = document.createDocumentFragment();
    const piecesFrag = document.createDocumentFragment();
    Array.from(frag.children).forEach(function (child) {
      if (child.classList && child.classList.contains('piece')) piecesFrag.appendChild(child);
      else squaresFrag.appendChild(child);
    });
    layer.appendChild(piecesFrag);
    el.innerHTML = '';
    el.appendChild(squaresFrag);
    el.appendChild(layer);
  }

  // ------------------------------------------------------------------ pré-ferências da tela inicial
  function syncSegmented(container, attr, value) {
    if (!container) return;
    $$('button', container).forEach(function (btn) {
      const active = btn.getAttribute('data-' + attr) === String(value);
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
    });
  }

  function updateHomeSettingsUI() {
    syncSegmented($('#timePills'), 'time', settings.time);
    syncSegmented($('#levelPills'), 'level', settings.level);
    syncSegmented($('#colorPills'), 'color', settings.color);
  }

  function updateSoundUI() {
    const btn = $('#soundToggle');
    if (!btn) return;
    btn.setAttribute('aria-pressed', settings.sound ? 'true' : 'false');
    btn.title = settings.sound ? 'Desativar sons' : 'Ativar sons';
  }

  function bindHomeEvents() {
    const on = function (sel, evt, fn) { const el = $(sel); if (el) el.addEventListener(evt, fn); };

    on('#accountBtn', 'click', function () { Sound.init(); showAccountModal({ mode: 'login' }); });

    const goHome = function () {
      if (app.screen === 'home') window.scrollTo({ top: 0, behavior: 'smooth' });
      else if (app.screen === 'game') requestExitGame();
      else exitToHome();
    };
    on('#brandLink', 'click', function (e) { e.preventDefault(); goHome(); });
    on('#navHome', 'click', goHome);
    on('#navClub', 'click', function () {
      if (app.screen === 'game') requestExitGame();
      else openClub();
    });
    on('#navRules', 'click', showRulesModal);
    on('#heroRules', 'click', showRulesModal);
    on('#rulesMore', 'click', showRulesModal);
    const homeScreen = $('#homeScreen');
    if (homeScreen) homeScreen.addEventListener('click', function (e) {
      const clubLink = e.target.closest('[data-open-club]');
      if (clubLink) { openClub(clubLink.getAttribute('data-open-club') || 'ranking'); }
    });
    on('#btnMatchmaking', 'click', startMatchmaking);

    const clubChip = $('#clubProfileChip');
    if (clubChip) clubChip.addEventListener('click', function (e) {
      const actEl = e.target.closest('[data-action]');
      if (actEl) handleAction(actEl.getAttribute('data-action'), actEl);
    });
    const clubTabs = $('#clubTabs');
    if (clubTabs) clubTabs.addEventListener('click', function (e) {
      const tabBtn = e.target.closest('[data-club-tab]');
      if (!tabBtn) return;
      app.club.tab = tabBtn.getAttribute('data-club-tab');
      Sound.init(); Sound.play('select');
      renderClub();
      refreshClubData(true);
    });
    const clubContent = $('#clubContent');
    if (clubContent) {
      clubContent.addEventListener('click', function (e) {
        const actEl = e.target.closest('[data-action]');
        if (actEl) handleAction(actEl.getAttribute('data-action'), actEl);
      });
      clubContent.addEventListener('submit', function (e) {
        const form = e.target.closest('#friendForm');
        if (!form) return;
        e.preventDefault();
        const inp = $('#friendNickInput');
        const nick = inp ? inp.value.trim() : '';
        if (!nick) { toast('Digite o apelido do jogador.', 'error'); return; }
        if (!app.account.token) { showAccountModal({ mode: 'login', note: 'Entre na sua conta para adicionar amigos.' }); return; }
        postClub('/api/friends/request', { nickname: nick }).then(function (data) {
          if (data && data.ok && inp) inp.value = '';
        });
      });
    }

    on('#heroPlayLocal', 'click', function () {
      Sound.init();
      const grid = $('.modes-section');
      if (grid) grid.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    on('#soundToggle', 'click', function () {
      settings.sound = !settings.sound;
      store.set('damas.sound', settings.sound ? '1' : '0');
      Sound.setEnabled(settings.sound);
      updateSoundUI();
      if (settings.sound) { Sound.init(); Sound.play('select'); }
    });

    const timePills = $('#timePills');
    if (timePills) timePills.addEventListener('click', function (e) {
      const btn = e.target.closest('button[data-time]');
      if (!btn) return;
      settings.time = Number(btn.getAttribute('data-time'));
      store.set('damas.time', settings.time);
      updateHomeSettingsUI();
      Sound.init(); Sound.play('select');
    });
    const levelPills = $('#levelPills');
    if (levelPills) levelPills.addEventListener('click', function (e) {
      const btn = e.target.closest('button[data-level]');
      if (!btn) return;
      settings.level = btn.getAttribute('data-level');
      store.set('damas.level', settings.level);
      updateHomeSettingsUI();
      Sound.init(); Sound.play('select');
    });
    const colorPills = $('#colorPills');
    if (colorPills) colorPills.addEventListener('click', function (e) {
      const btn = e.target.closest('button[data-color]');
      if (!btn) return;
      settings.color = Number(btn.getAttribute('data-color')) === -1 ? -1 : 1;
      store.set('damas.color', settings.color);
      updateHomeSettingsUI();
      Sound.init(); Sound.play('select');
    });

    on('#btnLocal', 'click', function () { Sound.init(); startLocalGame(); });
    on('#btnCpu', 'click', function () { Sound.init(); startCpuGame(); });

    on('#btnCreateRoom', 'click', function () { createOnlineRoom(); });
    on('#btnJoinRoom', 'click', function () {
      const code = ($('#joinCodeInput').value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
      if (code.length !== 5) { toast('Digite o código de 5 caracteres da sala.', 'error'); Sound.play('illegal'); return; }
      joinOnlineRoom(code);
    });
    const codeInput = $('#joinCodeInput');
    if (codeInput) {
      codeInput.addEventListener('input', function () {
        codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
      });
      codeInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') $('#btnJoinRoom').click(); });
    }
  }

  // ------------------------------------------------------------------ tabuleiro da partida
  function canControlTurn(turn) {
    const g = app.game;
    if (!g || g.status !== 'playing') return false;
    if (app.mode === 'local') return true;
    if (app.mode === 'cpu') return turn === app.cpu.humanColor && !app.cpu.thinking;
    if (app.mode === 'online') {
      return turn === app.online.myColor && !app.online.movePending &&
        !!app.online.ws && app.online.ws.readyState === 1;
    }
    return false;
  }

  function refreshLegal() {
    const v = app.view, g = app.game;
    v.valid = true;
    v.legalMoves = [];
    v.movesByFrom = new Map();
    v.captureRequired = false;
    v.maxCaptures = 0;
    if (!g || g.status !== 'playing') return;
    v.legalMoves = E.generateMoves(g.board, g.turn);
    for (let i = 0; i < v.legalMoves.length; i++) {
      const m = v.legalMoves[i];
      if (!v.movesByFrom.has(m.from)) v.movesByFrom.set(m.from, []);
      v.movesByFrom.get(m.from).push(m);
      if (m.isCapture && m.captures.length > v.maxCaptures) v.maxCaptures = m.captures.length;
    }
    v.captureRequired = v.legalMoves.length > 0 && !!v.legalMoves[0].isCapture;
  }

  function initGameBoard() {
    const el = $('#gameBoard'), v = app.view;
    el.innerHTML = '';
    v.squares = new Map();
    const persp = v.perspective;
    const layer = document.createElement('div');
    layer.className = 'pieces-layer';
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const r = persp === 1 ? 7 - row : row;
        const f = persp === 1 ? col : 7 - col;
        const idx = r * 8 + f;
        const sq = document.createElement('button');
        sq.type = 'button';
        sq.className = 'sq' + (((r + f) & 1) === 0 ? ' dark' : '');
        sq.dataset.idx = String(idx);
        sq.setAttribute('role', 'gridcell');
        sq.setAttribute('aria-label', E.squareName(idx));
        if (row === 7) {
          const c = document.createElement('span');
          c.className = 'coord coord-file'; c.textContent = E.FILES[f]; sq.appendChild(c);
        }
        if (col === 0) {
          const c = document.createElement('span');
          c.className = 'coord coord-rank'; c.textContent = String(r + 1); sq.appendChild(c);
        }
        el.appendChild(sq);
        v.squares.set(idx, sq);
      }
    }
    el.appendChild(layer);
    v.idBoard = new Array(64).fill(0);
    v.pieceEls = new Map();
    v.nextId = 1;
    rebuildPieces();
  }

  function createPieceEl(piece, idx, id) {
    const el = document.createElement('div');
    el.className = pieceClassList(piece);
    el.dataset.id = String(id);
    el.style.transform = pieceTransform(idx, app.view.perspective);
    el.innerHTML = pieceInnerHTML();
    return el;
  }

  function rebuildPieces() {
    const v = app.view;
    const boardEl = $('#gameBoard');
    if (!boardEl) return;
    const layer = $('.pieces-layer', boardEl);
    if (!layer) return;
    v.animToken = (v.animToken || 0) + 1;
    layer.innerHTML = '';
    v.pieceEls = new Map();
    v.idBoard = new Array(64).fill(0);
    const board = app.game ? app.game.board : new Array(64).fill(0);
    for (let idx = 0; idx < 64; idx++) {
      const p = board[idx];
      if (!p) continue;
      const id = v.nextId++;
      const el = createPieceEl(p, idx, id);
      layer.appendChild(el);
      v.pieceEls.set(id, { el: el, idx: idx });
      v.idBoard[idx] = id;
    }
    v.busy = false;
    v.valid = true;
  }

  function compatibleCandidates(from, prefix) {
    const list = app.view.movesByFrom.get(from) || [];
    return list.filter(function (m) {
      if (m.path.length < prefix.length) return false;
      for (let i = 0; i < prefix.length; i++) if (m.path[i] !== prefix[i]) return false;
      return true;
    });
  }
  function currentCandidates() {
    const v = app.view;
    if (v.selectedFrom == null) return [];
    return compatibleCandidates(v.selectedFrom, v.prefix);
  }

  function renderBoardHighlights() {
    const v = app.view, g = app.game;
    if (!g || app.screen !== 'game' || v.busy) return;
    v.squares.forEach(function (sq) {
      sq.classList.remove('last-move', 'selected-from', 'path-step', 'target', 'capture-target', 'playable');
    });
    const last = g.moves[g.moves.length - 1];
    if (last) {
      [last.from, last.to].forEach(function (sq) { const el = v.squares.get(sq); if (el) el.classList.add('last-move'); });
    }
    v.pieceEls.forEach(function (pe) {
      pe.el.classList.remove('selected', 'must-capture', 'will-be-captured', 'pending-capture', 'dimmed');
    });
    const controllable = canControlTurn(g.turn);
    const boardEl = $('#gameBoard');
    if (boardEl) boardEl.classList.toggle('interactive', controllable);

    if (v.selectedFrom != null && g.status === 'playing') {
      const cands = currentCandidates();
      const selSq = v.squares.get(v.selectedFrom);
      if (selSq) selSq.classList.add('selected-from');
      const selId = v.idBoard[v.selectedFrom];
      const selPe = selId ? v.pieceEls.get(selId) : null;
      if (selPe) selPe.el.classList.add('selected');
      v.prefix.slice(1).forEach(function (sq) { const el = v.squares.get(sq); if (el) el.classList.add('path-step'); });

      const seen = new Set();
      cands.forEach(function (m) {
        if (m.path.length <= v.prefix.length) return;
        const t = m.path[v.prefix.length];
        if (seen.has(t)) return;
        seen.add(t);
        const el = v.squares.get(t);
        if (!el) return;
        el.classList.add('target');
        if (m.isCapture) el.classList.add('capture-target');
        if (controllable) el.classList.add('playable');
      });

      const doneCap = new Set();
      const pendCap = new Set();
      const ref = cands[0];
      if (ref) {
        for (let i = 0; i < v.prefix.length - 1 && i < ref.captures.length; i++) doneCap.add(ref.captures[i]);
        cands.forEach(function (m) {
          m.captures.forEach(function (sq) { if (!doneCap.has(sq)) pendCap.add(sq); });
        });
      }
      pendCap.forEach(function (sq) {
        const id = v.idBoard[sq]; const pe = id ? v.pieceEls.get(id) : null;
        if (pe) pe.el.classList.add('will-be-captured');
      });
      doneCap.forEach(function (sq) {
        const id = v.idBoard[sq]; const pe = id ? v.pieceEls.get(id) : null;
        if (pe) pe.el.classList.add('pending-capture');
      });
    }

    if (g.status === 'playing' && v.captureRequired) {
      const withCap = new Set();
      v.legalMoves.forEach(function (m) { if (m.isCapture) withCap.add(m.from); });
      withCap.forEach(function (sq) {
        if (v.selectedFrom === sq) return;
        const id = v.idBoard[sq]; const pe = id ? v.pieceEls.get(id) : null;
        if (pe) pe.el.classList.add('must-capture');
      });
    }

    if (controllable) {
      v.movesByFrom.forEach(function (moves, from) {
        const el = v.squares.get(from);
        if (el) el.classList.add('playable');
      });
    }
  }

  function explainNoMovesForPiece(idx, piece) {
    const v = app.view, g = app.game;
    if (!v.captureRequired) {
      Sound.play('illegal');
      setHint(idx === undefined ? 'Lance inválido.' : 'Essa peça não tem lances legais agora.', 'danger');
      return;
    }
    let ownBest = 0;
    try {
      const list = E.collectCapturesForPiece(g.board, g.turn, idx);
      for (let i = 0; i < list.length; i++) ownBest = Math.max(ownBest, list[i].captures.length);
    } catch (e) { ownBest = 0; }
    Sound.play('illegal');
    if (ownBest > 0) {
      setHint('Lei da Maioria: essa peça captura ' + ownBest + ' peça' + (ownBest > 1 ? 's' : '') +
        ', mas o lance obrigatório captura ' + v.maxCaptures + ' peças.', 'danger', 3600);
    } else {
      setHint('Captura obrigatória: você deve capturar o máximo de ' + v.maxCaptures +
        ' peça' + (v.maxCaptures > 1 ? 's' : '') + ' com outra peça.', 'danger', 3600);
    }
  }

  function onSquareClick(idx) {
    if (app.screen !== 'game' || !app.game) return;
    const g = app.game, v = app.view;
    if (v.busy || v.selectedFromLocked) return;
    if (g.status !== 'playing') return;
    if (!canControlTurn(g.turn)) {
      if (app.mode === 'online' && app.online.movePending) return;
      return;
    }
    const piece = g.board[idx];
    const ownPiece = piece !== 0 && E.sign(piece) === g.turn;
    const legalHere = ownPiece ? (v.movesByFrom.get(idx) || []) : [];

    // Numa captura em andamento, um destino legal tem prioridade mesmo que a
    // casa ainda mostre a peça que se move: a origem fica vazia durante a
    // sequência e pode ser usada como pouso (inclusive o pouso final).
    if (v.selectedFrom != null) {
      const cands = currentCandidates();
      const step = cands.filter(function (m) {
        return m.path.length > v.prefix.length && m.path[v.prefix.length] === idx;
      });
      if (step.length) {
        const newPrefix = v.prefix.concat([idx]);
        const completed = step.filter(function (m) { return m.path.length === newPrefix.length; });
        if (completed.length) {
          commitMove(completed[0]);
          return;
        }
        v.prefix = newPrefix;
        Sound.play('select');
        renderBoardHighlights(); renderStatus();
        return;
      }
    }

    if (ownPiece) {
      if (!legalHere.length) { explainNoMovesForPiece(idx, piece); return; }
      if (v.selectedFrom === idx) {
        if (v.prefix.length > 1) {
          setHint('Continue a captura: escolha a próxima casa de pouso.', 'info', 2200);
          return;
        }
        v.selectedFrom = null; v.prefix = [];
        clearHint();
        Sound.play('select');
        renderBoardHighlights(); renderStatus();
        return;
      }
      v.selectedFrom = idx;
      v.prefix = [idx];
      clearHint();
      Sound.play('select');
      renderBoardHighlights(); renderStatus();
      return;
    }

    if (v.selectedFrom == null) return;
    Sound.play('illegal');
    const selectedPiece = g.board[v.selectedFrom];
    if (v.captureRequired && selectedPiece && Math.abs(selectedPiece) === 1 && Math.abs(piece) === 0) {
      // dica genérica; o detalhamento por peça aparece ao clicar na peça
      setHint('Lance inválido. Lembre-se da captura obrigatória e da Lei da Maioria.', 'danger', 2800);
    } else {
      setHint('Lance inválido. Escolha uma casa marcada.', 'danger', 2200);
    }
  }

  function clearBoardForAnimation() {
    const v = app.view;
    v.squares.forEach(function (sq) {
      sq.classList.remove('last-move', 'selected-from', 'path-step', 'target', 'capture-target', 'playable');
    });
    v.pieceEls.forEach(function (pe) {
      pe.el.classList.remove('selected', 'must-capture', 'will-be-captured', 'pending-capture', 'dimmed');
    });
    const boardEl = $('#gameBoard');
    if (boardEl) boardEl.classList.remove('interactive');
  }

  // Anima a peça percorrendo as casas do lance; peças capturadas saem ao final.
  function animateMove(record, done) {
    const v = app.view;
    const token = v.animToken;
    const movingId = v.idBoard[record.from];
    const pe = movingId ? v.pieceEls.get(movingId) : null;
    if (!pe) { rebuildPieces(); if (done) done(); return; }
    clearBoardForAnimation();
    const captureIds = record.captures.map(function (sq) { return v.idBoard[sq]; }).filter(Boolean);
    captureIds.forEach(function (cid) {
      const c = v.pieceEls.get(cid);
      if (c) c.el.classList.add('will-be-captured');
    });
    v.idBoard[record.from] = 0;
    const stepMs = record.captures.length > 1 ? 135 : 165;
    const steps = record.path.length - 1;
    let step = 0;

    function finish() {
      if (token !== v.animToken) return;
      record.captures.forEach(function (sq) {
        const cid = v.idBoard[sq];
        if (!cid) return;
        const c = v.pieceEls.get(cid);
        if (c) {
          c.el.classList.add('will-be-captured');
          c.el.style.transition = 'opacity .2s ease, transform .2s ease';
          c.el.style.opacity = '0';
          c.el.style.transform = c.el.style.transform + ' scale(0.55)';
          setTimeout(function () { if (c.el.parentNode) c.el.parentNode.removeChild(c.el); }, 240);
        }
        v.pieceEls.delete(cid);
        v.idBoard[sq] = 0;
      });
      v.idBoard[record.to] = movingId;
      pe.idx = record.to;
      pe.el.className = pieceClassList(app.game.board[record.to]);
      pe.el.style.transform = pieceTransform(record.to, v.perspective);
      v.busy = false;
      if (token !== v.animToken) return;
      if (done) done();
    }

    function advance() {
      if (token !== v.animToken) return;
      step++;
      const target = record.path[step];
      pe.el.style.transform = pieceTransform(target, v.perspective);
      if (step >= steps) setTimeout(finish, stepMs + 30);
      else setTimeout(advance, stepMs);
    }
    setTimeout(advance, 20);
  }

  // ------------------------------------------------------------------ relógio local
  function createLocalClock(seconds) {
    const baseMs = Math.max(0, Number(seconds) || 0) * 1000;
    return {
      timed: baseMs > 0, baseMs: baseMs,
      remaining: { w: baseMs, b: baseMs },
      runningKey: baseMs > 0 ? 'w' : null,
      lastTs: nowPerf()
    };
  }

  function updateLocalClockForState(next) {
    const c = app.clock;
    if (!c || !c.timed) { if (c) c.runningKey = null; return; }
    if (c.runningKey) {
      const elapsed = Math.max(0, nowPerf() - c.lastTs);
      c.remaining[c.runningKey] = Math.max(0, c.remaining[c.runningKey] - elapsed);
    }
    if (next.status === 'playing') {
      c.runningKey = colorToKey(next.turn);
      c.lastTs = nowPerf();
    } else {
      c.runningKey = null;
    }
  }

  function clockView() {
    const base = { timed: false, runningKey: null, w: 0, b: 0, disconnected: { w: false, b: false } };
    if (app.mode === 'online') {
      const c = app.online.clocks;
      const cmap = app.online.connectedMap || { w: true, b: true };
      base.disconnected = { w: !cmap.w, b: !cmap.b };
      if (!c) return base;
      base.timed = !!c.timed;
      if (!c.timed) return base;
      const offset = (c.serverNow || Date.now()) - Date.now();
      const serverNow = Date.now() + offset;
      const runningKey = app.online.status === 'playing' ? colorFromTurnOnline() : null;
      base.runningKey = runningKey;
      ['w', 'b'].forEach(function (k) {
        let rem = c.remaining[k] || 0;
        if (runningKey === k && c.runningSince != null) rem = Math.max(0, rem - Math.max(0, serverNow - c.runningSince));
        base[k] = rem;
      });
      return base;
    }
    const c = app.clock;
    if (!c) return base;
    base.timed = !!c.timed;
    if (!c.timed) return base;
    base.runningKey = c.runningKey;
    ['w', 'b'].forEach(function (k) {
      let rem = c.remaining[k] || 0;
      if (c.runningKey === k) rem = Math.max(0, rem - Math.max(0, nowPerf() - c.lastTs));
      base[k] = rem;
    });
    return base;
  }

  function colorFromTurnOnline() {
    const g = app.game;
    if (!g || g.status !== 'playing') return null;
    return colorToKey(g.turn);
  }

  function formatClock(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const m = Math.floor(total / 60), s = total % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  // Atualiza apenas os textos dos relógios e detecta estouro de tempo no modo local/CPU.
  function updateClocksTick() {
    if (app.screen !== 'game' || !app.game) return;
    const cv = clockView();
    ['top', 'bottom'].forEach(function (pos) {
      const bar = $(pos === 'top' ? '#topPlayer' : '#bottomPlayer');
      if (!bar) return;
      const color = bar.dataset.color ? Number(bar.dataset.color) : 0;
      const key = colorToKey(color);
      const clockEl = $('.player-clock', bar);
      if (!clockEl) return;
      const timeEl = $('.clock-time', clockEl);
      if (cv.timed) {
        const rem = cv[key];
        setText(timeEl, formatClock(rem));
        clockEl.classList.toggle('low', rem <= 15000 && rem > 0 && cv.runningKey === key);
        clockEl.classList.toggle('untimed', false);
      } else {
        setText(timeEl, '∞');
        clockEl.classList.remove('low');
        clockEl.classList.add('untimed');
      }
      clockEl.classList.toggle('disconnected', !!cv.disconnected[key]);
      bar.classList.toggle('active', app.game.status === 'playing' && app.game.turn === color);
    });

    // estouro de tempo local/CPU
    if (app.mode !== 'online' && app.clock && app.clock.timed && app.game.status === 'playing' && app.clock.runningKey) {
      const key = app.clock.runningKey;
      const rem = cv[key];
      if (rem <= 0) {
        const loser = keyToColor(key);
        const next = E.timeout(app.game, loser);
        applyGameState(next, { instant: true, keepClock: true, sound: false });
        return;
      }
      // tique discreto nos últimos 10 segundos
      const sec = Math.ceil(rem / 1000);
      if (rem <= 10000 && sec !== app.clockUi.lastTickSecond) {
        app.clockUi.lastTickSecond = sec;
        Sound.play('tick');
      }
    }
  }

  // ------------------------------------------------------------------ efeitos pós-lance e estado
  function resetResultTracking() {
    app.finishedKey = null;
  }

  function applyGameState(next, opts) {
    const o = opts || {};
    const prev = app.game;
    let rec = null;
    if (!o.instant && prev && prev.moves.length + 1 === next.moves.length && next.moves.length > 0) {
      rec = next.moves[next.moves.length - 1];
    }
    app.game = next;
    const v = app.view;
    v.selectedFrom = null; v.prefix = [];
    refreshLegal();
    if (app.mode !== 'online' && !o.keepClock) updateLocalClockForState(next);
    if (app.mode === 'cpu' && next.status !== 'playing') cancelCpu();

    const finishNow = function () {
      renderBoardHighlights();
      renderStatus(); renderPlayers(); renderMoves(); renderActions();
      postStateEffects(next, o, rec);
    };

    if (rec && v.valid && !v.busy) {
      v.busy = true;
      clearBoardForAnimation();
      renderStatus(); renderPlayers(); renderMoves(); renderActions();
      animateMove(rec, function () {
        if (app.game !== next) return;
        finishNow();
      });
    } else {
      v.animToken = (v.animToken || 0) + 1;
      v.busy = false;
      rebuildPieces();
      finishNow();
    }
  }

  function postStateEffects(next, o, rec) {
    if (rec && o.sound !== false && app.screen === 'game') {
      if (rec.promote) Sound.play('promote');
      else if (rec.isCapture) Sound.play('capture');
      else Sound.play('move');
    } else if (!rec && o.sound === true && app.screen === 'game') {
      Sound.play('move');
    }
    if (next.status === 'finished') handleGameFinished(next);
    else if (app.mode === 'cpu') scheduleCpu();
    updateClocksTick();
  }

  function endSoundFor(result) {
    if (!result || result.winner === 0) return 'draw';
    if (app.mode === 'local') return 'win';
    const mine = app.mode === 'cpu' ? app.cpu.humanColor : app.online.myColor;
    return result.winner === mine ? 'win' : 'lose';
  }

  function handleGameFinished(next) {
    const key = [app.mode, app.online.round, next.moves.length, next.result ? next.result.winner : '', next.result ? next.result.reason : ''].join('|');
    if (app.finishedKey === key) return;
    app.finishedKey = key;
    const snd = endSoundFor(next.result);
    setTimeout(function () {
      if (app.game === next && app.screen === 'game') Sound.play(snd);
    }, 180);
    setTimeout(function () {
      if (app.game !== next || app.screen !== 'game') return;
      if (app.modal) return;
      showResultModal();
    }, 700);
    startPostGameAnalysis(next);
  }

  // ------------------------------------------------------------------ calculadora de lances e modo Treinador
  function resetAnalysisTracking() {
    if (app.analysis && app.analysis.token && typeof app.analysis.token.cancel === 'function') {
      try { app.analysis.token.cancel(); } catch (e) {}
    }
    app.gameId = (app.gameId || 0) + 1;
    app.analysis = { token: null, running: false, result: null, error: null, progress: { done: 0, total: 0 } };
    app.moveRatings = [];
    app.coach.seq++;
    app.coach.pending = false;
    app.coach.last = null;
  }

  function ratingBadgeHtml(key, extraClass) {
    const info = Analysis && Analysis.RATINGS[key] ? Analysis.RATINGS[key] : { label: String(key || ''), description: '' };
    return '<span class="rating-badge rating-' + escapeHTML(key || 'boa') + (extraClass ? ' ' + extraClass : '') +
      '" title="' + escapeHTML(info.description || '') + '">' + escapeHTML(info.label) + '</span>';
  }

  function analysisButtonLabel() {
    const a = app.analysis;
    if (a.running) return 'Analisando lances… ' + a.progress.done + '/' + a.progress.total;
    if (a.result) return 'Ver análise dos lances';
    return 'Analisar lances';
  }

  function analysisSummaryHtml(summary) {
    if (!summary) return '';
    const keys = ['genial', 'brilhante', 'impreciso', 'fracasso', 'boa'];
    let html = '<div class="analysis-summary" aria-label="Resumo da análise">';
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      const label = Analysis && Analysis.RATINGS[key] ? Analysis.RATINGS[key].label : key;
      html += '<div class="analysis-stat rating-box-' + key + '"><span class="analysis-stat-label">' + escapeHTML(label) +
        '</span><span class="analysis-stat-value">' + (summary.counts && summary.counts[key] ? summary.counts[key] : 0) + '</span></div>';
    }
    html += '</div>';
    return html;
  }

  function analysisRowsHtml(results) {
    if (!results || !results.length) {
      return '<div class="analysis-empty">Nenhum lance para analisar nesta partida.</div>';
    }
    let html = '';
    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      const meta = [];
      const relevantLoss = r.loss >= 20;
      if (relevantLoss) {
        const pieces = r.loss / 100;
        meta.push('perdeu ' + (pieces >= 1 ? pieces.toFixed(1) : pieces.toFixed(2)).replace('.', ',') + ' de vantagem');
      }
      if (relevantLoss && r.bestNotation && r.bestNotation !== r.notation) meta.push('melhor: ' + r.bestNotation);
      if (r.sacrifice) meta.push('sacrifício');
      if (r.forcedWin) meta.push('vitória forçada');
      const moveNo = r.colorKey === 'w' ? (r.moveNumber + '.') : '';
      html += '<div class="analysis-item">' +
        '<span class="analysis-no">' + moveNo + '</span>' +
        '<span class="analysis-dot ' + escapeHTML(r.colorKey) + '" aria-hidden="true"></span>' +
        '<span class="analysis-san">' + escapeHTML(r.notation) + '</span>' +
        ratingBadgeHtml(r.rating, 'sm') +
        '<span class="analysis-meta">' + escapeHTML(meta.length ? meta.join(' · ') : (r.loss < 5 ? 'melhor lance' : 'jogada sólida')) + '</span>' +
        '</div>';
    }
    return html;
  }

  function analysisModalHtml() {
    const a = app.analysis;
    let partial = a.result ? a.result.moves : app.moveRatings.filter(Boolean);
    const summary = a.result ? a.result.summary : (Analysis ? Analysis.summarize(partial) : null);
    let progressHtml = '';
    if (a.running) {
      const total = Math.max(1, a.progress.total || 0);
      const pct = Math.max(0, Math.min(100, Math.round((a.progress.done || 0) / total * 100)));
      progressHtml = '<div class="analysis-progress">' +
        '<div class="analysis-progress-head"><span>Analisando lance ' + (a.progress.done || 0) + ' de ' + (a.progress.total || 0) + '…</span><span>' + pct + '%</span></div>' +
        '<div class="analysis-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><i style="width:' + pct + '%"></i></div>' +
        '</div>';
    }
    let errorHtml = '';
    if (a.error) {
      errorHtml = '<div class="status-callout danger"><span class="callout-icon" aria-hidden="true">!</span><span>Não foi possível concluir a análise: ' + escapeHTML(a.error) + '</span></div>';
    }
    const rows = analysisRowsHtml(partial);
    const actions = '<div class="modal-actions">' +
      (a.running ? '' : '<button class="btn ghost" type="button" data-action="reanalyze">Recalcular</button>') +
      '<button class="btn primary" type="button" data-modal-close>Fechar</button></div>';
    return '<div class="modal-head">' +
        '<div><span class="eyebrow">Calculadora de lances</span><h2>Análise da partida</h2></div>' +
        '<button class="icon-close" type="button" data-modal-close aria-label="Fechar análise">×</button>' +
      '</div>' +
      '<p class="modal-lead">Cada lance foi comparado com a melhor jogada encontrada pela IA na mesma posição. ' +
        'Jogadas excepcionais recebem <strong>Genial</strong> ou <strong>Brilhante</strong>; perdas de vantagem aparecem como <strong>Impreciso</strong> ou <strong>Fracasso</strong>.</p>' +
      progressHtml + errorHtml + analysisSummaryHtml(summary) +
      '<div class="analysis-list">' + rows + '</div>' + actions;
  }

  function updateAnalysisModalUI() {
    if (!app.modal || app.modal.kind !== 'analysis') return;
    const root = $('#modalRoot');
    const card = root ? root.querySelector('.modal-card') : null;
    if (!card) return;
    const scroll = card.scrollTop;
    card.innerHTML = analysisModalHtml();
    card.scrollTop = scroll;
  }

  function openAnalysisModal() {
    if (!app.game || app.game.status !== 'finished') return;
    if (!app.analysis.running && !app.analysis.result) startPostGameAnalysis(app.game);
    if (!app.game.moves || !app.game.moves.length) {
      if (!app.analysis.result && Analysis) {
        app.analysis.result = { moves: [], summary: Analysis.summarize([]) };
        app.analysis.running = false;
        app.analysis.progress = { done: 0, total: 0 };
      }
    }
    openModal(analysisModalHtml(), { label: 'Calculadora de lances', cardClass: 'analysis-card' });
    if (app.modal) app.modal.kind = 'analysis';
  }

  function updateAnalysisButtonLabels() {
    const label = analysisButtonLabel();
    const buttons = document.querySelectorAll('[data-action="open-analysis"]');
    for (let i = 0; i < buttons.length; i++) {
      if (buttons[i].textContent !== label) buttons[i].textContent = label;
    }
  }

  function startPostGameAnalysis(game) {
    if (!Analysis) return;
    if (app.analysis && app.analysis.token && typeof app.analysis.token.cancel === 'function') {
      try { app.analysis.token.cancel(); } catch (e) {}
    }
    app.coach.seq++;
    app.coach.pending = false;
    app.coach.last = null;
    if (!game || !game.moves || !game.moves.length) {
      app.analysis = { token: null, running: false, result: { moves: [], summary: Analysis.summarize([]) }, error: null, progress: { done: 0, total: 0 } };
      app.moveRatings = [];
      return;
    }
    const gameId = app.gameId;
    const total = game.moves.length;
    app.analysis = { token: null, running: true, result: null, error: null, progress: { done: 0, total: total } };
    app.moveRatings = [];
    let token;
    try {
      token = Analysis.analyzeGameAsync(game, { maxDepth: 7, timeLimit: 90 }, function (p) {
        if (gameId !== app.gameId) return;
        app.analysis.progress = { done: p.done, total: p.total };
        if (p.result) app.moveRatings[p.result.index] = p.result;
        if (app.screen === 'game') renderMoves();
        updateAnalysisButtonLabels();
        updateAnalysisModalUI();
      }, function (done) {
        if (gameId !== app.gameId) return;
        app.analysis.running = false;
        app.analysis.token = null;
        if (done && done.error) {
          app.analysis.error = done.error.message || String(done.error);
        } else if (done) {
          app.analysis.result = done;
          app.moveRatings = (done.moves || []).slice();
        }
        app.analysis.progress = { done: app.analysis.progress.total || total, total: app.analysis.progress.total || total };
        if (app.screen === 'game') { renderMoves(); renderActions(); }
        updateAnalysisButtonLabels();
        updateAnalysisModalUI();
      });
      app.analysis.token = token;
    } catch (err) {
      app.analysis.running = false;
      app.analysis.error = (err && err.message) || String(err);
    }
  }

  function coachFeedbackHtml(r) {
    const info = Analysis && Analysis.RATINGS[r.rating] ? Analysis.RATINGS[r.rating] : null;
    let detail = info ? info.description : '';
    if ((r.rating === 'impreciso' || r.rating === 'fracasso') && r.bestNotation && r.bestNotation !== r.notation) {
      detail += ' Melhor era <strong>' + escapeHTML(r.bestNotation) + '</strong>.';
    }
    return '<div class="status-callout coach-callout coach-' + escapeHTML(r.rating) + '">' +
      '<span class="callout-icon" aria-hidden="true">★</span><span>' +
        '<span class="coach-line"><strong>Lance ' + escapeHTML(r.notation) + ':</strong> ' + ratingBadgeHtml(r.rating, 'sm') + '</span>' +
        '<span class="coach-detail">' + detail + '</span>' +
      '</span></div>';
  }

  function analyzeCoachMove(beforeState, playedMove, plyIndex) {
    if (!Analysis) return;
    const gameId = app.gameId;
    const seq = ++app.coach.seq;
    app.coach.pending = true;
    app.coach.last = null;
    if (app.screen === 'game') renderStatus();
    setTimeout(function () {
      if (seq !== app.coach.seq || gameId !== app.gameId) return;
      if (app.mode !== 'cpu' || app.cpu.level !== 'coach') return;
      let res = null;
      try {
        res = Analysis.analyzeMove(beforeState, playedMove, { maxDepth: 6, timeLimit: 120 });
      } catch (e) { res = null; }
      if (seq !== app.coach.seq || gameId !== app.gameId) return;
      app.coach.pending = false;
      app.coach.last = res;
      if (res) {
        app.moveRatings[plyIndex] = res;
        if (res.rating === 'fracasso') {
          toast('Treinador: Fracasso em ' + res.notation + (res.bestNotation && res.bestNotation !== res.notation ? '. Melhor era ' + res.bestNotation + '.' : ''), 'error', 4200);
        } else if (res.rating === 'impreciso') {
          toast('Treinador: Impreciso em ' + res.notation + (res.bestNotation && res.bestNotation !== res.notation ? '. Melhor era ' + res.bestNotation + '.' : ''), 'info', 3600);
        } else if (res.rating === 'genial' || res.rating === 'brilhante') {
          toast('Treinador: ' + res.ratingLabel + '! ' + res.notation, 'success', 3400);
          Sound.play('notify');
        }
      }
      if (app.screen === 'game') { renderStatus(); renderMoves(); }
    }, 0);
  }

  // ------------------------------------------------------------------ CPU
  function cancelCpu() {
    app.cpu.thinkSeq = (app.cpu.thinkSeq || 0) + 1;
    app.cpu.thinking = false;
    if (app.cpu.timer) { clearTimeout(app.cpu.timer); app.cpu.timer = null; }
  }

  function ensureWorker() {
    if (app.cpu.worker) return app.cpu.worker;
    if (app.cpu.workerFailed || typeof Worker === 'undefined' || location.protocol === 'file:') {
      app.cpu.workerFailed = true; return null;
    }
    try {
      const w = new Worker('js/ai-worker.js');
      w.onmessage = function (e) {
        const d = e.data || {};
        const cb = app.cpu.pending.get(d.id);
        app.cpu.pending.delete(d.id);
        if (cb) cb(d.ok ? d.result : null);
      };
      w.onerror = function () {
        app.cpu.workerFailed = true;
        try { w.terminate(); } catch (err) {}
        app.cpu.worker = null;
        const cbs = Array.from(app.cpu.pending.values());
        app.cpu.pending.clear();
        cbs.forEach(function (cb) { cb(null); });
      };
      app.cpu.worker = w;
      return w;
    } catch (e) {
      app.cpu.workerFailed = true;
      return null;
    }
  }

  function requestCpuMove(board, turn, level, cb) {
    const options = CPU_TIME_LIMITS[level] ? { timeLimit: CPU_TIME_LIMITS[level] } : {};
    const worker = ensureWorker();
    if (worker) {
      const id = ++app.cpu.workerSeq;
      app.cpu.pending.set(id, cb);
      try { worker.postMessage({ id: id, board: board, turn: turn, level: level, options: options }); return; }
      catch (e) { app.cpu.pending.delete(id); app.cpu.workerFailed = true; }
    }
    // fallback: executa na thread principal após pintar a tela
    setTimeout(function () {
      let res = null;
      try { res = AI.search(board, turn, level, options); } catch (e) { res = null; }
      cb(res);
    }, 40);
  }

  function scheduleCpu() {
    if (app.mode !== 'cpu' || !app.game || app.game.status !== 'playing') return;
    if (app.game.turn !== app.cpu.cpuColor) return;
    if (app.cpu.thinking) return;
    const snapshot = app.game;
    const seq = ++app.cpu.thinkSeq;
    const level = app.cpu.level;
    const startedAt = nowPerf();
    app.cpu.thinking = true;
    const boardCopy = snapshot.board.slice();
    const turn = snapshot.turn;
    renderStatus(); renderPlayers(); renderBoardHighlights(); renderActions();

    requestCpuMove(boardCopy, turn, level, function (res) {
      if (seq !== app.cpu.thinkSeq) return;
      const minDelay = CPU_MIN_DELAY[level] || 300;
      const wait = Math.max(0, minDelay - (nowPerf() - startedAt));
      app.cpu.timer = setTimeout(function () {
        app.cpu.timer = null;
        if (seq !== app.cpu.thinkSeq) return;
        app.cpu.thinking = false;
        if (app.game !== snapshot || app.mode !== 'cpu' || snapshot.status !== 'playing') return;
        if (!res || !res.move) {
          // falha do worker ou posição sem lances: tenta novamente pelo caminho alternativo
          if (app.cpu.workerFailed && app.game === snapshot) scheduleCpu();
          else { renderStatus(); renderBoardHighlights(); renderActions(); }
          return;
        }
        const played = E.playPath(app.game, res.move.path);
        if (!played) { renderStatus(); renderBoardHighlights(); renderActions(); return; }
        applyGameState(played.state, { animate: true, sound: true });
      }, wait);
    });
  }

  // ------------------------------------------------------------------ iniciar/encerrar partidas
  function showScreen(name) {
    app.screen = name;
    const home = $('#homeScreen'), game = $('#gameScreen'), club = $('#clubScreen');
    if (home) home.hidden = name !== 'home';
    if (game) game.hidden = name !== 'game';
    if (club) club.hidden = name !== 'club';
    const navHome = $('#navHome'), navClub = $('#navClub'), navRules = $('#navRules');
    if (navHome) navHome.classList.toggle('active', name === 'home');
    if (navClub) navClub.classList.toggle('active', name === 'club');
    if (navRules) navRules.classList.remove('active');
  }

  function resetGameView(perspective) {
    const v = app.view;
    v.perspective = perspective === -1 ? -1 : 1;
    v.selectedFrom = null;
    v.prefix = [];
    v.busy = false;
    app.hint = null;
    clearTimeout(app.hintTimer);
    app.clockUi = { lastTickSecond: null, lastTickColor: null };
  }

  function startLocalGame() {
    Sound.init();
    closeModal(false);
    clearHint(); cancelCpu();
    resetResultTracking();
    resetAnalysisTracking();
    app.mode = 'local';
    app.undoStack = [];
    app.clock = createLocalClock(settings.time);
    resetGameView(1);
    app.game = E.createGame();
    refreshLegal();
    showScreen('game');
    initGameBoard();
    renderStatus(); renderPlayers(); renderMoves(); renderActions(); renderBoardHighlights();
    updateClocksTick();
    window.scrollTo(0, 0);
  }

  function startCpuGame() {
    Sound.init();
    closeModal(false);
    clearHint(); cancelCpu();
    resetResultTracking();
    resetAnalysisTracking();
    app.mode = 'cpu';
    app.undoStack = [];
    app.cpu.level = settings.level;
    app.cpu.humanColor = settings.color === -1 ? -1 : 1;
    app.cpu.cpuColor = -app.cpu.humanColor;
    app.cpu.thinking = false;
    app.clock = createLocalClock(settings.time);
    resetGameView(app.cpu.humanColor);
    app.game = E.createGame();
    refreshLegal();
    showScreen('game');
    initGameBoard();
    renderStatus(); renderPlayers(); renderMoves(); renderActions(); renderBoardHighlights();
    updateClocksTick();
    window.scrollTo(0, 0);
    if (app.game.turn === app.cpu.cpuColor) scheduleCpu();
  }

  function exitToHome(message) {
    cancelCpu(); clearHint();
    resetAnalysisTracking();
    app.view.animToken = (app.view.animToken || 0) + 1; app.view.busy = false;
    app.game = null; app.clock = null; app.mode = null; app.undoStack = [];
    app.online.movePending = false;
    resetResultTracking();
    closeModal(false);
    showScreen('home');
    window.scrollTo(0, 0);
    if (message) toast(message, 'info');
  }

  function requestExitGame() {
    if (app.screen !== 'game') return;
    if (app.mode === 'online') { confirmLeaveOnline(); return; }
    const playing = app.game && app.game.status === 'playing' && app.game.moves.length > 0;
    if (playing) {
      showConfirm({
        eyebrow: 'Sair da partida', title: 'Abandonar o jogo atual?',
        text: 'O progresso desta partida será perdido.', confirmLabel: 'Sair para o menu', cancelLabel: 'Continuar jogando', danger: true,
        onConfirm: function () { exitToHome(); }
      });
    } else {
      exitToHome();
    }
  }

  // ------------------------------------------------------------------ render: jogadores, lances, status, ações
  function formatTimeControl(seconds) {
    const s = Number(seconds) || 0;
    if (s <= 0) return 'Sem limite';
    if (TIME_LABELS[s]) return TIME_LABELS[s];
    return Math.round(s / 60) + ' min';
  }
  function currentTimeControlSeconds() {
    if (app.mode === 'online') return app.online.timeControl || 0;
    if (app.clock) return Math.round(app.clock.baseMs / 1000);
    return settings.time;
  }

  function renderPlayerBar(bar, color) {
    if (!bar) return;
    bar.dataset.color = String(color);
    const g = app.game;
    if (!g) { bar.innerHTML = ''; return; }
    const isActive = g.status === 'playing' && g.turn === color;
    bar.classList.toggle('active', isActive);
    const avClass = color === 1 ? 'player-avatar' : 'player-avatar black';
    const oppColor = -color;
    let remainingOpp = 0;
    for (let i = 0; i < 64; i++) {
      const p = g.board[i];
      if (p !== 0 && E.sign(p) === oppColor) remainingOpp++;
    }
    const captured = Math.max(0, 12 - remainingOpp);
    let capturedHtml = '';
    if (captured > 0) {
      const shown = Math.min(captured, 6);
      let mini = '';
      for (let i = 0; i < shown; i++) mini += '<i class="' + (oppColor === 1 ? 'w' : 'b') + '"></i>';
      if (captured > shown) mini += '<span class="captured-more">+' + (captured - shown) + '</span>';
      capturedHtml = ' <span class="captured-mini" title="' + captured + (captured === 1 ? ' peça adversária capturada' : ' peças adversárias capturadas') + '">' + mini + '</span>';
    }
    let name, tag = '';
    if (app.mode === 'local') {
      name = color === 1 ? 'Brancas' : 'Pretas';
    } else if (app.mode === 'cpu') {
      if (color === app.cpu.humanColor) {
        name = app.account.nickname || 'Você';
        if (app.account.nickname) tag = '<span class="player-tag you">Você</span>';
      } else {
        name = 'CPU';
        tag = '<span class="player-tag">' + LEVEL_NAMES[app.cpu.level] + '</span>';
      }
    } else if (app.mode === 'online') {
      const nick = onlineName(color);
      const mine = color === app.online.myColor;
      if (mine) {
        name = nick || 'Você';
        if (nick) tag = '<span class="player-tag you">Você</span>';
      } else {
        name = nick || 'Adversário';
        if (app.online.connectedMap && app.online.connectedMap[colorToKey(color)] === false) tag = '<span class="player-tag">offline</span>';
      }
    } else {
      name = color === 1 ? 'Brancas' : 'Pretas';
    }
    const subBase = app.mode === 'local' ? 'Jogador local' : colorNameCap(color);
    let eloPart = '';
    if (app.mode === 'online' && app.online.rated && app.online.ratings) {
      const rating = app.online.ratings[colorToKey(color)];
      if (rating) eloPart = ' · ELO ' + rating;
    }
    const sub = subBase + eloPart + capturedHtml;
    bar.innerHTML =
      '<div class="' + avClass + '" aria-hidden="true"></div>' +
      '<div class="player-meta"><span class="player-name">' + escapeHTML(name) + ' ' + tag + '</span><span class="player-sub">' + sub + '</span></div>' +
      '<div class="player-clock"><span class="clock-time">--:--</span><span class="clock-label">' + escapeHTML(colorNameCap(color) + ' · ' + formatTimeControl(currentTimeControlSeconds())) + '</span></div>';
  }

  function renderPlayers() {
    if (!app.game) return;
    const persp = app.view.perspective;
    renderPlayerBar($('#topPlayer'), -persp);
    renderPlayerBar($('#bottomPlayer'), persp);
    updateClocksTick();
  }

  function moveSpanHtml(rec, index, total) {
    const text = rec.path.map(E.squareName).join(rec.isCapture ? 'x' : '-');
    const cls = 'move-san' + (rec.isCapture ? ' capture' : '') + (index === total - 1 ? ' latest' : '');
    const rating = app.moveRatings[index];
    let badge = '';
    if (rating) {
      const info = Analysis && Analysis.RATINGS[rating.rating] ? Analysis.RATINGS[rating.rating] : null;
      const label = info ? info.label : rating.rating;
      const pieces = (Number(rating.loss) || 0) / 100;
      const title = label + ((Number(rating.loss) || 0) >= 20 ? ' · perdeu ' + (pieces >= 1 ? pieces.toFixed(1) : pieces.toFixed(2)).replace('.', ',') + ' de vantagem' : '');
      badge = '<span class="move-rating rating-' + escapeHTML(rating.rating) + '" title="' + escapeHTML(title) + '">' + escapeHTML(label) + '</span>';
    }
    return '<span class="' + cls + '"><span class="move-text">' + escapeHTML(text) + '</span>' + badge + '</span>';
  }

  function renderMoves() {
    const list = $('#movesList'), countEl = $('#moveCount');
    if (!list) return;
    const moves = app.game ? app.game.moves : [];
    if (countEl) setText(countEl, moves.length + (moves.length === 1 ? ' lance' : ' lances'));
    if (!moves.length) {
      list.innerHTML = '<div class="empty-moves">Nenhum lance ainda. As brancas começam.</div>';
      return;
    }
    let html = '';
    for (let i = 0; i < moves.length; i += 2) {
      html += '<div class="move-row"><span class="move-no">' + (i / 2 + 1) + '.</span>' +
        moveSpanHtml(moves[i], i, moves.length) +
        (moves[i + 1] ? moveSpanHtml(moves[i + 1], i + 1, moves.length) : '<span class="move-san empty"></span>') +
        '</div>';
    }
    list.innerHTML = html;
    list.scrollTop = list.scrollHeight;
  }

  function renderGameHeader() {
    const badge = $('#gameModeBadge'), info = $('#gameRoomInfo');
    if (badge) {
      let label = 'Partida local';
      if (app.mode === 'cpu') label = 'Contra a CPU · ' + LEVEL_NAMES[app.cpu.level];
      else if (app.mode === 'online') {
        const originLabels = { link: 'Online por link', matchmaking: 'Online · Ranqueada', challenge: 'Online · Desafio', tournament: 'Online · Torneio' };
        label = originLabels[app.online.origin] || 'Online por link';
        if (app.online.rated) label += ' (ELO)';
      }
      setText(badge, label);
    }
    if (info) {
      if (app.mode === 'online' && app.online.roomCode) {
        info.hidden = false;
        info.innerHTML = 'Sala <strong>' + escapeHTML(app.online.roomCode) + '</strong> · ' +
          escapeHTML(formatTimeControl(currentTimeControlSeconds())) +
          (app.online.round > 1 ? ' · Revanche ' + app.online.round : '') +
          (app.online.tournamentName ? ' · <strong>' + escapeHTML(app.online.tournamentName) + '</strong>' : '');
      } else {
        info.hidden = true;
        info.innerHTML = '';
      }
    }
  }

  function renderStatus() {
    const el = $('#statusPanel');
    if (!el || !app.game) return;
    renderGameHeader();
    const g = app.game, v = app.view;
    let html = '';
    if (g.status === 'finished') {
      const r = g.result || { winner: 0, reason: '' };
      const reason = E.REASONS[r.reason] || 'Partida encerrada';
      html += '<div class="status-eyebrow">Partida encerrada · ' + E.resultString(r) + '</div>';
      html += '<h2 class="status-title">' + escapeHTML(resultTitle()) + '</h2>';
      html += '<p class="status-text">' + escapeHTML(E.terminationLabel(r)) + '.</p>';
      html += '<div class="status-callout result-win"><span class="callout-icon" aria-hidden="true">★</span><span>' + escapeHTML(reason) + '. Baixe o PGN, veja a análise dos lances ou inicie outra partida.</span></div>';
      el.innerHTML = html;
      return;
    }
    const turn = g.turn;
    html += '<div class="status-eyebrow"><span class="turn-pip ' + (turn === 1 ? 'white' : 'black') + '"></span>Vez das ' + (turn === 1 ? 'brancas' : 'pretas') + '</div>';
    let title;
    if (app.mode === 'local') title = 'Vez das ' + (turn === 1 ? 'brancas' : 'pretas');
    else if (app.mode === 'cpu') title = turn === app.cpu.humanColor ? 'Sua vez' : 'CPU pensando…';
    else {
      const oppNick = onlineName(-app.online.myColor);
      title = turn === app.online.myColor ? 'Sua vez' : (oppNick ? 'Vez de ' + oppNick : 'Vez do adversário');
    }
    html += '<h2 class="status-title">' + escapeHTML(title) + '</h2>';
    let text;
    if (v.selectedFrom != null) {
      if (v.prefix.length > 1) text = 'Captura em andamento: escolha a próxima casa de pouso ou continue a sequência.';
      else if (v.captureRequired) text = 'Captura selecionada. Escolha a casa de pouso para continuar.';
      else text = 'Peça selecionada. Escolha a casa de destino.';
    } else if (app.mode === 'cpu' && turn !== app.cpu.humanColor) {
      text = 'A CPU está calculando o melhor lance.';
    } else if (app.mode === 'online' && turn !== app.online.myColor) {
      text = 'Aguarde o lance do adversário.';
    } else if (app.mode === 'online' && app.online.movePending) {
      text = 'Enviando seu lance ao servidor…';
    } else if (v.captureRequired) {
      text = 'Há captura obrigatória nesta posição. Escolha uma peça com o anel dourado.';
    } else {
      text = 'Escolha uma peça para mover.';
    }
    html += '<p class="status-text">' + escapeHTML(text) + '</p>';

    if (app.hint) {
      html += '<div class="status-callout ' + (app.hint.tone === 'info' ? 'info' : 'danger') + '"><span class="callout-icon" aria-hidden="true">!</span><span>' + escapeHTML(app.hint.text) + '</span></div>';
    } else if (v.captureRequired) {
      const n = v.maxCaptures;
      html += '<div class="status-callout"><span class="callout-icon" aria-hidden="true">⚡</span><span>Captura obrigatória: máximo de <strong>' + n + ' peça' + (n > 1 ? 's' : '') + '</strong> (Lei da Maioria).</span></div>';
    }

    if (app.mode === 'cpu' && app.cpu.level === 'coach') {
      if (app.coach.pending) {
        html += '<div class="status-callout info coach-callout"><span class="callout-icon" aria-hidden="true">…</span><span>Treinador analisando seu lance…</span></div>';
      } else if (app.coach.last) {
        html += coachFeedbackHtml(app.coach.last);
      } else {
        html += '<div class="status-callout info coach-callout"><span class="callout-icon" aria-hidden="true">★</span><span><strong>Modo Treinador:</strong> cada lance seu será avaliado após a jogada.</span></div>';
      }
    }

    if (app.mode === 'online') {
      const disc = opponentDisconnectedInfo();
      const offer = app.online.drawOffer;
      const myKey = colorToKey(app.online.myColor);
      if (offer && offer.from && offer.from !== myKey) {
        html += '<div class="draw-offer"><p>' + escapeHTML(onlineName(-app.online.myColor) || 'O adversário') + ' propõe empate.</p><div class="status-actions">' +
          '<button class="btn primary sm" type="button" data-action="draw-accept">Aceitar</button>' +
          '<button class="btn ghost sm" type="button" data-action="draw-decline">Recusar</button></div></div>';
      } else if (offer && offer.from === myKey) {
        html += '<div class="status-callout info"><span class="callout-icon" aria-hidden="true">⇄</span><span>Proposta de empate enviada. Aguardando resposta…</span></div>';
      }
      if (disc.disconnected) {
        html += '<div class="status-callout danger"><span class="callout-icon" aria-hidden="true">!</span><span>Adversário desconectado<span data-disc-count>' +
          (disc.seconds > 0 ? ' há ' + disc.seconds + 's' : '') + '</span>. Aguardando reconexão…</span></div>';
        html += '<div class="status-actions"><button class="btn ghost sm" type="button" data-action="claim-disconnect"' +
          (disc.canClaim ? '' : ' disabled') + '>Encerrar por desconexão</button></div>';
      } else if (app.online.movePending) {
        html += '<div class="status-callout info"><span class="callout-icon" aria-hidden="true">…</span><span>Sincronizando o lance com o servidor…</span></div>';
      }
    }
    el.innerHTML = html;
  }

  function actionButton(action, label, cls, disabled, title) {
    return '<button class="btn ' + (cls || 'ghost sm') + '" type="button" data-action="' + action + '"' +
      (disabled ? ' disabled' : '') + (title ? ' title="' + escapeHTML(title) + '"' : '') + '>' + label + '</button>';
  }

  function renderActions() {
    const el = $('#actionsPanel');
    if (!el || !app.game) return;
    const g = app.game;
    let html = '';
    if (app.mode === 'local' || app.mode === 'cpu') {
      if (g.status === 'playing') {
        const canUndo = app.undoStack.length > 0;
        const note = app.mode === 'local'
          ? 'Captura obrigatória e Lei da Maioria são aplicadas automaticamente.'
          : (app.cpu.level === 'coach'
            ? 'Você joga com as ' + colorName(app.cpu.humanColor) + ' · Treinador avalia cada lance seu após a jogada.'
            : 'Você joga com as ' + colorName(app.cpu.humanColor) + ' · CPU no nível ' + LEVEL_NAMES[app.cpu.level] + '.');
        html = '<div class="actions-grid">' +
          actionButton('undo', 'Desfazer', 'ghost sm', !canUndo) +
          actionButton('resign', 'Desistir', 'ghost sm') +
          actionButton('new-game', 'Nova partida', 'ghost sm') +
          actionButton('download-pgn', 'Baixar PGN', 'ghost sm') +
          '</div><p class="action-note">' + escapeHTML(note) + '</p>';
      } else {
        html = '<div class="actions-grid">' +
          actionButton('new-game', app.mode === 'local' ? 'Jogar novamente' : 'Revanche contra a CPU', 'primary sm span-2') +
          actionButton('open-analysis', escapeHTML(analysisButtonLabel()), 'ghost sm span-2') +
          actionButton('download-pgn', 'Baixar PGN', 'ghost sm') +
          actionButton('go-home', 'Menu', 'ghost sm') +
          '</div><p class="action-note">Baixe a partida em PGN (PDN, GameType 26) ou veja a calculadora de lances.</p>';
      }
    } else if (app.mode === 'online') {
      const on = app.online;
      const myKey = colorToKey(on.myColor);
      if (g.status === 'playing') {
        const offer = on.drawOffer;
        const sentByMe = !!offer && offer.from === myKey;
        const drawDisabled = !!offer || on.movePending || !on.ws;
        const drawLabel = sentByMe ? 'Empate enviado…' : 'Propor empate';
        html = '<div class="actions-grid">' +
          actionButton('offer-draw', drawLabel, 'ghost sm', drawDisabled) +
          actionButton('resign', 'Desistir', 'ghost sm') +
          actionButton('leave-room', 'Sair da sala', 'ghost sm') +
          actionButton('download-pgn', 'Baixar PGN', 'ghost sm') +
          '</div>';
        const disc = opponentDisconnectedInfo();
        if (disc.disconnected) {
          html += '<p class="action-note">Adversário desconectado. Se ele não voltar, você poderá encerrar a partida por desconexão.</p>';
        } else {
          html += '<p class="action-note">Partida validada no servidor · Sala <strong>' + escapeHTML(on.roomCode || '') + '</strong>.</p>';
        }
      } else {
        let label = 'Pedir revanche', cls = 'primary sm span-2', disabled = false;
        if (on.rematchRequested) { label = 'Revanche solicitada — aguardando…'; disabled = true; }
        else if (on.rematchOpponentRequested) { label = 'Aceitar revanche'; }
        html = '<div class="actions-grid">' +
          actionButton('rematch', label, cls, disabled) +
          actionButton('open-analysis', escapeHTML(analysisButtonLabel()), 'ghost sm span-2') +
          actionButton('download-pgn', 'Baixar PGN', 'ghost sm') +
          actionButton('leave-room', 'Sair da sala', 'ghost sm') +
          '</div><p class="action-note">A revanche troca as cores e reinicia o relógio. Veja também a calculadora de lances desta partida.</p>';
      }
    }
    el.innerHTML = html;
  }

  // ------------------------------------------------------------------ resultado e PGN
  function myColorForResult() {
    if (app.mode === 'cpu') return app.cpu.humanColor;
    if (app.mode === 'online') return app.online.myColor;
    return null;
  }

  function resultTitle() {
    const g = app.game;
    if (!g || !g.result) return '';
    const r = g.result;
    if (r.winner === 0) return 'Empate';
    if (app.mode === 'local') return r.winner === 1 ? 'Brancas venceram' : 'Pretas venceram';
    return r.winner === myColorForResult() ? 'Você venceu!' : 'Não foi dessa vez';
  }

  function resultModalHtml() {
    const g = app.game, r = g.result || { winner: 0, reason: '' };
    let again = '';
    if (app.mode === 'online') {
      const on = app.online;
      if (on.tournamentId) again = '<div class="result-tourney-note">Partida de torneio — o resultado vale para a chave.</div>';
      else if (on.rematchRequested) again = '<button class="btn primary" type="button" disabled>Revanche solicitada — aguardando…</button>';
      else if (on.rematchOpponentRequested) again = '<button class="btn primary" type="button" data-action="rematch" data-autofocus>Aceitar revanche</button>';
      else again = '<button class="btn primary" type="button" data-action="rematch" data-autofocus>Pedir revanche</button>';
    } else {
      again = '<button class="btn primary" type="button" data-action="new-game" data-autofocus>' +
        (app.mode === 'local' ? 'Jogar novamente' : 'Revanche contra a CPU') + '</button>';
    }
    const third = app.mode === 'online'
      ? '<button class="btn ghost" type="button" data-action="leave-room">Sair da sala</button>'
      : '<button class="btn ghost" type="button" data-action="go-home">Menu</button>';
    let eloLine = '';
    if (app.mode === 'online' && app.online.rated && app.online.ratingChanges) {
      const myKey = colorToKey(app.online.myColor);
      const ch = app.online.ratingChanges[myKey];
      if (ch) {
        const delta = Number(ch.delta) || 0;
        eloLine = '<div class="result-elo ' + (delta > 0 ? 'up' : delta < 0 ? 'down' : '') + '">' +
          '<span>ELO</span><strong>' + ch.ratingBefore + ' → ' + ch.ratingAfter + '</strong>' +
          '<em>' + (delta > 0 ? '+' : '') + delta + '</em></div>';
      }
    }
    return '<div class="modal-head">' +
        '<div><span class="eyebrow">Partida encerrada · ' + E.resultString(r) + '</span><h2>' + escapeHTML(resultTitle()) + '</h2></div>' +
        '<button class="icon-close" type="button" data-modal-close aria-label="Fechar resultado">×</button>' +
      '</div>' +
      '<p class="modal-lead">' + escapeHTML(E.terminationLabel(r)) + '.</p>' +
      eloLine +
      '<div class="modal-actions">' + again +
        '<button class="btn ghost" type="button" data-action="open-analysis">' + escapeHTML(analysisButtonLabel()) + '</button>' +
        '<button class="btn ghost" type="button" data-action="download-pgn">Baixar PGN</button>' + third +
      '</div>';
  }

  function showResultModal() {
    if (!app.game || !app.game.result) return;
    openModal(resultModalHtml(), { label: 'Resultado da partida', cardClass: 'narrow' });
    if (app.modal) app.modal.kind = 'result';
  }

  function refreshResultModal() {
    if (app.modal && app.modal.kind === 'result' && app.game && app.game.status === 'finished') showResultModal();
  }

  function pdnMeta() {
    const levelName = LEVEL_NAMES[app.cpu.level] || 'CPU';
    const timeControl = currentTimeControlSeconds() > 0 ? Math.round(currentTimeControlSeconds()) + '+0' : '-';
    let white = 'Brancas', black = 'Pretas';
    let event = 'Damas Brasil — Partida local';
    let round = '-';
    const humanLabel = app.account.nickname || 'Jogador';
    if (app.mode === 'cpu') {
      event = 'Damas Brasil — Contra a CPU (' + levelName + ')';
      if (app.cpu.humanColor === 1) { white = humanLabel; black = 'CPU (' + levelName + ')'; }
      else { white = 'CPU (' + levelName + ')'; black = humanLabel; }
    } else if (app.mode === 'online') {
      event = 'Damas Brasil — Online (sala ' + (app.online.roomCode || '') + ')';
      round = String(app.online.round || 1);
      const me = onlineName(app.online.myColor) || 'Você';
      const opp = onlineName(-app.online.myColor) || 'Adversário';
      white = app.online.myColor === 1 ? me : opp;
      black = app.online.myColor === -1 ? me : opp;
    }
    return { event: event, site: 'Damas Brasil', round: round, white: white, black: black, timeControl: timeControl };
  }

  function downloadPdn() {
    if (!app.game) return;
    let text;
    try { text = E.toPDN(app.game, pdnMeta()); }
    catch (e) { toast('Não foi possível gerar o PGN da partida.', 'error'); return; }
    const d = new Date();
    const p = function (n) { return String(n).padStart(2, '0'); };
    const fname = 'damas-brasil-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + '.pgn';
    try {
      const blob = new Blob([text], { type: 'application/x-damas-pdn;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = fname; a.style.display = 'none';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
      toast('PGN (PDN) baixado: ' + fname, 'success');
      Sound.play('notify');
    } catch (e) {
      toast('O navegador bloqueou o download do arquivo.', 'error');
    }
  }

  function undoMove() {
    if (app.mode !== 'local' && app.mode !== 'cpu') return;
    if (!app.undoStack.length) return;
    const snap = app.undoStack.pop();
    if (app.mode === 'cpu') cancelCpu();
    clearHint();
    if (snap.clock) {
      app.clock = JSON.parse(JSON.stringify(snap.clock));
      app.clock.lastTs = nowPerf();
    }
    resetResultTracking();
    app.moveRatings = app.moveRatings.slice(0, snap.state.moves.length);
    app.coach.seq++;
    app.coach.pending = false;
    app.coach.last = null;
    applyGameState(E.cloneState(snap.state), { instant: true, keepClock: true, sound: false });
    resetResultTracking();
    Sound.play('undo');
    updateClocksTick();
  }

  // ------------------------------------------------------------------ conta do jogador
  function accountServerAvailable() { return location.protocol !== 'file:'; }

  function saveAccount() {
    if (app.account.token) store.set('damas.account', JSON.stringify({ nickname: app.account.nickname, token: app.account.token }));
    else { try { localStorage.removeItem('damas.account'); } catch (e) {} }
  }

  function accountApi(path, body) {
    const opts = body === undefined
      ? { method: 'GET', headers: { Authorization: 'Bearer ' + (app.account.token || '') } }
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
    return fetch(path, opts).then(function (r) {
      return r.json().catch(function () { return { ok: false, message: 'Resposta inválida do servidor.' }; });
    });
  }

  function renderAccountUI() {
    const btn = $('#accountBtn'), avatar = $('#accountAvatar'), nameEl = $('#accountName');
    const logged = !!app.account.token;
    if (btn) {
      btn.classList.toggle('logged', logged);
      btn.title = logged ? 'Conta de ' + app.account.nickname : 'Entrar ou criar conta';
      btn.setAttribute('aria-label', logged ? 'Conta de ' + app.account.nickname : 'Entrar ou criar conta');
    }
    if (avatar) setText(avatar, logged ? app.account.nickname.slice(0, 1).toUpperCase() : '?');
    if (nameEl) setText(nameEl, logged ? app.account.nickname : 'Entrar');
    const line = $('#onlineAccountLine');
    if (line) {
      if (logged) line.innerHTML = 'Jogando como <strong>' + escapeHTML(app.account.nickname) + '</strong> — seu apelido aparece para o adversário.';
      else line.innerHTML = 'Você está como visitante. <button type="button" class="link-btn" data-action="account-open">Entre ou crie uma conta</button> para mostrar seu apelido.';
    }
  }

  function restoreAccountSession() {
    if (!app.account.token || !accountServerAvailable() || app.online.serverOffline) return;
    const token = app.account.token;
    accountApi('/api/me').then(function (data) {
      if (app.account.token !== token) return;
      if (!data || !data.ok) { clearAccountLocal(); onAccountChanged(); return; }
      if (data.nickname !== app.account.nickname) { app.account.nickname = data.nickname; saveAccount(); renderAccountUI(); }
    }).catch(function () { /* servidor fora do ar: mantém a conta local */ });
  }

  function setAccount(nickname, token) {
    app.account.nickname = nickname; app.account.token = token;
    saveAccount();
    renderAccountUI();
  }

  function clearAccountLocal() {
    app.account.nickname = null; app.account.token = null;
    saveAccount();
    renderAccountUI();
  }

  function logoutAccount() {
    const token = app.account.token;
    clearAccountLocal();
    if (token && accountServerAvailable() && !app.online.serverOffline) {
      fetch('/api/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: token }) }).catch(function () {});
    }
    toast('Você saiu da conta.', 'info', 2600);
    onAccountChanged();
  }

  function onAccountChanged() {
    if (app.screen === 'game' && app.game) {
      renderPlayers(); renderStatus(); renderActions(); renderBoardHighlights();
    }
    if (app.account.token) {
      ensureClubSocket();
    } else {
      app.club.data = null; app.club.challenges = []; app.club.sentChallenge = null;
      if (app.queue.queued || app.queue.joining) {
        if (app.queue.queued) wsSend({ type: 'queue-leave' });
        resetQueueState();
      }
      if (app.screen === 'club') { renderClub(); refreshClubData(); }
    }
  }

  function accountModalHtml(opts) {
    const o = opts || {};
    if (app.account.token) {
      const nick = app.account.nickname || '';
      const prof = app.club.data && app.club.data.profile;
      const sub = prof ? ('ELO ' + prof.rating + ' · ' + prof.stats.games + ' partida' + (prof.stats.games === 1 ? '' : 's') + ' valendo ELO') : 'Conta salva no servidor';
      return '<div class="modal-head"><div><span class="eyebrow">Conta de jogador</span><h2>' + escapeHTML(nick) + '</h2></div>' +
          '<button class="icon-close" type="button" data-modal-close aria-label="Fechar">×</button></div>' +
        '<p class="modal-lead">Você está conectado. Seu apelido aparece para o adversário nas partidas online e nos arquivos PGN, e a conta fica salva no servidor do jogo.</p>' +
        '<div class="account-badge"><span class="account-avatar">' + escapeHTML((nick || '?').slice(0, 1).toUpperCase()) + '</span><div><strong>' + escapeHTML(nick) + '</strong><small>' + escapeHTML(sub) + '</small></div></div>' +
        '<div class="confirm-actions"><button class="btn danger" type="button" data-action="account-logout">Sair da conta</button>' +
          '<button class="btn outline" type="button" data-action="open-club">Abrir clube</button>' +
          '<button class="btn primary" type="button" data-modal-close data-autofocus>Continuar</button></div>';
    }
    const mode = o.mode === 'register' ? 'register' : 'login';
    const isReg = mode === 'register';
    const note = o.note ? '<p class="form-note">' + escapeHTML(o.note) + '</p>' : '';
    return '<div class="modal-head"><div><span class="eyebrow">Conta de jogador</span><h2>' + (isReg ? 'Criar conta' : 'Entrar na conta') + '</h2></div>' +
        '<button class="icon-close" type="button" data-modal-close aria-label="Fechar">×</button></div>' +
      note +
      '<div class="account-tabs" role="tablist" aria-label="Entrar ou criar conta">' +
        '<button type="button" role="tab" aria-selected="' + (!isReg) + '" class="' + (!isReg ? 'active' : '') + '" data-action="account-tab" data-tab="login">Entrar</button>' +
        '<button type="button" role="tab" aria-selected="' + (isReg) + '" class="' + (isReg ? 'active' : '') + '" data-action="account-tab" data-tab="register">Criar conta</button>' +
      '</div>' +
      '<form id="accountForm" class="account-form" data-mode="' + mode + '" novalidate>' +
        '<label class="form-field"><span>Apelido</span><input id="accountNick" name="nickname" type="text" maxlength="16" placeholder="Ex.: MariaDamas" autocomplete="username" autocapitalize="none" spellcheck="false" data-autofocus value="' + escapeHTML(o.nickname || '') + '"></label>' +
        '<label class="form-field"><span>Senha</span><input id="accountPass" name="password" type="password" maxlength="72" placeholder="' + (isReg ? 'Mínimo de 4 caracteres' : 'Sua senha') + '" autocomplete="' + (isReg ? 'new-password' : 'current-password') + '"></label>' +
        '<p class="form-error" id="accountError" role="alert" hidden></p>' +
        '<button class="btn primary full" id="accountSubmit" type="submit">' + (isReg ? 'Criar conta' : 'Entrar') + '</button>' +
      '</form>' +
      '<p class="account-note">' + (isReg
        ? 'Só pedimos apelido e senha. A conta fica salva no servidor do jogo; escolha uma senha que você não use em outros sites.'
        : 'Ainda não tem conta? <button type="button" class="link-btn" data-action="account-tab" data-tab="register">Crie uma em segundos</button>.') + '</p>';
  }

  function showAccountModal(opts) {
    openModal(accountModalHtml(opts), { label: 'Conta de jogador', cardClass: 'narrow' });
    if (app.modal) app.modal.kind = 'account';
  }

  function submitAccountForm(form) {
    const mode = form.getAttribute('data-mode') === 'register' ? 'register' : 'login';
    const nickInput = form.querySelector('#accountNick'), passInput = form.querySelector('#accountPass');
    const nickname = (nickInput ? nickInput.value : '').trim();
    const password = passInput ? passInput.value : '';
    const errEl = $('#accountError'), btn = $('#accountSubmit');
    const label = mode === 'register' ? 'Criar conta' : 'Entrar';
    const fail = function (msg) {
      if (errEl) { errEl.textContent = msg; errEl.hidden = false; }
      Sound.play('illegal');
    };
    if (!accountServerAvailable()) { fail('As contas precisam do servidor. Rode "npm start" para entrar ou criar conta.'); return; }
    if (app.online.serverOffline) { fail('Servidor offline. Tente novamente quando ele estiver disponível.'); return; }
    if (mode === 'register' && !/^[\p{L}\p{N}_-]{3,16}$/u.test(nickname)) {
      fail('Apelido inválido: use de 3 a 16 caracteres entre letras, números, _ ou -, sem espaços.'); return;
    }
    if (mode === 'login' && !nickname) { fail('Digite seu apelido.'); return; }
    if (password.length < 4) { fail('A senha precisa ter pelo menos 4 caracteres.'); return; }
    if (btn) { btn.disabled = true; btn.textContent = mode === 'register' ? 'Criando conta…' : 'Entrando…'; }
    accountApi(mode === 'register' ? '/api/register' : '/api/login', { nickname: nickname, password: password }).then(function (data) {
      if (!data || !data.ok) {
        if (btn) { btn.disabled = false; btn.textContent = label; }
        fail((data && data.message) || 'Não foi possível concluir. Tente novamente.');
        return;
      }
      setAccount(data.nickname, data.token);
      closeModal(false);
      Sound.play('notify');
      toast(mode === 'register' ? 'Conta criada! Bem-vindo(a), ' + data.nickname + '!' : 'Bem-vindo(a) de volta, ' + data.nickname + '!', 'success', 3600);
      onAccountChanged();
    }).catch(function () {
      if (btn) { btn.disabled = false; btn.textContent = label; }
      fail('Sem conexão com o servidor. Tente novamente.');
    });
  }

  // Nome do jogador de uma cor em partidas online (null para visitantes).
  function onlineName(color) {
    const n = app.online.names || {};
    return n[colorToKey(color)] || null;
  }

  function myOnlineLabel() {
    return onlineName(app.online.myColor) || 'Você';
  }

  // Nome do adversário em partidas online, ou "Adversário" se for visitante.
  function opponentOnlineLabel() {
    const key = opponentKeyOf(colorToKey(app.online.myColor));
    const n = app.online.names || {};
    return n[key] || 'Adversário';
  }

  // ------------------------------------------------------------------ online: conexão e sessão
  function onlineUrl() {
    if (location.protocol === 'file:') return null;
    return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
  }
  function opponentKeyOf(key) { return key === 'w' ? 'b' : 'w'; }
  function saveOnlineSession() {
    const on = app.online;
    if (on.roomCode && on.token) session.set('damas.online', JSON.stringify({ code: on.roomCode, token: on.token }));
  }
  function loadOnlineSession() {
    try { const v = JSON.parse(session.get('damas.online') || 'null'); return v && v.code && v.token ? v : null; }
    catch (e) { return null; }
  }
  function clearOnlineSession() { session.remove('damas.online'); }

  function setOnlineButtons(state) {
    const createBtn = $('#btnCreateRoom'), joinBtn = $('#btnJoinRoom');
    const offline = !!app.online.serverOffline;
    const inRoom = !!app.online.roomCode;
    if (createBtn) {
      createBtn.disabled = offline || inRoom || !!state;
      createBtn.textContent = state && state.create ? 'Criando sala…' : 'Criar sala e convidar';
    }
    if (joinBtn) {
      joinBtn.disabled = offline || inRoom || !!state;
      joinBtn.textContent = state && state.join ? 'Entrando…' : 'Entrar';
    }
  }
  function markOnlineStatus(kind, text) {
    const box = $('#onlineStatus'), txt = $('#onlineStatusText');
    if (box) box.className = 'online-status ' + kind;
    if (txt) txt.textContent = text;
  }
  function checkServerAvailability() {
    const on = app.online;
    if (location.protocol === 'file:') {
      on.serverOffline = true;
      markOnlineStatus('offline', 'Online indisponível abrindo o arquivo — use "npm start"');
      setOnlineButtons(null);
      return;
    }
    markOnlineStatus('checking', 'Verificando servidor…');
    let done = false;
    const fail = function () {
      if (done) return; done = true;
      on.serverOffline = true;
      markOnlineStatus('offline', 'Servidor offline — rode "npm start" para jogar online');
      setOnlineButtons(null);
      updateQueueUI();
    };
    const timer = setTimeout(fail, 3500);
    fetch('/health', { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('http');
      return r.json();
    }).then(function (data) {
      if (done) return; done = true; clearTimeout(timer);
      if (data && data.ok) {
        on.serverOffline = false;
        markOnlineStatus('online', 'Servidor online — pronto para jogar');
        setOnlineButtons(on.pending ? (on.pending === 'create' ? { create: true } : { join: true }) : null);
        updateQueueUI();
        if (app.account.token) {
          ensureClubSocket();
          if (app.screen === 'club') refreshClubData(true);
        }
      } else fail();
    }).catch(function () { clearTimeout(timer); fail(); });
  }

  function wsConnect() {
    const on = app.online;
    const url = onlineUrl();
    if (!url) return Promise.reject(new Error('offline'));
    if (on.ws && on.ws.readyState === 1) return Promise.resolve(on.ws);
    if (on.connectPromise) return on.connectPromise;
    on.connectPromise = new Promise(function (resolve, reject) {
      let settled = false;
      let ws;
      try { ws = new WebSocket(url); }
      catch (e) { on.connectPromise = null; reject(e); return; }
      on.ws = ws;
      const timer = setTimeout(function () {
        if (settled) return;
        settled = true; on.connectPromise = null;
        try { ws.close(); } catch (e) {}
        reject(new Error('timeout'));
      }, 7000);
      ws.onopen = function () {
        if (settled) return;
        settled = true; clearTimeout(timer); on.connectPromise = null;
        on.connected = true; on.reconnectAttempts = 0;
        if (app.account.token) {
          try { ws.send(JSON.stringify({ type: 'auth', token: app.account.token })); } catch (e) {}
        }
        if (on.needsRejoin && on.roomCode && on.token) {
          on.needsRejoin = false;
          try {
            ws.send(JSON.stringify({ type: 'join', code: on.roomCode, token: on.token, authToken: app.account.token || undefined }));
          } catch (e) {}
        }
        resolve(ws);
      };
      ws.onmessage = function (ev) { handleOnlineMessage(ev.data); };
      ws.onclose = function (ev) { handleOnlineClose(ws, ev); };
      ws.onerror = function () { /* o fechamento vem em seguida */ };
    });
    return on.connectPromise;
  }

  function wsSend(obj) {
    const ws = app.online.ws;
    if (!ws || ws.readyState !== 1) return false;
    try { ws.send(JSON.stringify(obj)); return true; } catch (e) { return false; }
  }

  function handleOnlineClose(ws, ev) {
    const on = app.online;
    if (on.ws !== ws) return;
    on.ws = null; on.connected = false; on.connectPromise = null;
    if (on.pending) { on.pending = null; setOnlineButtons(null); }
    if (app.queue.queued || app.queue.joining) {
      resetQueueState();
      toast('Conexão perdida. Você saiu da fila ranqueada.', 'error', 3200);
    }
    if (ev && ev.code === 4001) {
      resetOnlineClientState(true);
      toast('Esta sala foi aberta em outra aba ou aparelho. Conexão encerrada.', 'error', 5000);
      if (app.mode === 'online') exitToHome();
      return;
    }
    if (!on.roomCode || !on.token || on.status === 'idle') {
      if (app.account.token && accountServerAvailable() && !on.clubRetryTimer) {
        on.clubRetryTimer = setTimeout(function () {
          on.clubRetryTimer = null;
          if (app.account.token && !on.ws && !on.serverOffline) checkServerAvailability();
        }, 4000);
      }
      return;
    }
    on.needsRejoin = true;
    scheduleReconnect();
  }

  function scheduleReconnect() {
    const on = app.online;
    if (!on.needsRejoin || on.reconnectTimer) return;
    if (on.reconnectAttempts >= 8) {
      on.reconnectTimer = null; on.needsRejoin = false;
      toast('Não foi possível reconectar à sala. Verifique sua conexão.', 'error', 4500);
      resetOnlineClientState(true);
      if (app.mode === 'online') exitToHome();
      return;
    }
    const delay = Math.min(5000, 800 * Math.pow(1.5, on.reconnectAttempts));
    on.reconnectAttempts++;
    if (on.reconnectAttempts === 1) toast('Conexão perdida. Tentando reconectar…', 'error', 3200);
    on.reconnectTimer = setTimeout(function () {
      on.reconnectTimer = null;
      if (!on.needsRejoin || !on.roomCode || !on.token) return;
      wsConnect().catch(function () { scheduleReconnect(); });
    }, delay);
  }

  // Limpa o estado online local. Se notifyServer, avisa o servidor que saímos da sala.
  function resetOnlineClientState(notifyServer) {
    const on = app.online;
    if (notifyServer && on.ws && on.ws.readyState === 1 && on.roomCode) {
      try { on.ws.send(JSON.stringify({ type: 'leave' })); } catch (e) {}
    }
    if (on.reconnectTimer) { clearTimeout(on.reconnectTimer); on.reconnectTimer = null; }
    on.needsRejoin = false; on.pending = null; on.reconnectAttempts = 0;
    on.roomCode = null; on.token = null; on.status = 'idle'; on.movePending = false;
    on.clocks = null; on.drawOffer = null; on.rematchRequested = false; on.rematchOpponentRequested = false;
    on.connectedMap = { w: true, b: true }; on.opponentDisconnectedAt = null; on.round = 0;
    on.names = { w: null, b: null };
    on.rated = false; on.origin = 'link'; on.ratings = { w: null, b: null }; on.ratingChanges = null;
    on.tournamentId = null; on.tournamentName = null;
    on.lastDiscShown = null; on.rematchVotes = { w: false, b: false };
    clearOnlineSession();
    setOnlineButtons(null);
  }

  function opponentDisconnectedInfo() {
    const on = app.online;
    if (app.mode !== 'online' || !on.roomCode) return { disconnected: false, seconds: 0, canClaim: false };
    const oppKey = opponentKeyOf(colorToKey(on.myColor));
    const connected = on.connectedMap ? on.connectedMap[oppKey] !== false : true;
    if (connected) return { disconnected: false, seconds: 0, canClaim: false };
    const since = on.opponentDisconnectedAt || Date.now();
    const ms = Math.max(0, Date.now() - since);
    return { disconnected: true, seconds: Math.floor(ms / 1000), canClaim: ms >= 8600 };
  }

  // ------------------------------------------------------------------ online: criar/entrar/sair
  function createOnlineRoom() {
    const on = app.online;
    if (on.pending) return;
    Sound.init(); Sound.play('select');
    if (on.serverOffline) { toast('Servidor online indisponível. Rode "npm start" na pasta do projeto para jogar online.', 'error', 4200); return; }
    on.pending = 'create'; setOnlineButtons({ create: true });
    wsConnect().then(function (ws) {
      ws.send(JSON.stringify({ type: 'create', timeControl: settings.time, authToken: app.account.token || undefined }));
    }).catch(function () {
      if (on.pending === 'create') {
        on.pending = null; setOnlineButtons(null);
        on.serverOffline = true;
        markOnlineStatus('offline', 'Servidor offline — rode "npm start" para jogar online');
        toast('Não foi possível conectar ao servidor online.', 'error');
      }
    });
  }

  function joinOnlineRoom(code) {
    const on = app.online;
    if (on.pending) return;
    code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
    if (code.length !== 5) { toast('Código inválido. Use os 5 caracteres da sala.', 'error'); Sound.play('illegal'); return; }
    Sound.init();
    if (on.serverOffline) { toast('Servidor online indisponível. Rode "npm start" na pasta do projeto para jogar online.', 'error', 4200); return; }
    let token = null;
    const sess = loadOnlineSession();
    if (sess && sess.code === code && sess.token) token = sess.token;
    on.pending = 'join'; setOnlineButtons({ join: true });
    wsConnect().then(function (ws) {
      ws.send(JSON.stringify({ type: 'join', code: code, token: token, authToken: app.account.token || undefined }));
    }).catch(function () {
      if (on.pending === 'join') {
        on.pending = null; setOnlineButtons(null);
        on.serverOffline = true;
        markOnlineStatus('offline', 'Servidor offline — rode "npm start" para jogar online');
        toast('Não foi possível conectar ao servidor online.', 'error');
      }
    });
  }

  function inviteLinkFor(code) {
    const base = location.origin + location.pathname;
    return (base.indexOf('null') === 0 ? 'https://SEU-SERVIDOR/' : base) + '?sala=' + encodeURIComponent(code);
  }

  function waitingModalHtml() {
    const code = app.online.roomCode || '';
    const link = inviteLinkFor(code);
    const asName = app.online.names && app.online.names.w ? ' como <strong>' + escapeHTML(app.online.names.w) + '</strong>' : '';
    return '<div class="modal-head"><div><span class="eyebrow">Sala de espera</span><h2>Código <span style="letter-spacing:.12em">' + escapeHTML(code) + '</span></h2></div>' +
        '<button class="icon-close" type="button" data-action="cancel-waiting" aria-label="Cancelar sala">×</button></div>' +
      '<p class="modal-lead">Envie o link ou o código para o seu adversário. A partida começa assim que ele entrar — você joga com as <strong>brancas</strong>' + asName + '.</p>' +
      '<div class="room-code-big">' + escapeHTML(code) + '</div>' +
      '<div class="link-preview"><input id="waitingLink" type="text" readonly value="' + escapeHTML(link) + '" aria-label="Link de convite" data-autofocus><button class="btn outline sm" type="button" data-action="copy-link">Copiar link</button></div>' +
      '<div class="modal-actions"><button class="btn ghost" type="button" data-action="copy-code">Copiar código</button><button class="btn danger" type="button" data-action="cancel-waiting">Cancelar sala</button></div>' +
      '<div class="waiting-pulse"><i></i>Aguardando adversário…</div>';
  }

  function showWaitingModal() {
    openModal(waitingModalHtml(), {
      label: 'Sala criada — aguardando adversário', cardClass: 'narrow',
      onDismiss: function () { cancelWaitingRoom(); }
    });
    if (app.modal) app.modal.kind = 'waiting';
  }

  function cancelWaitingRoom() {
    const wasInRoom = !!app.online.roomCode;
    resetOnlineClientState(wasInRoom);
    closeModal(false);
    if (wasInRoom) toast('Sala cancelada.', 'info', 2200);
  }

  function confirmLeaveOnline() {
    if (app.mode !== 'online') { exitToHome(); return; }
    if (!app.game || app.game.status !== 'playing') { leaveOnlineToHome('Você saiu da sala.'); return; }
    showConfirm({
      eyebrow: 'Sair da sala', title: 'Abandonar a partida online?',
      text: 'Você sairá da sala e não voltará a esta partida. Se ela estiver em andamento, o adversário poderá encerrá-la por desconexão.',
      confirmLabel: 'Sair da sala', cancelLabel: 'Continuar jogando', danger: true,
      onConfirm: function () { leaveOnlineToHome('Você saiu da sala.'); }
    });
  }

  function leaveOnlineToHome(message) {
    resetOnlineClientState(true);
    exitToHome(message);
  }

  // ------------------------------------------------------------------ online: mensagens do servidor
  function startOnlineGame(state, opts) {
    const o = opts || {};
    cancelCpu(); clearHint();
    resetAnalysisTracking();
    app.mode = 'online';
    app.undoStack = []; app.clock = null;
    resetResultTracking();
    resetGameView(app.online.myColor);
    app.online.movePending = false;
    app.online.lastDiscShown = null;
    app.game = E.cloneState(state);
    refreshLegal();
    showScreen('game');
    initGameBoard();
    renderStatus(); renderPlayers(); renderMoves(); renderActions(); renderBoardHighlights();
    updateClocksTick();
    window.scrollTo(0, 0);
    if (o.notice) { toast(o.notice, 'info', 3600); Sound.play('notify'); }
  }

  function onRoomCreated(msg) {
    const on = app.online;
    on.pending = null; setOnlineButtons(null);
    on.roomCode = msg.code; on.token = msg.token;
    on.myColor = msg.yourColor === 'b' ? -1 : 1;
    on.timeControl = msg.timeControl || 0; on.clocks = msg.clocks || null;
    on.names = msg.names || { w: null, b: null };
    on.status = 'waiting'; on.round = 0; on.movePending = false; on.drawOffer = null;
    on.rematchRequested = false; on.rematchOpponentRequested = false;
    on.connectedMap = { w: true, b: true }; on.opponentDisconnectedAt = null;
    saveOnlineSession();
    if (!msg.reconnected) { Sound.play('notify'); toast('Sala criada! Compartilhe o link com seu adversário.', 'success', 3600); }
    showWaitingModal();
  }

  function onRoomStart(msg) {
    const on = app.online;
    on.pending = null; setOnlineButtons(null);
    if (app.queue.queued || app.queue.joining) resetQueueState();
    app.club.challenges = [];
    app.club.sentChallenge = null;
    const wasRematch = !!msg.rematch;
    on.roomCode = msg.code; on.token = msg.token;
    on.myColor = keyToColor(msg.yourColor);
    on.timeControl = msg.timeControl || 0; on.round = msg.round || 1;
    if (msg.names) on.names = msg.names;
    else if (msg.yourColor === 'w') on.names = { w: on.names.w || null, b: on.names.b || null };
    on.rated = !!msg.rated; on.origin = msg.origin || 'link'; on.ratings = msg.ratings || { w: null, b: null };
    on.tournamentId = msg.tournamentId || null; on.tournamentName = msg.tournamentName || null;
    on.ratingChanges = null;
    on.status = 'playing'; on.clocks = msg.clocks || null; on.movePending = false; on.drawOffer = null;
    on.rematchRequested = false; on.rematchOpponentRequested = false;
    on.connectedMap = msg.connected || { w: true, b: true };
    on.opponentDisconnectedAt = null;
    saveOnlineSession();
    closeModal(false);
    startOnlineGame(msg.state, { notice: wasRematch ? 'Revanche iniciada — as cores foram trocadas.' : null });
  }

  function onRoomState(msg) {
    const on = app.online;
    on.pending = null; setOnlineButtons(null);
    on.roomCode = msg.code; on.token = msg.token;
    on.myColor = keyToColor(msg.yourColor);
    on.timeControl = msg.timeControl || 0; on.round = msg.round || 1;
    on.names = msg.names || { w: null, b: null };
    on.rated = !!msg.rated; on.origin = msg.origin || 'link'; on.ratings = msg.ratings || { w: null, b: null };
    on.tournamentId = msg.tournamentId || null; on.tournamentName = msg.tournamentName || null;
    on.ratingChanges = msg.ratingChanges || null;
    on.status = msg.status === 'finished' ? 'finished' : 'playing';
    on.clocks = msg.clocks || null; on.drawOffer = msg.drawOffer || null; on.movePending = false;
    on.rematchRequested = false; on.rematchOpponentRequested = false;
    on.connectedMap = msg.connected || { w: true, b: true };
    const oppKey = opponentKeyOf(colorToKey(on.myColor));
    on.opponentDisconnectedAt = on.connectedMap[oppKey] === false ? Date.now() : null;
    saveOnlineSession();
    closeModal(false);
    startOnlineGame(msg.state, { notice: 'Você reconectou-se à sala ' + msg.code + '.' });
    if (app.game && app.game.status === 'finished') {
      app.finishedKey = null;
      handleGameFinished(app.game);
    }
  }

  function onServerState(msg) {
    const on = app.online;
    if (app.mode !== 'online' || !app.game) return;
    on.clocks = msg.clocks || on.clocks;
    if (msg.connected) on.connectedMap = msg.connected;
    if (msg.names) on.names = msg.names;
    if (msg.ratings) on.ratings = msg.ratings;
    if (msg.rated !== undefined) on.rated = !!msg.rated;
    if (msg.origin) on.origin = msg.origin;
    if (msg.tournamentId !== undefined) on.tournamentId = msg.tournamentId || null;
    if (msg.tournamentName !== undefined) on.tournamentName = msg.tournamentName || null;
    if (msg.ratingChanges) on.ratingChanges = msg.ratingChanges;
    on.drawOffer = msg.drawOffer || null;
    on.movePending = false;
    if (msg.state && msg.state.status !== 'playing') on.status = 'finished';
    clearHint();
    const next = E.cloneState(msg.state);
    const prev = app.game;
    const diff = next.moves.length - prev.moves.length;
    if (diff === 1 && !app.view.busy) {
      // o próprio lance (ou o do adversário) chega como estado autoritativo do servidor
      applyGameState(next, { animate: true, sound: true });
    } else if (diff > 1 || msg.finished === true) {
      // vários lances podem chegar juntos após uma reconexão: sincroniza sem animar
      applyGameState(next, { instant: true, sound: diff > 0 });
    } else {
      applyGameState(next, { instant: true, sound: false });
    }
    if (msg.timeout) toast('Tempo esgotado! A partida foi encerrada.', 'error', 3600);
  }

  function onPresence(msg) {
    const on = app.online;
    if (!on.roomCode || app.mode !== 'online') return;
    const prev = on.connectedMap || { w: true, b: true };
    on.connectedMap = msg.connected || on.connectedMap;
    if (msg.names) on.names = msg.names;
    if (msg.rematchVotes) on.rematchVotes = msg.rematchVotes;
    const myKey = colorToKey(on.myColor), oppKey = opponentKeyOf(myKey);
    const wasOpp = prev[oppKey] !== false, nowOpp = on.connectedMap[oppKey] !== false;
    if (wasOpp && !nowOpp) {
      on.opponentDisconnectedAt = Date.now(); on.lastDiscShown = null;
      toast('O adversário desconectou-se. Aguardando reconexão…', 'info', 3600);
    } else if (!wasOpp && nowOpp) {
      on.opponentDisconnectedAt = null; on.lastDiscShown = null;
      toast('O adversário reconectou-se.', 'success'); Sound.play('notify');
    }
    if (app.screen === 'game') { renderPlayers(); renderStatus(); renderActions(); }
  }

  function onServerError(msg) {
    const on = app.online;
    const code = msg.code || '';
    Sound.play('illegal');
    toast(msg.message || 'Não foi possível concluir a ação.', 'error', 3800);
    if (on.pending) { on.pending = null; setOnlineButtons(null); }
    on.movePending = false;
    if (app.queue.joining) { app.queue.joining = false; updateQueueUI(); }
    if (app.queue.queued && (code === 'fila-indisponivel' || code === 'ja-em-partida' || code === 'ja-em-torneio')) resetQueueState();
    if (code === 'desafio-expirado' || code === 'desafio-invalido' || code === 'jogador-offline' || code === 'nao-e-amigo' || code === 'nao-autenticado') {
      if (app.modal && app.modal.kind === 'challenge') closeModal(false);
      if (app.account.token) refreshClubData(true);
    }
    if (code === 'adversario-offline' || code === 'partida-em-andamento') {
      on.rematchRequested = false;
      refreshResultModal();
    }
    if (on.roomCode && app.mode === 'online') {
      renderStatus(); renderPlayers(); renderActions(); renderBoardHighlights();
    }
    if (code === 'sem-sala' && app.mode === 'online' && app.screen === 'game') {
      on.needsRejoin = false;
      resetOnlineClientState(false);
      exitToHome('A sala foi encerrada ou expirou.');
      return;
    }
    if (code === 'sala-nao-encontrada' || code === 'sala-indisponivel') {
      on.needsRejoin = false;
      if (app.mode === 'online' && app.screen === 'game') {
        resetOnlineClientState(false);
        exitToHome();
      } else if (on.roomCode && on.status === 'waiting') {
        // a sala de espera não existe mais
        resetOnlineClientState(false);
        closeModal(false);
      }
    }
  }

  function handleOnlineMessage(raw) {
    let msg;
    try { msg = JSON.parse(raw); } catch (e) { return; }
    if (!msg || typeof msg.type !== 'string') return;
    const on = app.online;
    switch (msg.type) {
      case 'room-created': onRoomCreated(msg); break;
      case 'room-state': onRoomState(msg); break;
      case 'start': onRoomStart(msg); break;
      case 'state': onServerState(msg); break;
      case 'presence': onPresence(msg); break;
      case 'draw-offer':
        on.drawOffer = { from: msg.from };
        toast('O adversário propõe empate.', 'info', 3600); Sound.play('notify');
        if (app.mode === 'online') { renderStatus(); renderActions(); }
        break;
      case 'draw-offer-sent':
        on.drawOffer = { from: colorToKey(on.myColor) };
        toast('Proposta de empate enviada.', 'info', 2600);
        if (app.mode === 'online') { renderStatus(); renderActions(); }
        break;
      case 'draw-declined':
        on.drawOffer = null;
        toast('O adversário recusou o empate.', 'info', 2800);
        if (app.mode === 'online') { renderStatus(); renderActions(); }
        break;
      case 'draw-declined-ack':
        on.drawOffer = null;
        if (app.mode === 'online') { renderStatus(); renderActions(); }
        break;
      case 'rematch-offer':
        on.rematchOpponentRequested = true;
        toast('O adversário quer a revanche!', 'info', 3600); Sound.play('notify');
        refreshResultModal();
        if (app.mode === 'online') { renderStatus(); renderActions(); }
        break;
      case 'rematch-waiting':
        on.rematchRequested = true;
        refreshResultModal();
        if (app.mode === 'online') { renderStatus(); renderActions(); }
        break;
      case 'left': break;
      case 'error': onServerError(msg); break;
      case 'auth-ok':
        if (app.account.token) refreshClubData(true);
        break;
      case 'presence-update': onPresenceUpdate(msg); break;
      case 'friend-request':
        toast((msg.from || 'Alguém') + ' quer ser seu amigo.', 'info', 3800);
        Sound.play('notify');
        refreshClubData(true);
        break;
      case 'friend-accepted':
        toast((msg.by || 'Seu amigo') + ' aceitou seu pedido de amizade.', 'success', 3400);
        Sound.play('notify');
        refreshClubData(true);
        break;
      case 'friend-declined':
        toast((msg.by || 'Seu amigo') + ' recusou seu pedido de amizade.', 'info', 3200);
        refreshClubData(true);
        break;
      case 'club-update':
        if (app.account.token) refreshClubData(true);
        break;
      case 'challenge': onChallengeReceived(msg); break;
      case 'challenge-sent': onChallengeSent(msg); break;
      case 'challenge-declined':
        toast((msg.by || 'Seu amigo') + ' recusou o desafio.', 'info', 3200);
        if (app.club.sentChallenge && msg.id === app.club.sentChallenge.id) app.club.sentChallenge = null;
        if (app.screen === 'club') renderClub();
        break;
      case 'challenge-expired':
        app.club.challenges = (app.club.challenges || []).filter(function (c) { return c.id !== msg.id; });
        if (app.club.sentChallenge && msg.id === app.club.sentChallenge.id) app.club.sentChallenge = null;
        if (app.modal && app.modal.kind === 'challenge' && app.modal.challengeId === msg.id) closeModal(false);
        if (app.screen === 'club') renderClub();
        if (app.screen !== 'game') maybeShowNextChallenge();
        break;
      case 'challenge-cancelled':
        if (app.club.sentChallenge && msg.id === app.club.sentChallenge.id) app.club.sentChallenge = null;
        if (app.screen === 'club') renderClub();
        break;
      case 'challenge-answered':
        if (msg.accepted !== true) { refreshClubData(true); }
        break;
      case 'queue-state': onQueueState(msg); break;
      case 'tournament-update': onTournamentUpdate(msg); break;
      default: break;
    }
  }

  // ------------------------------------------------------------------ online: ações do jogador
  function sendOnlineMove(move) {
    const on = app.online;
    if (on.movePending) return;
    if (!on.ws || on.ws.readyState !== 1) { toast('Sem conexão com o servidor. Aguarde a reconexão.', 'error'); Sound.play('illegal'); return; }
    on.movePending = true;
    clearHint();
    const ok = wsSend({ type: 'move', path: move.path.slice() });
    if (!ok) { on.movePending = false; toast('Não foi possível enviar o lance.', 'error'); return; }
    renderStatus(); renderBoardHighlights(); renderActions();
  }

  function commitMove(move) {
    if (!app.game || app.game.status !== 'playing') return;
    if (app.mode === 'online') { sendOnlineMove(move); return; }
    if (app.mode === 'cpu' && app.game.turn !== app.cpu.humanColor) return;
    if (!canControlTurn(app.game.turn)) return;
    const isCoachMove = app.mode === 'cpu' && app.cpu.level === 'coach' && app.game.turn === app.cpu.humanColor;
    const coachBefore = isCoachMove ? E.cloneState(app.game) : null;
    const coachPly = isCoachMove ? app.game.moves.length : -1;
    const played = E.playPath(app.game, move.path.slice());
    if (!played) { Sound.play('illegal'); return; }
    if (app.mode === 'local' || app.mode === 'cpu') {
      app.undoStack.push({
        state: E.cloneState(app.game),
        clock: app.clock ? JSON.parse(JSON.stringify(app.clock)) : null
      });
      if (app.undoStack.length > 80) app.undoStack.shift();
    }
    clearHint();
    applyGameState(played.state, { animate: true, sound: true });
    if (isCoachMove && played.state.status !== 'finished') analyzeCoachMove(coachBefore, played.move, coachPly);
  }

  function offerDrawOnline() {
    const on = app.online;
    if (app.mode !== 'online' || !app.game || app.game.status !== 'playing') return;
    if (on.drawOffer) { toast('Já existe uma proposta de empate em aberto.', 'info'); return; }
    if (!wsSend({ type: 'offer-draw' })) { toast('Sem conexão com o servidor.', 'error'); return; }
    on.drawOffer = { from: colorToKey(on.myColor) };
    renderStatus(); renderActions();
  }

  function respondDrawOnline(accept) {
    const on = app.online;
    if (app.mode !== 'online' || !on.drawOffer) return;
    if (!wsSend({ type: 'draw-response', accept: !!accept })) { toast('Sem conexão com o servidor.', 'error'); return; }
    if (!accept) { on.drawOffer = null; renderStatus(); renderActions(); }
    // se aceitar, o servidor enviará o estado final
  }

  function requestRematchOnline() {
    const on = app.online;
    if (app.mode !== 'online' || !app.game || app.game.status !== 'finished') return;
    if (on.rematchRequested) return;
    if (!wsSend({ type: 'rematch' })) { toast('Sem conexão com o servidor.', 'error'); return; }
    if (on.rematchOpponentRequested) { /* o servidor responderá com start */ }
    on.rematchRequested = true;
    refreshResultModal();
    renderActions();
  }

  // ------------------------------------------------------------------ copiar texto
  function copyText(text, okMessage) {
    const done = function (ok) {
      if (ok) { toast(okMessage || 'Copiado!', 'success', 2400); Sound.play('select'); }
      else toast('Não foi possível copiar. Selecione o texto manualmente.', 'error');
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { done(true); }).catch(function () { done(fallbackCopy(text)); });
    } else done(fallbackCopy(text));
  }
  function fallbackCopy(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) { return false; }
  }

  // ------------------------------------------------------------------ clube: dados, ranking, amigos, torneios e fila
  const MODE_LABELS = { link: 'Sala por link', matchmaking: 'Ranqueada', challenge: 'Desafio', tournament: 'Torneio' };
  const RESULT_LABELS = { win: 'Vitória', loss: 'Derrota', draw: 'Empate' };
  const CLUB_TABS = ['ranking', 'seasons', 'friends', 'tournaments', 'profile'];

  function formatDateOnly(ts) {
    try { return new Date(ts).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }); }
    catch (e) { return '—'; }
  }
  function formatDateTime(ts) {
    try { return new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); }
    catch (e) { return '—'; }
  }
  function formatShortTime(seconds) {
    const s = Number(seconds) || 0;
    if (s <= 0) return 'Sem limite';
    if (TIME_LABELS[s]) return TIME_LABELS[s];
    return Math.round(s / 60) + ' min';
  }

  function ensureClubSocket() {
    if (!app.account.token || !accountServerAvailable() || app.online.serverOffline) return;
    if (app.online.ws && app.online.ws.readyState === 1) {
      wsSend({ type: 'auth', token: app.account.token });
      return;
    }
    wsConnect().catch(function () { /* tenta de novo depois */ });
  }

  function postClub(pathname, body) {
    return accountApi(pathname, Object.assign({ token: app.account.token }, body || {})).then(function (data) {
      if (!data || !data.ok) {
        toast((data && data.message) || 'Não foi possível concluir a ação.', 'error', 3600);
        Sound.play('illegal');
        if (data && data.code === 'nao-autenticado') {
          clearAccountLocal();
          app.club.data = null; app.club.challenges = []; app.club.sentChallenge = null;
          renderAccountUI();
          renderClub();
        }
        return data;
      }
      Sound.play('notify');
      if (data.message) toast(data.message, 'success', 3000);
      refreshClubData(true);
      return data;
    }).catch(function () {
      toast('Sem conexão com o servidor.', 'error', 3200);
      return null;
    });
  }

  function openClub(tab) {
    Sound.init(); Sound.play('select');
    if (tab && CLUB_TABS.indexOf(tab) >= 0) app.club.tab = tab;
    if (CLUB_TABS.indexOf(app.club.tab) < 0) app.club.tab = 'ranking';
    showScreen('club');
    renderClub();
    window.scrollTo(0, 0);
    if (app.account.token) ensureClubSocket();
    refreshClubData();
  }

  function refreshClubData(silent) {
    if (!accountServerAvailable() || app.online.serverOffline) {
      if (!silent) {
        app.club.error = 'O clube precisa do servidor. Rode "npm start" e tente novamente.';
        renderClub();
      }
      return;
    }
    if (app.club.loading) { app.club.needsRefresh = true; return; }
    app.club.loading = true;
    const token = app.account.token || null;
    const reqs = [accountApi('/api/ranking'), accountApi('/api/seasons'), accountApi('/api/tournaments')];
    if (token) reqs.push(accountApi('/api/club/me'));
    if (!silent && app.screen === 'club') renderClub();
    Promise.all(reqs).then(function (res) {
      app.club.loading = false;
      if ((app.account.token || null) !== token) { app.club.needsRefresh = false; return; }
      const rank = res[0], seasons = res[1], tours = res[2], me = res[3];
      if (rank && rank.ok) app.club.ranking = rank.ranking;
      if (seasons && seasons.ok) app.club.seasons = { current: seasons.current, past: seasons.past };
      if (tours && tours.ok) app.club.tournaments = tours.tournaments;
      if (token) {
        if (me && me.ok) {
          app.club.data = me;
          const local = (app.club.challenges || []).filter(function (c) { return c && c.expiresAt > Date.now(); });
          const merged = local.slice();
          (me.challenges || []).forEach(function (c) {
            if (!merged.some(function (x) { return x.id === c.id; })) merged.push(c);
          });
          app.club.challenges = merged;
          if (app.club.sentChallenge && app.club.sentChallenge.expiresAt <= Date.now()) app.club.sentChallenge = null;
          app.club.error = null;
        } else if (me && me.code === 'nao-autenticado') {
          clearAccountLocal();
          app.club.data = null; app.club.challenges = []; app.club.sentChallenge = null;
          app.club.error = null;
          toast('Sessão expirada. Entre novamente.', 'error', 3400);
        } else if (!app.club.ranking) {
          app.club.error = (me && me.message) || 'Não foi possível carregar os dados do clube.';
        }
      } else {
        app.club.data = null; app.club.challenges = []; app.club.sentChallenge = null;
        app.club.error = null;
      }
      renderClub();
      if (app.club.needsRefresh) {
        app.club.needsRefresh = false;
        refreshClubData(true);
        return;
      }
      if (app.club.challenges.length && app.screen !== 'game' && !app.queue.queued) maybeShowNextChallenge();
    }).catch(function () {
      app.club.loading = false; app.club.needsRefresh = false;
      if (!app.club.ranking) app.club.error = 'Sem conexão com o servidor.';
      renderClub();
    });
  }

  function clubLoadingHtml(text) {
    return '<div class="panel club-empty"><div class="waiting-pulse"><i></i>' + escapeHTML(text || 'Carregando dados do clube…') + '</div></div>';
  }
  function clubLoginPrompt(message) {
    return '<div class="panel club-panel club-login-prompt"><span class="eyebrow">Conta de jogador</span><h2>Entre para participar do clube</h2>' +
      '<p class="club-muted">' + escapeHTML(message) + '</p>' +
      '<button class="btn primary" type="button" data-action="club-login">Entrar ou criar conta</button></div>';
  }

  function renderClubChip() {
    const el = $('#clubProfileChip');
    if (!el) return;
    if (!app.account.token) {
      el.innerHTML = '<button class="btn primary sm" type="button" data-action="club-login">Entrar ou criar conta</button>';
      return;
    }
    const p = app.club.data && app.club.data.profile;
    const nick = (p && p.nickname) || app.account.nickname || '';
    const sub = p ? ('ELO ' + p.rating + (p.rank ? ' · #' + p.rank + ' no ranking' : '')) : 'Carregando perfil…';
    el.innerHTML = '<span class="account-avatar">' + escapeHTML(nick.slice(0, 1).toUpperCase()) + '</span>' +
      '<div><strong>' + escapeHTML(nick) + '</strong><small>' + escapeHTML(sub) + '</small></div>';
  }

  function clubRankingHtml() {
    const rows = app.club.ranking;
    if (!rows) return clubLoadingHtml();
    let html = '<div class="panel club-panel"><div class="club-panel-head"><div><span class="eyebrow">Ranking global</span><h2>Melhores jogadores</h2>' +
      '<p class="club-muted">Partidas online entre contas cadastradas valem ELO (todo mundo começa com 1200).</p></div>' +
      '<button class="btn outline sm" type="button" data-action="refresh-club">Atualizar</button></div>';
    if (!rows.length) return html + '<div class="club-empty-note">Ainda não há jogadores cadastrados. Crie sua conta e seja o primeiro do ranking!</div></div>';
    const myNick = app.club.data && app.club.data.profile ? app.club.data.profile.nickname : null;
    html += '<div class="table-wrap"><table class="club-table"><thead><tr><th>#</th><th>Jogador</th><th>ELO</th><th>J</th><th>V</th><th>D</th><th>E</th><th>% vit.</th><th>Seq.</th><th>Títulos</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      const me = myNick && r.nickname === myNick;
      html += '<tr class="' + (me ? 'me' : '') + '">' +
        '<td class="rank-cell"><span class="rank-badge rank-' + (r.rank <= 3 ? r.rank : 'n') + '">' + r.rank + '</span></td>' +
        '<td><span class="player-cell"><span class="online-dot' + (r.online ? ' on' : '') + '" title="' + (r.online ? 'Online' : 'Offline') + '"></span><strong>' + escapeHTML(r.nickname) + '</strong>' +
        (r.title ? '<span class="club-title-tag">' + escapeHTML(r.title) + '</span>' : '') + '</span></td>' +
        '<td><strong>' + r.rating + '</strong></td><td>' + r.games + '</td><td>' + r.wins + '</td><td>' + r.losses + '</td><td>' + r.draws + '</td>' +
        '<td>' + r.winRate + '%</td><td>' + (r.currentStreak > 0 ? r.currentStreak + ' vit.' : '—') + '</td><td>' + (r.tournamentsWon || 0) + '</td></tr>';
    });
    return html + '</tbody></table></div></div>';
  }

  function clubSeasonsHtml() {
    const s = app.club.seasons;
    if (!s || !s.current) return clubLoadingHtml();
    const cur = s.current;
    let html = '<div class="club-two-col"><div class="club-main-stack">';
    html += '<div class="panel club-panel"><div class="club-panel-head"><div><span class="eyebrow">Temporada atual</span><h2>' + escapeHTML(cur.name) + '</h2>' +
      '<p class="club-muted">Termina em ' + escapeHTML(formatDateOnly(cur.endsAt)) + ' · ' + cur.daysLeft + ' dia' + (cur.daysLeft === 1 ? '' : 's') + ' restante' + (cur.daysLeft === 1 ? '' : 's') +
      ' · ' + (cur.games || 0) + ' partida' + ((cur.games || 0) === 1 ? '' : 's') + ' valendo ELO</p></div>' +
      '<button class="btn outline sm" type="button" data-action="refresh-club">Atualizar</button></div>';
    if (!cur.standings || !cur.standings.length) {
      html += '<div class="club-empty-note">Ninguém pontuou nesta temporada ainda. Vitória vale 3 pontos, empate vale 1.</div>';
    } else {
      html += '<div class="table-wrap"><table class="club-table"><thead><tr><th>#</th><th>Jogador</th><th>Pontos</th><th>J</th><th>V</th><th>D</th><th>E</th><th>% vit.</th><th>ELO</th></tr></thead><tbody>' +
        cur.standings.map(function (r) {
          return '<tr><td class="rank-cell"><span class="rank-badge rank-' + (r.rank <= 3 ? r.rank : 'n') + '">' + r.rank + '</span></td><td><strong>' + escapeHTML(r.nickname) + '</strong></td>' +
            '<td><strong>' + r.points + '</strong></td><td>' + r.games + '</td><td>' + r.wins + '</td><td>' + r.losses + '</td><td>' + r.draws + '</td><td>' + r.winRate + '%</td><td>' + r.rating + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    html += '</div><div class="panel club-panel"><div class="club-panel-head"><div><span class="eyebrow">Temporadas anteriores</span><h2>Arquivo</h2></div></div>';
    if (!s.past || !s.past.length) html += '<div class="club-empty-note">Nenhuma temporada encerrada ainda. A primeira será arquivada no fim do mês, com o campeão coroado no perfil.</div>';
    else html += '<div class="past-seasons">' + s.past.map(function (p) {
      const top = (p.top || []).slice(0, 3);
      return '<div class="past-season"><div class="past-season-head"><div><strong>' + escapeHTML(p.name) + '</strong><small>' + escapeHTML(formatDateOnly(p.startedAt)) + ' a ' + escapeHTML(formatDateOnly(p.endsAt)) + '</small></div>' +
        (p.champion ? '<span class="season-champion"><span aria-hidden="true">♛</span> ' + escapeHTML(p.champion.nickname) + ' · ' + p.champion.points + ' pts</span>' : '') + '</div>' +
        (top.length ? '<ol class="past-top">' + top.map(function (r) { return '<li><span>' + escapeHTML(r.nickname) + '</span><small>' + r.points + ' pts · ' + r.wins + 'V ' + r.draws + 'E ' + r.losses + 'D</small></li>'; }).join('') + '</ol>' : '<p class="club-muted">Sem partidas pontuadas.</p>') + '</div>';
    }).join('') + '</div>';
    html += '</div></div><div class="club-side-stack"><div class="panel club-panel"><div class="club-panel-head"><div><span class="eyebrow">Como funciona</span><h2>Pontuação</h2></div></div>' +
      '<ul class="club-rules-list"><li><strong>Vitória</strong> 3 pontos</li><li><strong>Empate</strong> 1 ponto</li><li><strong>Derrota</strong> 0 pontos</li>' +
      '<li>Vale para partidas online entre contas (link, fila, desafio ou torneio).</li><li>O campeão mensal ganha uma honra no perfil.</li></ul></div></div></div>';
    return html;
  }

  function clubFriendsHtml() {
    if (!app.account.token) return clubLoginPrompt('Entre para adicionar amigos, receber desafios e ver quem está online.');
    const data = app.club.data;
    if (!data) return clubLoadingHtml();
    const friends = data.friends || [], incoming = data.incomingRequests || [], outgoing = data.outgoingRequests || [];
    const sent = app.club.sentChallenge;
    let html = '<div class="club-two-col"><div class="club-main-stack">';
    html += '<div class="panel club-panel"><div class="club-panel-head"><div><span class="eyebrow">Amigos</span><h2>Seus amigos (' + friends.length + ')</h2>' +
      '<p class="club-muted">Amigos online podem ser desafiados para partidas valendo ELO.</p></div>' +
      '<button class="btn outline sm" type="button" data-action="refresh-club">Atualizar</button></div>';
    html += '<form id="friendForm" class="friend-form" autocomplete="off"><input id="friendNickInput" type="text" maxlength="16" placeholder="Apelido do jogador" aria-label="Apelido do jogador" autocapitalize="none" spellcheck="false">' +
      '<button class="btn primary sm" type="submit">Adicionar amigo</button></form>';
    if (!friends.length) html += '<div class="club-empty-note">Você ainda não tem amigos. Envie um pedido pelo apelido!</div>';
    else {
      html += '<ul class="friends-list">' + friends.map(function (f) {
        const isSent = sent && sent.to === f.nickname;
        return '<li class="friend-row"><span class="online-dot' + (f.online ? ' on' : '') + '" title="' + (f.online ? 'Online' : 'Offline') + '"></span>' +
          '<div class="friend-info"><strong>' + escapeHTML(f.nickname) + '</strong><small>ELO ' + f.rating + ' · ' + f.games + ' jogo' + (f.games === 1 ? '' : 's') + ' · ' + f.winRate + '% vit.' +
          (f.title ? ' · ' + escapeHTML(f.title) : '') + '</small></div>' +
          '<div class="friend-actions">' +
          (isSent
            ? '<span class="friend-pending">Aguardando…</span><button class="btn ghost sm" type="button" data-action="challenge-cancel">Cancelar</button>'
            : '<button class="btn primary sm" type="button" data-action="challenge-friend" data-nickname="' + escapeHTML(f.nickname) + '"' + (f.online ? '' : ' disabled title="Amigo offline"') + '>Desafiar</button>') +
          '<button class="btn ghost sm" type="button" data-action="friend-remove" data-nickname="' + escapeHTML(f.nickname) + '">Remover</button></div></li>';
      }).join('') + '</ul>';
    }
    html += '</div></div><div class="club-side-stack">';
    html += '<div class="panel club-panel"><div class="club-panel-head"><div><span class="eyebrow">Pedidos</span><h2>Recebidos' + (incoming.length ? ' (' + incoming.length + ')' : '') + '</h2></div></div>';
    if (!incoming.length) html += '<div class="club-empty-note">Nenhum pedido pendente.</div>';
    else {
      html += '<ul class="request-list">' + incoming.map(function (r) {
        return '<li class="request-row"><strong>' + escapeHTML(r.nickname) + '</strong><span class="request-actions">' +
          '<button class="btn primary sm" type="button" data-action="friend-accept" data-nickname="' + escapeHTML(r.nickname) + '">Aceitar</button>' +
          '<button class="btn ghost sm" type="button" data-action="friend-decline" data-nickname="' + escapeHTML(r.nickname) + '">Recusar</button></span></li>';
      }).join('') + '</ul>';
    }
    if (outgoing.length) html += '<p class="club-muted outgoing-note">Enviados: ' + outgoing.map(function (r) { return escapeHTML(r.nickname); }).join(', ') + '</p>';
    html += '</div>';
    const chs = (app.club.challenges || []).filter(function (c) { return c.expiresAt > Date.now(); });
    if (chs.length) {
      html += '<div class="panel club-panel"><div class="club-panel-head"><div><span class="eyebrow">Desafios</span><h2>Recebidos</h2></div></div><ul class="request-list">' +
        chs.map(function (c) {
          return '<li class="request-row"><div class="friend-info"><strong>' + escapeHTML(c.from) + '</strong><small>ELO ' + Number(c.fromRating || 1200) + ' · ' + escapeHTML(formatShortTime(c.timeControl)) + '</small></div>' +
            '<span class="request-actions"><button class="btn primary sm" type="button" data-action="challenge-accept" data-id="' + escapeHTML(c.id) + '">Aceitar</button>' +
            '<button class="btn ghost sm" type="button" data-action="challenge-decline" data-id="' + escapeHTML(c.id) + '">Recusar</button></span></li>';
        }).join('') + '</ul></div>';
    }
    html += '</div></div>';
    return html;
  }

  function tournamentCardHtml(t, myNick) {
    const players = t.players || [];
    const joined = myNick && players.some(function (p) { return p.nickname === myNick; });
    const full = players.length >= (t.size || 4);
    const statusLabel = t.status === 'open' ? 'Inscrições abertas' : t.status === 'running' ? 'Em andamento' : 'Encerrado';
    let html = '<article class="tournament-card ' + t.status + '"><div class="tournament-head"><div>' +
      '<span class="eyebrow">' + escapeHTML(statusLabel) + ' · ' + escapeHTML(formatShortTime(t.timeControl)) + '</span>' +
      '<h3>' + escapeHTML(t.name) + '</h3><p class="club-muted">' + players.length + '/' + (t.size || 4) + ' jogadores' +
      (t.createdBy ? ' · criado por ' + escapeHTML(t.createdBy) : '') + '</p></div>';
    if (t.status === 'open') {
      if (joined) html += '<div class="tourn-actions"><span class="friend-pending">Você está inscrito</span><button class="btn ghost sm" type="button" data-action="tournament-leave" data-id="' + escapeHTML(t.id) + '">Sair</button></div>';
      else if (!full) html += '<div class="tourn-actions"><button class="btn primary sm" type="button" data-action="tournament-join" data-id="' + escapeHTML(t.id) + '">Inscrever-se</button></div>';
    } else if (t.status === 'finished' && t.champion) {
      html += '<div class="tourn-champion"><span aria-hidden="true">♛</span><div><small>Campeão</small><strong>' + escapeHTML(t.champion.nickname) + '</strong></div></div>';
    }
    html += '</div>';
    if (players.length) {
      html += '<div class="tourn-players">' + players.map(function (p) {
        return '<span class="tourn-player' + (p.nickname === myNick ? ' me' : '') + '"><span class="online-dot' + (p.online ? ' on' : '') + '"></span>' + escapeHTML(p.nickname) + ' <small>' + p.rating + '</small></span>';
      }).join('') + '</div>';
    }
    if (t.matches && t.matches.length) {
      html += '<div class="tourn-bracket">' + t.matches.map(function (m) {
        const aw = m.winner && m.a && m.winner.nickname === m.a.nickname;
        const bw = m.winner && m.b && m.winner.nickname === m.b.nickname;
        return '<div class="bracket-match' + (m.live ? ' live' : '') + '"><span class="bracket-label">' + escapeHTML(m.label) + (m.live ? ' · ao vivo' : '') + '</span>' +
          '<div class="bracket-side' + (aw ? ' winner' : '') + '">' + (m.a ? escapeHTML(m.a.nickname) : 'A definir') + '</div>' +
          '<div class="bracket-side' + (bw ? ' winner' : '') + '">' + (m.b ? escapeHTML(m.b.nickname) : 'A definir') + '</div></div>';
      }).join('') + '</div>';
    }
    return html + '</article>';
  }

  function clubTournamentsHtml() {
    if (!app.account.token) return clubLoginPrompt('Entre para criar ou entrar em torneios eliminatórios de 4 jogadores.');
    const all = app.club.tournaments;
    if (!all) return clubLoadingHtml();
    const myNick = app.club.data && app.club.data.profile ? app.club.data.profile.nickname : null;
    const mine = all.find(function (t) { return (t.status === 'open' || t.status === 'running') && myNick && (t.players || []).some(function (p) { return p.nickname === myNick; }); });
    let html = '<div class="panel club-panel"><div class="club-panel-head"><div><span class="eyebrow">Torneios</span><h2>Torneio Relâmpago</h2>' +
      '<p class="club-muted">Mata-mata de 4 jogadores: semifinais e final valendo ELO. O tempo é o escolhido na tela inicial (' + escapeHTML(formatShortTime(settings.time > 0 ? settings.time : 300)) + ').</p></div>' +
      '<div class="club-head-actions"><button class="btn outline sm" type="button" data-action="refresh-club">Atualizar</button>' +
      '<button class="btn primary sm" type="button" data-action="tournament-create"' + (mine ? ' disabled title="Você já está em um torneio"' : '') + '>Criar torneio</button></div></div>';
    html += '<div class="tourn-note">Ao completar 4 inscritos, as semifinais começam automaticamente para quem estiver conectado no site. Fique online para jogar suas partidas!</div>';
    if (mine) {
      html += '<div class="tourn-active-banner">Você está no <strong>' + escapeHTML(mine.name) + '</strong> — ' +
        (mine.status === 'open' ? 'aguardando jogadores (' + (mine.players || []).length + '/4).' : 'torneio em andamento. Suas partidas começam automaticamente.') + '</div>';
    }
    if (!all.length) html += '<div class="club-empty-note">Nenhum torneio criado ainda. Crie o primeiro e convide a galera!</div>';
    else html += '<div class="tournaments-grid">' + all.map(function (t) { return tournamentCardHtml(t, myNick); }).join('') + '</div>';
    return html + '</div>';
  }

  function clubProfileHtml() {
    if (!app.account.token) return clubLoginPrompt('Entre para ver suas estatísticas, seu ELO, honras e o histórico completo de partidas.');
    const data = app.club.data;
    if (!data) return clubLoadingHtml();
    const p = data.profile, st = p.stats, sea = p.season;
    const cards = [
      ['ELO', p.rating], ['Pico de ELO', p.peakRating], ['Posição', p.rank ? '#' + p.rank : '—'],
      ['Partidas', st.games], ['Vitórias', st.wins], ['Derrotas', st.losses], ['Empates', st.draws], ['Aproveitamento', st.winRate + '%'],
      ['Sequência', st.currentStreak + ' vit.'], ['Melhor sequência', st.bestStreak],
      ['Torneios ganhos', st.tournamentsWon], ['Pontos na temporada', sea.points]
    ];
    let html = '<div class="club-two-col"><div class="club-main-stack">';
    html += '<div class="panel club-panel"><div class="club-panel-head"><div><span class="eyebrow">Meu perfil</span><h2>' + escapeHTML(p.nickname) + '</h2>' +
      '<p class="club-muted">Membro desde ' + escapeHTML(formatDateOnly(p.createdAt)) + ' · ' + escapeHTML(sea.name) + ' (termina em ' + escapeHTML(formatDateOnly(sea.endsAt)) + ')</p></div>' +
      '<button class="btn outline sm" type="button" data-action="refresh-club">Atualizar</button></div>';
    html += '<div class="stat-grid">' + cards.map(function (c) {
      return '<div class="stat-card"><small>' + escapeHTML(c[0]) + '</small><strong>' + escapeHTML(String(c[1])) + '</strong></div>';
    }).join('') + '</div>';
    html += '<p class="club-muted season-line">Temporada atual: ' + escapeHTML(sea.name) + ' · ' + sea.points + ' pts · ' + sea.games + ' jogos · ' +
      (sea.rank ? '#' + sea.rank + ' lugar' : 'sem partidas pontuadas') + ' · ' + sea.wins + 'V ' + sea.losses + 'D ' + sea.draws + 'E</p>';
    if (p.honors && p.honors.length) {
      html += '<div class="honors-list"><h3>Honras</h3>' + p.honors.map(function (h) {
        return '<div class="honor-row"><span aria-hidden="true">♛</span><div><strong>' + escapeHTML(h.label) + '</strong><small>' + escapeHTML(formatDateOnly(h.at)) + '</small></div></div>';
      }).join('') + '</div>';
    }
    html += '</div>';
    const hist = data.history || [];
    html += '<div class="panel club-panel"><div class="club-panel-head"><div><span class="eyebrow">Histórico</span><h2>Partidas recentes (' + hist.length + ')</h2>' +
      '<p class="club-muted">Partidas online contra contas ou visitantes; só confrontos entre contas contam ELO.</p></div></div>';
    if (!hist.length) html += '<div class="club-empty-note">Você ainda não jogou partidas online. Crie uma sala, desafie um amigo ou entre na fila ranqueada!</div>';
    else {
      html += '<div class="table-wrap"><table class="club-table history-table"><thead><tr><th>Quando</th><th>Modo</th><th>Adversário</th><th>Resultado</th><th>ELO</th><th>Lances</th><th>Tempo</th></tr></thead><tbody>' +
        hist.map(function (h) {
          const resultClass = h.result === 'win' ? 'res-win' : h.result === 'loss' ? 'res-loss' : 'res-draw';
          const delta = Number(h.ratingChange) || 0;
          const deltaTxt = h.rated ? ((delta > 0 ? '+' : '') + delta) : '—';
          return '<tr><td class="nowrap">' + escapeHTML(formatDateTime(h.at)) + '</td>' +
            '<td>' + escapeHTML(MODE_LABELS[h.mode] || 'Online') + (h.tournamentName ? '<br><small class="club-muted">' + escapeHTML(h.tournamentName) + '</small>' : '') + '</td>' +
            '<td>' + escapeHTML(h.opponent || 'Adversário') + '</td>' +
            '<td><span class="result-pill ' + resultClass + '">' + escapeHTML(RESULT_LABELS[h.result] || h.result || '—') + '</span></td>' +
            '<td class="' + (delta > 0 ? 'delta-up' : delta < 0 ? 'delta-down' : '') + '">' + escapeHTML(deltaTxt) + '</td>' +
            '<td>' + (Number(h.moves) || 0) + '</td><td>' + escapeHTML(formatShortTime(h.timeControl)) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    html += '</div></div><div class="club-side-stack"><div class="panel club-panel"><div class="club-panel-head"><div><span class="eyebrow">Estatísticas</span><h2>Resumo</h2></div></div>' +
      '<ul class="club-rules-list"><li><strong>Ranking global</strong> #' + (p.rank || '—') + '</li><li><strong>ELO atual</strong> ' + p.rating + '</li>' +
      '<li><strong>Pico</strong> ' + p.peakRating + '</li><li><strong>Vitórias</strong> ' + st.wins + ' (' + st.winRate + '%)</li>' +
      '<li><strong>Empates</strong> ' + st.draws + '</li><li><strong>Derrotas</strong> ' + st.losses + '</li>' +
      '<li><strong>Última partida</strong> ' + (st.lastPlayedAt ? escapeHTML(formatDateTime(st.lastPlayedAt)) : '—') + '</li></ul></div></div></div>';
    return html;
  }

  function renderClub() {
    $$('#clubTabs .club-tab').forEach(function (b) {
      const active = b.getAttribute('data-club-tab') === app.club.tab;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    renderClubChip();
    const el = $('#clubContent');
    if (!el) return;
    if (app.club.error && !app.club.ranking) {
      el.innerHTML = '<div class="panel club-empty"><p>' + escapeHTML(app.club.error) + '</p><button class="btn primary sm" type="button" data-action="refresh-club">Tentar novamente</button></div>';
      return;
    }
    let html;
    switch (app.club.tab) {
      case 'seasons': html = clubSeasonsHtml(); break;
      case 'friends': html = clubFriendsHtml(); break;
      case 'tournaments': html = clubTournamentsHtml(); break;
      case 'profile': html = clubProfileHtml(); break;
      default: html = clubRankingHtml(); break;
    }
    el.innerHTML = html;
  }

  // --- fila ranqueada
  function updateQueueUI() {
    const q = app.queue;
    const status = $('#queueStatus'), btn = $('#btnMatchmaking');
    if (status) {
      if (q.queued) {
        status.hidden = false;
        status.innerHTML = '<span class="status-dot"></span><span>Na fila ranqueada (' + escapeHTML(formatShortTime(q.timeControl)) + ') — <span data-queue-elapsed>00:00</span> · ' + (q.players || 1) + ' na fila</span>';
      } else {
        status.hidden = true; status.innerHTML = '';
      }
    }
    if (btn) {
      btn.disabled = !!q.joining || !!app.online.serverOffline;
      btn.textContent = q.queued ? 'Na fila ranqueada…' : (q.joining ? 'Entrando na fila…' : 'Partida ranqueada (ELO)');
    }
    const playersEl = document.querySelector('#modalRoot [data-queue-players]');
    if (playersEl) playersEl.textContent = String(q.players || 1);
  }

  function startMatchmaking() {
    Sound.init();
    if (!accountServerAvailable() || app.online.serverOffline) {
      toast('Servidor online indisponível. Rode "npm start" na pasta do projeto para jogar online.', 'error', 4200);
      return;
    }
    if (!app.account.token) {
      showAccountModal({ mode: 'login', note: 'Entre na sua conta para jogar partidas ranqueadas valendo ELO e pontos na temporada.' });
      return;
    }
    if (app.queue.queued || app.queue.joining) { if (app.screen === 'home') showQueueModal(); return; }
    const tc = settings.time > 0 ? settings.time : 300;
    app.queue.joining = true;
    updateQueueUI();
    wsConnect().then(function (ws) {
      app.queue.joining = false;
      try { ws.send(JSON.stringify({ type: 'queue-join', timeControl: tc, authToken: app.account.token || undefined })); }
      catch (e) { updateQueueUI(); }
    }).catch(function () {
      app.queue.joining = false; updateQueueUI();
      toast('Não foi possível conectar ao servidor online.', 'error', 3600);
    });
  }

  function queueModalHtml() {
    return '<div class="modal-head"><div><span class="eyebrow">Matchmaking ranqueado</span><h2>Procurando adversário…</h2></div></div>' +
      '<div class="queue-modal-body"><div class="waiting-pulse"><i></i>Na fila há <strong data-queue-elapsed>00:00</strong></div>' +
      '<p class="modal-lead">Tempo: <strong>' + escapeHTML(formatShortTime(app.queue.timeControl || 300)) + '</strong> · Partida valendo <strong>ELO</strong>. ' +
      'Assim que alguém com rating próximo entrar na fila, o jogo começa automaticamente.</p>' +
      '<p class="club-muted">Jogadores na fila: <strong data-queue-players>' + (app.queue.players || 1) + '</strong></p>' +
      '<div class="confirm-actions"><button class="btn danger" type="button" data-action="queue-cancel">Sair da fila</button></div></div>';
  }

  function showQueueModal() {
    if (app.modal && app.modal.kind === 'challenge') return;
    openModal(queueModalHtml(), {
      label: 'Procurando adversário', cardClass: 'narrow',
      onDismiss: function () { leaveQueue(false); }
    });
    if (app.modal) app.modal.kind = 'queue';
  }

  function resetQueueState() {
    app.queue = { queued: false, joining: false, timeControl: 0, since: 0, position: 0, players: 0 };
    updateQueueUI();
    if (app.modal && app.modal.kind === 'queue') closeModal(false);
  }

  function leaveQueue(silent) {
    const was = app.queue.queued || app.queue.joining;
    if (app.queue.queued) wsSend({ type: 'queue-leave' });
    resetQueueState();
    if (was && !silent) toast('Você saiu da fila ranqueada.', 'info', 2400);
  }

  function onQueueState(msg) {
    if (msg.queued) {
      const sameTc = app.queue.queued && app.queue.timeControl === msg.timeControl && app.queue.since;
      app.queue = {
        queued: true, joining: false, timeControl: msg.timeControl || 300,
        since: sameTc ? app.queue.since : Date.now(), position: msg.position || 1, players: msg.players || 1
      };
      updateQueueUI();
      if (app.screen === 'home' && (!app.modal || app.modal.kind === 'queue')) showQueueModal();
    } else {
      resetQueueState();
    }
  }

  // --- desafios entre amigos
  function findChallenge(id) {
    return (app.club.challenges || []).find(function (c) { return c.id === id; }) || null;
  }

  function showChallengeModal(ch) {
    openModal(
      '<div class="modal-head"><div><span class="eyebrow">Desafio de amigo</span><h2>' + escapeHTML(ch.from) + ' te desafiou!</h2></div>' +
        '<button class="icon-close" type="button" data-action="challenge-decline" data-id="' + escapeHTML(ch.id) + '" aria-label="Recusar desafio">×</button></div>' +
      '<div class="challenge-badge"><span class="account-avatar">' + escapeHTML(String(ch.from || '?').slice(0, 1).toUpperCase()) + '</span>' +
        '<div><strong>' + escapeHTML(ch.from) + '</strong><small>ELO ' + Number(ch.fromRating || 1200) + ' · ' + escapeHTML(formatShortTime(ch.timeControl)) + '</small></div></div>' +
      '<p class="modal-lead">Aceite para começar uma partida online valendo ELO e pontos na temporada.</p>' +
      '<div class="confirm-actions"><button class="btn ghost" type="button" data-action="challenge-decline" data-id="' + escapeHTML(ch.id) + '">Recusar</button>' +
        '<button class="btn primary" type="button" data-action="challenge-accept" data-id="' + escapeHTML(ch.id) + '" data-autofocus>Aceitar e jogar</button></div>',
      { label: 'Desafio de ' + ch.from, cardClass: 'narrow', onDismiss: function () { respondChallenge(ch.id, false); } }
    );
    if (app.modal) { app.modal.kind = 'challenge'; app.modal.challengeId = ch.id; }
  }

  function maybeShowNextChallenge() {
    if (!app.club.challenges.length) return;
    if (app.modal) return;
    if (app.screen === 'game' && app.game && app.game.status === 'playing') return;
    const live = app.club.challenges.filter(function (c) { return c.expiresAt > Date.now(); });
    if (!live.length) return;
    showChallengeModal(live[0]);
  }

  function onChallengeReceived(msg) {
    if (!msg || !msg.id) return;
    const list = (app.club.challenges || []).filter(function (c) { return c.id !== msg.id; });
    list.push({ id: msg.id, from: msg.from, fromRating: msg.fromRating, timeControl: msg.timeControl, expiresAt: msg.expiresAt });
    app.club.challenges = list;
    Sound.play('notify');
    toast((msg.from || 'Seu amigo') + ' te desafiou para uma partida!', 'info', 4200);
    if (app.queue.queued) { if (app.screen === 'club') renderClub(); return; }
    if (!maybeShowNextChallenge() && app.screen === 'club') renderClub();
  }

  function onChallengeSent(msg) {
    app.club.sentChallenge = { id: msg.id, to: msg.to, timeControl: msg.timeControl, expiresAt: msg.expiresAt };
    toast('Desafio enviado para ' + msg.to + '. Aguardando resposta…', 'info', 3200);
    if (app.screen === 'club') renderClub();
  }

  function respondChallenge(id, accept) {
    const ch = findChallenge(id);
    if (!ch) { if (app.modal && app.modal.kind === 'challenge') closeModal(false); return; }
    if (!wsSend({ type: 'challenge-respond', id: id, accept: !!accept })) {
      toast('Sem conexão com o servidor.', 'error', 3200);
      return;
    }
    if (!accept) {
      app.club.challenges = app.club.challenges.filter(function (c) { return c.id !== id; });
      closeModal(false);
      toast('Desafio recusado.', 'info', 2400);
      if (app.screen === 'club') renderClub();
      setTimeout(maybeShowNextChallenge, 120);
    } else {
      closeModal(false);
    }
  }

  function sendChallengeTo(nickname) {
    if (!nickname) return;
    if (!app.account.token) { showAccountModal({ mode: 'login' }); return; }
    if (!accountServerAvailable() || app.online.serverOffline) { toast('Servidor online indisponível.', 'error', 3200); return; }
    const tc = settings.time > 0 ? settings.time : 300;
    const payload = { type: 'challenge-send', nickname: nickname, timeControl: tc };
    if (wsSend(payload)) return;
    wsConnect().then(function () { wsSend(payload); }).catch(function () {
      toast('Não foi possível conectar ao servidor.', 'error', 3200);
    });
  }

  // --- torneios
  function createTournament() {
    if (!app.account.token) { showAccountModal({ mode: 'login' }); return; }
    const tc = settings.time > 0 ? settings.time : 300;
    accountApi('/api/tournaments/create', { token: app.account.token, timeControl: tc }).then(function (data) {
      if (!data || !data.ok) { toast((data && data.message) || 'Não foi possível criar o torneio.', 'error'); Sound.play('illegal'); return; }
      Sound.play('notify');
      toast(data.message || 'Torneio criado!', 'success', 3600);
      app.club.tab = 'tournaments';
      refreshClubData(true);
      renderClub();
    }).catch(function () { toast('Sem conexão com o servidor.', 'error'); });
  }
  function joinTournament(id) {
    if (!id) return;
    postClub('/api/tournaments/join', { id: id }).then(function (data) {
      if (data && data.ok) { app.club.tab = 'tournaments'; renderClub(); }
    });
  }
  function leaveTournament(id) {
    if (!id) return;
    postClub('/api/tournaments/leave', { id: id });
  }

  // --- atualizações em tempo real
  function onPresenceUpdate(msg) {
    if (!msg || !msg.nickname) return;
    const online = !!msg.online;
    if (app.club.data && app.club.data.friends) {
      app.club.data.friends.forEach(function (f) { if (f.nickname === msg.nickname) f.online = online; });
    }
    if (app.club.ranking) {
      app.club.ranking.forEach(function (r) { if (r.nickname === msg.nickname) r.online = online; });
    }
    if (app.screen === 'club') renderClub();
  }

  function onTournamentUpdate(msg) {
    if (msg && msg.message) {
      toast(msg.message, 'info', 3800);
      Sound.play('notify');
    }
    refreshClubData(true);
  }

  // ------------------------------------------------------------------ ações
  function askResign() {
    if (!app.game || app.game.status !== 'playing') return;
    if (app.mode === 'local') {
      openModal(
        '<div class="modal-head"><div><span class="eyebrow">Desistência</span><h2>Quem está desistindo?</h2></div>' +
          '<button class="icon-close" type="button" data-modal-close aria-label="Fechar">×</button></div>' +
        '<p class="confirm-text">A desistência encerra a partida e concede a vitória ao adversário.</p>' +
        '<div class="confirm-actions"><button class="btn ghost" type="button" data-modal-close>Cancelar</button>' +
          '<button class="btn danger" type="button" data-action="resign-side" data-color="1">Brancas desistem</button>' +
          '<button class="btn danger" type="button" data-action="resign-side" data-color="-1">Pretas desistem</button></div>',
        { label: 'Quem está desistindo?', cardClass: 'narrow' }
      );
      return;
    }
    if (app.mode === 'cpu') {
      showConfirm({
        eyebrow: 'Desistência', title: 'Desistir da partida?', text: 'A vitória será concedida à CPU.',
        confirmLabel: 'Desistir', cancelLabel: 'Continuar', danger: true,
        onConfirm: function () {
          if (app.mode !== 'cpu' || !app.game || app.game.status !== 'playing') return;
          clearHint(); cancelCpu();
          applyGameState(E.resign(app.game, app.cpu.humanColor), { instant: true, sound: false });
        }
      });
      return;
    }
    if (app.mode === 'online') {
      showConfirm({
        eyebrow: 'Desistência', title: 'Desistir da partida?', text: 'A vitória será concedida ao seu adversário.',
        confirmLabel: 'Desistir', cancelLabel: 'Continuar', danger: true,
        onConfirm: function () {
          if (app.mode !== 'online' || !app.game || app.game.status !== 'playing') return;
          if (!wsSend({ type: 'resign' })) toast('Sem conexão com o servidor.', 'error');
        }
      });
    }
  }

  function handleAction(action, el) {
    const on = app.online;
    switch (action) {
      case 'undo': Sound.play('select'); undoMove(); break;
      case 'resign': askResign(); break;
      case 'new-game': {
        if (app.mode !== 'local' && app.mode !== 'cpu') break;
        const modeNow = app.mode;
        const run = function () { if (modeNow === 'local') startLocalGame(); else startCpuGame(); };
        const playing = app.game && app.game.status === 'playing' && app.game.moves.length > 0;
        if (playing) {
          showConfirm({
            eyebrow: 'Nova partida', title: 'Reiniciar a partida?',
            text: 'O tabuleiro e o relógio serão reiniciados. O progresso atual será perdido.',
            confirmLabel: 'Reiniciar', cancelLabel: 'Cancelar',
            onConfirm: run
          });
        } else { closeModal(false); run(); }
        break;
      }
      case 'go-home': closeModal(false); exitToHome(); break;
      case 'open-analysis': openAnalysisModal(); break;
      case 'reanalyze':
        if (app.game && app.game.status === 'finished') {
          startPostGameAnalysis(app.game);
          updateAnalysisModalUI();
        }
        break;
      case 'download-pgn': downloadPdn(); break;
      case 'offer-draw': offerDrawOnline(); break;
      case 'draw-accept': respondDrawOnline(true); break;
      case 'draw-decline': respondDrawOnline(false); break;
      case 'rematch': requestRematchOnline(); break;
      case 'claim-disconnect':
        if (!wsSend({ type: 'claim' })) toast('Sem conexão com o servidor.', 'error');
        break;
      case 'leave-room': confirmLeaveOnline(); break;
      case 'resign-side': {
        const color = Number(el.dataset.color) === 1 ? 1 : -1;
        closeModal(false);
        if (app.mode === 'local' && app.game && app.game.status === 'playing') {
          clearHint(); cancelCpu();
          applyGameState(E.resign(app.game, color), { instant: true, sound: false });
        }
        break;
      }
      case 'copy-link': {
        const inp = $('#waitingLink');
        copyText(inp ? inp.value : inviteLinkFor(on.roomCode || ''), 'Link copiado! Envie para o seu adversário.');
        break;
      }
      case 'copy-code': copyText(on.roomCode || '', 'Código copiado!'); break;
      case 'cancel-waiting': closeModal(true); break;
      case 'account-open': Sound.init(); showAccountModal({ mode: 'login' }); break;
      case 'account-tab': {
        const tab = el.getAttribute('data-tab') === 'register' ? 'register' : 'login';
        const curNick = $('#accountNick');
        Sound.init(); Sound.play('select');
        showAccountModal({ mode: tab, nickname: curNick ? curNick.value : '' });
        break;
      }
      case 'account-logout': closeModal(false); logoutAccount(); break;
      case 'open-club': closeModal(false); openClub(); break;
      case 'club-login': Sound.init(); showAccountModal({ mode: 'login' }); break;
      case 'refresh-club': refreshClubData(); break;
      case 'friend-accept':
        postClub('/api/friends/respond', { nickname: el.dataset.nickname, accept: true });
        break;
      case 'friend-decline':
        postClub('/api/friends/respond', { nickname: el.dataset.nickname, accept: false });
        break;
      case 'friend-remove': {
        const nick = el.dataset.nickname || '';
        showConfirm({
          eyebrow: 'Amigos', title: 'Remover ' + nick + ' dos amigos?',
          text: 'Os desafios pendentes entre vocês serão cancelados.',
          confirmLabel: 'Remover', cancelLabel: 'Cancelar', danger: true,
          onConfirm: function () { postClub('/api/friends/remove', { nickname: nick }); }
        });
        break;
      }
      case 'challenge-friend': Sound.init(); sendChallengeTo(el.dataset.nickname || ''); break;
      case 'challenge-cancel':
        if (app.club.sentChallenge) {
          wsSend({ type: 'challenge-cancel', id: app.club.sentChallenge.id });
          app.club.sentChallenge = null;
          if (app.screen === 'club') renderClub();
        }
        break;
      case 'challenge-accept': respondChallenge(el.dataset.id || '', true); break;
      case 'challenge-decline': respondChallenge(el.dataset.id || '', false); break;
      case 'queue-cancel': leaveQueue(false); break;
      case 'tournament-create': createTournament(); break;
      case 'tournament-join': joinTournament(el.dataset.id || ''); break;
      case 'tournament-leave': leaveTournament(el.dataset.id || ''); break;
      default: break;
    }
  }

  // ------------------------------------------------------------------ eventos
  function bindGameEvents() {
    const modalRoot = $('#modalRoot');
    if (modalRoot) modalRoot.addEventListener('click', function (e) {
      const closeBtn = e.target.closest('[data-modal-close]');
      if (closeBtn) { closeModal(true); return; }
      const actEl = e.target.closest('[data-action]');
      if (actEl) {
        const action = actEl.getAttribute('data-action');
        if (action === 'confirm-yes') {
          const cb = app.confirmCallback;
          app.confirmCallback = null;
          closeModal(false);
          if (cb) cb();
        } else {
          handleAction(action, actEl);
        }
        return;
      }
      if (e.target === modalRoot && app.modal && app.modal.dismissible !== false) closeModal(true);
    });
    if (modalRoot) modalRoot.addEventListener('submit', function (e) {
      const form = e.target.closest('#accountForm');
      if (!form) return;
      e.preventDefault();
      submitAccountForm(form);
    });
    if (modalRoot) modalRoot.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      const tabBtn = e.target.closest && e.target.closest('[data-action="account-tab"]');
      if (tabBtn) { e.preventDefault(); tabBtn.click(); }
    });

    const actionsPanel = $('#actionsPanel');
    if (actionsPanel) actionsPanel.addEventListener('click', function (e) {
      const actEl = e.target.closest('[data-action]');
      if (actEl) handleAction(actEl.getAttribute('data-action'), actEl);
    });
    const statusPanel = $('#statusPanel');
    if (statusPanel) statusPanel.addEventListener('click', function (e) {
      const actEl = e.target.closest('[data-action]');
      if (actEl) handleAction(actEl.getAttribute('data-action'), actEl);
    });
    const board = $('#gameBoard');
    if (board) board.addEventListener('click', function (e) {
      const sq = e.target.closest('.sq');
      if (sq) onSquareClick(Number(sq.getAttribute('data-idx')));
    });

    const on = function (sel, evt, fn) { const el = $(sel); if (el) el.addEventListener(evt, fn); };
    on('#btnBackHome', 'click', requestExitGame);
    on('#btnRulesGame', 'click', showRulesModal);
    on('#btnDownloadPgnTop', 'click', downloadPdn);

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (app.modal) { if (app.modal.dismissible !== false) closeModal(true); return; }
      if (app.screen === 'game' && app.view.selectedFrom != null) {
        app.view.selectedFrom = null; app.view.prefix = [];
        clearHint(); renderBoardHighlights(); renderStatus();
      }
    });
  }

  function parseInviteCode() {
    let code = null;
    try { code = new URLSearchParams(location.search).get('sala'); } catch (e) { code = null; }
    if (!code) return null;
    code = String(code).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
    return code.length === 5 ? code : '!';
  }

  function handleAutoJoin() {
    const code = parseInviteCode();
    if (code) {
      try { history.replaceState(null, '', location.pathname); } catch (e) {}
      if (code === '!') { toast('Link de convite inválido.', 'error'); return true; }
      const inp = $('#joinCodeInput'); if (inp) inp.value = code;
      const tryJoin = function () { joinOnlineRoom(code); };
      // aguarda a verificação do servidor para não acusar indisponibilidade antes da hora
      setTimeout(tryJoin, 350);
      return true;
    }
    const sess = loadOnlineSession();
    if (sess && location.protocol !== 'file:') {
      try { history.replaceState(null, '', location.pathname); } catch (e) {}
      const inp = $('#joinCodeInput'); if (inp) inp.value = sess.code;
      setTimeout(function () { joinOnlineRoom(sess.code); }, 350);
      return true;
    }
    return false;
  }

  function init() {
    Sound.setEnabled(settings.sound);
    updateSoundUI();
    updateHomeSettingsUI();
    renderAccountUI();
    buildHeroBoard();
    bindHomeEvents();
    bindGameEvents();
    checkServerAvailability();
    restoreAccountSession();
    updateQueueUI();
    handleAutoJoin();

    // relógios e avisos dependentes de tempo
    setInterval(function () {
      if (app.queue.queued) {
        const secs = Math.max(0, Math.floor((Date.now() - app.queue.since) / 1000));
        const label = String(Math.floor(secs / 60)).padStart(2, '0') + ':' + String(secs % 60).padStart(2, '0');
        $$('[data-queue-elapsed]').forEach(function (el) { setText(el, label); });
      }
      if (app.screen !== 'game' || !app.game) return;
      updateClocksTick();
      if (app.mode === 'online' && app.game.status === 'playing' && app.online.roomCode) {
        const disc = opponentDisconnectedInfo();
        document.querySelectorAll('[data-disc-count]').forEach(function (el) {
          setText(el, disc.disconnected ? ' há ' + disc.seconds + 's' : '');
        });
        document.querySelectorAll('[data-action="claim-disconnect"]').forEach(function (btn) {
          btn.disabled = !disc.canClaim;
        });
      }
    }, 250);

    window.addEventListener('online', function () {
      checkServerAvailability();
      if (app.online.needsRejoin) scheduleReconnect();
    });
    window.addEventListener('offline', function () {
      if (app.mode === 'online') toast('Você está sem internet.', 'error', 3000);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
