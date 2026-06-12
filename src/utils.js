// Shared small utilities: seeded RNG, math helpers, formatting.

export function mulberry32(seed) {
  let t = seed >>> 0;
  return function () {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), t | 1);
    r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const dist = (ax, az, bx, bz) => Math.hypot(bx - ax, bz - az);

export function fmtTime(minutes) {
  let m = ((minutes % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  const mm = Math.floor(m % 60);
  return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function fmtMoney(n) {
  const sign = n < 0 ? '-' : '';
  return `${sign}$${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
}

let _uid = 1;
export const uid = () => _uid++;

// Shortest-arc angle interpolation, t clamped to [0,1].
export function angLerp(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * Math.min(1, Math.max(0, t));
}

export const pickFrom = (rng, arr) => arr[Math.floor(rng() * arr.length)];

// Move a point toward a target by maxStep; returns remaining step budget (0 if not reached).
export function stepToward(pos, tx, tz, maxStep) {
  const d = dist(pos.x, pos.z, tx, tz);
  if (d <= maxStep) {
    pos.x = tx; pos.z = tz;
    return maxStep - d;
  }
  pos.x += ((tx - pos.x) / d) * maxStep;
  pos.z += ((tz - pos.z) / d) * maxStep;
  return 0;
}
