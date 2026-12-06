// ROBO ARENA driver memory (engine r2). Pure + deterministic (plain arithmetic, fixed iteration orders).
// PART OF THE r2 ENGINE: the memory fold decides the sim input of every r2 slot, so changing it changes r2 results.
// Freeze it with the engine (a later engine gets its own copy).
//
//   foldMemory(state, summaries)  -> state     every finished slot's summary, in (season, slot) order, all seasons
//   memoryInput(state, robots)    -> { id: MemoryInput }   the compact sim input for one match (docs/robo-api.md v2)
//   biasFor(mem, oppId, oppArch)  -> how the driver adjusts vs that opponent (used by driver.js and the crew plan)
//   memoryNotes(mem, opps, archOf)-> [MemoryNote] strongest first (thought feed + pre-match show data)
//   crewPlan(id, arch, mode, opps, archOf, mem) -> Plan
export const MEMORY_VERSION = 'm1';

const CH_SLOT = 287;
export const WPN = { drum: 'drum', vdisc: 'disc', hbar: 'bar', shell: 'shell', flipper: 'flipper', wedge: 'wedge', crusher: 'jaws', clamp: 'clamp', hammer: 'axe', sidesaws: 'saws', tank: 'saw', multibot: 'pods' };
export const ARCH_PLURAL = { drum: 'drum spinners', vdisc: 'vertical discs', hbar: 'bar spinners', shell: 'shell spinners', flipper: 'flippers', wedge: 'wedges', crusher: 'crushers', clamp: 'clampers', hammer: 'axe robots', sidesaws: 'saw robots', tank: 'saw tanks', multibot: 'multibots' };
const SPINNERS = new Set(['drum', 'vdisc', 'hbar', 'shell']);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const r0 = (v) => Math.round(v);

export function emptyMemory() { return { v: MEMORY_VERSION, n: 0, through: null, robots: {} }; }
const facts = () => ({ m: 0, w: 0, l: 0, d: 0, last: null, lostSide: { left: 0, right: 0, front: 0, rear: 0 }, lostKind: {}, flippedBy: 0, pittedBy: 0, outBy: 0, koBy: 0, beatBy: { KO: 0, PIT: 0, OUT: 0, JUDGES: 0 }, dmgFor: 0, dmgAgainst: 0 });
const robotMem = (S, id) => S.robots[id] || (S.robots[id] = { self: { fights: 0, pitted: 0, outed: 0, hazardDmg: 0, flipped: 0 }, vs: {}, arch: {} });

/** which side of the robot a part id is on: 'left'|'right'|'front'|'rear'|null (robot frame: +X = left) */
export function sideOf(pid) {
  const p = String(pid || '').replace(/_\d$/, '');
  let m = /^armour_(front|rear|left|right)$/.exec(p); if (m) return m[1];
  m = /^(?:wheel_[a-z]*|track_|skirt_|arm_|saw_)(l|r)$/.exec(p); if (m) return m[1] === 'l' ? 'left' : 'right';
  if (/^(drum|disc|bar|flipper|wedge|forks|nose|beak|clamp|hammer|axe|spikes|flamer)/.test(p)) return 'front';
  if (/^(fin|mast|srimech)/.test(p)) return 'rear';
  return null;
}
const kindOf = (pid) => String(pid || '').replace(/_\d$/, '').split('_')[0];

/** the result of `a` vs `b` in summary s: 'W' | 'L' | 'D' | null (met, no decision between them) */
function resultVs(s, a, b) {
  if (s.result.method === 'DRAW') return 'D';
  const wa = s.per[a].won, wb = s.per[b].won;
  if (wa && !wb) return 'W';
  if (wb && !wa) return 'L';
  const ea = s.per[a].elim, eb = s.per[b].elim;
  if (ea && ea.by === b) return 'L';
  if (eb && eb.by === a) return 'W';
  return null;
}

