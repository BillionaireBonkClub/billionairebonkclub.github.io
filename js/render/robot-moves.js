// AI SPORTS — v2 robot moves (ROBOT agent). See docs/CONTRACT-V2.md §B, §C, §E, §G.
// installMoves(TECH, H) adds the new techniques to the pose library and returns the new base poses:
//   ground positions per sample.gpos (top + bottom), and the backstage poses (gantry, pads_coach, shadowbox, desk_talk).
// Everything is authored ORTHODOX, facing +Z, lead = +X, in rig units (medium build ~ metres); robot-anim mirrors southpaws.
// Spectacular moves are allowed to be superhuman: it's robots.

export function installMoves(TECH, H) {
  const { ACTIONS, PI, TAU, clamp, lerp, sm, add, mul, lv, nz, frac, strikeGeom, punchStraight, roundhouse, neutral, standBase } = H;

  // monotone cubic Hermite (Fritsch-Carlson) through (X[i], Y[i]): C1, no overshoot between keys
  function monoCubic(X, Y) {
    const n = X.length, dl = [], m = new Array(n).fill(0);
    for (let i = 0; i < n - 1; i++) dl.push((Y[i + 1] - Y[i]) / (X[i + 1] - X[i]));
    for (let i = 1; i < n - 1; i++) m[i] = dl[i - 1] * dl[i] <= 0 ? 0 : (dl[i - 1] + dl[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (dl[i] === 0) { m[i] = m[i + 1] = 0; continue; }
      const a = m[i] / dl[i], b = m[i + 1] / dl[i], h = a * a + b * b;
      if (h > 9) { const tt = 3 / Math.sqrt(h); m[i] = tt * a * dl[i]; m[i + 1] = tt * b * dl[i]; }
    }
    return (u) => {
      if (u <= X[0]) return Y[0];
      if (u >= X[n - 1]) return Y[n - 1];
      let i = 0; while (i < n - 2 && u > X[i + 1]) i++;
      const h = X[i + 1] - X[i], t = (u - X[i]) / h, t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * Y[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * Y[i + 1] + (t3 - t2) * h * m[i + 1];
    };
  }

  // ---------------------------------------------------------------- rig-space helpers (full YXZ, matches applyPose)
  function rot(v, rr, inv) {
    let [x, y, z] = v, c, s;
    if (!inv) {
      c = Math.cos(rr[2]); s = Math.sin(rr[2]); [x, y] = [x * c - y * s, x * s + y * c];
      c = Math.cos(rr[0]); s = Math.sin(rr[0]); [y, z] = [y * c - z * s, y * s + z * c];
      c = Math.cos(rr[1]); s = Math.sin(rr[1]); [x, z] = [x * c + z * s, -x * s + z * c];
    } else {
      c = Math.cos(-rr[1]); s = Math.sin(-rr[1]); [x, z] = [x * c + z * s, -x * s + z * c];
      c = Math.cos(-rr[0]); s = Math.sin(-rr[0]); [y, z] = [y * c - z * s, y * s + z * c];
      c = Math.cos(-rr[2]); s = Math.sin(-rr[2]); [x, y] = [x * c - y * s, x * s + y * c];
    }
    return [x, y, z];
  }
  // root-frame point -> rig-local point for a rig rotated by rr about pivot pv and shifted by off
  const toRig = (p, rr, pv, off) => add(rot([p[0] - off[0] - pv[0], p[1] - off[1] - pv[1], p[2] - off[2] - pv[2]], rr, true), pv);
  const dirRig = (d, rr) => rot(d, rr, true);
  const look0 = { look: 0 };

  // ================================================================= STANDING: kung fu / extraordinary
  TECH.palm_strike = (B, c, a) => {
    // a cross with an open vertical palm; the other hand snaps back to the hip (kung fu pull), deep horse-ish sink
    const r = punchStraight(B, c, a, false);
    const [load, P, back] = r.parts;
    load[1] = Object.assign({}, load[1], { RH: [-0.2, 1.05, 0.02], RHp: [-0.7, -1, -0.3], RHn: [0.6, 0, 1], pel: add(B.pel, [0, -0.06, -0.02]), LH: add(B.LH, [0.02, 0.02, 0.08]) });
    P[1] = Object.assign({}, P[1], { RHn: [1, 0.3, 0], LH: [0.21, 1.04, -0.04], LHp: [0.6, -1, -0.6], LHn: [-0.5, 0, 0.6], LC: [-0.25, 0.08],
      pel: add(P[1].pel, [0, -0.05, 0]), ch: add(P[1].ch, [0.02, 0.06, 0]) });
    back[1] = Object.assign({}, back[1], { LH: lv([0.21, 1.04, -0.04], B.LH, 0.5) });
    return r;
  };

  TECH.side_kick = (B, c, a) => {
    const g = strikeGeom(c, a), D = c.D, imp = ACTIONS.side_kick.impact;
    const head = g.tg === 'head', h = head ? 1.55 : 1.16;
    const lift = head ? 0.1 : 0.03;
    const tz = D - 0.14 - (g.blk ? 0.06 : 0) + (g.miss ? 0.12 : 0);
    const hipY = 0.88 + lift, reach = c.leg * 0.97;
    const L = clamp(tz - 0.08 - Math.sqrt(Math.max(0.01, reach * reach - (h - hipY) ** 2)), 0, 0.62);
    // skip step: the rear foot slides up behind the lead foot (lifted), the lead foot holds, the rig travels forward
    const rfW = [B.RF[0] + 0.06, 0.085, B.RF[2] + 0.3 + L * 0.35], lfW = [B.LF[0], 0.085, B.LF[2]];
    const rl = (w, o, y = w[1]) => [w[0], y - o[1], w[2] - o[2]];
    const blade = [PI / 2, 0.15, -PI / 2];   // foot turned so the sole/heel faces the target
    const o1 = [0, 0, L * 0.3], o2 = [0, lift * 0.5, L * 0.6], o3 = [0, lift, L];
    const skip = { off: o1, RF: rl(rfW, o1, 0.16), RFo: [-1.2, 0.3, 0], LF: rl(lfW, o1), pr: add(B.pr, [0, -0.45, 0.05]), pel: add(B.pel, [0, -0.04, 0]),
      LH: add(B.LH, [0.02, 0.03, 0]), RH: add(B.RH, [0.02, 0.05, 0]) };
    const cham = { off: o2, RF: rl(rfW, o2), RFo: [-2.1, 0, 0], RFp: [-0.6, 0, 1],
      LF: [0.06, 0.78 - o2[1], 0.28], LFp: [0.3, 0.6, 1], LFo: blade, LFpt: 0,
      pel: add(B.pel, [0.02, 0.02, 0]), pr: [0.05, -1.3, 0.35], sp: [0.02, -0.15, 0.12], ch: [0.02, -0.1, 0.05],
      LH: [0.1, 1.45, 0.25], RH: [-0.06, 1.47, 0.12], LHp: [0.6, -1, 0], RHp: [-0.5, -1, -0.2], look: 1, lkT: [0, 1.5, D] };
    const ankle = [0.04, h - lift, tz - 0.06 - L];
    const P = { off: o3, RF: rl(rfW, o3), RFo: [-2.3, 0.25, 0], RFp: [-0.6, 0, 1],
      LF: ankle, LFp: [0, 1, 0.2], LFo: blade, LFpt: 0,
      pel: add(B.pel, [0.03, 0.03, 0]), pr: [0, -1.52, head ? 0.85 : 0.6], sp: [0, -0.05, head ? 0.25 : 0.15], ch: [0, -0.05, 0.1],
      LH: [0.12, 1.36, 0.3], RH: [-0.1, 1.42, 0.06], LHp: [0.8, -1, 0], RHp: [-0.5, -1, -0.3], LC: [0.2, 0.1], RC: [0.1, 0.15], look: 1, lkT: [0, 1.5, D] };
    const re = Object.assign({}, cham, { off: [0, lift * 0.5, L * 0.85], RF: rl(rfW, [0, lift * 0.5, L * 0.85]) });
    const down = { off: [0, 0, L * 0.6], LF: [B.LF[0], 0.1, B.LF[2] + L * 0.35], LFo: [-0.2, 0, 0], LFp: B.LFp, RF: [B.RF[0], 0.13, B.RF[2] + L * 0.2], RFo: [-0.8, 0.3, 0],
      pr: add(B.pr, [0.05, -0.2, 0]), LH: B.LH, RH: B.RH };
    return { parts: [[0.16, skip, 'io'], [0.38, cham, 'io'], [imp, P, 'in'], [0.68, re, 'out'], [0.86, down, 'io']] };
  };

  TECH.axe_kick = (B, c, a) => {
    const g = strikeGeom(c, a), D = c.D, imp = ACTIONS.axe_kick.impact;
    const tz = D - 0.12 - (g.blk ? 0.06 : 0) + (g.miss ? 0.14 : 0);
    const L = clamp(D - 0.78, 0, 0.6);
    const step = { off: [0, 0, L * 0.15], pel: add(B.pel, [0.04, -0.03, 0.04]), LF: [B.LF[0], 0.085, B.LF[2] - L * 0.15], pr: add(B.pr, [0.02, 0.15, 0]),
      RF: [B.RF[0] - 0.04, 0.13, B.RF[2] - 0.02], RFo: [-0.5, 0.4, 0] };
    // crescent up: the straight leg swings outside then over the top
    const arc = { off: [0, 0.05, L * 0.35], RF: [-0.48, 1.25, 0.3], RFp: [-1, 0.3, 0.6], RFpt: 0.6, RFo: [0, 0.4, 0],
      LF: [B.LF[0], 0.1, B.LF[2] - L * 0.35], LFo: [-0.3, 0.35, 0], pr: [-0.2, 0.25, 0.25], sp: [-0.08, 0, 0.05], LH: [0.32, 1.3, 0.18], RH: [-0.3, 1.25, 0.05] };
    const top = { off: [0, 0.12, L * 0.6], RF: [-0.06, 1.98, 0.42], RFp: [0, 0.2, 1], RFpt: 0.1, RFo: [0, -0.3, 0],
      LF: [B.LF[0], 0.13 - 0.12, B.LF[2] - L * 0.6], LFo: [-0.3, 0.45, 0], pel: add(B.pel, [-0.02, 0.04, -0.04]),
      pr: [-0.42, 0.1, 0.05], sp: [-0.12, 0, 0], ch: [-0.08, 0, 0], LH: [0.36, 1.2, 0.08], RH: [-0.36, 1.18, 0.02], look: 1, lkT: [0, 1.5, D] };
    const P = { off: [0, 0.03, L], RF: [0, 1.7 - 0.03, tz - L], RFp: [0, 0.4, 1], RFpt: 0, RFo: [0, -0.35, 0],
      LF: [B.LF[0], 0.085 - 0.03, B.LF[2] - L], LFo: [-0.3, 0.1, 0], pel: add(B.pel, [0, -0.05, 0.04]),
      pr: [0.25, 0.05, 0], sp: [0.12, 0, 0], ch: [0.1, 0, 0], LH: [0.25, 1.1, 0.12], RH: [-0.25, 1.08, 0.08], LHp: [1, -0.5, -0.5], RHp: [-1, -0.5, -0.5], look: 1, lkT: [0, 1.4, D] };
    const land = { off: [0, 0, L * 0.85], RF: [-0.1, 0.1, 0.42], RFpt: 0, RFo: [-0.2, 0, 0], RFp: [-0.2, 0, 1], LF: [B.LF[0], 0.085, B.LF[2] - L * 0.85],
      pel: add(B.pel, [0, -0.06, 0.06]), pr: add(B.pr, [0.15, 0.3, 0]), LH: B.LH, RH: B.RH };
    const back = { __rel: true, off: [0, 0, L * 0.4], RF: [B.RF[0], 0.17, B.RF[2] + 0.1], LF: [B.LF[0], 0.085, B.LF[2] - L * 0.4] };
    return { parts: [[0.14, step, 'io'], [0.3, arc, 'out'], [0.44, top, 'out'], [imp, P, 'in'], [0.76, land, 'out'], [0.9, back, 'io']] };
  };

  TECH.spinning_hook_kick = (B, c, a) => {
    const g = strikeGeom(c, a), D = c.D, imp = ACTIONS.spinning_hook_kick.impact;
    const pv = [0.1, 0, 0.22];
    const off = [0, 0.04, clamp(D - 1.35, 0, 0.3)];
    const ty = 1.62, tz = D - 0.12 + (g.miss ? 0.12 : 0) - (g.blk ? 0.06 : 0);
    const supW = [B.LF[0] + 0.02, 0.085, B.LF[2] + 0.04];    // support foot pivots in place on the floor
    const key = (th, o, extra) => { const rr = [0, th, 0]; const sf = toRig(supW, rr, pv, o); return Object.assign({ rr, pv, off: o, LF: sf, LFo: [-0.4 + th * 0.15, 0.35, 0] }, extra); };
    const ank = (w, th, o) => toRig(w, [0, th, 0], pv, o);
    const th1 = -0.5 * PI, th2 = -0.98 * PI, th3 = -1.16 * PI, thI = -1.32 * PI, th5 = -1.55 * PI, th6 = -1.86 * PI;
    const k1 = key(th1, mul(off, 0.2), { pel: add(B.pel, [0.03, -0.05, 0.03]), pr: [0.25, -0.5, 0], ch: [0.08, -0.2, 0], hd: [0.05, -0.9, 0], nk: [0, -0.5, 0], look: 0,
      RF: [-0.2, 0.25, -0.1], RFp: [0, -0.3, 1], LH: [0.12, 1.45, 0.2], RH: [-0.05, 1.46, 0.15] });
    const k2 = key(th2, mul(off, 0.6), { pel: add(B.pel, [0.02, -0.02, 0.02]), pr: [0.55, -0.45, -0.2], sp: [0.12, 0, -0.1], ch: [0.05, -0.1, 0], hd: [-0.35, -1.1, 0], nk: [-0.2, -0.6, 0], look: 0,
      RF: [-0.22, 0.8, 0.12], RFp: [-1, 0.2, 0.3], RFpt: 0.5 });
    const k3 = key(th3, off, { pr: [0.7, -0.45, -0.3], hd: [-0.45, -1.2, 0], nk: [-0.25, -0.6, 0], look: 0, RF: ank([-0.7, ty - 0.02, tz - 0.3], th3, off), RFp: dirRig([0, 1, 0], [0, th3, 0]), RFpt: 0.3, RFo: [0, -0.5, 0] });
    const P = key(thI, off, { pel: add(B.pel, [0, 0.0, 0]), pr: [0.78, -0.45, -0.3], sp: [0.12, 0, -0.1], ch: [0.04, -0.1, 0], hd: [-0.5, -1.15, 0], nk: [-0.25, -0.6, 0], look: 0,
      RF: ank([0.02, ty, tz], thI, off), RFp: dirRig([0, 1, 0], [0, thI, 0]), RFpt: 0.25, RFo: [0, -0.6, 0],
      LH: [0.2, 1.28, 0.25], RH: [-0.18, 1.32, 0.18], LHp: [1, -0.6, 0], RHp: [-1, -0.6, 0] });
    const k5 = key(th5, off, { pr: [0.55, -0.45, -0.2], look: 0, RF: ank([g.miss || g.evade ? 0.75 : 0.5, ty - 0.2, tz - 0.4], th5, off), RFpt: 0.4 });
    const k6 = key(th6, mul(off, 0.3), { pr: add(B.pr, [0.1, 0.1, 0]), look: 0.7, RF: [-0.14, 0.14, -0.18], RFpt: 0, RFo: [-0.6, 0.2, 0], RFp: B.RFp, LH: B.LH, RH: B.RH, hd: B.hd, nk: B.nk });
    return { parts: [[0.2, k1, 'io'], [0.42, k2, 'io'], [0.54, k3, 'in'], [imp, P, 'lin'], [0.73, k5, 'out'], [0.88, k6, 'io']], spin: { from: 0, to: -TAU } };
  };

  TECH.crane_kick = (B, c, a) => {
    const g = strikeGeom(c, a), D = c.D, imp = ACTIONS.crane_kick.impact;
    const JY = 0.46;
    const tz = D - 0.2 + (g.miss ? 0.12 : 0) - (g.blk ? 0.06 : 0);
    const reachH = Math.sqrt(Math.max(0.05, (c.leg * 0.95) ** 2 - (1.55 - (0.88 + JY)) ** 2));
    const L = clamp(tz - reachH - 0.05, 0.1, 0.75);
    // the crane: lead knee up, arms spread like wings, balanced on the rear foot
    const crane = { off: [0, 0.02, 0], LF: [0.1, 0.62, 0.3], LFp: [0.2, 0.3, 1], LFpt: 0.8, LFo: [0, 0.6, 0],
      RF: [B.RF[0] + 0.04, 0.085, B.RF[2] + 0.12], RFo: [-0.4, 0.1, 0], pel: [0, 0.97, 0.02], pr: [0.0, -0.15, 0], sp: [-0.04, 0.05, 0], ch: [-0.06, 0.05, 0],
      LH: [0.58, 1.72, -0.02], RH: [-0.58, 1.72, -0.02], LHp: [0.3, -0.4, -1], RHp: [-0.3, -0.4, -1], LHn: [0, -1, 0], RHn: [0, -1, 0], LC: [0.0, 0.35], RC: [0.0, 0.35], look: 1, lkT: [0, 1.5, D] };
    const load = { __rel: true, pel: [0, 0.82, 0.0], pr: [0.18, -0.1, 0], RF: [B.RF[0] + 0.04, 0.085, B.RF[2] + 0.12], LH: [0.5, 1.45, 0.0], RH: [-0.5, 1.45, 0.0] };
    const jump = { off: [0, JY * 0.8, L * 0.45], pel: [0, 0.95, 0], pr: [-0.05, -0.1, 0], RF: [-0.1, 0.42, -0.05], RFp: [0, 0.4, 1], RFpt: 0.8, LF: [0.12, 0.7, 0.32], LFpt: 0.9,
      LH: [0.45, 1.9, 0.05], RH: [-0.45, 1.9, 0.05] };
    const P = { off: [0, JY, L], pel: [0, 0.96, 0], pr: [-0.32, 0.05, 0], sp: [-0.08, 0, 0], ch: [0.05, 0, 0],
      RF: [-0.04, 1.55 - JY, tz - L], RFp: [0, 1, 0.4], RFpt: 0, RFo: [0, -0.5, 0], LF: [0.14, 0.62, -0.08], LFp: [0.2, 0.2, 1], LFpt: 1,
      LH: [0.6, 1.55, -0.1], RH: [-0.5, 1.4, -0.22], LHn: [0, -1, 0], RHn: [0, -1, 0], LHp: [0.3, -0.4, -1], RHp: [-0.3, -0.4, -1], look: 1, lkT: [0, 1.55, D] };
    const land = { off: [0, 0, L * 0.9], pel: add(B.pel, [0, -0.12, 0.02]), pr: add(B.pr, [0.2, 0, 0]), RF: [-0.12, 0.09, -0.05], RFpt: 0, LF: [B.LF[0], 0.085, B.LF[2] - 0.05], LFpt: 0,
      LH: B.LH, RH: B.RH, LHn: B.LHn, RHn: B.RHn };
    const back = { __rel: true, off: [0, 0, L * 0.5], RF: [B.RF[0], 0.16, B.RF[2] - L * 0.3], pel: B.pel, pr: B.pr };
    return { parts: [[0.16, crane, 'out'], [0.3, load, 'io'], [0.44, jump, 'out'], [imp, P, 'out'], [0.76, land, 'in'], [0.9, back, 'io']] };
  };

  TECH.tornado_kick = (B, c, a) => {
    const g = strikeGeom(c, a), D = c.D, imp = ACTIONS.tornado_kick.impact;
    const JY = 0.5;
    const h = (g.blk ? 1.55 : 1.6) - JY;
    // borrow the head-kick geometry for the strike itself, then lift it into the air and spin the whole rig 360
    const rh = roundhouse(B, c, a, false, h, { lean: 0.85, turn: 1.3, up: 0.05, reach: 0.82, pivot: 1.8, maxL: 0.55, wrap: 0.3 });
    const Pk = rh.parts[2][1];
    const L = Pk.off[2];
    const crouch = { rr: [0, 0.25 * PI, 0], off: [0, 0, L * 0.1], pel: add(B.pel, [0, -0.16, 0]), pr: [0.25, 0.3, 0], ch: [0.1, 0.2, 0], hd: [0, 0.4, 0], look: 0,
      LF: [B.LF[0] - 0.02, 0.09, B.LF[2]], RF: [B.RF[0] + 0.1, 0.15, B.RF[2] + 0.2], RFo: [0.6, 0.4, 0], LH: [0.32, 1.05, -0.2], RH: [-0.3, 1.05, -0.25] };
    const takeoff = { rr: [0, 0.7 * PI, 0], off: [0, JY * 0.45, L * 0.35], pel: add(B.pel, [0, 0.02, 0]), pr: [-0.05, 0.2, 0], hd: [0, 0.8, 0], look: 0,
      LF: [0.12, 0.55, 0.3], LFp: [0, 0.4, 1], LFpt: 0.8, RF: [-0.13, 0.2, -0.1], RFpt: 0.9, LH: [0.3, 1.75, 0.1], RH: [-0.3, 1.8, 0.05], LHp: [1, -0.3, 0], RHp: [-1, -0.3, 0] };
    const peak = { rr: [0, 1.45 * PI, 0], off: [0, JY, L * 0.7], pel: [0, 0.98, 0], pr: [0.05, 0.6, -0.2], hd: [0, 0.9, 0], look: 0,
      LF: [0.12, 0.6, 0.28], LFpt: 1, RF: [-0.18, 0.72, 0.15], RFp: [-0.4, 0.5, 1], RFpt: 0.8, LH: [0.15, 1.42, 0.22], RH: [-0.15, 1.42, 0.2] };
    const P = Object.assign({}, Pk, { rr: [0, 1.96 * PI, 0], off: [0, JY, L], LF: [0.14, 0.5, 0.02], LFp: [0.2, 0.3, 1], LFpt: 1, LFo: [0, 0.5, 0] });
    const land = { rr: [0, 2 * PI, 0], off: [0, 0, L * 0.8], pel: add(B.pel, [0, -0.16, 0.03]), pr: add(B.pr, [0.25, 0.3, 0]), look: 0.6,
      LF: [B.LF[0], 0.085, B.LF[2] - 0.05], LFpt: 0, LFo: B.LFo, RF: [-0.2, 0.1, -0.1], RFpt: 0, RFo: [-0.5, 0.2, 0], RFp: B.RFp, LH: [0.3, 1.25, 0.3], RH: [-0.3, 1.2, 0.2] };
    const settle = { __rel: true, rr: [0, 2 * PI, 0], off: [0, 0, L * 0.45], pel: B.pel, pr: B.pr, LH: B.LH, RH: B.RH, RF: [B.RF[0], 0.14, B.RF[2] - L * 0.2] };
    // R7: the spin itself is ONE C1 profile through the key angles (monotone cubic): the keyed 'lin' segments braked
    // the ~9 rad/s rotation to nothing in one frame at impact (a 0.3 m pelvis/head pop on the landing)
    const rrY = monoCubic([0, 0.14, 0.32, 0.5, imp, 0.8, 1], [B.rr ? B.rr[1] : 0, 0.25 * PI, 0.7 * PI, 1.45 * PI, 1.96 * PI, 2 * PI, 2 * PI]);
    return { parts: [[0.14, crouch, 'io'], [0.32, takeoff, 'out'], [0.5, peak, 'lin'], [imp, P, 'lin'], [0.8, land, 'in'], [0.92, settle, 'io']], spin: { from: 0, to: TAU }, rrYAt: rrY };
  };

  // Cage kick: back to the fence (local -Z ~ 0.75 m). Turn, run two steps UP the fence, spring off twisting into a
  // flying kick at the head and land back where we started (the root never moves).
  TECH.cage_kick = (B, c, a) => {
    const g = strikeGeom(c, a), D = c.D, imp = ACTIONS.cage_kick.impact;
    const FZ = -0.72;                                   // fence plane (root frame)
    const pv = [0, 0.95, 0];
    const k = (rr, off, w, extra) => {                  // w: world (root-frame) targets for the feet / hands
      const o = Object.assign({ rr, pv, off, look: 0 }, extra);
      for (const key of ['LF', 'RF', 'LH', 'RH']) if (w[key]) o[key] = toRig(w[key], rr, pv, off);
      for (const key of ['LFp', 'RFp', 'LHp', 'RHp', 'LHn', 'RHn']) if (w[key]) o[key] = dirRig(w[key], rr);
      return o;
    };
    const lf0 = [B.LF[0], 0.085, B.LF[2]];
    // 1. pivot to face the fence, first running step
    const k1 = k([0, 0.85 * PI, 0], [0, -0.02, -0.18], { LF: [0.05, 0.13, -0.05], RF: [0.1, 0.24, -0.38], RFp: [0, 0.3, -1], LFp: [0, 0, -1] },
      { pel: [0, 0.93, 0.03], pr: [0.28, 0, 0], sp: [0.1, 0, 0], ch: [0.05, 0, 0], LH: [0.2, 1.25, 0.25], RH: [-0.2, 1.3, -0.15], LFpt: 0.3, RFpt: 0.5 });
    // 2. first foot plants on the fence (sole flat on the mesh)
    const k2 = k([0, PI, 0], [0, 0.18, -0.34], { LF: [-0.08, 0.62, FZ + 0.08], LFp: [0, 0.3, -1], RF: [0.1, 0.25, -0.3], RFp: [0, 0, -1] },
      { pel: [0, 0.95, 0.02], pr: [0.05, 0, 0], sp: [0.0, 0, 0], LFo: [0, -1.15, 0], LFpt: 0, RFpt: 0.8, LH: [0.3, 1.35, 0.2], RH: [-0.3, 1.25, -0.1] });
    // 3. second step higher up the fence, body rising past vertical
    const k3 = k([-0.25, PI, 0], [0, 0.46, -0.4], { RF: [0.1, 1.12, FZ + 0.1], RFp: [0, 0.6, -1], LF: [-0.1, 0.95, -0.35], LFp: [0, 1, -0.5] },
      { pel: [0, 0.95, 0], pr: [-0.05, 0, 0], RFo: [0, -1.2, 0], RFpt: 0, LFpt: 0.6, LH: [0.38, 1.6, -0.05], RH: [-0.38, 1.65, -0.05] });
    // 4. spring off: layout back, start the twist toward the opponent, kicking leg chambers
    const k4 = k([-0.7, 1.5 * PI, 0.2], [0, 0.72, -0.22], {},
      { pel: [0, 0.95, 0], pr: [-0.05, 0.3, 0], sp: [-0.1, 0, 0], RF: [-0.18, 0.72, 0.25], RFp: [0, 0.4, 1], RFpt: 0.7, LF: [0.14, 0.55, 0.1], LFpt: 1,
        LH: [0.5, 1.55, -0.2], RH: [-0.5, 1.6, -0.2], LHp: [1, 0, -0.5], RHp: [-1, 0, -0.5] });
    // 5. impact: flying roundhouse to the head, body laid back in the air
    const offI = [0, 0.52, clamp(D - 0.98, 0.1, 0.7)];
    const rrI = [-0.38, 2 * PI - 0.1, 0.15];
    const ankW = [0.04, 1.62, D - 0.12 + (g.miss ? 0.14 : 0) - (g.blk ? 0.06 : 0)];
    const P = k(rrI, offI, { RF: ankW, RFp: [0.4, 1, 0.3] },
      { pel: [0, 0.97, 0], pr: [-0.15, 0.95, -0.55], sp: [-0.05, -0.1, 0.12], ch: [0, -0.1, 0.05], RFpt: 1, RFo: [0, 0.3, 0],
        LF: [0.18, 0.5, -0.05], LFp: [0.3, 0.2, 1], LFpt: 1, LH: [0.42, 1.25, -0.25], RH: [-0.3, 1.5, 0.15], LHp: [1, -0.3, -0.5], RHp: [-1, -0.5, 0] });
    // 6. land in a crouch, then settle into stance
    const land = { rr: [0, 2 * PI, 0], pv, off: [0, 0, offI[2] * 0.6], pel: add(B.pel, [0, -0.2, 0.02]), pr: add(B.pr, [0.3, 0.1, 0]), look: 0.7,
      LF: [B.LF[0], 0.085, B.LF[2] - 0.1], RF: [B.RF[0] + 0.04, 0.1, B.RF[2] - 0.05], LFpt: 0, RFpt: 0, LFo: B.LFo, RFo: B.RFo, LFp: B.LFp, RFp: B.RFp,
      LH: [0.25, 1.25, 0.3], RH: [-0.25, 1.2, 0.25], LHn: B.LHn, RHn: B.RHn, LHp: B.LHp, RHp: B.RHp };
    const settle = { __rel: true, off: [0, 0, offI[2] * 0.25], pel: B.pel, pr: B.pr, LH: B.LH, RH: B.RH, RF: [B.RF[0], 0.15, B.RF[2] - 0.12], LF: [lf0[0], 0.12, lf0[2] - 0.1] };
    return { parts: [[0.12, k1, 'io'], [0.27, k2, 'out'], [0.4, k3, 'io'], [0.54, k4, 'lin'], [imp, P, 'in'], [0.84, land, 'in'], [0.93, settle, 'io']], spin: { from: 0, to: TAU } };
  };

  // Backflip: the root itself travels ~1.4 m back in the frames, so the rig only rotates (full -360 pitch) and rises.
  TECH.backflip = (B, c) => {
    const pv = [0, 0.95, 0];
    const crouch = { pv, rr: [0.12, 0, 0], off: [0, 0, 0], pel: [0, 0.74, -0.02], pr: [0.35, -0.1, 0], sp: [0.1, 0, 0], ch: [0.1, 0, 0], look: 0,
      LF: [0.15, 0.085, 0.1], RF: [-0.15, 0.085, 0.02], LFo: [-0.15, 0, 0], RFo: [0.15, 0, 0], LFp: [0.3, 0, 1], RFp: [-0.3, 0, 1],
      LH: [0.26, 0.86, -0.42], RH: [-0.26, 0.86, -0.42], LHp: [0.3, 0, 1], RHp: [-0.3, 0, 1], LHn: [0, 0, -1], RHn: [0, 0, -1] };
    const take = { pv, rr: [-0.55, 0, 0], off: [0, 0.32, 0], pel: [0, 0.98, 0], pr: [-0.15, 0, 0], sp: [-0.12, 0, 0], ch: [-0.12, 0, 0], hd: [-0.3, 0, 0], look: 0,
      LF: [0.13, 0.12, 0.08], RF: [-0.13, 0.12, 0.02], LFpt: 0.9, RFpt: 0.9, LH: [0.28, 2.05, 0.0], RH: [-0.28, 2.05, 0.0], LHp: [1, 0, 0], RHp: [-1, 0, 0] };
    const tuck = { pel: [0, 0.95, 0], pr: [0.35, 0, 0], sp: [0.25, 0, 0], ch: [0.2, 0, 0], hd: [0.2, 0, 0], look: 0,
      LF: [0.13, 0.78, 0.28], RF: [-0.13, 0.78, 0.26], LFp: [0.1, 0.6, 1], RFp: [-0.1, 0.6, 1], LFpt: 0.9, RFpt: 0.9,
      LH: [0.16, 1.02, 0.44], RH: [-0.16, 1.02, 0.42], LHp: [0.8, 0, 0], RHp: [-0.8, 0, 0], LHn: [0, 1, 0], RHn: [0, 1, 0] };
    const inv1 = Object.assign({ pv, rr: [-0.95 * PI, 0, 0], off: [0, 0.78, 0] }, tuck);
    const inv2 = Object.assign({ pv, rr: [-1.5 * PI, 0, 0], off: [0, 0.62, 0] }, tuck);
    const open = { pv, rr: [-1.85 * PI, 0, 0], off: [0, 0.22, 0], pel: [0, 0.95, 0], pr: [0.1, 0, 0], sp: [0.08, 0, 0], look: 0,
      LF: [0.15, 0.25, 0.05], RF: [-0.15, 0.25, -0.02], LFpt: 0.3, RFpt: 0.3, LH: [0.4, 1.5, 0.2], RH: [-0.4, 1.5, 0.2] };
    const land = { pv, rr: [-2 * PI, 0, 0], off: [0, 0, 0], pel: [0, 0.76, -0.04], pr: [0.4, -0.2, 0], sp: [0.12, 0, 0], ch: [0.08, 0, 0], look: 0.8,
      LF: [0.16, 0.085, 0.14], RF: [-0.15, 0.085, -0.08], LFpt: 0, RFpt: 0, LFo: [-0.2, 0, 0], RFo: [-0.4, 0.1, 0],
      LH: [0.3, 1.2, 0.35], RH: [-0.3, 1.15, 0.3], LHp: [0.5, -1, 0], RHp: [-0.5, -1, 0], LHn: B.LHn, RHn: B.RHn };
    return { parts: [[0.16, crouch, 'in'], [0.27, take, 'out'], [0.45, inv1, 'lin'], [0.6, inv2, 'lin'], [0.72, open, 'lin'], [0.82, land, 'in']], spinX: -TAU };
  };

  // Somersault kick (backflip kick / flash kick, V5). A planted wind-up (sink, arms swing back), the LEAD leg swings
  // up and over to start a backward rotation, the body inverts and the TRAILING leg snaps up through the opponent's
  // face at impact; the rotation completes and he lands in stance on the take-off spot. Feet are authored in the root
  // frame, so the take-off and the landing are planted (any root travel from the sim adds on top).
  TECH.somersault_kick = (B, c, a) => {
    const SK = H.DEF('somersault_kick') || {};
    // phases from sim/actions.js: sit back 0..takeoff, airborne takeoff..land (trailing leg lands at impact), recover land..1
    const g = strikeGeom(c, a), D = c.D, imp = SK.impact ?? 0.5, tko = SK.takeoff ?? imp * 0.44, lnd = SK.land ?? imp + (1 - imp) * 0.6;
    const pv = [0, 0.95, 0];
    // the rig's backward rotation is ONE smooth profile from the sit-back to the landing (C1: no velocity break at the
    // impact or the landing), passing -IMP_RR at impact; the keys below sample it, computePose uses it in between
    const IMP_RR = 1.5, uL = tko * 0.6, vI = (imp - uL) / (lnd - uL);
    const x0 = 0.5 - Math.sin(Math.asin(1 - 2 * (IMP_RR / TAU)) / 3), q = Math.log(x0) / Math.log(vI);
    const R = (u) => { if (u <= uL) return 0; if (u >= lnd) return -TAU; const x = Math.pow((u - uL) / (lnd - uL), q); return -TAU * x * x * (3 - 2 * x); };
    const A1 = (f) => tko + (imp - tko) * f, A2 = (f) => imp + (lnd - imp) * f;
    const k = (rr, off, w, extra) => {
      const o = Object.assign({ rr, pv, off }, extra);
      for (const key of ['LF', 'RF', 'LH', 'RH']) if (w[key]) o[key] = toRig(w[key], rr, pv, off);
      for (const key of ['LFp', 'RFp', 'LHp', 'RHp']) if (w[key]) o[key] = dirRig(w[key], rr);
      return o;
    };
    const lfW = [B.LF[0], 0.085, B.LF[2]], rfW = [B.RF[0], 0.085, B.RF[2]];
    // impact: the trailing foot's instep rises through the chin. Hop forward just enough for the leg to reach.
    const ty = g.blk ? 1.52 : 1.64, tz = D - 0.1 + (g.miss || g.evade ? 0.16 : 0) - (g.blk ? 0.07 : 0);
    const JY = 0.55, reach = c.leg * 0.97;
    const fz = clamp(tz - Math.sqrt(Math.max(0.04, reach * reach - (ty - 0.95 - JY) ** 2)), -0.05, 0.62);
    const guardL = [0.3, 1.2, 0.35], guardR = [-0.3, 1.15, 0.3];
    // 1. load: sink into the legs, arms swing down and back, eyes on the target
    const load = k([R(tko * 0.72), 0, 0], [0, 0, 0], { LF: lfW, RF: rfW, LFp: [0.25, 0, 1], RFp: [-0.25, 0, 1] },
      { pel: [0, 0.78, -0.05], pr: [0.34, -0.1, 0], sp: [0.12, 0, 0], ch: [0.08, 0, 0], LFpt: 0, RFpt: 0, LFo: B.LFo, RFo: B.RFo,
        LH: [0.3, 0.9, -0.34], RH: [-0.3, 0.88, -0.38], LHp: [0.4, 0, 1], RHp: [-0.4, 0, 1], look: 1, lkT: [0, 1.5, D] });
    // 2. take-off: arms whip up, the rear foot drives off its toes, the straight lead leg swings up
    const offT = [0, 0.1, fz * 0.3];
    const take = k([R(tko), 0, 0], offT, { RF: [rfW[0], 0.13, rfW[2]], RFp: [0, 0.2, 1], LF: [0.15, 1.0, 0.48], LFp: [0, 1, 0.3] },
      { pel: [0, 0.97, 0], pr: [-0.12, 0, 0], sp: [-0.06, 0, 0], ch: [-0.06, 0, 0], RFpt: 1, LFpt: 0.6, RFo: [0, 0, 0], LFo: [0, 0, 0],
        LH: [0.3, 2.0, 0.15], RH: [-0.3, 1.98, 0.1], LHp: [1, 0, 0], RHp: [-1, 0, 0], look: 0.6, lkT: [0, 1.5, D] });
    // 3. airborne: the lead leg goes up and over the top, the trailing knee chambers under it
    const offC = [0, 0.38, fz * 0.75];
    const cham = k([R(A1(0.55)), 0, 0], offC, { LF: [0.15, 1.95, 0.4], LFp: [0, 1, 0], RF: [-0.08, 1.0, 0.32], RFp: [0, 0.4, 1] },
      { pel: [0, 0.96, 0], pr: [-0.18, 0, 0], sp: [-0.08, 0, 0], ch: [-0.06, 0, 0], LFpt: 0.8, RFpt: 0.6,
        LH: [0.52, 1.6, -0.1], RH: [-0.52, 1.58, -0.12], LHp: [1, 0, -0.5], RHp: [-1, 0, -0.5], look: 0.3, lkT: [0, 1.5, D] });
    // 4. impact: the trailing leg snaps up through the face; the lead leg is past vertical, the body half inverted
    const offI = [0, JY, fz];
    const P = k([R(imp), 0, 0], offI, { RF: [-0.04, ty, tz], RFp: [0, -0.3, 1], LF: [0.15, 2.12, -0.22], LFp: [0, 0.3, -1] },
      { pel: [0, 0.96, 0], pr: [-0.12, 0, 0], sp: [-0.05, 0, 0], ch: [-0.03, 0, 0], nk: [-0.1, 0, 0], hd: [-0.25, 0, 0], RFpt: 1, LFpt: 0.9, RFo: [0.5, 0, 0],
        LH: [0.62, 1.22, -0.16], RH: [-0.62, 1.2, -0.2], LHp: [1, -0.3, -0.5], RHp: [-1, -0.3, -0.5], look: 0 });
    // 5-7. tuck and rotate through inverted, then open up for the landing (rig-local: the rig itself rotates)
    const tuck = { pel: [0, 0.95, 0], pr: [0.35, 0, 0], sp: [0.25, 0, 0], ch: [0.2, 0, 0], nk: [0, 0, 0], hd: [0.2, 0, 0], look: 0,
      LF: [0.13, 0.76, 0.3], RF: [-0.13, 0.74, 0.32], LFp: [0.1, 0.6, 1], RFp: [-0.1, 0.6, 1], LFpt: 0.9, RFpt: 0.9, LFo: [0, 0, 0], RFo: [0, 0, 0],
      LH: [0.17, 1.02, 0.44], RH: [-0.17, 1.02, 0.42], LHp: [0.8, 0, 0], RHp: [-0.8, 0, 0] };
    const t1 = Object.assign({ pv, rr: [R(A2(0.25)), 0, 0], off: [0, 0.72, fz * 0.4 - 0.08] }, tuck);
    const t2 = Object.assign({ pv, rr: [R(A2(0.52)), 0, 0], off: [0, 0.7, -0.12] }, tuck);
    const open = { pv, rr: [R(A2(0.8)), 0, 0], off: [0, 0.36, -0.06], pel: [0, 0.95, 0], pr: [0.12, 0, 0], sp: [0.08, 0, 0], ch: [0.05, 0, 0], hd: [0.05, 0, 0], look: 0.2, lkT: [0, 1.5, D],
      LF: [B.LF[0], 0.22, B.LF[2] + 0.04], RF: [B.RF[0], 0.24, B.RF[2] - 0.02], LFpt: 0.4, RFpt: 0.4, LFp: B.LFp, RFp: B.RFp, LFo: B.LFo, RFo: B.RFo,
      LH: [0.42, 1.45, 0.2], RH: [-0.42, 1.45, 0.18], LHp: B.LHp, RHp: B.RHp };
    // 8. land in a crouch on the take-off spot, guard coming back up, then settle into stance
    const land = { pv, rr: [-TAU, 0, 0], off: [0, 0.03, 0], pel: add(B.pel, [0, -0.17, -0.03]), pr: add(B.pr, [0.18, 0, 0]), sp: add(B.sp, [0.08, 0, 0]), ch: B.ch, nk: B.nk, hd: B.hd,
      LF: [B.LF[0], 0.085, B.LF[2]], RF: [B.RF[0], 0.085, B.RF[2]], LFpt: 0, RFpt: 0, LFp: B.LFp, RFp: B.RFp, LFo: B.LFo, RFo: B.RFo,
      LH: guardL, RH: guardR, LHp: B.LHp, RHp: B.RHp, LHn: B.LHn, RHn: B.RHn, look: 0.8, lkT: [0, 1.5, D] };
    const settle = { __rel: true, rr: [-TAU, 0, 0], off: [0, 0, 0], pel: add(B.pel, [0, -0.05, 0]), pr: add(B.pr, [0.1, 0, 0]), LH: lv(guardL, B.LH, 0.6), RH: lv(guardR, B.RH, 0.6) };
    return { parts: [[tko * 0.72, load, 'io'], [tko, take, 'out'], [A1(0.55), cham, 'lin'], [imp, P, 'in'],
      [A2(0.25), t1, 'out'], [A2(0.52), t2, 'lin'], [A2(0.8), open, 'lin'], [lnd, land, 'in'], [lnd + (1 - lnd) * 0.5, settle, 'io']], spinX: -TAU, rrAt: R };
  };

  // ================================================================= GROUND
  // top fighter: partner hips at local z = D, partner head ~ z = D + 0.6 on the mat. Bottom: own hips at the root,
  // head toward -Z, top partner toward +Z.
  const headAt = (c, gp) => [0, gp === 'back' ? 0.27 : 0.24, c.D + (gp === 'back' ? 0.66 : 0.6)];

  function topBase(s, c, gp) {
    const t = s.time || 0, D = c.D;
    const br = Math.sin(t * TAU * 0.33 + c.seed), sh = nz(t * 0.7, c.seed);
    if (gp === 'guard' || !gp) return H.groundTopGuard(s, c);
    const P = neutral();
    P.LFpt = 1; P.RFpt = 1;
    if (gp === 'half') {
      P.pel = [0.05 + 0.02 * sh, 0.44 + 0.01 * br, D - 0.12];
      P.pr = [0.95, 0.25, 0.1]; P.sp = [0.2, 0, 0]; P.ch = [0.12 + 0.02 * br, 0.05, 0]; P.nk = [0.1, 0, 0]; P.hd = [0.15, 0.3, 0];
      P.LF = [0.3, 0.08, D - 0.45]; P.LFp = [0.3, -0.2, 1]; P.RF = [-0.32, 0.07, D - 0.9]; P.RFp = [-0.2, -0.6, 1];
      P.LH = [0.06, 0.22, D + 0.64]; P.LHp = [0.8, 0.4, 0]; P.LHn = [0, -1, 0];
      P.RH = [-0.32, 0.06, D + 0.22]; P.RHp = [-0.6, 0.6, -0.3]; P.RHn = [0, -1, 0];
      P.LC = [0.2, 0.0]; P.RC = [0.1, 0.0]; P.look = 0.6; P.lkT = [0, 0.25, D + 0.55];
      return P;
    }
    if (gp === 'side') {
      // perpendicular across the chest, knees by the hip and the shoulder, crossface + far underhook
      P.pel = [-0.46 + 0.01 * sh, 0.42 + 0.01 * br, D + 0.24];
      P.pr = [1.05, PI / 2, 0]; P.sp = [0.25, 0, 0]; P.ch = [0.18 + 0.02 * br, 0, 0]; P.nk = [0.1, 0.2, 0]; P.hd = [0.2, 0.3, 0];
      P.LF = [-0.82, 0.07, D - 0.02]; P.RF = [-0.82, 0.07, D + 0.5]; P.LFp = [1, -0.4, 0.1]; P.RFp = [1, -0.4, 0.1];
      P.RH = [0.18, 0.18, D + 0.66]; P.RHp = [0.3, 0.6, 1]; P.RHn = [0, -1, 0];
      P.LH = [0.34, 0.14, D + 0.05]; P.LHp = [0, 0.6, -1]; P.LHn = [0, -1, 0];
      P.LC = [0.2, 0]; P.RC = [0.2, 0]; P.look = 0.6; P.lkT = [0.3, 0.2, D + 0.3];
      return P;
    }
    if (gp === 'mount') {
      P.pel = [0.02 * sh, 0.4 + 0.01 * br, D + 0.1];
      P.pr = [0.2, 0, 0.03 * sh]; P.sp = [0.08, 0, 0]; P.ch = [0.06 + 0.02 * br, 0, 0]; P.nk = [0.15, 0, 0]; P.hd = [0.25, 0, 0];
      P.LF = [0.34, 0.07, D - 0.22]; P.RF = [-0.34, 0.07, D - 0.22]; P.LFp = [0.6, -0.4, 1]; P.RFp = [-0.6, -0.4, 1];
      P.LH = [0.14, 0.34, D + 0.42]; P.LHp = [0.7, 0.3, -1]; P.LHn = [0, -1, 0];
      P.RH = [-0.16, 0.95, D + 0.18]; P.RHp = [-0.6, -1, -0.4]; P.RHn = [0.5, 0, -0.8];
      P.LC = [0.15, 0.05]; P.RC = [0.05, 0.12]; P.look = 1; P.lkT = [0, 0.2, D + 0.6];
      return P;
    }
    // back: chest on the partner's upper back, seatbelt grip, hooks in
    P.pel = [0.01 * sh, 0.38 + 0.01 * br, D + 0.04];
    P.pr = [1.2, 0, 0.04 * sh]; P.sp = [0.12, 0, 0]; P.ch = [0.1 + 0.02 * br, 0, 0]; P.nk = [0.2, 0.2, 0]; P.hd = [0.2, 0.25, 0];
    P.LF = [0.25, 0.12, D + 0.24]; P.RF = [-0.25, 0.12, D + 0.24]; P.LFp = [1, 0.3, -0.2]; P.RFp = [-1, 0.3, -0.2];
    P.RH = [0.12, 0.34, D + 0.66]; P.RHp = [-0.6, 0.5, 0.2]; P.RHn = [-1, 0, 0];
    P.LH = [-0.1, 0.22, D + 0.5]; P.LHp = [0.8, -0.2, 0]; P.LHn = [0, 0, 1];
    P.LC = [0.25, 0]; P.RC = [0.25, 0]; P.look = 0; P.lkT = [0, 0.3, D + 0.7];
    return P;
  }

  function bottomBase(s, c, gp) {
    const t = s.time || 0, D = c.D;
    const br = Math.sin(t * TAU * 0.35 + c.seed), sq = 0.5 + 0.5 * Math.sin(t * 1.2 + c.seed), sh = nz(t * 0.8, c.seed + 2);
    if (gp === 'guard' || !gp) return H.groundBottomGuard(s, c);
    if (gp === 'back') return H.groundBackBase(s, c);
    const P = neutral();
    P.LFpt = 0; P.RFpt = 0;
    if (gp === 'half') {
      // turned onto the hip toward the top, knee shield in, the trapped leg tangled, underhook fighting
      P.pel = [0.02, 0.16, 0]; P.pr = [-1.25, 0, 0.42 + 0.04 * sh]; P.sp = [0.2, 0, 0.05]; P.ch = [0.15 + br * 0.03, 0, 0.05]; P.nk = [0.25, 0, 0]; P.hd = [0.25, 0.15, 0];
      P.LF = [0.18, 0.32, 0.48]; P.LFp = [0.2, 1, 0.6]; P.LFo = [0, 0.4, 0];
      P.RF = [-0.12, 0.1, D - 0.05]; P.RFp = [-0.6, 0.6, 0.5];
      P.LH = [0.14, 0.62, D - 0.25 + 0.03 * sq]; P.LHp = [1, 0.2, -0.2]; P.LHn = [0, -1, 0.3];
      P.RH = [-0.02, 0.58, 0.3]; P.RHp = [-1, 0, -0.3]; P.RHn = [0, 0, 1];
      P.LC = [0.25, 0.1]; P.RC = [0.2, 0.1]; P.look = 1; P.lkT = [0, 0.7, D];
      return P;
    }
    if (gp === 'side') {
      // flat on the back, the top fighter across the chest on the +X side: knees up, framing on neck + hip, head turned away
      P.pel = [0, 0.13, 0]; P.pr = [-1.42 + 0.03 * sq, 0, -0.12]; P.sp = [0.12, 0, 0]; P.ch = [0.12 + br * 0.04, 0, 0]; P.nk = [0.2, -0.3, 0]; P.hd = [0.15, -0.5, 0];
      P.LF = [0.18, 0.085, 0.5]; P.RF = [-0.2, 0.085, 0.48]; P.LFp = [0.3, 1, 0.3]; P.RFp = [-0.3, 1, 0.3];
      P.LH = [0.32, 0.44, -0.02 + 0.04 * sq]; P.LHp = [1, 0.3, -0.4]; P.LHn = [1, 0, 0];
      P.RH = [0.08, 0.5, -0.36]; P.RHp = [-0.6, 0.4, -0.6]; P.RHn = [1, 0, 0.3];
      P.LC = [0.2, 0.1]; P.RC = [0.25, 0.1]; P.look = 0;
      return P;
    }
    // mount: flat, feet planted to bridge, forearms covering the face
    P.pel = [0, 0.13, 0]; P.pr = [-1.45 + 0.03 * sq, 0, 0.04 * sh]; P.sp = [0.14, 0, 0]; P.ch = [0.16 + br * 0.04, 0, 0]; P.nk = [0.3, 0, 0]; P.hd = [0.2, 0.2 * sh, 0];
    P.LF = [0.22, 0.085, 0.46]; P.RF = [-0.22, 0.085, 0.44]; P.LFp = [0.4, 1, 0.3]; P.RFp = [-0.4, 1, 0.3];
    P.LH = [0.08, 0.5, -0.5 + 0.02 * sq]; P.RH = [-0.1, 0.52, -0.48]; P.LHp = [1, 0.2, 0.2]; P.RHp = [-1, 0.2, 0.2]; P.LHn = [0, 0.3, 1]; P.RHn = [0, 0.3, 1];
    P.LC = [0.3, 0.1]; P.RC = [0.3, 0.1]; P.look = 0;
    return P;
  }

  TECH.gnp_hammerfist = (B, c, a, E, s) => {
    const g = strikeGeom(c, a), imp = ACTIONS.gnp_hammerfist.impact;
    const hp = headAt(c, s.gpos);
    const fist = add(hp, [0.02, 0.14 + (g.blk ? 0.1 : 0) - (g.miss ? 0.05 : 0), -0.05]);
    const cock = { RH: [B.pel[0] - 0.08, B.pel[1] + 1.0, B.pel[2] + 0.12], RHp: [-0.7, -0.2, -1], RHn: [0, 0, 1], RC: [-0.3, 0.4],
      pr: add(B.pr, [-0.16, -0.12, 0]), ch: add(B.ch, [-0.1, -0.08, 0.04]), pel: add(B.pel, [0, 0.06, -0.03]) };
    const P = { RH: fist, RHp: [-0.6, 0.2, -1], RHn: [1, 0, 0], RC: [0.35, 0.05], pr: add(B.pr, [0.18, 0.1, 0]), sp: add(B.sp, [0.08, 0, 0]), ch: add(B.ch, [0.1, 0.08, 0]),
      pel: add(B.pel, [0, -0.04, 0.06]) };
    return { parts: [[imp * 0.6, cock, 'out'], [imp, P, 'in'], [imp + 0.15, { __rel: true, RH: add(fist, [0, 0.18, -0.05]) }, 'out']] };
  };

  TECH.gnp_body = (B, c, a, E, s) => {
    const g = strikeGeom(c, a), D = c.D, imp = ACTIONS.gnp_body.impact;
    const rib = [0.14, 0.32 + (g.blk ? 0.05 : 0), D + 0.26];
    const cock = { RH: [B.pel[0] - 0.25, B.pel[1] + 0.55, B.pel[2] - 0.05], RHp: [-0.6, 0, -1], RHn: [0.6, 0, -0.6], RC: [-0.2, 0.2],
      pr: add(B.pr, [-0.05, -0.3, 0]), ch: add(B.ch, [0, -0.2, 0.05]) };
    const P = { RH: rib, RHp: [-0.8, 0.3, -0.4], RHn: [0, -0.4, 1], RC: [0.4, 0.05], pr: add(B.pr, [0.15, 0.25, 0]), ch: add(B.ch, [0.08, 0.2, -0.05]), pel: add(B.pel, [0.02, -0.03, 0.05]) };
    return { parts: [[imp * 0.55, cock, 'out'], [imp, P, 'in'], [imp + 0.16, { __rel: true, RH: add(rib, [-0.05, 0.12, -0.12]) }, 'out']] };
  };

  TECH.upkick = (B, c, a) => {
    const g = strikeGeom(c, a), D = c.D, imp = ACTIONS.upkick.impact;
    const tgt = [-0.02, 1.16 + (g.miss ? 0.1 : 0), Math.max(0.05, D - 0.34)];
    const cham = { RF: [-0.1, 0.62, 0.02], RFp: [0, 1, 0.6], RFpt: 0.3, LF: [0.2, 0.085, 0.4], LFp: [0.3, 1, 0.3], LFpt: 0, pel: [0, 0.12, 0.02], pr: add(B.pr, [-0.08, 0, 0]),
      LH: [0.32, 0.12, -0.1], RH: [-0.32, 0.12, -0.12], LHp: [1, 0.3, 0], RHp: [-1, 0.3, 0] };
    const P = { RF: tgt, RFp: [0, 0.3, 1], RFpt: 0, RFo: [0, -0.4, 0], LF: [0.2, 0.085, 0.38], pel: [0, 0.34, 0.0], pr: add(B.pr, [0.18, 0, 0.05]),
      sp: add(B.sp, [0.05, 0, 0]), LH: [0.34, 0.1, -0.05], RH: [-0.34, 0.1, -0.08] };
    return { parts: [[imp * 0.6, cham, 'out'], [imp, P, 'in'], [0.75, { __rel: true, RF: [-0.1, 0.6, 0.05], pel: [0, 0.14, 0] }, 'out']] };
  };

  const NEXT = { guard: 'half', half: 'side', side: 'mount', mount: 'mount', back: 'back' };
  TECH.pass_guard = (B, c, a, E, s) => {
    const D = c.D;
    const grip = { pel: [0.0, 0.64, D - 0.42], pr: [0.55, 0, 0], sp: [0.15, 0, 0], LH: [0.22, 0.42, D + 0.12], RH: [-0.22, 0.42, D + 0.12], LHp: [0.8, 0.2, -0.5], RHp: [-0.8, 0.2, -0.5],
      LHn: [0, -1, 0], RHn: [0, -1, 0], LF: [0.22, 0.07, D - 0.75], RF: [-0.22, 0.07, D - 0.75], LFpt: 1, RFpt: 1, look: 0.5 };
    const cut = { pel: [-0.25, 0.55, D - 0.08], pr: [0.85, 0.65, 0.1], sp: [0.2, 0, 0], ch: [0.1, 0.1, 0], LF: [0.08, 0.1, D - 0.22], LFp: [1, -0.2, 0.6], RF: [-0.48, 0.07, D - 0.62],
      LH: [0.12, 0.28, D + 0.28], RH: [-0.02, 0.36, D + 0.46], look: 0.5 };
    return { parts: [[0.3, grip, 'io'], [0.62, cut, 'io']], end: E };
  };

  TECH.take_back = (B, c, a, E) => {
    const D = c.D;
    const side = { pel: [-0.3, 0.5, D + 0.02], pr: [0.9, 0.7, 0], sp: [0.2, 0, 0], LH: [0.16, 0.38, D + 0.52], RH: [-0.08, 0.44, D + 0.56], LF: [-0.5, 0.07, D - 0.35], RF: [-0.7, 0.07, D + 0.1], LFpt: 1, RFpt: 1, look: 0 };
    const climb = { pel: [-0.06, 0.46, D - 0.02], pr: [1.05, 0.2, 0], LF: [0.28, 0.25, D + 0.05], RF: [-0.32, 0.2, D + 0.1], LH: [0.12, 0.34, D + 0.62], RH: [-0.1, 0.28, D + 0.5], look: 0 };
    return { parts: [[0.35, side, 'io'], [0.7, climb, 'io']], end: E };
  };

  TECH.bridge_escape = (B, c, a, E, s) => {
    const pos = s.pos, g0 = s.gposFrom || s.gpos;   // branch on where it STARTED (gpos can flip mid-move)
    if (pos === 'ground_back' || g0 === 'back') {
      // face down: turn into the choking side, hips out, roll back to the guard
      const turn = { pel: [0.06, 0.3, 0], pr: [1.1, PI, 0.6], LF: [0.3, 0.1, 0.35], RF: [-0.15, 0.25, 0.4], LH: [0.25, 0.3, -0.5], RH: [-0.05, 0.4, -0.55], look: 0 };
      return { parts: [[0.4, turn, 'io'], [0.7, { pel: [0.1, 0.25, 0], pr: [-0.6, PI * 0.5, 1.0], LF: [0.35, 0.2, 0.3], RF: [-0.2, 0.3, 0.45], look: 0 }, 'io']], end: E };
    }
    const plant = { LF: [0.2, 0.085, 0.3], RF: [-0.2, 0.085, 0.28], LFp: [0.3, 1, 0.3], RFp: [-0.3, 1, 0.3], LFpt: 0, RFpt: 0, LH: [0.16, 0.6, -0.15], RH: [-0.16, 0.6, -0.12], look: 0 };
    const bridge = { pel: [0.05, 0.48, 0.04], pr: [-0.95, 0, 0.3], sp: [-0.15, 0, 0.1], ch: [-0.1, 0, 0], LF: [0.22, 0.085, 0.26], RF: [-0.18, 0.085, 0.24],
      LH: [0.3, 0.8, 0.1], RH: [0.05, 0.75, 0.05], LHp: [1, -0.3, 0], RHp: [-1, -0.3, 0], LHn: [0, 0, 1], RHn: [0, 0, 1], look: 0 };
    const roll = { pel: [0.12, 0.32, 0.02], pr: [-0.6, 0.3, 1.0], sp: [0.1, 0, 0.1], LF: [0.38, 0.12, 0.12], RF: [-0.1, 0.18, 0.42], LH: [0.4, 0.5, 0.25], RH: [0.15, 0.45, 0.3], look: 0 };
    // the top took the back during the bridge (he ends face down under him): no roll toward the guard, settle into it
    if (s.gposTo === 'back') return { parts: [[0.25, plant, 'io'], [ACTIONS.bridge_escape.impact, bridge, 'in']], end: E };
    return { parts: [[0.25, plant, 'io'], [ACTIONS.bridge_escape.impact, bridge, 'in'], [0.82, roll, 'io']], end: E };
  };

  // ================================================================= BACKSTAGE
  // gantry: hanging in the maintenance rig, arms a little out, systems coming online as u goes 0 -> 1
  function gantryBase(s, c) {
    const t = s.time || 0;
    const u = clamp(s.u != null ? s.u : frac(t / 30));
    const P = neutral();
    const on = sm((u - 0.15) / 0.5);            // power level
    const tw = (a, b) => Math.sin(clamp((u - a) / (b - a)) * PI);   // one-shot servo test windows
    const hum = 0.004 * Math.sin(t * 31) * on;
    P.off = [0, 0.05, 0];                         // held just off the floor by the rig
    P.pel = [0, 0.98, 0]; P.pr = [0.02 * (1 - on), 0, 0]; P.sp = [0.06 * (1 - on), 0, 0]; P.ch = [0.08 * (1 - on) - 0.03 * on, 0, 0];
    P.nk = [0.35 * (1 - on), 0.4 * tw(0.55, 0.68) - 0.4 * tw(0.66, 0.78), 0]; P.hd = [0.45 * (1 - on) - 0.08 * on + hum, 0.3 * tw(0.55, 0.68) - 0.3 * tw(0.66, 0.78), 0];
    const ax = 0.42 + 0.06 * on, ay = 0.95 + 0.12 * on;
    P.LH = [ax, ay + 0.35 * tw(0.3, 0.42), 0.05 + 0.25 * tw(0.3, 0.42)]; P.RH = [-ax, ay + 0.35 * tw(0.4, 0.52), 0.05 + 0.25 * tw(0.4, 0.52)];
    P.LHp = [0.6, -0.3, -1]; P.RHp = [-0.6, -0.3, -1]; P.LHn = [0, -1 + on, -on * 0.3]; P.RHn = [0, -1 + on, -on * 0.3];
    P.LC = [0, 0.05 + 0.1 * on]; P.RC = [0, 0.05 + 0.1 * on];
    const kn = 0.12 * tw(0.8, 0.9);
    P.LF = [0.13, 0.07 + kn, 0.04 + kn * 0.5]; P.RF = [-0.13, 0.07, 0.02]; P.LFpt = 0.25 * (1 - on); P.RFpt = 0.25 * (1 - on);
    P.LFp = [0.1, 0, 1]; P.RFp = [-0.1, 0, 1];
    P.look = 0;
    return P;
  }

  // pads coach: Thai pads on the forearms; padTarget = { tech, u } of the striker -> the pads meet the strike at impact
  const PAD = {   // coach-local (coach faces the striker): which hand, where, which way the pad faces
    jab: ['R', [-0.08, 1.55, 0.3], [0, 0, 1]], cross: ['L', [0.06, 1.55, 0.3], [0, 0, 1]], palm_strike: ['L', [0.06, 1.5, 0.3], [0, 0, 1]],
    superman_punch: ['L', [0.06, 1.58, 0.32], [0, 0, 1]], hook: ['R', [-0.24, 1.55, 0.16], [1, 0, 0.3]], rear_hook: ['L', [0.24, 1.55, 0.16], [-1, 0, 0.3]],
    overhand: ['L', [0.22, 1.6, 0.2], [-1, 0.3, 0.5]], uppercut: ['L', [0.03, 1.35, 0.26], [0, -1, 0.3]], spinning_backfist: ['L', [0.24, 1.56, 0.14], [-1, 0, 0.4]],
    elbow: ['R', [-0.16, 1.56, 0.18], [1, 0, 0.5]], knee: ['B', [0, 1.1, 0.3], [0, -0.6, 1]], flying_knee: ['B', [0, 1.3, 0.3], [0, -0.6, 1]],
    teep: ['B', [0, 1.08, 0.3], [0, 0, 1]], side_kick: ['B', [0, 1.12, 0.32], [0, 0, 1]], spinning_back_kick: ['B', [0, 1.12, 0.32], [0, 0, 1]],
    body_kick: ['B', [0.3, 1.16, 0.06], [-1, 0, 0.3]], head_kick: ['B', [0.3, 1.58, 0.06], [-1, 0, 0.3]], tornado_kick: ['B', [0.3, 1.6, 0.06], [-1, 0, 0.3]],
    cage_kick: ['B', [0.3, 1.6, 0.06], [-1, 0, 0.3]], spinning_hook_kick: ['B', [-0.3, 1.6, 0.06], [1, 0, 0.3]], crane_kick: ['B', [0, 1.55, 0.3], [0, 0, 1]],
    axe_kick: ['B', [0, 1.72, 0.3], [0, 1, 0.2]], leg_kick: ['B', [0.28, 0.85, 0.08], [-1, 0, 0.3]], calf_kick: ['B', [-0.22, 0.7, 0.1], [1, 0, 0.3]],
  };
  function padsBase(s, c) {
    const t = s.time || 0;
    const P = standBase(Object.assign({}, s, { move: null, guard: 0.9, wobble: 0, fatigue: 0 }), Object.assign({}, c, { st: H.styleParams('default') }));
    P.pr = [0.08, -0.15, 0]; P.sp = [0.06, 0.05, 0]; P.ch = [0.03, 0.08, 0];
    // idle: pads up by the face, tapping them together now and then
    const tap = Math.max(0, Math.sin(t * 2.2 + c.seed)) ** 6;
    let L = [0.18 - 0.04 * tap, 1.42, 0.3], R = [-0.18 + 0.04 * tap, 1.42, 0.3];
    let Ln = [-0.3, 0, 1], Rn = [0.3, 0, 1];
    const pt = s.padTarget;
    const def = pt && ACTIONS[pt.tech];
    if (def) {
      const sp = PAD[pt.tech] || PAD.cross;
      const flip = pt.stance === 'southpaw' ? -1 : 1;
      const imp = def.impact ?? 0.5, u = clamp(pt.u ?? 0);
      // present -> meet (push into the strike a touch) -> absorb (recoil) -> back to idle
      const pres = sm(u / Math.max(0.05, imp * 0.7)) * (1 - sm((u - imp - 0.12) / 0.3));
      const meet = Math.exp(-(((u - imp) / 0.06) ** 2));
      const rec = u > imp ? Math.exp(-((u - imp) / 0.06)) * sm((u - imp) / 0.02) : 0;
      const pos = [sp[1][0] * flip, sp[1][1], sp[1][2]], n = [sp[2][0] * flip, sp[2][1], sp[2][2]];
      const push = mul(n, -0.05 * meet + 0.08 * rec);
      const tgt = add(pos, push);
      const hands = sp[0] === 'B' ? 'B' : (flip > 0 ? sp[0] : (sp[0] === 'L' ? 'R' : 'L'));
      const gap = mul([n[2] !== 0 && Math.abs(n[2]) > 0.8 ? 1 : 0, Math.abs(n[0]) > 0.6 ? 1 : 0, 0], 0.1);
      if (hands === 'L' || hands === 'B') { L = lv(L, hands === 'B' ? add(tgt, gap) : tgt, pres); Ln = lv(Ln, n, pres); }
      if (hands === 'R' || hands === 'B') { R = lv(R, hands === 'B' ? add(tgt, mul(gap, -1)) : tgt, pres); Rn = lv(Rn, n, pres); }
      P.pel = add(P.pel, [0, -0.02 * rec, -0.03 * rec]); P.hd = add(P.hd, [0.1 * pres, 0, 0]);
    }
    P.LH = L; P.RH = R; P.LHn = Ln; P.RHn = Rn;
    P.LHp = [0.6, -1, -0.2]; P.RHp = [-0.6, -1, -0.2];
    P.LC = [0.1, 0.12]; P.RC = [0.1, 0.12];
    P.look = 1; P.lkT = [0, 1.4, c.D];
    return P;
  }

  // shadowbox: a deterministic loop of combos (from time), thrown at air with lively footwork in place
  const SHADOW = [
    ['jab', 0.12], ['cross', 0.4], ['jab', 0.1], ['jab', 0.1], ['rear_hook', 0.5], ['__slip', 0.3], ['uppercut', 0.12], ['hook', 0.6],
    ['teep', 0.45], ['jab', 0.1], ['cross', 0.12], ['body_kick', 0.7], ['__roll', 0.25], ['hook', 0.12], ['cross', 0.5],
    ['jab', 0.12], ['palm_strike', 0.4], ['side_kick', 0.6], ['elbow', 0.15], ['rear_hook', 0.55], ['head_kick', 0.9],
  ];
  let shadowTab = null;
  function shadowAt(t) {
    if (!shadowTab) {
      let acc = 0; shadowTab = [];
      for (const [tech, gap] of SHADOW) { const d = tech.startsWith('__') ? 0.45 : ACTIONS[tech].dur; shadowTab.push({ tech, s: acc, d }); acc += d + gap * 0.6; }
      shadowTab.total = acc;
    }
    const T = ((t % shadowTab.total) + shadowTab.total) % shadowTab.total;
    for (const e of shadowTab) if (T >= e.s && T < e.s + e.d) return { tech: e.tech, u: (T - e.s) / e.d };
    return null;
  }

  // desk_talk: seated at the commentary desk (seat ~0.48 m, desk top ~0.78 m, desk edge ~0.3 m in front of the root).
  // talk 0..1 drives the hands and nods; cohost = +1 (co-host on my left, +X) or -1 (on my right).
  function deskBase(s, c) {
    const t = s.time || 0, talk = clamp(s.talk ?? 0), side = s.cohost === -1 ? -1 : 1;
    const P = neutral();
    const br = Math.sin(t * TAU * 0.25 + c.seed);
    // listening: turned toward the co-host, slow nods; talking: to camera with glances, beat gestures
    const glance = sm((Math.sin(t * 0.55 + c.seed) - 0.35) / 0.4);
    const yaw = side * (0.55 * (1 - talk) + 0.4 * talk * glance);
    const nod = (1 - talk) * 0.06 * Math.max(0, Math.sin(t * 2.1 + c.seed)) + talk * 0.05 * Math.sin(t * 4.3 + c.seed);
    P.pel = [0, 0.5, -0.06]; P.pr = [-0.08, yaw * 0.15, 0]; P.sp = [0.1 + 0.03 * talk, yaw * 0.2, 0]; P.ch = [0.04 + br * 0.015, yaw * 0.25, 0.02 * talk * Math.sin(t * 1.7)];
    P.nk = [0.04 + nod * 0.5, yaw * 0.35, 0]; P.hd = [0.02 + nod, yaw * 0.6, 0.04 * talk * Math.sin(t * 1.3 + 1)];
    P.LF = [0.16, 0.085, 0.42]; P.RF = [-0.16, 0.085, 0.4]; P.LFp = [0.1, 0.2, 1]; P.RFp = [-0.1, 0.2, 1]; P.LFo = [0.15, 0, 0]; P.RFo = [-0.15, 0, 0];
    // hands: rest on the desk, gesture when talking (time-sliced: open palms, a point, a two-hand frame)
    const restL = [0.2, 0.82, 0.38], restR = [-0.2, 0.82, 0.38];
    const seg = Math.floor(t / 1.6 + c.seed), f = frac(t / 1.6 + c.seed), env = Math.sin(f * PI) * talk;
    const k = ((seg * 7919) % 4 + 4) % 4;
    const beat = 0.03 * Math.sin(t * 7.5) * talk;
    let gL = [0.22, 1.02 + beat, 0.42], gR = [-0.22, 1.0 - beat, 0.42], nL = [-0.4, 0.6, 0.7], nR = [0.4, 0.6, 0.7];
    if (k === 1) { gL = [0.28, 0.98, 0.45]; gR = restR; nL = [0, 1, 0.3]; }                     // one open palm, presenting
    if (k === 2) { gR = [-0.12, 1.08 + beat, 0.5]; gL = restL; nR = [0, 0, 1]; }                 // point toward the camera / the fight
    if (k === 3) { gL = [0.16, 1.05, 0.46]; gR = [-0.16, 1.05, 0.46]; nL = [-1, 0, 0.2]; nR = [1, 0, 0.2]; }   // two hands framing it
    P.LH = lv(restL, gL, env); P.RH = lv(restR, gR, env);
    P.LHn = lv([0, -1, 0], nL, env); P.RHn = lv([0, -1, 0], nR, env);
    P.LHp = [0.7, -0.6, -0.4]; P.RHp = [-0.7, -0.6, -0.4];
    P.LC = [0.05, 0.05]; P.RC = [0.05, 0.05];
    P.look = 0;
    return P;
  }

  // ================================================================= WALKOUT (entrance, checks, steps, gate, face-off, referee)
  const win = (u, a, b, c2, d) => sm((u - a) / (b - a)) * (1 - sm((u - c2) / (d - c2)));
  const pulse = (u, a, w) => Math.exp(-(((u - a) / w) ** 2));
  const stillFeet = (P, w = 1) => {
    P.LF = [0.14 * w, 0.085, 0.04]; P.RF = [-0.14 * w, 0.085, -0.04]; P.LFp = [0.2, 0, 1]; P.RFp = [-0.2, 0, 1];
    P.LFo = [0.12, 0, 0]; P.RFo = [-0.12, 0, 0];
  };
  /** arm overrides for the entourage / crew (sample.arms) on top of any base */
  function crewArms(P, s, c, walking) {
    const t = s.time || 0, a = s.arms;
    if (!a) return;
    if (a === 'banner') {          // both hands on a flag pole held upright in front-left; waved when standing
      const wv = walking ? 0.03 * Math.sin(t * 3.1) : 0.16 * Math.sin(t * 2.3 + c.seed);
      P.LH = [0.12 + wv, 1.66, 0.3]; P.RH = [0.08 + wv * 0.45, 1.16, 0.27];
      P.LHp = [1, -0.4, -0.4]; P.RHp = [-0.6, -1, -0.4]; P.LHn = [-1, 0, 0.1]; P.RHn = [-1, 0, 0.1];
      P.LC = [0.1, 0.18]; P.ch = add(P.ch, [0, 0.12, 0]);
    } else if (a === 'clap') {     // clapping in front of the chest
      const o = 0.5 + 0.5 * Math.sin(t * TAU * 2.1 + c.seed);
      P.LH = [0.04 + 0.09 * o, 1.24, 0.34]; P.RH = [-0.04 - 0.09 * o, 1.24, 0.34];
      P.LHp = [1, -0.6, -0.4]; P.RHp = [-1, -0.6, -0.4]; P.LHn = [-1, 0, 0.2]; P.RHn = [1, 0, 0.2];
    } else if (a === 'belt') {     // the title belt held out in front (raised overhead when standing)
      const up = walking ? 0 : sm(0.5 + 0.5 * Math.sin(t * 0.9 + c.seed));
      P.LH = [0.3, lerp(1.36, 1.95, up), lerp(0.4, 0.22, up)]; P.RH = [-0.3, lerp(1.36, 1.95, up), lerp(0.4, 0.22, up)];
      P.LHp = [1, -0.5, -0.3]; P.RHp = [-1, -0.5, -0.3]; P.LHn = [-0.3, 0, 1]; P.RHn = [0.3, 0, 1];
      P.hd = add(P.hd, [-0.1 * up, 0, 0]);
    } else if (a === 'fist') {     // one fist raised to the crowd
      const k = 0.5 + 0.5 * Math.sin(t * 2.7 + c.seed);
      P.RH = [-0.22, 1.85 + 0.12 * k, 0.12]; P.RHp = [-1, 0, -0.3]; P.RHn = [0, 0, 1];
    }
  }

  // the entrance walk: phase-driven planted feet (sample.move.phase = metres walked), swagger by style
  function walkBase(s, c) {
    const P = neutral(), t = s.time || 0;
    const v = Math.abs(s.move?.fwd || 0), vR = v / c.S;
    const tn = s.taunt || c.taunt;
    const swag = clamp(s.swag ?? 1, 0, 1.5) * (tn === 'beckon' ? 0.75 : tn === 'showboat' ? 1.15 : 1);
    const L = 1.42, beta = 0.6, A = beta * L / 2;                 // stride (rig units, full cycle), stance share
    const phase = s.move?.phase != null ? s.move.phase / c.S : t * vR;
    const ph = frac(phase / L + c.seed * 0.1);
    const mv = clamp(v / 0.35);                                   // 0 = standing still (feet set down where they are)
    const foot = (p) => {
      if (p < beta) return { o: A - 2 * A * (p / beta), h: 0, pt: 0 };
      const q = (p - beta) / (1 - beta), e = sm(q);
      return { o: -A + 2 * A * e, h: Math.sin(q * PI) * (0.09 + 0.03 * swag) * mv, pt: Math.sin(q * PI) * 0.45 * mv };
    };
    const fl = foot(ph), fr = foot(frac(ph + 0.5));
    const cs = Math.cos(ph * TAU), sn = Math.sin(ph * TAU);
    const dip = 0.5 + 0.5 * Math.cos(ph * TAU * 2);               // lowest at the double-support moments
    P.pel = [0.03 * (1 + swag * 0.6) * Math.cos((ph - 0.25) * TAU) * mv, 0.985 - 0.022 * dip * mv, 0.01];
    P.pr = [0.03, 0.12 * (0.6 + swag * 0.5) * cs * mv, -0.035 * sn * mv];
    P.sp = [-0.02 * swag, -0.07 * cs * mv, 0];
    P.ch = [-0.07 * swag, -0.13 * (0.6 + swag * 0.5) * cs * mv, 0.05 * sn * mv];
    P.nk = [-0.03 * swag, 0.04 * cs * mv, 0];
    P.hd = [-0.06 * swag + 0.02 * dip * mv, 0.28 * swag * Math.sin(t * 0.45 + c.seed) + 0.05 * cs * mv, -0.03 * sn * mv];
    P.LF = [0.115, 0.085 + fl.h, fl.o]; P.RF = [-0.115, 0.085 + fr.h, fr.o];
    P.LFo = [0.1, fl.pt * 0.6, 0]; P.RFo = [-0.1, fr.pt * 0.6, 0];
    P.LFp = [0.15, 0, 1]; P.RFp = [-0.15, 0, 1];
    // shoulders roll with the walk (bigger with swagger), arms swing opposite the legs, fists loose
    const roll = 0.08 + 0.1 * swag;
    P.LC = [0.14 * cs * mv, 0.07 + roll * Math.max(0, -cs) * mv]; P.RC = [-0.14 * cs * mv, 0.07 + roll * Math.max(0, cs) * mv];
    const ax = 0.27 + 0.05 * swag + (tn === 'wide' ? 0.05 : 0), sw = (0.16 + 0.08 * swag) * mv;
    P.LH = [ax, 0.97, 0.02 - sw * cs]; P.RH = [-ax, 0.97, 0.02 + sw * cs];
    P.LHp = [0.25, 0, -1]; P.RHp = [-0.25, 0, -1]; P.LHn = [-0.7, 0, 0.5]; P.RHn = [0.7, 0, 0.5];
    P.look = 0;
    crewArms(P, s, c, mv > 0.3);
    return P;
  }

  // a moment at the top of the aisle (sample.u 0..1): arms wide to the crowd / shoulder roll + point / point at the cage
  function swaggerBase(s, c) {
    const u = clamp(s.u ?? 0.5), t = s.time || 0, P = neutral();
    stillFeet(P, 1.15);
    const st = s.taunt || c.taunt;
    const up = win(u, 0.05, 0.3, 0.75, 0.98);
    P.pel = [0, 0.98 - 0.02 * up, 0]; P.pr = [-0.04 * up, 0, 0]; P.sp = [-0.06 * up, 0, 0];
    P.ch = [-0.12 * up, 0.15 * Math.sin(t * 1.3) * up, 0]; P.nk = [-0.05 * up, 0, 0]; P.hd = [-0.22 * up, 0.35 * Math.sin(u * PI * 2), 0];
    P.LHp = [0.4, -0.5, -1]; P.RHp = [-0.4, -0.5, -1]; P.LHn = [0, -1, 0]; P.RHn = [0, -1, 0];
    const restL = [0.27, 0.97, 0.03], restR = [-0.27, 0.97, 0.03];
    let L = restL, R = restR;
    if (st === 'wide' || st === 'default') {              // arms spread to the crowd, then a double chest pound
      const pound = Math.max(0, Math.sin(u * PI * 9)) * win(u, 0.62, 0.68, 0.88, 0.95);
      L = lv(lv(restL, [0.78, 1.72, 0.18], up), [0.12, 1.35, 0.22 - 0.05 * pound], win(u, 0.6, 0.66, 0.9, 0.97));
      R = lv(lv(restR, [-0.78, 1.72, 0.18], up), [-0.12, 1.35, 0.22 - 0.05 * pound], win(u, 0.6, 0.66, 0.9, 0.97));
      P.LHn = [0, 0.3, 1]; P.RHn = [0, 0.3, 1];
    } else if (st === 'showboat') {                       // shoulder shimmy then a glove pointed to the crowd
      const sh = Math.sin(t * 9) * win(u, 0.05, 0.15, 0.45, 0.55);
      P.LC = [0.1 * sh, 0.12 + 0.12 * sh]; P.RC = [-0.1 * sh, 0.12 - 0.12 * sh];
      R = lv(restR, [-0.45, 1.95, 0.45], win(u, 0.5, 0.62, 0.88, 0.98));
      L = lv(restL, [0.2, 1.3, 0.25], win(u, 0.05, 0.2, 0.88, 0.98));
      P.RHn = [0, 0, 1];
    } else {                                              // beckon: points at the cage, taps the chest
      L = lv(restL, [0.18, 1.48, 0.62], win(u, 0.1, 0.3, 0.55, 0.65));
      R = lv(restR, [-0.06, 1.38, 0.2], win(u, 0.55, 0.65, 0.88, 0.98));
      P.LHn = [0, 0, 1]; P.hd = [0.08 * win(u, 0.6, 0.7, 0.85, 0.95), 0, 0];
    }
    P.LH = L; P.RH = R; P.LC = P.LC[0] ? P.LC : [0.05, 0.1 + 0.1 * up]; P.RC = P.RC[0] ? P.RC : [0.05, 0.1 + 0.1 * up];
    P.look = 0;
    return P;
  }

  // the referee's glove check, fighter side: gloves held out (palms down, then turned up), sample.u 0..1
  function gloveCheckBase(s, c) {
    const u = clamp(s.u ?? 0.5), t = s.time || 0, P = neutral();
    stillFeet(P);
    const tap = 0.035 * (pulse(u, 0.32, 0.03) + pulse(u, 0.42, 0.03) + pulse(u, 0.78, 0.03) + pulse(u, 0.86, 0.03));
    const out = sm(u / 0.15);
    P.pel = [0, 0.97, -0.01]; P.pr = [0.05 * out, 0, 0]; P.sp = [0.06 * out, 0, 0]; P.ch = [0.03 + 0.01 * Math.sin(t * 1.6), 0, 0];
    P.nk = [0.12 * out, 0, 0]; P.hd = [0.22 * out, 0.05 * Math.sin(t * 0.7), 0];
    const L = [0.11, 1.17 - tap, 0.44], R = [-0.11, 1.17 - tap, 0.44];
    P.LH = lv([0.24, 0.98, 0.06], L, out); P.RH = lv([-0.24, 0.98, 0.06], R, out);
    const flip = sm((u - 0.5) / 0.14);
    P.LHn = lv([0.1, -1, 0.2], [0.1, 1, 0.2], flip); P.RHn = lv([-0.1, -1, 0.2], [-0.1, 1, 0.2], flip);
    P.LHp = [0.5, -1, -0.4]; P.RHp = [-0.5, -1, -0.4];
    P.LC = [0.08, 0.06]; P.RC = [0.08, 0.06];
    P.look = 0;
    return P;
  }

  // pat-down + chassis scan, fighter side: arms out to the sides, chin up / visor open for the scanner, a nod at the end
  function patDownBase(s, c) {
    const u = clamp(s.u ?? 0.5), t = s.time || 0, P = neutral();
    stillFeet(P, 1.1);
    const out = win(u, 0.0, 0.14, 0.84, 0.95), chin = win(u, 0.45, 0.55, 0.76, 0.84), nod = pulse(u, 0.92, 0.03);
    P.pel = [0, 0.98, 0]; P.pr = [0, 0, 0]; P.sp = [-0.02 * out, 0, 0]; P.ch = [-0.06 * out, 0.04 * Math.sin(t * 0.8), 0];
    P.nk = [-0.15 * chin + 0.12 * nod, 0, 0]; P.hd = [-0.4 * chin + 0.25 * nod, 0, 0];
    P.LH = lv([0.25, 0.97, 0.05], [0.7, 1.36, 0.06], out); P.RH = lv([-0.25, 0.97, 0.05], [-0.7, 1.36, 0.06], out);
    P.LHp = lv([0.3, 0, -1], [0.2, -1, -0.6], out); P.RHp = lv([-0.3, 0, -1], [-0.2, -1, -0.6], out);
    P.LHn = lv([-0.7, 0, 0.5], [0, -1, 0], out); P.RHn = lv([0.7, 0, 0.5], [0, -1, 0], out);
    P.LC = [0, 0.08 + 0.12 * out]; P.RC = [0, 0.08 + 0.12 * out];
    P.look = 0;
    return P;
  }

  // up the cage steps: sample.climb = steps climbed by the body (0..4, the viewer raises the root rise*climb),
  // rise/run = step size (m). Left foot lands on the odd steps, right on the even, one foot per step.
  function climbBase(s, c) {
    const P = walkBase(Object.assign({}, s, { move: { fwd: 0.9, phase: s.move?.phase }, swag: 0.25, arms: null }), c);
    // R7: s.descend = going DOWN facing away from the cage (the cornermen leaving): climb = treads descended, the treads
    // ahead are lower (same stepping, mirrored heights)
    const k = s.climb ?? 0, rise = (s.rise ?? 0.3) / c.S, run = (s.run ?? 0.36) / c.S, N = s.steps ?? 4;
    const hgt = s.descend ? (m) => rise * (N - clamp(m, 0, N)) : (m) => rise * clamp(m, 0, N), rootY = hgt(k);
    const foot = (par) => {
      const n = Math.ceil((k + 0.7 - par) / 2) * 2 + par, k0 = n - 1.5, q = clamp((k - k0) / 0.8);
      const m0 = n - 2, z0 = run * (m0 - k), z1 = run * (n - k), y0 = hgt(m0) - rootY, y1 = hgt(n) - rootY;
      if (q <= 0) return { z: z0, y: y0, pt: 0 };
      const e = sm(q);
      return { z: lerp(z0, z1, e), y: lerp(y0, y1, sm(q * 1.4)) + Math.sin(q * PI) * (0.07 + Math.max(0, y1 - y0) * 0.35), pt: Math.sin(q * PI) * 0.3 };
    };
    const fl = foot(1), fr = foot(0);
    P.LF = [0.12, 0.085 + fl.y, fl.z + 0.02]; P.RF = [-0.12, 0.085 + fr.y, fr.z + 0.02];
    P.LFo = [0.08, fl.pt, 0]; P.RFo = [-0.08, fr.pt, 0]; P.LFpt = 0; P.RFpt = 0;
    // body over the higher foot: lean in, push up off the step
    const g = 0.5 + 0.5 * Math.cos(frac(k) * TAU);
    P.pel = [0.02 * Math.sin(k * PI), 0.95 - 0.04 * g, 0.03]; P.pr = [0.14, P.pr[1] * 0.6, P.pr[2]]; P.sp = [0.06, P.sp[1], 0]; P.ch = [0.02, P.ch[1], 0];
    P.hd = [0.18, 0, 0]; P.nk = [0.08, 0, 0];
    if (s.descend) { P.pel[1] -= 0.03 * g; P.pr[0] = 0.02; P.sp[0] = 0.0; P.hd = [0.3, 0, 0]; }   // upright, eyes on the treads
    crewArms(P, s, c, true);
    return P;
  }

  // through the cage door: walking with a duck under the frame and a high step over the skirt (sample.u 0..1)
  function gateDuckBase(s, c) {
    const P = walkBase(Object.assign({}, s, { swag: 0.2 }), c);
    const u = clamp(s.u ?? 0.5), duck = win(u, 0.1, 0.35, 0.6, 0.9);
    P.pel[1] -= 0.09 * duck; P.pr[0] += 0.28 * duck; P.sp[0] += 0.2 * duck; P.ch[0] += 0.12 * duck; P.nk[0] += 0.15 * duck; P.hd[0] += 0.2 * duck;
    const hi = 1 + 1.8 * win(u, 0.15, 0.3, 0.7, 0.85);
    P.LF[1] = 0.085 + (P.LF[1] - 0.085) * hi; P.RF[1] = 0.085 + (P.RF[1] - 0.085) * hi;
    // the lead hand guides on the door frame
    P.LH = lv(P.LH, [0.45, 1.25, 0.32], duck * 0.8); P.LHn = lv(P.LHn, [1, 0, 0.3], duck);
    return P;
  }

  // the face-off: planted, hands low and ready, chin down, staring through the opponent
  function faceoffBase(s, c) {
    const t = s.time || 0, P = neutral();
    stillFeet(P, 1.05);
    const br = Math.sin(t * TAU * 0.3 + c.seed);
    P.LF[2] = 0.08; P.RF[2] = -0.06;
    P.pel = [0, 0.97, 0.02]; P.pr = [0.06, 0.02 * Math.sin(t * 0.6 + c.seed), 0]; P.sp = [0.08, 0, 0]; P.ch = [0.03 + br * 0.015, 0, 0];
    const tn = s.taunt || c.taunt;
    P.nk = [0.1, 0, 0]; P.hd = [0.06 + (tn === 'showboat' ? 0 : 0.05), 0, tn === 'showboat' ? 0.14 : 0];
    P.LH = [0.22, 1.18 + 0.01 * br, 0.26]; P.RH = [-0.22, 1.17 + 0.01 * br, 0.24];
    P.LHp = [0.6, -1, -0.3]; P.RHp = [-0.6, -1, -0.3]; P.LHn = [-0.6, 0, 0.6]; P.RHn = [0.6, 0, 0.6];
    P.LC = [0.12, 0.12 + br * 0.02]; P.RC = [0.12, 0.12 + br * 0.02];
    P.look = 1; P.lkT = [0, 1.55, c.D];
    return P;
  }

  // referee, outside the cage: gloves (inspect + taps), a pat-down of the chassis, a scanner wand sweep, a nod (sample.u 0..1)
  function refCheckBase(s, c) {
    const u = clamp(s.u ?? 0.5), t = s.time || 0, P = neutral();
    stillFeet(P, 1.05);
    const D = clamp(c.D, 0.75, 1.3);
    const g = win(u, 0.0, 0.06, 0.4, 0.47), pat = win(u, 0.42, 0.48, 0.6, 0.65), scan = win(u, 0.6, 0.65, 0.86, 0.9), ok = win(u, 0.88, 0.92, 1.1, 1.2);
    const tap = 0.07 * (pulse(u, 0.32, 0.025) + pulse(u, 0.42, 0.025)), tapUp = 0.06 * (pulse(u, 0.29, 0.03) + pulse(u, 0.39, 0.03));
    const turn = sm((u - 0.13) / 0.06) - sm((u - 0.24) / 0.06);   // turns the gloves over to look underneath
    P.pel = [0, 0.97, -0.02]; P.pr = [0.08 * (g + pat), 0, 0]; P.sp = [0.1 * (g + pat) + 0.04 * scan, 0, 0]; P.ch = [0.05, 0, 0];
    P.nk = [0.16 * (g + pat), 0, 0]; P.hd = [0.25 * g + 0.1 * pat + 0.2 * scan * (0.5 - 0.5 * Math.cos(u * 40)), 0, 0];
    const rest = [[0.24, 0.98, 0.06], [-0.24, 0.98, 0.06]];
    // gloves: under the fighter's gloves (held at ~0.44 in front of him), the right hand pats the top
    const gz = D - 0.46;
    let L = lv(rest[0], [0.13, 1.12, gz], g), R = lv(rest[1], [-0.13, 1.12 + tapUp * 2 - tap, gz], g);
    L[1] += 0.03 * turn;
    // pat-down: both hands down the fighter's flanks
    const py = lerp(1.38, 0.9, frac(clamp((u - 0.45) / 0.16) * 2)) ;
    L = lv(L, [0.3, py, D - 0.2], pat); R = lv(R, [-0.3, py, D - 0.2], pat);
    // scanner wand (right hand) sweeping down the chassis and back up, left hand on the hip
    const sv = clamp((u - 0.63) / 0.22), sy = lerp(1.75, 0.45, 0.5 - 0.5 * Math.cos(sv * TAU)), sx = 0.18 * Math.sin(sv * TAU * 2);
    R = lv(R, [-0.12 + sx, sy, D - 0.42], scan); L = lv(L, [0.3, 1.0, -0.02], scan);
    // the nod and the wave up the steps
    R = lv(R, [-0.55, 1.4, 0.3], ok); P.hd[0] += 0.22 * pulse(u, 0.93, 0.025);
    P.LH = L; P.RH = R;
    P.LHn = lv([-0.6, 0, 0.5], [0.1, 1 - 2 * turn, 0.2], g); P.RHn = lv([0.6, 0, 0.5], [0, -1, 0.1], g);
    P.LHn = lv(P.LHn, [-1, 0, 0], pat); P.RHn = lv(lv(P.RHn, [1, 0, 0], pat), [0, 0, 1], scan + ok);
    P.LHp = [0.5, -1, -0.4]; P.RHp = [-0.5, -1, -0.4];
    P.LC = [0.06, 0.06]; P.RC = [0.06, 0.06 + 0.1 * ok];
    P.look = 0;
    return P;
  }

  // referee's final instructions between the two (fighters on his left/right): beckon in, talk with the hands, touch gloves, separate
  function refInstrBase(s, c) {
    const u = clamp(s.u ?? 0.5), t = s.time || 0, P = neutral();
    stillFeet(P, 1.15);
    const inn = win(u, 0.0, 0.05, 0.18, 0.24), talk = win(u, 0.2, 0.26, 0.74, 0.8), touch = win(u, 0.76, 0.8, 0.86, 0.9), sep = win(u, 0.87, 0.91, 1.1, 1.2);
    const side = Math.sin(t * 1.25 + c.seed) > 0 ? 1 : -1, beat = 0.04 * Math.sin(t * 7.3) * talk;
    P.pel = [0, 0.97, 0]; P.pr = [0.04, 0, 0]; P.sp = [0.05, 0.1 * side * talk, 0]; P.ch = [0.02, 0.12 * side * talk, 0];
    P.nk = [0.05, 0.2 * side * talk, 0]; P.hd = [0.06 + 0.1 * touch, 0.45 * side * talk, 0];
    const curl = 0.5 + 0.5 * Math.sin(t * 6.5);
    let L = [0.24, 0.98, 0.06], R = [-0.24, 0.98, 0.06];
    L = lv(L, [0.35, 1.35, 0.3 + 0.2 * curl], inn); R = lv(R, [-0.35, 1.35, 0.3 + 0.2 * curl], inn);
    const pL = side > 0 ? 1 : 0.35, pR = side < 0 ? 1 : 0.35;
    L = lv(L, [0.25 + 0.35 * pL, 1.3 + 0.12 * pL + beat, 0.25], talk); R = lv(R, [-0.25 - 0.35 * pR, 1.3 + 0.12 * pR - beat, 0.25], talk);
    L = lv(L, [0.07, 1.32, 0.42], touch); R = lv(R, [-0.07, 1.32, 0.42], touch);
    L = lv(L, [0.72, 1.32, 0.18], sep); R = lv(R, [-0.72, 1.32, 0.18], sep);
    P.LH = L; P.RH = R;
    P.LHn = lv(lv(lv([-0.6, 0, 0.5], [0, 1, 0.4], inn + talk), [-1, 0, 0.2], touch), [1, 0, 0], sep);
    P.RHn = lv(lv(lv([0.6, 0, 0.5], [0, 1, 0.4], inn + talk), [1, 0, 0.2], touch), [-1, 0, 0], sep);
    P.LHp = [0.5, -1, -0.5]; P.RHp = [-0.5, -1, -0.5];
    P.LC = [0.08, 0.1 + 0.1 * sep]; P.RC = [0.08, 0.1 + 0.1 * sep];
    P.look = 0;
    return P;
  }

  return { topBase, bottomBase, gantryBase, padsBase, deskBase, shadowAt, NEXT,
    walkBase, swaggerBase, gloveCheckBase, patDownBase, climbBase, gateDuckBase, faceoffBase, refCheckBase, refInstrBase };
}
