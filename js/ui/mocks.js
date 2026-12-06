// Stand-ins for the SIM / ARENA modules, used only when the real ones are missing or broken.
// They follow docs/CONTRACT.md exactly so the site behaves the same either way.
import { ACTIONS } from '../sim/actions.js';
import { rng, hashStr } from './util.js';

/* ------------------------------ roster ------------------------------ */
const mk = (id, first, nickname, origin, model, style, stance, a, rec, rank, look, persona) => ({
  id, name: id.toUpperCase(), first, nickname, origin, model, style, stance,
  attrs: a, record: rec, rank, champion: rank === 0, look, personality: persona,
});
const A = (power, speed, stamina, chin, reach, striking, kicking, clinch, wrestling, grappling, subDefence, footwork, fightIQ, composure, aggression, heart) =>
  ({ power, speed, stamina, chin, reach, striking, kicking, clinch, wrestling, grappling, subDefence, footwork, fightIQ, composure, aggression, heart });
const P = (trashTalk, catchphrases, walkoutLine, bio) => ({ trashTalk, catchphrases, walkoutLine, bio });
export const ROSTER = [
  mk('vortex', 'Kade', 'The Blender', 'Neo-Osaka Foundry', 'KX-9', 'muay_thai', 'orthodox', A(82, 80, 74, 70, 72, 84, 90, 80, 55, 50, 62, 76, 78, 72, 80, 84), { w: 14, l: 3, d: 0, ko: 9, sub: 1, dec: 4 }, 0,
    { primary: '#1f6bff', secondary: '#0b1a3a', accent: '#36f1ff', head: 'visor', build: 'medium', finish: 'gloss', decal: 'stripes', number: 7 },
    P('cocky', ['Spin cycle starts now.', 'Everything goes in the blender.', 'You hear that hum? That is me.'], 'Put the belt on the scale. I am not giving it back.', 'Forged in the Neo-Osaka clinch pits, Vortex fights from the plum and finishes with elbows. Undefeated in title fights.')),
  mk('kraken', 'Oona', 'Deep Pressure', 'Baltic Subsea Yard', 'KR-4', 'bjj', 'southpaw', A(64, 62, 86, 74, 78, 58, 52, 72, 78, 94, 88, 60, 86, 84, 56, 80), { w: 12, l: 4, d: 1, ko: 2, sub: 8, dec: 2 }, 1,
    { primary: '#0e8f7e', secondary: '#062a2a', accent: '#7dffd6', head: 'dome', build: 'medium', finish: 'matte', decal: 'circuit', number: 8 },
    P('philosophical', ['The deep always wins.', 'Every limb is a question. I have the answer.', 'Breathe while you can.'], 'The tide does not hurry. It arrives.', 'A subsea maintenance frame rebuilt for grappling. Kraken drags fights to the floor and waits for the mistake.')),
  mk('blitz', 'Rook', 'Zero Delay', 'Detroit Iron Works', 'BZ-1', 'boxer', 'orthodox', A(84, 92, 70, 66, 64, 92, 40, 58, 46, 40, 54, 88, 80, 70, 78, 72), { w: 16, l: 5, d: 0, ko: 12, sub: 0, dec: 4 }, 2,
    { primary: '#ff2d3d', secondary: '#2a0508', accent: '#ffd23f', head: 'mono', build: 'light', finish: 'chrome', decal: 'number', number: 1 },
    P('wild', ['Zero delay, all day.', 'Blink and it is over.', 'Hands faster than your firmware.'], 'Somebody start the clock. I will stop it.', 'Assembled from salvaged assembly-line arms, Blitz has the fastest hands in the league and a habit of ending things early.')),
  mk('goliath', 'Brutus', 'The Landslide', 'Ural Heavy Forge', 'GX-12', 'wrestler', 'orthodox', A(92, 54, 78, 90, 70, 60, 50, 84, 92, 74, 70, 50, 66, 78, 82, 86), { w: 11, l: 3, d: 0, ko: 6, sub: 1, dec: 4 }, 3,
    { primary: '#8a8f98', secondary: '#1b1d22', accent: '#ff7a1a', head: 'skull', build: 'heavy', finish: 'carbon', decal: 'none', number: 12 },
    P('cold', ['Gravity is undefeated.', 'Down you go.', 'I do not chase. I collect.'], 'Mountains do not walk out. They arrive.', 'A mining-rig chassis with hydraulic hips. Goliath takes everyone down eventually; the question is how long they last under the weight.')),
  mk('nova', 'Ilya', 'Supernova', 'Lunar Gate Labs', 'NV-3', 'kickboxer', 'southpaw', A(78, 84, 76, 64, 84, 80, 92, 54, 50, 52, 60, 86, 84, 76, 68, 74), { w: 10, l: 2, d: 0, ko: 7, sub: 0, dec: 3 }, 4,
    { primary: '#f5f2ff', secondary: '#4b2a8f', accent: '#c06bff', head: 'crest', build: 'light', finish: 'gloss', decal: 'flames', number: 3 },
    P('respectful', ['Light travels faster than doubt.', 'Distance is my discipline.', 'Bright for a second, then gone.'], 'I come in peace. I leave with the win.', 'Built in a low-gravity lab, Nova has absurd kicking range and a southpaw head kick that has ended four main events.')),
  mk('ravage', 'Dax', 'Scrap Heap', 'Junkyard Sector 9', 'RV-0', 'brawler', 'orthodox', A(90, 70, 66, 86, 66, 72, 58, 70, 60, 48, 50, 56, 52, 58, 96, 92), { w: 13, l: 7, d: 1, ko: 11, sub: 0, dec: 2 }, 5,
    { primary: '#ff6a00', secondary: '#2b1100', accent: '#ff2b2b', head: 'horned', build: 'heavy', finish: 'matte', decal: 'flames', number: 9 },
    P('wild', ['Built from scrap. Built to scrap.', 'Bring the noise!', 'I do not do round two.'], 'They threw me away. Big mistake.', 'Welded together from scrapyard parts, Ravage walks through shots to land his own. Never been finished.')),
  mk('cipher', 'Vela', 'The Algorithm', 'Zurich Quant Garage', 'CP-5', 'counter_striker', 'southpaw', A(70, 82, 80, 68, 76, 88, 70, 60, 58, 62, 74, 90, 94, 92, 40, 70), { w: 9, l: 2, d: 1, ko: 4, sub: 1, dec: 4 }, 6,
    { primary: '#20e3a2', secondary: '#04231a', accent: '#d6ff3f', head: 'visor', build: 'light', finish: 'carbon', decal: 'circuit', number: 0 },
    P('cold', ['Predicted.', 'You are a pattern.', 'Error: opponent not found.'], 'I ran this fight ten thousand times. You lose in most of them.', 'A trading-desk AI given a body. Cipher reads tells and fires back counters with uncomfortable precision.')),
  mk('titan', 'Marcus', 'The Wall', 'Lagos Steelworks', 'TT-8', 'pressure', 'orthodox', A(86, 60, 90, 88, 72, 74, 60, 82, 74, 62, 66, 64, 70, 82, 88, 90), { w: 12, l: 5, d: 0, ko: 7, sub: 1, dec: 4 }, 7,
    { primary: '#ffc21a', secondary: '#2a2000', accent: '#ffffff', head: 'dome', build: 'heavy', finish: 'gloss', decal: 'stripes', number: 88 },
    P('respectful', ['Walls do not step back.', 'Forward. Always forward.', 'I will be here when you are tired.'], 'I came to work.', 'Titan marches forward behind a high guard and breaks opponents with pressure and body work in the second round.')),
  mk('hex', 'Nyx', 'The Curse', 'Prague Night Market', 'HX-6', 'bjj', 'orthodox', A(66, 76, 72, 60, 74, 62, 58, 66, 70, 88, 80, 74, 80, 70, 64, 68), { w: 8, l: 4, d: 0, ko: 1, sub: 6, dec: 1 }, 8,
    { primary: '#9a1cff', secondary: '#16052a', accent: '#ff3df2', head: 'horned', build: 'light', finish: 'gloss', decal: 'circuit', number: 6 },
    P('philosophical', ['You were cursed the moment you signed.', 'Tap. Or nap.', 'Your arm looks lonely.'], 'Midnight came early tonight.', 'Hex hunts necks and elbows from the bottom and has the slickest triangle in the division.')),
  mk('bulwark', 'Otto', 'The Bunker', 'Hamburg Dockyards', 'BW-2', 'wrestler', 'southpaw', A(80, 58, 84, 82, 68, 58, 46, 78, 88, 78, 76, 54, 72, 80, 60, 82), { w: 10, l: 5, d: 1, ko: 3, sub: 2, dec: 5 }, 9,
    { primary: '#4a5d3a', secondary: '#151a10', accent: '#b6ff4a', head: 'skull', build: 'heavy', finish: 'matte', decal: 'number', number: 21 },
    P('cold', ['Dig in.', 'Ten minutes of nothing for you.', 'Control wins.'], 'Bunker sealed.', 'A dock crane controller with a wrestler\'s hips. Bulwark wins rounds by holding opponents against the fence.')),
  mk('stryker', 'Jules', 'Pulse', 'São Paulo Arcade', 'SK-7', 'kickboxer', 'orthodox', A(74, 88, 72, 62, 70, 82, 86, 56, 48, 46, 56, 90, 72, 66, 74, 70), { w: 9, l: 4, d: 0, ko: 6, sub: 0, dec: 3 }, 10,
    { primary: '#00d0ff', secondary: '#002733', accent: '#ff4fa8', head: 'crest', build: 'light', finish: 'chrome', decal: 'stripes', number: 17 },
    P('cocky', ['Feel the pulse.', 'Too fast for the replay.', 'Highlights only.'], 'Turn the music up, I am the music.', 'An arcade cabinet AI that learned to fight from fighting games. Flashy, fast and dangerous on the outside.')),
  mk('mammoth', 'Gunnar', 'The Glacier', 'Reykjavik Cold Forge', 'MM-9', 'brawler', 'orthodox', A(94, 50, 70, 92, 74, 64, 54, 76, 70, 56, 58, 48, 56, 74, 84, 88), { w: 7, l: 4, d: 0, ko: 6, sub: 0, dec: 1 }, 11,
    { primary: '#cfe9ff', secondary: '#13202d', accent: '#4fc3ff', head: 'mono', build: 'heavy', finish: 'chrome', decal: 'none', number: 44 },
    P('respectful', ['Slow is smooth. Smooth is heavy.', 'Ice age incoming.', 'One is enough.'], 'Winter came early.', 'The heaviest frame in the league. Mammoth is slow, but every punch is a car crash.')),
];
export const REFEREE_LOOK = { primary: '#e8e8e8', secondary: '#111111', accent: '#ffffff', head: 'dome', build: 'medium', finish: 'matte', decal: 'stripes', number: 0 };
export const getFighter = (id) => ROSTER.find(f => f.id === id);

