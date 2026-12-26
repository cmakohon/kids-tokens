import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store, StoreError, TEAM } from '../lib/store.js';

const FAMILY = {
  family: { name: 'The Testers' },
  kids: [
    { name: 'Ada', theme: 'stars', color: '#339AF0', startTokens: 3 },
    { name: 'Ben', theme: 'dinos', color: '#51CF66' },
  ],
  rewards: [
    { emoji: '🎨', name: 'Craft', cost: 5, jar: 'kid' },
    { emoji: '🍿', name: 'Movie night', cost: 2, jar: 'team' },
  ],
  reasons: [
    { emoji: '👂', label: 'Listening', kind: 'earn' },
    { emoji: '🙉', label: 'Not listening', kind: 'lose' },
  ],
  settings: { realJars: true, teamJar: true },
};

function fresh(input = FAMILY) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'token-jar-test-'));
  const store = new Store(dir).load();
  if (input) store.setup(input);
  const [ada, ben] = store.config?.kids ?? [];
  return { dir, store, ada, ben };
}

const fails = (fn, status) =>
  assert.throws(fn, (err) => err instanceof StoreError && (status === undefined || err.status === status));

test('starting tokens count, and are already in the real jar', () => {
  const { store, ada, ben } = fresh();
  assert.equal(store.balance(ada.id), 3);
  assert.equal(store.pending(ada.id), 0);
  assert.equal(store.balance(ben.id), 0);
  assert.deepEqual(store.publicState().recent, []);
});

test('giving and taking tokens moves the balance', () => {
  const { store, ada } = fresh();
  store.addTokens({ jars: [ada.id] });
  store.addTokens({ jars: [ada.id], delta: 2 });
  store.addTokens({ jars: [ada.id], delta: -1 });
  assert.equal(store.balance(ada.id), 5);
});

test('a jar never goes below zero', () => {
  const { store, ben } = fresh();
  fails(() => store.addTokens({ jars: [ben.id], delta: -1 }), 409);
  assert.equal(store.balance(ben.id), 0);
});

test('odd amounts and unknown kids are refused', () => {
  const { store, ada } = fresh();
  fails(() => store.addTokens({ jars: [ada.id], delta: 0 }));
  fails(() => store.addTokens({ jars: [ada.id], delta: 99 }));
  fails(() => store.addTokens({ jars: [] }));
  fails(() => store.addTokens({ jars: ['k_nobody'] }), 404);
});

test('pending tracks what the real jar is missing until it is synced', () => {
  const { store, ada } = fresh();
  store.addTokens({ jars: [ada.id], delta: 2 });
  assert.equal(store.pending(ada.id), 2);
  store.sync({ jar: ada.id });
  assert.equal(store.pending(ada.id), 0);
  store.addTokens({ jars: [ada.id], delta: -1 });
  assert.equal(store.pending(ada.id), -1);
});

test('undoing a token that was already dropped in asks for it back out', () => {
  const { store, ada } = fresh();
  const [given] = store.addTokens({ jars: [ada.id] });
  store.sync({ jar: ada.id });
  store.undo({ eventId: given.id });
  assert.equal(store.balance(ada.id), 3);
  assert.equal(store.pending(ada.id), -1);
});

test('families without real jars never see pending tokens', () => {
  const { store, ada } = fresh({ ...FAMILY, settings: { realJars: false } });
  store.addTokens({ jars: [ada.id] });
  assert.equal(store.publicState().jars[ada.id].pending, 0);
});

test('undo reverses a token once, and only once', () => {
  const { store, ada } = fresh();
  const [given] = store.addTokens({ jars: [ada.id] });
  store.undo({ eventId: given.id });
  assert.equal(store.balance(ada.id), 3);
  fails(() => store.undo({ eventId: given.id }), 409);
  fails(() => store.undo({ eventId: 'e_nope' }), 404);
  assert.equal(store.publicState().recent[0].undone, true);
});

test('redeeming spends tokens and needs enough of them', () => {
  const { store, ada } = fresh();
  const craft = store.config.rewards.find((r) => r.name === 'Craft');
  fails(() => store.redeem({ jar: ada.id, rewardId: craft.id }), 409);
  store.addTokens({ jars: [ada.id], delta: 2 });
  store.redeem({ jar: ada.id, rewardId: craft.id });
  assert.equal(store.balance(ada.id), 0);
  assert.equal(store.pending(ada.id), -3);
});

test("can't undo earning tokens that have since been spent", () => {
  const { store, ada } = fresh();
  const craft = store.config.rewards.find((r) => r.name === 'Craft');
  const [given] = store.addTokens({ jars: [ada.id], delta: 2 });
  const [spent] = store.redeem({ jar: ada.id, rewardId: craft.id });
  fails(() => store.undo({ eventId: given.id }), 409);
  store.undo({ eventId: spent.id });
  assert.equal(store.balance(ada.id), 5);
});

