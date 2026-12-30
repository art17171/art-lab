import { covered, isSolved, judge, overlaps, rectFrom } from './rules.js';
import { levels } from './levels.js';
import * as scores from './scores.js';
import { leaderboard } from './leaderboard.js';

const $ = (id) => document.getElementById(id);
const board = $('board');
const PACE = { 1: 'gentle', 2: 'steady', 3: 'tricky' };

// ---- Saved progress. Works without storage, it just forgets.

const KEY = 'cut-the-grid:1';

function load() {
  // done and open hold pieces. first (the first solve), best and clock hold
  // milliseconds. All are by level.
  const fresh = { at: 1, auto: false, done: {}, open: {}, first: {}, best: {}, clock: {} };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (!saved) return fresh;
    // If the levels are ever remade, old pieces no longer fit: drop them.
    for (const level of levels) {
      const fits = (ps) =>
        Array.isArray(ps) &&
        ps.every((p, i) => p.r >= 0 && p.c >= 0 && p.h > 0 && p.w > 0 && p.r + p.h <= level.size && p.c + p.w <= level.size
          && ps.every((q, j) => i === j || !overlaps(p, q)));
      const { done = {}, open = {}, first = {}, best = {}, clock = {} } = saved;
      const time = (ms) => Number.isFinite(ms) && ms > 0;
      if (fits(done[level.id]) && isSolved(level, done[level.id])) fresh.done[level.id] = done[level.id];
      if (fits(open[level.id])) fresh.open[level.id] = open[level.id];
      if (fresh.done[level.id] && time(best[level.id])) fresh.best[level.id] = best[level.id];
      // Before the leaderboard, only the best time was kept.
      if (fresh.best[level.id]) fresh.first[level.id] = time(first[level.id]) ? first[level.id] : best[level.id];
      if (time(clock[level.id])) fresh.clock[level.id] = clock[level.id];
    }
    if (levels[saved.at - 1]) fresh.at = saved.at;
    fresh.auto = saved.auto === true;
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
let won = ''; // what to say about the win just now, if there was one
let then = ''; // and about what comes next
let onward = 0; // timeout that moves to the next level

// ---- The clock. It runs only while an unsolved board is on screen.

let spent = 0; // milliseconds from earlier stretches
let since = null; // when this stretch began, or null while stopped

const elapsed = () => spent + (since === null ? 0 : performance.now() - since);

function clockTo(ms) {
  spent = ms;
  since = null;
}

function setClock() {
  const run = !document.hidden && !$('play').hidden && !isSolved(level, pieces);
  if (run) since ??= performance.now();
  else clockTo(elapsed());
}

function showTime() {
  // Levels solved before times were kept have none to show.
  const text = isSolved(level, pieces) && !elapsed() ? '-:--' : clockText(elapsed());
  if ($('time').textContent !== text) $('time').textContent = text;
}

function clockText(ms) {
  const s = Math.floor(ms / 1000);
  const two = (n) => String(n).padStart(2, '0');
  return s < 3600 ? `${Math.floor(s / 60)}:${two(s % 60)}` : `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}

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

const piecesSvg = (l, rects, hit = []) =>
  rects
    .map((p, i) => {
      const { problem, clue } = judge(p, l.clues);
      const cls = problem ? 'piece wrong' : `piece c${papers.get(l)[l.clues.indexOf(clue)]}${hit.includes(p) ? ' hit' : ''}`;
      return rectSvg(p, 0.045, `class="${cls}" rx=".04" style="--i:${i}"`);
    })
    .join('');

const HATCH = `<defs><pattern id="hatch" width=".25" height=".25" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
  <rect class="hatch-ground" width=".25" height=".25"/><path class="hatch-line" d="M0 0V.25"/></pattern></defs>`;

function draftRect() {
  if (drag) return rectFrom(corner && !moved() ? corner : drag.from, drag.to);
  return corner && rectFrom(corner, cursor ?? corner);
}

function draftSvg(rect, blocked) {
  if (!rect) return '';
  const { problem, clue } = judge(rect, level.clues);
  const cls = blocked ? 'blocked' : problem ? '' : `fits c${papers.get(level)[level.clues.indexOf(clue)]}`;
  return rectSvg(rect, 0.03, `class="draft ${cls}" rx=".04"`);
}

function draw() {
  const { size, clues } = level;
  const solved = isSolved(level, pieces);
  const home = new Set(pieces.map((p) => judge(p, clues)).filter((v) => !v.problem).map((v) => v.clue));
  const draft = draftRect();
  // A plain press on a piece takes it back, so only a cut under way can be blocked.
  const hit = draft && (corner || moved()) ? inTheWay(draft) : [];
  board.classList.toggle('solved', solved);
  board.setAttribute('viewBox', `0 0 ${size} ${size}`);
  board.innerHTML =
    HATCH + linesSvg(size, 'lines') + piecesSvg(level, pieces, hit) + linesSvg(size, 'over') + draftSvg(draft, hit.length > 0) +
    clues.map((k, i) => tileSvg(k, `c${papers.get(level)[i]}${home.has(k) ? ' home' : ''}`)).join('') +
    (cursor && !solved ? rectSvg({ ...cursor, h: 1, w: 1 }, 0.05, 'class="cursor"') : '');

  $('name').textContent = `Level ${level.id}: ${size} by ${size}, ${PACE[level.tier]}`;
  $('count').textContent = `${covered(pieces)} of ${size ** 2} squares`;
  $('status').textContent = solved ? (won ? won + then : solvedBefore()) : say();
  $('undo').hidden = solved;
  $('undo').disabled = past.length === 0;
  $('clear').disabled = pieces.length === 0;
  $('clear').textContent = solved ? 'Play again' : 'Start over';
  $('onward').hidden = !solved || level.id === levels.length;
  $('brag').hidden = !solved || !!scores.me();
  $('prev').disabled = level.id === 1;
  $('next').disabled = level.id === levels.length;
  setClock();
  showTime();
}

// ---- Words

function say() {
  const draft = draftRect();
  if (draft && (corner || moved()) && inTheWay(draft).length) return 'That would cut into a finished piece.';
  if (drag && moved()) return measure(draft);
  if (corner) return cursor ? measure(draft) : 'Corner set. Tap the opposite corner.';
  if (note) return note;
  if (cursor) {
    const tile = level.clues.find((k) => same(k, cursor));
    return `Row ${cursor.r + 1}, column ${cursor.c + 1}${tile ? `: ${tile.n}, ${tile.shape === 'any' ? 'any shape' : tile.shape}` : ''}`;
  }
  if (covered(pieces) === level.size ** 2) return 'The sheet is covered, but the striped pieces are wrong.';
  return pieces.length ? '' : 'Drag from corner to corner to cut a piece.';
}

const solvedBefore = () =>
  `Level ${level.id} solved.${saved.best[level.id] ? ` Your best time is ${clockText(saved.best[level.id])}.` : ''}`;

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
  if (isSolved(level, pieces)) win();
}

function win() {
  const time = elapsed();
  const { id } = level;
  const best = saved.best[id];
  const text = clockText(time);
  const firstTry = !saved.first[id];
  clockTo(time);
  won = `Level ${id} solved in ${text}.`;
  if (best && time < best) won += ` Your best yet, down from ${clockText(best)}.`;
  else if (best) won += ` Your best is ${clockText(best)}.`;
  if (firstTry) saved.first[id] = Math.round(time);
  saved.best[id] = Math.min(time, best ?? Infinity);
  delete saved.clock[id];
  save();
  if (saved.auto && levels[id]) {
    then = ` Level ${id + 1} is next.`;
    onward = setTimeout(() => open(id + 1), 3000);
  }
  if (firstTry) report(id);
}

// Send a first-try time, then add how it ranks if that win is still on screen.
async function report(id) {
  const win = won;
  const [rank, solvedBy] = await Promise.all([scores.post(saved, id), scores.solved(id)]);
  if (won !== win || level.id !== id) return;
  if (rank) won += ` You’re ${nth(rank.place)} of ${rank.of}${rank.group ? ` in ${rank.group}` : ''}.`;
  if (solvedBy > 1) won += ` ${solvedBy.toLocaleString()} people have solved it.`;
  draw();
}

const teen = (n) => n % 100 > 10 && n % 100 < 14;
const nth = (n) => n + ((!teen(n) && { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10]) || 'th');

function keep() {
  saved.clock[level.id] = Math.round(elapsed());
  if (isSolved(level, pieces)) {
    saved.done[level.id] = pieces;
    delete saved.open[level.id];
  } else if (pieces.length) saved.open[level.id] = pieces;
  else delete saved.open[level.id];
  save();
}

// Finished pieces are safe from a stray cut. Striped ones need redoing anyway,
// so those can be drawn over.
const inTheWay = (rect) => pieces.filter((p) => overlaps(p, rect) && !judge(p, level.clues).problem);

function cutPiece(rect) {
  if (inTheWay(rect).length) {
    note = 'That would cut into a finished piece. To redo that piece, tap it first.';
    return;
  }
  note = explain(rect);
  scores.cut(level.id, !!saved.first[level.id]);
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
  if (level) pause();
  level = levels[id - 1];
  pieces = saved.open[id] ?? saved.done[id] ?? [];
  past = [];
  corner = drag = cursor = null;
  note = won = then = '';
  clockTo(isSolved(level, pieces) ? (saved.best[id] ?? 0) : (saved.clock[id] ?? 0));
  saved.at = id;
  save();
  if ($('play').hidden) show('play');
  draw();
}

// Stop everything that is under way: the clock, and a move to the next level.
function pause() {
  clearTimeout(onward);
  clockTo(elapsed());
  if (!isSolved(level, pieces)) saved.clock[level.id] = Math.round(spent);
  save();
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
  for (const id of ['play', 'levels', 'scores']) $(id).hidden = id !== view;
  $('show-levels').hidden = view === 'levels';
  $('show-scores').hidden = view === 'scores';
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
            const time = saved.best[l.id] ? clockText(saved.best[l.id]) : '';
            return `<button type="button" data-level="${l.id}" aria-label="Level ${l.id}${done ? ', solved' : ''}${time ? ` in ${time}` : ''}"${l === level ? ' aria-current="true"' : ''}>
              <svg viewBox="0 0 ${n} ${n}" aria-hidden="true">${linesSvg(n, 'lines')}${piecesSvg(l, done ?? [])}</svg>${l.id}<small>${time}</small></button>`;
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
    clearTimeout(onward);
    pieces = [];
    past = [];
    won = then = '';
    clockTo(0);
  } else change([]);
  draw();
});
$('prev').addEventListener('click', () => open(level.id - 1));
$('next').addEventListener('click', () => open(level.id + 1));
$('onward').addEventListener('click', () => open(level.id + 1));
$('show-levels').addEventListener('click', () => {
  pause();
  drawLevels();
  show('levels');
});
for (const id of ['hide-levels', 'hide-scores']) {
  $(id).addEventListener('click', () => {
    show('play');
    draw();
  });
}
$('auto').addEventListener('change', (e) => {
  saved.auto = e.target.checked;
  save();
  if (saved.auto || !onward) return;
  clearTimeout(onward);
  then = '';
  draw();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clockTo(elapsed());
  if (!isSolved(level, pieces)) keep();
  setClock();
});
setInterval(showTime, 200);

// Progress made in another tab. Without this, the next save here would wipe it.
addEventListener('storage', (e) => {
  if (e.key !== KEY) return;
  Object.assign(saved, load(), { at: level.id });
  $('auto').checked = saved.auto;
  if (!$('levels').hidden) drawLevels();
});
$('sheets').addEventListener('click', (e) => {
  const button = e.target.closest('[data-level]');
  if (button) open(+button.dataset.level);
});

$('shapes').innerHTML = [['wide', 6], ['tall', 3], ['square', 4], ['any', 8]]
  .map(([shape, n], i) => `<li><svg viewBox="0 0 1 1" aria-hidden="true">${tileSvg({ r: 0, c: 0, n, shape }, `c${i}`)}</svg>${shape === 'any' ? 'Any shape' : shape[0].toUpperCase() + shape.slice(1)}</li>`)
  .join('');
board.setAttribute('aria-label', 'Puzzle board');

$('auto').checked = saved.auto;
open(saved.at);

const openScores = leaderboard({
  saved, clockText, levels,
  show(view) {
    pause();
    show(view);
  },
});
$('show-scores').addEventListener('click', () => openScores());
$('brag').addEventListener('click', () => openScores(true));
scores.post(saved); // anything that couldn't be sent last time
