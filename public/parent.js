// The parent page: hand out tokens, take them back, redeem rewards.
// Built for a phone held in one hand.

import { h, api, connect, toast, sheet, timeAgo, jarsOf, nextReward, plural, TEAM } from './common.js';
import { requireParent } from './pin.js';

const app = document.getElementById('app');
let state = null;

await requireParent();
connect(
  (message) => {
    if (!message.state.configured) return location.replace('/setup');
    state = message.state;
    draw();
  },
  (online) => document.body.classList.toggle('offline', !online),
);
setInterval(() => state && draw(), 60_000); // keeps "5 min ago" honest

// ---- doing things -------------------------------------------------------

async function act(request, done) {
  try {
    const result = await request();
    state = result.state;
    draw();
    toast(done, result.undoId ? { action: 'Undo', onAction: () => undo(result.undoId) } : {});
  } catch (err) {
    if (err.status === 401) return location.reload();
    toast(err.message, { error: true });
  }
}

const post = (path, body) => () => api(path, { method: 'POST', body });
const undo = (eventId) => act(post('/api/undo', { eventId }), 'Undone.');

// ---- sheets -------------------------------------------------------------

function reasonChips(kind, onPick) {
  const reasons = state.reasons.filter((r) => r.kind === kind);
  return h(
    'div',
    { class: 'chips' },
    reasons.map((r) => h('button', { class: 'chip', onclick: () => onPick(r) }, h('span', { class: 'chip-emoji' }, r.emoji), r.label)),
  );
}

const noteInput = () =>
  h('input', { type: 'text', class: 'note-input', maxLength: 140, placeholder: 'Add a note for the fridge (optional)', enterKeyHint: 'done' });

function giveSheet(jar, sign) {
  const earning = sign > 0;
  const note = earning ? noteInput() : null;
  sheet(earning ? `${jar.token} A token for ${jar.name}` : `Take a token from ${jar.name}`, (close) => {
    const send = (reason) => {
      close();
      act(
        post('/api/tokens', { jars: [jar.id], delta: sign, reasonId: reason?.id, note: note?.value }),
        earning ? `${jar.token} +1 for ${jar.name}${reason ? `: ${reason.label}` : ''}` : `−1 for ${jar.name}${reason ? `: ${reason.label}` : ''}`,
      );
    };
    return [
      note,
      h('p', { class: 'sheet-label' }, earning ? 'What for? Tap one and the token is on its way.' : 'What happened?'),
      reasonChips(earning ? 'earn' : 'lose', send),
      h('button', { class: `btn ${earning ? 'btn-go' : 'btn-soft'} btn-wide`, onclick: () => send(null) }, earning ? 'Just +1' : 'Just −1'),
    ];
  });
}

function togetherSheet() {
  const kids = jarsOf(state).filter((jar) => !jar.isTeam);
  const picked = new Set(kids.map((kid) => kid.id));
  const note = noteInput();
  sheet('🤝 They did it together!', (close) => {
    const send = (reason) => {
      if (picked.size < 2) return toast('Pick at least two kids.', { error: true });
      close();
      const names = kids.filter((kid) => picked.has(kid.id)).map((kid) => kid.name);
      act(
        post('/api/tokens', { jars: [...picked], together: true, reasonId: reason?.id, note: note.value }),
        `🤝 +1 each for ${names.join(' & ')}, and one in the ${state.settings.teamName.toLowerCase()}`,
      );
    };
    const pickers = h('div', { class: 'chips' });
    const drawPickers = () =>
      pickers.replaceChildren(
        ...kids.map((kid) =>
          h(
            'button',
            {
              class: `chip chip-kid${picked.has(kid.id) ? ' on' : ''}`,
              style: { '--c': kid.color },
              'aria-pressed': String(picked.has(kid.id)),
              onclick: () => ((picked.has(kid.id) ? picked.delete(kid.id) : picked.add(kid.id)), drawPickers()),
            },
            h('span', { class: 'chip-emoji' }, kid.token),
            kid.name,
          ),
        ),
      );
    drawPickers();
    return [
      h('p', { class: 'sheet-label' }, 'Everyone picked gets a token, and one goes in the team jar.'),
      pickers,
      note,
      h('p', { class: 'sheet-label' }, 'What for?'),
      reasonChips('earn', send),
      h('button', { class: 'btn btn-go btn-wide', onclick: () => send(null) }, 'Just +1 each'),
    ];
  });
}

function redeemSheet(jar) {
  sheet(`🎁 Rewards for ${jar.name}`, (close) => {
    if (!jar.rewards.length) return h('p', { class: 'hint' }, 'No rewards for this jar yet. Add some in Settings.');
    return jar.rewards.map((reward) => {
      const short = reward.cost - jar.balance;
      return h(
        'button',
        {
          class: 'reward-row',
          disabled: short > 0,
          onclick: () => {
            close();
            confirmRedeem(jar, reward);
          },
        },
        h('span', { class: 'reward-emoji' }, reward.emoji),
        h('span', { class: 'grow' }, h('b', null, reward.name), h('small', null, short > 0 ? `${short} more to go` : 'Ready to redeem!')),
        h('span', { class: 'cost' }, `${reward.cost} ${jar.token}`),
      );
    });
  });
}

