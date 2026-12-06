// ROBO ARENA voice profiles (v2, RSHOW; API docs/voice-api.md). The Robo booth has its own names AND voices:
//   jax    Jax Rourke, play-by-play       m, en-CA/en-NZ, bright and quick   pitch 1.18 rate 1.08 (excite high)
//   tilly  Tilly Marsh, engineer/analyst  f, en-NZ/en-ZA, low and measured   pitch 0.86 rate 0.98 (excite low)
//   kit    Kit Varga, pit-lane reporter    f, en-AU,       light and brisk    pitch 1.24 rate 1.06
//   chief_<robotId>  the twelve crew chiefs (js/robo/teams.js), gravelly       m 0.64 / f 0.62, rate ~1.0, spread locales
//   vince  no profile: Vince Valentine is the AI Sports announcer, the same voice in every sport (MMA's announcer slot).
// Pitch signatures sit >= 0.08 away from MMA (Rex 0.95, Nina 1.02, Vince 0.74) and tennis (Hal 0.88, Tessa 1.1, umpire
// 1.0, Juno 1.14, coaches 0.8 / 0.96, players 0.5 / 0.72) within each gender, so the booths stay apart even when the
// browser only has a couple of voices; on browsers with many voices each profile also gets its own voice.
import { BUILD_TEAMS } from '../robo/teams.js';
import { normProfile, profileDur, profileProsody } from './voice-profile.js';

/** chief gender (voice choice only; names from teams.js) */
export const CHIEF_GENDER = { gasfee: 'f', liquidator: 'm', coldwallet: 'f', sendit: 'm', bagholder: 'f', hardfork: 'm', doublespend: 'f', burnaddress: 'm', frontrunner: 'm', flashcrash: 'f', sybil: 'm', bearmarket: 'm' };
const CHIEF_LOCALES = ['en-IN', 'en-ZA', 'en-IE', 'en-NZ', 'en-CA', 'en-AU'];
const M_PREF = ['Prabhat', 'Luke', 'Connor', 'Mitchell', 'Liam', 'William', 'Davis', 'Roger', 'Steffan', 'Tony', 'Jason'];
const F_PREF = ['Neerja', 'Leah', 'Emily', 'Molly', 'Clara', 'Natasha', 'Ana', 'Catherine', 'Hazel', 'Susan'];

export const ROBO_VOICES = {
  jax: { name: 'Jax Rourke', short: 'JAX', role: 'Play-by-play', color: '#ff8a3d', gender: 'm', locale: 'en-CA',
    prefer: ['Liam', 'Mitchell', 'Andrew', 'Brian', 'Eric', 'Christopher', 'Tony'], rate: 1.08, pitch: 1.18, volume: 0.95, excite: 0.85, wps: 2.85, slot: 'rex' },
  tilly: { name: 'Tilly Marsh', short: 'TILLY', role: 'Engineer & analyst', color: '#4df0c0', gender: 'f', locale: 'en-NZ',
    prefer: ['Molly', 'Leah', 'Clara', 'Emily', 'Michelle', 'Ava', 'Ana'], rate: 0.98, pitch: 0.86, volume: 0.9, excite: 0.28, wps: 2.65, slot: 'nina' },
  kit: { name: 'Kit Varga', short: 'KIT', role: 'Pit lane', color: '#c79bff', gender: 'f', locale: 'en-AU',
    prefer: ['Natasha', 'Emily', 'Ana', 'Jenny', 'Catherine'], rate: 1.06, pitch: 1.24, volume: 0.9, excite: 0.45, wps: 2.75, slot: 'nina' },
};
Object.keys(BUILD_TEAMS).forEach((id, i) => {
  const t = BUILD_TEAMS[id], g = CHIEF_GENDER[id] || 'm';
  const pref = g === 'f' ? F_PREF : M_PREF, k = i % pref.length;
  ROBO_VOICES['chief_' + id] = { name: t.chief, short: String(t.chief).replace(/"[^"]*"\s*/, '').split(/\s+/).pop().toUpperCase(), role: `Crew chief · ${t.name}`, color: '#ffd166',
    gender: g, locale: CHIEF_LOCALES[i % CHIEF_LOCALES.length], prefer: [...pref.slice(k), ...pref.slice(0, k)],
    rate: 1.0 + (i % 4) * 0.02, pitch: g === 'f' ? 0.62 : 0.64, volume: 0.92, excite: 0.35, wps: 2.7, slot: g === 'f' ? 'nina' : 'rex' };
});
const NORM = Object.fromEntries(Object.entries(ROBO_VOICES).map(([k, p]) => [k, normProfile(k, p)]));
export const chiefKey = (robotId) => 'chief_' + robotId;
export const isRoboSpeaker = (sp) => !!NORM[sp];
/** the normalised profile of a speaker key (null for vince / unknown) */
export const roboProfile = (sp) => NORM[sp] || null;
/** caption identity for a speaker key */
export function roboSpeakerInfo(sp) {
  const p = NORM[sp];
  return p ? { name: p.name, short: p.short, role: p.role, color: p.color } : sp === 'vince' ? { name: 'Vince Valentine', short: 'VINCE', role: 'Announcer', color: '#ffffff' } : { name: String(sp), short: String(sp).toUpperCase(), role: '', color: '#ffffff' };
}
export { profileDur, profileProsody };
