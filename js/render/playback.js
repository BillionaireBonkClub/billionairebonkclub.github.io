// AI SPORTS — playback: FightData + t  ->  robot samples (contract §8/§9).
// Pure & stateless per call (an index is cached per fight in a WeakMap), so scrubbing,
// replays and late joins all just work.
import { ACTIONS } from '../sim/actions.js';

const STANDING = new Set(['stand', 'stunned', 'clinch']);
const GROUND = new Set(['ground_top', 'ground_bottom', 'ground_back']);
const KO_FALL_DUR = 1.4;
const GTRANS = new Set(['pass_guard', 'take_back', 'bridge_escape', 'sweep', 'stand_up']);
const GMAINT = new Set(['posture', 'pressure', 'tie_up', 'hip_escape']);
const cache = new WeakMap();

// ---------- index ----------
function buildIndex(fight) {
  const acts = [[], []];   // own action intervals per fighter: {s,e,tech,target,outcome}
  const reacts = [[], []]; // reaction intervals per fighter: {s,e,kind,strength}
  const gnp = [[], []];    // ground-strike intervals per fighter (the top's rhythm, the bottom's cover)
  const impacts = [];      // every strike contact, sorted by impactT (for FX / onImpact)
  const stance = [fight.frames[0]?.f[0]?.stance || 'orthodox', fight.frames[0]?.f[1]?.stance || 'orthodox'];
  let stoppage = null, fightEnd = null;
  const knockdowns = [];

  for (const ev of fight.events) {
    const a = ev.actor, d = a === 0 ? 1 : 0;
    switch (ev.type) {
      case 'strike': {
        const spec = ACTIONS[ev.tech] || { dur: 0.5, impact: 0.5 };
        const dur = ev.dur || spec.dur;
        const it = ev.impactT != null ? ev.impactT : ev.t + dur * spec.impact;
        // R7: a strike the sim stopped after its moment (ev.cut: the fight ended on it, or he was interrupted) keeps its
        // authored length L, so the pose's impact frame stays ON impactT; the interval still ends at the cut (u < 1 there)
        const L = ev.cut && ev.impactT != null && spec.impact > 0 ? Math.max(dur, (it - ev.t) / spec.impact) : dur;
        acts[a].push({ s: ev.t, e: ev.t + dur, L, tech: ev.tech, target: ev.target, outcome: ev.outcome, it, cut: !!ev.cut });
        if (ev.tech.startsWith('gnp_')) gnp[a].push({ s: ev.t, e: ev.t + dur });
        impacts.push({ t: it, actor: a, tech: ev.tech, big: !!ev.big, outcome: ev.outcome, target: ev.target, dmg: ev.dmg || 0 });
        const st = stanceAt(fight, it, a);
        const r = reactFor(ev, st);
        if (r) {
          const landed = ev.outcome === 'landed';
          const s = landed ? it : it - 0.12;
          const len = landed ? (ev.big ? 0.7 : 0.45) : 0.47;
          reacts[d].push({ s, e: s + len, kind: r, strength: landed ? (ev.big ? 1 : clamp((ev.dmg || 6) / 20, 0.25, 0.9)) : 0.5 });
        }
        break;
      }
      case 'clinch':
        acts[a].push({ s: ev.t, e: ev.t + (ev.dur || ACTIONS.clinch_entry.dur), tech: 'clinch_entry', target: null, outcome: null });
        break;
      case 'clinch_break': {
        // both push off and step back out to stance (pos clinch -> stand at t)
        const dur = ev.dur || 0.5;
        for (const k of [0, 1]) reacts[k].push({ s: ev.t, e: ev.t + dur, kind: 'clinch_off', strength: k === a ? 1 : 0.7 });
        break;
      }
      case 'recover': {
        // the get-up after a knockdown (pos down -> stand at t + dur)
        const dur = ev.dur || 0.8;
        acts[a].push({ s: ev.t, e: ev.t + dur, tech: 'stand_up', target: null, outcome: 'recover' });
        break;
      }
      case 'gpos': {
        if (ev.how === 'pounce' && ev.dur) {
          // the dive onto a downed opponent: the top travels to the landing, the bottom is driven to the mat
          const tp = ev.top ?? a, bt = tp === 0 ? 1 : 0;
          acts[tp].push({ s: ev.t, e: ev.t + ev.dur, tech: 'pounce', target: null, outcome: ev.to || 'guard' });
          reacts[bt].push({ s: ev.t, e: ev.t + ev.dur, kind: 'pounced', strength: 1, to: ev.to || 'guard' });
        }
        break;
      }
      case 'takedown': {
        const spec = ACTIONS[ev.tech] || ACTIONS.double_leg;
        const dur = ev.dur || spec.dur;
        // R7: a shot the sim cut short (stuffed early, sprawled on) keeps its authored pace: the 1.1-1.3 s entry squeezed
        // into the cut length made the level change + penetration step a ~0.3 m single-frame lunge
        const L = ev.cut ? Math.max(dur, spec.dur) : dur;
        // R8: a stuffed shot shows HOW it was stopped: the defender sprawls, frames off, limp-legs out of a single, whizzers
        // out of a clinch trip or hand-fights the head down (deterministic per event); the shooter is flattened / pushed off
        // to match, then both reset to stance
        const def = ev.outcome === 'success' ? null : tdDefence(ev);
        acts[a].push({ s: ev.t, e: ev.t + dur, L, tech: ev.tech || 'double_leg', target: null, outcome: ev.outcome, def });
        if (def) reacts[d].push({ s: ev.t + L * 0.28, e: ev.t + L + 0.3, kind: 'td_defend', strength: 1, def });
        if (ev.outcome === 'success') {
          const s = ev.t + dur * (spec.impact || 0.5);
          reacts[d].push({ s, e: ev.t + dur, kind: 'taken_down', strength: 1 });
        }
        break;
      }
      case 'sweep': {
        const dur = ev.dur || ACTIONS.sweep.dur;
        acts[a].push({ s: ev.t, e: ev.t + dur, tech: 'sweep', target: null, outcome: ev.outcome || 'success' });
        // R8b: a sweep the sim cut short (the bottom man stood up / the round ended) never rolled him: the top man bases
        // out instead of starting a roll he snaps back out of in a few frames
        const short = ev.cut && dur < 0.6 * (ACTIONS.sweep.dur || 1);
        reacts[d].push({ s: ev.t, e: ev.t + (short ? Math.max(dur, 0.35) : dur), kind: short ? 'base' : 'swept', strength: 1 });
        break;
      }
      case 'stand_up': {
        const dur = ev.dur || ACTIONS.stand_up.dur;
        acts[a].push({ s: ev.t, e: ev.t + dur, tech: 'stand_up', target: null, outcome: null });
        // the man on top comes up with him (no idle-then-pop when the positions change at t + dur)
        const fo = frameAt(fight, ev.t + 0.02).f[d];
        if (fo && fo.pos === 'ground_top' && frameAt(fight, ev.t + dur + 0.06).f[d].pos !== 'ground_top') acts[d].push({ s: ev.t + dur * 0.3, e: ev.t + dur, tech: 'top_rise', target: null, outcome: fo.gpos || 'guard', pre: true });
        break;
      }
      case 'sub_attempt': {
        const spec = ACTIONS[ev.tech] || { dur: 3 };
        const dur = ev.dur || spec.dur;
        acts[a].push({ s: ev.t, e: ev.t + dur, tech: ev.tech, target: null, outcome: ev.outcome });
        if (ev.outcome === 'tap') {
          reacts[d].push({ s: ev.t, e: ev.t + dur - 0.8, kind: 'subbed', strength: 1 });
          reacts[d].push({ s: ev.t + dur - 0.8, e: ev.t + dur + 1.2, kind: 'tap', strength: 1 });
        } else {
          reacts[d].push({ s: ev.t, e: ev.t + dur, kind: 'subbed', strength: 0.6 });
        }
        break;
      }
      case 'feint':
        acts[a].push({ s: ev.t, e: ev.t + ACTIONS.feint.dur, tech: 'feint', target: null, outcome: null });
        break;
      case 'taunt':
        acts[a].push({ s: ev.t, e: ev.t + ACTIONS.taunt.dur, tech: 'taunt', target: null, outcome: null });
        break;
      case 'grapple': {
        if (GMAINT.has(ev.tech)) {
          // v3 ground maintenance actions (never change the position): posture, pressure, tie_up, hip_escape
          acts[a].push({ s: ev.t, e: ev.t + (ev.dur || 0.8), tech: ev.tech, target: null, outcome: ev.outcome ?? 'hold' });
          if (ev.tech === 'hip_escape') reacts[d].push({ s: ev.t + (ev.dur || 0.9) * 0.25, e: ev.t + (ev.dur || 0.9), kind: 'base', strength: 0.6 });
          break;
        }
        if (ev.tech === 'sweep' && ev.outcome === 'failed') {
          const dur = ev.dur || ACTIONS.sweep.dur;
          acts[a].push({ s: ev.t, e: ev.t + dur, tech: 'sweep', target: null, outcome: 'failed' });
          reacts[d].push({ s: ev.t + dur * 0.15, e: ev.t + dur, kind: 'base', strength: 1 });
          break;
        }
      }
      // falls through
      default: {
        // v2 grapple transitions + misc moves (pass_guard, take_back, bridge_escape, backflip, ...), whatever the
        // event type is called: { type: 'pass_guard' } or { type: 'transition'|'position'|'move', tech: 'pass_guard' }
        const tech = ACTIONS[ev.type] && ACTIONS[ev.type].kind !== 'strike' ? ev.type : (ev.tech && ACTIONS[ev.tech] && ACTIONS[ev.tech].kind !== 'strike' && ACTIONS[ev.tech].kind !== 'sub' ? ev.tech : null);
        if (tech == null || a == null) break;
        const dur = ev.dur || ACTIONS[tech].dur;
        acts[a].push({ s: ev.t, e: ev.t + dur, tech, target: null, outcome: ev.outcome ?? null });
        if (tech === 'bridge_escape' && /revers|sweep|success/.test(String(ev.outcome || ''))) reacts[d].push({ s: ev.t + dur * 0.3, e: ev.t + dur, kind: 'swept', strength: 0.8 });
        break;
      }
      case 'knockdown':
        knockdowns.push(ev);
        reacts[a].push({ s: ev.t, e: ev.t + 1.1, kind: 'knockdown', strength: 1 });
        break;
      case 'stoppage': stoppage = ev; break;
      case 'fight_end': fightEnd = ev; break;
    }
  }
  for (const arr of [...acts, ...reacts]) arr.sort((x, y) => x.s - y.s);
  impacts.sort((x, y) => x.t - y.t);
  syncGroundScrambles(acts);

  // finish handling
  const res = fight.result || (fightEnd && fightEnd.result) || null;
  let finish = null;
  if (res && res.winner != null && (stoppage || ['KO', 'TKO', 'SUB'].includes(res.method))) {
    const st = stoppage ? stoppage.t : fight.duration;
    const loser = res.winner === 0 ? 1 : 0;
    finish = { t: st, winner: res.winner, loser, method: res.method, koFall: null };
    if (res.method === 'KO' || res.method === 'TKO') {
      const fl = frameAt(fight, st).f[loser];
      if (!GROUND.has(fl.pos)) {
        // the fall starts at the knockdown / last clean landed shot just before the stoppage
        let s = null;
        for (const k of knockdowns) if (k.actor === loser && k.t <= st + 0.01 && k.t >= st - 3) s = k.t;
        if (s == null) for (const im of impacts) if (im.actor === res.winner && im.outcome === 'landed' && im.t <= st + 0.01 && im.t >= st - 2) s = im.t;
        if (s == null) s = st;
        finish.koFall = res.method === 'KO' ? s : null;
        finish.downAt = s;
        const pp = frameAt(fight, Math.max(0, s - 0.05)).f[loser].pos;
        finish.prePos = (pp === 'ko' || pp === 'down') ? 'stunned' : pp;
        if (finish.koFall != null) {
          // replace any reaction overlapping the fall
          reacts[loser] = reacts[loser].filter(r => r.e <= s || r.kind !== 'knockdown');
          reacts[loser].push({ s, e: s + KO_FALL_DUR, kind: 'ko_fall', strength: 1 });
          reacts[loser].sort((x, y) => x.s - y.s);
        }
      }
    }
  }
  if (finish) {
    // a winner finishing from the top gets up before he celebrates
    const fw = frameAt(fight, finish.t).f[finish.winner];
    if (fw && fw.pos === 'ground_top') finish.rise = { s: finish.t + 0.35, e: finish.t + 1.6, gpos: fw.gpos || 'guard' };
    // R7: the finishing strike plays out (a KO somersault kick lands, rotates and lands on its feet) instead of vanishing
    // at the stoppage; the sim cut it there, so it runs to its authored end (never past the celebration)
    for (const A of acts[finish.winner]) if (A.it != null && A.s < finish.t && A.e >= finish.t - 0.05 && A.it <= finish.t + 0.05) {
      A.e = Math.min(A.s + A.L, finish.t + 1.55); A.fin = true;
    }
  }
  const idx = { acts, reacts, impacts, finish, stance, knockdowns, stoppage, result: res, gnp, path: [buildPath(fight, 0), buildPath(fight, 1)] };
  cache.set(fight, idx);
  return idx;
}

