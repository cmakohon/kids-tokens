// Settings: everything from the wizard, plus the PIN and backups.

import { h, api, toast } from './common.js';
import { requireParent } from './pin.js';
import { familyEditor, kidsEditor, rewardsEditor, reasonsEditor, optionsEditor, field } from './editor.js';

const app = document.getElementById('app');

await requireParent();
let draft = await api('/api/config');
const pin = { next: '', remove: false };

const card = (emoji, title, ...body) => h('section', { class: 'card' }, h('h2', null, `${emoji} ${title}`), body);

async function save() {
  const body = { ...draft };
  if (pin.remove) body.pin = null;
  else if (pin.next) body.pin = pin.next;
  try {
    await api('/api/config', { method: 'PUT', body });
    draft = await api('/api/config');
    pin.next = '';
    pin.remove = false;
    draw();
    toast('Saved! 🎉');
  } catch (err) {
    toast(err.message, { error: true });
  }
}

async function signOut() {
  await api('/api/logout', { method: 'POST' });
  location.assign('/fridge');
}

function draw() {
  const fridgeUrl = `${location.origin}/fridge`;
  app.replaceChildren(
    h('header', { class: 'top' }, h('a', { class: 'btn btn-soft', href: '/' }, '← Back'), h('h1', null, 'Settings')),

    card('🏠', 'Family', familyEditor(draft)),
    card('🧒', 'Kids', kidsEditor(draft)),
    card('🎁', 'Rewards', rewardsEditor(draft)),
    card('👏', 'Reasons', reasonsEditor(draft)),
    card('🎛️', 'Options', optionsEditor(draft)),

    card(
      '🔐',
      'Parent PIN',
      h('p', { class: 'hint' }, draft.hasPin ? 'A PIN is set. Changing it signs other devices out.' : 'No PIN yet: anyone who opens this page can hand out tokens.'),
      field(
        draft.hasPin ? 'New PIN' : 'Set a PIN (4 to 8 digits)',
        h('input', {
          type: 'text',
          inputMode: 'numeric',
          autocomplete: 'off',
          maxLength: 8,
          placeholder: draft.hasPin ? 'Leave blank to keep the current one' : 'Leave blank for no PIN',
          oninput: (event) => (pin.next = event.target.value.replace(/\D/g, '')),
        }),
      ),
      draft.hasPin &&
        h(
          'label',
          { class: 'toggle' },
          h('input', { type: 'checkbox', onchange: (event) => (pin.remove = event.target.checked) }),
          h('span', null, h('b', null, 'Remove the PIN')),
        ),
    ),

    card(
      '🧊',
      'The fridge screen',
      h('p', { class: 'hint' }, 'Open this address on the iPad, then tap Share → Add to Home Screen for a full-screen jar display:'),
      h('p', { class: 'address' }, fridgeUrl),
      h('a', { class: 'btn btn-soft', href: '/fridge' }, 'Open the fridge view'),
    ),

    card(
      '💾',
      'Backup',
      h('p', { class: 'hint' }, 'Everything lives in the data folder next to the app. Copy that folder to back it all up, or grab a snapshot here.'),
      h('div', { class: 'pair' }, h('a', { class: 'btn btn-soft', href: '/api/export', download: '' }, 'Download a backup'), draft.hasPin && h('button', { class: 'btn btn-soft', onclick: signOut }, 'Sign out')),
    ),

    h('div', { class: 'save-bar' }, h('button', { class: 'btn btn-go', onclick: save }, 'Save changes')),
  );
}

draw();
