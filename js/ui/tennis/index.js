// #/tennis router: the live channel (or the closed-hours state) and its sub-pages.
// Career pages (v2): /rankings (leaderboard), /champions (titles roll), /coaches; the player page carries the career.
const EXTRA_NAV = [['rankings', 'Rankings'], ['champions', 'Champions'], ['coaches', 'Coaches']];
/** the shared tennis sub-nav (index.html, BRAND) gets the career links if it does not have them yet */
function ensureNav() {
  const nav = typeof document !== 'undefined' && document.getElementById('subNavTennis');
  if (!nav) return;
  const before = nav.querySelector('a[data-r="bets"]');
  for (const [r, label] of EXTRA_NAV) {
    if (nav.querySelector(`a[data-r="${r}"]`)) continue;
    const a = document.createElement('a'); a.href = '#/tennis/' + r; a.dataset.r = r; a.textContent = label;
    nav.insertBefore(a, before || null);
  }
}
export async function mountTennis(app, { arg, params, shell, parts }) {
  ensureNav();
  const sub = parts[1] || 'live';
  for (const [r] of EXTRA_NAV) document.querySelector(`#subNavTennis a[data-r="${r}"]`)?.classList.toggle('on', sub === r);
  if (sub === 'live') { const m = await import('./live.js'); return m.mountTennisLive(app, shell); }
  const P = await import('./pages.js');
  const fn = { draw: P.pageDraw, results: P.pageResults, players: P.pagePlayers, player: P.pagePlayer, schedule: P.pageSchedule, replay: P.pageReplay,
    rankings: P.pageRankings, champions: P.pageChampions, coaches: P.pageCoaches }[sub];
  if (!fn) { app.innerHTML = '<div class="card empty">Page not found. <a class="accent" href="#/tennis">Back to Centre Court ›</a></div>'; return null; }
  return fn(app, { arg: parts[2], params, shell });
}
