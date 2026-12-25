import { covered, isSolved, judge, overlaps, rectFrom } from './rules.js';
import { levels } from './levels.js';

const $ = (id) => document.getElementById(id);
const board = $('board');
const PACE = { 1: 'gentle', 2: 'steady', 3: 'tricky' };

// ---- Saved progress. Works without storage, it just forgets.

const KEY = 'cut-the-grid:1';

function load() {
  const fresh = { at: 1, done: {}, open: {} };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (!saved) return fresh;
    // If the levels are ever remade, old pieces no longer fit: drop them.
    for (const level of levels) {
      const fits = (ps) =>
        Array.isArray(ps) &&
        ps.every((p, i) => p.r >= 0 && p.c >= 0 && p.h > 0 && p.w > 0 && p.r + p.h <= level.size && p.c + p.w <= level.size
          && ps.every((q, j) => i === j || !overlaps(p, q)));
      const { done = {}, open = {} } = saved;
      if (fits(done[level.id]) && isSolved(level, done[level.id])) fresh.done[level.id] = done[level.id];
      if (fits(open[level.id])) fresh.open[level.id] = open[level.id];
    }
    if (levels[saved.at - 1]) fresh.at = saved.at;
  } catch { /* no storage, or not ours */ }
  return fresh;
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch { /* play on */ }
}

// ---- State

const saved = load();
let level;
let pieces = [];
let past = [];
let corner = null; // first corner, when tapping two
let drag = null; // { from, to } while a pointer is down
let cursor = null; // keyboard position, once the keyboard is used
let note = '';

// ---- Drawing

const rectSvg = (p, inset, attrs) =>
  `<rect x="${p.c + inset}" y="${p.r + inset}" width="${p.w - 2 * inset}" height="${p.h - 2 * inset}" ${attrs}/>`;

const linesSvg = (n, cls) => {
  let d = '';
  for (let i = 1; i < n; i++) d += `M${i} 0V${n}M0 ${i}H${n}`;
  return `<path class="${cls}" d="${d}"/>`;
};

const OUTLINE = { any: [0.7, 0.7], square: [0.62, 0.62], wide: [0.84, 0.48], tall: [0.48, 0.84] };

function tileSvg({ r, c, n, shape }, cls) {
  const [w, h] = OUTLINE[shape];
  const round = shape === 'any' ? 0.35 : 0.03;
  return `<rect class="tile ${cls}" x="${c + 0.5 - w / 2}" y="${r + 0.5 - h / 2}" width="${w}" height="${h}" rx="${round}"/>
    <text class="num" transform="translate(${c + 0.5} ${r + 0.625}) scale(.01)">${n}</text>`;
}

// Eight papers. Each tile takes the one whose nearest use so far is furthest
// away, so neighbours differ. Reads only the tiles, so it gives nothing away.
function paperFor(clues) {
  const picked = [];
  clues.forEach((k, i) => {
    let best = 0;
    let room = -1;
    for (let p = 0; p < 8; p++) {
      const paper = (p + i) % 8;
      const near = Math.min(...clues.slice(0, i).map((o, j) => (picked[j] === paper ? Math.hypot(o.r - k.r, o.c - k.c) : 99)), 99);
      if (near > room) [best, room] = [paper, near];
    }
    picked.push(best);
  });
  return picked;
}

const papers = new Map(levels.map((l) => [l, paperFor(l.clues)]));

const piecesSvg = (l, rects) =>
  rects
    .map((p, i) => {
      const { problem, clue } = judge(p, l.clues);
      const cls = problem ? 'piece wrong' : `piece c${papers.get(l)[l.clues.indexOf(clue)]}`;
      return rectSvg(p, 0.045, `class="${cls}" rx=".04" style="--i:${i}"`);
    })
    .join('');

const HATCH = `<defs><pattern id="hatch" width=".25" height=".25" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
  <rect class="hatch-ground" width=".25" height=".25"/><path class="hatch-line" d="M0 0V.25"/></pattern></defs>`;

function draftSvg() {
  if (!drag && !corner) return '';
  const rect = drag ? rectFrom(corner && !moved() ? corner : drag.from, drag.to) : rectFrom(corner, cursor ?? corner);
  const { problem, clue } = judge(rect, level.clues);
  const cls = problem ? '' : `fits c${papers.get(level)[level.clues.indexOf(clue)]}`;
  return rectSvg(rect, 0.03, `class="draft ${cls}" rx=".04"`);
}

