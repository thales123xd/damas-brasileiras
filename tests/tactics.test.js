'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../js/tactics.js');
const E = require('../js/engine.js');
const AI = require('../js/ai.js');

function boardOf(p) {
  return T.parseBoard(p.board);
}

test('tática: pacote tem 40 desafios válidos, distribuídos em dificuldade e motivos', function () {
  assert.equal(T.PUZZLES.length, 40);
  const ids = new Set();
  const byDiff = { 1: 0, 2: 0, 3: 0 };
  const byMotif = {};
  T.PUZZLES.forEach(function (p) {
    assert.ok(!ids.has(p.id), 'id repetido: ' + p.id);
    ids.add(p.id);
    assert.equal(p.board.length, 64, p.id + ' tabuleiro com 64 casas');
    assert.match(p.board, /^[wWbB.]+$/, p.id + ' caracteres válidos');
    assert.ok(boardOf(p), p.id + ' tabuleiro parseável');
    assert.ok(p.turn === 1 || p.turn === -1, p.id + ' turno válido');
    assert.ok(byDiff[p.difficulty] !== undefined, p.id + ' dificuldade 1..3');
    byDiff[p.difficulty] += 1;
    assert.ok(T.MOTIF_LABELS[p.motif], p.id + ' motivo conhecido');
    byMotif[p.motif] = (byMotif[p.motif] || 0) + 1;
    assert.ok(p.title && p.title.length >= 3, p.id + ' título');
    assert.ok(p.hint && p.hint.length >= 10, p.id + ' dica');
    assert.ok(p.explanation && p.explanation.length >= 10, p.id + ' explicação');
    assert.ok(p.solution && p.solution.length >= 5, p.id + ' solução');
  });
  assert.deepEqual(byDiff, { 1: 14, 2: 13, 3: 13 });
  assert.equal(Object.keys(byMotif).length, 5);
  assert.equal(byMotif.quiet, 8);
  assert.equal(byMotif.chain, 8);
  assert.equal(byMotif.king, 8);
  assert.equal(T.puzzleById('t01').id, 't01');
  assert.equal(T.puzzleById('inexistente'), null);
});

test('tática: todas as soluções são legais e são a única melhor jogada pela IA', function () {
  T.PUZZLES.forEach(function (p) {
    const board = boardOf(p);
    const state = { board: board, turn: p.turn, status: 'playing', moves: [] };
    const res = E.playPath(state, p.solution);
    assert.ok(res, p.id + ': solução ' + p.solution + ' precisa ser legal');
    const legal = E.generateMoves(board, p.turn).map(E.moveNotation);
    assert.ok(legal.indexOf(p.solution) >= 0, p.id + ': solução listada nos lances legais');

    const analysis = AI.evaluateAllMoves(board, p.turn, { maxDepth: 6, timeLimit: 1500 });
    assert.equal(analysis.depth, 6, p.id + ': IA conclui profundidade 6');
    const rows = analysis.moves.map(function (m) {
      return { san: E.moveNotation(m.move), score: m.score };
    }).sort(function (a, b) { return b.score - a.score; });
    assert.equal(rows[0].san, p.solution, p.id + ': solução é o melhor lance (top=' + rows[0].san + ')');
    assert.ok(rows[0].score - rows[1].score >= 20,
      p.id + ': melhor lance se destaca do segundo (' + rows[0].score + ' vs ' + rows[1].score + ')');
  });
});

