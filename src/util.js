export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;

// --- Simulation randomness: seeded, so a game can be replayed or run identically on a server.
let seed = 1;
export function setSeed(s) { seed = (s >>> 0) || 1; }
export function random() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const rand = (a = 1, b) => (b === undefined ? random() * a : a + random() * (b - a));
export const pick = (arr) => arr[Math.floor(random() * arr.length)];
export const gauss = () => (random() + random() + random() - 1.5) * 1.15;

// --- Visual-only randomness (particles, sound, decoration). Never use in game logic.
export const vrand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
export const vpick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export function angDiff(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function turnToward(a, b, maxStep) {
  return a + clamp(angDiff(a, b), -maxStep, maxStep);
}

// Frame-rate independent exponential approach of a toward b.
export function damp(a, b, rate, dt) {
  return b + (a - b) * Math.exp(-rate * dt);
}

export function hash2(x, y) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function vnoise(x, y, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const o = s * 1013;
  const a = hash2(xi + o, yi), b = hash2(xi + 1 + o, yi);
  const c = hash2(xi + o, yi + 1), d = hash2(xi + 1 + o, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fbm(x, y, s = 0) {
  let sum = 0, amp = 0.5, f = 1, n = 0;
  for (let o = 0; o < 4; o++) {
    sum += vnoise(x * f, y * f, s + o) * amp;
    n += amp; amp *= 0.5; f *= 2;
  }
  return sum / n;
}

export const ease = (t) => t * t * (3 - 2 * t);
export const easeOut = (t) => 1 - (1 - t) * (1 - t);
