/* ==========================================================================
   Damas Brasil — Progresso local do jogador (desempenho, histórico, missões
   diárias, ofensiva e conquistas). Tudo fica no navegador (localStorage), sem
   precisar de conta. Funções puras: funciona no navegador e no Node.
   ========================================================================== */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.DamasProgress = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MAX_HISTORY = 25;
  var LEVEL_NAMES = { easy: 'Fácil', medium: 'Médio', hard: 'Difícil', master: 'Mestre', coach: 'Treinador' };
  var MODE_NAMES = { cpu: 'CPU', local: 'Local', online: 'Online' };
  var RESULT_NAMES = { win: 'Vitória', loss: 'Derrota', draw: 'Empate' };

  function pad2(n) { return String(n).padStart(2, '0'); }

  function dateKey(date) {
    var d = date instanceof Date ? date : new Date(date == null ? Date.now() : date);
    if (isNaN(d.getTime())) return '1970-01-01';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function shiftDateKey(key, days) {
    if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
    var y = Number(key.slice(0, 4)), m = Number(key.slice(5, 7)), d = Number(key.slice(8, 10));
    var dt = new Date(Date.UTC(y, m - 1, d + (Number(days) || 0)));
    return dt.getUTCFullYear() + '-' + pad2(dt.getUTCMonth() + 1) + '-' + pad2(dt.getUTCDate());
  }

  function nonNegInt(v) {
    var n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }

  function emptyProgress() {
    return {
      stats: {
        games: 0, wins: 0, losses: 0, draws: 0,
        onlineGames: 0, cpuGames: 0, localGames: 0, tacticsSolved: 0,
        streak: 0, bestStreak: 0, lastPlayedDate: null,
        byLevel: { easy: { games: 0, wins: 0 }, medium: { games: 0, wins: 0 }, hard: { games: 0, wins: 0 }, master: { games: 0, wins: 0 }, coach: { games: 0, wins: 0 } }
      },
      missions: { dateKey: null, online: 0, cpuWins: 0, tacticsSolved: 0 },
      history: []
    };
  }

  function normalizeLevels(raw) {
    var out = {};
    ['easy', 'medium', 'hard', 'master', 'coach'].forEach(function (key) {
      var src = raw && raw[key] && typeof raw[key] === 'object' ? raw[key] : {};
      out[key] = { games: nonNegInt(src.games), wins: nonNegInt(src.wins) };
    });
    return out;
  }

  function normalizeHistory(raw) {
    if (!Array.isArray(raw)) return [];
    var out = [];
    for (var i = 0; i < raw.length && out.length < MAX_HISTORY; i++) {
      var h = raw[i];
      if (!h || typeof h !== 'object') continue;
      var mode = h.mode === 'cpu' || h.mode === 'local' || h.mode === 'online' ? h.mode : 'local';
      var result = h.result === 'win' || h.result === 'loss' || h.result === 'draw' ? h.result : 'draw';
      out.push({
        mode: mode, result: result,
        level: LEVEL_NAMES[h.level] ? h.level : null,
        opponent: typeof h.opponent === 'string' ? h.opponent.slice(0, 40) : '',
        moves: nonNegInt(h.moves),
        rated: !!h.rated,
        at: Number.isFinite(Number(h.at)) ? Number(h.at) : Date.now()
      });
    }
    return out;
  }

  function normalizeProgress(raw) {
    var base = emptyProgress();
    if (!raw || typeof raw !== 'object') return base;
    var s = raw.stats && typeof raw.stats === 'object' ? raw.stats : {};
    var st = base.stats;
    st.games = nonNegInt(s.games);
    st.wins = Math.min(st.games, nonNegInt(s.wins));
    st.losses = Math.min(st.games - st.wins, nonNegInt(s.losses));
    st.draws = Math.min(st.games - st.wins - st.losses, nonNegInt(s.draws));
    st.onlineGames = nonNegInt(s.onlineGames);
    st.cpuGames = nonNegInt(s.cpuGames);
    st.localGames = nonNegInt(s.localGames);
    st.tacticsSolved = nonNegInt(s.tacticsSolved);
    st.bestStreak = nonNegInt(s.bestStreak);
    st.lastPlayedDate = typeof s.lastPlayedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.lastPlayedDate) ? s.lastPlayedDate : null;
    st.streak = st.lastPlayedDate ? Math.max(1, nonNegInt(s.streak)) : 0;
    if (st.bestStreak < st.streak) st.bestStreak = st.streak;
    st.byLevel = normalizeLevels(s.byLevel);
    var m = raw.missions && typeof raw.missions === 'object' ? raw.missions : {};
    base.missions = {
      dateKey: typeof m.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(m.dateKey) ? m.dateKey : null,
      online: nonNegInt(m.online),
      cpuWins: nonNegInt(m.cpuWins),
      tacticsSolved: nonNegInt(m.tacticsSolved)
    };
    base.history = normalizeHistory(raw.history);
    return base;
  }

  function ensureDay(progress, key) {
    var p = progress || emptyProgress();
    var day = typeof key === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : dateKey();
    if (p.missions.dateKey !== day) {
      // só reinicia quando o dia avança (não apaga o dia atual ao registrar partida antiga)
      if (!p.missions.dateKey || day > p.missions.dateKey) {
        p.missions = { dateKey: day, online: 0, cpuWins: 0, tacticsSolved: 0 };
      }
    }
    return p;
  }

  function recordGame(progress, game) {
    var p = normalizeProgress(progress);
    var g = game && typeof game === 'object' ? game : {};
    var mode = g.mode === 'online' || g.mode === 'cpu' ? g.mode : 'local';
    var result = g.result === 'win' || g.result === 'loss' ? g.result : 'draw';
    var level = mode === 'cpu' && LEVEL_NAMES[g.level] ? g.level : null;
    var at = Number.isFinite(Number(g.at)) ? Number(g.at) : Date.now();
    var day = typeof g.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(g.dateKey) ? g.dateKey : dateKey(at);
    var st = p.stats;
    st.games += 1;
    // Partidas locais (dois jogadores no mesmo aparelho) contam no histórico e na
    // ofensiva, mas não entram como vitória/derrota pessoal.
    if (mode !== 'local') {
      if (result === 'win') st.wins += 1;
      else if (result === 'loss') st.losses += 1;
      else st.draws += 1;
    }
    if (mode === 'online') { st.onlineGames += 1; ensureDay(p, day); if (day === p.missions.dateKey) p.missions.online += 1; }
    else if (mode === 'cpu') {
      st.cpuGames += 1;
      if (level) { st.byLevel[level].games += 1; if (result === 'win') st.byLevel[level].wins += 1; }
      ensureDay(p, day);
      if (day === p.missions.dateKey && result === 'win') p.missions.cpuWins += 1;
    } else {
      st.localGames += 1;
      ensureDay(p, day);
    }
    // ofensiva: dias seguidos com pelo menos uma partida concluída
    if (!st.lastPlayedDate || day > st.lastPlayedDate) {
      if (st.lastPlayedDate && shiftDateKey(st.lastPlayedDate, 1) === day) st.streak += 1;
      else st.streak = 1;
      st.lastPlayedDate = day;
    } else if (day === st.lastPlayedDate && st.streak < 1) {
      st.streak = 1;
    }
    if (st.streak > st.bestStreak) st.bestStreak = st.streak;
    p.history.unshift({
      mode: mode, result: result, level: level,
      opponent: typeof g.opponent === 'string' ? g.opponent.slice(0, 40) : '',
      moves: nonNegInt(g.moves), rated: !!g.rated, at: at
    });
    if (p.history.length > MAX_HISTORY) p.history.length = MAX_HISTORY;
    return p;
  }

  function recordTacticsSolve(progress, day) {
    var p = normalizeProgress(progress);
    var key = typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : dateKey();
    ensureDay(p, key);
    p.stats.tacticsSolved += 1;
    if (key === p.missions.dateKey) p.missions.tacticsSolved += 1;
    return p;
  }

  function missions(progress, day) {
    var p = ensureDay(normalizeProgress(progress), day || dateKey());
    var m = p.missions;
    var items = [
      { key: 'online', title: 'Jogue 1 partida online', desc: 'Crie ou entre numa sala, ou dispute uma ranqueada.', done: m.online >= 1, count: m.online, goal: 1, xp: 40 },
      { key: 'cpuWin', title: 'Vença a CPU', desc: 'Ganhe uma partida contra o computador em qualquer nível.', done: m.cpuWins >= 1, count: m.cpuWins, goal: 1, xp: 30 },
      { key: 'tactics', title: 'Resolva 3 desafios da Tática do Dia', desc: 'Acerte três puzzles na Academia Tática.', done: m.tacticsSolved >= 3, count: m.tacticsSolved, goal: 3, xp: 30 }
    ];
    var done = items.filter(function (it) { return it.done; }).length;
    return { dateKey: p.missions.dateKey, items: items, done: done, total: items.length };
  }

  function achievements(progress) {
    var p = normalizeProgress(progress);
    var st = p.stats;
    var list = [
      { id: 'first-game', title: 'Primeira partida', desc: 'Conclua uma partida no tabuleiro.', unlocked: st.games >= 1 },
      { id: 'first-win', title: 'Primeira vitória', desc: 'Ganhe uma partida (contra a CPU, online ou local).', unlocked: st.wins >= 1 },
      { id: 'ten-games', title: 'Ritmo de jogo', desc: 'Conclua 10 partidas.', unlocked: st.games >= 10 },
      { id: 'online-5', title: 'Visitante frequente', desc: 'Jogue 5 partidas online.', unlocked: st.onlineGames >= 5 },
      { id: 'cpu-master', title: 'Derrubou o Mestre', desc: 'Vença a CPU no nível Mestre.', unlocked: st.byLevel.master.wins >= 1 },
      { id: 'streak-3', title: 'Em chamas', desc: 'Jogue em 3 dias seguidos.', unlocked: st.bestStreak >= 3 },
      { id: 'tactics-10', title: 'Olho tático', desc: 'Resolva 10 desafios da Tática do Dia.', unlocked: st.tacticsSolved >= 10 },
      { id: 'tactics-50', title: 'Mestre da tática', desc: 'Resolva 50 desafios da Tática do Dia.', unlocked: st.tacticsSolved >= 50 }
    ];
    return list;
  }

  return {
    MAX_HISTORY: MAX_HISTORY,
    LEVEL_NAMES: LEVEL_NAMES,
    MODE_NAMES: MODE_NAMES,
    RESULT_NAMES: RESULT_NAMES,
    dateKey: dateKey,
    shiftDateKey: shiftDateKey,
    emptyProgress: emptyProgress,
    normalizeProgress: normalizeProgress,
    ensureDay: ensureDay,
    recordGame: recordGame,
    recordTacticsSolve: recordTacticsSolve,
    missions: missions,
    achievements: achievements
  };
});