test('tática: datas, hash e Tática do Dia são determinísticos e cobrem as três dificuldades', function () {
  assert.equal(T.isDateKey('2026-12-29'), true);
  assert.equal(T.isDateKey('2026-02-29'), false);
  assert.equal(T.isDateKey('2026-13-01'), false);
  assert.equal(T.isDateKey('29/12/2026'), false);
  assert.equal(T.prevDateKey('2026-01-01'), '2025-12-31');
  assert.equal(T.nextDateKey('2024-02-28'), '2024-02-29');
  assert.equal(T.localDateKey(new Date(2026, 11, 29, 12)), '2026-12-29');
  assert.equal(T.utcDateKey(new Date(Date.UTC(2026, 11, 29, 12))), '2026-12-29');
  assert.equal(T.hashString('abc'), T.hashString('abc'));

  const a = T.dailyPuzzles('2026-12-29');
  const b = T.dailyPuzzles('2026-12-29');
  assert.deepEqual(a.map(function (p) { return p.id; }), b.map(function (p) { return p.id; }));
  assert.deepEqual(a.map(function (p) { return p.difficulty; }), [1, 2, 3]);
  assert.deepEqual(a.map(function (p) { return T.DIFFICULTY_KEYS[p.difficulty]; }), ['easy', 'medium', 'hard']);
  assert.equal(new Set(a.map(function (p) { return p.id; })).size, 3);
  let varied = new Set();
  for (let d = 1; d <= 20; d++) {
    const key = '2026-01-' + String(d).padStart(2, '0');
    const picks = T.dailyPuzzles(key);
    assert.deepEqual(picks.map(function (p) { return p.difficulty; }), [1, 2, 3]);
    varied.add(picks.map(function (p) { return p.id; }).join(','));
  }
  assert.ok(varied.size >= 5, 'a seleção diária varia ao longo dos dias');
  // fallback para data inválida usa a data local atual
  const fallback = T.dailyPuzzles('invalida');
  assert.equal(fallback.length, 3);
});

test('tática: estatísticas locais normalizam dados corrompidos', function () {
  const empty = T.normalizeStats(null);
  assert.equal(empty.totalSolved, 0);
  assert.equal(empty.rushBest, 0);
  assert.deepEqual(empty.daily, {});
  assert.deepEqual(empty.runs, []);
  const messy = T.normalizeStats({
    totalSolved: -5, rushBest: '120', rushRuns: 2.9,
    daily: { '2026-12-29': true, '2026-02-30': true, 'x': true },
    dailyProgress: { '2026-12-28': { easy: true, medium: 0, hard: 'sim' }, 'bad': { easy: true } },
    dailyStreak: 4, bestDailyStreak: 1,
    runs: [{ at: 1, score: 100, solved: 2 }, null, { score: -3, solved: 'x' }]
  });
  assert.equal(messy.totalSolved, 0);
  assert.equal(messy.rushBest, 120);
  assert.equal(messy.rushRuns, 2);
  assert.deepEqual(Object.keys(messy.daily).sort(), ['2026-12-29']);
  assert.equal(messy.dailyProgress['2026-12-28'].hard, true);
  assert.equal(messy.dailyProgress.bad, undefined);
  assert.equal(messy.bestDailyStreak, 4);
  assert.equal(messy.runs.length, 2);
  assert.equal(messy.runs[1].score, 0);
  assert.equal(T.normalizeStats(messy).bestDailyStreak, 4);
});

