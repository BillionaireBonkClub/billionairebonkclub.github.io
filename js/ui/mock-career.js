// DEV ONLY (?mockcareer=1): a stand-in for js/sim/career.js so the site's v2 career UI can be built and
// tested before the SIM agent's real one lands. It follows docs/CONTRACT-V2.md §D: replays the last
// N cycles (frames:false), builds brains (tech table, dossiers, camps, attrDelta, history), records,
// rankings, champion and storylines. Not used in production: the real career.js always wins.
import { rng, hashStr, techName, campLabel, cap } from './util.js';

const N_BACK = 90;
const CAMP_BY = {
  head: ['head_kick_defence', 'Head-kick defence: right hand glued to the jaw, rolling with the kick, catching it on the forearm.'],
  legs: ['leg_kick_checks', 'Leg-kick checks: knee up on every feint, and a counter right hand behind each check.'],
  td: ['takedown_defence', 'Takedown defence: sprawl drills, underhooks and getting back up off the fence.'],
  sub: ['grappling', 'Grappling: hand fighting from the bottom and defending the neck.'],
  cardio: ['cardio', 'Cardio: hard round-two pace work so the battery lasts the full ten minutes.'],
  win: ['power', 'Power: more weight on the finishing shots, sit down on the right hand.'],
  kicks: ['kicks', 'Kicks: more volume from range, darting in and out off the side kick.'],
};
const CAMP_ATTR = { head_kick_defence: ['composure', 'footwork'], leg_kick_checks: ['kicking', 'footwork'], takedown_defence: ['wrestling'], grappling: ['grappling', 'subDefence'], cardio: ['stamina'], power: ['power'], kicks: ['kicking', 'speed'] };

function emptyBrain() { return { fights: 0, xp: 0, form: [], streak: 0, tech: {}, dossiers: {}, camp: null, camps: [], attrDelta: {}, history: [] }; }

