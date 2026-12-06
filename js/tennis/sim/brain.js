// TennisAgent: one per player per match. Perceives every shot, plans each serve / return / rally shot, keeps a model of
// the opponent (errors by wing, serve habits, net success, rally-length results), adapts at changeovers and set breaks,
// handles pressure, fatigue and momentum, and speaks its thoughts for the agent feed.
// Deterministic: all randomness from the Rng streams it is given. No Math.random, no clock, no platform trig.
import { clamp } from '../dmath.js';

// style tendencies: aggression, net (approach), sv (serve and volley on 1st / 2nd), drop, lob, slice share, cross bias,
// baseline depth (m behind the baseline when rallying), serve direction prefs [wide, body, T], power multiplier, spin
const STYLE = {
  big_server:           { aggr: 0.62, net: 0.22, sv1: 0.12, sv2: 0.0, drop: 0.04, lob: 0.05, slice: 0.12, cross: 0.55, depth: 1.0, serve: [0.42, 0.13, 0.45], pow: 1.10, top: 0.45 },
  serve_volley:         { aggr: 0.50, net: 0.55, sv1: 0.78, sv2: 0.08, drop: 0.10, lob: 0.06, slice: 0.35, cross: 0.55, depth: 0.6, serve: [0.42, 0.18, 0.40], pow: 0.98, top: 0.35 },
  aggressive_baseliner: { aggr: 0.70, net: 0.18, sv1: 0.02, sv2: 0.0, drop: 0.06, lob: 0.05, slice: 0.08, cross: 0.55, depth: 0.5, serve: [0.38, 0.22, 0.40], pow: 1.10, top: 0.65 },
  counter_puncher:      { aggr: 0.30, net: 0.08, sv1: 0.0, sv2: 0.0, drop: 0.07, lob: 0.14, slice: 0.18, cross: 0.62, depth: 1.8, serve: [0.36, 0.30, 0.34], pow: 0.94, top: 0.70 },
  all_court:            { aggr: 0.50, net: 0.30, sv1: 0.15, sv2: 0.02, drop: 0.10, lob: 0.09, slice: 0.20, cross: 0.55, depth: 0.9, serve: [0.38, 0.22, 0.40], pow: 1.0, top: 0.60 },
  grinder:              { aggr: 0.24, net: 0.06, sv1: 0.0, sv2: 0.0, drop: 0.05, lob: 0.16, slice: 0.10, cross: 0.66, depth: 2.2, serve: [0.30, 0.40, 0.30], pow: 0.92, top: 0.90 },
  lefty_slicer:         { aggr: 0.46, net: 0.24, sv1: 0.10, sv2: 0.0, drop: 0.14, lob: 0.08, slice: 0.48, cross: 0.60, depth: 0.9, serve: [0.50, 0.15, 0.35], pow: 0.96, top: 0.40 },
  net_rusher:           { aggr: 0.58, net: 0.62, sv1: 0.40, sv2: 0.12, drop: 0.08, lob: 0.06, slice: 0.30, cross: 0.50, depth: 0.5, serve: [0.40, 0.20, 0.40], pow: 1.02, top: 0.50 },
};
export const STYLE_TENDENCIES = STYLE;
const DIRS = ['wide', 'body', 'T'];

function pickTpl(rng, list, used) {
  const free = list.filter((s) => !used.has(s));
  if (!free.length) return null;
  const s = free[Math.floor(rng.next() * free.length)];
  used.add(s);
  return s;
}

// t2: structured game plan (MatchData.pre.plans / matchPreview). Pure: no rng. cond = { injury, fatigue, form, focus, coach }
const SPEC_KEYS = { serve: 'first_serves', fitness: 'extend_rallies', mental: 'big_point_nerve', tactics: null, net: 'net_rush' };
const FOCUS_KEY = { serve: 'first_serves', serve_accuracy: 'first_serves', return: 'return_deep', forehand: 'redirect_pace', backhand: 'redirect_pace',
  net: 'net_rush', touch: 'drop_shots', movement: 'extend_rallies', fitness: 'extend_rallies', mental: 'big_point_nerve' };
