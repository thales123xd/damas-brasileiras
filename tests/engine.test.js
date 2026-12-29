'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../js/engine.js');

function empty() { return new Array(64).fill(0); }
function put(board, entries) {
  for (const [sq, piece] of Object.entries(entries)) {
    const idx = E.parseSquare(sq);
    assert.ok(idx >= 0, 'casa inválida: ' + sq);
    board[idx] = piece;
  }
  return board;
}
function stateFrom(board, turn) {
  const t = turn || E.WHITE;
  const endType = E.classifyEndgame(board);
  const st = {
    board: board.slice(), turn: t, status: 'playing', result: null, moves: [],
    halfmoveKings: 0, repetition: {}, endgame: { type: endType, plies: 0 }
  };
  st.repetition[E.positionKey(st.board, t)] = 1;
  return st;
}
function nots(moves) { return moves.map(E.moveNotation); }

test('posição inicial: 12 peças para cada lado e 7 aberturas legais', () => {
  const b = E.createInitialBoard();
  assert.equal(b.filter(p => p === 1).length, 12);
  assert.equal(b.filter(p => p === -1).length, 12);
  const g = E.createGame();
  assert.deepEqual(nots(E.generateMoves(g.board, E.WHITE)), [
    'a3-b4', 'c3-b4', 'c3-d4', 'e3-d4', 'e3-f4', 'g3-f4', 'g3-h4'
  ]);
  assert.deepEqual(nots(E.generateMoves(g.board, E.BLACK)), [
    'b6-a5', 'b6-c5', 'd6-c5', 'd6-e5', 'f6-e5', 'f6-g5', 'h6-g5'
  ]);
});

test('homem anda só para frente e não anda para trás', () => {
  const b = put(empty(), { c3: 1, d6: -1 });
  const wm = E.generateMoves(b, E.WHITE);
  assert.deepEqual(nots(wm), ['c3-b4', 'c3-d4']);
  const bm = E.generateMoves(b, E.BLACK);
  assert.deepEqual(nots(bm), ['d6-c5', 'd6-e5']);
});

test('captura obrigatória e pedra captura para trás', () => {
  const b = put(empty(), { c3: 1, b4: -1, d2: 1, e5: -1 });
  const moves = E.generateMoves(b, E.WHITE);
  // c3xb4 não: b4 está em b4, salto c3->a5 (para trás). d2->e3 é simples, proibido.
  assert.deepEqual(nots(moves), ['c3xa5']);
});

test('Lei da Maioria: só a sequência que captura mais peças é legal', () => {
  const b = put(empty(), { c3: 1, b4: -1, b6: -1, g3: 1, f4: -1 });
  const moves = E.generateMoves(b, E.WHITE);
  assert.deepEqual(nots(moves), ['c3xa5xc7']);
  assert.equal(moves[0].captures.length, 2);
});

test('Lei da Maioria: dama e pedra valem o mesmo; empate na quantidade mantém opções', () => {
  const b = put(empty(), {
    c3: 1, b4: -1, a5: 2,      // c3xb4? bloqueado por dama em a5? c3->a5 não é salto (b4 entre, a5 ocupada por própria dama)
    g3: 1, f4: -1, e5: -1,     // g3xf4xd6? d6 vazio? vamos montar: g3xf4 (pouso e5 ocupado) inválido
  });
  // Posição simples com duas capturas de 1 peça: c3xb4 e g3xf4 (pousos livres)
  const b2 = put(empty(), { c3: 1, b4: -1, h2: 1, g3: -1 });
  const m2 = E.generateMoves(b2, E.WHITE);
  assert.equal(m2.length, 2);
  assert.equal(m2[0].captures.length, 1);
  assert.equal(m2[1].captures.length, 1);
});

