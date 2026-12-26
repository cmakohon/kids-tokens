// The fridge display. Kids can look, poke the jars and pick a goal.
// Handing out tokens happens on the parent page.

import { h, api, connect, jarsOf, nextReward, plural, timeAgo, toast, TEAM } from './common.js';
import { createJar } from './jar.js';
import { sound, plink, poof, fanfare, boing, confetti } from './fx.js';

const $ = (id) => document.getElementById(id);
const main = $('jars');

let state = null;
let shape = ''; // changes when kids, themes or colours change, so we know to rebuild
let boot = null;
const views = new Map(); // jar id -> the bits of the page that show it

// ---- quiet hours and sound ---------------------------------------------

const minutes = (clock) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));

function isQuiet(now = new Date()) {
  const quiet = state?.settings.quiet;
  if (!quiet?.enabled) return false;
  const at = now.getHours() * 60 + now.getMinutes();
  const from = minutes(quiet.start);
  const until = minutes(quiet.end);
  return from <= until ? at >= from && at < until : at >= from || at < until;
}

const loud = () => Boolean(state?.settings.sounds) && !isQuiet() && sound.ready;
const play = (fn, delay = 0) => setTimeout(() => loud() && fn(), delay);

function tick() {
  $('clock').textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  document.body.classList.toggle('quiet', isQuiet());
  $('sound-hint').hidden = !state?.settings.sounds || sound.ready || isQuiet();
}
setInterval(tick, 15_000);

window.addEventListener('pointerdown', () => {
  sound.unlock();
  setTimeout(tick, 200);
});

// Keep the iPad awake while this page is showing (needs https, which
// `tailscale serve` provides; otherwise set Auto-Lock to Never).
async function stayAwake() {
  try {
    await navigator.wakeLock?.request('screen');
  } catch {
    /* not allowed here; the iPad's own Auto-Lock setting takes over */
  }
}
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && stayAwake());
stayAwake();

// ---- little pop-ups -----------------------------------------------------

function bubble(jarId, text, note) {
  const view = views.get(jarId);
  if (!view) return;
  const el = h('div', { class: 'f-bubble' }, h('b', null, text), note && h('q', null, note));
  view.bubbles.append(el);
  setTimeout(() => el.remove(), 6000);
}

let bannerTimer;
function banner(emoji, title, subtitle) {
  document.querySelector('.f-banner')?.remove();
  clearTimeout(bannerTimer);
  const el = h(
    'div',
    { class: 'f-banner', onclick: () => el.remove() },
    h('div', { class: 'f-banner-card' }, h('div', { class: 'f-banner-emoji' }, emoji), h('h2', null, title), subtitle && h('p', null, subtitle)),
  );
  document.body.append(el);
  bannerTimer = setTimeout(() => el.remove(), 7000);
  if (!isQuiet()) confetti();
  play(fanfare);
}

function rewardCard(jar, reward) {
  const close = () => {
    clearTimeout(timer);
    overlay.remove();
  };
  const short = reward.cost - jar.balance;
  const isGoal = reward.id === jar.goalRewardId;
  const setGoal = async (rewardId) => {
    close();
    try {
      await api(`/api/kids/${jar.id}/goal`, { method: 'POST', body: { rewardId } });
    } catch (err) {
      toast(err.message, { error: true });
    }
  };

  const overlay = h(
    'div',
    { class: 'f-modal', onclick: (event) => event.target === overlay && close() },
    h(
      'div',
      { class: 'f-modal-card', style: { '--c': jar.color } },
      h('div', { class: 'f-modal-emoji' }, reward.emoji),
      h('h2', null, reward.name),
      h('p', { class: 'f-modal-cost' }, `${reward.cost} ${jar.token}`),
      h(
        'p',
        null,
        short > 0
          ? `${jar.name} has ${jar.balance}. Just ${short} more to go!`
          : `${jar.name} has enough! Ask a grown-up to redeem it. 🎉`,
      ),
      !jar.isTeam &&
        (isGoal
          ? h('button', { class: 'btn btn-soft', onclick: () => setGoal(null) }, 'Stop saving for this')
          : h('button', { class: 'btn btn-go', onclick: () => setGoal(reward.id) }, "⭐ I'm saving for this!")),
      h('button', { class: 'btn btn-soft', onclick: close }, 'Close'),
    ),
  );
  const timer = setTimeout(close, 30_000); // don't leave it open on the fridge all day
  document.body.append(overlay);
}

