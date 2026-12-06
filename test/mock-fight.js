// Stand-in FightData generator (contract §4) for viewer development while the real engine is built.
// Circling, strikes with every outcome, a clinch, a takedown + ground work + sub attempt + stand-up,
// a knockdown in R2 and a head-kick KO finish.
import { ACTIONS } from '../js/sim/actions.js';

function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const sstep = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };

export function mockFight(seed = 7) {
  const R = rng(seed);
  const hz = 20, FIN = 92.0;
  const CL = [20, 26], TD = 33.0, GR = [TD + 1.1, 46.4], SU = 45.0, KD = 75.0, KD_END = 77.4, STUN_END = 80.5;
  const events = [];
  const ev = (o) => events.push(o);
  const roundOf = (t) => (t < 60 ? 1 : 2);

  // ---------- positions ----------
  function standPos(t) {
    const r0 = t < 60 ? 0 : 60;
    const C = [0.7 * Math.sin(t * 0.05 + 1), 0.6 * Math.cos(t * 0.037)];
    const phi = (t - r0) * 0.16 + 0.35 * Math.sin(t * 0.3);
    let d = 1.55 + 0.45 * Math.sin(t * 0.73) + 0.2 * Math.sin(t * 2.1);
    const k = sstep(r0, r0 + 4, t);
    const C2 = [C[0] * k, C[1] * k];
    d = 6 * (1 - k) + d * k;
    const ph = phi * k;
    if (t >= CL[0] && t < CL[1]) d = 0.55 + (d - 0.55) * (1 - sstep(CL[0], CL[0] + 0.6, t)) + (d - 0.55) * sstep(CL[1] - 0.4, CL[1], t);
    if (t >= KD && t < STUN_END) d = Math.max(d, 1.9);
    const s = Math.sin(ph), c = Math.cos(ph);
    return [[C2[0] - s * d / 2, C2[1] - c * d / 2], [C2[0] + s * d / 2, C2[1] + c * d / 2]];
  }

  const frames = [];
  const n = Math.round(FIN * hz) + 1;
  for (let i = 0; i < n; i++) {
    const t = i / hz;
    let P = standPos(t), pos = ['stand', 'stand'];
    let yaw;
    if (t >= CL[0] + 0.5 && t < CL[1]) pos = ['clinch', 'clinch'];
    if (t >= GR[0] && t < GR[1]) {
      const by = Math.atan2(-1, 0.2) + 0.2 * Math.sin(t * 0.4);        // bottom fighter (blue) yaw
      const B = [0.4, 0.8];
      P = [[B[0] + Math.sin(by) * 0.55, B[1] + Math.cos(by) * 0.55], B];
      pos = ['ground_top', 'ground_bottom'];
      yaw = [by + Math.PI, by];
    }
    if (t >= KD && t < KD_END) pos[0] = 'down';
    else if (t >= KD_END && t < STUN_END) pos[0] = 'stunned';
    if (t >= FIN) pos[0] = 'ko';
    if (!yaw) {
      const dx = P[1][0] - P[0][0], dz = P[1][1] - P[0][1];
      const y0 = Math.atan2(dx, dz);
      yaw = [y0, y0 + Math.PI];
    }
    const prog = t / FIN;
    const f = [0, 1].map(j => ({
      x: P[j][0], z: P[j][1], yaw: yaw[j], pos: pos[j],
      hp: { head: 100 - prog * (j ? 35 : 80), body: 100 - prog * (j ? 25 : 40), legs: 100 - prog * 30 },
      sta: 100 - prog * (j ? 45 : 60) + 10 * Math.sin(t * 0.2),
      stance: j ? 'southpaw' : 'orthodox',
      guard: pos[j] === 'stand' ? 0.85 - prog * 0.3 : 0.4,
      wobble: (t >= KD && t < STUN_END && j === 0) ? 0.85 * (1 - (t - KD) / (STUN_END - KD)) : 0,
    }));
    frames.push({ t: +t.toFixed(3), f });
  }

  // ---------- events ----------
  ev({ t: 0, round: 1, type: 'round_start' });
  const standTechs = ['jab', 'jab', 'cross', 'hook', 'rear_hook', 'uppercut', 'overhand', 'leg_kick', 'calf_kick', 'body_kick', 'teep', 'head_kick', 'spinning_backfist', 'superman_punch'];
  const clinchTechs = ['knee', 'knee', 'elbow', 'uppercut'];
  const outs = ['landed', 'landed', 'landed', 'blocked', 'blocked', 'slipped', 'rolled', 'missed', 'missed', 'parried'];
  function strike(t, actor, tech, outcome, big = false, target = null) {
    const A = ACTIONS[tech];
    target = target || A.target[Math.floor(R() * A.target.length)];
    if (outcome === 'rolled' && target !== 'head') outcome = 'blocked';
    if (target === 'legs' && outcome === 'blocked') outcome = 'checked';
    ev({ t: +t.toFixed(3), round: roundOf(t), type: 'strike', actor, tech, target, dur: A.dur, impactT: +(t + A.dur * A.impact).toFixed(3), outcome, dmg: outcome === 'landed' ? (big ? 22 : 4 + R() * 9) : 0.5, big, counter: R() < 0.2, combo: 0 });
  }
  let t = 4.2;
  while (t < FIN - 1.5) {
    const inCl = t >= CL[0] + 0.6 && t < CL[1] - 0.6;
    const inGr = t >= GR[0] + 0.5 && t < SU - 0.5;
    const blocked = (t > CL[0] - 1 && t < CL[0] + 0.6) || (t > TD - 1.4 && t < GR[0] + 0.5) || (t > SU - 0.6 && t < GR[1] + 0.6)
      || (t > 58.5 && t < 64.5) || (t > KD - 1.2 && t < KD_END + 0.5);
    if (!blocked) {
      if (inGr) { strike(t, 0, R() < 0.6 ? 'gnp_punch' : 'gnp_elbow', R() < 0.55 ? 'landed' : 'blocked'); t += 0.9 + R() * 0.8; continue; }
      const actor = R() < 0.5 ? 0 : 1;
      const list = inCl ? clinchTechs : standTechs;
      const tech = list[Math.floor(R() * list.length)];
      const out = outs[Math.floor(R() * outs.length)];
      const big = out === 'landed' && (ACTIONS[tech].power || 0) >= 0.75 && R() < 0.35;
      strike(t, actor, tech, out, big);
      // short combos
      if (!inCl && R() < 0.4) { strike(t + ACTIONS[tech].dur * 0.8, actor, 'cross', outs[Math.floor(R() * outs.length)]); t += ACTIONS[tech].dur; }
    }
    if (!inCl && !inGr && R() < 0.08) ev({ t: +(t + 0.2).toFixed(3), round: roundOf(t), type: 'feint', actor: R() < 0.5 ? 0 : 1 });
    t += 0.75 + R() * 1.2;
  }
  ev({ t: 12.5, round: 1, type: 'taunt', actor: 1 });
  ev({ t: CL[0], round: 1, type: 'clinch', actor: 0 });
  ev({ t: CL[1], round: 1, type: 'clinch_break', actor: 1 });
  ev({ t: TD, round: 1, type: 'takedown', actor: 0, tech: 'double_leg', dur: ACTIONS.double_leg.dur, outcome: 'success' });
  ev({ t: 39.0, round: 1, type: 'sub_attempt', actor: 1, tech: 'armbar', dur: 3.0, outcome: 'escaped' });
  ev({ t: SU, round: 1, type: 'stand_up', actor: 1, dur: ACTIONS.stand_up.dur });
  ev({ t: 52.0, round: 1, type: 'takedown', actor: 1, tech: 'single_leg', dur: ACTIONS.single_leg.dur, outcome: 'stuffed' });
  ev({ t: 60, round: 1, type: 'round_end' });
  ev({ t: 60, round: 1, type: 'corner', actor: 0, text: 'Keep your hands up, he is timing the hook.' });
  ev({ t: 60, round: 2, type: 'round_start' });
  // the knockdown: blue rear hook
  strike(KD - ACTIONS.rear_hook.dur * ACTIONS.rear_hook.impact, 1, 'rear_hook', 'landed', true, 'head');
  ev({ t: KD, round: 2, type: 'knockdown', actor: 0, by: 1, tech: 'rear_hook' });
  ev({ t: KD_END, round: 2, type: 'recover', actor: 0 });
  // the finish: blue head kick
  strike(FIN - ACTIONS.head_kick.dur * ACTIONS.head_kick.impact, 1, 'head_kick', 'landed', true, 'head');
  ev({ t: FIN, round: 2, type: 'knockdown', actor: 0, by: 1, tech: 'head_kick' });
  const result = { winner: 1, method: 'KO', round: 2, time: FIN - 60, detail: 'Head kick', scorecards: [[10, 9], [10, 9], [9, 10]] };
  ev({ t: FIN, round: 2, type: 'stoppage', winner: 1, method: 'KO', detail: 'Head kick' });
  ev({ t: FIN, round: 2, type: 'fight_end', result });
  for (const [tt, a, txt] of [[3, 0, 'Testing the jab range.'], [8, 1, 'He drops his right after the jab.'], [64, 1, 'Corner says hooks. Timing the left.']])
    ev({ t: tt, round: roundOf(tt), type: 'thought', actor: a, text: txt });
  events.sort((a, b) => a.t - b.t);
  // remove strikes overlapping the finish window
  const clean = events.filter(e => !(e.type === 'strike' && e.t > FIN - 1.2 && e.tech !== 'head_kick'));
  const S = () => ({ sigAtt: 40, sigLanded: 20, totalLanded: 25, headLanded: 10, bodyLanded: 6, legLanded: 4, kdown: 0, tdAtt: 1, td: 1, subAtt: 0, ctrlSecs: 12, kicksLanded: 5 });
  return { seed: 'mock' + seed, hz, rounds: 2, roundSecs: 60, duration: FIN, frames, events: clean, result, stats: [S(), S()] };
}

export const MOCK_RED = {
  id: 'vortex', name: 'VORTEX', nickname: 'The Blender', first: 'Kade', style: 'muay_thai', stance: 'orthodox',
  record: { w: 9, l: 2, d: 0 }, rank: 3,
  look: { primary: '#c8102e', secondary: '#1b1d22', accent: '#ff5a36', head: 'visor', build: 'medium', finish: 'gloss', decal: 'stripes', number: 7 },
};
export const MOCK_BLUE = {
  id: 'cobalt', name: 'COBALT', nickname: 'Cold Front', first: 'Ivo', style: 'kickboxer', stance: 'southpaw',
  record: { w: 11, l: 1, d: 0 }, rank: 1,
  look: { primary: '#1f5bd8', secondary: '#d9dde4', accent: '#4fd8ff', head: 'crest', build: 'light', finish: 'chrome', decal: 'circuit', number: 3 },
};
