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
  expectedScore, kFactor, eloDelta, winRate,
  emptyStats, emptySeasonStats, ensureUser, ensureAccountsData,
  seasonMeta, parseSeasonMeta, ensureSeason, finalizeSeason, getSeasonStandings,
  recordOnlineGame, rankUsers, seasonView
};
