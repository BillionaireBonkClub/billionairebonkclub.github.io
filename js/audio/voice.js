// Plays a pre-built commentary script (script.js) against the live programme clock.
//   const v = createVoice({ getClock: () => programmeT | null, mute: () => sfx.isMuted(), onCaption, onLowerThird })
// The script may be the fight script (script.js) merged with the show script (show.js): one clock, negative before the bell.
//   v.load(script); each frame: v.tick();
// - starts a line when clock >= line.pt; skips lines > 1.0 s late (high priority gets more grace);
// - a big moment cancels a lower-priority line that is still talking;
// - delivery by intensity (rate/pitch/volume per speaker, text shaped for speech), best available voices;
// - server-made voices (clips.js, CONTRACT-V6 §2): Kokoro clips rendered on the VPS, played when the host has them;
// - "HD voices (beta)": Kokoro neural voices pre-rendered in a worker (neural.js); falls back per line to Web Speech.
// - per-speaker voice profiles (v2, additive; docs/voice-api.md): createVoice({ speakers: { hal: {...}, tessa: {...} } }).
//   A line whose `who` (or `speaker`) names a profile speaks with that profile's own Web Speech voice, pitch, rate and
//   volume, and captions with its name/colour. Without `speakers` everything behaves exactly as before (MMA).
import { SPEAKERS, prosody, shapeSpeech, estimateDur } from './script.js';
import { normProfile, profileProsody, profileDur } from './voice-profile.js';
import { createNeural, HD_KEY } from './neural.js';
import { createClips } from './clips.js';

/* ============================== voice ranking ============================== */
const MALE = ['Guy', 'Christopher', 'Eric', 'Andrew', 'Brian', 'Davis', 'Roger', 'Steffan', 'Tony', 'Jason', 'Ryan', 'Thomas', 'William', 'Liam', 'Connor', 'Mitchell', 'Prabhat', 'David', 'Mark', 'George', 'James', 'Daniel', 'Alex', 'Fred', 'Arthur', 'Oliver', 'Rishi', 'Aaron', 'Male'];
const FEMALE = ['Aria', 'Jenny', 'Michelle', 'Ava', 'Emma', 'Sonia', 'Libby', 'Maisie', 'Natasha', 'Clara', 'Molly', 'Ana', 'Zira', 'Hazel', 'Susan', 'Samantha', 'Karen', 'Moira', 'Tessa', 'Serena', 'Victoria', 'Martha', 'Catherine', 'Female'];
const has = (name, list) => list.some(n => new RegExp(`\\b${n}\\b`, 'i').test(name));
export function voiceGender(v) {
  const n = v.name || '';
  if (/Google UK English Male/i.test(n)) return 'm';
  if (/Google (UK|US) English( Female)?$/i.test(n) || /Google US English/i.test(n)) return 'f';
  const m = has(n, MALE), f = has(n, FEMALE);
  return m && !f ? 'm' : f && !m ? 'f' : null;
}
/** quality score: Edge neural ("Natural"/"Online") > Google UK/US > other network voices > local SAPI/macOS */
export function voiceScore(v) {
  if (!/^en/i.test(v.lang || '')) return -1;
  const n = v.name || '';
  let s = 0;
  if (/Natural|Online/i.test(n)) s += 100;
  else if (/Google UK English/i.test(n)) s += 60;
  else if (/Google US English/i.test(n)) s += 50;
  else if (!v.localService) s += 30;
  else if (/Microsoft/i.test(n)) s += 12;
  else s += 8;
  if (/en-(GB|US)/i.test(v.lang)) s += 4;
  if (/Multilingual/i.test(n)) s -= 2; // the multilingual neural voices are fine but drift on English names
  return s;
}
export function rankVoices(list) { return list.filter(v => voiceScore(v) >= 0).sort((a, b) => voiceScore(b) - voiceScore(a)); }
/** Rex (male, energetic), Nina (female), Vince (a different male, deep) */
export function pickVoices(list, prefer = {}) {
  const ranked = rankVoices(list);
  if (!ranked.length) return { rex: null, nina: null, vince: null };
  const byName = (n) => n && ranked.find(v => v.name === n);
  const rexOrder = ['Guy', 'Christopher', 'Eric', 'Andrew', 'Davis', 'Brian', 'Ryan', 'Thomas'];
  const vinceOrder = ['Ryan', 'Thomas', 'Roger', 'Steffan', 'Davis', 'Christopher', 'Brian', 'George', 'Daniel'];
  const ninaOrder = ['Aria', 'Jenny', 'Sonia', 'Libby', 'Ava', 'Emma', 'Michelle', 'Natasha'];
  const best = (order, g, avoid = [], fallback = null) => {
    const pool = ranked.filter(v => !avoid.includes(v));
    const top = pool.length ? voiceScore(pool[0]) : 0;
    // within the best quality tier, follow the preferred-name order; then any voice of that gender; then anything
    for (const tier of [top, -Infinity]) {
      const tierPool = pool.filter(v => voiceScore(v) >= tier - 5);
      for (const n of order) { const v = tierPool.find(v => has(v.name, [n])); if (v) return v; }
      const v = tierPool.find(v => voiceGender(v) === g); if (v) return v;
    }
    return fallback || pool[0] || ranked[0];
  };
  const rex = byName(prefer.rex) || best(rexOrder, 'm');
  const nina = byName(prefer.nina) || best(ninaOrder, 'f', [rex]);
  const vince = byName(prefer.vince) || best(vinceOrder, 'm', [rex, nina], rex); // no second male voice: Vince reuses Rex's, pitched down by prosody()
  return { rex, nina, vince };
}


