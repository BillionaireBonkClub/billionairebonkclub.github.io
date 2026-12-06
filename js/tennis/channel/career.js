// The show's + pages' one door into tennis careers and coaches (TSIM: js/tennis/tournament.js careerAt/playerCareer/
// rankings/champions/matchPreview/trainingLog, js/tennis/coaches.js; docs/tennis-api.md "v2"). Everything degrades to
// what can be derived (ratings, results) while the career API is not there yet, so the show never breaks.
// Pure + sync (Node + browser + worker). The live page / pages call these after loadSim() (sim.js).
//
//   showContextSync(day, k, ids, md) -> ctx for buildTennisScript (opts.ctx):
//     { coaches: [Coach|null x2], career: [C x2], h2h: { w: [a, b], meetings, last: { text } | null } | null,
//       plans: [{ keys: [words], coach: { focus, keys: [words] } } x2], storylines: [code] }
//     C = { rank, points, titles (n), finals (n), form 'WLWWL', streak, injury: { part, status: 'hurt'|'out' } | null,
//           training: { focus, why } | null, phase, age, fatigue }
//   rankingsAt(day), championsUpTo(day), playerCareer(id, day), trainingLog(id, day), coachOf(id), COACH_LIST(), hasCareers()
import * as T from '../tournament.js';
import * as CO from '../coaches.js';

const fn = (f) => typeof f === 'function';
export const hasCareers = () => fn(T.playerCareer) && fn(T.rankings);
export function coachOf(id) { try { return fn(CO.coachFor) ? CO.coachFor(id) : null; } catch { return null; } }
export function coachList() { return Array.isArray(CO.COACHES) ? CO.COACHES : []; }
export const SPECIALITIES = CO.SPECIALITIES || {};

/* ---------------- words for the codes (TSIM KeyCodes / training focus / reasons) ---------------- */
export const KEY_WORDS = {
  first_serves: 'land your first serves', serve_wide_ad: 'serve wide in the ad court', serve_and_volley: 'serve and volley on the big points',
  attack_second_serve: 'attack every second serve', target_backhand: 'go after the backhand', target_forehand: 'test the forehand early',
  extend_rallies: 'make the rallies long', shorten_points: 'keep the points short', net_rush: 'get forward to the net',
  drop_shots: 'use the drop shot when they sit deep', lob_the_rusher: 'lob them when they come in', return_deep: 'return deep, through the middle',
  protect_injury: 'protect the injury, no wild lunges', conserve_energy: 'save your legs early on', big_point_nerve: 'stay calm on the big points',
  redirect_pace: 'use their pace against them', heavy_topspin: 'heavy topspin, high to the backhand', slice_low: 'keep the slice low and skidding',
};
export const keyWord = (k) => KEY_WORDS[k] || String(k || '').replace(/_/g, ' ');
export const FOCUS_WORDS = { serve: 'serve', serve_accuracy: 'serve placement', return: 'return', forehand: 'forehand', backhand: 'backhand', net: 'net game', touch: 'touch', movement: 'footwork', fitness: 'fitness', mental: 'big-point nerve' };
export const focusName = (f) => FOCUS_WORDS[f] || String(f || '').replace(/_/g, ' ');
export const REASON_WORDS = {
  double_faults: 'too many double faults lately', low_first_serve: 'the first-serve percentage dropped', return_games: 'not enough return games won',
  weak_wing_fh: 'the forehand broke down under pressure', weak_wing_bh: 'the backhand broke down under pressure', net_losses: 'too many points lost at the net',
  lost_long_rallies: 'the long rallies kept slipping away', big_points: 'the big points went the wrong way', fatigue: 'the legs looked tired',
  speciality: "it is the coach's speciality", rest_day: 'a rest day',
};
export const reasonWord = (r) => REASON_WORDS[r] || String(r || '').replace(/_/g, ' ');

/* ---------------- careers ---------------- */
function safe(f, ...a) { try { return f(...a); } catch (e) { return null; } }
/** a player's career view after `day` (TSIM CareerView), or a minimal one from ratings */
export function playerCareer(id, day) {
  if (fn(T.playerCareer)) { const v = safe(T.playerCareer, id, Math.max(0, day)); if (v) return v; }
  return null;
}
export function rankingsAt(day) {
  if (fn(T.rankings)) { const r = safe(T.rankings, Math.max(0, day)); if (r) return r; }
  // fallback: Elo order after `day`
  const R = safe(T.ratingsAfter, Math.max(0, day)) || {};
  return Object.entries(R).sort((a, b) => b[1] - a[1]).map(([id, r], i) => ({ rank: i + 1, id, points: Math.round(r), move: 0, titles: 0, record: null, elo: true }));
}
export function championsUpTo(day) {
  if (fn(T.champions)) { const c = safe(T.champions, day); if (c) return c; }
  const out = [];
  for (let d = 1; d <= day; d++) { const id = safe(T.champion, d); if (id) out.push({ day: d, id, runnerUp: null, score: null }); }
  return out;
}
export function trainingLog(id, day) { if (fn(T.trainingLog)) return safe(T.trainingLog, id, day) || []; const v = playerCareer(id, day); return v?.training || []; }