/** fold summaries (ascending (season, slot)) into the memory state. Mutates + returns state. */
export function foldMemory(state, summaries) {
  const S = state || emptyMemory();
  for (const s of summaries) {
    if (!s || !s.per) continue;
    const ids = s.robots, one = s.mode === '1v1';
    const sev = s.severList || (s.firstSever ? [s.firstSever] : []);
    for (let i = 0; i < ids.length; i++) {
      const a = ids[i], pa = s.per[a], M = robotMem(S, a);
      M.self.fights++; M.self.pitted += pa.pitted || 0; M.self.outed += pa.outed || 0; M.self.flipped += pa.flipped || 0;
      M.self.hazardDmg = r0(M.self.hazardDmg + (pa.hazardDmg || 0));
      for (let j = 0; j < ids.length; j++) {
        const b = ids[j]; if (b === a) continue;
        const pb = s.per[b];
        if (s.mode === '2v2' && pb.team === pa.team) continue; // team-mates are not opponents
        const arch = pb.archetype;
        for (const F of [M.vs[b] || (M.vs[b] = facts()), M.arch[arch] || (M.arch[arch] = facts())]) {
          F.m++;
          const res = resultVs(s, a, b);
          if (res === 'W') { F.w++; if (F.beatBy[s.result.method] != null) F.beatBy[s.result.method]++; }
          else if (res === 'L') F.l++;
          else if (res === 'D') F.d++;
          if (F === M.vs[b]) F.last = { key: s.key || null, res: res || '-', method: s.result.method };
          for (const e of sev) if (e.robot === a && e.by === b) {
            const sd = sideOf(e.pid); if (sd) F.lostSide[sd]++;
            if (!s.severList && one) continue; // r1 summaries: kinds come from lostKinds below
            const k = kindOf(e.pid); F.lostKind[k] = (F.lostKind[k] || 0) + 1;
          }
          if (one && !s.severList) for (const k of Object.keys(pa.lostKinds || {}).sort()) F.lostKind[k] = (F.lostKind[k] || 0) + pa.lostKinds[k];
          if (one) { F.flippedBy += pa.flipped || 0; F.dmgFor = r0(F.dmgFor + (pa.dealt || 0)); F.dmgAgainst = r0(F.dmgAgainst + (pa.taken || 0)); }
          if (pa.elim && pa.elim.by === b) {
            if (pa.elim.method === 'PIT') F.pittedBy++; else if (pa.elim.method === 'OUT') F.outBy++; else if (pa.elim.method === 'KO') F.koBy++;
          }
        }
      }
    }
    S.n++;
    if (s.season != null && s.slot != null) S.through = { season: s.season, slot: s.slot };
  }
  return S;
}

const clone = (o) => JSON.parse(JSON.stringify(o));
/** the sim input for one match: per robot, only the opponents + archetypes present */
export function memoryInput(state, robots, teams = null, archOf = {}) {
  const out = {};
  robots.forEach((id, i) => {
    const M = state && state.robots[id];
    const vs = {}, arch = {};
    if (M) {
      robots.forEach((o, j) => {
        if (o === id || (teams && teams[i] === teams[j])) return; // self / team-mate
        if (M.vs[o]) vs[o] = clone(M.vs[o]);
        const a = archOf[o];
        if (a && M.arch[a]) arch[a] = clone(M.arch[a]);
      });
    }
    out[id] = { vs, arch, self: M ? clone(M.self) : { fights: 0, pitted: 0, outed: 0, hazardDmg: 0, flipped: 0 } };
  });
  return out;
}

/** driver bias vs one opponent from its memory. Direct history first; archetype history at half weight. */
export function biasFor(mem, oppId, oppArch) {
  const none = { respect: 0, confidence: 0, avoidSide: null, pushHazard: 0, revenge: 0, hazardWary: 0, src: null };
  if (!mem) return none;
  const self = mem.self || {};
  const hazardWary = self.fights >= 3 ? clamp(((self.pitted || 0) + (self.outed || 0)) / Math.max(4, self.fights) * 2.5 + (self.hazardDmg || 0) / (self.fights * 150), 0, 1) : 0;
  let F = mem.vs && mem.vs[oppId], wgt = 1, src = 'vs';
  if (!F || !F.m) { F = mem.arch && mem.arch[oppArch]; wgt = 0.5; src = 'arch'; }
  if (!F || !F.m) return { ...none, hazardWary };
  const lost = F.lostSide.left + F.lostSide.right + F.lostSide.front + F.lostSide.rear;
  const elimBy = F.koBy + F.pittedBy + F.outBy;
  const respect = clamp(0.22 * (F.l - F.w) + 0.12 * lost / Math.max(1, F.m) + 0.12 * Math.min(3, F.flippedBy) / Math.max(1, F.m) + 0.25 * elimBy / Math.max(1, F.m), 0, 1) * wgt;
  const confidence = clamp(0.22 * (F.w - F.l) + 0.15 * (F.beatBy.PIT + F.beatBy.OUT + F.beatBy.KO) / Math.max(1, F.m), 0, 1) * wgt;
  let avoidSide = null;
  if (F.lostSide.left > F.lostSide.right) avoidSide = 'left'; else if (F.lostSide.right > F.lostSide.left) avoidSide = 'right';
  const pushHazard = clamp((F.beatBy.PIT + F.beatBy.OUT) / Math.max(1, F.m) * 1.5, 0, 1) * wgt;
  const revenge = src === 'vs' && F.last && F.last.res === 'L' ? 1 : 0;
  return { respect: Math.round(respect * 1000) / 1000, confidence: Math.round(confidence * 1000) / 1000, avoidSide, pushHazard: Math.round(pushHazard * 1000) / 1000, revenge, hazardWary: Math.round(hazardWary * 1000) / 1000, src };
}

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const METHOD_WORD = { KO: 'knockout', PIT: 'the pit', OUT: 'throwing it out', JUDGES: 'the judges' };

