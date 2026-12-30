'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/lessons.js');
const E = require('../js/engine.js');

test('lições: pacote tem lições com passos, textos e posições válidas de 64 casas', function () {
  const lessons = L.allLessons();
  assert.ok(lessons.length >= 6);
  assert.equal(L.totalSteps(), lessons.reduce(function (n, l) { return n + l.steps.length; }, 0));
  const ids = new Set();
  lessons.forEach(function (lesson) {
    assert.ok(lesson.id && !ids.has(lesson.id));
    ids.add(lesson.id);
    assert.ok(lesson.title && lesson.subtitle && lesson.intro && lesson.level);
    assert.ok(lesson.steps.length >= 1);
    lesson.steps.forEach(function (step) {
      const board = L.parseBoard(step.board);
      assert.ok(Array.isArray(board), 'tabuleiro inválido em ' + lesson.id);
      assert.ok(step.turn === 1 || step.turn === -1);
      assert.ok(step.text && step.hint && step.success && step.explain);
      assert.ok(Array.isArray(step.solutions) && step.solutions.length >= 1);
      // não pode começar com peça do adversário sem lance
      const legal = E.generateMoves(board, step.turn);
      assert.ok(legal.length > 0, 'sem lances em ' + lesson.id);
    });
  });
  // getLesson devolve cópia e tolera id inexistente
  const l = L.getLesson('captura');
  assert.ok(l);
  l.title = 'mudou';
  assert.notEqual(L.getLesson('captura').title, 'mudou');
  assert.equal(L.getLesson('nao-existe'), null);
});

test('lições: todas as soluções são lances legais (respeitam Lei da Maioria e obrigatoriedade)', function () {
  L.allLessons().forEach(function (lesson) {
    lesson.steps.forEach(function (step, idx) {
      const board = L.parseBoard(step.board);
      const legal = E.generateMoves(board, step.turn);
      const legalPaths = legal.map(function (m) { return m.path.join(','); });
      step.solutions.forEach(function (key) {
        const path = L.solutionKeyToPath(key, E.parseSquare);
        assert.ok(path.length >= 2, 'solução curta em ' + lesson.id + '#' + (idx + 1));
        assert.ok(legalPaths.indexOf(path.join(',')) >= 0, 'solução ilegal ' + key + ' em ' + lesson.id + '#' + (idx + 1));
        assert.notEqual(E.squareName(path[0]), '');
      });
      // se a solução é única, o caminho também precisa ser único entre os lances legais
      const uniquePaths = Array.from(new Set(legalPaths));
      if (step.solutions.length === 1) {
        assert.equal(uniquePaths.length, 1, 'solução deveria ser única em ' + lesson.id + '#' + (idx + 1) + ': ' + uniquePaths.join(' | '));
      }
    });
  });
});

test('lições: isSolution aceita notação e caminho em índices', function () {
  const step = { solutions: ['c3xe5', 'c3xg7'] };
  assert.equal(L.isSolution(step, ['c3', 'e5'].map(E.parseSquare)), true);
  assert.equal(L.isSolution(step, [E.parseSquare('c3'), E.parseSquare('g7')]), true);
  assert.equal(L.isSolution(step, [E.parseSquare('c3'), E.parseSquare('e7')]), false);
  assert.equal(L.isSolution(null, [1, 2]), false);
  assert.equal(L.isSolution(step, null), false);
});
