// Bits every page uses: building DOM, talking to the server, toasts.

import { THEMES, TEAM_JAR } from './themes.js';

export const TEAM = 'team';

// h('button', { class: 'big', onclick: fn }, 'Label')
// Children that are strings become text, so nothing typed by a person is ever
// treated as HTML.
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'style') for (const [name, v] of Object.entries(value)) el.style.setProperty(name, v);
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key in el) el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child != null && child !== false) el.append(child);
  }
  return el;
}

export async function api(path, { method = 'GET', body } = {}) {
  const sending = method !== 'GET';
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: sending ? { 'Content-Type': 'application/json' } : {},
      body: sending ? JSON.stringify(body ?? {}) : undefined,
    });
  } catch {
    throw Object.assign(new Error("Can't reach the token jar. Is it running?"), { status: 0 });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw Object.assign(new Error(data.error ?? `Something went wrong (${res.status}).`), { status: res.status });
  }
  return data;
}

// Live updates from the server. Reconnects on its own, and again whenever a
// sleeping phone or iPad wakes up.
export function connect(onMessage, onStatus = () => {}) {
  let source;
  const open = () => {
    source?.close();
    source = new EventSource('/api/stream');
    source.onopen = () => onStatus(true);
    source.onerror = () => onStatus(false);
    source.onmessage = (event) => onMessage(JSON.parse(event.data));
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && source.readyState !== EventSource.OPEN) open();
  });
  open();
}

export const themeOf = (kid) => THEMES.find((t) => t.id === kid.theme) ?? THEMES[0];

// Every jar on screen, kids first and then the team jar, in one shape.
export function jarsOf(state) {
  const byCost = (a, b) => a.cost - b.cost;
  const jars = state.kids.map((kid) => ({
    id: kid.id,
    name: kid.name,
    token: themeOf(kid).token,
    color: kid.color,
    isTeam: false,
    goalRewardId: kid.goalRewardId,
    balance: state.jars[kid.id]?.balance ?? 0,
    pending: state.jars[kid.id]?.pending ?? 0,
    rewards: state.rewards.filter((r) => r.jar === 'kid').sort(byCost),
  }));
  if (state.teamEnabled) {
    jars.push({
      id: TEAM,
      name: state.settings.teamName,
      token: TEAM_JAR.token,
      color: TEAM_JAR.color,
      isTeam: true,
      goalRewardId: null,
      balance: state.jars[TEAM]?.balance ?? 0,
      pending: 0,
      rewards: state.rewards.filter((r) => r.jar === TEAM).sort(byCost),
    });
  }
  return jars;
}

// What a jar is working towards: its chosen goal if it isn't reached yet,
// otherwise the cheapest reward still out of reach.
export function nextReward(jar) {
  const goal = jar.rewards.find((r) => r.id === jar.goalRewardId);
  if (goal && goal.cost > jar.balance) return goal;
  return jar.rewards.find((r) => r.cost > jar.balance) ?? null;
}

export const plural = (n, word) => `${n} ${word}${Math.abs(n) === 1 ? '' : 's'}`;

export function timeAgo(ts, now = Date.now()) {
  const minutes = Math.floor((now - ts) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

let toastTimer;
export function toast(text, { action, onAction, error = false, ms = 6000 } = {}) {
  document.querySelector('.toast')?.remove();
  clearTimeout(toastTimer);
  const el = h(
    'div',
    { class: `toast${error ? ' toast-error' : ''}`, role: 'status' },
    h('span', null, text),
    action && h('button', { onclick: () => (el.remove(), onAction()) }, action),
  );
  document.body.append(el);
  toastTimer = setTimeout(() => el.remove(), ms);
}

// A panel that slides up from the bottom. Returns a function that closes it.
export function sheet(title, build) {
  const close = () => overlay.remove();
  const body = h('div', { class: 'sheet-body' });
  const overlay = h(
    'div',
    { class: 'sheet-overlay', onclick: (event) => event.target === overlay && close() },
    h(
      'div',
      { class: 'sheet', role: 'dialog', 'aria-label': title },
      h('div', { class: 'sheet-head' }, h('h2', null, title), h('button', { class: 'sheet-x', 'aria-label': 'Close', onclick: close }, '✕')),
      body,
    ),
  );
  body.append(...[build(close)].flat().filter(Boolean));
  document.body.append(overlay);
  return close;
}
