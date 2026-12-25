// The rules of the game. No DOM in here: the page, the level generator and the
// tests all import this file.
//
// A level is { size, clues }. A clue is { r, c, n, shape }: it sits at row r,
// column c, its piece covers exactly n squares, and shape is one of
// 'any', 'square', 'tall', 'wide'. A rect is { r, c, h, w }.

export const shapeOf = (h, w) => (h === w ? 'square' : h > w ? 'tall' : 'wide');

export const contains = (rect, r, c) =>
  r >= rect.r && r < rect.r + rect.h && c >= rect.c && c < rect.c + rect.w;

export const overlaps = (a, b) =>
  a.r < b.r + b.h && b.r < a.r + a.h && a.c < b.c + b.w && b.c < a.c + a.w;

export const rectFrom = (a, b) => ({
  r: Math.min(a.r, b.r),
  c: Math.min(a.c, b.c),
  h: Math.abs(a.r - b.r) + 1,
  w: Math.abs(a.c - b.c) + 1,
});

// What is wrong with a piece, judged only by the rules. It never compares with
// the solution, so a legal piece in the wrong place is still reported as fine.
export function judge(rect, clues) {
  const inside = clues.filter((k) => contains(rect, k.r, k.c));
  if (inside.length === 0) return { problem: 'empty', clue: null };
  if (inside.length > 1) return { problem: 'crowded', clue: null };
  const clue = inside[0];
  if (rect.h * rect.w !== clue.n) return { problem: 'count', clue };
  if (clue.shape !== 'any' && shapeOf(rect.h, rect.w) !== clue.shape) return { problem: 'shape', clue };
  return { problem: null, clue };
}

export const covered = (rects) => rects.reduce((sum, p) => sum + p.h * p.w, 0);

// Pieces on the board never overlap, so full cover plus legal pieces is a win.
export const isSolved = (level, rects) =>
  covered(rects) === level.size ** 2 && rects.every((p) => !judge(p, level.clues).problem);
