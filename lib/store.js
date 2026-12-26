// Everything the app knows lives in two files inside the data folder:
//
//   config.json   the family: kids, rewards, reasons, settings, PIN hash
//   events.jsonl  an append-only ledger, one JSON object per line
//
// Balances are never stored. They are worked out from the ledger, which is
// what makes history, undo and backups simple.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { THEMES, COLORS } from '../public/themes.js';
import { hashPin, validPin } from './auth.js';

export const TEAM = 'team';
const MAX = { kids: 8, rewards: 30, reasons: 20, tokensAtOnce: 5 };

export class StoreError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const newId = (prefix) => `${prefix}_${crypto.randomBytes(4).toString('hex')}`;

// Trim, collapse whitespace and cap the length without cutting an emoji in half.
const text = (value, max) =>
  Array.from(String(value ?? '').replace(/\s+/g, ' ').trim()).slice(0, max).join('');

const whole = (value, min, max, fallback) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

const clock = (value, fallback) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : fallback);

const list = (value, max) => (Array.isArray(value) ? value.slice(0, max) : []);

// Turn whatever the wizard or settings page sent into a clean config.
// Returns the config plus the starting token counts for brand-new kids.
function normalize(input, prev) {
  const used = new Set();
  const idFor = (prevList, id, prefix) => {
    const keep = typeof id === 'string' && prevList?.some((x) => x.id === id) && !used.has(id);
    const out = keep ? id : newId(prefix);
    used.add(out);
    return out;
  };

  const rewards = list(input?.rewards, MAX.rewards)
    .map((r) => ({
      id: idFor(prev?.rewards, r?.id, 'r'),
      emoji: text(r?.emoji, 8) || '🎁',
      name: text(r?.name, 40),
      cost: whole(r?.cost, 1, 999, 5),
      jar: r?.jar === TEAM ? TEAM : 'kid',
    }))
    .filter((r) => r.name);

  const reasons = list(input?.reasons, MAX.reasons)
    .map((r) => ({
      id: idFor(prev?.reasons, r?.id, 'why'),
      emoji: text(r?.emoji, 8) || '⭐',
      label: text(r?.label, 40),
      kind: r?.kind === 'lose' ? 'lose' : 'earn',
    }))
    .filter((r) => r.label);

  const starts = new Map();
  const kids = list(input?.kids, MAX.kids)
    .map((k, i) => {
      const id = idFor(prev?.kids, k?.id, 'k');
      const old = prev?.kids.find((x) => x.id === id);
      const goal = old?.goalRewardId;
      if (!old) starts.set(id, whole(k?.startTokens, 0, 999, 0));
      return {
        id,
        name: text(k?.name, 20),
        theme: THEMES.some((t) => t.id === k?.theme) ? k.theme : THEMES[i % THEMES.length].id,
        color: /^#[0-9a-f]{6}$/i.test(k?.color) ? k.color : COLORS[i % COLORS.length],
        goalRewardId: rewards.some((r) => r.id === goal && r.jar === 'kid') ? goal : null,
      };
    })
    .filter((k) => k.name);

  if (!kids.length) throw new StoreError('Add at least one kid (with a name) to get started.');

  const s = input?.settings ?? {};
  return {
    starts,
    config: {
      version: 1,
      family: { name: text(input?.family?.name, 40) || 'Our family' },
      kids,
      rewards,
      reasons,
      settings: {
        realJars: s.realJars !== false,
        teamJar: s.teamJar !== false,
        teamName: text(s.teamName, 20) || 'Team jar',
        sounds: s.sounds !== false,
        quiet: {
          enabled: Boolean(s.quiet?.enabled),
          start: clock(s.quiet?.start, '20:00'),
          end: clock(s.quiet?.end, '06:30'),
        },
      },
    },
  };
}

export class Store {
  #cache = null;

  constructor(dir) {
    this.dir = dir;
    this.configPath = path.join(dir, 'config.json');
    this.eventsPath = path.join(dir, 'events.jsonl');
    this.config = null;
    this.events = [];
  }

  load() {
    fs.mkdirSync(this.dir, { recursive: true });
    if (fs.existsSync(this.configPath)) {
      this.config = JSON.parse(fs.readFileSync(this.configPath, 'utf8'));
    }
    if (fs.existsSync(this.eventsPath)) {
      for (const line of fs.readFileSync(this.eventsPath, 'utf8').split('\n')) {
        if (!line.trim()) continue;
        try {
          this.events.push(JSON.parse(line));
        } catch {
          console.warn('Skipping a line in events.jsonl that is not valid JSON.');
        }
      }
    }
    this.#cache = null;
    return this;
  }

  get configured() {
    return this.config !== null;
  }

  get teamEnabled() {
    return this.configured && this.config.settings.teamJar && this.config.kids.length >= 2;
  }

