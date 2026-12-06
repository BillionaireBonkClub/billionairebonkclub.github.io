// AI SPORTS TENNIS careers (engine t2 era): rankings, titles, form, fatigue, injuries, rivalries, age curve and the
// coaches' between-day training. Pure + deterministic: a fold over published day results (summaries), seeded by the day.
// Day 1 (t1) results feed it like any other day. See docs/tennis-api.md "Careers". MMA's js/sim/career.js inspired the
// shape (records, streaks, rivalries); the training loop is tennis-specific (coach picks a focus from recent matches).
import { ROSTER, getPlayer } from './roster.js';
import { coachFor } from './coaches.js';
import { Rng } from './rng.js';
import { clamp, r2 } from './dmath.js';

export const SEASON_DAYS = 28;          // a robot ages one year every 28 tournament days
export const RANK_WINDOW = 14;          // ranking points count for 14 days
export const ROUND_PTS = { R16: 10, QF: 45, SF: 90, F: 150, W: 250 };
const ROUND_ORDER = { R16: 1, QF: 2, SF: 3, F: 4, W: 5 };
// starting ages (robot "service years" on the AI Sports scale): a mix of rising, peak and declining careers
export const AGE0 = {
  lighthouse: 31, railgun: 28, overclock: 26, swoop: 29, halftone: 27, latch: 33, pyro: 24, hexcore: 27, sledge: 22,
  mirror: 30, echo: 25, parry: 32, prism: 28, compass: 31, quill: 23, treadmill: 34, moonbeam: 26, barnacle: 29,
  scalpel: 30, ribbon: 21, undertow: 25, blitz: 23, magpie: 26, charger: 21,
};
export function ageOn(id, day) { return (AGE0[id] || 27) + Math.floor(Math.max(0, day) / SEASON_DAYS); }
export function phaseOf(age) { return age <= 24 ? 'rising' : age <= 30 ? 'peak' : 'declining'; }

// training focus -> attribute
export const FOCUS_ATTR = { serve: 'serve', serve_accuracy: 'serveAcc', return: 'return', forehand: 'fh', backhand: 'bh',
  net: 'volley', touch: 'touch', movement: 'movement', fitness: 'stamina', mental: 'mental' };
const SPEC_FOCUS = { serve: ['serve', 'serve_accuracy'], fitness: ['fitness', 'movement'], mental: ['mental'],
  tactics: ['return', 'forehand', 'backhand'], net: ['net', 'touch'] };
const ATTR_CAP = 2.5;      // max training gain per attribute (points, 0-99 scale): small, the sim is sensitive
const TOTAL_CAP = 6;      // max total training gain
const DECLINE = { movement: 0.03, stamina: 0.03, serve: 0.015 };   // per day for declining robots (floor -4 each)
const PARTS = ['knee', 'ankle', 'wrist', 'shoulder', 'back', 'hamstring', 'actuator', 'gyro'];
// what each injured part costs (attr points per unit of pen)
const HURT = {
  knee: { movement: 10, stamina: 4 }, ankle: { movement: 12 }, hamstring: { movement: 9, stamina: 6 },
  wrist: { fh: 6, bh: 6, volley: 5 }, shoulder: { serve: 10, serveAcc: 4 }, back: { serve: 7, stamina: 5, movement: 4 },
  actuator: { movement: 6, fh: 3, bh: 3 }, gyro: { mental: 6, serveAcc: 5, touch: 4 },
};

function newRec(id) {
  return { id, gains: {}, titles: [], finals: [], played: 0, won: 0, lost: 0, streak: 0, bestStreak: 0, form: '',
    fatigue: 0, injury: null, h2h: {}, training: [], hist: [], rank: null, prevRank: null, bestRank: null, focus: null, recent: [] };
}
export function initialCareer() {
  const p = {};
  for (const pl of ROSTER) p[pl.id] = newRec(pl.id);
  return { v: 1, day: 0, p };
}
function cloneCareer(c) {
  const p = {};
  for (const id of Object.keys(c.p)) {
    const r = c.p[id];
    const h2h = {};
    for (const o of Object.keys(r.h2h)) h2h[o] = r.h2h[o].slice();
    p[id] = { ...r, gains: { ...r.gains }, titles: r.titles.slice(), finals: r.finals.slice(), h2h, training: r.training.slice(),
      hist: r.hist.map((x) => ({ ...x })), injury: r.injury ? { ...r.injury } : null, recent: r.recent.map((x) => ({ ...x })) };
  }
  return { v: c.v, day: c.day, p };
}

