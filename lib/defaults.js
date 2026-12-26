// Starter suggestions shown in the setup wizard. Everything here is editable
// in the wizard and later in Settings; nothing is baked into the app.

export const STARTER = {
  rewards: [
    { emoji: '🍪', name: 'Pick a treat', cost: 3, jar: 'kid' },
    { emoji: '🎨', name: 'Special craft', cost: 5, jar: 'kid' },
    { emoji: '📚', name: 'Extra bedtime story', cost: 5, jar: 'kid' },
    { emoji: '🎮', name: 'Extra game time', cost: 10, jar: 'kid' },
    { emoji: '🍿', name: 'Family movie night', cost: 8, jar: 'team' },
    { emoji: '🌳', name: 'Trip to the park', cost: 12, jar: 'team' },
  ],
  reasons: [
    { emoji: '👂', label: 'Great listening', kind: 'earn' },
    { emoji: '💛', label: 'Kind to a sibling', kind: 'earn' },
    { emoji: '🙌', label: 'Helped without being asked', kind: 'earn' },
    { emoji: '🧹', label: 'Cleaned up', kind: 'earn' },
    { emoji: '🙉', label: 'Not listening', kind: 'lose' },
    { emoji: '😤', label: 'Unkind to a sibling', kind: 'lose' },
  ],
  settings: {
    realJars: true,
    teamJar: true,
    teamName: 'Team jar',
    sounds: true,
    quiet: { enabled: true, start: '20:00', end: '06:30' },
  },
};

// A made-up family for `npm run demo`.
export const DEMO = {
  family: { name: 'The Pickles' },
  kids: [
    { name: 'Robin', theme: 'dinos', color: '#51CF66', startTokens: 4 },
    { name: 'Sky', theme: 'rockets', color: '#339AF0', startTokens: 8 },
  ],
  rewards: STARTER.rewards,
  reasons: STARTER.reasons,
  settings: { ...STARTER.settings, quiet: { ...STARTER.settings.quiet, enabled: false } },
};
