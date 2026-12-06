// ROBO ARENA AI build teams. Every robot has a crew (name, chief engineer, personality). Robots are fully repaired after
// every fight. At each season start every crew redesigns from the previous season's record:
//   redesign(prevBuilds, prevStandings, seed) -> { builds, notes, changes }
// Seeded + deterministic (no Math.random, no clock), weight budget enforced, bounded drift from the original design.
// Season 1 builds = the roster (seasonOneBuilds()). See docs/robo-api.md "Channel APIs".
import { ROSTER, getRobot } from './roster.js';
import { assembleRobot, WEIGHT_LIMIT } from './catalog.js';
import { Rng } from './rng.js';

// crews: names are original (no real teams / shows). style biases what they change.
export const BUILD_TEAMS = {
  gasfee:      { name: 'Mempool Motorworks',     chief: 'Dana "Priority" Okafor', style: 'aggressive', personality: 'Tinkers with the drum every night; never adds weight it cannot hit with.' },
  liquidator:  { name: 'Leverage Labs',          chief: 'Viktor Hale',            style: 'weapon',     personality: 'All-in on the bar. Armour is for people who expect to lose.' },
  coldwallet:  { name: 'Seed Phrase Syndicate',  chief: 'Ines Marlow',            style: 'cautious',   personality: 'Paranoid perfectionists. Every loss becomes a new layer of steel.' },
  sendit:      { name: 'Ape Aerospace',          chief: 'Theo "Full Port" Brandt', style: 'aggressive', personality: 'More gas, more speed, more noise. Ask questions after the launch.' },
  bagholder:   { name: 'HODL Hydraulics',        chief: 'Marta Kowalczyk',        style: 'stubborn',   personality: 'Never changes a winning idea, and rarely a losing one.' },
  hardfork:    { name: 'Consensus Forge',        chief: 'Sam Achterberg',         style: 'methodical', personality: 'Reads every judge card twice and fixes exactly one thing.' },
  doublespend: { name: 'Byzantine Fabrication',  chief: 'Priya Raman',            style: 'weapon',     personality: 'Sharper blades, faster arms, fewer friends.' },
  burnaddress: { name: 'Deflationary Dynamics',  chief: 'Rook Delacroix',         style: 'aggressive', personality: 'If it did not catch fire, it was not tuned hard enough.' },
  frontrunner: { name: 'Sandwich Systems',       chief: 'Kenji Mori',             style: 'drive',      personality: 'Traction is everything. Grip, push, repeat.' },
  flashcrash:  { name: 'Volatility Works',       chief: 'Ada Brennan',            style: 'weapon',     personality: 'Chases the one perfect hit; rebuilds around it.' },
  sybil:       { name: 'Airdrop Farmers Co-op',  chief: 'The Committee',          style: 'cautious',   personality: 'Three opinions, one vote, endless spreadsheets.' },
  bearmarket:  { name: 'Drawdown Defence',       chief: 'Gus Petrenko',           style: 'methodical', personality: 'Slow, steady upgrades. Nothing flashy, nothing fragile.' },
};

const clone = (o) => JSON.parse(JSON.stringify(o));

// season 1 builds = the roster builds (deep copies)
export function seasonOneBuilds() {
  const out = {};
  for (const r of ROSTER) out[r.id] = clone(r.build);
  return out;
}

// weight check for a build: { total, chassis, parts, ok, minChassis }. The chassis gets whatever mass the parts leave;
// it must keep at least 30% of the unit budget (structure), or the build is over weight.
export function buildWeight(build) {
  const def = { id: 'w', build };
  const asm = assembleRobot(def);
  const n = build.units || 1;
  const unit = (build.mass || WEIGHT_LIMIT) / n;
  let parts = 0, chassis = 0;
  for (const p of asm.parts) if (p.kind === 'chassis') chassis += p.mass; else parts += p.mass;
  const minChassis = unit * 0.3 * n;
  return { total: Math.round((parts + chassis) * 100) / 100, parts: Math.round(parts * 100) / 100, chassis: Math.round(chassis * 100) / 100, minChassis, ok: chassis >= minChassis - 0.01 && parts + chassis <= (build.mass || WEIGHT_LIMIT) + 0.01 };
}

const GRADES = ['light', 'medium', 'heavy'];
const WEAPON_TYPES = new Set(['drum', 'disc', 'bar', 'shell', 'flipper', 'hammer', 'beak', 'clamp', 'sidearms', 'turretsaw', 'flamer']);

