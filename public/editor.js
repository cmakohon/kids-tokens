// The forms for editing a family: kids, rewards, reasons and options.
// The setup wizard and the settings page both use these. Each one edits the
// `draft` object it is given, in place.

import { h } from './common.js';
import { THEMES, COLORS } from './themes.js';

const field = (label, control, cls = '') => h('label', { class: `field ${cls}` }, h('span', null, label), control);

const input = (obj, key, props = {}) =>
  h('input', {
    type: 'text',
    value: obj[key] ?? '',
    oninput: (event) => {
      obj[key] = props.type === 'number' ? Number(event.target.value) : event.target.value;
    },
    ...props,
  });

const select = (obj, key, options) =>
  h(
    'select',
    { onchange: (event) => (obj[key] = event.target.value) },
    options.map(([value, label]) => h('option', { value, selected: obj[key] === value }, label)),
  );

const toggle = (obj, key, label, hint) =>
  h(
    'label',
    { class: 'toggle' },
    h('input', { type: 'checkbox', checked: Boolean(obj[key]), onchange: (event) => (obj[key] = event.target.checked) }),
    h('span', null, h('b', null, label), hint && h('small', null, hint)),
  );

// A list of rows with a remove button on each and an "add" button below.
function rows(items, { row, blank, addLabel, emptyText }) {
  const wrap = h('div', { class: 'rows' });
  const draw = () => {
    const lines = items.map((item, i) =>
      h(
        'div',
        { class: 'row' },
        row(item, draw),
        h('button', { class: 'row-x', type: 'button', 'aria-label': 'Remove', onclick: () => (items.splice(i, 1), draw()) }, '✕'),
      ),
    );
    if (!items.length && emptyText) lines.push(h('p', { class: 'hint' }, emptyText));
    wrap.replaceChildren(
      ...lines,
      h('button', { class: 'btn btn-soft', type: 'button', onclick: () => (items.push(blank(items)), draw()) }, addLabel),
    );
  };
  draw();
  return wrap;
}

export const blankKid = (kids) => ({
  name: '',
  theme: THEMES[kids.length % THEMES.length].id,
  color: COLORS[(kids.length * 3) % COLORS.length],
  startTokens: 0,
});

export function kidsEditor(draft) {
  return rows(draft.kids, {
    addLabel: '+ Add a kid',
    blank: blankKid,
    row: (kid, redraw) =>
      h(
        'div',
        { class: 'kid-edit', style: { '--c': kid.color } },
        h(
          'div',
          { class: 'pair' },
          field('Name', input(kid, 'name', { placeholder: 'First name', maxLength: 20, autocapitalize: 'words' }), 'grow'),
          // Only brand-new kids get a starting count; after that the ledger keeps score.
          !kid.id &&
            field('Tokens in their jar now', input(kid, 'startTokens', { type: 'number', min: 0, max: 999, inputMode: 'numeric' }), 'narrow'),
        ),
        h('span', { class: 'field-label' }, 'Their tokens look like'),
        h(
          'div',
          { class: 'picks' },
          THEMES.map((theme) =>
            h(
              'button',
              {
                type: 'button',
                class: `pick${kid.theme === theme.id ? ' on' : ''}`,
                title: theme.name,
                'aria-label': theme.name,
                'aria-pressed': String(kid.theme === theme.id),
                onclick: () => ((kid.theme = theme.id), redraw()),
              },
              theme.token,
            ),
          ),
        ),
        h('span', { class: 'field-label' }, 'Jar colour'),
        h(
          'div',
          { class: 'picks' },
          COLORS.map((color) =>
            h('button', {
              type: 'button',
              class: `swatch${kid.color === color ? ' on' : ''}`,
              style: { background: color },
              'aria-label': `Colour ${color}`,
              'aria-pressed': String(kid.color === color),
              onclick: () => ((kid.color = color), redraw()),
            }),
          ),
        ),
      ),
  });
}

export function rewardsEditor(draft) {
  return rows(draft.rewards, {
    addLabel: '+ Add a reward',
    emptyText: 'No rewards yet. Add one so there is something to save up for!',
    blank: () => ({ emoji: '🎁', name: '', cost: 5, jar: 'kid' }),
    row: (reward) =>
      h(
        'div',
        { class: 'line' },
        input(reward, 'emoji', { class: 'emoji-input', 'aria-label': 'Emoji', maxLength: 16 }),
        input(reward, 'name', { class: 'grow', placeholder: 'Reward', 'aria-label': 'Reward name', maxLength: 40 }),
        h(
          'label',
          { class: 'cost-wrap' },
          input(reward, 'cost', { type: 'number', min: 1, max: 999, inputMode: 'numeric', 'aria-label': 'Cost in tokens' }),
          'tokens',
        ),
        select(reward, 'jar', [
          ['kid', "Kid's jar"],
          ['team', 'Team jar'],
        ]),
      ),
  });
}

export function reasonsEditor(draft) {
  return rows(draft.reasons, {
    addLabel: '+ Add a reason',
    emptyText: 'No reasons yet. That is fine: you can always give a token without one.',
    blank: () => ({ emoji: '⭐', label: '', kind: 'earn' }),
    row: (reason) =>
      h(
        'div',
        { class: 'line' },
        input(reason, 'emoji', { class: 'emoji-input', 'aria-label': 'Emoji', maxLength: 16 }),
        input(reason, 'label', { class: 'grow', placeholder: 'Reason', 'aria-label': 'Reason', maxLength: 40 }),
        select(reason, 'kind', [
          ['earn', 'Earns a token'],
          ['lose', 'Loses a token'],
        ]),
      ),
  });
}

export function optionsEditor(draft) {
  const s = draft.settings;
  s.quiet ??= { enabled: false, start: '20:00', end: '06:30' };
  return h(
    'div',
    { class: 'options' },
    toggle(s, 'realJars', 'We have real jars too', 'Shows how many tokens are waiting to be dropped into the real jar.'),
    toggle(s, 'teamJar', 'Team jar', 'A shared jar that fills when kids earn a token together. Needs two or more kids.'),
    field('Team jar name', input(s, 'teamName', { maxLength: 20, placeholder: 'Team jar' })),
    toggle(s, 'sounds', 'Sounds on the fridge', 'Plinks and fanfares when tokens arrive.'),
    toggle(s.quiet, 'enabled', 'Quiet hours', 'Dims the fridge screen and mutes it overnight.'),
    h(
      'div',
      { class: 'pair' },
      field('Quiet from', input(s.quiet, 'start', { type: 'time' })),
      field('Until', input(s.quiet, 'end', { type: 'time' })),
    ),
  );
}

export function familyEditor(draft) {
  return field(
    'What should the fridge call your family?',
    input(draft.family, 'name', { placeholder: 'The Pickles', maxLength: 40, autocapitalize: 'words' }),
  );
}

export { field };
