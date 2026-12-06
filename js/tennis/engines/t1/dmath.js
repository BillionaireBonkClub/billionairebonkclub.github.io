// Deterministic math for the tennis sim (copied pattern from js/robo/dmath.js): Math.sin/exp/pow are not guaranteed
// bit-identical across JS engines, so the sim only uses + - * / Math.sqrt Math.round Math.floor and these helpers.
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const r2 = (v) => Math.round(v * 100) / 100;
export const r3 = (v) => Math.round(v * 1000) / 1000;
const LN2 = 0.6931471805599453;
export function dexp(x) {
  if (x !== x) return x;
  if (x > 700) return Infinity;
  if (x < -700) return 0;
  const k = Math.round(x / LN2);
  const r = x - k * LN2;
  let s = 1, term = 1;
  for (let n = 1; n <= 14; n++) { term = term * r / n; s += term; }
  let p = 1;
  if (k > 0) for (let i = 0; i < k; i++) p *= 2; else for (let i = 0; i < -k; i++) p /= 2;
  return s * p;
}
export const sigmoid = (x) => 1 / (1 + dexp(-x));
const LN10 = 2.302585092994046;
export const pow10 = (x) => dexp(x * LN10);
