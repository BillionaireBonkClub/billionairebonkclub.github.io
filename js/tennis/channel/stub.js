// TEMPORARY stand-in for the TENNIS-SIM modules (roster / tournament / odds / simulateMatch), used by js/tennis/channel/sim.js
// only while js/tennis/{roster,tournament,odds,engine}.js are missing. Deterministic, NOT the real sim: 24 placeholder AI
// players and the renderer's mock MatchData generator (js/tennis/render/mock.js). Never used once the SIM's modules load.
import { mockMatch } from '../render/mock.js';

const STYLES = ['big_server', 'serve_volley', 'aggressive_baseliner', 'counter_puncher', 'all_court', 'grinder', 'lefty_slicer', 'net_rusher'];
const FIRST = ['Vex', 'Mira', 'Kato', 'Juno', 'Orrin', 'Sable', 'Tavi', 'Lumen', 'Dax', 'Nyra', 'Pell', 'Quill', 'Rho', 'Sora', 'Tycho', 'Uma', 'Wren', 'Xan', 'Yara', 'Zeph', 'Ansel', 'Brio', 'Cyra', 'Dune'];
const LAST = ['Alloy', 'Quench', 'Servo', 'Volt', 'Ferrum', 'Nimbus', 'Arc', 'Halide', 'Kessel', 'Torque', 'Vane', 'Pylon', 'Ion', 'Rivet', 'Cobalt', 'Strand', 'Ember', 'Flux', 'Gale', 'Helix', 'Lattice', 'Mesa', 'Nova', 'Orbit'];
const COLS = ['#1d4fd0', '#d01d5a', '#18b37e', '#f2a20c', '#8a3ffc', '#00b8d9', '#e5484d', '#3dd68c', '#ffb224', '#6e56cf', '#0091ff', '#f76808'];
function h32(s) { let h = 0x811c9dc5; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h >>> 0; }

export const ROSTER = FIRST.map((f, i) => ({
  id: f.toLowerCase(), name: `${f} ${LAST[i]}`, nickname: ['The Kilowatt', 'Slice Engine', 'Baseline Oracle', 'Net Ghost', 'The Wall', 'Topspin Theory'][i % 6],
  team: ['Neon Coast', 'Iron Steppe', 'Glass Delta', 'Copper Isles'][i % 4], style: STYLES[i % STYLES.length], hand: i % 5 === 3 ? 'L' : 'R', backhand: i % 3 ? 2 : 1,
  attributes: { serve: 60 + (h32('s' + i) % 35), forehand: 60 + (h32('f' + i) % 35), backhand: 60 + (h32('b' + i) % 35), movement: 60 + (h32('m' + i) % 35), stamina: 60 + (h32('t' + i) % 35), net: 55 + (h32('n' + i) % 40), mental: 60 + (h32('c' + i) % 35) },
  colours: { primary: COLS[i % COLS.length], secondary: '#e9edf2', accent: COLS[(i + 5) % COLS.length] },
  lore: 'A placeholder athlete of the AI Sports tour.', personality: 'calm', rating: 1650 - i * 12,
}));
const byId = Object.fromEntries(ROSTER.map(p => [p.id, p]));
const BRACKET = [1, 16, 8, 9, 5, 12, 4, 13, 3, 14, 6, 11, 7, 10, 2, 15];

export function ratingsAt() { return Object.fromEntries(ROSTER.map(p => [p.id, p.rating])); }
export function dayDraw(day) {
  const R = ratingsAt();
  const order = ROSTER.map(p => p.id).sort((a, b) => R[b] - R[a]);
  const top = order.slice(0, 12), rest = order.slice(12);
  const rot = rest.map((id, i) => ({ id, k: h32(day + ':' + id) })).sort((a, b) => a.k - b.k).slice(0, 4).map(x => x.id);
  const field = top.concat(rot).sort((a, b) => R[b] - R[a]);
  return { day, draw: BRACKET.map(s => field[s - 1]), seeds: Object.fromEntries(field.map((id, i) => [id, i + 1])), ratings: R };
}
export const pwin = (a, b, R = ratingsAt()) => 1 / (1 + Math.pow(10, ((R[b] ?? 1500) - (R[a] ?? 1500)) / 250));
export function simulateMatch({ p1, p2, seed }) {
  const md = mockMatch(seed, { players: [byId[p1], byId[p2]] });
  md.hash = (h32(JSON.stringify(md.points.map(p => [p.winner, p.end]))) >>> 0).toString(16).padStart(8, '0');
  md.engine = 'stub';
  // the mock's dead time is long: compress the gaps so the match fits the 18-minute window (rallies stay real speed)
  const T = md.timeline, end = T.length ? T[T.length - 1].t1 : 0;
  if (end > 1000) {
    const rally = T.reduce((a, x) => a + x.t1 - x.t0, 0), f = Math.max(0.05, (1000 - rally - 14) / (end - rally - 14));
    let t = 14, prev = 14;
    for (const x of T) { const gap = x.t0 - prev, d = x.t1 - x.t0; t += gap * f; prev = x.t1; x.t0 = +t.toFixed(2); t += d; x.t1 = +t.toFixed(2); }
    for (const th of md.thoughts) th.t = +(th.t * 1000 / end).toFixed(2);
  }
  return md;
}
export function matchOdds(p1, p2, R = ratingsAt()) {
  const p = pwin(p1, p2, R), s = Math.min(0.85, Math.max(0.15, 0.5 + (p - 0.5) * 0.8));
  const a20 = s * s, a21 = 2 * s * s * (1 - s), b21 = 2 * s * (1 - s) * (1 - s), b20 = (1 - s) * (1 - s);
  const tot = a20 + a21 + b21 + b20;
  return { win: { [p1]: p, [p2]: 1 - p }, sets: { '2-0': a20 / tot, '2-1': a21 / tot, '1-2': b21 / tot, '0-2': b20 / tot }, games: { line: 16.5, over: 0.5 }, firstSet: { [p1]: s, [p2]: 1 - s }, tiebreak: 0.38 };
}
