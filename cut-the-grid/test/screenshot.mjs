// The reference board: ten tiles, 7 by 7, with the shapes read off the picture.
export const screenshot = {
  size: 7,
  clues: [
    [0, 0, 3, 'any'], [0, 4, 4, 'wide'], [1, 2, 9, 'any'], [1, 6, 6, 'tall'], [3, 1, 3, 'any'],
    [3, 5, 2, 'any'], [5, 0, 3, 'tall'], [5, 4, 12, 'any'], [6, 2, 3, 'wide'], [6, 6, 4, 'any'],
  ].map(([r, c, n, shape]) => ({ r, c, n, shape })),
};
