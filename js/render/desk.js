// AI SPORTS — DESK mode: the cageside commentary desk as a show set (contract v2 §E).
// Rex (seat 0) and Nina (seat 1) sit on the cage side of the desk facing the show camera, the lit cage behind them.
// Shots: an establishing crane-down, a two-shot, singles on whoever is speaking, a 3/4 wide with the cage.
// Stateless in t (except the speaker cut, which simply follows `speaker`).
import * as THREE from 'three';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
const lerp = (a, b, u) => a + (b - a) * u;
const SEAT = { rex: 0, nina: 1 };

export function speakerIndex(sp) { return sp == null ? null : typeof sp === 'number' ? sp : SEAT[String(sp).toLowerCase()] ?? null; }

/** mouth/gesture driver: 0..1. Speech = syllable bursts with phrase gaps; listeners nod now and then. */
export function talkLevel(t, i, speaker) {
  const s = speakerIndex(speaker);
  if (s === i) {
    const syl = Math.abs(Math.sin(t * 11.3 + i)) * (0.55 + 0.45 * Math.sin(t * 3.7 + i * 2));
    const phrase = sstep(-0.2, 0.3, Math.sin(t * 0.83 + i * 1.3) + 0.55);
    return clamp(0.25 + 0.75 * syl * phrase, 0, 1);
  }
  return 0.04 + 0.06 * Math.max(0, Math.sin(t * 0.9 + i * 2.2));
}

/**
 * desk camera at desk time t. seats: arena.desk.showSeats (world). headY: world y of a seated head.
 * returns { pos, tgt, fov, focus, shot }
 */
export function deskCamera(t, speaker, seats, headY, aspect = 16 / 9) {
  const sIdx = speakerIndex(speaker);
  const A = seats[0], B = seats[1];
  const mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2;
  // the seats face +n (away from the cage): n from the seat yaw
  const nx = Math.sin(A.yaw), nz = Math.cos(A.yaw);
  const tx = -nz, tz = nx;                     // along the desk
  const fovFor = (w, d) => { const h = 2 * Math.atan(w / d); return THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(h / 2) / aspect)); };
  const P = (fwd, side, y) => new THREE.Vector3(mx + nx * fwd + tx * side, y, mz + nz * fwd + tz * side);
  const drift = (k) => Math.sin(t * 0.21 + k) * 0.12;
  let shot, pos, tgt, fov;
  const block = t < 3.6 ? -1 : Math.floor((t - 3.6) / 4.6);
  const pattern = sIdx == null ? ['two', 'wide3q', 'two', 'wideL'] : ['two', 'single', 'single', 'wide3q', 'single', 'single'];
  shot = block < 0 ? 'open' : pattern[block % pattern.length];
  const bt = block < 0 ? t : (t - 3.6) % 4.6;
  switch (shot) {
    case 'open': {   // crane down from above the cage-side to the two-shot
      const u = sstep(0, 3.6, t);
      pos = P(lerp(9.5, 3.75, u), lerp(-2.6, 0.2, u), lerp(headY + 5.2, headY + 0.32, u));
      tgt = P(lerp(-3.5, 0, u), 0, lerp(headY - 0.6, headY - 0.12, u));
      fov = lerp(44, fovFor(1.55, 3.75), u);
      break;
    }
    case 'two': pos = P(3.4, 0.2 + drift(1) * 0.6, headY + 0.28); tgt = P(0, 0, headY - 0.16); fov = fovFor(1.3, 3.4); break;
    case 'single': {
      const who = sIdx ?? 0, S = seats[who];
      // move the camera to the opposite side of the speaker along the desk (a cross shot)
      const along = (S.x - mx) * tx + (S.z - mz) * tz;
      pos = new THREE.Vector3(S.x + nx * 2.6 - tx * Math.sign(along) * 0.95, headY + 0.1 + drift(2) * 0.2, S.z + nz * 2.6 - tz * Math.sign(along) * 0.95);
      tgt = new THREE.Vector3(S.x + tx * Math.sign(along) * 0.08, headY - 0.2, S.z + tz * Math.sign(along) * 0.08);
      fov = fovFor(0.68 - bt * 0.02, pos.distanceTo(tgt));
      break;
    }
    case 'wide3q': pos = P(3.1, 2.7 + drift(3), headY + 0.75); tgt = P(-1.2, -0.6, headY - 0.25); fov = 40; break;
    case 'wideL': pos = P(3.1, -2.7 + drift(4), headY + 0.75); tgt = P(-1.2, 0.6, headY - 0.25); fov = 40; break;
  }
  const focus = shot === 'single' ? pos.distanceTo(tgt) : pos.distanceTo(P(0, 0, headY));
  return { pos, tgt, fov, focus, shot };
}
