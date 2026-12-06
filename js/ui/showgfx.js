// Broadcast graphics for the v2 show: backstage systems check, last-fight cards, "what they learned",
// brain dossiers, head-to-head, form, and the post-fight breakdown cards. Pure HTML builders:
// buildGfx(kind, D) → { key, place: 'l3' | 'card', html }. D = the show data assembled by live.js.
import { esc, cap, fmtClock, STYLE_LABEL, ATTR_LABEL, campLabel, recordStr, techName, METHOD_LABEL } from './util.js';
import { portraitSVG } from './portrait.js';
import { roundSecs as D_RS } from './api.js';
import { boutTxt } from './division.js';

const CN = ['RED', 'BLUE'];
const isDec = (m) => ['DEC', 'SPLIT', 'DRAW'].includes(m);
const formArr = (b) => (Array.isArray(b?.form) ? b.form : String(b?.form || '').split('')).filter(x => /^[WLD]$/.test(x)).slice(-5);
export function streakTxt(b) {
  const s = b?.streak;
  if (s == null) return '';
  if (typeof s === 'number') return s > 0 ? 'W' + s : s < 0 ? 'L' + (-s) : '—';
  if (typeof s === 'object') return (s.type || s.kind || '').charAt(0).toUpperCase() + (s.n ?? s.count ?? '');
  return String(s);
}
export const formPills = (b) => { const f = formArr(b); return f.length ? `<span class="form">${f.map(x => `<i class="f-${x}">${x}</i>`).join('')}</span>` : '<span class="dim">—</span>'; };
export function howTxt(s) {
  if (!s) return '';
  if (isDec(s.method)) return s.detail || METHOD_LABEL[s.method] || 'Decision';
  return `${s.method === 'SUB' ? 'SUB' : s.method}${s.detail ? ' · ' + s.detail : ''}`;
}
export function deltas(b, n = 4) {
  return Object.entries(b?.attrDelta || {}).filter(([, v]) => Math.abs(v) >= 0.5).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1])).slice(0, n);
}
const dchip = ([k, v]) => `<span class="dchip ${v > 0 ? 'up' : 'dn'}">${esc(ATTR_LABEL[k] || k)} <b>${v > 0 ? '+' : '−'}${Math.abs(Math.round(v))}</b></span>`;