function confirmRedeem(jar, reward) {
  sheet(`${reward.emoji} ${reward.name}`, (close) => [
    h('p', null, `Spend ${plural(reward.cost, 'token')} from ${jar.name}'s jar? That leaves ${jar.balance - reward.cost}.`),
    h(
      'button',
      {
        class: 'btn btn-go btn-wide',
        onclick: () => {
          close();
          act(post('/api/redeem', { jar: jar.id, rewardId: reward.id }), `🎉 ${jar.name} redeemed ${reward.emoji} ${reward.name}`);
        },
      },
      'Yes, redeem it! 🎉',
    ),
    h('button', { class: 'btn btn-soft btn-wide', onclick: close }, 'Not yet'),
  ]);
}

// ---- the page -----------------------------------------------------------

function jarCard(jar) {
  const next = nextReward(jar);
  const ready = jar.rewards.filter((r) => r.cost <= jar.balance).length;
  const hint = next
    ? `${next.cost - jar.balance} more for ${next.emoji} ${next.name}`
    : jar.rewards.length
      ? 'Every reward is within reach! 🎉'
      : '';

  return h(
    'section',
    { class: `jar-card${jar.isTeam ? ' jar-card-team' : ''}`, style: { '--c': jar.color } },
    h(
      'div',
      { class: 'jar-card-top' },
      h('span', { class: 'jar-card-token' }, jar.token),
      h('div', { class: 'grow' }, h('h2', null, jar.name), hint && h('p', { class: 'jar-card-hint' }, hint)),
      h('div', { class: 'jar-card-count', 'aria-label': plural(jar.balance, 'token') }, jar.balance),
    ),

    jar.pending !== 0 &&
      h(
        'div',
        { class: 'pending' },
        h('span', null, jar.pending > 0 ? `🫙 ${jar.pending} to drop in the real jar` : `🫙 Take ${-jar.pending} out of the real jar`),
        h('button', { onclick: () => act(post('/api/jar-sync', { jar: jar.id }), `${jar.name}'s real jar is up to date.`) }, 'Done ✓'),
      ),

    h(
      'div',
      { class: 'jar-card-actions' },
      jar.isTeam
        ? h('button', { class: 'btn btn-go grow', onclick: togetherSheet }, '🤝 Together +1')
        : [
            h('button', { class: 'btn btn-soft btn-minus', 'aria-label': `Take a token from ${jar.name}`, disabled: jar.balance < 1, onclick: () => giveSheet(jar, -1) }, '−1'),
            h('button', { class: 'btn btn-go grow', onclick: () => giveSheet(jar, 1) }, '+1 token'),
          ],
      h('button', { class: `btn btn-soft${ready ? ' has-ready' : ''}`, onclick: () => redeemSheet(jar) }, ready ? `🎁 ${ready}` : '🎁'),
    ),
  );
}

function activity(item) {
  const name = (id) => (id === TEAM ? null : (state.kids.find((kid) => kid.id === id)?.name ?? 'Someone'));
  const who = item.jars.map(name).filter(Boolean).join(' & ') || state.settings.teamName;
  const together = item.jars.includes(TEAM) && item.type === 'token';

  let emoji;
  let line;
  if (item.type === 'redeem') {
    emoji = item.rewardEmoji ?? '🎁';
    line = `${who} redeemed ${item.rewardName} (−${-item.delta})`;
  } else {
    emoji = together ? '🤝' : (item.reasonEmoji ?? (item.delta > 0 ? '➕' : '➖'));
    const amount = item.delta > 0 ? `+${item.delta}` : `−${-item.delta}`;
    line = `${who} ${amount}${together ? ' each' : ''}${item.reasonLabel ? ` · ${item.reasonLabel}` : ''}`;
  }

  return h(
    'li',
    { class: item.undone ? 'undone' : '' },
    h('span', { class: 'activity-emoji' }, emoji),
    h('div', { class: 'grow' }, h('b', null, line), item.note && h('q', null, item.note), h('small', null, item.undone ? 'Undone' : timeAgo(item.ts))),
    !item.undone && h('button', { class: 'undo', onclick: () => undo(item.id) }, 'Undo'),
  );
}

function draw() {
  const jars = jarsOf(state);
  app.replaceChildren(
    h(
      'header',
      { class: 'top' },
      h('div', { class: 'grow' }, h('h1', null, `🫙 ${state.family.name}`), h('p', { class: 'offline-note' }, 'Reconnecting…')),
      h('a', { class: 'btn btn-soft', href: '/fridge', 'aria-label': 'Fridge view', title: 'Fridge view' }, '🧊'),
      h('a', { class: 'btn btn-soft', href: '/settings', 'aria-label': 'Settings', title: 'Settings' }, '⚙️'),
    ),
    ...jars.map(jarCard),
    h(
      'section',
      { class: 'card' },
      h('h2', null, 'Lately'),
      state.recent.length
        ? h('ul', { class: 'activity' }, state.recent.map(activity))
        : h('p', { class: 'hint' }, 'Nothing yet. Catch someone being good!'),
    ),
  );
}
