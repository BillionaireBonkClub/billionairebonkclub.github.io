// The point engine: every point shot by shot with real court geometry. Serves must land in the correct service box,
// rally balls must clear the net and land inside the singles lines. Errors (net / out) and winners (unreachable balls)
// emerge from execution noise + reach: a player has to run from where they are to where the ball will be.
// Deterministic: Rng only, + - * / sqrt.
// t2 (engine v2): rallies escalate (pace + aggression build shot by shot: shot.heat), net rushes (shot.rush) finished by
// volleys / half-volleys (shot.hv) / smashes, full-stretch dives (shot.dive) and slides (shot.slide).
import { COURT, serviceBox, netHeightAt } from './court.js';
import { clamp, r2, r3 } from '../dmath.js';

const { L, W, SL } = COURT;

export const TUNE = {
  react: 0.22,          // s before a player starts moving after the opponent's contact
  reactSrv: 0.33,       // returners are set and split-stepping
  reach: 1.0,
  reachAir: 1.5,        // volleys: the lunge + the racket at full stretch          // m: racket + lunge (no running needed inside this)
  run0: 4.2, run1: 3.0, // run speed = run0 + run1 * movement (m/s)
  accLoss: 0.16,        // s lost accelerating from a standstill
  sx: 0.90, sd: 1.06, sc: 0.52,  // rally execution noise scales (lateral, depth, net clearance)
  svx: 0.95, svd: 0.90, svc: 0.50, // serve noise scales
  faultGap: 1.8,        // s between a fault and the second serve (compressed)
  serveV0: 35, serveV1: 29,       // first serve speed = (v0 + v1 * serve) * power
  fatCap0: 1500, fatCap1: 4200,   // distance (m) to full fatigue = cap0 + cap1 * stamina^2
};

const KAIR = { flat: 0.85, top: 0.80, slice: 0.76 };
const KBOUNCE = { flat: 0.60, top: 0.62, slice: 0.50 };
const BOUNCE_H = { flat: 0.95, top: 1.35, slice: 0.6 };
const hyp = (dx, dz) => Math.sqrt(dx * dx + dz * dz);
const sgn = (v) => (v < 0 ? -1 : 1);

export function runSpeed(st) {
  return (TUNE.run0 + TUNE.run1 * st.a.movement) * (1 - 0.15 * st.fat) * (st.legs || 1);
}

// height of the ball along a flight at fraction u (0 = contact, 1 = first bounce): quadratic through
// (0, y0), (un, hNet), (1, 0)  [un = fraction where the path crosses z = 0]
function flightCoef(y0, un, hNet) {
  const A = (hNet - y0 + y0 * un) / (un * un - un);
  const B = -y0 - A;
  return { A, B, C: y0 };
}
const hAt = (f, u) => f.A * u * u + f.B * u + f.C;