export function createMockCareerLoader(api) {
  let memo = null;
  return async function loadCareer(upto, { onProgress } = {}) {
    if (memo && memo.cycle === upto) return memo;
    const ids = api.ROSTER.map(f => f.id);
    const brains = Object.fromEntries(ids.map(id => [id, emptyBrain()]));
    const records = Object.fromEntries(ids.map(id => [id, { ...(api.getFighter(id).record || { w: 0, l: 0, d: 0, ko: 0, sub: 0, dec: 0 }) }]));
    let champion = (api.ROSTER.find(f => f.champion) || api.ROSTER[0]).id;
    const history = [];
    const from = Math.max(0, upto - N_BACK), total = upto - from;
    const profileAt = (id) => {
      const b = api.getFighter(id), d = brains[id]?.attrDelta || {};
      const attrs = { ...b.attrs }; for (const k in d) attrs[k] = Math.max(1, Math.min(99, attrs[k] + d[k]));
      return { ...b, attrs };
    };
    for (let c = from; c < upto; c++) {
      const mu = api.matchup(c);
      const seed = await api.fightSeed(c);
      let fd;
      try { fd = api.simulateFight({ red: profileAt(mu.red), blue: profileAt(mu.blue), seed, rounds: c % 7 === 0 ? 5 : 3, roundSecs: 60, frames: false }); } catch (e) { continue; }
      const R = fd.result;
      const s = { cycle: c, red: mu.red, blue: mu.blue, winner: R.winner, method: R.method, round: R.round, time: R.time, detail: R.detail, title: !!mu.title, keyMoments: keyMoments(fd, mu) };
      history.unshift(s);
      [mu.red, mu.blue].forEach((id, i) => learn(brains[id], fd, i, id, i ? mu.red : mu.blue, c, !!mu.title, records[id], s));
      if (mu.title && R.winner != null) champion = R.winner ? mu.blue : mu.red;
      if ((c - from) % 10 === 9) { onProgress && onProgress(c - from + 1, total); await new Promise(r => setTimeout(r, 0)); }
    }
    onProgress && onProgress(total, total);
    const score = (id) => { const r = records[id], b = brains[id]; const n = r.w + r.l + r.d || 1; return r.w / n + b.form.filter(x => x === 'W').length * 0.04 - (api.getFighter(id).rank ?? 6) * 0.01; };
    const rankings = [champion, ...ids.filter(id => id !== champion).sort((a, b) => score(b) - score(a))];
    const lastFight = (id) => brains[id].history[0] || null;
    const h2h = (a, b) => {
      const meet = history.filter(s => (s.red === a && s.blue === b) || (s.red === b && s.blue === a));
      const wa = meet.filter(s => s.winner != null && (s.winner ? s.blue : s.red) === a).length;
      const wb = meet.filter(s => s.winner != null && (s.winner ? s.blue : s.red) === b).length;
      return { meetings: meet.length, a: wa, b: wb, draws: meet.length - wa - wb, fights: meet };
    };
    const name = (id) => cap(api.getFighter(id)?.name);
    const storylines = (r, b) => {
      const out = [];
      for (const [id, who] of [[r, 'red'], [b, 'blue']]) {
        const lf = lastFight(id);
        if (lf) out.push({ who, kind: 'last_fight', text: `${name(id)} ${lf.result === 'W' ? 'beat' : lf.result === 'L' ? 'lost to' : 'drew with'} ${name(lf.oppId)} by ${lf.method === 'DEC' || lf.method === 'SPLIT' ? (lf.detail || 'decision').toLowerCase() : (lf.detail || lf.method).toLowerCase()} in round ${lf.round} last time out.` });
        const br = brains[id];
        if (Math.abs(br.streak) >= 2) out.push({ who, kind: 'streak', text: `${name(id)} is on a ${Math.abs(br.streak)}-fight ${br.streak > 0 ? 'winning' : 'losing'} streak.` });
        if (br.camp) out.push({ who, kind: 'camp', text: `${name(id)}'s camp focused on ${campLabel(br.camp.focus).toLowerCase()}.` });
        const best = Object.entries(br.tech).filter(([, t]) => t.att >= 6).sort((x, y) => y[1].land / y[1].att - x[1].land / x[1].att)[0];
        if (best) out.push({ who, kind: 'learned', text: `${name(id)}'s brain rates the ${techName(best[0])} as his best weapon: ${Math.round(100 * best[1].land / best[1].att)}% landed over ${Math.round(best[1].att)} attempts.` });
      }
      const hh = h2h(r, b);
      if (hh.meetings) out.push({ who: 'both', kind: 'rematch', text: `These two have met ${hh.meetings} time${hh.meetings > 1 ? 's' : ''}: ${name(r)} ${hh.a}, ${name(b)} ${hh.b}.` });
      if (r === champion || b === champion) out.push({ who: r === champion ? 'red' : 'blue', kind: 'title', text: `${name(champion)} is the reigning champion.` });
      return out.slice(0, 8);
    };
    memo = { cycle: upto, brains, records, rankings, champion, history: history.slice(0, 300), h2h, lastFight, profileAt, storylines };
    return memo;
  };
}

function keyMoments(fd, mu) {
  const out = [];
  for (const e of fd.events) {
    if (e.type === 'knockdown') out.push({ t: e.t, text: `Knockdown: ${techName(e.tech)}` });
    else if (e.type === 'rocked') out.push({ t: e.t, text: 'Rocked' });
    else if (e.type === 'takedown' && e.outcome === 'success') out.push({ t: e.t, text: `Takedown: ${techName(e.tech)}` });
    else if (e.type === 'sub_attempt') out.push({ t: e.t, text: `${techName(e.tech)} attempt` });
    if (out.length >= 4) break;
  }
  return out;
}

