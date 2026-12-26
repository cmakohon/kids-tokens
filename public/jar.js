// Draws one glass jar and the tokens piling up inside it.
//
// There's no physics engine here. Each token has a fixed "slot" in a
// honeycomb stack, and CSS does the dropping, bouncing and jiggling.

import { h } from './common.js';

const MAX_SHOWN = 150;

// How many tokens fit across the jar. More tokens means smaller tokens.
const perRow = (count) => (count <= 15 ? 4 : count <= 40 ? 6 : count <= 84 ? 8 : 10);

// A repeatable "random" number from 0 to 1, so tokens don't shuffle about
// every time the jar is redrawn.
const wobble = (i, salt) => {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

// Where token number i sits. Odd rows hold one fewer and nestle into the gaps.
function slot(i, per) {
  let row = 0;
  let left = i;
  for (;;) {
    const room = row % 2 ? per - 1 : per;
    if (left < room) break;
    left -= room;
    row += 1;
  }
  const x = (left + 0.5 + (row % 2 ? 0.5 : 0)) / per;
  return { row, x };
}

export function createJar({ token, color }) {
  const pile = h('div', { class: 'jar-tokens' });
  const el = h(
    'div',
    { class: 'jar', style: { '--c': color }, role: 'button', tabIndex: 0 },
    h('div', { class: 'jar-lid' }),
    h('div', { class: 'jar-neck' }),
    h('div', { class: 'jar-glass' }, pile, h('div', { class: 'jar-shine' })),
  );
  const tokens = [];

  function place() {
    const per = perRow(tokens.length);
    pile.style.setProperty('--per', per);
    tokens.forEach((tok, i) => {
      const { row, x } = slot(i, per);
      tok.style.setProperty('--x', `${(x * 100 + (wobble(i, 1) - 0.5) * 3).toFixed(2)}%`);
      tok.style.setProperty('--row', (row + (wobble(i, 2) - 0.5) * 0.12).toFixed(3));
      tok.style.setProperty('--r', `${Math.round((wobble(i, 3) - 0.5) * 50)}deg`);
      tok.style.setProperty('--i', i);
    });
  }

  // Show `count` tokens. New ones drop in one after another; extras float away.
  function set(count, { stagger = 140 } = {}) {
    const target = Math.min(Math.max(0, count), MAX_SHOWN);
    let added = 0;
    while (tokens.length < target) {
      const tok = h('span', { class: 'tok drop', style: { '--d': `${added * stagger}ms` } }, token);
      tok.addEventListener('animationend', () => tok.classList.remove('drop'), { once: true });
      tokens.push(tok);
      pile.append(tok);
      added += 1;
    }
    while (tokens.length > target) {
      const tok = tokens.pop();
      tok.classList.remove('drop');
      tok.classList.add('poof');
      tok.addEventListener('animationend', () => tok.remove(), { once: true });
      setTimeout(() => tok.remove(), 1200); // in case animations are switched off
    }
    place();
  }

  function jiggle() {
    el.classList.remove('jiggle');
    void el.offsetWidth; // lets the animation start over on a second tap
    el.classList.add('jiggle');
    setTimeout(() => el.classList.remove('jiggle'), 900);
  }

  return { el, set, jiggle };
}
