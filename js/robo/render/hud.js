// ROBO ARENA render: broadcast HUD (DOM overlay). Stateless per frame: everything is derived from
// (MatchData, t): clock, health bars per robot/team, the 10-count, event banners, hazard warnings.
import { hpAt, eventIndexAfter, hazardStateAt } from './match.js';

const CSS = `
.rh{position:absolute;inset:0;pointer-events:none;font-family:"Bahnschrift SemiBold Condensed","Bahnschrift","Barlow Condensed","Arial Narrow",Impact,sans-serif;color:#eef0f2;letter-spacing:.04em;text-transform:uppercase;overflow:hidden}
.rh *{box-sizing:border-box}
.rh-top{position:absolute;top:14px;left:50%;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:3px}
.rh-clock{min-width:118px;text-align:center;font-size:34px;line-height:1;padding:6px 16px 5px;background:linear-gradient(#17191d,#0b0c0e);border:1px solid #3a3d44;border-bottom:3px solid #f2b705;box-shadow:0 4px 18px rgba(0,0,0,.6);font-variant-numeric:tabular-nums}
.rh-clock.late{color:#ff5a3c}
.rh-sub{font-size:11px;letter-spacing:.22em;color:#aab0b8;background:rgba(0,0,0,.55);padding:2px 8px}
.rh-side{position:absolute;top:14px;display:flex;flex-direction:column;gap:6px;width:min(330px,30vw)}
.rh-side.l{left:14px}.rh-side.r{right:14px;align-items:flex-end}
.rh-card{position:relative;width:100%;background:linear-gradient(100deg,rgba(14,15,18,.92),rgba(14,15,18,.78));border:1px solid #2c2f35;padding:6px 10px 7px 14px;box-shadow:0 4px 16px rgba(0,0,0,.5)}
.rh-side.r .rh-card{padding:6px 14px 7px 10px;text-align:right}
.rh-card::before{content:"";position:absolute;top:0;bottom:0;width:6px;background:var(--c)}
.rh-side.l .rh-card::before{left:0}.rh-side.r .rh-card::before{right:0}
.rh-name{font-size:19px;line-height:1.05;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rh-nick{font-size:10px;color:#9aa1aa;letter-spacing:.16em;margin-top:1px}
.rh-bar{position:relative;height:9px;margin-top:5px;background:#1d1f23;border:1px solid #33363c;overflow:hidden}
.rh-fill{position:absolute;top:0;bottom:0;left:0;background:linear-gradient(#ffe066,#f2b705 55%,#c98a00);transition:width .25s linear}
.rh-side.r .rh-fill{left:auto;right:0}
.rh-fill.mid{background:linear-gradient(#ffb066,#ff7a1a 55%,#c24a00)}.rh-fill.low{background:linear-gradient(#ff7a6a,#e0281a 55%,#8a1008)}
.rh-ghost{position:absolute;top:0;bottom:0;left:0;background:#fff;opacity:.35}
.rh-side.r .rh-ghost{left:auto;right:0}
.rh-ticks{position:absolute;inset:0;background:repeating-linear-gradient(90deg,transparent 0 9.6%,rgba(0,0,0,.55) 9.6% 10%)}
.rh-tags{display:flex;gap:4px;margin-top:4px;min-height:14px;font-size:10px;letter-spacing:.14em}
.rh-side.r .rh-tags{justify-content:flex-end}
.rh-tag{padding:1px 5px;background:#2a2d33;color:#d8dce2}
.rh-tag.fire{background:#b8320e;color:#fff}.rh-tag.smoke{background:#4a4d55}.rh-tag.out{background:#e6e6e6;color:#111}.rh-tag.stall{background:#5a4a12;color:#ffd24a}.rh-tag.flip{background:#20406a}
.rh-card.dead{opacity:.55;filter:grayscale(.7)}
.rh-team{font-size:10px;letter-spacing:.24em;color:#8a9099;margin:0 2px -2px}
.rh-count{position:absolute;top:30%;left:50%;transform:translate(-50%,-50%);text-align:center;opacity:0;transition:opacity .15s}
.rh-count.on{opacity:1}
.rh-count .n{font-size:140px;line-height:.9;font-family:Impact,"Arial Black",sans-serif;color:#fff;text-shadow:0 0 30px rgba(255,60,30,.8),0 6px 0 #8a1008}
.rh-count .w{font-size:20px;letter-spacing:.3em;background:#e0281a;padding:3px 14px;display:inline-block}
.rh-banner{position:absolute;left:0;right:0;top:58%;display:flex;justify-content:center;opacity:0;transform:scale(1.15);transition:opacity .18s,transform .18s}
.rh-banner.on{opacity:1;transform:scale(1)}
.rh-banner .b{position:relative;padding:8px 44px 7px;font-size:44px;line-height:1;font-family:Impact,"Arial Black",sans-serif;letter-spacing:.06em;color:#111;background:#f2b705;clip-path:polygon(4% 0,100% 0,96% 100%,0 100%);box-shadow:0 8px 30px rgba(0,0,0,.6)}
.rh-banner .b.red{background:#e0281a;color:#fff}.rh-banner .b.white{background:#f2f2f2}
.rh-banner .s{position:absolute;top:100%;left:50%;transform:translateX(-50%);margin-top:6px;font-size:15px;letter-spacing:.22em;background:rgba(0,0,0,.75);padding:3px 12px;white-space:nowrap}
.rh-haz{position:absolute;bottom:calc(18px + var(--rh-bottom,0px));left:50%;transform:translateX(-50%);display:flex;gap:8px}
.rh-hz{white-space:nowrap;font-size:13px;letter-spacing:.2em;padding:4px 12px 4px 26px;background:rgba(10,10,10,.8);border:1px solid #f2b705;color:#f2b705;position:relative}
.rh-hz::before{content:"";position:absolute;left:8px;top:50%;width:10px;height:10px;margin-top:-5px;background:#f2b705;transform:rotate(45deg)}
.rh-hz.blink{animation:rhb .4s steps(2) infinite}
@keyframes rhb{50%{opacity:.25}}
.rh-feed{position:absolute;left:14px;bottom:calc(16px + var(--rh-bottom,0px));display:flex;flex-direction:column;gap:3px;max-width:38vw}
.rh-ev{font-size:13px;letter-spacing:.08em;background:rgba(0,0,0,.6);padding:3px 9px;border-left:3px solid var(--c,#f2b705);text-transform:none;font-family:"Bahnschrift","Segoe UI",sans-serif}
.rh-ev b{text-transform:uppercase}
.rh-bug{position:absolute;right:16px;bottom:calc(14px + var(--rh-bottom,0px));font-family:Impact,"Arial Black",sans-serif;font-size:18px;letter-spacing:.08em;opacity:.85}
.rh-bug i{font-style:normal;color:#f2b705}
.rh-live.rp{background:#f2b705;color:#111}
.rh-live{display:inline-block;background:#e0281a;color:#fff;font-size:11px;padding:2px 6px;margin-left:8px;vertical-align:middle;font-family:"Bahnschrift",sans-serif;letter-spacing:.15em}
.rh-pods{display:flex;gap:3px;margin-top:4px;font-size:10px;letter-spacing:.12em}
.rh-side.r .rh-pods{justify-content:flex-end}
.rh-pod{padding:1px 6px;background:var(--c);color:#111;font-weight:700}
.rh-pod.out{background:#3a3d44;color:#8a9099;text-decoration:line-through}
.rh-multi{display:inline-block;margin-left:6px;padding:0 5px;font-size:10px;letter-spacing:.14em;background:#2a2d33;color:#e6ff9a;vertical-align:3px}
.rh-ptags{position:absolute;inset:0;z-index:4;pointer-events:none}
.rh-pt{position:absolute;transform:translate(-50%,-100%);font-size:11px;letter-spacing:.12em;white-space:nowrap;padding:1px 6px;background:rgba(10,12,14,.78);border-bottom:2px solid var(--c);color:#fff}
.rh-pt b{color:var(--c)}
.rh-pt.out{opacity:.55;border-bottom-color:#666}
@media (max-width:700px){.rh-pt{font-size:9px}.rh-pods{font-size:8px}.rh-top{top:6px}.rh-sub{display:none}.rh-clock{font-size:22px;min-width:76px;padding:4px 10px 3px}.rh-name{font-size:14px}.rh-side{top:52px;width:46vw;gap:4px}.rh-side.l{left:6px}.rh-side.r{right:6px}.rh-card{padding:4px 8px 5px 12px}.rh-team{display:none}.rh-bug{display:none}.rh-haz{flex-wrap:wrap;justify-content:center;width:96vw;gap:4px}.rh-hz{font-size:10px;white-space:nowrap;padding:3px 8px 3px 20px}.rh-hz::before{left:6px;width:8px;height:8px;margin-top:-4px}.rh-count .n{font-size:90px}.rh-banner .b{font-size:28px;padding:6px 26px}.rh-feed{display:none}.rh-nick{display:none}}
`;