// ---------------------------------------------------------------- intercept: where/when can the receiver play this ball?
// ball: { fx, fz, y0, tx, tz, t, tb, v, spin, clr, kind, intent }
// rcv: player state (x, z, end, ...), react: s
function intercept(ball, rcv, react, airOk, hvOk) {
  const dx = ball.tx - ball.fx, dz = ball.tz - ball.fz;
  const D = hyp(dx, dz) || 1;
  let ux = dx / D, uz = dz / D;
  if (ball.spin === 'slice' && ball.kind === 'serve') { ux *= 1.25; const n = hyp(ux, uz); ux /= n; uz /= n; }
  const run = runSpeed(rcv);
  const best = { q: 99, score: undefined };
  const consider = (o) => {
    const need = Math.max(0, hyp(o.cx - rcv.x, o.cz - rcv.z) - (o.air ? TUNE.reachAir : TUNE.reach));
    const T = o.tc - ball.t - react - TUNE.accLoss;
    let q;
    if (need <= 0) q = T < 0.05 ? 0.55 : 0.05 + 0.25 * clamp(0.3 - T, 0, 0.3) / 0.3;
    else q = T <= 0 ? 99 : need / (run * T);
    o.q = q + (o.pen || 0); o.need = need;
    // choice: the least stretch, but a set player lets the ball rise to a comfortable height near the top of the bounce
    // (knee-high contacts only when that is the only way to get there in time); `hp` = height preference, ground only
    o.score = o.q > 0.95 ? 10 + o.q : o.q + (o.hp || 0); // never trade reachability for comfort
    if (best.score === undefined || o.score < best.score) Object.assign(best, o);
  };
  // after the bounce
  const kb = ball.intent === 'lob' ? 0.55 : ball.kind === 'serve' && ball.spin === 'top' ? 0.56 : KBOUNCE[ball.spin];
  const vb = ball.v * kb;
  const hb = ball.intent === 'lob' ? 2.3 : ball.intent === 'drop' ? 0.45 : ball.kind === 'serve' ? (ball.spin === 'top' ? 1.5 : ball.spin === 'slice' ? 0.8 : 1.1) : BOUNCE_H[ball.spin];
  const dmax = ball.intent === 'drop' ? clamp(vb * 0.45, 1.4, 2.8) : ball.intent === 'lob' ? clamp(vb * 0.9, 3, 7.5) : ball.kind === 'serve' ? clamp(vb * 0.33, 7, 11) : clamp(vb * 0.5, 2.2, 6);
  // half-volley: a player caught in mid-court (net rusher) picks it up just after the bounce, low, at the feet
  // (only when the ball lands at the player's feet: within ~2 m of where they stand)
  let hvC = null;
  if (hvOk && Math.abs(ball.tz) < L - 1.2 && hyp(ball.tx - rcv.x, ball.tz - rcv.z) < 2.0) {
    const d = 0.35;
    hvC = { cx: ball.tx + ux * d, cz: ball.tz + uz * d, tc: ball.tb + d / vb, y0: 0.24 + hb * 0.12, air: false, hv: true, d, pen: 0.04, hp: 0.02 };
  }
  for (let k = 1; k <= 8; k++) {
    const d = dmax * k / 8.5;
    const cx = ball.tx + ux * d, cz = ball.tz + uz * d;
    if (Math.abs(cx) > 9 || Math.abs(cz) > L + 6.5) break;
    const u = d / dmax;
    // after the bounce the ball climbs fast to its apex (~35 % of the way to the second bounce) then falls
    const UA = 0.35, f = u < UA ? 1 - ((UA - u) / UA) * ((UA - u) / UA) : 1 - ((u - UA) / (1 - UA)) * ((u - UA) / (1 - UA));
    const y = 0.18 + hb * 0.9 * f;
    const hp = ((y < 0.78 ? (0.78 - y) * 1.3 : 0) + 0.25 * Math.abs(u - 0.45));
    consider({ cx, cz, tc: ball.tb + d / vb, y0: y, air: false, d, pen: d < dmax * 0.2 ? 0.08 : 0, hp });
  }
  // in the air (volley / smash), only if the receiver is in front of the bounce
  if (airOk && Math.abs(rcv.z) < Math.abs(ball.tz) + 0.5) {
    const un = ball.un;
    const f = ball.f;
    const tf = ball.tb - ball.t;
    for (let k = 1; k <= 8; k++) {
      const u = un + (1 - un) * (k / 8.5);
      const cx = ball.fx + dx * u, cz = ball.fz + dz * u;
      if (Math.abs(cz) < 1.2) continue;
      const y = hAt(f, u);
      if (y > 3.15 || y < 0.2) continue;
      consider({ cx, cz, tc: ball.t + u * tf, y0: y, air: true, smash: y > 2.1, pen: Math.abs(rcv.z) > 7 ? 0.25 : -0.05 });
    }
  }
  // the half-volley only when nothing cleaner (a volley in the air) is there
  if (hvC && !(best.air && best.q < 0.7)) consider(hvC);
  return best;
}

