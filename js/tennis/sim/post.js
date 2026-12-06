// t2 point tags + post-match facts (docs/tennis-api.md "v2"). Pure functions of the point / MatchData: no rng.
import { r2 } from '../dmath.js';

const NET_Z = 6.2;
// finishing type + tags for one point (mutates pt: tags, heat, finish; marks the boom shot)
export function tagPoint(pt, body, flags) {
  const sh = pt.shots, n = sh.length, w = pt.winner, last = sh[n - 1];
  let heat = 0;
  for (const s of sh) if (s.heat > heat) heat = s.heat;
  // the winner's decisive shot: the last shot for a winner/ace, the one before the error for a forced error
  let key = null;
  if (pt.end === 'winner' || pt.end === 'ace') key = last;
  else if (pt.end === 'forced' && n >= 2 && sh[n - 2].by === w) key = sh[n - 2];
  let finish;
  if (pt.end === 'ace') finish = 'ace';
  else if (pt.end === 'double_fault') finish = 'double_fault';
  else if (pt.end === 'unforced') finish = 'error';
  else if (!key) finish = 'error';
  else if (key.kind === 'serve') finish = 'service_winner';
  else if (key.kind === 'smash') finish = 'smash';
  else if (key.kind === 'volley' || (key.kind === 'drop' && key.intent === 'volley')) finish = key.hv ? 'half_volley' : 'volley';
  else if (key.hv) finish = 'half_volley';
  else if (key.intent === 'pass') finish = 'passing';
  else if (key.kind === 'lob') finish = 'lob';
  else if (key.kind === 'drop') finish = 'drop';
  else finish = pt.end === 'winner' ? 'groundstroke' : 'error';
  const tags = [];
  // escalation: >= 3 rally contacts of rising heat and a hot finish
  let rise = 0, best = 0, prevH = -1;
  for (const s of sh) {
    if (s.kind === 'serve') continue;
    const h = s.heat || 0;
    if (h > prevH + 0.01 && h > 0) { rise++; if (rise > best) best = rise; } else if (h < prevH) rise = 0;
    prevH = h;
  }
  if (best >= 3 && heat >= 0.45) tags.push('escalation');
  if (body.netBy[0] || body.netBy[1] || sh.some((s) => s.rush)) tags.push('net_rush');
  const boom = finish === 'volley' || finish === 'half_volley' || finish === 'smash';
  if (boom) { tags.push('boom'); key.boom = true; }
  if (pt.rally >= 9) tags.push('long_rally');
  if (flags.big) tags.push('big_point');
  const loserAtNet = key && key.opp && Math.abs(key.opp[1]) < NET_Z;
  if ((finish === 'passing' || finish === 'lob') && loserAtNet) tags.push('passing');
  if (sh.some((s) => s.dive)) tags.push('diving');
  let defender = null;
  if (flags.bp) defender = pt.server;
  if ((flags.sp || flags.mp) && flags.bigFor != null) defender = 1 - flags.bigFor;
  if (defender != null && w === defender) tags.push('saved');
  pt.tags = tags;
  pt.heat = r2(heat);
  pt.finish = finish;
}

const formLabel = (f) => (f >= 1.1 ? 'flying' : f >= 0.45 ? 'sharp' : f <= -1.1 ? 'off' : f <= -0.45 ? 'flat' : 'normal');

