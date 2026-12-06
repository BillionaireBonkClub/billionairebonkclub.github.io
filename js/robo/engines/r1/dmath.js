// Deterministic math for the robo sim. Math.sin/cos/atan2/exp/pow are NOT guaranteed bit-identical across JS engines
// (V8 vs JavaScriptCore), so the sim uses these: only + - * / and Math.sqrt (IEEE correctly rounded) and Math.round/floor.

export const PI = 3.141592653589793;
export const TAU = 6.283185307179586;
export const HALF_PI = 1.5707963267948966;

function sinPoly(r) {
  const r2 = r * r;
  return r * (1 + r2 * (-1 / 6 + r2 * (1 / 120 + r2 * (-1 / 5040 + r2 * (1 / 362880 + r2 * (-1 / 39916800 + r2 * (1 / 6227020800)))))));
}
function cosPoly(r) {
  const r2 = r * r;
  return 1 + r2 * (-1 / 2 + r2 * (1 / 24 + r2 * (-1 / 720 + r2 * (1 / 40320 + r2 * (-1 / 3628800 + r2 * (1 / 479001600 + r2 * (-1 / 87178291200)))))));
}
export function dsin(x) {
  const k = Math.round(x / HALF_PI);
  const r = x - k * HALF_PI;
  const q = ((k % 4) + 4) % 4;
  if (q === 0) return sinPoly(r);
  if (q === 1) return cosPoly(r);
  if (q === 2) return -sinPoly(r);
  return -cosPoly(r);
}
export function dcos(x) {
  const k = Math.round(x / HALF_PI);
  const r = x - k * HALF_PI;
  const q = ((k % 4) + 4) % 4;
  if (q === 0) return cosPoly(r);
  if (q === 1) return -sinPoly(r);
  if (q === 2) return -cosPoly(r);
  return sinPoly(r);
}
// atan via two argument halvings (atan x = 2 atan(x / (1 + sqrt(1+x^2)))) then a Taylor series.
function atanSmall(t) {
  const t2 = t * t;
  let s = 0, p = t;
  for (let n = 1; n <= 23; n += 2) { s += ((n >> 1) & 1 ? -p : p) / n; p *= t2; }
  return s;
}
export function datan(x) {
  if (x !== x) return x;
  let neg = false;
  if (x < 0) { neg = true; x = -x; }
  let inv = false;
  if (x > 1) { inv = true; x = 1 / x; }
  let y = x / (1 + Math.sqrt(1 + x * x));
  y = y / (1 + Math.sqrt(1 + y * y));
  let r = 4 * atanSmall(y);
  if (inv) r = HALF_PI - r;
  return neg ? -r : r;
}
export function datan2(y, x) {
  if (x > 0) return datan(y / x);
  if (x < 0) return y >= 0 ? datan(y / x) + PI : datan(y / x) - PI;
  if (y > 0) return HALF_PI;
  if (y < 0) return -HALF_PI;
  return 0;
}
export function dacos(x) {
  if (x >= 1) return 0;
  if (x <= -1) return PI;
  return datan2(Math.sqrt(1 - x * x), x);
}
// wrap angle to (-PI, PI]
export function wrap(a) {
  a = a - TAU * Math.round(a / TAU);
  return a;
}
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const r3 = (v) => Math.round(v * 1000) / 1000; // event-safe rounding

// ---------- small vector / quaternion helpers (arrays or {x,y,z}) ----------
export function qmul(a, b) {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}
export function qrot(q, v) { // rotate vector v by quaternion q
  const x = v.x, y = v.y, z = v.z;
  const ix = q.w * x + q.y * z - q.z * y;
  const iy = q.w * y + q.z * x - q.x * z;
  const iz = q.w * z + q.x * y - q.y * x;
  const iw = -q.x * x - q.y * y - q.z * z;
  return {
    x: ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y,
    y: iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z,
    z: iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x,
  };
}
export function qinv(q) { return { x: -q.x, y: -q.y, z: -q.z, w: q.w }; }
export function qaxis(ax, ay, az, ang) {
  const h = ang / 2, s = dsin(h);
  return { x: ax * s, y: ay * s, z: az * s, w: dcos(h) };
}
export function qnorm(q) {
  const l = Math.sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w) || 1;
  return { x: q.x / l, y: q.y / l, z: q.z / l, w: q.w / l };
}
export const QI = { x: 0, y: 0, z: 0, w: 1 };
export const v3 = (x, y, z) => ({ x, y, z });
export const vadd = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const vsub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const vscale = (a, s) => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const vdot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
export const vcross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
export const vlen = (a) => Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
export function vnorm(a) { const l = vlen(a) || 1; return { x: a.x / l, y: a.y / l, z: a.z / l }; }
// deterministic e^x (range reduction by ln2, Taylor on |r| <= 0.35, exact power-of-two scaling)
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
