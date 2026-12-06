// AI SPORTS TENNIS sound effects: all synthesised with WebAudio, driven by the MatchData the viewer is showing.
// Browser only (js/audio/sfx.js gives the shared AudioContext and the site's global mute; js/audio/mixer.js routes the two
// channels: 'game' = racket, ball, net, line calls; 'crowd' = the crowd bed, applause, gasps, roars).
//
//   const sfx = createTennisSfx({ level: 0.8, mixer: getMixer() });
//   sfx.load(md);        // tennis MatchData (docs/tennis-api.md; v2 tags/heat used when present, derived otherwise)
//   sfx.at(viewT);       // every frame with the playback time the viewer shows (replays included)
//   sfx.ambience(x)      // outside the match (backstage/desk/walkout/post): crowd bed level 0..1 (null = automatic)
//   sfx.stop();
//
// Plays: racket strikes by shot type, heavier with pace (a low thump on 38+ m/s balls); ball bounces; the net (tape thud,
// the net-cord tick); the electronic line call chirp on an out/fault. The crowd: a murmur bed that builds with the rally
// length and its heat, a hush before serves on big points, gasps on near-misses (a ball out by a few centimetres), a roar
// on winners (bigger on booms, passing shots and big points), applause shaped by the point (polite, long-rally, game/set).
// Events fire only while the clock moves forward by < 0.6 s, so a seek / late join / replay jump never plays a backlog.
import * as base from './sfx.js';
import { getMixer } from './mixer.js';

const COURT_W = 4.115, COURT_L = 11.885;