export function getIndex(fight) { return cache.get(fight) || buildIndex(fight); }

// R7: the S2 engine can run the top man's take_back / pass_guard and the bottom man's bridge_escape at the same time
// (overlapping, offset). Each body then played its own transition on its own clock with its own from/to positions: the
// top was already on the back while the bottom was still bridging from side control, then spun round late (a ~0.12 m/frame
// head whip, bodies apart). Resolve it as ONE scramble: both transitions share the union window, so gposFrom / gposTo (read
// from the frames at the window's ends) are the same for both and the two bodies move together. Pure index rewrite.
const TOP_T = new Set(['take_back', 'pass_guard']), BOT_T = new Set(['bridge_escape']);
function syncGroundScrambles(acts) {
  for (let i = 0; i < 2; i++) {
    for (const A of acts[i]) {
      if (!TOP_T.has(A.tech)) continue;
      for (const Bx of acts[1 - i]) {
        if (Bx.s >= A.e) break;
        if (!BOT_T.has(Bx.tech) || Bx.e <= A.s) continue;
        const s0 = Math.min(A.s, Bx.s), e0 = Math.max(A.e, Bx.e);
        A.s = Bx.s = s0; A.e = Bx.e = e0; A.L = Bx.L = e0 - s0; A.sync = Bx.sync = true;
      }
    }
  }
  for (const arr of acts) arr.sort((x, y) => x.s - y.s);
}

