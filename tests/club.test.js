'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Club = require('../lib/club.js');

test('clube: ELO começa em 1200, é zero-sum e favorito ganha menos', function () {
  assert.equal(Club.START_RATING, 1200);
  const empate = Club.eloDelta(1200, 1200, 0.5, 50);
  assert.equal(empate, 0);
  const favorito = Club.eloDelta(1600, 1200, 1, 50);
  const zebra = Club.eloDelta(1200, 1600, 1, 50);
  assert.ok(favorito > 0 && favorito < 20, 'favorito ganha pouco: ' + favorito);
  assert.ok(zebra > 25, 'azarão ganha bastante: ' + zebra);
  assert.equal(Club.eloDelta(1200, 1200, 1, 50), -Club.eloDelta(1200, 1200, 0, 50));
  assert.equal(Club.eloDelta(1500, 1500, 1, 2), 20, 'K=40 nas primeiras 10 partidas');
  assert.equal(Club.eloDelta(1900, 1900, 1, 40), 10, 'K=20 acima de 1800');
  assert.equal(Club.eloDelta(100, 1200, 0, 40), 0, 'não cai abaixo do piso');
  assert.equal(Club.winRate(0, 0), 0);
  assert.equal(Club.winRate(3, 4), 75);
  assert.equal(Club.winRate(1, 3), 33.3);
});

test('clube: partida entre duas contas atualiza ELO, estatísticas, sequência e histórico', function () {
  const accounts = { users: {}, sessions: {} };
  Club.ensureAccountsData(accounts, Date.UTC(2026, 0, 10));
  accounts.users.ana = Club.ensureUser({ nickname: 'Ana', createdAt: 1 });
  accounts.users.beto = Club.ensureUser({ nickname: 'Beto', createdAt: 1 });
  const r1 = Club.recordOnlineGame(accounts, {
    wKey: 'ana', bKey: 'beto', winner: 1, reason: 'desistencia', moves: 12, timeControl: 300, at: Date.UTC(2026, 0, 10)
  });
  assert.equal(r1.rated, true);
  assert.equal(accounts.users.ana.rating + accounts.users.beto.rating, 2400);
  assert.ok(accounts.users.ana.rating > 1200);
  assert.equal(accounts.users.ana.stats.games, 1);
  assert.equal(accounts.users.ana.stats.wins, 1);
  assert.equal(accounts.users.ana.stats.currentStreak, 1);
  assert.equal(accounts.users.beto.stats.losses, 1);
  assert.equal(accounts.users.ana.history.length, 1);
  assert.equal(accounts.users.ana.history[0].opponent, 'Beto');
  assert.equal(accounts.users.ana.history[0].result, 'win');
  assert.equal(accounts.users.ana.history[0].ratingChange, r1.changes.w.delta);
  assert.equal(accounts.users.beto.history[0].opponent, 'Ana');
  assert.equal(accounts.users.beto.history[0].result, 'loss');
  assert.equal(accounts.users.ana.seasonStats['2026-01'].points, 3);
  assert.equal(accounts.users.beto.seasonStats['2026-01'].points, 0);

  // empate dá 1 ponto e zera sequência; derrota também
  Club.recordOnlineGame(accounts, {
    wKey: 'ana', bKey: 'beto', winner: 0, reason: 'acordo', at: Date.UTC(2026, 0, 11)
  });
  assert.equal(accounts.users.ana.stats.draws, 1);
  assert.equal(accounts.users.ana.stats.currentStreak, 0);
  assert.equal(accounts.users.ana.stats.bestStreak, 1);
  assert.equal(accounts.users.ana.seasonStats['2026-01'].points, 4);

  // visitante (sem conta) não altera ELO e só registra o lado com conta
  const before = accounts.users.ana.rating;
  const r2 = Club.recordOnlineGame(accounts, {
    wKey: 'ana', bKey: null, bNick: null, winner: 1, at: Date.UTC(2026, 0, 12)
  });
  assert.equal(r2.rated, false);
  assert.equal(accounts.users.ana.rating, before);
  assert.equal(accounts.users.ana.history[0].rated, false);
  assert.equal(accounts.users.ana.history[0].opponent, 'Visitante');

  const ranking = Club.rankUsers(accounts, new Set(['ana']));
  assert.equal(ranking[0].nickname, 'Ana');
  assert.equal(ranking[0].rank, 1);
  assert.equal(ranking[0].online, true);
  assert.equal(ranking[1].nickname, 'Beto');
});