/* ------------------------------ schedule ------------------------------ */
export const EPOCH = Date.UTC(2026, 11, 1);
export const CYCLE = 400;
// fallback only (schedule.js failed to load): a fixed 3-round season-2 cycle
const PH = [['preview', 'preview', 90, 0], ['walkout', 'walkout', 60, 0], ['r1', 'round', 60, 1], ['break', 'break', 20, 1], ['r2', 'round', 60, 2], ['break', 'break', 20, 2], ['r3', 'round', 60, 3], ['post', 'post', 30, 3]];
export function getState(nowMs = Date.now()) {
  const sec = (nowMs - EPOCH) / 1000;
  const cycle = Math.floor(sec / CYCLE), cycleT = sec - cycle * CYCLE;
  let acc = 0, phase = 'preview', phaseName = 'preview', round = 0, phaseT = 0, phaseLeft = 0;
  const phases = [];
  for (const [n, k, d, r] of PH) { phases.push({ name: n, kind: k, round: r, start: acc, end: acc + d, len: d }); if (cycleT >= acc && cycleT < acc + d) { phase = k; phaseName = n; round = r; phaseT = cycleT - acc; phaseLeft = d - phaseT; } acc += d; }
  const fightT = phase === 'round' ? (round - 1) * 60 + phaseT : phase === 'break' ? round * 60 : phase === 'post' ? 180 : null;
  return { cycle, phase, phaseName, round, rounds: 3, title: false, phaseT, phaseLeft, cycleT, cycleLen: CYCLE, fightStart: 150, fightT, bettingOpen: cycleT < 135, lockAt: 135, lockLeft: cycleT < 135 ? 135 - cycleT : CYCLE - cycleT + 135, nextFightAt: nowMs + ((cycleT < 150 ? 150 : CYCLE + 150) - cycleT) * 1000, cycleStartAt: nowMs - cycleT * 1000, phases };
}
let MR = null; // the roster in use (real or mock)
export function setMockRoster(r) { MR = r; }
export function matchup(cycle) {
  const r = rng('mu' + cycle);
  const ids = [...(MR || ROSTER)].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99)).map(f => f.id);
  const n = ids.length; let a = Math.floor(r() * n), b = (a + 1 + Math.floor(r() * 3)) % n;
  if (cycle % 7 === 0) { a = 0; b = 1 + (Math.floor(cycle / 7) % 4); }
  return { red: ids[a], blue: ids[b], title: cycle % 7 === 0, rounds: cycle % 7 === 0 ? 5 : 3, slot: cycle % 7 };
}
export function upcoming(cycle, n) { const out = []; for (let i = 0; i < n; i++) out.push({ cycle: cycle + i, ...matchup(cycle + i) }); return out; }