function tdDefence(ev) {
  const h = (x => x - Math.floor(x))(Math.sin(ev.t * 12.9898 + (ev.actor || 0) * 78.233) * 43758.5453);
  switch (ev.tech) {
    case 'single_leg': return h < 0.55 ? 'limp_leg' : h < 0.8 ? 'sprawl' : 'frame_off';
    case 'body_lock_trip': case 'hip_throw': return h < 0.6 ? 'whizzer' : 'frame_off';
    default: return h < 0.6 ? 'sprawl' : h < 0.85 ? 'frame_off' : 'head_down';
  }
}
function stanceAt(fight, t, i) { return frameAt(fight, t).f[i].stance || 'orthodox'; }

function frameAt(fight, t) {
  const fr = fight.frames, n = fr.length;
  const k = Math.max(0, Math.min(n - 1, Math.round(t * (fight.hz || 20))));
  return fr[k];
}

// side of the attacking limb: lead hand of an orthodox fighter is the left
function limbSide(tech, stance) {
  const limb = (ACTIONS[tech] || {}).limb || 'rear_hand';
  const lead = limb.startsWith('lead');
  const left = stance === 'southpaw' ? !lead : lead;
  return left ? 'L' : 'R';
}

function reactFor(ev, stance) {
  const tg = ev.target || 'head';
  switch (ev.outcome) {
    case 'landed': {
      if (tg === 'legs') return 'leg';
      if (tg === 'body') return 'body';
      const tech = ev.tech;
      if (tech === 'uppercut' || tech === 'knee' || tech === 'flying_knee' || tech === 'crane_kick' || tech === 'upkick' || tech === 'somersault_kick') return 'head_up';
      if (tech === 'jab' || tech === 'cross' || tech === 'superman_punch' || tech === 'teep' || tech === 'palm_strike' || tech === 'side_kick' || tech === 'axe_kick') return 'head_back';
      // ground and pound: the head bounces on the mat away from the limb (a straight punch alternates by beat)
      if (tech === 'gnp_punch') return ((Math.floor(ev.t * 7.3) & 1) ? 'head_left' : 'head_right');
      // spinning hook kick: the heel arrives from the opposite side to a roundhouse
      if (tech === 'spinning_hook_kick') return limbSide(tech, stance) === 'L' ? 'head_left' : 'head_right';
      if (tech === 'overhand') return limbSide(tech, stance) === 'L' ? 'head_right' : 'head_left';
      // hooks, elbows, head kicks, spinning backfist: the head snaps away from the limb
      return limbSide(tech, stance) === 'L' ? 'head_right' : 'head_left';
    }
    case 'blocked': case 'parried': return tg === 'head' ? 'block_high' : 'block_low';
    case 'checked': return 'check';
    case 'slipped': return 'slip';
    case 'rolled': return 'roll';
    default: return null;
  }
}