function learn(b, fd, i, id, oppId, cycle, title, rec, s) {
  const R = fd.result, res = R.winner == null ? 'D' : R.winner === i ? 'W' : 'L';
  b.fights++; b.xp += 40 + (res === 'W' ? 30 : 0) + (res === 'W' && !['DEC', 'SPLIT', 'DRAW'].includes(R.method) ? 25 : 0);
  b.form = [...b.form, res].slice(-5);
  b.streak = res === 'W' ? Math.max(0, b.streak) + 1 : res === 'L' ? Math.min(0, b.streak) - 1 : 0;
  let headKicksTaken = 0, legTaken = 0, kicks = 0, tdAtt = 0, opMin = Math.max(0.5, fd.duration / 60);
  for (const e of fd.events) {
    if (e.type === 'strike') {
      if (e.actor === i) {
        const t = b.tech[e.tech] || (b.tech[e.tech] = { att: 0, land: 0, dmg: 0 });
        t.att++; if (e.outcome === 'landed') { t.land++; t.dmg += e.dmg || 0; }
      } else {
        if (/kick/.test(e.tech)) kicks++;
        if (e.outcome === 'landed' && e.target === 'head' && /kick/.test(e.tech)) headKicksTaken++;
        if (e.outcome === 'landed' && e.target === 'legs') legTaken++;
      }
    } else if (e.type === 'takedown' && e.actor !== i) tdAtt++;
  }
  for (const k in b.tech) { const t = b.tech[k]; t.att *= 0.97; t.land *= 0.97; t.dmg *= 0.97; }
  const r = rng(hashStr(id + oppId + cycle));
  const d = b.dossiers[oppId] || (b.dossiers[oppId] = { meetings: 0, w: 0, l: 0, lastCycle: null, habits: {}, notes: [] });
  d.meetings++; if (res === 'W') d.w++; if (res === 'L') d.l++; d.lastCycle = cycle;
  const mix = (k, v) => { d.habits[k] = d.habits[k] == null ? v : d.habits[k] * 0.5 + v * 0.5; };
  mix('kicksPerMin', +(kicks / opMin).toFixed(1));
  mix('shootsWhenBacked', Math.min(1, tdAtt * 0.22 + r() * 0.15));
  mix('dropsHandAfterJab', Math.min(1, 0.2 + r() * 0.6));
  mix('guardLow', Math.min(1, 0.15 + r() * 0.5));
  mix('rangePreference', Math.min(1, 0.3 + kicks * 0.04 + r() * 0.2));
  const note = headKicksTaken ? `He landed ${headKicksTaken} head kick${headKicksTaken > 1 ? 's' : ''} on me. Right hand stays high.` :
    tdAtt >= 2 ? `He shot ${tdAtt} times, every time I backed up to the fence.` :
    legTaken >= 3 ? `He chopped my lead leg ${legTaken} times. Check early.` :
    res === 'W' ? 'My jab owned the centre. Same recipe.' : 'He out-paced me in round two.';
  d.notes = [note, ...d.notes].slice(0, 4);
  const why = res === 'W' ? (r() < 0.5 ? 'win' : 'kicks') : headKicksTaken ? 'head' : R.method === 'SUB' ? 'sub' : tdAtt >= 2 ? 'td' : legTaken >= 3 ? 'legs' : 'cardio';
  const [focus, text] = CAMP_BY[why];
  b.camp = { focus, text, cycle, after: res };
  b.camps = [b.camp, ...b.camps].slice(0, 8);
  for (const a of CAMP_ATTR[focus] || []) b.attrDelta[a] = Math.max(-10, Math.min(10, (b.attrDelta[a] || 0) + 1));
  if (res === 'L' && ['KO', 'TKO'].includes(R.method)) b.attrDelta.chin = Math.max(-10, (b.attrDelta.chin || 0) - 1);
  rec[res === 'W' ? 'w' : res === 'L' ? 'l' : 'd']++;
  if (res === 'W') { if (R.method === 'SUB') rec.sub++; else if (['KO', 'TKO'].includes(R.method)) rec.ko++; else rec.dec++; }
  b.history = [{ cycle, oppId, corner: i ? 'blue' : 'red', result: res, method: R.method, round: R.round, time: R.time, detail: R.detail, title, keyMoments: s.keyMoments, stats: fd.stats?.[i] }, ...b.history].slice(0, 10);
}