// ---- drawing the jars ---------------------------------------------------

function build() {
  views.clear();
  const jars = jarsOf(state);
  main.style.setProperty('--cols', jars.length);
  main.replaceChildren(
    ...jars.map((jar) => {
      const glass = createJar({ token: jar.token, color: jar.color });
      const poke = () => {
        glass.jiggle();
        play(boing);
      };
      glass.el.setAttribute('aria-label', `${jar.name}'s jar`);
      glass.el.addEventListener('click', poke);
      glass.el.addEventListener('keydown', (event) => event.key === 'Enter' && poke());

      const view = {
        glass,
        balance: null,
        bubbles: h('div', { class: 'f-bubbles' }),
        count: h('span', { class: 'f-count' }),
        headline: h('p', { class: 'f-headline' }),
        pending: h('p', { class: 'f-pending' }),
        ladder: h('ul', { class: 'f-ladder' }),
      };
      views.set(jar.id, view);
      return h(
        'section',
        { class: `f-col${jar.isTeam ? ' f-team' : ''}`, style: { '--c': jar.color } },
        h('div', { class: 'f-stage' }, view.bubbles, glass.el),
        h('div', { class: 'f-shelf' }),
        h('div', { class: 'f-plate' }, h('h2', null, jar.name), view.count),
        view.headline,
        view.pending,
        view.ladder,
      );
    }),
  );
}

function ladderItem(jar, reward) {
  const short = reward.cost - jar.balance;
  const isGoal = reward.id === jar.goalRewardId;
  const filled = Math.min(100, Math.round((jar.balance / reward.cost) * 100));
  return h(
    'li',
    null,
    h(
      'button',
      { class: `rw${short <= 0 ? ' ready' : ''}${isGoal ? ' goal' : ''}`, onclick: () => rewardCard(jar, reward) },
      h('span', { class: 'rw-emoji' }, reward.emoji),
      h(
        'span',
        { class: 'rw-main' },
        h('b', null, isGoal ? `⭐ ${reward.name}` : reward.name),
        h('span', { class: 'rw-bar' }, h('i', { style: { width: `${filled}%` } })),
      ),
      h('span', { class: 'rw-status' }, short <= 0 ? 'Ready!' : `${short} to go`, h('small', null, `${reward.cost} ${jar.token}`)),
    ),
  );
}

function headline(jar) {
  const next = nextReward(jar);
  if (next) return `${next.cost - jar.balance} more for ${next.emoji} ${next.name}!`;
  return jar.rewards.length ? 'Every reward is ready! 🎉' : '';
}

function pendingLine(jar) {
  if (jar.pending > 0) return `🫙 ${plural(jar.pending, 'token')} waiting to go in the real jar!`;
  if (jar.pending < 0) return `🫙 ${plural(-jar.pending, 'token')} to come out of the real jar`;
  return '';
}

// Bring the page in line with `state`, and return what each jar held before.
function update({ first }) {
  const before = {};
  for (const jar of jarsOf(state)) {
    const view = views.get(jar.id);
    before[jar.id] = view.balance ?? jar.balance;
    const change = view.balance === null ? 0 : jar.balance - view.balance;
    view.balance = jar.balance;

    view.glass.set(jar.balance, { stagger: first ? 30 : 140 });
    for (let i = 0; i < Math.min(change, 12); i++) play(plink, 420 + i * 140);
    if (change < 0) play(poof);

    view.count.textContent = jar.balance;
    view.headline.textContent = headline(jar);
    view.pending.textContent = pendingLine(jar);
    // Cheapest first, except the reward they're saving for, which goes on top.
    const isGoal = (reward) => reward.id === jar.goalRewardId;
    const ordered = [...jar.rewards].sort((a, b) => isGoal(b) - isGoal(a));
    view.ladder.replaceChildren(...ordered.map((reward) => ladderItem(jar, reward)));
  }
  return before;
}

