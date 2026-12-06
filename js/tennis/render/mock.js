// TENNIS-RENDER: mock MatchData generator (contract shape, docs/plans/2026-12-05-tennis-contract.md "Data contract").
// Only for the renderer's test page and for the channel until the SIM's simulateMatch lands. Deterministic (seeded),
// NOT the real sim: the tennis is plausible, not modelled. Court: metres, origin = centre, x across, z along, y up.
const BL = 11.885, SV = 6.4, HW = 4.115;

function mulberry(seed) {
  let a = 0; for (let i = 0; i < seed.length; i++) a = Math.imul(a ^ seed.charCodeAt(i), 2654435761);
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export const MOCK_PLAYERS = [
  { id: 'vex', name: 'Vex Alloy', nickname: 'The Kilowatt', hand: 'R', backhand: 2, style: 'big_server', colours: { primary: '#1d4fd0', secondary: '#e9edf2', accent: '#38f2ff' }, build: 'medium', head: 'visor' },
  { id: 'mira', name: 'Mira Quench', nickname: 'Slice Engine', hand: 'L', backhand: 1, style: 'lefty_slicer', colours: { primary: '#d01d5a', secondary: '#1a1b20', accent: '#ffd23a' }, build: 'light', head: 'crest' },
];

export function mockMatch(seed = 'mock-1', o = {}) {
  const R = mulberry(String(seed));
  const rr = (a, b) => a + (b - a) * R();
  const pick = (arr) => arr[Math.floor(R() * arr.length)];
  const ids = (o.players || MOCK_PLAYERS).map(p => p.id);
  const sets = [];             // [[g0, g1]]
  let games = [0, 0], pts = [0, 0], setsWon = [0, 0], server = 0, tb = false, tbFirstServer = 0, tbPts = 0;
  let side = [-1, 1];          // z sign of each player's baseline
  const points = [], timeline = [], thoughts = [];
  let T = 14, gameTotalInSet = 0;
  const maxPoints = o.maxPoints || 400;
  for (let i = 0; i < maxPoints; i++) {
    const setIdx = sets.length;
    const matchTb = setIdx === 2;
    const sv = tb ? ((tbPts === 0 ? tbFirstServer : ((Math.floor((tbPts - 1) / 2) % 2 === 0) ? 1 - tbFirstServer : tbFirstServer))) : server;
    const rc = 1 - sv;
    const scoreBefore = { sets: setsWon.slice(), games: games.slice(), points: pts.slice() };
    // which court: deuce when the total points in the game (or tiebreak) is even
    const deuce = ((tb ? tbPts : pts[0] + pts[1]) % 2) === 0;
    const sz = side[sv];
    const shots = [];
    let t = 0;
    const flight = (a, b, spd) => Math.hypot(b[0] - a[0], b[1] - a[1]) / (spd * 0.82);
    // serve(s)
    const serveFrom = [(deuce ? sz : -sz) * rr(0.35, 0.9), sz * (BL + 0.12)];
    let firstIn = R() < 0.62, ended = null, winner = -1;
    const serveTo = () => [(deuce ? -sz : sz) * rr(0.3, HW - 0.25), -sz * rr(SV - 2.4, SV - 0.2)];
    if (!firstIn) {
      const f = serveTo(); const fault = R() < 0.5 ? [f[0], -sz * rr(SV + 0.2, SV + 1.6)] : [f[0] * 0.6, -sz * 0.0];
      shots.push({ t, by: ids[sv], kind: 'serve', from: serveFrom, to: fault, speed: rr(52, 60), spin: 'flat', height: fault[1] === 0 ? -0.05 : rr(0.1, 0.4), outcome: 'fault' });
      t += 7.5;
      if (R() < 0.09) {
        const f2 = serveTo();
        shots.push({ t, by: ids[sv], kind: 'serve', from: serveFrom, to: [f2[0], -sz * rr(SV + 0.1, SV + 0.9)], speed: rr(38, 44), spin: 'top', height: rr(0.4, 0.8), outcome: 'fault' });
        ended = 'double_fault'; winner = rc;
      }
    }
    if (!ended) {
      const second = !firstIn;
      const to = serveTo();
      const ace = !second && R() < 0.1;
      shots.push({ t, by: ids[sv], kind: 'serve', from: serveFrom, to, speed: second ? rr(36, 44) : rr(50, 61), spin: second ? 'top' : pick(['flat', 'flat', 'slice']), height: second ? rr(0.5, 0.9) : rr(0.15, 0.45), outcome: ace ? 'ace' : 'in' });
      if (ace) { ended = 'ace'; winner = sv; }
      else {
        // rally
        const len = Math.max(1, Math.round(Math.pow(R(), 1.6) * 16)) + (R() < 0.05 ? 10 : 0);
        let prev = shots[shots.length - 1], hitter = rc, atNet = [false, false];
        t += flight(prev.from, prev.to, prev.speed);
        for (let k = 0; k < len; k++) {
          const hz = side[hitter];
          const dir = [prev.to[0] - prev.from[0], prev.to[1] - prev.from[1]]; const dl = Math.hypot(dir[0], dir[1]) || 1;
          const volley = atNet[hitter] && R() < 0.8;
          let from;
          if (volley) { const u = rr(0.55, 0.8); from = [prev.from[0] + (prev.to[0] - prev.from[0]) * u, prev.from[1] + (prev.to[1] - prev.from[1]) * u]; if (Math.abs(from[1]) < 1.6) from[1] = hz * 1.8; }
          else { const d = rr(2.2, 5.0); from = [prev.to[0] + dir[0] / dl * d, prev.to[1] + dir[1] / dl * d]; from[1] = hz * Math.min(Math.max(Math.abs(from[1]), BL - 1.5), BL + 3.2); from[0] = Math.max(-6, Math.min(6, from[0])); }
          if (!volley) t += rr(0.55, 0.95); // bounce -> contact
          const last = k === len - 1;
          const lob = !volley && atNet[1 - hitter] && R() < 0.35;
          const smash = volley && prev.kind === 'lob';
          const drop = !volley && !lob && R() < 0.05;
          const slice = !volley && !lob && !drop && R() < 0.18;
          const fhSide = (from[0] * -hz) > 0 === (pick([true, true, true, false]));
          let kind = smash ? 'smash' : volley ? 'volley' : lob ? 'lob' : drop ? 'drop' : slice ? 'slice' : (fhSide ? 'fh' : 'bh');
          const deep = drop ? rr(1.0, 3.5) : lob ? rr(8.5, 11.2) : volley ? rr(4, 10) : rr(6.5, 11.4);
          let to = [rr(-HW + 0.3, HW - 0.3), -hz * deep];
          let outcome = 'in';
          if (last) {
            const w = R();
            if (w < 0.42) { outcome = 'winner'; to[0] = Math.sign(to[0] || 1) * rr(2.8, HW - 0.1); }
            else if (w < 0.7) { outcome = 'net'; to = [to[0] * 0.7, hz * 0.4]; }
            else { outcome = 'out'; if (R() < 0.5) to[1] = -hz * rr(BL + 0.1, BL + 1.4); else to[0] = Math.sign(to[0] || 1) * rr(HW + 0.05, HW + 1.0); }
          }
          const speed = kind === 'smash' ? rr(38, 46) : kind === 'lob' ? rr(15, 19) : kind === 'drop' ? rr(10, 14) : kind === 'slice' ? rr(19, 24) : kind === 'volley' ? rr(20, 28) : rr(25, 34);
          const spin = kind === 'slice' || kind === 'drop' ? 'slice' : kind === 'lob' || kind === 'fh' ? 'top' : kind === 'bh' ? pick(['top', 'flat']) : 'flat';
          const height = kind === 'lob' ? rr(3, 5) : kind === 'smash' ? rr(0.6, 1.2) : kind === 'drop' ? rr(0.2, 0.5) : rr(0.3, 1.4);
          const sh = { t: +t.toFixed(3), by: ids[hitter], kind, from: from.map(v => +v.toFixed(3)), to: to.map(v => +v.toFixed(3)), speed: +speed.toFixed(1), spin, height: +height.toFixed(2), outcome };
          shots.push(sh);
          if (!atNet[hitter] && (kind === 'slice' || R() < 0.06) && Math.abs(to[1]) > 5) atNet[hitter] = true;
          if (last) {
            if (outcome === 'winner') { ended = 'winner'; winner = hitter; }
            else { ended = R() < 0.4 ? 'forced' : 'unforced'; winner = 1 - hitter; }
            break;
          }
          t += flight(from, to, speed) * (kind === 'lob' ? 2.2 : 1);
          prev = sh; hitter = 1 - hitter;
        }
        if (!ended) { ended = 'unforced'; winner = rc; }
      }
    }
    const last = shots[shots.length - 1];
    const dur = +(last.t + (ended === 'ace' || ended === 'winner' ? 1.6 : 1.2) + 0.6).toFixed(2);
    const pt = { i, set: setIdx + 1, game: games[0] + games[1] + 1, server: ids[sv], score_before: scoreBefore, shots: shots.map(s => ({ ...s, t: +s.t.toFixed(3) })), end: ended, winner: ids[winner], dur, tiebreak: tb || undefined };
    points.push(pt);
    // scoring
    let changeEnds = false, setOver = false, matchOver = false;
    if (tb) {
      pts[winner]++; tbPts++;
      if (tbPts % 6 === 0) changeEnds = true;
      const need = matchTb ? 10 : 7;
      if (pts[winner] >= need && pts[winner] - pts[1 - winner] >= 2) {
        games[winner]++; setOver = true;
      }
    } else {
      pts[winner]++;
      const won = pts[winner] >= 4;   // no-ad: 4 points wins (3-3 = deciding point)
      if (won) {
        games[winner]++; pts = [0, 0]; server = 1 - server; gameTotalInSet++;
        if (gameTotalInSet % 2 === 1) changeEnds = true;
        if (games[winner] === 4) setOver = true;
        else if (games[0] === 3 && games[1] === 3) { tb = true; tbPts = 0; tbFirstServer = server; pts = [0, 0]; }
      }
    }
    if (setOver) {
      sets.push(games.slice()); setsWon[winner]++;
      if ((games[0] + games[1]) % 2 === 1) changeEnds = true;
      if (tb) server = 1 - tbFirstServer;
      games = [0, 0]; pts = [0, 0]; tb = false; tbPts = 0; gameTotalInSet = 0;
      if (setsWon[winner] === 2) matchOver = true;
      else if (sets.length === 2) { tb = true; tbPts = 0; tbFirstServer = server; }
    }
    const gap = changeEnds ? 38 : setOver ? 45 : rr(9, 14);
    timeline.push({ i, t0: +T.toFixed(2), t1: +(T + dur).toFixed(2) });
    if (R() < 0.2) thoughts.push({ t: +(T + dur + 1).toFixed(2), player: ids[winner], kind: 'adapt', text: pick(['Backhand side is leaking. Keep going there.', 'Serve wide on the deuce side.', 'Stay patient, extend the rally.', 'Come forward behind the slice.']) });
    T += dur + gap;
    if (changeEnds) side = [-side[0], -side[1]];
    if (matchOver) break;
  }
  const wi = setsWon[0] === 2 ? 0 : 1;
  const score = sets.map((g, k) => k === 2 ? `${Math.max(...g) === g[0] ? 1 : 0}-${g[0] === Math.max(...g) ? 0 : 1}` : `${g[0]}-${g[1]}`).join(' ');
  return {
    v: 0, engine: 'render-mock', seed: String(seed), players: ids, playerInfo: o.players || MOCK_PLAYERS,
    format: { sets: 3, games: 4, tiebreakAt: 3, noAd: true, finalSet: 'match_tiebreak' },
    points, timeline, thoughts, stats: {},
    result: { winner: ids[wi], score, sets: setsWon, games: sets },
    hash: 'mock',
  };
}
