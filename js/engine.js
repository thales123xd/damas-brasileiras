/*
 * Damas Brasileiras — motor de regras oficial (64 casas)
 * Regras: captura obrigatória, Lei da Maioria, dama voadora, pedra captura para trás,
 * promoção apenas ao terminar o lance na linha de coroação.
 * Funciona no navegador (window.DamasEngine), em Web Workers e no Node (module.exports).
 */
(function (root) {
  'use strict';

  const WHITE = 1;
  const BLACK = -1;
  const FILES = 'abcdefgh';
  const DIRS = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  const LONG_DIAGONAL = [0, 9, 18, 27, 36, 45, 54, 63]; // a1-b2-...-h8

  const REASONS = {
    captura: 'Todas as peças do adversário foram capturadas',
    bloqueio: 'O adversário ficou sem movimentos',
    repeticao: 'A mesma posição ocorreu três vezes',
    'limite-damas': '20 lances de cada lado só com damas, sem captura ou movimento de pedra',
    'final-regulamentar': 'Final regulamentar empatado (5 lances de cada lado)',
    'final-damas': 'Final de dama contra dama empatado (2 lances de cada lado)',
    desistencia: 'Desistência',
    tempo: 'Tempo esgotado',
    acordo: 'Empate por acordo',
    desconexao: 'Adversário desconectou'
  };

  function sign(piece) {
    return piece > 0 ? 1 : piece < 0 ? -1 : 0;
  }

  function isKing(piece) {
    return Math.abs(piece) === 2;
  }

  function inBoard(r, f) {
    return r >= 0 && r < 8 && f >= 0 && f < 8;
  }

  function createInitialBoard() {
    const board = new Array(64).fill(0);
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        if (((r + f) & 1) !== 0) continue;
        const idx = r * 8 + f;
        if (r <= 2) board[idx] = 1;       // peças brancas (1 = pedra, 2 = dama)
        else if (r >= 5) board[idx] = -1; // peças pretas (-1 = pedra, -2 = dama)
      }
    }
    return board;
  }

  function squareName(idx) {
    return FILES[idx & 7] + ((idx >> 3) + 1);
  }

  function parseSquare(name) {
    if (typeof name !== 'string' || name.length !== 2) return -1;
    const f = FILES.indexOf(name[0].toLowerCase());
    const r = parseInt(name[1], 10) - 1;
    if (f < 0 || r < 0 || r > 7 || ((r + f) & 1) !== 0) return -1;
    return r * 8 + f;
  }

  function moveKey(moveOrPath) {
    const path = Array.isArray(moveOrPath) ? moveOrPath : moveOrPath.path;
    return path.join(',');
  }

  function sortMoves(a, b) {
    if (a.from !== b.from) return a.from - b.from;
    const n = Math.min(a.path.length, b.path.length);
    for (let i = 0; i < n; i++) {
      if (a.path[i] !== b.path[i]) return a.path[i] - b.path[i];
    }
    return a.path.length - b.path.length;
  }

  // Gera todas as sequências de captura completas de uma peça, sem aplicar a Lei da Maioria.
  function collectCapturesForPiece(board, turn, from) {
    const piece = board[from];
    if (!piece || sign(piece) !== turn) return [];
    const kind = Math.abs(piece); // 1 = pedra, 2 = dama
    const results = [];
    // A peça se move durante a sequência: a casa de origem fica vazia (pode ser
    // atravessada, usada como pouso e até como casa final de uma captura).
    // As peças adversárias já capturadas continuam no tabuleiro bloqueando até
    // o fim do lance, e o capturedSet impede que sejam capturadas de novo.
    const occupant = function (sq) { return sq === from ? 0 : board[sq]; };

    function dfs(cur, capturedSet, capturedList, path, extended) {
      const r = cur >> 3;
      const f = cur & 7;

      for (let d = 0; d < 4; d++) {
        const dr = DIRS[d][0];
        const df = DIRS[d][1];

        if (kind === 1) {
          const mr = r + dr, mf = f + df;
          const lr = r + 2 * dr, lf = f + 2 * df;
          if (!inBoard(lr, lf)) continue;
          const mid = mr * 8 + mf;
          const land = lr * 8 + lf;
          const target = occupant(mid);
          if (target !== 0 && sign(target) === -turn && !capturedSet.has(mid) && occupant(land) === 0) {
            extended = true;
            capturedSet.add(mid);
            capturedList.push(mid);
            path.push(land);
            dfs(land, capturedSet, capturedList, path, false);
            path.pop();
            capturedList.pop();
            capturedSet.delete(mid);
          }
        } else {
          // Dama voadora: anda pela diagonal até a primeira peça; se for inimiga ainda não capturada,
          // pode pousar em qualquer casa vazia depois dela.
          let cr = r + dr, cf = f + df;
          while (inBoard(cr, cf)) {
            const sq = cr * 8 + cf;
            const cell = occupant(sq);
            if (cell === 0) {
              cr += dr;
              cf += df;
              continue;
            }
            if (sign(cell) !== -turn || capturedSet.has(sq)) break;
            let lr = cr + dr, lf = cf + df;
            while (inBoard(lr, lf)) {
              const land = lr * 8 + lf;
              if (occupant(land) !== 0) break; // peças capturadas continuam bloqueando até o fim do lance
              extended = true;
              capturedSet.add(sq);
              capturedList.push(sq);
              path.push(land);
              dfs(land, capturedSet, capturedList, path, false);
              path.pop();
              capturedList.pop();
              capturedSet.delete(sq);
              lr += dr;
              lf += df;
            }
            break;
          }
        }
      }

      if (!extended && path.length > 1) {
        results.push({
          from,
          to: cur,
          path: path.slice(),
          captures: capturedList.slice(),
          isCapture: true,
          promote: false
        });
      }
    }

    dfs(from, new Set(), [], [from], false);
    return results;
  }

  // Movimentos legais: se houver captura, só as sequências que capturam o maior número de peças.
  function generateMoves(board, turn) {
    const captures = [];
    for (let i = 0; i < 64; i++) {
      const p = board[i];
      if (p !== 0 && sign(p) === turn) {
        const list = collectCapturesForPiece(board, turn, i);
        for (let k = 0; k < list.length; k++) captures.push(list[k]);
      }
    }

    if (captures.length > 0) {
      let max = 0;
      for (let i = 0; i < captures.length; i++) {
        if (captures[i].captures.length > max) max = captures[i].captures.length;
      }
      const best = captures.filter(function (m) { return m.captures.length === max; });
      best.sort(sortMoves);
      return best;
    }

    const quiet = [];
    for (let from = 0; from < 64; from++) {
      const p = board[from];
      if (p === 0 || sign(p) !== turn) continue;
      const r = from >> 3;
      const f = from & 7;

      if (Math.abs(p) === 1) {
        const dr = turn; // brancas sobem (rank + 1), pretas descem
        for (let s = -1; s <= 1; s += 2) {
          const nr = r + dr, nf = f + s;
          if (!inBoard(nr, nf)) continue;
          const to = nr * 8 + nf;
          if (board[to] !== 0) continue;
          quiet.push({
            from,
            to,
            path: [from, to],
            captures: [],
            isCapture: false,
            promote: (turn === WHITE && nr === 7) || (turn === BLACK && nr === 0)
          });
        }
      } else {
        for (let d = 0; d < 4; d++) {
          let nr = r + DIRS[d][0], nf = f + DIRS[d][1];
          while (inBoard(nr, nf)) {
            const to = nr * 8 + nf;
            if (board[to] !== 0) break;
            quiet.push({
              from,
              to,
              path: [from, to],
              captures: [],
              isCapture: false,
              promote: false
            });
            nr += DIRS[d][0];
            nf += DIRS[d][1];
          }
        }
      }
    }
    quiet.sort(sortMoves);
    return quiet;
  }

  function applyMove(board, move) {
    const next = board.slice();
    const piece = next[move.from];
    const captures = move.captures || [];
    for (let i = 0; i < captures.length; i++) next[captures[i]] = 0;
    next[move.from] = 0;
    let placed = piece;
    if (Math.abs(piece) === 1) {
      const row = move.to >> 3;
      if ((piece === 1 && row === 7) || (piece === -1 && row === 0)) placed = piece * 2;
    }
    next[move.to] = placed;
    return next;
  }

  function positionKey(board, turn) {
    const out = new Array(65);
    out[0] = turn === WHITE ? 'W' : 'B';
    for (let i = 0; i < 64; i++) {
      const p = board[i];
      out[i + 1] = p === 0 ? '.' : p === 1 ? 'w' : p === 2 ? 'W' : p === -1 ? 'b' : 'B';
    }
    return out.join('');
  }

  function countMaterial(board) {
    const m = {
      w: { kings: 0, men: 0, total: 0, kingSquares: [], manSquares: [] },
      b: { kings: 0, men: 0, total: 0, kingSquares: [], manSquares: [] }
    };
    for (let i = 0; i < 64; i++) {
      const p = board[i];
      if (p === 0) continue;
      const side = p > 0 ? m.w : m.b;
      side.total++;
      if (Math.abs(p) === 2) { side.kings++; side.kingSquares.push(i); }
      else { side.men++; side.manSquares.push(i); }
    }
    return m;
  }

  // Finais regulamentares da CBJD (tabela 64 casas).
  const ENDGAME_LIMITS = {
    K1v1: 4,     // uma dama contra uma dama: 2 lances de cada
    K2v1: 10,    // duas damas contra uma: 5 lances de cada
    K2v2: 10,    // duas damas contra duas damas
    K2vKM: 10,   // duas damas contra dama e pedra
    KMv1: 10,    // dama e pedra contra uma dama
    KMvKM: 10,   // dama e pedra contra dama e pedra
    LD3K: 10,    // três damas contra dama isolada na grande diagonal
    LD2KM: 10,   // duas damas e uma pedra contra dama isolada na grande diagonal
    LDK2M: 10    // dama e duas pedras contra dama isolada na grande diagonal
  };

  function classifyEndgame(board) {
    const m = countMaterial(board);
    const w = m.w, b = m.b;
    if (w.total === 0 || b.total === 0) return null;

    // dama isolada na grande diagonal
    const loneW = w.total === 1 && w.kings === 1 && LONG_DIAGONAL.indexOf(w.kingSquares[0]) >= 0;
    const loneB = b.total === 1 && b.kings === 1 && LONG_DIAGONAL.indexOf(b.kingSquares[0]) >= 0;

    if (loneW || loneB) {
      const other = loneW ? b : w;
      if (other.kings === 3 && other.men === 0) return 'LD3K';
      if (other.kings === 2 && other.men === 1) return 'LD2KM';
      if (other.kings === 1 && other.men === 2) return 'LDK2M';
    }

    function isK(side, k) { return side.kings === k && side.men === 0; }

    if (isK(w, 1) && isK(b, 1)) return 'K1v1';
    if ((isK(w, 2) && isK(b, 1)) || (isK(b, 2) && isK(w, 1))) return 'K2v1';
    if (isK(w, 2) && isK(b, 2)) return 'K2v2';
    if ((isK(w, 2) && b.kings === 1 && b.men === 1) || (isK(b, 2) && w.kings === 1 && w.men === 1)) return 'K2vKM';
    if ((w.kings === 1 && w.men === 1 && isK(b, 1)) || (b.kings === 1 && b.men === 1 && isK(w, 1))) return 'KMv1';
    if (w.kings === 1 && w.men === 1 && b.kings === 1 && b.men === 1) return 'KMvKM';
    return null;
  }

  function createGame() {
    const board = createInitialBoard();
    const endType = classifyEndgame(board);
    const state = {
      board,
      turn: WHITE,
      status: 'playing',
      result: null,
      moves: [],
      halfmoveKings: 0,
      repetition: {},
      endgame: { type: endType, plies: 0 }
    };
    state.repetition[positionKey(board, WHITE)] = 1;
    return state;
  }

  function cloneState(state) {
    return JSON.parse(JSON.stringify(state));
  }

  function finish(state, result) {
    if (state.status !== 'playing') return state;
    const next = cloneState(state);
    next.status = 'finished';
    next.result = result;
    return next;
  }

  // Aplica um lance legal e resolve vitória/empate.
  function applyGameMove(state, move) {
    if (state.status !== 'playing') throw new Error('A partida já foi encerrada.');
    const prevTurn = state.turn;
    const piece = state.board[move.from];
    if (!piece || sign(piece) !== prevTurn) throw new Error('Lance inválido: peça inexistente.');

    const capturedPieces = (move.captures || []).map(function (idx) {
      return { idx, piece: state.board[idx] };
    });
    const board = applyMove(state.board, move);
    const nextTurn = -prevTurn;
    const record = {
      from: move.from,
      to: move.to,
      path: move.path.slice(),
      captures: (move.captures || []).slice(),
      isCapture: !!move.isCapture,
      promote: !!move.promote,
      piece,
      capturedPieces
    };

    const onlyKingMoved = !record.isCapture && Math.abs(piece) === 2;
    const halfmoveKings = onlyKingMoved ? (state.halfmoveKings || 0) + 1 : 0;

    const repetition = Object.assign({}, state.repetition);
    const key = positionKey(board, nextTurn);
    repetition[key] = (repetition[key] || 0) + 1;

    const prevEnd = state.endgame || { type: null, plies: 0 };
    const endType = classifyEndgame(board);
    let endPlies = 0;
    if (endType && prevEnd.type === endType) endPlies = prevEnd.plies + 1;
    else if (endType && prevEnd.type && prevEnd.type !== 'K1v1' && endType !== 'K1v1') endPlies = prevEnd.plies + 1;

    const next = {
      board,
      turn: nextTurn,
      status: 'playing',
      result: null,
      moves: state.moves.concat([record]),
      halfmoveKings,
      repetition,
      endgame: { type: endType, plies: endPlies }
    };

    const replies = generateMoves(board, nextTurn);
    if (replies.length === 0) {
      const opponentHasPieces = board.some(function (p) { return p !== 0 && sign(p) === nextTurn; });
      next.status = 'finished';
      next.result = { winner: prevTurn, reason: opponentHasPieces ? 'bloqueio' : 'captura' };
      return next;
    }

    if (repetition[key] >= 3) {
      next.status = 'finished';
      next.result = { winner: 0, reason: 'repeticao' };
    } else if (endType && endPlies >= ENDGAME_LIMITS[endType]) {
      next.status = 'finished';
      next.result = { winner: 0, reason: endType === 'K1v1' ? 'final-damas' : 'final-regulamentar' };
    } else if (halfmoveKings >= 40) {
      next.status = 'finished';
      next.result = { winner: 0, reason: 'limite-damas' };
    }
    return next;
  }

  // Valida e aplica um lance pela sequência de casas (ex.: [from, ...pousos] ou "from,to").
  function playPath(state, pathOrKey) {
    if (state.status !== 'playing') return null;
    const key = Array.isArray(pathOrKey) ? pathOrKey.join(',') : String(pathOrKey);
    const moves = generateMoves(state.board, state.turn);
    for (let i = 0; i < moves.length; i++) {
      if (moveKey(moves[i]) === key || moveNotation(moves[i]) === key) {
        return { state: applyGameMove(state, moves[i]), move: moves[i] };
      }
    }
    return null;
  }

  function resign(state, resigningColor) {
    if (state.status !== 'playing') return state;
    const loser = resigningColor || state.turn;
    return finish(state, { winner: -loser, reason: 'desistencia' });
  }

  function agreeDraw(state) {
    if (state.status !== 'playing') return state;
    return finish(state, { winner: 0, reason: 'acordo' });
  }

  function timeout(state, timedOutColor) {
    if (state.status !== 'playing') return state;
    return finish(state, { winner: -timedOutColor, reason: 'tempo' });
  }

  function resultString(result) {
    if (!result) return '*';
    if (result.winner === 0) return '1/2-1/2';
    return result.winner === WHITE ? '1-0' : '0-1';
  }

  function moveNotation(move) {
    const sep = move.isCapture ? 'x' : '-';
    return move.path.map(squareName).join(sep);
  }

  function moveToPDNToken(move) {
    // PDN alfanumérico: casas de pouso em capturas múltiplas deixam o lance inequívoco.
    return moveNotation(move);
  }

  function terminationLabel(result) {
    if (!result) return 'Partida em andamento';
    if (result.winner === 0) return REASONS[result.reason] || 'Empate';
    return (result.winner === WHITE ? 'Brancas vencem' : 'Pretas vencem') + ': ' +
      (REASONS[result.reason] || 'fim de partida');
  }

  function formatDate(d) {
    const dt = d || new Date();
    const p = function (n) { return String(n).padStart(2, '0'); };
    return dt.getFullYear() + '.' + p(dt.getMonth() + 1) + '.' + p(dt.getDate());
  }

  // Exporta a partida em PDN (Portable Draughts Notation), o "PGN das damas".
  function toPDN(state, meta) {
    const m = meta || {};
    const date = m.date || formatDate();
    const result = resultString(state.result);
    const tags = [
      ['Event', m.event || 'Damas Brasileiras Online'],
      ['Site', m.site || 'Damas Brasileiras Online'],
      ['Date', date],
      ['Round', m.round || '-'],
      ['White', m.white || 'Brancas'],
      ['Black', m.black || 'Pretas'],
      ['Result', result],
      ['GameType', '26,W,8,8,A0,0'],
      ['Variant', 'Damas Brasileiras'],
      ['Rule', 'Captura obrigatoria; Lei da Maioria; dama voadora'],
      ['TimeControl', m.timeControl || '-'],
      ['Termination', terminationLabel(state.result)]
    ];
    const header = tags.map(function (t) {
      const val = String(t[1]).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      return '[' + t[0] + ' "' + val + '"]';
    }).join('\n');

    const tokens = [];
    for (let i = 0; i < state.moves.length; i++) {
      const move = state.moves[i];
      const text = moveToPDNToken(move);
      if (i % 2 === 0) tokens.push((i / 2 + 1) + '. ' + text);
      else tokens.push(text);
    }
    tokens.push(result);

    const lines = [];
    let line = '';
    for (let i = 0; i < tokens.length; i++) {
      if (!line) line = tokens[i];
      else if (line.length + 1 + tokens[i].length > 78) { lines.push(line); line = tokens[i]; }
      else line += ' ' + tokens[i];
    }
    if (line) lines.push(line);

    return header + '\n\n' + lines.join('\n') + '\n';
  }

  const Engine = {
    WHITE, BLACK, FILES, DIRS, LONG_DIAGONAL, REASONS, ENDGAME_LIMITS,
    sign, isKing, inBoard, createInitialBoard, squareName, parseSquare,
    moveKey, generateMoves, collectCapturesForPiece, applyMove,
    positionKey, countMaterial, classifyEndgame, createGame, cloneState,
    applyGameMove, playPath, resign, agreeDraw, timeout, finish,
    resultString, moveNotation, moveToPDNToken, terminationLabel, toPDN
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
  root.DamasEngine = Engine;
})(typeof globalThis !== 'undefined' ? globalThis : this);