// ---------- root path: unwrapped yaw + cumulative distance (phase) per fighter ----------
const SNAP = 0.5;   // a per-frame jump above this (m) is a teleport: no spline overshoot, no walking phase
function buildPath(fight, i) {
  const fr = fight.frames, n = fr.length;
  const x = new Float32Array(n), z = new Float32Array(n), yaw = new Float64Array(n), cum = new Float64Array(n), jump = new Uint8Array(n);
  for (let k = 0; k < n; k++) {
    const F = fr[k].f[i];
    x[k] = F.x; z[k] = F.z;
    if (k === 0) yaw[k] = F.yaw;
    else { let d = F.yaw - fr[k - 1].f[i].yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); yaw[k] = yaw[k - 1] + d; }
    if (k > 0) {
      const L = Math.hypot(x[k] - x[k - 1], z[k] - z[k - 1]);
      jump[k - 1] = L > SNAP ? 1 : 0;
      cum[k] = cum[k - 1] + (L > SNAP ? 0 : L);
    }
  }
  return { x, z, yaw, cum, jump };
}

// ---------- interval lookup ----------
function active(list, t) {
  // binary search the last interval starting at or before t, then walk back (max dur ~4 s)
  let lo = 0, hi = list.length - 1, k = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (list[m].s <= t) { k = m; lo = m + 1; } else hi = m - 1; }
  for (let i = k; i >= 0 && list[i].s > t - 5; i--) if (list[i].e > t) return list[i];
  return null;
}

