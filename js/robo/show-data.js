// ROBO ARENA show data (structured, not prose): the pre-match package (crew chief plan, memory notes, h2h, rivalry,
// form) and the post-match package (key moments, turning point, memory used, form, crew verdicts). Pure; Node + browser.
// Presentation only (not part of a sim engine). Shapes: docs/robo-api.md "v2". RSHOW voices these.
import { ROSTER, getRobot } from './roster.js';
import { BUILD_TEAMS } from './teams.js';
import { memoryNotes, crewPlan } from './memory.js';
import { h2hOf, rivalryOf, formOf } from './career.js';

const NAME = Object.fromEntries(ROSTER.map((r) => [r.id, r.name]));
const ARCH = Object.fromEntries(ROSTER.map((r) => [r.id, r.archetype]));

/**
 * args: slotArgs (+ key/season/slot/engine), ctx: season context ({ changes, notes }), career: career fold state
 * (through slot k-2), memState: the memory fold state (same point) or null. -> PreMatch
 */
export function preMatch(args, ctx, career, memState, through = null) {
  const { robots, teams, mode } = args;
  const crews = {}, memory = {}, form = {};
  const foes = (i) => robots.filter((o, j) => j !== i && !(mode === '2v2' && teams[j] === teams[i]));
  robots.forEach((id, i) => {
    const bt = BUILD_TEAMS[id] || {};
    const mem = memState && memState.robots ? memState.robots[id] || null : null;
    const opps = foes(i);
    // r1 drivers have no memory: show history (h2h/form) but no memory notes for r1 slots
    const notes = args.engine === 'r1' ? [] : memoryNotes(mem, opps, ARCH, NAME);
    memory[id] = notes.map(({ code, opp, arch, ref, n, text }) => ({ code, opp, arch, ref, n, text }));
    crews[id] = { team: bt.name || null, chief: bt.chief || null, style: bt.style || null,
      changes: ((ctx && ctx.changes) || {})[id] || [], notes: ((ctx && ctx.notes) || {})[id] || [],
      plan: crewPlan(id, ARCH[id], mode, opps, ARCH, args.engine === 'r1' ? null : mem, NAME) };
    form[id] = formOf(career, id, args.season);
  });
  const h2h = [];
  let rivalry = null;
  for (let i = 0; i < robots.length; i++) for (let j = i + 1; j < robots.length; j++) {
    if (mode === '2v2' && teams[i] === teams[j]) continue;
    const x = h2hOf(career, robots[i], robots[j]);
    h2h.push(x);
    const rv = rivalryOf(career, robots[i], robots[j]);
    if (rv && rv.meetings >= 2 && (!rivalry || rv.score > rivalry.score)) rivalry = rv;
  }
  return { through, crews, memory, h2h, rivalry, form };
}

const KIND_SCORE = { pit: 6, out: 6, ko: 5, flip: 3.5, sever: 3, fire: 2.5, big_hit: 2 };

