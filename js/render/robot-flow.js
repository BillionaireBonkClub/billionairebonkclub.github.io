// AI SPORTS — round-3 fluency moves (ROBOT agent). Installed into the TECH table of robot-anim.js.
// v3 ground maintenance actions (posture / pressure / tie_up / hip_escape), the pounce, the top man rising with a
// stand-up, the bell choreography moves (glove touch, embrace, sit on / rise off the stool) and the continuous
// ground-and-pound layers (the top's ready rhythm between strikes, the bottom's cover).
// Every track starts on B and ends on E (or B), so they blend in and out; robot.js inertializes the rest.

/** extra actions robot-anim accepts besides sim/actions.js (pos = the positions the track starts from; end = GRAPPLE_END) */
import { ACTIONS } from '../sim/actions.js';

export const XACT = {
  posture:     { kind: 'grapple', dur: 0.8, pos: ['ground_top'] },
  pressure:    { kind: 'grapple', dur: 0.9, pos: ['ground_top'] },
  tie_up:      { kind: 'grapple', dur: 0.8, pos: ['ground_bottom', 'ground_back'] },
  hip_escape:  { kind: 'grapple', dur: 0.95, pos: ['ground_bottom', 'ground_back'] },
  pounce:      { kind: 'grapple', dur: 0.6, pos: ['stand', 'stunned'], end: 'ground_top' },
  top_rise:    { kind: 'grapple', dur: 1.0, pos: ['ground_top'], end: 'stand' },
  glove_touch: { kind: 'misc', dur: 1.4, pos: ['stand'] },
  embrace:     { kind: 'misc', dur: 2.2, pos: ['stand'] },
  sit:         { kind: 'misc', dur: 0.9, pos: ['stand'], end: 'corner' },
  rise:        { kind: 'misc', dur: 0.9, pos: ['corner'], end: 'stand' },
  warm_stretch:{ kind: 'misc', dur: 3.0, pos: ['stand'] },   // V5 cage warm-up: arms overhead, side bends, shoulder stretch
  warm_shake:  { kind: 'misc', dur: 2.2, pos: ['stand'] },   // V5 cage warm-up: shake the arms out, roll the neck
};

// V5: the somersault (backflip) kick. The SIM owns the real entry in sim/actions.js; until it is there this fallback
// (the planned shape: long wind-up, head target, lands in stance) keeps the animation + test bench working. Never
// overrides the sim's entry.
if (!ACTIONS.somersault_kick) XACT.somersault_kick = { kind: 'strike', limb: 'rear_leg', dur: 1.3, impact: 0.55, range: 1.25, target: ['head'], pos: ['stand'], sig: true, power: 1.2, stamina: 5.5 };

