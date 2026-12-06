// Per-speaker voice profiles: the pure parts (Node-safe). docs/voice-api.md. Re-exported by js/audio/voice.js.
const clampN = (x, a, b) => Math.max(a, Math.min(b, x));
/** normalise a profile (docs/voice-api.md) */
export function normProfile(key, p = {}) {
  return {
    key, name: p.name || key, short: p.short || String(p.name || key).split(' ')[0].toUpperCase(), role: p.role || '', color: p.color || '#ffffff',
    gender: p.gender || null, prefer: p.prefer || [], locale: p.locale || null, avoid: p.avoid || [],
    rate: p.rate ?? 1, pitch: p.pitch ?? 1, volume: p.volume ?? 0.9, excite: p.excite ?? 0.5, wps: p.wps ?? 2.6,
    style: p.style || 'talk', slot: p.slot || (p.gender === 'f' ? 'nina' : 'rex'), robot: !!p.robot,
  };
}
/** Web Speech delivery for a profile line: the profile's base voice, lifted by intensity in proportion to `excite` */
export function profileProsody(p, intensity = 0.3, kind = '') {
  const I = clampN(intensity, 0, 1), e = p.excite ?? 0.5;
  let rate = (p.rate ?? 1) * (1 + 0.3 * e * I), pitch = (p.pitch ?? 1) + 0.22 * e * I, volume = (p.volume ?? 0.9) * (0.86 + 0.14 * I) + 0.1 * e * I;
  if (kind === 'tense') { rate += 0.05; pitch -= 0.06; }
  if (kind === 'analysis' || kind === 'corner') rate = Math.min(rate, (p.rate ?? 1) * 1.05);
  if (p.robot) { pitch = Math.min(pitch, (p.pitch ?? 0.6) + 0.05); rate = Math.min(rate, (p.rate ?? 0.92) + 0.04); } // robots stay flat
  return { rate: clampN(rate, 0.6, 1.6), pitch: clampN(pitch, 0.1, 2), volume: clampN(volume, 0.2, 1) };
}
/** estimated spoken seconds of a line for a profile (same counting rules as script.js estimateDur) */
export function profileDur(text, p, intensity = 0.3, kind = '') {
  const s = String(text || '');
  const words = s.split(/\s+/).filter(Boolean).reduce((n, w) => n + (/^\d{3,}/.test(w) ? 2 : /^\d+-\d+$/.test(w) ? 2 : 1), 0);
  const commas = (s.match(/[,;:]/g) || []).length, stops = Math.max(0, (s.match(/[.!?]+(\s|$)/g) || []).length - 1), dots = (s.match(/\.\.\./g) || []).length;
  const rate = profileProsody(p, intensity, kind).rate;
  return +((0.25 + words / (p.wps || 2.6) / rate + commas * 0.16 + stops * 0.28 + dots * 0.3) * 1.06).toFixed(2);
}
