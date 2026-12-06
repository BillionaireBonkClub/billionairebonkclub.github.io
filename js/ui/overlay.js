// The HTML broadcast overlay drawn over the 3D viewer: scorebug, health/stamina, LIVE pill, phase banner,
// lower third, commentary captions, result card, REPLAY flag, player controls.
import { h, esc, cap, fmtClock, STYLE_LABEL, recordStr, heightFor, ICON, METHOD_LABEL, displayName } from './util.js';

export function createOverlay(player, handlers = {}) {
  const ovl = h('div.ovl');
  ovl.innerHTML = `
    <div class="ovl-grad-top"></div><div class="ovl-grad-bot"></div>
    <div class="sb" hidden>
      <div class="sb-rows">
        ${[0, 1].map(i => `<div class="sb-row c${i}">
          <span class="sb-strip"></span>
          <span class="sb-rank"></span>
          <span class="sb-name disp"></span>
          <span class="sb-rec num"></span>
          <span class="sb-hp">
            <span class="hp" data-k="head"><b>H</b><span class="hpt"><i></i></span></span>
            <span class="hp" data-k="body"><b>B</b><span class="hpt"><i></i></span></span>
            <span class="hp" data-k="legs"><b>L</b><span class="hpt"><i></i></span></span>
          </span>
          <span class="sb-sta"><i></i></span>
        </div>`).join('')}
      </div>
      <div class="sb-clock"><span class="sb-round disp">R1</span><span class="sb-time disp num">5:00</span></div>
    </div>
    <div class="ovl-tr">
      <span class="live-pill"><span class="lp-dot"></span>LIVE</span>
      <span class="cam-label"></span>
    </div>
    <div class="banner" hidden><span class="bn-main disp"></span><span class="bn-sub disp num"></span></div>
    <div class="replay-flag" hidden><span class="rf-r disp">R</span><span class="disp">REPLAY</span></div>
    <div class="nextup" hidden></div>
    <div class="lower3" hidden></div>
    <div class="bug" hidden><span class="bug-dot"></span><span class="bug-t disp"></span><span class="bug-s"></span><span class="bug-badge" hidden></span><span class="bug-chip" hidden><span class="bc-main disp"></span><span class="bc-sub disp num"></span></span></div>
    <div class="gfx-l3" hidden></div>
    <div class="gfx-card" hidden></div>
    <div class="sync-pill" hidden><span class="sp-spin"></span><span class="sp-t">Syncing fight history…</span><span class="sp-bar"><i></i></span></div>
    <div class="result" hidden></div>
    <div class="caption" hidden><span class="cap-who"></span><span class="cap-txt"></span></div>
    <button class="sound-hint" hidden>${ICON.mute}<span>Click for sound</span></button>
    <div class="ctrls">
      <button class="cb" data-a="mute" title="Mute (M)"></button>
      <button class="cb" data-a="voice" title="Commentary voice (V)"></button>
      <button class="cb cb-cam" data-a="cam" title="Camera (C)">${ICON.cam}<span>AUTO</span></button>
      <span class="cb-sp"></span>
      <button class="cb" data-a="theatre" title="Theatre mode (T)">${ICON.theatre}</button>
      <button class="cb" data-a="full" title="Fullscreen (F)">${ICON.full}</button>
    </div>`;
  player.append(ovl);
  const q = (s) => ovl.querySelector(s);
  const sb = q('.sb'), rows = [...ovl.querySelectorAll('.sb-row')], banner = q('.banner'), lower = q('.lower3'), capEl = q('.caption'), resEl = q('.result'), rf = q('.replay-flag'), nextup = q('.nextup');
  ovl.querySelectorAll('.cb').forEach(b => b.addEventListener('click', (e) => { e.stopPropagation(); handlers.control && handlers.control(b.dataset.a); }));
  q('.sound-hint').addEventListener('click', (e) => { e.stopPropagation(); handlers.control && handlers.control('unlock'); });

  let capTimer = 0, last = {}, fighters = [null, null];
  const setTxt = (el, v) => { if (el._v !== v) { el._v = v; el.textContent = v; } };
  const show = (el, on) => { if (el.hidden === on) el.hidden = !on; };

  return {
    el: ovl,
    /** div = [standings row red, row blue] (v4): the scorebug shows today's record + the division rank */
    setFighters(red, blue, title, div = null) {
      fighters = [red, blue];
      rows.forEach((r, i) => {
        const f = i ? blue : red, d = div?.[i];
        r.querySelector('.sb-name').textContent = f.name;
        const rk = r.querySelector('.sb-rank');
        const champ = d ? d.champion : (f.champion || f.rank === 0);
        rk.innerHTML = champ ? `<span class="rk champ" title="Champion${d ? ' · #' + d.rank + ' in the division' : ''}">C</span>` : `<span class="rk" title="Division rank">#${d ? d.rank : f.rank}</span>`;
        const rec = d ? `${d.w}-${d.l}${d.d ? '-' + d.d : ''}` : recordStr(f);
        const re = r.querySelector('.sb-rec'); re.textContent = rec; re.title = d ? `Season record today · #${d.rank} · ${d.pts} PTS` : 'Record';
        r.style.setProperty('--fc', f.look?.primary || (i ? '#2f86ff' : '#ff3448'));
      });
      sb.classList.toggle('title', !!title);
    },
    showScorebug(on) { show(sb, on); },
    /** round: a number (→ "R2" or "R2/3" with `rounds`), or a label like 'R2/3' / 'BREAK' */
    setClock(round, txt, final, rounds) {
      setTxt(q('.sb-round'), final ? 'FINAL' : typeof round === 'string' ? round : rounds ? `R${round}/${rounds}` : 'R' + round);
      sb.classList.toggle('brk', round === 'BREAK');
      setTxt(q('.sb-time'), final ? '' : txt);
      sb.classList.toggle('final', !!final);
    },
    setBars(frame) {
      if (!frame) return;
      rows.forEach((r, i) => {
        const f = frame.f[i]; if (!f) return;
        r.querySelectorAll('.hp').forEach(el => {
          const v = Math.max(0, Math.min(100, f.hp?.[el.dataset.k] ?? 100));
          const k = i + el.dataset.k, rv = Math.round(v);
          if (last[k] !== rv) {
            if (last[k] != null && rv < last[k] - 3) { el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit'); }
            last[k] = rv; el.querySelector('i').style.width = v + '%';
            el.classList.toggle('low', v < 35);
          }
        });
        const sv = Math.round(Math.max(0, Math.min(100, f.sta ?? 100)));
        if (last['s' + i] !== sv) { last['s' + i] = sv; r.querySelector('.sb-sta i').style.width = sv + '%'; }
        r.classList.toggle('rocked', (f.wobble ?? 0) > 0.45);
      });
    },
    resetBars() { last = {}; },
    banner(main, sub, kind = '') {
      if (!main) { show(banner, false); return; }
      show(banner, true);
      setTxt(banner.querySelector('.bn-main'), main); setTxt(banner.querySelector('.bn-sub'), sub || '');
      if (banner._k !== kind) { banner._k = kind; banner.className = 'banner ' + kind; }
    },
    live(on, label = 'LIVE') { const p = q('.live-pill'); p.classList.toggle('off', !on); setTxt(p.lastChild, label); },
    camLabel(t) { setTxt(q('.cam-label'), t); setTxt(q('.cb-cam span'), t.replace('CAM · ', '')); },
    replay(on) { show(rf, on); },
    nextUp(info) {
      if (!info) { show(nextup, false); return; }
      const key = info.red.id + info.blue.id + info.label + info.time;
      if (nextup._k !== key) {
        nextup._k = key;
        const side = (f, i) => `<div class="nu-f c${i}"><span class="nu-strip"></span><div><div class="nu-name disp">${esc(f.name)}</div><div class="nu-meta">${esc(recordStr(f))} · ${esc(STYLE_LABEL[f.style] || f.style)}${f.champion ? ' · <b class="gold">CHAMPION</b>' : f.rank ? ' · #' + f.rank : ''}</div></div></div>`;
        nextup.innerHTML = `${side(info.red, 0)}<div class="nu-vs"><span class="disp">VS</span><small>${esc(info.label)}</small><b class="disp num nu-t">${esc(info.time)}</b></div>${side(info.blue, 1)}`;
      } else setTxt(nextup.querySelector('.nu-t'), info.time);
      show(nextup, true);
    },
    lowerThird(info) {
      if (!info) { lower.classList.remove('on'); clearTimeout(lower._t); lower._t = setTimeout(() => { if (!lower.classList.contains('on')) show(lower, false); }, 500); return; }
      clearTimeout(lower._t);
      const key = JSON.stringify(info);
      if (lower._k !== key) {
        lower._k = key;
        if (info.corner) {
          lower.innerHTML = `<div class="l3-bar c${info.corner === 'blue' ? 1 : 0}"></div><div class="l3-body">
            <div class="l3-top">${info.corner === 'blue' ? 'BLUE' : 'RED'} CORNER ${info.champion ? '<span class="chip title">CHAMPION</span>' : info.rank ? `<span class="chip">#${info.rank}</span>` : ''}</div>
            <div class="l3-name disp">${esc(info.first || '')} <em>“${esc(info.nickname || '')}”</em> ${esc(info.name)}</div>
            <div class="l3-meta">${esc(info.record)} · ${esc(info.style || '')} · ${esc(info.height || '')} · ${esc(info.origin || '')}</div></div>`;
        } else {
          lower.innerHTML = `<div class="l3-bar mic"></div><div class="l3-body"><div class="l3-top">${esc(info.role || '')}</div><div class="l3-name disp">${esc(info.name || '')}</div></div>`;
        }
      }
      show(lower, true); requestAnimationFrame(() => lower.classList.add('on'));
    },
    caption(line) {
      clearTimeout(capTimer);
      const who = capEl.querySelector('.cap-who'), txt = capEl.querySelector('.cap-txt');
      who.textContent = line.short || line.speaker; who.style.background = line.color;
      who.style.color = line.speaker === 'vince' ? '#000' : '#001018';
      txt.textContent = line.text;
      capEl.classList.toggle('hot', (line.pri ?? 0) >= 3);
      show(capEl, true); capEl.classList.remove('in'); void capEl.offsetWidth; capEl.classList.add('in');
      const ms = Math.max(2600, line.text.length * 70);
      capTimer = setTimeout(() => { capEl.classList.remove('in'); setTimeout(() => { if (!capEl.classList.contains('in')) show(capEl, false); }, 400); }, ms);
    },
    clearCaption() { clearTimeout(capTimer); show(capEl, false); },
    result(data, compact = false) {
      if (!data) { show(resEl, false); resEl._k = null; return; }
      const key = data.key + (compact ? 'c' : '');
      if (resEl._k === key) return;
      resEl._k = key;
      const { result, red, blue } = data;
      const w = result.winner, W = w == null ? null : (w ? blue : red);
      const big = result.method === 'KO' ? 'KO!' : result.method === 'TKO' ? 'TKO!' : result.method === 'SUB' ? 'SUBMISSION!' : result.method === 'DRAW' ? 'DRAW' : 'DECISION';
      const nR = data.rounds || result.rounds || 3;
      const when = ['DEC', 'SPLIT', 'DRAW'].includes(result.method) ? `After ${nR} rounds` : `Round ${result.round} of ${nR} · ${fmtClock(result.time)}`;
      const JN = Array.isArray(result.judges) && result.judges.length === 3 ? result.judges : ['Lin', 'Reyes', 'Okafor'];
      const cardFor = (c, i) => { const w = c[0] > c[1] ? 0 : c[1] > c[0] ? 1 : result.cardWinners?.[i] ?? -1; return w === 0 ? red.name : w === 1 ? blue.name : 'EVEN'; };
      const cards = result.scorecards && ['DEC', 'SPLIT', 'DRAW'].includes(result.method) ? `<div class="rc-cards">${result.scorecards.map((c, i) => `<span><small>${esc(String(JN[i]).toUpperCase())}</small><b class="num">${Math.max(c[0], c[1])}–${Math.min(c[0], c[1])}</b><em>${esc(cardFor(c, i))}</em></span>`).join('')}</div>` : '';
      resEl.className = 'result ' + (compact ? 'compact' : 'big') + (w == null ? '' : ' w' + w);
      resEl.innerHTML = `
        <div class="rc-burst"></div>
        <div class="rc-method disp">${big}</div>
        <div class="rc-detail">${esc(result.detail || METHOD_LABEL[result.method] || '')} · ${when}</div>
        ${W ? `<div class="rc-winner"><span class="rc-wl">WINNER</span><span class="rc-wn disp" style="--fc:${W.look?.primary}">${esc(W.name)}</span><span class="rc-rec">${esc(displayName(W))}</span></div>` : `<div class="rc-winner"><span class="rc-wn disp">NO WINNER</span></div>`}
        ${cards}`;
      show(resEl, true);
    },
    soundHint(on) { show(q('.sound-hint'), on); },
    /** top-left show bug, e.g. { text: 'BACKSTAGE · RED CORNER', sub: 'PREP BAY', corner: 0, badge?, chip?: { main, sub, kind } } */
    bug(info) {
      const el = q('.bug');
      if (!info) { show(el, false); el._k = null; return; }
      const k = info.text + '|' + (info.sub || '') + '|' + info.corner + '|' + (info.badge || '');
      if (el._k !== k) {
        el._k = k; el.className = 'bug' + (info.corner != null ? ' c' + info.corner : '') + (info.badge ? ' has-badge' : ''); setTxt(el.querySelector('.bug-t'), info.text); setTxt(el.querySelector('.bug-s'), info.sub || '');
        const bd = el.querySelector('.bug-badge'); setTxt(bd, info.badge || ''); show(bd, !!info.badge); el.classList.remove('in'); void el.offsetWidth; el.classList.add('in'); }
      // the phase banner collapsed into a compact chip under the bug (show segments: it never covers a graphic)
      const ch = el.querySelector('.bug-chip');
      if (info.chip) { setTxt(ch.querySelector('.bc-main'), info.chip.main || ''); setTxt(ch.querySelector('.bc-sub'), info.chip.sub || ''); ch.className = 'bug-chip ' + (info.chip.kind || ''); }
      show(ch, !!info.chip);
      show(el, true);
    },
    /** show graphics: spec = { key, place: 'l3'|'card', html, wide } or null; other place is cleared */
    gfx(spec) {
      for (const place of ['l3', 'card']) {
        const el = q(place === 'l3' ? '.gfx-l3' : '.gfx-card');
        const on = spec && spec.place === place;
        if (!on) { if (!el.hidden && !el.classList.contains('out')) { el.classList.add('out'); clearTimeout(el._t); el._t = setTimeout(() => { show(el, false); el.classList.remove('out'); el._k = null; }, 320); } continue; }
        clearTimeout(el._t); el.classList.remove('out');
        if (el._k !== spec.key) { el._k = spec.key; el.innerHTML = spec.html; el.classList.toggle('wide', !!spec.wide); el.classList.remove('in'); void el.offsetWidth; el.classList.add('in'); }
        show(el, true);
      }
    },
    /** career sync indicator: { state, done, total, frac } */
    sync(st) {
      const el = q('.sync-pill');
      if (!st || st.state !== 'syncing') { show(el, false); return; }
      show(el, true);
      setTxt(el.querySelector('.sp-t'), st.done ? `Syncing fight history… ${st.done.toLocaleString('en-US')}${st.total ? ' / ' + st.total.toLocaleString('en-US') : ''} bouts` : 'Syncing fight history…');
      el.querySelector('.sp-bar i').style.width = Math.round((st.frac || 0) * 100) + '%';
    },
    setControls({ muted, voice, theatre }) {
      const m = q('[data-a=mute]'), v = q('[data-a=voice]');
      m.innerHTML = muted ? ICON.mute : ICON.vol; m.classList.toggle('off', muted);
      v.innerHTML = voice ? ICON.mic : ICON.micoff; v.classList.toggle('off', !voice);
      q('[data-a=theatre]').classList.toggle('on', !!theatre);
    },
  };
}
