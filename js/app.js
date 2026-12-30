/* ==========================================================================
   Damas Brasil — aplicação (interface, jogo local/CPU e cliente online)
   ========================================================================== */
(function () {
  'use strict';

  const E = window.DamasEngine;
  const AI = window.DamasAI;
  const Analysis = window.DamasAnalysis;
  const Sound = window.DamasSound;
  const Tactics = window.DamasTactics;
  const Lessons = window.DamasLessons;
  const Progress = window.DamasProgress;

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

  // ------------------------------------------------------------------ site (HTTP/HTTPS)
  function apiPath(path) { return path; }
  // URL do próprio site (usada para montar links de convite e o WebSocket).
  function appServerUrl() {
    if (location.protocol === 'file:') return null;
    try { return new URL(location.origin + location.pathname); } catch (e) { return null; }
  }

  const CROWN_SVG = '<svg class="crown" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18h18l-1.4-9-4.4 3.7L12 5l-3.2 7.7L4.4 9z" fill="#f0b94f" stroke="#7a4e0d" stroke-width="1.1" stroke-linejoin="round"/><rect x="3.2" y="18.6" width="17.6" height="2.4" rx="1.1" fill="#f6d88a" stroke="#7a4e0d" stroke-width="1"/></svg>';
  const LEVEL_NAMES = { easy: 'Fácil', medium: 'Médio', hard: 'Difícil', master: 'Mestre', coach: 'Treinador' };
  const CPU_TIME_LIMITS = { medium: 650, hard: 1500, coach: 850, master: 2200 };
  const CPU_MIN_DELAY = { easy: 480, medium: 420, hard: 260, coach: 420, master: 220 };
  const TIME_LABELS = { 0: 'Sem limite', 60: '1 min', 180: '3 min', 300: '5 min', 600: '10 min', 900: '15 min', 1800: '30 min' };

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

  const BOARD_THEMES = ['classico', 'madeira', 'oceano', 'contraste'];
  const BOARD_THEME_LABELS = { classico: 'Clássico', madeira: 'Madeira', oceano: 'Oceano', contraste: 'Contraste' };
  const settings = {
    time: Number(store.get('damas.time', 600)),
    level: store.get('damas.level', 'medium'),
    color: Number(store.get('damas.color', 1)),
    sound: store.get('damas.sound', '1') !== '0',
    boardTheme: store.get('damas.boardTheme', 'classico'),
    showCoords: store.get('damas.coords', '1') !== '0'
  };
  if ([60, 180, 300, 600, 900, 1800, 0].indexOf(settings.time) < 0) settings.time = 600;
  if (!LEVEL_NAMES[settings.level]) settings.level = 'medium';
  if (settings.color !== 1 && settings.color !== -1) settings.color = 1;
  if (BOARD_THEMES.indexOf(settings.boardTheme) < 0) settings.boardTheme = 'classico';

  function loadTacticsStats() {
    try {
      return Tactics.normalizeStats(JSON.parse(store.get('damas.tactics', 'null')));
    } catch (e) { return Tactics.emptyStats(); }
  }
  function saveTacticsStats(stats) {
    store.set('damas.tactics', JSON.stringify(stats));
  }

  function todayKey() { return Progress.dateKey(new Date()); }
  function loadProgress() {
    try { return Progress.normalizeProgress(JSON.parse(store.get('damas.progress', 'null'))); }
    catch (e) { return Progress.emptyProgress(); }
  }
  function saveProgress(p) { store.set('damas.progress', JSON.stringify(p)); }
  function loadLessonProgress() {
    try {
      const raw = JSON.parse(store.get('damas.lessons', 'null'));
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
    } catch (e) { /* valor inválido */ }
    return {};
  }
  function saveLessonProgress() { store.set('damas.lessons', JSON.stringify(app.lessons.completed)); }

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
      reconnectTimer: null, lastDiscShown: null,
      spectating: false, spectators: 0, chat: [], lobby: [], lobbyRequested: false
    },
    progress: loadProgress(),
    pwa: { installPrompt: null, swReady: false, offline: false },
    lessons: {
      lessonId: null, lesson: null, stepIndex: 0, st: null,
      completed: loadLessonProgress(), lastLessonId: store.get('damas.lastLesson', '')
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
    tactics: {
      tab: 'daily', dateKey: Tactics.localDateKey(new Date()), daily: null,
      localStats: loadTacticsStats(),
      rush: {
        active: false, finished: false, score: 0, solved: 0, lives: Tactics.RUSH_LIVES, streak: 0,
        deadline: 0, current: null, queue: [], queueIdx: 0, state: null, lastGain: 0, lastResult: null
      },
      ranking: null, rankingLoading: false, rankingNeedsRefresh: false, rankingError: null
    },
    profileView: { nick: null, loading: false, data: null, error: null },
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
    updateAppearanceUI();
  }

  // ------------------------------------------------------------------ aparência do tabuleiro
  function applyAppearance() {
    document.body.setAttribute('data-board', settings.boardTheme);
    document.body.classList.toggle('hide-coords', !settings.showCoords);
    updateAppearanceUI();
  }

  function updateAppearanceUI() {
    syncSegmented($('#themePills'), 'theme', settings.boardTheme);
    $$('[data-coords-toggle]').forEach(function (cb) { cb.checked = !!settings.showCoords; });
    $$('[data-action="appearance-theme"]').forEach(function (btn) {
      const active = btn.getAttribute('data-theme') === settings.boardTheme;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function setBoardTheme(theme) {
    if (BOARD_THEMES.indexOf(theme) < 0) return;
    settings.boardTheme = theme;
    store.set('damas.boardTheme', theme);
    applyAppearance();
  }

  function setShowCoords(show) {
    settings.showCoords = !!show;
    store.set('damas.coords', settings.showCoords ? '1' : '0');
    applyAppearance();
  }

  function appearanceThemeButtonsHtml() {
    return BOARD_THEMES.map(function (theme) {
      const active = settings.boardTheme === theme;
      return '<button type="button" role="radio" data-action="appearance-theme" data-theme="' + theme + '" aria-checked="' + (active ? 'true' : 'false') + '" aria-pressed="' + (active ? 'true' : 'false') + '" class="' + (active ? 'active' : '') + '">' +
        '<span class="theme-swatch theme-swatch-' + theme + '" aria-hidden="true"></span>' + escapeHTML(BOARD_THEME_LABELS[theme]) + '</button>';
    }).join('');
  }

  function appearanceModalHtml() {
    return '<div class="modal-head"><div><span class="eyebrow">Aparência do tabuleiro</span><h2>Deixe o tabuleiro do seu jeito</h2></div>' +
        '<button class="icon-close" type="button" data-modal-close aria-label="Fechar aparência">×</button></div>' +
      '<p class="modal-lead">Escolha um tema e defina se as letras e números das casas aparecem. As mudanças valem na hora e ficam salvas neste aparelho.</p>' +
      '<div class="appearance-modal-block"><span class="config-label">Tema</span>' +
        '<div class="theme-pills" role="radiogroup" aria-label="Tema do tabuleiro">' + appearanceThemeButtonsHtml() + '</div></div>' +
      '<div class="appearance-modal-block"><span class="config-label">Coordenadas</span>' +
        '<label class="coords-toggle"><input type="checkbox" data-coords-toggle' + (settings.showCoords ? ' checked' : '') + '>' +
        '<span class="toggle-track" aria-hidden="true"><span></span></span><span>Mostrar letras e números nas casas</span></label></div>' +
      '<div class="modal-actions"><button class="btn primary" type="button" data-modal-close data-autofocus>Pronto</button></div>';
  }

  function openAppearanceModal() {
    Sound.init();
    openModal(appearanceModalHtml(), { label: 'Aparência do tabuleiro', cardClass: 'narrow' });
  }

  function updateSoundUI() {
    const btn = $('#soundToggle');
    if (!btn) return;
    btn.setAttribute('aria-pressed', settings.sound ? 'true' : 'false');
    btn.title = settings.sound ? 'Desativar sons' : 'Ativar sons';
  }

  // ------------------------------------------------------------------ desempenho local, missões e conquistas
  function formatHistoryWhen(ts) {
    try {
      const d = new Date(ts);
      return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    } catch (e) { return '—'; }
  }

  function renderProgressHome() {
    const missionEl = $('#missionList');
    const statsEl = $('#progressStats');
    const achEl = $('#achievementsList');
    const histEl = $('#historyList');
    if (!missionEl && !statsEl && !achEl && !histEl) return;
    const progress = app.progress || Progress.emptyProgress();
    const day = todayKey();
    const st = progress.stats;

    if (missionEl) {
      const m = Progress.missions(progress, day);
      const streakBadge = $('#progressStreakBadge');
      if (streakBadge) setText(streakBadge, st.streak > 0 ? '🔥 ' + st.streak + ' dia' + (st.streak === 1 ? '' : 's') + ' seguido' + (st.streak === 1 ? '' : 's') : 'Comece hoje');
      let html = '<div class="mission-progress"><span>Missões concluídas hoje</span><strong>' + m.done + '/' + m.total + '</strong></div>' +
        '<div class="progress-bar"><span style="width:' + Math.round((m.done / m.total) * 100) + '%"></span></div>';
      m.items.forEach(function (it) {
        const pct = Math.min(100, Math.round((it.count / it.goal) * 100));
        html += '<div class="mission-item' + (it.done ? ' done' : '') + '">' +
          '<span class="mission-check" aria-hidden="true">' + (it.done ? '✓' : '○') + '</span>' +
          '<div class="mission-copy"><strong>' + escapeHTML(it.title) + '</strong><small>' + escapeHTML(it.desc) + '</small>' +
          '<div class="progress-bar small"><span style="width:' + pct + '%"></span></div></div>' +
          '<span class="mission-count">' + Math.min(it.count, it.goal) + '/' + it.goal + '</span></div>';
      });
      missionEl.innerHTML = html;
    }

    if (statsEl) {
      const decisive = st.wins + st.losses + st.draws;
      const winRate = decisive ? Math.round((st.wins * 100) / decisive) : 0;
      const cards = [
        ['Partidas', st.games], ['Vitórias', st.wins], ['Derrotas', st.losses],
        ['Empates', st.draws], ['Aproveitamento', winRate + '%'], ['Sequência atual', st.streak + ' dia' + (st.streak === 1 ? '' : 's')],
        ['Melhor sequência', st.bestStreak + ' dia' + (st.bestStreak === 1 ? '' : 's')], ['Tática resolvida', st.tacticsSolved],
        ['Online', st.onlineGames], ['Contra a CPU', st.cpuGames]
      ];
      statsEl.innerHTML = cards.map(function (c) {
        return '<div class="stat-card"><span>' + escapeHTML(c[0]) + '</span><strong>' + escapeHTML(String(c[1])) + '</strong></div>';
      }).join('');
    }

    if (achEl) {
      const list = Progress.achievements(progress);
      const unlocked = list.filter(function (a) { return a.unlocked; }).length;
      achEl.innerHTML = '<div class="achievements-head"><h4>Conquistas locais</h4><span class="muted">' + unlocked + '/' + list.length + '</span></div>' +
        '<div class="achievements-grid">' + list.map(function (a) {
          return '<span class="achievement-chip' + (a.unlocked ? ' unlocked' : '') + '" title="' + escapeHTML(a.desc) + '">' +
            (a.unlocked ? '★ ' : '☆ ') + escapeHTML(a.title) + '</span>';
        }).join('') + '</div>';
    }

    if (histEl) {
      const items = progress.history.slice(0, 8);
      if (!items.length) {
        histEl.innerHTML = '<p class="lobby-empty">Nenhuma partida concluída ainda. Jogue contra a CPU, local ou online para começar seu histórico.</p>';
      } else {
        histEl.innerHTML = '<ul class="history-items">' + items.map(function (h) {
          const label = Progress.MODE_NAMES[h.mode] + (h.level ? ' · ' + (Progress.LEVEL_NAMES[h.level] || h.level) : '') + (h.opponent ? ' · ' + h.opponent : '');
          let resLabel, resClass;
          if (h.mode === 'local') { resLabel = 'Concluída'; resClass = 'draw'; }
          else { resLabel = Progress.RESULT_NAMES[h.result] || h.result; resClass = h.result; }
          return '<li class="history-item"><span class="history-mode mode-' + h.mode + '">' + escapeHTML(Progress.MODE_NAMES[h.mode]) + '</span>' +
            '<div class="history-copy"><strong>' + escapeHTML(label) + '</strong><small>' + formatHistoryWhen(h.at) + ' · ' + h.moves + ' lance' + (h.moves === 1 ? '' : 's') + (h.rated ? ' · valendo ELO' : '') + '</small></div>' +
            '<span class="history-result result-' + resClass + '">' + escapeHTML(resLabel) + '</span></li>';
        }).join('') + '</ul>';
      }
    }
  }

  // ------------------------------------------------------------------ PWA: instalação e modo offline
  function registerPWA() {
    const btn = $('#installBtn');
    const showInstall = function (show) { if (btn) btn.hidden = !show; };
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      app.pwa.installPrompt = e;
      showInstall(true);
    });
    window.addEventListener('appinstalled', function () {
      app.pwa.installPrompt = null;
      showInstall(false);
      toast('Damas Brasil instalado! Você já pode abrir pelo ícone e jogar offline.', 'success', 4200);
    });
    const swOk = 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1');
    if (swOk) {
      navigator.serviceWorker.register('sw.js').then(function (reg) {
        app.pwa.swReady = true;
        if (reg.waiting && reg.waiting.postMessage) { try { reg.waiting.postMessage({ type: 'SKIP_WAITING' }); } catch (e) {} }
        reg.addEventListener('updatefound', function () {
          const sw = reg.installing;
          if (!sw) return;
          sw.addEventListener('statechange', function () {
            if (sw.state === 'installed' && navigator.serviceWorker.controller) {
              toast('Nova versão do site disponível. Recarregue para atualizar.', 'info', 5000);
            }
          });
        });
      }).catch(function () { /* PWA opcional: o jogo continua funcionando */ });
    }
    app.pwa.offline = !navigator.onLine;
  }

  async function installPWA() {
    const prompt = app.pwa.installPrompt;
    if (!prompt) return;
    const btn = $('#installBtn');
    try { prompt.prompt(); await prompt.userChoice; } catch (e) { /* usuário cancelou */ }
    app.pwa.installPrompt = null;
    if (btn) btn.hidden = true;
  }

  // ------------------------------------------------------------------ Academia de Lições (Aprender)
  function lessonCompletedCount(lessonId) {
    const lesson = Lessons.getLesson(lessonId);
    if (!lesson) return 0;
    const done = app.lessons.completed[lessonId] || {};
    let n = 0;
    for (let i = 0; i < lesson.steps.length; i++) if (done[i]) n += 1;
    return n;
  }

  function lessonIsComplete(lessonId) {
    const lesson = Lessons.getLesson(lessonId);
    return !!lesson && lessonCompletedCount(lessonId) >= lesson.steps.length;
  }

  function openLearn(lessonId) {
    if (app.screen === 'game') { requestExitGame(); return; }
    Sound.init();
    showScreen('learn');
    if (window.scrollTo) window.scrollTo(0, 0);
    const firstIncomplete = Lessons.LESSONS.find(function (l) { return !lessonIsComplete(l.id); });
    const target = lessonId || app.lessons.lastLesson || (firstIncomplete ? firstIncomplete.id : Lessons.LESSONS[0].id);
    startLesson(Lessons.getLesson(target) ? target : Lessons.LESSONS[0].id);
  }

  function startLesson(lessonId) {
    const lesson = Lessons.getLesson(lessonId);
    if (!lesson) return;
    const done = app.lessons.completed[lesson.id] || {};
    let stepIndex = 0;
    for (let i = 0; i < lesson.steps.length; i++) { if (!done[i]) { stepIndex = i; break; } if (i === lesson.steps.length - 1) stepIndex = 0; }
    app.lessons.lessonId = lesson.id;
    app.lessons.lesson = lesson;
    app.lessons.stepIndex = stepIndex;
    app.lessons.lastLessonId = lesson.id;
    store.set('damas.lastLesson', lesson.id);
    loadLessonStep();
    renderLearn();
  }

  function loadLessonStep() {
    const lesson = app.lessons.lesson;
    if (!lesson) { app.lessons.st = null; return; }
    const step = lesson.steps[app.lessons.stepIndex];
    const board = Lessons.parseBoard(step.board);
    const legal = board ? E.generateMoves(board, step.turn) : [];
    const movesByFrom = new Map();
    legal.forEach(function (m) {
      if (!movesByFrom.has(m.from)) movesByFrom.set(m.from, []);
      movesByFrom.get(m.from).push(m);
    });
    const solutionPaths = (step.solutions || []).map(function (key) { return Lessons.solutionKeyToPath(key, E.parseSquare); });
    app.lessons.st = {
      board: board, legal: legal, movesByFrom: movesByFrom, turn: step.turn === -1 ? -1 : 1,
      solutionPaths: solutionPaths, selected: null, prefix: [], status: 'idle', feedback: '',
      hintShown: false, revealed: false, solvedPath: null, wrongAttempts: 0
    };
  }

  function lessonStepSolved(st) {
    if (!st) return false;
    if (st.status === 'solved') return true;
    const done = app.lessons.completed[app.lessons.lessonId] || {};
    if (done[app.lessons.stepIndex]) { st.status = 'solved'; st.solvedPath = st.solutionPaths[0] || []; return true; }
    return false;
  }

  function markLessonStepDone() {
    const id = app.lessons.lessonId;
    if (!id) return;
    if (!app.lessons.completed[id]) app.lessons.completed[id] = {};
    app.lessons.completed[id][app.lessons.stepIndex] = true;
    saveLessonProgress();
  }

  function handleLessonClick(idx) {
    const st = app.lessons.st;
    if (!st || !st.board || st.status === 'solved' || st.revealed) return 'ignored';
    const piece = st.board[idx];
    const own = piece !== 0 && E.sign(piece) === st.turn;
    if (st.selected != null) {
      const prefix = st.prefix;
      const candidates = (st.movesByFrom.get(st.selected) || []).filter(function (m) { return prefixMatchesPath(m.path, prefix); });
      const nextCands = candidates.filter(function (m) { return m.path.length > prefix.length && m.path[prefix.length] === idx; });
      if (nextCands.length) {
        st.prefix = prefix.concat(idx);
        st.feedback = '';
        const terminal = nextCands.find(function (m) { return m.path.length === st.prefix.length; });
        if (terminal) {
          const paths = st.solutionPaths || [];
          const ok = paths.some(function (p) { return pathsEqual(terminal.path, p); });
          st.selected = null; st.prefix = [];
          if (ok) {
            st.status = 'solved'; st.solvedPath = terminal.path.slice(); st.feedback = '';
            markLessonStepDone();
            return 'solved';
          }
          st.wrongAttempts = (st.wrongAttempts || 0) + 1;
          st.feedback = 'Esse lance é legal, mas não é a solução desta lição. Tente de novo!';
          return 'wrong';
        }
        return 'progress';
      }
      if (idx === st.selected && prefix.length === 1) { st.selected = null; st.prefix = []; return 'deselect'; }
      if (own && prefix.length === 1 && (st.movesByFrom.get(idx) || []).length) {
        st.selected = idx; st.prefix = [idx]; st.feedback = ''; return 'select';
      }
      if (idx === st.selected) return 'ignored';
      return 'invalid';
    }
    if (own) {
      const moves = st.movesByFrom.get(idx) || [];
      if (moves.length) { st.selected = idx; st.prefix = [idx]; st.feedback = ''; return 'select'; }
      return 'no-moves';
    }
    return 'ignored';
  }

  function lessonBoardHtml(st) {
    if (!st || !st.board) return '';
    const persp = st.turn === -1 ? -1 : 1;
    const solvedView = st.status === 'solved' || st.revealed;
    const candidatesMap = new Map();
    if (!solvedView && st.selected != null) {
      (st.movesByFrom.get(st.selected) || []).forEach(function (m) {
        if (!prefixMatchesPath(m.path, st.prefix) || m.path.length <= st.prefix.length) return;
        const t = m.path[st.prefix.length];
        const prev = candidatesMap.get(t);
        if (prev === undefined || (m.isCapture && !prev)) candidatesMap.set(t, !!m.isCapture);
      });
    }
    const pathPos = new Map();
    const solvedPath = st.solvedPath || (st.solutionPaths && st.solutionPaths[0]) || [];
    if (solvedView) solvedPath.forEach(function (sq, i) { pathPos.set(sq, i); });
    const cells = [];
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const r = persp === 1 ? 7 - row : row;
        const f = persp === 1 ? col : 7 - col;
        const idx = r * 8 + f;
        const dark = ((r + f) & 1) === 0;
        let cls = 'sq' + (dark ? ' dark' : '');
        if (solvedView) {
          if (pathPos.has(idx)) cls += pathPos.get(idx) === 0 ? ' selected-from' : ' path-step';
        } else {
          if (st.selected === idx) cls += ' selected-from';
          if (st.prefix.indexOf(idx) > 0) cls += ' path-step';
          if (candidatesMap.has(idx)) {
            cls += ' target playable';
            if (candidatesMap.get(idx)) cls += ' capture-target';
          } else if (st.selected == null && st.movesByFrom.has(idx)) {
            cls += ' playable';
          }
        }
        let inner = '';
        if (row === 7) inner += '<span class="coord coord-file">' + E.FILES[f] + '</span>';
        if (col === 0) inner += '<span class="coord coord-rank">' + String(r + 1) + '</span>';
        const piece = st.board[idx];
        if (piece !== 0) {
          let pcls = pieceClassList(piece, ['puzzle-piece']);
          if (!solvedView && st.selected === idx) pcls += ' selected';
          inner += '<div class="' + pcls + '"><div class="piece-disc">' + CROWN_SVG + '</div></div>';
        }
        cells.push('<button type="button" class="' + cls + '" data-idx="' + idx + '" role="gridcell" aria-label="' + E.squareName(idx) + '">' + inner + '</button>');
      }
    }
    return '<div class="board puzzle-board learn-board" id="learnBoard" role="grid" aria-label="Tabuleiro da lição">' + cells.join('') + '</div>';
  }

  function renderLearn() {
    const content = $('#learnContent'), chip = $('#learnProgressChip');
    if (!content) return;
    const totalDone = Lessons.LESSONS.reduce(function (sum, l) { return sum + lessonCompletedCount(l.id); }, 0);
    if (chip) {
      chip.innerHTML = '<span class="tactics-stat"><strong>' + totalDone + '/' + Lessons.totalSteps() + '</strong><small>passos concluídos</small></span>' +
        '<span class="tactics-stat"><strong>' + Lessons.LESSONS.filter(function (l) { return lessonIsComplete(l.id); }).length + '/' + Lessons.LESSONS.length + '</strong><small>lições completas</small></span>';
    }
    const lesson = app.lessons.lesson;
    let side = '<aside class="learn-side" aria-label="Lições"><h3>Lições</h3><div class="learn-lesson-list">';
    Lessons.LESSONS.forEach(function (l) {
      const n = lessonCompletedCount(l.id), total = l.steps.length, done = n >= total;
      const active = lesson && lesson.id === l.id;
      side += '<button type="button" class="learn-lesson-btn' + (active ? ' active' : '') + (done ? ' done' : '') + '" data-action="learn-start" data-lesson="' + l.id + '">' +
        '<span class="learn-lesson-icon" aria-hidden="true">' + l.icon + '</span>' +
        '<span class="learn-lesson-meta"><strong>' + escapeHTML(l.title) + '</strong><small>' + escapeHTML(l.level) + ' · ' + n + '/' + total + ' passos' + (done ? ' ✓' : '') + '</small></span></button>';
    });
    side += '</div><p class="learn-side-note">Seu avanço nas lições fica salvo neste navegador, mesmo sem conta.</p></aside>';

    let main = '<div class="learn-main">';
    if (!lesson) {
      main += '<div class="panel learn-empty"><h2>Escolha uma lição para começar</h2><p>As lições ensinam as regras na prática, com tabuleiro interativo e correção imediata.</p></div>';
    } else {
      const step = lesson.steps[app.lessons.stepIndex];
      const st = app.lessons.st;
      if (st) lessonStepSolved(st);
      const idx = app.lessons.stepIndex;
      const total = lesson.steps.length;
      const solved = st && st.status === 'solved';
      const done = app.lessons.completed[lesson.id] || {};
      let dots = '';
      for (let i = 0; i < total; i++) {
        let cls = 'learn-step-dot' + (i === idx ? ' active' : '') + (done[i] ? ' done' : '');
        dots += '<button type="button" class="' + cls + '" data-action="learn-step" data-step="' + i + '" title="Passo ' + (i + 1) + '" aria-label="Ir para o passo ' + (i + 1) + '">' + (done[i] ? '✓' : (i + 1)) + '</button>';
      }
      let body = '';
      if (solved) {
        body = '<div class="learn-feedback success"><strong>' + (st.revealed ? 'Solução mostrada.' : 'Muito bem!') + '</strong> ' + escapeHTML(step.success || '') + '</div>' +
          '<p class="learn-explain">' + escapeHTML(step.explain || '') + '</p>';
      } else if (st && st.feedback) {
        body = '<div class="learn-feedback error">' + escapeHTML(st.feedback) + '</div>';
      } else if (st && st.hintShown) {
        body = '<div class="learn-feedback hint"><strong>Dica:</strong> ' + escapeHTML(step.hint || '') + '</div>';
      } else {
        body = '<p class="learn-step-text">' + escapeHTML(step.text || 'Encontre o melhor lance para as ' + (step.turn === -1 ? 'pretas' : 'brancas') + '.') + '</p>';
      }
      const isLast = idx >= total - 1;
      const completedLesson = lessonIsComplete(lesson.id);
      const nextLesson = Lessons.LESSONS[Lessons.LESSONS.findIndex(function (l) { return l.id === lesson.id; }) + 1];
      let actions = '<button type="button" class="btn ghost sm" data-action="learn-hint"' + (solved ? ' disabled' : '') + '>Dica</button>' +
        '<button type="button" class="btn ghost sm" data-action="learn-reveal"' + (solved ? ' disabled' : '') + '>Ver solução</button>' +
        '<button type="button" class="btn ghost sm" data-action="learn-reset">Reiniciar passo</button>';
      if (solved) {
        if (!isLast) actions += '<button type="button" class="btn primary sm" data-action="learn-next">Próximo passo →</button>';
        else if (nextLesson) actions += '<button type="button" class="btn primary sm" data-action="learn-start" data-lesson="' + nextLesson.id + '">Próxima lição →</button>';
        else actions += '<button type="button" class="btn primary sm" data-action="learn-start" data-lesson="' + Lessons.LESSONS[0].id + '">Revisar lições</button>';
      }
      if (completedLesson && !solved) actions += '<span class="learn-done-tag">✓ Lição já concluída — revise à vontade</span>';
      main += '<article class="panel learn-card">' +
        '<div class="learn-card-head"><div><span class="eyebrow">' + escapeHTML(lesson.icon + ' ' + lesson.level) + '</span><h2>' + escapeHTML(lesson.title) + '</h2><p class="learn-subtitle">' + escapeHTML(lesson.subtitle) + '</p></div>' +
        '<div class="learn-steps" aria-label="Passos da lição">' + dots + '</div></div>' +
        '<p class="learn-intro">' + escapeHTML(lesson.intro) + '</p>' +
        '<div class="learn-step-label">Passo ' + (idx + 1) + ' de ' + total + '</div>' +
        '<div class="learn-board-wrap">' + lessonBoardHtml(st) + '</div>' +
        body +
        '<div class="learn-actions">' + actions + '</div>' +
        '</article>';
    }
    main += '</div>';
    content.innerHTML = '<div class="learn-layout">' + side + main + '</div>';
  }

  function onLearnSquareClick(idx) {
    if (app.screen !== 'learn' || !app.lessons.st) return;
    const res = handleLessonClick(idx);
    if (res === 'select' || res === 'deselect') Sound.play('select');
    else if (res === 'progress') Sound.play('move');
    else if (res === 'invalid' || res === 'no-moves') Sound.play('illegal');
    else if (res === 'wrong') Sound.play('illegal');
    else if (res === 'solved') { Sound.play('win'); toast('Lição concluída neste passo!', 'success', 2400); }
    renderLearn();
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
    on('#navTactics', 'click', function () {
      if (app.screen === 'game') requestExitGame();
      else openTactics();
    });
    on('#btnOpenTactics', 'click', function () { openTactics(); });
    on('#navLearn', 'click', function () { openLearn(); });
    on('#heroLearn', 'click', function () { openLearn(); });
    on('#installBtn', 'click', function () { installPWA(); });
    on('#btnResetProgress', 'click', function () {
      showConfirm({
        eyebrow: 'Progresso local', title: 'Zerar desempenho, missões e conquistas?',
        text: 'Partidas, ofensiva, missões e conquistas locais serão apagados. As lições e as contas online não são afetadas.',
        confirmLabel: 'Zerar progresso', cancelLabel: 'Cancelar', danger: true,
        onConfirm: function () {
          app.progress = Progress.emptyProgress();
          saveProgress(app.progress);
          renderProgressHome();
          toast('Progresso local zerado.', 'info');
        }
      });
    });
    const homeScreen = $('#homeScreen');
    if (homeScreen) homeScreen.addEventListener('click', function (e) {
      const clubLink = e.target.closest('[data-open-club]');
      if (clubLink) { openClub(clubLink.getAttribute('data-open-club') || 'ranking'); }
    });
    on('#btnMatchmaking', 'click', startMatchmaking);
    on('#btnRefreshLobby', 'click', function () { requestLobby(true); });
    const lobbyList = $('#lobbyList');
    if (lobbyList) lobbyList.addEventListener('click', function (e) {
      const btn = e.target.closest('button[data-lobby-action]');
      if (!btn) return;
      const action = btn.getAttribute('data-lobby-action');
      const code = btn.getAttribute('data-code') || '';
      if (action === 'join') joinOnlineRoom(code);
      else if (action === 'spectate') spectateRoom(code);
    });
    const learnContent = $('#learnContent');
    if (learnContent) learnContent.addEventListener('click', function (e) {
      const actEl = e.target.closest('[data-action]');
      if (actEl) { handleAction(actEl.getAttribute('data-action'), actEl); return; }
      const sq = e.target.closest('.puzzle-board .sq[data-idx]');
      if (sq) onLearnSquareClick(Number(sq.getAttribute('data-idx')));
    });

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

    const tacticsChip = $('#tacticsStatsChip');
    if (tacticsChip) tacticsChip.addEventListener('click', function (e) {
      const actEl = e.target.closest('[data-action]');
      if (actEl) handleAction(actEl.getAttribute('data-action'), actEl);
    });
    const tacticsTabs = $('#tacticsTabs');
    if (tacticsTabs) tacticsTabs.addEventListener('click', function (e) {
      const tabBtn = e.target.closest('[data-tactics-tab]');
      if (!tabBtn) return;
      setTacticsTab(tabBtn.getAttribute('data-tactics-tab'));
    });
    const tacticsContent = $('#tacticsContent');
    if (tacticsContent) tacticsContent.addEventListener('click', function (e) {
      const actEl = e.target.closest('[data-action]');
      if (actEl) { handleAction(actEl.getAttribute('data-action'), actEl); return; }
      const sq = e.target.closest('.puzzle-board .sq[data-idx]');
      if (sq) onTacticsSquareClick(Number(sq.getAttribute('data-idx')));
    });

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
    const themePills = $('#themePills');
    if (themePills) themePills.addEventListener('click', function (e) {
      const btn = e.target.closest('button[data-theme]');
      if (!btn) return;
      Sound.init(); Sound.play('select');
      setBoardTheme(btn.getAttribute('data-theme'));
    });
    const coordsToggle = $('#coordsToggle');
    if (coordsToggle) coordsToggle.addEventListener('change', function () {
      Sound.init(); Sound.play('select');
      setShowCoords(!!coordsToggle.checked);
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
      if (app.online.spectating) return false;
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
    if (app.mode === 'online' && app.online.spectating) return 'notify';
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
    recordFinishedProgress(next);
    startPostGameAnalysis(next);
  }

  // Registra a partida concluída no desempenho local, missões diárias e histórico.
  function recordFinishedProgress(next) {
    if (!next || !next.result) return;
    if (app.mode === 'online' && app.online.spectating) return;
    if (app.mode !== 'local' && app.mode !== 'cpu' && app.mode !== 'online') return;
    const r = next.result;
    let result = 'draw';
    let level = null;
    let opponent = '';
    if (app.mode === 'local') {
      result = r.winner === 0 ? 'draw' : 'win';
      opponent = 'Brancas x Pretas';
    } else if (app.mode === 'cpu') {
      level = app.cpu.level;
      result = r.winner === 0 ? 'draw' : (r.winner === app.cpu.humanColor ? 'win' : 'loss');
      opponent = 'CPU ' + (LEVEL_NAMES[level] || '');
    } else if (app.mode === 'online') {
      result = r.winner === 0 ? 'draw' : (r.winner === app.online.myColor ? 'win' : 'loss');
      opponent = onlineName(-app.online.myColor) || 'Adversário';
    }
    app.progress = Progress.recordGame(app.progress, {
      mode: app.mode, result: result, level: level, opponent: opponent,
      moves: next.moves ? next.moves.length : 0, rated: app.mode === 'online' && !!app.online.rated,
      at: Date.now(), dateKey: todayKey()
    });
    saveProgress(app.progress);
    renderProgressHome();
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
    if (name !== 'tactics' && app.tactics && app.tactics.rush && app.tactics.rush.active) abortRush();
    app.screen = name;
    const home = $('#homeScreen'), game = $('#gameScreen'), club = $('#clubScreen'), tactics = $('#tacticsScreen'), learn = $('#learnScreen');
    if (home) home.hidden = name !== 'home';
    if (game) game.hidden = name !== 'game';
    if (club) club.hidden = name !== 'club';
    if (tactics) tactics.hidden = name !== 'tactics';
    if (learn) learn.hidden = name !== 'learn';
    const navHome = $('#navHome'), navClub = $('#navClub'), navRules = $('#navRules'), navTactics = $('#navTactics'), navLearn = $('#navLearn');
    if (navHome) navHome.classList.toggle('active', name === 'home');
    if (navClub) navClub.classList.toggle('active', name === 'club');
    if (navTactics) navTactics.classList.toggle('active', name === 'tactics');
    if (navLearn) navLearn.classList.toggle('active', name === 'learn');
    if (navRules) navRules.classList.remove('active');
    if (name === 'home') { renderProgressHome(); requestLobby(false); }
    if (name !== 'game') updateChatVisibility();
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
      const mine = !app.online.spectating && color === app.online.myColor;
      if (mine) {
        name = nick || 'Você';
        if (nick) tag = '<span class="player-tag you">Você</span>';
      } else if (app.online.spectating) {
        name = nick || (color === 1 ? 'Brancas' : 'Pretas');
        if (app.online.connectedMap && app.online.connectedMap[colorToKey(color)] === false) tag = '<span class="player-tag">offline</span>';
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
      else if (app.mode === 'online' && app.online.spectating) {
        label = 'Assistindo · Sala ' + (app.online.roomCode || '');
      } else if (app.mode === 'online') {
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
    else if (app.online.spectating) {
      const who = onlineName(turn);
      title = 'Assistindo · vez das ' + (turn === 1 ? 'brancas' : 'pretas') + (who ? ' (' + who + ')' : '');
    } else {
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
    } else if (app.mode === 'online' && app.online.spectating) {
      text = 'Você está assistindo à partida em tempo real. Use o chat para comentar.';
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

    if (app.mode === 'online' && app.online.spectating) {
      const watching = (app.online.names.w || 'Brancas') + ' x ' + (app.online.names.b || 'Pretas');
      html += '<div class="status-callout info spectator-callout"><span class="callout-icon" aria-hidden="true">👁</span><span><strong>Espectador</strong> · ' + escapeHTML(watching) +
        (app.online.spectators > 1 ? ' · ' + app.online.spectators + ' assistindo' : '') + '</span></div>';
    } else if (app.mode === 'online') {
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
    } else if (app.mode === 'online' && app.online.spectating) {
      const on = app.online;
      if (g.status === 'playing') {
        html = '<div class="actions-grid">' +
          actionButton('leave-room', 'Sair da sala', 'ghost sm span-2') +
          actionButton('download-pgn', 'Baixar PGN', 'ghost sm span-2') +
          '</div><p class="action-note">Modo espectador · Sala <strong>' + escapeHTML(on.roomCode || '') + '</strong>. Você não pode mover peças nem propor empate.</p>';
      } else {
        html = '<div class="actions-grid">' +
          actionButton('open-analysis', escapeHTML(analysisButtonLabel()), 'ghost sm span-2') +
          actionButton('download-pgn', 'Baixar PGN', 'ghost sm') +
          actionButton('leave-room', 'Sair da sala', 'ghost sm') +
          '</div><p class="action-note">Partida encerrada. Veja a calculadora de lances ou baixe o PGN.</p>';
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
    if (app.mode === 'local' || (app.mode === 'online' && app.online.spectating)) return r.winner === 1 ? 'Brancas venceram' : 'Pretas venceram';
    return r.winner === myColorForResult() ? 'Você venceu!' : 'Não foi dessa vez';
  }

  function resultModalHtml() {
    const g = app.game, r = g.result || { winner: 0, reason: '' };
    let again = '';
    let third;
    if (app.mode === 'online' && app.online.spectating) {
      // espectador não pede revanche: só baixa PGN, analisa ou sai da sala
      again = '<button class="btn primary" type="button" data-action="open-analysis">' + escapeHTML(analysisButtonLabel()) + '</button>' +
        '<button class="btn ghost" type="button" data-action="download-pgn">Baixar PGN</button>' +
        '<button class="btn ghost" type="button" data-action="leave-room" data-autofocus>Sair da sala</button>';
      third = '';
      let eloLineSpec = '';
      if (app.online.rated && app.online.ratings) {
        const rw = app.online.ratings.w, rb = app.online.ratings.b;
        if (rw || rb) eloLineSpec = '<div class="result-elo"><span>ELO</span><strong>Brancas ' + (rw || '—') + ' · Pretas ' + (rb || '—') + '</strong></div>';
      }
      return '<div class="modal-head">' +
          '<div><span class="eyebrow">Partida encerrada · ' + E.resultString(r) + '</span><h2>' + escapeHTML(resultTitle()) + '</h2></div>' +
          '<button class="icon-close" type="button" data-modal-close aria-label="Fechar resultado">×</button>' +
        '</div>' +
        '<p class="modal-lead">' + escapeHTML(E.terminationLabel(r)) + '.</p>' + eloLineSpec +
        '<div class="modal-actions">' + again + '</div>';
    }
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
    if (third === undefined) {
      third = app.mode === 'online'
        ? '<button class="btn ghost" type="button" data-action="leave-room">Sair da sala</button>'
        : '<button class="btn ghost" type="button" data-action="go-home">Menu</button>';
    }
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
      event = 'Damas Brasil — ' + (app.online.spectating ? 'Espectador' : 'Online') + ' (sala ' + (app.online.roomCode || '') + ')';
      round = String(app.online.round || 1);
      if (app.online.spectating) {
        white = onlineName(1) || 'Brancas';
        black = onlineName(-1) || 'Pretas';
      } else {
        const me = onlineName(app.online.myColor) || 'Você';
        const opp = onlineName(-app.online.myColor) || 'Adversário';
        white = app.online.myColor === 1 ? me : opp;
        black = app.online.myColor === -1 ? me : opp;
      }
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
    return fetch(apiPath(path), opts).then(function (r) {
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
      // Carrega o clube uma vez ao abrir a página para sincronizar estatísticas e progresso da Tática.
      if (!app.club.data && !app.club.loading) refreshClubData(true);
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
      fetch(apiPath('/api/logout'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: token }) }).catch(function () {});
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
      refreshClubData(true);
    } else {
      app.club.data = null; app.club.challenges = []; app.club.sentChallenge = null;
      app.tactics.ranking = null; app.tactics.rankingNeedsRefresh = true;
      if (app.queue.queued || app.queue.joining) {
        if (app.queue.queued) wsSend({ type: 'queue-leave' });
        resetQueueState();
      }
      if (app.screen === 'club') { renderClub(); refreshClubData(); }
    }
    if (app.screen === 'tactics') {
      renderTactics();
      if (app.tactics.tab === 'ranking') loadTacticsRanking(true);
    }
    if (app.modal && app.modal.kind === 'profile' && app.profileView.nick) loadProfile(app.profileView.nick);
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
    const server = appServerUrl();
    if (!server) return null;
    return (server.protocol === 'https:' ? 'wss://' : 'ws://') + server.host + '/ws';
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
    fetch(apiPath('/health'), { cache: 'no-store' }).then(function (r) {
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
        if (app.screen === 'home' && !app.online.roomCode && !app.online.spectating) requestLobby(false);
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
    if (on.spectating) {
      resetOnlineClientState(false);
      toast('Conexão com a sala encerrada.', 'error', 3200);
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
    on.spectating = false; on.spectators = 0; on.chat = [];
    clearOnlineSession();
    setOnlineButtons(null);
    updateChatVisibility();
  }

  // ------------------------------------------------------------------ lobby público, espectadores e chat
  function requestLobby(force) {
    const on = app.online;
    if (on.serverOffline || location.protocol === 'file:') { renderLobby(); return; }
    if (wsSend({ type: 'lobby' })) { on.lobbyRequested = true; return; }
    if (on.spectating || on.roomCode) return;
    wsConnect().then(function () {
      if (wsSend({ type: 'lobby' })) on.lobbyRequested = true;
    }).catch(function () { renderLobby(); });
  }

  function renderLobby() {
    const list = $('#lobbyList');
    if (!list || app.online.roomCode) return;
    if (app.online.serverOffline) {
      list.innerHTML = '<p class="lobby-empty">Servidor offline — o lobby público fica indisponível.</p>';
      return;
    }
    const rooms = Array.isArray(app.online.lobby) ? app.online.lobby : [];
    if (!rooms.length) {
      list.innerHTML = '<p class="lobby-empty">Nenhuma sala pública aberta agora. Crie uma sala ou entre com um código.</p>';
      return;
    }
    list.innerHTML = rooms.map(function (r) {
      const names = (r.host || 'Anônimo') + (r.guest ? ' x ' + r.guest : '');
      const statusLabel = r.status === 'waiting' ? 'Aguardando adversário' : 'Em andamento';
      const spect = r.spectators ? ' · ' + r.spectators + ' assistindo' : '';
      const actions = (r.status === 'waiting'
        ? '<button class="btn primary sm" type="button" data-lobby-action="join" data-code="' + escapeHTML(r.code) + '">Entrar</button>'
        : '<button class="btn outline sm" type="button" data-lobby-action="spectate" data-code="' + escapeHTML(r.code) + '">Assistir</button>');
      return '<div class="lobby-room">' +
        '<div class="lobby-room-code">' + escapeHTML(r.code) + '</div>' +
        '<div class="lobby-room-meta"><strong>' + escapeHTML(names) + '</strong>' +
        '<small>' + statusLabel + ' · ' + escapeHTML(formatTimeControl(r.timeControl)) + (r.rated ? ' · valendo ELO' : '') + spect + '</small></div>' +
        actions + '</div>';
    }).join('');
  }

  function spectateRoom(code) {
    const on = app.online;
    if (on.pending) return;
    code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
    if (code.length !== 5) { toast('Código inválido. Use os 5 caracteres da sala.', 'error'); Sound.play('illegal'); return; }
    Sound.init();
    if (on.serverOffline) { toast('Servidor online indisponível. Rode "npm start" na pasta do projeto para assistir.', 'error', 4200); return; }
    if (on.roomCode || on.spectating) resetOnlineClientState(true);
    on.pending = 'spectate'; setOnlineButtons({ join: true });
    wsConnect().then(function (ws) {
      ws.send(JSON.stringify({ type: 'spectate', code: code, authToken: app.account.token || undefined }));
    }).catch(function () {
      if (on.pending === 'spectate') {
        on.pending = null; setOnlineButtons(null);
        on.serverOffline = true;
        markOnlineStatus('offline', 'Servidor offline — rode "npm start" para assistir');
        toast('Não foi possível conectar ao servidor online.', 'error');
      }
    });
  }

  function onLobby(msg) {
    app.online.lobby = Array.isArray(msg.rooms) ? msg.rooms : [];
    app.online.lobbyRequested = false;
    renderLobby();
  }

  function onSpectating(msg) {
    const on = app.online;
    on.pending = null; setOnlineButtons(null);
    if (app.queue.queued || app.queue.joining) resetQueueState();
    on.spectating = true; on.myColor = 0; on.token = null;
    on.roomCode = msg.code; on.timeControl = msg.timeControl || 0; on.round = msg.round || 1;
    on.names = msg.names || { w: null, b: null };
    on.rated = !!msg.rated; on.origin = msg.origin || 'link'; on.ratings = msg.ratings || { w: null, b: null };
    on.public = msg.public !== false; on.spectators = Number(msg.spectators) || 0;
    on.tournamentId = null; on.tournamentName = null; on.ratingChanges = null;
    on.status = msg.status === 'finished' ? 'finished' : 'playing';
    on.clocks = msg.clocks || null; on.drawOffer = null; on.movePending = false;
    on.rematchRequested = false; on.rematchOpponentRequested = false;
    on.connectedMap = msg.connected || { w: true, b: true }; on.opponentDisconnectedAt = null;
    on.chat = Array.isArray(msg.chat) ? msg.chat.slice() : [];
    on.lastDiscShown = null; on.rematchVotes = msg.rematchVotes || { w: false, b: false };
    clearOnlineSession();
    closeModal(false);
    startOnlineGame(msg.state, { notice: 'Você está assistindo à sala ' + msg.code + '.', spectator: true });
    if (app.game && app.game.status === 'finished') { app.finishedKey = null; handleGameFinished(app.game); }
  }

  function chatEntryHtml(c) {
    const isSpec = !!c.spectator;
    const isSystem = c.system === true;
    const cls = 'chat-msg' + (isSystem ? ' system' : '') + (c.color === 'w' ? ' from-white' : c.color === 'b' ? ' from-black' : ' from-spec');
    const who = isSystem ? '' : '<strong>' + escapeHTML(c.from || 'Visitante') + (isSpec ? ' (espectador)' : '') + '</strong>: ';
    let when = '';
    try { when = new Date(c.at || Date.now()).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); } catch (e) {}
    return '<div class="' + cls + '">' + who + '<span>' + escapeHTML(c.text || '') + '</span><time>' + escapeHTML(when) + '</time></div>';
  }

  function renderChat() {
    const box = $('#chatMessages');
    if (!box) return;
    const chat = Array.isArray(app.online.chat) ? app.online.chat : [];
    if (!chat.length) {
      box.innerHTML = '<p class="chat-empty">Sem mensagens. Diga um oi para a sala!</p>';
      return;
    }
    box.innerHTML = chat.slice(-60).map(chatEntryHtml).join('');
    box.scrollTop = box.scrollHeight;
  }

  function updateChatVisibility() {
    const panel = $('#chatPanel');
    if (!panel) return;
    const show = app.screen === 'game' && app.mode === 'online' && !!app.online.roomCode && (app.online.status !== 'waiting');
    panel.hidden = !show;
    const tag = $('#chatSpectatorTag');
    if (tag) {
      if (app.online.spectating) tag.textContent = 'Modo espectador' + (app.online.spectators ? ' · ' + app.online.spectators : '');
      else tag.textContent = '';
    }
    if (show) renderChat();
  }

  function sendChat(text) {
    const on = app.online;
    const clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 240);
    if (!clean) return;
    if (!on.roomCode && !on.spectating) { toast('Entre em uma sala para conversar.', 'info'); return; }
    if (!wsSend({ type: 'chat', text: clean })) { toast('Sem conexão com o servidor.', 'error'); return; }
  }

  function onChatMessage(msg) {
    const on = app.online;
    if (!on.roomCode) return;
    const entry = { from: msg.from, color: msg.color, spectator: !!msg.spectator, text: msg.text, at: msg.at };
    on.chat.push(entry);
    if (on.chat.length > 60) on.chat.shift();
    if (app.screen === 'game') renderChat();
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
    const pub = $('#publicRoomToggle');
    const isPublic = pub ? !!pub.checked : true;
    wsConnect().then(function (ws) {
      ws.send(JSON.stringify({ type: 'create', timeControl: settings.time, public: isPublic, authToken: app.account.token || undefined }));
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
    const server = appServerUrl();
    const base = server ? server.origin + server.pathname.replace(/[^/]*$/, '') : '';
    return (base || 'https://SEU-SERVIDOR/') + '?sala=' + encodeURIComponent(code);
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
    if (app.online.spectating) { leaveOnlineToHome('Você deixou de assistir à sala.'); return; }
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
    resetGameView(app.online.spectating ? 1 : app.online.myColor);
    app.online.movePending = false;
    app.online.lastDiscShown = null;
    app.game = E.cloneState(state);
    refreshLegal();
    showScreen('game');
    initGameBoard();
    renderStatus(); renderPlayers(); renderMoves(); renderActions(); renderBoardHighlights();
    updateClocksTick();
    updateChatVisibility();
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
    on.spectating = false; on.spectators = 0; on.chat = []; on.public = msg.public !== false;
    saveOnlineSession();
    requestLobby(false);
    if (!msg.reconnected) { Sound.play('notify'); toast('Sala criada! Compartilhe o link com seu adversário.', 'success', 3600); }
    showWaitingModal();
  }

  function onRoomStart(msg) {
    const on = app.online;
    on.pending = null; setOnlineButtons(null);
    if (app.queue.queued || app.queue.joining) resetQueueState();
    app.club.challenges = [];
    app.club.sentChallenge = null;
    // o mesmo evento 'start' também chega para espectadores (msg.spectating)
    if (msg.spectating) {
      on.pending = null; setOnlineButtons(null);
      on.spectating = true; on.myColor = 0; on.token = null;
      on.roomCode = msg.code; on.timeControl = msg.timeControl || 0; on.round = msg.round || 1;
      on.names = msg.names || { w: null, b: null };
      on.rated = !!msg.rated; on.origin = msg.origin || 'link'; on.ratings = msg.ratings || { w: null, b: null };
      on.public = msg.public !== false; on.spectators = Number(msg.spectators) || 0;
      on.tournamentId = msg.tournamentId || null; on.tournamentName = msg.tournamentName || null;
      on.ratingChanges = null; on.status = 'playing'; on.clocks = msg.clocks || null;
      on.movePending = false; on.drawOffer = null; on.rematchRequested = false; on.rematchOpponentRequested = false;
      on.connectedMap = msg.connected || { w: true, b: true }; on.opponentDisconnectedAt = null;
      if (Array.isArray(msg.chat)) on.chat = msg.chat.slice();
      closeModal(false);
      startOnlineGame(msg.state, { notice: 'Nova partida iniciada na sala ' + msg.code + '.' });
      return;
    }
    const wasRematch = !!msg.rematch;
    on.roomCode = msg.code; on.token = msg.token;
    on.myColor = keyToColor(msg.yourColor);
    on.spectating = false;
    if (Array.isArray(msg.chat)) on.chat = msg.chat.slice();
    on.spectators = Number(msg.spectators) || 0;
    on.public = msg.public !== false;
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
    on.spectating = false;
    on.myColor = keyToColor(msg.yourColor);
    on.timeControl = msg.timeControl || 0; on.round = msg.round || 1;
    on.names = msg.names || { w: null, b: null };
    on.rated = !!msg.rated; on.origin = msg.origin || 'link'; on.ratings = msg.ratings || { w: null, b: null };
    on.public = msg.public !== false; on.spectators = Number(msg.spectators) || 0;
    if (Array.isArray(msg.chat)) on.chat = msg.chat.slice();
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
    if (msg.spectators !== undefined) on.spectators = Number(msg.spectators) || 0;
    if (msg.public !== undefined) on.public = msg.public !== false;
    on.drawOffer = msg.drawOffer || null;
    on.movePending = false;
    if (msg.state && msg.state.status !== 'playing') on.status = 'finished';
    if (on.spectating) updateChatVisibility();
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
    if (msg.spectators !== undefined) on.spectators = Number(msg.spectators) || 0;
    if (on.spectating) {
      if (app.screen === 'game') { renderPlayers(); renderStatus(); renderActions(); updateChatVisibility(); }
      return;
    }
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
      case 'lobby': onLobby(msg); break;
      case 'spectating': onSpectating(msg); break;
      case 'chat': onChatMessage(msg); break;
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
    if (on.spectating) return;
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
    if (app.mode === 'online' && app.online.spectating) return;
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
    if (app.mode !== 'online' || on.spectating || !app.game || app.game.status !== 'playing') return;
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
    if (app.mode !== 'online' || on.spectating || !app.game || app.game.status !== 'finished') return;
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

  function profileLinkHtml(nickname, extraClass) {
    if (!nickname) return '';
    return '<button type="button" class="profile-link' + (extraClass ? ' ' + extraClass : '') + '" data-action="open-profile" data-nickname="' + escapeHTML(nickname) + '" title="Ver perfil de ' + escapeHTML(nickname) + '">' + escapeHTML(nickname) + '</button>';
  }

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
      if ((app.account.token || null) !== token) {
        app.club.needsRefresh = false;
        if (app.account.token) refreshClubData(true);
        return;
      }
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
          mergeServerDailyProgress();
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
      if (app.screen === 'tactics') renderTactics();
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
        '<td><span class="player-cell"><span class="online-dot' + (r.online ? ' on' : '') + '" title="' + (r.online ? 'Online' : 'Offline') + '"></span>' + profileLinkHtml(r.nickname) +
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
          return '<tr><td class="rank-cell"><span class="rank-badge rank-' + (r.rank <= 3 ? r.rank : 'n') + '">' + r.rank + '</span></td><td>' + profileLinkHtml(r.nickname) + '</td>' +
            '<td><strong>' + r.points + '</strong></td><td>' + r.games + '</td><td>' + r.wins + '</td><td>' + r.losses + '</td><td>' + r.draws + '</td><td>' + r.winRate + '%</td><td>' + r.rating + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    html += '</div><div class="panel club-panel"><div class="club-panel-head"><div><span class="eyebrow">Temporadas anteriores</span><h2>Arquivo</h2></div></div>';
    if (!s.past || !s.past.length) html += '<div class="club-empty-note">Nenhuma temporada encerrada ainda. A primeira será arquivada no fim do mês, com o campeão coroado no perfil.</div>';
    else html += '<div class="past-seasons">' + s.past.map(function (p) {
      const top = (p.top || []).slice(0, 3);
      return '<div class="past-season"><div class="past-season-head"><div><strong>' + escapeHTML(p.name) + '</strong><small>' + escapeHTML(formatDateOnly(p.startedAt)) + ' a ' + escapeHTML(formatDateOnly(p.endsAt)) + '</small></div>' +
        (p.champion ? '<span class="season-champion"><span aria-hidden="true">♛</span> ' + profileLinkHtml(p.champion.nickname) + ' · ' + p.champion.points + ' pts</span>' : '') + '</div>' +
        (top.length ? '<ol class="past-top">' + top.map(function (r) { return '<li><span>' + profileLinkHtml(r.nickname) + '</span><small>' + r.points + ' pts · ' + r.wins + 'V ' + r.draws + 'E ' + r.losses + 'D</small></li>'; }).join('') + '</ol>' : '<p class="club-muted">Sem partidas pontuadas.</p>') + '</div>';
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
          '<div class="friend-info"><strong>' + profileLinkHtml(f.nickname) + '</strong><small>ELO ' + f.rating + ' · ' + f.games + ' jogo' + (f.games === 1 ? '' : 's') + ' · ' + f.winRate + '% vit.' +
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
        return '<li class="request-row"><strong>' + profileLinkHtml(r.nickname) + '</strong><span class="request-actions">' +
          '<button class="btn primary sm" type="button" data-action="friend-accept" data-nickname="' + escapeHTML(r.nickname) + '">Aceitar</button>' +
          '<button class="btn ghost sm" type="button" data-action="friend-decline" data-nickname="' + escapeHTML(r.nickname) + '">Recusar</button></span></li>';
      }).join('') + '</ul>';
    }
    if (outgoing.length) html += '<p class="club-muted outgoing-note">Enviados: ' + outgoing.map(function (r) { return profileLinkHtml(r.nickname); }).join(', ') + '</p>';
    html += '</div>';
    const chs = (app.club.challenges || []).filter(function (c) { return c.expiresAt > Date.now(); });
    if (chs.length) {
      html += '<div class="panel club-panel"><div class="club-panel-head"><div><span class="eyebrow">Desafios</span><h2>Recebidos</h2></div></div><ul class="request-list">' +
        chs.map(function (c) {
          return '<li class="request-row"><div class="friend-info"><strong>' + profileLinkHtml(c.from) + '</strong><small>ELO ' + Number(c.fromRating || 1200) + ' · ' + escapeHTML(formatShortTime(c.timeControl)) + '</small></div>' +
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
      (t.createdBy ? ' · criado por ' + profileLinkHtml(t.createdBy) : '') + '</p></div>';
    if (t.status === 'open') {
      if (joined) html += '<div class="tourn-actions"><span class="friend-pending">Você está inscrito</span><button class="btn ghost sm" type="button" data-action="tournament-leave" data-id="' + escapeHTML(t.id) + '">Sair</button></div>';
      else if (!full) html += '<div class="tourn-actions"><button class="btn primary sm" type="button" data-action="tournament-join" data-id="' + escapeHTML(t.id) + '">Inscrever-se</button></div>';
    } else if (t.status === 'finished' && t.champion) {
      html += '<div class="tourn-champion"><span aria-hidden="true">♛</span><div><small>Campeão</small><strong>' + profileLinkHtml(t.champion.nickname) + '</strong></div></div>';
    }
    html += '</div>';
    if (players.length) {
      html += '<div class="tourn-players">' + players.map(function (p) {
        return '<span class="tourn-player' + (p.nickname === myNick ? ' me' : '') + '"><span class="online-dot' + (p.online ? ' on' : '') + '"></span>' + profileLinkHtml(p.nickname) + ' <small>' + p.rating + '</small></span>';
      }).join('') + '</div>';
    }
    if (t.matches && t.matches.length) {
      html += '<div class="tourn-bracket">' + t.matches.map(function (m) {
        const aw = m.winner && m.a && m.winner.nickname === m.a.nickname;
        const bw = m.winner && m.b && m.winner.nickname === m.b.nickname;
        return '<div class="bracket-match' + (m.live ? ' live' : '') + '"><span class="bracket-label">' + escapeHTML(m.label) + (m.live ? ' · ao vivo' : '') + '</span>' +
          '<div class="bracket-side' + (aw ? ' winner' : '') + '">' + (m.a ? profileLinkHtml(m.a.nickname) : 'A definir') + '</div>' +
          '<div class="bracket-side' + (bw ? ' winner' : '') + '">' + (m.b ? profileLinkHtml(m.b.nickname) : 'A definir') + '</div></div>';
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
      '<div class="club-head-actions"><button class="btn outline sm" type="button" data-action="open-profile" data-nickname="' + escapeHTML(p.nickname) + '">Perfil público</button>' +
      '<button class="btn outline sm" type="button" data-action="refresh-club">Atualizar</button></div></div>';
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
    if (Array.isArray(p.achievements) && p.achievements.length) {
      const unlockedCount = p.achievements.filter(function (b) { return b.unlocked; }).length;
      html += '<div class="club-panel-section"><div class="club-panel-head"><div><span class="eyebrow">Conquistas</span><h3>' + unlockedCount + ' de ' + p.achievements.length + ' desbloqueadas</h3></div></div>' +
        achievementsGridHtml(p.achievements) + '</div>';
    }
    if (p.tactics) {
      const t = p.tactics;
      html += '<div class="club-panel-section"><div class="club-panel-head"><div><span class="eyebrow">Academia Tática</span><h3>Treino e desafios</h3>' +
        '<p class="club-muted">Progresso salvo na sua conta: Tática do Dia, Rush Tático, ranking e conquistas.</p></div>' +
        '<button class="btn primary sm" type="button" data-action="open-tactics">Treinar agora</button></div>' +
        '<div class="stat-grid">' +
          [['Desafios resolvidos', t.totalSolved], ['Recorde no Rush', t.rushBest],
            ['Sequência diária', t.dailyStreak + ' dia' + (t.dailyStreak === 1 ? '' : 's')],
            ['Melhor sequência', t.bestDailyStreak + ' dia' + (t.bestDailyStreak === 1 ? '' : 's')],
            ['Dias completos', t.dailySolvedDays], ['Rush jogados', t.rushRuns]].map(function (c) {
            return '<div class="stat-card"><small>' + escapeHTML(c[0]) + '</small><strong>' + escapeHTML(String(c[1])) + '</strong></div>';
          }).join('') + '</div></div>';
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

  // ------------------------------------------------------------------ academia tática
  function formatDateLong(dateKey) {
    try {
      const parts = String(dateKey).split('-').map(Number);
      const d = new Date(parts[0], parts[1] - 1, parts[2]);
      if (isNaN(d.getTime())) return dateKey;
      return d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
    } catch (e) { return dateKey; }
  }

  function prefixMatchesPath(path, prefix) {
    if (!prefix || !prefix.length || path.length < prefix.length) return false;
    for (let i = 0; i < prefix.length; i++) if (path[i] !== prefix[i]) return false;
    return true;
  }
  function pathsEqual(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  function makePuzzleState(puzzle) {
    const board = Tactics.parseBoard(puzzle.board);
    const legal = board ? E.generateMoves(board, puzzle.turn) : [];
    const movesByFrom = new Map();
    legal.forEach(function (m) {
      if (!movesByFrom.has(m.from)) movesByFrom.set(m.from, []);
      movesByFrom.get(m.from).push(m);
    });
    let solutionPath = [];
    try {
      solutionPath = String(puzzle.solution).split(/[x-]/).map(function (sq) { return E.parseSquare(sq); })
        .filter(function (idx) { return idx >= 0 && idx < 64; });
    } catch (e) { solutionPath = []; }
    return {
      puzzle: puzzle, board: board, legal: legal, movesByFrom: movesByFrom,
      solutionPath: solutionPath, selected: null, prefix: [],
      status: 'idle', feedback: '', hintShown: false, revealed: false, wrongAttempts: 0
    };
  }

  function handlePuzzleClick(st, idx) {
    if (!st || !st.board || st.status === 'solved' || st.revealed) return 'ignored';
    const piece = st.board[idx];
    const own = piece !== 0 && E.sign(piece) === st.puzzle.turn;
    if (st.selected != null) {
      const prefix = st.prefix;
      const candidates = (st.movesByFrom.get(st.selected) || []).filter(function (m) { return prefixMatchesPath(m.path, prefix); });
      const nextCands = candidates.filter(function (m) { return m.path.length > prefix.length && m.path[prefix.length] === idx; });
      if (nextCands.length) {
        st.prefix = prefix.concat(idx);
        st.feedback = '';
        const terminal = nextCands.find(function (m) { return m.path.length === st.prefix.length; });
        if (terminal) {
          const ok = pathsEqual(terminal.path, st.solutionPath);
          st.selected = null; st.prefix = [];
          if (ok) { st.status = 'solved'; return 'solved'; }
          st.wrongAttempts = (st.wrongAttempts || 0) + 1;
          return 'wrong';
        }
        return 'progress';
      }
      if (idx === st.selected && prefix.length === 1) { st.selected = null; st.prefix = []; return 'deselect'; }
      if (own && prefix.length === 1 && (st.movesByFrom.get(idx) || []).length) {
        st.selected = idx; st.prefix = [idx]; st.feedback = ''; return 'select';
      }
      if (idx === st.selected) return 'ignored';
      return 'invalid';
    }
    if (own) {
      const moves = st.movesByFrom.get(idx) || [];
      if (moves.length) { st.selected = idx; st.prefix = [idx]; st.feedback = ''; return 'select'; }
      return 'no-moves';
    }
    return 'ignored';
  }

  function puzzleBoardHtml(st) {
    if (!st || !st.board) return '';
    const persp = st.puzzle.turn === -1 ? -1 : 1;
    const solvedView = st.status === 'solved' || st.revealed;
    const candidatesMap = new Map();
    if (!solvedView && st.selected != null) {
      (st.movesByFrom.get(st.selected) || []).forEach(function (m) {
        if (!prefixMatchesPath(m.path, st.prefix) || m.path.length <= st.prefix.length) return;
        const t = m.path[st.prefix.length];
        const prev = candidatesMap.get(t);
        if (prev === undefined || (m.isCapture && !prev)) candidatesMap.set(t, !!m.isCapture);
      });
    }
    const pathPos = new Map();
    if (solvedView) st.solutionPath.forEach(function (sq, i) { pathPos.set(sq, i); });
    const cells = [];
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const r = persp === 1 ? 7 - row : row;
        const f = persp === 1 ? col : 7 - col;
        const idx = r * 8 + f;
        const dark = ((r + f) & 1) === 0;
        let cls = 'sq' + (dark ? ' dark' : '');
        if (solvedView) {
          if (pathPos.has(idx)) cls += pathPos.get(idx) === 0 ? ' selected-from' : ' path-step';
        } else {
          if (st.selected === idx) cls += ' selected-from';
          if (st.prefix.indexOf(idx) > 0) cls += ' path-step';
          if (candidatesMap.has(idx)) {
            cls += ' target playable';
            if (candidatesMap.get(idx)) cls += ' capture-target';
          } else if (st.selected == null && st.movesByFrom.has(idx)) {
            cls += ' playable';
          }
        }
        let inner = '';
        if (row === 7) inner += '<span class="coord coord-file">' + E.FILES[f] + '</span>';
        if (col === 0) inner += '<span class="coord coord-rank">' + String(r + 1) + '</span>';
        const piece = st.board[idx];
        if (piece !== 0) {
          let pcls = pieceClassList(piece, ['puzzle-piece']);
          if (!solvedView && st.selected === idx) pcls += ' selected';
          inner += '<div class="' + pcls + '"><div class="piece-disc">' + CROWN_SVG + '</div></div>';
        }
        cells.push('<button type="button" class="' + cls + '" data-idx="' + idx + '" role="gridcell" aria-label="' + E.squareName(idx) + '">' + inner + '</button>');
      }
    }
    return '<div class="board puzzle-board" id="tacticsBoard" role="grid" aria-label="Tabuleiro do desafio">' + cells.join('') + '</div>';
  }

  function syncDailyCardsFromStats() {
    const d = app.tactics.daily;
    if (!d) return;
    const progress = Tactics.dailyProgress(app.tactics.localStats, d.dateKey);
    d.order.forEach(function (key) {
      const c = d.cards[key];
      if (!c) return;
      if (progress[key] && c.status !== 'solved') {
        c.status = 'solved'; c.selected = null; c.prefix = []; c.feedback = '';
      }
    });
    return progress;
  }

  function buildDailyState(dateKey) {
    const puzzles = Tactics.dailyPuzzles(dateKey);
    const progress = Tactics.dailyProgress(app.tactics.localStats, dateKey);
    const cards = {};
    const order = [];
    puzzles.forEach(function (p) {
      const key = Tactics.DIFFICULTY_KEYS[p.difficulty];
      const st = makePuzzleState(p);
      st.key = key;
      if (progress[key]) { st.status = 'solved'; st.fromStats = true; }
      cards[key] = st;
      order.push(key);
    });
    const state = { dateKey: dateKey, order: order, cards: cards, activeKey: order[0] };
    for (let i = 0; i < order.length; i++) {
      if (cards[order[i]].status !== 'solved') { state.activeKey = order[i]; break; }
    }
    return state;
  }

  function ensureDailyState(force) {
    const todayKey = Tactics.localDateKey(new Date());
    app.tactics.dateKey = todayKey;
    const d = app.tactics.daily;
    if (force || !d || d.dateKey !== todayKey) {
      app.tactics.daily = buildDailyState(todayKey);
    } else {
      syncDailyCardsFromStats();
    }
    return app.tactics.daily;
  }

  function mergedTacticsStats() {
    const todayKey = app.tactics.dateKey || Tactics.localDateKey(new Date());
    const local = Tactics.normalizeStats(app.tactics.localStats);
    const acct = app.account.token && app.club.data && app.club.data.profile ? app.club.data.profile.tactics : null;
    const localActive = Tactics.activeDailyStreak(local.daily, todayKey);
    return {
      totalSolved: Math.max(local.totalSolved, acct ? (acct.totalSolved || 0) : 0),
      rushBest: Math.max(local.rushBest, acct ? (acct.rushBest || 0) : 0),
      rushRuns: Math.max(local.rushRuns, acct ? (acct.rushRuns || 0) : 0),
      dailyStreak: Math.max(localActive, acct ? (acct.dailyStreak || 0) : 0),
      bestDailyStreak: Math.max(local.bestDailyStreak, acct ? (acct.bestDailyStreak || 0) : 0),
      dailySolvedDays: Math.max(Object.keys(local.daily).length, acct ? (acct.dailySolvedDays || 0) : 0)
    };
  }

  function mergeServerDailyProgress() {
    const acct = app.club.data && app.club.data.profile ? app.club.data.profile.tactics : null;
    if (!acct) return;
    const stats = Tactics.normalizeStats(app.tactics.localStats);
    let changed = false;
    const today = acct.today;
    if (today && Tactics.isDateKey(today.date)) {
      const flags = ['easy', 'medium', 'hard'].filter(function (k) { return !!today[k]; });
      if (flags.length) {
        const prog = Object.assign({}, stats.dailyProgress[today.date] || {});
        let progChanged = false;
        flags.forEach(function (k) { if (!prog[k]) { prog[k] = true; progChanged = true; } });
        if (progChanged) {
          stats.dailyProgress[today.date] = prog;
          if (prog.easy && prog.medium && prog.hard) stats.daily[today.date] = true;
          const localStreak = Tactics.activeDailyStreak(stats.daily, app.tactics.dateKey || Tactics.localDateKey(new Date()));
          stats.dailyStreak = Math.max(localStreak, acct.dailyStreak || 0);
          stats.bestDailyStreak = Math.max(stats.bestDailyStreak, acct.bestDailyStreak || 0, Tactics.streakEndingAt(stats.daily, today.date));
          changed = true;
        }
      }
    }
    const maxTotal = Math.max(stats.totalSolved, acct.totalSolved || 0);
    const maxRushBest = Math.max(stats.rushBest, acct.rushBest || 0);
    const maxRushRuns = Math.max(stats.rushRuns, acct.rushRuns || 0);
    if (maxTotal !== stats.totalSolved || maxRushBest !== stats.rushBest || maxRushRuns !== stats.rushRuns) {
      stats.totalSolved = maxTotal; stats.rushBest = maxRushBest; stats.rushRuns = maxRushRuns;
      changed = true;
    }
    if (changed) {
      app.tactics.localStats = stats;
      saveTacticsStats(stats);
      if (app.tactics.daily) syncDailyCardsFromStats();
    }
  }

  function submitTactics(payload) {
    if (!app.account.token || !accountServerAvailable() || app.online.serverOffline) return Promise.resolve(null);
    const token = app.account.token;
    return accountApi('/api/tactics/submit', Object.assign({ token: token }, payload)).then(function (data) {
      if (app.account.token !== token) return data;
      if (data && data.ok) {
        if (app.club.data && app.club.data.profile) app.club.data.profile.tactics = data.tactics;
        app.tactics.rankingNeedsRefresh = true;
        app.tactics.ranking = null;
        refreshClubData(true);
        if (app.screen === 'tactics') renderTacticsStatsChip();
        if (payload && payload.kind === 'rush') {
          const localBest = Number(app.tactics.localStats && app.tactics.localStats.rushBest) || 0;
          const serverBest = Number(data.tactics && data.tactics.rushBest) || 0;
          if (data.newBest && localBest <= serverBest) toast(data.message || 'Novo recorde no Rush Tático!', 'success', 3600);
          else toast('Resultado do Rush registrado.', 'success', 3200);
        }
      } else if (data && data.code === 'nao-autenticado') {
        clearAccountLocal(); renderAccountUI();
      }
      return data;
    }).catch(function () { return null; });
  }

  function tacticsSyncNoteHtml() {
    if (app.account.token) {
      return '<p class="tactics-sync-note">Resultados salvos neste aparelho e enviados para <strong>' + escapeHTML(app.account.nickname || '') + '</strong>, valendo conquistas e ranking.</p>';
    }
    return '<p class="tactics-sync-note">Você está treinando como visitante. <button type="button" class="link-btn" data-action="club-login">Entre na sua conta</button> para enviar resultados ao ranking e desbloquear conquistas.</p>';
  }

  function renderTacticsStatsChip() {
    const el = $('#tacticsStatsChip');
    if (!el) return;
    const s = mergedTacticsStats();
    const acct = !!(app.account.token && app.club.data && app.club.data.profile);
    el.innerHTML =
      '<div class="tactics-chip-item"><small>Sequência diária</small><strong>' + s.dailyStreak + (s.dailyStreak === 1 ? ' dia' : ' dias') + '</strong></div>' +
      '<div class="tactics-chip-item"><small>Desafios resolvidos</small><strong>' + s.totalSolved + '</strong></div>' +
      '<div class="tactics-chip-item"><small>Recorde no Rush</small><strong>' + s.rushBest + '</strong></div>' +
      (acct ? '' : '<button class="btn outline sm" type="button" data-action="club-login">Entrar e sincronizar</button>');
  }

  function tacticsDailyHtml() {
    const d = ensureDailyState();
    const card = d.cards[d.activeKey] || d.cards[d.order[0]];
    const progress = Tactics.dailyProgress(app.tactics.localStats, d.dateKey);
    let html = '';
    if (progress.complete) {
      html += '<div class="tactics-complete-banner"><span class="tactics-complete-icon" aria-hidden="true">♛</span><div><strong>Tática do Dia concluída!</strong>' +
        '<small>Você resolveu os três desafios de ' + escapeHTML(formatDateLong(d.dateKey)) + '. Volte amanhã para manter a sequência.</small></div></div>';
    }
    html += '<div class="tactics-daily-head"><div><span class="eyebrow">Tática do Dia · ' + escapeHTML(formatDateLong(d.dateKey)) + '</span>' +
      '<h2>' + (progress.complete ? 'Três de três — missão cumprida' : 'Resolva os três desafios de hoje') + '</h2></div>' +
      '<div class="tactics-progress"><strong>' + progress.solvedCount + '/3</strong><span>resolvidos hoje</span></div></div>';
    html += '<div class="tactics-picker" role="tablist" aria-label="Desafios de hoje">';
    d.order.forEach(function (key, i) {
      const c = d.cards[key];
      const p = c.puzzle;
      const solved = c.status === 'solved';
      const active = key === d.activeKey;
      const statusTxt = solved ? 'Resolvido' : (c.revealed ? 'Revelado' : 'Aberto');
      html += '<button type="button" role="tab" aria-selected="' + (active ? 'true' : 'false') + '" class="tactics-pick' + (active ? ' active' : '') + (solved ? ' solved' : '') + '" data-action="tactics-pick" data-key="' + key + '">' +
        '<span class="tactics-pick-check" aria-hidden="true">' + (solved ? '✓' : String(i + 1)) + '</span>' +
        '<span class="tactics-pick-copy"><strong>' + escapeHTML(Tactics.DIFFICULTY_LABELS[p.difficulty] || '') + '</strong><small>' + escapeHTML(Tactics.MOTIF_LABELS[p.motif] || 'Tática') + '</small></span>' +
        '<span class="tactics-pick-status">' + statusTxt + '</span></button>';
    });
    html += '</div>';
    if (card) {
      const p = card.puzzle;
      const turnLabel = p.turn === -1 ? 'Pretas' : 'Brancas';
      const difficultyLabel = Tactics.DIFFICULTY_LABELS[p.difficulty] || '';
      const motifLabel = Tactics.MOTIF_LABELS[p.motif] || 'Tática';
      const solved = card.status === 'solved';
      const showSolution = solved || card.revealed;
      html += '<div class="tactics-layout"><div class="panel tactics-board-wrap">' +
        '<div class="board-frame tactics-board-frame">' + puzzleBoardHtml(card) + '</div>' +
        '<p class="tactics-board-legend">' + (showSolution ? 'A linha destacada mostra a solução.' : 'Selecione uma peça e clique no destino. Em capturas em cadeia, clique em cada pouso até terminar o lance.') + '</p>' +
        '</div><div class="panel tactics-side">' +
        '<div class="tactics-side-head"><div class="tactics-side-tags"><span class="eyebrow">' + escapeHTML(difficultyLabel) + ' · ' + escapeHTML(turnLabel) + ' jogam</span>' +
        '<span class="tactics-motif">' + escapeHTML(motifLabel) + '</span></div>' +
        '<h2>' + escapeHTML(p.title) + '</h2></div>';
      if (solved) {
        html += '<div class="tactics-callout success"><strong>Desafio resolvido!</strong><p>Solução: <code class="tactics-solution">' + escapeHTML(p.solution) + '</code></p><p>' + escapeHTML(p.explanation) + '</p></div>';
      } else if (card.revealed) {
        html += '<div class="tactics-callout info"><strong>Solução revelada</strong><p>Solução: <code class="tactics-solution">' + escapeHTML(p.solution) + '</code></p><p>' + escapeHTML(p.explanation) + '</p>' +
          '<p class="tactics-callout-note">Este desafio não conta como resolvido hoje — tente outro para treinar.</p></div>';
      } else {
        if (card.feedback) html += '<div class="tactics-callout danger" role="alert"><strong>Quase!</strong><p>' + escapeHTML(card.feedback) + '</p></div>';
        else html += '<div class="tactics-callout"><strong>Qual é a melhor jogada para as ' + escapeHTML(turnLabel.toLowerCase()) + '?</strong><p>Existe uma única jogada que mantém a vantagem. Encontre-a no tabuleiro.</p></div>';
        if (card.hintShown) html += '<div class="tactics-callout info"><strong>Dica</strong><p>' + escapeHTML(p.hint) + '</p></div>';
      }
      html += '<div class="tactics-actions">';
      if (!showSolution) {
        html += '<button class="btn outline sm" type="button" data-action="tactics-hint"' + (card.hintShown ? ' disabled' : '') + '>' + (card.hintShown ? 'Dica exibida' : 'Ver dica') + '</button>' +
          '<button class="btn ghost sm" type="button" data-action="tactics-reveal">Ver solução</button>';
      }
      if (solved && progress.solvedCount < 3) html += '<button class="btn primary sm" type="button" data-action="tactics-next">Próximo desafio</button>';
      html += '</div>' + tacticsSyncNoteHtml() + '</div></div>';
    }
    return html;
  }

  function rushHeartsHtml(lives) {
    let out = '';
    for (let i = 0; i < Tactics.RUSH_LIVES; i++) {
      const alive = i < lives;
      out += '<span class="rush-heart' + (alive ? '' : ' lost') + '" aria-hidden="true">' + (alive ? '♥' : '♡') + '</span>';
    }
    return out;
  }

  function tacticsRushHtml() {
    const rush = app.tactics.rush;
    if (rush.active && rush.current) {
      const st = rush.current;
      const p = st.puzzle;
      const secs = Math.max(0, Math.ceil((rush.deadline - Date.now()) / 1000));
      const clock = String(Math.floor(secs / 60)).padStart(2, '0') + ':' + String(secs % 60).padStart(2, '0');
      const nextBonus = Math.min(rush.streak, Tactics.RUSH_STREAK_CAP) * Tactics.RUSH_STREAK_BONUS;
      const turnLabel = p.turn === -1 ? 'Pretas' : 'Brancas';
      let html = '<div class="panel rush-hud">' +
        '<div class="rush-hud-item rush-clock' + (secs <= 20 ? ' low' : '') + '" data-rush-clock-wrap><small>Tempo</small><strong data-rush-clock>' + clock + '</strong></div>' +
        '<div class="rush-hud-item"><small>Pontos</small><strong data-rush-score>' + rush.score + '</strong></div>' +
        '<div class="rush-hud-item"><small>Acertos</small><strong>' + rush.solved + '</strong></div>' +
        '<div class="rush-hud-item"><small>Vidas</small><strong class="rush-lives">' + rushHeartsHtml(rush.lives) + '</strong></div>' +
        '<div class="rush-hud-item"><small>Sequência</small><strong>' + rush.streak + (nextBonus > 0 ? ' <em>+' + nextBonus + '</em>' : '') + '</strong></div>' +
        '</div>';
      html += '<div class="tactics-layout"><div class="panel tactics-board-wrap">' +
        '<div class="board-frame tactics-board-frame">' + puzzleBoardHtml(st) + '</div>' +
        '<p class="tactics-board-legend">Toque na peça e no destino. Cada erro ou pulo custa uma vida; acertos seguidos aumentam o bônus.</p></div>' +
        '<div class="panel tactics-side">' +
        (rush.flash ? '<div class="rush-flash ' + escapeHTML(rush.flash.tone || 'success') + '">' + escapeHTML(rush.flash.text) + '</div>' : '') +
        '<div class="tactics-side-head"><div class="tactics-side-tags"><span class="eyebrow">Rush Tático · ' + escapeHTML(Tactics.DIFFICULTY_LABELS[p.difficulty] || '') + ' · ' + escapeHTML(turnLabel) + ' jogam</span>' +
        '<span class="tactics-motif">' + escapeHTML(Tactics.MOTIF_LABELS[p.motif] || 'Tática') + '</span></div>' +
        '<h2>' + escapeHTML(p.title) + '</h2></div>';
      if (st.feedback) html += '<div class="tactics-callout danger" role="alert"><strong>Vida perdida</strong><p>' + escapeHTML(st.feedback) + '</p></div>';
      else html += '<div class="tactics-callout"><strong>Encontre a melhor jogada</strong><p>Pontuação: Fácil ' + Tactics.RUSH_BASE[1] + ', Médio ' + Tactics.RUSH_BASE[2] + ', Difícil ' + Tactics.RUSH_BASE[3] + '. Bônus de sequência: +' + Tactics.RUSH_STREAK_BONUS + ' por acerto seguido (até +' + (Tactics.RUSH_STREAK_CAP * Tactics.RUSH_STREAK_BONUS) + ').</p></div>';
      html += '<div class="rush-actions"><button class="btn outline sm" type="button" data-action="rush-skip">Pular (−1 vida)</button>' +
        '<button class="btn ghost sm" type="button" data-action="rush-quit">Encerrar e registrar</button></div>' +
        '<p class="tactics-sync-note">O cronômetro não para. Pular ou errar zera a sequência de bônus.</p>' +
        '</div></div>';
      return html;
    }
    if (rush.finished && rush.lastResult) {
      const r = rush.lastResult;
      const merged = mergedTacticsStats();
      const best = Math.max(merged.rushBest, r.rushBest || 0);
      const reasonText = r.reason === 'lives' ? 'Você ficou sem vidas.' : r.reason === 'quit' ? 'Rush encerrado por você.' : 'O tempo de 3 minutos acabou.';
      const isRecord = r.newBest || (r.serverNewBest && r.score >= best);
      let syncLine;
      if (r.pending) syncLine = 'Enviando resultado para sua conta…';
      else if (r.synced) syncLine = 'Resultado salvo na sua conta e válido para o ranking.';
      else if (app.account.token) syncLine = 'Resultado salvo neste aparelho. Entre novamente para sincronizar.';
      else syncLine = 'Resultado salvo neste aparelho. Entre na sua conta para enviá-lo ao ranking.';
      let html = '<div class="panel rush-summary">' +
        '<div class="rush-summary-head"><span class="eyebrow">Rush Tático · Resultado</span>' + (isRecord ? '<span class="mode-tag">Novo recorde</span>' : '') + '</div>' +
        '<h2>' + escapeHTML(reasonText) + '</h2>' +
        '<div class="rush-summary-score"><strong>' + r.score + '</strong><span>pontos</span></div>' +
        '<div class="stat-grid rush-result-grid">' +
          '<div class="stat-card"><small>Desafios resolvidos</small><strong>' + r.solved + '</strong></div>' +
          '<div class="stat-card"><small>Recorde pessoal</small><strong>' + best + '</strong></div>' +
          '<div class="stat-card"><small>Rush jogados</small><strong>' + merged.rushRuns + '</strong></div>' +
        '</div>' +
        '<p class="tactics-sync-note">' + escapeHTML(syncLine) + '</p>' +
        '<div class="tactics-actions"><button class="btn primary" type="button" data-action="rush-start">Jogar de novo</button>' +
        '<button class="btn outline" type="button" data-action="tactics-goto-ranking">Ver ranking</button>' +
        '<button class="btn ghost" type="button" data-action="tactics-goto-daily">Tática do Dia</button></div>' +
        '</div>';
      return html;
    }
    const merged = mergedTacticsStats();
    const runs = Tactics.normalizeStats(app.tactics.localStats).runs || [];
    return '<div class="tactics-layout"><div class="panel rush-intro">' +
      '<span class="eyebrow">Rush Tático · ' + Math.round(Tactics.RUSH_SECONDS / 60) + ' minutos</span>' +
      '<h2>Resolva o máximo de desafios antes do tempo acabar</h2>' +
      '<p class="club-muted">Um desafio atrás do outro, com dificuldade variada e solução única. Você tem ' + Math.round(Tactics.RUSH_SECONDS / 60) + ' minutos e ' + Tactics.RUSH_LIVES + ' vidas.</p>' +
      '<div class="rush-rules-grid">' +
        '<div class="rush-rule"><strong>' + Tactics.RUSH_BASE[1] + ' / ' + Tactics.RUSH_BASE[2] + ' / ' + Tactics.RUSH_BASE[3] + ' pts</strong><span>Fácil, Médio e Difícil</span></div>' +
        '<div class="rush-rule"><strong>+' + Tactics.RUSH_STREAK_BONUS + ' por sequência</strong><span>até +' + (Tactics.RUSH_STREAK_CAP * Tactics.RUSH_STREAK_BONUS) + ' de bônus</span></div>' +
        '<div class="rush-rule"><strong>' + Tactics.RUSH_LIVES + ' vidas</strong><span>erro ou pulo custa 1 vida</span></div>' +
      '</div>' +
      '<div class="tactics-actions"><button class="btn primary" type="button" data-action="rush-start">Começar Rush Tático</button>' +
      '<button class="btn outline" type="button" data-action="tactics-goto-ranking">Ver ranking</button></div>' +
      tacticsSyncNoteHtml() + '</div>' +
      '<div class="panel tactics-side"><div class="tactics-side-head"><span class="eyebrow">Seus números</span><h2>Recorde: ' + merged.rushBest + ' pts</h2></div>' +
      '<div class="stat-grid"><div class="stat-card"><small>Recorde</small><strong>' + merged.rushBest + '</strong></div>' +
      '<div class="stat-card"><small>Rush jogados</small><strong>' + merged.rushRuns + '</strong></div>' +
      '<div class="stat-card"><small>Desafios resolvidos</small><strong>' + merged.totalSolved + '</strong></div></div>' +
      (runs.length ? '<div class="rush-runs"><h3>Últimas corridas</h3>' + runs.map(function (run) {
        return '<div class="rush-run-row"><span>' + escapeHTML(run.at ? formatDateTime(run.at) : '—') + '</span><strong>' + run.score + ' pts</strong><small>' + run.solved + ' acerto' + (run.solved === 1 ? '' : 's') + '</small></div>';
      }).join('') + '</div>' : '<p class="club-muted">Nenhuma corrida ainda. O placar começa em 0 — experimente!</p>') +
      '</div></div>';
  }

  function tacticsRankingHtml() {
    const t = app.tactics;
    const myNick = app.account.token ? ((app.club.data && app.club.data.profile && app.club.data.profile.nickname) || app.account.nickname) : null;
    let html = '<div class="panel club-panel"><div class="club-panel-head"><div><span class="eyebrow">Ranking de treino</span><h2>Liga da Academia Tática</h2>' +
      '<p class="club-muted">Ordenado pelo recorde no Rush, com desempate por desafios resolvidos e melhor sequência diária. Só aparecem contas com pelo menos um treino registrado.</p></div>' +
      '<div class="club-head-actions"><button class="btn outline sm" type="button" data-action="tactics-refresh-ranking"' + (t.rankingLoading ? ' disabled' : '') + '>Atualizar</button></div></div>';
    if (t.rankingLoading && !t.ranking) return html + '<div class="club-empty"><div class="waiting-pulse"><i></i>Carregando ranking de treino…</div></div></div>';
    if (t.rankingError && !t.ranking) return html + '<div class="club-empty-note">' + escapeHTML(t.rankingError) + '</div></div>';
    const rows = t.ranking || [];
    if (!rows.length) return html + '<div class="club-empty-note">Ainda ninguém pontuou na Academia Tática. Resolva a Tática do Dia ou jogue o Rush para ser o primeiro!</div></div>';
    html += '<div class="table-wrap"><table class="club-table tactics-ranking-table"><thead><tr><th>#</th><th>Jogador</th><th>Recorde Rush</th><th>Rush jogados</th><th>Resolvidos</th><th>Sequência</th><th>Melhor seq.</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      const me = myNick && r.nickname === myNick;
      html += '<tr class="' + (me ? 'me' : '') + '"><td class="rank-cell"><span class="rank-badge rank-' + (r.rank <= 3 ? r.rank : 'n') + '">' + r.rank + '</span></td>' +
        '<td><span class="player-cell"><span class="online-dot' + (r.online ? ' on' : '') + '" title="' + (r.online ? 'Online' : 'Offline') + '"></span>' + profileLinkHtml(r.nickname) + '</span></td>' +
        '<td><strong>' + r.rushBest + '</strong></td><td>' + r.rushRuns + '</td><td>' + r.totalSolved + '</td>' +
        '<td>' + (r.dailyStreak > 0 ? r.dailyStreak + ' dia' + (r.dailyStreak === 1 ? '' : 's') : '—') + '</td>' +
        '<td>' + (r.bestDailyStreak > 0 ? r.bestDailyStreak + ' dia' + (r.bestDailyStreak === 1 ? '' : 's') : '—') + '</td></tr>';
    });
    html += '</tbody></table></div>';
    if (!app.account.token) {
      html += '<p class="tactics-sync-note">Você está como visitante. <button type="button" class="link-btn" data-action="club-login">Entre na sua conta</button> para registrar seus treinos e aparecer no ranking.</p>';
    }
    return html + '</div>';
  }

  function loadTacticsRanking() {
    if (!accountServerAvailable() || app.online.serverOffline) {
      app.tactics.rankingLoading = false;
      app.tactics.rankingError = 'O ranking de treino precisa do servidor. Rode "npm start" e tente novamente.';
      if (app.screen === 'tactics' && app.tactics.tab === 'ranking') renderTactics();
      return;
    }
    if (app.tactics.rankingLoading) { app.tactics.rankingNeedsRefresh = true; return; }
    app.tactics.rankingLoading = true;
    app.tactics.rankingError = null;
    if (app.screen === 'tactics' && app.tactics.tab === 'ranking') renderTactics();
    accountApi('/api/tactics/ranking').then(function (data) {
      app.tactics.rankingLoading = false;
      app.tactics.rankingNeedsRefresh = false;
      if (data && data.ok) { app.tactics.ranking = data.ranking || []; app.tactics.rankingError = null; }
      else app.tactics.rankingError = (data && data.message) || 'Não foi possível carregar o ranking de treino.';
      if (app.screen === 'tactics' && app.tactics.tab === 'ranking') renderTactics();
    }).catch(function () {
      app.tactics.rankingLoading = false;
      app.tactics.rankingError = 'Sem conexão com o servidor.';
      if (app.screen === 'tactics' && app.tactics.tab === 'ranking') renderTactics();
    });
  }

  function renderTactics() {
    $$('#tacticsTabs .tactics-tab').forEach(function (b) {
      const active = b.getAttribute('data-tactics-tab') === app.tactics.tab;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    renderTacticsStatsChip();
    const el = $('#tacticsContent');
    if (!el) return;
    if (app.tactics.tab === 'rush') el.innerHTML = tacticsRushHtml();
    else if (app.tactics.tab === 'ranking') el.innerHTML = tacticsRankingHtml();
    else el.innerHTML = tacticsDailyHtml();
  }

  function setTacticsTab(tab) {
    if (['daily', 'rush', 'ranking'].indexOf(tab) < 0) return;
    Sound.init(); Sound.play('select');
    app.tactics.tab = tab;
    if (tab === 'ranking' && (!app.tactics.ranking || app.tactics.rankingNeedsRefresh)) loadTacticsRanking();
    renderTactics();
  }

  function openTactics(tab) {
    Sound.init(); Sound.play('select');
    if (tab && ['daily', 'rush', 'ranking'].indexOf(tab) >= 0) app.tactics.tab = tab;
    ensureDailyState();
    showScreen('tactics');
    renderTactics();
    window.scrollTo(0, 0);
    if (app.tactics.tab === 'ranking' && (!app.tactics.ranking || app.tactics.rankingNeedsRefresh)) loadTacticsRanking();
  }

  function advanceRushPuzzle() {
    const rush = app.tactics.rush;
    rush.queueIdx += 1;
    if (!rush.queue || !rush.queue.length || rush.queueIdx >= rush.queue.length) {
      rush.queue = Tactics.shufflePuzzles(Tactics.PUZZLES);
      rush.queueIdx = 0;
    }
    rush.current = makePuzzleState(rush.queue[rush.queueIdx]);
  }

  function startRush() {
    Sound.init(); Sound.play('select');
    const rush = app.tactics.rush;
    rush.active = true; rush.finished = false; rush.endedReason = null;
    rush.score = 0; rush.solved = 0; rush.lives = Tactics.RUSH_LIVES; rush.streak = 0;
    rush.deadline = Date.now() + Tactics.RUSH_SECONDS * 1000;
    rush.queue = Tactics.shufflePuzzles(Tactics.PUZZLES);
    rush.queueIdx = 0;
    rush.current = makePuzzleState(rush.queue[0]);
    rush.lastResult = null; rush.flash = null; rush.lastGain = 0;
    app.tactics.tab = 'rush';
    if (app.screen === 'tactics') renderTactics();
  }

  function abortRush() {
    const rush = app.tactics.rush;
    if (!rush) return;
    rush.active = false; rush.finished = false; rush.current = null; rush.lastResult = null; rush.flash = null;
    rush.queue = []; rush.queueIdx = 0; rush.deadline = 0;
  }

  function endRush(reason) {
    const rush = app.tactics.rush;
    if (!rush.active) return;
    rush.active = false;
    rush.finished = true;
    rush.endedReason = reason || 'time';
    rush.current = null;
    const score = Math.max(0, Math.floor(Number(rush.score) || 0));
    const solved = Math.max(0, Math.floor(Number(rush.solved) || 0));
    const res = Tactics.applyRushResult(app.tactics.localStats, score, solved, Date.now());
    app.tactics.localStats = res.stats;
    saveTacticsStats(app.tactics.localStats);
    const result = { score: score, solved: solved, reason: rush.endedReason, newBest: res.newBest, synced: false, serverNewBest: false, pending: false };
    rush.lastResult = result;
    app.tactics.rankingNeedsRefresh = true;
    app.tactics.ranking = null;
    Sound.play(res.newBest ? 'win' : (reason === 'lives' || reason === 'time' ? 'lose' : 'notify'));
    if (app.account.token && accountServerAvailable() && !app.online.serverOffline) {
      result.pending = true;
      submitTactics({ kind: 'rush', score: score, solved: solved }).then(function (data) {
        if (rush.lastResult !== result) return;
        result.pending = false;
        if (data && data.ok) {
          result.synced = true;
          result.serverNewBest = !!data.newBest;
          if (data.tactics) result.rushBest = data.tactics.rushBest;
        }
        if (app.screen === 'tactics' && app.tactics.rush.finished) renderTactics();
      });
    }
    if (app.tactics.tab !== 'rush') {
      toast('Rush Tático encerrado: ' + score + ' ponto' + (score === 1 ? '' : 's') + '.', 'info', 3600);
    }
    if (app.screen === 'tactics') renderTactics();
  }

  function skipRushPuzzle() {
    const rush = app.tactics.rush;
    if (!rush.active || !rush.current) return;
    rush.lives -= 1;
    rush.streak = 0;
    Sound.play('illegal');
    if (rush.lives <= 0) {
      rush.flash = { text: 'Sem vidas!', tone: 'danger' };
      endRush('lives');
      return;
    }
    rush.flash = { text: 'Desafio pulado: −1 vida', tone: 'danger' };
    advanceRushPuzzle();
    renderTactics();
  }

  function updateRushClock() {
    const rush = app.tactics.rush;
    if (!rush.active) return;
    const msLeft = rush.deadline - Date.now();
    if (msLeft <= 0) { endRush('time'); return; }
    const secs = Math.ceil(msLeft / 1000);
    const label = String(Math.floor(secs / 60)).padStart(2, '0') + ':' + String(secs % 60).padStart(2, '0');
    $$('[data-rush-clock]').forEach(function (el) { setText(el, label); });
    $$('[data-rush-clock-wrap]').forEach(function (el) { el.classList.toggle('low', secs <= 20); });
  }

  function onDailySolved(card) {
    const d = app.tactics.daily;
    if (!d || !card) return;
    card.status = 'solved'; card.selected = null; card.prefix = []; card.feedback = '';
    const res = Tactics.applyDailySolve(app.tactics.localStats, d.dateKey, card.key);
    app.tactics.localStats = res.stats;
    saveTacticsStats(app.tactics.localStats);
    if (res.newlySolved || res.firstCompletion) {
      app.progress = Progress.recordTacticsSolve(app.progress, todayKey());
      saveProgress(app.progress);
      renderProgressHome();
    }
    app.tactics.rankingNeedsRefresh = true;
    app.tactics.ranking = null;
    Sound.play('win');
    const streak = Tactics.activeDailyStreak(res.stats.daily, d.dateKey);
    if (res.firstCompletion) toast('Tática do Dia concluída! Sequência de ' + streak + ' dia' + (streak === 1 ? '' : 's') + '.', 'success', 4200);
    else if (res.newlySolved) toast('Desafio resolvido!', 'success', 2400);
    if (app.account.token && accountServerAvailable()) {
      submitTactics({ kind: 'daily', date: d.dateKey, difficulty: card.key }).then(function (data) {
        if (data && data.ok) {
          const stillCard = app.tactics.daily && app.tactics.daily.cards && app.tactics.daily.cards[card.key];
          if (stillCard) stillCard.fromStats = false;
          if (app.screen === 'tactics' && app.tactics.tab === 'daily') renderTacticsStatsChip();
        }
      });
    }
  }

  function onTacticsSquareClick(idx) {
    if (app.screen !== 'tactics') return;
    if (app.tactics.tab === 'daily') {
      const d = ensureDailyState();
      const card = d.cards[d.activeKey];
      if (!card) return;
      const res = handlePuzzleClick(card, idx);
      if (res === 'select' || res === 'deselect') Sound.play('select');
      else if (res === 'progress') Sound.play('move');
      else if (res === 'invalid' || res === 'no-moves') Sound.play('illegal');
      else if (res === 'wrong') {
        card.feedback = 'Essa jogada é legal, mas não é a melhor. Tente outra vez.';
        Sound.play('illegal');
      } else if (res === 'solved') {
        card.feedback = '';
        onDailySolved(card);
        renderTactics();
        return;
      }
      renderTactics();
      return;
    }
    if (app.tactics.tab === 'rush') {
      const rush = app.tactics.rush;
      if (!rush.active || !rush.current) return;
      const st = rush.current;
      const res = handlePuzzleClick(st, idx);
      if (res === 'select' || res === 'deselect') Sound.play('select');
      else if (res === 'progress') Sound.play('move');
      else if (res === 'invalid' || res === 'no-moves') Sound.play('illegal');
      else if (res === 'wrong') {
        rush.lives -= 1;
        rush.streak = 0;
        st.feedback = 'Jogada errada! Você perdeu 1 vida.';
        Sound.play('illegal');
        if (rush.lives <= 0) { rush.flash = { text: 'Sem vidas!', tone: 'danger' }; endRush('lives'); return; }
        rush.flash = { text: 'Vida perdida: −1', tone: 'danger' };
        renderTactics();
        return;
      } else if (res === 'solved') {
        const points = Tactics.rushPoints(st.puzzle.difficulty, rush.streak);
        rush.score += points;
        rush.solved += 1;
        rush.streak += 1;
        rush.lastGain = points;
        rush.flash = { text: 'Acerto! +' + points + ' pontos', tone: 'success' };
        Sound.play('notify');
        advanceRushPuzzle();
        renderTactics();
        return;
      }
      renderTactics();
    }
  }

  // ------------------------------------------------------------------ perfil público e conquistas
  function achievementsGridHtml(list) {
    return '<div class="badge-grid">' + (list || []).map(function (b) {
      const prog = b.progress || { current: 0, target: 1 };
      const pct = Math.max(0, Math.min(100, Math.round((Number(prog.current) || 0) / Math.max(1, Number(prog.target) || 1) * 100)));
      return '<div class="achievement-card ' + (b.unlocked ? 'unlocked' : 'locked') + '">' +
        '<span class="achievement-icon" aria-hidden="true">' + escapeHTML(b.icon || '★') + '</span>' +
        '<div class="achievement-body"><strong>' + escapeHTML(b.title) + '</strong><small>' + escapeHTML(b.desc) + '</small>' +
        '<div class="achievement-meter"><span style="width:' + (b.unlocked ? 100 : pct) + '%"></span></div>' +
        '<em>' + (b.unlocked ? 'Desbloqueada' : escapeHTML(String(prog.current)) + ' / ' + escapeHTML(String(prog.target))) + '</em></div>' +
        '<span class="achievement-check" aria-hidden="true">' + (b.unlocked ? '✓' : '·') + '</span></div>';
    }).join('') + '</div>';
  }

  function profileModalHtml() {
    const pv = app.profileView;
    const nick = pv.nick || '';
    const headClose = '<button class="icon-close" type="button" data-modal-close aria-label="Fechar perfil">×</button>';
    if (!pv.data) {
      const head = '<div class="modal-head"><div><span class="eyebrow">Perfil público</span><h2>' + escapeHTML(nick) + '</h2></div>' + headClose + '</div>';
      if (pv.error) {
        return head + '<p class="modal-lead">' + escapeHTML(pv.error) + '</p>' +
          '<div class="modal-actions"><button class="btn outline" type="button" data-action="profile-retry" data-nickname="' + escapeHTML(nick) + '">Tentar novamente</button>' +
          '<button class="btn primary" type="button" data-modal-close>Fechar</button></div>';
      }
      return head + '<div class="club-empty"><div class="waiting-pulse"><i></i>Carregando perfil de ' + escapeHTML(nick) + '…</div></div>';
    }
    const data = pv.data, p = data.profile, st = p.stats, sea = p.season, t = p.tactics;
    const ach = Array.isArray(p.achievements) ? p.achievements : [];
    const unlockedCount = ach.filter(function (b) { return b.unlocked; }).length;
    const relation = data.relation || 'none';
    const upd = pv.loading ? ' <span class="profile-updating">atualizando…</span>' : '';
    let html = '<div class="modal-head"><div><span class="eyebrow">Perfil público' + upd + '</span><h2>' + escapeHTML(p.nickname) + '</h2></div>' + headClose + '</div>';
    html += '<div class="profile-hero"><span class="profile-avatar" aria-hidden="true">' + escapeHTML((p.nickname || '?').slice(0, 1).toUpperCase()) + '</span>' +
      '<div class="profile-hero-meta"><div class="profile-hero-name"><strong>' + escapeHTML(p.nickname) + '</strong>' +
      (p.title ? '<span class="club-title-tag">' + escapeHTML(p.title) + '</span>' : '') +
      '<span class="profile-presence"><span class="online-dot' + (p.online ? ' on' : '') + '"></span>' + (p.online ? 'Online' : 'Offline') + '</span></div>' +
      '<small>Membro desde ' + escapeHTML(formatDateOnly(p.createdAt)) + ' · ELO ' + p.rating + ' (pico ' + p.peakRating + ')' + (p.rank ? ' · #' + p.rank + ' no ranking' : '') + '</small>' +
      '<small>' + escapeHTML(sea.name) + ' · ' + sea.points + ' pts · ' + sea.games + ' jogos</small></div></div>';
    html += '<div class="profile-relation-actions">';
    if (relation === 'self') {
      html += '<button class="btn primary sm" type="button" data-action="profile-open-club">Abrir meu perfil no clube</button>' +
        '<button class="btn outline sm" type="button" data-action="profile-open-tactics">Academia Tática</button>';
    } else if (relation === 'friend') {
      html += '<button class="btn primary sm" type="button" data-action="profile-challenge" data-nickname="' + escapeHTML(p.nickname) + '"' + (p.online ? '' : ' disabled title="Jogador offline"') + '>Desafiar para partida</button>' +
        '<button class="btn ghost sm" type="button" data-action="profile-remove-friend" data-nickname="' + escapeHTML(p.nickname) + '">Remover amigo</button>';
    } else if (relation === 'incoming') {
      html += '<button class="btn primary sm" type="button" data-action="profile-accept-friend" data-nickname="' + escapeHTML(p.nickname) + '">Aceitar pedido de amizade</button>' +
        '<button class="btn ghost sm" type="button" data-action="profile-decline-friend" data-nickname="' + escapeHTML(p.nickname) + '">Recusar</button>';
    } else if (relation === 'outgoing') {
      html += '<span class="profile-relation-tag">Pedido de amizade enviado</span>';
    } else {
      html += '<button class="btn primary sm" type="button" data-action="profile-add-friend" data-nickname="' + escapeHTML(p.nickname) + '">Adicionar amigo</button>';
    }
    html += '</div>';
    const cards = [
      ['ELO', p.rating], ['Pico de ELO', p.peakRating], ['Posição', p.rank ? '#' + p.rank : '—'],
      ['Partidas', st.games], ['Vitórias', st.wins], ['Derrotas', st.losses], ['Empates', st.draws], ['Aproveitamento', st.winRate + '%'],
      ['Sequência', st.currentStreak + ' vit.'], ['Melhor sequência', st.bestStreak], ['Torneios ganhos', st.tournamentsWon], ['Amigos', p.friendsCount != null ? p.friendsCount : '—']
    ];
    html += '<div class="stat-grid">' + cards.map(function (c) {
      return '<div class="stat-card"><small>' + escapeHTML(c[0]) + '</small><strong>' + escapeHTML(String(c[1])) + '</strong></div>';
    }).join('') + '</div>';
    html += '<div class="profile-columns"><div class="profile-col"><div class="panel club-panel profile-panel">' +
      '<div class="club-panel-head"><div><span class="eyebrow">Conquistas</span><h3>' + unlockedCount + ' de ' + ach.length + ' desbloqueadas</h3></div></div>' +
      achievementsGridHtml(ach) + '</div></div>';
    html += '<div class="profile-col"><div class="panel club-panel profile-panel">' +
      '<div class="club-panel-head"><div><span class="eyebrow">Academia Tática</span><h3>' + (t ? t.totalSolved : 0) + ' desafios resolvidos</h3></div></div>' +
      '<div class="stat-grid">' +
        '<div class="stat-card"><small>Recorde Rush</small><strong>' + (t ? t.rushBest : 0) + '</strong></div>' +
        '<div class="stat-card"><small>Sequência diária</small><strong>' + (t ? t.dailyStreak : 0) + '</strong></div>' +
        '<div class="stat-card"><small>Melhor sequência</small><strong>' + (t ? t.bestDailyStreak : 0) + '</strong></div>' +
        '<div class="stat-card"><small>Dias completos</small><strong>' + (t ? t.dailySolvedDays : 0) + '</strong></div>' +
      '</div>';
    if (p.honors && p.honors.length) {
      html += '<div class="honors-list"><h3>Honras</h3>' + p.honors.slice(0, 4).map(function (h) {
        return '<div class="honor-row"><span aria-hidden="true">♛</span><div><strong>' + escapeHTML(h.label) + '</strong><small>' + escapeHTML(formatDateOnly(h.at)) + '</small></div></div>';
      }).join('') + '</div>';
    }
    if (t && Array.isArray(t.runs) && t.runs.length) {
      html += '<div class="rush-runs"><h3>Últimos Rushes</h3>' + t.runs.map(function (run) {
        return '<div class="rush-run-row"><span>' + escapeHTML(run.at ? formatDateTime(run.at) : '—') + '</span><strong>' + run.score + ' pts</strong><small>' + run.solved + ' acerto' + (run.solved === 1 ? '' : 's') + '</small></div>';
      }).join('') + '</div>';
    }
    html += '</div></div></div>';
    const hist = data.history || [];
    if (hist.length) {
      html += '<div class="panel club-panel profile-panel profile-history"><div class="club-panel-head"><div><span class="eyebrow">Histórico</span><h3>Partidas recentes</h3></div></div>' +
        '<div class="table-wrap"><table class="club-table history-table"><thead><tr><th>Quando</th><th>Modo</th><th>Adversário</th><th>Resultado</th><th>ELO</th></tr></thead><tbody>' +
        hist.slice(0, 8).map(function (h) {
          const resultClass = h.result === 'win' ? 'res-win' : h.result === 'loss' ? 'res-loss' : 'res-draw';
          const delta = Number(h.ratingChange) || 0;
          const deltaTxt = h.rated ? ((delta > 0 ? '+' : '') + delta) : '—';
          return '<tr><td class="nowrap">' + escapeHTML(formatDateTime(h.at)) + '</td><td>' + escapeHTML(MODE_LABELS[h.mode] || 'Online') + '</td><td>' + escapeHTML(h.opponent || 'Adversário') + '</td>' +
            '<td><span class="result-pill ' + resultClass + '">' + escapeHTML(RESULT_LABELS[h.result] || h.result || '—') + '</span></td>' +
            '<td class="' + (delta > 0 ? 'delta-up' : delta < 0 ? 'delta-down' : '') + '">' + escapeHTML(deltaTxt) + '</td></tr>';
        }).join('') + '</tbody></table></div></div>';
    }
    return html;
  }

  function updateProfileModal() {
    const root = $('#modalRoot');
    if (!root || !app.modal || app.modal.kind !== 'profile') return;
    const card = root.querySelector('.modal-card');
    if (card) card.innerHTML = profileModalHtml();
  }

  function loadProfile(nick) {
    const name = String(nick || '').trim();
    if (!name) return;
    if (!app.profileView || app.profileView.nick !== name) {
      app.profileView = { nick: name, loading: true, data: null, error: null };
    }
    const pv = app.profileView;
    pv.loading = true; pv.error = null;
    if (pv.data) updateProfileModal();
    if (!accountServerAvailable() || app.online.serverOffline) {
      pv.loading = false;
      if (!pv.data) pv.error = 'O perfil público precisa do servidor. Rode "npm start" e tente novamente.';
      updateProfileModal();
      return;
    }
    const headers = {};
    if (app.account.token) headers.Authorization = 'Bearer ' + app.account.token;
    fetch(apiPath('/api/profile?nick=' + encodeURIComponent(name)), { method: 'GET', headers: headers })
      .then(function (r) { return r.json().catch(function () { return { ok: false, message: 'Resposta inválida do servidor.' }; }); })
      .then(function (data) {
        if (app.profileView !== pv || pv.nick !== name) return;
        pv.loading = false;
        if (data && data.ok) { pv.data = data; pv.error = null; }
        else { pv.error = (data && data.message) || 'Não foi possível carregar o perfil.'; }
        updateProfileModal();
      })
      .catch(function () {
        if (app.profileView !== pv || pv.nick !== name) return;
        pv.loading = false;
        if (!pv.data) pv.error = 'Sem conexão com o servidor.';
        updateProfileModal();
      });
  }

  function openProfileModal(nick) {
    const name = String(nick || '').trim();
    if (!name) return;
    Sound.init(); Sound.play('select');
    const prev = app.profileView && app.profileView.data && app.profileView.data.profile && app.profileView.data.profile.nickname === name ? app.profileView.data : null;
    app.profileView = { nick: name, loading: true, data: prev, error: null };
    openModal(profileModalHtml(), { label: 'Perfil de ' + name, cardClass: 'profile-modal-card' });
    if (app.modal) app.modal.kind = 'profile';
    loadProfile(name);
  }

  function reloadProfileModal() {
    if (app.modal && app.modal.kind === 'profile' && app.profileView && app.profileView.nick) loadProfile(app.profileView.nick);
  }

  // ------------------------------------------------------------------ ações
  function askResign() {
    if (app.mode === 'online' && app.online.spectating) return;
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
      case 'go-home':
        closeModal(false);
        if (app.mode === 'online' && app.online.spectating) resetOnlineClientState(true);
        exitToHome();
        break;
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
      case 'open-profile': openProfileModal(el.dataset.nickname || ''); break;
      case 'profile-retry': {
        const nick = el.dataset.nickname || (app.profileView && app.profileView.nick) || '';
        if (!nick) break;
        app.profileView.loading = true; app.profileView.error = null;
        updateProfileModal();
        loadProfile(nick);
        break;
      }
      case 'profile-add-friend': {
        const nick = el.dataset.nickname || '';
        if (!app.account.token) {
          closeModal(false);
          showAccountModal({ mode: 'login', note: 'Entre na sua conta para adicionar amigos.' });
          break;
        }
        postClub('/api/friends/request', { nickname: nick }).then(function () { reloadProfileModal(); });
        break;
      }
      case 'profile-accept-friend':
        postClub('/api/friends/respond', { nickname: el.dataset.nickname || '', accept: true }).then(function () { reloadProfileModal(); });
        break;
      case 'profile-decline-friend':
        postClub('/api/friends/respond', { nickname: el.dataset.nickname || '', accept: false }).then(function () { reloadProfileModal(); });
        break;
      case 'profile-remove-friend': {
        const nick = el.dataset.nickname || '';
        showConfirm({
          eyebrow: 'Amigos', title: 'Remover ' + nick + ' dos amigos?',
          text: 'Os desafios pendentes entre vocês serão cancelados.',
          confirmLabel: 'Remover', cancelLabel: 'Cancelar', danger: true,
          onConfirm: function () { postClub('/api/friends/remove', { nickname: nick }).then(function () { openProfileModal(nick); }); }
        });
        break;
      }
      case 'profile-challenge':
        closeModal(false);
        Sound.init();
        sendChallengeTo(el.dataset.nickname || '');
        break;
      case 'profile-open-club': closeModal(false); openClub('profile'); break;
      case 'profile-open-tactics': closeModal(false); openTactics(); break;
      case 'open-tactics': closeModal(false); openTactics(); break;
      case 'tactics-pick': {
        const d = ensureDailyState();
        const key = el.dataset.key || '';
        if (d.cards[key]) { Sound.init(); Sound.play('select'); d.activeKey = key; renderTactics(); }
        break;
      }
      case 'tactics-hint': {
        const d = ensureDailyState();
        const c = d.cards[d.activeKey];
        if (c && !c.hintShown) { c.hintShown = true; Sound.init(); Sound.play('select'); renderTactics(); }
        break;
      }
      case 'tactics-reveal': {
        const d = ensureDailyState();
        const c = d.cards[d.activeKey];
        if (c && c.status !== 'solved' && !c.revealed) {
          c.revealed = true; c.selected = null; c.prefix = []; c.feedback = '';
          Sound.init(); Sound.play('select'); renderTactics();
        }
        break;
      }
      case 'tactics-next': {
        const d = ensureDailyState();
        const idx = d.order.indexOf(d.activeKey);
        let nextKey = null;
        for (let i = 1; i <= d.order.length; i++) {
          const k = d.order[(idx + i) % d.order.length];
          if (d.cards[k] && d.cards[k].status !== 'solved') { nextKey = k; break; }
        }
        if (nextKey) { d.activeKey = nextKey; Sound.init(); Sound.play('select'); renderTactics(); }
        break;
      }
      case 'rush-start': startRush(); break;
      case 'rush-skip': skipRushPuzzle(); break;
      case 'rush-quit': endRush('quit'); break;
      case 'tactics-goto-daily': setTacticsTab('daily'); break;
      case 'tactics-goto-rush': setTacticsTab('rush'); break;
      case 'tactics-goto-ranking': setTacticsTab('ranking'); break;
      case 'tactics-refresh-ranking': loadTacticsRanking(); break;
      case 'learn-start': {
        const id = el.dataset.lesson || app.lessons.lastLessonId || Lessons.LESSONS[0].id;
        Sound.init(); Sound.play('select');
        if (app.screen !== 'learn') showScreen('learn');
        startLesson(id);
        if (window.scrollTo) window.scrollTo(0, 0);
        break;
      }
      case 'learn-hint': {
        const st = app.lessons.st;
        if (st && st.status !== 'solved' && !st.revealed) { st.hintShown = true; Sound.init(); Sound.play('select'); renderLearn(); }
        break;
      }
      case 'learn-reveal': {
        const st = app.lessons.st;
        if (st && st.status !== 'solved' && !st.revealed) {
          st.revealed = true; st.status = 'solved'; st.selected = null; st.prefix = []; st.feedback = '';
          st.solvedPath = (st.solutionPaths && st.solutionPaths[0]) ? st.solutionPaths[0].slice() : [];
          Sound.play('select'); renderLearn();
        }
        break;
      }
      case 'learn-reset': {
        if (app.lessons.lesson) { loadLessonStep(); renderLearn(); }
        break;
      }
      case 'learn-next': {
        const lesson = app.lessons.lesson;
        if (lesson && app.lessons.stepIndex < lesson.steps.length - 1) {
          app.lessons.stepIndex += 1; loadLessonStep(); renderLearn();
        }
        break;
      }
      case 'learn-step': {
        const lesson = app.lessons.lesson;
        const i = Number(el.dataset.step);
        if (lesson && Number.isInteger(i) && i >= 0 && i < lesson.steps.length) {
          app.lessons.stepIndex = i; loadLessonStep(); renderLearn();
        }
        break;
      }
      case 'appearance-theme': {
        const theme = el.getAttribute('data-theme') || '';
        if (BOARD_THEMES.indexOf(theme) >= 0) { Sound.init(); Sound.play('select'); setBoardTheme(theme); }
        break;
      }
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
    if (modalRoot) modalRoot.addEventListener('change', function (e) {
      const cb = e.target.closest ? e.target.closest('[data-coords-toggle]') : null;
      if (!cb) return;
      Sound.init(); Sound.play('select');
      setShowCoords(!!cb.checked);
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
    on('#btnAppearanceGame', 'click', openAppearanceModal);
    on('#chatForm', 'submit', function (e) {
      e.preventDefault();
      const input = $('#chatInput');
      if (!input) return;
      sendChat(input.value);
      input.value = '';
      input.focus();
    });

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

  function handleStartAction() {
    let acao = '';
    try { acao = new URLSearchParams(location.search).get('acao') || ''; } catch (e) { acao = ''; }
    if (!acao) return false;
    if (acao === 'cpu') { startCpuGame(); return true; }
    if (acao === 'local') { startLocalGame(); return true; }
    if (acao === 'tatica' || acao === 'tactics') { openTactics(); return true; }
    if (acao === 'aprender' || acao === 'learn') { openLearn(); return true; }
    return false;
  }

  function init() {
    Sound.setEnabled(settings.sound);
    updateSoundUI();
    updateHomeSettingsUI();
    applyAppearance();
    renderAccountUI();
    buildHeroBoard();
    bindHomeEvents();
    bindGameEvents();
    renderProgressHome();
    registerPWA();
    checkServerAvailability();
    restoreAccountSession();
    updateQueueUI();
    if (!handleAutoJoin()) handleStartAction();

    // relógios e avisos dependentes de tempo
    setInterval(function () {
      if (app.queue.queued) {
        const secs = Math.max(0, Math.floor((Date.now() - app.queue.since) / 1000));
        const label = String(Math.floor(secs / 60)).padStart(2, '0') + ':' + String(secs % 60).padStart(2, '0');
        $$('[data-queue-elapsed]').forEach(function (el) { setText(el, label); });
      }
      if (app.tactics.rush.active) updateRushClock();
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
