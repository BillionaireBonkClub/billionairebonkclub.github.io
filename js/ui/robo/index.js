// #/robo router: the live channel and its sub-pages.
export async function mountRobo(app, { arg, params, shell, parts }) {
  const sub = parts[1] || 'live';
  if (sub === 'live') { const m = await import('./live.js'); return m.mountRoboLive(app, shell); }
  const P = await import('./pages.js');
  const fn = { standings: P.pageStandings, results: P.pageResults, robots: P.pageRobots, robot: P.pageRobot, schedule: P.pageSchedule, leaderboard: P.pageLeaderboard, champions: P.pageChampions }[sub];
  if (!fn) { app.innerHTML = '<div class="card empty">Page not found. <a class="accent" href="#/robo">Back to the live arena ›</a></div>'; return null; }
  return fn(app, { arg: parts[2], params, shell });
}
