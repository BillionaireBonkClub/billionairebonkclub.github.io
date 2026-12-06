// simulateMatch: a full best-of-3 short-set match (first to 4 games, sudden-death tiebreak at 3-3, no-ad deciding points, a
// match tiebreak for the third set), point by point and shot by shot, driven by two TennisAgents. Produces MatchData
// (docs/tennis-api.md). Pure + deterministic.
import { Rng } from '../rng.js';
import { getPlayer } from '../roster.js';
import { ENGINE_VERSION } from '../version.js';
import { TennisAgent, planFor } from './brain.js';
import { buildPost, tagPoint } from './post.js';
import { coachFor } from '../coaches.js';
import { playPoint, TUNE } from './point.js';
import { clamp, r2, r3 } from '../dmath.js';

export { TUNE };
export const FORMAT = { id: 'fast4', setGames: 4, tbAt: 3, tbTo: 5, mtbTo: 7, suddenDeath: true, noAd: true, sets: 3 };

// 128-bit-ish hash (4 x FNV-1a 32 with different offsets) -> 32 hex chars
export function hashStr(s) {
  let h = [0x811c9dc5, 0x01000193 ^ 0x5bd1e995, 0x9747b28c, 0x2545f491];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    for (let j = 0; j < 4; j++) { h[j] ^= c + j; h[j] = Math.imul(h[j], 16777619); }
  }
  return h.map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
}

function newStats() {
  return { points: 0, aces: 0, dfs: 0, firstIn: 0, firstServes: 0, firstPct: 0, firstWon: 0, secondWon: 0, secondServes: 0,
    servePts: 0, servePtsWon: 0, returnPtsWon: 0, winners: 0, ues: 0, forced: 0, bpFaced: 0, bpSaved: 0, bpChances: 0, bpWon: 0,
    netPts: 0, netWon: 0, svPts: 0, rallyAvg: 0, longest: 0, distance: 0, topServe: 0, holds: 0, serviceGames: 0, breaks: 0 };
}

