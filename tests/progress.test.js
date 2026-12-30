'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../js/progress.js');

test('progresso: estado vazio e normalização de dados corrompidos', function () {
  const empty = P.emptyProgress();
  assert.equal(empty.stats.games, 0);
  assert.equal(empty.stats.streak, 0);
  assert.deepEqual(empty.history, []);
  const norm = P.normalizeProgress({ stats: { games: 3, wins: 5, losses: 9, draws: -2, tacticsSolved: '4', byLevel: { master: { games: 2, wins: 1 } } }, missions: { dateKey: '2026-01-02', online: -1, cpuWins: 2 }, history: [{ mode: 'cpu', result: 'win', level: 'master', moves: 12 }, 'lixo', null] });
  assert.equal(norm.stats.games, 3);
  assert.equal(norm.stats.wins, 3);
  assert.equal(norm.stats.losses, 0);
  assert.equal(norm.stats.draws, 0);
  assert.equal(norm.stats.tacticsSolved, 4);
  assert.equal(norm.stats.byLevel.master.wins, 1);
  assert.equal(norm.stats.byLevel.easy.games, 0);
  assert.equal(norm.missions.online, 0);
  assert.equal(norm.missions.cpuWins, 2);
  assert.equal(norm.history.length, 1);
  assert.equal(norm.history[0].mode, 'cpu');
});

test('progresso: registra partidas, vitórias por nível, histórico e missões diárias', function () {
  let p = P.emptyProgress();
  p = P.recordGame(p, { mode: 'cpu', result: 'win', level: 'master', moves: 20, dateKey: '2026-01-10', at: 1000 });
  p = P.recordGame(p, { mode: 'cpu', result: 'loss', level: 'master', moves: 15, dateKey: '2026-01-10', at: 2000 });
  p = P.recordGame(p, { mode: 'online', result: 'draw', moves: 30, rated: true, dateKey: '2026-01-10', at: 3000 });
  p = P.recordGame(p, { mode: 'local', result: 'win', moves: 18, dateKey: '2026-01-10', at: 4000 });
  assert.equal(p.stats.games, 4);
  assert.equal(p.stats.wins, 1);
  assert.equal(p.stats.losses, 1);
  assert.equal(p.stats.draws, 1);
  assert.equal(p.stats.localGames, 1);
  assert.equal(p.stats.cpuGames, 2);
  assert.equal(p.stats.onlineGames, 1);
  assert.equal(p.stats.byLevel.master.games, 2);
  assert.equal(p.stats.byLevel.master.wins, 1);
  assert.equal(p.history.length, 4);
  assert.equal(p.history[0].mode, 'local');
  const m = P.missions(p, '2026-01-10');
  assert.equal(m.done, 2);
  assert.equal(m.items.find(function (i) { return i.key === 'online'; }).done, true);
  assert.equal(m.items.find(function (i) { return i.key === 'cpuWin'; }).done, true);
  assert.equal(m.items.find(function (i) { return i.key === 'tactics'; }).done, false);
  // outro dia zera as missões
  p = P.recordTacticsSolve(p, '2026-01-11');
  assert.equal(P.missions(p, '2026-01-11').items.find(function (i) { return i.key === 'tactics'; }).count, 1);
  assert.equal(P.missions(p, '2026-01-11').items.find(function (i) { return i.key === 'online'; }).done, false);
});

test('progresso: ofensiva (streak), recorde e histórico limitado', function () {
  let p = P.emptyProgress();
  p = P.recordGame(p, { mode: 'local', result: 'draw', dateKey: '2026-03-01' });
  assert.equal(p.stats.streak, 1);
  p = P.recordGame(p, { mode: 'local', result: 'draw', dateKey: '2026-03-02' });
  assert.equal(p.stats.streak, 2);
  p = P.recordGame(p, { mode: 'local', result: 'draw', dateKey: '2026-03-02' });
  assert.equal(p.stats.streak, 2);
  p = P.recordGame(p, { mode: 'local', result: 'draw', dateKey: '2026-03-04' });
  assert.equal(p.stats.streak, 1);
  assert.equal(p.stats.bestStreak, 2);
  for (let i = 0; i < 40; i++) p = P.recordGame(p, { mode: 'local', result: 'draw', dateKey: '2026-03-05', at: i });
  assert.equal(p.history.length, P.MAX_HISTORY);
  assert.equal(P.shiftDateKey('2026-02-28', 1), '2026-03-01');
  assert.equal(P.dateKey(new Date(2026, 0, 5)), '2026-01-05');
});

test('progresso: conquistas desbloqueiam com os marcos', function () {
  let p = P.emptyProgress();
  let ach = P.achievements(p);
  assert.equal(ach.every(function (a) { return !a.unlocked; }), true);
  p = P.recordGame(p, { mode: 'cpu', result: 'win', level: 'master', dateKey: '2026-04-01' });
  ach = P.achievements(p);
  assert.equal(ach.find(function (a) { return a.id === 'first-game'; }).unlocked, true);
  assert.equal(ach.find(function (a) { return a.id === 'first-win'; }).unlocked, true);
  assert.equal(ach.find(function (a) { return a.id === 'cpu-master'; }).unlocked, true);
  for (let i = 0; i < 10; i++) p = P.recordTacticsSolve(p, '2026-04-01');
  ach = P.achievements(p);
  assert.equal(ach.find(function (a) { return a.id === 'tactics-10'; }).unlocked, true);
  for (let i = 0; i < 9; i++) p = P.recordGame(p, { mode: 'online', result: 'win', dateKey: '2026-04-01' });
  ach = P.achievements(p);
  assert.equal(ach.find(function (a) { return a.id === 'online-5'; }).unlocked, true);
  assert.equal(ach.find(function (a) { return a.id === 'ten-games'; }).unlocked, true);
});
