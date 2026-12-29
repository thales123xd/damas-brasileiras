'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../js/engine.js');
const AI = require('../js/ai.js');
const A = require('../js/analysis.js');

function empty() { return new Array(64).fill(0); }
function put(board, entries) {
  for (const [sq, piece] of Object.entries(entries)) board[E.parseSquare(sq)] = piece;
  return board;
}
function stateFrom(board, turn) {
  const t = turn || E.WHITE;
  const st = {
    board: board.slice(), turn: t, status: 'playing', result: null, moves: [],
    halfmoveKings: 0, repetition: {}, endgame: { type: E.classifyEndgame(board), plies: 0 }
  };
  st.repetition[E.positionKey(st.board, t)] = 1;
  return st;
}
function pdnGame() {
  const tokens = ['g3-h4', 'f6-e5', 'e3-d4', 'e7-f6', 'd4-c5', 'b6xd4', 'd2-e3', 'e5-f4'];
  let st = E.createGame();
  for (const token of tokens) {
    const r = E.playPath(st, token);
    assert.ok(r, token);
    st = r.state;
  }
  return st;
}

test('calculadora: classifica perdas em fracasso, impreciso, brilhante, genial e boa', () => {
  assert.equal(A.classifyMetrics({ loss: 160, margin: 0 }), 'fracasso');
  assert.equal(A.classifyMetrics({ loss: 45, margin: 0 }), 'impreciso');
  assert.equal(A.classifyMetrics({ loss: 0, margin: 20, isBest: true }), 'boa');
  assert.equal(A.classifyMetrics({ loss: 0, margin: 80, isBest: true }), 'brilhante');
  assert.equal(A.classifyMetrics({ loss: 0, margin: 130, isBest: true, sacrifice: true }), 'genial');
  assert.equal(A.classifyMetrics({ loss: 0, margin: 130, isBest: true, sacrifice: false }), 'brilhante');
  assert.equal(A.classifyMetrics({ loss: 0, margin: 200, isBest: true }), 'genial');
  assert.equal(A.classifyMetrics({ loss: 15, margin: -30, isBest: false }), 'boa');
  assert.equal(A.classifyMetrics({ loss: 0, margin: 40, isBest: true, forcedWin: true }), 'brilhante');
  for (const key of ['genial', 'brilhante', 'impreciso', 'fracasso', 'boa']) {
    assert.ok(A.RATINGS[key] && A.RATINGS[key].label);
  }
});

test('calculadora: analisa a partida do PDN e reconhece a captura de 4 peças', () => {
  const st = pdnGame();
  const game = E.playPath(st, 'e3xc5xe7xg5xe3');
  assert.ok(game);
  const analysis = A.analyzeGame(game.state, { maxDepth: 5, timeLimit: 80 });
  assert.equal(analysis.moves.length, 9);
  assert.equal(analysis.summary.total, 9);
  assert.equal(analysis.summary.counts.boa + analysis.summary.counts.brilhante +
    analysis.summary.counts.genial + analysis.summary.counts.impreciso +
    analysis.summary.counts.fracasso, 9);

  const last = analysis.moves[8];
  assert.equal(last.notation, 'e3xc5xe7xg5xe3');
  assert.equal(last.color, E.WHITE);
  assert.deepEqual(last.move.path.map(E.squareName), ['e3', 'c5', 'e7', 'g5', 'e3']);
  assert.deepEqual(last.move.captures.map(E.squareName), ['d4', 'd6', 'f6', 'f4']);
  assert.equal(last.move.captures.length, 4);
  assert.equal(last.rating, 'boa');
  assert.equal(last.loss, 0);
  assert.equal(last.bestNotation, 'e3xc5xe7xg5xe3');

  // O lance e5-f4 das pretas entregou a captura de 4 peças: erro grave.
  assert.equal(analysis.moves[7].notation, 'e5-f4');
  assert.equal(analysis.moves[7].rating, 'fracasso');
  assert.ok(analysis.summary.counts.fracasso >= 1);
});

test('calculadora: lance que entrega uma peça é classificado como fracasso', () => {
  const b = put(empty(), { c3: 1, e5: -1 });
  const st = stateFrom(b, E.WHITE);
  const legal = E.generateMoves(b, E.WHITE);
  const bad = legal.find(m => E.moveNotation(m) === 'c3-d4');
  const safe = legal.find(m => E.moveNotation(m) === 'c3-b4');
  assert.ok(bad && safe);
  const badRes = A.analyzeMove(st, bad, { maxDepth: 5, timeLimit: 60 });
  const safeRes = A.analyzeMove(st, safe, { maxDepth: 5, timeLimit: 60 });
  assert.equal(badRes.rating, 'fracasso');
  assert.ok(badRes.loss >= A.THRESHOLDS.fracasso);
  assert.ok(safeRes.loss < A.THRESHOLDS.fracasso);
  assert.ok(['boa', 'brilhante', 'genial'].includes(safeRes.rating));
});

test('calculadora: reconhece sacrifício/única jogada forte como brilhante ou genial', () => {
  // Brancas com dama em a1, pedra em c3 e pretas com peça em d4: c3-d4? Não:
  // usamos métricas diretas para os rótulos especiais e confirmamos que um lance
  // que oferece uma peça, mas continua sendo o melhor, pode receber destaque.
  const sacrifice = A.classifyMetrics({ loss: 0, margin: 80, isBest: true, sacrifice: true });
  assert.equal(sacrifice, 'brilhante');
  const genius = A.classifyMetrics({ loss: 0, margin: 150, isBest: true, sacrifice: true });
  assert.equal(genius, 'genial');
  const forced = A.classifyMetrics({ loss: 0, margin: 80, isBest: true, forcedWin: true });
  assert.equal(forced, 'brilhante');
});

test('calculadora: modo assíncrono informa progresso e devolve a mesma análise', async () => {
  const g = E.createGame();
  const played = E.playPath(g, 'g3-h4');
  const game = E.playPath(played.state, 'f6-e5').state;
  const progress = [];
  const result = await new Promise((resolve, reject) => {
    A.analyzeGameAsync(game, { maxDepth: 2, timeLimit: 30 }, function (p) {
      progress.push(p.done);
    }, function (done) {
      if (done.error) reject(done.error); else resolve(done);
    });
  });
  assert.deepEqual(progress, [1, 2]);
  assert.equal(result.moves.length, 2);
  assert.equal(result.summary.total, 2);
  assert.equal(result.moves[0].notation, 'g3-h4');
  assert.equal(result.moves[1].notation, 'f6-e5');
  const sync = A.analyzeGame(game, { maxDepth: 2, timeLimit: 30 });
  assert.deepEqual(result.moves.map(m => m.rating), sync.moves.map(m => m.rating));
});

test('IA: avalia todos os lances legais e os novos níveis jogam legalmente', () => {
  const g = E.createGame();
  const ranked = AI.evaluateAllMoves(g.board, g.turn, { maxDepth: 3, timeLimit: 80 });
  assert.equal(ranked.moves.length, E.generateMoves(g.board, g.turn).length);
  assert.ok(ranked.moves.every(x => Number.isFinite(x.score)));
  for (const level of ['coach', 'master']) {
    assert.ok(AI.LEVELS[level], level);
    const res = AI.search(g.board, g.turn, level, { timeLimit: 180 });
    assert.ok(res && res.move, level);
    assert.ok(E.moveKey(res.move) && E.generateMoves(g.board, g.turn).some(m => E.moveKey(m) === E.moveKey(res.move)), level);
  }
});
