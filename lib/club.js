/*
 * Damas Brasil — núcleo do clube: ELO, estatísticas, temporadas e ranking.
 * Funções puras (sem I/O) usadas pelo server.js e pelos testes.
 */
'use strict';

const START_RATING = 1200;
const MIN_RATING = 100;
const MAX_HISTORY = 100;
const MAX_HONORS = 10;
const SEASON_MONTHS = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];

function clampRating(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback == null ? START_RATING : fallback;
  return Math.max(MIN_RATING, Math.round(n));
}

function expectedScore(ratingA, ratingB) {
  return 1 / (1 + Math.pow(10, ((Number(ratingB) || START_RATING) - (Number(ratingA) || START_RATING)) / 400));
}

function kFactor(rating, games) {
  const g = Number(games) || 0;
  if (g < 10) return 40;
  if (Number(rating) >= 1800) return 20;
  return 32;
}

// Retorna a variação (inteira) do jogador A; o jogador B recebe o valor oposto.
function eloDelta(ratingA, ratingB, scoreA, gamesA) {
  const ra = clampRating(ratingA);
  const rb = clampRating(ratingB);
  const score = Math.max(0, Math.min(1, Number(scoreA)));
  if (!Number.isFinite(score)) return 0;
  const k = kFactor(ra, gamesA);
  let delta = Math.round(k * (score - expectedScore(ra, rb)));
  if (ra + delta < MIN_RATING) delta = MIN_RATING - ra;
  return delta === 0 ? 0 : delta;
}

function winRate(wins, games) {
  const g = Number(games) || 0;
  if (g <= 0) return 0;
  return Math.round(((Number(wins) || 0) / g) * 1000) / 10;
}

function emptyStats() {
  return { games: 0, wins: 0, losses: 0, draws: 0, currentStreak: 0, bestStreak: 0, tournamentsWon: 0, lastPlayedAt: null };
}

function emptySeasonStats() {
  return { points: 0, games: 0, wins: 0, losses: 0, draws: 0 };
}

// ------------------------------------------------------------------ academia tática
const TACTICS_DIFFICULTIES = ['easy', 'medium', 'hard'];
const MAX_TACTICS_DAYS = 400;
const MAX_TACTICS_RUNS = 10;
const MAX_RUSH_SCORE = 100000;
const MAX_RUSH_SOLVED = 500;

function pad2(n) { return String(n).padStart(2, '0'); }

function utcDateKey(ts) {
  const d = ts instanceof Date ? ts : new Date(ts == null ? Date.now() : ts);
  if (isNaN(d.getTime())) return '1970-01-01';
  return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
}

