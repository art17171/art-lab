// Run with: node --test cut-the-grid/test/server.test.mjs
// The score service on Node's own SQLite. Cloudflare's runs the same queries.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { handle, limiter } from '../server/api.js';
import { blocked } from '../server/blocked.js';
import { Store } from '../server/store.js';
import { rate } from '../tools/solver.js';
import { levels } from '../../holding/cutthegrid/js/levels.js';

const GAME = 'https://demo-slayer.com';
const HERE = 'https://scores.demo-slayer.com';
const PASSWORD = 'a long enough password';

const answers = new Map();
const pieces = (id) => {
  if (!answers.has(id)) answers.set(id, rate(levels[id - 1]).solution.map(({ r, c, h, w }) => [r, c, h, w]));
  return answers.get(id);
};
const time = (level, seconds) => ({ level, ms: seconds * 1000, pieces: pieces(level) });

function service({ password = PASSWORD } = {}) {
  const db = new DatabaseSync(':memory:');
  const clock = { now: Date.parse('2027-01-01T12:00:00Z') };
  const set = {
    store: new Store((query, ...values) => db.prepare(query).all(...values), () => clock.now),
    origins: [GAME],
    password,
    allow: limiter(() => clock.now),
  };
  const send = async (name, body, { origin = GAME, address = '1.1.1.1' } = {}) => {
    const reply = await handle(
      new Request(`${HERE}/${name}`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { origin, 'cf-connecting-ip': address } }), set);
    return { status: reply.status, headers: reply.headers, ...(await reply.json()) };
  };
  const admin = (name, body = {}, more = {}) => send(`admin/${name}`, { password: PASSWORD, ...body }, { origin: HERE, ...more });
  const join = async (name, open = true) => (await send('join', { name, public: open })).key;
  const rows = async (body = {}) => (await send('board', body)).rows.map((r) => `${r.place} ${r.name}`);
  const everything = () =>
    JSON.stringify(['players', 'times', 'teams', 'members', 'counts', 'settings'].map((t) => db.prepare(`SELECT * FROM ${t}`).all()));
  return { send, admin, join, rows, clock, everything };
}

test('the first time on a level stays', async () => {
  const { send, join } = service();
  const key = await join('Ann');
  assert.deepEqual((await send('times', { key, times: [time(1, 60)], level: 1 })).place, { place: 1, of: 1, group: null });
  await send('times', { key, times: [time(1, 10)] });
  const { rows } = await send('board', { level: 1 });
  assert.deepEqual(rows, [{ place: 1, name: 'Ann', solved: 1, ms: 60000, me: false }]);
  assert.equal((await send('board', {})).rows[0].ms, 60000, 'and the total agrees');
});

test('only a solved board and a human time count', async () => {
  const { send, join } = service();
  const key = await join('Ann');
  const good = time(1, 60);
  const bad = [
    { ...good, pieces: undefined }, { ...good, pieces: [] }, { ...good, pieces: good.pieces.slice(1) },
    { ...good, pieces: pieces(2) }, { ...good, pieces: good.pieces.map(() => good.pieces[0]) },
    { ...good, pieces: [[0, 0, 5, 5], ...good.pieces.slice(1)] }, { ...good, pieces: good.pieces.map((p) => p.map(String)) },
    { ...good, pieces: good.pieces.map(([r, c, h, w]) => [r + 0.1, c, h, w]) },
    { ...good, ms: 500 }, { ...good, ms: -1 }, { ...good, ms: null }, { ...good, ms: '60000' }, { ...good, ms: 1e12 },
    { ...good, level: 0 }, { ...good, level: 51 }, { ...good, level: '1' }, null,
  ];
  assert.equal((await send('times', { key, times: bad })).status, 200);
  assert.equal((await send('board', {})).total, 0);
  await send('times', { key, times: [good] });
  assert.equal((await send('board', {})).total, 1);
});

test('all 50 levels can be sent at once', async () => {
  const { send, join } = service();
  const key = await join('Ann');
  const times = levels.map((l) => time(l.id, 100));
  assert.equal((await send('times', { key, times })).status, 200);
  assert.deepEqual((await send('board', { key })).me, { place: 1, name: 'Ann', solved: 50, ms: 5000000, me: true });
});

test('a level ranks by time, the whole game by levels solved and then time, and ties share a place', async () => {
  const { send, join, rows } = service();
  const [ann, bo, cy, di] = [await join('Ann'), await join('Bo'), await join('Cy'), await join('Di')];
  await send('times', { key: ann, times: [time(1, 50), time(2, 50)] });
  await send('times', { key: bo, times: [time(1, 20)] });
  await send('times', { key: cy, times: [time(1, 50), time(2, 40)] });
  const { place } = await send('times', { key: di, times: [time(1, 50)], level: 1 });
  assert.deepEqual(place, { place: 2, of: 4, group: null });
  assert.deepEqual(await rows({ level: 1 }), ['1 Bo', '2 Ann', '2 Cy', '2 Di']);
  assert.deepEqual(await rows(), ['1 Cy', '2 Ann', '3 Bo', '4 Di']);
});

