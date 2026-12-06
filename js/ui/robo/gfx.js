// Robo Arena broadcast cards for the show's televised moments (RSHOW v2): pit lane (crew chief + plan + driver memory),
// rivalry hype, and the post-match crew interview. The show script carries `gfx` on those lines (js/audio/robo-show.js);
// the live page shows the card of the segment on air (show.gfxAt(t)). Pure HTML strings: cheap, no 3D cost.
import { ROSTER } from '../../robo/roster.js';
import { esc } from '../util.js';
import { robotChip } from './common.js';

const R = (id) => ROSTER.find(r => r.id === id) || null;
const nm = (id) => R(id)?.name || String(id || '');
/** pods of a robot (a multibot like SYBIL is one robot of 3 pods) */
export const podsOf = (id) => +(R(id)?.build?.units || 1);
export const multiLabel = (id) => (podsOf(id) > 1 ? `×${podsOf(id)} multibot` : '');
const MOOD = { elated: 'Elated', pleased: 'Pleased', frustrated: 'Frustrated', gutted: 'Gutted' };
const KEY_LABEL = { respect_weapon: 'Respect the weapon', revenge: 'Revenge', repeat_win: 'Repeat the last win', stay_off_hazards: 'Stay off the hazards', first_meeting: 'First meeting', go_early: 'Go early', spin_up_first: 'Spin up first', get_underneath: 'Get underneath', grab_and_drag: 'Grab and drag', outlast: 'Outlast' };
const form5 = (s) => String(s || '').split('').map(c => `<i class="f${c}">${c}</i>`).join('');

export function gfxHTML(g, my) {
  if (!g) return '';
  if (g.card === 'pit') {
    const r = R(g.robot), c = r?.colours || {};
    const F = g.form || {};
    return `<div class="rbg rbg-pit" style="--p:${c.primary || '#f2b705'};--a:${c.accent || '#fff'}">
      <div class="rbg-k"><span class="rbg-live">PIT LANE</span>${esc(g.crew || '')} garage</div>
      <div class="rbg-h">${robotChip(g.robot, 44)}<div><b class="disp">${esc(g.chief || 'Crew chief')}</b><small>Crew chief · ${esc(nm(g.robot))}${multiLabel(g.robot) ? ' · ' + esc(multiLabel(g.robot)) : ''}</small></div>
        ${F.last5 ? `<div class="rbg-form"><small>Last 5</small><span>${form5(F.last5)}</span></div>` : ''}</div>
      <div class="rbg-b"><div class="rbg-sec"><small>The plan${g.approach ? ` · ${esc(g.approach)}` : ''}</small><p>${esc(g.plan || '')}</p>
        ${(g.keys || []).length ? `<div class="rbg-keys">${g.keys.map(k => `<span>${esc(KEY_LABEL[k] || k)}</span>`).join('')}</div>` : ''}</div>
        ${(g.memory || []).length ? `<div class="rbg-sec rbg-mem"><small>Driver memory · from previous meetings</small><ul>${g.memory.map(m => `<li>${esc(m)}</li>`).join('')}</ul></div>` : ''}</div></div>`;
  }
  if (g.card === 'rivalry') {
    const ca = R(g.a)?.colours?.primary || '#ff5a1f', cb = R(g.b)?.colours?.primary || '#2f86ff';
    return `<div class="rbg rbg-riv" style="--ca:${ca};--cb:${cb}">
      <div class="rbg-k"><span class="rbg-live">RIVALRY</span>Meeting #${(g.meetings || 0) + 1}${g.finals ? ` · ${g.finals} Championship meeting${g.finals > 1 ? 's' : ''}` : ''}</div>
      <div class="rbg-vs"><div class="rbg-s a">${robotChip(g.a, 40)}<b class="disp">${esc(nm(g.a))}</b><span class="num disp">${g.aWins}</span></div>
        <div class="rbg-mid"><small>Head to head</small>${g.draws ? `<em>${g.draws} draw${g.draws > 1 ? 's' : ''}</em>` : ''}</div>
        <div class="rbg-s b"><span class="num disp">${g.bWins}</span><b class="disp">${esc(nm(g.b))}</b>${robotChip(g.b, 40)}</div></div>
      ${g.streak?.n >= 2 ? `<div class="rbg-f">${esc(nm(g.streak.who))} has taken the last ${g.streak.n}</div>` : ''}</div>`;
  }
  if (g.card === 'interview') {
    const r = R(g.robot), c = r?.colours || {};
    return `<div class="rbg rbg-int ${g.won ? 'won' : 'lost'}" style="--p:${c.primary || '#f2b705'};--a:${c.accent || '#fff'}">
      <div class="rbg-k"><span class="rbg-live">PIT LANE</span>Crew interview · ${esc(g.crew || '')}</div>
      <div class="rbg-h">${robotChip(g.robot, 44)}<div><b class="disp">${esc(g.chief || '')}</b><small>Crew chief · ${esc(nm(g.robot))}</small></div>
        <span class="chip ${g.won ? 'won' : 'lost'}">${g.won ? 'WINNERS' : MOOD[g.mood] || 'BACK TO THE BENCH'}</span></div>
      ${g.quote ? `<blockquote>“${esc(g.quote)}”</blockquote>` : ''}</div>`;
  }
  return '';
}
