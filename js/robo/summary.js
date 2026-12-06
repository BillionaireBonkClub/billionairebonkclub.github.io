// ROBO ARENA match summary + season fold (pure data, no Rapier). Used by the channel API (summaries in Blob, standings,
// settling bets), by teams.js (redesign inputs) and by odds.js (ratings). See docs/robo-api.md "Channel APIs".
import { ENGINE_VERSION } from './version.js';

const r1 = (v) => Math.round(v * 10) / 10;

// summarize(matchData) -> small JSON summary (a few hundred bytes per robot). Deterministic: a pure function of md.
export function summarize(md) {
  const r = md.result, ev = md.events;
  const firstSever = ev.find((e) => e.type === 'sever') || null;
  const elims = ev.filter((e) => e.type === 'eliminated');
  const robots = md.robots.map((x) => x.id);
  const per = {};
  for (const R of md.robots) {
    const d = r.damage[R.id] || { dealt: 0, taken: 0, partsLost: 0, hpLeft: 0 };
    const el = elims.find((e) => e.robot === R.id) || null;
    const lostKinds = {};
    for (const e of ev) if (e.type === 'sever' && e.robot === R.id) {
      const kinds = e.parts.map((pid) => (R.parts.find((p) => p.pid === pid) || {}).kind).filter(Boolean);
      for (const k of kinds) lostKinds[k] = (lostKinds[k] || 0) + 1;
    }
    per[R.id] = {
      team: R.team, archetype: R.archetype,
      won: r.winners.includes(R.id),
      dealt: d.dealt, taken: d.taken, partsLost: d.partsLost, hpLeft: d.hpLeft, lostKinds,
      flipped: ev.filter((e) => e.type === 'flip' && e.robot === R.id).length,
      flips: ev.filter((e) => e.type === 'flip' && e.by === R.id).length,
      pitted: ev.filter((e) => e.type === 'pit' && e.robot === R.id).length,
      outed: ev.filter((e) => e.type === 'out' && e.robot === R.id).length,
      kod: ev.filter((e) => e.type === 'ko' && e.robot === R.id).length,
      hazardDmg: r1(ev.filter((e) => e.type === 'hazard_hit' && e.victim === R.id).reduce((a, e) => a + e.dmg, 0)),
      severs: ev.filter((e) => e.type === 'sever' && e.by === R.id).length,
      elim: el ? { t: el.t, method: el.method, by: el.by || null } : null,
      stalls: md.stalls ? md.stalls[R.id] || 0 : 0,
    };
  }
  return {
    v: 1,
    engine: md.engine || ENGINE_VERSION,
    seed: md.seed, mode: md.mode, arena: md.arena.id,
    robots, teams: md.robots.map((x) => x.team),
    result: { winners: r.winners.slice(), winnerTeam: r.winnerTeam ?? null, method: r.method, time: r.time },
    distance: r.method === 'JUDGES' || r.method === 'DRAW',
    damage: Object.fromEntries(robots.map((id) => [id, { dealt: per[id].dealt, taken: per[id].taken, partsLost: per[id].partsLost, hpLeft: per[id].hpLeft }])),
    severs: r.stats.severs,
    firstSever: firstSever ? { t: firstSever.t, robot: firstSever.robot, pid: firstSever.pid, by: firstSever.by || null } : null,
    firstEliminated: elims.length ? { t: elims[0].t, robot: elims[0].robot, method: elims[0].method, by: elims[0].by || null } : null,
    eliminated: elims.map((e) => ({ t: e.t, robot: e.robot, method: e.method, by: e.by || null })),
    stats: { ...r.stats },
    per,
    judges: (r.judges || []).map((j) => ({ name: j.name, pick: j.pick })),
    // r2: every sever, the good/bad day and the memory lines that fired (careers, memory, the show)
    severList: ev.filter((e) => e.type === 'sever').map((e) => ({ t: e.t, robot: e.robot, pid: e.pid, by: e.by || null })),
    form: md.form ? { ...md.form } : {},
    memoryUsed: (md.thoughts || []).filter((th) => th.kind === 'memory').map((th) => ({ robot: th.robot, code: th.why || null, opp: th.opp || null, t: th.t, text: th.text })),
    hash: md.hash,
  };
}

// foldStandings(summaries) -> standings for a season: { [robotId]: record }, plus `order` (ids, best first).
// Points: win 3, draw 1 (ffa4: 1st 3, 2nd 1 by elimination order / judges). Tie-break: wins, damage dealt - taken.
export function foldStandings(summaries) {
  const S = {};
  const rec = (id) => S[id] || (S[id] = { id, fights: 0, wins: 0, losses: 0, draws: 0, points: 0, dealt: 0, taken: 0, partsLost: 0,
    lostKinds: {}, flipped: 0, flips: 0, pitted: 0, outed: 0, kod: 0, hazardDmg: 0, severs: 0, judges: 0, byMethod: { KO: 0, PIT: 0, OUT: 0, JUDGES: 0 },
    lossesBy: { KO: 0, PIT: 0, OUT: 0, JUDGES: 0 }, modes: { '1v1': 0, '2v2': 0, ffa4: 0 } });
  for (const s of summaries) {
    if (!s) continue;
    const draw = s.result.method === 'DRAW';
    // ffa4 runner-up: the last robot eliminated (or the best judged loser)
    let second = null;
    if (s.mode === 'ffa4' && !draw) {
      const el = s.eliminated.slice().sort((a, b) => b.t - a.t);
      second = el.length ? el[0].robot : null;
    }
    for (const id of s.robots) {
      const p = s.per[id], R = rec(id);
      R.fights++; R.modes[s.mode] = (R.modes[s.mode] || 0) + 1;
      R.dealt += p.dealt; R.taken += p.taken; R.partsLost += p.partsLost; R.flipped += p.flipped; R.flips += p.flips;
      R.pitted += p.pitted; R.outed += p.outed; R.kod += p.kod; R.hazardDmg += p.hazardDmg; R.severs += p.severs;
      for (const [k, n] of Object.entries(p.lostKinds)) R.lostKinds[k] = (R.lostKinds[k] || 0) + n;
      if (draw) { R.draws++; R.points += 1; continue; }
      if (p.won) { R.wins++; R.points += 3; R.byMethod[s.result.method]++; if (s.result.method === 'JUDGES') R.judges++; }
      else {
        R.losses++;
        const m = p.elim ? p.elim.method : s.result.method;
        if (R.lossesBy[m] != null) R.lossesBy[m]++;
        if (second === id) R.points += 1;
      }
    }
  }
  const order = Object.values(S).sort((a, b) => b.points - a.points || b.wins - a.wins || (b.dealt - b.taken) - (a.dealt - a.taken) || (a.id < b.id ? -1 : 1)).map((x) => x.id);
  for (const id of Object.keys(S)) { S[id].dealt = Math.round(S[id].dealt); S[id].taken = Math.round(S[id].taken); S[id].hazardDmg = r1(S[id].hazardDmg); }
  return { robots: S, order };
}
