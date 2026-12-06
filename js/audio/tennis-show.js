// AI SPORTS TENNIS show: the one object the tennis live page drives every frame (commentary voice + captions + SFX).
//
//   const show = createTennisShow({ sfx: createTennisSfx(), mute: () => bool, onCaption(cap|null), onLowerThird(info|null),
//                                   onReveal(line), mixer? (js/audio/mixer.js getMixer(): commentary mute + volume) });
//   show.load(md, opts)     // the slot's MatchData (tennis-script.js buildTennisScript opts); swaps after the current line
//                           // opts.rateAt(pt) (dev fast clock): programme seconds per wall second, scales line holds
//                           //   opts.sched = 2 (v2 days): backstage/desk/interviews; opts.ctx = career/coach context
//   show.at(pt, viewT?)     // every frame: pt = programme clock (s since the match start; v1 preview -210..-30, walkout
//                           //   -30..0, match 0..1080, post 1080..1230; v2: backstage -210..-120, desk -120..-30, walkout,
//                           //   match 0..960, post 960..1230); viewT = playback time the viewer shows (SFX follow it)
//   show.stop()
//   show.script / show.revealAt / show.replay (replayPlan) / show.reel (v2 post reel clips) / show.voice
//   show.sceneAt(pt) -> { name: 'backstage'|'tunnel'|'court'|'interview', side, shot, talk, setting } (v2: from the script)
// Captions: { speaker (voice slot), who ('hal'|'tessa'|'ump'|'vince'|'rep'|'player0'|...), name, short, color, role, text, ... }.
// Voices: every speaker has its own profile (tennis-voices.js); this match's coaches speak with their own voice notes
// (TSIM coach.voice) and the two robots get distinct pitches from their ids.
import { buildTennisScript, replayPlan, TENNIS_CAST, MATCH_SECS, MATCH_SECS_V2, hashStr } from './tennis-script.js';
import { createVoice } from './voice.js';
import { TENNIS_VOICES } from './tennis-voices.js';

export { buildTennisScript, replayPlan, TENNIS_CAST };

/** this match's speakers: the coaches' own voices, the robots' pitches */
export function matchSpeakers(md, ctx) {
  const out = {};
  const ids = md?.players || [];
  const p0 = 0.42 + (hashStr('pv:' + ids[0]) % 1000) / 1000 * 0.36;
  let p1 = 0.42 + (hashStr('pv:' + ids[1]) % 1000) / 1000 * 0.36;
  if (Math.abs(p1 - p0) < 0.12) p1 = p0 > 0.6 ? p0 - 0.15 : p0 + 0.15;
  out.player0 = { ...TENNIS_VOICES.player0, pitch: +p0.toFixed(2) };
  out.player1 = { ...TENNIS_VOICES.player1, pitch: +p1.toFixed(2) };
  for (const k of [0, 1]) {
    const c = ctx?.coaches?.[k], v = c?.voice, base = TENNIS_VOICES['coach' + k];
    if (!c) { out['coach' + k] = base; continue; }
    out['coach' + k] = { ...base, name: c.name, gender: v?.gender === 'm' || v?.gender === 'f' ? v.gender : base.gender, locale: v?.accent || base.locale,
      pitch: v?.pitch ?? base.pitch, rate: v?.rate ?? base.rate, prefer: [], excite: c.personality?.temper === 'fiery' ? 0.6 : c.personality?.temper === 'calm' ? 0.2 : 0.35 };
  }
  return out;
}

