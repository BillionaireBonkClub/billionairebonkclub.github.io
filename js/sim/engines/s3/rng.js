// FROZEN SEASON-3 COPY (see engines/s3/engine.js). NEVER EDIT.
// Seeded PRNG for the simulation (sfc32 seeded from a cyrb128 string hash).
// Deterministic across browsers and Node: integer ops + division only.
// NEVER use Math.random() anywhere in js/sim/.

function cyrb128(str) {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0, k; i < str.length; i++) {
    k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= (h2 ^ h3 ^ h4); h2 ^= h1; h3 ^= h1; h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

export class Rng {
  constructor(seed) {
    this.seed = String(seed);
    const s = cyrb128(this.seed);
    this.a = s[0]; this.b = s[1]; this.c = s[2]; this.d = s[3];
    for (let i = 0; i < 12; i++) this.next();
  }
  // uniform [0, 1)
  next() {
    let a = this.a, b = this.b, c = this.c, d = this.d;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    this.a = a; this.b = b; this.c = c; this.d = d;
    return (t >>> 0) / 4294967296;
  }
  // independent stream derived from this stream's seed + a label (does not consume draws)
  fork(label) { return new Rng(this.seed + '/' + label); }
  range(lo, hi) { return lo + (hi - lo) * this.next(); }
  int(lo, hi) { return lo + Math.floor(this.next() * (hi - lo + 1)); } // inclusive
  chance(p) { return this.next() < p; }
  pick(arr) { return arr[Math.floor(this.next() * arr.length)]; }
  // weighted pick: items[], weights[] (non-negative). Returns index.
  weightedIndex(weights) {
    let sum = 0;
    for (let i = 0; i < weights.length; i++) sum += weights[i] > 0 ? weights[i] : 0;
    if (sum <= 0) return Math.floor(this.next() * weights.length);
    let r = this.next() * sum;
    for (let i = 0; i < weights.length; i++) {
      const w = weights[i] > 0 ? weights[i] : 0;
      if (r < w) return i;
      r -= w;
    }
    return weights.length - 1;
  }
  weighted(items, weights) { return items[this.weightedIndex(weights)]; }
  // approx standard normal: sum of 4 uniforms, rescaled (no log/cos)
  gauss(mean = 0, sd = 1) {
    const s = this.next() + this.next() + this.next() + this.next() - 2;
    return mean + sd * s * 1.7320508075688772;
  }
  // shuffled copy
  shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }
}

export function createRng(seed) { return new Rng(seed); }
export function hash32(str) { return cyrb128(String(str))[0]; }
