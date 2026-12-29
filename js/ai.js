/*
 * Damas Brasileiras — IA (negamax + alpha-beta + aprofundamento iterativo)
 * Níveis: fácil, médio e difícil. Funciona no navegador, em Worker e no Node.
 */
(function (root) {
  'use strict';

  const E = root.DamasEngine || (typeof require === 'function' ? require('./engine.js') : null);

  const MATE = 100000;
  const INF = 1000000;
  const TIMEOUT = { timeout: true };

  const LEVELS = {
    easy: { maxDepth: 2, timeLimit: 140, randomness: 0.45, blunderWindow: 90, randomMoveChance: 0.22 },
    medium: { maxDepth: 8, timeLimit: 520, randomness: 0, blunderWindow: 0, randomMoveChance: 0 },
    hard: { maxDepth: 18, timeLimit: 1500, randomness: 0, blunderWindow: 0, randomMoveChance: 0 },
    coach: { maxDepth: 12, timeLimit: 850, randomness: 0, blunderWindow: 0, randomMoveChance: 0 },
    master: { maxDepth: 24, timeLimit: 2200, randomness: 0, blunderWindow: 0, randomMoveChance: 0 }
  };

  // ---------------------------------------------------------------- avaliação
  const MAN_VALUE = 100;
  const KING_VALUE = 300;

  const MEN_POS = new Array(64).fill(0);
  const KING_POS = new Array(64).fill(0);
  const ADVANCE = [0, 4, 9, 16, 26, 38, 54, 0];

  for (let i = 0; i < 64; i++) {
    const r = i >> 3;
    const f = i & 7;
    if (((r + f) & 1) !== 0) continue;

    // peões: avanço + centro + colunas centrais; bordas valem menos
    let mp = ADVANCE[r];
    const cd = Math.max(Math.abs(r - 3.5), Math.abs(f - 3.5));
    mp += Math.round((3.5 - cd) * 4);
    if (f === 0 || f === 7) mp -= 5;
    else if (f === 1 || f === 6) mp -= 1;
    // pedra na base protege a promoção do adversário
    if (r === 0) mp += 3;
    MEN_POS[i] = mp;

    // damas: centralização, mobilidade implícita e bônus pela grande diagonal
    const manhattan = Math.abs(r - 3.5) + Math.abs(f - 3.5);
    let kp = Math.round((7 - manhattan) * 3);
    if (i === 0 || i === 63) kp -= 6;
    if (r === f) kp += 5; // grande diagonal a1-h8
    if (r === 1 || r === 6 || f === 1 || f === 6) kp += 2;
    KING_POS[i] = kp;
  }

  function evaluate(board) {
    let score = 0;
    let wCount = 0, bCount = 0;
    let wMaterial = 0, bMaterial = 0;
    for (let i = 0; i < 64; i++) {
      const p = board[i];
      if (p === 0) continue;
      const mir = 63 - i; // espelho 180° para as pretas
      if (p === 1) {
        score += MAN_VALUE + MEN_POS[i]; wCount++; wMaterial += MAN_VALUE;
      } else if (p === 2) {
        score += KING_VALUE + KING_POS[i]; wCount++; wMaterial += KING_VALUE;
      } else if (p === -1) {
        score -= MAN_VALUE + MEN_POS[mir]; bCount++; bMaterial += MAN_VALUE;
      } else {
        score -= KING_VALUE + KING_POS[mir]; bCount++; bMaterial += KING_VALUE;
      }
    }
    // com vantagem material, trocas favorecem quem está na frente
    const diff = wMaterial - bMaterial;
    if (diff > 0) score += Math.min(30, diff * 0.05);
    else if (diff < 0) score += Math.max(-30, diff * 0.05);
    // damas valem um pouco mais quando há poucas peças no tabuleiro
    const total = wCount + bCount;
    if (total <= 8) {
      // pequeno bônus para quem tem mais damas no final
    }
    return score;
  }

  // ---------------------------------------------------------------- Zobrist / TT
  let seed = 0x9e3779b9;
  function rnd32() {
    seed ^= seed << 13; seed >>>= 0;
    seed ^= seed >>> 17;
    seed ^= seed << 5; seed >>>= 0;
    return seed >>> 0;
  }
  // 0: peão branco, 1: dama branca, 2: peão preto, 3: dama preta
  const Z = [[], [], [], []];
  for (let k = 0; k < 4; k++) for (let i = 0; i < 64; i++) Z[k].push(rnd32());
  const Z_TURN = rnd32();

  function pieceType(p) {
    return p === 1 ? 0 : p === 2 ? 1 : p === -1 ? 2 : p === -2 ? 3 : -1;
  }

  function hashBoard(board, turn) {
    let h = turn === E.BLACK ? Z_TURN : 0;
    for (let i = 0; i < 64; i++) {
      const p = board[i];
      if (p !== 0) h ^= Z[pieceType(p)][i];
    }
    return h >>> 0;
  }

  function applyWithHash(board, move, turn, hash) {
    let h = (hash ^ Z_TURN) >>> 0;
    const piece = board[move.from];
    h ^= Z[pieceType(piece)][move.from];
    const caps = move.captures;
    for (let i = 0; i < caps.length; i++) h ^= Z[pieceType(board[caps[i]])][caps[i]];
    const placed = (Math.abs(piece) === 1 && ((piece === 1 && (move.to >> 3) === 7) || (piece === -1 && (move.to >> 3) === 0)))
      ? piece * 2 : piece;
    h ^= Z[pieceType(placed)][move.to];
    return { board: E.applyMove(board, move), hash: h >>> 0 };
  }

  function now() {
    return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  }

  // ---------------------------------------------------------------- busca
  function search(board, turn, level, options) {
    const base = LEVELS[level] || LEVELS.medium;
    const cfg = Object.assign({}, base, options || {});
    const start = now();
    const deadline = start + cfg.timeLimit;
    const rootMoves = E.generateMoves(board, turn);
    const rootCount = rootMoves.length;
    if (rootCount === 0) return null;

    const stats = { nodes: 0, depth: 0, score: 0, timeMs: 0, level: level || 'medium' };

    if (rootCount === 1) {
      return { move: rootMoves[0], nodes: 1, depth: 1, score: 0, timeMs: now() - start, level: stats.level };
    }

    let tt = new Map();
    let history = new Int32Array(4096);
    let killers = new Array(64).fill(null).map(function () { return [0, 0]; });
    const rootHash = hashBoard(board, turn);
    const self = { deadline: deadline, tt: tt, history: history, killers: killers, nodes: 0, turn: turn };
    self.tick = function () {
      self.nodes++;
      if ((self.nodes & 255) === 0 && now() > deadline) throw TIMEOUT;
    };

    if (level === 'easy' || cfg.randomness > 0) {
      // Fácil: avalia todos os lances na profundidade 2 e às vezes escolhe um lance razoável não ótimo.
      const scored = [];
      for (let i = 0; i < rootMoves.length; i++) {
        const m = rootMoves[i];
        const child = applyWithHash(board, m, turn, rootHash);
        let sc;
        try {
          sc = -negamax(self, child.board, -turn, cfg.maxDepth - 1, -INF, INF, 1, child.hash);
        } catch (err) {
          if (err !== TIMEOUT) throw err;
          break;
        }
        scored.push({ move: m, score: sc });
      }
      if (scored.length === 0) {
        return { move: rootMoves[Math.floor(Math.random() * rootMoves.length)], nodes: self.nodes, depth: 0, score: 0, timeMs: now() - start, level: stats.level };
      }
      scored.sort(function (a, b) { return b.score - a.score; });
      let pick = scored[0];
      const bestScore = scored[0].score;
      const pool = scored.filter(function (x) { return bestScore - x.score <= cfg.blunderWindow; });
      if (cfg.randomMoveChance > 0 && Math.random() < cfg.randomMoveChance) {
        // erro humano: escolhe um lance legal qualquer, evitando entregar peça de graça em todos os casos
        const safe = rootMoves.filter(function (m) {
          const s = scored.find(function (x) { return E.moveKey(x.move) === E.moveKey(m); });
          return s && bestScore - s.score <= 260;
        });
        if (safe.length > 0) pick = { move: safe[Math.floor(Math.random() * safe.length)] };
      } else {
        pick = pool[Math.floor(Math.random() * pool.length)];
      }
      return {
        move: pick.move, nodes: self.nodes, depth: cfg.maxDepth, timeMs: now() - start, level: stats.level,
        score: (scored.find(function (x) { return E.moveKey(x.move) === E.moveKey(pick.move); }) || {}).score || 0
      };
    }

    // Médio / Difícil: aprofundamento iterativo com janela alfa-beta no nó raiz.
    let best = { move: rootMoves[0], score: 0, depth: 0 };
    let prevKey = null;
    let completedDepth = 0;

    for (let d = 1; d <= cfg.maxDepth; d++) {
      try {
        const res = searchRoot(self, board, turn, rootMoves, d, rootHash, prevKey);
        best = { move: res.move, score: res.score, depth: d };
        completedDepth = d;
        prevKey = E.moveKey(res.move);
        // vitória/derrota forçada já resolvida: não precisa buscar mais fundo
        if (Math.abs(res.score) > MATE - 200) break;
        if (now() - start > cfg.timeLimit * 0.85) break;
      } catch (err) {
        if (err !== TIMEOUT) throw err;
        break;
      }
    }

    return {
      move: best.move, nodes: self.nodes, depth: completedDepth, score: best.score,
      timeMs: now() - start, level: stats.level
    };
  }

  function searchRoot(self, board, turn, rootMoves, depth, rootHash, prevKey) {
    const moves = rootMoves.slice();
    if (prevKey) {
      moves.sort(function (a, b) {
        const ak = E.moveKey(a) === prevKey ? 1 : 0;
        const bk = E.moveKey(b) === prevKey ? 1 : 0;
        return bk - ak;
      });
    }
    let bestMove = moves[0];
    let bestScore = -INF;
    let alpha = -INF;
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      const child = applyWithHash(board, m, turn, rootHash);
      const score = -negamax(self, child.board, -turn, depth - 1, -INF, -alpha, 1, child.hash);
      if (score > bestScore) {
        bestScore = score;
        bestMove = m;
      }
      if (score > alpha) alpha = score;
    }
    return { move: bestMove, score: bestScore };
  }

  function moveOrderScore(m, ttKey, ply, self) {
    let s = 0;
    if (ttKey && E.moveKey(m) === ttKey) return 1000000;
    if (m.isCapture) return 500000 + m.captures.length * 1000;
    if (m.promote) s += 20000;
    const ft = m.from * 64 + m.to;
    const k = self.killers[ply];
    if (k[0] === ft) s += 15000;
    else if (k[1] === ft) s += 12000;
    s += self.history[ft];
    return s;
  }

  function negamax(self, board, turn, depth, alpha, beta, ply, hash) {
    self.tick();
    const moves = E.generateMoves(board, turn);
    if (moves.length === 0) return -MATE + ply;

    const captureNode = moves[0].isCapture;
    if (depth <= 0) {
      if (!captureNode) {
        return evaluate(board) * turn + 5; // pequeno bônus de tempo
      }
      if (depth <= -7) {
        return evaluate(board) * turn;
      }
    }

    const alphaOrig = alpha;
    let ttKey = null;
    if (depth > 0) {
      const entry = self.tt.get(hash);
      if (entry) {
        ttKey = entry.moveKey;
        if (entry.depth >= depth) {
          const sc = entry.score;
          if (entry.flag === 0) return sc;
          if (entry.flag === 1 && sc >= beta) return sc;
          if (entry.flag === 2 && sc <= alpha) return sc;
        }
      }
    }

    if (moves.length > 1) {
      const scored = moves.map(function (m) { return { m: m, s: moveOrderScore(m, ttKey, ply, self) }; });
      scored.sort(function (a, b) { return b.s - a.s; });
      for (let i = 0; i < moves.length; i++) moves[i] = scored[i].m;
    }

    let bestScore = -INF;
    let bestKey = null;
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      const child = applyWithHash(board, m, turn, hash);
      const score = -negamax(self, child.board, -turn, depth - 1, -beta, -alpha, ply + 1, child.hash);
      if (score > bestScore) {
        bestScore = score;
        const key = E.moveKey(m);
        bestKey = key;
      }
      if (score > alpha) alpha = score;
      if (alpha >= beta) {
        if (!m.isCapture) {
          const ft = m.from * 64 + m.to;
          const k = self.killers[ply];
          if (k[0] !== ft) { k[1] = k[0]; k[0] = ft; }
          self.history[ft] += (depth + 1) * (depth + 1);
        }
        break;
      }
    }

    if (depth > 0 && Math.abs(bestScore) < MATE - 500 && bestKey) {
      if (self.tt.size < 160000) {
        const flag = bestScore <= alphaOrig ? 2 : bestScore >= beta ? 1 : 0;
        self.tt.set(hash, { depth: depth, score: bestScore, flag: flag, moveKey: bestKey });
      }
    }
    return bestScore;
  }

  // Avalia todos os lances legais da posição com profundidade uniforme, para a
  // calculadora de lances e para o feedback ao vivo do modo Treinador.
  // Retorna scores sempre do ponto de vista de quem move (turn).
  function evaluateAllMoves(board, turn, options) {
    const cfg = Object.assign({ maxDepth: 7, timeLimit: 110 }, options || {});
    const start = now();
    const deadline = start + Math.max(1, Number(cfg.timeLimit) || 1);
    const rootMoves = E.generateMoves(board, turn);
    const count = rootMoves.length;
    if (count === 0) return { moves: [], depth: 0, timeMs: now() - start };

    function staticScore(m) {
      // Avaliação estática depois do lance, do ponto de vista de quem moveu.
      const child = E.applyMove(board, m);
      return evaluate(child) * turn;
    }

    let scores = rootMoves.map(staticScore);
    let completedDepth = 0;
    const tt = new Map();
    const history = new Int32Array(4096);
    const killers = new Array(64).fill(null).map(function () { return [0, 0]; });
    const self = { deadline: deadline, tt: tt, history: history, killers: killers, nodes: 0, turn: turn };
    self.tick = function () {
      self.nodes++;
      if ((self.nodes & 255) === 0 && now() > deadline) throw TIMEOUT;
    };
    const rootHash = hashBoard(board, turn);

    for (let depth = 1; depth <= cfg.maxDepth; depth++) {
      const depthScores = new Array(count);
      let timedOut = false;
      for (let i = 0; i < count; i++) {
        if (now() > deadline) { timedOut = true; break; }
        const m = rootMoves[i];
        const child = applyWithHash(board, m, turn, rootHash);
        try {
          depthScores[i] = -negamax(self, child.board, -turn, depth - 1, -INF, INF, 1, child.hash);
        } catch (err) {
          if (err !== TIMEOUT) throw err;
          timedOut = true;
          break;
        }
      }
      if (timedOut) break;
      scores = depthScores;
      completedDepth = depth;
      // Todos os lances com resultado de vitória/derrota forçada: não precisa aprofundar.
      if (scores.every(function (s) { return Math.abs(s) > MATE - 500; })) break;
      if (now() > deadline) break;
    }

    return {
      moves: rootMoves.map(function (move, i) { return { move: move, score: scores[i] }; }),
      depth: completedDepth,
      timeMs: now() - start
    };
  }

  const AI = { LEVELS, evaluate, search, evaluateAllMoves, MATE };
  root.DamasAI = AI;
  if (typeof module !== 'undefined' && module.exports) module.exports = AI;
})(typeof globalThis !== 'undefined' ? globalThis : this);
