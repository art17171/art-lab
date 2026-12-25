// Writes holding/cutthegrid/js/levels.js. Only needed to change the levels, never to run the game:
//   node cut-the-grid/tools/build-levels.mjs
// The seed is fixed, so the same script always writes the same 50 levels.

import { writeFileSync } from 'node:fs';
import { shapeOf } from '../../holding/cutthegrid/js/rules.js';
import { countSolutions, rate } from './solver.js';

// Each row is a run of levels. shaped is the share of tiles that show a shape
// (more is easier), pool is how many boards to make before choosing the run.
const CURVE = [
  { count: 3, size: 5, pieces: 6, tier: 1, shaped: 0.5, pool: 12 },
  { count: 3, size: 5, pieces: 6, tier: 2, shaped: 0.4, pool: 20 },
  { count: 6, size: 6, pieces: 8, tier: 2, shaped: 0.4, pool: 40 },
  { count: 6, size: 7, pieces: 10, tier: 2, shaped: 0.35, pool: 40 },
  { count: 5, size: 7, pieces: 10, tier: 3, shaped: 0.2, pool: 30 },
  { count: 4, size: 8, pieces: 12, tier: 2, shaped: 0.25, pool: 40 },
  { count: 9, size: 8, pieces: 12, tier: 3, shaped: 0.2, pool: 40 },
  { count: 14, size: 9, pieces: 15, tier: 3, shaped: 0.2, pool: 45 },
];

let state = 20261225;
function random() {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const below = (n) => Math.floor(random() * n);
const shuffle = (list) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = below(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

// Fill the board from the top left with random rectangles of about the wanted
// size. Null if it needs a one-square piece (those give themselves away), has
// too many two-square ones, or misses the piece count.
function cut(size, pieces) {
  const want = size ** 2 / pieces;
  const used = Array.from({ length: size }, () => Array(size).fill(false));
  const rects = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (used[r][c]) continue;
      const fits = [];
      let widest = size - c;
      for (let h = 1; r + h <= size; h++) {
        let w = 0;
        while (w < widest && !used[r + h - 1][c + w]) w++;
        widest = w;
        if (!w) break;
        for (let k = 1; k <= w; k++) {
          const n = h * k;
          if (n < 2 || n > want * 2.6 || Math.max(h, k) > size - 1) continue;
          fits.push({ rect: { r, c, h, w: k }, weight: 1 / (1 + Math.abs(n - want)) });
        }
      }
      if (!fits.length) return null;
      let pick = random() * fits.reduce((sum, f) => sum + f.weight, 0);
      const { rect } = fits.find((f) => (pick -= f.weight) <= 0) ?? fits.at(-1);
      for (let y = r; y < r + rect.h; y++) for (let x = c; x < c + rect.w; x++) used[y][x] = true;
      rects.push(rect);
    }
  }
  if (Math.abs(rects.length - pieces) > 1) return null;
  return rects.filter((p) => p.h * p.w === 2).length > 2 ? null : rects;
}

function make({ size, pieces, shaped }) {
  const rects = cut(size, pieces);
  if (!rects) return null;
  const clues = rects.map((p) => ({ r: p.r + below(p.h), c: p.c + below(p.w), n: p.h * p.w, shape: 'any' }));
  const level = { size, clues };

  // If the numbers alone settle the board, the shapes would be decoration.
  if (countSolutions(level) < 2) return null;

  const order = shuffle(clues.keys());
  const show = (i) => (clues[i].shape = shapeOf(rects[i].h, rects[i].w));
  for (const i of order) {
    if (countSolutions(level) === 1) break;
    show(i);
  }
  for (const i of order) {
    if (clues[i].shape === 'any') continue;
    clues[i].shape = 'any';
    if (countSolutions(level) !== 1) show(i);
  }
  const target = Math.round(shaped * clues.length);
  for (const i of shuffle(clues.keys())) {
    if (clues.filter((k) => k.shape !== 'any').length >= target) break;
    show(i);
  }
  clues.sort((a, b) => a.r - b.r || a.c - b.c);
  return level;
}

const levels = [];
let guessers = 0;
for (const run of CURVE) {
  const pool = [];
  let tried = 0;
  while (pool.length < run.pool) {
    if (++tried > 200000) throw new Error(`gave up on ${JSON.stringify(run)}`);
    const level = make(run);
    if (!level) continue;
    const { tier, looks, rounds } = rate(level);
    if (tier === null) guessers++;
    if (tier === run.tier) pool.push({ ...level, tier, looks, rounds });
  }
  // Even steps through the pool, easiest first, skipping the freakish top 5%.
  pool.sort((a, b) => a.looks - b.looks || a.rounds - b.rounds);
  const top = Math.floor(pool.length * 0.95) - 1;
  const picked = Array.from({ length: run.count }, (_, i) => pool[Math.round((i * top) / Math.max(1, run.count - 1))]);
  levels.push(...picked);
  console.log(
    `${run.count} at ${run.size}x${run.size}, tier ${run.tier}: ${tried} cuts tried, lookahead steps ${picked.map((l) => l.looks).join(' ')}, rounds ${picked.map((l) => l.rounds).join(' ')}`,
  );
}
console.log(`${guessers} boards thrown out because they needed guessing`);

const rows = levels.map(
  ({ size, tier, looks, clues }) =>
    `  [${size}, ${tier}, ${looks}, '${clues.map((k) => `${k.r}${k.c}${k.shape[0]}${k.n}`).join(' ')}'],`,
);
writeFileSync(
  new URL('../../holding/cutthegrid/js/levels.js', import.meta.url),
  `// Written by cut-the-grid/tools/build-levels.mjs. Change that and rerun it, not this file.
//
// [size, tier, lookahead steps, tiles]. A tile is its row, its column, the first
// letter of its shape (any, square, tall, wide) and its number: 04w4 is row 0,
// column 4, wide, 4 squares.

const SHAPES = { a: 'any', s: 'square', t: 'tall', w: 'wide' };

const ROWS = [
${rows.join('\n')}
];

export const levels = ROWS.map(([size, tier, looks, tiles], i) => ({
  id: i + 1,
  size,
  tier,
  looks,
  clues: tiles.split(' ').map((t) => ({ r: +t[0], c: +t[1], shape: SHAPES[t[2]], n: +t.slice(3) })),
}));
`,
);
