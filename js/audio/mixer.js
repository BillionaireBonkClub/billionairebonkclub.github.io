// AI SPORTS audio mixer (v2, TSHOW; reusable by every sport). Docs: docs/voice-api.md "Mixer".
//
//   import { getMixer, mountMixer, CHANNELS } from '/js/audio/mixer.js';
//   const mixer = getMixer();                 // one shared mixer per page (settings persisted in localStorage)
//   mixer.node('game')  / mixer.node('crowd') // a WebAudio GainNode (in js/audio/sfx.js's AudioContext) -> destination;
//                                             //   connect your channel's output to it (null until audio is unlocked)
//   createVoice({ mute: () => mixer.muted('commentary'), volume: () => mixer.level('commentary') })   // speech
//   mixer.level(ch) -> 0..1 effective (channel vol x master vol, 0 when the channel, master or the site mute is on)
//   mixer.muted(ch) -> boolean (effective)
//   mixer.get(ch) -> { vol, muted } (the channel's own setting) ; mixer.set(ch, { vol?, muted? })
//   mixer.master -> { vol, muted } (muted = the site's global mute, js/audio/sfx.js) ; mixer.setMaster({ vol?, muted? })
//   mixer.on(fn) -> off()                     // any change (fn(mixer))
//   mountMixer(el, { label })                 // the compact control (a button + popover with 3 sliders + mutes + master)
//
// Channels: 'commentary' (all talk: booth, umpire, announcer, interviews), 'crowd' (crowd bed, applause, oohs, roars),
// 'game' (racket, ball, net, line calls, robot impacts...). The site's existing global mute (sfx.js) stays the master.
import * as sfx from './sfx.js';

export const CHANNELS = ['commentary', 'crowd', 'game'];
export const LABELS = { commentary: 'Commentary', crowd: 'Crowd', game: 'Game sounds', master: 'Master' };
const KEY = 'ais.mixer.v1';
const clamp01 = (x) => (Number.isFinite(+x) ? Math.max(0, Math.min(1, +x)) : 1);

function load() {
  const d = { master: 1, commentary: { vol: 1, muted: false }, crowd: { vol: 0.85, muted: false }, game: { vol: 1, muted: false } };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && typeof s === 'object') {
      if (s.master != null) d.master = clamp01(s.master);
      for (const c of CHANNELS) if (s[c]) d[c] = { vol: clamp01(s[c].vol ?? d[c].vol), muted: !!s[c].muted };
    }
  } catch { /* private mode / bad JSON: defaults */ }
  return d;
}

let single = null;
export function getMixer() {
  if (single) return single;
  const st = load();
  const subs = new Set();
  const nodes = new Map(); // ch -> { ctx, g }
  const globalMuted = () => { try { return sfx.isMuted(); } catch { return false; } };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };
  const level = (ch) => {
    if (globalMuted()) return 0;
    const c = st[ch]; if (!c) return st.master;
    return c.muted ? 0 : c.vol * st.master;
  };
  function apply() {
    for (const [ch, n] of nodes) { try { n.g.gain.setTargetAtTime(level(ch), n.ctx.currentTime, 0.04); } catch {} }
    for (const f of [...subs]) { try { f(api); } catch (e) { console.warn('[mixer] listener', e); } }
  }
  try { sfx.onMute(() => apply()); } catch {}
  const api = {
    channels: CHANNELS,
    get(ch) { return { ...st[ch] }; },
    set(ch, p = {}) {
      if (!st[ch]) return;
      if (p.vol != null) st[ch].vol = clamp01(p.vol);
      if (p.muted != null) st[ch].muted = !!p.muted;
      save(); apply();
    },
    toggle(ch) { api.set(ch, { muted: !st[ch].muted }); },
    get master() { return { vol: st.master, muted: globalMuted() }; },
    setMaster(p = {}) {
      if (p.vol != null) { st.master = clamp01(p.vol); save(); }
      if (p.muted != null && p.muted !== globalMuted()) { try { sfx.setMuted(!!p.muted); } catch {} return; } // sfx.onMute -> apply()
      apply();
    },
    level,
    muted: (ch) => level(ch) <= 0.0001,
    /** the channel's GainNode (created lazily in the shared AudioContext; null before audio is unlocked) */
    node(ch) {
      let ctx = null; try { ctx = sfx.context(); } catch {}
      if (!ctx || ctx.state === 'closed') return null;
      const n = nodes.get(ch);
      if (n && n.ctx === ctx) return n.g;
      const g = ctx.createGain(); g.gain.value = level(ch); g.connect(ctx.destination);
      nodes.set(ch, { ctx, g });
      return g;
    },
    /** test hook: the gain values the nodes are heading to */
    gains() { const o = {}; for (const [ch, n] of nodes) o[ch] = +n.g.gain.value.toFixed(3); for (const c of CHANNELS) if (!(c in o)) o[c] = null; return o; },
    on(f) { subs.add(f); return () => subs.delete(f); },
  };
  single = api;
  try { window.__aisMixer = api; } catch {}
  return api;
}