// candidate modifications. Each: { id, when(rec, b, base) -> evidence score 0..1, apply(b, base) -> bool, note(rec, name, crew) }
const MODS = [
  { id: 'srimech', kind: 'armour',
    when: (r, b) => (b.invertible || b.weapons.some((w) => w.type === 'srimech' || w.type === 'flipper' || w.type === 'hammer' || w.type === 'disc' || w.type === 'clamp')) ? 0 : Math.min(1, r.rate.flipped * 2 + r.rate.turtleKO * 4),
    apply: (b) => { b.weapons.push({ type: 'srimech', mass: 3 }); return true; },
    note: (r, n, c) => `${c} added a self-righter to ${n} after it was flipped ${r.flipped} time${r.flipped === 1 ? '' : 's'} last season.` },
  { id: 'grip', kind: 'drive',
    when: (r) => Math.min(1, (r.rate.pitted + r.rate.outed) * 3),
    apply: (b, base) => { const g = b.drive.grip || 1, g0 = base.drive.grip || 1; if (g >= g0 + 0.3) return false; b.drive.grip = Math.round((g + 0.1) * 100) / 100; return true; },
    note: (r, n, c) => `${c} fitted grippier tyres to ${n} after ${r.pitted + r.outed} trip${r.pitted + r.outed === 1 ? '' : 's'} into the pit or over the edge.` },
  { id: 'speed', kind: 'drive',
    when: (r) => Math.min(1, r.rate.judgeLoss * 2 + (r.winRate < 0.4 ? 0.2 : 0)),
    apply: (b, base) => { if (b.drive.speed >= base.drive.speed + 0.6) return false; b.drive.speed = Math.round((b.drive.speed + 0.2) * 100) / 100; b.drive.turn = Math.round((b.drive.turn + 0.15) * 100) / 100; return true; },
    note: (r, n, c) => (r.lossesBy.JUDGES ? `${c} geared ${n}'s drive up for more aggression after losing ${r.lossesBy.JUDGES} on the judges' cards.` : `${c} geared ${n}'s drive up after a ${r.wins || 0}-${r.losses || 0} season.`) },
  { id: 'side_armour', kind: 'armour',
    when: (r) => Math.min(1, (r.lostPerFight.wheel || 0) * 1.5 + (r.lostPerFight.track || 0) * 2),
    apply: (b) => armourUp(b, ['left', 'right']),
    note: (r, n, c) => `${c} bolted heavier side plates onto ${n} after losing ${(r.lostKinds.wheel || 0) + (r.lostKinds.track || 0)} wheel${(r.lostKinds.wheel || 0) + (r.lostKinds.track || 0) === 1 ? '' : 's'} and tracks.` },
  { id: 'top_armour', kind: 'armour',
    when: (r) => Math.min(1, (r.lostPerFight.armour || 0) * 0.8 + r.rate.kod * 1.2),
    apply: (b) => armourUp(b, ['top', 'front']),
    note: (r, n, c) => `${c} thickened ${n}'s armour after ${r.lostKinds.armour || 0} plate${(r.lostKinds.armour || 0) === 1 ? ' was' : 's were'} torn off.` },
  { id: 'weapon_mount', kind: 'weapon',
    when: (r) => Math.min(1, weaponLoss(r) * 1.5),
    apply: (b) => { b.armour = b.armour || { grade: 'light', faces: [] }; const m = b.armour.hpMul || 1; if (m >= 1.35) return false; b.armour.hpMul = Math.round((m + 0.1) * 100) / 100; return true; },
    note: (r, n, c) => `${c} reinforced ${n}'s weapon mounts after it lost its weapon ${weaponLossN(r)} time${weaponLossN(r) === 1 ? '' : 's'}.` },
  { id: 'weapon_tune', kind: 'weapon',
    when: (r) => (r.winRate < 0.45 ? 0.35 + (0.45 - r.winRate) : 0.1) * (r.dealtPerFight < r.takenPerFight ? 1.3 : 0.8),
    apply: (b, base) => weaponTune(b, base),
    note: (r, n, c, b, x) => `${c} ${x || 'tuned the weapon on'} ${n}: it dealt ${Math.round(r.dealtPerFight)} and took ${Math.round(r.takenPerFight)} a fight.` },
];

