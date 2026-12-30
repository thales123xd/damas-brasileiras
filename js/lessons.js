/* ==========================================================================
   Damas Brasil — Academia de Lições (Aprender)
   Lições interativas passo a passo: o tabuleiro só aceita lances legais e o
   aluno precisa encontrar a jogada certa (captura obrigatória, Lei da Maioria,
   dama voadora, coroação, cadeias de captura e finais).

   Funciona no navegador (window.DamasLessons) e no Node (module.exports).
   ========================================================================== */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.DamasLessons = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Tabuleiro de 64 caracteres, linha 1 → linha 8 (a1..h8):
  // w = pedra branca, W = dama branca, b = pedra preta, B = dama preta, . = vazio.
  var LESSONS = [
    {
      id: 'captura',
      title: 'Captura obrigatória',
      subtitle: 'Se existe captura, não existe outro lance',
      level: 'Iniciante',
      icon: '⚡',
      intro: 'Nas damas brasileiras não existe “sopro”: quando uma peça pode capturar, você é obrigado a capturar. As peças com anel dourado são as que têm captura disponível.',
      steps: [
        {
          board: '.........w........w........b....................................',
          turn: 1,
          solutions: ['c3xe5'],
          text: 'Clique na pedra de c3 e capture a pedra preta de d4 pousando em e5.',
          hint: 'Clique na pedra branca de c3 e pouse em e5, saltando a pedra preta de d4.',
          success: 'Isso! A pedra de b2 tinha um lance simples (b2-a3), mas como havia captura, só a captura era permitida.',
          explain: 'A captura é obrigatória: o motor só aceita lances de captura enquanto existirem capturas na posição.'
        },
        {
          board: '..................w........b.................b..................',
          turn: 1,
          solutions: ['c3xe5xg7'],
          text: 'Continue a captura em cadeia: depois de e5, pule a pedra de f6 e pouse em g7.',
          hint: 'A captura continua: depois de e5, pule a pedra de f6 e pouse em g7.',
          success: 'Perfeito! Numa captura em cadeia você precisa continuar pulando enquanto houver peças adversárias para capturar.',
          explain: 'Cadeias de captura são um lance só: todas as peças puladas são removidas ao final.'
        }
      ]
    },
    {
      id: 'maioria',
      title: 'Lei da Maioria',
      subtitle: 'A captura com mais peças é a única permitida',
      level: 'Iniciante',
      icon: '⚖️',
      intro: 'Quando há mais de uma captura possível, você é obrigado a escolher a sequência que elimina o maior número de peças — não importa se a peça é dama ou pedra.',
      steps: [
        {
          board: '..................w......b.b.................b..................',
          turn: 1,
          solutions: ['c3xe5xg7'],
          text: 'De c3 há duas capturas possíveis. Encontre a que leva mais peças.',
          hint: 'De c3 você pode capturar b4 (1 peça) ou d4 e depois f6 (2 peças). A Lei da Maioria obriga a cadeia de 2.',
          success: 'Exato! A captura de b4 levaria só uma peça e por isso nem é considerada legal.',
          explain: 'Entre várias capturas, só as que capturam o número máximo de peças entram na lista de lances legais.'
        },
        {
          board: '....................w......b.b.............b....................',
          turn: 1,
          solutions: ['e3xc5xe7'],
          text: 'Escolha a captura que elimina duas peças, não apenas uma.',
          hint: 'A pedra de e3 pode capturar f4 (parando em g5) ou d4 e depois d6 (parando em e7). Escolha a cadeia de 2.',
          success: 'Muito bem! A dama e a pedra valem igual: o que conta é o número de peças capturadas.',
          explain: 'A sequência e3xc5xe7 captura d4 e d6; a captura simples e3xg5 captura apenas f4.'
        }
      ]
    },
    {
      id: 'dama',
      title: 'Dama voadora',
      subtitle: 'A dama corre e captura à distância',
      level: 'Intermediário',
      icon: '♛',
      intro: 'Ao chegar à última linha, a pedra vira dama. A dama se move e captura por toda a diagonal, para frente e para trás, podendo pousar em qualquer casa livre depois da peça capturada.',
      steps: [
        {
          board: '..................W..........................b..................',
          turn: 1,
          solutions: ['c3xg7', 'c3xh8'],
          text: 'Capture a pedra de f6 com a dama de c3 e escolha onde pousar.',
          hint: 'A dama de c3 enxerga a pedra de f6 à distância. Pule-a e pouse em g7 ou h8.',
          success: 'Isso! A dama não precisa estar colada na peça capturada: ela pula à distância e escolhe onde pousar.',
          explain: 'Na dama voadora, as casas entre a dama e a peça precisam estar vazias, e o pouso pode ser qualquer casa livre na mesma diagonal depois dela.'
        },
        {
          board: '......................W......b........................b.........',
          turn: 1,
          solutions: ['g3xe5xh8'],
          text: 'A dama em g3 pode capturar duas peças em direções diferentes. Faça a cadeia completa.',
          hint: 'A dama de g3 pula f4 e pousa em e5; de lá continua pulando g7 e termina em h8.',
          success: 'Mandou bem! A dama emendou duas capturas em direções diferentes — e a Lei da Maioria exigiu a cadeia completa.',
          explain: 'A dama pode mudar de direção após cada salto, desde que continue capturando.'
        }
      ]
    },
    {
      id: 'coroacao',
      title: 'Coroação',
      subtitle: 'Chegue à última linha para virar dama',
      level: 'Intermediário',
      icon: '👑',
      intro: 'Uma pedra que termina o lance na última linha (linha 8 para as brancas, linha 1 para as pretas) é promovida a dama na hora. Promover uma peça costuma decidir a partida.',
      steps: [
        {
          board: '...............................b..................w.............',
          turn: 1,
          solutions: ['c7-b8', 'c7-d8'],
          text: 'Leve a pedra de c7 até a última linha para coroar.',
          hint: 'Leve a pedra de c7 para b8 ou d8: as duas casas ficam na última linha.',
          success: 'Promovida! A pedra que chega à última linha vira dama imediatamente.',
          explain: 'A coroação acontece ao final do lance, mesmo que a pedra passe por uma casa de coroação durante uma captura em cadeia.'
        },
        {
          board: '.........................................w........b.............',
          turn: 1,
          solutions: ['b6xd8'],
          text: 'Capture a pedra de c7 e coroe no mesmo lance.',
          hint: 'Capture a pedra de c7: a única casa de pouso depois dela é d8, na última linha.',
          success: 'Captura e coroação no mesmo lance! Agora você tem uma dama contra nenhuma peça adversária.',
          explain: 'Quando a captura obrigatória termina na última linha, a peça já coroa e passa a valer como dama.'
        }
      ]
    },
    {
      id: 'cadeia',
      title: 'Cadeias de captura',
      subtitle: 'Planeje a sequência inteira antes de tocar',
      level: 'Avançado',
      icon: '⛓️',
      intro: 'Capturas em cadeia podem atravessar o tabuleiro. Escolha primeiro a peça que inicia a sequência mais longa e visualize todas as paradas antes de clicar.',
      steps: [
        {
          board: '..................W........b.................b..................',
          turn: 1,
          solutions: ['c3xe5xg7', 'c3xe5xh8'],
          text: 'Use a dama de c3 para capturar d4 e f6 numa única jogada.',
          hint: 'Dama em c3: pule d4 parando em e5 e siga pulando f6 até g7 ou h8.',
          success: 'Boa! A dama capturou duas peças de uma vez.',
          explain: 'A dama pode pousar em qualquer casa livre depois da peça capturada; escolha a que permite continuar a cadeia.'
        },
        {
          board: '.........W........b.................b...........................',
          turn: 1,
          solutions: ['b2xd4xf6', 'b2xd4xg7', 'b2xd4xh8'],
          text: 'Comece capturando c3 com a dama de b2 e continue a cadeia.',
          hint: 'De b2 pule c3 e pouse em d4; de lá pule e5 e escolha f6, g7 ou h8.',
          success: 'Excelente! Você terminou a cadeia com a dama no centro do tabuleiro.',
          explain: 'Sempre que houver captura disponível, a dama deve continuar capturando até não existir mais nenhuma.'
        }
      ]
    },
    {
      id: 'finais',
      title: 'Finais',
      subtitle: 'Capture a última peça e coroe para vencer',
      level: 'Avançado',
      icon: '🏁',
      intro: 'A partida termina quando um lado fica sem peças ou sem lances. Nos finais, cada captura vale ouro e a coroação precisa ser calculada com precisão.',
      steps: [
        {
          board: '..................W..........................B..................',
          turn: 1,
          solutions: ['c3xg7', 'c3xh8'],
          text: 'Capture a última peça preta de f6 com a dama de c3.',
          hint: 'A dama branca de c3 captura a última peça preta em f6; pouse em g7 ou h8.',
          success: 'Vitória! Sem peças, o lado preto não tem mais lances e a partida acaba.',
          explain: 'Quando o adversário fica sem peças, a partida termina imediatamente com a sua vitória.'
        },
        {
          board: '...........................................w........b...........',
          turn: 1,
          solutions: ['d6xf8'],
          text: 'Capture a pedra de e7 com a pedra de d6 e coroe na última linha.',
          hint: 'Capture a pedra de e7 com a pedra de d6: o pouso é f8, na última linha.',
          success: 'Captura, coroação e vitória no mesmo lance. Você concluiu a Academia de Lições!',
          explain: 'A pedra que captura e para na última linha vira dama na hora — e, se era a última peça adversária, a partida acaba ali.'
        }
      ]
    }
  ];

  function parseBoard(str) {
    if (typeof str !== 'string' || str.length !== 64) return null;
    var board = new Array(64);
    for (var i = 0; i < 64; i++) {
      var c = str[i];
      if (c === 'w') board[i] = 1;
      else if (c === 'W') board[i] = 2;
      else if (c === 'b') board[i] = -1;
      else if (c === 'B') board[i] = -2;
      else if (c === '.') board[i] = 0;
      else return null;
    }
    return board;
  }

  function cloneLesson(lesson) {
    return JSON.parse(JSON.stringify(lesson));
  }

  function allLessons() {
    return LESSONS.map(cloneLesson);
  }

  function getLesson(id) {
    for (var i = 0; i < LESSONS.length; i++) {
      if (LESSONS[i].id === id) return cloneLesson(LESSONS[i]);
    }
    return null;
  }

  function totalSteps() {
    var n = 0;
    for (var i = 0; i < LESSONS.length; i++) n += LESSONS[i].steps.length;
    return n;
  }

  function solutionKeyToPath(key, parseSquare) {
    if (typeof key !== 'string') return [];
    return key.split(/[x-]/).map(function (sq) { return parseSquare(sq); }).filter(function (idx) { return idx >= 0 && idx < 64; });
  }

  function isSolution(step, path) {
    if (!step || !Array.isArray(path) || !Array.isArray(step.solutions)) return false;
    var key = path.join(',');
    // caminho em nomes de casas ("c3","e5") ou em índices (2,36)
    var asNames = null;
    if (path.every(function (v) { return typeof v === 'string' && /^[a-h][1-8]$/i.test(v); })) {
      asNames = path.map(function (v) { return v.toLowerCase(); }).join(',');
    } else if (path.every(function (v) { return Number.isInteger(v) && v >= 0 && v < 64; })) {
      // índice do motor: row*8+file, com row 0 = linha 1 e file 0 = coluna a
      var files = 'abcdefgh';
      asNames = path.map(function (v) { return files[v % 8] + (Math.floor(v / 8) + 1); }).join(',');
    }
    for (var i = 0; i < step.solutions.length; i++) {
      var sol = step.solutions[i];
      if (Array.isArray(sol)) {
        if (sol.join(',') === key) return true;
        continue;
      }
      if (typeof sol !== 'string') continue;
      if (sol === key) return true;
      if (asNames && sol.toLowerCase().split(/[x-]/).join(',') === asNames) return true;
    }
    return false;
  }

  return {
    LESSONS: LESSONS,
    parseBoard: parseBoard,
    allLessons: allLessons,
    getLesson: getLesson,
    totalSteps: totalSteps,
    solutionKeyToPath: solutionKeyToPath,
    isSolution: isSolution
  };
});
