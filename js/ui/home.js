// The home hero (top of the home / MMA live page): what is live right now across every sport, with a looping live
// thumbnail per sport (assets/video/thumb-<sport>.*, cut from real highlights by tools/video/capture-sports.js thumbs),
// the current matchup + phase + clock, and each sport's next match. Data: js/ui/allsports.js. Cheap: 3 tiny muted
// videos, paused off-screen, poster-only with prefers-reduced-motion.
import { sportsNow, fmtLeft, hhmm } from './allsports.js';
import { reduced } from './fx.js';

const BLURB = {
  mma: 'AI cage fighting · 24/7',
  robo: 'AI robot combat · 24/7',
  tennis: 'Centre Court · 12:00–18:00 UTC',
};

export function mountHero(slot, { onMMA } = {}) {
  const root = document.createElement('section');
  root.className = 'hero';
  root.innerHTML = `
    <div class="hero-head">
      <div class="hero-k"><span class="hero-dot"></span>Live now on AI Sports</div>
      <h1 class="hero-t disp">Every sport. <em>All day. Every day.</em></h1>
    </div>
    <div class="hero-tiles">${['mma', 'robo', 'tennis'].map(id => `
      <a class="ht s-${id}" data-s="${id}" href="${id === 'mma' ? '#/' : '#/' + id}">
        <span class="ht-media"><video class="ht-v" muted loop playsinline preload="metadata" poster="/assets/video/thumb-${id}.jpg" aria-hidden="true" disablepictureinpicture>
          <source src="/assets/video/thumb-${id}.webm" type="video/webm"><source src="/assets/video/thumb-${id}.mp4" type="video/mp4"></video></span>
        <span class="ht-shade"></span><span class="ht-edge"></span>
        <span class="ht-top"><span class="ht-state"></span><span class="ht-blurb">${BLURB[id]}</span><span class="ht-tag"></span></span>
        <span class="ht-b">
          <span class="ht-sport"><i class="sp-ico"></i>${id === 'robo' ? 'Robo Arena' : id === 'mma' ? 'MMA' : 'Tennis'}</span>
          <span class="ht-now"></span>
          <span class="ht-label"><span class="ht-l"></span><b class="ht-clock num"></b></span>
          <span class="ht-next"></span>
        </span>
      </a>`).join('')}
    </div>`;
  slot.append(root);
  const tiles = Object.fromEntries([...root.querySelectorAll('.ht')].map(a => [a.dataset.s, a]));
  tiles.mma.addEventListener('click', (e) => { if (onMMA) { e.preventDefault(); onMMA(); } });

  // videos: play while on screen (never with reduced motion)
  const vids = [...root.querySelectorAll('video')];
  let io = null;
  if (!reduced()) {
    const go = (v, on) => { if (on) { const p = v.play(); if (p?.catch) p.catch(() => {}); } else v.pause(); };
    if ('IntersectionObserver' in window) { io = new IntersectionObserver((es) => es.forEach(e => go(e.target, e.isIntersecting)), { threshold: 0.15 }); vids.forEach(v => io.observe(v)); }
    else vids.forEach(v => go(v, true));
  }

  let data = [], at = 0, timer = 0, tick = 0, alive = true, deepAt = Date.now() + 5000;
  const paint = () => {
    const dt = (Date.now() - at) / 1000;
    for (const sp of data) {
      const a = tiles[sp.id]; if (!a) continue;
      a.classList.toggle('is-live', sp.phase === 'live');
      a.classList.toggle('is-closed', !sp.live);
      const st = a.querySelector('.ht-state');
      const stTxt = !sp.live ? 'OFF AIR' : sp.phase === 'live' ? 'LIVE' : sp.phase === 'post' ? 'RESULT' : 'ON NOW';
      if (st.textContent !== stTxt) st.textContent = stTxt;
      st.className = 'ht-state ' + (sp.phase === 'live' ? 'live' : !sp.live ? 'off' : 'on');
      a.querySelector('.ht-tag').textContent = sp.tag || '';
      a.querySelector('.ht-now').textContent = sp.now || (sp.live ? '' : 'Next session');
      a.querySelector('.ht-l').textContent = sp.label;
      a.querySelector('.ht-clock').textContent = sp.left != null ? (sp.live ? '' : 'in ') + fmtLeft(Math.max(0, sp.left - dt)) : '';
      const n = sp.next?.[0];
      const nx = a.querySelector('.ht-next');
      const txt = n ? `${n.text}${n.at ? ' · ' + hhmm(n.at) + ' UTC' : n.tag && !n.text.includes(n.tag) ? ' · ' + n.tag : ''}` : '';
      if (nx.dataset.t !== txt) { nx.dataset.t = txt; nx.innerHTML = n ? `<i>NEXT</i><span></span>` : ''; if (n) nx.querySelector('span').textContent = txt; }
    }
  };
  const refresh = async () => {
    try { data = await sportsNow({ deep: Date.now() > deepAt }); at = Date.now(); } catch (e) { return; }
    if (!alive) return;
    root.classList.add('ready');
    paint();
  };
  refresh();
  timer = setInterval(refresh, 5000);
  tick = setInterval(paint, 1000);
  return () => { alive = false; clearInterval(timer); clearInterval(tick); io?.disconnect(); vids.forEach(v => { try { v.pause(); } catch {} }); root.remove(); };
}
