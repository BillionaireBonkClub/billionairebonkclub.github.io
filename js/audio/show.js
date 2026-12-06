// The SHOW script (CONTRACT-V7 §B3): everything the commentators say outside the fight itself (the SEASON FINALE build-up,
// the pre-fight desk + backstage show, the walkouts, the post-fight desk show and the next bout's backstage, the season
// wrap) written in advance from known data, in the same style as script.js. Deterministic (seeded from the fight seed),
// so the page and the server voice renderer (tools/voice/render.mjs) build exactly the same lines and the server can
// pre-render them.
//
// buildShowScript(d, o) -> Line[]   (same Line shape as script.js, on the same clock: pt = seconds since the round-1
//                                    bell, NEGATIVE before it; plus gfx/tag for the show graphics, lower for the walkout
//                                    lower thirds, grace = how late a line may still start)
//   d = getFight(cycle) data; o = showOpts(d) from js/audio/script-opts.js (the ONE place its inputs are made).
// The segment plan (previewSeg, finaleSeg, postPlan) and the highlight picks live here too, so the live page shows the
// graphics for exactly the segments this script talks over.
import { estimateDur, shapeSpeech, fightToProgramme, prosody, sideTech } from './script.js';
import { kokoroSpeed } from './neural.js';
import { cap, STYLE_LABEL, heightFor, campLabel, ATTR_LABEL, techName, SPECTACULAR, rng as mkRng, hashStr } from '../ui/util.js';
import { ACTIONS } from '../sim/actions.js';

