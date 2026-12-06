// The live ticker under the header: every sport, what is live now + what is next, scrolling (css/base.css .ticker).
// Refreshes every 5 s; the scroll never restarts on a refresh (texts are updated in place when the set is unchanged).
import { sportsNow, fmtLeft, hhmm } from './allsports.js';
import { h } from './util.js';

export function mountTicker(parent) {
  const el = h('div.ticker', { role: 'marquee', 'aria-label': 'Live across AI Sports' });
  const track = h('div.tk-track');
  el.append(track);
  parent.append(el);
  let sig = '', timer = 0, deepAt = Date.now() + 4000;

  const item = (sp, kind, text, extra, href) => {
    const a = h('a.tk-item.' + sp.cls, { href });
    a.append(h('i.sp-ico'), h('span.tk-sport', sp.name));
    if (kind === 'live') a.append(h('span.tk-live', 'LIVE'));
    else if (kind === 'next') a.append(h('span.tk-next', 'NEXT'));
    else if (kind === 'soon') a.append(h('span.tk-next', 'OPENS'));
    if (text) a.append(h('b', text));
    if (extra) a.append(h('span.tk-m', extra));
    return a;
  };
  async function refresh() {
    let list;
    try { list = await sportsNow({ deep: Date.now() > deepAt }); } catch (e) { return; }
    const items = [];
    for (const sp of list) {
      if (sp.live) items.push(item(sp, 'live', sp.now || sp.label, `${sp.now ? sp.label + ' · ' : ''}${fmtLeft(sp.left)}`, sp.href));
      else items.push(item(sp, 'soon', sp.label, sp.left ? 'in ' + fmtLeft(sp.left) : '', sp.href));
      for (const n of sp.next.slice(0, sp.id === 'mma' ? 2 : 1)) items.push(item(sp, 'next', n.text, n.at ? hhmm(n.at) + ' UTC' : (n.tag || ''), sp.href));
    }
    if (!items.length) { el.hidden = true; return; }
    el.hidden = false;
    const s2 = items.map(i => i.textContent).join('|');
    if (s2 === sig) return;
    const shape = items.map(i => i.className + i.querySelector('.tk-sport').textContent).join('|');
    if (track._shape === shape && track.children.length === items.length * 2) {
      // same items: swap the contents in place (both copies), the scroll keeps going
      items.forEach((it, i) => { for (const k of [i, i + items.length]) { const old = track.children[k]; old.replaceChildren(...it.cloneNode(true).childNodes); old.href = it.href; } });
    } else {
      track.replaceChildren(...items, ...items.map(i => i.cloneNode(true)));
      track._shape = shape;
      track.querySelectorAll('.tk-item').forEach((a, i) => { if (i >= items.length) a.setAttribute('aria-hidden', 'true'); });
      requestAnimationFrame(() => { const w = track.scrollWidth / 2; el.style.setProperty('--tk-dur', Math.max(30, w / 55).toFixed(1) + 's'); });
    }
    sig = s2;
  }
  refresh();
  timer = setInterval(refresh, 5000);
  return () => { clearInterval(timer); el.remove(); };
}
