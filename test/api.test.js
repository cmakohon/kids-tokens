import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';

const FAMILY = {
  family: { name: 'The Testers' },
  kids: [{ name: 'Ada', startTokens: 2 }, { name: 'Ben' }],
  rewards: [{ emoji: '🎨', name: 'Craft', cost: 2, jar: 'kid' }],
  reasons: [{ emoji: '👂', label: 'Listening', kind: 'earn' }],
  pin: '2468',
};

// Start a real server on a spare port with an empty data folder.
async function start(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'token-jar-api-'));
  const app = createApp({ dataDir });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  t.after(() => app.close());
  const base = `http://127.0.0.1:${app.server.address().port}`;

  const call = async (method, url, body, cookie) => {
    const res = await fetch(base + url, {
      method,
      redirect: 'manual',
      headers: { ...(body !== undefined && { 'Content-Type': 'application/json' }), ...(cookie && { Cookie: cookie }) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const type = res.headers.get('content-type') ?? '';
    return {
      status: res.status,
      location: res.headers.get('location'),
      cookie: res.headers.get('set-cookie')?.split(';')[0],
      body: type.includes('json') ? await res.json() : await res.text(),
    };
  };
  return { app, base, call };
}

async function startSetUp(t) {
  const ctx = await start(t);
  const setup = await ctx.call('POST', '/api/setup', FAMILY);
  assert.equal(setup.status, 200);
  const state = (await ctx.call('GET', '/api/state')).body;
  return { ...ctx, cookie: setup.cookie, state, ada: state.kids[0], ben: state.kids[1] };
}

test('before setup every page is the wizard', async (t) => {
  const { call } = await start(t);
  for (const page of ['/', '/fridge', '/settings']) {
    const res = await call('GET', page);
    assert.equal(res.status, 302);
    assert.equal(res.location, '/setup');
  }
  assert.equal((await call('GET', '/setup')).status, 200);
  assert.deepEqual((await call('GET', '/api/state')).body, { configured: false });
  assert.equal((await call('POST', '/api/tokens', { jars: ['x'] })).status, 409);
});

test('setup works once, then the wizard goes away', async (t) => {
  const { call, state } = await startSetUp(t);
  assert.equal(state.jars[state.kids[0].id].balance, 2);
  assert.equal((await call('POST', '/api/setup', FAMILY)).status, 409);
  const wizard = await call('GET', '/setup');
  assert.equal(wizard.status, 302);
  assert.equal(wizard.location, '/');
  assert.equal((await call('GET', '/fridge')).status, 200);
});

test('parent actions need the PIN', async (t) => {
  const { call, ada, state } = await startSetUp(t);
  const attempts = [
    ['POST', '/api/tokens', { jars: [ada.id] }],
    ['POST', '/api/redeem', { jar: ada.id, rewardId: state.rewards[0].id }],
    ['POST', '/api/jar-sync', { jar: ada.id }],
    ['POST', '/api/undo', { eventId: 'e_x' }],
    ['PUT', '/api/config', FAMILY],
    ['GET', '/api/config'],
    ['GET', '/api/export'],
  ];
  for (const [method, url, body] of attempts) {
    assert.equal((await call(method, url, body)).status, 401, `${method} ${url}`);
  }
  assert.equal((await call('GET', '/api/state')).body.jars[ada.id].balance, 2);
  assert.equal((await call('GET', '/api/me')).body.parent, false);
});

test('signing in with the PIN unlocks the parent actions', async (t) => {
  const { call, ada, state } = await startSetUp(t);
  assert.equal((await call('POST', '/api/login', { pin: '0000' })).status, 401);
  const login = await call('POST', '/api/login', { pin: '2468' });
  assert.equal(login.status, 200);
  assert.equal((await call('GET', '/api/me', undefined, login.cookie)).body.parent, true);

  const given = await call('POST', '/api/tokens', { jars: [ada.id], note: 'Nice' }, login.cookie);
  assert.equal(given.status, 200);
  assert.equal(given.body.state.jars[ada.id].balance, 3);
  assert.equal(given.body.state.jars[ada.id].pending, 1);

  const synced = await call('POST', '/api/jar-sync', { jar: ada.id }, login.cookie);
  assert.equal(synced.body.state.jars[ada.id].pending, 0);

  const spent = await call('POST', '/api/redeem', { jar: ada.id, rewardId: state.rewards[0].id }, login.cookie);
  assert.equal(spent.body.state.jars[ada.id].balance, 1);

  const undone = await call('POST', '/api/undo', { eventId: spent.body.undoId }, login.cookie);
  assert.equal(undone.body.state.jars[ada.id].balance, 3);
});

test('too many wrong PINs means a wait, even with the right one', async (t) => {
  const { call } = await startSetUp(t);
  for (let i = 0; i < 5; i++) assert.equal((await call('POST', '/api/login', { pin: '1111' })).status, 401);
  assert.equal((await call('POST', '/api/login', { pin: '2468' })).status, 429);
});

test('kids can pick a goal from the fridge without the PIN', async (t) => {
  const { call, ada, state } = await startSetUp(t);
  const res = await call('POST', `/api/kids/${ada.id}/goal`, { rewardId: state.rewards[0].id });
  assert.equal(res.status, 200);
  assert.equal(res.body.state.kids[0].goalRewardId, state.rewards[0].id);
  assert.equal((await call('POST', `/api/kids/${ada.id}/goal`, { rewardId: 'r_nope' })).status, 404);
  assert.equal((await call('POST', '/api/kids/k_nope/goal', { rewardId: null })).status, 404);
});

test('changing the PIN signs old devices out and keeps this one in', async (t) => {
  const { call, cookie } = await startSetUp(t);
  const config = (await call('GET', '/api/config', undefined, cookie)).body;
  const saved = await call('PUT', '/api/config', { ...config, pin: '1357' }, cookie);
  assert.equal(saved.status, 200);
  assert.equal((await call('GET', '/api/config', undefined, cookie)).status, 401);
  assert.equal((await call('GET', '/api/config', undefined, saved.cookie)).status, 200);
});

test('without a PIN, parents are waved straight through', async (t) => {
  const { call } = await start(t);
  await call('POST', '/api/setup', { ...FAMILY, pin: undefined });
  assert.equal((await call('GET', '/api/me')).body.parent, true);
  assert.equal((await call('GET', '/api/config')).status, 200);
});

test('changes are pushed to open pages', async (t) => {
  const { base, call, cookie, ada } = await startSetUp(t);
  const res = await fetch(`${base}/api/stream`);
  const reader = res.body.getReader();
  t.after(() => reader.cancel());
  const decoder = new TextDecoder();
  let buffer = '';
  const next = async () => {
    for (;;) {
      const match = /data: (.*)\n\n/.exec(buffer);
      if (match) {
        buffer = buffer.slice(match.index + match[0].length);
        return JSON.parse(match[1]);
      }
      const { value, done } = await reader.read();
      if (done) throw new Error('stream ended');
      buffer += decoder.decode(value, { stream: true });
    }
  };

  const hello = await next();
  assert.equal(hello.state.jars[ada.id].balance, 2);
  assert.equal(hello.fx, null);

  await call('POST', '/api/tokens', { jars: [ada.id], note: 'Live!' }, cookie);
  const pushed = await next();
  assert.equal(pushed.state.jars[ada.id].balance, 3);
  assert.equal(pushed.fx.kind, 'token');
  assert.equal(pushed.fx.events[0].note, 'Live!');
});

test('the server only hands out files from the public folder', async (t) => {
  const { call } = await startSetUp(t);
  assert.equal((await call('GET', '/app.css')).status, 200);
  assert.equal((await call('GET', '/%2e%2e/package.json')).status, 404);
  assert.equal((await call('GET', '/..%2Fserver.js')).status, 404);
  assert.equal((await call('GET', '/nope.js')).status, 404);
  assert.equal((await call('POST', '/app.css', {})).status, 405);
});

test('form posts from other sites are refused', async (t) => {
  const { base, cookie, ada } = await startSetUp(t);
  const res = await fetch(`${base}/api/tokens`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain', Cookie: cookie },
    body: JSON.stringify({ jars: [ada.id] }),
  });
  assert.equal(res.status, 415);
});