// ---------------------------------------------------------------- the serve
function doServe(M, S, deuce, second, imp, t) {
  const st = M.st[S], R = 1 - S, rc = M.st[R];
  const e = st.end;
  const box = serviceBox(e, deuce);
  st.x = box.stand[0]; st.z = box.stand[1];
  const plan = M.ag[S].decideServe({ deuce, second, imp });
  const sx = box.sx, sz = box.sz;
  const marg = second ? 0.5 : 0;
  let tx;
  if (plan.dir === 'wide') tx = sx * (W - 0.62 - marg);
  else if (plan.dir === 'T') tx = sx * (0.62 + marg);
  else tx = sx * clamp(Math.abs(rc.x) - 0.5, 1.4, 2.6);
  const tdepth = second ? 5.25 : 5.72;
  const v = (TUNE.serveV0 + TUNE.serveV1 * st.a.serve) * plan.power * (st.p.style === 'big_server' ? 1.03 : 1);
  const acc = st.a.serveAcc;
  const pres = M.pressure(st, imp);
  const vf = (v / 50) * (v / 50);
  const mult = (1.38 - acc) * pres * (1 + 0.12 * st.fat) * (0.75 + 0.25 * vf);
  const cT = second ? 0.78 : 0.34;
  const c = cT + M.rng.gauss(0, TUNE.svc * mult * (second ? 1.1 : 1));
  const lx = tx + M.rng.gauss(0, TUNE.svx * mult);
  const ldepth = tdepth + M.rng.gauss(0, TUNE.svd * mult) + 0.8 * (c - cT);
  const lz = sz * ldepth;
  const y0 = 2.4 + (st.p.height - 1.7) * 1.3;
  const fx = st.x, fz = st.z;
  const D = hyp(lx - fx, lz - fz);
  const kair = plan.spin === 'flat' ? 0.8 : plan.spin === 'slice' ? 0.77 : 0.72;
  const tf = D / (v * kair);
  const un = Math.abs(fz) / (Math.abs(fz) + Math.abs(lz));
  const shot = { t: r3(t), by: S, kind: 'serve', wing: null, intent: 'serve', dir: plan.dir, from: [r2(fx), r2(fz)], y0: r2(y0),
    to: [r2(lx), r2(lz)], tb: r3(t + tf), speed: r2(v), spin: plan.spin, height: r2(c), q: 0, opp: [r2(rc.x), r2(rc.z)] };
  let fault = null;
  if (c < 0) { fault = 'net'; shot.to = [r2(fx + (lx - fx) * un), 0]; shot.tb = r3(t + tf * un); }
  else if (ldepth > SL || ldepth <= 0) fault = 'long';
  else if (lx * sx < 0 || Math.abs(lx) > W) fault = 'wide';
  if (fault) { shot.outcome = 'fault'; shot.miss = fault; }
  return { shot, fault, plan, ball: { fx, fz, y0, tx: lx, tz: lz, t, tb: t + tf, v, spin: plan.spin, clr: c, kind: 'serve', intent: 'serve', un, f: flightCoef(y0, un, netHeightAt(fx + (lx - fx) * un) + c) } };
}

// ---------------------------------------------------------------- a rally shot
const INTENT = {
  //            depth  margin speed clr   noise  spin
  rally:    { d: 9.0, m: 1.30, v: 29, c: 1.05, n: 1.12 },
  attack:   { d: 9.8, m: 1.00, v: 36, c: 0.70, n: 1.08 },
  approach: { d: 9.0, m: 1.05, v: 27, c: 0.70, n: 0.92 },
  defend:   { d: 8.4, m: 1.70, v: 21, c: 1.75, n: 1.00 },
  drop:     { d: 1.9, m: 1.20, v: 13, c: 0.45, n: 1.25 },
  lob:      { d: 9.6, m: 1.30, v: 17, c: 4.20, n: 1.15 },
  pass:     { d: 8.6, m: 0.75, v: 34, c: 0.40, n: 1.15 },
  volley:   { d: 8.2, m: 0.95, v: 26, c: 0.40, n: 0.78 },
  smash:    { d: 8.6, m: 1.00, v: 42, c: 1.10, n: 1.05 },
};

// style consistency on neutral / defensive balls (the grinder's whole game)
const SAFE = { grinder: 0.76, counter_puncher: 0.86, lefty_slicer: 0.92, all_court: 0.97, aggressive_baseliner: 1.04, big_server: 1.06, serve_volley: 1.04, net_rusher: 1.03 };

// style comfort at the net (volleys, smashes, approaches)
const NETSAFE = { serve_volley: 0.76, net_rusher: 0.75, all_court: 0.92, lefty_slicer: 0.92, big_server: 0.95, aggressive_baseliner: 1.05, counter_puncher: 1.1, grinder: 1.15 };

function shotSkill(st, wing, intent, volley) {
  const a = st.a;
  if (intent === 'smash' || volley) return a.volley * 0.85 + a.touch * 0.15;
  if (intent === 'drop' || intent === 'lob') return a.touch * 0.65 + (wing === 'fh' ? a.fh : a.bh) * 0.35;
  return wing === 'fh' ? a.fh : a.bh;
}