test('a board shows 50 people, and you wherever you are', async () => {
  const { send, join } = service();
  let key;
  for (let i = 1; i <= 60; i++) {
    key = await join(`Player ${i}`);
    await send('times', { key, times: [time(1, 10 + i)] }, { address: `2.2.2.${i}` });
  }
  const board = await send('board', { key, level: 1 });
  assert.equal(board.rows.length, 50);
  assert.equal(board.total, 60);
  assert.deepEqual([board.me.place, board.me.name], [60, 'Player 60']);
});

test('someone who keeps to groups is not on the public board', async () => {
  const { send, join, rows } = service();
  const [ann, bo] = [await join('Ann', false), await join('Bo')];
  const alone = await send('times', { key: ann, times: [time(1, 20)], level: 1 });
  assert.equal(alone.place, null);
  await send('times', { key: bo, times: [time(1, 30)] });
  const { code } = await send('group/new', { key: ann, name: 'Family' });
  await send('group/join', { key: bo, code });
  assert.deepEqual(await rows(), ['1 Bo']);
  assert.deepEqual(await rows({ level: 1 }), ['1 Bo']);
  assert.equal((await send('board', { key: ann })).me, null);
  assert.deepEqual(await rows({ key: bo, group: code }), ['1 Ann', '2 Bo']);
  assert.deepEqual((await send('times', { key: ann, times: [time(2, 20)], level: 2 })).place, { place: 1, of: 1, group: 'Family' });
  assert.equal((await send('edit', { key: ann, public: true })).public, true);
  assert.deepEqual(await rows(), ['1 Ann', '2 Bo']);
});

test('only members see a group', async () => {
  const { send, join, rows } = service();
  const [ann, bo, cy] = [await join('Ann'), await join('Bo'), await join('Cy')];
  const { code, groups } = await send('group/new', { key: ann, name: 'Family' });
  assert.match(code, /^[2-9B-DF-HJ-NP-TV-Z]{6}$/);
  assert.deepEqual(groups, [{ code, name: 'Family', size: 1 }]);
  assert.equal((await send('board', { group: code })).status, 403);
  assert.equal((await send('board', { key: bo, group: code })).status, 403);
  assert.equal((await send('board', { key: bo, group: 'ZZZZZZ' })).status, 403);
  assert.equal((await send('peek', { code: code.toLowerCase() })).name, 'Family');
  assert.equal((await send('peek', { code: 'nope' })).status, 404);
  assert.equal((await send('group/join', { key: bo, code: ` ${code.toLowerCase()} ` })).code, code);
  await send('group/join', { key: bo, code });
  assert.deepEqual(await rows({ key: bo, group: code.toLowerCase() }), ['1 Ann', '1 Bo'], 'with nothing solved yet');
  assert.deepEqual((await send('group/leave', { key: bo, code })).groups, []);
  assert.equal((await send('board', { key: bo, group: code })).status, 403);
  await send('group/leave', { key: ann, code });
  assert.equal((await send('peek', { code })).status, 404, 'an empty group is gone');
  for (let i = 0; i < 10; i++) await send('group/new', { key: cy, name: `Group ${i}` });
  assert.match((await send('group/new', { key: cy, name: 'One more' })).error, /10 groups/);
});

test('nicknames are checked, and each belongs to one player', async () => {
  const { send, join } = service();
  const ann = await join('  Ann   B. ');
  assert.equal((await send('me', { key: ann })).name, 'Ann B.');
  for (const name of ['annb', 'ANN-B', 'Ánn b']) assert.equal((await send('join', { name })).status, 409, name);
  for (const name of ['', 'a', '..', 'x'.repeat(17), '<b>hi</b>', 'a\u202eb c', 'Sh1t', 'f.u.c.k', undefined, {}]) {
    assert.equal((await send('join', { name })).status, 400, String(name));
  }
  for (const name of ['Zoë', '李小龙', 'O’Neil', 'Ann_2']) assert.equal((await send('join', { name })).status, 200, name);
  assert.equal((await send('edit', { key: ann, name: 'Ann-B' })).name, 'Ann-B', 'you can restyle your own');
  assert.equal((await send('edit', { key: ann, name: 'zoe' })).status, 409);
});

test('the word list leaves real names alone', () => {
  for (const name of ['Yoshitaka', 'Harshit', 'Siriporn', 'Scunthorpe', 'Dickens', 'Hancock', 'Cassandra', 'Van Dyke', 'Therapist', 'Essex']) {
    assert.equal(blocked(name), false, name);
  }
});

test('Remove me leaves nothing behind', async () => {
  const { send, join, everything } = service();
  const empty = everything();
  const key = await join('Ann');
  await send('times', { key, times: [time(1, 20)] });
  await send('group/new', { key, name: 'Family' });
  assert.notEqual(everything(), empty);
  await send('remove', { key });
  assert.equal(everything(), empty);
  const { status, gone } = await send('me', { key });
  assert.deepEqual([status, gone], [401, true]);
});