test('clube: virada de temporada arquiva ranking, coroa campeão e cria honra', function () {
  const accounts = { users: {}, sessions: {} };
  const jan = Date.UTC(2026, 0, 15);
  Club.ensureAccountsData(accounts, jan);
  accounts.users.ana = Club.ensureUser({ nickname: 'Ana', createdAt: 1 });
  accounts.users.beto = Club.ensureUser({ nickname: 'Beto', createdAt: 1 });
  Club.recordOnlineGame(accounts, { wKey: 'ana', bKey: 'beto', winner: 1, at: jan });
  Club.recordOnlineGame(accounts, { wKey: 'beto', bKey: 'ana', winner: -1, at: jan + 1000 });
  const janView = Club.seasonView(accounts, jan);
  assert.equal(janView.current.id, '2026-01');
  assert.equal(janView.current.standings[0].nickname, 'Ana');
  assert.equal(janView.current.standings[0].points, 6);
  assert.equal(janView.past.length, 0);

  // fevereiro: temporada de janeiro é finalizada e arquivada
  const feb = Date.UTC(2026, 1, 3);
  const febView = Club.seasonView(accounts, feb);
  assert.equal(febView.current.id, '2026-02');
  assert.equal(febView.current.standings.length, 0);
  assert.equal(febView.current.name, 'Temporada Fevereiro 2026');
  assert.equal(febView.past.length, 1);
  assert.equal(febView.past[0].id, '2026-01');
  assert.equal(febView.past[0].status, 'finished');
  assert.equal(febView.past[0].champion.nickname, 'Ana');
  assert.ok(accounts.users.ana.honors.some(function (h) { return h.type === 'season' && /Janeiro 2026/.test(h.label); }));

  // temporada nova começa zerada para os jogadores
  Club.recordOnlineGame(accounts, { wKey: 'beto', bKey: 'ana', winner: 1, at: feb });
  assert.equal(accounts.users.beto.seasonStats['2026-02'].points, 3);
  assert.equal(accounts.users.beto.seasonStats['2026-01'].points, 0);
});

test('clube: temporada com id inválido e contadores são normalizados', function () {
  assert.equal(Club.parseSeasonMeta('invalido'), null);
  assert.equal(Club.parseSeasonMeta('2026-13'), null);
  const s = Club.parseSeasonMeta('2026-12');
  assert.equal(s.name, 'Temporada Dezembro 2026');
  assert.equal(s.endsAt, Date.UTC(2027, 0, 1));
  const accounts = { users: { x: { nickname: 'X' } }, sessions: {}, counters: { matches: -4, tournaments: 'abc' } };
  Club.ensureAccountsData(accounts, Date.UTC(2026, 5, 1));
  assert.equal(accounts.counters.matches, 0);
  assert.equal(accounts.counters.tournaments, 0);
  assert.equal(accounts.users.x.rating, 1200);
  assert.equal(accounts.users.x.peakRating, 1200);
});

