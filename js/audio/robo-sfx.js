// ROBO ARENA sound effects (ROBO-SHOW): all synthesised with WebAudio, driven by the replay (MatchData events + channels).
// Browser only (imports js/audio/sfx.js for the shared AudioContext, the crowd and the site's global mute).
//
//   const sfx = createRoboSfx({ level: 0.8, mixer });   // mixer (js/audio/mixer.js, optional): machine sounds -> 'game',
//                                                         //   crowd swells scaled/muted by 'crowd'
//   sfx.load(md);              // a MatchData (docs/robo-api.md)
//   sfx.at(viewT);             // every frame, with the match time the viewer is showing (replays included)
//   sfx.stop();                // silence + release the voices
//   sfx.isMuted()              // the site's global mute (js/audio/sfx.js); muted = nothing is scheduled (no CPU)
// Normally created by the channel and handed to createRoboShow({ sfx }), which calls at() for it.
//
// What it plays: spinner whine pitched by the weapon's rpm channel (one oscillator pair per spinner, stops when severed),
// metal impacts scaled by energy/damage, saw/jaw grinding for cut ticks, flamethrower and burner-vent roar, pneumatic
// flipper/hammer firing, hazard warning alarms, the drop forge slam, the pit opening, live-plate zaps, count ticks,
// and crowd swells (ooh / roar / excitement) on the big moments. Events fire only when the clock moves forward by < 0.6 s,
// so a seek, a join mid-match or a replay jump never plays a backlog. At most 5 one-shots per frame.
import * as base from './sfx.js';
import { decodeMatch, channelAt } from '../robo/replay.js';