test('together gives each kid a token and one to the team jar', () => {
  const { store, ada, ben } = fresh();
  store.addTokens({ jars: [ada.id, ben.id], together: true, note: 'Shared nicely' });
  assert.equal(store.balance(ada.id), 4);
  assert.equal(store.balance(ben.id), 1);
  assert.equal(store.balance(TEAM), 1);

  const { recent, notes } = store.publicState();
  assert.equal(recent.length, 1);
  assert.deepEqual(recent[0].jars, [ada.id, ben.id, TEAM]);
  assert.equal(recent[0].note, 'Shared nicely');
  assert.equal(notes.length, 1);
  assert.deepEqual(notes[0].jars, [ada.id, ben.id]);
});

test('undoing a together token undoes all of it', () => {
  const { store, ada, ben } = fresh();
  const events = store.addTokens({ jars: [ada.id, ben.id], together: true });
  store.undo({ eventId: events[0].id });
  assert.equal(store.balance(ada.id), 3);
  assert.equal(store.balance(ben.id), 0);
  assert.equal(store.balance(TEAM), 0);
});

test('together needs two kids and a team jar', () => {
  const { store, ada } = fresh();
  fails(() => store.addTokens({ jars: [ada.id], together: true }));
  const solo = fresh({ ...FAMILY, kids: [FAMILY.kids[0]] });
  assert.equal(solo.store.teamEnabled, false);
  assert.equal(solo.store.publicState().jars[TEAM], undefined);
});

test('team rewards come out of the team jar, not the kids', () => {
  const { store, ada, ben } = fresh();
  const movie = store.config.rewards.find((r) => r.jar === TEAM);
  store.addTokens({ jars: [ada.id, ben.id], together: true });
  store.addTokens({ jars: [ada.id, ben.id], together: true });
  fails(() => store.redeem({ jar: ada.id, rewardId: movie.id }));
  store.redeem({ jar: TEAM, rewardId: movie.id });
  assert.equal(store.balance(TEAM), 0);
  assert.equal(store.balance(ada.id), 5);
});

test('goals can be set, cleared, and survive a settings save', () => {
  const { store, ada } = fresh();
  const craft = store.config.rewards.find((r) => r.name === 'Craft');
  const movie = store.config.rewards.find((r) => r.jar === TEAM);
  store.setGoal(ada.id, craft.id);
  fails(() => store.setGoal(ada.id, movie.id), 404);

  store.updateConfig(store.publicConfig());
  assert.equal(store.config.kids[0].goalRewardId, craft.id);

  store.updateConfig({ ...store.publicConfig(), rewards: [] });
  assert.equal(store.config.kids[0].goalRewardId, null);
});

test('saving settings keeps ids and balances, and new kids can start with tokens', () => {
  const { store, ada } = fresh();
  store.addTokens({ jars: [ada.id] });
  const config = store.publicConfig();
  store.updateConfig({ ...config, kids: [...config.kids, { name: 'Cy', startTokens: 6 }] });
  assert.equal(store.config.kids[0].id, ada.id);
  assert.equal(store.balance(ada.id), 4);
  const cy = store.config.kids[2];
  assert.equal(store.balance(cy.id), 6);
  assert.equal(store.pending(cy.id), 0);
});

test('setup needs a kid, cleans up input, and only runs once', () => {
  const empty = fresh(null);
  fails(() => empty.store.setup({ kids: [{ name: '   ' }] }));
  assert.equal(empty.store.configured, false);
  fails(() => empty.store.setup({ ...FAMILY, pin: '12' }));
  assert.equal(empty.store.configured, false);

  empty.store.setup({ kids: [{ name: '  Dot  ', theme: 'nope', color: 'red' }], rewards: [{ name: 'Hug', cost: -4 }] });
  const { kids, rewards, family } = empty.store.config;
  assert.equal(kids[0].name, 'Dot');
  assert.equal(kids[0].theme, 'stars');
  assert.match(kids[0].color, /^#[0-9A-F]{6}$/i);
  assert.equal(rewards[0].cost, 1);
  assert.equal(family.name, 'Our family');
  fails(() => empty.store.setup(FAMILY), 409);
});

test('everything is still there after a restart', () => {
  const { dir, store, ada, ben } = fresh();
  store.addTokens({ jars: [ada.id, ben.id], together: true, note: 'Teamwork' });
  const [oops] = store.addTokens({ jars: [ben.id] });
  store.undo({ eventId: oops.id });

  const again = new Store(dir).load();
  assert.deepEqual(again.publicState(), store.publicState());
  assert.equal(again.balance(ben.id), 1);
});

test('secrets never reach the pages', () => {
  const { store } = fresh({ ...FAMILY, pin: '4321' });
  const seen = JSON.stringify([store.publicState(), store.exportData()]);
  assert.equal(seen.includes(store.config.secret), false);
  assert.equal(seen.includes(store.config.pin.hash), false);
  assert.equal(store.publicState().hasPin, true);
});