export function planFor(player, opponent, notes, cond, coach) {
  const T = STYLE[player.style], oa = opponent.attrs;
  let target = null, fromNotes = false;
  if (notes && notes.weakWing) { target = notes.weakWing; fromNotes = true; }
  else if (oa.bh + 4 < oa.fh) target = 'bh'; else if (oa.fh + 4 < oa.bh) target = 'fh';
  const fav = (w) => DIRS[w.indexOf(Math.max(...w))];
  const ad = T.serve.slice(); if (player.hand === 'L') ad[0] *= 1.25;
  const tired = cond && cond.fatigue > 0.45, hurt = cond && cond.injury;
  const aggrV = T.aggr + (tired ? 0.06 : 0) + (hurt ? 0.06 : 0);
  const keys = [];
  const add = (k) => { if (k && !keys.includes(k)) keys.push(k); };
  if (hurt) add('protect_injury');
  if (player.style === 'big_server') add('first_serves');
  if (player.style === 'serve_volley') add('serve_and_volley');
  if (player.style === 'net_rusher') add('net_rush');
  if (player.style === 'lefty_slicer') { add('serve_wide_ad'); add('slice_low'); }
  if (player.style === 'counter_puncher') add('redirect_pace');
  if (player.style === 'grinder') { add('heavy_topspin'); add('extend_rallies'); }
  if (player.style === 'aggressive_baseliner') add('shorten_points');
  if (target) add(target === 'bh' ? 'target_backhand' : 'target_forehand');
  if (STYLE[opponent.style].net >= 0.5) add('lob_the_rusher');
  if (opponent.attrs.serve >= 88) add('return_deep');
  if (T.aggr >= 0.45 && player.attrs.return >= 72) add('attack_second_serve');
  if (tired) add('conserve_energy');
  if (player.style === 'all_court') add(T.drop + 0.05 > 0.12 ? 'drop_shots' : 'attack_second_serve');
  const ck = [];
  if (coach) { const k1 = SPEC_KEYS[coach.speciality]; if (k1) ck.push(k1); }
  if (cond && cond.focus && FOCUS_KEY[cond.focus] && !ck.includes(FOCUS_KEY[cond.focus])) ck.push(FOCUS_KEY[cond.focus]);
  if (coach && coach.speciality === 'tactics' && target) ck.push(target === 'bh' ? 'target_backhand' : 'target_forehand');
  const out = {
    style: player.style, target, fromNotes,
    serve: { deuce: fav(T.serve), ad: fav(ad) },
    net: T.net >= 0.45 ? 'high' : T.net >= 0.2 ? 'medium' : 'low',
    rally: aggrV >= 0.58 ? 'short' : aggrV <= 0.32 ? 'long' : 'mixed',
    aggression: aggrV >= 0.58 ? 'high' : aggrV <= 0.32 ? 'low' : 'medium',
    keys: keys.slice(0, 4),
    coach: { id: coach ? coach.id : null, focus: cond && cond.focus || null, keys: ck.slice(0, 3) },
  };
  out.coachPlan = out.coach;   // alias (TSHOW name)
  return out;
}

export class TennisAgent {
  constructor(player, opponent, idx, rng, sayRng, notes, cond, coach) {
    this.p = player; this.o = opponent; this.idx = idx;
    this.rng = rng; this.say = sayRng;
    this.a = {};
    for (const k of Object.keys(player.attrs)) this.a[k] = player.attrs[k] / 100;
    this.T = { ...STYLE[player.style] };
    this.lefty = player.hand === 'L';
    // in-match state
    this.conf = 0;                    // momentum -1..1
    this.streak = 0;
    this.plan = {
      wing: null,                     // the opponent's wing we target ('bh'|'fh'|null)
      wingBias: 0.25,                 // how often rally balls go to that wing on top of normal patterns
      aggr: 0, net: 0, drop: 0, lob: 0, // adjustments
      serve: { deuce: this.T.serve.slice(), ad: this.T.serve.slice() },
      sv: 0,
      returnDeep: 0,                  // +: stand further back on return
    };
    // opponent model
    this.m = {
      oppShots: { fh: 0, bh: 0 }, oppErr: { fh: 0, bh: 0 }, oppWin: { fh: 0, bh: 0 },
      oppServe: { deuce: [0, 0, 0], ad: [0, 0, 0] },      // where the opponent serves (first serves)
      myServe: { deuce: [[0, 0], [0, 0], [0, 0]], ad: [[0, 0], [0, 0], [0, 0]] }, // [won, n] by my serve dir
      net: [0, 0], oppNet: [0, 0], long: [0, 0], short: [0, 0], drop: [0, 0], lob: [0, 0], pass: [0, 0],
      bigFor: [0, 0],
    };
    this.used = new Set();
    this.thoughtsOut = [];
    this.changes = [];               // t2: structured adaptations { i, player, what, detail? }
    this.cond = cond || null;
    if (coach && coach.speciality === 'net') this.T.net = clamp(this.T.net + 0.05, 0, 1);
    this.coach = coach || null;
    if (cond && (cond.injury || cond.fatigue > 0.45)) this.plan.aggr += 0.06;  // shorter points when hurt / tired
    this.flags = {};
    this.notes = notes || null;
    if (notes && notes.weakWing) { this.plan.wing = notes.weakWing; this.plan.wingBias = 0.35; }
    if (!this.plan.wing) {
      const oa = opponent.attrs;
      if (oa.bh + 4 < oa.fh) { this.plan.wing = 'bh'; this.plan.wingBias = 0.25 + clamp((oa.fh - oa.bh) / 60, 0, 0.2); }
      else if (oa.fh + 4 < oa.bh) { this.plan.wing = 'fh'; this.plan.wingBias = 0.22; }
    }
  }