/** CareerView -> the show's compact career record */
function compact(v, cond) {
  if (!v && !cond) return {};
  const inj = cond?.injury || v?.injury || null;
  const tr = v?.training?.[0] || null;
  return {
    rank: cond?.rank ?? v?.rank ?? null, points: v?.points ?? null,
    titles: Array.isArray(v?.titles) ? v.titles.length : (v?.titles ?? 0), finals: Array.isArray(v?.finals) ? v.finals.length : (v?.finals ?? 0),
    form: v?.form || '', streak: v?.streak ?? 0, phase: cond?.phase || v?.phase || null, age: cond?.age ?? v?.age ?? null, fatigue: cond?.fatigue ?? v?.fatigue ?? 0,
    injury: inj ? { part: inj.part, status: inj.severity === 'out' ? 'out' : 'hurt' } : null,
    training: cond?.focus || tr ? { focus: focusName(cond?.focus || tr?.focus), why: tr?.reason && !['rest_day', 'speciality'].includes(tr.reason) ? reasonWord(tr.reason) : null } : null,
  };
}

/** the show's context for slot k of `day` (players ids in md order). Never throws. */
export function showContextSync(day, k, ids, md = null) {
  const ctx = { coaches: ids.map(coachOf), career: [{}, {}], h2h: null, plans: [null, null], storylines: [] };
  try {
    const pv = fn(T.matchPreview) ? safe(T.matchPreview, day, k) : null;
    // the preview's careers are "before the day"; keep md's player order
    const order = pv?.players ? ids.map(id => pv.players.indexOf(id)) : [0, 1];
    for (const j of [0, 1]) {
      const o = order[j];
      const v = pv?.careers?.[o] || playerCareer(ids[j], day - 1);
      const cond = md?.cond?.[j] || pv?.cond?.[o] || null;
      ctx.career[j] = compact(v, cond);
      const plan = md?.pre?.plans?.[j] || pv?.plans?.[o] || null;
      if (plan) ctx.plans[j] = { keys: (plan.keys || []).map(keyWord), coach: plan.coach ? { focus: plan.coach.focus ? focusName(plan.coach.focus) : null, keys: (plan.coach.keys || []).map(keyWord) } : null };
      if (cond?.coach && !ctx.coaches[j] && fn(CO.getCoach)) ctx.coaches[j] = CO.getCoach(cond.coach);
    }
    const H = pv?.h2h || null;
    if (H) {
      const w = order[0] === 0 ? H.w : [H.w[1], H.w[0]];
      const last = H.last ? { ...H.last, text: lastMeetingText(H.last, pv.players) } : null;
      ctx.h2h = { w, meetings: H.meetings, last, rivalry: !!H.rivalry };
    } else {
      // fallback: the career views' h2h
      const v0 = playerCareer(ids[0], day - 1);
      const r = v0?.h2h?.[ids[1]];
      if (r) ctx.h2h = { w: [r.w, r.l], meetings: r.w + r.l, last: r.last ? { text: `${r.last.won ? nm(ids[0]) : nm(ids[1])} won ${r.last.score || ''}`.trim() } : null };
    }
    ctx.storylines = pv?.storylines || [];
  } catch (e) { /* the show works without careers */ }
  return ctx;
}
const nm = (id) => { const p = safe(T.getPlayer, id); const n = String(p?.name || id).trim().split(/\s+/); return n.length > 1 ? n[n.length - 1] : n[0]; };
const ROUND_W = { R16: 'round of sixteen', QF: 'quarter-final', SF: 'semi-final', F: 'Final' };
function lastMeetingText(L, players) {
  const w = typeof L.winner === 'number' ? players[L.winner] : L.winner;
  const lo = players.find(x => x !== w);
  return `${nm(w)} beat ${nm(lo)}${L.score ? ' ' + L.score : ''} in the ${ROUND_W[L.round] || 'last meeting'} on day ${L.day}`;
}
