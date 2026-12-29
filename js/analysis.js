/*
 * Damas Brasileiras — calculadora de lances (pós-partida e modo Treinador)
 * Classifica cada lance como Genial, Brilhante, Impreciso ou Fracasso
 * comparando-o com a melhor jogada encontrada pela IA na mesma posição.
 * Funciona no navegador (window.DamasAnalysis) e no Node (module.exports).
 */
(function (root) {
  'use strict';

  const E = root.DamasEngine || (typeof require === 'function' ? require('./engine.js') : null);
  const AI = root.DamasAI || (typeof require === 'function' ? require('./ai.js') : null);

  const RATINGS = {
    genial: {
      key: 'genial', label: 'Genial',
      description: 'Jogada excepcional: única solução forte e com sacrifício ou vitória forçada.'
    },
    brilhante: {
      key: 'brilhante', label: 'Brilhante',
      description: 'Jogada muito precisa: claramente superior às alternativas.'
    },
    impreciso: {
      key: 'impreciso', label: 'Impreciso',
      description: 'Deixou escapar parte da vantagem; havia uma jogada melhor.'
    },
    fracasso: {
      key: 'fracasso', label: 'Fracasso',
      description: 'Erro grave: perdeu material ou uma vantagem decisiva.'
    },
    boa: {
      key: 'boa', label: 'Boa',
      description: 'Jogada sólida, dentro do esperado.'
    }
  };

  const THRESHOLDS = {
    fracasso: 100,       // perda de pelo menos uma pedra (em centipeões)
    impreciso: 45,       // perda relevante, mas menor que uma pedra
    bestTolerance: 20,   // margem para considerar o lance como "melhor"
    brilliantMargin: 60, // vantagem clara sobre a segunda melhor opção
    geniusMargin: 120,   // vantagem muito clara + sacrifício/vitória forçada
    geniusMarginAlone: 180,
    sacrificeBrilliantMargin: 30
  };

  const DEFAULT_OPTIONS = {
    maxDepth: 7,
    timeLimit: 90
  };

  function sign(n) { return n > 0 ? 1 : n < 0 ? -1 : 0; }

  function classifyMetrics(metrics, thresholds) {
    const t = Object.assign({}, THRESHOLDS, thresholds || {});
    const m = metrics || {};
    const loss = Math.max(0, Number(m.loss) || 0);
    if (loss >= t.fracasso) return 'fracasso';
    if (loss >= t.impreciso) return 'impreciso';
    const isBest = m.isBest != null ? !!m.isBest : loss <= t.bestTolerance;
    if (!isBest) return 'boa';
    const margin = Number(m.margin) || 0;
    const special = !!(m.sacrifice || m.forcedWin);
    if (margin >= t.geniusMarginAlone) return 'genial';
    if (margin >= t.geniusMargin && special) return 'genial';
    if (margin >= t.brilliantMargin) return 'brilhante';
    if (special && margin >= t.sacrificeBrilliantMargin) return 'brilhante';
    return 'boa';
  }

  function findPlayedMove(state, moveOrPath) {
    const legal = E.generateMoves(state.board, state.turn);
    let key = null;
    let notation = null;
    let from = null;
    let to = null;
    if (Array.isArray(moveOrPath)) {
      key = moveOrPath.join(',');
    } else if (typeof moveOrPath === 'string') {
      notation = moveOrPath;
      key = moveOrPath;
    } else if (moveOrPath && Array.isArray(moveOrPath.path)) {
      key = moveOrPath.path.join(',');
      notation = typeof moveOrPath.path[0] === 'number' ? E.moveNotation(moveOrPath) : String(moveOrPath.path.join(','));
      if (typeof moveOrPath.from === 'number') from = moveOrPath.from;
      if (typeof moveOrPath.to === 'number') to = moveOrPath.to;
    }
    if (key == null && notation == null) {
      if (typeof from === 'number' && typeof to === 'number') {
        for (let i = 0; i < legal.length; i++) {
          if (legal[i].from === from && legal[i].to === to) return legal[i];
        }
      }
      return null;
    }
    for (let i = 0; i < legal.length; i++) {
      const move = legal[i];
      if (E.moveKey(move) === key || E.moveNotation(move) === key || E.moveNotation(move) === notation) return move;
    }
    return null;
  }

  // Analisa um lance jogado a partir do estado anterior à jogada.
  function analyzeMove(stateBefore, moveOrPath, options) {
    if (!stateBefore || !stateBefore.board) throw new Error('Estado anterior inválido para análise.');
    const opts = Object.assign({}, DEFAULT_OPTIONS, options || {});
    const thresholds = Object.assign({}, THRESHOLDS, opts.thresholds || {});
    const playedMove = findPlayedMove(stateBefore, moveOrPath);
    if (!playedMove) throw new Error('Lance não encontrado entre os lances legais da posição.');

    const turn = stateBefore.turn;
    const ranked = AI.evaluateAllMoves(stateBefore.board, turn, {
      maxDepth: opts.maxDepth,
      timeLimit: opts.timeLimit
    });
    const playedKey = E.moveKey(playedMove);
    let playedEntry = null;
    let bestEntry = null;
    let secondBest = null;
    for (let i = 0; i < ranked.moves.length; i++) {
      const entry = ranked.moves[i];
      if (E.moveKey(entry.move) === playedKey) playedEntry = entry;
      if (!bestEntry || entry.score > bestEntry.score) bestEntry = entry;
    }
    if (!playedEntry) {
      // fallback defensivo: avalia diretamente o lance
      const child = E.applyMove(stateBefore.board, playedMove);
      playedEntry = { move: playedMove, score: AI.evaluate(child) * turn };
      bestEntry = bestEntry || playedEntry;
    }
    for (let i = 0; i < ranked.moves.length; i++) {
      const entry = ranked.moves[i];
      if (E.moveKey(entry.move) === playedKey) continue;
      if (!secondBest || entry.score > secondBest.score) secondBest = entry;
    }

    const playedScore = playedEntry.score;
    const bestScore = bestEntry ? bestEntry.score : playedScore;
    const loss = Math.max(0, bestScore - playedScore);
    const isBest = loss <= thresholds.bestTolerance;
    const margin = secondBest ? secondBest.score - playedScore : 0;

    // Sacrifício: depois do lance, o adversário tem captura legal da peça movida.
    let sacrifice = false;
    try {
      const afterBoard = E.applyMove(stateBefore.board, playedMove);
      const replies = E.generateMoves(afterBoard, -turn);
      sacrifice = replies.some(function (m) {
        return m.isCapture && m.captures.indexOf(playedMove.to) >= 0;
      });
    } catch (e) { sacrifice = false; }
    const forcedWin = playedScore >= AI.MATE - 500;

    const rating = classifyMetrics({
      loss: loss, margin: margin, isBest: isBest,
      sacrifice: sacrifice, forcedWin: forcedWin
    }, thresholds);

    return {
      move: playedMove,
      notation: E.moveNotation(playedMove),
      color: turn,
      colorKey: turn === E.WHITE ? 'w' : 'b',
      score: playedScore,
      bestScore: bestScore,
      secondBestScore: secondBest ? secondBest.score : null,
      loss: loss,
      margin: margin,
      isBest: isBest,
      sacrifice: sacrifice,
      forcedWin: forcedWin,
      rating: rating,
      ratingLabel: ratingLabel(rating),
      bestMove: bestEntry ? bestEntry.move : playedMove,
      bestNotation: bestEntry ? E.moveNotation(bestEntry.move) : E.moveNotation(playedMove),
      depth: ranked.depth || 0,
      analysisTimeMs: ranked.timeMs || 0
    };
  }

  function ratingLabel(key) {
    return RATINGS[key] ? RATINGS[key].label : String(key || '');
  }

  function summarize(results) {
    const counts = {};
    Object.keys(RATINGS).forEach(function (key) { counts[key] = 0; });
    let totalLoss = 0;
    const list = results || [];
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (counts[r.rating] == null) counts[r.rating] = 0;
      counts[r.rating]++;
      totalLoss += Number(r.loss) || 0;
    }
    return {
      total: list.length,
      counts: counts,
      totalLoss: totalLoss,
      averageLoss: list.length ? totalLoss / list.length : 0
    };
  }

  function resolvePlayed(state, record) {
    if (!record) return null;
    if (Array.isArray(record.path)) {
      const byPath = E.playPath(state, record.path);
      if (byPath) return byPath;
    }
    if (typeof record.notation === 'string') {
      const byNotation = E.playPath(state, record.notation);
      if (byNotation) return byNotation;
    }
    return null;
  }

  // Analisa uma partida inteira de forma síncrona (útil em testes e scripts).
  function analyzeGame(gameOrMoves, options) {
    const opts = Object.assign({}, DEFAULT_OPTIONS, options || {});
    const moves = Array.isArray(gameOrMoves) ? gameOrMoves : ((gameOrMoves && gameOrMoves.moves) || []);
    let state = opts.initialState ? E.cloneState(opts.initialState) : E.createGame();
    const results = [];
    for (let i = 0; i < moves.length; i++) {
      const played = resolvePlayed(state, moves[i]);
      if (!played) throw new Error('Lance inválido no histórico na posição ' + (i + 1) + '.');
      const res = analyzeMove(state, played.move, opts);
      res.index = i;
      res.ply = i + 1;
      res.moveNumber = Math.floor(i / 2) + 1;
      results.push(res);
      state = played.state;
    }
    return {
      moves: results,
      summary: summarize(results),
      finalState: state
    };
  }

  // Versão assíncrona: cede o controle entre lances para a interface atualizar o progresso.
  function analyzeGameAsync(gameOrMoves, options, onProgress, onDone) {
    const opts = Object.assign({}, DEFAULT_OPTIONS, options || {});
    const moves = Array.isArray(gameOrMoves) ? gameOrMoves : ((gameOrMoves && gameOrMoves.moves) || []);
    const token = { cancelled: false, cancel: function () { this.cancelled = true; } };
    const results = [];
    let state = opts.initialState ? E.cloneState(opts.initialState) : E.createGame();
    let index = 0;

    function finish() {
      if (token.cancelled) return;
      const final = { moves: results, summary: summarize(results), finalState: state };
      if (typeof onDone === 'function') onDone(final);
    }

    function step() {
      if (token.cancelled) return;
      if (index >= moves.length) { finish(); return; }
      const record = moves[index];
      let played, res;
      try {
        played = resolvePlayed(state, record);
        if (!played) throw new Error('Lance inválido no histórico na posição ' + (index + 1) + '.');
        res = analyzeMove(state, played.move, opts);
      } catch (err) {
        if (!token.cancelled && typeof onDone === 'function') onDone({ error: err, moves: results, summary: summarize(results) });
        return;
      }
      res.index = index;
      res.ply = index + 1;
      res.moveNumber = Math.floor(index / 2) + 1;
      results.push(res);
      state = played.state;
      index++;
      if (typeof onProgress === 'function') {
        onProgress({ done: index, total: moves.length, result: res, moves: results.slice() });
      }
      setTimeout(step, 0);
    }

    setTimeout(step, 0);
    return token;
  }

  const Analysis = {
    RATINGS, THRESHOLDS, DEFAULT_OPTIONS,
    classifyMetrics, analyzeMove, analyzeGame, analyzeGameAsync, summarize, ratingLabel, findPlayedMove
  };
  root.DamasAnalysis = Analysis;
  if (typeof module !== 'undefined' && module.exports) module.exports = Analysis;
})(typeof globalThis !== 'undefined' ? globalThis : this);
