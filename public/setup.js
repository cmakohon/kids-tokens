// First-run wizard. Five short steps, then the jars are ready.

import { h, api, toast } from './common.js';
import { familyEditor, kidsEditor, rewardsEditor, reasonsEditor, optionsEditor, blankKid, field } from './editor.js';

const app = document.getElementById('app');
const starter = await api('/api/defaults');

const draft = {
  family: { name: '' },
  kids: [blankKid([])],
  rewards: structuredClone(starter.rewards),
  reasons: structuredClone(starter.reasons),
  settings: structuredClone(starter.settings),
  pin: '',
};

const steps = [
  {
    emoji: '🫙',
    title: 'Welcome to Token Jar!',
    blurb: "Let's set up your family's jars. It takes about a minute, and you can change all of it later.",
    body: () => familyEditor(draft),
  },
  {
    emoji: '🧒',
    title: "Who's collecting tokens?",
    blurb: 'Each kid gets their own jar. Let them pick what their tokens look like!',
    body: () => kidsEditor(draft),
    check: () => draft.kids.some((kid) => kid.name.trim()) || 'Add at least one kid with a name.',
  },
  {
    emoji: '🎁',
    title: 'What can tokens buy?',
    blurb: 'A few ideas to start you off. Change them, bin them, add your own.',
    body: () => rewardsEditor(draft),
  },
  {
    emoji: '👏',
    title: 'Why do tokens come and go?',
    blurb: 'These become one-tap buttons when you give or take a token.',
    body: () => reasonsEditor(draft),
  },
  {
    emoji: '🔐',
    title: 'Last few things',
    blurb: 'Nearly there!',
    body: () => [
      optionsEditor(draft),
      field(
        'Parent PIN (4 to 8 digits)',
        h('input', {
          type: 'text',
          inputMode: 'numeric',
          autocomplete: 'off',
          maxLength: 8,
          placeholder: 'Leave blank for no PIN',
          value: draft.pin,
          oninput: (event) => (draft.pin = event.target.value.replace(/\D/g, '')),
        }),
      ),
      h('p', { class: 'hint' }, 'The PIN stops little fingers handing out their own tokens from the fridge.'),
    ],
    check: () => !draft.pin || /^\d{4,8}$/.test(draft.pin) || 'A PIN needs to be 4 to 8 digits.',
  },
];

let at = 0;

function go(to) {
  if (to > at) {
    const problem = steps[at].check?.();
    if (typeof problem === 'string') return toast(problem, { error: true });
  }
  at = to;
  draw();
  window.scrollTo(0, 0);
}

async function finish() {
  const problem = steps[at].check?.();
  if (typeof problem === 'string') return toast(problem, { error: true });
  try {
    await api('/api/setup', { method: 'POST', body: draft });
    location.replace('/');
  } catch (err) {
    toast(err.message, { error: true });
  }
}

function draw() {
  const step = steps[at];
  const last = at === steps.length - 1;
  app.replaceChildren(
    h('div', { class: 'wizard-dots' }, steps.map((_, i) => h('i', { class: i === at ? 'on' : i < at ? 'done' : '' }))),
    h('div', { class: 'wizard-emoji' }, step.emoji),
    h('h1', null, step.title),
    h('p', { class: 'lede' }, step.blurb),
    h('section', { class: 'card' }, step.body()),
    h(
      'div',
      { class: 'wizard-nav' },
      at > 0 ? h('button', { class: 'btn btn-soft', onclick: () => go(at - 1) }, '← Back') : h('span'),
      last
        ? h('button', { class: 'btn btn-go', onclick: finish }, 'Fill the jars! 🎉')
        : h('button', { class: 'btn btn-go', onclick: () => go(at + 1) }, 'Next →'),
    ),
  );
}

draw();
