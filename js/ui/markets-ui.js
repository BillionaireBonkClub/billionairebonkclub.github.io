// Polymarket-style markets panel: cards with % chance, ¢ price, live sparkline, volume, Buy buttons,
// a bet slip, a locked state with countdown and a settled state with won/lost badges.
import { api, livePrice, saveBetLabel, clockOpts } from './api.js';
import { flashChange } from './fx.js';
import { h, esc, fmtPct, fmtCents, fmtVol, fmtInt, fmtClock, sparkPath, toast, ICON, cap } from './util.js';
// PTS to 2 decimals when fractional (share payouts), whole numbers otherwise
const fmtP = (n) => (Math.abs(n - Math.round(n)) < 0.005 ? fmtInt(n) : (+n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
import * as sfx from '../audio/sfx.js';
import { shownHistory, shownBalance as walletBalance } from './reveal.js'; // held-back payouts stay hidden until the announcement

export function createMarkets(container, { onBalance } = {}) {
  const root = h('div.card.mk');
  root.innerHTML = `
    <div class="card-h"><span class="h-ico">${ICON.chart}</span><h2>Predictions</h2><span class="chip mk-status">—</span></div>
    <div class="mk-sub"><span>Free-play points · prices in ¢ · a winning share pays 1 PTS</span></div>
    <div class="mk-list"></div>
    <button class="mk-more" hidden>Show all markets</button>
    <div class="mk-lock" hidden><div class="ml-ico">${ICON.lock}</div><div class="ml-t disp">Predictions locked</div><div class="ml-s">Reopen in <b class="num ml-c">0:00</b></div></div>
    <div class="slip" hidden></div>
    <div class="mk-pos"></div>`;
  container.append(root);
  root.classList.add('collapsed');
  const more = root.querySelector('.mk-more');
  more.addEventListener('click', () => { const c = root.classList.toggle('collapsed'); more.textContent = c ? `Show all ${odds?.markets.length || ''} markets` : 'Show fewer markets'; });
  const list = root.querySelector('.mk-list'), slip = root.querySelector('.slip'), lock = root.querySelector('.mk-lock'), status = root.querySelector('.mk-status'), posEl = root.querySelector('.mk-pos');
  let odds = null, cycle = null, names = null, open = false, sel = null, settled = null, lastT = 0, hist = [];

  function skeleton(progress = 0) {
    list.innerHTML = `<div class="mk-load"><div class="mkl-t">Pricing the fight… running Monte Carlo simulations</div><div class="bar"><i style="width:${Math.round(progress * 100)}%;background:var(--accent)"></i></div>
      ${'<div class="sk"></div>'.repeat(4)}</div>`;
  }
  skeleton();

  function priceOf(m, o, t) { return livePrice(o.p, cycle, m.id, o.id, t, m.outcomes); }
  function render() {
    if (!odds) return skeleton();
    list.innerHTML = '';
    for (const m of odds.markets) {
      const card = h('div.mkt', { 'data-m': m.id });
      const vol = m.outcomes.reduce((a, o) => a + (priceOf(m, o, lastT).volume || 0), 0);
      card.append(h('div.mkt-h', h('span.mkt-t', m.title), h('span.mkt-v.num', vol ? 'Vol ' + fmtVol(vol) : '')));
      if (m.id === 'winner') {
        const [a, b] = m.outcomes;
        const bar = h('div.win-bar', h('i.c0', { style: { width: (a.p * 100) + '%' } }), h('i.c1', { style: { width: (b.p * 100) + '%' } }));
        card.append(h('div.win-pcts', h('span.c0.num', { 'data-pct': 'red' }, fmtPct(a.p)), h('span.mkt-spark', { 'data-spark': 'red' }), h('span.c1.num', { 'data-pct': 'blue' }, fmtPct(b.p))), bar);
        const btns = h('div.win-btns');
        m.outcomes.forEach((o, i) => btns.append(h('button.ob.big.c' + i, { 'data-o': o.id, onclick: () => choose(m, o) }, h('span.ob-l', o.label), h('span.ob-p.num', { 'data-price': o.id }, '—'))));
        card.append(btns);
      } else if (m.outcomes.length === 2 && ['yes', 'over'].includes(m.outcomes[0].id)) {
        const [a] = m.outcomes;
        card.append(h('div.bin', h('span.bin-pct.num', { 'data-pct': a.id }, fmtPct(a.p)), h('span.bin-l', 'chance'), h('span.mkt-spark', { 'data-spark': a.id })));
        const btns = h('div.bin-btns');
        m.outcomes.forEach((o, i) => btns.append(h('button.ob.' + (i ? 'no' : 'yes'), { 'data-o': o.id, onclick: () => choose(m, o) }, h('span.ob-l', o.label), h('span.ob-p.num', { 'data-price': o.id }, '—'))));
        card.append(btns);
      } else {
        for (const o of m.outcomes) {
          const side = o.id.startsWith('red') ? 'c0' : o.id.startsWith('blue') ? 'c1' : '';
          card.append(h('div.orow', { 'data-o': o.id },
            h('span.or-l' + (side ? '.' + side : ''), o.label),
            h('span.mkt-spark.sm', { 'data-spark': o.id }),
            h('span.or-pct.num', { 'data-pct': o.id }, fmtPct(o.p)),
            h('button.ob.sm', { 'data-o': o.id, onclick: () => choose(m, o) }, h('span.ob-p.num', { 'data-price': o.id }, '—'))));
        }
      }
      list.append(card);
    }
    tick(lastT, true);
    applySettled();
    more.hidden = odds.markets.length <= 3;
    more.textContent = root.classList.contains('collapsed') ? `Show all ${odds.markets.length} markets` : 'Show fewer markets';
  }
  function choose(m, o) {
    if (!open) { toast('Predictions are locked', 'Betting reopens before the next fight.', 'info'); return; }
    sfx.uiTick();
    sel = { m, o };
    root.querySelectorAll('.ob.sel').forEach(b => b.classList.remove('sel'));
    root.querySelectorAll(`.mkt[data-m="${m.id}"] .ob[data-o="${o.id}"]`).forEach(b => b.classList.add('sel'));
    renderSlip();
  }
  function renderSlip() {
    if (!sel || !open) { slip.hidden = true; return; }
    const { m, o } = sel;
    const price = priceOf(m, o, lastT).price;
    const bal = walletBalance();
    slip.hidden = false;
    slip.innerHTML = `
      <div class="sl-h"><div><div class="sl-m">${esc(m.title)}</div><div class="sl-o disp">${esc(o.label)}</div></div><button class="sl-x" title="Close">✕</button></div>
      <div class="sl-row"><span>Price</span><b class="num sl-price">${fmtCents(price)}</b></div>
      <label class="sl-in"><span>Stake</span><input type="number" min="1" step="1" inputmode="numeric" value="${Math.min(100, Math.floor(bal))}" class="num"><em>PTS</em></label>
      <div class="sl-chips">${[100, 500, 1000].map(v => `<button data-v="${v}">${v >= 1000 ? v / 1000 + 'K' : v}</button>`).join('')}<button data-v="max">MAX</button></div>
      <div class="sl-calc">
        <div><span>Shares</span><b class="num sl-sh">0</b></div>
        <div><span>Potential payout</span><b class="num sl-pay">0</b></div>
        <div><span>Profit</span><b class="num sl-pr">+0</b></div>
      </div>
      <button class="btn btn-block sl-go">Buy</button>
      <div class="sl-bal">Balance <b class="num">${fmtP(bal)}</b> PTS${bal < 1 && api.topUp ? ' <button class="btn btn-sm btn-ghost sl-top">Top up / reset to 10,000</button>' : ''}</div>`;
    const inp = slip.querySelector('input');
    const upd = () => {
      const p = priceOf(m, o, lastT).price, st = Math.max(0, Math.floor(+inp.value || 0));
      slip.querySelector('.sl-price').textContent = fmtCents(p);
      const sh = st / p;
      const sh2 = Math.round(sh * 100) / 100;   // the wallet keeps shares and payouts to 2 decimals
      slip.querySelector('.sl-sh').textContent = fmtP(sh2);
      slip.querySelector('.sl-pay').textContent = fmtP(sh2) + ' PTS';
      slip.querySelector('.sl-pr').textContent = '+' + fmtP(Math.round((sh2 - st) * 100) / 100) + ' (' + Math.round((sh / Math.max(st, 1) - 1) * 100) + '%)';
      const go = slip.querySelector('.sl-go');
      go.disabled = !(st > 0 && st <= walletBalance());
      go.textContent = st > walletBalance() ? 'Not enough PTS' : `Buy ${o.label.length > 22 ? 'YES' : o.label} · ${fmtInt(st)} PTS`;
    };
    slip._upd = upd;
    slip.querySelector('.sl-top')?.addEventListener('click', () => {
      const r = api.topUp && api.topUp();
      if (r && r.ok) { toast('Wallet topped up', 'Back to 10,000 PTS. Your history is kept.', 'ok'); onBalance && onBalance(true); renderSlip(); }
      else toast('No top-up', (r && r.error) || 'Top-ups are only for an empty wallet.', 'info');
    });
    inp.addEventListener('input', upd);
    slip.querySelectorAll('.sl-chips button').forEach(b => b.addEventListener('click', () => { inp.value = b.dataset.v === 'max' ? Math.floor(walletBalance()) : b.dataset.v; sfx.uiTick(); upd(); }));
    slip.querySelector('.sl-x').addEventListener('click', () => { sel = null; root.querySelectorAll('.ob.sel').forEach(b => b.classList.remove('sel')); renderSlip(); });
    slip.querySelector('.sl-go').addEventListener('click', () => {
      // the market may have locked since the slip opened (audit): never send a buy while locked
      if (!open || !odds) { toast('Predictions are locked', 'Betting reopens before the next fight.', 'info'); sel = null; renderSlip(); return; }
      const st = Math.floor(+inp.value || 0), p = priceOf(m, o, lastT).price;
      try {
        // the wallet re-checks the lock, the open time and the live price itself (ctx = this bout's markets + the page clock)
        const r = api.buy(cycle, m.id, o.id, st, +p.toFixed(2), { markets: odds.markets, clock: clockOpts() });
        if (r && (r.ok === false || r.error)) throw new Error(r.error || 'Could not place the prediction');
        saveBetLabel(cycle, m.id, o.id, { label: o.label, market: m.title, red: names?.[0], blue: names?.[1] });
        sfx.cashRegister();
        toast('Prediction placed', `${o.label} · ${fmtInt(st)} PTS at ${fmtCents(p)} → pays ${fmtP(Math.round(st / p * 100) / 100)} PTS if it wins`, 'ok');
        sel = null; root.querySelectorAll('.ob.sel').forEach(b => b.classList.remove('sel')); renderSlip();
        onBalance && onBalance(true); renderPositions();
        try { dispatchEvent(new CustomEvent('ais:bet', { detail: { cycle, marketId: m.id, outcomeId: o.id } })); } catch {}
      } catch (e) { toast('Could not place prediction', e.message || String(e), 'bad'); }
    });
    upd();
    slip.classList.remove('pop'); void slip.offsetWidth; slip.classList.add('pop');
  }
  function renderPositions() {
    hist = shownHistory().filter(b => b.cycle === cycle); // a settled bet stays 'open' here until Vince announces the result
    if (!hist.length) { posEl.innerHTML = ''; return; }
    posEl.innerHTML = `<div class="pos-h">Your positions this fight</div>` + hist.map(b => {
      const m = odds?.markets.find(x => x.id === b.marketId), o = m?.outcomes.find(x => x.id === b.outcomeId);
      const st = b.status;
      return `<div class="pos"><span class="pos-l">${esc(o?.label || b.outcomeId)}<small>${esc(m?.title || b.marketId)} · ${fmtInt(b.pts)} @ ${fmtCents(b.price)}</small></span>
        ${st === 'open' ? `<span class="pos-v num">${fmtP(b.shares)} sh</span>` : `<span class="chip ${st}">${st === 'won' ? 'WON +' + fmtP(Math.round((b.payout - b.pts) * 100) / 100) : st === 'lost' ? 'LOST' : 'REFUND'}</span>`}</div>`;
    }).join('');
  }
  function applySettled() {
    root.classList.toggle('settled', !!settled);
    if (!settled || !odds) return;
    for (const m of odds.markets) {
      const win = settled[m.id];
      root.querySelectorAll(`.mkt[data-m="${m.id}"] [data-o]`).forEach(el => {
        el.classList.toggle('won', el.dataset.o === win); el.classList.toggle('lost', el.dataset.o !== win);
      });
      for (const o of m.outcomes) {
        const fin = win == null ? null : o.id === win ? 1 : 0;
        root.querySelectorAll(`.mkt[data-m="${m.id}"] [data-pct="${o.id}"]`).forEach(el => { el.textContent = fin == null ? '—' : fin ? '100%' : '0%'; });
        root.querySelectorAll(`.mkt[data-m="${m.id}"] [data-price="${o.id}"]`).forEach(el => { el.textContent = fin == null ? 'VOID' : fin ? 'WON' : '—'; });
      }
      if (m.id === 'winner') { const bar = root.querySelectorAll('.mkt[data-m="winner"] .win-bar i'); if (bar.length === 2 && win) { bar[0].style.width = win === m.outcomes[0].id ? '100%' : '0%'; bar[1].style.width = win === m.outcomes[1].id ? '100%' : '0%'; } }
      const card = root.querySelector(`.mkt[data-m="${m.id}"]`);
      if (card && !card.querySelector('.mkt-res')) {
        const o = m.outcomes.find(x => x.id === win);
        card.querySelector('.mkt-h').append(h('span.mkt-res.chip.won', o ? 'RESOLVED · ' + o.label : 'VOID · REFUNDED'));
      }
    }
  }
  function tick(t, force) {
    if (!odds || settled) return;
    if (!force && Math.abs(t - lastT) < 1) return;
    lastT = t;
    for (const m of odds.markets) for (const o of m.outcomes) {
      const { price } = priceOf(m, o, t);
      root.querySelectorAll(`.mkt[data-m="${m.id}"] [data-price="${o.id}"]`).forEach(el => { flashChange(el, fmtCents(price)); }); // v2: odds flash when they move (js/ui/fx.js)
      root.querySelectorAll(`.mkt[data-m="${m.id}"] [data-pct="${o.id}"]`).forEach(el => { el.textContent = fmtPct(price); });
      const sp = root.querySelector(`.mkt[data-m="${m.id}"] [data-spark="${o.id}"]`);
      if (sp) {
        const vals = []; for (let k = 45; k >= 0; k--) vals.push(priceOf(m, o, t - k * 2).price);
        const w = sp.classList.contains('sm') ? 54 : 90, hh = sp.classList.contains('sm') ? 18 : 24;
        const up = vals[vals.length - 1] >= vals[0];
        const col = o.id.startsWith('blue') || o.id === 'blue' ? 'var(--blue)' : o.id.startsWith('red') || o.id === 'red' ? 'var(--red)' : up ? 'var(--green)' : 'var(--loss)';
        const d = sparkPath(vals, w, hh), ey = d.split(' ').at(-1);
        sp.innerHTML = `<svg viewBox="-2 -2 ${w + 4} ${hh + 4}" width="${w}" height="${hh}"><path d="${d}" fill="none" stroke="${col}" stroke-width="1.6" stroke-linejoin="round" opacity=".9"/><circle cx="${w}" cy="${ey}" r="2.2" fill="${col}"/></svg>`;
      }
    }
    const vols = root.querySelectorAll('.mkt-v');
    odds.markets.forEach((m, i) => { const vol = m.outcomes.reduce((a, o) => a + (priceOf(m, o, t).volume || 0), 0); if (vols[i] && vol) vols[i].textContent = 'Vol ' + fmtVol(vol) + ' PTS'; });
    if (slip._upd && !slip.hidden) slip._upd();
  }
  return {
    get cycle() { return cycle; },
    /** a banner line above the markets (e.g. the next bout opened early); null restores the default */
    label(txt) { const el = root.querySelector('.mk-sub span'); const v = txt || 'Free-play points · prices in ¢ · a winning share pays 1 PTS'; if (el.textContent !== v) { el.textContent = v; root.classList.toggle('next', !!txt); } },
    reset(c, red, blue) { cycle = c; names = [red.name, blue.name]; odds = null; sel = null; settled = null; slip.hidden = true; skeleton(0); renderPositions(); root.classList.remove('settled'); },
    progress(p) { if (!odds) { const b = list.querySelector('.mk-load .bar i'); if (b) b.style.width = Math.round(p * 100) + '%'; } },
    setOdds(o) { odds = o; render(); renderPositions(); },
    tick,
    setState({ open: o, lockLeft, label, settledMap }) {
      if (o !== open) { open = o; if (!open) { sel = null; slip.hidden = true; root.querySelectorAll('.ob.sel').forEach(b => b.classList.remove('sel')); } }
      root.classList.toggle('locked', !open);
      status.className = 'chip mk-status ' + (settledMap ? 'won' : !odds ? '' : open ? 'open' : 'locked');
      const txt = settledMap ? 'SETTLED' : !odds ? 'PRICING…' : open ? 'OPEN · ' + fmtClock(lockLeft) : 'LOCKED';
      if (status.textContent !== txt) status.textContent = txt;
      if (settledMap && !settled) { settled = settledMap; applySettled(); renderPositions(); }
      lock.hidden = open || !!settledMap || !odds ? true : false;
      if (!open) { const c = lock.querySelector('.ml-c'); const v = fmtClock(lockLeft); if (c.textContent !== v) c.textContent = v; lock.querySelector('.ml-t').textContent = label || 'Predictions locked'; }
    },
    refreshPositions: renderPositions,
  };
}
