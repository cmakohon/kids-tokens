// The parent PIN pad. `requireParent()` resolves once this device is allowed
// to hand out tokens: straight away if there's no PIN or it's already signed in.

import { h, api } from './common.js';

export async function requireParent() {
  const me = await api('/api/me');
  if (!me.configured) {
    location.replace('/setup');
    return new Promise(() => {});
  }
  if (!me.parent) await askForPin();
}

function askForPin() {
  return new Promise((resolve) => {
    let pin = '';
    let busy = false;

    const dots = h('div', { class: 'pin-dots', 'aria-live': 'polite' });
    const message = h('p', { class: 'pin-message' }, 'Enter the parent PIN');
    const drawDots = () => {
      dots.replaceChildren(...Array.from({ length: Math.max(4, pin.length) }, (_, i) => h('i', { class: i < pin.length ? 'on' : '' })));
    };

    const submit = async () => {
      if (busy || pin.length < 4) return;
      busy = true;
      try {
        await api('/api/login', { method: 'POST', body: { pin } });
        window.removeEventListener('keydown', onKey);
        overlay.remove();
        resolve();
      } catch (err) {
        message.textContent = err.message;
        pad.classList.remove('shake');
        void pad.offsetWidth; // restart the shake animation
        pad.classList.add('shake');
        pin = '';
        drawDots();
      }
      busy = false;
    };

    const press = (key) => {
      if (key === 'ok') return submit();
      if (key === 'back') pin = pin.slice(0, -1);
      else if (pin.length < 8) pin += key;
      drawDots();
    };

    const onKey = (event) => {
      if (/^\d$/.test(event.key)) press(event.key);
      else if (event.key === 'Backspace') press('back');
      else if (event.key === 'Enter') press('ok');
    };
    window.addEventListener('keydown', onKey);

    const key = (label, value = label, cls = '') =>
      h('button', { class: `pin-key ${cls}`, 'aria-label': value, onclick: () => press(value) }, label);

    const pad = h(
      'div',
      { class: 'pin-pad' },
      ...['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((n) => key(n)),
      key('⌫', 'back', 'pin-soft'),
      key('0'),
      key('OK', 'ok', 'pin-ok'),
    );

    const overlay = h(
      'div',
      { class: 'pin-overlay' },
      h('div', { class: 'pin-emoji' }, '🔐'),
      h('h1', null, 'Parents only'),
      message,
      dots,
      pad,
      h('a', { class: 'pin-back', href: '/fridge' }, '← Back to the jars'),
    );
    drawDots();
    document.body.append(overlay);
  });
}
