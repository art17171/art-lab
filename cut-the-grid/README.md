# Cut the Grid

Fifty logic puzzles. Cut the sheet into rectangles so that each piece holds one
tile and covers exactly as many squares as the tile's number. It is Shikaku with
a shape hint on some tiles, inspired by LinkedIn's Patches.

Plain HTML, CSS and JavaScript modules: no build step and no dependencies. The
game is in `holding/cutthegrid/`, because `holding/` is the folder that
demo-slayer.com serves. A push to `main` puts it live. To play it locally, run
this and open http://localhost:8000/cutthegrid/:

```
python3 -m http.server -d holding
```

In `holding/cutthegrid/`, which players download:

- `js/rules.js`: what makes a piece legal and a board solved
- `js/levels.js`: the 50 levels, written by the generator
- `js/game.js`: drawing, input, the clock and saved progress

In this folder, which is not served:

- `tools/solver.js`: proves a level has one answer, and rates how hard it is
- `tools/build-levels.mjs`: makes the levels (about 25 seconds)
- `test/game.test.mjs`: checks the rules and every level

Progress and best times are kept in the player's browser, by level number. If
you replace the levels, change `KEY` in `js/game.js` so old times don't carry
over to new puzzles.

After changing the levels or the rules, run:

```
node --test cut-the-grid/test/game.test.mjs
```

Every level has exactly one answer, needs at least one of its shape hints, and
can be solved without guessing. Gentle levels only need spotting a tile with one
rectangle left. Steady ones need squares that only one tile can reach. Tricky
ones also need looking one step ahead.

The font is Barlow Semi Condensed, under the licence in
`holding/cutthegrid/fonts/OFL.txt`.