function weaponLoss(r) { let s = 0; for (const k of ['drum', 'disc', 'bar', 'shell', 'flipper', 'hammer', 'axe_head', 'beak', 'clamp', 'saw', 'arm', 'turret', 'flamer']) s += r.lostPerFight[k] || 0; return s; }
function weaponLossN(r) { let s = 0; for (const k of ['drum', 'disc', 'bar', 'shell', 'flipper', 'hammer', 'axe_head', 'beak', 'clamp', 'saw', 'arm', 'turret', 'flamer']) s += r.lostKinds[k] || 0; return s; }

function armourUp(b, faces) {
  b.armour = b.armour || { grade: 'light', faces: [] };
  const missing = faces.filter((f) => !b.armour.faces.includes(f));
  if (missing.length) { b.armour.faces.push(missing[0]); return true; }
  const gi = GRADES.indexOf(b.armour.grade);
  if (gi < GRADES.length - 1) { b.armour.grade = GRADES[gi + 1]; return true; }
  const m = b.armour.hpMul || 1;
  if (m >= 1.35) return false;
  b.armour.hpMul = Math.round((m + 0.1) * 100) / 100;
  return true;
}

// tune the main weapon within bounds of the original design; returns a short phrase via b._lastPhrase
function weaponTune(b, base) {
  const i = b.weapons.findIndex((w) => WEAPON_TYPES.has(w.type));
  if (i < 0) return false;
  const w = b.weapons[i], w0 = base.weapons.find((x) => x.type === w.type) || w;
  const cap = (k, f, lo, hi) => { const v = Math.round(w[k] * f * 100) / 100; if (v < lo - 1e-9 || v > hi + 1e-9) return false; w[k] = v; return true; };
  let ok = false, ph = '';
  switch (w.type) {
    case 'drum': case 'disc': case 'bar':
      ok = cap('spinUp', 0.92, w0.spinUp * 0.75, w0.spinUp * 1.2); ph = 'rewound the weapon motor on';
      if (!ok) { ok = cap('rpm', 1.04, w0.rpm * 0.8, w0.rpm * 1.12); ph = 'pushed more RPM into'; }
      break;
    case 'shell': ok = cap('spinUp', 0.9, w0.spinUp * 0.7, w0.spinUp * 1.2); ph = 'fitted a faster shell motor to'; break;
    case 'flipper': if (w.gas < w0.gas + 6) { w.gas += 2; ok = true; ph = 'added a bigger gas bottle to'; } else { ok = cap('power', 1.05, w0.power * 0.8, w0.power * 1.15); ph = 'turned up the flipper pressure on'; } break;
    case 'hammer': ok = cap('refire', 0.92, w0.refire * 0.7, w0.refire * 1.2); ph = 'sped up the hammer valve on'; if (!ok) { ok = cap('dmg', 1.05, w0.dmg * 0.8, w0.dmg * 1.15); ph = 'sharpened the axe on'; } break;
    case 'beak': case 'clamp': ok = cap('dps', 1.1, w0.dps * 0.8, w0.dps * 1.3); ph = 'upped the hydraulic pressure on'; if (!ok) { if (w.hold < w0.hold + 3) { w.hold += 1; ok = true; ph = 'lengthened the grip on'; } } break;
    case 'sidearms': case 'turretsaw': ok = cap('dps', 1.08, w0.dps * 0.8, w0.dps * 1.25); ph = 'fitted sharper blades to'; break;
    case 'flamer': ok = cap('fuel', 1.15, w0.fuel * 0.8, w0.fuel * 1.5); ph = 'fitted a bigger fuel tank to'; break;
    default: ok = false;
  }
  b._lastPhrase = ph;
  return ok;
}

// normalise a standings record (from foldStandings) into rates
function rates(rec) {
  const f = Math.max(1, rec.fights || 0);
  const lostPerFight = {};
  for (const [k, n] of Object.entries(rec.lostKinds || {})) lostPerFight[k] = n / f;
  return {
    ...rec, fights: rec.fights || 0, flipped: rec.flipped || 0, pitted: rec.pitted || 0, outed: rec.outed || 0,
    lostKinds: rec.lostKinds || {}, lossesBy: rec.lossesBy || { KO: 0, PIT: 0, OUT: 0, JUDGES: 0 }, lostPerFight,
    winRate: (rec.wins || 0) / f, dealtPerFight: (rec.dealt || 0) / f, takenPerFight: (rec.taken || 0) / f,
    rate: { flipped: (rec.flipped || 0) / f, pitted: (rec.pitted || 0) / f, outed: (rec.outed || 0) / f, kod: (rec.kod || 0) / f,
      turtleKO: (rec.kod || 0) / f * Math.min(1, (rec.flipped || 0) / Math.max(1, rec.kod || 0)), judgeLoss: ((rec.lossesBy || {}).JUDGES || 0) / f },
  };
}