function isDateKey(key) {
  if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const y = Number(key.slice(0, 4)), m = Number(key.slice(5, 7)), d = Number(key.slice(8, 10));
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function dayNumber(key) {
  const y = Number(key.slice(0, 4)), m = Number(key.slice(5, 7)), d = Number(key.slice(8, 10));
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}

function shiftDateKey(key, days) {
  if (!isDateKey(key)) return null;
  const y = Number(key.slice(0, 4)), m = Number(key.slice(5, 7)), d = Number(key.slice(8, 10));
  return utcDateKey(new Date(Date.UTC(y, m - 1, d + (Number(days) || 0))));
}

function streakEndingAt(daily, dateKey) {
  if (!daily || typeof daily !== 'object' || !isDateKey(dateKey)) return 0;
  let count = 0;
  let cur = dateKey;
  while (cur && daily[cur]) {
    count++;
    cur = shiftDateKey(cur, -1);
  }
  return count;
}

function activeStreakFor(daily, todayKey) {
  if (!daily || typeof daily !== 'object' || !isDateKey(todayKey)) return 0;
  if (daily[todayKey]) return streakEndingAt(daily, todayKey);
  const prev = shiftDateKey(todayKey, -1);
  return prev && daily[prev] ? streakEndingAt(daily, prev) : 0;
}

function bestStreakFromDaily(daily) {
  if (!daily || typeof daily !== 'object') return 0;
  const keys = Object.keys(daily).filter(function (k) { return isDateKey(k) && daily[k]; }).sort();
  let best = 0;
  let run = 0;
  let prev = null;
  keys.forEach(function (k) {
    if (prev && shiftDateKey(prev, 1) === k) run++;
    else run = 1;
    if (run > best) best = run;
    prev = k;
  });
  return best;
}

function cleanCount(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function emptyTactics() {
  return {
    totalSolved: 0,
    rushBest: 0,
    rushBestAt: null,
    rushRuns: 0,
    daily: {},
    dailyProgress: {},
    dailyStreak: 0,
    bestDailyStreak: 0,
    runs: []
  };
}

function ensureTactics(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const t = emptyTactics();
  t.totalSolved = cleanCount(src.totalSolved);
  t.rushBest = cleanCount(src.rushBest);
  t.rushRuns = cleanCount(src.rushRuns);
  const bestAt = Number(src.rushBestAt);
  t.rushBestAt = Number.isFinite(bestAt) && bestAt > 0 ? bestAt : null;

  if (src.daily && typeof src.daily === 'object' && !Array.isArray(src.daily)) {
    Object.keys(src.daily).forEach(function (k) {
      if (isDateKey(k) && src.daily[k]) t.daily[k] = true;
    });
  }
  if (src.dailyProgress && typeof src.dailyProgress === 'object' && !Array.isArray(src.dailyProgress)) {
    Object.keys(src.dailyProgress).forEach(function (k) {
      const p = src.dailyProgress[k];
      if (!isDateKey(k) || !p || typeof p !== 'object' || Array.isArray(p)) return;
      const clean = {};
      TACTICS_DIFFICULTIES.forEach(function (d) { if (p[d]) clean[d] = true; });
      const solvedCount = Object.keys(clean).length;
      if (!solvedCount) return;
      t.dailyProgress[k] = clean;
      if (solvedCount === TACTICS_DIFFICULTIES.length) t.daily[k] = true;
    });
  }
  Object.keys(t.daily).forEach(function (k) {
    const p = t.dailyProgress[k] || {};
    TACTICS_DIFFICULTIES.forEach(function (d) { p[d] = true; });
    t.dailyProgress[k] = p;
  });
  const dates = Array.from(new Set(Object.keys(t.daily).concat(Object.keys(t.dailyProgress)))).sort();
  while (dates.length > MAX_TACTICS_DAYS) {
    const old = dates.shift();
    delete t.daily[old];
    delete t.dailyProgress[old];
  }
  t.bestDailyStreak = Math.max(cleanCount(src.bestDailyStreak), bestStreakFromDaily(t.daily));
  t.dailyStreak = cleanCount(src.dailyStreak);
  if (Array.isArray(src.runs)) {
    t.runs = src.runs.filter(function (r) { return r && typeof r === 'object' && !Array.isArray(r); })
      .slice(0, MAX_TACTICS_RUNS)
      .map(function (r) {
        const at = Number(r.at);
        return {
          at: Number.isFinite(at) && at > 0 ? at : null,
          score: cleanCount(r.score),
          solved: cleanCount(r.solved)
        };
      });
  }
  if (t.runs.length) {
    const derivedRuns = t.runs.length;
    const derivedBest = t.runs.reduce(function (m, r) { return Math.max(m, r.score); }, 0);
    t.rushRuns = Math.max(t.rushRuns, derivedRuns);
    if (derivedBest > t.rushBest) t.rushBest = derivedBest;
  }
  return t;
}

function tacticsView(user, now) {
  const u = ensureUser(user);
  const t = u.tactics;
  const ts = now || Date.now();
  const today = utcDateKey(ts);
  const progress = t.dailyProgress[today] || {};
  const solvedToday = (progress.easy ? 1 : 0) + (progress.medium ? 1 : 0) + (progress.hard ? 1 : 0);
  return {
    totalSolved: t.totalSolved,
    rushBest: t.rushBest,
    rushBestAt: t.rushBestAt,
    rushRuns: t.rushRuns,
    runs: t.runs.slice(0, 5).map(function (r) { return { at: r.at, score: r.score, solved: r.solved }; }),
    dailyStreak: activeStreakFor(t.daily, today),
    bestDailyStreak: Math.max(t.bestDailyStreak, bestStreakFromDaily(t.daily)),
    dailySolvedDays: Object.keys(t.daily).length,
    dailyCompletedToday: !!t.daily[today],
    today: {
      date: today,
      easy: !!progress.easy,
      medium: !!progress.medium,
      hard: !!progress.hard,
      solvedCount: solvedToday
    }
  };
}

function recordTacticsDaily(accounts, key, dateKey, difficultyKey, now) {
  if (!accounts || !accounts.users || !hasOwnKey(accounts.users, key)) {
    return { ok: false, code: 'jogador-nao-encontrado', message: 'Jogador não encontrado.' };
  }
  const ts = now || Date.now();
  const today = utcDateKey(ts);
  if (!isDateKey(dateKey) || Math.abs(dayNumber(dateKey) - dayNumber(today)) > 1) {
    return { ok: false, code: 'data-invalida', message: 'Data inválida para a Tática do Dia.' };
  }
  if (TACTICS_DIFFICULTIES.indexOf(difficultyKey) < 0) {
    return { ok: false, code: 'dificuldade-invalida', message: 'Dificuldade inválida.' };
  }
  const user = ensureUser(accounts.users[key]);
  const t = user.tactics;
  const progress = Object.assign({}, t.dailyProgress[dateKey] || {});
  let newlySolved = false;
  if (!progress[difficultyKey]) {
    progress[difficultyKey] = true;
    t.dailyProgress[dateKey] = progress;
    t.totalSolved += 1;
    newlySolved = true;
  }
  const completedDay = TACTICS_DIFFICULTIES.every(function (d) { return !!progress[d]; });
  let firstCompletion = false;
  if (completedDay && !t.daily[dateKey]) {
    t.daily[dateKey] = true;
    firstCompletion = true;
  }
  t.bestDailyStreak = Math.max(t.bestDailyStreak, bestStreakFromDaily(t.daily));
  t.dailyStreak = activeStreakFor(t.daily, today);
  return {
    ok: true,
    newlySolved: newlySolved,
    completedDay: completedDay,
    firstCompletion: firstCompletion,
    tactics: tacticsView(user, ts)
  };
}

function recordTacticsRush(accounts, key, score, solved, now) {
  if (!accounts || !accounts.users || !hasOwnKey(accounts.users, key)) {
    return { ok: false, code: 'jogador-nao-encontrado', message: 'Jogador não encontrado.' };
  }
  const s = Number(score), n = Number(solved);
  const valid = Number.isFinite(s) && Number.isFinite(n) &&
    Math.floor(s) === s && Math.floor(n) === n &&
    s >= 0 && n >= 0 && s <= MAX_RUSH_SCORE && n <= MAX_RUSH_SOLVED &&
    ((n === 0 && s === 0) || (n > 0 && s > 0));
  if (!valid) {
    return { ok: false, code: 'pontuacao-invalida', message: 'Pontuação inválida para o Rush Tático.' };
  }
  const ts = now || Date.now();
  const user = ensureUser(accounts.users[key]);
  const t = user.tactics;
  const newBest = s > t.rushBest;
  if (newBest) {
    t.rushBest = s;
    t.rushBestAt = ts;
  }
  t.rushRuns += 1;
  t.totalSolved += n;
  t.runs.unshift({ at: ts, score: s, solved: n });
  if (t.runs.length > MAX_TACTICS_RUNS) t.runs.length = MAX_TACTICS_RUNS;
  return { ok: true, newBest: newBest, tactics: tacticsView(user, ts) };
}

function hasOwnKey(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }

function tacticsRanking(accounts, onlineKeys) {
  ensureAccountsData(accounts, Date.now());
  const online = onlineKeys && typeof onlineKeys.has === 'function' ? onlineKeys : null;
  const rows = [];
  Object.keys(accounts.users).forEach(function (key) {
    const user = ensureUser(accounts.users[key]);
    const t = user.tactics;
    if (!(t.totalSolved > 0 || t.rushBest > 0 || t.rushRuns > 0)) return;
    const view = tacticsView(user);
    rows.push({
      key: key,
      nickname: user.nickname,
      rating: user.rating,
      rushBest: view.rushBest,
      rushRuns: view.rushRuns,
      totalSolved: view.totalSolved,
      dailyStreak: view.dailyStreak,
      bestDailyStreak: view.bestDailyStreak,
      online: online ? online.has(key) : false
    });
  });
  rows.sort(function (a, b) {
    if (b.rushBest !== a.rushBest) return b.rushBest - a.rushBest;
    if (b.totalSolved !== a.totalSolved) return b.totalSolved - a.totalSolved;
    if (b.bestDailyStreak !== a.bestDailyStreak) return b.bestDailyStreak - a.bestDailyStreak;
    return String(a.nickname).localeCompare(String(b.nickname));
  });
  return rows.slice(0, 100).map(function (row, i) {
    return {
      rank: i + 1, nickname: row.nickname, rating: row.rating, rushBest: row.rushBest,
      rushRuns: row.rushRuns, totalSolved: row.totalSolved, dailyStreak: row.dailyStreak,
      bestDailyStreak: row.bestDailyStreak, online: row.online
    };
  });
}

// ------------------------------------------------------------------ conquistas
const ACHIEVEMENT_DEFS = [
  { id: 'primeira-vitoria', title: 'Primeira vitória', desc: 'Vença sua primeira partida online valendo ELO.', icon: '★', target: 1, current: function (u) { return u.stats.wins; } },
  { id: 'sequencia-3', title: 'Em ritmo', desc: 'Alcance 3 vitórias consecutivas.', icon: '🔥', target: 3, current: function (u) { return u.stats.bestStreak; } },
  { id: 'sequencia-5', title: 'Imparável', desc: 'Alcance 5 vitórias consecutivas.', icon: '⚡', target: 5, current: function (u) { return u.stats.bestStreak; } },
  { id: 'dez-partidas', title: 'Colecionador de partidas', desc: 'Dispute 10 partidas valendo ELO.', icon: '♟', target: 10, current: function (u) { return u.stats.games; } },
  { id: 'cinquenta-partidas', title: 'Maratonista', desc: 'Dispute 50 partidas valendo ELO.', icon: '🏁', target: 50, current: function (u) { return u.stats.games; } },
  { id: 'vinte-cinco-vitorias', title: 'Vinte e cinco vitórias', desc: 'Ganhe 25 partidas online valendo ELO.', icon: '🏆', target: 25, current: function (u) { return u.stats.wins; } },
  { id: 'elo-1400', title: 'Clube dos 1400', desc: 'Alcance 1400 de ELO.', icon: '📈', target: 1400, current: function (u) { return u.peakRating; } },
  { id: 'elo-1600', title: 'Mestre do tabuleiro', desc: 'Alcance 1600 de ELO.', icon: '👑', target: 1600, current: function (u) { return u.peakRating; } },
  { id: 'campeao-torneio', title: 'Campeão de torneio', desc: 'Vença um Torneio Relâmpago.', icon: '🥇', target: 1, current: function (u) { return u.stats.tournamentsWon; } },
  { id: 'campeao-temporada', title: 'Campeão de temporada', desc: 'Termine uma temporada mensal em primeiro lugar.', icon: '♛', target: 1, current: function (u) { return u.honors.filter(function (h) { return h && h.type === 'season'; }).length; } },
  { id: 'tres-amigos', title: 'Boa companhia', desc: 'Tenha 3 amigos no clube.', icon: '🤝', target: 3, current: function (u) { return u.friends.length; } },
  { id: 'tatico-25', title: 'Cérebro tático', desc: 'Resolva 25 desafios na Academia Tática.', icon: '🧠', target: 25, current: function (u) { return u.tactics.totalSolved; } },
  { id: 'rush-800', title: 'Relâmpago', desc: 'Faça 800 pontos ou mais no Rush Tático.', icon: '⏱', target: 800, current: function (u) { return u.tactics.rushBest; } },
  { id: 'rotina-7', title: 'Rotina de treino', desc: 'Conclua a Tática do Dia por 7 dias seguidos.', icon: '📅', target: 7, current: function (u) { return Math.max(u.tactics.bestDailyStreak, bestStreakFromDaily(u.tactics.daily)); } }
];

function achievements(user) {
  const u = ensureUser(user);
  return ACHIEVEMENT_DEFS.map(function (def) {
    const current = Math.max(0, Math.floor(Number(def.current(u)) || 0));
    return {
      id: def.id,
      title: def.title,
      desc: def.desc,
      icon: def.icon,
      unlocked: current >= def.target,
      progress: { current: current, target: def.target }
    };
  });
}

function ensureUser(user) {
  if (!user || typeof user !== 'object') return user;
  user.rating = clampRating(user.rating, START_RATING);
  user.peakRating = Math.max(clampRating(user.peakRating, user.rating), user.rating);
  const stats = user.stats && typeof user.stats === 'object' ? user.stats : {};
  user.stats = Object.assign(emptyStats(), stats);
  for (const k of ['games', 'wins', 'losses', 'draws', 'currentStreak', 'bestStreak', 'tournamentsWon']) {
    const n = Number(user.stats[k]);
    user.stats[k] = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }
  if (!Array.isArray(user.history)) user.history = [];
  if (!Array.isArray(user.friends)) user.friends = [];
  if (!user.friendRequests || typeof user.friendRequests !== 'object') user.friendRequests = { incoming: {}, outgoing: {} };
  if (!user.friendRequests.incoming || typeof user.friendRequests.incoming !== 'object') user.friendRequests.incoming = {};
  if (!user.friendRequests.outgoing || typeof user.friendRequests.outgoing !== 'object') user.friendRequests.outgoing = {};
  if (!user.seasonStats || typeof user.seasonStats !== 'object') user.seasonStats = {};
  if (!Array.isArray(user.honors)) user.honors = [];
  user.tactics = ensureTactics(user.tactics);
  return user;
}

function emptySeason(id, name, startedAt, endsAt, now) {
  return {
    id: id,
    name: name,
    startedAt: startedAt,
    endsAt: endsAt,
    status: 'active',
    createdAt: now || startedAt,
    games: 0
  };
}

function seasonMeta(now) {
  const d = new Date(now || Date.now());
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  const id = year + '-' + String(month + 1).padStart(2, '0');
  const name = 'Temporada ' + SEASON_MONTHS[month] + ' ' + year;
  return {
    id: id,
    name: name,
    startedAt: Date.UTC(year, month, 1),
    endsAt: Date.UTC(year, month + 1, 1)
  };
}

function parseSeasonMeta(id) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(id || ''));
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  if (month < 0 || month > 11) return null;
  return {
    id: String(id),
    name: 'Temporada ' + SEASON_MONTHS[month] + ' ' + year,
    startedAt: Date.UTC(year, month, 1),
    endsAt: Date.UTC(year, month + 1, 1)
  };
}