const HAZ_LABEL = { pit: 'THE SUMP', floorsaw: 'GUTTER SAWS', vent: 'BURNER VENT', forge: 'DROP FORGE', plate: 'LIVE PLATE' };

export function createRoboHUD(container) {
  if (!document.getElementById('rh-css')) { const s = document.createElement('style'); s.id = 'rh-css'; s.textContent = CSS; document.head.appendChild(s); }
  const el = document.createElement('div'); el.className = 'rh';
  el.innerHTML = `<div class="rh-top"><div class="rh-clock">3:00</div><div class="rh-sub"></div></div>
    <div class="rh-side l"></div><div class="rh-side r"></div>
    <div class="rh-count"><div class="n">10</div><div class="w"></div></div>
    <div class="rh-banner"><div class="b"></div><div class="s"></div></div>
    <div class="rh-ptags"></div><div class="rh-haz"></div><div class="rh-feed"></div>
    <div class="rh-bug">ROBO <i>ARENA</i><span class="rh-live">LIVE</span></div>`;
  container.appendChild(el);
  const $ = (s) => el.querySelector(s);
  const clock = $('.rh-clock'), sub = $('.rh-sub'), L = $('.rh-side.l'), Rr = $('.rh-side.r');
  const cnt = $('.rh-count'), cntN = cnt.querySelector('.n'), cntW = cnt.querySelector('.w');
  const ban = $('.rh-banner'), banB = ban.querySelector('.b'), banS = ban.querySelector('.s');
  const haz = $('.rh-haz'), feed = $('.rh-feed'), ptags = $('.rh-ptags');
  let rp = null, cards = new Map(), last = {};

  function load(match) {
    rp = match; cards.clear(); L.innerHTML = ''; Rr.innerHTML = '';
    const mode = rp.mode;
    sub.textContent = `${rp.arena?.name || 'ROBO ARENA'} · ${mode === 'ffa4' ? '4-WAY FREE-FOR-ALL' : mode === '2v2' ? 'TAG BRAWL 2V2' : '1V1'}`;
    const teams = new Map();
    for (const r of rp.robots) { if (!teams.has(r.team)) teams.set(r.team, []); teams.get(r.team).push(r); }
    const tk = [...teams.keys()];
    rp.robots.forEach((r, i) => {
      const side = mode === 'ffa4' ? (i % 2 ? Rr : L) : (r.team === tk[0] ? L : Rr);
      if (mode === '2v2' && teams.get(r.team)[0] === r) { const h = document.createElement('div'); h.className = 'rh-team'; h.textContent = 'TEAM ' + (r.team === tk[0] ? 'RED' : 'BLUE'); side.appendChild(h); }
      const c = document.createElement('div'); c.className = 'rh-card'; c.style.setProperty('--c', r.colours?.primary || '#f2b705');
      const nU = podCount(r);
      c.innerHTML = `<div class="rh-name"></div><div class="rh-nick"></div><div class="rh-bar"><div class="rh-ghost"></div><div class="rh-fill"></div><div class="rh-ticks"></div></div>${nU > 1 ? `<div class="rh-pods">${Array.from({ length: nU }, (_, k) => `<span class="rh-pod" data-u="${k}">POD ${k + 1}</span>`).join('')}</div>` : ''}<div class="rh-tags"></div>`;
      c.querySelector('.rh-name').textContent = r.name; c.querySelector('.rh-nick').textContent = r.nickname || r.archetype || '';
      if (nU > 1) c.querySelector('.rh-name').insertAdjacentHTML('beforeend', `<span class="rh-multi">×${nU} MULTIBOT</span>`);
      side.appendChild(c);
      cards.set(r.id, { c, fill: c.querySelector('.rh-fill'), ghost: c.querySelector('.rh-ghost'), tags: c.querySelector('.rh-tags'), pods: [...c.querySelectorAll('.rh-pod')], lastTags: '', lastPods: '' });
    });
    last = {};
  }
  const nameOf = (id) => rp.robotById.get(id)?.name || (String(id).startsWith('hazard:') ? HAZ_LABEL[(rp.arena?.hazards || []).find(h => 'hazard:' + h.id === id)?.kind] || 'THE ARENA' : id);
  const colOf = (id) => rp.robotById.get(id)?.colours?.primary || '#f2b705';

  function update(t) {
    if (!rp) return;
    const secs = rp.secs, end = rp.result?.time ?? secs;
    const left = Math.max(0, secs - Math.min(t, end));
    const m = Math.floor(left / 60), s = Math.floor(left % 60);
    const txt = t < 0 ? '3:00' : `${m}:${String(s).padStart(2, '0')}`;
    if (txt !== last.clock) { clock.textContent = txt; last.clock = txt; clock.classList.toggle('late', left < 30); }
    // scan the recent events (window) once
    const i1 = eventIndexAfter(rp, t);
    const E = rp.events;
    // status = fold over the history up to t; incremental when playing forward
    if (!last.status || i1 < last.si) { last.status = new Map(rp.robots.map(r => [r.id, { fire: false, smoke: 0, stall: false, out: null, count: null, multi: podCount(r) > 1, podsOut: new Set() }])); last.si = 0; }
    const status = last.status;
    for (let i = last.si; i < i1; i++) {
      const e = E[i], S = status.get(e.robot);
      if (!S) continue;
      if (e.type === 'fire') S.fire = e.on !== false;
      else if (e.type === 'smoke') S.smoke = Math.max(S.smoke, e.level || 1);
      else if (e.type === 'stall') S.stall = e.on !== false;
      else if (S.multi && (e.type === 'ko' || e.type === 'pit' || e.type === 'out')) S.podsOut.add(e.unit || 0);
      else if (e.type === 'eliminated' || e.type === 'ko' || e.type === 'pit' || e.type === 'out') S.out = S.out || (e.method || (e.type === 'ko' ? 'KO' : e.type.toUpperCase()));
      else if (e.type === 'count') S.count = { n: e.n, t: e.t };
      else if (e.type === 'mobile' || e.type === 'self_right' && e.ok) S.count = null;
    }
    last.si = i1;
    for (const r of rp.robots) {
      const C = cards.get(r.id), S = status.get(r.id);
      const hp = Math.max(0, Math.min(1, hpAt(rp, r.id, t)));
      const w = (hp * 100).toFixed(1) + '%';
      if (C.lastW !== w) {
        C.fill.style.width = w; C.lastW = w;
        C.fill.className = 'rh-fill' + (hp < 0.25 ? ' low' : hp < 0.5 ? ' mid' : '');
      }
      // ghost bar: health a second ago (shows the chunk just lost)
      const g = Math.max(hp, Math.min(1, hpAt(rp, r.id, Math.max(0, t - 0.9))));
      const gw = (g * 100).toFixed(1) + '%'; if (C.lastG !== gw) { C.ghost.style.width = gw; C.lastG = gw; }
      const tags = [];
      if (S.out) tags.push(`<span class="rh-tag out">${S.out}</span>`);
      if (S.fire) tags.push('<span class="rh-tag fire">ON FIRE</span>');
      else if (S.smoke) tags.push(`<span class="rh-tag smoke">${S.smoke >= 3 ? 'BLACK SMOKE' : 'SMOKING'}</span>`);
      if (S.stall && !S.out) tags.push('<span class="rh-tag stall">WEAPON STALLED</span>');
      const ts = tags.join('');
      if (C.pods.length) { const ps = [...S.podsOut].join(','); if (ps !== C.lastPods) { C.lastPods = ps; C.pods.forEach((p, k) => { const o = S.podsOut.has(k); p.classList.toggle('out', o); p.textContent = o ? `POD ${k + 1} OUT` : `POD ${k + 1}`; }); } }
      if (ts !== C.lastTags) { C.tags.innerHTML = ts; C.lastTags = ts; C.c.classList.toggle('dead', !!S.out); }
    }
    // 10-count: show the most recent active count (within 1.1 s of its tick)
    let cur = null;
    for (const r of rp.robots) { const S = status.get(r.id); if (S.count && !S.out && t - S.count.t < 1.1) if (!cur || S.count.t > cur.t) cur = { ...S.count, id: r.id }; }
    // final KO count -> show "OUT"
    if (cur) { const k = String(cur.n); if (k !== last.cnt) { cntN.textContent = k; cntW.textContent = nameOf(cur.id) + ' · COUNT'; last.cnt = k; } cnt.classList.add('on'); }
    else { cnt.classList.remove('on'); last.cnt = null; }
    // banners: the newest big moment in the last 2.2 s
    let bn = null;
    for (let i = i1 - 1; i >= 0 && E[i].t > t - 2.2; i--) {
      const e = E[i];
      const b = bannerFor(e, nameOf, rp);
      if (b && (!bn || b.pri > bn.pri)) bn = { ...b, t: e.t };
    }
    if (t >= end && rp.result) {
      const R = rp.result;
      const w = (R.winners || []).map(nameOf).join(' + ') || 'NO WINNER';
      bn = { text: R.method === 'DRAW' ? 'DRAW' : 'WINNER', sub: R.method === 'DRAW' ? 'THE JUDGES CAN\'T SPLIT THEM' : `${w} · ${R.method === 'JUDGES' ? 'JUDGES\' DECISION' : R.method}`, cls: 'white', pri: 9 };
    }
    const key = bn ? bn.text + bn.sub + (bn.t ?? '') : '';
    if (key !== last.ban) {
      last.ban = key;
      if (bn) { banB.textContent = bn.text; banB.className = 'b ' + (bn.cls || ''); banS.textContent = bn.sub || ''; banS.style.display = bn.sub ? '' : 'none'; ban.classList.add('on'); }
      else ban.classList.remove('on');
    }
    // hazard warnings
    const hz = [];
    for (const h of rp.arena?.hazards || []) {
      if (!HAZ_LABEL[h.kind]) continue;
      const S = hazardStateAt(h, t);
      if (S.state === 'warn') hz.push(`<div class="rh-hz blink">${h.name || HAZ_LABEL[h.kind]} ${h.kind === 'pit' ? 'OPENING' : 'ARMED'}</div>`);
      else if (h.kind === 'pit' && S.state === 'open') hz.push(`<div class="rh-hz">${h.name || 'THE SUMP'} IS OPEN</div>`);
    }
    const hs = hz.join('');
    if (hs !== last.haz) { haz.innerHTML = hs; last.haz = hs; }
    // feed: last 4 notable events
    const items = [];
    for (let i = i1 - 1; i >= 0 && items.length < 4 && E[i].t > t - 14; i--) {
      const f = feedFor(E[i], nameOf); if (f) items.push(`<div class="rh-ev" style="--c:${colOf(f.c)}">${f.html}</div>`);
    }
    const fs = items.join('');
    if (fs !== last.feed) { feed.innerHTML = fs; last.feed = fs; }
  }
  /** in-world pod labels for multibots: list = [{ id, unit, x, y, out }] in container pixels (the viewer projects them) */
  let lastPT = '';
  function podTags(list) {
    const W = ptags.clientWidth || 9999, H = ptags.clientHeight || 9999; // keep every tag on screen (a pod in the pit / over the kerb sits at the edge)
    const html = (list || []).map(p => { const r = rp?.robotById.get(p.id); const x = Math.min(W - 52, Math.max(52, p.x)), y = Math.min(H - 8, Math.max(26, p.y)); return `<div class="rh-pt${p.out ? ' out' : ''}" style="left:${x.toFixed(0)}px;top:${y.toFixed(0)}px;--c:${r?.colours?.primary || '#f2b705'}">${r?.name || p.id} <b>${p.unit + 1}</b>${p.out ? ' OUT' : ''}</div>`; }).join('');
    if (html !== lastPT) { ptags.innerHTML = html; lastPT = html; }
  }
  /** pods knocked out up to t: Set of unit indices */
  function podsOutAt(id) { return last.status?.get(id)?.podsOut || new Set(); }
  function setVisible(v) { el.style.display = v ? '' : 'none'; }
  const liveTag = el.querySelector('.rh-live');
  function setReplay(on) { liveTag.textContent = on ? 'REPLAY' : 'LIVE'; liveTag.classList.toggle('rp', !!on); }
  function dispose() { el.remove(); }
  return { load, update, setVisible, setReplay, dispose, el, podTags, podsOutAt };
}