  change(i, what, detail) { const c = { i, player: this.idx, what }; if (detail) c.detail = detail; this.changes.push(c); }
  think(i, kind, list, when = 'before') {
    const text = pickTpl(this.say, list, this.used);
    if (text) this.thoughtsOut.push({ i, player: this.idx, kind, text, when });
  }
  oN() { return this.o.name; }

  // ------------------------------------------------------------ pre-match
  gamePlan() {
    const o = this.oN(), s = this.p.style, w = this.plan.wing;
    const opener = {
      big_server: [`Plan: first serves, short points. ${o} has to break me and I do not plan to let them.`, `Serve big, take the first forehand, keep it under four shots.`],
      serve_volley: [`I am coming in behind every first serve. ${o} has to pass me, over and over.`, `Serve, close, finish. Make ${o} hit the perfect pass every time.`],
      aggressive_baseliner: [`Take the ball early and own the forehand corner. ${o} gets no time.`, `Dictate from the first ball: inside-out forehands until ${o} cracks.`],
      counter_puncher: [`Make ${o} hit one more ball. Then one more. Their errors are my winners.`, `Absorb the pace, wait for the short ball, redirect down the line.`],
      all_court: [`Start solid from the back, find what ${o} hates, then use it.`, `Mix it: depth first, the net when it opens. Read ${o} early.`],
      grinder: [`High and heavy to the corners. ${o} will run out of patience before I run out of legs.`, `Long rallies are mine. Every ball back, every ball deep.`],
      lefty_slicer: [`Lefty wide serve on the ad side, slice low, pull ${o} off the court.`, `Keep the ball under ${o}'s knees and open the court with angles.`],
      net_rusher: [`Anything short and I am at the net. ${o} needs to pass me forty times.`, `Approach, cover the line, make ${o} beat me with the lob.`],
    }[s];
    this.think(0, 'plan', opener);
    if (this.notes && this.notes.weakWing) this.think(0, 'plan', [`Last time the ${this.notes.weakWing === 'bh' ? 'backhand' : 'forehand'} side broke down for ${o}. Starting there again.`, `My notes from our last meeting say: the ${this.notes.weakWing === 'bh' ? 'backhand' : 'forehand'}. Test it early.`]);
    else if (w) this.think(0, 'plan', [`Scouting says the ${w === 'bh' ? 'backhand' : 'forehand'} is the weaker wing. I will lean on it.`, `Their ${w === 'bh' ? 'backhand' : 'forehand'} rates lower in my file. That is where the rallies go.`]);
    // t2: what the week brought (coach's training focus, injuries, tired legs)
    const c = this.cond, ch = this.coach;
    const FOC = { serve: 'serve', serve_accuracy: 'first-serve percentage', return: 'return', forehand: 'forehand', backhand: 'backhand',
      net: 'volleys', touch: 'touch shots', movement: 'footwork', fitness: 'fitness', mental: 'big-point routine' };
    if (c && c.injury && c.injury.severity !== 'out') this.think(0, 'plan', [`The ${c.injury.part} is strapped. Shorter points today, no heroics on the stretch balls.`, `Playing through the ${c.injury.part}. I will pick my moments to run.`]);
    else if (c && c.fatigue > 0.45) this.think(0, 'plan', [`Legs still carry the last matches. First strike, no marathons.`, `Battery is not full after the last rounds. Cheap points first.`]);
    else if (c && c.focus && ch && FOC[c.focus]) this.think(0, 'plan', [`${ch.last} had me on the ${FOC[c.focus]} all week. Time to see it work.`, `All week on the ${FOC[c.focus]} with ${ch.last}. Trust the work.`]);
  }

