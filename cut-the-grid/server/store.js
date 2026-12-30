// The scores, and the rules for changing them. All the SQL is in here. It runs
// on any SQLite, given exec(query, ...values) that returns rows as objects.
import { isSolved, overlaps } from '../../holding/cutthegrid/js/rules.js';
import { levels } from '../../holding/cutthegrid/js/levels.js';
import { blocked } from './blocked.js';

const TABLES = [
  // same is the name with case, spaces and marks removed, so no two look alike.
  // solved and total repeat what times holds, to rank everyone cheaply.
  `CREATE TABLE IF NOT EXISTS players (
    id INTEGER PRIMARY KEY AUTOINCREMENT, secret TEXT NOT NULL UNIQUE, name TEXT NOT NULL, same TEXT NOT NULL UNIQUE,
    open INTEGER NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, joined INTEGER NOT NULL,
    solved INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS times (
    level INTEGER NOT NULL, player INTEGER NOT NULL, ms INTEGER NOT NULL, PRIMARY KEY (level, player)) WITHOUT ROWID`,
  `CREATE INDEX IF NOT EXISTS times_by_player ON times (player)`,
  `CREATE TABLE IF NOT EXISTS teams (code TEXT PRIMARY KEY, name TEXT NOT NULL, made INTEGER NOT NULL) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS members (team TEXT NOT NULL, player INTEGER NOT NULL, PRIMARY KEY (team, player)) WITHOUT ROWID`,
  `CREATE INDEX IF NOT EXISTS members_by_player ON members (player)`,
  `CREATE TABLE IF NOT EXISTS counts (
    day TEXT NOT NULL, what TEXT NOT NULL, level INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, what, level)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value INTEGER NOT NULL) WITHOUT ROWID`,
];

const SHOWN = 50; // rows on a board
const GROUPS = 10; // groups one player can be in
const FASTEST = 300; // milliseconds a piece: nobody cuts faster than this
const SLOWEST = 30 * 24 * 60 * 60 * 1000;
const LETTERS = '23456789BCDFGHJKMNPQRSTVWXYZ'; // no vowels, no lookalikes

const levelAt = (id) => (Number.isInteger(id) ? levels[id - 1] : undefined);

export class Refusal extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export function refuse(message, status = 400) {
  throw new Refusal(message, status);
}

export class Store {
  constructor(exec, now = Date.now) {
    this.exec = exec;
    this.now = now;
    for (const table of TABLES) exec(table);
  }

  // ---- Counting. Totals by day only, nothing about who.

  count(events) {
    if (!Array.isArray(events) || events.length > 4) refuse('Not understood.');
    const day = new Date(this.now()).toISOString().slice(0, 10);
    let solved = 0;
    for (const { what, level = 0 } of events) {
      const fits = ['new', 'today'].includes(what) ? level === 0 : ['start', 'solve'].includes(what) && levelAt(level);
      if (!fits) refuse('Not understood.');
      this.exec(`INSERT INTO counts VALUES (?, ?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1`, day, what, level);
      if (what === 'solve') solved = level;
    }
    return { solvedBy: solved ? this.solvedBy(solved) : null };
  }

  // How many people solved a level, or null while that is private.
  solvedBy(level) {
    return this.showsCounts() ? this.exec(`SELECT SUM(n) AS n FROM counts WHERE what = 'solve' AND level = ?`, level)[0].n ?? 0 : null;
  }

  showsCounts() {
    return this.exec(`SELECT value FROM settings WHERE name = 'show counts'`)[0]?.value === 1;
  }

  showCounts(on) {
    this.exec(`INSERT INTO settings VALUES ('show counts', ?) ON CONFLICT DO UPDATE SET value = excluded.value`, on ? 1 : 0);
  }

  // ---- Players

  player(secret) {
    return this.exec(`SELECT * FROM players WHERE secret = ?`, secret)[0] ?? null;
  }

  byId(id) {
    return this.exec(`SELECT * FROM players WHERE id = ?`, Number(id))[0] ?? refuse('No such player.', 404);
  }

  join(secret, name, open) {
    const good = this.freeName(name);
    this.exec(`INSERT INTO players (secret, name, same, open, joined) VALUES (?, ?, ?, ?, ?)`, secret, good, plain(good), open ? 1 : 0, this.now());
    return this.me(this.player(secret));
  }