/**
 * What a robot remembers about the opponents in a match, strongest first.
 * opps: [oppId]; archOf: { id: archetype }; names: { id: name } -> [{ code, opp, arch, ref, n, text, score }]
 */
export function memoryNotes(mem, opps, archOf = {}, names = {}) {
  const out = [];
  if (!mem) return out;
  const nm = (id) => names[id] || id;
  const archSeen = new Set();
  for (const o of opps) {
    const F = mem.vs && mem.vs[o];
    const wpn = WPN[archOf[o]] || 'weapon';
    if (F && F.m) {
      const ref = F.last ? F.last.key : null;
      const sides = ['left', 'right', 'front', 'rear'].filter((s) => F.lostSide[s] > 0).sort((a, b) => F.lostSide[b] - F.lostSide[a]);
      if (sides.length && (sides[0] === 'left' || sides[0] === 'right')) {
        const k = Object.keys(F.lostKind).sort((a, b) => F.lostKind[b] - F.lostKind[a] || (a < b ? -1 : 1))[0] || 'part';
        const other = sides[0] === 'left' ? 'right' : 'left';
        out.push({ code: 'lost_part', opp: o, arch: null, ref, n: F.lostSide[sides[0]], score: 5 + F.lostSide[sides[0]], text: `Last time its ${wpn} tore my ${sides[0]} ${k === 'wheel' || k === 'track' || k === 'skirt' || k === 'armour' ? k : 'side'} off. Keep it on my ${other}.` });
      } else if (sides.length) {
        out.push({ code: 'lost_part', opp: o, arch: null, ref, n: F.lostSide[sides[0]], score: 4 + F.lostSide[sides[0]], text: `${nm(o)} has cut parts off my ${sides[0]} before. Don't give it that angle.` });
      }
      if (F.koBy) out.push({ code: 'koed_by', opp: o, arch: null, ref, n: F.koBy, score: 6 + F.koBy, text: `${nm(o)} has knocked me out ${F.koBy === 1 ? 'before' : F.koBy + ' times'}. Not again.` });
      if (F.pittedBy + F.outBy) out.push({ code: 'pitted_by', opp: o, arch: null, ref, n: F.pittedBy + F.outBy, score: 5.5 + F.pittedBy + F.outBy, text: `${nm(o)} ${F.pittedBy ? 'put me in the pit' : 'threw me out'} last time. Stay off the edges.` });
      if (F.flippedBy >= 2) out.push({ code: 'flipped_by', opp: o, arch: null, ref, n: F.flippedBy, score: 4 + F.flippedBy * 0.5, text: `It flipped me ${plural(F.flippedBy, 'time')} when we met. Don't let it under my front.` });
      if (F.last && F.last.res === 'W') {
        const pit = F.beatBy.PIT + F.beatBy.OUT > 0;
        out.push({ code: 'beat_before', opp: o, arch: null, ref, n: F.w, score: 3 + F.w * 0.6 + (pit ? 1 : 0), text: pit ? `I put ${nm(o)} ${F.beatBy.PIT ? 'in the pit' : 'out of the arena'} before. Find the hazard again.` : `Beat it ${F.w === 1 ? 'last time' : F.w + ' times now'}, by ${METHOD_WORD[F.last.method] || 'the judges'}. Same again.` });
      } else if (F.last && F.last.res === 'L') {
        out.push({ code: 'lost_before', opp: o, arch: null, ref, n: F.l, score: 3.5 + F.l * 0.6, text: F.l > 1 ? `${nm(o)} has beaten me ${F.l} times. Payback today.` : `${nm(o)} beat me last time. Payback.` });
      }
    } else if (archOf[o] && !archSeen.has(archOf[o])) {
      archSeen.add(archOf[o]);
      const A = mem.arch && mem.arch[archOf[o]];
      if (A && A.m >= 2) {
        const pl = ARCH_PLURAL[archOf[o]] || archOf[o];
        if (A.l >= A.w + 2) out.push({ code: 'arch_trouble', opp: o, arch: archOf[o], ref: null, n: A.l, score: 2.5 + (A.l - A.w) * 0.4, text: `Never met ${nm(o)}, but ${pl} have beaten me ${A.l} times in ${A.m}. Careful.` });
        else if (A.w >= A.l + 2) out.push({ code: 'arch_success', opp: o, arch: archOf[o], ref: null, n: A.w, score: 2 + (A.w - A.l) * 0.4, text: `First time against ${nm(o)}, but I've beaten ${pl} ${A.w} times in ${A.m}.` });
      }
    }
  }
  const self = mem.self || {};
  const haz = (self.pitted || 0) + (self.outed || 0);
  if (haz >= 2 && haz / Math.max(1, self.fights) >= 0.15) out.push({ code: 'hazard_wary', opp: null, arch: null, ref: null, n: haz, score: 2 + haz * 0.3, text: `The pit and the edges have caught me ${haz} times. Watch the floor.` });
  return out.sort((a, b) => b.score - a.score || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0)).map((x) => ({ ...x, score: Math.round(x.score * 100) / 100 }));
}

