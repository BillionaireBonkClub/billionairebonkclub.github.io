// My bets (#/bets) for every sport: MMA's page plus a sport column (MMA / Robo Arena / Tennis). MMA bets behave exactly as on
// the MMA page (reveal gating via js/ui/reveal.js); robo and tennis bets are labelled with their match. (Tennis's copy of
// js/ui/robo/bets.js with the third sport: main.js routes #/bets here once the tennis glue is loaded.)
import { api, getState, walletHistory, betLabel } from '../api.js';
import { shownHistory, shownBalance, ensureReveal, revealMsOf, sportOf } from '../reveal.js';
import { h, esc, fmtInt, fmtCents, toast } from '../util.js';
import { tagOf as tagTennis } from './glue.js';
import { tagOf as tagRobo } from '../robo/glue.js';

const fmtP = (n) => (Math.abs(n - Math.round(n)) < 0.005 ? fmtInt(n) : (+n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const title = (kicker, t) => `<div class="sec-title"><div><div class="kicker">${kicker}</div><h1>${t}</h1></div></div>`;

export async function pageBetsAll(app, { shell }) {
  // a bet on the current bout shows no result before Vince announces it (js/ui/reveal.js): learn when that is first
  const cyc = getState().cycle;
  if (walletHistory().some(b => b.cycle === cyc)) await ensureReveal(cyc);
  app.innerHTML = ''; const d = h('div.page-enter'); app.append(d);
  const all = shownHistory(), walletBalance = shownBalance;
  let timer = 0;
  if (all.some(b => b.hidden)) {
    const next = Math.min(...all.filter(b => b.hidden).map(b => revealMsOf(b.cycle) ?? Date.now() + 5000));
    timer = setTimeout(() => { if (d.isConnected) pageBetsAll(app, { shell }); }, Math.max(200, Math.min(60000, next - Date.now() + 50)));
  }
  const open = all.filter(b => b.status === 'open'), done = all.filter(b => b.status !== 'open');
  const staked = done.reduce((a, b) => a + b.pts, 0), back = done.reduce((a, b) => a + (b.payout || 0), 0), pnl = back - staked;
  const sp = (b) => (typeof b.cycle === 'string' ? sportOf(b.cycle)?.id || 'other' : 'mma');
  const SPL = { mma: 'MMA', robo: 'ROBO', tennis: 'TENNIS', other: '?' };
  const tagOf = (b) => (sp(b) === 'robo' ? tagRobo(b.cycle) : sp(b) === 'tennis' ? tagTennis(b.cycle) : '#' + b.cycle);
  const lbl = (b) => betLabel(b.cycle, b.marketId, b.outcomeId) || {};
  const row = (b) => { const L = lbl(b), S = sp(b); return `<tr><td><span class="chip bp-sport-${S}">${SPL[S]}</span></td><td class="num muted">${esc(tagOf(b))}</td><td><b>${esc(L.label || b.outcomeId)}</b><br><small class="muted">${esc(L.market || b.marketId)}${L.title ? ` · ${esc(L.title)}` : L.red ? ` · ${esc(L.red)} vs ${esc(L.blue)}` : ''}</small></td>
    <td class="r num">${fmtInt(b.pts)}</td><td class="r num">${fmtCents(b.price)}</td><td class="r num hide-sm">${fmtP(b.shares)}</td>
    <td class="r">${b.status === 'open' ? '<span class="chip open">OPEN</span>' : `<span class="chip ${b.status}">${b.status.toUpperCase()}</span>`}</td>
    <td class="r num ${b.status === 'won' ? 'green' : b.status === 'lost' ? 'red' : ''}">${b.status === 'open' ? '<span class="muted">pays ' + fmtP(b.shares) + '</span>' : (b.payout - b.pts >= 0 ? '+' : '') + fmtP(Math.round((b.payout - b.pts) * 100) / 100)}</td></tr>`; };
  const tbl = (rows, empty) => rows.length ? `<table class="tbl"><thead><tr><th>Sport</th><th>Match</th><th>Prediction</th><th class="r">Stake</th><th class="r">Price</th><th class="r hide-sm">Shares</th><th class="r">Status</th><th class="r">P&amp;L</th></tr></thead><tbody>${rows.map(row).join('')}</tbody></table>` : `<div class="empty">${empty}</div>`;
  d.innerHTML = title('Free-play wallet', 'My bets') + `
    <div class="kpis">
      <div class="card kpi"><small>Balance</small><b class="num disp">${fmtP(walletBalance())}</b><span>PTS${walletBalance() < 1 && api.topUp ? ' <button class="btn btn-sm wb-top">Top up / reset to 10,000</button>' : ''}</span></div>
      <div class="card kpi"><small>Open predictions</small><b class="num disp">${open.length}</b><span>${fmtInt(open.reduce((a, b) => a + b.pts, 0))} PTS staked</span></div>
      <div class="card kpi"><small>Settled</small><b class="num disp">${done.length}</b><span>${done.filter(b => b.status === 'won').length} won</span></div>
      <div class="card kpi ${pnl >= 0 ? 'kpos' : 'kneg'}"><small>Profit / loss</small><b class="num disp">${pnl >= 0 ? '+' : ''}${fmtP(Math.round(pnl * 100) / 100)}</b><span>PTS all time</span></div>
    </div>
    <div class="card"><div class="card-h"><h2>Open</h2></div>${tbl(open, 'No open predictions. <a class="accent" href="#/">MMA predictions open 2 minutes before every fight →</a> <a class="accent" href="#/robo">Robo Arena: every 5 minutes →</a> <a class="accent" href="#/tennis">Tennis: 12:00–18:00 UTC →</a>')}</div>
    <div class="card" style="margin-top:16px"><div class="card-h"><h2>Settled</h2></div>${tbl(done.slice(0, 100), 'Nothing settled yet.')}</div>`;
  d.querySelector('.wb-top')?.addEventListener('click', () => {
    const r = api.topUp && api.topUp();
    if (r && r.ok) { toast('Wallet topped up', 'Back to 10,000 PTS. Your history is kept.', 'ok'); shell?.refreshBalance?.(true); pageBetsAll(app, { shell }); }
    else toast('No top-up', (r && r.error) || 'Top-ups are only for an empty wallet.', 'info');
  });
  return () => clearTimeout(timer);
}