const POS = { f: 'front', r: 'rear', m: 'middle', l: 'left' };
export function partName(pid) {
  let s = String(pid).replace(/_\d+$/, '');
  const w = s.match(/^wheel_([fmr])([lr])$/);
  if (w) return `${POS[w[1]]}-${w[2] === 'l' ? 'left' : 'right'} wheel`;
  const t = s.match(/^track_([lr])$/); if (t) return `${t[1] === 'l' ? 'left' : 'right'} track`;
  const a = s.match(/^armour_(\w+)$/); if (a) return `${a[1]} armour`;
  const sa = s.match(/^(saw|arm)_([lr])$/); if (sa) return `${sa[2] === 'l' ? 'left' : 'right'} ${sa[1]}`;
  if (s === 'mount' || s === 'mount2') return 'disc mount';
  const rr = s.match(/^(\w+)_rear$/); if (rr) return 'rear ' + rr[1];
  return s.replace(/_/g, ' ');
}
const podCount = (r) => (Array.isArray(r?.units) ? r.units.length : +r?.units || 1);
function bannerFor(e, nameOf, rp) {
  const multi = rp && podCount(rp.robotById?.get(e.robot)) > 1;
  if (multi && e.unit != null && (e.type === 'ko' || e.type === 'pit' || e.type === 'out')) return { text: `POD ${e.unit + 1} OUT`, sub: `${nameOf(e.robot)} · TWO PODS OUT AND IT'S OUT`, cls: 'red', pri: 5 };
  switch (e.type) {
    case 'sever': return { text: 'SEVERED!', sub: `${nameOf(e.robot)} loses ${partName(e.pid)}`, pri: 5 };
    case 'flip': return { text: 'FLIPPED!', sub: e.by ? `${nameOf(e.by)} launches ${nameOf(e.robot)}` : nameOf(e.robot), pri: 4 };
    case 'pit': return { text: 'PITTED!', sub: `${nameOf(e.robot)} drops into the sump`, cls: 'red', pri: 7 };
    case 'out': return { text: 'OUT OF THE ARENA!', sub: nameOf(e.robot), cls: 'red', pri: 7 };
    case 'ko': return { text: 'KNOCKOUT!', sub: nameOf(e.robot), cls: 'red', pri: 6 };
    case 'eliminated': return { text: e.method === 'PIT' ? 'PITTED!' : e.method === 'OUT' ? 'OUT!' : 'KNOCKOUT!', sub: nameOf(e.robot), cls: 'red', pri: 6 };
    case 'hit': return e.big && e.dmg > 30 ? { text: 'MASSIVE HIT', sub: `${nameOf(e.attacker)} → ${nameOf(e.victim)}`, pri: 2 } : null;
    case 'fire': return e.on !== false ? { text: 'FIRE!', sub: `${nameOf(e.robot)} is burning`, cls: 'red', pri: 3 } : null;
    case 'hazard': return e.kind === 'pit' && e.state === 'open' ? { text: 'THE SUMP IS OPEN', sub: '', pri: 3 } : null;
    default: return null;
  }
}
function feedFor(e, nameOf) {
  const n = (id) => `<b>${nameOf(id)}</b>`;
  switch (e.type) {
    case 'hit': return e.big ? { c: e.attacker, html: `${n(e.attacker)} smashes ${n(e.victim)} <span style="opacity:.7">(${Math.round(e.dmg)})</span>` } : null;
    case 'sever': return { c: e.by || e.robot, html: `${n(e.robot)} loses its ${partName(e.pid)}` };
    case 'flip': return { c: e.by || e.robot, html: e.by ? `${n(e.by)} flips ${n(e.robot)}` : `${n(e.robot)} flips over` };
    case 'self_right': return e.ok ? { c: e.robot, html: `${n(e.robot)} self-rights` } : null;
    case 'stall': return e.on !== false ? { c: e.robot, html: `${n(e.robot)}: weapon stalled` } : null;
    case 'grab': return e.on ? { c: e.robot, html: `${n(e.robot)} grabs ${n(e.victim)}` } : null;
    case 'pit': return { c: e.robot, html: `${n(e.robot)} is in the sump` };
    case 'eliminated': return { c: e.robot, html: `${n(e.robot)} eliminated (${e.method})` };
    case 'fire': return e.on !== false ? { c: e.robot, html: `${n(e.robot)} catches fire` } : null;
    default: return null;
  }
}
