/*
 * Damas Brasil — Academia Tática: pacote de desafios, Tática do Dia,
 * Rush Tático e estatísticas locais. Sem dependências: funciona no
 * navegador (window.DamasTactics) e no Node (module.exports).
 */
(function (root) {
  'use strict';

  var RAW_PUZZLES = [
    {
      "id": "t01",
      "motif": "chain",
      "difficulty": 1,
      "turn": 1,
      "board": "w.w.w.w......w.w...........b....................b...b.b........W",
      "solution": "h8xf6xd8",
      "title": "Cadeia na oitava",
      "hint": "A dama branca em h8 pode capturar duas peças de uma vez — mas só uma rota termina na oitava linha.",
      "explanation": "h8xf6xd8 captura g7 e e7 e para em d8, dominando a oitava. As outras cadeias também capturam duas peças, mas deixam a dama em b2 ou c3."
    },
    {
      "id": "t02",
      "motif": "chain",
      "difficulty": 1,
      "turn": -1,
      "board": "w.w...B....w.w....w......W............w..b......b........b......",
      "solution": "g1xc5xa3",
      "title": "Cadeia de canto a canto",
      "hint": "Com a dama preta em g1, as três capturas em cadeia levam duas peças. Compare as casas de chegada.",
      "explanation": "g1xc5xa3 captura f2 e b4 e termina em a3. g1xe3xh6 e g1xd4xb2 capturam as mesmas duas peças, mas deixam a dama mais exposta no centro."
    },
    {
      "id": "t03",
      "motif": "king",
      "difficulty": 1,
      "turn": 1,
      "board": "w.w.w.w..w...w.ww.....w.........w........b......b.b.b....b...W..",
      "solution": "f8xb4",
      "title": "Dama na diagonal",
      "hint": "A dama em f8 captura e7 de três formas. Escolha a casa de pouso mais ativa.",
      "explanation": "f8xb4 captura e7 e para em b4, na diagonal longa. f8xc5 e f8xd6 capturam a mesma peça, mas limitam a dama perto das bordas."
    },
    {
      "id": "t04",
      "motif": "king",
      "difficulty": 1,
      "turn": 1,
      "board": "w.w......w.w...w.........w.w...w.........b...b.bb.b...b..W...b.b",
      "solution": "b8xe5",
      "title": "Centro é poder",
      "hint": "A dama em b8 tem quatro capturas possíveis da mesma peça em c7. Qual delas termina mais perto do centro?",
      "explanation": "b8xe5 captura c7 e centraliza a dama em e5. b8xd6, b8xf4 e b8xg3 capturam a mesma peça, mas deixam a dama em casas menos influentes."
    },
    {
      "id": "t05",
      "motif": "king",
      "difficulty": 1,
      "turn": 1,
      "board": "w..............ww.w......W......w.b...............b......b.b....",
      "solution": "b4xf8",
      "title": "Voo até a oitava",
      "hint": "Da casa b4, a dama captura c5 e pode pousar em três casas. Prefira a mais distante.",
      "explanation": "b4xf8 captura c5 e alcança a oitava linha. b4xe7 e b4xd6 capturam a mesma peça, mas interrompem o voo antes."
    },
    {
      "id": "t06",
      "motif": "king",
      "difficulty": 1,
      "turn": -1,
      "board": "w...w.w......w.w.............w.bb..............Bb............b.b",
      "solution": "h6xc1",
      "title": "Travessia preta",
      "hint": "A dama preta em h6 captura f4 e pode parar em três casas. Quanto mais longe, melhor.",
      "explanation": "h6xc1 captura f4 e atravessa até c1, na diagonal longa. h6xe3 e h6xd2 capturam a mesma peça, mas param no meio do tabuleiro."
    },
    {
      "id": "t07",
      "motif": "king",
      "difficulty": 1,
      "turn": -1,
      "board": "w.w...B..w.w.w.ww...............b........b...b.b....b....b.b.b..",
      "solution": "g1xc5",
      "title": "Dama na ala",
      "hint": "A dama preta em g1 captura f2 em três pousos diferentes. Qual casa dá mais trabalho às brancas?",
      "explanation": "g1xc5 captura f2 e para em c5, atacando o centro. g1xd4 e g1xe3 capturam a mesma peça, porém ficam menos ativas."
    },
    {
      "id": "t08",
      "motif": "capture",
      "difficulty": 1,
      "turn": 1,
      "board": "..w......w...w.wb...w......w.W.w....b......................b.b..",
      "solution": "d4xf6",
      "title": "O peão decide",
      "hint": "Há captura obrigatória de e5 por duas peças brancas: o peão de d4 e a dama de f4. Qual delas realmente decide a partida?",
      "explanation": "d4xf6 captura e5 com o peão e garante uma vitória forçada, com o peão avançado em f6. As capturas de dama (f4xb8, f4xd6 e f4xc7) também tomam e5, mas deixam as pretas escapar."
    },
    {
      "id": "t09",
      "motif": "capture",
      "difficulty": 1,
      "turn": 1,
      "board": "w............w.............w...w..b.............b........b...W..",
      "solution": "d4xb6",
      "title": "O peão escolhe",
      "hint": "A captura é obrigatória e a peça de c5 pode ser tomada por três caminhos. A dama em f8 pode voar para a ala, mas o peão de d4 também pode capturar.",
      "explanation": "d4xb6 captura c5 com o peão e garante uma vitória forçada, com o peão em b6 perto da coroa e a dama de f8 controlando a oitava. f8xa3 e f8xb4 também capturam c5, mas deixam as pretas respirar."
    },
    {
      "id": "t10",
      "motif": "capture",
      "difficulty": 1,
      "turn": 1,
      "board": "w.w.w........w.ww...w.w..w.w.b....b........b....b.b.b.b....b.b.b",
      "solution": "g3xe5",
      "title": "Captura no centro",
      "hint": "Três peças podem capturar: duas brancas tomam f4 e uma toma c5. A captura é obrigatória, mas você escolhe qual sequência.",
      "explanation": "g3xe5 captura f4 e ocupa o centro. e3xg5 captura a mesma peça, mas fica na ala; d4xb6 captura c5 e afasta o peão da região central."
    },
    {
      "id": "t11",
      "motif": "capture",
      "difficulty": 1,
      "turn": 1,
      "board": "w.....w..w........w......w.w...w..b...b.........b.....b..b...b.b",
      "solution": "b4xd6",
      "title": "Escolha do peão",
      "hint": "Três capturas de uma peça cada. Prefira a que coloca o peão mais perto do centro e da promoção.",
      "explanation": "b4xd6 captura c5 e centraliza o peão em d6. d4xb6 e h4xf6 capturam a mesma peça, mas levam o peão para a borda ou para a ala."
    },
    {
      "id": "t12",
      "motif": "capture",
      "difficulty": 1,
      "turn": -1,
      "board": "w.B...B..w.....ww........w.w...wb...b......b...wb.b.b.b......b.b",
      "solution": "e5xc3",
      "title": "Captura simples",
      "hint": "Há quatro capturas de uma peça cada. O peão preto em e5 pode tomar d4 e parar no centro.",
      "explanation": "e5xc3 captura d4 e ocupa c3, bloqueando o avanço branco. a5xc3 (captura b4) e as damas g1xc5/g1xb6 capturam uma peça, mas deixam as brancas com mais espaço."
    },
    {
      "id": "t13",
      "motif": "capture",
      "difficulty": 1,
      "turn": -1,
      "board": "w.B.w.w......w.w....w......w........b....b.b...bb.b.b....b...b.b",
      "solution": "e5xc3",
      "title": "Dama preta em ação",
      "hint": "Há captura obrigatória: as damas pretas em c1 e o peão e5 podem capturar. A melhor captura vem do peão.",
      "explanation": "e5xc3 captura d4 e interrompe a corrente branca no centro. As damas c1xf4 e c1xg5 capturam e3, mas afastam a dama preta da defesa."
    },
    {
      "id": "t14",
      "motif": "capture",
      "difficulty": 1,
      "turn": -1,
      "board": "w.B..........w.w....w.w..w........b.b..........bb.b........b.b.b",
      "solution": "c5xa3",
      "title": "Cadeia interrompida",
      "hint": "Três capturas disponíveis. O peão em c5 pode tomar b4 e chegar à ala; as damas têm outra opção.",
      "explanation": "c5xa3 captura b4 e avança para a3, perto de coroar. c1xf4 e c1xg5 capturam e3, mas mantêm a dama presa na defesa."
    },
    {
      "id": "t15",
      "motif": "chain",
      "difficulty": 2,
      "turn": 1,
      "board": "w.w.w.w..w...w.ww.w.w......b...w......w..b.b.b..b.b......b.b.b.b",
      "solution": "e3xc5xe7",
      "title": "Cadeia central",
      "hint": "Três capturas em cadeia, todas com duas peças. Uma termina em e7 e mantém a formação central.",
      "explanation": "e3xc5xe7 captura d4 e d6 e para em e7, perto da promoção e controlando o centro. c3xe5xg7 e g5xe7xc5 também capturam duas peças, mas deslocam o peão para a ala."
    },
    {
      "id": "t16",
      "motif": "chain",
      "difficulty": 2,
      "turn": 1,
      "board": "w.w.w.w..w...w....w...w..b.w........b.b..b.....b......b..b.b.b..",
      "solution": "d4xf6xh8",
      "title": "Rumo à coroa",
      "hint": "Três cadeias de duas capturas. Só uma termina na oitava linha, pronta para coroar.",
      "explanation": "d4xf6xh8 captura e5 e g7 e para em h8 — a peça já sai dama. d4xf6xh4 e c3xa5xc7 capturam o mesmo número, mas terminam longe da promoção."
    },
    {
      "id": "t17",
      "motif": "chain",
      "difficulty": 2,
      "turn": 1,
      "board": "..w...w..w...w..w...w......w.w......b.b........bb...b.b..b.....b",
      "solution": "f4xd6xf8",
      "title": "Cadeia até a dama",
      "hint": "Três cadeias com duas capturas. Duas levam à oitava; compare qual peça faz a sequência.",
      "explanation": "f4xd6xf8 captura e5 e e7 e coroa em f8, onde a dama fica mais ativa e protege o centro. d4xf6xd8 também coroa, mas em d8, com avaliação um pouco inferior; d4xf6xh4 desperdiça a promoção."
    },
    {
      "id": "t18",
      "motif": "chain",
      "difficulty": 2,
      "turn": -1,
      "board": "w.B...w....w.w........w..b.w.............b......b...w.b..b...b.b",
      "solution": "c1xg5xd8",
      "title": "Dama preta saltitante",
      "hint": "A dama preta em c1 tem três cadeias de duas capturas. Qual delas termina mais longe e mais segura?",
      "explanation": "c1xg5xd8 captura d2 e e7 e termina em d8, no coração do campo branco. c1xe3xc5 e c1xf4xh2 capturam as mesmas duas peças, mas ficam menos ativas."
    },
    {
      "id": "t19",
      "motif": "chain",
      "difficulty": 2,
      "turn": -1,
      "board": "w.B.w......w.w........w....w...b..b........b...bb.....b......b.b",
      "solution": "c5xe3xg1",
      "title": "Cadeia com promoção",
      "hint": "O peão preto em c5 pode capturar para trás e terminar na última linha. As damas também têm cadeias — qual coroa?",
      "explanation": "c5xe3xg1 captura d4 e f2 e coroa o peão em g1. c1xe3xg1 e c1xf4xh2 também capturam duas peças, mas são jogadas de dama já coroada e desperdiçam a promoção."
    },
    {
      "id": "t20",
      "motif": "king",
      "difficulty": 2,
      "turn": 1,
      "board": "w.w.w.w..w.w...ww..............w.........b.....bb.b.b.b..b...W.b",
      "solution": "f8xb4",
      "title": "Dama em recuo",
      "hint": "A dama branca em f8 captura e7 e pode pousar em três casas. Escolha a que mantém a dama em uma diagonal segura.",
      "explanation": "f8xb4 captura e7 e recua para b4, em uma diagonal longa e segura. f8xc5 e f8xd6 capturam a mesma peça, mas colocam a dama em casas onde as pretas ganham ritmo."
    },
    {
      "id": "t21",
      "motif": "promote",
      "difficulty": 2,
      "turn": 1,
      "board": "w........w.w...ww.w............bw........b......b.b.w.b..b......",
      "solution": "e7-f8",
      "title": "Coroe com precisão",
      "hint": "Não há capturas. O peão em e7 pode coroar em duas casas — escolha a que deixa a dama mais ativa.",
      "explanation": "e7-f8 coroa em f8 e mantém a dama ativa na diagonal principal. e7-d8 também promove, mas a dama fica sem boas casas de fuga e o adversário ganha tempo."
    },
    {
      "id": "t22",
      "motif": "promote",
      "difficulty": 2,
      "turn": 1,
      "board": "w.w.w....w.w...w.............b..w...............b.b...w..b.b.b..",
      "solution": "g7-h8",
      "title": "Coroação na esquina",
      "hint": "O peão em g7 está a um passo da dama — mas há muitos lances simples. A promoção é a única que muda o patamar da posição.",
      "explanation": "g7-h8 coroa em h8 e cria uma dama na esquina, difícil de atacar. Os lances simples (como a5-b6 ou b2-c3) deixam as pretas se organizarem antes da promoção."
    },
    {
      "id": "t23",
      "motif": "promote",
      "difficulty": 2,
      "turn": 1,
      "board": "w.w.w........w.w......w...........w............bw.b...b......b..",
      "solution": "a7-b8",
      "title": "Promoção na ala",
      "hint": "O peão de a7 pode coroar em b8. Compare com os lances simples: a promoção é a melhor forma de garantir vantagem?",
      "explanation": "a7-b8 coroa em b8 e ameaça a ala direita. Os lances simples (c5-b6, c5-d6, g3-f4...) permitem que as pretas organizem a defesa antes de você coroar."
    },
    {
      "id": "t24",
      "motif": "promote",
      "difficulty": 2,
      "turn": -1,
      "board": "w.....w..w...b.w...........w..........................b..b...b.b",
      "solution": "f2-e1",
      "title": "Dama preta à vista",
      "hint": "As pretas têm um peão em f2 a um passo da promoção. Coroar agora é melhor do que mexer nas outras peças?",
      "explanation": "f2-e1 coroa em e1 e coloca uma dama no coração do campo branco. As outras jogadas (g7-f6, b8-a7, f8-e7) adiam a promoção e deixam as brancas reagirem."
    },
    {
      "id": "t25",
      "motif": "promote",
      "difficulty": 2,
      "turn": -1,
      "board": "w..........w...bb...w.............w...b......b..................",
      "solution": "h2-g1",
      "title": "Coroação silenciosa",
      "hint": "O peão preto em h2 pode virar dama em g1. Vale a pena coroar mesmo na esquina?",
      "explanation": "h2-g1 transforma o peão em dama na esquina e decide a partida a seu favor. Os lances simples (a3-b2, g5-f4, f6-e5) mantêm a igualdade por mais tempo."
    },
    {
      "id": "t26",
      "motif": "promote",
      "difficulty": 2,
      "turn": -1,
      "board": "w.w......w...w.bw.b........b...w.............b..b.b.b....b......",
      "solution": "h2-g1",
      "title": "Promoção forçada",
      "hint": "As pretas têm promoção disponível em h2-g1. As brancas têm peças na ala, mas o peão está a um passo da dama.",
      "explanation": "h2-g1 coroa em g1 e garante uma dama forte. Qualquer lance simples (c3-d2, d4-e3, f6-e5...) permite que as brancas continuem a luta sem uma dama a mais."
    },
    {
      "id": "t27",
      "motif": "capture",
      "difficulty": 2,
      "turn": -1,
      "board": "..B......w.....ww...w......b.............b............b..b...b.b",
      "solution": "d4xf2",
      "title": "Dama contra peão",
      "hint": "A captura é obrigatória. A dama em c1 e o peão em d4 podem capturar e3; prefira a captura que mantém a dama à distância.",
      "explanation": "d4xf2 captura e3 com o peão e para em f2, perto de coroar. As damas c1xf4, c1xg5 e c1xh6 capturam e3, mas afastam a dama da defesa."
    },
    {
      "id": "t28",
      "motif": "chain",
      "difficulty": 3,
      "turn": -1,
      "board": "w.w.B.................w.........w.....w....b...bb...............",
      "solution": "h6xf4xh2",
      "title": "Cadeia na retaguarda",
      "hint": "O peão preto em h6 pode capturar duas peças para trás, mas termina em h2. A dama em e1 também tem cadeias de duas capturas — qual delas é melhor?",
      "explanation": "h6xf4xh2 captura g5 e g3 e mantém o peão perto da promoção. As cadeias da dama e1 (e1xh4xf6, e1xh4xe7, e1xh4xd8) capturam as mesmas duas peças, mas deixam a dama exposta no meio do tabuleiro."
    },
    {
      "id": "t29",
      "motif": "king",
      "difficulty": 3,
      "turn": -1,
      "board": "w.....B..w...w.ww.w......w..........b......b....w.b.b....b.b.b.b",
      "solution": "g1xc5",
      "title": "Dama preta com escolha",
      "hint": "A dama preta em g1 captura o peão de f2 e pode parar em quatro casas. Escolha a que mais limita as brancas.",
      "explanation": "g1xc5 captura f2 e para em c5, controlando o centro. g1xb6, g1xd4 e g1xe3 capturam a mesma peça, mas deixam a dama longe da ação principal."
    },
    {
      "id": "t30",
      "motif": "king",
      "difficulty": 3,
      "turn": -1,
      "board": "w........w.....ww............w..b.....B....b...b....b....b...b.b",
      "solution": "g5xc1",
      "title": "Dama viajante",
      "hint": "A dama preta em g5 captura o peão de f4. Quanto mais longe ela viajar, mais linhas controla.",
      "explanation": "g5xc1 captura f4 e cruza até c1, na diagonal longa c1-h6, de onde controla as duas alas. g5xe3 e g5xd2 capturam a mesma peça, mas ficam no meio do tabuleiro."
    },
    {
      "id": "t31",
      "motif": "promote",
      "difficulty": 3,
      "turn": 1,
      "board": "w.B........w...w....w....b...w..b..............w......w.........",
      "solution": "g7-f8",
      "title": "Promoção certa",
      "hint": "Sem capturas, o peão em g7 pode coroar em f8 ou h8. Uma das casas é bem mais segura.",
      "explanation": "g7-f8 coroa em f8, onde a dama fica protegida e ativa. g7-h8 também promove, mas encosta na esquina e é imediatamente limitada pelas pretas."
    },
    {
      "id": "t32",
      "motif": "promote",
      "difficulty": 3,
      "turn": -1,
      "board": "w.w......w...w.bw...............w.....b..b......b...b....b.b.b.b",
      "solution": "h2-g1",
      "title": "Coroação preta",
      "hint": "As pretas têm um peão em h2 a um passo da dama. Com tantas peças no tabuleiro, coroar agora é o lance mais forte?",
      "explanation": "h2-g1 coroa em g1 e garante uma dama para as pretas. Os lances simples (f8-g7, d8-c7, e7-f6...) deixam as brancas respirarem e adiam a promoção."
    },
    {
      "id": "t33",
      "motif": "quiet",
      "difficulty": 3,
      "turn": 1,
      "board": "w.w.w.w..w.w.w.w......w.........w...b.b..b.....bb.b.b....b.....b",
      "solution": "g3-f4",
      "title": "Jogada silenciosa",
      "hint": "Não há capturas. O peão de g3 pode avançar para f4 ou h4; um deles ocupa o centro e bloqueia as pretas.",
      "explanation": "g3-f4 é um lance de quietude que ocupa o centro e restringe os peões pretos. g3-h4 e os demais lances simples não melhoram a posição com a mesma força."
    },
    {
      "id": "t34",
      "motif": "quiet",
      "difficulty": 3,
      "turn": 1,
      "board": "w.w.w.w......w.w....w.w...........b...b........bb.b......b...b.b",
      "solution": "e3-f4",
      "title": "Peão central",
      "hint": "Sem capturas, há dois peões em e3/g3 que podem ir para f4. Só um deles é o lance certo.",
      "explanation": "e3-f4 avança o peão central e forma uma dupla sólida com g3. g3-f4 e e3-d4 são alternativas naturais, mas deixam o centro menos protegido."
    },
    {
      "id": "t35",
      "motif": "quiet",
      "difficulty": 3,
      "turn": 1,
      "board": "w...w......w.w..w.w...w......w.wb.b......b.....b....b.b........b",
      "solution": "c3-b4",
      "title": "Contenção",
      "hint": "O peão de c3 pode ir para b4 ou d4. Observe os peões pretos em a5 e c5 e escolha o avanço que restringe os dois.",
      "explanation": "c3-b4 avança para b4 e trava os peões pretos de a5 e c5. c3-d4 e f4-e5 abrem espaço para as pretas reagirem, e os lances na ala não mudam o equilíbrio."
    },
    {
      "id": "t36",
      "motif": "quiet",
      "difficulty": 3,
      "turn": 1,
      "board": "w.w.w.w......w....w.w...........w.b.b....b........b.b.b..b...b..",
      "solution": "e3-d4",
      "title": "Abertura central",
      "hint": "Não há capturas e há muitos lances possíveis. Um peão em e3 pode avançar para d4 ou f4; escolha o que ocupa o centro.",
      "explanation": "e3-d4 ocupa d4 e bloqueia a progressão preta no centro. e3-f4 e c3-d4 são parecidos, mas permitem que as pretas se organizem; os lances de ala perdem tempo."
    },
    {
      "id": "t37",
      "motif": "quiet",
      "difficulty": 3,
      "turn": -1,
      "board": "......w..w.....w..w......w.w....b........b.b....b.b........b.b..",
      "solution": "b6-c5",
      "title": "Tempo preto",
      "hint": "As pretas não têm capturas. Dois peões podem ocupar c5; prefira o que vem de b6 para fechar o centro.",
      "explanation": "b6-c5 ocupa c5 e contém os peões brancos de c3 e d4. d6-c5 e d6-e5 também são naturais, mas deixam o peão de b6 atrasado e as brancas com mais espaço."
    },
    {
      "id": "t38",
      "motif": "quiet",
      "difficulty": 3,
      "turn": -1,
      "board": "......w..w......w........w.w.b.w...............bb.b...b........b",
      "solution": "h6-g5",
      "title": "Avanço na ala",
      "hint": "A posição está equilibrada. As pretas têm um peão em h6 que pode avançar para g5, pressionando a ala direita branca.",
      "explanation": "h6-g5 avança para g5 e ataca a estrutura branca na ala direita. Os outros lances (g7-f6, c7-d6, a7-b6) não criam ameaças imediatas."
    },
    {
      "id": "t39",
      "motif": "quiet",
      "difficulty": 3,
      "turn": -1,
      "board": "w.w...w..w...w....w.w......w.w.w..b......b...b.bb.....b..b.b.b.b",
      "solution": "f6-g5",
      "title": "Lance de mestre",
      "hint": "Não há capturas: é um lance posicional. As pretas podem avançar f6-g5 ou h6-g5; só um mantém a melhor estrutura.",
      "explanation": "f6-g5 avança o peão central para g5 e segura a ala. h6-g5 e f6-e5 são alternativas razoáveis, mas permitem que as brancas ganhem atividade no centro."
    },
    {
      "id": "t40",
      "motif": "quiet",
      "difficulty": 3,
      "turn": -1,
      "board": "......w..w.w...w.........w.w...............b...bb...b....b...b.b",
      "solution": "d6-c5",
      "title": "Defesa ativa",
      "hint": "As pretas podem avançar d6 para c5 ou e5, ou mexer na ala. Qual lance contesta o centro branco?",
      "explanation": "d6-c5 avança para c5 e desafia os peões brancos de c3/d4. d6-e5 e h6-g5 são jogáveis, mas dão às brancas um tempo precioso para melhorar a posição."
    }
  ];

  var MOTIF_LABELS = {
    chain: 'Captura em cadeia',
    king: 'Dama voadora',
    promote: 'Coroação',
    capture: 'Captura decisiva',
    quiet: 'Jogada silenciosa'
  };
  var DIFFICULTY_LABELS = { 1: 'Fácil', 2: 'Médio', 3: 'Difícil' };
  var DIFFICULTY_KEYS = { 1: 'easy', 2: 'medium', 3: 'hard' };
  var KEY_TO_DIFFICULTY = { easy: 1, medium: 2, hard: 3 };
  var DAILY_DIFFICULTIES = [1, 2, 3];

  var RUSH_SECONDS = 180;
  var RUSH_LIVES = 3;
  var RUSH_BASE = { 1: 100, 2: 160, 3: 240 };
  var RUSH_STREAK_BONUS = 20;
  var RUSH_STREAK_CAP = 5;
  var MAX_RUNS = 10;

  function clonePuzzle(p) {
    return {
      id: p.id,
      difficulty: p.difficulty,
      turn: p.turn,
      motif: p.motif,
      title: p.title,
      board: p.board,
      solution: p.solution,
      hint: p.hint,
      explanation: p.explanation
    };
  }

  var PUZZLES = RAW_PUZZLES.map(clonePuzzle);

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

  function puzzleById(id) {
    for (var i = 0; i < PUZZLES.length; i++) {
      if (PUZZLES[i].id === id) return PUZZLES[i];
    }
    return null;
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  function localDateKey(date) {
    var d = date instanceof Date ? date : new Date(date == null ? Date.now() : date);
    if (isNaN(d.getTime())) return '1970-01-01';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function utcDateKey(date) {
    var d = date instanceof Date ? date : new Date(date == null ? Date.now() : date);
    if (isNaN(d.getTime())) return '1970-01-01';
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }

  function isDateKey(key) {
    if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
    var y = Number(key.slice(0, 4)), m = Number(key.slice(5, 7)), d = Number(key.slice(8, 10));
    if (m < 1 || m > 12 || d < 1 || d > 31) return false;
    var dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }

  function shiftDateKey(key, days) {
    if (!isDateKey(key)) return null;
    var y = Number(key.slice(0, 4)), m = Number(key.slice(5, 7)), d = Number(key.slice(8, 10));
    var dt = new Date(Date.UTC(y, m - 1, d + (Number(days) || 0)));
    return utcDateKey(dt);
  }

  function prevDateKey(key) { return shiftDateKey(key, -1); }
  function nextDateKey(key) { return shiftDateKey(key, 1); }

  function hashString(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function dailyPuzzles(dateKey) {
    var key = isDateKey(dateKey) ? dateKey : localDateKey(new Date());
    return DAILY_DIFFICULTIES.map(function (difficulty) {
      var pool = PUZZLES.filter(function (p) { return p.difficulty === difficulty; });
      var idx = hashString(key + ':' + difficulty) % pool.length;
      return pool[idx];
    });
  }

  function streakEndingAt(daily, dateKey) {
    if (!daily || typeof daily !== 'object' || !isDateKey(dateKey)) return 0;
    var count = 0;
    var cur = dateKey;
    while (cur && daily[cur]) {
      count++;
      cur = prevDateKey(cur);
    }
    return count;
  }

  function activeDailyStreak(daily, todayKey) {
    if (!daily || typeof daily !== 'object' || !isDateKey(todayKey)) return 0;
    if (daily[todayKey]) return streakEndingAt(daily, todayKey);
    var prev = prevDateKey(todayKey);
    return prev && daily[prev] ? streakEndingAt(daily, prev) : 0;
  }

  function nonNegInt(value) {
    var n = Number(value);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.floor(n);
  }

  function emptyStats() {
    return {
      totalSolved: 0,
      rushBest: 0,
      rushRuns: 0,
      daily: {},
      dailyProgress: {},
      dailyStreak: 0,
      bestDailyStreak: 0,
      runs: []
    };
  }

  function normalizeStats(raw) {
    var src = raw && typeof raw === 'object' ? raw : {};
    var stats = emptyStats();
    stats.totalSolved = nonNegInt(src.totalSolved);
    stats.rushBest = nonNegInt(src.rushBest);
    stats.rushRuns = nonNegInt(src.rushRuns);
    if (src.daily && typeof src.daily === 'object' && !Array.isArray(src.daily)) {
      Object.keys(src.daily).forEach(function (k) {
        if (isDateKey(k) && src.daily[k]) stats.daily[k] = true;
      });
    }
    if (src.dailyProgress && typeof src.dailyProgress === 'object' && !Array.isArray(src.dailyProgress)) {
      Object.keys(src.dailyProgress).forEach(function (k) {
        if (!isDateKey(k)) return;
        var p = src.dailyProgress[k];
        if (!p || typeof p !== 'object') return;
        var clean = {};
        ['easy', 'medium', 'hard'].forEach(function (d) { if (p[d]) clean[d] = true; });
        if (Object.keys(clean).length) stats.dailyProgress[k] = clean;
      });
    }
    stats.dailyStreak = nonNegInt(src.dailyStreak);
    stats.bestDailyStreak = Math.max(nonNegInt(src.bestDailyStreak), stats.dailyStreak);
    if (Array.isArray(src.runs)) {
      stats.runs = src.runs.filter(function (r) { return r && typeof r === 'object'; }).slice(0, MAX_RUNS).map(function (r) {
        return {
          at: Number.isFinite(Number(r.at)) ? Number(r.at) : null,
          score: nonNegInt(r.score),
          solved: nonNegInt(r.solved)
        };
      });
    }
    return stats;
  }

  function dailyProgress(stats, dateKey) {
    var raw = stats && stats.dailyProgress && stats.dailyProgress[dateKey] ? stats.dailyProgress[dateKey] : {};
    var easy = !!raw.easy, medium = !!raw.medium, hard = !!raw.hard;
    return {
      easy: easy,
      medium: medium,
      hard: hard,
      solvedCount: (easy ? 1 : 0) + (medium ? 1 : 0) + (hard ? 1 : 0),
      complete: easy && medium && hard
    };
  }

  function applyDailySolve(stats, dateKey, difficultyKey) {
    var next = normalizeStats(stats);
    if (!isDateKey(dateKey) || !KEY_TO_DIFFICULTY[difficultyKey]) {
      return { stats: next, newlySolved: false, completedDay: false, firstCompletion: false };
    }
    var progress = Object.assign({}, next.dailyProgress[dateKey] || {});
    var newlySolved = false;
    if (!progress[difficultyKey]) {
      progress[difficultyKey] = true;
      next.dailyProgress[dateKey] = progress;
      next.totalSolved += 1;
      newlySolved = true;
    } else if (!next.dailyProgress[dateKey]) {
      next.dailyProgress[dateKey] = progress;
    }
    var completedDay = !!(progress.easy && progress.medium && progress.hard);
    var firstCompletion = false;
    if (completedDay && !next.daily[dateKey]) {
      next.daily[dateKey] = true;
      const latest = Object.keys(next.daily).sort().pop();
      next.dailyStreak = streakEndingAt(next.daily, latest);
      next.bestDailyStreak = Math.max(next.bestDailyStreak, next.dailyStreak);
      firstCompletion = true;
    }
    return { stats: next, newlySolved: newlySolved, completedDay: completedDay, firstCompletion: firstCompletion };
  }

  function applyRushResult(stats, score, solved, at) {
    var next = normalizeStats(stats);
    var safeScore = nonNegInt(score);
    var safeSolved = nonNegInt(solved);
    var newBest = safeScore > next.rushBest;
    if (newBest) next.rushBest = safeScore;
    next.rushRuns += 1;
    next.totalSolved += safeSolved;
    next.runs.unshift({
      at: Number.isFinite(Number(at)) ? Number(at) : Date.now(),
      score: safeScore,
      solved: safeSolved
    });
    if (next.runs.length > MAX_RUNS) next.runs.length = MAX_RUNS;
    return { stats: next, newBest: newBest };
  }

  function rushPoints(difficulty, streakBefore) {
    var base = RUSH_BASE[difficulty] || RUSH_BASE[1];
    var streak = Math.max(0, Math.floor(Number(streakBefore) || 0));
    return base + Math.min(streak, RUSH_STREAK_CAP) * RUSH_STREAK_BONUS;
  }

  function shufflePuzzles(puzzles, rng) {
    var list = (Array.isArray(puzzles) ? puzzles : []).slice();
    var rand = typeof rng === 'function' ? rng : Math.random;
    for (var i = list.length - 1; i > 0; i--) {
      var j = Math.floor(rand() * (i + 1));
      if (j < 0) j = 0;
      if (j > i) j = i;
      var tmp = list[i];
      list[i] = list[j];
      list[j] = tmp;
    }
    return list;
  }

  var api = {
    PUZZLES: PUZZLES,
    MOTIF_LABELS: MOTIF_LABELS,
    DIFFICULTY_LABELS: DIFFICULTY_LABELS,
    DIFFICULTY_KEYS: DIFFICULTY_KEYS,
    KEY_TO_DIFFICULTY: KEY_TO_DIFFICULTY,
    DAILY_DIFFICULTIES: DAILY_DIFFICULTIES,
    RUSH_SECONDS: RUSH_SECONDS,
    RUSH_LIVES: RUSH_LIVES,
    RUSH_BASE: RUSH_BASE,
    RUSH_STREAK_BONUS: RUSH_STREAK_BONUS,
    RUSH_STREAK_CAP: RUSH_STREAK_CAP,
    parseBoard: parseBoard,
    puzzleById: puzzleById,
    localDateKey: localDateKey,
    utcDateKey: utcDateKey,
    isDateKey: isDateKey,
    prevDateKey: prevDateKey,
    nextDateKey: nextDateKey,
    hashString: hashString,
    dailyPuzzles: dailyPuzzles,
    streakEndingAt: streakEndingAt,
    activeDailyStreak: activeDailyStreak,
    emptyStats: emptyStats,
    normalizeStats: normalizeStats,
    dailyProgress: dailyProgress,
    applyDailySolve: applyDailySolve,
    applyRushResult: applyRushResult,
    rushPoints: rushPoints,
    shufflePuzzles: shufflePuzzles
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DamasTactics = api;
})(typeof window !== 'undefined' ? window : globalThis);