/** md: MatchData of the slot (r1 or r2), pre: PreMatch (optional), key: 'r<season>:<slot>' (optional) -> PostMatch */
export function postMatch(md, pre = null, key = null) {
  const name = (id) => (md.robots.find((r) => r.id === id) || {}).name || NAME[id] || id;
  const r = md.result, ev = md.events;
  const moments = [];
  const firstHit = ev.find((e) => e.type === 'hit' && !String(e.attacker).startsWith('hazard:') && e.dmg >= 8);
  if (firstHit) moments.push({ t: firstHit.t, kind: 'first_blood', robot: firstHit.attacker, by: null, text: `${name(firstHit.attacker)} draws first blood on ${name(firstHit.victim)}`, score: 2.2 });
  for (const h of md.highlights || []) moments.push({ t: h.t, kind: h.kind, robot: h.robot, by: null, text: h.text, score: h.score });
  for (const e of ev) {
    if (e.type === 'stall' && e.on) moments.push({ t: e.t, kind: 'stall', robot: e.robot, by: null, text: `${name(e.robot)}'s weapon stalls`, score: 1.6 });
    if ((e.type === 'pit' || e.type === 'out' || e.type === 'flip') && e.by) { const m = moments.find((x) => x.t === e.t && x.robot === e.robot && x.kind === e.type); if (m) m.by = e.by; }
  }
  // comeback: the winner was behind on health at some point by > 25 %
  const w = r.winners && r.winners[0];
  if (w) {
    const back = ev.find((e) => e.type === 'hit' && e.victim === w && e.big);
    if (back && (md.result.damage[w] || {}).hpLeft < 0.5 && r.method !== 'JUDGES') moments.push({ t: back.t, kind: 'comeback', robot: w, by: null, text: `${name(w)} survives the big hit and comes back to win`, score: 3.2 });
  }
  const memUsed = (md.thoughts || []).filter((th) => th.kind === 'memory').map((th) => {
    const won = r.winners.includes(th.robot);
    const vsWinner = th.opp ? r.winners.includes(th.opp) : null;
    return { robot: th.robot, code: th.why || null, opp: th.opp || null, t: th.t, text: th.text, worked: r.method === 'DRAW' ? null : th.opp ? won && !vsWinner : won };
  });
  for (const m of memUsed) if (m.worked && (m.code === 'lost_part' || m.code === 'beat_before' || m.code === 'pitted_by' || m.code === 'koed_by' || m.code === 'lost_before')) {
    moments.push({ t: r.time, kind: 'memory_paid_off', robot: m.robot, by: m.opp, text: `${name(m.robot)} learned from last time and it paid off`, score: 2.8 });
    break;
  }
  moments.sort((a, b) => b.score - a.score || a.t - b.t);
  const keyMoments = moments.slice(0, 8).sort((a, b) => a.t - b.t);
  // turning point: the first decisive moment (elimination / sever / flip of the loser), else the biggest moment
  const losers = md.robots.map((x) => x.id).filter((id) => !r.winners.includes(id));
  const tp = moments.filter((m) => ['pit', 'out', 'ko', 'sever', 'flip'].includes(m.kind) && losers.includes(m.robot)).sort((a, b) => a.t - b.t)[0] || moments[0] || null;
  const form = {};
  for (const R of md.robots) {
    const f = md.form ? md.form[R.id] ?? 0 : 0;
    form[R.id] = { f, day: f > 0.55 ? 'good' : f < -0.55 ? 'bad' : 'normal', stalls: md.stalls ? md.stalls[R.id] || 0 : ev.filter((e) => e.type === 'stall' && e.on && e.robot === R.id).length };
  }
  const crew = {};
  for (const R of md.robots) {
    const id = R.id, won = r.winners.includes(id), d = r.damage[id] || {};
    const elim = ev.find((e) => e.type === 'eliminated' && e.robot === id);
    let mood, verdict;
    if (r.method === 'DRAW') { mood = 'frustrated'; verdict = 'robbed_judges'; }
    else if (won) {
      mood = d.hpLeft > 0.6 || r.method !== 'JUDGES' ? 'elated' : 'pleased';
      verdict = memUsed.some((m) => m.robot === id && m.worked) ? 'memory_paid_off' : d.hpLeft < 0.35 ? 'won_ugly' : 'plan_worked';
    } else {
      const bad = form[id].day === 'bad' || form[id].stalls >= 2;
      mood = r.method === 'JUDGES' ? 'frustrated' : 'gutted';
      verdict = r.method === 'JUDGES' ? 'robbed_judges' : elim && (elim.method === 'PIT' || elim.method === 'OUT') && !elim.by ? 'hazard_again' : bad ? 'bad_day' : (d.dealt || 0) > (d.taken || 0) * 0.8 ? 'gave_it_all' : 'outgunned';
    }
    const chief = (BUILD_TEAMS[id] || {}).chief || 'The crew';
    const line = {
      plan_worked: `${chief}: "That's exactly what we drew up. Clean job."`,
      memory_paid_off: `${chief}: "We studied the last one. It paid off."`,
      won_ugly: `${chief}: "Not pretty, and we've got repairs to do, but we'll take it."`,
      robbed_judges: `${chief}: "Tight one. I'd like to see those cards again."`,
      hazard_again: `${chief}: "The arena beat us, not the robot. That's on the drive."`,
      bad_day: `${chief}: "Nothing went right today. We'll find it in the pits."`,
      gave_it_all: `${chief}: "We gave it everything. Proud of the robot."`,
      outgunned: `${chief}: "Outgunned today. Back to the drawing board."`,
    }[verdict];
    crew[id] = { mood, verdict, line };
  }
  let rivalry = pre && pre.rivalry ? { ...pre.rivalry } : null;
  if (rivalry && r.method !== 'DRAW') {
    const ws = r.winners;
    if (ws.includes(rivalry.a) && !ws.includes(rivalry.b)) rivalry.aWins++;
    else if (ws.includes(rivalry.b) && !ws.includes(rivalry.a)) rivalry.bWins++;
    rivalry.meetings++;
  } else if (rivalry) { rivalry.meetings++; rivalry.draws++; }
  return { key: key || null, winners: r.winners.slice(), method: r.method, time: r.time, keyMoments,
    turningPoint: tp ? { t: tp.t, kind: tp.kind, robot: tp.robot, text: tp.text } : null, memoryUsed: memUsed, form, crew, rivalry };
}
export { getRobot };