export function createRoboSfx(o = {}) {
  let ctx = null, out = null, md = null, rp = null, ev = [], idx = 0, lastT = null, noise = null;
  let spinners = [], built = false, flames = new Map(), level = o.level ?? 0.8;
  const muted = () => { try { return base.isMuted(); } catch (e) { return false; } };
  // the crowd lives in sfx.js (shared with MMA): the mixer's crowd channel scales / mutes what this page asks of it
  const crowdK = () => { try { return o.mixer ? o.mixer.level('crowd') : 1; } catch (e) { return 1; } };
  const crowd = (fn, k) => { const l = crowdK(); if (fn && l > 0.01) fn(k * Math.min(1, l)); };

  function ensure() {
    if (out) return true;
    ctx = base.context?.(); if (!ctx || ctx.state === 'closed') return false;
    out = ctx.createGain(); out.gain.value = muted() ? 0 : level;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 5; comp.attack.value = 0.003; comp.release.value = 0.15;
    out.connect(comp); comp.connect((o.mixer && o.mixer.node('game')) || ctx.destination);
    const len = ctx.sampleRate * 2, b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; // sound texture only, not sim state
    noise = b;
    base.onMute?.((m) => { if (out) out.gain.setTargetAtTime(m ? 0 : level, ctx.currentTime, 0.05); if (m) quietAll(); });
    if (md) buildSpinners();
    return true;
  }
  const now = () => ctx.currentTime;
  function src(loop = false) { const s = ctx.createBufferSource(); s.buffer = noise; s.loop = loop; return s; }
  function env(g, t, a, peak, d) { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
  function burst({ type = 'bandpass', f = 2000, q = 1, peak = 0.3, a = 0.002, d = 0.15, sweep = null }) {
    const t = now(), s = src(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
    fl.type = type; fl.frequency.setValueAtTime(f, t); fl.Q.value = q; if (sweep) fl.frequency.exponentialRampToValueAtTime(sweep, t + a + d);
    s.connect(fl); fl.connect(g); g.connect(out); env(g, t, a, peak, d);
    s.start(t, Math.random() * 1.5); s.stop(t + a + d + 0.05);
  }
  function tone({ type = 'sine', f = 200, f2 = null, peak = 0.2, a = 0.003, d = 0.3, at = 0 }) {
    const t = now() + at, os = ctx.createOscillator(), g = ctx.createGain();
    os.type = type; os.frequency.setValueAtTime(f, t); if (f2) os.frequency.exponentialRampToValueAtTime(f2, t + a + d);
    os.connect(g); g.connect(out); env(g, t, a, peak, d); os.start(t); os.stop(t + a + d + 0.05);
  }

  /* ---- one-shots ---- */
  function metal(k) { // k 0..1: a light clip .. a full-energy hit
    const base0 = 170 + Math.random() * 160;
    burst({ f: 1600 + 2200 * Math.random(), q: 0.9, peak: 0.08 + 0.32 * k, d: 0.06 + 0.25 * k });
    for (const r of [1, 2.76, 5.4]) tone({ f: base0 * r, peak: (0.05 + 0.12 * k) / r, d: 0.25 + 0.5 * k });
    if (k > 0.55) tone({ f: 90, f2: 38, peak: 0.35 * k, d: 0.35 });
  }
  const grind = (k = 0.5) => burst({ f: 2800 + 900 * Math.random(), q: 3.5, peak: 0.05 + 0.1 * k, a: 0.01, d: 0.22 });
  const crunch = (k = 0.5) => { burst({ type: 'lowpass', f: 900, q: 0.7, peak: 0.12 + 0.12 * k, a: 0.01, d: 0.3 }); tone({ type: 'square', f: 70, f2: 45, peak: 0.04, d: 0.25 }); };
  const pneumatic = () => { burst({ type: 'highpass', f: 1800, q: 0.6, peak: 0.25, d: 0.28 }); tone({ f: 85, f2: 40, peak: 0.3, d: 0.22 }); };
  const whoosh = () => burst({ f: 350, sweep: 1700, q: 1.4, peak: 0.12, a: 0.05, d: 0.22 });
  const slam = () => { tone({ f: 70, f2: 28, peak: 0.55, d: 0.6 }); burst({ type: 'lowpass', f: 600, peak: 0.3, d: 0.4 }); };
  const rumble = () => { tone({ type: 'sawtooth', f: 38, f2: 30, peak: 0.12, a: 0.15, d: 1.6 }); burst({ type: 'lowpass', f: 220, peak: 0.15, a: 0.2, d: 1.4 }); };
  const zap = () => { tone({ type: 'sawtooth', f: 120, peak: 0.08, d: 0.5 }); for (let i = 0; i < 4; i++) tone({ type: 'square', f: 2400 + Math.random() * 1200, peak: 0.03, d: 0.04, at: i * 0.11 }); };
  const alarm = (n = 4) => { for (let i = 0; i < n; i++) tone({ type: 'square', f: i % 2 ? 700 : 920, peak: 0.035, a: 0.005, d: 0.16, at: i * 0.36 }); };
  const tick = () => tone({ f: 1250, peak: 0.05, d: 0.06 });
  function flame(key, on, k = 0.2) {
    const f = flames.get(key);
    if (on && !f) {
      const s = src(true), lp = ctx.createBiquadFilter(), g = ctx.createGain();
      lp.type = 'lowpass'; lp.frequency.value = 700; lp.Q.value = 0.5; g.gain.value = 0.0001;
      s.connect(lp); lp.connect(g); g.connect(out); s.start(now(), Math.random());
      g.gain.setTargetAtTime(k, now(), 0.08); flames.set(key, { s, g });
    } else if (!on && f) { f.g.gain.setTargetAtTime(0.0001, now(), 0.12); try { f.s.stop(now() + 0.6); } catch (e) {} flames.delete(key); }
  }

  /* ---- spinner whine (continuous, by rpm) ---- */
  function buildSpinners() {
    for (const s of spinners) { try { s.o1.stop(); s.o2.stop(); } catch (e) {} }
    spinners = []; built = true;
    if (!ctx || !md) return;
    for (const w of md.weapons || []) {
      if (w.rpmCh == null) continue;
      const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
      o1.type = 'sawtooth'; o2.type = 'triangle'; bp.type = 'bandpass'; bp.Q.value = 2.2; g.gain.value = 0;
      o1.connect(bp); o2.connect(bp); bp.connect(g); g.connect(out); o1.start(); o2.start();
      const maxRpm = Math.max(1, ...Array.from(rp?.channels.get(w.rpmCh)?.f || [1]));
      spinners.push({ w, o1, o2, bp, g, maxRpm });
    }
  }
  function quietAll() { for (const s of spinners) s.g.gain.setTargetAtTime(0, now(), 0.05); for (const k of [...flames.keys()]) flame(k, false); }

  /* ---- events -> sounds ---- */
  function play(e) {
    switch (e.type) {
      case 'hit': {
        if (e.cut) { if (e.weapon === 'saw') grind(Math.min(1, (e.dmg || 0) / 8)); else if (e.weapon === 'beak' || e.weapon === 'clamp') crunch(0.4); return; }
        const k = Math.min(1, Math.max((e.energy || 0) / 25000, (e.dmg || 0) / 40));
        if (k < 0.04 && !e.big) return;
        metal(e.big ? Math.max(0.6, k) : k);
        if (e.big) crowd(base.excite, 0.55 + 0.3 * k);
        return;
      }
      case 'hazard_hit': if (e.weapon === 'floorsaw' || e.weapon === 'rasp') grind(0.7); else if (e.weapon === 'plate') zap(); else if (e.weapon === 'forge') slam(); return;
      case 'fire_weapon': if (e.weapon === 'flipper' || e.weapon === 'srimech') pneumatic(); else if (e.weapon === 'hammer') whoosh(); return;
      case 'flip': if ((e.height || 0) > 1) crowd(base.ooh, Math.min(1, 0.5 + e.height / 3)); return;
      case 'sever': metal(0.8); crowd(base.ooh, 0.8); return;
      case 'flame': flame('fl:' + e.robot, e.on, 0.18); return;
      case 'fire': flame('fi:' + e.robot + e.pid, e.on, 0.07); if (e.on) crowd(base.ooh, 0.6); return;
      case 'hazard': {
        if (e.state === 'warn') alarm(e.kind === 'pit' ? 6 : 4);
        else if (e.kind === 'forge' && e.state === 'active') slam();
        else if (e.kind === 'pit' && e.state === 'open') rumble();
        else if (e.kind === 'plate' && e.state === 'active') zap();
        else if (e.kind === 'vent') flame('vent:' + e.id, e.state === 'active', 0.2);
        return;
      }
      case 'count': tick(); return;
      case 'pit': case 'out': case 'ko': crowd(base.roar, 1); return;
      case 'self_right': if (e.ok) crowd(base.cheer, 0.5); return;
      case 'end': crowd(base.roar, 0.8); return;
    }
  }

  const api = {
    load(m) {
      md = m; ev = (m?.events || []).slice().sort((a, b) => a.t - b.t); idx = 0; lastT = null;
      try { rp = decodeMatch(m); } catch (e) { rp = null; }
      if (ctx) { quietAll(); buildSpinners(); }
    },
    /** viewT = the match time on screen (follows replays); call every frame */
    at(viewT) {
      if (!md || viewT == null || !ensure()) return;
      if (muted()) { lastT = viewT; return; }
      if (!built) buildSpinners();
      const t = viewT;
      // spinner whine
      for (const s of spinners) {
        const rpm = rp ? channelAt(rp, s.w.rpmCh, Math.max(0, t)) : 0, k = Math.max(0, Math.min(1, rpm / s.maxRpm));
        const on = t >= 0 && t <= (md.duration ?? 180) + 0.5;
        const f = 38 + rpm * 0.055, T = now();
        s.o1.frequency.setTargetAtTime(f, T, 0.05); s.o2.frequency.setTargetAtTime(f * 2.01, T, 0.05); s.bp.frequency.setTargetAtTime(240 + rpm * 0.55, T, 0.05);
        s.g.gain.setTargetAtTime(on ? 0.05 * k * k : 0, T, 0.08);
      }
      // events crossed since the last frame (forward, small steps only: no backlog after a seek)
      if (lastT == null || t < lastT - 0.01 || t - lastT > 0.6) { idx = ev.findIndex(e => e.t > t); if (idx < 0) idx = ev.length; if (lastT != null && t < lastT) for (const k of [...flames.keys()]) flame(k, false); lastT = t; return; }
      let n = 0;
      while (idx < ev.length && ev[idx].t <= t) { const e = ev[idx++]; if (e.t > lastT && n < 5) { try { play(e); } catch (er) {} if (e.type !== 'hazard' && e.type !== 'count') n++; } }
      lastT = t;
    },
    stop() { if (ctx) quietAll(); for (const s of spinners) { try { s.o1.stop(); s.o2.stop(); } catch (e) {} } spinners = []; built = false; lastT = null; },
    isMuted: muted,
    setLevel(v) { level = v; if (out && !muted()) out.gain.setTargetAtTime(level, now(), 0.05); },
  };
  return api;
}
