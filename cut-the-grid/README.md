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
- `js/scores.js`: talks to the score service, and copes without it
- `js/leaderboard.js`: the leaderboard, nicknames and groups

In this folder, which is not served:

- `tools/solver.js`: proves a level has one answer, and rates how hard it is
- `tools/build-levels.mjs`: makes the levels (about 25 seconds)
- `test/game.test.mjs`: checks the rules and every level
- `server/`: the score service
- `test/server.test.mjs`: checks the service

Progress and best times are kept in the player's browser, by level number. If
you replace the levels, change `KEY` in `js/game.js` and `js/scores.js` so old
times don't carry over to new puzzles, and clear the `times` table and the
`solved` and `total` columns of `players` in the service.

## The score service

A Cloudflare Worker at scores.demo-slayer.com, with one Durable Object that
holds everything in SQLite. It keeps nicknames, first-try times, groups and
daily totals. It stores no email or IP address, and nothing about players who
haven't joined beyond adding one to a total. The game works the same without it.

- `server/store.js`: the tables, the SQL and the rules
- `server/api.js`: the calls, passwords and limits
- `server/worker.js`: the Cloudflare end
- `server/admin.html`: the owner's page, at scores.demo-slayer.com/admin
- `server/blocked.js`: words kept out of names

Cloudflare deploys it from `main` when the service, `rules.js` or `levels.js`
changes. The setup there is: root directory `cut-the-grid/server`, deploy command
`npx wrangler@4.177.0 deploy`, and a secret named `ADMIN_KEY` of at least 12
characters, which is the password for the owner's page. Player counts show up in
the game when the switch on that page is on. The numbers are kept either way.

To run it locally, from `cut-the-grid/server`:

```
npx wrangler@4.177.0 dev --var ORIGINS:http://localhost:8000 --var "ADMIN_KEY:a local password"
```

A time only counts with a solved board and at a speed a person could manage. That
stops nonsense, not a determined cheat, since times come from the browser.

After changing the levels, the rules or the service, run:

```
node --test cut-the-grid/test/game.test.mjs cut-the-grid/test/server.test.mjs
```

Every level has exactly one answer, needs at least one of its shape hints, and
can be solved without guessing. Gentle levels only need spotting a tile with one
rectangle left. Steady ones need squares that only one tile can reach. Tricky
ones also need looking one step ahead.

The font is Barlow Semi Condensed, under the licence in
`holding/cutthegrid/fonts/OFL.txt`.