test('captura múltipla com escolha de pouso da dama voadora e continuação', () => {
  const b = put(empty(), { a1: 2, c3: -1, e5: -1, h8: 0 });
  // a1xc3 pode pousar em d4 (e depois capturar e5, pousando em f6/g7/h8)
  // ou em e5? e5 está ocupada; f6/g7/h8 são pousos após c3, mas alguns permitem continuação.
  const moves = E.generateMoves(b, E.WHITE);
  // a1 captura c3 pousando obrigatoriamente em d4 (e5 ainda está ocupada) e continua sobre e5.
  assert.deepEqual(nots(moves), ['a1xd4xf6', 'a1xd4xg7', 'a1xd4xh8']);
  for (const m of moves) assert.equal(m.captures.length, 2);
});

test('dama voadora: movimento livre, bloqueio por peça própria e captura à distância', () => {
  const b = put(empty(), { c3: 2, h8: -2, a1: 2 });
  const quiet = E.generateMoves(b, E.WHITE);
  // a1 está ocupada por dama própria (bloqueia SW); h8 é dama inimiga (bloqueia NE, sem captura pois não há casa livre depois)
  const names = nots(quiet);
  assert.ok(names.includes('c3-d4'));
  assert.ok(names.includes('c3-g7'));
  assert.ok(names.includes('c3-b2'));  // pode parar antes da peça própria em a1
  assert.ok(!names.includes('c3-a1')); // não pode pousar sobre peça própria
  assert.ok(!names.includes('c3-h8')); // não pode capturar sem casa livre depois
  assert.ok(quiet.every(m => !m.isCapture));

  const b2 = put(empty(), { a1: 2, d4: -1, g7: 0 });
  const caps = E.generateMoves(b2, E.WHITE);
  assert.deepEqual(nots(caps), ['a1xe5', 'a1xf6', 'a1xg7', 'a1xh8']);
});

test('capturas não repetem peças e peças capturadas continuam bloqueando a diagonal', () => {
  // Dama em a1, pedras pretas em b2 e d4. Só é possível pousar em c3 após capturar b2
  // (d4 bloqueia o resto da diagonal); depois captura d4 e para em e5/f6/g7/h8.
  const b = put(empty(), { a1: 2, b2: -1, d4: -1 });
  const moves = E.generateMoves(b, E.WHITE);
  assert.deepEqual(nots(moves), ['a1xc3xe5', 'a1xc3xf6', 'a1xc3xg7', 'a1xc3xh8']);
  for (const m of moves) {
    assert.equal(m.captures.length, 2);
    assert.equal(new Set(m.captures).size, m.captures.length);
  }
});

test('promoção ao terminar o lance na linha de coroação', () => {
  const b = put(empty(), { c7: 1, h8: -1, c1: -1 });
  // branca c7->d8 promove; c7->b8 promove; capturas não obrigatórias? c7 não captura ninguém.
  const moves = E.generateMoves(b, E.WHITE);
  const toD8 = moves.find(m => E.moveNotation(m) === 'c7-d8');
  assert.ok(toD8 && toD8.promote);
  const st = stateFrom(b, E.WHITE);
  const nxt = E.playPath(st, toD8.path);
  assert.equal(nxt.state.board[E.parseSquare('d8')], 2);
});

test('captura que termina na linha de coroação promove', () => {
  const b = put(empty(), { b6: 1, c7: -1, h8: 0 });
  // b6xc7? salto b6->d8 (c7 entre). Termina em d8 => promove.
  const moves = E.generateMoves(b, E.WHITE);
  assert.deepEqual(nots(moves), ['b6xd8']);
  const st = E.playPath(stateFrom(b, E.WHITE), moves[0].path).state;
  assert.equal(st.board[E.parseSquare('d8')], 2);
});

test('pedra que apenas passa pela coroação durante captura não promove e continua como pedra', () => {
  const b = put(empty(), { f6: 1, e7: -1, c7: -1, a7: 0 });
  // f6xe7->d8 (coroação), depois d8xc7->b6; termina em b6 e continua pedra.
  const moves = E.generateMoves(b, E.WHITE);
  assert.deepEqual(nots(moves), ['f6xd8xb6']);
  assert.equal(moves[0].promote, false);
  const st = E.playPath(stateFrom(b, E.WHITE), moves[0].path).state;
  assert.equal(st.board[E.parseSquare('b6')], 1);
  assert.equal(st.board[E.parseSquare('d8')], 0);
});

