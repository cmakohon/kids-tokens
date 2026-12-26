// Sounds and confetti. The sounds are made on the spot by the browser, so
// there are no audio files to ship.

let audio = null;

export const sound = {
  // Browsers only allow sound after someone has touched the page.
  unlock() {
    try {
      audio ??= new (window.AudioContext ?? window.webkitAudioContext)();
      audio.resume();
    } catch {
      /* no sound on this device; everything else still works */
    }
  },
  get ready() {
    return audio?.state === 'running';
  },
};

function tone({ freq, to, at = 0, length = 0.25, type = 'sine', volume = 0.2 }) {
  if (!sound.ready) return;
  const start = audio.currentTime + at;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, start + length);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(gain).connect(audio.destination);
  osc.start(start);
  osc.stop(start + length + 0.05);
}

const NOTES = [1047, 1175, 1319, 1568, 1760]; // a cheerful scale, so any two plinks sound nice together

// A token landing in the jar.
export function plink() {
  const freq = NOTES[Math.floor(Math.random() * NOTES.length)];
  tone({ freq, type: 'triangle', length: 0.22, volume: 0.22 });
  tone({ freq: freq * 2.01, length: 0.35, volume: 0.07 });
}

// A token leaving. Soft and short, on purpose: no sad trombone.
export function poof() {
  tone({ freq: 420, to: 260, length: 0.28, volume: 0.08 });
}

// A reward is within reach, or was just redeemed.
export function fanfare() {
  [523, 659, 784, 1047].forEach((freq, i) => {
    tone({ freq, at: i * 0.11, type: 'triangle', length: i === 3 ? 0.6 : 0.2, volume: 0.2 });
  });
  tone({ freq: 1568, at: 0.44, length: 0.7, volume: 0.06 });
}

// Someone poked a jar.
export function boing() {
  tone({ freq: 240, to: 520, length: 0.16, volume: 0.12 });
}

const CONFETTI_COLORS = ['#FF6B6B', '#FCC419', '#51CF66', '#339AF0', '#845EF7', '#F06595', '#FF922B'];

export function confetti({ x = innerWidth / 2, y = innerHeight * 0.4, pieces = 150 } = {}) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const scale = Math.min(devicePixelRatio || 1, 2);
  const canvas = document.createElement('canvas');
  canvas.className = 'confetti';
  canvas.width = innerWidth * scale;
  canvas.height = innerHeight * scale;
  document.body.append(canvas);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  const bits = Array.from({ length: pieces }, () => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.3;
    const speed = 6 + Math.random() * 12;
    return {
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: 6 + Math.random() * 8,
      spin: Math.random() * Math.PI,
      spinSpeed: (Math.random() - 0.5) * 0.4,
      color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
    };
  });

  const started = performance.now();
  const LASTS = 3200;
  let last = started;

  function frame(now) {
    const age = now - started;
    const step = Math.min((now - last) / 16.7, 3);
    last = now;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    ctx.globalAlpha = Math.min(1, (LASTS - age) / 600);
    for (const bit of bits) {
      bit.vy += 0.32 * step;
      bit.vx *= 0.99;
      bit.x += bit.vx * step;
      bit.y += bit.vy * step;
      bit.spin += bit.spinSpeed * step;
      ctx.save();
      ctx.translate(bit.x, bit.y);
      ctx.rotate(bit.spin);
      ctx.fillStyle = bit.color;
      ctx.fillRect(-bit.size / 2, -bit.size / 4, bit.size, bit.size / 2);
      ctx.restore();
    }
    if (age < LASTS) requestAnimationFrame(frame);
    else canvas.remove();
  }
  requestAnimationFrame(frame);
}