/* ============================== per-speaker profiles (v2, additive) ============================== */
// pure helpers live in voice-profile.js (Node-safe, used by script builders for timing)
export { normProfile, profileProsody, profileDur };
/** pick one Web Speech voice per profile: preferred names, then gender, locale bonus; distinct voices while any are left.
 *  `taken` = voices to steer away from (e.g. MMA's booth) when an alternative of similar quality exists. */
export function pickProfileVoices(list, profiles, prefer = {}, taken = []) {
  const ranked = rankVoices(list), out = {};
  if (!ranked.length) { for (const k of Object.keys(profiles)) out[k] = null; return out; }
  const used = new Set(taken.filter(Boolean));
  const top = voiceScore(ranked[0]);
  for (const [k, p] of Object.entries(profiles)) {
    const exact = prefer[k] && ranked.find(v => v.name === prefer[k]);
    if (exact) { out[k] = exact; used.add(exact); continue; }
    const score = (v) => {
      let s = voiceScore(v);
      if (s < top - 25) s -= 40; // never trade a natural voice for a robotic SAPI one just to be different
      if (p.locale && (v.lang || '').toLowerCase() === p.locale.toLowerCase()) s += 8;
      else if (p.locale && (v.lang || '').slice(0, 2) === p.locale.slice(0, 2)) s += 1;
      const g = voiceGender(v);
      if (p.gender && g === p.gender) s += 12; else if (p.gender && g && g !== p.gender) s -= 30;
      const pi = p.prefer.findIndex(n => has(v.name, [n]));
      if (pi >= 0) s += 20 - Math.min(15, pi * 2);
      if (p.avoid.some(n => has(v.name, [n]))) s -= 25;
      if (used.has(v)) s -= 45; // distinct while possible
      return s;
    };
    let best = null, bs = -Infinity;
    for (const v of ranked) { const s = score(v); if (s > bs) { bs = s; best = v; } }
    out[k] = best; if (best) used.add(best);
  }
  return out;
}

/* ============================== the player ============================== */
/**
 * @param o.getClock   () => programme time in seconds (script `pt` clock) or null when commentary is paused
 * @param o.mute       boolean | () => boolean (muted: captions still run on estimated timing)
 * @param o.onCaption  (cap) => void  cap = { speaker, name, short, color, role, text, intensity, kind, priority, line } ; null clears
 * @param o.onLowerThird (info | null) => void  (walkout introductions: line.lower)
 * @param o.onLine     (line, info) => void  (debug/telemetry: info = { late, engine })
 * @param o.audioContext  optional shared AudioContext (for HD voices)
 * @param o.volume    optional number | () => number 0..1: scales Web Speech volume (v2 mixer)
 * @param o.speakers  optional { key: profile } (docs/voice-api.md): per-speaker voices for non-MMA booths
 */
