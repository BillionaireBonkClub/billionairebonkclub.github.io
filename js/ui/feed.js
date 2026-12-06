// AGENT FEED: both fighters' independent AI agents' thoughts, plan changes and corner advice, streamed
// as they happen on the fight clock, colour-coded, with a typing animation.
import { h, esc, fmtClock, ICON, STYLE_LABEL, cap, isMemoryThought } from './util.js';
import { portraitSVG } from './portrait.js';
import { roundSecs } from './api.js';

const PLAN = { pressure: 'PRESSURE', counter: 'COUNTER', outpoint: 'OUTPOINT', wrestle: 'WRESTLE', clinch_work: 'CLINCH WORK', body_attack: 'BODY ATTACK', leg_attack: 'LEG ATTACK', survive: 'SURVIVE', finish: 'FINISH' };

export function createFeed(container) {
  const root = h('div.card.feed');
  root.innerHTML = `
    <div class="card-h"><span class="h-ico">${ICON.brain}</span><h2>Agent feed</h2><span class="sub">Two independent AIs, thinking live</span></div>
    <div class="fd-agents"></div>
    <div class="fd-list" role="log" aria-live="off"></div>`;
  container.append(root);
  const list = root.querySelector('.fd-list'), agents = root.querySelector('.fd-agents');
  let fighters = [null, null], plans = ['—', '—'], typing = [];

  function renderAgents() {
    agents.innerHTML = fighters.map((f, i) => f ? `<div class="fa c${i}"><span class="fa-av">${portraitSVG(f, { corner: i })}</span><span class="fa-n"><b>${esc(f.name)}</b><small>agent · ${esc(STYLE_LABEL[f.style] || '')}</small></span><span class="fa-plan"><small>PLAN</small><b>${esc(plans[i])}</b></span></div>` : '').join('');
  }
  function add(e, animate = true, stamp = null) {
    const i = e.actor ?? 0, f = fighters[i]; if (!f) return;
    const kind = e.type === 'tactic' ? 'PLAN CHANGE' : e.type === 'corner' ? 'CORNER' : e.type === 'scout' ? 'SCOUTING' : 'THOUGHT';
    if (e.type === 'tactic' && e.plan) { plans[i] = PLAN[e.plan] || String(e.plan).toUpperCase(); renderAgents(); }
    const rd = e.round ?? Math.max(1, Math.ceil((e.t ?? 0) / roundSecs() - 1e-9));
    // corner advice is given on the stool after round `rd`
    const t = stamp ?? (e.type === 'corner' ? `AFTER R${rd}` : e.t != null ? `R${rd} ${fmtClock(e.t - (rd - 1) * roundSecs())}` : '');
    const text = e.type === 'tactic' && e.plan ? `${e.text || ''}` : (e.text || '');
    const mem = (e.type === 'thought' || e.type === 'scout') && isMemoryThought(e);
    const row = h('div.fd.c' + i + (e.type === 'tactic' ? '.tac' : e.type === 'corner' ? '.cor' : '') + (mem ? '.mem' : ''),
      h('span.fd-av', { html: portraitSVG(f, { corner: i }) }),
      h('div.fd-b',
        h('div.fd-h', h('b', f.name), h('span.fd-k', kind + (e.type === 'tactic' && e.plan ? ' → ' + (PLAN[e.plan] || e.plan) : '')), mem ? h('span.fd-mem', 'MEMORY') : null, h('span.fd-t.num', t)),
        h('div.fd-x', animate ? '' : text)));
    list.prepend(row);
    while (list.children.length > 40) list.lastChild.remove();
    if (animate) {
      row.classList.add('new');
      const el = row.querySelector('.fd-x'); el.classList.add('typing');
      let k = 0; const step = Math.max(1, Math.round(text.length / 40));
      const id = setInterval(() => { k += step; el.textContent = text.slice(0, k); if (k >= text.length) { clearInterval(id); el.classList.remove('typing'); } }, 22);
      typing.push(id);
    }
  }
  return {
    reset(red, blue) {
      typing.forEach(clearInterval); typing = [];
      fighters = [red, blue]; plans = ['READING', 'READING']; renderAgents(); list.innerHTML = '';
    },
    add,
    scouting(red, blue, memory = [], coach = null) {
      const lines = (me, op) => {
        const A = op.attrs; const top = Object.entries(A).sort((a, b) => b[1] - a[1]).slice(0, 2);
        const weak = Object.entries(A).sort((a, b) => a[1] - b[1])[0];
        const lbl = { subDefence: 'sub defence', fightIQ: 'fight IQ' };
        return [
          `Opponent profile loaded: ${STYLE_LABEL[op.style] || op.style}, ${op.stance}. Threats: ${top.map(([k, v]) => `${lbl[k] || k} ${v}`).join(', ')}.`,
          `Weakness found: ${lbl[weak[0]] || weak[0]} rated ${weak[1]}. Building the opening plan around it.`,
        ];
      };
      [[red, blue, 0], [blue, red, 1]].forEach(([me, op, i]) => lines(me, op).reverse().forEach(text => add({ type: 'scout', actor: i, text }, false, 'PRE-FIGHT')));
      memory.forEach(([i, text]) => add({ type: 'scout', actor: i, text, memory: true }, false, 'BRAIN'));
      // v6 (Season 4+): the head coach's game plan for this fight
      (coach || []).forEach((c, i) => { if (c && !c.default) add({ type: 'scout', actor: i, text: c.summary + (c.keyToVictory ? ` · “${c.keyToVictory}”` : '') }, false, 'COACH'); });
    },
    empty(msg) { if (!list.children.length) list.innerHTML = `<div class="empty">${esc(msg)}</div>`; },
  };
}