  // ---- writing to disk -------------------------------------------------

  #saveConfig() {
    const tmp = `${this.configPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.config, null, 2));
    fs.renameSync(tmp, this.configPath);
  }

  #append(partials) {
    const now = Date.now();
    const events = partials.map((p) => ({ id: newId('e'), ts: now, ...p }));
    fs.appendFileSync(this.eventsPath, events.map((e) => `${JSON.stringify(e)}\n`).join(''));
    this.events.push(...events);
    this.#cache = null;
    return events;
  }

  // ---- numbers worked out from the ledger ------------------------------

  #derive() {
    if (this.#cache) return this.#cache;
    const undone = new Set();
    for (const e of this.events) if (e.type === 'undo') undone.add(e.target);

    const jars = {};
    const jar = (id) => (jars[id] ??= { balance: 0, inRealJar: 0 });
    for (const e of this.events) {
      if (undone.has(e.id)) continue;
      if (e.type === 'token' || e.type === 'redeem') jar(e.jar).balance += e.delta;
      else if (e.type === 'sync') jar(e.jar).inRealJar = e.count;
    }
    return (this.#cache = { undone, jars });
  }

  balance(jarId) {
    return this.#derive().jars[jarId]?.balance ?? 0;
  }

  // Tokens the app has counted that the real jar hasn't caught up with yet.
  // Positive means "drop this many in", negative means "take this many out".
  pending(jarId) {
    const jar = this.#derive().jars[jarId];
    return jar ? jar.balance - jar.inRealJar : 0;
  }

  #timeline(limit, keep) {
    const { undone } = this.#derive();
    const out = [];
    for (let i = this.events.length - 1; i >= 0 && out.length < limit; i--) {
      const e = this.events[i];
      if ((e.type !== 'token' && e.type !== 'redeem') || e.start) continue;
      const isUndone = undone.has(e.id);
      if (!keep(e, isUndone)) continue;
      const last = out[out.length - 1];
      if (e.group && last?.group === e.group) {
        // One "together" tap writes several lines; show them as one entry.
        last.jars.unshift(e.jar);
        last.note ??= e.note;
        if (e.jar !== TEAM) last.delta = e.delta;
        continue;
      }
      out.push({
        id: e.id,
        group: e.group,
        ts: e.ts,
        type: e.type,
        jars: [e.jar],
        delta: e.delta,
        reasonLabel: e.reasonLabel,
        reasonEmoji: e.reasonEmoji,
        note: e.note,
        rewardName: e.rewardName,
        rewardEmoji: e.rewardEmoji,
        undone: isUndone,
      });
    }
    return out;
  }

  // What the pages are allowed to see. No PIN hash, no signing secret.
  publicConfig() {
    const { family, kids, rewards, reasons, settings } = this.config;
    return { family, kids, rewards, reasons, settings, hasPin: Boolean(this.config.pin) };
  }

  publicState() {
    if (!this.configured) return { configured: false };
    const { realJars } = this.config.settings;
    const jars = {};
    for (const kid of this.config.kids) {
      jars[kid.id] = { balance: this.balance(kid.id), pending: realJars ? this.pending(kid.id) : 0 };
    }
    if (this.teamEnabled) jars[TEAM] = { balance: this.balance(TEAM), pending: 0 };
    return {
      configured: true,
      ...this.publicConfig(),
      teamEnabled: this.teamEnabled,
      jars,
      recent: this.#timeline(20, () => true),
      notes: this.#timeline(6, (e, undone) => !undone && e.note && e.delta > 0),
    };
  }

  exportData() {
    return { exportedAt: new Date().toISOString(), config: this.publicConfig(), events: this.events };
  }

  // ---- setting up and changing the family ------------------------------

  #applyPin(pin) {
    if (pin === undefined) return;
    if (pin === null || pin === '') {
      this.config.pin = null;
      return;
    }
    if (!validPin(pin)) throw new StoreError('A PIN needs to be 4 to 8 digits.');
    this.config.pin = hashPin(pin);
  }

  #startingTokens(starts) {
    const events = [];
    for (const [jar, count] of starts) {
      if (count <= 0 || !this.#kid(jar)) continue;
      events.push(
        { type: 'token', jar, delta: count, start: true, reasonEmoji: '🫙', reasonLabel: 'Starting tokens' },
        { type: 'sync', jar, count: this.balance(jar) + count },
      );
    }
    if (events.length) this.#append(events);
  }

  setup(input) {
    if (this.configured) throw new StoreError('This token jar is already set up.', 409);
    const { config, starts } = normalize(input, null);
    this.config = { ...config, secret: crypto.randomBytes(32).toString('hex'), pin: null };
    try {
      this.#applyPin(input?.pin || undefined);
    } catch (err) {
      this.config = null;
      throw err;
    }
    this.#saveConfig();
    this.#startingTokens(starts);
  }

  updateConfig(input) {
    this.#mustBeSetUp();
    const { config, starts } = normalize(input, this.config);
    const before = this.config;
    this.config = { ...config, secret: before.secret, pin: before.pin };
    try {
      this.#applyPin(input?.pin);
    } catch (err) {
      this.config = before;
      throw err;
    }
    this.#saveConfig();
    this.#startingTokens(starts);
    this.#cache = null;
  }

  setGoal(kidId, rewardId) {
    const kid = this.#mustBeKid(kidId);
    if (rewardId != null && !this.config.rewards.some((r) => r.id === rewardId && r.jar === 'kid')) {
      throw new StoreError("Can't find that reward.", 404);
    }
    kid.goalRewardId = rewardId ?? null;
    this.#saveConfig();
  }

  // ---- tokens ----------------------------------------------------------

  #mustBeSetUp() {
    if (!this.configured) throw new StoreError('This token jar is not set up yet.', 409);
  }

  #kid(id) {
    return this.config.kids.find((k) => k.id === id);
  }

  #mustBeKid(id) {
    this.#mustBeSetUp();
    const kid = this.#kid(id);
    if (!kid) throw new StoreError("Can't find that kid.", 404);
    return kid;
  }

  // Give (or take) tokens. `together` also puts one in the team jar.
  addTokens({ jars, delta = 1, reasonId, note, together = false } = {}) {
    this.#mustBeSetUp();
    const ids = [...new Set(Array.isArray(jars) ? jars : [])];
    if (!ids.length) throw new StoreError('Pick who the token is for.');
    const kids = ids.map((id) => this.#mustBeKid(id));

    const amount = Math.round(Number(delta));
    if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > MAX.tokensAtOnce) {
      throw new StoreError(`Tokens move 1 to ${MAX.tokensAtOnce} at a time.`);
    }
    if (together) {
      if (!this.teamEnabled) throw new StoreError('The team jar is switched off.');
      if (kids.length < 2 || amount < 0) throw new StoreError('Together tokens need at least two kids.');
    }
    for (const kid of kids) {
      if (this.balance(kid.id) + amount < 0) {
        throw new StoreError(`${kid.name}'s jar doesn't have that many tokens.`, 409);
      }
    }

    const reason = this.config.reasons.find((r) => r.id === reasonId);
    const shared = {
      type: 'token',
      delta: amount,
      reasonEmoji: reason?.emoji,
      reasonLabel: reason?.label,
      note: text(note, 140) || undefined,
      group: kids.length > 1 || together ? newId('g') : undefined,
    };
    const events = kids.map((kid) => ({ ...shared, jar: kid.id }));
    if (together) events.push({ ...shared, jar: TEAM, delta: 1, note: undefined });
    return this.#append(events);
  }

  redeem({ jar, rewardId } = {}) {
    this.#mustBeSetUp();
    const reward = this.config.rewards.find((r) => r.id === rewardId);
    if (!reward) throw new StoreError("Can't find that reward.", 404);
    const forTeam = reward.jar === TEAM;
    if (forTeam ? jar !== TEAM || !this.teamEnabled : !this.#kid(jar)) {
      throw new StoreError("That reward doesn't belong to that jar.");
    }
    const short = reward.cost - this.balance(jar);
    if (short > 0) throw new StoreError(`Not enough tokens yet: ${short} more to go.`, 409);
    return this.#append([
      { type: 'redeem', jar, delta: -reward.cost, rewardId, rewardName: reward.name, rewardEmoji: reward.emoji },
    ]);
  }

  // "The real jar now matches the app."
  sync({ jar } = {}) {
    this.#mustBeKid(jar);
    return this.#append([{ type: 'sync', jar, count: this.balance(jar) }]);
  }

  undo({ eventId } = {}) {
    this.#mustBeSetUp();
    const target = this.events.find((e) => e.id === eventId && (e.type === 'token' || e.type === 'redeem'));
    if (!target) throw new StoreError("Can't find that to undo.", 404);

    const { undone } = this.#derive();
    const members = target.group ? this.events.filter((e) => e.group === target.group) : [target];
    const todo = members.filter((e) => !undone.has(e.id));
    if (!todo.length) throw new StoreError("That's already been undone.", 409);

    const after = {};
    for (const e of todo) after[e.jar] = (after[e.jar] ?? this.balance(e.jar)) - e.delta;
    if (Object.values(after).some((balance) => balance < 0)) {
      throw new StoreError("Can't undo that: those tokens have already been spent.", 409);
    }
    return this.#append(todo.map((e) => ({ type: 'undo', target: e.id })));
  }
}