const STYLE_BIAS = {
  aggressive: { weapon: 1.3, drive: 1.2, armour: 0.7 }, weapon: { weapon: 1.5, drive: 0.9, armour: 0.7 }, cautious: { weapon: 0.8, drive: 0.9, armour: 1.5 },
  stubborn: { weapon: 0.9, drive: 0.9, armour: 0.9 }, methodical: { weapon: 1, drive: 1, armour: 1.1 }, drive: { weapon: 0.8, drive: 1.6, armour: 1 },
};

// redesign(prevBuilds, prevStandings, seed) -> { builds:{id: build}, notes:{id: [string]}, changes:{id: [modId]} }
//   prevBuilds: { id: build } (season N-1's builds; missing ids fall back to the roster build)
//   prevStandings: foldStandings(summaries) of season N-1 ({ robots, order }) or its `robots` map
//   seed: string (use 'season:' + N). Same inputs -> same output, everywhere.
export function redesign(prevBuilds, prevStandings, seed) {
  const recs = (prevStandings && prevStandings.robots) || prevStandings || {};
  const builds = {}, notes = {}, changes = {};
  for (const R of ROSTER) {
    const base = getRobot(R.id).build;
    const b = clone((prevBuilds && prevBuilds[R.id]) || base);
    const crew = BUILD_TEAMS[R.id];
    const rec = recs[R.id];
    const rng = new Rng('redesign/' + seed + '/' + R.id);
    notes[R.id] = []; changes[R.id] = [];
    if (!rec || !rec.fights) { builds[R.id] = b; notes[R.id].push(`${crew.name} kept ${R.name} as it was: no fights to learn from.`); continue; }
    const r = rates(rec);
    const bias = STYLE_BIAS[crew.style] || STYLE_BIAS.methodical;
    const maxChanges = r.winRate > 0.6 ? 1 : 2;
    const cands = MODS.map((m) => ({ m, s: m.when(r, b, base) * (bias[m.kind] || 1) })).filter((x) => x.s > 0.12);
    // seeded order: weighted draw without replacement
    let done = 0;
    while (cands.length && done < maxChanges) {
      const i = rng.weightedIndex(cands.map((x) => x.s));
      const { m } = cands.splice(i, 1)[0];
      const trial = clone(b);
      if (!m.apply(trial, base)) continue;
      // weight budget: if over, shed armour (lightest grade first) until it fits, else give up on the mod
      let w = buildWeight(trial), shed = 0;
      while (!w.ok && shed < 4) { if (!shedArmour(trial, m.id)) break; shed++; w = buildWeight(trial); }
      if (!w.ok) continue;
      const phrase = trial._lastPhrase; delete trial._lastPhrase;
      for (const k of Object.keys(trial)) b[k] = trial[k];
      for (const k of Object.keys(b)) if (!(k in trial)) delete b[k];
      b._mods = (b._mods || []).concat([m.id]).slice(-8);
      changes[R.id].push(m.id);
      notes[R.id].push(m.note(r, R.name, crew.name, b, phrase) + (shed ? ' Some armour came off to make weight.' : ''));
      done++;
    }
    if (!done) notes[R.id].push(r.winRate >= 0.5 ? `${crew.name} left ${R.name} alone after a ${rec.wins}-${rec.losses} season: if it isn't broken...` : `${crew.name} could not find weight for changes, so ${R.name} runs unchanged.`);
    delete b._lastPhrase;
    builds[R.id] = b;
  }
  return { builds, notes, changes };
}

function shedArmour(b, keepFor) {
  if (!b.armour || !b.armour.faces.length) return false;
  const gi = GRADES.indexOf(b.armour.grade);
  if (keepFor !== 'side_armour' && keepFor !== 'top_armour' && gi > 0) { b.armour.grade = GRADES[gi - 1]; return true; }
  const order = ['rear', 'top', 'front', 'left', 'right'];
  for (const f of order) { const i = b.armour.faces.indexOf(f); if (i >= 0 && b.armour.faces.length > 1) { b.armour.faces.splice(i, 1); return true; } }
  return false;
}