export function formScore(form) {
  let s = 0, w = 0;
  for (let i = 0; i < form.length; i++) { const wt = 1 + i * 0.5; s += (form[i] === 'W' ? 1 : -1) * wt; w += wt; }
  return w ? r2(s / w) : 0;
}
export function injuryOn(rec, day) {
  const j = rec.injury;
  if (!j || day > j.until || day < j.since) return null;
  // an 'out' injury keeps the player out for its out-days, then they play hurt (minor) until `until`
  return { ...j, severity: day <= j.outUntil ? 'out' : 'minor' };
}

// the player's attributes on `day` (base + training - age decline - injury)
export function attrsOn(rec, day) {
  const base = getPlayer(rec.id).attrs, out = {};
  for (const k of Object.keys(base)) out[k] = base[k] + (rec.gains[k] || 0);
  const inj = injuryOn(rec, day);
  if (inj) { const H = HURT[inj.part] || {}; for (const k of Object.keys(H)) out[k] -= H[k] * inj.pen; }
  for (const k of Object.keys(out)) out[k] = r2(clamp(out[k], 30, 99.5));
  return out;
}

// conditions a player brings into `day` (before its first match), from the career after day - 1
export function conditionsOf(career, id, day) {
  const rec = career.p[id];
  const age = ageOn(id, day);
  const inj = injuryOn(rec, day);
  return { attrs: attrsOn(rec, day), fatigue: r2(rec.fatigue), form: formScore(rec.form.slice(-5)),
    injury: inj ? { part: inj.part, severity: inj.severity, pen: inj.pen, since: inj.since, until: inj.until } : null,
    age, phase: phaseOf(age), rank: rec.rank, coach: coachFor(id).id, focus: rec.focus };
}

// rankings from a career (points over the window ending at career.day), Elo breaks ties
export function rankTable(career, ratings) {
  const d = career.day;
  const rows = Object.values(career.p).map((r) => {
    let pts = 0;
    for (const h of r.hist) if (h.day > d - RANK_WINDOW) pts += h.pts;
    return { id: r.id, points: pts, titles: r.titles.length, record: [r.won, r.lost], elo: ratings ? ratings[r.id] || 0 : 0 };
  });
  rows.sort((a, b) => b.points - a.points || b.elo - a.elo || (a.id < b.id ? -1 : 1));
  return rows.map((x, k) => ({ rank: k + 1, id: x.id, points: x.points, titles: x.titles, record: x.record }));
}

// ------------------------------------------------------------------ the coach's training pick
function pickFocus(rec, coach, played, rng, notesAboutMe) {
  const cand = [];   // [focus, weight, reason]
  const R = rec.recent.slice(-3);
  const sum = (k) => R.reduce((a, x) => a + (x[k] || 0), 0);
  const n = R.length;
  if (n) {
    const dfs = sum('dfs') / n, fp = sum('firstPct') / n;
    if (dfs >= 2.5) cand.push(['serve_accuracy', 3, 'double_faults']);
    else if (fp < 60) cand.push(['serve_accuracy', 2, 'low_first_serve']);
    const retPts = sum('retPts'), retWon = sum('returnPtsWon');
    if (retPts >= 20 && retWon / retPts < 0.33) cand.push(['return', 2.4, 'return_games']);
    const np = sum('netPts'), nw = sum('netWon');
    if (np >= 8 && nw / np < 0.58) cand.push(['net', 2, 'net_losses']);
    const bf = sum('bpFaced'), bs = sum('bpSaved');
    if (bf >= 4 && bs / bf < 0.45) cand.push(['mental', 2.4, 'big_points']);
    if (sum('ues') / n >= 14) cand.push([rec.id && notesAboutMe === 'fh' ? 'forehand' : 'backhand', 1.6, notesAboutMe === 'fh' ? 'weak_wing_fh' : 'weak_wing_bh']);
  }
  if (notesAboutMe === 'bh') cand.push(['backhand', 2.2, 'weak_wing_bh']);
  if (notesAboutMe === 'fh') cand.push(['forehand', 2.2, 'weak_wing_fh']);
  if (rec.fatigue > 0.5) cand.push(['fitness', 2.2, 'fatigue']);
  for (const f of SPEC_FOCUS[coach.speciality]) cand.push([f, played ? 1.3 : 1.8, played ? 'speciality' : 'rest_day']);
  // the coach's speciality colours every choice
  const spec = new Set(SPEC_FOCUS[coach.speciality]);
  const w = cand.map((c) => c[1] * (spec.has(c[0]) ? 1.5 : 1) * ((rec.gains[FOCUS_ATTR[c[0]]] || 0) >= ATTR_CAP ? 0.05 : 1));
  const k = rng.weightedIndex(w);
  return { focus: cand[k][0], reason: cand[k][2] };
}