export function createTennisShow(o = {}) {
  let clock = null, script = [], pending = null, revealLine = null, revealed = false, plan = null, scenes = [], sched = 1;
  const sfx = o.sfx || null, mixer = o.mixer || null;
  const muted = () => { try { return (typeof o.mute === 'function' ? !!o.mute() : false) || (mixer ? mixer.muted('commentary') : false); } catch (e) { return false; } };
  const caption = (c) => {
    if (!c) { o.onCaption?.(null); return; }
    const who = c.line?.who, cast = who ? TENNIS_CAST[who] : null, cap = c.line?.cap;
    o.onCaption?.(cast ? { ...c, who, name: cap?.name || cast.name, short: cap?.name ? String(cap.name).toUpperCase() : cast.short, color: TENNIS_VOICES[who]?.color || cast.color, role: cap?.role || cast.role } : c);
  };
  const voice = createVoice({ getClock: () => clock, mute: muted, volume: mixer ? () => mixer.level('commentary') : undefined, speakers: TENNIS_VOICES,
    onCaption: caption, onLowerThird: o.onLowerThird, onLine: o.onLine });
  function apply(s) {
    script = s; revealLine = s.find(l => l.tag === 'reveal') || null;
    scenes = s.filter(l => l.scene).map(l => ({ pt: l.pt, ...l.scene }));
    voice.load(s, clock ?? undefined, { hd: false });
  }
  const api = {
    load(md, opts = {}) {
      sched = opts.sched === 2 ? 2 : 1;
      const s = buildTennisScript(md, opts);
      // dev fast clock: the programme runs faster than the wall clock (e.g. backstage 3x); shorten each line's hold and widen its start
      // grace (both in programme seconds) so the captions keep up instead of skipping most lines. Real-time schedules pass no rateAt (unchanged).
      if (typeof opts.rateAt === 'function') for (const L of s) { const r = +opts.rateAt(L.pt) || 1; if (r > 1.05) { if (L.dur) L.dur = +(L.dur / r).toFixed(2); const g = L.grace ?? (L.speaker === 'vince' ? 6 : L.priority >= 5 ? 3 : L.priority >= 3 ? 2 : 1); L.grace = +(g * r).toFixed(2); } }
      try { voice.setSpeakers?.(matchSpeakers(md, opts.ctx)); } catch (e) { /* defaults */ }
      // the walkout lower thirds clear when the match starts
      const first = s.find(l => l.pt >= 0); if (first && s.some(l => l.lower)) first.lower = null;
      plan = replayPlan(md, sched === 2 ? MATCH_SECS_V2 : MATCH_SECS);
      api.reel = s.reel || [];
      revealed = clock != null && !!s.find(l => l.tag === 'reveal' && clock > l.pt);
      sfx?.load?.(md);
      if (voice.speaking && clock != null) { pending = s; script = s; revealLine = s.find(l => l.tag === 'reveal') || null; scenes = s.filter(l => l.scene).map(l => ({ pt: l.pt, ...l.scene })); } else apply(s);
      return s;
    },
    at(t, viewT) {
      clock = t;
      if (pending && !voice.speaking) { const p = pending; pending = null; apply(p); }
      voice.tick();
      if (sfx?.at && viewT != null) sfx.at(viewT);
      if (revealLine && !revealed && t >= revealLine.pt) { revealed = true; try { o.onReveal?.(revealLine); } catch (e) { console.error('[tennis-show] onReveal', e); } }
    },
    /** v2: the scene the programme is on at pt (the last scene cue at or before pt; talk = who is speaking now) */
    sceneAt(pt) {
      let cur = null;
      for (const sc of scenes) { if (sc.pt <= pt + 0.05) cur = sc; else break; }
      if (!cur) return null;
      const sp = voice.speaking;
      const talk = sp?.scene && sp.scene.name === cur.name ? sp.scene.talk : null;
      const shot = sp?.scene && sp.scene.name === cur.name && sp.scene.side === cur.side ? sp.scene.shot : cur.shot;
      return { ...cur, talk, shot };
    },
    stop() { voice.stop(); try { sfx?.stop?.(); } catch (e) {} clock = null; pending = null; },
    get clock() { return clock; },
    get script() { return script; },
    get revealAt() { return revealLine ? revealLine.pt : null; },
    get revealed() { return revealed; },
    get replay() { return plan; },
    get sched() { return sched; },
    reel: [],
    voice, sfx,
  };
  return api;
}