function draw() {
  const { size, clues } = level;
  const solved = isSolved(level, pieces);
  const home = new Set(pieces.map((p) => judge(p, clues)).filter((v) => !v.problem).map((v) => v.clue));
  board.classList.toggle('solved', solved);
  board.setAttribute('viewBox', `0 0 ${size} ${size}`);
  board.innerHTML =
    HATCH + linesSvg(size, 'lines') + piecesSvg(level, pieces) + linesSvg(size, 'over') + draftSvg() +
    clues.map((k, i) => tileSvg(k, `c${papers.get(level)[i]}${home.has(k) ? ' home' : ''}`)).join('') +
    (cursor && !solved ? rectSvg({ ...cursor, h: 1, w: 1 }, 0.05, 'class="cursor"') : '');

  $('name').textContent = `Level ${level.id}: ${size} by ${size}, ${PACE[level.tier]}`;
  $('count').textContent = `${covered(pieces)} of ${size ** 2} squares`;
  $('status').textContent = solved ? `Level ${level.id} solved.` : say();
  $('undo').hidden = solved;
  $('undo').disabled = past.length === 0;
  $('clear').disabled = pieces.length === 0;
  $('clear').textContent = solved ? 'Play again' : 'Start over';
  $('onward').hidden = !solved || level.id === levels.length;
  $('prev').disabled = level.id === 1;
  $('next').disabled = level.id === levels.length;
}

// ---- Words

function say() {
  if (drag && moved()) return measure(rectFrom(drag.from, drag.to));
  if (corner) return cursor ? measure(rectFrom(corner, cursor)) : 'Corner set. Tap the opposite corner.';
  if (note) return note;
  if (cursor) {
    const tile = level.clues.find((k) => same(k, cursor));
    return `Row ${cursor.r + 1}, column ${cursor.c + 1}${tile ? `: ${tile.n}, ${tile.shape === 'any' ? 'any shape' : tile.shape}` : ''}`;
  }
  if (covered(pieces) === level.size ** 2) return 'The sheet is covered, but the striped pieces are wrong.';
  return pieces.length ? '' : 'Drag from corner to corner to cut a piece.';
}

const measure = ({ h, w }) => `${w} across, ${h} down: ${h * w} ${h * w === 1 ? 'square' : 'squares'}`;

function explain(rect) {
  const { problem, clue } = judge(rect, level.clues);
  const n = rect.h * rect.w;
  return {
    empty: 'That piece has no tile in it. Each piece needs one.',
    crowded: 'That piece has more than one tile in it. Each piece needs just one.',
    count: `That piece covers ${n}, but its tile says ${clue?.n}.`,
    shape: {
      tall: 'That tile is tall, so its piece must be taller than it is wide.',
      wide: 'That tile is wide, so its piece must be wider than it is tall.',
      square: 'That tile is square, so its piece must be square.',
    }[clue?.shape],
  }[problem] ?? '';
}

// ---- Moves

function change(next) {
  past.push(pieces);
  pieces = next;
  keep();
}

function keep() {
  if (isSolved(level, pieces)) {
    saved.done[level.id] = pieces;
    delete saved.open[level.id];
  } else if (pieces.length) saved.open[level.id] = pieces;
  else delete saved.open[level.id];
  save();
}

function cutPiece(rect) {
  note = explain(rect);
  change([...pieces.filter((p) => !overlaps(p, rect)), rect]);
}

const pieceAt = ({ r, c }) => pieces.find((p) => overlaps(p, { r, c, h: 1, w: 1 }));

function takeBack(cell) {
  const hit = pieceAt(cell);
  if (hit) change(pieces.filter((p) => p !== hit));
  note = '';
}

function undo() {
  if (!past.length || isSolved(level, pieces)) return;
  pieces = past.pop();
  corner = null;
  note = '';
  keep();
  draw();
}

// A tap: finish a waiting corner, take back a piece, or start a corner.
function tap(cell) {
  if (corner) {
    const rect = rectFrom(corner, cell);
    corner = null;
    if (rect.h * rect.w > 1) cutPiece(rect);
  } else if (pieceAt(cell)) takeBack(cell);
  else {
    corner = cell;
    note = '';
  }
}

function open(id) {
  level = levels[id - 1];
  pieces = saved.open[id] ?? saved.done[id] ?? [];
  past = [];
  corner = drag = cursor = null;
  note = '';
  saved.at = id;
  save();
  if ($('play').hidden) show('play');
  draw();
}

// ---- Pointer

const same = (a, b) => a.r === b.r && a.c === b.c;
const moved = () => drag.moved || !same(drag.from, drag.to);