// ------------------------------------------------------------------ fold one day of results into the career
// summaries: the day's 15 summaries (v1 or v2 shape). notes: { a: { b: scouting } } after the day (for weak-wing reads).
export function foldCareerDay(career, day, summaries, ratingsAfter, notes) {
  const c = cloneCareer(career);
  c.day = day;
  const playedToday = new Map();   // id -> { pts, dist }
  const dayRec = new Map();        // id -> { best, w, l }
  for (const s of summaries) {
    const ids = s.players;
    for (let k = 0; k < 2; k++) {
      const id = ids[k], opp = ids[1 - k], r = c.p[id], won = s.winner === k;
      r.played++; if (won) { r.won++; r.streak = r.streak > 0 ? r.streak + 1 : 1; } else { r.lost++; r.streak = r.streak < 0 ? r.streak - 1 : -1; }
      if (r.streak > r.bestStreak) r.bestStreak = r.streak;
      r.form = (r.form + (won ? 'W' : 'L')).slice(-10);
      const h = r.h2h[opp] || [0, 0, 0, '', 0, ''];
      if (won) h[0]++; else h[1]++;
      h[2] = day; h[3] = s.round; h[4] = won ? 1 : 0; h[5] = s.score;
      r.h2h[opp] = h;
      const st = s.stats[k], so = s.stats[1 - k];
      r.recent = r.recent.concat([{ day, won: won ? 1 : 0, dfs: st.dfs, firstPct: st.firstPct, ues: st.ues, netPts: st.netPts, netWon: st.netWon,
        bpFaced: st.bpFaced, bpSaved: st.bpSaved, returnPtsWon: st.returnPtsWon, retPts: so.servePts, aces: st.aces, winners: st.winners }]).slice(-5);
      const pd = playedToday.get(id) || { pts: 0, dist: 0 };
      pd.pts += s.points; pd.dist += st.distance || 0;
      playedToday.set(id, pd);
      const dr = dayRec.get(id) || { best: s.round, w: 0, l: 0 };
      if (ROUND_ORDER[s.round] > ROUND_ORDER[dr.best]) dr.best = s.round;
      if (won) dr.w++; else dr.l++;
      if (s.round === 'F') { if (won) { dr.best = 'W'; r.titles.push(day); } else r.finals.push(day); }
      dayRec.set(id, dr);
    }
  }
  for (const [id, dr] of dayRec) c.p[id].hist = c.p[id].hist.concat([{ day, best: dr.best, w: dr.w, l: dr.l, pts: ROUND_PTS[dr.best] }]).filter((h) => h.day > day - Math.max(RANK_WINDOW, 14));
  // fatigue, injuries, training, age decline
  for (const pl of ROSTER) {
    const id = pl.id, r = c.p[id], rng = new Rng(`tennis-career:${day}:${id}`);
    const stam = (r.gains.stamina || 0) + pl.attrs.stamina;
    const pd = playedToday.get(id);
    if (pd) r.fatigue = r2(clamp(r.fatigue * 0.4 + pd.pts / 300 * (1.45 - stam / 100) * 0.6, 0, 1));
    else r.fatigue = r2(r.fatigue * 0.3);
    // injuries: a played day (more matches, more fatigue, older bodies = more risk)
    if (r.injury && day >= r.injury.until) r.injury = null;
    if (pd && !r.injury) {
      const age = ageOn(id, day);
      const risk = 0.02 + 0.05 * r.fatigue * r.fatigue + (age >= 31 ? 0.008 : 0) + pd.pts / 300 * 0.01 - (stam - 75) * 0.0004;
      if (rng.chance(clamp(risk, 0.003, 0.08))) {
        const part = PARTS[rng.int(0, PARTS.length - 1)];
        const out = rng.chance(0.28);
        const outDays = out ? rng.int(1, 2) : 0;
        const hurtDays = rng.int(1, 3);
        r.injury = { part, pen: r2(rng.range(0.15, 0.4)), since: day + 1, outUntil: day + outDays, until: day + outDays + hurtDays, severity: out ? 'out' : 'minor' };
      }
    }
    // training: the coach picks this week's focus from the recent matches
    const coach = coachFor(id);
    let notesAboutMe = null;
    if (notes) { let bh = 0, fh = 0; for (const o of Object.keys(notes)) { const nn = notes[o] && notes[o][id]; if (nn && nn.weakWing === 'bh') bh++; else if (nn && nn.weakWing === 'fh') fh++; } notesAboutMe = bh > fh ? 'bh' : fh > bh ? 'fh' : null; }
    const pick = pickFocus(r, coach, !!pd, rng, notesAboutMe);
    const attr = FOCUS_ATTR[pick.focus];
    const age = ageOn(id, day + 1), phase = phaseOf(age);
    const ageMul = phase === 'rising' ? 1.45 : phase === 'peak' ? 1 : 0.55;
    let total = 0; for (const k of Object.keys(r.gains)) if (r.gains[k] > 0) total += r.gains[k];
    const room = Math.min(ATTR_CAP - (r.gains[attr] || 0), TOTAL_CAP - total);
    const injured = r.injury && r.injury.since <= day + 1;
    let gain = r2(clamp(0.16 * ageMul * (pd ? 0.85 : 1.25) * rng.range(0.6, 1.4) * (injured ? 0.4 : 1), 0, Math.max(0, room)));
    if (gain > 0) r.gains[attr] = r2((r.gains[attr] || 0) + gain);
    if (phase === 'declining') for (const k of Object.keys(DECLINE)) r.gains[k] = r2(Math.max(-4, (r.gains[k] || 0) - DECLINE[k]));
    r.focus = pick.focus;
    r.training = [{ day, coach: coach.id, focus: pick.focus, attr, gain, reason: pick.reason, played: !!pd }].concat(r.training).slice(0, 30);
  }
  // rankings
  const table = rankTable(c, ratingsAfter);
  for (const row of table) {
    const r = c.p[row.id];
    r.prevRank = r.rank; r.rank = row.rank;
    if (r.bestRank == null || row.rank < r.bestRank) r.bestRank = row.rank;
  }
  return c;
}

