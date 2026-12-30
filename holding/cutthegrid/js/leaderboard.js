// The leaderboard view: boards, joining, and groups. Names come from other
// players, so they only ever go into the page as text.
import * as scores from './scores.js';

const $ = (id) => document.getElementById(id);

// game gives { saved, clockText, levels, show }. Returns open(focus).
export function leaderboard({ saved, clockText, levels, show }) {
  let invite = null; // { code, name } from a group link
  let asked = 0; // so that a slow answer never replaces a newer one

  const say = (text) => { $('scores-note').textContent = text; };

  // Runs something that may fail, with its button held down meanwhile.
  async function attempt(button, act) {
    say('');
    if (button) button.disabled = true;
    try {
      await act();
    } catch (e) {
      say(e.message);
    }
    if (button) button.disabled = false;
    drawMine();
  }

  // ---- The board

  async function drawBoard() {
    const turn = ++asked;
    const group = $('who').value;
    const level = +$('what').value;
    $('ranks').setAttribute('aria-busy', 'true');
    if ($('ranks').hidden) $('ranks-note').textContent = 'Loading…';
    let board;
    try {
      board = await scores.board(group, level);
    } catch (e) {
      board = { rows: [], me: null, total: 0, failed: e.message };
    }
    if (turn !== asked) return;
    const { rows, me, total, solvedBy, failed } = board;
    const time = (ms) => (level ? `${clockText(ms)}.${Math.floor((ms % 1000) / 100)}` : clockText(ms));
    const row = (r) => line([r.solved ? r.place : '', r.name, ...(level ? [] : [r.solved]), r.solved ? time(r.ms) : ''], 'td', r.me ? 'me' : '');
    $('ranks').tHead.replaceChildren(line(['', 'Player', ...(level ? [] : ['Solved']), level ? 'First try' : 'Total time'], 'th'));
    $('ranks').tBodies[0].replaceChildren(...rows.map(row), ...(me && !rows.some((r) => r.me) ? [line(['', '…', ...(level ? [] : ['']), ''], 'td'), row(me)] : []));
    $('ranks').hidden = !rows.length;
    $('ranks').removeAttribute('aria-busy');
    $('ranks-note').textContent =
      failed ?? [
        rows.length ? '' : level ? 'No times for this level yet.' : 'No times yet.',
        total > rows.length ? `${total} players in all.` : '',
        solvedBy ? `${solvedBy.toLocaleString()} ${solvedBy === 1 ? 'person has' : 'people have'} solved this level.` : '',
      ].filter(Boolean).join(' ');
  }

  function line(cells, tag, cls = '') {
    const tr = document.createElement('tr');
    tr.className = cls;
    for (const cell of cells) tr.append(Object.assign(document.createElement(tag), { textContent: cell }));
    return tr;
  }

  // ---- You and your groups

  function drawMine() {
    const me = scores.me();
    $('join').hidden = !!me;
    $('mine').hidden = !me;
    $('join-title').textContent = invite ? `Pick a nickname to join ${invite.name}` : 'Put your times on the leaderboard';
    $('invite').hidden = !(invite && me);
    if (invite) $('invite-name').textContent = invite.name;

    const who = $('who').value;
    $('who').replaceChildren(new Option('Everyone', ''), ...(me?.groups ?? []).map((g) => new Option(g.name, g.code)));
    $('who').value = me?.groups.some((g) => g.code === who) ? who : '';
    if (!me) return;

    $('my-name').textContent = me.name;
    $('open').checked = me.public;
    $('groups').replaceChildren(...me.groups.map((g) => {
      const li = document.createElement('li');
      const text = document.createElement('span');
      text.append(Object.assign(document.createElement('b'), { textContent: g.name }), ` ${g.size} ${g.size === 1 ? 'player' : 'players'}, code ${g.code}`);
      const copy = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Copy link' });
      copy.addEventListener('click', () => copyLink(g.code));
      const leave = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Leave' });
      leave.addEventListener('click', () => {
        if (confirm(`Leave ${g.name}?`)) attempt(leave, () => scores.leaveGroup(g.code)).then(drawBoard);
      });
      li.append(text, copy, leave);
      return li;
    }));
  }

  async function copyLink(code) {
    const link = `${location.origin}${location.pathname}#join=${code}`;
    try {
      await navigator.clipboard.writeText(link);
      say('Link copied. Send it to anyone you want in the group.');
    } catch {
      say(`Send this link: ${link}`);
    }
  }

  function look(group) {
    drawMine();
    $('who').value = group;
    drawBoard();
  }

  $('what').append(new Option('Whole game', ''), ...levels.map((l) => new Option(`Level ${l.id}`, l.id)));
  $('who').addEventListener('change', drawBoard);
  $('what').addEventListener('change', drawBoard);

  const onSubmit = (id, act) => $(id).addEventListener('submit', (e) => {
    e.preventDefault();
    attempt(e.submitter, act);
  });

  onSubmit('join', async () => {
    await scores.join($('join-name').value, $('join-open').checked);
    await scores.post(saved);
    const { code } = invite ?? {};
    invite = null;
    if (code) await scores.joinGroup(code);
    look(code ?? '');
  });
  onSubmit('rename', async () => {
    await scores.edit({ name: $('new-name').value });
    $('new-name').value = '';
    $('rename').hidden = true;
    drawBoard();
  });
  onSubmit('new-group', async () => {
    const code = await scores.newGroup($('group-name').value);
    $('group-name').value = '';
    look(code);
    say('Group made. Copy its link and send it to your friends.');
  });
  onSubmit('join-group', async () => {
    const code = await scores.joinGroup($('group-code').value);
    $('group-code').value = '';
    look(code);
  });
  $('change-name').addEventListener('click', () => {
    $('rename').hidden = !$('rename').hidden;
    if (!$('rename').hidden) $('new-name').focus();
  });
  $('open').addEventListener('change', (e) => attempt(e.target, () => scores.edit({ public: e.target.checked })).then(drawBoard));
  $('accept').addEventListener('click', (e) => attempt(e.target, async () => {
    const { code } = invite;
    await scores.joinGroup(code);
    invite = null;
    look(code);
  }));
  $('remove').addEventListener('click', (e) => {
    if (!confirm('Remove your nickname, times and groups from the leaderboard? Your progress in this browser stays.')) return;
    attempt(e.target, scores.remove).then(drawBoard);
  });

  async function open(focus) {
    show('scores');
    say('');
    drawMine();
    if (focus && !scores.me()) $('join-name').focus();
    if ($('ranks').hidden) $('ranks-note').textContent = 'Loading…';
    await scores.post(saved);
    drawBoard();
    if (!scores.me()) return;
    try {
      await scores.refresh();
    } catch (e) {
      if (!scores.me()) say(e.message);
    }
    const group = $('who').value;
    drawMine();
    if ($('who').value !== group) drawBoard(); // no longer in that group
  }

  // A group link: /cutthegrid/#join=K7M2QX
  async function followLink() {
    const code = /^#join=([\w-]{1,12})$/.exec(location.hash)?.[1];
    if (!code) return;
    history.replaceState(null, '', location.pathname + location.search);
    open();
    try {
      invite = await scores.peek(code);
      if (scores.me()?.groups.some((g) => g.code === invite.code)) {
        look(invite.code);
        invite = null;
      } else $('join-open').checked = false;
    } catch (e) {
      say(e.message);
    }
    drawMine();
  }
  addEventListener('hashchange', followLink);
  followLink();

  return open;
}