/* ------------------------------ fair ------------------------------ */
export async function sha256Hex(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
export const fightSeed = (cycle) => sha256Hex('ai-sports:s2:' + cycle);
export const seedHash = (seed) => sha256Hex(seed);

/* ------------------------------ engine (mock) ------------------------------ */
const STYLE_TECHS = {
  muay_thai: ['jab', 'cross', 'leg_kick', 'body_kick', 'teep', 'elbow', 'head_kick', 'clinch_entry'],
  boxer: ['jab', 'jab', 'cross', 'hook', 'rear_hook', 'uppercut', 'overhand'],
  wrestler: ['jab', 'cross', 'double_leg', 'single_leg', 'overhand', 'clinch_entry'],
  bjj: ['jab', 'teep', 'single_leg', 'double_leg', 'calf_kick', 'cross'],
  kickboxer: ['jab', 'cross', 'leg_kick', 'body_kick', 'head_kick', 'spinning_back_kick', 'calf_kick'],
  brawler: ['overhand', 'hook', 'rear_hook', 'cross', 'uppercut', 'flying_knee'],
  counter_striker: ['jab', 'cross', 'hook', 'calf_kick', 'spinning_backfist', 'teep'],
  pressure: ['jab', 'cross', 'hook', 'body_kick', 'calf_kick', 'clinch_entry', 'uppercut'],
};
const THOUGHTS = [
  'His right hand drops after the jab. Timing the left hook.', 'Lead leg is heavy. Chopping the calf.', 'He shells up when I feint high. Going to the body.',
  'Breathing is ragged. Push the pace now.', 'Two jabs, then he circles left. Cutting him off.', 'He loads the overhand early. Slip and counter.',
  'Takedown defence is slow on the second step. Chain it.', 'I am down on the cards. Need volume.', 'Stance switch is a tell. Ready the counter.',
  'He is planting before kicks. Check and fire back.', 'Fence is behind him. Trap him there.', 'My legs are slowing. Shorter combinations.',
];
const TACTICS = [['pressure', 'Forward pressure. Make him fight off the back foot.'], ['counter', 'Let him lead. Punish every entry.'], ['body_attack', 'Investing in the body to slow him down.'], ['leg_attack', 'Chop the lead leg; take his base.'], ['wrestle', 'Change levels and drag it to the mat.'], ['finish', 'He is hurt. Go for the finish.'], ['outpoint', 'Stay long and win the round on volume.']];
const CORNER = ['Hands up on the exit! Double jab then step out.', 'He drops his left. Overhand right, all night.', 'Legs are there. Keep chopping that lead leg.', 'Shoot under the jab. He stands tall on the entry.', 'You are up one round. Stay smart, no brawling.', 'Breathe. Body, body, then head.'];
const SUBS_TOP = ['arm_triangle', 'rear_naked_choke', 'kimura'];
const SUBS_BOT = ['armbar', 'triangle', 'guillotine'];

export function simulateFight({ red, blue, seed, rounds = 2, roundSecs = 60 }) {
  const r = rng('mock:' + seed);
  const fs = [red, blue].map((p, i) => ({ p, x: 0, z: i ? 3 : -3, yaw: i ? Math.PI : 0, pos: 'stand', hp: { head: 100, body: 100, legs: 100 }, sta: 100, stance: p.stance, guard: 0.8, wobble: 0, next: 1 + r() * 1.5, busy: 0, plan: 'pressure' }));
  const S = () => ({ sigAtt: 0, sigLanded: 0, totalLanded: 0, headLanded: 0, bodyLanded: 0, legLanded: 0, kdown: 0, tdAtt: 0, td: 0, subAtt: 0, ctrlSecs: 0, kicksLanded: 0, dmg: [0, 0] });
  const stats = [S(), S()];
  const events = [], frames = [];
  const hz = 20, dt = 1 / hz, total = rounds * roundSecs;
  let result = null, ang = 0, dist = 3, ground = null, groundUntil = 0, nextThought = [3 + r() * 3, 4 + r() * 3], downUntil = -1, downWho = -1;
  const ev = (o) => events.push(o);
  ev({ t: 0, round: 1, type: 'round_start' });
  ev({ t: 0.5, round: 1, type: 'tactic', actor: 0, plan: 'pressure', text: `Game plan: ${STYLE_TECHS[red.style][2].replace('_', ' ')} early, test his reactions.` });
  ev({ t: 0.9, round: 1, type: 'tactic', actor: 1, plan: 'counter', text: 'Game plan: stay off the fence, counter the entries.' });
  const n = total * hz;
  for (let k = 0; k <= n && !result; k++) {
    const t = +(k * dt).toFixed(3), round = t < roundSecs ? 1 : 2;
    if (k === roundSecs * hz) {
      ev({ t, round: 1, type: 'round_end' });
      ev({ t, round: 1, type: 'corner', actor: 0, text: CORNER[Math.floor(r() * CORNER.length)] });
      ev({ t, round: 1, type: 'corner', actor: 1, text: CORNER[Math.floor(r() * CORNER.length)] });
      ev({ t, round: 2, type: 'round_start' });
      ground = null; fs.forEach(f => { f.pos = 'stand'; f.sta = Math.min(100, f.sta + 25); });
    }
    // movement
    if (!ground) {
      ang += dt * (0.25 + 0.2 * Math.sin(t * 0.3));
      const want = 1.25 + 0.7 * (0.5 + 0.5 * Math.sin(t * 0.8 + 1)) ;
      dist += (want - dist) * dt * 1.6;
      const cx = Math.sin(t * 0.17) * 1.2, cz = Math.cos(t * 0.13) * 1.0;
      fs[0].x = cx - Math.sin(ang) * dist / 2; fs[0].z = cz - Math.cos(ang) * dist / 2;
      fs[1].x = cx + Math.sin(ang) * dist / 2; fs[1].z = cz + Math.cos(ang) * dist / 2;
      fs[0].yaw = Math.atan2(fs[1].x - fs[0].x, fs[1].z - fs[0].z); fs[1].yaw = fs[0].yaw + Math.PI;
    }
    if (ground && t >= groundUntil) { ev({ t, round, type: 'stand_up', actor: ground.bot, dur: 1.4 }); ground = null; fs.forEach(f => f.pos = 'stand'); }
    if (downWho >= 0 && t >= downUntil) { fs[downWho].pos = 'stand'; ev({ t, round, type: 'recover', actor: downWho }); downWho = -1; }
    for (let i = 0; i < 2 && !result; i++) {
      const me = fs[i], op = fs[1 - i], ip = me.p.attrs, op_ = op.p.attrs;
      me.sta = Math.min(100, me.sta + dt * 1.2); me.wobble = Math.max(0, me.wobble - dt * 0.15);
      if (t >= nextThought[i]) {
        nextThought[i] = t + 6 + r() * 7;
        if (r() < 0.25) { const [plan, text] = TACTICS[Math.floor(r() * TACTICS.length)]; ev({ t, round, type: 'tactic', actor: i, plan, text }); }
        else ev({ t, round, type: 'thought', actor: i, text: THOUGHTS[Math.floor(r() * THOUGHTS.length)] });
      }
      if (t < me.next || me.pos === 'down' || op.pos === 'down' && downWho !== 1 - i) continue;
      let tech;
      if (ground) {
        if (ground.top === i) tech = r() < 0.2 ? SUBS_TOP[Math.floor(r() * 3)] : (r() < 0.5 ? 'gnp_punch' : 'gnp_elbow');
        else tech = r() < 0.15 ? SUBS_BOT[Math.floor(r() * 3)] : r() < 0.3 ? 'sweep' : null;
        if (!tech) { me.next = t + 1; continue; }
      } else if (downWho === 1 - i) tech = 'gnp_punch';
      else { const list = STYLE_TECHS[me.p.style] || STYLE_TECHS.boxer; tech = list[Math.floor(r() * list.length)]; }
      const A_ = ACTIONS[tech];
      const combo = me.combo && t - me.lastT < 1.2 ? me.combo + 1 : 0;
      me.combo = combo; me.lastT = t;
      me.next = t + A_.dur + (combo < 2 && A_.kind === 'strike' && r() < 0.55 ? 0.05 : 0.6 + r() * 1.6);
      me.sta -= A_.stamina * 0.6;
      if (A_.kind === 'strike') {
        const acc = 0.32 + (ip.striking - op_.footwork) / 260 + me.wobble * 0 + op.wobble * 0.3 + (ground ? 0.2 : 0);
        const roll = r();
        const landed = roll < acc;
        const target = A_.target[Math.floor(r() * A_.target.length)];
        const outcome = landed ? 'landed' : ['blocked', 'slipped', 'missed', 'blocked', 'rolled', target === 'legs' ? 'checked' : 'parried'][Math.floor(r() * 6)];
        const dmg = landed ? Math.round((4 + A_.power * 18 * (0.6 + ip.power / 200)) * (0.6 + r() * 0.6) * (target === 'head' ? (110 - op_.chin) / 60 : 0.7)) : 0;
        const big = landed && dmg >= 15;
        ev({ t, round, type: 'strike', actor: i, tech, target, dur: A_.dur, impactT: +(t + A_.dur * A_.impact).toFixed(3), outcome, dmg, big, counter: r() < 0.12, combo });
        if (A_.sig) { stats[i].sigAtt++; if (landed) stats[i].sigLanded++; }
        if (landed) {
          stats[i].totalLanded++; stats[i][target === 'legs' ? 'legLanded' : target + 'Landed']++; if (A_.limb?.includes('leg')) stats[i].kicksLanded++;
          stats[i].dmg[round - 1] += dmg;
          op.hp[target] = Math.max(0, op.hp[target] - dmg * (target === 'head' ? 0.9 : 0.7));
          const it = +(t + A_.dur * A_.impact).toFixed(3);
          if (target === 'head' && (big && r() < 0.35 || op.hp.head < 18)) {
            if (op.hp.head < 14 || (big && r() < 0.25 && op.wobble > 0.4)) {
              if (r() < 0.5 || op.hp.head < 6) { result = { winner: i, method: 'KO', round, time: +(it - (round - 1) * roundSecs).toFixed(1), detail: TECH_NAME(tech) }; ev({ t: it, round, type: 'knockdown', actor: 1 - i, by: i, tech }); stats[i].kdown++; op.pos = 'ko'; me.pos = 'celebrate'; ev({ t: it + 0.6, round, type: 'stoppage', winner: i, method: 'KO', detail: TECH_NAME(tech) }); break; }
              ev({ t: it, round, type: 'knockdown', actor: 1 - i, by: i, tech }); stats[i].kdown++; op.pos = 'down'; downWho = 1 - i; downUntil = it + 3; op.wobble = 1; me.next = it + 0.3;
            } else { ev({ t: it, round, type: 'rocked', actor: 1 - i, by: i }); op.wobble = 0.8; }
          }
          if (downWho === 1 - i && op.hp.head < 20 && r() < 0.4) { result = { winner: i, method: 'TKO', round, time: +(it - (round - 1) * roundSecs).toFixed(1), detail: 'Ground and pound' }; ev({ t: it + 0.4, round, type: 'stoppage', winner: i, method: 'TKO', detail: 'Ground and pound' }); op.pos = 'ko'; }
        }
      } else if (A_.kind === 'grapple' && (tech === 'double_leg' || tech === 'single_leg')) {
        stats[i].tdAtt++;
        const ok = r() < 0.25 + (ip.wrestling - op_.wrestling) / 150;
        ev({ t, round, type: 'takedown', actor: i, tech, dur: A_.dur, outcome: ok ? 'success' : 'stuffed' });
        if (ok) { stats[i].td++; ground = { top: i, bot: 1 - i }; groundUntil = t + A_.dur + 6 + r() * 8; me.pos = 'ground_top'; op.pos = 'ground_bottom'; me.next = t + A_.dur + 0.5; }
      } else if (A_.kind === 'grapple' && tech === 'sweep') {
        if (r() < 0.3) { ev({ t, round, type: 'sweep', actor: i, dur: A_.dur }); ground = { top: i, bot: 1 - i }; me.pos = 'ground_top'; op.pos = 'ground_bottom'; }
      } else if (A_.kind === 'grapple' && tech === 'clinch_entry') {
        ev({ t, round, type: 'clinch', actor: i }); ev({ t: t + 2.5, round, type: 'clinch_break', actor: 1 - i });
      } else if (A_.kind === 'sub') {
        stats[i].subAtt++;
        const tap = r() < 0.12 + (me.p.attrs.grappling - op_.subDefence) / 200 + (100 - op.sta) / 400;
        ev({ t, round, type: 'sub_attempt', actor: i, tech, dur: A_.dur, outcome: tap ? 'tap' : 'escaped' });
        if (tap && t + A_.dur < total) { result = { winner: i, method: 'SUB', round, time: +(t + A_.dur - (round - 1) * roundSecs).toFixed(1), detail: TECH_NAME(tech, true) }; ev({ t: t + A_.dur, round, type: 'stoppage', winner: i, method: 'SUB', detail: TECH_NAME(tech, true) }); }
        else me.next = t + A_.dur + 0.4;
      }
    }
    if (ground) stats[ground.top].ctrlSecs += dt;
    frames.push({ t, f: fs.map(f => ({ x: +f.x.toFixed(3), z: +f.z.toFixed(3), yaw: +f.yaw.toFixed(3), pos: f.pos, hp: { ...f.hp }, sta: Math.max(0, f.sta), stance: f.stance, guard: f.guard, wobble: f.wobble })) });
    if (result) break;
  }
  const last = frames[frames.length - 1].t;
  if (!result) {
    const cards = [0, 1, 2].map(j => [0, 1].map(rd => {
      const a = stats[0].dmg[rd] + j * 3 * (r() - .5), b = stats[1].dmg[rd] + j * 3 * (r() - .5);
      return a >= b ? [10, 9] : [9, 10];
    }).reduce((s, x) => [s[0] + x[0], s[1] + x[1]], [0, 0]));
    const wins = cards.map(c => c[0] > c[1] ? 0 : c[1] > c[0] ? 1 : null);
    const w0 = wins.filter(w => w === 0).length, w1 = wins.filter(w => w === 1).length;
    const winner = w0 > w1 ? 0 : w1 > w0 ? 1 : null;
    const unanimous = w0 === 3 || w1 === 3;
    result = { winner, method: winner == null ? 'DRAW' : unanimous ? 'DEC' : 'SPLIT', round: 2, time: roundSecs, detail: winner == null ? 'Draw' : unanimous ? 'Unanimous decision' : (w0 + w1 === 3 ? 'Split decision' : 'Majority decision'), scorecards: cards };
    events.push({ t: last, round: 2, type: 'round_end' });
  }
  events.sort((a, b) => a.t - b.t);
  events.push({ t: last, round: result.round, type: 'fight_end', result });
  stats.forEach(s => delete s.dmg);
  return { seed, hz, rounds, roundSecs, duration: last, frames, events, result, stats };
}
function TECH_NAME(t, sub) {
  const m = { head_kick: 'Head kick', overhand: 'Overhand right', hook: 'Left hook', rear_hook: 'Right hook', uppercut: 'Uppercut', cross: 'Straight right', jab: 'Jab', elbow: 'Elbow', flying_knee: 'Flying knee', spinning_backfist: 'Spinning backfist', superman_punch: 'Superman punch', gnp_punch: 'Ground and pound', gnp_elbow: 'Elbows from the top', knee: 'Knee', body_kick: 'Body kick', spinning_back_kick: 'Spinning back kick', rear_naked_choke: 'Rear-naked choke', arm_triangle: 'Arm-triangle choke', kimura: 'Kimura', armbar: 'Armbar', triangle: 'Triangle choke', guillotine: 'Guillotine choke' };
  return m[t] || t;
}

/* ------------------------------ markets (mock) ------------------------------ */
export function settle(market, fd) {
  const r = fd.result, w = r.winner, side = w === 0 ? 'red' : w === 1 ? 'blue' : null;
  const kd = fd.events.some(e => e.type === 'knockdown'), td = fd.events.some(e => e.type === 'takedown' && e.outcome === 'success');
  const sig = fd.stats[0].sigLanded + fd.stats[1].sigLanded;
  switch (market.id) {
    case 'winner': return side;
    case 'method': return side ? side + '_' + (r.method === 'KO' || r.method === 'TKO' ? 'ko' : r.method === 'SUB' ? 'sub' : 'dec') : null;
    case 'round': return r.method === 'DEC' || r.method === 'SPLIT' || r.method === 'DRAW' ? 'distance' : 'r' + r.round;
    case 'kd': return kd ? 'yes' : 'no';
    case 'td': return td ? 'yes' : 'no';
    case 'sig': return sig > (market.line ?? 42.5) ? 'over' : 'under';
    case 'fotn': return r.method !== 'DEC' && r.method !== 'SPLIT' && r.method !== 'DRAW' && fd.duration <= 60 ? 'yes' : 'no';
  }
  return null;
}
export async function computeOdds(red, blue, cycle, n = 300, onProgress) {
  const N = Math.min(n, 120);
  const R = red.name, B = blue.name;
  const markets = [
    { id: 'winner', title: 'Winner', outcomes: [{ id: 'red', label: R }, { id: 'blue', label: B }] },
    { id: 'method', title: 'Method of victory', outcomes: [{ id: 'red_ko', label: R + ' by KO/TKO' }, { id: 'red_sub', label: R + ' by submission' }, { id: 'red_dec', label: R + ' by decision' }, { id: 'blue_ko', label: B + ' by KO/TKO' }, { id: 'blue_sub', label: B + ' by submission' }, { id: 'blue_dec', label: B + ' by decision' }] },
    { id: 'round', title: 'When does it end?', outcomes: [{ id: 'r1', label: 'Round 1' }, { id: 'r2', label: 'Round 2' }, { id: 'r3', label: 'Round 3' }, { id: 'distance', label: 'Goes the distance' }] },
    { id: 'kd', title: 'Knockdown in the fight?', outcomes: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }] },
    { id: 'td', title: 'Takedown landed?', outcomes: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }] },
    { id: 'sig', title: 'Total significant strikes landed', line: 42.5, outcomes: [{ id: 'over', label: 'Over 42.5' }, { id: 'under', label: 'Under 42.5' }] },
    { id: 'fotn', title: 'Ends inside 60 seconds?', outcomes: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }] },
  ];
  const counts = markets.map(m => Object.fromEntries(m.outcomes.map(o => [o.id, 1])));
  for (let i = 0; i < N; i++) {
    const fd = simulateFight({ red, blue, seed: 'mc:' + cycle + ':' + i });
    markets.forEach((m, j) => { const w = settle(m, fd); if (w) counts[j][w]++; });
    if (i % 20 === 19) { onProgress && onProgress((i + 1) / N); await new Promise(r => setTimeout(r, 0)); }
  }
  markets.forEach((m, j) => { const tot = Object.values(counts[j]).reduce((a, b) => a + b, 0); m.outcomes.forEach(o => o.p = Math.min(0.98, Math.max(0.02, counts[j][o.id] / tot))); });
  return { markets };
}
export function crowdPrice(p, cycle, marketId, outcomeId, t) {
  const s = hashStr(cycle + marketId + outcomeId) % 1000;
  const drift = 0.025 * Math.sin(t / 23 + s) + 0.012 * Math.sin(t / 7.3 + s * 2) + 0.006 * Math.sin(t / 2.1 + s);
  const price = Math.min(0.98, Math.max(0.02, p + drift));
  const volume = Math.round((2000 + (s * 37) % 9000) * (0.3 + p) * (1 + t / 120) * 10);
  return { price, volume };
}