function ensureAccountsData(accounts, now) {
  const ts = now || Date.now();
  if (!accounts || typeof accounts !== 'object') accounts = {};
  if (!accounts.users || typeof accounts.users !== 'object') accounts.users = {};
  if (!accounts.sessions || typeof accounts.sessions !== 'object') accounts.sessions = {};
  if (!accounts.seasons || typeof accounts.seasons !== 'object') accounts.seasons = {};
  if (!accounts.tournaments || typeof accounts.tournaments !== 'object') accounts.tournaments = {};
  if (!accounts.counters || typeof accounts.counters !== 'object') accounts.counters = {};
  accounts.counters.matches = Math.max(0, Math.floor(Number(accounts.counters.matches) || 0));
  accounts.counters.tournaments = Math.max(0, Math.floor(Number(accounts.counters.tournaments) || 0));
  Object.keys(accounts.users).forEach(function (key) { ensureUser(accounts.users[key]); });
  ensureSeason(accounts, ts);
  return accounts;
}

function getSeasonStandings(accounts, seasonId) {
  const rows = [];
  Object.keys(accounts.users || {}).forEach(function (key) {
    const user = ensureUser(accounts.users[key]);
    const ss = user.seasonStats[seasonId];
    if (!ss || !(Number(ss.games) > 0)) return;
    const games = Number(ss.games) || 0;
    const wins = Number(ss.wins) || 0;
    const losses = Number(ss.losses) || 0;
    const draws = Number(ss.draws) || 0;
    rows.push({
      key: key,
      nickname: user.nickname,
      rating: user.rating,
      points: Number(ss.points) || 0,
      games: games,
      wins: wins,
      losses: losses,
      draws: draws,
      winRate: winRate(wins, games)
    });
  });
  rows.sort(function (a, b) {
    if (b.points !== a.points) return b.points - a.points;
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (b.rating !== a.rating) return b.rating - a.rating;
    if (a.losses !== b.losses) return a.losses - b.losses;
    return String(a.nickname).localeCompare(String(b.nickname));
  });
  rows.forEach(function (row, i) { row.rank = i + 1; });
  return rows;
}