// public view of one player (docs/tennis-api.md CareerView)
export function careerView(career, id, ratings) {
  const r = career.p[id], pl = getPlayer(id), day = career.day;
  const age = ageOn(id, day + 1);
  const table = rankTable(career, ratings);
  const row = table.find((x) => x.id === id);
  const h2h = {};
  for (const o of Object.keys(r.h2h)) { const h = r.h2h[o]; h2h[o] = { w: h[0], l: h[1], last: { day: h[2], round: h[3], won: !!h[4], score: h[5] } }; }
  const rivals = Object.keys(h2h).map((o) => ({ id: o, w: h2h[o].w, l: h2h[o].l, meetings: h2h[o].w + h2h[o].l }))
    .sort((a, b) => b.meetings - a.meetings || Math.abs(a.w - a.l) - Math.abs(b.w - b.l) || (a.id < b.id ? -1 : 1)).slice(0, 3);
  const gains = {};
  for (const k of Object.keys(r.gains)) if (r.gains[k]) gains[k] = r.gains[k];
  const inj = injuryOn(r, day + 1);
  return {
    id, name: pl.name, coach: coachFor(id).id, age, phase: phaseOf(age), rank: row.rank, bestRank: r.bestRank, points: row.points,
    titles: r.titles.slice(), finals: r.finals.slice(), played: r.played, won: r.won, lost: r.lost, w: r.won, l: r.lost,
    streak: r.streak, bestStreak: r.bestStreak,
    form: r.form.slice(-5), formList: r.form.slice(-5).split(''), formScore: formScore(r.form.slice(-5)), fatigue: r.fatigue,
    injury: inj ? { part: inj.part, severity: inj.severity, status: inj.severity === 'out' ? 'out' : 'hurt', pen: inj.pen, since: inj.since, until: inj.until } : null,
    attrs: attrsOn(r, day + 1), attrsBase: { ...pl.attrs }, gains,
    training: r.training.slice(0, 10).map((t) => ({ ...t, gains: { [t.attr]: t.gain }, why: t.reason })), h2h, rivals,
    history: r.hist.slice(-14).map((h) => ({ ...h })),
  };
}