const REFEREE = 'Sal Ortega';
const RW = ['zero', 'one', 'two', 'three', 'four', 'five'];
const isDec = (r) => ['DEC', 'SPLIT', 'DRAW'].includes(r?.method);
const clk = (t) => { t = Math.max(0, +t || 0); return Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0'); };

/* ============================== the segment plan ============================== */
/** the pre-fight show: desk → backstage red → backstage blue → desk storylines (then the walkouts), on a 90 s clock */
export const SEG = [['open', 0, 10, 'desk'], ['red', 10, 35, 'backstage', 0], ['blue', 35, 60, 'backstage', 1], ['story', 60, 90, 'desk']];
export function previewSeg(pt, len) {
  const k = len / 90;
  for (const [id, a, b, mode, corner] of SEG) if (pt < b * k || id === 'story') {
    // backstage scenes (and their graphics timing) are authored on a 30 s clock: stretch the 25 s segment onto it
    const sc = mode === 'backstage' ? 30 / (b - a) : 1;
    return { id, mode, corner, t: Math.max(0, (pt - a * k) / k) * sc, left: Math.max(0, b * k - pt), frac: Math.max(0, (pt - a * k) / ((b - a) * k)) };
  }
}
/** the SEASON FINALE show (200 s): desk open · red camp · blue camp · the table · the stakes */
export const FSEG = [['f_open', 0, 0.16, 'f_open'], ['f_red', 0.16, 0.38, 'red'], ['f_blue', 0.38, 0.6, 'blue'], ['f_table', 0.6, 0.8, 'f_table'], ['f_stakes', 0.8, 1, 'f_stakes']];
export function finaleSeg(pt, len) {
  const f = Math.max(0, Math.min(0.9999, pt / len));
  const [id, a, b, talk] = FSEG.find(x => f < x[2]) || FSEG[FSEG.length - 1];
  const segLen = (b - a) * len, lt = pt - a * len;
  const sc = /red|blue/.test(id) ? 30 / segLen : 1; // backstage scenes are authored on a 30 s clock
  return { id, talk, t: lt * sc, left: Math.max(0, segLen - lt), frac: lt / segLen };
}

/** the best moments of a fight (d = { fight, red, blue }), optionally excluding the finish (that gets its own replay) */
// Round 8 (COMMENTARY): each moment has several ways to be said; the picked moments rotate through them (seeded by
// the fight, so page and server agree), so a reel of three 'hurt' moments never says the same sentence shape twice.
export function moments(d, n, skipFinish) {
  const F = d.fight, fin = F.duration, P = [d.red, d.blue], nm = (i) => P[i].name;
  const tk = (e, i) => sideTech(e.tech, P[i]?.stance, hashStr(String(e.t)));
  const out = [];
  const lastStrike = [null, null];
  for (const e of F.events) {
    let sc = 0, kind = '', say = null, at = e.impactT ?? e.t, actor = e.actor ?? 0;
    if (e.type === 'strike') {
      lastStrike[actor] = e;
      const spec = SPECTACULAR.includes(e.tech);
      const A = nm(actor), D = nm(1 - actor), t = tk(e, actor);
      if (e.outcome === 'landed') { sc = (e.dmg || 0) + (e.big ? 25 : 0) + (spec ? 30 : 0); kind = 'land'; say = [`${A} lands the ${t}`, `${A} connects with a big ${t}`, `the ${t} from ${A}, right on target`, `${D} walks straight into the ${t}`]; }
      else if (spec) { sc = 16; kind = 'try'; say = [`${A} goes for the ${t}`, `${A} tries the ${t}, and the crowd loves it`, `the ${t} attempt from ${A}`]; }
    } else if (e.type === 'knockdown') { actor = e.by ?? 1 - e.actor; sc = 100; kind = 'kd'; const A = nm(actor), D = nm(1 - actor), t = tk(e, actor); say = [`${A} drops ${D} with the ${t}`, `the ${t} that put ${D} on the canvas`, `${D} goes down from the ${t}`]; }
    else if (e.type === 'rocked') {
      actor = e.by ?? 1 - e.actor; sc = 55; kind = 'hurt'; const ls = lastStrike[actor], A = nm(actor), D = nm(1 - actor);
      say = ls ? [`${A} hurts ${D} with the ${tk(ls, actor)}`, `the ${tk(ls, actor)} from ${A}, and the legs of ${D} go`, `${D} gets caught by the ${tk(ls, actor)}, and he is wobbled`, `${A} buckles ${D} with a ${tk(ls, actor)}`, `${D} is rocked, and ${A} senses it`]
        : [`${A} has ${D} hurt`, `${A} wobbles ${D}`, `${D} on shaky legs`, `${D} is rocked, and ${A} senses it`];
    }
    else if (e.type === 'takedown' && e.outcome === 'success') { sc = 20; kind = 'td'; const A = nm(actor), D = nm(1 - actor); say = [`${A} takes him down with the ${techName(e.tech)}`, `${A} puts ${D} on his back`, `the ${techName(e.tech)} from ${A}`]; }
    else if (e.type === 'sub_attempt') { sc = e.outcome === 'tap' ? 90 : 24; kind = 'sub'; const A = nm(actor), D = nm(1 - actor), t = techName(e.tech); say = e.outcome === 'tap' ? [`${A} locks up the ${t}`] : [`${A} hunts the ${t}`, `${D} caught in a ${t}`, `the ${t} attempt from ${A}`]; }
    else if (e.type === 'sweep') { sc = 18; kind = 'sweep'; say = [`${nm(actor)} sweeps`, `the sweep from ${nm(actor)}`]; }
    if (!sc || (skipFinish && at > fin - 5)) continue;
    out.push({ sc, at, say, kind, actor, t: at });
  }
  out.sort((a, b) => b.sc - a.sc);
  const pick = [];
  for (const m of out) { if (pick.length >= n) break; if (pick.every(x => Math.abs(x.at - m.at) > 4)) pick.push(m); }
  pick.sort((a, b) => a.at - b.at);
  const seen = {};
  return pick.map(m => { const k = seen[m.kind] = (seen[m.kind] ?? hashStr(String(F.seed ?? '') + m.kind)) + 1; const { say, ...rest } = m; return { ...rest, text: say[k % say.length] }; });
}
/** the highlight reel: up to n moments (no finish) as slow-motion clips */
export function reel(d, n = 3) {
  return moments(d, n, true).map(m => { const from = Math.max(0, m.at - 1.8), to = Math.min(d.fight.duration, m.at + 1.6); return { ...m, from, to, wall: (to - from) / 0.5 }; });
}
/** the fight of the night so far: the best finish among today's earlier bouts (deterministic from the career) */
export const FOTD_WALL = 17;   // 6 s at real speed into the finish, then the finish at half speed
export function fotdPick(d) {
  const hist = d.car?.history, season = d.mu?.season;
  if (!Array.isArray(hist)) return null;
  let best = null, bs = 0;
  for (const h of hist) {
    if (h.cycle >= d.cycle || (season != null && h.season !== season)) continue;
    if (!['KO', 'TKO', 'SUB'].includes(h.method)) continue;
    const det = String(h.detail || '').toLowerCase();
    const sc = (h.method === 'KO' ? 50 : h.method === 'SUB' ? 40 : 35) + (/(tornado|spinning|somersault|cage|crane|flying|head kick|axe)/.test(det) ? 30 : 0) + Math.max(0, 6 - (h.round || 1)) * 4 + (h.main || h.title ? 10 : 0);
    if (sc > bs) { bs = sc; best = h; }
  }
  return best ? { cycle: best.cycle, red: best.red, blue: best.blue, winner: best.winner, method: best.method, round: best.round, time: best.time, detail: best.detail } : null;
}
/** The post-finish show plan (seconds after the finish), deterministic from the fight + the time left.
 *  The time left varies: an early finish in round 1 of a 5-round title fight leaves ~6 minutes. The next bout's cage
 *  warm-up ('nb_cage') is capped at 12 s; the rest of a long gap is real show content: highlights, the desk breakdown,
 *  the finish again at real speed, the fight of the night so far, the division table, both next fighters backstage,
 *  the next bout's tale of the tape at the desk.  hls = reel(d, 6), fotd = fotdPick(d). */
export function postPlan(d, remaining, early, hls, fotd) {
  const P = []; let at = 0;
  const add = (id, dur, o = {}) => { P.push({ id, from: at, to: at + dur, ...o }); at += dur; };
  if (!early) { add('result', Math.max(remaining, 1)); return P; }
  add('live', 6); add('finish', 10); add('result', 10);
  let budget = remaining - at;
  const recapMax = Math.min(60, d.fight.duration);
  // candidates: [id, min, max, show order, extra]; listed in priority order (the first ones survive a short gap)
  const C = []; hls = (hls || []).slice(0, 6);
  const hl = (k) => hls[k] && C.push(['hl', hls[k].wall, hls[k].wall, 10 + k, { hl: hls[k] }]);
  hl(0); C.push(['breakdown', 14, 40, 20]); C.push(['nb_red', 30, 30, 70]); C.push(['nb_blue', 30, 30, 71]); C.push(['nb_cage', 6, 12, 90]);
  C.push(['celebrate', 6, 16, 30]); hl(1); hl(2); C.push(['nb_story', 18, 36, 80]);
  if (recapMax >= 12) C.push(['recap', 12, recapMax, 40]);
  C.push(['table', 14, 30, 60]);
  if (fotd) C.push(['fotd', FOTD_WALL, FOTD_WALL, 50, { fotd }]);
  hl(3); hl(4); hl(5);
  const pick = [];
  for (const c of C) {
    if (c[1] > budget) continue;
    if ((c[0] === 'nb_blue' || c[0] === 'nb_cage' || c[0] === 'nb_story') && !pick.some(x => x.id === 'nb_red')) continue;
    pick.push({ id: c[0], dur: c[1], max: c[2], ord: c[3], o: c[4] || {} }); budget -= c[1];
  }
  // stretch the flexible pieces (priority order), then anything still left goes to the winner's celebration
  for (const x of pick) { const g = Math.min(x.max - x.dur, budget); x.dur += g; budget -= g; }
  if (budget > 0) {
    const cel = pick.find(x => x.id === 'celebrate') || pick.find(x => x.id === 'breakdown') || pick[0];
    if (cel) cel.dur += budget; else add('celebrate', budget);
  }
  pick.sort((x, y) => x.ord - y.ord);
  for (const x of pick) add(x.id, x.dur, x.o);
  return P;
}
/** strike/takedown/knockdown totals at fight time ft (the post-fight breakdown numbers; same counting as the stats panel) */
export function fightStats(fight, ft = fight.duration) {
  const s = [0, 1].map(() => ({ sigAtt: 0, sigLanded: 0, head: 0, body: 0, legs: 0, td: 0, tdAtt: 0, kd: 0, subAtt: 0 }));
  for (const e of fight.events) {
    if (e.t > ft) break;
    const a = e.actor ?? 0;
    if (e.type === 'strike') {
      const sig = ACTIONS[e.tech]?.sig !== false;
      if (sig) s[a].sigAtt++;
      if (e.outcome === 'landed' && (e.impactT ?? e.t) <= ft + 0.001) { if (sig) s[a].sigLanded++; s[a][e.target === 'legs' ? 'legs' : e.target === 'body' ? 'body' : 'head']++; }
    } else if (e.type === 'takedown') { s[a].tdAtt++; if (e.outcome === 'success') s[a].td++; }
    else if (e.type === 'knockdown') s[e.by ?? 1 - a].kd++;
    else if (e.type === 'sub_attempt') s[a].subAtt++;
  }
  return s;
}
/** the desk's read on a result (shared by the breakdown graphic and the breakdown talk) */
export function breakdownOf(d, finale) {
  const R = d.fight.result, w = R.winner;
  const guess = (() => {
    const det = String(R.detail || '').toLowerCase();
    if (R.method === 'SUB') return 'submission defence';
    if (/kick/.test(det)) return 'head-kick defence';
    if (/ground|pound|elbow/.test(det)) return 'takedown defence';
    if (['KO', 'TKO'].includes(R.method)) return 'head movement';
    return 'cardio and volume';
  })();
  const nextFor = w == null ? null : [];
  if (nextFor) { nextFor[w] = finale ? (((w ? d.blue : d.red).champion) ? 'Keeps the belt' : 'NEW CHAMPION') : 'Moves up the rankings'; nextFor[1 - w] = 'Camp focus: ' + guess; }
  return { result: R, rounds: d.rounds, moments: moments(d, 5, false), nextFor, campGuess: guess, cycle: d.cycle };
}

/* ============================== the talk ============================== */
// Ported from commentary.js (v2 show) with Math.random → the seeded rng, so every viewer and the server hear the same show.
function attrEdge(ctx, a) {
  const A = ctx[a ? 'blue' : 'red'].attrs || {}, D = ctx[a ? 'red' : 'blue'].attrs || {};
  let best = null; for (const k of Object.keys(A)) { const d = A[k] - (D[k] ?? 0); if (!best || d > best.d) best = { k, d, a: A[k], b: D[k] }; }
  if (!best) return 'the experience';
  const label = { power: 'power', speed: 'hand speed', stamina: 'cardio', chin: 'durability', reach: 'reach', striking: 'striking', kicking: 'kicking', clinch: 'the clinch', wrestling: 'wrestling', grappling: 'grappling', subDefence: 'submission defence', footwork: 'footwork', fightIQ: 'fight IQ', composure: 'composure', aggression: 'aggression', heart: 'heart' }[best.k] || (ATTR_LABEL[best.k] || best.k).toLowerCase();
  return `${label}, ${best.a} to ${best.b} on our ratings`;
}
function lfPhrase(ctx, s) {
  const opp = cap(ctx.nameOf?.(s.oppId) || 'his opponent'), r = RW[s.round] || s.round;
  const dec = ['DEC', 'SPLIT', 'DRAW'].includes(s.method), det = String(s.detail || '').toLowerCase();
  if (s.res === 'L' && !dec) return s.method === 'SUB' ? `got caught in ${opp}'s ${det || 'submission'} in round ${r}` : `got caught by ${opp}'s ${det && det !== 'punches' ? det : 'shots'} in round ${r}`;
  if (s.res === 'L') return `dropped a ${det || 'decision'} to ${opp}`;
  if (s.res === 'D') return `fought ${opp} to a draw`;
  if (dec) return `beat ${opp} on the cards, ${det || 'a decision'}`;
  return `beat ${opp} by ${s.method === 'SUB' ? 'submission' : s.method === 'TKO' ? 'TKO' : 'knockout'}${det ? ', ' + (s.method === 'SUB' ? 'a ' : '') + det + ',' : ''} ${s.time != null ? 'at ' + clk(s.time) + ' of' : 'in'} round ${r}`;
}
function deltaTalk(b) {
  const d = Object.entries(b?.attrDelta || {}).filter(([, v]) => Math.abs(v) >= 1).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1])).slice(0, 2);
  if (!d.length) return '';
  return d.map(([k, v]) => `${(ATTR_LABEL[k] || k).toLowerCase()} ${v > 0 ? 'up' : 'down'} ${Math.abs(Math.round(v))}`).join(' and ');
}
function bestAttr(f) { const e = Object.entries(f.attrs || {}).sort((a, b) => b[1] - a[1])[0]; return e ? [ATTR_LABEL[e[0]] || e[0], e[1]] : ['heart', 80]; }
function recTxt(f) { const r = f.record || {}; return `${r.w ?? 0} and ${r.l ?? 0}${r.d ? ', with ' + r.d + ' draw' + (r.d > 1 ? 's' : '') : ''}`; }
function formTxt(b) { const fm = Array.isArray(b?.form) ? b.form : String(b?.form || '').split(''); const w = fm.filter(x => x === 'W').length; return fm.length ? `${w} wins in the last ${fm.length}` : ''; }
function firstNote(b, oppId) { const d = b?.dossiers?.[oppId]; return d?.notes?.length ? d.notes[0] : null; }
/** the standings line for this bout: "VORTEX is 9-2 today, second in the division; win this and he's in the finale" */
function divLine(ctx, nm, both = false) {
  const D = ctx?.div; if (!D?.rows?.[0] || !D?.rows?.[1]) return '';
  const ORD = ['', 'top of the division', 'second in the division', 'third in the division', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'];
  const one = (i) => { const x = D.rows[i]; return `${nm(i)} is ${x.w} and ${x.l}${x.d ? ' with ' + x.d + ' drawn' : ''} today, ${ORD[x.rank] || 'number ' + x.rank}${x.rank > 3 && x.rank <= 8 ? ' in the table' : ''}${D.stakes?.[i] ? '; ' + D.stakes[i] : ''}.`; };
  const k = D.rows[0].rank <= D.rows[1].rank ? 0 : 1;
  return both ? one(k) + ' ' + one(1 - k) : one(k);
}

/** one show segment's lines: [[speaker, text, gfx]]. ctx = { red, blue, title, main, div, nameOf }, info = the segment's data */
export function segmentLines(seg, ctx, info, rand) {
  const pickOne = (arr) => arr[Math.floor(rand() * arr.length)];
  const nm = (i) => cap(ctx?.[i ? 'blue' : 'red']?.name || (i ? 'Blue' : 'Red'));
  const L = [], R = (text, gfx) => L.push(['rex', text, gfx]), N = (text, gfx) => L.push(['nina', text, gfx]);
  const r = nm(0), bl = nm(1);
  if (seg === 'open') {
    R(pickOne([`Welcome in to AI Sports! I'm Rex Calloway, alongside Dr. Nina Volt, and tonight it's ${r} against ${bl}.`, `Good evening and welcome to AI Fight Night. Rex Calloway here with Dr. Nina Volt. ${r} and ${bl}, coming up!`, `We are live from the cage! Rex Calloway, Dr. Nina Volt, and a cracker for you: ${r} versus ${bl}.`]), { kind: 'open' });
    const hh = info.h2h, st = (info.storylines || []).find(x => x.kind === 'streak');
    const sl = divLine(ctx, nm);
    if (ctx.title) N(`And it is for the belt, Rex. The Season Finale: five rounds for the AI Sports championship of the world.`, { kind: 'open' });
    else if (ctx.main) N(`It's the main event, Rex. Five rounds, and the division table is watching.${sl ? ' ' + sl : ''}`, { kind: 'form' });
    else if (sl && rand() < 0.5) N(sl, { kind: 'form' });
    else if (hh?.meetings) N(`And it's a rematch, Rex. They've met ${hh.meetings === 1 ? 'once' : hh.meetings + ' times'} before, and both brains remember every second of it.`, { kind: 'h2h' });
    else if (st) N(`${st.text} Styles make fights, Rex.`, { kind: 'open' });
    else N(`${STYLE_LABEL[ctx.red.style] || 'Striker'} against ${(STYLE_LABEL[ctx.blue.style] || 'striker').toLowerCase()}. Styles make fights, Rex.`, { kind: 'open' });
    return L;
  }
  if (seg === 'red' || seg === 'blue') {
    const c = seg === 'blue' ? 1 : 0, X = nm(c), f = c ? ctx.blue : ctx.red, b = info.brains?.[c], lf = info.last?.[c], camp = b?.camp, corner = c ? 'blue' : 'red';
    const oppId = (c ? ctx.red : ctx.blue).id;
    R(pickOne([`Let's go backstage to the ${corner} corner prep bay. The crew are bolting ${X}'s armour on right now.`, `Backstage now, ${corner} corner. ${X} is up on the gantry and the tech crew are torquing every bolt.`, `Here's a look behind the curtain. ${X} on the rig in the ${corner} corner, armour going on.`]), { kind: 'syscheck', corner: c });
    if (b) N(pickOne([`Systems check is green. ${X}'s brain has logged ${b.fights} fights now, ${Math.round(b.xp || 0).toLocaleString('en-US')} experience points.`, `The diagnostics wall tells the story: ${b.fights} fights of data in that brain${formTxt(b) ? ', ' + formTxt(b) : ''}.`]), { kind: 'syscheck', corner: c });
    else { const [k, v] = bestAttr(f); N(`Systems check looks clean. ${X}'s standout rating is ${k.toLowerCase()} at ${v}.`, { kind: 'syscheck', corner: c }); }
    if (lf) R(`Last time out, ${X} ${lfPhrase(ctx, lf)}.`, { kind: 'last', corner: c });
    else R(`${X} comes in at ${recTxt(f)}.`, { kind: 'last', corner: c });
    if (camp) {
      const dt = deltaTalk(b);
      if (lf?.res === 'L') N(`So the camp was all about ${campLabel(camp.focus).toLowerCase()}, Rex. ${camp.text || ''}`, { kind: 'learned', corner: c });
      else N(`Off the back of that, the camp went to ${campLabel(camp.focus).toLowerCase()}.${dt ? ` The model has his ${dt} since he joined the league.` : ''}`, { kind: 'learned', corner: c });
    } else if (f.personality?.catchphrases?.length) N(`${X} has a saying: "${pickOne(f.personality.catchphrases)}"`, { kind: 'syscheck', corner: c });
    const note = firstNote(b, oppId);
    if (note) N(`And his agent already has a file on ${cap(ctx.nameOf?.(oppId))}: "${note}"`, { kind: 'dossier', corner: c });
    else R(pickOne([`Off the rig and onto the pads now. Listen to the snap on those shots.`, `The coach robot is holding pads and ${X} is letting them go.`, `Now the pad work. Everything looks sharp for ${X}.`]), { kind: 'syscheck', corner: c });
    return L;
  }
  if (seg === 'story') {
    const last = info.last || [], br = info.brains || [];
    const order = last[1]?.res === 'L' && last[0]?.res !== 'L' ? [1, 0] : [0, 1];
    R(pickOne(['Back to the desk, and let\'s get into the storylines.', 'Back with you cageside. Nina, plenty to talk about here.', 'Right, the storylines. And there are a few.']), { kind: 'last', corner: order[0] });
    order.forEach((c, k) => {
      const X = nm(c), lf = last[c], b = br[c], camp = b?.camp, dt = deltaTalk(b);
      if (lf) R(k === 0 ? `Last time out ${X} ${lfPhrase(ctx, lf)}. Nina, what's changed?` : `And ${X}? ${X} ${lfPhrase(ctx, lf)}. What's the read?`, { kind: 'last', corner: c });
      else R(k === 0 ? `Start with ${X}. ${recTxt(c ? ctx.blue : ctx.red)}. Nina, what are you looking for?` : `And ${X}?`, { kind: 'form', corner: c });
      if (camp) N(`${k === 0 ? 'His' : 'For ' + X + ', the'} camp was all about ${campLabel(camp.focus).toLowerCase()}, Rex${dt ? `, and his brain data shows ${dt} since he joined the league.` : `. ${camp.text || ''}`}`, { kind: 'learned', corner: c });
      else { const sl = (info.storylines || []).find(x => x.kind === 'learned' && x.who === (c ? 'blue' : 'red')); if (sl) N(sl.text, { kind: 'learned', corner: c }); else N(`The key number for ${X}: ${attrEdge(ctx, c)}.`, { kind: 'form', corner: c }); }
    });
    const hh = info.h2h;
    if (hh?.meetings) {
      R(`And these two have history. ${hh.meetings === 1 ? 'One previous meeting' : hh.meetings + ' previous meetings'}: ${r} ${hh.a}, ${bl} ${hh.b}${hh.draws ? ', ' + hh.draws + ' drawn' : ''}.`, { kind: 'h2h' });
      const c = rand() < 0.5 ? 0 : 1, note = firstNote(br[c], (c ? ctx.red : ctx.blue).id) || firstNote(br[1 - c], (c ? ctx.blue : ctx.red).id);
      if (note) N(`And they remember it. One of the agents has this in its notes: "${note}"`, { kind: 'dossier', corner: firstNote(br[c], (c ? ctx.red : ctx.blue).id) ? c : 1 - c });
    } else {
      R(`These two have never shared a cage, so tonight it's all scouting data.`, { kind: 'h2h' });
      N(`${STYLE_LABEL[ctx.red.style] || 'Striker'} against ${(STYLE_LABEL[ctx.blue.style] || 'striker').toLowerCase()}, Rex. Both agents have been studying the tape.`, { kind: 'h2h' });
    }
    const stand = (info.storylines || []).find(x => x.kind === 'standings');
    const extra = (info.storylines || []).filter(x => x.kind === 'streak' || x.kind === 'title' || x.kind === 'rank');
    if (stand) N(stand.text, { kind: 'form' }); else { const dl = divLine(ctx, nm, true); if (dl) N(dl, { kind: 'form' }); }
    if (extra[0]) R(extra[0].text, { kind: 'form' });
    return L;
  }
  if (seg === 'f_open') {
    const D = ctx.div?.rows || [], ch = ctx.red.champion ? 0 : ctx.blue.champion ? 1 : (D[1]?.champion ? 1 : 0);
    R(pickOne([`Welcome to the Season Finale! Rex Calloway with Dr. Nina Volt, and after a full day of fights, it all comes down to this: ${nm(ch)} against ${nm(1 - ch)}, for the belt.`, `This is it. The last fight of the day, the only one with the belt on the line. ${nm(ch)} defends against ${nm(1 - ch)}.`]), { kind: 'finale' });
    N(`Five rounds, Rex. ${nm(ch)} has held the belt all day while the division fought for this shot, and ${nm(1 - ch)} earned it${D[1 - ch] ? `, going ${D[1 - ch].w} and ${D[1 - ch].l} today` : ''}.`, { kind: 'finale' });
    return L;
  }
  if (seg === 'f_table') {
    const T = (ctx.div?.table || []).slice(0, 4);
    R(`Let's look at how the day went. The division table, going into the finale.`, { kind: 'table' });
    if (T[0]) N(`${cap(ctx.nameOf?.(T[0].id) || T[0].id)} finished top with ${T[0].pts} points, ${T[0].w} and ${T[0].l}${T[0].champion ? ', and he is the champion as well' : ''}.`, { kind: 'table' });
    if (T[1]) N(`${cap(ctx.nameOf?.(T[1].id) || T[1].id)} was second on ${T[1].pts}${T[2] ? `, ${cap(ctx.nameOf?.(T[2].id) || T[2].id)} third on ${T[2].pts}` : ''}.`, { kind: 'table' });
    R(`Only the top two made it to the title fight. Everybody else starts again at midnight.`, { kind: 'table' });
    return L;
  }
  if (seg === 'f_stakes') {
    const st = ctx.div?.stakes || [];
    R(`So what's on the line? ${nm(0)}: ${st[0] || 'everything'}.`, { kind: 'stakes' });
    N(`And ${nm(1)}: ${st[1] || 'everything'}. Five rounds, ninety seconds each, three judges if it goes the distance.`, { kind: 'stakes' });
    return L;
  }
  if (seg === 'wrap') {
    const W = info.champion, w = info.wrap; if (!W || !w) return L;
    const n = cap(W.name);
    R(w.changed ? `And that's the season! We have a NEW CHAMPION: ${n} takes the belt!` : `And that's the season! ${n} is still the champion of the world!`, { kind: 'wrap' });
    const T = (w.table || []).slice(0, 3);
    if (T.length) N(`The final table: ${T.map(r => `${cap(ctx.nameOf?.(r.id) || r.id)} on ${r.pts ?? 0}`).join(', ')}.`, { kind: 'wrap' });
    R(`At midnight the table resets, and every brain takes what it learned into season ${(w.season ?? 0) + 1}. Good night from the AI Sports desk!`, { kind: 'wrap' });
    return L;
  }
  if (seg === 'table') {
    const T = (info.table || []).slice(0, 3), nmId = (id) => cap(ctx.nameOf?.(id) || id);
    if (!T.length) return L;
    R(`Let's check the division table after that result.`, { kind: 'table' });
    N(`${nmId(T[0].id)} is top on ${T[0].pts} points${T[1] ? `, ${nmId(T[1].id)} second on ${T[1].pts}` : ''}${T[2] ? `, ${nmId(T[2].id)} third` : ''}.`, { kind: 'table' });
    const wr = info.winnerId != null ? (info.table || []).find(r => r.id === info.winnerId) : null;
    if (wr) R(`And ${nmId(wr.id)} sits number ${wr.rank} now${wr.rank <= 2 ? ', right in the finale spot' : wr.rank <= 4 ? ', right in the title picture' : ''}.`, { kind: 'table' });
    return L;
  }
  if (seg === 'fotd') {
    const f = info.fotd; if (!f || !info.winner) return L;
    const how = f.method === 'SUB' ? 'the submission' : f.method === 'KO' ? 'the knockout' : 'the stoppage';
    R(pickOne([`Before we move on, the fight of the night so far. ${cap(info.winner)} against ${cap(info.loser)}.`, `Earlier tonight: the finish of the night so far, ${cap(info.winner)} over ${cap(info.loser)}.`]), null);
    N(`Watch ${how}${f.detail ? ', ' + String(f.detail).toLowerCase() : ''}, round ${RW[f.round] || f.round}. That's the one to beat.`, null);
    return L;
  }
  if (seg === 'hl') {
    const hl = info.hl; if (!hl) return L;
    if (info.first) R(pickOne(["Let's look back at the big moments.", 'Here are your highlights.', "Let's run it back."]), null);
    const tx = hl.text.replace(/\b([A-Z]{2,})\b/g, (m) => cap(m));
    const up = (x) => x.charAt(0).toUpperCase() + x.slice(1);
    const HLW = [`Watch this: ${tx}.`, `Slow it down. ${up(tx)}.`, `Here it is again: ${tx}.`, `${up(tx)}. Look at the timing on that.`, `Look at this. ${up(tx)}.`, `Run it back: ${tx}.`, `${up(tx)}. That changed the fight.`, `One more look. ${up(tx)}.`];
    (rand() < 0.6 ? R : N)(HLW[(hashStr(String(ctx.seed ?? '') + ':hl') + (info.idx ?? 0)) % HLW.length], null);
    return L;
  }
  if (seg === 'breakdown') {
    const Rz = info.result; if (!Rz) return L;
    const w = Rz.winner, st = info.stats;
    if (w == null) { R(`Let's break it down. A draw, and neither brain will be happy with that.`, { kind: 'verdict' }); return L; }
    const W = nm(w), Lo = nm(1 - w), dec = ['DEC', 'SPLIT', 'DRAW'].includes(Rz.method), det = String(Rz.detail || '').toLowerCase();
    R(`Let's break it down. ${W} gets it done by ${dec ? det || 'decision' : (Rz.method === 'SUB' ? 'submission' : Rz.method === 'TKO' ? 'TKO' : 'knockout') + (det ? ', ' + (Rz.method === 'SUB' ? 'a ' : '') + det + ',' : '')}${dec ? '' : ` at ${clk(Rz.time)} of round ${RW[Rz.round] || Rz.round}`}.`, { kind: 'verdict' });
    if (st) N(`The numbers back it up: ${W} landed ${st[w].sigLanded} significant strikes to ${st[1 - w].sigLanded}${st[w].td ? `, with ${st[w].td} takedown${st[w].td > 1 ? 's' : ''}` : ''}${st[w].kd ? ` and ${st[w].kd} knockdown${st[w].kd > 1 ? 's' : ''}` : ''}.`, { kind: 'stats' });
    const mom = (info.moments || []).filter(m => m.sc >= 40)[0] || (info.moments || [])[0];
    if (mom) R(`The turning point for me: ${mom.text.replace(/\b([A-Z]{2,})\b/g, (m) => cap(m))}.`, { kind: 'moments' });
    N(`For ${Lo}, it's back to camp. I'd expect that brain to put ${info.campGuess || 'defence'} at the top of the list before the next one.`, { kind: 'verdict' });
    if (ctx.title) R((info.nextFor?.[w] === 'NEW CHAMPION') ? `And we have a NEW CHAMPION! ${W} takes the belt!` : `And ${W} keeps the belt. Who's next?`, { kind: 'verdict' });
    else R(pickOne([`${W} moves up the rankings with that one. Both brains will remember tonight.`, `A big win for ${W}. And remember, these agents learn. The rematch would look different.`]), { kind: 'verdict' });
    return L;
  }
  return L;
}

/** the walkout (Vince's introductions + Rex and Nina), authored on a 60 s clock (blue 0-24, red 24-48, instructions +
 *  face-off 48-60): [{ T, win, speaker, text, say?, lower? }] (T, win on the 60 s clock) */
export function walkoutLines(ctx, rand) {
  const pickOne = (arr) => arr[Math.floor(rand() * arr.length)];
  const title = !!ctx.title, main = !!ctx.main && !title, rounds = ctx.rounds || (title ? 5 : 3);
  const RWD = RW[rounds] || String(rounds);
  const R = ctx.red, Bl = ctx.blue, out = [];
  const at = (T, win, speaker, text, o = {}) => out.push({ T, win, speaker, text, ...o });
  const VV = (T, win, text, say, lower, after) => at(T, win, 'vince', text, { say, lower, after });
  const rec = (f) => { const r = f.record; return `${r.w} wins, ${r.l} ${r.l === 1 ? 'loss' : 'losses'}${r.d ? ', ' + r.d + (r.d === 1 ? ' draw' : ' draws') : ''}`; };
  const ltOf = (f, corner) => { const h = heightFor(f), r = f.record; return { corner, name: f.name, nickname: f.nickname, first: f.first, record: `${r.w}-${r.l}${r.d ? '-' + r.d : ''}`, origin: f.origin, style: STYLE_LABEL[f.style], height: h.label, champion: f.champion, rank: f.rank }; };
  const stretch = (x) => x.replace(/([AEIOU])/i, '$1$1$1');
  const announce = (f, corner, T) => {
    const lt = ltOf(f, corner);
    VV(T, 7, `Fighting out of the ${corner} corner... from ${f.origin}... ${rec(f)} today...${f.champion ? (title ? ' the reigning, defending champion of the world...' : ' the reigning champion of the world...') : ''}`, undefined, lt);
    VV(T + 0.3, 11, `${(f.first || '').toUpperCase()} “${(f.nickname || '').toUpperCase()}” ${stretch(f.name.toUpperCase())}!`, `${f.first || ''}, ${f.nickname || ''}, ${cap(f.name)}!`, lt, true);
  };
  const walkLine = (f) => f.personality?.walkoutLine || f.personality?.catchphrases?.[0] || '';
  VV(0.2, 6, title ? `Ladies and gentlemen... this is the SEASON FINALE, ${RWD} rounds, for the AI Sports championship of the world!` : main ? `Ladies and gentlemen... this is the main event of the card, scheduled for ${RWD} rounds!` : `Ladies and gentlemen... this contest is scheduled for ${RWD} rounds!`, title ? `Ladies and gentlemen. This is the Season Finale. ${cap(RWD)} rounds, for the A.I. Sports championship of the world!` : main ? `Ladies and gentlemen. This is the main event of the card, scheduled for ${RWD} rounds!` : `Ladies and gentlemen. This contest is scheduled for ${RWD} rounds!`, null);
  // blue walks first
  at(4.6, 4, 'rex', pickOne([`Here comes ${cap(Bl.name)}! The blue corner walks first.`, `Pyro at the tunnel, and out comes ${cap(Bl.name)}!`, `There's ${cap(Bl.name)}, team in tow, flag flying. Listen to this crowd.`]));
  if (walkLine(Bl)) at(7.2, 3, 'nina', `He's been saying it all week: "${walkLine(Bl)}"`);
  at(10.6, 4, 'rex', pickOne([`Down at the steps, referee ${REFEREE} checks the gloves.`, `Bottom of the steps. ${REFEREE} with the pre-fight check: gloves first.`]));
  at(13.4, 3, 'nina', pickOne(['Pat-down, then the scanner. Nothing hidden in there.', "Scanner sweep... clean. He's cleared to fight."]));
  at(16.6, 3, 'rex', `Up the steps, through the gate, ${cap(Bl.name)} is in the cage!`);
  announce(Bl, 'blue', 19.4);
  // then red (the champion walks second)
  at(28.4, 4, 'rex', R.champion ? pickOne([`And here... comes... the champion! ${cap(R.name)}!`, `Bigger fireworks for this one. The champion, ${cap(R.name)}!`]) : pickOne([`And now ${cap(R.name)}, out of the red corner!`, `Here's ${cap(R.name)}, the red corner, and the place is on its feet.`]), { lower: null });
  if (title) at(31, 3, 'nina', "That's the belt going in ahead of him. Somebody leaves with it tonight.");
  else if (walkLine(R)) at(31.2, 3, 'nina', `${cap(R.name)}'s walkout line: "${walkLine(R)}"`);
  at(35.2, 4, 'rex', pickOne([`${REFEREE} again. Gloves, pat-down, the scanner.`, `Same routine for ${cap(R.name)}: gloves, pat-down, scanner.`]));
  at(39.6, 3, 'nina', pickOne(['Clean. Into the cage he goes.', 'All clear. Look at him take those steps.']));
  announce(R, 'red', 42.6);
  at(51.4, 1.5, 'rex', pickOne([`${REFEREE} brings them to the centre. Final instructions.`, 'Nose to nose. Neither one blinks.']), { lower: null });
  VV(56.2, 3.2, 'Robots of the world... it is SHOWTIIIME!', 'Robots of the world. It is SHOWTIME!', null);
  return out;
}

/* ============================== the builder ============================== */
// delivery per speaker on the show (calmer than the fight; Vince announces)
const DELIVERY = { rex: [0.4, 'desk'], nina: [0.3, 'desk'], vince: [0.7, 'announce'] };
const WALK_DELIVERY = { rex: [0.6, 'walk'], nina: [0.35, 'walk'], vince: [0.7, 'announce'] };
/** estimated spoken seconds of a show line: script.js estimateDur, except where the server voice is clamped faster than the
 *  script's pace (Vince: kokoroSpeed hits its 0.8 floor, so he speaks 2.95 × 0.8 words/s instead of 2.15 × rate) */
function showDur(say, speaker, I, kind) {
  const line = { speaker, intensity: I, kind }, scriptWps = { rex: 2.75, nina: 2.6, vince: 2.15 }[speaker] * prosody(speaker, I, kind).rate;
  return estimateDur(say, speaker, I, kind) * Math.min(1, scriptWps / (2.95 * kokoroSpeed(line)));
}
const LEAD = 0.2, GAP = 0.3, LATE = 1.2; // a segment's first line starts LEAD s in; lines may start up to LATE s after the segment ends

/**
 * @param d  getFight(cycle) data { cycle, fight, red, blue, mu, ... }
 * @param o  showOpts(d) (js/audio/script-opts.js): { lens: { show, preview, walkout, wrap }, cycleLen, fightStart (s from the
 *           cycle start to the bell), breakLen, roundSecs, rounds, title, main, finale, div, info (showInfo(d)),
 *           next: { red, blue, title, main, div, info } | null, table, wrap, fotd: { fotd, winner, loser } | null, nameOf }
 */
export function buildShowScript(d, o) {
  const fight = d.fight, R = fight.result || {}, dur = fight.duration;
  const rand = mkRng(hashStr(String(fight.seed ?? 'ais') + ':show'));
  const seed = fight.seed ?? 'f';
  const ctx = { red: d.red, blue: d.blue, title: !!o.title, main: !!o.main, div: o.div, nameOf: o.nameOf, rounds: o.rounds, seed: fight.seed };
  const out = [];
  let lastEnd = -Infinity, used = new Set();
  const toPt = (cycT) => cycT - o.fightStart; // the script clock: seconds since the bell
  let carryLower; // a dropped walkout line's lower-third change passes to the next line that is placed
  const pushLine = (key, k, speaker, text, opt) => {
    const [I, kind] = (opt.walk ? WALK_DELIVERY : DELIVERY)[speaker] || DELIVERY.rex;
    const say = opt.say || shapeSpeech(text, I, kind, speaker);
    const d0 = showDur(say, speaker, I, kind);
    const s = Math.max(opt.at, lastEnd + GAP);
    if (s > opt.deadline || s + d0 > (opt.hard ?? Infinity)) { if (opt.lower !== undefined) carryLower = opt.lower; return false; }
    lastEnd = s + d0;
    const L = { id: `${seed}:show:${key}:${k}`, speaker, text, say, t: +s.toFixed(2), pt: +s.toFixed(2), dur: +d0.toFixed(2), priority: speaker === 'vince' ? 2 : 1, intensity: I, kind, phase: opt.phase, round: 0, tag: 'show', seg: opt.seg, grace: +Math.max(1, Math.min(8, opt.deadline - s)).toFixed(2) };
    if (opt.gfx !== undefined) L.gfx = opt.gfx;
    const lower = opt.lower !== undefined ? opt.lower : carryLower;
    if (lower !== undefined) L.lower = lower;
    carryLower = undefined;
    out.push(L);
    return true;
  };
  /** a talk segment: its lines back to back from its start, none starting after its end (+LATE) */
  const segment = (key, talk, c, info, cyc0, cyc1, phase, segId = talk, hard = Infinity) => {
    let lines = [];
    try { lines = segmentLines(talk, c, info, rand); } catch (e) { lines = []; }
    const s0 = toPt(cyc0), s1 = toPt(cyc1);
    let k = 0;
    for (const [sp, text, gfx] of lines) {
      if (used.has('txt:' + text)) continue; used.add('txt:' + text); // never the same line twice in one show
      if (!pushLine(key, k++, sp, text, { at: s0 + LEAD, deadline: s1 + LATE, hard, gfx: gfx ?? null, phase, seg: segId })) break;
    }
  };
  const L = o.lens, info = o.info || {};
  let cyc = 0;
  // 1) the SEASON FINALE build-up
  if (o.finale && L.show > 0) {
    for (const [id, a, b, talk] of FSEG) segment(id, talk, ctx, info, a * L.show, b * L.show, 'finale_show', id, toPt(L.show));
    cyc = L.show;
  }
  // 2) the pre-fight show (the commentators start afresh at the preview)
  used = new Set();
  const k90 = L.preview / 90;
  for (const [id, a, b] of SEG) segment(id, id, ctx, info, cyc + a * k90, cyc + b * k90, 'preview', id, toPt(cyc + L.preview)); // the walkout owns the mic
  cyc += L.preview;
  // 3) the walkouts (60 s clock scaled to the phase), each line booked at its moment, dropped if it can't start in its window
  if (L.walkout >= 20) {
    const sc = L.walkout / 60, w0 = cyc;
    let placed = false;
    walkoutLines(ctx, rand).forEach((x, k) => {
      // a fighter's name follows his introduction whenever that introduction was placed (they are one announcement)
      const deadline = x.after && placed ? Math.max(toPt(w0 + (x.T + x.win) * sc), lastEnd + GAP + 0.5) : toPt(w0 + (x.T + x.win) * sc);
      placed = pushLine('walk', k, x.speaker, x.text, { at: toPt(w0 + x.T * sc), deadline, hard: 0.3, say: x.say, lower: x.lower, walk: true, phase: 'walkout', seg: 'walkout' });
    });
  }
  // 4) after the finish: the post-fight show (early finishes have the time for it)
  const early = !isDec(R);
  const finishProg = early ? fightToProgramme(dur, o.breakLen, o.roundSecs) : fightToProgramme(o.rounds * o.roundSecs, o.breakLen, o.roundSecs);
  const postT0 = o.fightStart + finishProg; // cycle time of the finish
  const plan = postPlan(d, o.cycleLen - (L.wrap || 0) - postT0, early, reel(d, 6), fotdPick(d));
  lastEnd = Math.max(lastEnd, finishProg + 15); // the fight script's result calls own the first seconds after the finish
  const firstHl = plan.find(x => x.id === 'hl'), postEnd = toPt(o.cycleLen - (L.wrap || 0));
  let nextCtx = null;
  for (const seg of plan) {
    const a = postT0 + seg.from, b = postT0 + seg.to;
    if (seg.id === 'hl') segment('hl' + Math.round(seg.from), 'hl', ctx, { hl: seg.hl, first: seg === firstHl, idx: plan.filter(x => x.id === 'hl').indexOf(seg) }, a, b, 'post', 'hl', postEnd);
    else if (seg.id === 'breakdown') segment('breakdown', 'breakdown', ctx, { ...breakdownOf(d, !!o.finale), stats: fightStats(fight) }, a, b, 'post', 'breakdown', postEnd);
    else if (seg.id === 'table') segment('table', 'table', ctx, o.table || {}, a, b, 'post', 'table', postEnd);
    else if (seg.id === 'fotd' && o.fotd) segment('fotd', 'fotd', ctx, o.fotd, a, b, 'post', 'fotd', postEnd);
    else if (/^nb_(red|blue|story)$/.test(seg.id) && o.next) {
      // the next bout's fighters backstage + its tale of the tape: the commentators switch to the next bout
      if (!nextCtx) { nextCtx = { red: o.next.red, blue: o.next.blue, title: !!o.next.title, main: !!o.next.main, div: o.next.div, nameOf: o.nameOf }; used = new Set(); }
      segment(seg.id, seg.id.slice(3), nextCtx, o.next.info || {}, a, b, 'post', seg.id, postEnd);
    }
  }
  // 5) the season wrap (the finale only)
  if (o.finale && L.wrap > 0 && o.wrap) segment('wrap', 'wrap', ctx, o.wrap, o.cycleLen - L.wrap, o.cycleLen, 'season_wrap', 'wrap', toPt(o.cycleLen));
  return out;
}
