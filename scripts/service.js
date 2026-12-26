#!/usr/bin/env node
// Keeps Token Jar running on a Mac: starts it at login and restarts it if it
// ever stops.
//
//   npm run service:install            start now, and at every login
//   npm run service:install -- --lan   same, reachable from your home wifi
//   npm run service:uninstall          stop, and don't start again
//
// Add --print to see the launchd file without installing anything.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const LABEL = 'com.tokenjar.server';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLIST = path.join(os.homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`);

const [command, ...rest] = process.argv.slice(2);
const printOnly = rest.includes('--print');
const serverArgs = rest.filter((arg) => arg !== '--print');

const xml = (value) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const strings = (values) => values.map((value) => `    <string>${xml(value)}</string>`).join('\n');

function plist() {
  const dataDir = path.resolve(process.env.DATA_DIR ?? path.join(ROOT, 'data'));
  const env = Object.entries({ DATA_DIR: dataDir, PORT: process.env.PORT, HOST: process.env.HOST })
    .filter(([, value]) => value)
    .map(([key, value]) => `    <key>${key}</key>\n    <string>${xml(value)}</string>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${strings([process.execPath, path.join(ROOT, 'server.js'), ...serverArgs])}
  </array>
  <key>WorkingDirectory</key>
  <string>${xml(ROOT)}</string>
  <key>EnvironmentVariables</key>
  <dict>
${env}
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${xml(path.join(dataDir, 'server.log'))}</string>
  <key>StandardErrorPath</key>
  <string>${xml(path.join(dataDir, 'server.log'))}</string>
</dict>
</plist>
`;
}

const launchctl = (...args) => execFileSync('launchctl', args, { stdio: 'pipe' });
const target = () => `gui/${process.getuid()}`;

function stop() {
  try {
    launchctl('bootout', `${target()}/${LABEL}`);
  } catch {
    /* it wasn't running; nothing to stop */
  }
}

if (command !== 'install' && command !== 'uninstall') {
  console.log('Usage: node scripts/service.js install|uninstall [--lan] [--port 5277] [--print]');
  process.exit(1);
}

if (printOnly) {
  process.stdout.write(plist());
  process.exit(0);
}

if (process.platform !== 'darwin') {
  console.log('This helper is for macOS. On Linux, a systemd unit or pm2 running `node server.js` does the same job.');
  process.exit(1);
}

if (command === 'install') {
  fs.mkdirSync(path.dirname(PLIST), { recursive: true });
  fs.mkdirSync(path.resolve(process.env.DATA_DIR ?? path.join(ROOT, 'data')), { recursive: true });
  fs.writeFileSync(PLIST, plist());
  stop();
  launchctl('bootstrap', target(), PLIST);
  console.log(`\n  🫙  Token Jar will now start whenever you log in to this Mac.\n\n  Settings file  ${PLIST}\n  To stop it     npm run service:uninstall\n`);
} else {
  stop();
  fs.rmSync(PLIST, { force: true });
  console.log('\n  Token Jar has stopped and will not start on its own any more.\n');
}