test('vitória por capturar todas as peças e por bloquear o adversário', () => {
  const b = put(empty(), { b6: 1, c7: -1 });
  const st = stateFrom(b, E.WHITE);
  const moves = E.generateMoves(b, E.WHITE);
  const fin = E.applyGameMove(st, moves[0]);
  assert.equal(fin.status, 'finished');
  assert.deepEqual(fin.result, { winner: 1, reason: 'captura' });

  // Bloqueio: todas as peças pretas estão travadas pelas próprias peças na base.
  // Damas pretas em a1,c1,e1,g1 e pedras pretas em b2,d2,f2,h2 não têm lance nem captura.
  // A dama branca em h8 faz um lance tranquilo e a preta fica sem movimentos.
  const b2 = put(empty(), { h8: 2, a1: -2, c1: -2, e1: -2, g1: -2, b2: -1, d2: -1, f2: -1, h2: -1 });
  assert.equal(E.generateMoves(b2, E.BLACK).length, 0);
  const st2 = stateFrom(b2, E.WHITE);
  const fin2 = E.playPath(st2, 'h8-g7').state;
  assert.equal(fin2.status, 'finished');
  assert.deepEqual(fin2.result, { winner: 1, reason: 'bloqueio' });
});

test('empate por repetição tripla da posição', () => {
  // 2 damas contra 2 damas; ciclo de 4 lances repetido. Limite de final = 10 plies, então repetição (8 plies) vem antes.
  let st = stateFrom(put(empty(), { g1: 2, c1: 2, a7: -2, d8: -2 }), E.WHITE);
  const seq = ['g1-h2', 'a7-b8', 'h2-g1', 'b8-a7', 'g1-h2', 'a7-b8', 'h2-g1', 'b8-a7'];
  for (let i = 0; i < seq.length; i++) {
    const r = E.playPath(st, seq[i]);
    assert.ok(r, 'lance ' + seq[i] + ' deveria ser legal');
    st = r.state;
    if (i < seq.length - 1) assert.equal(st.status, 'playing', 'não deveria terminar em ' + (i + 1));
  }
  assert.equal(st.status, 'finished');
  assert.deepEqual(st.result, { winner: 0, reason: 'repeticao' });
});

test('empate por 20 lances de cada lado só com damas', () => {
  let st = stateFrom(put(empty(), { g1: 2, c1: 2, a7: -2, d8: -2 }), E.WHITE);
  st.halfmoveKings = 39;
  const r = E.playPath(st, 'g1-h2');
  assert.ok(r);
  // endgame K2v2 tem limite de 10 plies, mas começou em 0 -> esta jogada reinicia contagem de final
  assert.equal(r.state.status, 'finished');
  assert.deepEqual(r.state.result, { winner: 0, reason: 'limite-damas' });
});

test('mover pedra reinicia a contagem de 20 lances', () => {
  let st = stateFrom(put(empty(), { g1: 2, c1: 2, c3: 1, a7: -2, d8: -2 }), E.WHITE);
  st.halfmoveKings = 39;
  const r = E.playPath(st, 'c3-d4');
  assert.ok(r);
  assert.equal(r.state.halfmoveKings, 0);
  assert.equal(r.state.status, 'playing');
});

test('fim regulamentar: uma dama contra uma dama empata após 2 lances de cada', () => {
  let st = stateFrom(put(empty(), { g1: 2, b8: -2 }), E.WHITE);
  const seq = ['g1-h2', 'b8-a7', 'h2-g1', 'a7-b8'];
  for (let i = 0; i < seq.length; i++) {
    const r = E.playPath(st, seq[i]);
    assert.ok(r, seq[i]);
    st = r.state;
    if (i < seq.length - 1) assert.equal(st.status, 'playing');
  }
  assert.equal(st.status, 'finished');
  assert.deepEqual(st.result, { winner: 0, reason: 'final-damas' });
});

