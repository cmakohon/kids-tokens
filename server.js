#!/usr/bin/env node
// Token Jar server. Node's standard library only: no npm install needed.
//
//   npm start            run on this computer (http://localhost:5277)
//   npm start -- --lan   also reachable from other devices on your wifi
//   npm run demo         try it with a made-up family and throwaway data

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store, StoreError } from './lib/store.js';
import * as auth from './lib/auth.js';
import { STARTER, DEMO } from './lib/defaults.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const DEFAULT_PORT = 5277; // spells JARS on a phone keypad

const PAGES = { '/': 'index.html', '/fridge': 'fridge.html', '/settings': 'settings.html', '/setup': 'setup.html' };
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};
const MAX_BODY = 100_000;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function createApp({ dataDir }) {
  const store = new Store(dataDir).load();
  const lockout = new auth.Lockout();
  const streams = new Set();
  const boot = Date.now(); // lets open pages notice a restart and reload themselves

  // ---- small helpers ---------------------------------------------------

  const json = (res, status, body, headers = {}) => {
    res.writeHead(status, { 'Content-Type': TYPES['.json'], 'Cache-Control': 'no-store', ...headers });
    res.end(JSON.stringify(body));
  };

  const isParent = (req) =>
    store.configured &&
    (!store.config.pin || auth.checkSession(store.config, auth.readCookie(req.headers.cookie, auth.COOKIE)));

  const sessionHeader = (req, signedIn = true) => ({
    'Set-Cookie': auth.sessionCookie(signedIn ? auth.makeSession(store.config) : '', {
      secure: req.headers['x-forwarded-proto'] === 'https',
    }),
  });

  async function readBody(req) {
    if (!String(req.headers['content-type'] ?? '').includes('application/json')) {
      throw new HttpError(415, 'Send JSON, please.');
    }
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY) throw new HttpError(413, 'That is too much to send at once.');
      chunks.push(chunk);
    }
    try {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new Error('not an object');
      return body;
    } catch {
      throw new HttpError(400, "That didn't look like JSON.");
    }
  }

  // Tell every open page (parent phones, the fridge) what just changed.
  function broadcast(fx = null) {
    const message = `data: ${JSON.stringify({ state: store.publicState(), fx, boot })}\n\n`;
    for (const res of streams) res.write(message);
  }

  // Run a change, tell everyone, and answer the page that asked.
  function change(res, fx, extra = {}) {
    broadcast(fx);
    json(res, 200, { ok: true, state: store.publicState(), ...extra });
  }

  // ---- static files ----------------------------------------------------

  function sendFile(res, relative, method) {
    const full = path.join(PUBLIC, relative);
    if (!full.startsWith(PUBLIC + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
      throw new HttpError(404, 'Nothing here.');
    }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(full)] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    if (method === 'HEAD') res.end();
    else fs.createReadStream(full).pipe(res);
  }

  function manifest(res, url) {
    const start = url.searchParams.get('start') === '/fridge' ? '/fridge' : '/';
    json(res, 200, {
      name: 'Token Jar',
      short_name: 'Token Jar',
      start_url: start,
      display: 'standalone',
      orientation: start === '/fridge' ? 'landscape' : 'any',
      background_color: '#FFF4DC',
      theme_color: '#FFF4DC',
      icons: [
        { src: '/icon-180.png', sizes: '180x180', type: 'image/png' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      ],
    });
  }

  // ---- the API ---------------------------------------------------------

  function stream(req, res) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(`retry: 2000\n\ndata: ${JSON.stringify({ state: store.publicState(), fx: null, boot })}\n\n`);
    streams.add(res);
    req.on('close', () => streams.delete(res));
  }

  async function api(req, res, url) {
    const route = `${req.method} ${url.pathname}`;
    const parentOnly = () => {
      if (!store.configured) throw new HttpError(409, 'This token jar is not set up yet.');
      if (!isParent(req)) throw new HttpError(401, 'Parents only. Enter the PIN first.');
    };

    switch (route) {
      // Open to every page.
      case 'GET /api/me':
        return json(res, 200, {
          configured: store.configured,
          hasPin: Boolean(store.config?.pin),
          parent: isParent(req),
        });
      case 'GET /api/defaults':
        return json(res, 200, STARTER);
      case 'GET /api/state':
        return json(res, 200, store.publicState());
      case 'GET /api/stream':
        return stream(req, res);

      case 'POST /api/setup': {
        const body = await readBody(req);
        store.setup(body);
        broadcast();
        return json(res, 200, { ok: true }, sessionHeader(req));
      }

      case 'POST /api/login': {
        const { pin } = await readBody(req);
        if (!store.configured) throw new HttpError(409, 'This token jar is not set up yet.');
        const wait = lockout.secondsLeft();
        if (wait > 0) throw new HttpError(429, `Too many tries. Have another go in ${wait} seconds.`);
        if (store.config.pin && !auth.checkPin(pin, store.config.pin)) {
          lockout.fail();
          throw new HttpError(401, "That's not the PIN.");
        }
        lockout.reset();
        return json(res, 200, { ok: true }, sessionHeader(req));
      }
      case 'POST /api/logout':
        await readBody(req);
        return json(res, 200, { ok: true }, store.configured ? sessionHeader(req, false) : {});

      // Parents only from here down.
      case 'POST /api/tokens': {
        parentOnly();
        const events = store.addTokens(await readBody(req));
        return change(res, { kind: 'token', events }, { undoId: events[0].id });
      }
      case 'POST /api/redeem': {
        parentOnly();
        const events = store.redeem(await readBody(req));
        return change(res, { kind: 'redeem', events }, { undoId: events[0].id });
      }
      case 'POST /api/jar-sync':
        parentOnly();
        store.sync(await readBody(req));
        return change(res, { kind: 'sync' });
      case 'POST /api/undo':
        parentOnly();
        store.undo(await readBody(req));
        return change(res, { kind: 'undo' });

      case 'GET /api/config':
        parentOnly();
        return json(res, 200, store.publicConfig());
      case 'PUT /api/config': {
        parentOnly();
        store.updateConfig(await readBody(req));
        broadcast();
        // A new PIN signs everyone out, so sign this device straight back in.
        return json(res, 200, { ok: true, state: store.publicState() }, sessionHeader(req));
      }
      case 'GET /api/export':
        parentOnly();
        return json(res, 200, store.exportData(), {
          'Content-Disposition': `attachment; filename="token-jar-backup-${new Date().toISOString().slice(0, 10)}.json"`,
        });
    }

    // The one thing kids can change from the fridge: what they're saving for.
    const goal = /^POST \/api\/kids\/([\w-]+)\/goal$/.exec(route);
    if (goal) {
      const { rewardId } = await readBody(req);
      store.setGoal(goal[1], rewardId);
      return change(res, { kind: 'goal', jar: goal[1] });
    }

    throw new HttpError(404, 'No such thing.');
  }

  // ---- routing ---------------------------------------------------------

  async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) return api(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Not allowed.');
    if (url.pathname === '/manifest.webmanifest') return manifest(res, url);

    if (url.pathname in PAGES) {
      // Until the family is set up, every page is the wizard.
      const target = !store.configured ? '/setup' : url.pathname === '/setup' ? '/' : url.pathname;
      if (target !== url.pathname) {
        res.writeHead(302, { Location: target });
        return res.end();
      }
      return sendFile(res, PAGES[url.pathname], req.method);
    }

    let relative;
    try {
      relative = decodeURIComponent(url.pathname.slice(1));
    } catch {
      throw new HttpError(400, 'Odd address.');
    }
    return sendFile(res, relative, req.method);
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      const known = err instanceof HttpError || err instanceof StoreError;
      if (!known) console.error(err);
      if (res.headersSent) return res.end();
      json(res, known ? err.status : 500, { error: known ? err.message : 'Something went wrong on the server.' });
    });
  });

  // Keeps connections alive through proxies such as `tailscale serve`.
  const heartbeat = setInterval(() => {
    for (const res of streams) res.write(': still here\n\n');
  }, 25_000);
  heartbeat.unref();

  const close = () =>
    new Promise((resolve) => {
      clearInterval(heartbeat);
      for (const res of streams) res.end();
      server.close(resolve);
      server.closeAllConnections?.();
    });

  return { server, store, close };
}