function finalizeSeason(accounts, seasonId, now) {
  const meta = parseSeasonMeta(seasonId);
  let season = accounts.seasons[seasonId];
  if (!season) {
    if (!meta) return null;
    season = emptySeason(meta.id, meta.name, meta.startedAt, meta.endsAt, meta.startedAt);
    accounts.seasons[seasonId] = season;
  }
  const standings = getSeasonStandings(accounts, seasonId);
  season.status = 'finished';
  season.endedAt = season.endsAt || (meta ? meta.endsAt : now);
  season.top = standings.slice(0, 10).map(function (row) {
    return {
      nickname: row.nickname, rating: row.rating, points: row.points,
      games: row.games, wins: row.wins, losses: row.losses, draws: row.draws, winRate: row.winRate
    };
  });
  season.champion = season.top.length ? season.top[0] : null;
  if (season.champion) {
    const championKey = standings[0].key;
    const user = accounts.users[championKey];
    if (user) {
      ensureUser(user);
      user.honors.unshift({
        type: 'season',
        seasonId: seasonId,
        label: 'Campeão — ' + season.name,
        at: now || Date.now()
      });
      if (user.honors.length > MAX_HONORS) user.honors.length = MAX_HONORS;
    }
  }
  return season;
}

function ensureSeason(accounts, now) {
  const ts = now || Date.now();
  if (!accounts.seasons || typeof accounts.seasons !== 'object') accounts.seasons = {};
  const cur = seasonMeta(ts);
  if (accounts.currentSeasonId && accounts.currentSeasonId !== cur.id) {
    if (!accounts.seasons[accounts.currentSeasonId]) {
      const prev = parseSeasonMeta(accounts.currentSeasonId);
      if (prev) accounts.seasons[prev.id] = emptySeason(prev.id, prev.name, prev.startedAt, prev.endsAt, prev.startedAt);
    }
    accounts.seasons[accounts.currentSeasonId].status = 'finished';
    finalizeSeason(accounts, accounts.currentSeasonId, accounts.seasons[accounts.currentSeasonId].endsAt || ts);
    // arquiva no máximo 24 temporadas
    const ids = Object.keys(accounts.seasons).sort();
    while (ids.length > 24) { const old = ids.shift(); if (old !== cur.id) delete accounts.seasons[old]; }
  }
  if (!accounts.seasons[cur.id]) {
    accounts.seasons[cur.id] = emptySeason(cur.id, cur.name, cur.startedAt, cur.endsAt, ts);
  }
  accounts.seasons[cur.id].status = 'active';
  accounts.seasons[cur.id].name = cur.name;
  accounts.seasons[cur.id].startedAt = cur.startedAt;
  accounts.seasons[cur.id].endsAt = cur.endsAt;
  accounts.currentSeasonId = cur.id;
  return accounts.seasons[cur.id];
}