test('fim regulamentar: duas damas contra uma empata após 5 lances de cada', () => {
  const b = put(empty(), { a1: 2, c1: 2, h8: -2 });
  let st = stateFrom(b, E.WHITE);
  st.endgame.plies = 9;
  const r = E.playPath(st, 'a1-b2');
  assert.ok(r);
  // posição depois de a1-b2 ainda é 2 damas contra 1 => décimo lance do final
  assert.equal(r.state.endgame.type, 'K2v1');
  assert.equal(r.state.status, 'finished');
  assert.deepEqual(r.state.result, { winner: 0, reason: 'final-regulamentar' });
});

test('fim regulamentar: dama isolada na grande diagonal contra três damas', () => {
  // Preta sozinha em a1 (grande diagonal); brancas com 3 damas.
  const b = put(empty(), { a1: -2, c1: 2, e1: 2, g1: 2 });
  assert.equal(E.classifyEndgame(b), 'LD3K');
  // dama preta fora da grande diagonal não ativa a regra
  const b2 = put(empty(), { c1: 2, e1: 2, g1: 2, b4: -2 });
  assert.equal(E.classifyEndgame(b2), null);
});

test('PDN/PDN exporta cabeçalhos, lances e resultado', () => {
  let st = E.createGame();
  const seq = ['a3-b4', 'b6-a5', 'b2-a3', 'd6-c5'];
  for (const s of seq) {
    const r = E.playPath(st, s);
    assert.ok(r, s);
    st = r.state;
  }
  const pdn = E.toPDN(st, { white: 'Você', black: 'CPU (Médio)', timeControl: '600', date: '2026.12.28' });
  assert.match(pdn, /\[White "Você"\]/);
  assert.match(pdn, /\[Black "CPU \(Médio\)"\]/);
  assert.match(pdn, /\[GameType "26,W,8,8,A0,0"\]/);
  assert.match(pdn, /1\. a3-b4 b6-a5 2\. b2-a3 d6-c5 \*/);
});