// Captions and celebrations for whatever just happened.
function celebrate(fx, before) {
  const jars = new Map(jarsOf(state).map((jar) => [jar.id, jar]));

  if (fx.kind === 'token') {
    for (const event of fx.events) {
      const amount = event.delta > 0 ? `+${event.delta}` : `−${-event.delta}`;
      const why = event.reasonLabel ? ` ${event.reasonEmoji ?? ''} ${event.reasonLabel}` : '';
      bubble(event.jar, `${amount}${why}`, event.note);
    }
    // Did anyone just come within reach of a reward? Announce the biggest one.
    let best = null;
    for (const event of fx.events) {
      const jar = jars.get(event.jar);
      if (!jar || event.delta <= 0) continue;
      for (const reward of jar.rewards) {
        if (before[jar.id] < reward.cost && reward.cost <= jar.balance && (!best || reward.cost >= best.reward.cost)) {
          best = { jar, reward };
        }
      }
    }
    if (best) {
      setTimeout(() => banner(best.reward.emoji, `${best.jar.name} can get ${best.reward.name}!`, 'Ask a grown-up to redeem it.'), 1100);
    }
  }

  if (fx.kind === 'redeem') {
    const event = fx.events[0];
    const jar = jars.get(event.jar);
    if (jar) banner(event.rewardEmoji ?? '🎁', `${jar.name} redeemed ${event.rewardName}!`, 'Enjoy it! 🎉');
  }

  if (fx.kind === 'goal') {
    const jar = jars.get(fx.jar);
    const goal = jar?.rewards.find((reward) => reward.id === jar.goalRewardId);
    if (goal) bubble(jar.id, `⭐ Saving for ${goal.emoji} ${goal.name}!`);
  }
}

// ---- the note ticker along the bottom ----------------------------------

const TIPS = ['👆 Tap a jar to make it jiggle!', '⭐ Tap a reward to save up for it!'];
let tickerAt = 0;

function drawTicker() {
  if (!state) return;
  const name = (id) => state.kids.find((kid) => kid.id === id)?.name;
  const notes = state.notes.map((note) => {
    const who = note.jars.filter((id) => id !== TEAM).map(name).filter(Boolean).join(' & ');
    return h('span', null, `${note.reasonEmoji ?? '💬'} `, h('b', null, who), ` “${note.note}” `, h('small', null, timeAgo(note.ts)));
  });
  const items = [...notes, ...TIPS.map((tip) => h('span', null, tip))];
  const item = items[tickerAt % items.length];
  item.className = 'f-ticker-item';
  $('ticker').replaceChildren(item);
}
setInterval(() => {
  tickerAt += 1;
  drawTicker();
}, 8000);

// ---- staying in touch with the server ----------------------------------

let offlineTimer;
connect(
  (message) => {
    // The server restarted (maybe with new code): start fresh.
    if (boot && message.boot !== boot) return location.reload();
    boot = message.boot;
    if (!message.state.configured) return location.replace('/setup');

    state = message.state;
    const newShape = JSON.stringify([state.kids.map((kid) => [kid.id, kid.name, kid.theme, kid.color]), state.teamEnabled, state.settings.teamName]);
    const first = newShape !== shape;
    if (first) {
      shape = newShape;
      build();
    }
    $('title').textContent = `🫙 ${state.family.name}`;
    const before = update({ first });
    if (message.fx && !first) celebrate(message.fx, before);
    tick();
    drawTicker();
  },
  (online) => {
    clearTimeout(offlineTimer);
    if (online) $('offline').hidden = true;
    else offlineTimer = setTimeout(() => ($('offline').hidden = false), 6000);
  },
);