// ---------- frame interpolation ----------
function lerpAngle(a, b, u) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * u;
}

function interp(fight, t) {
  const fr = fight.frames, n = fr.length, hz = fight.hz || 20;
  if (t <= fr[0].t) return { a: fr[0], b: fr[0], u: 0 };
  if (t >= fr[n - 1].t) return { a: fr[n - 1], b: fr[n - 1], u: 0 };
  // frames are uniform at hz: direct index guess, then fix up (binary search fallback)
  let i = Math.floor(t * hz);
  if (!(i >= 0 && i < n - 1 && fr[i].t <= t && fr[i + 1].t > t)) {
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (fr[m].t <= t) lo = m; else hi = m; }
    i = lo;
  }
  const a = fr[i], b = fr[i + 1];
  return { a, b, u: (t - a.t) / Math.max(1e-6, b.t - a.t) };
}

function frameIdx(fight, t) {
  const fr = fight.frames, n = fr.length, hz = fight.hz || 20;
  if (t <= fr[0].t) return { i: 0, u: 0 };
  if (t >= fr[n - 1].t) return { i: Math.max(0, n - 2), u: n > 1 ? 1 : 0 };
  let i = Math.floor(t * hz);
  if (!(i >= 0 && i < n - 1 && fr[i].t <= t && fr[i + 1].t > t)) {
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (fr[m].t <= t) lo = m; else hi = m; }
    i = lo;
  }
  return { i, u: (t - fr[i].t) / Math.max(1e-6, fr[i + 1].t - fr[i].t) };
}
// uniform Catmull-Rom; at a teleport the neighbour is replaced by the segment end (no overshoot)
function cr(P, J, i, n, u) {
  const i0 = Math.max(0, i - 1), i2 = Math.min(n - 1, i + 1), i3 = Math.min(n - 1, i + 2);
  const p1 = P[i], p2 = P[i2];
  if (J[i]) return u < 1 ? p1 : p2;            // a teleport (round start) happens AT the next frame, never before it
  const p0 = J[i0] || i0 === i ? p1 : P[i0];
  const p3 = J[i2] || i3 === i2 ? p2 : P[i3];
  const u2 = u * u, u3 = u2 * u;
  return 0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3);
}
/** [from, to] fight-time span around t that contains no teleport (frame jump > SNAP) */
function segBounds(fight, path, t) {
  const J = path.jl || (path.jl = (() => { const o = []; for (let k = 0; k < path.jump.length; k++) if (path.jump[k]) o.push(k); return o; })());
  if (!J.length) return [-1e9, 1e9];
  const fr = fight.frames, { i } = frameIdx(fight, t);
  let lo = -1e9, hi = 1e9;
  for (const k of J) { if (k < i) lo = fr[k + 1].t; else { hi = fr[k].t; break; } }
  return [lo, hi];
}
function splineAt(fight, path, t) {
  const n = fight.frames.length;
  const { i, u } = frameIdx(fight, t);
  if (n < 2) return { x: path.x[0], z: path.z[0], yaw: path.yaw[0], phase: 0, i, u };
  const x = cr(path.x, path.jump, i, n, u), z = cr(path.z, path.jump, i, n, u), yaw = cr(path.yaw, path.jump, i, n, u);
  const phase = path.cum[i] + (path.cum[Math.min(n - 1, i + 1)] - path.cum[i]) * u;
  return { x, z, yaw, phase, i, u };
}

