// Small DOM + formatting helpers shared by the site.
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** h('div.card#x', {attrs}, ...children) — tiny hyperscript. */
export function h(tag, attrs, ...kids) {
  const m = /^([a-z0-9]+)?((?:[.#][\w-]+)*)$/i.exec(tag) || [];
  const el = document.createElement(m[1] || 'div');
  (m[2] || '').replace(/([.#])([\w-]+)/g, (_, k, v) => { if (k === '.') el.classList.add(v); else el.id = v; });
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className += ' ' + v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const fmtInt = (n) => Math.round(n).toLocaleString('en-US');
export const fmtPts = (n) => (Math.abs(n) >= 100000 ? (n / 1000).toFixed(0) + 'K' : Math.round(n).toLocaleString('en-US'));
export const fmtVol = (n) => n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e5 ? 0 : 1) + 'K' : String(Math.round(n));
export function fmtClock(s) {
  s = Math.max(0, s);
  const m = Math.floor(s / 60), r = Math.floor(s % 60);
  return m + ':' + String(r).padStart(2, '0');
}
export const fmtCents = (p) => Math.round(p * 100) + '¢';
export const fmtPct = (p) => (p < 0.01 ? '<1' : p > 0.99 ? '>99' : Math.round(p * 100)) + '%';
export function fmtTime(ms) {
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
export function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export function rng(seed) { let a = typeof seed === 'number' ? seed >>> 0 : hashStr(String(seed)); return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const pick = (arr, r = Math.random) => arr[Math.floor(r() * arr.length)];

export const STYLE_LABEL = {
  muay_thai: 'Muay Thai', boxer: 'Boxer', wrestler: 'Wrestler', bjj: 'Jiu-Jitsu', kickboxer: 'Kickboxer',
  brawler: 'Brawler', counter_striker: 'Counter Striker', pressure: 'Pressure Fighter', kung_fu: 'Kung Fu',
};
export const TECH_LABEL = {
  jab: 'jab', cross: 'cross', hook: 'left hook', rear_hook: 'right hook', uppercut: 'uppercut', overhand: 'overhand right',
  superman_punch: 'superman punch', spinning_backfist: 'spinning backfist', teep: 'teep', leg_kick: 'leg kick', calf_kick: 'calf kick',
  body_kick: 'body kick', head_kick: 'head kick', spinning_back_kick: 'spinning back kick', knee: 'knee', flying_knee: 'flying knee',
  elbow: 'elbow', gnp_punch: 'ground strike', gnp_elbow: 'ground elbow', clinch_entry: 'clinch', double_leg: 'double leg',
  single_leg: 'single leg', body_lock_trip: 'body-lock trip', hip_throw: 'hip throw', sweep: 'sweep', stand_up: 'stand-up',
  guillotine: 'guillotine', arm_triangle: 'arm triangle', rear_naked_choke: 'rear-naked choke', armbar: 'armbar', triangle: 'triangle choke',
  kimura: 'kimura', feint: 'feint', taunt: 'taunt',
  palm_strike: 'palm strike', side_kick: 'side kick', axe_kick: 'axe kick', spinning_hook_kick: 'spinning hook kick', crane_kick: 'crane kick',
  tornado_kick: 'tornado kick', cage_kick: 'cage kick', backflip: 'backflip', somersault_kick: 'somersault kick', gnp_hammerfist: 'hammerfist', gnp_body: 'body shot',
  upkick: 'upkick', pass_guard: 'guard pass', take_back: 'back take', bridge_escape: 'bridge',
};
export const SPECTACULAR = ['tornado_kick', 'spinning_hook_kick', 'cage_kick', 'backflip', 'crane_kick', 'flying_knee', 'spinning_back_kick', 'axe_kick', 'spinning_backfist', 'superman_punch', 'somersault_kick'];
export const ATTR_LABEL = { power: 'Power', speed: 'Speed', stamina: 'Cardio', chin: 'Chin', reach: 'Reach', striking: 'Striking', kicking: 'Kicking', clinch: 'Clinch', wrestling: 'Wrestling', grappling: 'Grappling', subDefence: 'Sub defence', footwork: 'Footwork', fightIQ: 'Fight IQ', composure: 'Composure', aggression: 'Aggression', heart: 'Heart' };
export const CAMP_LABEL = {
  takedown_defence: 'Takedown defence', leg_kick_checks: 'Leg-kick checks', cardio: 'Cardio', power: 'Power', kicks: 'Kicks', grappling: 'Grappling', chin: 'Chin & neck',
  head_kick_defence: 'Head-kick defence', head_movement: 'Head movement', footwork: 'Footwork', sub_defence: 'Submission defence', wrestling: 'Wrestling', striking: 'Striking',
  clinch: 'Clinch work', counters: 'Counter-striking', ground_and_pound: 'Ground and pound', composure: 'Composure', speed: 'Speed', boxing: 'Boxing', defence: 'Defence', recovery: 'Recovery',
};
export const campLabel = (f) => CAMP_LABEL[f] || cap(String(f || '').replace(/_/g, ' '));
/** A memory-driven agent thought (references past fights or a dossier)? */
export const isMemoryThought = (e) => !!(e && (e.memory || e.kind === 'memory' || /\b(last time|last fight|our last|last meeting|remember|we met|previous|rematch|scouted|dossier|my camp|in camp|history says|he always|every time)\b/i.test(e.text || '')));
export const techName = (t) => TECH_LABEL[t] || String(t || '').replace(/_/g, ' ');
export const METHOD_LABEL = { KO: 'KO', TKO: 'TKO', SUB: 'Submission', DEC: 'Decision', SPLIT: 'Split decision', DRAW: 'Draw' };

export function heightFor(f) {
  const base = { light: 72, medium: 74, heavy: 76 }[f.look?.build] ?? 74;
  const inches = base + Math.round(((f.attrs?.reach ?? 60) - 50) / 16);
  return { inches, label: `${Math.floor(inches / 12)}'${inches % 12}"`, cm: Math.round(inches * 2.54) };
}
export function reachFor(f) { const inches = Math.round(64 + (f.attrs?.reach ?? 60) * 0.18); return { inches, label: inches + '"' }; }
export function displayName(f) { return f.first ? `${f.first} “${f.nickname}” ${cap(f.name)}` : f.name; }
export const cap = (s) => String(s || '').toLowerCase().replace(/(^|[\s-])\w/g, m => m.toUpperCase());
export function recordStr(f) { const r = f.record || {}; return `${r.w ?? 0}-${r.l ?? 0}${r.d ? '-' + r.d : ''}`; }

export function toast(title, body = '', kind = 'info', ms = 3800) {
  const root = document.getElementById('toasts'); if (!root) return;
  const t = h('div.toast.' + kind, h('div.t-ico', kind === 'ok' ? '✓' : kind === 'bad' ? '!' : 'i'), h('div', h('b', title), body ? h('span', body) : null));
  root.append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 400); }, ms);
}

/** SVG sparkline path for values 0..1 */
export function sparkPath(vals, w, hgt, pad = 2) {
  if (!vals.length) return '';
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < 0.02) { const m = (hi + lo) / 2; lo = m - 0.01; hi = m + 0.01; }
  return vals.map((v, i) => {
    const x = (i / (vals.length - 1 || 1)) * w;
    const y = pad + (1 - (v - lo) / (hi - lo)) * (hgt - pad * 2);
    return (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
  }).join(' ');
}

export const ICON = {
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  bolt: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13 2 4 14h6l-1 8 9-12h-6z"/></svg>',
  chip: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 6-7"/></svg>',
  cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2 4 5v7c0 5 3.5 8.5 8 10 4.5-1.5 8-5 8-10V5z"/><path d="m9 12 2 2 4-4"/></svg>',
  trophy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg>',
  tape: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6h16M4 12h16M4 18h16"/><path d="M12 3v18"/></svg>',
  vol: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>',
  mute: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="m16 9 6 6M22 9l-6 6"/></svg>',
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4"/></svg>',
  micoff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4M3 3l18 18"/></svg>',
  cam: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 7l-7 5 7 5z"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>',
  theatre: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="6" width="20" height="12" rx="2"/></svg>',
  full: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/></svg>',
  brain: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 3a3 3 0 0 0-3 3 3 3 0 0 0-3 3c0 1.2.7 2.2 1.6 2.7A3 3 0 0 0 6 17a3 3 0 0 0 6 1V5a2 2 0 0 0-3-2zM15 3a3 3 0 0 1 3 3 3 3 0 0 1 3 3c0 1.2-.7 2.2-1.6 2.7A3 3 0 0 1 18 17a3 3 0 0 1-6 1"/></svg>',
  belt: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M2 9h4l2-2h8l2 2h4v6h-4l-2 2H8l-2-2H2z" opacity=".35"/><circle cx="12" cy="12" r="4.2"/></svg>',
};

/** A fighter colour that reads on a dark background (some primaries are near-black). */
export function teamColor(f) {
  const L = f?.look || {};
  const lum = (c) => { c = String(c || '#888').replace('#', ''); if (c.length === 3) c = c.split('').map(x => x + x).join(''); const n = parseInt(c, 16) || 0; return (0.2126 * (n >> 16 & 255) + 0.7152 * (n >> 8 & 255) + 0.0722 * (n & 255)) / 255; };
  for (const c of [L.primary, L.secondary, L.accent]) if (c && lum(c) > 0.18) return c;
  return L.accent || '#8a97b2';
}