  me({ id, name, open }) {
    const groups = this.exec(
      `SELECT code, name, (SELECT COUNT(*) FROM members WHERE team = code) AS size
       FROM teams JOIN members m ON m.team = code WHERE m.player = ? ORDER BY name`, id);
    return { name, public: open === 1, groups };
  }

  edit(who, { name, open }) {
    if (name !== undefined) {
      const good = this.freeName(name, who.id);
      this.exec(`UPDATE players SET name = ?, same = ? WHERE id = ?`, good, plain(good), who.id);
    }
    if (open !== undefined) this.exec(`UPDATE players SET open = ? WHERE id = ?`, open ? 1 : 0, who.id);
    return this.me(this.byId(who.id));
  }

  hide(id, on) {
    this.exec(`UPDATE players SET hidden = ? WHERE id = ?`, on ? 1 : 0, this.byId(id).id);
  }

  remove(id) {
    this.exec(`DELETE FROM times WHERE player = ?`, id);
    this.exec(`DELETE FROM members WHERE player = ?`, id);
    this.exec(`DELETE FROM players WHERE id = ?`, id);
    this.dropEmptyGroups();
  }

  freeName(raw, own = 0) {
    const name = goodName(raw, 'nickname', 16);
    if (this.exec(`SELECT id FROM players WHERE same = ? AND id <> ?`, plain(name), own).length) refuse('Someone has that nickname. Try another.', 409);
    return name;
  }

  // ---- Times. The first one for a level stays.

  addTimes(who, times, level) {
    if (!Array.isArray(times) || times.length > levels.length) refuse('Not understood.');
    for (const time of times) {
      const { level: id, ms, pieces } = time ?? {};
      if (!believable(levelAt(id), ms, pieces)) continue;
      const added = this.exec(`INSERT INTO times VALUES (?, ?, ?) ON CONFLICT DO NOTHING RETURNING ms`, id, who.id, Math.round(ms));
      if (added.length) this.exec(`UPDATE players SET solved = solved + 1, total = total + ? WHERE id = ?`, added[0].ms, who.id);
    }
    return { place: levelAt(level) ? this.place(who, level) : null };
  }

  // Where a player stands on one level: among everyone, or for someone who
  // keeps to groups, in the first of those.
  place(who, level) {
    const group = who.open ? undefined : this.me(who).groups[0];
    if (!who.open && !group) return null;
    const { me, total } = this.board({ who, group: group?.code, level });
    return me ? { place: me.place, of: total, group: group?.name ?? null } : null;
  }

  board({ who, group, level }) {
    if (level && !levelAt(level)) refuse('No such level.', 404);
    const values = [];
    let from = 'players p';
    let where = 'p.hidden = 0';
    if (group) {
      // The same answer for a wrong code as for someone else's group.
      if (!who || !this.isMember(who, group)) refuse('You’re not in that group.', 403);
      from += ' JOIN members m ON m.player = p.id AND m.team = ?';
      values.push(tidy(group));
    } else where += ' AND p.open = 1 AND p.solved > 0';
    if (level) {
      from += ' JOIN times t ON t.player = p.id AND t.level = ?';
      values.push(level);
    }
    const rows = this.exec(
      `WITH scores AS (SELECT p.id, p.name, ${level ? '1 AS solved, t.ms' : 'p.solved, p.total AS ms'} FROM ${from} WHERE ${where}),
        ranked AS (SELECT *, RANK() OVER (ORDER BY solved DESC, ms) AS place,
          ROW_NUMBER() OVER (ORDER BY solved DESC, ms, id) AS line, COUNT(*) OVER () AS total FROM scores)
       SELECT * FROM ranked WHERE line <= ${SHOWN} OR id = ? ORDER BY line`, ...values, who?.id ?? 0);
    const seen = ({ id, name, solved, ms, place }) => ({ place, name, solved, ms, me: id === who?.id });
    return {
      rows: rows.filter((r) => r.line <= SHOWN).map(seen),
      me: rows.filter((r) => r.id === who?.id).map(seen)[0] ?? null,
      total: rows[0]?.total ?? 0,
      solvedBy: level ? this.solvedBy(level) : null,
    };
  }

  // ---- Groups

  isMember(who, code) {
    return this.exec(`SELECT 1 FROM members WHERE team = ? AND player = ?`, tidy(code), who.id).length > 0;
  }

  group(code) {
    return this.exec(`SELECT code, name FROM teams WHERE code = ?`, tidy(code))[0] ?? refuse('No group has that code.', 404);
  }

