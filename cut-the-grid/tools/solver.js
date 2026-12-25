// Two solvers. countSolutions proves a level has one answer. rate works the way
// a person does, with no guessing, and reports how hard the level is.

import { contains, overlaps, shapeOf } from '../../holding/cutthegrid/js/rules.js';

// Every rectangle each clue could own, before looking at any other piece.
export function placements({ size, clues }, { ignoreShapes = false } = {}) {
  return clues.map((clue) => {
    const out = [];
    for (let h = 1; h <= size; h++) {
      const w = clue.n / h;
      if (!Number.isInteger(w) || w > size) continue;
      if (!ignoreShapes && clue.shape !== 'any' && shapeOf(h, w) !== clue.shape) continue;
      for (let r = Math.max(0, clue.r - h + 1); r <= Math.min(clue.r, size - h); r++) {
        for (let c = Math.max(0, clue.c - w + 1); c <= Math.min(clue.c, size - w); c++) {
          const rect = { r, c, h, w };
          if (clues.every((k) => k === clue || !contains(rect, k.r, k.c))) out.push(rect);
        }
      }
    }
    return out;
  });
}

// For each square, which clues can still reach it.
function reach(size, live) {
  const cells = Array.from({ length: size * size }, () => new Set());
  live.forEach((rects, i) => {
    for (const p of rects)
      for (let r = p.r; r < p.r + p.h; r++)
        for (let c = p.c; c < p.c + p.w; c++) cells[r * size + c].add(i);
  });
  return cells;
}

const dead = (size, live) =>
  live.some((rects) => rects.length === 0) || reach(size, live).some((who) => who.size === 0);

const place = (live, i, rect) =>
  live.map((rects, j) => (j === i ? [rect] : rects.filter((p) => !overlaps(p, rect))));

export function countSolutions(level, { limit = 2, ignoreShapes = false } = {}) {
  let found = 0;
  const search = (live, open) => {
    if (found >= limit || dead(level.size, live)) return;
    if (open.length === 0) {
      found++;
      return;
    }
    const i = open.reduce((a, b) => (live[b].length < live[a].length ? b : a));
    for (const rect of live[i]) search(place(live, i, rect), open.filter((j) => j !== i));
  };
  search(placements(level, { ignoreShapes }), level.clues.map((_, i) => i));
  return found;
}

// The squares shared by every rectangle a clue has left, or null if none.
function sureSquares(rects) {
  const r = Math.max(...rects.map((p) => p.r));
  const c = Math.max(...rects.map((p) => p.c));
  const h = Math.min(...rects.map((p) => p.r + p.h)) - r;
  const w = Math.min(...rects.map((p) => p.c + p.w)) - c;
  return h > 0 && w > 0 ? { r, c, h, w } : null;
}

// Tier 1: a tile has only one rectangle left.
function onlyFit(size, live) {
  let next = live;
  live.forEach((_, i) => {
    if (next[i].length === 1) next = place(next, i, next[i][0]);
  });
  return next;
}

// Tier 2: a square only one tile can reach, or squares a tile is sure to cover.
function forcedSquares(size, live) {
  let next = live.map((rects) => rects.slice());
  live.forEach((rects, i) => {
    const sure = rects.length ? sureSquares(rects) : null;
    if (sure) next = next.map((ps, j) => (j === i ? ps : ps.filter((p) => !overlaps(p, sure))));
  });
  reach(size, next).forEach((who, cell) => {
    if (who.size !== 1) return;
    const [i] = who;
    next[i] = next[i].filter((p) => contains(p, Math.floor(cell / size), cell % size));
  });
  return next;
}

// Tier 3: one step of lookahead. Rule out a rectangle that would straight away
// leave some tile with no room or some square out of reach. Drops one at a time.
function lookAhead(size, live) {
  for (let i = 0; i < live.length; i++) {
    if (live[i].length < 2) continue;
    const bad = live[i].find((rect) => dead(size, place(live, i, rect)));
    if (bad) return live.map((rects, j) => (j === i ? rects.filter((p) => p !== bad) : rects));
  }
  return live;
}

const total = (live) => live.reduce((sum, rects) => sum + rects.length, 0);

// Tries the easiest technique first. tier is the hardest one the level needed,
// or null if logic alone never finishes it (it would take guessing). looks is
// how many lookahead steps it took, rounds is how many passes over the board.
export function rate(level) {
  let live = placements(level);
  let tier = 1;
  let looks = 0;
  let rounds = 0;
  for (;;) {
    if (live.every((rects) => rects.length === 1) && !dead(level.size, onlyFit(level.size, live)))
      return { tier, looks, rounds, solution: live.map(([rect]) => rect) };
    const before = total(live);
    if (before === 0 || live.some((rects) => rects.length === 0)) return { tier: null, looks, rounds, solution: null };
    let next = onlyFit(level.size, live);
    if (total(next) === before) {
      next = forcedSquares(level.size, live);
      if (total(next) < before) tier = Math.max(tier, 2);
    }
    if (total(next) === before) {
      next = lookAhead(level.size, live);
      if (total(next) === before) return { tier: null, looks, rounds, solution: null };
      tier = 3;
      looks++;
    }
    live = next;
    rounds++;
  }
}