// opponent's wing side sign (x) for a player at end e with hand
function wingSign(stOpp, wing) {
  const right = stOpp.end; // a player at end e faces -e (toward the net); their right-hand side is x-sign e
  const fhSign = stOpp.p.hand === 'L' ? -right : right;
  return wing === 'fh' ? fhSign : -fhSign;
}

function playShot(M, k, opt, inc, isReturn, second, imp, rallyN, heat) {
  const st = M.st[k], op = M.st[1 - k];
  const ag = M.ag[k];
  const e = st.end;
  const cx = opt.cx, cz = opt.cz, q = opt.q;
  // wing: which side of the body the ball is on (relative to where the player started moving from)
  const rightSign = e;
  const side = (cx - st.x) * rightSign;
  let onRight = side > 0;
  if (Math.abs(side) < 0.35) onRight = (st.p.hand === 'L') ? false : true; // balls at the body: forehand-ish
  let wing = (onRight === (st.p.hand !== 'L')) ? 'fh' : 'bh';
  // run-around forehand when time allows
  if (wing === 'bh' && !opt.air && q < 0.35 && Math.abs(side) < 1.3 && M.rng.chance(ag.T.aggr * 0.5)) wing = 'fh';
  const inside = L - Math.abs(cz);
  const oppAtNet = Math.abs(op.z) < 6.2;
  const sit = {
    q, short: inside > 1.8 && !opt.air && q < 0.6, depthIn: inside, oppAtNet, oppClose: Math.abs(op.z) < 4,
    oppX: op.x, oppDeep: Math.abs(op.z) > L + 1.2, oppStretched: Math.abs(op.x) > 3.3,
    incomingSpeed: inc.v, volley: !!opt.air && !opt.smash, smashable: !!opt.smash, imp, fatigue: st.fat,
    isReturn, second, contactX: cx, rallyN, heat: heat || 0, atNet: !!st.atNet,
  };
  const dec = ag.decideShot(sit);
  let intent = dec.intent;
  if (opt.air && intent !== 'smash' && intent !== 'drop') intent = 'volley';
  if (!opt.air && (intent === 'volley' || intent === 'smash')) intent = 'rally';
  const I = INTENT[intent];
  const T = ag.T;
  // spin
  let spin = 'top';
  if (intent === 'drop' || intent === 'volley') spin = 'slice';
  else if (intent === 'smash' || intent === 'pass' && M.rng.chance(0.4)) spin = 'flat';
  else if (intent === 'attack') spin = M.rng.chance(0.45) ? 'flat' : 'top';
  else if (intent === 'approach' || intent === 'defend') spin = M.rng.chance(T.slice + (wing === 'bh' ? 0.25 : 0)) ? 'slice' : 'top';
  else if (intent === 'rally' && wing === 'bh' && M.rng.chance(T.slice)) spin = 'slice';
  else if (intent === 'rally' && M.rng.chance(1 - T.top) && st.a.fh > 0.75) spin = 'flat';
  // aim
  const pat = ag.aimPattern(intent, sit);
  const oe = op.end;
  let m = I.m + (intent === 'rally' || intent === 'defend' ? (0.5 - T.aggr) * 0.7 : 0);
  let depth = I.d + (intent === 'rally' ? (T.top - 0.6) * 0.3 - (0.5 - T.aggr) * 0.6 : 0);
  let tx;
  const sCross = Math.abs(cx) < 0.7 ? (M.rng.chance(0.5) ? 1 : -1) : -sgn(cx);
  if (pat === 'cross') tx = sCross * (W - m);
  else if (pat === 'line') tx = -sCross * (W - m);
  else if (pat === 'middle') tx = M.rng.range(-1, 1);
  else if (pat === 'wing') tx = wingSign(op, ag.plan.wing || 'bh') * (W - m - 0.3);
  else tx = -sgn(op.x || 0.01) * (W - m); // open court
  if (intent === 'pass' && pat === 'open' && M.rng.chance(0.5)) { depth = 6.3; tx = sgn(tx) * (W - 0.6); }
  if (intent === 'volley' && M.rng.chance(Math.abs(cz) < 4.6 ? 0.55 : 0.4)) { depth = 5.2; tx = sgn(tx) * (W - 0.8); }
  if (dec.volley && intent === 'drop') { depth = 1.6; }
  if (isReturn && (intent === 'rally' || intent === 'defend')) {
    // returning a serve: the faster and wider the serve, the shorter and weaker the return
    const sp = inc.v > 46 ? (inc.v - 46) * 0.12 : 0;
    depth = 8.4 - sp - 2.2 * q; tx = tx * 0.6;
  }
  // speed
  const skill = shotSkill(st, wing, intent, opt.air);
  let v = I.v * T.pow * (0.84 + 0.26 * skill) * (1 - 0.25 * q);
  // escalation: the rally's pace builds shot by shot (rally / attack / pass), up to ~+30 %
  if (heat && (intent === 'rally' || intent === 'attack' || intent === 'pass' || intent === 'approach')) v *= 1 + 0.3 * heat;
  // put-away volley: close to the net and above the tape -> punched
  const putaway = intent === 'volley' && Math.abs(cz) < 4.6 && opt.y0 > 0.85;
  if (putaway) v *= 1.22;
  if (isReturn && (intent === 'rally' || intent === 'defend')) v = clamp(inc.v * 0.5, 20, 29) * (1 - 0.3 * q);
  // noise
  const pres = M.pressure(st, imp);
  const paceIn = inc.kind === 'serve' ? 1 + clamp(inc.v - 38, 0, 30) / 12 : 1 + clamp(inc.v - 24, 0, 30) / 34;
  // deep balls push the hitter back; heavy topspin kicks up high
  const incDepth = Math.abs(inc.tz);
  const deepP = incDepth > 9.8 && inc.kind !== 'serve' ? 1 + (incDepth - 9.8) * 0.16 : 1;
  const safe = intent === 'rally' || intent === 'defend' || isReturn ? (SAFE[st.p.style] || 1) : opt.air || intent === 'approach' ? (NETSAFE[st.p.style] || 1) : 1;
  const lowH = opt.y0 < 0.5 ? 1.25 : opt.y0 > 1.7 && !opt.smash ? 1.12 : 1;
  const hvP = opt.hv ? 1.35 - 0.3 * st.a.volley : 1;
  const mult = I.n * (1 + 1.5 * q * q) * paceIn * lowH * pres * (1 + 0.22 * st.fat) * (1 - 0.11 * ag.conf) * (1.50 - skill) * deepP * safe * hvP * (st.formMul || 1) * 0.8 * (1 + 0.012 * rallyN + (rallyN > 5 ? 0.07 * (rallyN - 5) : 0)) * (putaway ? 0.85 : 1);
  const cT = intent === 'volley' ? (opt.y0 < 0.9 ? 0.45 : 0.2) : intent === 'smash' ? 1.0 : I.c * (spin === 'top' ? 1.1 : spin === 'flat' ? 0.8 : 0.95);
  const c = cT + M.rng.gauss(0, TUNE.sc * mult * (intent === 'lob' ? 1.6 : 1));
  const lx = tx + M.rng.gauss(0, TUNE.sx * mult * (pat === 'line' ? 1.12 : 1));
  let ld = depth + M.rng.gauss(0, TUNE.sd * mult) + 0.75 * (c - cT) * (intent === 'lob' ? 0.4 : 1);
  if (ld < 0.4) ld = 0.4;
  const lz = oe * ld;
  const y0 = opt.y0;
  const D = hyp(lx - cx, lz - cz);
  const kair = intent === 'lob' ? 0.6 : intent === 'drop' ? 0.72 : KAIR[spin];
  const tf = D / (v * kair);
  const un = Math.abs(cz) / (Math.abs(cz) + Math.abs(lz));
  const nh = netHeightAt(cx + (lx - cx) * un);
  let kind = wing;
  if (intent === 'smash') kind = 'smash';
  else if (opt.air) kind = intent === 'drop' ? 'drop' : 'volley';
  else if (intent === 'lob') kind = 'lob';
  else if (intent === 'drop') kind = 'drop';
  else if (spin === 'slice') kind = 'slice';
  const shot = { t: r3(opt.tc), by: k, kind, wing: intent === 'smash' ? null : wing, intent: isReturn && intent === 'rally' ? 'return' : intent,
    from: [r2(cx), r2(cz)], y0: r2(y0), to: [r2(lx), r2(lz)], tb: r3(opt.tc + tf), speed: r2(v), spin, height: r2(c), q: r2(Math.min(q, 1.2)),
    opp: [r2(op.x), r2(op.z)] };
  if (heat >= 0.05) shot.heat = r2(heat);
  if (opt.hv) shot.hv = true;
  if (opt.dive) shot.dive = true;
  else if (!opt.air && q >= 0.75 && Math.abs(cx) > 3.4 && Math.abs(cz) > 9) shot.slide = true;
  if (intent === 'approach') shot.rush = true;
  let err = null;
  if (c < 0) { err = 'net'; shot.to = [r2(cx + (lx - cx) * un), 0]; shot.tb = r3(opt.tc + tf * un); }
  else if (Math.abs(lx) > W) err = 'wide';
  else if (ld > L) err = 'long';
  if (err) { shot.outcome = err === 'net' ? 'net' : 'out'; shot.miss = err; }
  const ball = { fx: cx, fz: cz, y0, tx: lx, tz: lz, t: opt.tc, tb: opt.tc + tf, v, spin, clr: c, kind, intent, un, f: flightCoef(y0, un, nh + c) };
  const hard = inc.intent === 'attack' || inc.intent === 'pass' || inc.intent === 'smash' || inc.intent === 'volley' || inc.intent === 'approach';
  return { shot, err, ball, intent, forced: q > 0.6 || (inc.kind === 'serve' && inc.v > 46) || (hard && q > 0.3) || !!opt.hv };
}

