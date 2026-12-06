// AI SPORTS — phase-driven footwork (ROBOT agent). See docs/CONTRACT-V2.md §F.
// gait(sample, ctx, LF0, RF0) -> foot targets in AUTHORED rig space (orthodox, facing +Z, lead = +X).
//
// The viewer moves group.position along the root, so a foot that should stay on the floor has to move
// BACKWARDS in local space at exactly the root's speed. We get that for free from sample.move.phase
// (cumulative distance in metres): inside a stance window the foot's local offset is
//   o = A - (phase - plantPhase) * dir      (A = half the distance travelled while planted)
// so d(o)/dt == -velocity and the foot holds still in the world. The swing foot catches up (the other half).
//
// Two gaits are blended by speed:
//   shuffle (cycle 0.50 m, 62 % stance: double support, small sliding-free steps)
//   blitz   (cycle 1.15 m, 44 % stance: flight phases, explosive push-off / push back off the lead foot)
// If phase is missing (old callers) we fall back to time * speed, which is exact for constant speed.
const PI = Math.PI;
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const sm = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
const frac = (x) => x - Math.floor(x);

const SHUF = { C: 0.50, beta: 0.62, lift: 0.055 };
const BLITZ = { C: 1.15, beta: 0.44, lift: 0.13 };

// one foot's cycle: p in [0,1). stance for p < beta (o from +A to -A), swing after (o from -A back to +A, lifted)
function cyc(p, beta, A) {
  if (p < beta) {
    const k = p / beta;
    return { o: A - 2 * A * k, h: 0, st: true, q: 0, push: sm((k - 0.7) / 0.3) };   // push: heel rises at the end of stance
  }
  const q = (p - beta) / (1 - beta);
  const e = q * q * (3 - 2 * q);
  return { o: -A + 2 * A * e, h: Math.sin(q * PI), st: false, q, push: 1 - sm(q / 0.4) };   // toe-off carries into the swing
}

/**
 * @returns {{LF:number[],RF:number[],LFo:number[],RFo:number[],pelY:number,pelZ:number,lean:number,bl:number,exit:number,w:number,
 *            meta:{on:number,L:{st:boolean,q:number},R:{st:boolean,q:number}}}}
 */
export function gait(s, c, LF0, RF0) {
  const S = c.S;
  const mv = s.move || {};
  const fwd = mv.fwd || 0, side = mv.side || 0;
  const spd = mv.speed != null ? Math.abs(mv.speed) : Math.hypot(fwd, side);
  // authored local velocity (rig x,z). side + = toward the fighter's right = -X; southpaw poses are mirrored later.
  const south = s.stance === 'southpaw';
  const vx = south ? side : -side, vz = fwd;
  const vl = Math.hypot(vx, vz);
  // direction with a soft magnitude through zero (no flip-pop at reversals)
  const dn = Math.max(vl, 0.12);
  const dx = vx / dn, dz = vz / dn;
  const phase = (mv.phase != null && isFinite(mv.phase) ? mv.phase : (s.time || 0) * spd) / S;
  const w = sm((spd - 0.04) / 0.3);                      // moving weight (lifts, lean)
  const bl = sm((spd - 2.0) / 1.1);                       // blitz / explosive weight
  const exit = bl * sm((-vz / Math.max(vl, 1e-3) - 0.3) / 0.4);   // moving mostly backwards fast
  const lat = vl > 1e-3 ? Math.abs(vx) / vl : 0;          // lateral fraction

  const feet = [];
  for (const G of [SHUF, BLITZ]) {
    const C = G.C / S, A = G.beta * C / 2;
    const p0 = phase / C;
    // lead foot steps first when advancing, rear foot first when retreating; feet alternate (half a cycle apart)
    const lead = cyc(frac(p0 + 0.5), G.beta, A), rear = cyc(frac(p0), G.beta, A);
    feet.push({ L: lead, R: rear, A, G });
  }
  const [a, b] = feet;
  const mix = (k) => ({ o: a[k].o + (b[k].o - a[k].o) * bl, h: (a[k].h * a.G.lift + (b[k].h * b.G.lift - a[k].h * a.G.lift) * bl) * w, push: (a[k].push + (b[k].push - a[k].push) * bl) * w,
    st: bl < 0.5 ? a[k].st : b[k].st, q: bl < 0.5 ? a[k].q : b[k].q });
  const L = mix('L'), R = mix('R');
  // shuffle sideways = stance-width shuffle: bias the feet outward so the trailing foot closes to (not past) the stance
  const A0 = a.A * (1 - bl) + b.A * bl;
  const wide = lat * A0 * 0.85 * w;
  const LF = [LF0[0] + dx * L.o + wide, LF0[1], LF0[2] + dz * L.o];
  const RF = [RF0[0] + dx * R.o - wide, RF0[1], RF0[2] + dz * R.o];
  // blitz: longer base stance (lead reaches, rear drives); exits: rear foot reaches back, lead pushes
  const reach = bl * (1 - exit) * 0.08 + exit * 0.04;
  LF[2] += reach * 0.6; RF[2] -= reach;
  LF[1] += L.h; RF[1] += R.h;
  // heel rise on push-off (toes down); a lifted foot points a little
  const LFo = [0, 0.35 * L.push + 0.25 * (L.h > 0 ? Math.min(1, L.h / 0.05) : 0), 0];
  const RFo = [0, 0.35 * R.push + 0.25 * (R.h > 0 ? Math.min(1, R.h / 0.05) : 0), 0];
  // the hips ride over the support: sink a little each landing, travel with the feet
  const sup = (L.st ? 1 : 0) + (R.st ? 1 : 0);
  const dip = w * (0.012 + 0.03 * bl) * (sup === 2 ? 1 : 0.4);
  const pelZ = 0.22 * ((L.o + R.o) / 2) * dz * w;
  const lean = (0.05 * (vz / 3) + bl * (1 - exit) * 0.22 - exit * 0.1) * w;
  return { LF, RF, LFo, RFo, pelY: -dip - bl * 0.05, pelZ, lean, bl, exit, w, vx, vz,
    meta: { on: 1, L: { st: L.st || L.h < 0.004, q: L.q }, R: { st: R.st || R.h < 0.004, q: R.q } } };
}