test('keys are not stored, and neither are addresses', async () => {
  const { join, send, everything } = service();
  const key = await join('Ann');
  await send('count', { events: [{ what: 'new' }] }, { address: '203.0.113.9' });
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.ok(!everything().includes(key));
  assert.ok(!everything().includes('203.0.113.9'));
});

test('counts are kept, whether or not the game shows them', async () => {
  const { send, admin, clock } = service();
  const play = (...events) => send('count', { events });
  assert.equal((await play({ what: 'new' }, { what: 'today' }, { what: 'start', level: 1 })).solvedBy, null);
  assert.equal((await play({ what: 'solve', level: 1 })).solvedBy, null, 'private to begin with');
  assert.equal((await send('board', { level: 1 })).solvedBy, null);
  await admin('show-counts', { on: true });
  assert.equal((await play({ what: 'solve', level: 1 })).solvedBy, 2);
  assert.equal((await send('board', { level: 1 })).solvedBy, 2);
  await admin('show-counts', { on: false });
  assert.equal((await play({ what: 'solve', level: 1 })).solvedBy, null);
  clock.now += 24 * 60 * 60 * 1000;
  await play({ what: 'today' }, { what: 'start', level: 2 });
  const { days, total, levels: byLevel, showCounts } = await admin('data');
  assert.equal(showCounts, false);
  assert.equal(total, 1);
  assert.deepEqual(days, [
    { day: '2027-01-02', new: 0, today: 1, start: 1, solve: 0 },
    { day: '2027-01-01', new: 1, today: 1, start: 1, solve: 3 },
  ]);
  assert.deepEqual(byLevel, [{ level: 1, start: 1, solve: 3 }, { level: 2, start: 1, solve: 0 }]);
  for (const event of [{ what: 'other' }, { what: 'solve' }, { what: 'solve', level: 51 }, { what: 'new', level: 3 }]) {
    assert.equal((await play(event)).status, 400);
  }
});

test('the private page needs the password', async () => {
  const { send, admin, clock } = service();
  assert.equal((await admin('data')).status, 200);
  assert.equal((await admin('data', {}, { origin: GAME })).status, 403, 'only from its own page');
  for (const password of ['wrong', '', null, undefined]) assert.equal((await admin('data', { password })).status, 401);
  for (let i = 0; i < 6; i++) await admin('data', { password: 'guess' });
  assert.equal((await admin('data')).status, 429, 'too many guesses');
  assert.equal((await admin('data', {}, { address: '9.9.9.9' })).status, 200, 'from there only');
  clock.now += 601 * 1000;
  assert.equal((await admin('data')).status, 200);
  assert.equal((await send('admin/data', { password: PASSWORD })).status, 403);
  for (const password of [undefined, '', 'short']) {
    const { status } = await service({ password: password ?? '' }).admin('data', { password });
    assert.equal(status, 503, 'locked until a proper password is set');
  }
});

test('the owner can hide, rename and delete', async () => {
  const { send, admin, join, rows } = service();
  const [ann, bo] = [await join('Ann'), await join('Bo')];
  for (const key of [ann, bo]) await send('times', { key, times: [time(1, 20)] });
  const { code } = await send('group/new', { key: ann, name: 'Family' });
  const { players, groups } = await admin('data');
  const id = players.find((p) => p.name === 'Ann').id;
  assert.ok(players.every((p) => !('secret' in p)));
  assert.equal(groups[0].size, 1);
  await admin('hide', { id, on: true });
  assert.deepEqual(await rows(), ['1 Bo']);
  assert.deepEqual(await rows({ key: ann, group: code }), []);
  await admin('hide', { id, on: false });
  await admin('rename', { id, name: 'Player A' });
  assert.deepEqual(await rows(), ['1 Player A', '1 Bo']);
  await admin('group/rename', { code, name: 'Team' });
  assert.equal((await send('peek', { code })).name, 'Team');
  await admin('group/delete', { code });
  assert.deepEqual((await send('me', { key: ann })).groups, []);
  await admin('delete', { id });
  assert.deepEqual(await rows(), ['1 Bo']);
  assert.equal((await admin('delete', { id })).status, 404);
});

test('strangers, floods and nonsense are turned away', async () => {
  const { send } = service();
  assert.equal((await send('board', {}, { origin: 'https://example.com' })).status, 403);
  const ok = await send('board', {});
  assert.equal(ok.headers.get('access-control-allow-origin'), GAME);
  for (const body of ['', 'hello', '3', 'null']) assert.equal((await send('board', body)).status, 400);
  assert.equal((await send('board', JSON.stringify({ x: 'x'.repeat(70000) }))).status, 413);
  assert.equal((await send('nothing', {})).status, 404);
  assert.equal((await send('toString', {})).status, 404);
  assert.equal((await send('times', { times: [time(1, 20)] })).status, 401);
  let last;
  for (let i = 0; i < 125; i++) last = await send('board', {}, { address: '3.3.3.3' });
  assert.equal(last.status, 429);
  assert.equal((await send('board', {}, { address: '4.4.4.4' })).status, 200);
});