// move a player toward (x, z) for `secs`
function moveToward(st, x, z, secs, frac = 0.9) {
  const dx = x - st.x, dz = z - st.z, d = hyp(dx, dz);
  if (d < 1e-6 || secs <= 0) return 0;
  const can = runSpeed(st) * frac * secs;
  const go = can >= d ? d : can;
  st.x += dx / d * go; st.z += dz / d * go;
  st.dist += go;
  return go;
}

function recoveryTarget(st, ball) {
  const e = st.end;
  if (st.atNet) return { x: clamp(ball.tx * 0.45, -2.4, 2.4), z: e * 2.6 };
  return { x: clamp(ball.tx * 0.28, -1.6, 1.6), z: e * (L + 0.3 + st.T.depth * 0.6) };
}

// ---------------------------------------------------------------- play one point
// M: { rng, st:[..], ag:[..], pressure(st, imp) }   returns the point body (shots, end, winner, dur, rally, serves, sv, net)
export function playPoint(M, S, deuce, imp, guessRead) {
  const R = 1 - S;
  const sv = M.st[S], rc = M.st[R];
  sv.atNet = false; rc.atNet = false;
  const shots = [];
  let t = 0, serveRes = null, nServes = 1;
  const netBy = [false, false];
  for (let n = 1; n <= 2; n++) {
    // the receiver sets up for each serve
    const box = serviceBox(sv.end, deuce);
    rc.z = rc.end * (L + (n === 1 ? 0.9 + rc.T.depth * 0.35 + M.ag[R].plan.returnDeep : 0.2 + rc.T.depth * 0.2));
    {
      // stand on the bisector of the T and wide serve lines at the return depth
      const fx = box.stand[0], fz = box.stand[1], tz = box.sz * 5.7;
      const at = (tx) => tx + (tx - fx) * (Math.abs(rc.z) - Math.abs(tz)) / (Math.abs(tz) + Math.abs(fz));
      rc.x = (at(box.sx * 0.6) + at(box.sx * (W - 0.6))) / 2;
    }
    serveRes = doServe(M, S, deuce, n === 2, imp, t);
    shots.push(serveRes.shot);
    nServes = n;
    if (!serveRes.fault) break;
    if (n === 2) {
      const last = serveRes.shot;
      return { shots, end: 'double_fault', winner: R, dur: r3(last.tb + 1.0), rally: 0, serves: 2, sv: false, netBy };
    }
    t = serveRes.shot.tb + TUNE.faultGap;
  }
  if (serveRes.plan.sv) { sv.atNet = true; netBy[S] = true; serveRes.shot.rush = true; }
  // returner anticipation
  let react = TUNE.reactSrv;
  const guess = M.ag[R].guessServe({ deuce });
  if (guess) react += guess.dir === serveRes.plan.dir ? -0.11 * guess.conf : 0.07 * guess.conf;
  react -= (rc.a.return - 0.7) * 0.10;
  let inc = serveRes.ball;
  let hitter = R;
  let heat = 0;
  let prevShot = serveRes.shot;
  // server moves during the serve flight (recovering or coming in)
  const isSecond = nServes === 2;
  for (let guard = 0; guard < 80; guard++) {
    const st = M.st[hitter], other = M.st[1 - hitter];
    const opt = intercept(inc, st, guard === 0 ? react : TUNE.react, guard > 0 || false, guard > 0 && st.atNet && Math.abs(st.z) > 3.5);
    // the player who just hit recovers while the ball travels
    const recT = recoveryTarget(other, inc);
    if (opt.q > 1 && guard === 0 && opt.q < 1.3 && opt.cx !== undefined) {
      // a serve the returner only just gets a racket on: a stretched, framed return (usually an error)
      opt.q = 1;
    }
    if (opt.q > 1 && guard > 0 && opt.q < 1.16 && opt.cx !== undefined && M.rng.chance(0.3 + 0.45 * st.a.movement - 0.25 * st.fat)) {
      // full-stretch dive: gets a racket on it (usually a forced error, sometimes the miracle get)
      opt.q = 1; opt.dive = true;
    }
    if (opt.q > 1) {
      // unreachable: winner / ace
      prevShot.outcome = guard === 0 ? 'ace' : 'winner';
      moveToward(st, inc.tx, inc.tz, Math.max(0, inc.tb - inc.t - react), 0.7);
      const rally = shots.length - (isSecond ? 1 : 0);
      return { shots, end: guard === 0 ? 'ace' : 'winner', winner: 1 - hitter, dur: r3(inc.tb + 1.0), rally, serves: nServes, sv: !!serveRes.plan.sv, netBy };
    }
    // (after a stretched shot the recovery starts late)
    moveToward(other, recT.x, recT.z, opt.tc - inc.t - 0.15 - 0.45 * (other.lastQ || 0), other.atNet ? 1.0 : 0.9);  // (closing the net: full speed)
    // hitter runs to the ball
    const runD = Math.max(0, hyp(opt.cx - st.x, opt.cz - st.z) - TUNE.reach * 0.6);
    st.dist += runD;
    // escalation: each player's rally heat builds while both trade from the back (pressure points + aggressive styles faster)
    const both = !st.atNet && !other.atNet && !opt.air;
    const it = inc.intent;
    if (guard >= 1 && both && (it === 'rally' || it === 'attack' || it === 'return' || it === 'defend')) {
      heat = clamp(heat + (it === 'defend' ? 0.02 : 0.075) + 0.05 * M.ag[hitter].T.aggr + (imp ? 0.035 * imp : 0) + 0.02 * (guard > 5 ? 1 : 0), 0, 1);
    } else if (it === 'drop' || it === 'lob' || it === 'serve') heat = heat * 0.5;
    const r = playShot(M, hitter, opt, inc, guard === 0, isSecond, imp, guard + 2, heat);
    st.x = opt.cx; st.z = opt.cz; st.lastQ = Math.min(1, opt.q);
    if (r.intent === 'approach') { st.atNet = true; }
    else if (opt.hv || (opt.air && Math.abs(opt.cz) < 7.5)) st.atNet = true;
    if (!opt.air && Math.abs(opt.cz) > 8) st.atNet = st.atNet && r.intent === 'approach';
    if (st.atNet) netBy[hitter] = true;
    shots.push(r.shot);
    if (r.err) {
      const rally = shots.length - (isSecond ? 1 : 0);
      return { shots, end: r.forced ? 'forced' : 'unforced', winner: 1 - hitter, dur: r3(r.ball.tb + 0.8), rally, serves: nServes, sv: !!serveRes.plan.sv, netBy };
    }
    prevShot = r.shot;
    inc = r.ball;
    hitter = 1 - hitter;
  }
  // safety: an endless rally (never happens in practice): the server wins it
  return { shots, end: 'forced', winner: S, dur: r3(inc.tb + 1), rally: shots.length, serves: nServes, sv: false, netBy };
}