  peek(code) {
    return this.group(code);
  }

  newGroup(who, raw) {
    const name = goodName(raw, 'group name', 24);
    this.roomFor(who);
    const code = newCode();
    this.exec(`INSERT INTO teams VALUES (?, ?, ?)`, code, name, this.now());
    this.exec(`INSERT INTO members VALUES (?, ?)`, code, who.id);
    return { code, ...this.me(who) };
  }

  joinGroup(who, raw) {
    const { code } = this.group(raw);
    if (!this.isMember(who, code)) {
      this.roomFor(who);
      this.exec(`INSERT INTO members VALUES (?, ?)`, code, who.id);
    }
    return { code, ...this.me(who) };
  }

  roomFor(who) {
    if (this.me(who).groups.length >= GROUPS) refuse(`You can be in ${GROUPS} groups at most. Leave one first.`);
  }

  leaveGroup(who, code) {
    this.exec(`DELETE FROM members WHERE team = ? AND player = ?`, tidy(code), who.id);
    this.dropEmptyGroups();
    return this.me(who);
  }

  renameGroup(code, name) {
    this.exec(`UPDATE teams SET name = ? WHERE code = ?`, goodName(name, 'group name', 24), this.group(code).code);
  }

  deleteGroup(raw) {
    const { code } = this.group(raw);
    this.exec(`DELETE FROM members WHERE team = ?`, code);
    this.exec(`DELETE FROM teams WHERE code = ?`, code);
  }

  dropEmptyGroups() {
    this.exec(`DELETE FROM teams WHERE NOT EXISTS (SELECT 1 FROM members WHERE team = code)`);
  }

  // ---- The private page

  overview() {
    const sum = (what) => `SUM(CASE WHEN what = '${what}' THEN n ELSE 0 END) AS "${what}"`;
    return {
      showCounts: this.showsCounts(),
      days: this.exec(`SELECT day, ${['new', 'today', 'start', 'solve'].map(sum)} FROM counts GROUP BY day ORDER BY day DESC LIMIT 60`),
      total: this.exec(`SELECT COALESCE(SUM(n), 0) AS n FROM counts WHERE what = 'new'`)[0].n,
      levels: this.exec(`SELECT level, ${['start', 'solve'].map(sum)} FROM counts WHERE level > 0 GROUP BY level ORDER BY level`),
      joined: this.exec(`SELECT COUNT(*) AS n FROM players`)[0].n,
      players: this.exec(`SELECT id, name, open, hidden, joined, solved, total FROM players ORDER BY id DESC LIMIT 500`),
      groups: this.exec(
        `SELECT code, name, made, (SELECT COUNT(*) FROM members WHERE team = code) AS size FROM teams ORDER BY made DESC LIMIT 500`),
    };
  }
}

const tidy = (code) => String(code).toUpperCase().replace(/[^0-9A-Z]/g, '');

function newCode() {
  let code = '';
  while (code.length < 6) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1));
    if (byte < LETTERS.length * 9) code += LETTERS[byte % LETTERS.length];
  }
  return code;
}

const plain = (name) => name.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

function goodName(raw, kind, most) {
  const name = String(raw ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (/[^\p{L}\p{M}\p{N} _.'’-]/u.test(name)) refuse(`Use only letters, numbers and spaces in the ${kind}.`);
  if ([...plain(name)].length < 2) refuse(`Use at least two letters or numbers in the ${kind}.`);
  if ([...name].length > most) refuse(`Keep the ${kind} to ${most} characters.`);
  if (blocked(name)) refuse(`Pick another ${kind}.`);
  return name;
}

// A time counts only with a properly solved board: pieces arrive as
// [row, column, height, width].
function believable(level, ms, pieces) {
  if (!level || !Number.isFinite(ms) || !(ms >= FASTEST * level.clues.length && ms <= SLOWEST)) return false;
  if (!Array.isArray(pieces) || pieces.length !== level.clues.length) return false;
  if (!pieces.every((p) => Array.isArray(p) && p.length === 4 && p.every(Number.isInteger))) return false;
  const rects = pieces.map(([r, c, h, w]) => ({ r, c, h, w }));
  return (
    rects.every((p) => p.r >= 0 && p.c >= 0 && p.h > 0 && p.w > 0 && p.r + p.h <= level.size && p.c + p.w <= level.size) &&
    rects.every((p, i) => rects.every((q, j) => i === j || !overlaps(p, q))) &&
    isSolved(level, rects)
  );
}