export function createVoice(o = {}) {
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
  const isMuted = () => (typeof o.mute === 'function' ? !!o.mute() : !!o.mute);
  // optional volume scale 0..1 (v2 mixer: () => mixer.level('commentary')); absent = 1 (MMA unchanged)
  const volScale = () => { if (o.volume == null) return 1; try { const x = typeof o.volume === 'function' ? +o.volume() : +o.volume; return Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 1; } catch { return 1; } };
  let enabled = true, script = [], idx = 0, cur = null, gen = 0, lastClock = null, adhoc = [];
  let voices = { rex: null, nina: null, vince: null }, prefer = o.prefer || {};
  let drift = 0, meter = 0, meterT = performance.now(), scriptHD = true;
  let hdWanted = false; try { hdWanted = localStorage.getItem(HD_KEY) === '1'; } catch {}
  const hd = createNeural({ audioContext: o.audioContext, onStatus: (s) => o.onHdStatus && o.onHdStatus(s) });
  if (hdWanted) hd.enable();
  const clips = createClips();
  const stats = { clip: 0, hd: 0, webspeech: 0, caption: 0 };

  const profiles = {}; for (const [k, p] of Object.entries(o.speakers || {})) profiles[k] = normProfile(k, p);
  let hasProfiles = Object.keys(profiles).length > 0;
  let pvoices = {};
  const profileOf = (line) => (hasProfiles && line ? profiles[line.who] || profiles[line.speaker] || null : null);
  function refreshVoices() {
    if (!synth) return;
    voices = pickVoices(synth.getVoices(), prefer);
    // profiles steer away from MMA's Rex + Nina voices so each sport's booth sounds like itself
    if (hasProfiles) pvoices = pickProfileVoices(synth.getVoices(), profiles, prefer, o.avoidDefaultVoices === false ? [] : [voices.rex, voices.nina]);
  }
  if (synth) { refreshVoices(); synth.addEventListener?.('voiceschanged', refreshVoices); }

  function caption(line) {
    if (!o.onCaption) return;
    if (!line) return o.onCaption(null);
    const pf = profileOf(line), meta = pf ? { name: pf.name, short: pf.short, color: pf.color, role: pf.role, profile: pf.key } : SPEAKERS[line.speaker];
    o.onCaption({ speaker: line.speaker, ...meta, text: line.text, intensity: line.intensity, kind: line.kind, priority: line.priority, gfx: line.gfx, tag: line.tag, line });
  }
  /** show lines (show.js) carry lower-third changes for the walkout introductions: undefined = no change, null = clear */
  function lowerThird(line) { if (line && line.lower !== undefined && o.onLowerThird) o.onLowerThird(line.lower); }
  function end(my) {
    if (my !== gen || !cur) return;
    clearTimeout(cur.timer);
    const was = cur; cur = null;
    if (o.onLineEnd) o.onLineEnd(was.line);
  }
  function cancel() {
    gen++;
    if (cur) { clearTimeout(cur.timer); try { cur.hd?.stop(); } catch {} if (cur.ws && synth) { try { synth.cancel(); } catch {} } }
    cur = null;
  }
  /** start a line now; late = seconds behind its slot (used for catch-up) */
  function start(line, late = 0) {
    cancel();
    const my = gen, t0 = performance.now();
    const pf = profileOf(line);
    const est = (line.dur || (pf ? profileDur(line.say || line.text, pf, line.intensity, line.kind) : estimateDur(line.say || line.text, line.speaker, line.intensity, line.kind))) * 1000;
    cur = { line, t0, est, timer: 0, ws: false, hd: null, engine: 'caption' };
    caption(line);
    lowerThird(line);
    meter = Math.max(meter, line.intensity ?? 0);
    // catch-up: running late makes everyone talk a little quicker for a while
    drift = Math.max(drift * 0.6, Math.min(1, late));
    const rateBoost = 1 + Math.min(0.12, drift * 0.08);
    const hold = (ms) => { cur.timer = setTimeout(() => end(my), Math.max(300, ms)); };
    const fin = () => { if (my !== gen) return; const left = est * 0.7 - (performance.now() - t0); if (left > 60) hold(left); else end(my); };
    if (!enabled || isMuted()) { hold(est); report(line, late, 'caption'); return; }
    // 0) the server-made clip for this exact line (same speaker, words and speed), if the host had it
    if (clips.has(line.id)) {
      const h = clips.play(line, { onend: () => { if (my === gen) end(my); }, rateBoost });
      if (h) { cur.hd = h; cur.engine = 'clip'; cur.timer = setTimeout(() => end(my), h.duration * 1000 + 1500); report(line, late, 'clip'); return; }
    }
    // 1) HD (neural) if this line is rendered
    if (hdWanted && hd.ready && hd.has(line.id)) { // (scripts loaded with hd:false never render)
      const h = hd.play(line, { onend: () => { if (my === gen) end(my); }, rateBoost });
      if (h) { cur.hd = h; cur.engine = 'hd'; cur.timer = setTimeout(() => end(my), h.duration * 1000 + 1500); report(line, late, 'hd'); return; }
    }
    // 2) Web Speech
    if (synth && synth.getVoices().length) {
      try {
        const u = new SpeechSynthesisUtterance(line.say || shapeSpeech(line.text, line.intensity, line.kind, line.speaker));
        const v = (pf ? pvoices[pf.key] : null) || voices[line.speaker] || voices.rex; if (v) { u.voice = v; u.lang = v.lang; }
        const p = pf ? profileProsody(pf, line.intensity ?? 0.3, line.kind) : prosody(line.speaker, line.intensity ?? 0.3, line.kind);
        u.rate = Math.min(1.6, p.rate * rateBoost); u.pitch = p.pitch; u.volume = p.volume * volScale();
        u.onend = fin; u.onerror = fin;
        cur.ws = true; cur.engine = 'webspeech';
        // Chrome drops an utterance queued in the same tick as cancel(); give it a beat
        if (synth.speaking || synth.pending) { try { synth.cancel(); } catch {} setTimeout(() => { if (my === gen) synth.speak(u); }, 40); }
        else synth.speak(u);
        cur.timer = setTimeout(() => { if (my === gen) { try { synth.cancel(); } catch {} end(my); } }, est * 2.2 + 2500);
        report(line, late, 'webspeech');
        return;
      } catch {}
    }
    hold(est); report(line, late, 'caption');
  }
  function report(line, late, engine) { stats[engine] = (stats[engine] || 0) + 1; o.onLine && o.onLine(line, { late, engine }); }

  // how late a line may still start: the show lines say so themselves (up to the end of their segment)
  const graceFor = (l) => l.grace ?? (l.speaker === 'vince' ? 6 : l.priority >= 5 ? 3 : l.priority >= 3 ? 2 : 1.0);
  function seek(clock) {
    cancel(); caption(null);
    idx = 0; let lw; while (idx < script.length && script[idx].pt < clock - graceFor(script[idx])) { if (script[idx].lower !== undefined) lw = script[idx]; idx++; }
    if (lw) lowerThird(lw); // a late joiner gets the lower third the skipped lines left up
  }

  const api = {
    hd, clips, stats,
    /** load a new script (sorted by pt). Pre-renders HD audio from `fromPt` (default: the current clock). */
    /** opts.hd = false: Web Speech only for this script (e.g. a viewer who joined after the first bell,
     *  so the voices don't switch mid-fight when the HD renders catch up) */
    /** opts.clips = { season, cycle }: fetch the server-made clips for this bout (Web Speech for anything missing) */
    load(s, fromPt, opts = {}) {
      cancel(); caption(null);
      script = (s || []).slice().sort((a, b) => a.pt - b.pt);
      if (opts.clips) clips.load(script, opts.clips, fromPt); else clips.clear();
      idx = 0; lastClock = null; drift = 0; scriptHD = opts.hd !== false; api._prepped = false;
      if (hdWanted && scriptHD) hd.prepare(script, fromPt ?? (o.getClock?.() ?? -Infinity)); else hd.clear();
    },
    get script() { return script; },
    /** call every frame */
    tick() {
      const now = performance.now();
      meter = Math.max(0, meter - (now - meterT) / 1000 * 0.25); meterT = now; // the meter decays between lines
      if (hdWanted && scriptHD && hd.ready && !api._prepped) { api._prepped = true; hd.prepare(script, o.getClock?.() ?? -Infinity); }
      // muted mid-line: silence the audio, keep the caption up for the rest of its estimated time
      if (cur && cur.engine !== 'caption' && (!enabled || isMuted())) {
        const c = cur, my = gen; try { c.hd?.stop(); } catch {} if (c.ws && synth) { try { synth.cancel(); } catch {} }
        if (my === gen && cur === c) { gen++; const g2 = gen; c.engine = 'caption'; c.ws = false; c.hd = null; clearTimeout(c.timer); cur = c; c.timer = setTimeout(() => end(g2), Math.max(200, c.est - (now - c.t0))); }
      }
      const clock = o.getClock ? o.getClock() : null;
      clips.tick(clock);
      if (clock == null) { lastClock = null; return api.pumpAdhoc(); }
      if (lastClock == null || clock < lastClock - 0.25 || clock > lastClock + 2.5) seek(clock);
      lastClock = clock;
      while (idx < script.length && script[idx].pt <= clock) {
        const l = script[idx], late = clock - l.pt;
        if (late > graceFor(l)) { idx++; lowerThird(l); continue; } // too late: skip (its lower-third change still applies)
        if (cur) {
          const c = cur.line;
          const bigger = (l.priority ?? 0) >= 4 && (l.priority ?? 0) > (c.priority ?? 0);
          const urgent = (l.priority ?? 0) >= 3 && (c.priority ?? 0) <= 1 && late > 0.35;
          if (!(bigger || urgent)) break; // wait for the current line (re-checked next frame)
        }
        idx++; start(l, late); break;
      }
      if (!cur) api.pumpAdhoc();
    },
    /** ad-hoc lines outside the script (walkout, desk): { speaker, text, say?, intensity?, kind?, priority? } */
    say(line, { interrupt = false } = {}) {
      const L = { id: line.id || 'adhoc:' + Math.random().toString(36).slice(2), priority: 1, intensity: 0.4, kind: 'adhoc', ...line };
      const pf = profileOf(L);
      L.say = L.say || shapeSpeech(L.text, L.intensity, L.kind, pf ? (pf.style === 'announcer' ? 'vince' : pf.key) : L.speaker);
      L.dur = L.dur || (pf ? profileDur(L.say, pf, L.intensity, L.kind) : estimateDur(L.say, L.speaker, L.intensity, L.kind));
      if (interrupt) { adhoc = []; start(L); } else adhoc.push(L);
    },
    pumpAdhoc() { if (!cur && adhoc.length) start(adhoc.shift()); },
    clearAdhoc() { adhoc = []; },
    stop() { cancel(); adhoc = []; caption(null); },
    /** stop speaking but keep the script position */
    hush() { cancel(); caption(null); },
    setEnabled(v) { enabled = !!v; if (!enabled) cancel(); },
    get enabled() { return enabled; },
    unlock() { hd.unlock(); },
    /** HD voices (beta) toggle: persists; downloads the model on first enable */
    setHD(on) {
      hdWanted = !!on; try { localStorage.setItem(HD_KEY, hdWanted ? '1' : '0'); } catch {}
      if (hdWanted) { hd.enable(); api._prepped = false; } else hd.disable();
    },
    get hdOn() { return hdWanted; },
    get speaking() { return cur ? cur.line : null; },
    get engine() { return cur ? cur.engine : null; },
    /** 0..1 for an intensity meter (current line, decaying) */
    get intensity() { return meter; },
    get voices() { return hasProfiles ? { ...voices, ...pvoices } : voices; },
    /** v2 profiles: { key: normalised profile } (empty object without o.speakers) */
    get profiles() { return profiles; },
    /** add or replace profiles at run time (e.g. this match's coaches): { key: profile }; re-picks the voices */
    setSpeakers(map = {}) { for (const [k, p] of Object.entries(map)) { if (p) profiles[k] = normProfile(k, p); else delete profiles[k]; } hasProfiles = Object.keys(profiles).length > 0; refreshVoices(); },
    /** the profile a line would speak with (null = the MMA slots) */
    profileFor(line) { return profileOf(line); },
    listVoices() { return synth ? rankVoices(synth.getVoices()) : []; },
    setVoice(speaker, name) { prefer = { ...prefer, [speaker]: name }; refreshVoices(); },
  };
  try { if (typeof location !== 'undefined' && /[?&]voicelog=1/.test(location.search)) window.__aisVoice = api; } catch {}
  return api;
}