const SPK = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
const SPK_OFF = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9l6 6M22 9l-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

/** the compact mixer control. Returns { el, close(), destroy() } */
export function mountMixer(host, o = {}) {
  const m = getMixer();
  const wrap = document.createElement('div');
  wrap.className = 'mixer';
  wrap.innerHTML = `<button type="button" class="mx-btn" aria-haspopup="true" aria-expanded="false" title="Sound mixer">${SPK}<span>${o.label || 'Mix'}</span></button>
    <div class="mx-pop" role="dialog" aria-label="Sound mixer" hidden>
      ${['master', ...CHANNELS].map(ch => `<div class="mx-row" data-ch="${ch}"><button type="button" class="mx-mute" data-ch="${ch}" aria-pressed="false" title="Mute ${LABELS[ch]}"></button><label for="mx-${ch}">${LABELS[ch]}</label><input id="mx-${ch}" class="mx-vol" data-ch="${ch}" type="range" min="0" max="100" step="1" aria-label="${LABELS[ch]} volume"></div>`).join('')}
      <div class="mx-ft">Master mute = the site's sound switch.</div>
    </div>`;
  host.append(wrap);
  const btn = wrap.querySelector('.mx-btn'), pop = wrap.querySelector('.mx-pop');
  function render() {
    for (const row of wrap.querySelectorAll('.mx-row')) {
      const ch = row.dataset.ch, s = ch === 'master' ? m.master : m.get(ch);
      const mute = row.querySelector('.mx-mute'), vol = row.querySelector('.mx-vol');
      mute.innerHTML = s.muted ? SPK_OFF : SPK; mute.setAttribute('aria-pressed', String(!!s.muted)); row.classList.toggle('off', !!s.muted);
      const v = Math.round(s.vol * 100); if (document.activeElement !== vol) vol.value = String(v);
    }
    const any = m.master.muted || CHANNELS.some(c => m.get(c).muted);
    btn.classList.toggle('some-off', any); btn.classList.toggle('all-off', m.master.muted);
    btn.querySelector('svg').outerHTML = m.master.muted ? SPK_OFF : SPK;
  }
  const open = (v) => { pop.hidden = !v; btn.setAttribute('aria-expanded', String(v)); };
  btn.addEventListener('click', (e) => { e.stopPropagation(); open(pop.hidden); });
  wrap.addEventListener('click', (e) => {
    const b = e.target.closest('.mx-mute'); if (!b) return;
    const ch = b.dataset.ch;
    if (ch === 'master') m.setMaster({ muted: !m.master.muted }); else m.toggle(ch);
    try { sfx.unlock(); } catch {}
  });
  wrap.addEventListener('input', (e) => {
    const r = e.target.closest('.mx-vol'); if (!r) return;
    const ch = r.dataset.ch, v = +r.value / 100;
    if (ch === 'master') m.setMaster({ vol: v }); else m.set(ch, { vol: v, ...(v > 0 && m.get(ch).muted ? { muted: false } : {}) });
  });
  const outside = (e) => { if (!wrap.contains(e.target)) open(false); };
  const esc = (e) => { if (e.key === 'Escape') open(false); };
  document.addEventListener('pointerdown', outside); document.addEventListener('keydown', esc);
  const off = m.on(render);
  render();
  return { el: wrap, close: () => open(false), destroy() { off(); document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', esc); wrap.remove(); } };
}