function head(kicker, title, corner = null) {
  return `<div class="g-head ${corner == null ? '' : 'c' + corner}"><span class="g-kick">${esc(kicker)}</span><span class="g-title disp">${esc(title)}</span></div>`;
}
function lastBlock(f, s, nameOf, i) {
  if (!s) return `<div class="g-last c${i}"><div class="gl-top"><span class="gl-name disp">${esc(f.name)}</span></div><div class="gl-none">No fight on file yet · ${esc(recordStr(f))}</div></div>`;
  const opp = nameOf(s.oppId);
  const km = (s.keyMoments || []).slice(0, 2).map(m => `<li><span class="num">${m.t != null ? fmtClock(m.t - (Math.max(1, Math.ceil(m.t / (s.roundSecs || D_RS()) - 1e-9)) - 1) * (s.roundSecs || D_RS())) : ''}</span>${esc(m.text || '')}</li>`).join('');
  return `<div class="g-last c${i}">
    <div class="gl-top"><span class="gl-res r-${s.res}">${s.res}</span><span class="gl-name disp">${esc(f.name)}</span><span class="gl-vs">vs ${esc(opp)}</span></div>
    <div class="gl-how disp">${esc(howTxt(s))}</div>
    <div class="gl-when">${isDec(s.method) ? `After ${s.rounds || (s.raw?.season === 1 ? 2 : 3)} rounds` : `Round ${s.round} · ${fmtClock(s.time)}`}${s.title ? ' · <b class="gold">TITLE FIGHT</b>' : ''} · ${s.raw?.season === 1 ? 'Season 1 · Bout #' + s.cycle : boutTxt(s.cycle)}</div>
    ${km ? `<ul class="gl-km">${km}</ul>` : ''}</div>`;
}
function learnedBlock(f, b, i) {
  const camp = b?.camp, ds = deltas(b, 4);
  if (!camp && !ds.length) return `<div class="g-learn c${i}"><div class="gln-name disp">${esc(f.name)}</div><div class="gl-none">No camp data yet.</div></div>`;
  return `<div class="g-learn c${i}">
    <div class="gln-name disp">${esc(f.name)}</div>
    ${camp ? `<div class="gln-k">CAMP FOCUS</div><div class="gln-focus disp">${esc(campLabel(camp.focus))}</div><div class="gln-txt">${esc(camp.text || '')}</div>` : ''}
    ${ds.length ? `<div class="gln-k">ATTRIBUTES VS BASE</div><div class="gln-d">${ds.map(dchip).join('')}</div>` : ''}</div>`;
}
function habitBars(h) {
  const rows = Object.entries(h || {}).filter(([, v]) => typeof v === 'number').slice(0, 5);
  return rows.map(([k, v]) => {
    const frac = v <= 1 ? v : Math.min(1, v / 12), lbl = cap(k.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ')).replace(/ Per /, ' per ');
    const val = v <= 1 ? Math.round(v * 100) + '%' : (Math.round(v * 10) / 10);
    return `<div class="hb"><span>${esc(lbl)}</span><div class="hb-bar"><i style="width:${Math.round(frac * 100)}%"></i></div><b class="num">${val}</b></div>`;
  }).join('');
}

/** D = { red, blue, brains:[b,b], last:[s,s], h2h, storylines, nameOf(id), odds, title, stats, moments, winner, result, career } */
export function buildGfx(kind, D, corner = 0) {
  const F = [D.red, D.blue], c = corner ?? 0, f = F[c], b = D.brains?.[c];
  switch (kind) {
    case 'walkline': {
      const P = f.personality || {}, line = P.walkoutLine || P.catchphrases?.[0] || '';
      const kick = (f.champion ? 'THE CHAMPION' : c ? 'BLUE CORNER' : 'RED CORNER') + ' · ' + recordStr(f);
      return {
        key: 'walk' + c + f.id, place: 'l3', html: `<div class="g-panel">${head(kick, f.name, c)}
        <div class="gd-n">“${esc(line)}”</div>${STYLE_LABEL[f.style] ? `<div class="gl-when">${esc(STYLE_LABEL[f.style])}${D.finale ? ' · <b class="gold">SEASON FINALE · FOR THE BELT</b>' : D.main ? ' · <b class="gold">MAIN EVENT · 5 ROUNDS</b>' : ''}${D.div?.rows?.[c] ? ` · #${D.div.rows[c].rank} · ${esc(divRec(D.div.rows[c]))} today` : ''}</div>` : ''}</div>` };
    }
    case 'open': return {
      key: 'open' + D.red.id + D.blue.id, place: 'card', wide: true, html: `
      <div class="g-open">
        <div class="go-k">${D.finale ? 'SEASON FINALE · 5 ROUNDS · FOR THE BELT · ' : D.main ? 'MAIN EVENT · 5 ROUNDS · ' : '3 ROUNDS · '}AI FIGHT NIGHT · PRE-FIGHT SHOW</div>
        <div class="go-vs"><span class="c0 disp">${esc(D.red.name)}</span><i class="disp">VS</i><span class="c1 disp">${esc(D.blue.name)}</span></div>
        <div class="go-s">${esc(STYLE_LABEL[D.red.style] || '')} · ${esc(dRec(D, 0))} &nbsp;—&nbsp; ${esc(STYLE_LABEL[D.blue.style] || '')} · ${esc(dRec(D, 1))}</div>
        <div class="go-hosts"><span><b>REX CALLOWAY</b> play-by-play</span><span><b>DR. NINA VOLT</b> analyst</span></div>
      </div>` };
    case 'syscheck': {
      const keys = ['power', 'speed', 'stamina', 'striking', 'kicking', 'grappling'];
      const base = f.baseAttrs || f.attrs, ad = b?.attrDelta || {};
      return {
        key: 'sys' + f.id + (b?.fights ?? ''), place: 'l3', html: `
        <div class="g-sys c${c}">
          <div class="gs-por">${portraitSVG(f, { corner: c })}</div>
          <div class="gs-b">
            <div class="gs-k"><span class="gs-dot"></span>SYSTEMS CHECK · ${esc(f.model || '')} · ${CN[c]} CORNER</div>
            <div class="gs-name disp">${esc(f.name)} <small>“${esc(f.nickname || '')}”</small></div>
            <div class="gs-bars">${keys.map((k, j) => { const v = f.attrs?.[k] ?? 50, d = Math.round(ad[k] || 0); return `<div class="gsb" style="--d:${j * 0.12}s"><span>${esc(ATTR_LABEL[k])}</span><div class="gsb-t"><i style="width:${v}%"></i></div><b class="num">${v}${d ? `<em class="${d > 0 ? 'up' : 'dn'}">${d > 0 ? '+' : '−'}${Math.abs(d)}</em>` : ''}</b></div>`; }).join('')}</div>
            <div class="gs-st"><span><i class="ok"></i>ARMOUR BOLTED</span><span><i class="ok"></i>BATTERY 100%</span><span><i class="ok"></i>${b ? `BRAIN SYNC · ${b.fights} FIGHTS · ${Math.round(b.xp || 0).toLocaleString('en-US')} XP` : 'AGENT ONLINE'}</span></div>
          </div>
        </div>` };
    }
    case 'last':
      if (D.place === 'l3') return { key: 'lastl3' + c + f.id, place: 'l3', html: `<div class="g-panel">${head('LAST FIGHT', f.name, c)}${lastBlock(f, D.last?.[c], D.nameOf, c)}</div>` };
      return { key: 'last' + c + D.red.id + D.blue.id, place: 'card', html: `${head('STORYLINES', 'LAST TIME OUT')}<div class="g-two">${[0, 1].map(i => `<div class="${i === c ? 'hot' : ''}">${lastBlock(F[i], D.last?.[i], D.nameOf, i)}</div>`).join('')}</div>` };
    case 'learned':
      if (D.place === 'l3') return { key: 'lrnl3' + c + f.id, place: 'l3', html: `<div class="g-panel">${head('WHAT HE LEARNED', f.name, c)}${learnedBlock(f, b, c)}</div>` };
      return { key: 'lrn' + c + D.red.id + D.blue.id, place: 'card', html: `${head('THE BRAIN', 'WHAT THEY LEARNED')}<div class="g-two">${[0, 1].map(i => `<div class="${i === c ? 'hot' : ''}">${learnedBlock(F[i], D.brains?.[i], i)}</div>`).join('')}</div>` };
    case 'gameplan': {   // v6 (Season 4+): the head coach's game plan (CONTRACT-V6 §3)
      const P = D.coach?.[c]; if (!P || P.default) return null;
      const chips = (P.phrases || []).slice(0, 5).map(x => `<span class="dchip up">${esc(x)}</span>`).join('');
      return { key: 'gp' + c + f.id + (D.cycle ?? ''), place: 'l3', html: `<div class="g-panel">${head("THE COACH'S GAME PLAN", f.name, c)}
        ${P.keyToVictory ? `<div class="gd-n">“${esc(P.keyToVictory)}”</div>` : ''}
        <div class="gln-d">${chips}</div>
        ${(P.speech || []).slice(0, 2).map(x => `<div class="gln-txt">${esc(x)}</div>`).join('')}</div>` };
    }
    case 'dossier': {
      const opp = F[1 - c], d = b?.dossiers?.[opp.id];
      const html = d ? `${head('BRAIN FILE', `${f.name} ON ${opp.name}`, c)}
        <div class="g-dos"><div class="gd-m"><span><b class="num">${d.meetings ?? 0}</b><small>MEETINGS</small></span><span><b class="num">${d.w ?? 0}-${d.l ?? 0}</b><small>RECORD</small></span></div>
        <div class="gd-h">${habitBars(d.habits) || '<div class="dim">No habits logged.</div>'}</div>
        ${(d.notes || []).slice(0, 2).map(n => `<div class="gd-n">“${esc(n)}”</div>`).join('')}</div>` : `${head('BRAIN FILE', `${f.name} ON ${opp.name}`, c)}<div class="g-dos"><div class="gl-none">First meeting. Building the file from scouting data.</div></div>`;
      return { key: 'dos' + c + f.id + opp.id, place: D.place === 'l3' ? 'l3' : 'card', html: D.place === 'l3' ? `<div class="g-panel">${html}</div>` : html };
    }
    case 'h2h': {
      const h = D.h2h;
      const list = (h?.fights || []).slice(0, 3).map(s => `<li><span class="num">#${s.cycle}</span><b>${esc(s.winner == null ? 'Draw' : D.nameOf(s.winner ? s.blue : s.red))}</b> ${esc(howTxt(s))}${isDec(s.method) ? '' : ` · R${s.round}`}</li>`).join('');
      return { key: 'h2h' + D.red.id + D.blue.id, place: 'card', html: `${head('HEAD TO HEAD', h?.meetings ? (h.meetings > 1 ? `${h.meetings} PREVIOUS MEETINGS` : 'THE REMATCH') : 'FIRST MEETING')}
        <div class="g-h2h"><div class="gh-s c0"><span class="disp">${esc(D.red.name)}</span><b class="num disp">${h?.a ?? 0}</b></div><div class="gh-mid">${h?.draws ? `<small>${h.draws} DRAW${h.draws > 1 ? 'S' : ''}</small>` : '<small>WINS</small>'}</div><div class="gh-s c1"><b class="num disp">${h?.b ?? 0}</b><span class="disp">${esc(D.blue.name)}</span></div></div>
        ${list ? `<ul class="gh-list">${list}</ul>` : `<div class="gl-none">Never met. ${esc(STYLE_LABEL[D.red.style] || '')} against ${esc(STYLE_LABEL[D.blue.style] || '')}: both agents have been studying the tape.</div>`}` };
    }
    case 'form': return {
      key: 'form' + D.red.id + D.blue.id, place: 'card', html: `${head('FORM GUIDE', 'COMING IN')}
      <div class="g-form">${[0, 1].map(i => { const x = F[i], bb = D.brains?.[i]; return `<div class="gf c${i}"><div class="gf-n disp">${esc(x.name)}</div>
        <div class="gf-r"><span><small>TODAY</small><b class="num">${esc(D.div?.rows?.[i] ? divRec(D.div.rows[i]) : recordStr(x))}</b></span><span><small>RANK</small><b>${D.div?.rows?.[i] ? (D.div.rows[i].champion ? 'C · ' : '') + '#' + D.div.rows[i].rank : x.champion ? 'C' : '#' + (x.rank ?? '—')}</b></span><span><small>STREAK</small><b>${esc(D.div?.rows?.[i]?.streak || streakTxt(bb) || '—')}</b></span></div>
        <div class="gf-f"><small>LAST 5</small>${formPills(bb)}</div></div>`; }).join('')}</div>` };
    case 'stats': {
      const st = D.stats; if (!st) return null;
      const rows = [['Sig. strikes', st[0].sigLanded, st[1].sigLanded], ['Head', st[0].head, st[1].head], ['Body', st[0].body, st[1].body], ['Legs', st[0].legs, st[1].legs], ['Takedowns', st[0].td, st[1].td], ['Knockdowns', st[0].kd, st[1].kd], ['Control', fmtClock(st[0].ctrl), fmtClock(st[1].ctrl)]];
      return { key: 'stats' + D.cycle, place: 'card', html: `${head('THE BREAKDOWN', 'FIGHT STATS')}
        <div class="g-stats"><div class="gst-h"><span class="c0 disp">${esc(D.red.name)}</span><span class="c1 disp">${esc(D.blue.name)}</span></div>
        ${rows.map(([l, a, bb]) => `<div class="gst"><b class="num">${a}</b><span>${l}</span><b class="num">${bb}</b></div>`).join('')}</div>` };
    }
    case 'moments': return {
      key: 'mom' + D.cycle, place: 'card', html: `${head('THE BREAKDOWN', 'KEY MOMENTS')}
      <ul class="g-mom">${(D.moments || []).slice(0, 5).map(m => `<li class="c${m.actor ?? 0}"><span class="num">R${Math.max(1, Math.ceil(m.t / (D.roundSecs || D_RS()) - 1e-9))} ${fmtClock(m.t - (Math.max(1, Math.ceil(m.t / (D.roundSecs || D_RS()) - 1e-9)) - 1) * (D.roundSecs || D_RS()))}</span>${esc(m.text)}</li>`).join('') || '<li>No standout moments.</li>'}</ul>` };
    case 'verdict': {
      const R = D.result, w = R?.winner, W = w == null ? null : F[w], L = w == null ? null : F[1 - w];
      return { key: 'ver' + D.cycle, place: 'card', html: `${head('THE VERDICT', W ? W.name + ' WINS' : 'A DRAW')}
        <div class="g-ver"><div class="gv-m disp">${esc(R ? (isDec(R.method) ? (R.detail || 'Decision') : `${R.method} · ${R.detail || ''}`) : '')}</div>
        <div class="gv-w">${R && !isDec(R.method) ? `Round ${R.round} · ${fmtClock(R.time)}` : `After ${D.rounds || 3} rounds`}</div>
        ${W ? `<div class="gv-r"><span class="c${w}"><small>WINNER</small><b class="disp">${esc(W.name)}</b><em>${esc(D.nextFor?.[w] || '')}</em></span><span class="c${1 - w}"><small>BACK TO CAMP</small><b class="disp">${esc(L.name)}</b><em>${esc(D.nextFor?.[1 - w] || '')}</em></span></div>` : ''}</div>` };
    }
    /* ---- v4: the SEASON FINALE show and the season wrap ---- */
    case 'finale': {
      const R0 = D.div?.rows || [];
      const side = (x, i) => `<div class="gfn-s c${i}"><div class="gfn-por">${portraitSVG(x, { corner: i })}</div><div class="gfn-r">${R0[i]?.champion || x.champion ? '<b class="gold">THE CHAMPION</b>' : '<b>THE CHALLENGER</b>'}</div><div class="gfn-n disp">${esc(x.name)}</div><div class="gfn-m num">${esc(dRec(D, i))}${R0[i] ? ` · #${R0[i].rank} · ${R0[i].pts} PTS` : ''}</div></div>`;
      return { key: 'fin' + D.red.id + D.blue.id, place: 'card', wide: true, html: `
        <div class="g-fin"><div class="gfn-k">SEASON ${esc(D.season ?? '')} FINALE · THE TITLE FIGHT · 5 × ${D.roundSecs || D_RS()} S</div>
        <div class="gfn-row">${side(D.red, 0)}<div class="gfn-belt"><span class="gfn-ico">${BELT}</span><i class="disp">VS</i></div>${side(D.blue, 1)}</div>
        <div class="gfn-s2">The belt changes hands only here. The day decided who gets the shot.</div></div>` };
    }
    case 'table': {
      const T = (D.table || D.div?.table || []).slice(0, 8);
      if (!T.length) return null;
      const ids = [D.red.id, D.blue.id];
      return { key: 'tbl' + D.cycle + T.map(r => r.id + r.pts).join(''), place: 'card', html: `${head(`SEASON ${D.season ?? ''} · THE DIVISION`, D.wrap ? 'FINAL TABLE' : 'THE TABLE')}
        <table class="g-tbl"><thead><tr><th>#</th><th>FIGHTER</th><th>W-L-D</th><th>PTS</th><th>LAST 5</th></tr></thead><tbody>
        ${T.map(r => `<tr class="${ids.includes(r.id) ? 'hot' : ''} ${r.rank === 2 && !D.wrap ? 'tl' : ''}"><td>${r.champion ? '<span class="gt-c">C</span>' : r.rank}</td><td class="disp">${esc(D.nameOf ? D.nameOf(r.id) : r.id)}</td><td class="num">${esc(divRec(r))}</td><td class="num"><b>${r.pts ?? ''}</b></td><td>${(r.last5 || []).length ? `<span class="form">${r.last5.slice(0, 5).map(x => `<i class="f-${x}">${x}</i>`).join('')}</span>` : ''}</td></tr>`).join('')}
        </tbody></table>` };
    }
    case 'stakes': {
      const R0 = D.div?.rows || [], st = D.div?.stakes || [];
      return { key: 'stk' + D.red.id + D.blue.id, place: 'card', html: `${head('THE STAKES', 'FIVE ROUNDS FOR THE BELT')}
        <div class="g-form">${[0, 1].map(i => `<div class="gf c${i}"><div class="gf-n disp">${esc(F[i].name)}</div>
          <div class="gf-r"><span><small>TODAY</small><b class="num">${esc(R0[i] ? divRec(R0[i]) : recordStr(F[i]))}</b></span><span><small>RANK</small><b>#${R0[i]?.rank ?? '—'}</b></span><span><small>PTS</small><b class="num">${R0[i]?.pts ?? '—'}</b></span></div>
          <div class="gst-say">${esc(up1(st[i] || (F[i].champion ? 'he defends the belt' : 'a win makes him champion')))}.</div></div>`).join('')}</div>` };
    }
    case 'wrap': {
      const W = D.wrap, ch = D.champion; if (!W || !ch) return null;
      const R = W.result || {};
      return { key: 'wrap' + W.season + ch.id + (W.table || []).length, place: 'card', wide: true, html: `
        <div class="g-wrap"><div class="gw-l"><div class="gw-por">${portraitSVG(ch, { corner: 0 })}</div></div>
          <div class="gw-m"><div class="gfn-k">SEASON ${esc(W.season)} · ${W.changed ? 'NEW CHAMPION' : 'AND STILL CHAMPION'}</div><div class="gw-n disp">${esc(ch.name)}</div>
          <div class="gw-r">${esc(R.method ? (isDec(R.method) ? (R.detail || 'Decision') : `${R.method} · ${R.detail || ''} · R${R.round} ${fmtClock(R.time)}`) : '')}</div>
          <span class="gw-belt">${BELT}</span></div>
          <div class="gw-t"><div class="gfn-k">FINAL TABLE</div>${(W.table || []).slice(0, 6).map(r => `<div class="gw-row ${r.champion ? 'c' : ''}"><span>${r.champion ? 'C' : r.rank}</span><b class="disp">${esc(D.nameOf ? D.nameOf(r.id) : r.id)}</b><em class="num">${esc(divRec(r))}</em><em class="num">${r.pts ?? ''}</em></div>`).join('')}</div></div>` };
    }
    default: return null;
  }
}
const BELT = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M2 9h4l2-2h8l2 2h4v6h-4l-2 2H8l-2-2H2z" opacity=".35"/><circle cx="12" cy="12" r="4.2"/></svg>';
const up1 = (x) => String(x || '').charAt(0).toUpperCase() + String(x || '').slice(1);
const divRec = (r) => r ? `${r.w ?? 0}-${r.l ?? 0}${r.d ? '-' + r.d : ''}` : '';
const dRec = (D, i) => (D.div?.rows?.[i] ? divRec(D.div.rows[i]) + ' today' : recordStr(i ? D.blue : D.red));