// ------------------------------------------------------------------ academia tática & conquistas
test('clube: ensureUser inicializa tática e normaliza contas antigas', function () {
  const legacy = { nickname: 'Antigo', createdAt: 1 };
  const user = Club.ensureUser(legacy);
  assert.ok(user.tactics);
  assert.equal(user.tactics.totalSolved, 0);
  assert.equal(user.tactics.rushBest, 0);
  assert.deepEqual(user.tactics.daily, {});
  assert.deepEqual(user.tactics.dailyProgress, {});
  assert.deepEqual(user.tactics.runs, []);

  const dirty = Club.ensureTactics({
    totalSolved: '7', rushBest: 420, rushRuns: 3,
    daily: { '2026-12-29': true, '2026-02-30': true },
    dailyProgress: { '2026-12-29': { easy: true, hard: 1 }, '2026-12-28': { medium: true, bogus: true }, 'x': { easy: true } },
    bestDailyStreak: 5,
    runs: [{ at: 10, score: 420, solved: 3 }, null]
  });
  assert.equal(dirty.totalSolved, 7);
  assert.equal(dirty.rushBest, 420);
  assert.equal(dirty.daily['2026-12-29'], true);
  assert.equal(dirty.daily['2026-02-30'], undefined);
  assert.equal(dirty.dailyProgress['2026-12-29'].hard, true);
  assert.equal(dirty.dailyProgress['2026-12-28'].bogus, undefined);
  assert.equal(dirty.dailyProgress['2026-12-28'].medium, true);
  assert.equal(dirty.dailyProgress.x, undefined);
  assert.equal(dirty.runs.length, 1);
  assert.equal(dirty.bestDailyStreak, 5);

  // um dia marcado como completo no progresso vira dia concluído
  const auto = Club.ensureTactics({ dailyProgress: { '2026-12-20': { easy: true, medium: true, hard: true } } });
  assert.equal(auto.daily['2026-12-20'], true);
  assert.equal(Club.bestStreakFromDaily(auto.daily), 1);
});

test('clube: tática diária valida data/dificuldade, não duplica e calcula sequência', function () {
  const accounts = { users: {}, sessions: {} };
  Club.ensureAccountsData(accounts, Date.UTC(2026, 11, 29, 15));
  accounts.users.ana = Club.ensureUser({ nickname: 'Ana', createdAt: 1 });
  const now = Date.UTC(2026, 11, 29, 15);

  assert.equal(Club.recordTacticsDaily(accounts, 'ninguem', '2026-12-29', 'easy', now).code, 'jogador-nao-encontrado');
  assert.equal(Club.recordTacticsDaily(accounts, 'ana', '2026-12-27', 'easy', now).code, 'data-invalida');
  assert.equal(Club.recordTacticsDaily(accounts, 'ana', '2026-12-31', 'easy', now).code, 'data-invalida');
  assert.equal(Club.recordTacticsDaily(accounts, 'ana', '2026-12-29', 'impossivel', now).code, 'dificuldade-invalida');
  assert.equal(accounts.users.ana.tactics.totalSolved, 0);

  let r = Club.recordTacticsDaily(accounts, 'ana', '2026-12-29', 'easy', now);
  assert.equal(r.ok, true);
  assert.equal(r.newlySolved, true);
  assert.equal(r.completedDay, false);
  assert.equal(r.tactics.totalSolved, 1);
  assert.equal(r.tactics.today.solvedCount, 1);
  r = Club.recordTacticsDaily(accounts, 'ana', '2026-12-29', 'easy', now);
  assert.equal(r.newlySolved, false);
  assert.equal(r.tactics.totalSolved, 1);

  r = Club.recordTacticsDaily(accounts, 'ana', '2026-12-29', 'medium', now);
  assert.equal(r.completedDay, false);
  r = Club.recordTacticsDaily(accounts, 'ana', '2026-12-29', 'hard', now);
  assert.equal(r.completedDay, true);
  assert.equal(r.firstCompletion, true);
  assert.equal(r.tactics.dailyStreak, 1);
  assert.equal(r.tactics.dailyCompletedToday, true);
  assert.equal(r.tactics.dailySolvedDays, 1);
  assert.equal(r.tactics.totalSolved, 3);

  // dia anterior (dentro da tolerância de fuso) completa sequência de 2
  ['easy', 'medium', 'hard'].forEach(function (d) {
    Club.recordTacticsDaily(accounts, 'ana', '2026-12-28', d, now);
  });
  const view = Club.tacticsView(accounts.users.ana, now);
  assert.equal(view.dailyStreak, 2);
  assert.equal(view.bestDailyStreak, 2);
  assert.equal(view.dailySolvedDays, 2);
  assert.equal(view.totalSolved, 6);
  assert.equal(view.today.date, '2026-12-29');
  assert.equal(view.today.easy && view.today.medium && view.today.hard, true);
});