function rootAt(fight, t, i) {
  const { a, b, u } = interp(fight, t);
  const A = a.f[i], B = b.f[i];
  const path = getIndex(fight).path[i];
  const sp = splineAt(fight, path, t);
  const yaw = Math.atan2(Math.sin(sp.yaw), Math.cos(sp.yaw));
  const jmp = path.jump[sp.i] && sp.u < 1;
  return { x: sp.x, z: sp.z, yaw, phase: sp.phase, F: jmp || u < 0.5 ? A : B, A, B, u };
}

// ---------- main ----------
/**
 * sampleFight(fight, t) -> [sampleRed, sampleBlue, roots]
 * roots = [{x,z,yaw},{x,z,yaw}]; each sample also carries .root and .hp/.sta for convenience.
 */
// V5 smoothness: a standing strike is authored against ONE partner distance, the one at its impact. The sim closes
// the gap with the root during the wind-up; feeding the shrinking live distance into the pose made the authored
// lunge shrink at the same time (the reach was counted twice, then taken back: a head/torso pop around impact).
function impactDist(fight, act) {
  if (act.dImp == null) {
    const a = rootAt(fight, act.it, 0), b = rootAt(fight, act.it, 1);
    act.dImp = Math.hypot(b.x - a.x, b.z - a.z);
  }
  return act.dImp;
}
export function sampleFight(fight, t) {
  const idx = getIndex(fight);
  const r = [rootAt(fight, t, 0), rootAt(fight, t, 1)];
  const dx = r[1].x - r[0].x, dz = r[1].z - r[0].z;
  const dist = Math.sqrt(dx * dx + dz * dz);
  const out = [];
  const dt = 0.06;
  const pos2 = [], acts2 = [];
  for (let i = 0; i < 2; i++) {
    const R = r[i], F = R.F;
    // smoothed velocity: central differences of the spline at two widths, blended (kills tick jitter, keeps bursts)
    const path = idx.path[i];
    // the difference windows never straddle a teleport (round starts): clamp them to this side of it
    const [lo, hi] = segBounds(fight, path, t);
    const cl = (x) => (x < lo ? lo : x > hi ? hi : x);
    const a0t = cl(t - dt), a1t = cl(t + dt), b0t = cl(t - 2.5 * dt), b1t = cl(t + 2.5 * dt);
    const a0 = splineAt(fight, path, a0t), a1 = splineAt(fight, path, a1t);
    const b0 = splineAt(fight, path, b0t), b1 = splineAt(fight, path, b1t);
    const vx = 0.6 * (a1.x - a0.x) / Math.max(1e-3, a1t - a0t) + 0.4 * (b1.x - b0.x) / Math.max(1e-3, b1t - b0t);
    const vz = 0.6 * (a1.z - a0.z) / Math.max(1e-3, a1t - a0t) + 0.4 * (b1.z - b0.z) / Math.max(1e-3, b1t - b0t);
    const sy = Math.sin(R.yaw), cy = Math.cos(R.yaw);
    const fwd = vx * sy + vz * cy;
    const side = -vx * cy + vz * sy;     // + = toward the fighter's right
    let pos = F.pos || 'stand';
    let act = active(idx.acts[i], t);
    let rc = active(idx.reacts[i], t);
    const fin = idx.finish;
    if (fin && t >= fin.t) {
      if (!(act && act.fin && i === fin.winner)) act = null;
      if (i === fin.loser) {
        if (fin.koFall != null && t >= fin.koFall + KO_FALL_DUR) { pos = 'ko'; rc = null; }
        else if (fin.method === 'TKO' && fin.downAt != null && !GROUND.has(pos)) pos = 'down';
      } else if (fin.rise && t < fin.rise.e) {
        if (t >= fin.rise.s) act = { s: fin.rise.s, e: fin.rise.e, tech: 'top_rise', target: null, outcome: fin.rise.gpos };
      } else if (t >= fin.t + 1.6) {
        pos = 'celebrate'; rc = null; act = null;
      }
    }
    if (fin && fin.koFall != null && i === fin.loser && t >= fin.koFall && t < fin.koFall + KO_FALL_DUR) {
      rc = { s: fin.koFall, e: fin.koFall + KO_FALL_DUR, kind: 'ko_fall', strength: 1 };
      act = null; pos = fin.prePos || 'stand';
    }
    // an airborne flip has no light reacts (a leg kick 'landing' on him mid-somersault would freeze the rotation)
    if (act && (act.tech === 'somersault_kick' || act.tech === 'backflip') && rc && !['knockdown', 'ko_fall'].includes(rc.kind)) rc = null;
    const hp = F.hp || { head: 100, body: 100, legs: 100 };
    const damage = clamp(1 - (hp.head * 0.5 + hp.body * 0.3 + hp.legs * 0.2) / 100, 0, 1);
    const A = R.A, B = R.B, u = R.u;
    const guard = A.guard != null ? A.guard + ((B.guard ?? A.guard) - A.guard) * u : 0.8;
    const wobble = A.wobble != null ? A.wobble + ((B.wobble ?? A.wobble) - A.wobble) * u : 0;
    // ground sub-position (v2): passthrough, plus from/to while a transition is running
    let gpos = GROUND.has(pos) ? (F.gpos || null) : null, gposFrom = null, gposTo = null;
    if (act && GTRANS.has(act.tech)) {
      // V5: the bottom man's pos can flip mid-transition (ground_bottom -> ground_back when he gives up the back);
      // keep the start pos for the whole track (its end pose already is the new position), no mid-move re-base
      const p0 = frameAt(fight, act.s + 0.02).f[i].pos, BOT = (p) => p === 'ground_bottom' || p === 'ground_back';
      if (BOT(p0) && BOT(pos)) pos = p0;
      gposFrom = frameAt(fight, Math.max(0, act.s - 0.06)).f[i].gpos || null;
      gposTo = frameAt(fight, act.e + 0.06).f[i].gpos || gpos;
    }
    pos2.push(pos); acts2.push(act);
    // continuous ground-and-pound layers: the striker's ready rhythm, the other man's cover (0..1, smooth)
    const gEnv = (list, pre, post) => {
      let w = 0;
      let lo = 0, hi = list.length - 1, k = -1;
      while (lo <= hi) { const m = (lo + hi) >> 1; if (list[m].s <= t + pre) { k = m; lo = m + 1; } else hi = m - 1; }
      for (let j = k; j >= 0 && list[j].s > t - 6; j--) { const I = list[j]; const v = sstep(I.s - pre, I.s, t) * (1 - sstep(I.e, I.e + post, t)); if (v > w) w = v; }
      return w;
    };
    const gpTop = pos === 'ground_top' ? gEnv(idx.gnp[i], 0.45, 0.9) : 0;
    const gpBot = pos === 'ground_bottom' || pos === 'ground_back' ? gEnv(idx.gnp[1 - i], 0.3, 0.8) : 0;
    out.push({
      time: t,
      pos,
      gpos, gposFrom, gposTo,
      stance: F.stance || idx.stance[i],
      move: { fwd, side, speed: Math.hypot(vx, vz), phase: R.phase },
      // dur (s): the length u runs over (the robot's inertializer reads the new state's own velocity from it)
      action: act ? { tech: act.tech, u: clamp((t - act.s) / Math.max(1e-3, act.L ?? (act.e - act.s)), 0, 1), target: act.target, outcome: act.outcome, dur: Math.max(1e-3, act.L ?? (act.e - act.s)), def: act.def || undefined } : null,
      react: rc ? { kind: rc.kind, u: clamp((t - rc.s) / Math.max(1e-3, rc.e - rc.s), 0, 1), strength: rc.strength, to: rc.to, dur: Math.max(1e-3, rc.e - rc.s), def: rc.def || undefined } : null,
      gnp: gpTop, cover: gpBot,
      guard: clamp(guard, 0, 1),
      fatigue: clamp(1 - (F.sta ?? 100) / 100, 0, 1),
      damage,
      wobble: clamp(wobble, 0, 1),
      partnerDist: act && act.it != null && STANDING.has(pos) ? impactDist(fight, act) : dist,
      hp, sta: F.sta ?? 100,
      root: { x: R.x, z: R.z, yaw: R.yaw },
    });
  }
  out[0].partnerPos = pos2[1]; out[1].partnerPos = pos2[0];
  out[0].partnerAct = acts2[1] ? acts2[1].tech : null; out[1].partnerAct = acts2[0] ? acts2[0].tech : null;
  out[0].partnerGpos = out[1].gpos; out[1].partnerGpos = out[0].gpos;
  out[0].partner = out[1].root; out[1].partner = out[0].root;
  return [out[0], out[1], [out[0].root, out[1].root]];
}