export function createTennisSfx(o = {}) {
  let ctx = null, gameOut = null, crowdOut = null, noise = null, level = o.level ?? 0.8;
  let ev = [], idx = 0, lastT = null, md = null, bed = null, amb = null, bedState = [], bedK = 0;
  const mixer = o.mixer === undefined ? (() => { try { return getMixer(); } catch (e) { return null; } })() : o.mixer;
  const muted = () => { try { if (mixer) return mixer.muted('game') && mixer.muted('crowd'); return base.isMuted(); } catch (e) { return false; } };

  function ensure() {
    if (gameOut) return true;
    ctx = base.context?.(); if (!ctx || ctx.state === 'closed') return false;
    const dest = (ch) => (mixer ? mixer.node(ch) : null) || ctx.destination;
    gameOut = ctx.createGain(); gameOut.gain.value = level;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.002; comp.release.value = 0.12;
    gameOut.connect(comp); comp.connect(dest('game'));
    crowdOut = ctx.createGain(); crowdOut.gain.value = level;
    const cc = ctx.createDynamicsCompressor(); cc.threshold.value = -16; cc.ratio.value = 3; cc.attack.value = 0.01; cc.release.value = 0.3;
    crowdOut.connect(cc); cc.connect(dest('crowd'));
    const len = ctx.sampleRate * 2, b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; // sound texture only, never sim state
    noise = b;
    if (!mixer) base.onMute?.((m) => { const v = m ? 0 : level; gameOut?.gain.setTargetAtTime(v, ctx.currentTime, 0.05); crowdOut?.gain.setTargetAtTime(v, ctx.currentTime, 0.05); });
    return true;
  }
  const now = () => ctx.currentTime;
  function env(g, t, a, peak, d) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
  function burst({ type = 'bandpass', f = 2000, q = 1, peak = 0.3, a = 0.002, d = 0.1, at = 0, sweep = null, pan = 0, out = gameOut }) {
    const t = now() + at, s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noise; fl.type = type; fl.frequency.setValueAtTime(f, t); fl.Q.value = q; if (sweep) fl.frequency.exponentialRampToValueAtTime(sweep, t + a + d);
    let node = g;
    if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p); node = p; }
    s.connect(fl); fl.connect(g); node.connect(out); env(g, t, a, peak, d);
    s.start(t, Math.random() * 1.5); s.stop(t + a + d + 0.05);
  }
  function tone({ type = 'sine', f = 400, f2 = null, peak = 0.15, a = 0.002, d = 0.08, at = 0, out = gameOut }) {
    const t = now() + at, os = ctx.createOscillator(), g = ctx.createGain();
    os.type = type; os.frequency.setValueAtTime(f, t); if (f2) os.frequency.exponentialRampToValueAtTime(f2, t + a + d);
    os.connect(g); g.connect(out); env(g, t, a, peak, d); os.start(t); os.stop(t + a + d + 0.05);
  }

  /* ---------------- game one-shots ---------------- */
  const PAN = (x) => (x == null ? 0 : Math.max(-0.7, Math.min(0.7, x / 7)));
  function strike(kind, speed = 25, x = 0, heat = 0) {
    const k = Math.min(1, Math.max(0.2, (speed - 10) / 50)), pan = PAN(x);
    switch (kind) {
      case 'serve': burst({ f: 2400, q: 1.4, peak: 0.34 + 0.2 * k, d: 0.05, pan }); tone({ f: 620, f2: 380, peak: 0.12, d: 0.06 }); break;
      case 'smash': burst({ f: 2100, q: 1.2, peak: 0.6, d: 0.07, pan }); tone({ f: 540, f2: 300, peak: 0.18, d: 0.08 }); tone({ f: 120, f2: 70, peak: 0.16, d: 0.12 }); break;
      case 'slice': case 'drop': burst({ f: 1300, q: 1.1, peak: 0.16 + 0.08 * k, d: 0.05, sweep: 700, pan }); break;
      case 'volley': burst({ f: 1800, q: 1.6, peak: 0.24 + 0.1 * k, d: 0.035, pan }); break;
      case 'lob': burst({ f: 1500, q: 1.2, peak: 0.16, d: 0.05, pan }); break;
      default: burst({ f: 1900 + 500 * k, q: 1.3, peak: 0.22 + 0.16 * k + 0.06 * heat, d: 0.045, pan }); tone({ f: 520 + 120 * k, f2: 340, peak: 0.07, d: 0.05 });
    }
    // heavier hits on pace: a low thump under the crack
    if (speed >= 38 && kind !== 'serve') tone({ f: 140, f2: 80, peak: Math.min(0.22, 0.08 + (speed - 38) * 0.012), d: 0.09 });
  }
  const bounce = (x) => { burst({ type: 'lowpass', f: 650, q: 0.8, peak: 0.14, d: 0.06, pan: PAN(x) }); tone({ f: 180, f2: 120, peak: 0.07, d: 0.06 }); };
  const netTape = () => { burst({ type: 'lowpass', f: 420, q: 0.7, peak: 0.22, a: 0.004, d: 0.18 }); tone({ type: 'triangle', f: 95, f2: 70, peak: 0.1, d: 0.2 }); };
  const netCord = () => { burst({ f: 1100, q: 3, peak: 0.12, d: 0.08 }); tone({ type: 'triangle', f: 210, f2: 160, peak: 0.08, d: 0.12 }); };
  // the electronic line call: two short descending chirps (the AI line system, no voice)
  const lineCall = () => { tone({ type: 'square', f: 1760, peak: 0.06, d: 0.07 }); tone({ type: 'square', f: 1320, peak: 0.06, d: 0.1, at: 0.11 }); };

  /* ---------------- crowd one-shots (crowd channel) ---------------- */
  function applause(strength = 0.5, len = 2.2) {
    // many tiny claps (filtered noise ticks at random times), envelope over len
    const n = Math.round(28 + 110 * strength), t0 = 0.12;
    for (let i = 0; i < n; i++) {
      const at = t0 + Math.pow(Math.random(), 0.8) * len * (0.6 + 0.4 * strength);
      const fade = 1 - at / (len * 1.3);
      burst({ f: 1400 + Math.random() * 1800, q: 1.8, peak: Math.max(0.004, 0.035 * strength * fade + 0.008), a: 0.001, d: 0.02 + Math.random() * 0.02, at, pan: Math.random() * 1.4 - 0.7, out: crowdOut });
    }
  }
  /** a crowd vowel: many quiet voices through formant-ish bands, gliding (oo = gasp/ooh, ah = roar/cheer) */
  function voices(n, peak, len, f0, f1, at = 0) {
    for (let i = 0; i < n; i++) {
      const f = f0 * (0.85 + Math.random() * 0.3);
      burst({ f, q: 4 + Math.random() * 3, peak: peak / Math.sqrt(n) * (0.7 + Math.random() * 0.6), a: 0.08 + Math.random() * 0.12, d: len * (0.6 + Math.random() * 0.5), sweep: f1 * (0.85 + Math.random() * 0.3), at: at + Math.random() * 0.15, pan: Math.random() * 1.6 - 0.8, out: crowdOut });
    }
  }
  const gasp = (k = 0.7) => voices(14, 0.5 * k, 0.9, 520, 820);
  const ooh = (k = 0.6) => voices(16, 0.45 * k, 1.4, 700, 430);
  const roar = (k = 0.8) => { voices(22, 0.75 * k, 1.8 + k, 900, 1300); burst({ type: 'bandpass', f: 1100, q: 0.6, peak: 0.18 * k, a: 0.12, d: 1.6 + k, out: crowdOut }); };

  /* ---------------- the crowd bed (murmur that builds with the rally, hushes for big serves) ---------------- */
  function startBed() {
    if (bed || !ctx) return;
    const g = ctx.createGain(); g.gain.value = 0.0001; g.connect(crowdOut);
    const layers = [[300, 0.8, 0.5], [700, 1.2, 0.35], [1600, 1.6, 0.15]].map(([f, q, v]) => {
      const s = ctx.createBufferSource(); s.buffer = noise; s.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
      const lg = ctx.createGain(); lg.gain.value = v;
      s.connect(bp); bp.connect(lg); lg.connect(g); s.start(ctx.currentTime, Math.random());
      return { s, bp, lg };
    });
    bed = { g, layers, v: 0 };
  }
  function bedTo(v, tc = 0.35) { if (!bed) return; v = Math.max(0.0001, Math.min(0.5, v)); if (Math.abs(v - bed.v) < 0.002) return; bed.v = v; bed.g.gain.setTargetAtTime(v, now(), tc); }
  /** the bed level the match wants at playback time t (pure: same for every viewer, seeks included) */
  function bedLevel(t) {
    // bedState: [{ t0, t1, n, heat, big, shots: [t...] }] in time order
    while (bedK > 0 && bedState[bedK] && bedState[bedK].t0 > t + 3.2) bedK--;
    while (bedK < bedState.length - 1 && bedState[bedK + 1].t0 <= t + 3.2) bedK++;
    const B = bedState[bedK]; if (!B) return 0.05;
    if (t < B.t0) return B.big ? 0.012 : 0.04;                          // hush while the server bounces the ball
    if (t <= B.t1) { let k = 0; for (const s of B.shots) if (s <= t) k++; return Math.min(0.2, 0.035 + 0.011 * k + 0.05 * B.heat * Math.min(1, k / 6)); }
    return 0.06;                                                         // between points: chatter
  }

  /* ---------------- the event list ---------------- */
  function tagsOf(p) {
    if (Array.isArray(p.tags)) return new Set(p.tags);
    const T = new Set(), sh = p.shots || [], ls = sh[sh.length - 1];
    if (ls && (p.end === 'winner' || p.end === 'forced') && (ls.kind === 'volley' || ls.kind === 'smash' || (ls.kind !== 'serve' && (ls.speed ?? 0) >= 33))) T.add('boom');
    if (ls && p.end === 'winner' && ls.opp && Math.abs(ls.opp[1]) < 6.4 && ls.kind !== 'volley' && ls.kind !== 'smash') T.add('passing');
    if (p.big || p.bp || p.sp || p.mp) T.add('big_point');
    return T;
  }
  function build(m) {
    const E = [];
    bedState = []; bedK = 0;
    const tl = new Map((m.timeline || []).map(x => [x.i, x]));
    for (const p of m.points || []) {
      const T = tl.get(p.i); if (!T) continue;
      const shots = p.shots || [], tags = tagsOf(p), big = !!(p.big || p.bp || p.sp || p.mp);
      bedState.push({ t0: T.t0, t1: T.t1, big, heat: p.heat ?? (tags.has('escalation') ? 0.6 : 0), shots: T.skip ? [] : shots.map(s => T.t0 + s.t) });
      if (T.skip) continue;
      shots.forEach((s, j) => {
        const nx = shots[j + 1];
        E.push({ t: T.t0 + s.t, f: () => strike(s.kind, s.speed, s.from?.[0], s.heat ?? 0) });
        const tb = s.tb ?? (nx ? nx.t - 0.4 : s.t + 0.9);
        if (s.outcome === 'net') E.push({ t: T.t0 + tb, f: netTape });
        else {
          if (!nx || nx.t > tb) E.push({ t: T.t0 + tb, f: () => bounce(s.to?.[0]) });
          if (s.outcome === 'out' || s.outcome === 'fault') {
            E.push({ t: T.t0 + tb + 0.05, f: s.miss === 'net' ? netTape : lineCall });
            // a near-miss: out by a few centimetres -> the crowd gasps
            const to = s.to || [0, 0], dx = Math.abs(to[0]) - COURT_W, dz = Math.abs(to[1]) - COURT_L;
            if (s.miss !== 'net' && Math.max(dx, dz) > 0 && Math.max(dx, dz) < 0.25) E.push({ t: T.t0 + tb + 0.1, f: () => gasp(big ? 1 : 0.7) });
          }
          if (Math.abs(s.height ?? 1) < 0.05 && s.outcome !== 'fault' && s.kind !== 'serve') E.push({ t: T.t0 + tb * 0.55 + s.t * 0.45, f: netCord });
        }
      });
      // the crowd after the point
      const n = p.rally || shots.length, long = n >= 9;
      const win = p.end === 'winner' || p.end === 'ace';
      const k = Math.min(1, 0.3 + (long ? 0.25 + Math.min(0.2, (n - 9) * 0.02) : 0) + (big ? 0.25 : 0) + (win ? 0.12 : 0) + (tags.has('boom') ? 0.15 : 0));
      E.push({ t: T.t1 + 0.15, f: () => {
        if (tags.has('boom') || tags.has('passing') || (win && (big || long))) roar(Math.min(1, 0.55 + (tags.has('boom') ? 0.3 : 0) + (big ? 0.2 : 0)));
        applause(k, 1.6 + 2.4 * k);
        if (big && p.end === 'unforced') ooh(0.9);
        else if (p.end === 'double_fault') ooh(0.6);
      } });
    }
    E.sort((a, b) => a.t - b.t);
    return E;
  }

  return {
    load(m) { md = m; ev = build(m); idx = 0; lastT = null; },
    at(t) {
      if (t == null || !md) return;
      if (muted()) { lastT = t; return; }
      if (!ensure()) return;
      if (ctx.state !== 'running') { lastT = t; return; }
      startBed();
      bedTo(amb != null ? amb : bedLevel(t), amb != null ? 0.8 : 0.3);
      if (lastT == null || t < lastT || t - lastT > 0.6) {
        // a jump: re-seek without playing the backlog
        idx = 0; while (idx < ev.length && ev[idx].t <= t) idx++;
        lastT = t; return;
      }
      let n = 0;
      while (idx < ev.length && ev[idx].t <= t) { if (n++ < 6) { try { ev[idx].f(); } catch (e) { /* audio only */ } } idx++; }
      lastT = t;
    },
    /** outside the match: a steady crowd bed level (0..1, null = follow the match) */
    ambience(x) {
      amb = x == null ? null : Math.max(0, Math.min(1, x)) * 0.12;
      if (amb != null && !muted() && ensure() && ctx.state === 'running') { startBed(); bedTo(amb, 0.8); }
    },
    /** a one-off crowd moment outside the match (walkout ovation, the result) */
    cheer(k = 0.8) { if (muted() || !ensure() || ctx.state !== 'running') return; roar(k); applause(Math.min(1, k + 0.1), 3.5); },
    stop() { lastT = null; if (bed) { const b = bed; bed = null; try { b.g.gain.setTargetAtTime(0.0001, now(), 0.3); setTimeout(() => b.layers.forEach(l => { try { l.s.stop(); } catch (e) {} }), 1500); } catch (e) {} } },
    isMuted: muted,
  };
}
