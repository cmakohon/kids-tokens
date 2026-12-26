// Token themes and jar colours. Shared by the server (to validate) and the pages (to draw).
//
// Want a new theme? Add one line to THEMES. `token` is any emoji.

export const THEMES = [
  { id: 'stars', name: 'Stars', token: '⭐' },
  { id: 'coins', name: 'Coins', token: '🪙' },
  { id: 'dinos', name: 'Dinosaurs', token: '🦖' },
  { id: 'rockets', name: 'Rockets', token: '🚀' },
  { id: 'gems', name: 'Gems', token: '💎' },
  { id: 'hearts', name: 'Hearts', token: '💖' },
  { id: 'cookies', name: 'Cookies', token: '🍪' },
  { id: 'soccer', name: 'Soccer balls', token: '⚽' },
  { id: 'donuts', name: 'Donuts', token: '🍩' },
  { id: 'ladybugs', name: 'Ladybugs', token: '🐞' },
  { id: 'trucks', name: 'Trucks', token: '🚚' },
  { id: 'unicorns', name: 'Unicorns', token: '🦄' },
];

export const COLORS = ['#FF6B6B', '#FF922B', '#FCC419', '#51CF66', '#20C997', '#339AF0', '#845EF7', '#F06595'];

// The shared jar that fills when kids earn a token together.
export const TEAM_JAR = { token: '🌈', color: '#FFB703' };