// ---------- highlights (slow-mo replay triggers) ----------
export const SPECTACULAR = new Set(['tornado_kick', 'spinning_hook_kick', 'cage_kick', 'crane_kick', 'flying_knee', 'spinning_back_kick', 'spinning_backfist', 'axe_kick', 'superman_punch', 'backflip', 'somersault_kick']);
/**
 * highlights(fight) -> [{ from, to, kind, actor, tech, t }] sorted by time, non-overlapping.
 * kind: 'finish' | 'knockdown' | 'spectacular' | 'big' | 'slam' | 'reversal' | 'backflip'. Windows are in fight time;
 * play them at ~0.3x. Spectacular attempts are included even when they miss (that's the show).
 */
export function highlights(fight) {
  const idx = getIndex(fight), out = [];
  const add = (from, to, kind, ev, pri) => out.push({ from: Math.max(0, from), to: Math.min(fight.duration + 1.5, to), kind, actor: ev.actor ?? ev.winner ?? null, tech: ev.tech || null, t: ev.impactT ?? ev.t, pri });
  for (const ev of fight.events) {
    if (ev.type === 'strike') {
      const spec = ACTIONS[ev.tech] || { dur: 0.5, impact: 0.5 };
      const it = ev.impactT ?? ev.t + (ev.dur || spec.dur) * spec.impact;
      if (SPECTACULAR.has(ev.tech) || ev.spec) add(ev.t - 0.5, it + (ev.outcome === 'landed' ? 1.2 : 0.7), 'spectacular', ev, ev.outcome === 'landed' ? 4 : 2);
      else if (ev.big && ev.outcome === 'landed') add(ev.t - 0.6, it + 1.0, 'big', ev, 3);
    } else if (ev.type === 'knockdown') add(ev.t - 1.6, ev.t + 1.4, 'knockdown', ev, 5);
    else if (ev.type === 'takedown' && ev.outcome === 'success' && ['hip_throw', 'body_lock_trip', 'double_leg'].includes(ev.tech)) add(ev.t - 0.4, ev.t + (ev.dur || 1.1) + 0.6, 'slam', ev, 1);
    else if (ev.type === 'backflip' || (ev.tech === 'backflip' && ev.type !== 'strike')) add(ev.t - 0.5, ev.t + 1.5, 'backflip', ev, 2);
    else if ((ev.type === 'sweep' || ev.tech === 'bridge_escape' || ev.type === 'bridge_escape') && /revers|success/.test(String(ev.outcome || 'success'))) add(ev.t - 0.3, ev.t + (ev.dur || 1.1) + 0.5, 'reversal', ev, 1);
  }
  const fin = idx.finish;
  if (fin) add(fin.t - 4, fin.t + 1.5, 'finish', { actor: fin.winner, t: fin.t }, 6);
  // merge overlaps (keep the higher-priority kind)
  out.sort((a, b) => a.from - b.from);
  const res = [];
  for (const h of out) {
    const l = res[res.length - 1];
    if (l && h.from <= l.to) { l.to = Math.max(l.to, h.to); if (h.pri > l.pri) { l.kind = h.kind; l.actor = h.actor; l.tech = h.tech; l.t = h.t; l.pri = h.pri; } }
    else res.push({ ...h });
  }
  return res.map(({ pri, ...h }) => h);
}

/** impacts with impactT in (t0, t1] — used by the viewer for FX + onImpact. */
export function impactsBetween(fight, t0, t1) {
  const im = getIndex(fight).impacts;
  let lo = 0, hi = im.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (im[m].t <= t0) lo = m + 1; else hi = m; }
  const res = [];
  for (let i = lo; i < im.length && im[i].t <= t1; i++) res.push(im[i]);
  return res;
}

/** generic events with t in (t0, t1] */
export function eventsBetween(fight, t0, t1) {
  const ev = fight.events;
  let lo = 0, hi = ev.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (ev[m].t <= t0) lo = m + 1; else hi = m; }
  const res = [];
  for (let i = lo; i < ev.length && ev[i].t <= t1; i++) res.push(ev[i]);
  return res;
}

export function isGround(pos) { return GROUND.has(pos); }
export function isStanding(pos) { return STANDING.has(pos); }

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function sstep(a, b, x) { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); }