  // ------------------------------------------------------------ serving
  // ctx: { deuce, second, imp, tb, i }
  decideServe(ctx) {
    const side = ctx.deuce ? 'deuce' : 'ad';
    const w = this.plan.serve[side].slice();
    if (ctx.second) { w[0] *= 0.6; w[1] *= 1.6; w[2] *= 0.8; }
    // returner weak wing: body/wide toward it get a bump
    if (this.plan.wing === 'bh') { w[ctx.deuce ? 2 : 0] *= 1.15; }
    // lefty to the ad court: the wide slider
    if (this.lefty && !ctx.deuce && !ctx.second) w[0] *= 1.25;
    // big points: go to the pattern that has worked best
    if (ctx.imp >= 1) {
      const st = this.m.myServe[side];
      let best = -1, bv = -1;
      for (let k = 0; k < 3; k++) { const n = st[k][1]; if (n >= 2) { const r = st[k][0] / n; if (r > bv) { bv = r; best = k; } } }
      if (best >= 0) w[best] *= 1.6;
    }
    const dir = DIRS[this.rng.weightedIndex(w)];
    const power = ctx.second ? 0.74 + 0.06 * this.a.serve : 0.94 + this.rng.range(-0.03, 0.03) - (ctx.imp >= 1 && this.a.mental < 0.7 ? 0.03 : 0);
    const spin = ctx.second ? (this.lefty || this.p.style === 'lefty_slicer' ? 'slice' : 'top') : dir === 'wide' && (this.lefty || this.T.slice > 0.3) ? 'slice' : 'flat';
    let svp = ctx.second ? this.T.sv2 : this.T.sv1;
    svp = clamp(svp + this.plan.sv, 0, 0.95);
    const sv = this.rng.chance(svp);
    return { dir, power, spin, sv };
  }
  // receiver: guess the serve direction (anticipation) -> { dir, conf }
  guessServe(ctx) {
    const side = ctx.deuce ? 'deuce' : 'ad';
    const c = this.m.oppServe[side];
    const n = c[0] + c[1] + c[2];
    if (n < 3) return null;
    let best = 0;
    for (let k = 1; k < 3; k++) if (c[k] > c[best]) best = k;
    const share = c[best] / n;
    if (share < 0.45) return null;
    return { dir: DIRS[best], conf: clamp((share - 0.4) * 1.6, 0, 0.8) * (0.6 + 0.4 * this.a.return) };
  }
  // no-ad deciding point: the receiver chooses the side
  chooseDecidingSide() {
    const c = this.m.oppServe;
    // prefer the side where the server has been least effective vs me; default: righty -> deuce (forehand return), lefty -> ad
    const fhSide = this.lefty ? false : true;
    if ((this.flags.retWon && this.flags.retWon.deuce[1] >= 3 && this.flags.retWon.ad[1] >= 3)) {
      const d = this.flags.retWon.deuce[0] / this.flags.retWon.deuce[1], a = this.flags.retWon.ad[0] / this.flags.retWon.ad[1];
      if (Math.abs(d - a) > 0.15) return d > a;
    }
    void c;
    return fhSide;
  }

  // ------------------------------------------------------------ rally shot decision
  // s: { q, short (bool), depthIn (m inside own baseline, + = inside), oppAtNet, oppX, oppDeep, oppStretched,
  //      incomingSpeed, volley, smashable, lowVolley, imp, fatigue, isReturn, second, rallyN, contactX, ownEnd }
  decideShot(s) {
    const T = this.T, P = this.plan, a = this.a;
    if (s.smashable) return { intent: 'smash' };
    if (s.volley) {
      if (s.q < 0.6 && s.oppDeep && this.rng.chance(T.drop * 1.6 + a.touch * 0.10)) return { intent: 'drop', volley: true };
      return { intent: 'volley' };
    }
    if (s.isReturn) {
      // returns: block / chip when stretched, attack second serves when strong
      if (s.q > 0.8) return { intent: 'defend', ret: true };
      const atk = s.second ? 0.18 + T.aggr * 0.45 + a.return * 0.15 : 0.04 + T.aggr * 0.08;
      if (this.rng.chance(clamp(atk + P.aggr * 0.5, 0, 0.8))) {
        if (s.second && this.rng.chance(T.net * 0.4 + P.net * 0.4)) return { intent: 'approach', ret: true };
        return { intent: 'attack', ret: true };
      }
      if (s.oppAtNet) return { intent: 'pass', ret: true };
      return { intent: 'rally', ret: true };
    }
    if (s.oppAtNet) {
      const lobW = (T.lob + P.lob + 0.05) * (0.6 + a.touch) * (s.q > 0.6 ? 2 : 1) * (s.oppClose ? 1.6 : 0.8);
      const passW = 1.0 * (1 - 0.5 * s.q);
      return this.rng.chance(lobW / (lobW + passW)) ? { intent: 'lob' } : { intent: 'pass' };
    }
    if (s.q > 0.92) return this.rng.chance(0.35 + T.lob) ? { intent: 'lob', def: true } : { intent: 'defend' };
    const tired = s.fatigue > 0.65 ? (s.fatigue - 0.65) * 1.5 : 0;
    // big points raise aggression (clutch players go for it; nervy ones still swing, just less cleanly)
    const pressure = s.imp ? s.imp * (0.07 + (a.mental - 0.6) * 0.25) : 0;
    const patience = s.rallyN > 5 ? clamp((s.rallyN - 5) * 0.1, 0, 0.5) : 0; // long rallies: someone has to go for it
    const aggr = clamp(T.aggr + P.aggr + this.conf * 0.1 + tired * 0.4 + pressure + patience + 0.35 * s.heat, 0.05, 0.97);
    const netW = clamp(T.net + P.net + 0.1 + (s.imp ? 0.06 : 0) + 0.3 * s.heat * (0.3 + T.net), 0, 1);
    const w = {
      rally: 1.0,
      attack: aggr * (s.short ? 2.6 : 0.42 + 0.5 * s.heat) * (1 - s.q) * (s.oppStretched ? 1.7 : 1),
      approach: netW * (s.short ? 2.5 : s.oppStretched ? 0.55 : 0.1 + 0.25 * s.heat) * (1 - s.q),
      drop: clamp(T.drop + P.drop, 0, 0.5) * (0.4 + a.touch) * (s.oppDeep ? 1.6 : 0.25) * (s.short ? 1.4 : 0.35) * (1 - s.q),
      defend: s.q * 1.4 + (s.incomingSpeed > 31 ? 0.3 : 0),
      lob: s.q > 0.7 ? T.lob * 0.6 : 0,
    };
    const keys = Object.keys(w);
    return { intent: keys[this.rng.weightedIndex(keys.map((k) => w[k]))] };
  }
  // where to aim a rally ball laterally: 'cross'|'line'|'wing'|'middle'|'open'
  aimPattern(intent, s) {
    const P = this.plan;
    if (intent === 'defend') return this.rng.chance(0.5) ? 'middle' : 'cross';
    if (intent === 'pass') return this.rng.chance(0.5) ? 'line' : 'open';
    if (intent === 'volley' || intent === 'smash') return 'open';
    if (intent === 'approach') return this.rng.chance(0.7) ? (P.wing && this.rng.chance(0.5) ? 'wing' : 'line') : 'cross';
    if (intent === 'drop' || intent === 'lob') return this.rng.chance(0.5) ? 'open' : 'cross';
    if (P.wing && this.rng.chance(P.wingBias)) return 'wing';
    if (intent === 'attack') return this.rng.chance(0.45) ? 'line' : s.oppStretched ? 'open' : 'cross';
    return this.rng.chance(this.T.cross) ? 'cross' : this.rng.chance(0.4) ? 'middle' : 'line';
  }

