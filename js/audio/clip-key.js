// Shared by the page (clips.js) and the server renderer (tools/voice/render.mjs): what a server-made clip IS.
// A clip is the Kokoro rendering of (speaker, spoken text, speed); lineHash keys exactly that, so a clip can never be
// played for a line that would sound different. scriptHash keys the whole script (ids, timing and every lineHash).
import { kokoroSpeed } from './neural.js';

/** server voice per commentator (Kokoro-82M v1.0 ids). Picked by the model's own grades (af_heart A; am_fenrir and am_michael
 *  C+, the best US male grades) and a pitch audit (tools/voice/voices.mjs): Rex = am_fenrir, the widest pitch range
 *  (103-202 Hz, the most animated); Vince = am_michael, lower and steadier (90-155 Hz); bm_george measured higher
 *  (median 144 Hz), so not the deep announcer. Changing one re-renders cleanly: clip file names hash the voice. */
export const CLIP_VOICES = { rex: 'am_fenrir', nina: 'af_heart', vince: 'am_michael' };
export const CLIP_FORMAT = 'mp3'; // mono MP3: decodeAudioData plays it on every browser (Ogg/Opus is not safe on older Safari)
export const MANIFEST_V = 1;

/** 64-bit-ish FNV-1a (two 32-bit lanes) → 16 hex chars; sync, no deps, same in Node and browsers */
export function hash64(s) {
  let a = 0x811c9dc5, b = 0x050c5d1f;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a ^= c; a = Math.imul(a, 16777619);
    b ^= c; b = Math.imul(b, 0x01000193) ^ (b >>> 13);
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}
export const spokenText = (l) => l.say || l.text || '';
/** everything that changes the sound of a line */
export function lineHash(l) { return hash64([l.speaker, spokenText(l), kokoroSpeed(l)].join('\u0001')); }
/** the whole script: ids, slots and sounds (sorted by pt as voice.load sorts it) */
export function scriptHash(script) {
  return hash64(script.map(l => [l.id, (+l.pt).toFixed(3), lineHash(l)].join('|')).join('\n'));
}
/** URL path of a bout's folder on the host */
export const boutPath = (season, cycle) => `/voice/s${season}/${cycle}/`;
