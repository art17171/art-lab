// Everything that talks to the score service (cut-the-grid/server/). The game
// never waits for it: if it's slow or down, times stay here and go next time.

const API = 'https://scores.demo-slayer.com';
const KEY = 'cut-the-grid:player';

// me is { key, name, public, groups } once joined. sent lists the levels whose
// times have arrived, began the levels counted as started, and day is the last
// day counted.
const blank = { me: null, sent: [], began: [], day: '' };
let kept = blank; // for browsers without storage

function read() {
  try {
    const found = JSON.parse(localStorage.getItem(KEY));
    if (!found) return kept;
    const { me, sent, began, day } = found;
    return {
      me: typeof me?.key === 'string' && typeof me.name === 'string' && Array.isArray(me.groups) ? me : null,
      sent: Array.isArray(sent) ? sent : [],
      began: Array.isArray(began) ? began : [],
      day: typeof day === 'string' ? day : '',
    };
  } catch {
    return kept;
  }
}

function write(change) {
  kept = { ...read(), ...change };
  try {
    localStorage.setItem(KEY, JSON.stringify(kept));
  } catch { /* play on */ }
}

export const me = () => read().me;

async function ask(call, body = {}) {
  let answer;
  try {
    const reply = await fetch(`${API}/${call}`, {
      method: 'POST',
      body: JSON.stringify({ key: me()?.key, ...body }),
      signal: AbortSignal.timeout(8000),
    });
    answer = await reply.json();
  } catch {
    throw new Error('The leaderboard can’t be reached right now. Your times are safe here, and will be sent later.');
  }
  if (answer.gone) write({ me: null, sent: [] });
  if (answer.error) throw new Error(answer.error);
  return answer;
}

// ---- Counting players. Sends no name or ID, only what to add one to.

const count = (events) => ask('count', { key: undefined, events }).catch(() => ({}));

export function cut(level, solvedBefore) {
  const { began, day } = read();
  const today = new Date().toISOString().slice(0, 10);
  const events = [];
  if (!day) events.push({ what: 'new' });
  if (day !== today) events.push({ what: 'today' });
  if (!solvedBefore && !began.includes(level)) events.push({ what: 'start', level });
  if (!events.length) return;
  write({ day: today, began: solvedBefore ? began : [...new Set([...began, level])] });
  count(events);
}

export const solved = async (level) => (await count([{ what: 'solve', level }])).solvedBy ?? null;

// ---- Times. Sends every first-try time that hasn't arrived yet, and says
// where you now stand on the level asked about.

export async function post({ first, done }, level) {
  const { me, sent } = read();
  const ids = Object.keys(first).map(Number).filter((id) => done[id] && !sent.includes(id));
  if (!me || !ids.length) return null;
  const times = ids.map((id) => ({ level: id, ms: first[id], pieces: done[id].map(({ r, c, h, w }) => [r, c, h, w]) }));
  try {
    const { place } = await ask('times', { times, level });
    write({ sent: [...new Set([...read().sent, ...ids])] });
    return place;
  } catch {
    return null;
  }
}

// ---- Boards, players and groups. These throw an Error worth showing.

export const board = (group, level) => ask('board', { group: group || undefined, level: level || undefined });
export const peek = (code) => ask('peek', { code });

const keepMe = ({ name, public: open, groups }) => write({ me: { ...me(), name, public: open, groups } });

export async function join(nickname, open) {
  const { key, name, public: shown, groups } = await ask('join', { name: nickname, public: open });
  write({ me: { key, name, public: shown, groups }, sent: [] });
}
export const refresh = async () => keepMe(await ask('me'));
export const edit = async (change) => keepMe(await ask('edit', change));
export const remove = async () => {
  await ask('remove');
  write({ me: null, sent: [] });
};

async function group(call, body) {
  const answer = await ask(`group/${call}`, body);
  keepMe(answer);
  return answer.code;
}
export const newGroup = (name) => group('new', { name });
export const joinGroup = (code) => group('join', { code });
export const leaveGroup = (code) => group('leave', { code });
