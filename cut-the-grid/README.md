# Cut the Grid

Fifty logic puzzles. Cut the sheet into rectangles so that each piece holds one
tile and covers exactly as many squares as the tile's number. It is Shikaku with
a shape hint on some tiles, inspired by LinkedIn's Patches.

Plain HTML, CSS and JavaScript modules: no build step and no dependencies. To
play it locally, serve the folder and open http://localhost:8000:

```
python3 -m http.server -d cut-the-grid
```

- `js/rules.js`: what makes a piece legal and a board solved
- `js/solver.js`: proves a level has one answer, and rates how hard it is
- `js/levels.js`: the 50 levels, written by the generator
- `js/game.js`: drawing, input and saved progress
- `tools/build-levels.mjs`: makes the levels (about 25 seconds)
- `test/game.test.mjs`: checks the rules and every level

After changing the levels or the rules, run:

```
node --test cut-the-grid/test/game.test.mjs
```

Every level has exactly one answer, needs at least one of its shape hints, and
can be solved without guessing. Gentle levels only need spotting a tile with one
rectangle left. Steady ones need squares that only one tile can reach. Tricky
ones also need looking one step ahead.

The font is Barlow Semi Condensed, under the licence in `fonts/OFL.txt`.