test('clube: Rush Tático valida pontuação, guarda recorde e monta ranking', function () {
  const accounts = { users: {}, sessions: {} };
  Club.ensureAccountsData(accounts, Date.UTC(2026, 11, 29, 15));
  accounts.users.ana = Club.ensureUser({ nickname: 'Ana', createdAt: 1 });
  accounts.users.beto = Club.ensureUser({ nickname: 'Beto', createdAt: 1 });
  accounts.users.caio = Club.ensureUser({ nickname: 'Caio', createdAt: 1 });
  const now = Date.UTC(2026, 11, 29, 15);

  const invalid = [
    [-1, 0], [10, -1], [10.5, 2], [1000000, 3], [10, 999], [0, 2], [50, 0], ['abc', 2]
  ];
  invalid.forEach(function (pair) {
    const res = Club.recordTacticsRush(accounts, 'ana', pair[0], pair[1], now);
    assert.equal(res.ok, false, 'rejeita ' + pair.join('/'));
    assert.equal(res.code, 'pontuacao-invalida');
  });
  assert.equal(Club.recordTacticsRush(accounts, 'ninguem', 100, 1, now).code, 'jogador-nao-encontrado');
  assert.equal(accounts.users.ana.tactics.rushRuns, 0);
  assert.equal(accounts.users.ana.tactics.totalSolved, 0);

  let r = Club.recordTacticsRush(accounts, 'ana', 540, 4, now);
  assert.equal(r.ok, true);
  assert.equal(r.newBest, true);
  assert.equal(r.tactics.rushBest, 540);
  assert.equal(r.tactics.rushBestAt, now);
  assert.equal(r.tactics.rushRuns, 1);
  assert.equal(r.tactics.totalSolved, 4);
  assert.equal(r.tactics.runs[0].score, 540);
  r = Club.recordTacticsRush(accounts, 'ana', 300, 2, now + 1000);
  assert.equal(r.newBest, false);
  assert.equal(r.tactics.rushBest, 540);
  assert.equal(r.tactics.rushRuns, 2);
  assert.equal(r.tactics.totalSolved, 6);
  assert.equal(r.tactics.runs[0].score, 300);
  // zero a zero é um resultado válido (partida encerrada sem acertos)
  r = Club.recordTacticsRush(accounts, 'ana', 0, 0, now + 2000);
  assert.equal(r.ok, true);
  assert.equal(r.tactics.rushRuns, 3);
  assert.equal(r.tactics.totalSolved, 6);

  Club.recordTacticsRush(accounts, 'beto', 800, 5, now);
  Club.recordTacticsRush(accounts, 'caio', 800, 7, now);

  const ranking = Club.tacticsRanking(accounts, new Set(['caio']));
  assert.equal(ranking.length, 3);
  assert.equal(ranking[0].nickname, 'Caio');
  assert.equal(ranking[0].rushBest, 800);
  assert.equal(ranking[0].totalSolved, 7);
  assert.equal(ranking[0].online, true);
  assert.equal(ranking[1].nickname, 'Beto');
  assert.equal(ranking[2].nickname, 'Ana');
  assert.equal(ranking[2].rank, 3);
  assert.equal(ranking[2].online, false);

  // muitos envios mantêm só as 10 últimas corridas
  for (let i = 0; i < 15; i++) Club.recordTacticsRush(accounts, 'ana', 100 + i, 1, now + 5000 + i);
  assert.equal(accounts.users.ana.tactics.runs.length, 10);
  assert.equal(accounts.users.ana.tactics.runs[0].score, 114);
  assert.equal(Club.tacticsRanking(accounts).length, 3);
});

