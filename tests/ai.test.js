'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../js/engine.js');
const AI = require('../js/ai.js');

function empty() { return new Array(64).fill(0); }
function put(board, entries) {
  for (const [sq, piece] of Object.entries(entries)) board[E.parseSquare(sq)] = piece;
  return board;
}

test('IA: todos os níveis devolvem um lance legal', () => {
  const g = E.createGame();
  for (const level of ['easy', 'medium', 'hard']) {
    const res = AI.search(g.board, g.turn, level, level === 'hard' ? { timeLimit: 600 } : {});
    assert.ok(res && res.move, level);
    const legal = E.generateMoves(g.board, g.turn).map(E.moveKey);
    assert.ok(legal.includes(E.moveKey(res.move)), level + ' deveria devolver lance legal');
    assert.ok(res.timeMs < 2500, level + ' demorou demais: ' + res.timeMs);
  }
});

test('IA: aproveita captura que elimina todas as peças inimigas', () => {
  const b = put(empty(), { a1: 2, c3: -1 });
  const res = AI.search(b, E.WHITE, 'hard', { timeLimit: 300 });
  assert.ok(res.move.isCapture);
  const next = E.applyGameMove({
    board: b, turn: E.WHITE, status: 'playing', result: null, moves: [], halfmoveKings: 0,
    repetition: { [E.positionKey(b, E.WHITE)]: 1 }, endgame: { type: null, plies: 0 }
  }, res.move);
  assert.equal(next.status, 'finished');
  assert.equal(next.result.winner, E.WHITE);
});

test('IA: em posição sem lances retorna null', () => {
  const b = put(empty(), { a1: -2, c1: -2, e1: -2, g1: -2, b2: -1, d2: -1, f2: -1, h2: -1, h8: 2 });
  assert.equal(AI.search(b, E.BLACK, 'medium'), null);
});

test('IA: reconhece a captura de 4 peças retornando à origem e3', () => {
  let st = E.createGame();
  const pdnMoves = ['g3-h4', 'f6-e5', 'e3-d4', 'e7-f6', 'd4-c5', 'b6xd4', 'd2-e3', 'e5-f4'];
  for (const token of pdnMoves) {
    const r = E.playPath(st, token);
    assert.ok(r, token);
    st = r.state;
  }
  for (const level of ['easy', 'medium', 'hard']) {
    const res = AI.search(st.board, st.turn, level, { timeLimit: 300 });
    assert.ok(res && res.move, level);
    assert.equal(res.move.captures.length, 4, level);
    assert.equal(res.move.path[0], E.parseSquare('e3'), level);
    assert.equal(res.move.path[res.move.path.length - 1], E.parseSquare('e3'), level);
    assert.equal(E.playPath(st, res.move.path) !== null, true, level);
  }
});