export function installFlow(TECH, H) {
  const { clamp, sm, add, lv, PI, nz } = H;

  // ------------------------------------------------------------ V5 pre-fight cage warm-up
  TECH.warm_stretch = (B) => {
    const up = { LH: [0.07, 2.0, 0.04], RH: [-0.07, 2.0, 0.04], LHp: [1, 0, 0], RHp: [-1, 0, 0], LHn: [0, 1, 0], RHn: [0, 1, 0],
      pel: add(B.pel, [0, 0.03, 0]), pr: [0, B.pr[1] * 0.3, 0], sp: [-0.05, 0, 0], ch: [-0.05, 0, 0], hd: [-0.12, 0, 0], look: 0 };
    const bend = (k) => Object.assign({}, up, { sp: [-0.02, 0, 0.2 * k], ch: [0, 0, 0.16 * k], pel: add(B.pel, [-0.03 * k, 0.02, 0]),
      LH: [0.07 - 0.42 * k, 1.9, 0.04], RH: [-0.07 - 0.42 * k, 1.9, 0.04] });
    const cross = { LH: [-0.26, 1.34, 0.2], RH: [-0.08, 1.3, 0.32], LHp: [0, -1, 0.3], RHp: [0, -1, -0.3], LHn: B.LHn, RHn: B.RHn,
      pr: add(B.pr, [0, 0.28, 0]), sp: B.sp, ch: B.ch, hd: B.hd, pel: B.pel, look: 0.2 };
    return { parts: [[0.16, up, 'io'], [0.3, up, 'lin'], [0.45, bend(1), 'io'], [0.62, bend(-1), 'io'], [0.74, up, 'io'], [0.9, cross, 'io']] };
  };
  TECH.warm_shake = (B, c, a, E, s) => {
    const t = s.time || 0, w = Math.sin(t * 19), w2 = Math.sin(t * 17 + 1);
    const low = { LH: [0.3 + 0.03 * w, 0.92 + 0.05 * w, 0.06], RH: [-0.3 + 0.03 * w2, 0.92 + 0.05 * w2, 0.06], LHp: [1, 0, -0.3], RHp: [-1, 0, -0.3],
      pr: add(B.pr, [0.02, 0, 0]), ch: add(B.ch, [0, 0, 0.05 * w]), look: 0 };
    const roll = Object.assign({}, low, { hd: [0.25, 0.3, 0.2], nk: [0.15, 0.2, 0.15] });
    const roll2 = Object.assign({}, low, { hd: [-0.2, -0.3, -0.2], nk: [-0.1, -0.2, -0.15] });
    return { parts: [[0.2, low, 'io'], [0.45, low, 'lin'], [0.62, roll, 'io'], [0.8, roll2, 'io']] };
  };

  // ------------------------------------------------------------ ground maintenance (v3 sim actions)
  // posture (top): sit up tall out of the bottom man's grips, hands pull free, settle back down
  TECH.posture = (B, c, a, E, s) => {
    const t = s.time || 0, sw = Math.sin(t * 5.1 + c.seed);
    const up = { pel: add(B.pel, [0, 0.12, -0.1]), pr: add(B.pr, [-0.32, 0, 0.03 * sw]), sp: add(B.sp, [-0.08, 0, 0]), ch: add(B.ch, [-0.08, 0, 0]), hd: add(B.hd, [-0.12, 0, 0]),
      LH: add(B.LH, [0.03, 0.22, -0.22]), RH: add(B.RH, [-0.02, 0.1, -0.1]), look: 1 };
    return { parts: [[0.38, up, 'io'], [0.66, { __rel: true, ch: add(up.ch, [0.03, 0, 0.02]), LH: add(up.LH, [0, -0.04, 0.04]) }, 'lin']], end: B };
  };
  // pressure (top): heavy hips, chest drops onto the bottom man, the shoulder grinds
  TECH.pressure = (B, c, a, E, s) => {
    const t = s.time || 0, g = Math.sin(t * 3.7 + c.seed);
    const heavy = { pel: add(B.pel, [0.02 * g, -0.07, 0.08]), pr: add(B.pr, [0.18, 0.04 * g, 0.03 * g]), ch: add(B.ch, [0.1, 0, 0.06 * g]), hd: add(B.hd, [0.15, 0.1 * g, 0]),
      LH: add(B.LH, [0.06, -0.05, 0.08]), RH: add(B.RH, [-0.08, -0.22, 0.2]) };
    return { parts: [[0.3, heavy, 'io'], [0.74, { __rel: true, ch: add(heavy.ch, [0.02, 0, -0.08 * g]), pel: add(heavy.pel, [-0.03 * g, 0, 0.02]) }, 'io']], end: B };
  };
  // tie_up (bottom): pull the top man's head and arms down, squeeze with the guard
  TECH.tie_up = (B, c, a, E, s) => {
    const D = c.D;
    if (s.pos === 'ground_back') {
      const fight = { LH: add(B.LH, [-0.02, 0.18, 0.08]), RH: add(B.RH, [0.02, 0.2, 0.06]), ch: add(B.ch, [0.1, 0, 0]), hd: add(B.hd, [0.2, 0, 0]) };
      return { parts: [[0.35, fight, 'io'], [0.7, { __rel: true, LH: add(fight.LH, [0, -0.06, 0.04]) }, 'lin']], end: B };
    }
    const reach = Math.min(D * 0.75, 0.56);
    const grab = { LH: [0.12, 0.84, reach], RH: [-0.12, 0.86, reach - 0.04], LHp: [1, -0.2, -0.4], RHp: [-1, -0.2, -0.4], LHn: [0, -0.4, 1], RHn: [0, -0.4, 1],
      ch: add(B.ch, [0.16, 0, 0]), hd: add(B.hd, [0.18, 0, 0]), nk: add(B.nk, [0.08, 0, 0]),
      LF: add(B.LF, [-0.03, -0.03, -0.05]), RF: add(B.RF, [0.03, -0.03, -0.05]) };
    const pull = { __rel: true, LH: [0.1, 0.66, reach - 0.18], RH: [-0.1, 0.68, reach - 0.2], ch: add(B.ch, [0.22, 0, 0]) };
    return { parts: [[0.3, grab, 'io'], [0.62, pull, 'io'], [0.8, { __rel: true }, 'lin']], end: B };
  };
  // hip_escape (bottom): frame on the hips, plant a foot, shrimp the hips out; the top man follows (outcome failed)
  TECH.hip_escape = (B, c, a, E, s) => {
    if (s.pos === 'ground_back') {
      const up = { pel: add(B.pel, [0, 0.2, 0.05]), pr: add(B.pr, [-0.25, 0, 0.1]), LH: add(B.LH, [0.03, 0.03, 0.14]), RH: add(B.RH, [-0.03, 0.03, 0.12]), LF: add(B.LF, [0, 0, -0.08]) };
      return { parts: [[0.4, up, 'io'], [0.62, { __rel: true, pr: add(up.pr, [0, 0, -0.2]) }, 'io']], end: B };
    }
    const frame = { LH: add(B.LH, [0.05, 0.08, 0.2]), RH: add(B.RH, [-0.02, 0.1, 0.22]), LF: [0.22, 0.085, 0.32], LFp: [0.3, 1, 0.3], LFpt: 0 };
    const shrimp = { off: [0.06, 0, -0.16], pel: add(B.pel, [0.05, 0.05, 0]), pr: add(B.pr, [0.1, 0, 0.5]), LF: [0.25, 0.085, 0.22], LFpt: 0, RF: [-0.1, 0.14, 0.5], RFpt: 0.5,
      LH: add(B.LH, [0.08, 0.1, 0.26]), RH: add(B.RH, [0, 0.1, 0.26]) };
    return { parts: [[0.28, frame, 'io'], [0.58, shrimp, 'io'], [0.74, { __rel: true, off: [0.03, 0, -0.08] }, 'io']], end: B };
  };

  // ------------------------------------------------------------ the pounce: a dive from standing into the top position
  TECH.pounce = (B, c, a, E) => {
    const dive = { off: [0, 0, 0.12], pel: add(B.pel, [0, -0.3, 0.1]), pr: [0.78, 0, 0], sp: [0.2, 0, 0], ch: [0.1, 0, 0], look: 0.6,
      LH: [0.2, 0.72, 0.55], RH: [-0.2, 0.78, 0.48], LHp: [0.8, -0.6, -0.2], RHp: [-0.8, -0.6, -0.2], LHn: [0, -1, 0.3], RHn: [0, -1, 0.3],
      LF: B.LF, RF: add(B.RF, [0, 0.12, -0.08]), RFpt: 0.4 };
    const land = Object.assign({}, E, { pel: add(E.pel, [0, 0.08, -0.06]), pr: add(E.pr, [0.18, 0, 0]) });
    return { parts: [[0.4, dive, 'in'], [0.76, land, 'out']], end: E };
  };

  // ------------------------------------------------------------ the top man gets up (partner stands up / after a finish)
  TECH.top_rise = (B, c, a, E) => {
    const D = c.D, pz = B.pel[2];
    const post = { pel: add(B.pel, [0, 0.12, -0.12]), pr: add(B.pr, [-0.15, 0, 0]), look: 0.6,
      LH: [0.2, 0.42, Math.max(0.15, D * 0.5)], LHp: [0.8, 0.3, -0.5], LHn: [0, -1, 0], RH: [-0.18, 0.95, 0.15],
      LF: [0.18, 0.085, Math.max(0.05, pz - 0.05)], LFp: [0.3, 0, 1], LFpt: 0 };
    const rise = { pel: [0.02, 0.76, -0.04], pr: [0.42, (E.pr[1] + B.pr[1]) * 0.5, 0], sp: [0.15, 0, 0], ch: [0.08, 0, 0], look: 1,
      LF: [0.15, 0.085, 0.2], RF: [-0.14, 0.085, -0.25], LFpt: 0, RFpt: 0, LFp: [0.3, 0, 1], RFp: [-0.5, 0, 1],
      LH: [0.16, 1.08, 0.3], RH: [-0.12, 1.12, 0.18], LHp: [0.6, -1, -0.2], RHp: [-0.6, -1, -0.2] };
    return { parts: [[0.32, post, 'io'], [0.68, rise, 'io']], end: E };
  };

  // ------------------------------------------------------------ bell choreography
  // glove touch: both gloves out to meet in the middle (the partner does the same), a beat, back to a relaxed stance
  TECH.glove_touch = (B, c, a) => {
    const D = c.D, m = Math.max(0.3, D * 0.5 - 0.07);
    const L = clamp(m - 0.52, 0, 0.35);
    const reach = { off: [0, 0, L], LH: [0.06, 1.3, m], RH: [-0.06, 1.28, m - 0.02], LHp: [0.8, -1, 0], RHp: [-0.8, -1, 0], LHn: [0, 0, 1], RHn: [0, 0, 1],
      pr: add(B.pr, [0.1, 0, 0]), ch: add(B.ch, [0.06, 0, 0]), hd: add(B.hd, [0.12, 0, 0]), look: 1 };
    return { parts: [[0.32, reach, 'io'], [0.62, { __rel: true, LH: add(reach.LH, [0, 0.01, -0.01]) }, 'lin'], [0.85, { __rel: true, off: [0, 0, L * 0.3], LH: lv(reach.LH, B.LH, 0.7), RH: lv(reach.RH, B.RH, 0.7) }, 'io']] };
  };
  // embrace: arms around the partner's shoulders, head to the side, a couple of pats on the back
  TECH.embrace = (B, c, a, E, s) => {
    const D = c.D, t = s.time || 0, pat = Math.max(0, Math.sin(t * 9)) * 0.06;
    const L = clamp(D - 0.62, 0, 0.3);
    const hug = { off: [0, 0, L], LH: [0.24, 1.42, D + 0.08], RH: [-0.2, 1.18 + pat, D + 0.1], LHp: [1, 0.2, -0.4], RHp: [-1, -0.4, -0.3], LHn: [-1, 0, 0], RHn: [1, 0, 0],
      pr: add(B.pr, [0.08, -B.pr[1] * 0.8, 0]), sp: add(B.sp, [0.03, -B.sp[1] * 0.8, 0]), ch: add(B.ch, [0.02, -B.ch[1], 0]), hd: [0.05, 0.55, 0.1], nk: [0.05, 0.25, 0], look: 0,
      LF: [0.14, 0.085, 0.12], RF: [-0.14, 0.085, -0.1], LFo: [0, 0, 0], RFo: [0, 0, 0] };
    return { parts: [[0.25, hug, 'io'], [0.75, { __rel: true, RH: [-0.2, 1.18 + pat, D + 0.1] }, 'lin']] };
  };
  // sit down on the stool (stand -> corner) and rise off it (corner -> stand)
  TECH.sit = (B, c, a, E) => {
    const lower = { pel: [0, 0.8, -0.02], pr: [0.42, 0, 0], sp: [0.12, 0, 0], ch: [0.05, 0, 0], LH: [0.22, 0.8, 0.22], RH: [-0.22, 0.8, 0.22], LHp: [0.8, -0.5, -1], RHp: [-0.8, -0.5, -1],
      LF: [0.2, 0.085, 0.25], RF: [-0.2, 0.085, 0.22], LFo: [0.2, 0, 0], RFo: [-0.2, 0, 0], look: 0.4 };
    return { parts: [[0.45, lower, 'io'], [0.78, Object.assign({}, E, { pel: add(E.pel, [0, 0.04, 0.02]), pr: add(E.pr, [0.12, 0, 0]) }), 'out']], end: E };
  };
  TECH.rise = (B, c, a, E) => {
    const push = { pel: [0, 0.62, 0.04], pr: [0.55, 0, 0], sp: [0.15, 0, 0], LH: [0.24, 0.62, 0.3], RH: [-0.24, 0.62, 0.3], LHp: [0.8, -0.5, -1], RHp: [-0.8, -0.5, -1],
      LF: [0.22, 0.085, 0.3], RF: [-0.22, 0.085, 0.26], look: 0.4 };
    const up = { pel: [0, 0.88, 0], pr: [0.25, 0, 0], LH: [0.2, 1.1, 0.25], RH: [-0.16, 1.1, 0.16], LF: [0.15, 0.085, 0.16], RF: [-0.15, 0.085, -0.12], look: 1 };
    return { parts: [[0.32, push, 'io'], [0.66, up, 'io']], end: E };
  };

  // ------------------------------------------------------------ continuous layers
  /** the top man between ground strikes: sits up a little, rear hand chambered, a steady torso rhythm (s.gnp 0..1) */
  function gnpReady(P, s, c) {
    const w = clamp(s.gnp || 0);
    if (w < 1e-3) return P;
    const t = s.time || 0, ph = t * 6.3 + c.seed, bob = Math.sin(ph), bob2 = Math.sin(ph * 0.5 + 1);
    const o = Object.assign({}, P);
    o.pel = add(P.pel, [0.015 * bob2 * w, (0.06 + 0.02 * bob) * w, -0.03 * w]);
    o.pr = add(P.pr, [(-0.1 + 0.05 * bob) * w, 0.08 * bob2 * w, 0]);
    o.ch = add(P.ch, [0.03 * bob * w, 0.06 * bob2 * w, 0]);
    o.RH = lv(P.RH, [-0.2, P.pel[1] + 0.62 + 0.04 * bob, P.pel[2] + 0.12], w);
    o.RHp = lv(P.RHp, [-0.7, 0.2, -0.7], w); o.RHn = lv(P.RHn, [0.4, 0, -0.8], w);
    o.LH = add(P.LH, [0, 0.03 * bob * w, 0]);
    return o;
  }
  /** the bottom man covers up while the strikes rain down (s.cover 0..1): forearms in front of the face, chin tucked */
  function coverUp(P, s) {
    const w = clamp(s.cover || 0);
    if (w < 1e-3) return P;
    const t = s.time || 0, sh = Math.sin(t * 4.3) * 0.02;
    const o = Object.assign({}, P);
    if (s.pos === 'ground_back' || s.gpos === 'back') {
      o.LH = lv(P.LH, [0.11, 0.24 + sh, -0.5], w); o.RH = lv(P.RH, [-0.11, 0.24 - sh, -0.5], w);
      o.LHp = lv(P.LHp, [1, -0.5, 0.3], w); o.RHp = lv(P.RHp, [-1, -0.5, 0.3], w);
    } else {
      o.LH = lv(P.LH, [0.09, 0.46 + sh, -0.4], w); o.RH = lv(P.RH, [-0.09, 0.46 - sh, -0.4], w);
      o.LHp = lv(P.LHp, [1, 0.1, 0.4], w); o.RHp = lv(P.RHp, [-1, 0.1, 0.4], w);
      o.LHn = lv(P.LHn, [0, 1, 0.2], w); o.RHn = lv(P.RHn, [0, 1, 0.2], w);
      o.hd = add(P.hd, [0.15 * w, 0, 0]); o.ch = add(P.ch, [0.05 * w, 0, 0]);
    }
    o.look = P.look * (1 - w);
    return o;
  }
  /** soft hit reactions on the ground: the head turns with the shot, the shoulders flinch, nothing pops */
  function groundReact(kind, B, s, k) {
    const sg = kind === 'head_left' ? 1 : kind === 'head_right' ? -1 : 0;
    if (kind === 'body') {
      const hit = { ch: add(B.ch, [0.12 * k, 0, 0]), sp: add(B.sp, [0.08 * k, 0, 0]), pel: add(B.pel, [0, 0.02 * k, 0]) };
      return [[0.2, hit, 'out'], [0.6, { __rel: true, ch: add(B.ch, [0.05 * k, 0, 0]) }, 'io']];
    }
    const hit = { hd: add(B.hd, [-0.12 * k, sg * 0.45 * k, -sg * 0.15 * k]), nk: add(B.nk, [-0.04 * k, sg * 0.18 * k, 0]), ch: add(B.ch, [-0.03 * k, sg * 0.08 * k, 0]),
      LH: add(B.LH, [0, -0.03 * k, 0]), RH: add(B.RH, [0, -0.03 * k, 0]) };
    return [[0.16, hit, 'out'], [0.55, { __rel: true, hd: add(B.hd, [0, sg * 0.1 * k, 0]), nk: B.nk }, 'io']];
  }
  /** transition reacts: clinch_off (push off to stance), base (top posts out vs a sweep / shrimp), pounced */
  function flowReact(kind, P, s, c, k, baseFor) {
    const u = clamp(s.react.u);
    const D = c.D;
    if (kind === 'clinch_off') {
      if (s.action) return null;
      const C = baseFor('clinch', s, Object.assign({}, c, { D: Math.min(D, 0.6) }));
      const pushP = { LH: [0.14, 1.25, Math.min(D, 0.9) * 0.7], RH: [-0.12, 1.22, Math.min(D, 0.9) * 0.65], LHn: [0, 0, 1], RHn: [0, 0, 1], LHp: [0.8, -1, 0], RHp: [-0.8, -1, 0],
        off: [0, 0, -0.06 * k], pel: add(P.pel, [0, -0.02, -0.04]), look: 1 };
      return H.track(C, P, [[0.4, pushP, 'io']], u);
    }
    if (kind === 'base') {
      const post = { LH: [0.48, 0.06, P.pel[2] + 0.1], LHp: [1, 0.4, 0], LHn: [0, -1, 0], pel: add(P.pel, [-0.05, -0.04, -0.03]), pr: add(P.pr, [0, 0, -0.12 * k]),
        RF: add(P.RF, [-0.12, 0, 0.06]), LF: add(P.LF, [0.1, 0, 0.04]) };
      return H.track(P, P, [[0.3, post, 'io'], [0.7, { __rel: true }, 'lin']], u);
    }
    if (kind === 'pounced') {
      const from = s.pos === 'ground_bottom' ? P : baseFor(s.pos === 'stand' || s.pos === 'stunned' ? 'down' : s.pos, s, c);
      const E = baseFor('ground_bottom', Object.assign({}, s, { gpos: s.react.to || 'guard' }), c);
      const brace = { pel: [0, 0.2, -0.05], pr: [-0.95, 0, 0], sp: [0.25, 0, 0], ch: [0.2, 0, 0], hd: [0.3, 0, 0], look: 0,
        LH: [0.12, 0.85, 0.15], RH: [-0.12, 0.85, 0.12], LHp: [1, -0.3, -0.3], RHp: [-1, -0.3, -0.3], LF: [0.18, 0.3, 0.45], RF: [-0.15, 0.25, 0.48] };
      return H.track(from, E, [[0.5, brace, 'io']], u);
    }
    return null;
  }
  return { gnpReady, coverUp, groundReact, flowReact };
}