test('clube: conquistas listam 14 medalhas com progresso e desbloqueiam por marcos', function () {
  const accounts = { users: {}, sessions: {} };
  Club.ensureAccountsData(accounts, Date.UTC(2026, 11, 29, 15));
  accounts.users.ana = Club.ensureUser({ nickname: 'Ana', createdAt: 1 });
  accounts.users.beto = Club.ensureUser({ nickname: 'Beto', createdAt: 1 });

  let badges = Club.achievements(accounts.users.ana);
  assert.equal(badges.length, 14);
  assert.equal(badges.every(function (b) { return !b.unlocked; }), true);
  const byId = function (list, id) { return list.find(function (b) { return b.id === id; }); };
  assert.equal(byId(badges, 'primeira-vitoria').progress.current, 0);
  assert.equal(byId(badges, 'elo-1400').progress.current, 1200);
  assert.equal(byId(badges, 'primeira-vitoria').progress.target, 1);
  assert.equal(byId(badges, 'rotina-7').progress.target, 7);

  Club.recordOnlineGame(accounts, { wKey: 'ana', bKey: 'beto', winner: 1, at: Date.UTC(2026, 11, 29, 16) });
  Club.recordOnlineGame(accounts, { wKey: 'ana', bKey: 'beto', winner: 1, at: Date.UTC(2026, 11, 29, 17) });
  Club.recordOnlineGame(accounts, { wKey: 'ana', bKey: 'beto', winner: 1, at: Date.UTC(2026, 11, 29, 18) });
  badges = Club.achievements(accounts.users.ana);
  assert.equal(byId(badges, 'primeira-vitoria').unlocked, true);
  assert.equal(byId(badges, 'sequencia-3').unlocked, true);
  assert.equal(byId(badges, 'sequencia-5').unlocked, false);
  assert.equal(byId(badges, 'sequencia-5').progress.current, 3);
  assert.equal(byId(badges, 'elo-1400').progress.current, accounts.users.ana.peakRating);
  assert.equal(byId(badges, 'elo-1400').unlocked, false);
  accounts.users.ana.peakRating = 1400;
  assert.equal(byId(Club.achievements(accounts.users.ana), 'elo-1400').unlocked, true);
  assert.equal(byId(Club.achievements(accounts.users.ana), 'elo-1600').unlocked, false);

  accounts.users.ana.honors.push({ type: 'season', label: 'Campeão da Temporada Dezembro 2026', at: 1 });
  accounts.users.ana.stats.tournamentsWon = 1;
  accounts.users.beto.friends = ['ana', 'x', 'y'];
  accounts.users.ana.friends = ['beto'];
  accounts.users.ana.tactics.totalSolved = 25;
  accounts.users.ana.tactics.rushBest = 800;
  accounts.users.ana.tactics.daily = { '2026-12-23': true, '2026-12-24': true, '2026-12-25': true, '2026-12-26': true, '2026-12-27': true, '2026-12-28': true, '2026-12-29': true };
  badges = Club.achievements(accounts.users.ana);
  ['campeao-temporada', 'campeao-torneio', 'tatico-25', 'rush-800', 'rotina-7'].forEach(function (id) {
    assert.equal(byId(badges, id).unlocked, true, id + ' desbloqueada');
  });
  assert.equal(byId(badges, 'tres-amigos').unlocked, false);
  accounts.users.ana.friends = ['beto', 'x', 'y'];
  assert.equal(byId(Club.achievements(accounts.users.ana), 'tres-amigos').unlocked, true);
  assert.equal(byId(Club.achievements(accounts.users.beto), 'tres-amigos').progress.current, 3);
  Club.achievements(accounts.users.ana).forEach(function (b) {
    assert.ok(b.id && b.title && b.desc && b.icon);
    assert.equal(typeof b.unlocked, 'boolean');
    assert.ok(b.progress.current >= 0 && b.progress.target > 0);
  });
});
