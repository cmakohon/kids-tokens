// Parent PIN. This is kid-proofing, not a security boundary: your network
// (Tailscale or home wifi) is what keeps strangers out.

import crypto from 'node:crypto';

export const COOKIE = 'tj_session';
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

export const validPin = (pin) => typeof pin === 'string' && /^\d{4,8}$/.test(pin);

export function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { salt, hash: crypto.scryptSync(pin, salt, 32).toString('hex') };
}

export function checkPin(pin, record) {
  if (typeof pin !== 'string' || !record) return false;
  const given = crypto.scryptSync(pin, record.salt, 32);
  const wanted = Buffer.from(record.hash, 'hex');
  return given.length === wanted.length && crypto.timingSafeEqual(given, wanted);
}

// Sessions are signed with the server secret plus the PIN hash, so changing
// the PIN signs every device out.
const sign = (config, value) =>
  crypto.createHmac('sha256', `${config.secret}:${config.pin?.hash ?? ''}`).update(value).digest('hex');

export function makeSession(config) {
  const expires = String(Date.now() + YEAR_MS);
  return `${expires}.${sign(config, expires)}`;
}

export function checkSession(config, token) {
  if (typeof token !== 'string') return false;
  const [expires, sig] = token.split('.');
  if (!expires || !sig || !(Number(expires) > Date.now())) return false;
  const wanted = sign(config, expires);
  return sig.length === wanted.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(wanted));
}

export function sessionCookie(token, { secure = false } = {}) {
  const maxAge = token ? Math.floor(YEAR_MS / 1000) : 0;
  return `${COOKIE}=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}

export function readCookie(header, name) {
  for (const part of String(header ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return undefined;
}

// After a few wrong guesses in a row, make everyone wait a minute.
export class Lockout {
  #fails = 0;
  #until = 0;

  constructor({ tries = 5, waitMs = 60_000 } = {}) {
    this.tries = tries;
    this.waitMs = waitMs;
  }

  secondsLeft(now = Date.now()) {
    return Math.max(0, Math.ceil((this.#until - now) / 1000));
  }

  fail(now = Date.now()) {
    this.#fails += 1;
    if (this.#fails >= this.tries) this.#until = now + this.waitMs;
  }

  reset() {
    this.#fails = 0;
    this.#until = 0;
  }
}
