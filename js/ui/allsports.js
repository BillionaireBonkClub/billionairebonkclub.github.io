// What is on right now across every sport, for the shared chrome (the live ticker under the header, the home hero).
// Read-only: it only reads each sport's own clock / plan / draw modules (MMA js/ui/api.js, Robo js/ui/robo/clock.js +
// data.js, Tennis js/ui/tennis/clock.js + data.js). Every lookup is guarded: a sport that fails is simply left out.
//   sportsNow() -> Promise<[{ id, name, href, cls, live, phase, label, left, now, next: [{ text, at }] }]>
import { api, getState, upcomingFor } from './api.js';

const fmtLeft = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}:${String(x).padStart(2, '0')}`; };
export { fmtLeft };
const hhmm = (ms) => { const d = new Date(ms); return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
export { hhmm };
const up = (s) => String(s || '').toUpperCase();
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, j) => setTimeout(() => j(new Error('timeout')), ms))]);

/* ---------------- MMA ---------------- */
function mmaNow() {
  const s = getState();
  const fname = (id) => up(api.getFighter?.(id)?.name || id);
  const ups = upcomingFor(s.cycle, 4);
  const cur = ups.find(u => u.cycle === s.cycle) || ups[0];
  const pairs = (u) => (u ? `${fname(u.red)} vs ${fname(u.blue)}` : '');
  let phase = 'pre', label = 'Preview · predictions open', live = true, left = s.phaseLeft;
  const k = String(s.phase || '');
  if (/^r\d/.test(k) || k === 'round') { phase = 'live'; label = `Round ${s.round || k.slice(1)} of ${s.rounds}`; }
  else if (k === 'break') { phase = 'live'; label = `Between rounds · R${(s.round || 1) + 1} next`; }
  else if (k === 'walkout') { label = s.lockLeft > 0 ? 'Walkouts · predictions lock soon' : 'Walkouts'; left = s.lockLeft > 0 ? s.lockLeft : s.phaseLeft; }
  else if (k === 'post' || k === 'result') { phase = 'post'; label = 'Result · the desk'; }
  else if (/finale|show/.test(k)) { label = 'Season finale show'; }
  const tag = s.finale ? 'SEASON FINALE' : s.main ? 'MAIN EVENT' : `S${s.season} · BOUT ${(s.bout ?? 0) + 1}`;
  const next = ups.filter(u => u.cycle > s.cycle).slice(0, 2).map(u => ({ text: pairs(u), at: u.startsAt, tag: u.finale ? 'FINALE' : u.main ? 'MAIN EVENT' : null }));
  return { id: 'mma', name: 'MMA', href: '#/', cls: 's-mma', live, phase, label, left, tag, now: pairs(cur), next };
}

/* ---------------- Robo Arena ---------------- */
let roboMods = null, s1ctx = null;
async function roboNow() {
  roboMods ||= Promise.all([import('./robo/clock.js'), import('./robo/data.js'), import('../robo/roster.js'), import('../robo/channel/plan.js')]);
  const [C, D, R, PL] = await roboMods;
  // season 1's plan is computed locally (no network); later seasons come from the Robo data layer (its CDN-cached API)
  const planOf = async (season, slot) => {
    if (season === 1) { s1ctx ||= PL.seasonContext(1, async () => null); const ctx = await s1ctx; return PL.dayPlan(1, ctx.startRatings)[slot]; }
    return D.planOf(season, slot);
  };
  const s = C.rstate();
  const nm = (id) => up(R.getRobot?.(id)?.name || R.ROSTER?.find(r => r.id === id)?.name || id);
  const vs = (p) => (p ? (p.mode === '2v2' ? `${nm(p.robots[0])} + ${nm(p.robots[1])} vs ${nm(p.robots[2])} + ${nm(p.robots[3])}` : p.robots.map(nm).join(' vs ')) : '');
  const MODE = { '1v1': '1 v 1', '2v2': '2 v 2 TAG', ffa4: '4-WAY' };
  let plan = null;
  try { plan = await withTimeout(planOf(s.season, s.slot), 5000); } catch (e) { /* the matchup is optional */ }
  const label = s.preEpoch ? 'Opening soon' : s.phase === 'preview' ? 'Preview · bets open' : s.phase === 'intro' ? 'Robots rolling out' : s.phase === 'match' ? 'Match live' : 'Result';
  const phase = s.phase === 'match' ? 'live' : s.phase === 'post' ? 'post' : 'pre';
  const next = [];
  try {
    const ups = C.upcoming(3).filter(u => (u.g ?? -1) > s.g).slice(0, 2);
    for (const u of ups) {
      const ss = u.season ?? s.season, sl = u.slot ?? (s.slot + 1);
      let p = null; try { p = await withTimeout(planOf(ss, sl), 3000); } catch (e) { /* optional */ }
      if (p) next.push({ text: vs(p), at: u.startMs ?? u.at ?? u.start ?? null, tag: MODE[p.mode] || null });
    }
  } catch (e) { /* optional */ }
  return { id: 'robo', name: 'Robo Arena', href: '#/robo', cls: 's-robo', live: !s.preEpoch, phase, label, left: s.phaseLeft,
    tag: s.championship ? 'CHAMPIONSHIP' : `S${s.season} · #${s.slot}${plan ? ' · ' + (MODE[plan.mode] || plan.mode) : ''}`, now: vs(plan), next };
}

