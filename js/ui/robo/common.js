// Shared bits of the Robo Arena pages: labels, robot chips, record strings.
import { ROSTER } from '../../robo/roster.js';
import { esc } from '../util.js';
import { teamLabel } from '../../robo/channel/markets.js';

export const ARCH_LABEL = { drum: 'Drum spinner', hbar: 'Horizontal bar spinner', shell: 'Shell spinner', flipper: 'Flipper', crusher: 'Crusher',
  hammer: 'Hammer', sidesaws: 'Side saws', clamp: 'Clamp', wedge: 'Wedge', vdisc: 'Vertical disc', multibot: 'Multibot', tank: 'Tank' };
export const MODE_LABEL = { '1v1': '1 v 1', '2v2': '2 v 2 tag team', ffa4: '4-way free-for-all' };
export const METHOD_SHORT = { KO: 'KO', PIT: 'Pit', OUT: 'Out', JUDGES: 'Judges', DRAW: 'Draw' };
export const robotOf = (id) => ROSTER.find(r => r.id === id) || null;
export const robotName = (id) => robotOf(id)?.name || String(id ?? '');
/** a small livery swatch for a robot */
export function robotChip(id, size = 26) {
  const r = robotOf(id); if (!r) return '';
  const c = r.colours || {};
  return `<span class="rb-sw" style="width:${size}px;height:${size}px;--p:${c.primary};--s:${c.secondary};--a:${c.accent}" aria-hidden="true"></span>`;
}
export const robotLink = (id) => `<a class="rb-link" href="#/robo/robot/${esc(id)}">${robotChip(id, 18)}<b>${esc(robotName(id))}</b></a>`;
export const recStr = (r) => (r ? `${r.wins ?? 0}-${r.losses ?? 0}${r.draws ? '-' + r.draws : ''}` : '0-0');
export function matchTitle(a) {
  return a.mode === '2v2' ? `${teamLabel(a, 0)} vs ${teamLabel(a, 1)}` : a.robots.map(robotName).join(' vs ');
}