// Format: best of 3 sets; a set = first to 4 games, at 3-3 a tiebreak = first to 5 points, sudden death at 4-4
// (receiver chooses the side); no-ad games (deciding point at 40-40, receiver chooses); the third set is a match
// tiebreak = first to 7 points, sudden death at 6-6. Ends change after odd games, every 4 (set tb) / 6 (match tb) points.
// t2 opts.cond = [Cond, Cond] (tournament.conditionsFor): { attrs (today, after training/age/injury), fatigue 0..1 carried
// in, form -1..1 (recent results), injury, age, phase, rank, coach, focus }. Missing = a fresh, neutral player.
export function simulateMatch(opts = {}) {
  const b1 = getPlayer(opts.p1), b2 = getPlayer(opts.p2);
  if (!b1 || !b2) throw new Error('simulateMatch: unknown players ' + opts.p1 + ' / ' + opts.p2);
  const cond = [opts.cond && opts.cond[0] || null, opts.cond && opts.cond[1] || null];
  const withAttrs = (p, c) => (c && c.attrs ? { ...p, attrs: { ...p.attrs, ...c.attrs } } : p);
  const p1 = withAttrs(b1, cond[0]), p2 = withAttrs(b2, cond[1]);
  const seed = String(opts.seed ?? 'tennis');
  const rng = new Rng('tm:' + seed);
  const brains = opts.brains || [null, null];
  const coaches = [coachFor(p1.id), coachFor(p2.id)];
  const ag = [
    new TennisAgent(p1, p2, 0, rng.fork('a0'), rng.fork('say0'), brains[0], cond[0], coaches[0]),
    new TennisAgent(p2, p1, 1, rng.fork('a1'), rng.fork('say1'), brains[1], cond[1], coaches[1]),
  ];
  const plans = [planFor(p1, p2, brains[0], cond[0], coaches[0]), planFor(p2, p1, brains[1], cond[1], coaches[1])];
  // the day: good / bad days (hidden until after the match), nerves for big points (mental + the day), career form
  const dayRng = rng.fork('day');
  const dayForm = [0, 1].map(() => { const g = dayRng.gauss(0, 1); return r2(clamp(g, -2.2, 2.2)); });
  const nerve = [p1, p2].map((p) => clamp((0.72 - p.attrs.mental / 100) * 1.7 + dayRng.gauss(0, 0.16), -0.35, 0.7));
  const mk = (p, i) => ({ p, a: ag[i].a, T: ag[i].T, x: 0, z: 0, end: i === 0 ? -1 : 1, dist: 0, fat: 0, atNet: false,
    formMul: 1 - 0.035 * dayForm[i], legs: 1 + 0.02 * dayForm[i], nerve: nerve[i] });
  const st = [mk(p1, 0), mk(p2, 1)];
  for (let k = 0; k < 2; k++) {
    const c = cond[k];
    if (c && c.form) ag[k].conf = clamp(0.22 * c.form, -0.3, 0.3);
  }
  const physRng = rng.fork('phys');
  const M = {
    rng: physRng, st, ag,
    pressure(s, imp) {
      if (!imp) return 1;
      // clutch players get sharper on big points, nervy ones tighten up (t2: per-match nerves, scaled by mental)
      return clamp(1 + imp * s.nerve * 0.6, 0.82, 1.45);
    },
  };
  for (const a of ag) a.gamePlan();
  // first server: the coin toss
  let gameServer = rng.fork('toss').chance(0.5) ? 0 : 1;
  const points = [];
  const sets = [];
  const setsWon = [0, 0];
  const gamesTot = [0, 0];
  let tiebreaks = 0;
  const brk = []; // pending breaks: { afterPoint, kind }
  const stats = [newStats(), newStats()];
  let setNo = 0, matchOver = false, winner = null;
  const capFat = (s) => TUNE.fatCap0 + TUNE.fatCap1 * s.a.stamina * s.a.stamina;
  // fatigue carried in from earlier matches (career / earlier rounds today) + injuries drain faster
  for (let k = 0; k < 2; k++) { const c = cond[k]; if (c && c.fatigue) st[k].dist = capFat(st[k]) * 0.08 * clamp(c.fatigue, 0, 1); }
  const flipEnds = () => { st[0].end *= -1; st[1].end *= -1; };
  let gameNo = 0;

  function playOne(server, deuce, sc, flags) {
    const i = points.length;
    const imp = flags.big === 'mp' ? 1.3 : flags.big ? 1 : flags.tight ? 0.5 : 0;
    for (let k = 0; k < 2; k++) {
      st[k].fat = clamp(st[k].dist / capFat(st[k]), 0, 1.2);
      ag[k].beforePoint({ i, server, big: flags.big, bigFor: flags.bigFor, set: setNo, deuce, tb: !!flags.tb, tbStart: flags.tbStart, mtb: flags.mtb, fatigue: st[k].fat });
    }
    const body = playPoint(M, server, deuce, imp);
    const pt = {
      i, set: setNo, game: gameNo, server, ends: st[0].end, deuce, tb: !!flags.tb, mtb: !!flags.mtb,
      score_before: sc, big: flags.big || null, bp: !!flags.bp, sp: !!flags.sp, mp: !!flags.mp,
      shots: body.shots, end: body.end, winner: body.winner, dur: body.dur, rally: body.rally, serves: body.serves, sv: body.sv,
    };
    const prevPt = points[points.length - 1];
    pt.streak = prevPt && prevPt.winner === body.winner ? prevPt.streak + 1 : 1;
    tagPoint(pt, body, flags);
    points.push(pt);
    // stats
    const w = body.winner, l = 1 - w, sS = stats[server], rS = stats[1 - server];
    stats[w].points++;
    sS.servePts++; if (w === server) sS.servePtsWon++; else rS.returnPtsWon++;
    sS.firstServes++;
    if (body.serves === 1) { sS.firstIn++; if (w === server) sS.firstWon++; }
    else { sS.secondServes++; if (body.end !== 'double_fault' && w === server) sS.secondWon++; }
    for (const sh of body.shots) if (sh.kind === 'serve' && sh.speed > stats[sh.by].topServe) stats[sh.by].topServe = sh.speed;
    if (body.end === 'ace') sS.aces++;
    if (body.end === 'double_fault') sS.dfs++;
    if (body.end === 'winner') stats[w].winners++;
    if (body.end === 'unforced') stats[l].ues++;
    if (body.end === 'forced') stats[w].forced++;
    for (let k = 0; k < 2; k++) if (body.netBy[k]) { stats[k].netPts++; if (w === k) stats[k].netWon++; }
    if (body.sv) stats[server].svPts++;
    if (flags.bp) { sS.bpFaced++; rS.bpChances++; if (w === server) sS.bpSaved++; else rS.bpWon++; }
    for (let k = 0; k < 2; k++) { stats[k].rallyAvg += body.rally; if (body.rally > stats[k].longest) stats[k].longest = body.rally; }
    // agents perceive
    for (let k = 0; k < 2; k++) ag[k].observePoint(pt, { imp, myNet: body.netBy[k], oppNet: body.netBy[1 - k] });
    // a little recovery between points
    for (let k = 0; k < 2; k++) st[k].dist = Math.max(0, st[k].dist - 1.5 * (0.5 + st[k].a.stamina));
    return w;
  }

  // ------------------------------------------------ a standard game (no-ad)
  function playGame(server, setGames) {
    const p = [0, 0];
    gameNo++;
    stats[server].serviceGames++;
    for (;;) {
      const deciding = p[0] === 3 && p[1] === 3;
      const recv = 1 - server;
      let deuce = (p[0] + p[1]) % 2 === 0;
      if (deciding) deuce = ag[recv].chooseDecidingSide();
      // what is at stake
      const flags = {};
      const gp = [p[0] >= 3 && p[0] > p[1] || deciding, p[1] >= 3 && p[1] > p[0] || deciding];
      if (gp[recv]) { flags.bp = true; flags.big = 'bp'; flags.bigFor = recv; }
      for (let k = 0; k < 2; k++) {
        if (!gp[k]) continue;
        const g2 = setGames.slice(); g2[k]++;
        const winsSet = g2[k] >= FORMAT.setGames; // (3-3 goes to a tiebreak, so 4 games always wins the set)
        if (winsSet) { flags.sp = true; flags.big = 'sp'; flags.bigFor = k; if (setsWon[k] === 1) { flags.mp = true; flags.big = 'mp'; } }
      }
      if (deciding && !flags.big) { flags.big = 'decider'; }
      if (!flags.big && p[0] >= 2 && p[1] >= 2) flags.tight = true;
      const sc = { sets: setsWon.slice(), games: setGames.slice(), points: p.slice() };
      const w = playOne(server, deuce, sc, flags);
      p[w]++;
      if (p[w] >= 4) return w;
    }
  }
  // ------------------------------------------------ tiebreak (first to `to`, sudden death)
  function playTiebreak(firstServer, setGames, to, mtb) {
    const p = [0, 0];
    gameNo++;
    tiebreaks++;
    let n = 0;
    for (;;) {
      const server = n === 0 ? firstServer : (Math.floor((n - 1) / 2) % 2 === 0 ? 1 - firstServer : firstServer);
      let deuce = n % 2 === 0;
      const flags = { tb: true, mtb, tbStart: n === 0 };
      const sudden = p[0] === to - 1 && p[1] === to - 1;
      if (sudden) {
        // sudden death: one point for the set (or the match); the receiver chooses the side
        deuce = ag[1 - server].chooseDecidingSide();
        flags.sp = true; flags.big = 'decider'; flags.bigFor = null;
        if (mtb || setsWon[0] === 1 || setsWon[1] === 1) flags.mp = true;
      } else for (let k = 0; k < 2; k++) {
        if (p[k] >= to - 1 && p[k] > p[1 - k]) {
          flags.sp = true; flags.big = 'sp'; flags.bigFor = k;
          if (setsWon[k] === 1 || mtb) { flags.mp = true; flags.big = 'mp'; }
        }
      }
      if (!flags.big && p[0] + p[1] >= to + (mtb ? 2 : 0) - 2 && Math.abs(p[0] - p[1]) <= 1) flags.tight = true;
      const sc = { sets: setsWon.slice(), games: setGames.slice(), points: p.slice() };
      const w = playOne(server, deuce, sc, flags);
      p[w]++; n++;
      if (n % (to <= 5 ? 4 : 6) === 0) { flipEnds(); brk.push({ after: points.length - 1, kind: 'changeover' }); }
      if (p[w] >= to) return { w, p }; // first to `to` (sudden death at to-1 all)
    }
  }

  while (!matchOver) {
    setNo++;
    const g = [0, 0];
    gameNo = 0;
    let tbScore = null;
    if (setsWon[0] === 1 && setsWon[1] === 1) {
      // match tiebreak
      const r = playTiebreak(gameServer, g, FORMAT.mtbTo, true);
      g[r.w] = r.p[r.w]; g[1 - r.w] = r.p[1 - r.w];
      sets.push([r.p[0], r.p[1], null]);
      gamesTot[r.w] += 1;
      setsWon[r.w]++;
      gameServer = 1 - gameServer;
      matchOver = true; winner = r.w;
      brk.push({ after: points.length - 1, kind: 'end' });
      ag[0].setBreak({ i: points.length, setWinner: r.w, matchOver: true });
      break;
    }
    for (;;) {
      if (g[0] === FORMAT.tbAt && g[1] === FORMAT.tbAt) {
        const r = playTiebreak(gameServer, g, FORMAT.tbTo, false);
        g[r.w]++;
        gamesTot[r.w]++;
        tbScore = r.p;
        gameServer = 1 - gameServer;
        break;
      }
      const server = gameServer;
      const w = playGame(server, g);
      g[w]++; gamesTot[w]++;
      if (w === server) stats[server].holds++; else stats[w].breaks++;
      gameServer = 1 - gameServer;
      const done = (g[0] >= FORMAT.setGames || g[1] >= FORMAT.setGames);
      if (done) break;
      if ((g[0] + g[1]) % 2 === 1) {
        flipEnds();
        brk.push({ after: points.length - 1, kind: 'changeover' });
        for (const a of ag) a.changeover({ i: points.length });
      }
    }
    const sw = g[0] > g[1] ? 0 : 1;
    setsWon[sw]++;
    sets.push([g[0], g[1], tbScore ? Math.min(tbScore[0], tbScore[1]) : null]);
    if ((g[0] + g[1]) % 2 === 1) flipEnds();
    if (setsWon[sw] === 2) { matchOver = true; winner = sw; brk.push({ after: points.length - 1, kind: 'end' }); break; }
    brk.push({ after: points.length - 1, kind: 'set' });
    for (const a of ag) { a.setBreak({ i: points.length, setWinner: sw, matchOver: false }); a.changeover({ i: points.length }); }
    // set break: some recovery
    for (const s of st) s.dist *= 0.85;
  }

  // ------------------------------------------------ stats finish
  for (let k = 0; k < 2; k++) {
    const s = stats[k];
    s.firstPct = s.firstServes ? Math.round(100 * s.firstIn / s.firstServes) : 0;
    s.rallyAvg = points.length ? r2(s.rallyAvg / points.length) : 0;
    s.distance = Math.round(st[k].dist + 0); // (dist is reduced by recovery; keep a separate total below)
  }
  // total distance run (sum of movement, recomputed from the shots: hitter run from previous position)
  const run = [0, 0];
  for (const pt of points) {
    const pos = [null, null];
    for (const sh of pt.shots) {
      const k = sh.by;
      if (pos[k]) { const dx = sh.from[0] - pos[k][0], dz = sh.from[1] - pos[k][1]; run[k] += Math.sqrt(dx * dx + dz * dz); }
      pos[k] = sh.from;
      pos[1 - k] = sh.opp;
    }
  }
  stats[0].distance = Math.round(run[0]); stats[1].distance = Math.round(run[1]);

  // ------------------------------------------------ playback timeline (rallies at real speed, dead time compressed)
  const brkAfter = new Map();
  for (const b of brk) brkAfter.set(b.after, b.kind);
  const play = points.reduce((a, p) => a + p.dur, 0);
  const nCh = brk.filter((b) => b.kind === 'changeover').length, nSet = brk.filter((b) => b.kind === 'set').length;
  const nGaps = points.length - 1 - nCh - nSet;
  // t2 pacing: less dead time (match phase 16:00; target 10-15 min). Rallies stay real speed.
  const START = 6, END = 6;
  let G = 3.9, CH = 10, SB = 16;
  const total = (g, c, s) => START + play + nGaps * g + nCh * c + nSet * s + END;
  const MAXD = 955, MIND = 600;
  if (total(G, CH, SB) > MAXD) {
    // scale the dead time down (floors: 1.4 s between points, 4 s changeovers, 6 s set breaks)
    let lo = 0, hi = 1;
    for (let it = 0; it < 30; it++) { const mid = (lo + hi) / 2; if (total(Math.max(1.4, G * mid), Math.max(4, CH * mid), Math.max(6, SB * mid)) > MAXD) hi = mid; else lo = mid; }
    G = Math.max(1.4, G * lo); CH = Math.max(4, CH * lo); SB = Math.max(6, SB * lo);
  } else if (total(G, CH, SB) < MIND) {
    const f = Math.min(1.3, (MIND - START - END - play) / Math.max(1, nGaps * G + nCh * CH + nSet * SB));
    G *= f; CH *= f; SB *= f;
  }
  // marathon guard (rare, ~1-2% of matches): if even the minimum dead time cannot fit the 18:00 match phase, the least
  // interesting ordinary points are not animated: timeline[i].skip = true and they last SKIP_D s (a score flash).
  const SKIP_D = 1.2;
  const shown = points.map((p) => p.dur);
  let over = total(G, CH, SB) - MAXD;
  if (over > 0) {
    const cand = points.filter((p, i) => i > 0 && i < points.length - 1 && !p.big && !p.tb && !p.bp && !p.sp && p.end !== 'ace')
      .map((p) => ({ i: p.i, interest: p.rally * 0.35 + (p.end === 'winner' ? 2 : 0) + (p.shots.some((x) => x.q > 0.85) ? 1.5 : 0), dur: p.dur }))
      .sort((x, y) => x.interest - y.interest || y.dur - x.dur || x.i - y.i);
    for (const c of cand) { if (over <= 0) break; if (c.dur <= SKIP_D) continue; shown[c.i] = SKIP_D; over -= c.dur - SKIP_D; }
  }
  const timeline = [], breaks = [];
  let T0 = START;
  breaks.push({ t0: 0, t1: START, kind: 'start' });
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const tl = { i, t0: r2(T0), t1: r2(T0 + shown[i]) };
    if (shown[i] !== p.dur) tl.skip = true;
    timeline.push(tl);
    T0 += shown[i];
    if (i === points.length - 1) { breaks.push({ t0: r2(T0), t1: r2(T0 + END), kind: 'end' }); T0 += END; break; }
    const kd = brkAfter.get(i) || 'point';
    const gap = kd === 'changeover' ? CH : kd === 'set' ? SB : G;
    breaks.push({ t0: r2(T0), t1: r2(T0 + gap), kind: kd });
    T0 += gap;
  }
  const duration = r2(T0);
  // ------------------------------------------------ thoughts -> playback time
  const thoughts = [];
  for (const a of ag) for (const th of a.thoughtsOut) {
    const i = Math.min(th.i, points.length - 1);
    let t;
    if (th.when === 'after') t = (timeline[Math.min(th.i - 1, points.length - 1)] || timeline[0]).t1 + 1.2;
    else if (th.i === 0) t = 1 + th.player * 2.5;
    else t = timeline[i].t0 - 3.5 + th.player * 1.4;
    if (th.i >= points.length) t = duration - END + 1;
    thoughts.push({ t: r2(Math.max(0, t)), i, player: th.player, kind: th.kind, text: th.text });
  }
  thoughts.sort((x, y) => x.t - y.t || x.player - y.player);
  // ------------------------------------------------ highlights
  const hl = points.map((p) => {
    let s = p.rally * 0.6;
    if (p.end === 'winner') s += 3; if (p.end === 'ace') s += 1.5;
    if (p.big) s += p.big === 'mp' ? 5 : 3;
    if (p.tb) s += 1;
    const last = p.shots[p.shots.length - 1];
    if (last.kind === 'smash' || last.kind === 'lob' || last.kind === 'drop') s += 1.5;
    if (p.shots.some((x) => x.q > 0.85)) s += 1.5;
    // t2: the intense stuff first (boom finishes, escalations, dives, passing shots, saved big points)
    if (p.tags.includes('boom')) s += 2.5;
    if (p.tags.includes('escalation')) s += 1 + 2 * p.heat;
    if (p.tags.includes('diving')) s += 1.5;
    if (p.tags.includes('passing')) s += 2;
    if (p.tags.includes('saved')) s += 1;
    const kind = p.end === 'ace' ? 'ace' : p.rally >= 12 ? 'rally' : last.kind === 'lob' ? 'lob' : last.kind === 'drop' ? 'drop' : last.kind === 'smash' ? 'smash' : p.end === 'winner' ? 'winner' : 'point';
    return { i: p.i, score: r2(s), kind };
  }).sort((a, b) => b.score - a.score || a.i - b.i).slice(0, 10);
  const KN = { fh: 'forehand', bh: 'backhand', slice: 'slice', volley: 'volley', smash: 'smash', lob: 'lob', drop: 'drop shot', serve: 'serve' };
  const nm = [p1.name, p2.name];
  for (const h of hl) {
    const p = points[h.i];
    const by = nm[p.winner], other = nm[1 - p.winner];
    const last = p.shots[p.shots.length - 1];
    let what;
    if (p.end === 'ace') what = `${by} ace at ${Math.round(last.speed * 3.6)} km/h`;
    else if (p.end === 'double_fault') what = `${other} double fault`;
    else if (p.end === 'winner') what = `${by} ${KN[last.kind] || 'shot'} winner`;
    else what = `${other} ${KN[last.kind] || 'shot'} ${last.outcome === 'net' ? 'into the net' : last.miss === 'wide' ? 'wide' : 'long'}${p.end === 'forced' ? ' under pressure' : ''}`;
    const pre = p.mp ? 'Match point: ' : p.big === 'decider' && p.tb ? 'Sudden death: ' : p.sp ? 'Set point: ' : p.bp ? 'Break point: ' : '';
    h.text = pre + (p.rally >= 10 ? `${p.rally}-shot rally, ${what}` : what);
  }
  // ------------------------------------------------ result
  const score = sets.map((s) => (s[2] !== null && s[2] !== undefined && sets.indexOf(s) < 2 ? `${s[0]}-${s[1]}(${s[2]})` : `${s[0]}-${s[1]}`)).join(' ');
  const mtb = sets.length === 3;
  const result = {
    winner, score, sets: sets.map((s) => [s[0], s[1]]), setsWon: setsWon.slice(), games: gamesTot.slice(),
    totalGames: gamesTot[0] + gamesTot[1], tiebreaks, firstSet: sets[0][0] > sets[0][1] ? 0 : 1, matchTiebreak: mtb, retired: false,
  };
  const scouting = [ag[0].notesOut(), ag[1].notesOut()];
  // structured mid-match changes -> playback time (just before the point they apply to)
  const changes = [];
  for (const a of ag) for (const c of a.changes) {
    const i = Math.min(c.i, points.length - 1);
    changes.push({ ...c, i, t: r2(Math.max(0, (timeline[i] || timeline[0]).t0 - 2)) });
  }
  changes.sort((x, y) => x.t - y.t || x.player - y.player);
  const condOut = cond.map((c, k) => (c ? { form: c.form ?? 0, fatigue: c.fatigue ?? 0, injury: c.injury || null, age: c.age ?? null,
    phase: c.phase || null, rank: c.rank ?? null, coach: c.coach || (coaches[k] && coaches[k].id), focus: c.focus || null }
    : { form: 0, fatigue: 0, injury: null, age: null, phase: null, rank: null, coach: coaches[k] && coaches[k].id, focus: null }));
  const core = { points, result, cond: condOut, dayForm };
  const hash = hashStr(seed + '|' + p1.id + '|' + p2.id + '|' + JSON.stringify(core) + JSON.stringify(thoughts) + JSON.stringify(changes));
  const info = [p1, p2].map((p) => ({ id: p.id, name: p.name, nickname: p.nickname, hand: p.hand, style: p.style, colours: p.colours, height: p.height }));
  const md = {
    v: 2, engine: ENGINE_VERSION, seed, format: FORMAT.id, day: opts.day ?? null, round: opts.round ?? null, slot: opts.slot ?? null,
    players: [p1.id, p2.id], info, points, timeline, breaks, duration, thoughts, highlights: hl, stats, result, scouting,
    cond: condOut, pre: { plans, h2h: opts.h2h || null, injuries: condOut.map((c) => c.injury) }, changes, hash,
  };
  md.post = buildPost(md, dayForm);
  return md;
}