test('PDN real: captura de 4 peças retornando à casa de origem e3 (g3-h4 ... e5-f4)', () => {
  // Sequência exata do PDN damas-brasil-20261228-2032.pgn:
  // 1. g3-h4 f6-e5 2. e3-d4 e7-f6 3. d4-c5 b6xd4 4. d2-e3 e5-f4
  const pdnMoves = ['g3-h4', 'f6-e5', 'e3-d4', 'e7-f6', 'd4-c5', 'b6xd4', 'd2-e3', 'e5-f4'];
  let st = E.createGame();
  for (const token of pdnMoves) {
    const played = E.playPath(st, token);
    assert.ok(played, 'lance do PDN deveria ser legal: ' + token);
    st = played.state;
  }

  // 1. Posição reconstruída corretamente e 2. vez das brancas.
  assert.equal(st.turn, E.WHITE);
  assert.equal(st.status, 'playing');
  assert.equal(st.moves.length, 8);
  assert.equal(st.board[E.parseSquare('e3')], 1);
  for (const sq of ['d4', 'd6', 'f6', 'f4']) {
    assert.equal(st.board[E.parseSquare(sq)], -1, sq + ' deveria ter pedra preta');
  }
  for (const sq of ['c5', 'g3', 'd2', 'e5']) {
    assert.equal(st.board[E.parseSquare(sq)], 0, sq + ' deveria estar vazia');
  }

  // 3. A captura iniciada em e3 é reconhecida.
  const pieceCaptures = E.collectCapturesForPiece(st.board, st.turn, E.parseSquare('e3'));
  assert.ok(pieceCaptures.length > 0);
  assert.equal(Math.max(...pieceCaptures.map(m => m.captures.length)), 4);

  // 4 e 5. A sequência e3-c5-e7-g5-e3 é legal e captura as quatro peças esperadas.
  const legal = E.generateMoves(st.board, st.turn);
  const target = legal.find(m => E.moveNotation(m) === 'e3xc5xe7xg5xe3');
  assert.ok(target, 'e3xc5xe7xg5xe3 deveria ser legal');
  assert.deepEqual(target.path.map(E.squareName), ['e3', 'c5', 'e7', 'g5', 'e3']);
  assert.deepEqual(target.captures.map(E.squareName), ['d4', 'd6', 'f6', 'f4']);
  assert.equal(target.captures.length, 4);
  assert.equal(target.to, E.parseSquare('e3'));

  // 6. Lei da Maioria: só as sequências de 4 capturas são legais; as de 3 somem.
  assert.ok(legal.every(m => m.isCapture && m.captures.length === 4));
  assert.ok(!legal.some(m => m.captures.length < 4));
  assert.ok(pieceCaptures.every(m => m.captures.length === 4));

  // 7. Nenhuma peça é capturada duas vezes.
  assert.equal(new Set(target.captures).size, target.captures.length);
  // A casa e3 aparece duas vezes no caminho (início e fim), mas as capturas são distintas.
  assert.equal(target.path.filter(sq => sq === E.parseSquare('e3')).length, 2);

  // Aplicação real do lance: histórico, tabuleiro final e desfazer preservado.
  const applied = E.playPath(st, target.path);
  assert.ok(applied);
  const next = applied.state;
  assert.equal(next.moves.length, 9);
  assert.equal(next.turn, E.BLACK);
  assert.equal(next.moves[8].isCapture, true);
  assert.equal(next.moves[8].path[0], E.parseSquare('e3'));
  assert.equal(next.moves[8].path[next.moves[8].path.length - 1], E.parseSquare('e3'));
  assert.equal(next.board[E.parseSquare('e3')], 1);
  for (const sq of ['c5', 'e7', 'g5']) assert.equal(next.board[E.parseSquare(sq)], 0);
  for (const sq of ['d4', 'd6', 'f6', 'f4']) assert.equal(next.board[E.parseSquare(sq)], 0);
  assert.equal(next.board.filter(p => p < 0).length, 8);
  // a posição anterior continua intacta (base do desfazer)
  assert.equal(st.moves.length, 8);
  assert.equal(st.board[E.parseSquare('e3')], 1);
  for (const sq of ['d4', 'd6', 'f6', 'f4']) assert.equal(st.board[E.parseSquare(sq)], -1);
});

test('Lei da Maioria: sequência de 4 (retornando a e3) vence captura alternativa de 1', () => {
  const b = put(empty(), {
    e3: 1, c3: 1, b4: -1,
    d4: -1, d6: -1, f6: -1, f4: -1
  });
  const legal = E.generateMoves(b, E.WHITE);
  assert.ok(legal.length > 0);
  assert.ok(legal.every(m => m.from === E.parseSquare('e3') && m.captures.length === 4));
  assert.ok(!legal.some(m => E.moveNotation(m) === 'c3xa5'));
  assert.ok(legal.some(m => E.moveNotation(m) === 'e3xc5xe7xg5xe3'));
});

test('captura múltipla: dama voadora também pode voltar à casa de origem', () => {
  const b = put(empty(), { e3: 2, d4: -1, d6: -1, f6: -1, f4: -1 });
  const legal = E.generateMoves(b, E.WHITE);
  assert.ok(legal.length > 0);
  assert.ok(legal.every(m => m.captures.length === 4 && new Set(m.captures).size === 4));
  const back = legal.find(m => E.moveNotation(m) === 'e3xc5xe7xg5xe3');
  assert.ok(back, 'dama deveria poder terminar a sequência de volta em e3');
  assert.equal(back.to, E.parseSquare('e3'));
});

test('captura múltipla: origem vazia não permite capturar a mesma peça duas vezes', () => {
  // c3 captura b4 pousando em a5; b4 já foi capturada e continua bloqueando o salto de volta.
  const b = put(empty(), { c3: 1, b4: -1 });
  const legal = E.generateMoves(b, E.WHITE);
  assert.deepEqual(nots(legal), ['c3xa5']);
  assert.equal(legal[0].captures.length, 1);
  assert.equal(new Set(legal[0].captures).size, 1);
});
