// Requests in, answers out. Every call is a POST with a JSON body. The body is
// sent as plain text and carries the player's key, so browsers skip the extra
// permission request they would otherwise make before each call.
import { Refusal, refuse } from './store.js';

const LIMIT = 64 * 1024;

const calls = {
  count: (store, { events }) => store.count(events),
  join: async (store, { name, public: open }) => {
    const key = hex(crypto.getRandomValues(new Uint8Array(32)));
    return { key, ...store.join(await hash(key), name, open) };
  },
  peek: (store, { code }) => store.peek(code),
  board: (store, { group, level }, who) => store.board({ who, group, level }),
};

const mine = {
  me: (store, _, who) => store.me(who),
  times: (store, { times, level }, who) => store.addTimes(who, times, level),
  edit: (store, { name, public: open }, who) => store.edit(who, { name, open }),
  remove: (store, _, who) => store.remove(who.id),
  'group/new': (store, { name }, who) => store.newGroup(who, name),
  'group/join': (store, { code }, who) => store.joinGroup(who, code),
  'group/leave': (store, { code }, who) => store.leaveGroup(who, code),
};

const admin = {
  'admin/data': (store) => store.overview(),
  'admin/show-counts': (store, { on }) => store.showCounts(on),
  'admin/hide': (store, { id, on }) => store.hide(id, on),
  'admin/rename': (store, { id, name }) => store.edit(store.byId(id), { name }),
  'admin/delete': (store, { id }) => store.remove(store.byId(id).id),
  'admin/group/rename': (store, { code, name }) => store.renameGroup(code, name),
  'admin/group/delete': (store, { code }) => store.deleteGroup(code),
};

export async function handle(request, { store, origins, password, allow }) {
  const url = new URL(request.url);
  const name = url.pathname.slice(1);
  const from = request.headers.get('origin');
  const forOwner = Object.hasOwn(admin, name);
  const welcome = forOwner ? from === url.origin : origins.includes(from);
  const answer = (body, status = 200) =>
    Response.json(body, {
      status,
      headers: { 'cache-control': 'no-store', vary: 'origin', ...(welcome && { 'access-control-allow-origin': from }) },
    });
  try {
    if (!welcome) refuse('This page can’t use the scores.', 403);
    const address = request.headers.get('cf-connecting-ip') ?? '';
    if (!allow(address, 120, 60)) refuse('Too many tries. Wait a minute.', 429);
    const body = await read(request);

    if (forOwner) {
      if (!(password?.length >= 12)) refuse('Set ADMIN_KEY in Cloudflare first, at least 12 characters long.', 503);
      if (!allow(`wrong ${address}`, 10, 600, 0)) refuse('Too many wrong passwords. Wait ten minutes.', 429);
      if ((await hash(body.password)) !== (await hash(password))) {
        allow(`wrong ${address}`, 10, 600);
        refuse('Wrong password.', 401);
      }
      return answer(admin[name](store, body) ?? {});
    }

    const who = typeof body.key === 'string' ? store.player(await hash(body.key)) : null;
    if (Object.hasOwn(calls, name)) return answer((await calls[name](store, body, who)) ?? {});
    if (!Object.hasOwn(mine, name)) refuse('Not found', 404);
    // gone tells the game to forget a player who has been deleted
    if (!who) return answer({ error: 'That nickname is no longer on the leaderboard.', gone: true }, 401);
    return answer(mine[name](store, body, who) ?? {});
  } catch (e) {
    if (e instanceof Refusal) return answer({ error: e.message }, e.status);
    console.error(e);
    return answer({ error: 'Something went wrong. Try again.' }, 500);
  }
}

async function read(request) {
  if (Number(request.headers.get('content-length')) > LIMIT) refuse('Too much at once.', 413);
  const text = await request.text();
  if (text.length > LIMIT) refuse('Too much at once.', 413);
  try {
    const body = JSON.parse(text);
    if (body && typeof body === 'object') return body;
  } catch { /* refused below */ }
  refuse('Not understood.');
}

const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
const hash = async (text) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)))));

// Counts uses per key in a window of so many seconds. Kept in memory only, so
// addresses are never stored. With cost 0 it only looks.
export function limiter(now = Date.now) {
  const seen = new Map();
  return (key, most, seconds, cost = 1) => {
    if (seen.size > 5000) for (const [k, v] of seen) if (v.ends <= now()) seen.delete(k);
    let entry = seen.get(key);
    if (!entry || entry.ends <= now()) entry = { used: 0, ends: now() + seconds * 1000 };
    if (entry.used >= most) return false;
    entry.used += cost;
    if (cost) seen.set(key, entry);
    return true;
  };
}