/* ---------------- Tennis ---------------- */
let tennisMods = null;
const tnNames = new Map(); // key -> "A vs B"
async function tennisNow({ deep = false } = {}) {
  tennisMods ||= Promise.all([import('./tennis/clock.js'), import('./tennis/data.js')]);
  const [C, D] = await tennisMods;
  const s = C.tstate();
  if (!s.open) {
    const left = Math.max(0, ((s.nextOpenMs ?? Date.now()) - Date.now()) / 1000);
    return { id: 'tennis', name: 'Tennis', href: '#/tennis', cls: 's-tennis', live: false, phase: 'closed', label: `Centre Court opens ${s.nextOpenMs ? hhmm(s.nextOpenMs) : '12:00'} UTC`, left, tag: 'DAILY 12:00–18:00 UTC', now: '', next: [{ text: 'Round of 16 · 16 AI players, one champion', at: s.nextOpenMs ?? null }] };
  }
  await D.loadSim();
  const card = await D.cardOf(s.day);
  const RL = { R16: 'Round of 16', QF: 'Quarter-final', SF: 'Semi-final', F: 'The Final' };
  const pairOf = async (k) => {
    const key = s.day + ':' + k;
    if (tnNames.has(key)) return tnNames.get(key);
    let txt = '';
    if (k < 8 && card?.draw) txt = `${up(D.nameOf(card.draw[2 * k]))} vs ${up(D.nameOf(card.draw[2 * k + 1]))}`;
    else if (deep) {
      // later rounds need the revealed winners (the day's sims run in the tennis worker, off the main thread)
      try { const r = await withTimeout(D.revealedOf(s.day), 8000); const a = await D.slotArgs(s.day, k, r.winners); if (a) txt = `${up(D.nameOf(a.players?.[0] ?? a.p0 ?? a.a))} vs ${up(D.nameOf(a.players?.[1] ?? a.p1 ?? a.b))}`; } catch (e) { /* optional */ }
    }
    if (txt && !/UNDEFINED/.test(txt)) tnNames.set(key, txt); else txt = '';
    return txt;
  };
  const label = s.phase === 'match' ? (s.final ? 'The Final · live' : 'Match live') : s.phase === 'preview' ? 'Preview · bets open' : s.phase === 'walkout' ? 'Players walking out' : 'Result · interviews';
  const phase = s.phase === 'match' ? 'live' : s.phase === 'post' ? 'post' : 'pre';
  const next = [];
  for (let k = s.k + 1; k <= Math.min(14, s.k + 2); k++) next.push({ text: (await pairOf(k)) || RL[k < 8 ? 'R16' : k < 12 ? 'QF' : k < 14 ? 'SF' : 'F'], at: null, tag: k < 8 ? 'R16' : k < 12 ? 'QF' : k < 14 ? 'SF' : 'FINAL' });
  return { id: 'tennis', name: 'Tennis', href: '#/tennis', cls: 's-tennis', live: true, phase, label, left: s.phaseLeft,
    tag: `${RL[s.round] || s.round}${s.round === 'R16' || s.round === 'QF' ? ' · match ' + (s.k < 8 ? s.k + 1 : s.k - 7) : ''}`, now: await pairOf(s.k), next };
}

/** every sport's status; opts.deep = also resolve tennis later-round names (runs the day sim in its worker) */
export async function sportsNow(opts = {}) {
  const res = await Promise.allSettled([Promise.resolve().then(mmaNow), roboNow(), tennisNow(opts)]);
  return res.filter(r => r.status === 'fulfilled' && r.value).map(r => r.value);
}