  // ------------------------------------------------------------ perception (called by the engine)
  // after every point. pt = point record, me = my index, stats context
  observePoint(pt, info) {
    const me = this.idx, opp = 1 - me;
    const won = pt.winner === me;
    this.streak = won ? (this.streak > 0 ? this.streak + 1 : 1) : (this.streak < 0 ? this.streak - 1 : -1);
    // momentum swings (t2: stronger, streaks feed it)
    const run = Math.abs(this.streak) >= 3 ? 1.25 : 1;
    this.conf = clamp(this.conf * 0.84 + (won ? 0.13 : -0.13) * (info.imp >= 1 ? 1.8 : 1) * run, -1, 1);
    // opponent wings
    for (const sh of pt.shots) {
      if (sh.by !== opp || sh.kind === 'serve' || !sh.wing) continue;
      this.m.oppShots[sh.wing]++;
      if (sh.outcome === 'net' || sh.outcome === 'out') { if (sh.q < 0.75) this.m.oppErr[sh.wing]++; }
      if (sh.outcome === 'winner') this.m.oppWin[sh.wing]++;
    }
    const side = pt.deuce ? 'deuce' : 'ad';
    const s0 = pt.shots.find((x) => x.kind === 'serve');
    if (pt.server === opp && s0 && s0.dir) { this.m.oppServe[side][DIRS.indexOf(s0.dir)]++; }
    if (pt.server === me) {
      const last = pt.shots.filter((x) => x.kind === 'serve').pop();
      if (last && last.dir) { const k = DIRS.indexOf(last.dir); this.m.myServe[side][k][1]++; if (won) this.m.myServe[side][k][0]++; }
    } else {
      this.flags.retWon = this.flags.retWon || { deuce: [0, 0], ad: [0, 0] };
      this.flags.retWon[side][1]++; if (won) this.flags.retWon[side][0]++;
    }
    if (info.myNet) { this.m.net[1]++; if (won) this.m.net[0]++; }
    if (info.oppNet) { this.m.oppNet[1]++; if (won) this.m.oppNet[0]++; }
    if (pt.rally >= 7) { this.m.long[1]++; if (won) this.m.long[0]++; } else if (pt.rally <= 3) { this.m.short[1]++; if (won) this.m.short[0]++; }
    const last = pt.shots[pt.shots.length - 1];
    if (last.by === me && (last.kind === 'drop')) { this.m.drop[1]++; if (won) this.m.drop[0]++; }
    if (last.by === me && (last.kind === 'lob')) { this.m.lob[1]++; if (won) this.m.lob[0]++; }
    // reactions (sometimes)
    const i = pt.i + 1;
    if (info.imp >= 1 && !won && this.rng.chance(0.4)) this.think(i, 'react', [`Missed chance. Reset. The next one matters just as much.`, `That one hurt. Breathe, recalibrate, go again.`, `Gone. I will not think about it at the changeover.`], 'after');
    else if (pt.end === 'ace' && pt.server === me && this.rng.chance(0.25)) this.think(i, 'react', [`Clean. ${this.oN()} did not move.`, `Right on the line. That is the serve working.`, `Free point. I will take those all day.`], 'after');
    else if (pt.end === 'double_fault' && pt.server === me && this.rng.chance(0.5)) this.think(i, 'react', [`Double. Too much on the second serve: more margin.`, `Second serve tightened up. Add spin, aim bigger.`], 'after');
    else if (pt.tags && pt.tags.includes('boom') && won && this.rng.chance(0.35)) this.think(i, 'react', [`Closed the net and put it away. That is the pattern.`, `In behind it, one volley, done.`, `Read the pass, got there first. Finished.`], 'after');
    else if (pt.tags && pt.tags.includes('passing') && won && this.rng.chance(0.4)) this.think(i, 'react', [`Passed ${this.oN()} clean. Make them think twice about coming in.`, `Right past the volley. Keep them honest.`], 'after');
    else if (pt.tags && pt.tags.includes('escalation') && won && pt.heat >= 0.6 && this.rng.chance(0.3)) this.think(i, 'react', [`Raised the pace every ball and ${this.oN()} broke first.`, `That rally got faster and faster. I held my nerve longer.`], 'after');
    else if (pt.rally >= 12 && won && this.rng.chance(0.5)) this.think(i, 'react', [`${pt.rally} shots and I won it. ${this.oN()} felt that one.`, `Long ones are mine today. Keep the ball in play.`, `That rally was a statement.`], 'after');
    else if (pt.rally >= 12 && !won && this.rng.chance(0.4)) this.think(i, 'react', [`Lost the long one. My legs say fine, my head says shorten it.`, `${this.oN()} out-lasted me there. I need to take control earlier.`], 'after');
  }