/* ------------------------------ wallet (mock) ------------------------------ */
const WK = 'ais.wallet.mock.v1';
const load = () => { try { return JSON.parse(localStorage.getItem(WK)) || { balance: 10000, bets: [] }; } catch { return { balance: 10000, bets: [] }; } };
const save = (w) => localStorage.setItem(WK, JSON.stringify(w));
export function balance() { return load().balance; }
export function history() { return load().bets; }
export function buy(cycle, marketId, outcomeId, pts, price) {
  const w = load(); pts = Math.floor(pts);
  if (!(pts > 0) || pts > w.balance) throw new Error('Insufficient balance');
  const bet = { id: Date.now().toString(36), cycle, marketId, outcomeId, pts, price, shares: pts / price, status: 'open', payout: 0, at: Date.now() };
  w.balance -= pts; w.bets.unshift(bet); save(w); return bet;
}
export function settleAll(cycle, fd) {
  const w = load(); let changed = [];
  for (const b of w.bets) {
    if (b.cycle !== cycle || b.status !== 'open') continue;
    const win = settle({ id: b.marketId, line: 42.5 }, fd);
    if (win == null) { b.status = 'refund'; b.payout = b.pts; }
    else if (win === b.outcomeId) { b.status = 'won'; b.payout = b.shares; }
    else { b.status = 'lost'; b.payout = 0; }
    w.balance += b.payout; changed.push(b);
  }
  save(w); return changed;
}
export function leaderboard() {
  const r = rng('lb'); const names = ['ironjaw', 'cagequant', 'kx9_stan', 'tapmaster', 'neonleg', 'oddsgoblin', 'roundtwo', 'chinsteel', 'subhunter', 'pumpkick', 'bellringer', 'parlaypete', 'octomom', 'sigstrike', 'fenceboi'];
  const rows = names.map(n => ({ name: n, pts: Math.round(10000 + (r() - .3) * 60000) }));
  rows.push({ name: 'YOU', pts: balance(), you: true });
  return rows.sort((a, b) => b.pts - a.pts);
}