/** the crew chief's plan for a robot in a match (structured; `text` is a plain fallback line) */
export function crewPlan(id, arch, mode, opps, archOf = {}, mem = null, names = {}) {
  const nm = (x) => names[x] || x;
  const biases = opps.map((o) => ({ o, b: biasFor(mem, o, archOf[o]) }));
  const keys = [], avoid = [];
  let approach = { drum: 'hit_and_run', vdisc: 'hit_and_run', hbar: 'hit_and_run', shell: 'hit_and_run', flipper: 'bait', wedge: 'push_to_hazard',
    crusher: 'grab_and_carry', clamp: 'grab_and_carry', hammer: 'hammer_down', sidesaws: 'saw_sides', tank: 'saw_sides', multibot: 'swarm' }[arch] || 'brawl';
  if (SPINNERS.has(arch)) keys.push('spin_up_first');
  if (arch === 'flipper' || arch === 'wedge') keys.push('get_underneath');
  if (arch === 'crusher' || arch === 'clamp') keys.push('grab_and_drag');
  let focus = null, top = null;
  for (const x of biases) if (!top || x.b.respect + x.b.confidence + x.b.revenge * 0.3 > top.b.respect + top.b.confidence + top.b.revenge * 0.3) top = x;
  const fear = biases.slice().sort((a, b) => b.b.respect - a.b.respect)[0];
  if (fear && fear.b.respect >= 0.25) {
    keys.push('respect_weapon');
    if (fear.b.avoidSide) avoid.push(fear.b.avoidSide);
    if (!SPINNERS.has(arch) && approach !== 'grab_and_carry' && SPINNERS.has(archOf[fear.o])) approach = arch === 'flipper' ? 'bait' : 'flank';
  }
  const rev = biases.find((x) => x.b.revenge);
  if (rev) { keys.push('revenge'); if (mode !== '1v1') focus = rev.o; }
  const conf = biases.slice().sort((a, b) => b.b.confidence - a.b.confidence)[0];
  if (conf && conf.b.confidence >= 0.2) { keys.push('repeat_win'); if (conf.b.pushHazard > 0.2) approach = 'push_to_hazard'; if (mode !== '1v1' && !focus) focus = conf.o; }
  const wary = biases.length ? biases[0].b.hazardWary : 0;
  if (wary >= 0.3) { keys.push('stay_off_hazards'); avoid.push('hazards'); }
  if (!biases.some((x) => x.b.src === 'vs')) keys.push('first_meeting');
  if (mode === 'ffa4' && !focus) keys.push('outlast');
  if (!keys.includes('respect_weapon') && !keys.includes('outlast')) keys.push('go_early');
  const lead = {
    hit_and_run: 'Get the weapon up to speed, hit hard, back off and spin up again.',
    bait: 'Sit just outside its reach, let it commit, then get underneath.',
    flank: 'Stay off its front: come in from the side every time.',
    push_to_hazard: 'Win the shove and steer it into a hazard.',
    grab_and_carry: 'Get a grip, then drag it to the hazards.',
    hammer_down: 'Hold position, line it up, bring the axe down on the top.',
    saw_sides: 'Get alongside and let the saws work.',
    swarm: 'Split up and surround it: hit it from three sides.',
    brawl: 'Stay on it and win the exchanges.',
  }[approach];
  let tail = '';
  if (rev) tail = ` We owe ${nm(rev.o)} one.`;
  else if (fear && fear.b.respect >= 0.25 && fear.b.avoidSide) tail = ` Protect the ${fear.b.avoidSide} side against ${nm(fear.o)}.`;
  else if (conf && conf.b.confidence >= 0.2) tail = ` We know how to beat ${nm(conf.o)}.`;
  else if (wary >= 0.3) tail = ' And stay away from the hazards this time.';
  void top;
  return { approach, focus, avoid, keys, text: lead + tail };
}