function addHistory(user, entry) {
  user.history.unshift(entry);
  if (user.history.length > MAX_HISTORY) user.history.length = MAX_HISTORY;
}

function applyOutcome(user, outcome, seasonStats) {
  const stats = user.stats;
  stats.games += 1;
  if (outcome === 'win') {
    stats.wins += 1;
    stats.currentStreak += 1;
    if (stats.currentStreak > stats.bestStreak) stats.bestStreak = stats.currentStreak;
  } else if (outcome === 'loss') {
    stats.losses += 1;
    stats.currentStreak = 0;
  } else {
    stats.draws += 1;
    stats.currentStreak = 0;
  }
  stats.lastPlayedAt = Date.now();
  seasonStats.games += 1;
  if (outcome === 'win') { seasonStats.wins += 1; seasonStats.points += 3; }
  else if (outcome === 'loss') { seasonStats.losses += 1; }
  else { seasonStats.draws += 1; seasonStats.points += 1; }
}

/*
 * Registra uma partida online encerrada.
 * opts: { wKey, bKey, wNick, bNick, winner (1|-1|0), reason, moves, timeControl,
 *         origin, tournamentId, tournamentName, at }
 * Retorna { rated, seasonId, changes, historyIds }.
 */
function recordOnlineGame(accounts, opts) {
  const o = opts || {};
  const now = o.at || Date.now();
  ensureAccountsData(accounts, now);
  const season = ensureSeason(accounts, now);
  const wUser = o.wKey && accounts.users[o.wKey] ? ensureUser(accounts.users[o.wKey]) : null;
  const bUser = o.bKey && accounts.users[o.bKey] ? ensureUser(accounts.users[o.bKey]) : null;
  const rated = !!(wUser && bUser && o.wKey !== o.bKey);
  const winner = o.winner === 1 ? 1 : o.winner === -1 ? -1 : 0;
  const whiteScore = winner === 1 ? 1 : winner === -1 ? 0 : 0.5;
  const blackScore = 1 - whiteScore;
  const whiteOutcome = whiteScore === 1 ? 'win' : whiteScore === 0 ? 'loss' : 'draw';
  const blackOutcome = blackScore === 1 ? 'win' : blackScore === 0 ? 'loss' : 'draw';
  const changes = { w: null, b: null };
  const historyIds = [];
  let deltaW = 0;

  if (rated) {
    const beforeW = wUser.rating, beforeB = bUser.rating;
    deltaW = eloDelta(beforeW, beforeB, whiteScore, wUser.stats.games);
    let deltaB = -deltaW;
    if (beforeB + deltaB < MIN_RATING) {
      deltaB = MIN_RATING - beforeB;
      deltaW = -deltaB;
    }
    wUser.rating = beforeW + deltaW;
    bUser.rating = beforeB + deltaB;
    wUser.peakRating = Math.max(wUser.peakRating, wUser.rating);
    bUser.peakRating = Math.max(bUser.peakRating, bUser.rating);
    if (!wUser.seasonStats[season.id]) wUser.seasonStats[season.id] = emptySeasonStats();
    if (!bUser.seasonStats[season.id]) bUser.seasonStats[season.id] = emptySeasonStats();
    applyOutcome(wUser, whiteOutcome, wUser.seasonStats[season.id]);
    applyOutcome(bUser, blackOutcome, bUser.seasonStats[season.id]);
    wUser.stats.lastPlayedAt = now;
    bUser.stats.lastPlayedAt = now;
    changes.w = { ratingBefore: beforeW, ratingAfter: wUser.rating, delta: deltaW };
    changes.b = { ratingBefore: beforeB, ratingAfter: bUser.rating, delta: deltaB };
    season.games = (Number(season.games) || 0) + 1;
  }

  const base = {
    at: now,
    reason: o.reason || null,
    moves: Number(o.moves) || 0,
    timeControl: Number(o.timeControl) || 0,
    rated: rated,
    mode: o.origin || 'link',
    tournamentId: o.tournamentId || null,
    tournamentName: o.tournamentName || null,
    seasonId: season.id
  };

  if (wUser) {
    const id = 'm' + (++accounts.counters.matches);
    historyIds.push(id);
    addHistory(wUser, Object.assign({}, base, {
      id: id,
      opponent: o.bKey && bUser ? bUser.nickname : (o.bNick || 'Visitante'),
      opponentKey: o.bKey || null,
      opponentRating: bUser ? (changes.b ? changes.b.ratingBefore : bUser.rating) : null,
      myColor: 'w',
      result: rated ? whiteOutcome : whiteOutcome,
      ratingBefore: changes.w ? changes.w.ratingBefore : wUser.rating,
      ratingAfter: changes.w ? changes.w.ratingAfter : wUser.rating,
      ratingChange: changes.w ? changes.w.delta : 0
    }));
  }
  if (bUser) {
    const id = 'm' + (++accounts.counters.matches);
    historyIds.push(id);
    addHistory(bUser, Object.assign({}, base, {
      id: id,
      opponent: o.wKey && wUser ? wUser.nickname : (o.wNick || 'Visitante'),
      opponentKey: o.wKey || null,
      opponentRating: wUser ? (changes.w ? changes.w.ratingBefore : wUser.rating) : null,
      myColor: 'b',
      result: blackOutcome,
      ratingBefore: changes.b ? changes.b.ratingBefore : bUser.rating,
      ratingAfter: changes.b ? changes.b.ratingAfter : bUser.rating,
      ratingChange: changes.b ? changes.b.delta : 0
    }));
  }

  return { rated: rated, seasonId: season.id, changes: rated ? changes : null, historyIds: historyIds };
}

