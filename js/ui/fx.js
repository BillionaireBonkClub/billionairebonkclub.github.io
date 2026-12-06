// Shared motion helpers (BRAND v2 premium look). Tiny, no dependencies, and every one of them respects
// prefers-reduced-motion. Any page / sport can import them.
//   countUp(el, to, { from, dur, fmt })   numbers that count up (fmt: n -> string)
//   autoCount(root)                       every [data-count] inside root counts up to its value once it is on screen
//   flashChange(el, newText)              set text; if the number went up/down, flash .odds-up / .odds-down (css/base.css)
//   tilt(el)                              a subtle pointer-follow light on a card (sets --mx / --my), desktop only
//   enhance(root)                         count up the headline numbers of a freshly mounted page (KPIs, ranks)
export const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const num = (s) => { const v = parseFloat(String(s).replace(/[^0-9.+-]/g, '')); return Number.isFinite(v) ? v : null; };
const defFmt = (n, dec) => n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });

export function countUp(el, to, { from = 0, dur = 900, fmt = null, dec = null } = {}) {
  if (!el) return;
  const d = dec ?? (Number.isInteger(to) ? 0 : 1);
  const f = fmt || ((n) => defFmt(n, d));
  if (reduced() || !Number.isFinite(to)) { el.textContent = Number.isFinite(to) ? f(to) : el.textContent; return; }
  const t0 = performance.now();
  let wrote = null;
  const step = (now) => {
    if (wrote != null && el.textContent !== wrote) return;   // the page wrote a newer value itself: stop, never overwrite it
    const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    el.textContent = wrote = f(from + (to - from) * e);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

let io = null;
export function autoCount(root = document) {
  const els = root.querySelectorAll('[data-count]:not([data-counted])');
  if (!els.length) return;
  if (!io && typeof IntersectionObserver === 'function') {
    io = new IntersectionObserver((ents) => {
      for (const e of ents) if (e.isIntersecting) {
        io.unobserve(e.target);
        const el = e.target, to = +el.dataset.count;
        const dec = el.dataset.dec != null ? +el.dataset.dec : null;
        const pre = el.dataset.pre || '', suf = el.dataset.suf || '';
        countUp(el, to, { dur: +(el.dataset.dur || 900), dec, fmt: (n) => pre + defFmt(n, dec ?? (Number.isInteger(to) ? 0 : 1)) + suf });
      }
    }, { threshold: 0.2 });
  }
  for (const el of els) { el.dataset.counted = '1'; if (io) io.observe(el); }
}

export function flashChange(el, text) {
  if (!el || el.textContent === text) return false;
  const a = num(el.textContent), b = num(text);
  el.textContent = text;
  if (a == null || b == null || a === b || reduced()) return true;
  el.classList.remove('odds-up', 'odds-down'); void el.offsetWidth;
  el.classList.add(b > a ? 'odds-up' : 'odds-down');
  clearTimeout(el._fxT); el._fxT = setTimeout(() => el.classList.remove('odds-up', 'odds-down'), 950);
  return true;
}

export function tilt(el) {
  if (!el || reduced() || matchMedia('(pointer: coarse)').matches) return;
  el.addEventListener('pointermove', (e) => {
    const r = el.getBoundingClientRect();
    el.style.setProperty('--mx', ((e.clientX - r.left) / r.width * 100).toFixed(1) + '%');
    el.style.setProperty('--my', ((e.clientY - r.top) / r.height * 100).toFixed(1) + '%');
  });
}

/** count up the big numbers a page just rendered (any sport's page: .kpi values, rank / record headlines).
 *  Only plain numbers ("12,345", "#3", "+1,200", "64%") animate; each element once. */
const ENHANCE = '.kpi b, .kpi .kv, .lby-r, .rkc-n.num, [data-countup]';
export function enhance(root) {
  if (!root || reduced()) return;
  for (const el of root.querySelectorAll(ENHANCE)) {
    if (el.dataset.counted || el.children.length) continue;
    const m = /^([#+]?)(-?[\d,]+(?:\.\d+)?)([%]?)$/.exec(el.textContent.trim());
    if (!m) continue;
    const to = parseFloat(m[2].replace(/,/g, '')); if (!Number.isFinite(to) || Math.abs(to) < 2) continue;
    el.dataset.counted = '1';
    const dec = (m[2].split('.')[1] || '').length;
    countUp(el, to, { dur: 850, fmt: (n) => m[1] + n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: m[2].includes(',') }) + m[3] });
  }
}

/** one delegated listener: the hovered .card gets a soft light that follows the cursor (css --mx/--my + .lit).
 *  Desktop pointers only; nothing on touch or with reduced motion. */
let lightOn = false;
export function cardLight() {
  if (lightOn || reduced() || matchMedia('(pointer: coarse)').matches) return;
  lightOn = true;
  let cur = null, raf = 0, ev = null;
  addEventListener('pointermove', (e) => {
    ev = e; if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const c = ev.target?.closest?.('.card');
      if (c !== cur) { cur?.classList.remove('lit'); cur = c; cur?.classList.add('lit'); }
      if (!c) return;
      const r = c.getBoundingClientRect();
      c.style.setProperty('--mx', (ev.clientX - r.left).toFixed(0) + 'px');
      c.style.setProperty('--my', (ev.clientY - r.top).toFixed(0) + 'px');
    });
  }, { passive: true });
}