// ---- starting up from the command line ----------------------------------

function seedDemo(store) {
  store.setup(DEMO);
  const [first, second] = store.config.kids;
  const reason = (label) => store.config.reasons.find((r) => r.label === label)?.id;
  store.addTokens({ jars: [first.id], reasonId: reason('Great listening'), note: 'Shoes on the first time I asked!' });
  store.addTokens({ jars: [second.id], reasonId: reason('Helped without being asked'), note: 'Set the table before anyone asked' });
  store.addTokens({
    jars: [first.id, second.id],
    together: true,
    reasonId: reason('Kind to a sibling'),
    note: 'Shared the big truck without any fuss',
  });
  store.addTokens({ jars: [first.id, second.id], together: true });
}

function lanAddresses() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal)
    .map((a) => a.address);
}

function main() {
  const args = process.argv.slice(2);
  const flag = (name) => args.includes(name);
  const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);

  const demo = flag('--demo');
  const lan = flag('--lan');
  const port = Number(option('--port') ?? process.env.PORT ?? DEFAULT_PORT);
  const host = process.env.HOST ?? (lan ? '0.0.0.0' : '127.0.0.1');
  const dataDir = demo
    ? fs.mkdtempSync(path.join(os.tmpdir(), 'token-jar-demo-'))
    : path.resolve(process.env.DATA_DIR ?? path.join(ROOT, 'data'));

  const { server, store } = createApp({ dataDir });
  if (demo) seedDemo(store);

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`\n  Port ${port} is busy. Is Token Jar already running? Try: npm start -- --port ${port + 1}\n`);
    } else {
      console.error(err);
    }
    process.exit(1);
  });

  server.listen(port, host, () => {
    const local = `http://localhost:${port}`;
    const lines = ['', '  🫙  Token Jar is running', '', `  Parents   ${local}`, `  Fridge    ${local}/fridge`];
    if (host === '0.0.0.0') {
      for (const address of lanAddresses()) lines.push(`  On wifi   http://${address}:${port}`);
    }
    lines.push('');
    if (demo) lines.push('  Demo mode: a made-up family, and nothing is kept when you stop.');
    else if (!store.configured) lines.push('  First time? Open the Parents link to set up your family.');
    if (host === '127.0.0.1') {
      lines.push(`  Other devices:  tailscale serve --bg ${port}   or   npm start -- --lan`);
    }
    lines.push(`  Data folder:    ${dataDir}`, '');
    console.log(lines.join('\n'));
  });
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