/* ------------------------------ viewer (mock) ------------------------------ */
export async function createViewer(container, opts = {}) {
  const cv = document.createElement('canvas'); cv.style.cssText = 'width:100%;height:100%;display:block';
  container.append(cv);
  const ctx = cv.getContext('2d');
  let fight = null, red = null, blue = null, impactCb = null, lastT = -1, cam = 'auto';
  const resize = () => { const r = container.getBoundingClientRect(); cv.width = Math.max(2, r.width * devicePixelRatio); cv.height = Math.max(2, r.height * devicePixelRatio); };
  resize();
  function frameAt(t) { if (!fight) return null; const i = Math.max(0, Math.min(fight.frames.length - 1, Math.round(t * fight.hz))); return fight.frames[i]; }
  return {
    load(fd, r, b) { fight = fd; red = r; blue = b; lastT = -1; },
    show(mode, t, extra) {
      const W = cv.width, H = cv.height, s = Math.min(W, H) / 11;
      const g = ctx.createRadialGradient(W / 2, H * .45, 0, W / 2, H / 2, W * .7); g.addColorStop(0, '#16233d'); g.addColorStop(1, '#03050a');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.save(); ctx.translate(W / 2, H / 2);
      ctx.beginPath(); for (let k = 0; k < 8; k++) { const a = Math.PI / 8 + k * Math.PI / 4, rr = 4.5 / Math.cos(Math.PI / 8) * s; ctx[k ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr * .55); } ctx.closePath();
      ctx.fillStyle = '#0d1528'; ctx.fill(); ctx.strokeStyle = 'rgba(160,190,255,.35)'; ctx.lineWidth = 2 * devicePixelRatio; ctx.stroke();
      ctx.fillStyle = 'rgba(43,228,255,.12)'; ctx.font = `italic 900 ${s * 1.4}px Impact`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('AI', 0, 0);
      let fr = null;
      if ((mode === 'fight' || mode === 'replay') && fight) fr = frameAt(Math.min(t, fight.duration));
      else if (mode === 'result' && fight) fr = fight.frames[fight.frames.length - 1];
      const pts = fr ? fr.f.map(f => [f.x, f.z]) : [[0, -3 + (mode === 'walkout' ? Math.min(2, t / 10) : 0) + Math.sin(t * 2) * .1], [0, 3 - (mode === 'walkout' ? Math.min(2, t / 10) : 0) + Math.cos(t * 2) * .1]];
      [red, blue].forEach((p, i) => {
        if (!p) return; const [x, z] = pts[i];
        const X = x * s, Y = z * s * .55;
        const c = i ? '#2f86ff' : '#ff3448';
        ctx.shadowColor = c; ctx.shadowBlur = 24 * devicePixelRatio; ctx.fillStyle = c;
        ctx.beginPath(); ctx.arc(X, Y, s * .32, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
        ctx.fillStyle = '#fff'; ctx.font = `700 ${s * .28}px sans-serif`; ctx.fillText(p.name, X, Y - s * .6);
      });
      ctx.restore();
      ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.font = `600 ${12 * devicePixelRatio}px sans-serif`; ctx.textAlign = 'left';
      ctx.fillText(`MOCK VIEWER · ${mode.toUpperCase()} · cam ${cam}`, 14 * devicePixelRatio, H - 14 * devicePixelRatio);
      if ((mode === 'fight') && fight && impactCb) {
        if (lastT >= 0 && t > lastT && t - lastT < 1) for (const e of fight.events) if (e.type === 'strike' && e.impactT > lastT && e.impactT <= t && e.outcome !== 'missed' && e.outcome !== 'slipped') impactCb({ t: e.impactT, actor: e.actor, tech: e.tech, big: e.big, outcome: e.outcome });
        lastT = t;
      } else lastT = -1;
    },
    setCameraMode(m) { cam = m; },
    onImpact(cb) { impactCb = cb; },
    resize, dispose() { cv.remove(); },
  };
}