export function buildPost(md, dayForm) {
  const P = md.points, TL = md.timeline, W = md.result.winner, Lz = 1 - W;
  const tOf = (i) => (TL[i] ? TL[i].t1 : 0);
  const moments = [];   // { i, kind, by, detail?, pri }
  const add = (i, kind, by, pri, detail) => { const m = { i, t: tOf(i), kind, by, pri }; if (detail != null) m.detail = detail; moments.push(m); };
  // games: the last point of each game
  const saved = [{ bp: 0, sp: 0, mp: 0 }, { bp: 0, sp: 0, mp: 0 }];
  const booms = [0, 0], rush = [0, 0];
  let esc = 0, longest = { i: 0, rally: 0 }, leadChanges = 0, lastLead = 0;
  let brokeLast = [-1, -1];             // set number of each player's last break
  let lastBreakBy = null;
  let maxTrail = 0;                     // the winner's worst deficit in the final set (games, or points in a match tiebreak)
  for (let i = 0; i < P.length; i++) {
    const p = P[i], nx = P[i + 1];
    const endGame = !nx || nx.set !== p.set || nx.game !== p.game;
    const endSet = !nx || nx.set !== p.set;
    if (p.tags.includes('boom')) booms[p.winner]++;
    for (let k = 0; k < 2; k++) if (p.shots.some((s) => s.by === k && s.rush)) rush[k]++;
    if (p.tags.includes('escalation')) esc++;
    if (p.rally > longest.rally) longest = { i, rally: p.rally };
    if (p.tags.includes('saved')) {
      const kd = p.mp ? 'mp' : p.sp ? 'sp' : 'bp';
      saved[p.winner][kd]++;
      if (kd !== 'bp') add(i, kd + '_saved', p.winner, kd === 'mp' ? 9 : 7);
      else if (p.big === 'bp' && p.score_before.points[1 - p.server] >= 3 && p.score_before.points[p.server] < 3) add(i, 'bp_saved', p.winner, 3);
    }
    if (p.tags.includes('boom') && (p.big || p.heat >= 0.5 || p.rally >= 6)) add(i, 'boom', p.winner, p.big ? 5 : 3, p.finish);
    if (p.rally >= 12) add(i, 'long_rally', p.winner, 4 + (p.rally >= 16 ? 1 : 0), p.rally);
    if (p.tags.includes('diving') && p.shots.some((s) => s.dive && s.by === p.winner)) add(i, 'dive', p.winner, 4);
    if (p.tags.includes('passing') && (p.big || p.rally >= 5)) add(i, 'passing', p.winner, 3, p.finish);
    if (p.end === 'ace' && p.big) add(i, 'ace_big', p.winner, 4);
    if (p.streak === 6) add(i, 'run', p.winner, 3, 6);
    if (endGame && !p.tb) {
      if (p.winner !== p.server) {
        const by = p.winner;
        const back = lastBreakBy === 1 - by && brokeLast[1 - by] === p.set;
        add(i, back ? 'break_back' : 'break', by, back ? 5 : 4 + (p.set === 3 ? 1 : 0));
        brokeLast[by] = p.set; lastBreakBy = by;
      }
    }
    if (endSet) {
      if (!nx) add(i, 'match_won', p.winner, 10);
      else add(i, p.tb ? 'tiebreak_won' : 'set_won', p.winner, 6);
      lastBreakBy = null;
    }
    // lead tracking (sets then games of the current set) after each game
    if (endGame) {
      const sb = p.score_before;
      const sets = sb.sets.slice(), games = sb.games.slice();
      if (endSet) { sets[p.winner]++; games[0] = 0; games[1] = 0; } else games[p.winner]++;
      const d = (sets[0] - sets[1]) * 10 + (games[0] - games[1]);
      const lead = d > 0 ? 1 : d < 0 ? -1 : 0;
      if (lead !== 0 && lastLead !== 0 && lead !== lastLead) leadChanges++;
      if (lead !== 0) lastLead = lead;
    }
    const finalSet = p.set === 3 || (p.set === 2 && (p.score_before.sets[0] + p.score_before.sets[1] === 1));
    if (finalSet) {
      const g = p.mtb ? p.score_before.points : p.score_before.games;
      const trail = g[Lz] - g[W];
      if (trail > maxTrail && p.set === 3) maxTrail = trail;
    }
  }
  // the turning point: the loser's last set/match point that the winner saved, else the winner's last break in the final set,
  // else the start of the winner's longest run
  let turning = null;
  for (let i = P.length - 1; i >= 0 && !turning; i--) {
    const p = P[i];
    if ((p.sp || p.mp) && p.tags.includes('saved') && p.winner === W) turning = { i, t: tOf(i), by: W, kind: p.mp ? 'mp_saved' : 'sp_saved' };
  }
  const lastSet = P[P.length - 1].set;
  if (!turning) {
    for (let i = P.length - 1; i >= 0 && !turning; i--) {
      const p = P[i], nx = P[i + 1];
      if (p.set === lastSet && !p.tb && p.winner === W && p.winner !== p.server && (!nx || nx.game !== p.game || nx.set !== p.set)) turning = { i, t: tOf(i), by: W, kind: 'break' };
    }
  }
  const runs = [];
  for (let i = 0; i < P.length; i++) {
    const nx = P[i + 1];
    if (!nx || nx.winner !== P[i].winner) { const len = P[i].streak; if (len >= 3) runs.push({ by: P[i].winner, from: i - len + 1, to: i, len }); }
  }
  runs.sort((a, b) => b.len - a.len || a.from - b.from);
  if (!turning) { const r = runs.find((x) => x.by === W); if (r) turning = { i: r.from, t: TL[r.from] ? TL[r.from].t0 : 0, by: W, kind: 'run' }; }
  // pick the <= 12 strongest moments, then chronological
  const top = moments.slice().sort((a, b) => b.pri - a.pri || a.i - b.i).slice(0, 12).sort((a, b) => a.i - b.i || b.pri - a.pri);
  for (const m of top) delete m.pri;
  const r = md.result;
  const ptsW = md.stats[W].points, ptsAll = ptsW + md.stats[Lz].points;
  const lostFirst = r.firstSet !== W;
  const comeback = lostFirst || maxTrail >= (r.matchTiebreak ? 3 : 2);
  const savedMp = saved[W].mp > 0;
  let margin;
  if (r.setsWon[Lz] === 0 && ptsW / ptsAll >= 0.6 && r.tiebreaks === 0) margin = 'rout';
  else if (r.matchTiebreak && (savedMp || Math.abs(r.sets[2][0] - r.sets[2][1]) <= 2)) margin = 'epic';
  else if (r.matchTiebreak || r.tiebreaks > 0 || ptsW / ptsAll < 0.54) margin = 'tight';
  else margin = 'comfortable';
  return {
    dayForm: dayForm.map(formLabel), margin, keyMoments: top, turning, runs: runs.slice(0, 3), leadChanges, comeback, saved,
    booms, netRushes: rush, netWon: [md.stats[0].netWon, md.stats[1].netWon], escalations: esc, longest,
    topServe: [md.stats[0].topServe, md.stats[1].topServe], stats: md.stats, changes: md.changes,
  };
}
