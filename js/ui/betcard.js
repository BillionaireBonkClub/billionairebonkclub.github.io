// MY BETS: the chip in the top bar (next to the PTS balance) and its top-right bet card popover. The chip counts your
// bets on the current bout, pulses when you place one and flags the win / loss, but only once Vince has announced the
// result (js/ui/reveal.js). The card lists, for the current bout and then any other open bout, every bet's market and
// pick, entry price (¢ and decimal odds), stake, potential return and profit, and its status: open, locked, won / lost.
import { getState, fightStartMs, lockLead, betLabel } from './api.js';
import { h, esc, fmtInt, fmtCents } from './util.js';
import { shownHistory, isRevealed, ensureReveal, SPORTS_EXT } from './reveal.js';

const fmtP = (n) => (Math.abs(n - Math.round(n)) < 0.005 ? fmtInt(n) : (+n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const r2 = (x) => Math.round(x * 100) / 100;
const sgn = (x) => (x > 0.004 ? '+' : x < -0.004 ? '−' : '') + fmtP(Math.abs(r2(x)));
const TICKET = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4z"/><path d="M10 6v12" stroke-dasharray="2 2.4"/></svg>';

export function createBetCard() {
  const right = document.querySelector('.top-right'); if (!right) return null;
  const chip = h('button.bets-chip', { type: 'button', title: 'My bets', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' });
  chip.innerHTML = `<span class="bc-ico">${TICKET}</span><span class="bc-l"><span class="bc-w">MY </span>BETS</span><span class="bc-n num">0</span><span class="bc-res num" hidden></span>`;
  const wallet = right.querySelector('.wallet-pill');
  if (wallet) wallet.before(chip); else right.prepend(chip);
  const pop = h('div.bet-pop', { role: 'dialog', 'aria-label': 'My bets', hidden: true });
  document.body.append(pop);
  let open = false, lastChip = '', lastPop = '';

  /** the bets the card shows: the current bout's, then every other bout with a bet still open (statuses as the UI may show them) */
  function model() {
    const now = Date.now(), s = getState(now), cyc = s.cycle;
    const all = shownHistory(now).filter(b => b.cycle >= 0);
    const by = new Map();
    for (const b of all) { if (!by.has(b.cycle)) by.set(b.cycle, []); by.get(b.cycle).push(b); }
    // (no bet on the current bout yet: the last bout's bets stay on the card, with their result)
    const cur = by.has(cyc) ? cyc : by.has(cyc - 1) ? cyc - 1 : cyc;
    const cycles = [...by.keys()].filter(c => c === cur || by.get(c).some(b => b.status === 'open')).sort((a, b) => (a === cur ? -1 : b === cur ? 1 : a - b));
    const groups = cycles.map(c => {
      const bets = by.get(c).slice().sort((a, b) => (a.at || 0) - (b.at || 0) || (a.id || 0) - (b.id || 0));
      const locked = now >= fightStartMs(c, now) - lockLead() * 1000;
      const revealed = isRevealed(c, now) && bets.some(b => b.status !== 'open');
      return { cycle: c, bets, locked, revealed, live: c === cyc, names: bets.map(b => betLabel(b.cycle, b.marketId, b.outcomeId)).find(L => L?.red) || null };
    });
    // the chip's bout: the current one; once its result is out and you have bets on the next one, the next one
    let focus = groups.find(g => g.cycle === cur) || null;
    const nx = groups.find(g => g.cycle === cyc + 1);
    if (nx && (!focus || focus.revealed)) focus = nx;
    // other sports (Robo Arena): their own groups after MMA's, labelled; on that sport's pages the chip follows its match
    const ext = [];
    for (const d of SPORTS_EXT) {
      let gs = []; try { gs = d.groups ? d.groups(shownHistory(now).filter(b => typeof b.cycle === 'string' && d.owns(b.cycle)), now) : []; } catch (e) { gs = []; }
      for (const g of gs) ext.push({ ...g, sport: d.id, sportLabel: d.label });
      if (d.active && d.active()) focus = gs.find(g => g.focus) || null;
    }
    if (ext.length) for (const g of groups) g.sportLabel = 'MMA';
    return { groups: groups.concat(ext), focus, cyc };
  }
  const stOf = (b, g) => (b.status === 'open' ? (g.locked ? 'locked' : 'open') : b.status);
  function renderChip(M) {
    const f = M.focus, n = f ? f.bets.length : 0;
    let res = '', cls = '';
    if (f && f.revealed) {
      const staked = f.bets.reduce((a, b) => a + b.pts, 0), back = f.bets.reduce((a, b) => a + (b.payout || 0), 0), pnl = back - staked;
      cls = pnl > 0.004 ? 'won' : f.bets.every(b => b.status === 'refund') ? 'refund' : 'lost';
      res = cls === 'won' ? 'WON ' + sgn(pnl) : cls === 'refund' ? 'VOID' : 'LOST ' + sgn(pnl);
    }
    const key = n + '|' + res + '|' + cls;
    if (key === lastChip) return;
    lastChip = key;
    chip.classList.toggle('has', n > 0); chip.classList.toggle('won', cls === 'won'); chip.classList.toggle('lost', cls === 'lost');
    chip.querySelector('.bc-n').textContent = n;
    const r = chip.querySelector('.bc-res'); r.textContent = res; r.hidden = !res;
    chip.title = n ? `My bets: ${n} on ${f.tag || 'bout #' + f.cycle}${res ? ' · ' + res : ''}` : 'My bets';
  }
  function renderPop(M) {
    let pend = 0, potRet = 0, settledNet = 0, anySettled = false, stakedAll = 0;
    const group = (g) => {
      const head = g.names?.title ? esc(g.names.title) : g.names ? `${esc(g.names.red)} <i>vs</i> ${esc(g.names.blue)}` : 'Bout #' + g.cycle;
      const gst = g.revealed ? 'RESULT' : g.locked ? (g.live ? 'LIVE · LOCKED' : 'LOCKED') : 'OPEN';
      const gcls = g.revealed ? 'refund' : g.locked ? 'locked' : 'open';
      const rows = g.bets.map(b => {
        const st = stOf(b, g), ret = r2(b.shares), pr = r2(ret - b.pts), L = betLabel(b.cycle, b.marketId, b.outcomeId) || {};
        stakedAll += b.pts;
        if (st === 'open' || st === 'locked') { pend += b.pts; potRet += ret; }
        else { anySettled = true; settledNet += (b.payout || 0) - b.pts; }
        const chipTxt = st === 'won' ? 'WON ' + sgn(r2(b.payout - b.pts)) : st === 'lost' ? 'LOST' : st === 'refund' ? 'REFUND' : st === 'locked' ? 'LOCKED' : 'OPEN';
        return `<div class="bp-bet ${st}">
          <div class="bp-top"><span class="bp-sel"><b>${esc(L.label || b.outcomeId)}</b><small>${esc(L.market || b.marketId)}</small></span><span class="chip ${st}">${chipTxt}</span></div>
          <div class="bp-nums">
            <span><small>Price</small><b class="num">${fmtCents(b.price)} <em>· ${(1 / b.price).toFixed(2)}</em></b></span>
            <span><small>Stake</small><b class="num">${fmtP(b.pts)}</b></span>
            <span><small>${st === 'won' || st === 'lost' || st === 'refund' ? 'Returned' : 'Returns'}</small><b class="num">${fmtP(st === 'open' || st === 'locked' ? ret : r2(b.payout || 0))}</b></span>
            <span><small>Profit</small><b class="num ${st === 'lost' ? 'bp-neg' : st === 'refund' ? '' : 'bp-pos'}">${st === 'lost' ? sgn(-b.pts) : st === 'refund' ? '0' : st === 'won' ? sgn(r2(b.payout - b.pts)) : sgn(pr)}</b></span>
          </div></div>`;
      }).join('');
      return `<section class="bp-g${g.sport ? ' bp-' + g.sport : ''}"><div class="bp-gh">${g.sportLabel ? `<span class="bp-sport">${esc(g.sportLabel)}</span>` : ''}<span class="bp-bout num">${g.tag ? esc(g.tag) : '#' + g.cycle}</span><span class="bp-m">${head}</span><span class="chip ${gcls}">${gst}</span></div>${rows}</section>`;
    };
    const body = M.groups.length ? M.groups.map(group).join('') : `<div class="bp-empty"><b>No predictions yet</b><span>Pick a market in the Predictions panel on the live page. Your bets show up here once you lock them in.</span></div>`;
    const tot = M.groups.length ? `<div class="bp-tot">
        <span><small>Staked</small><b class="num">${fmtP(stakedAll)}</b></span>
        <span><small>Pending</small><b class="num">${fmtP(pend)}</b></span>
        <span><small>To return</small><b class="num">${fmtP(r2(potRet))}</b></span>
        <span><small>${anySettled ? 'Result' : 'Profit'}</small><b class="num ${anySettled ? (settledNet >= 0 ? 'bp-pos' : 'bp-neg') : 'bp-pos'}">${anySettled ? sgn(r2(settledNet)) : sgn(r2(potRet - pend))}</b></span>
      </div>` : '';
    const html = `<div class="bp-h"><span class="bp-ico">${TICKET}</span><h2>My bets</h2><span class="bp-sub">Free-play PTS · a winning share pays 1 PTS</span><button class="bp-x" type="button" title="Close (Esc)" aria-label="Close">✕</button></div>
      <div class="bp-list">${body}</div>${tot}<a class="bp-all" href="#/bets">All my bets ›</a>`;
    if (html === lastPop) return;
    lastPop = html;
    const sc = pop.querySelector('.bp-list')?.scrollTop || 0;
    pop.innerHTML = html;
    const list = pop.querySelector('.bp-list'); if (list) list.scrollTop = sc;
  }
  function refresh(bump) {
    let M; try { M = model(); } catch (e) { return; } // the schedule is not loaded yet
    renderChip(M);
    if (open) renderPop(M);
    if (bump) { chip.classList.remove('pulse'); void chip.offsetWidth; chip.classList.add('pulse'); }
  }
  function place() {
    const tb = document.getElementById('topbar'), r = tb ? tb.getBoundingClientRect() : { bottom: 60 };
    const cr = chip.getBoundingClientRect();
    pop.style.top = Math.round(Math.max(r.bottom, cr.bottom) + 8) + 'px';
  }
  function setOpen(on) {
    if (open === on) return;
    open = on; chip.setAttribute('aria-expanded', String(on)); chip.classList.toggle('on', on);
    if (on) { lastPop = ''; place(); refresh(); pop.hidden = false; pop.classList.remove('in'); void pop.offsetWidth; pop.classList.add('in'); ensureReveal().then(() => refresh()); }
    else pop.hidden = true;
  }
  chip.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); setOpen(!open); });
  pop.addEventListener('click', (e) => { if (e.target.closest('.bp-x') || e.target.closest('.bp-all')) setOpen(false); });
  document.addEventListener('pointerdown', (e) => { if (open && !pop.contains(e.target) && !chip.contains(e.target)) setOpen(false); }, true);
  addEventListener('keydown', (e) => { if (open && e.key === 'Escape') { setOpen(false); chip.focus(); } });
  addEventListener('resize', () => open && place());
  addEventListener('hashchange', () => setOpen(false));
  addEventListener('ais:bet', () => refresh(true));
  refresh();
  setInterval(() => refresh(), 1000);
  return { refresh, open: () => setOpen(true), close: () => setOpen(false), el: chip };
}