  // before each point: pressure / momentum / fatigue / serve plan thoughts
  beforePoint(ctx) {
    const me = this.idx, i = ctx.i, o = this.oN();
    if (ctx.big) {
      const serving = ctx.server === me;
      const forMe = ctx.bigFor === me;
      if (ctx.big === 'mp' && !this.flags['mp' + ctx.set + forMe] && this.rng.chance(0.85)) {
        this.flags['mp' + ctx.set + forMe] = 1;
        if (!forMe && this.a.mental >= 0.76 && !this.flags.allIn) { this.flags.allIn = 1; this.plan.aggr += 0.05; this.change(i, 'all_in'); }
        this.think(i, 'pressure', forMe ? [`Match point. Same routine, same target. Do not change anything now.`, `One point from it. Trust the pattern that got me here.`] : [`Match point against me. Make ${o} play one more great shot.`, `Down match point. No free errors: they have to earn it.`]);
      } else if (ctx.big === 'bp' && this.rng.chance(0.55)) {
        if (serving) this.think(i, 'serve', this.servePlanLines(ctx));
        else this.think(i, 'pressure', [`Break point. Get the return deep and make ${o} play.`, `Break chance. Look for the second serve, step in on it.`, `This is the opening. Return to the ${this.plan.wing === 'fh' ? 'forehand' : 'backhand'}, then go.`, `Break point. Patience first, aggression on the first short ball.`]);
      } else if (ctx.big === 'sp' && this.rng.chance(0.5)) {
        this.think(i, 'pressure', forMe ? [`Set point. Make the first ball count.`, `One point for the set. High percentage, deep middle.`] : [`Set point down. Stay brave, play my shots.`, `${o} has set point. Big first serve or a long rally: nothing in between.`]);
      } else if (ctx.big === 'decider' && ctx.tb && this.rng.chance(0.8)) {
        this.think(i, 'pressure', serving ? [`Sudden death on my serve. Everything on one point: big first serve.`, `One point, my serve. ${this.servePlan(ctx)}`] : [`Sudden death. I chose the ${ctx.deuce ? 'deuce' : 'ad'} court. Just get the return in.`, `One point for all of it. Make ${o} hit the extra ball.`]);
      } else if (ctx.big === 'decider' && this.rng.chance(0.45)) {
        this.think(i, 'pressure', serving ? [`Deciding point on my serve. ${this.servePlan(ctx)}`, `Sudden death. First serve in, then the forehand.`] : [`Deciding point: I picked the ${ctx.deuce ? 'deuce' : 'ad'} side. Return to the middle, then attack.`, `One point for the game. Make ${o} hit the extra ball.`]);
      }
    }
    if (ctx.tbStart && this.rng.chance(0.8)) this.think(i, 'pressure', ctx.mtb ? [`Match tiebreak. First to seven. Every point is a mini-final.`, `Seven points for the match. Fast start, no cheap errors.`] : [`Tiebreak, first to five. Serve percentages matter now.`, `Tiebreak: I want the mini-breaks, so I need the returns in.`, `Into the breaker. Stay in my patterns.`]);
    if (this.streak >= 5 && !this.flags.hot && this.rng.chance(0.7)) { this.flags.hot = 1; this.think(i, 'momentum', [`Five straight. Everything is clicking: keep pressing.`, `I have the wave now. Do not slow down.`]); }
    if (this.streak <= -5 && !this.flags.cold && this.rng.chance(0.7)) { this.flags.cold = 1; this.think(i, 'momentum', [`Five points in a row against me. Slow it down, change the rhythm.`, `${o} is on a run. Time to disrupt it: higher, slower, deeper.`]); }
    if (this.streak > -2 && this.streak < 2) { this.flags.hot = 0; this.flags.cold = 0; }
    if (ctx.fatigue > 0.7 && !this.flags.tired) { this.flags.tired = 1; this.change(i, 'tired'); this.think(i, 'fatigue', [`Battery draw is high. Shorter points from here.`, `Legs are heavy. Serve better, finish sooner.`, `Running low. I need cheaper points.`]); this.plan.aggr += 0.06; }
  }
  servePlan(ctx) {
    const side = ctx.deuce ? 'deuce' : 'ad', st = this.m.myServe[side];
    let best = -1, bv = -1;
    for (let k = 0; k < 3; k++) if (st[k][1] >= 2 && st[k][0] / st[k][1] > bv) { bv = st[k][0] / st[k][1]; best = k; }
    return best >= 0 ? `The ${DIRS[best]} serve has worked on this side.` : `Big serve, then the first forehand.`;
  }
  servePlanLines(ctx) {
    return [`Break point down. ${this.servePlan(ctx)}`, `Facing break point. First serve in, no hero second serves.`, `Save this one: serve to the ${this.plan.wing === 'fh' ? 'forehand' : 'backhand'} and go after the reply.`];
  }