function rankUsers(accounts, onlineKeys) {
  ensureAccountsData(accounts, Date.now());
  const online = onlineKeys && typeof onlineKeys.has === 'function' ? onlineKeys : null;
  const rows = Object.keys(accounts.users).map(function (key) {
    const user = ensureUser(accounts.users[key]);
    return {
      key: key,
      nickname: user.nickname,
      rating: user.rating,
      peakRating: user.peakRating,
      games: user.stats.games,
      wins: user.stats.wins,
      losses: user.stats.losses,
      draws: user.stats.draws,
      winRate: winRate(user.stats.wins, user.stats.games),
      currentStreak: user.stats.currentStreak,
      bestStreak: user.stats.bestStreak,
      tournamentsWon: user.stats.tournamentsWon,
      title: user.honors.length ? user.honors[0].label : null,
      online: online ? online.has(key) : false
    };
  });
  rows.sort(function (a, b) {
    if (b.rating !== a.rating) return b.rating - a.rating;
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (a.losses !== b.losses) return a.losses - b.losses;
    if (b.peakRating !== a.peakRating) return b.peakRating - a.peakRating;
    return String(a.nickname).localeCompare(String(b.nickname));
  });
  rows.forEach(function (row, i) { row.rank = i + 1; });
  return rows;
}

