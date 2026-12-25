// Run with: node --test cut-the-grid/test/game.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { isSolved, judge, overlaps, rectFrom } from '../../holding/cutthegrid/js/rules.js';
import { countSolutions, rate } from '../tools/solver.js';
import { levels } from '../../holding/cutthegrid/js/levels.js';
import { screenshot } from './screenshot.mjs';

test('the screenshot board has two answers by number and one with its shapes', () => {
  assert.equal(countSolutions(screenshot, { limit: 99, ignoreShapes: true }), 2);
  assert.equal(countSolutions(screenshot, { limit: 99 }), 1);
  assert.ok(isSolved(screenshot, rate(screenshot).solution));
});

test('judge names what is wrong with a piece', () => {
  const at = (r, c, r2, c2) => judge(rectFrom({ r, c }, { r: r2, c: c2 }), screenshot.clues).problem;
  assert.equal(at(0, 1, 0, 4), null);
  assert.equal(at(0, 2, 0, 3), 'empty');
  assert.equal(at(0, 0, 0, 4), 'crowded');
  assert.equal(at(0, 3, 0, 4), 'count');
  assert.equal(at(0, 4, 3, 4), 'shape');
});

test('a board with more than one answer is not rated as solvable by logic', () => {
  const loose = { size: 2, clues: [{ r: 0, c: 0, n: 2, shape: 'any' }, { r: 1, c: 1, n: 2, shape: 'any' }] };
  assert.equal(countSolutions(loose), 2);
  assert.equal(rate(loose).tier, null);
});

test('there are 50 different levels, from 5 by 5 to 9 by 9', () => {
  assert.equal(levels.length, 50);
  assert.equal(new Set(levels.map((l) => JSON.stringify(l.clues))).size, 50);
  assert.equal(levels[0].size, 5);
  assert.equal(levels.at(-1).size, 9);
  levels.forEach((l, i) => assert.ok(i === 0 || l.size >= levels[i - 1].size));
});

for (const level of levels) {
  test(`level ${level.id} is fair`, () => {
    assert.equal(level.clues.reduce((sum, k) => sum + k.n, 0), level.size ** 2);
    assert.ok(level.clues.every((k) => k.n > 1));
    assert.equal(countSolutions(level), 1, 'exactly one answer');
    assert.equal(countSolutions(level, { ignoreShapes: true }), 2, 'the shapes matter');
    const { tier, looks, solution } = rate(level);
    assert.deepEqual([tier, looks], [level.tier, level.looks], 'solvable by logic, at the stated difficulty');
    assert.ok(isSolved(level, solution));
    assert.ok(solution.every((p, i) => solution.every((q, j) => i === j || !overlaps(p, q))));
  });
}