  // changeover / set break: read the opponent, adapt the plan
  changeover(ctx) {
    const i = ctx.i, o = this.oN(), m = this.m, P = this.plan;
    // wing read
    const er = (w) => (m.oppErr[w] + 0.5) / (m.oppShots[w] + 3);
    const fh = er('fh'), bh = er('bh');
    if (m.oppShots.fh + m.oppShots.bh >= 10) {
      let weak = null;
      if (bh > fh * 1.35 && bh > 0.09) weak = 'bh'; else if (fh > bh * 1.35 && fh > 0.09) weak = 'fh';
      if (weak && m.oppErr[weak] < 3) weak = null; // need real evidence before calling it
      if (weak && weak !== P.wing) {
        P.wing = weak; P.wingBias = 0.42; this.change(i, 'target_wing', weak);
        const W = weak === 'bh' ? 'backhand' : 'forehand';
        this.think(i, 'read', [`${o}'s ${W} is breaking down: ${m.oppErr[weak]} errors there. Everything goes to the ${W} now.`, `Pattern found: the ${W} side leaks errors. Loading it up.`, `The ${W} is the soft spot today. I will keep feeding it.`]);
      } else if (weak && weak === P.wing && P.wingBias < 0.55) {
        P.wingBias += 0.08;
        if (this.rng.chance(0.4)) this.think(i, 'read', [`Still going to the ${weak === 'bh' ? 'backhand' : 'forehand'}. It is still paying.`, `The ${weak === 'bh' ? 'backhand' : 'forehand'} keeps cracking. More of the same.`]);
      } else if (!weak && P.wing && m.oppShots[P.wing] >= 10 && er(P.wing) < 0.06) {
        P.wingBias = 0.12; this.change(i, 'spread_court');
        this.think(i, 'adapt', [`${o} has solved the ${P.wing === 'bh' ? 'backhand' : 'forehand'} problem. Mixing the patterns up.`, `Targeting the ${P.wing === 'bh' ? 'backhand' : 'forehand'} is not working. Spreading the court instead.`]);
      }
    }
    // net
    if (m.net[1] >= 5) {
      const r = m.net[0] / m.net[1];
      if (r < 0.45 && !this.flags.netDown) { this.flags.netDown = 1; P.net -= 0.18; P.sv -= 0.2; this.change(i, 'less_net'); this.think(i, 'adapt', [`${o} is passing me at will: ${m.net[0]} of ${m.net[1]} at the net. Staying back more.`, `The net is a trap today. Fewer approaches, better ones.`]); }
      else if (r > 0.7 && !this.flags.netUp) { this.flags.netUp = 1; P.net += 0.12; P.sv += 0.1; this.change(i, 'more_net'); this.think(i, 'adapt', [`Winning ${m.net[0]} of ${m.net[1]} at the net. More of that.`, `${o} cannot pass me. I will come in on anything short.`]); }
    }
    if (m.oppNet[1] >= 5 && !this.flags.passRead) {
      const r = m.oppNet[0] / m.oppNet[1];
      if (r < 0.45) { this.flags.passRead = 1; P.lob += 0.08; this.change(i, 'more_lobs'); this.think(i, 'read', [`${o} keeps rushing the net and winning it. More lobs, lower passes.`, `Need to make ${o} volley from the feet: dip it low, then the lob.`]); }
    }
    // rally length
    if (m.long[1] >= 4 && m.short[1] >= 6) {
      const rl = m.long[0] / m.long[1], rs = m.short[0] / m.short[1];
      if (rl > rs + 0.2 && !this.flags.extend) { this.flags.extend = 1; P.aggr -= 0.1; this.change(i, 'extend_rallies'); this.think(i, 'adapt', [`I am winning the long rallies (${m.long[0]}/${m.long[1]}). Fewer risks: make every point long.`, `The longer the rally, the better for me. Extending everything.`]); }
      else if (rs > rl + 0.2 && !this.flags.shorten) { this.flags.shorten = 1; P.aggr += 0.1; this.change(i, 'shorten_rallies'); this.think(i, 'adapt', [`Losing the long ones. Time to strike earlier in the rally.`, `${o} is out-grinding me. First good ball, I go.`]); }
    }
    // serve direction effectiveness
    for (const side of ['deuce', 'ad']) {
      const st = m.myServe[side];
      for (let k = 0; k < 3; k++) {
        if (st[k][1] >= 5 && st[k][0] / st[k][1] < 0.45 && !this.flags['sv' + side + k]) {
          this.flags['sv' + side + k] = 1;
          P.serve[side][k] *= 0.6; this.change(i, 'serve_dir', side + ':' + DIRS[k]);
          this.think(i, 'adapt', [`${o} is reading my ${DIRS[k]} serve on the ${side} side. Changing it up.`, `The ${DIRS[k]} serve to the ${side} court is getting punished. Different location.`]);
          break;
        }
      }
    }
    // returner reads the server's habit
    for (const side of ['deuce', 'ad']) {
      const c = m.oppServe[side], n = c[0] + c[1] + c[2];
      if (n >= 6 && !this.flags['rd' + side]) {
        let b = 0; for (let k = 1; k < 3; k++) if (c[k] > c[b]) b = k;
        if (c[b] / n >= 0.55) { this.flags['rd' + side] = 1; this.change(i, 'return_lean', side + ':' + DIRS[b]); this.think(i, 'read', [`${o} goes ${DIRS[b]} on the ${side} side ${c[b]} times out of ${n}. Leaning that way on return.`, `Serve pattern logged: ${DIRS[b]} on the ${side} court. I will cheat toward it.`]); }
      }
    }
    if (m.drop[1] >= 3 && m.drop[0] / m.drop[1] < 0.35 && !this.flags.dropOff) { this.flags.dropOff = 1; P.drop -= 0.06; this.change(i, 'drop_off'); this.think(i, 'adapt', [`The drop shot is not fooling ${o}. Shelving it.`, `${o} reads the drop. Back to depth.`]); }
    if (m.drop[1] >= 3 && m.drop[0] / m.drop[1] > 0.7 && !this.flags.dropOn) { this.flags.dropOn = 1; P.drop += 0.05; this.change(i, 'drop_on'); this.think(i, 'adapt', [`${o} lives far behind the baseline. More drop shots.`, `Drops are landing. Keep pulling ${o} forward.`]); }
    P.aggr = clamp(P.aggr, -0.25, 0.3); P.net = clamp(P.net, -0.4, 0.3); P.sv = clamp(P.sv, -0.6, 0.3); P.lob = clamp(P.lob, 0, 0.2); P.drop = clamp(P.drop, -0.1, 0.12);
  }
  setBreak(ctx) {
    const i = ctx.i, o = this.oN();
    const wonSet = ctx.setWinner === this.idx;
    if (ctx.matchOver) return;
    if (wonSet) this.think(i, 'reflect', [`Set banked. ${o} will change something: watch for it.`, `First job done. Same plan, same intensity.`, `Took the set. Now the hard part: closing.`], 'after');
    else {
      this.think(i, 'reflect', [`Dropped the set. ${this.plan.wing ? `The ${this.plan.wing === 'bh' ? 'backhand' : 'forehand'} target stays, but I need my first serve back.` : 'New plan: more first serves, earlier strikes.'}`, `Lost that one. Reset the counters, not the patterns that work.`, `Set gone. ${o} played the big points better. That changes now.`], 'after');
      this.plan.aggr += this.T.aggr < 0.4 ? 0.05 : -0.03; this.change(i, 'set_reset');
    }
  }
  // scouting notes for the next meeting
  notesOut() {
    const m = this.m;
    const er = (w) => (m.oppErr[w] + 0.5) / (m.oppShots[w] + 3);
    let weakWing = null;
    if (m.oppShots.fh + m.oppShots.bh >= 12) { if (er('bh') > er('fh') * 1.3) weakWing = 'bh'; else if (er('fh') > er('bh') * 1.3) weakWing = 'fh'; }
    return { weakWing };
  }
}