function seasonView(accounts, now) {
  const ts = now || Date.now();
  ensureAccountsData(accounts, ts);
  const season = ensureSeason(accounts, ts);
  const standings = getSeasonStandings(accounts, season.id).map(function (row) {
    return {
      rank: row.rank, nickname: row.nickname, rating: row.rating,
      points: row.points, games: row.games, wins: row.wins, losses: row.losses, draws: row.draws, winRate: row.winRate
    };
  });
  const past = Object.keys(accounts.seasons)
    .filter(function (id) { return id !== season.id && accounts.seasons[id].status === 'finished'; })
    .map(function (id) { return accounts.seasons[id]; })
    .sort(function (a, b) { return (b.startedAt || 0) - (a.startedAt || 0); })
    .slice(0, 12)
    .map(function (s) {
      return {
        id: s.id, name: s.name, status: s.status, startedAt: s.startedAt, endsAt: s.endsAt,
        endedAt: s.endedAt || s.endsAt || null,
        champion: s.champion || null,
        top: Array.isArray(s.top) ? s.top.slice(0, 10) : []
      };
    });
  return {
    current: {
      id: season.id,
      name: season.name,
      startedAt: season.startedAt,
      endsAt: season.endsAt,
      daysLeft: Math.max(0, Math.ceil((season.endsAt - ts) / 86400000)),
      games: Number(season.games) || 0,
      standings: standings.slice(0, 100)
    },
    past: past
  };
}

module.exports = {
  START_RATING, MIN_RATING, MAX_HISTORY, MAX_HONORS, SEASON_MONTHS,
  TACTICS_DIFFICULTIES, MAX_TACTICS_DAYS, MAX_TACTICS_RUNS, MAX_RUSH_SCORE, MAX_RUSH_SOLVED,
  expectedScore, kFactor, eloDelta, winRate,
  emptyStats, emptySeasonStats, ensureUser, ensureAccountsData,
  seasonMeta, parseSeasonMeta, ensureSeason, finalizeSeason, getSeasonStandings,
  recordOnlineGame, rankUsers, seasonView,
  utcDateKey, isDateKey, shiftDateKey, streakEndingAt, activeStreakFor, bestStreakFromDaily,
  emptyTactics, ensureTactics, tacticsView, recordTacticsDaily, recordTacticsRush, tacticsRanking,
  achievements
};