test('tática: Tática do Dia registra acerto uma vez, completa o dia e mantém sequência', function () {
  const day1 = '2026-12-28';
  const day2 = '2026-12-29';
  let stats = T.emptyStats();
  assert.equal(T.dailyProgress(stats, day2).solvedCount, 0);

  let r = T.applyDailySolve(stats, day2, 'easy');
  assert.equal(r.newlySolved, true);
  assert.equal(r.completedDay, false);
  assert.equal(r.stats.totalSolved, 1);
  stats = r.stats;

  // repetir o mesmo desafio não conta de novo
  r = T.applyDailySolve(stats, day2, 'easy');
  assert.equal(r.newlySolved, false);
  assert.equal(r.stats.totalSolved, 1);
  stats = r.stats;

  r = T.applyDailySolve(stats, day2, 'medium');
  assert.equal(r.stats.totalSolved, 2);
  assert.equal(r.completedDay, false);
  stats = r.stats;

  r = T.applyDailySolve(stats, day2, 'hard');
  assert.equal(r.newlySolved, true);
  assert.equal(r.completedDay, true);
  assert.equal(r.firstCompletion, true);
  assert.equal(r.stats.dailyStreak, 1);
  assert.equal(r.stats.bestDailyStreak, 1);
  assert.equal(r.stats.daily[day2], true);
  assert.equal(T.dailyProgress(r.stats, day2).complete, true);
  assert.equal(r.stats.totalSolved, 3);
  stats = r.stats;

  // repetir o dia completo não altera a sequência
  r = T.applyDailySolve(stats, day2, 'hard');
  assert.equal(r.firstCompletion, false);
  assert.equal(r.stats.dailyStreak, 1);
  assert.equal(r.stats.totalSolved, 3);
  stats = r.stats;

  // dia anterior completo cria sequência de 2
  stats = T.applyDailySolve(stats, day1, 'easy').stats;
  stats = T.applyDailySolve(stats, day1, 'medium').stats;
  stats = T.applyDailySolve(stats, day1, 'hard').stats;
  assert.equal(stats.dailyStreak, 2);
  assert.equal(stats.bestDailyStreak, 2);
  assert.equal(T.activeDailyStreak(stats.daily, day2), 2);
  assert.equal(T.activeDailyStreak(stats.daily, '2026-12-30'), 2, 'dia seguinte ainda mantém a sequência ativa');
  assert.equal(T.activeDailyStreak(stats.daily, '2026-12-31'), 0, 'dois dias sem treinar quebram a sequência');
  assert.equal(T.streakEndingAt(stats.daily, day1), 1);

  // entradas inválidas são ignoradas
  const bad = T.applyDailySolve(stats, '2026-02-30', 'easy');
  assert.equal(bad.newlySolved, false);
  assert.equal(bad.stats.totalSolved, stats.totalSolved);
  assert.equal(T.applyDailySolve(stats, day2, 'extremo').newlySolved, false);
});

test('tática: Rush Tático soma pontos, guarda recorde e limita histórico', function () {
  assert.equal(T.RUSH_SECONDS, 180);
  assert.equal(T.RUSH_LIVES, 3);
  assert.equal(T.rushPoints(1, 0), 100);
  assert.equal(T.rushPoints(2, 0), 160);
  assert.equal(T.rushPoints(3, 0), 240);
  assert.equal(T.rushPoints(1, 2), 140);
  assert.equal(T.rushPoints(3, 99), 240 + 5 * T.RUSH_STREAK_BONUS);
  assert.equal(T.rushPoints(9, -3), 100);

  let stats = T.emptyStats();
  let r = T.applyRushResult(stats, 540, 4, 1000);
  assert.equal(r.newBest, true);
  assert.equal(r.stats.rushBest, 540);
  assert.equal(r.stats.rushRuns, 1);
  assert.equal(r.stats.totalSolved, 4);
  assert.equal(r.stats.runs[0].score, 540);
  assert.equal(r.stats.runs[0].solved, 4);
  stats = r.stats;

  r = T.applyRushResult(stats, 300, 2, 2000);
  assert.equal(r.newBest, false);
  assert.equal(r.stats.rushBest, 540);
  assert.equal(r.stats.rushRuns, 2);
  assert.equal(r.stats.runs[0].score, 300);
  stats = r.stats;

  r = T.applyRushResult(stats, 0, 0, 3000);
  assert.equal(r.stats.totalSolved, 6);
  assert.equal(r.stats.rushBest, 540);
  stats = r.stats;

  for (let i = 0; i < 12; i++) stats = T.applyRushResult(stats, 100 + i, 1, 4000 + i).stats;
  assert.equal(stats.runs.length, 10);
  assert.equal(stats.runs[0].score, 111);
  assert.equal(stats.rushRuns, 15);
  assert.equal(T.normalizeStats(stats).runs.length, 10);
});

test('tática: shufflePuzzles aceita gerador determinístico e não altera a lista original', function () {
  const src = [1, 2, 3, 4, 5];
  const seq = function () { return 0; }; // sempre escolhe o índice 0
  const out = T.shufflePuzzles(src, seq);
  assert.deepEqual(src, [1, 2, 3, 4, 5]);
  assert.deepEqual(out.slice().sort(), [1, 2, 3, 4, 5]);
  assert.notDeepEqual(out, src);
  const mid = T.shufflePuzzles(T.PUZZLES, function () { return 0.5; });
  assert.equal(mid.length, T.PUZZLES.length);
});