function cellAt(e) {
  const box = board.getBoundingClientRect();
  const at = (v, start, length) => Math.max(0, Math.min(level.size - 1, Math.floor(((v - start) / length) * level.size)));
  return { r: at(e.clientY, box.top, box.height), c: at(e.clientX, box.left, box.width) };
}

board.addEventListener('pointerdown', (e) => {
  if (drag || e.button !== 0 || isSolved(level, pieces)) return;
  board.setPointerCapture(e.pointerId);
  cursor = null;
  drag = { id: e.pointerId, from: cellAt(e), to: cellAt(e), moved: false };
  draw();
});

board.addEventListener('pointermove', (e) => {
  if (e.pointerId !== drag?.id) return;
  const to = cellAt(e);
  if (same(to, drag.to)) return;
  drag.to = to;
  drag.moved = true;
  corner = null;
  draw();
});

board.addEventListener('pointerup', (e) => {
  if (e.pointerId !== drag?.id) return;
  const { from, to } = drag;
  const dragged = moved();
  drag = null;
  if (!dragged) tap(to);
  else if (!same(from, to)) cutPiece(rectFrom(from, to)); // back where it began: never mind
  draw();
});

board.addEventListener('pointercancel', (e) => {
  if (e.pointerId !== drag?.id) return;
  drag = null;
  draw();
});

// ---- Keyboard

const STEP = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

board.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || isSolved(level, pieces)) return;
  const step = STEP[e.key];
  const clamp = (v) => Math.max(0, Math.min(level.size - 1, v));
  if (step) note = '';
  if (step) cursor = cursor ? { r: clamp(cursor.r + step[0]), c: clamp(cursor.c + step[1]) } : { r: 0, c: 0 };
  else if (e.key === 'Enter' || e.key === ' ') {
    cursor ??= { r: 0, c: 0 };
    tap(cursor);
  } else if (e.key === 'Escape') corner = null;
  else if ((e.key === 'Delete' || e.key === 'Backspace') && cursor) takeBack(cursor);
  else return;
  e.preventDefault();
  draw();
});

document.addEventListener('keydown', (e) => {
  if ($('play').hidden) return;
  const z = e.key.toLowerCase() === 'z' && (e.ctrlKey || e.metaKey) && !e.shiftKey;
  if (!z && !(e.key.toLowerCase() === 'u' && !e.ctrlKey && !e.metaKey && !e.altKey)) return;
  e.preventDefault();
  undo();
});

// ---- Buttons and the level list

function show(view) {
  for (const id of ['play', 'levels']) $(id).hidden = id !== view;
  $('show-levels').hidden = view === 'levels';
  scrollTo(0, 0);
}

function drawLevels() {
  $('tally').textContent = `${Object.keys(saved.done).length} of ${levels.length} solved`;
  $('sheets').innerHTML = [...new Set(levels.map((l) => l.size))]
    .map(
      (n) =>
        `<h3>${n} by ${n}</h3><div>${levels
          .filter((l) => l.size === n)
          .map((l) => {
            const done = saved.done[l.id];
            return `<button type="button" data-level="${l.id}" aria-label="Level ${l.id}${done ? ', solved' : ''}"${l === level ? ' aria-current="true"' : ''}>
              <svg viewBox="0 0 ${n} ${n}" aria-hidden="true">${linesSvg(n, 'lines')}${piecesSvg(l, done ?? [])}</svg>${l.id}</button>`;
          })
          .join('')}</div>`,
    )
    .join('');
}

$('undo').addEventListener('click', undo);
$('clear').addEventListener('click', () => {
  note = '';
  corner = null;
  if (isSolved(level, pieces)) {
    pieces = [];
    past = [];
  } else change([]);
  draw();
});
$('prev').addEventListener('click', () => open(level.id - 1));
$('next').addEventListener('click', () => open(level.id + 1));
$('onward').addEventListener('click', () => open(level.id + 1));
$('show-levels').addEventListener('click', () => {
  drawLevels();
  show('levels');
});
$('hide-levels').addEventListener('click', () => show('play'));
$('sheets').addEventListener('click', (e) => {
  const button = e.target.closest('[data-level]');
  if (button) open(+button.dataset.level);
});

$('shapes').innerHTML = [['wide', 6], ['tall', 3], ['square', 4], ['any', 8]]
  .map(([shape, n], i) => `<li><svg viewBox="0 0 1 1" aria-hidden="true">${tileSvg({ r: 0, c: 0, n, shape }, `c${i}`)}</svg>${shape === 'any' ? 'Any shape' : shape[0].toUpperCase() + shape.slice(1)}</li>`)
  .join('');
board.setAttribute('aria-label', 'Puzzle board');

open(saved.at);
