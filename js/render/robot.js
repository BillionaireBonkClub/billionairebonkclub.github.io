// AI SPORTS — procedural fighting robot (ROBOT agent). See docs/CONTRACT.md §8.
//   createRobot(look, opts) -> { group, parts, pose(sample), setDamage(level), getJointWorld(name, out), dispose() }
// look.head: visor|dome|mono|crest|skull|horned|halo|tri|bucket|fang|hood|twin (HEAD_TYPES)
// body armour (round 4): look.variant 0..3, or per-slot look.shoulder/.chestStyle/.forearm/.back/.shin, else hashed from look.id/colours
// opts: { style }  (profile.style; tunes stance, bounce and taunt). Needs scene.environment for chrome/gloss reflections.
// The viewer owns group.position / group.rotation.y. Everything else (lunges, spins, falls) happens on an inner rig.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { makeDims, makeMaterials, makePalette, Kit, buildBody, buildHead, refereeMaterials, refereeRemap, buildRefereeExtras, lookParts } from './robot-parts.js';
import { computePose, styleParams, blendPose, clonePose, PCH, flatPose, unflatPose, ANG, TORSO_IDX } from './robot-anim.js';
import { ACTIONS } from '../sim/actions.js';
const wrapA = (a) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

export { TECH_LIST, REACT_LIST, suggestReact, STYLE_NAMES } from './robot-anim.js';
export { PART_STYLES, lookParts, HEAD_TYPES } from './robot-parts.js';

const DEFAULT_LOOK = { primary: '#c0182a', secondary: '#e9e9ea', accent: '#00e5ff', head: 'visor', build: 'medium', finish: 'gloss', decal: 'none', number: 0 };

let sparkTex = null;
function getSparkTex() {
  if (sparkTex) return sparkTex;
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,220,140,0.9)'); gr.addColorStop(0.6, 'rgba(255,120,20,0.35)'); gr.addColorStop(1, 'rgba(255,80,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  sparkTex = new THREE.CanvasTexture(cv); sparkTex.colorSpace = THREE.SRGBColorSpace;
  return sparkTex;
}
const hash = (x) => { const s = Math.sin(x * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const HULL_DIRS = []; { const n = 192, ga = Math.PI * (3 - Math.sqrt(5)); for (let i = 0; i < n; i++) { const y = 1 - 2 * (i + 0.5) / n, r = Math.sqrt(1 - y * y); HULL_DIRS.push([Math.cos(ga * i) * r, y, Math.sin(ga * i) * r]); } }
// smooth hinge: 0 below -w, x above +w, C1 in between and never less than x (a clamp with no velocity kink)
const hinge = (x, w) => (x <= -w ? 0 : x >= w ? x : (x + w) * (x + w) / (4 * w));

// scratch
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
const _S0 = new THREE.Vector3(), _T = new THREE.Vector3(), _E = new THREE.Vector3(), _n = new THREE.Vector3(), _pp = new THREE.Vector3();
const _X = new THREE.Vector3(), _Y = new THREE.Vector3(), _Z = new THREE.Vector3(), _Yl = new THREE.Vector3(), _Zl = new THREE.Vector3();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qr = new THREE.Quaternion(), _qi = new THREE.Quaternion();
const _m = new THREE.Matrix4(), _eu = new THREE.Euler();

function basisQuat(X, Y, Z, out) { _m.makeBasis(X, Y, Z); return out.setFromRotationMatrix(_m); }
function perp(v, axis, out, fallback) {
  out.copy(v).addScaledVector(axis, -v.dot(axis));
  if (out.lengthSq() < 1e-6) { out.copy(fallback).addScaledVector(axis, -fallback.dot(axis)); if (out.lengthSq() < 1e-6) out.set(axis.y, axis.z, axis.x); }
  return out.normalize();
}

export function createRobot(lookIn = {}, opts = {}) {
  const isRef = opts.role === 'referee';
  // referee: official's kit, never corner colours (whatever look the caller passed)
  const look = isRef ? Object.assign({}, DEFAULT_LOOK, lookIn || {}, { primary: '#2b2e33', secondary: '#15161a', accent: '#dfe8ee', glove: '#060607', head: 'visor', finish: 'matte', decal: 'referee', build: 'medium' })
    : Object.assign({}, DEFAULT_LOOK, lookIn || {});
  const d = makeDims(look.build);
  const mats = makeMaterials(look);
  if (isRef) refereeMaterials(mats);
  const pal = makePalette(look);
  const style = isRef ? 'referee' : (opts.style || look.style || 'default');
  const seed = hash((look.primary || '').length * 3.1 + (look.number || 0) * 1.7 + (look.accent || '').charCodeAt(2)) * 6.28;
  const ctx = {
    S: d.S, st: styleParams(style), style, seed,
    lk: (d.thigh + d.shin) / 0.9,
    arm: d.upper + d.fore, leg: d.thigh + d.shin,
    taunt: opts.taunt || (['brawler', 'pressure', 'wrestler'].includes(style) ? 'wide' : ['boxer', 'counter_striker', 'capoeira'].includes(style) ? 'showboat' : style === 'default' ? (seed > 3.1 ? 'wide' : 'beckon') : 'beckon'),
  };

  // ---------------------------------------------------------------- skeleton
  const group = new THREE.Group(); group.name = 'robot';
  const rig = new THREE.Group(); rig.name = 'rig'; rig.scale.setScalar(d.S); group.add(rig);
  const bones = {};
  const mk = (name, parent, x, y, z) => { const o = new THREE.Object3D(); o.name = name; o.position.set(x, y, z); parent.add(o); bones[name] = o; return o; };
  mk('pelvis', rig, 0, 0.95, 0);
  mk('spine', bones.pelvis, 0, d.spineOff, 0);
  mk('chest', bones.spine, 0, d.spine, 0);
  mk('neck', bones.chest, 0, d.chest, -0.005);
  mk('head', bones.neck, 0, d.neck, 0.005);
  for (const [s, sx] of [['L', 1], ['R', -1]]) {
    mk('clav' + s, bones.chest, sx * d.clavX, d.clavY, -0.012);
    mk('uarm' + s, bones['clav' + s], sx * d.shX, 0, 0);
    mk('farm' + s, bones['uarm' + s], 0, -d.upper, 0);
    mk('hand' + s, bones['farm' + s], 0, -d.fore, 0);
    mk('thigh' + s, bones.pelvis, sx * d.hipW, d.hipY, 0);
    mk('shin' + s, bones['thigh' + s], 0, -d.thigh, 0);
    mk('foot' + s, bones['shin' + s], 0, -d.shin, 0);
  }

  // ---------------------------------------------------------------- geometry
  const kit = new Kit();
  if (isRef) kit.remap = refereeRemap;
  // body armour variants (round 4): the referee always wears the plain original kit
  const parts = isRef ? { shoulder: 'round', chest: 'shield', forearm: 'guard', back: 'vents', shin: 'guard' } : lookParts(look);
  buildBody(kit, d, look, pal, parts);
  buildHead(kit, look.head, d, pal);
  if (isRef) { kit.remap = null; buildRefereeExtras(kit, d); }
  const meshes = kit.build(bones, mats);
  // R8 floor: per-bone support points of the real geometry (the extreme vertex along 192 directions, over all of the
  // bone's meshes): the lowest point of a part under any rotation, to within a few mm. Built on first use (fighters only).
  let HULL = null;
  function buildHull() {
    HULL = {};
    const by = {};
    for (const m of meshes) {
      const bn = m.name.split('|')[0];
      (by[bn] || (by[bn] = [])).push(m.geometry.attributes.position.array);
    }
    for (const bn in by) {
      // non-indexed geometry repeats every vertex ~6x: unique points (1 mm grid, numeric hash) first
      const seen = new Set(), xs = [];
      for (const a of by[bn]) for (let k = 0; k < a.length; k += 3) {
        const h = (Math.round(a[k] * 1000) + 4096) * 67108864 + (Math.round(a[k + 1] * 1000) + 4096) * 8192 + (Math.round(a[k + 2] * 1000) + 4096);
        if (!seen.has(h)) { seen.add(h); xs.push(a[k], a[k + 1], a[k + 2]); }
      }
      const X = Float32Array.from(xs);
      const pick = new Set();
      for (const D of HULL_DIRS) {
        let best = -1e9, bi = 0;
        for (let k = 0; k < X.length; k += 3) { const v = X[k] * D[0] + X[k + 1] * D[1] + X[k + 2] * D[2]; if (v > best) { best = v; bi = k; } }
        pick.add(bi);
      }
      const out = new Float32Array(pick.size * 3); let j = 0;
      for (const k of pick) { out[j++] = X[k]; out[j++] = X[k + 1]; out[j++] = X[k + 2]; }
      HULL[bn] = out;
    }
  }

  // sparks (one Points object, positions in group space)
  const NSP = 10;
  const spGeo = new THREE.BufferGeometry();
  spGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(NSP * 3), 3));
  const spMat = new THREE.PointsMaterial({ size: 0.05, map: getSparkTex(), color: 0xffd9a0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true });
  const sparks = new THREE.Points(spGeo, spMat); sparks.frustumCulled = false; sparks.visible = false; sparks.renderOrder = 5;
  group.add(sparks);
  const sparkJoints = ['farmL', 'farmR', 'shinL', 'shinR', 'neck', 'uarmL', 'uarmR', 'head'];

  // Thai pads (coach role, pos 'pads_coach' only): strapped on the forearm, striking face = palm side (+Z of the hand)
  const padGeo = new RoundedBoxGeometry(0.19, 0.36, 0.085, 2, 0.03); padGeo.translate(0, 0.0, 0.075);
  const padMat = new THREE.MeshStandardMaterial({ color: 0x9e1420, roughness: 0.55, metalness: 0.05 });
  const pads = ['L', 'R'].map(k => { const m = new THREE.Mesh(padGeo, padMat); m.visible = false; m.castShadow = true; bones['hand' + k].add(m); return m; });

  let damage = 0;

  // ---------------------------------------------------------------- pose application
  const rigQ = new THREE.Quaternion();
  let ws = 1;
  let floorY = null;   // world y of the canvas while the floor constraint is on (fight modes), else null
  const FL_IT = 2, FL_ST = 0.12, FL_VMAX = 1.5, FL_LEAD = 0.2;
  let limbFloor = null; // the floor the IK's own rules see (floorY plus any rigid lift so far: the floor rides up with the body, so the lift stays rigid)

  function setWorldQuat(bone, qWorld) {
    bone.parent.getWorldQuaternion(_qp);
    bone.quaternion.copy(_qp.invert().multiply(qWorld));
  }

  function solveLimb(up, lo, end, L1, L2, tgt, pole, isLeg, palmOrFoot, footPt) {
    up.getWorldPosition(_S0);
    _T.fromArray(tgt); rig.localToWorld(_T);
    _pp.fromArray(pole).applyQuaternion(rigQ).normalize();
    const a = L1 * ws, b = L2 * ws;
    _n.subVectors(_T, _S0);
    // a target (almost) inside the shoulder/hip makes the bend direction flip from frame to frame: keep it at least
    // ~0.42 of the limb length away by sliding it forward (arms) / down (legs) — continuous, so no pop at the limit
    {
      const minD = (a + b) * 0.5, d0 = _n.length();
      if (d0 < minD) {
        const w = (minD - d0) / minD;
        _v3.set(0, isLeg ? -1 : 0.3, isLeg ? 0 : 1).normalize().applyQuaternion(rigQ);
        if (isLeg && limbFloor != null) {
          // R8b: near the mat the leg's target slides out ALONG the mat, not down into it (down was the floor clamp's
          // enemy: a kneeling foot raised off the canvas was slid straight back under it, so the whole body hopped)
          const wh = Math.min(1, Math.max(0, (limbFloor + 0.3 * ws - _T.y) / (0.15 * ws)));
          if (wh > 0) {
            const hl = Math.hypot(_n.x, _n.z);
            if (hl > 1e-4) { const k = wh * wh * (3 - 2 * wh); _v3.multiplyScalar(1 - k); _v3.x += _n.x / hl * k; _v3.z += _n.z / hl * k; _v3.normalize(); }
          }
        }
        _n.multiplyScalar(d0 > 1e-6 ? (1 - w) / d0 : 0).addScaledVector(_v3, w).normalize().multiplyScalar(minD);
        _T.copy(_S0).add(_n);
      }
      // R8: a foot target under the canvas (authored low, or slid down from a low hip: sitting, guard, scrambles) stays
      // on it; if that brings it inside the min distance, it moves out along the floor instead (its own way, else forward)
      if (isLeg && limbFloor != null && _T.y < limbFloor + 0.085 * ws) {
        _T.y = limbFloor + 0.085 * ws;
        _n.subVectors(_T, _S0);
        const h = Math.hypot(_n.x, _n.z), need = Math.sqrt(Math.max(0, minD * minD - _n.y * _n.y));
        if (h < need) {
          _v2.set(0, 0, 1).applyQuaternion(rigQ); _v2.y = 0;
          const l2 = _v2.length(); if (l2 > 1e-6) _v2.multiplyScalar(1 / l2); else _v2.set(0, 0, 1);
          _v4.set(_n.x, 0, _n.z).addScaledVector(_v2, Math.max(0, 0.12 * (a + b) - h));
          const l4 = _v4.length(); if (l4 > 1e-6) _v4.multiplyScalar(1 / l4); else _v4.copy(_v2);
          _n.x = _v4.x * need; _n.z = _v4.z * need;
          _T.copy(_S0).add(_n);
        }
      }
    }
    let dist = _n.length();
    if (dist < 1e-5) { _n.set(0, -1, 0); dist = 1e-5; } else _n.multiplyScalar(1 / dist);
    dist = Math.min(Math.max(dist, Math.abs(a - b) + 1e-4), (a + b) * 0.9995);
    const cosA = Math.min(1, Math.max(-1, (a * a + dist * dist - b * b) / (2 * a * dist)));
    const sinA = Math.sqrt(1 - cosA * cosA);
    // bend direction = the pole projected off the limb axis; when the pole runs (nearly) along the axis that
    // projection spins around, so a secondary pole (elbows back / knees forward) fades in smoothly instead
    _v1.copy(_pp).addScaledVector(_n, -_pp.dot(_n));
    {
      const L1 = _v1.length();
      if (L1 < 0.5) {
        _v4.set(isLeg ? 0 : (_pp.x * 0 + (up === bones.uarmL ? 0.35 : -0.35)), isLeg ? 0 : -0.25, isLeg ? 1 : -1).applyQuaternion(rigQ);
        _v4.addScaledVector(_n, -_v4.dot(_n));
        const l4 = _v4.length();
        if (l4 > 1e-5) { const w = (0.5 - L1) / 0.5; _v1.addScaledVector(_v4, (w * w * (3 - 2 * w)) * 0.6 / l4); }
      }
      if (_v1.lengthSq() < 1e-10) _v1.set(_n.y, _n.z, _n.x);
      _v1.normalize();
    }
    if (limbFloor != null && sinA > 0.03) {
      // R8: a knee / elbow that would sit under the canvas swings its bend up around the limb axis just far enough (the
      // hinge turns, the hand / foot stays put); the kneecap / elbow point turns with it. Zero turn at contact: continuous.
      const rj = (isLeg ? 0.075 : 0.065) * ws, upl = Math.sqrt(Math.max(0, 1 - _n.y * _n.y));
      if (upl > 0.05) {
        const need = (limbFloor + rj - _S0.y - _n.y * a * cosA) / (a * sinA);
        if (_v1.y < need) {
          _v3.set(-_n.x * _n.y, 1 - _n.y * _n.y, -_n.z * _n.y).multiplyScalar(1 / upl);
          const c = _v1.dot(_v3), c2 = Math.min(1, need / upl);
          if (c2 > c) {
            _v2.copy(_v1).addScaledVector(_v3, -c);
            let l2 = _v2.length();
            if (l2 < 1e-5) { _v2.crossVectors(_n, _v3); l2 = _v2.length(); }
            _v2.multiplyScalar(1 / l2);
            _v4.copy(_v3).multiplyScalar(c2).addScaledVector(_v2, Math.sqrt(Math.max(0, 1 - c2 * c2)));
            _qr.setFromUnitVectors(_v1, _v4);
            _v1.copy(_v4); _pp.applyQuaternion(_qr);
          }
        }
      }
    }
    _E.copy(_S0).addScaledVector(_n, a * cosA).addScaledVector(_v1, a * sinA);
    _T.copy(_S0).addScaledVector(_n, dist);
    // upper bone frame: +Y back toward the parent joint, +Z toward the pole (elbow point / kneecap)
    _Y.subVectors(_S0, _E).normalize();
    perp(_pp, _Y, _Z, _v1);
    _X.crossVectors(_Y, _Z).normalize();
    basisQuat(_X, _Y, _Z, _q1);
    setWorldQuat(up, _q1);
    // lower bone: same hinge axis
    _Yl.subVectors(_E, _T).normalize();
    _Zl.crossVectors(_X, _Yl).normalize();
    basisQuat(_X, _Yl, _Zl, _q2);
    lo.quaternion.copy(_qi.copy(_q1).invert().multiply(_q2));
    // end effector
    if (!isLeg) {
      _v2.fromArray(palmOrFoot).applyQuaternion(rigQ).normalize();
      perp(_v2, _Yl, _v3, _Zl);
      _v4.crossVectors(_Yl, _v3).normalize();
      basisQuat(_v4, _Yl, _v3, _q3);
    } else {
      // flat/explicit foot orientation (rig space Euler YXZ: yaw, pitch(+ = toes down), roll)
      _eu.set(palmOrFoot[1], palmOrFoot[0], palmOrFoot[2], 'YXZ');
      _q3.setFromEuler(_eu).premultiply(rigQ);
      if (footPt > 0.001) {
        // pointed: toes continue down the shin, instep = front of the shin
        _v2.copy(_Yl).negate(); _v3.copy(_Zl);
        _v4.crossVectors(_v3, _v2).normalize();
        basisQuat(_v4, _v3, _v2, _qr);
        _q3.slerp(_qr, Math.min(1, footPt));
      }
    }
    end.quaternion.copy(_qi.copy(_q2).invert().multiply(_q3));
  }

  function lookAt(P) {
    if (P.look < 0.002) return;
    _T.fromArray(P.lkT); rig.localToWorld(_T);
    for (const [bone, share] of [[bones.neck, 0.45], [bones.head, 1]]) {
      bones.head.getWorldPosition(_v1);
      bone.getWorldQuaternion(_q1);
      _v2.set(0, 0, 1).applyQuaternion(_q1);
      _v3.subVectors(_T, _v1).normalize();
      _q2.setFromUnitVectors(_v2, _v3);
      // limit the correction
      const ang = 2 * Math.acos(Math.min(1, Math.abs(_q2.w)));
      let w = P.look * share;
      if (ang > 1.1) w *= 1.1 / ang;
      _q2.slerp(_qi.identity(), 1 - w);
      _q1.premultiply(_q2);
      setWorldQuat(bone, _q1);
      bone.updateMatrixWorld(true);
    }
  }

  function applyPose(P) {
    // rig: rotate about the pivot, then offset
    _eu.set(P.rr[0], P.rr[1], P.rr[2], 'YXZ');
    rig.quaternion.setFromEuler(_eu);
    _v1.fromArray(P.pv); _v2.copy(_v1).applyQuaternion(rig.quaternion);
    rig.position.set(P.off[0] + _v1.x - _v2.x, P.off[1] + _v1.y - _v2.y, P.off[2] + _v1.z - _v2.z).multiplyScalar(d.S);
    bones.pelvis.position.fromArray(P.pel);
    bones.pelvis.rotation.set(P.pr[0], P.pr[1], P.pr[2], 'YXZ');
    bones.spine.rotation.set(P.sp[0], P.sp[1], P.sp[2], 'YXZ');
    bones.chest.rotation.set(P.ch[0], P.ch[1], P.ch[2], 'YXZ');
    bones.neck.rotation.set(P.nk[0], P.nk[1], P.nk[2], 'YXZ');
    bones.head.rotation.set(P.hd[0], P.hd[1], P.hd[2], 'YXZ');
    const k = 0.55;
    bones.clavL.rotation.set(0, -P.LC[0] * k, P.LC[1] * k);
    bones.clavR.rotation.set(0, P.RC[0] * k, -P.RC[1] * k);
    group.updateWorldMatrix(true, true);
    rig.getWorldQuaternion(rigQ);
    ws = rig.matrixWorld.getMaxScaleOnAxis();
    lookAt(P);
    solveLimb(bones.uarmL, bones.farmL, bones.handL, d.upper, d.fore, P.LH, P.LHp, false, P.LHn);
    solveLimb(bones.uarmR, bones.farmR, bones.handR, d.upper, d.fore, P.RH, P.RHp, false, P.RHn);
    solveLimb(bones.thighL, bones.shinL, bones.footL, d.thigh, d.shin, P.LF, P.LFp, true, P.LFo, P.LFpt);
    solveLimb(bones.thighR, bones.shinR, bones.footR, d.thigh, d.shin, P.RF, P.RFp, true, P.RFo, P.RFpt);
  }

  function updateFx(time) {
    // visor flicker + sparks when damaged
    const t = time || 0;
    if (damage > 0.25) {
      const f = hash(Math.floor(t * 24) * 0.37 + seed);
      const off = f < (damage - 0.25) * 0.45;
      mats.visor.emissiveIntensity = mats.baseVisor * (off ? 0.12 : 0.85 + 0.15 * hash(t * 3.1));
    } else mats.visor.emissiveIntensity = mats.baseVisor;
    mats.accent.emissiveIntensity = mats.baseAccent * (1 - damage * 0.35);
    if (damage > 0.3) {
      sparks.visible = true;
      const pos = spGeo.attributes.position;
      const burst = Math.floor(t * 9);
      for (let i = 0; i < NSP; i++) {
        const j = sparkJoints[Math.floor(hash(burst * 1.3 + i * 7.7 + seed) * sparkJoints.length)];
        const live = hash(burst * 2.1 + i * 3.3) < damage * 0.8;
        const ph = frac(t * 9);
        bones[j].getWorldPosition(_v1);
        _v1.x += (hash(i * 5.1 + burst) - 0.5) * 0.08 + (hash(i + burst * 0.7) - 0.5) * 0.25 * ph;
        _v1.y += (hash(i * 9.3 + burst) - 0.3) * 0.08 - ph * ph * 0.25;
        _v1.z += (hash(i * 2.7 + burst) - 0.5) * 0.08 + (hash(i * 4 + burst) - 0.5) * 0.25 * ph;
        if (!live) _v1.set(0, -100, 0); else group.worldToLocal(_v1);
        pos.setXYZ(i, _v1.x, _v1.y, _v1.z);
      }
      pos.needsUpdate = true;
      spMat.size = 0.035 + 0.03 * hash(t * 13.3);
    } else sparks.visible = false;
  }

  // ---------------------------------------------------------------- foot planter
  // The pose library already counter-moves planted feet from sample.move.phase (stateless, exact for straight
  // lines). This thin stateful layer removes what a pure function can't see: the root's yaw turning under a
  // planted foot, direction reversals and speed-blend seams. While the gait drives the feet, a foot in stance
  // is held at its WORLD spot; swings start from where the foot really is and land on the gait's target.
  // Any discontinuity (scrub, cut, first frame) falls back to the pure pose, so replays still just work.
  const plantOn = opts.plant !== false;
  const pl = { t: null, gp: new THREE.Vector3(), L: { mode: 'free', wT: new THREE.Vector3(), w: new THREE.Vector3(), w0: new THREE.Vector3(), last: new THREE.Vector3(), res: [0, 0], q0: 0, t0: 0, has: false },
    R: { mode: 'free', wT: new THREE.Vector3(), w: new THREE.Vector3(), w0: new THREE.Vector3(), last: new THREE.Vector3(), res: [0, 0], q0: 0, t0: 0, has: false } };
  const _pw = new THREE.Vector3();
  const toWorld = (P, f, out) => group.localToWorld(out.set((f[0] + P.off[0]) * d.S, 0, (f[2] + P.off[2]) * d.S));
  const toRig = (P, w) => { _pw.copy(w); group.worldToLocal(_pw); return [_pw.x / d.S - P.off[0], _pw.z / d.S - P.off[2]]; };
  const smo = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
  function plantFeet(P, s) {
    const t = s.time ?? 0;
    group.updateWorldMatrix(true, false);
    const dt = pl.t == null ? -1 : t - pl.t;
    const cont = dt >= 0 && dt < 0.2 && group.position.distanceTo(pl.gp) < 0.6;
    pl.t = t; pl.gp.copy(group.position);
    const G = P.__g;
    const gaitOK = G && Math.abs(P.rr[1]) < 1e-6 && Math.abs(P.rr[0]) < 1e-6;
    for (const k of ['L', 'R']) {
      const F = pl[k], tgt = P[k + 'F'];
      if (!cont) { F.mode = 'free'; F.res[0] = F.res[1] = 0; F.has = false; }
      if (!gaitOK) {
        if (F.mode !== 'free' && F.has) { const l = toRig(P, F.last); F.res[0] = l[0] - tgt[0]; F.res[1] = l[1] - tgt[2]; }
        F.mode = 'free';
        const kd = Math.exp(-Math.max(0, dt) / 0.09);
        F.res[0] *= kd; F.res[1] *= kd;
        tgt[0] += F.res[0]; tgt[2] += F.res[1];
        F.has = false;
        continue;
      }
      const g = G[k];
      if (g.st) {
        if (F.mode === 'swing' || F.mode === 'free') {
          // landing (or first frame): plant where the foot is now (stateless target + any residual)
          if (F.mode === 'swing' && F.has) { F.w.copy(F.last); const l = toRig(P, F.w); tgt[0] = l[0]; tgt[2] = l[1]; }
          else { tgt[0] += F.res[0]; tgt[2] += F.res[1]; toWorld(P, tgt, F.w); }
          F.res[0] = F.res[1] = 0; F.mode = 'lock';
        } else if (F.mode === 'lock') {
          const l = toRig(P, F.w);
          if (Math.hypot(l[0] - tgt[0], l[1] - tgt[2]) > 0.16) { F.mode = 'restep'; F.w0.copy(F.w); F.t0 = t; toWorld(P, tgt, F.wT); }
          else { tgt[0] = l[0]; tgt[2] = l[1]; }
        }
        if (F.mode === 'restep') {
          const u = (t - F.t0) / 0.17;
          const lt = toRig(P, F.wT);
          if (u >= 1) { F.w.copy(F.wT); F.mode = 'lock'; tgt[0] = lt[0]; tgt[2] = lt[1]; }
          else { const l = toRig(P, F.w0), e = smo(u); tgt[0] = l[0] + (lt[0] - l[0]) * e; tgt[2] = l[1] + (lt[1] - l[1]) * e; tgt[1] += Math.sin(u * Math.PI) * 0.06; }
        }
      } else {
        // a swing restarts from where the foot IS when the gait's swing clock jumps back (shuffle <-> blitz cycle switch)
        const restart = F.mode === 'swing' && g.q < F.qp - 0.02 && F.has;
        if (F.mode !== 'swing' || restart) {
          if (F.has) F.w0.copy(F.last); else toWorld(P, [tgt[0] + F.res[0], 0, tgt[2] + F.res[1]], F.w0);
          F.res[0] = F.res[1] = 0;
          F.q0 = Math.min(0.9, g.q); F.mode = 'swing'; F.e = 0;
          const l0 = toRig(P, F.w0); F.span = Math.hypot(l0[0] - tgt[0], l0[1] - tgt[2]);
        }
        F.qp = g.q;
        // swing progress never runs backwards and never jumps (max 1/0.09 s)
        let e = smo((g.q - F.q0) / (1 - F.q0));
        e = Math.max(F.e || 0, Math.min(e, (F.e || 0) + Math.max(0, dt) / 0.09));
        F.e = e;
        const l = toRig(P, F.w0);
        tgt[0] = l[0] + (tgt[0] - l[0]) * e; tgt[2] = l[1] + (tgt[2] - l[1]) * e;
        // a foot that has ground to cover always clears the floor (late swings after a stop/turn)
        tgt[1] = Math.max(tgt[1], 0.085 + Math.min(0.09, F.span * 0.45) * Math.sin(e * Math.PI));
      }
      toWorld(P, tgt, F.last); F.has = true;
    }
  }

  // ---------------------------------------------------------------- inertialized blending (round 3)
  // Every state change (pos, gpos, a new action, a new react, an action cut short) and any single-frame jump of the
  // torso channels starts an inertialization: the offset between the pose we last SHOWED and the new raw pose decays
  // to zero over ~0.3 s along a quintic that also matches the old velocity. Unlike a crossfade it never damps the new
  // motion (a punch that starts on the base pose has ~zero offset), it only removes the pop.
  // Continuity: sample.time stepping forward by < 0.25 s, or sample.cont === true (the viewer stitching two modes whose
  // clocks differ, e.g. break t=20 -> fight t=120). sample.cut === true (or a time jump) = a camera cut: no blend.
  const NCH = PCH.length;
  const ine = { t: null, lt: 0, key: null, aKey: null, rKey: null, aU: 0, rU: 0, last: null, prev: null, raw: null, rawPrev: null, v: new Float64Array(NCH),
    t0: 0, R: new Float64Array(NCH), V: new Float64Array(NCH), T: new Float64Array(NCH), on: false, dtLast: 1 / 30 };
  const FALLS = new Set(['knockdown', 'ko_fall', 'taken_down', 'swept']);
  const _rv = new Float64Array(NCH), _rp = new Float64Array(NCH);
  function rawVel(P, s, dt, x) {
    if (!(dt > 0) || s.mix) return null;
    const a = s.action, r = s.react;
    if ((a && !(a.dur > 0)) || (r && !(r.dur > 0))) return null;
    const h = Math.min(dt, 1 / 30);
    const sp = Object.assign({}, s, { time: (s.time ?? 0) - h });
    if (a) { if (a.u - h / a.dur < 0) return null; sp.action = Object.assign({}, a, { u: a.u - h / a.dur }); }
    if (r) { if (r.u - h / r.dur < 0) return null; sp.react = Object.assign({}, r, { u: r.u - h / r.dur }); }
    if (s.move) sp.move = Object.assign({}, s.move, { phase: (s.move.phase ?? 0) - (s.move.speed ?? 0) * h });
    flatPose(computePose(sp, ctx), _rp);
    for (let k = 0; k < NCH; k++) { let dd = x[k] - _rp[k]; if (ANG[k]) dd = wrapA(dd); const L = ANG[k] ? 25 : 6; dd /= h; _rv[k] = dd > L ? L : dd < -L ? -L : dd; }
    return _rv;
  }
  function inertialize(P, s) {
    const t = s.time ?? 0;
    const dtT = ine.t == null ? -1 : t - ine.t;
    const cont = !s.cut && ine.last && ((dtT >= 0 && dtT < 0.25) || s.cont === true);
    const dt = !cont ? 0 : (dtT >= 0 && dtT < 0.25 ? dtT : Math.min(0.1, Math.max(1 / 120, s.dt || ine.dtLast)));
    if (dt > 0) ine.dtLast = dt;
    ine.t = t; ine.dtStep = dt; ine.contStep = !!cont;
    const x = flatPose(P, ine.raw || (ine.raw = new Float64Array(NCH)));
    const key = (s.pos || 'stand') + '|' + (s.gpos || '');
    const a = s.action, r = s.react;
    const aKey = a ? a.tech : '', rKey = r ? r.kind : '';
    let trig = false, stateTrig = false;
    if (cont && dt > 0) {
      ine.lt += dt;
      if (key !== ine.key || aKey !== ine.aKey || rKey !== ine.rKey) trig = stateTrig = true;
      else if (a && a.u + 1e-3 < ine.aU) trig = stateTrig = true;             // the same tech again (u restarted)
      else if (r && r.u + 1e-3 < ine.rU) trig = stateTrig = true;
      else if (ine.rawPrev && !(r && FALLS.has(r.kind)) && !(a && (a.tech === 'backflip' || /spin|tornado|cage|somersault/.test(a.tech)))) {
        // a torso jump inside one state (gposFrom/To flips, partner distance jumps): predicted vs raw
        let dev = 0;
        for (const k of TORSO_IDX) { const pred = ine.rawPrev[k] + (ine.rawPrev[k] - (ine.rawPP ? ine.rawPP[k] : ine.rawPrev[k])); let e = x[k] - pred; if (ANG[k]) e = wrapA(e); dev = Math.max(dev, Math.abs(e) * (ANG[k] ? 0.35 : 1)); }
        if (dev > 0.1) trig = true;
      }
      if (trig && ine.last) {
        // offset + velocity of what was on screen vs the new raw pose
        ine.on = true; ine.t0 = ine.lt;
        // R7: the offset's velocity is (shown velocity - the NEW pose's own velocity). Using the shown velocity alone
        // made a blend that starts while the new track is already moving fast (a shot's penetration step as a react
        // ends) add the track's speed twice: a 0.25 m single-frame lunge. The new pose one frame earlier (same state,
        // u stepped back by dt / dur) gives its velocity; samples without dur (bell / bench) keep the old behaviour.
        // (state changes only: a jump INSIDE one state is a raw discontinuity to hide, not a velocity to keep)
        const vd = stateTrig ? rawVel(P, s, dt, x) : null;
        let Tb = r && FALLS.has(r.kind) ? 0.22 : 0.3;
        // a big body re-orientation (e.g. back -> guard bottom: a roll) gets a longer blend, so the head doesn't whip round
        if (!(r && FALLS.has(r.kind))) {
          let big = 0;
          for (const k of TORSO_IDX) big = Math.max(big, Math.abs(ine.last[k] - x[k]) / 0.3 - 1);
          for (let k = 0; k < NCH; k++) if (PCH[k][0] === 'rr' || PCH[k][0] === 'pr') big = Math.max(big, (Math.abs(wrapA(ine.last[k] - x[k])) - 0.6) / 1.2);
          Tb += 0.35 * Math.min(1, Math.max(0, big));
        }
        for (let k = 0; k < NCH; k++) {
          // continue the shown motion for this frame (bounded, so a fast limb doesn't fling past its new target)
          // (bounded relative to the new pose's own motion: two tracks moving together are not clipped)
          const vb = vd ? vd[k] : 0, ex = (ine.v[k] - vb) * dt, lim = ANG[k] ? 0.08 : 0.035;
          let x0 = ine.last[k] + vb * dt + (ex > lim ? lim : ex < -lim ? -lim : ex) - x[k];
          if (ANG[k]) x0 = wrapA(x0);
          let v0 = ine.v[k] - (vd ? vd[k] : 0);
          if (x0 * v0 > 0) v0 = 0;                                 // moving away from the target: don't overshoot
          let T = Tb;
          if (Math.abs(v0) > 1e-6) T = Math.min(T, Math.max(0.08, -5 * x0 / v0));
          ine.R[k] = x0; ine.V[k] = v0; ine.T[k] = T;
        }
      }
    } else if (!cont) {
      ine.on = false; ine.v.fill(0); ine.rawPP = null; ine.rawPrev = null; ine.lt = 0;
    }
    ine.key = key; ine.aKey = aKey; ine.rKey = rKey; ine.aU = a ? a.u : 0; ine.rU = r ? r.u : 0;
    // raw history for the jump detector
    if (!ine.rawPrev) ine.rawPrev = new Float64Array(NCH); else { if (!ine.rawPP) ine.rawPP = new Float64Array(NCH); ine.rawPP.set(ine.rawPrev); }
    if (dt > 0 || !cont) ine.rawPrev.set(x);
    let out = P;
    if (ine.on) {
      const tau = ine.lt - ine.t0;
      let live = false;
      const y = ine.out || (ine.out = new Float64Array(NCH));
      for (let k = 0; k < NCH; k++) {
        const T = ine.T[k], x0 = ine.R[k];
        if (tau >= T || (x0 === 0 && ine.V[k] === 0)) { y[k] = x[k]; continue; }
        live = true;
        const v0 = ine.V[k];
        let a0 = (-8 * v0 * T - 20 * x0) / (T * T);
        if (x0 * a0 < 0) { /* ok: accelerating toward zero */ } else a0 = 0;
        const T2 = T * T, T3 = T2 * T, T4 = T3 * T, T5 = T4 * T;
        const A = -(a0 * T2 + 6 * v0 * T + 12 * x0) / (2 * T5);
        const B = (3 * a0 * T2 + 16 * v0 * T + 30 * x0) / (2 * T4);
        const C = -(3 * a0 * T2 + 12 * v0 * T + 20 * x0) / (2 * T3);
        const u = tau, u2 = u * u, u3 = u2 * u;
        y[k] = x[k] + (A * u3 * u2 + B * u3 * u + C * u3 + 0.5 * a0 * u2 + v0 * u + x0);
      }
      if (!live) ine.on = false;
      else { out = clonePose(P); unflatPose(y, out); out.__g = P.__g; }
    }
    const shown = flatPose(out, ine.prev || (ine.prev = new Float64Array(NCH)));
    if (ine.last && cont && dt > 0) for (let k = 0; k < NCH; k++) { let d = shown[k] - ine.last[k]; if (ANG[k]) d = wrapA(d); ine.v[k] = d / dt; }
    else if (!cont) ine.v.fill(0);
    if (!ine.last) ine.last = new Float64Array(NCH);
    ine.last.set(shown);
    return out;
  }

  // ---------------------------------------------------------------- body spring (round 3)
  // A light critically-damped spring on the hips/spine/chest/neck channels (not the root offset, not the hand/foot
  // targets, so strikes still land where they land: the IK absorbs the few cm of lag). It rounds off the corners of
  // authored tracks (impact reversals, slams, rolls) so the torso never changes velocity within a single frame.
  const SPR_KEYS = { rr: 30, pv: 30, pel: 26, pr: 24, sp: 26, ch: 30, nk: 38, hd: 38 };
  const SPR = PCH.map(([k], i) => SPR_KEYS[k] ? i : -1).filter(i => i >= 0);
  const spr = { x: new Float64Array(PCH.length), v: new Float64Array(PCH.length), on: false };
  const RIGROT = PCH.map(([k]) => k === 'rr' || k === 'pv');
  function bodySpring(P, s, dt, cont) {
    if (!cont || !spr.on) {
      const f = flatPose(P, ine.tmp || (ine.tmp = new Float64Array(PCH.length)));
      for (const k of SPR) { spr.x[k] = f[k]; spr.v[k] = 0; }
      spr.on = true; return P;
    }
    if (!(dt > 0)) return P;
    const f = flatPose(P, ine.tmp || (ine.tmp = new Float64Array(PCH.length)));
    // V5: the somersault kick's rig rotation passes straight through: the spring lagged it ~0.3 rad at the impact,
    // which dropped the kicking foot from the face to the shoulder (the track itself is C1, see robot-anim)
    const sk = !!(s.action && s.action.tech === 'somersault_kick');
    for (const k of SPR) {
      if (sk && RIGROT[k]) { spr.x[k] = f[k]; spr.v[k] = 0; continue; }
      const w = SPR_KEYS[PCH[k][0]];
      let y = spr.x[k] - f[k];
      if (ANG[k]) y = wrapA(y);
      const v0 = spr.v[k], j = v0 + w * y, e = Math.exp(-w * dt);
      const ny = (y + j * dt) * e;
      spr.v[k] = (v0 - w * j * dt) * e;
      spr.x[k] = f[k] + ny;
      f[k] = spr.x[k];
    }
    const out = clonePose(P); unflatPose(f, out); out.__g = P.__g;
    return out;
  }

  // ---------------------------------------------------------------- body vs fence / partner (round 3)
  // Cheap sphere checks on the posed rig: torso spheres (pelvis, belly, chest, head) against the 8 fence planes and the
  // partner's torso spheres (standing / clinch only: on the ground the bodies are meant to be on top of each other).
  // The needed push is smoothed (fast in, slow out) and applied to the hips (standing: the feet stay planted) or the
  // whole rig (on the ground), then the rig is solved again. sample.fence = { ap } turns it on (arena modes only).
  const BODY = [['pelvis', 0, 0.02, 0, 0.17], ['spine', 0, 0.1, 0.02, 0.16], ['chest', 0, 0.16, 0.04, 0.17], ['head', 0, 0.1, 0.02, 0.13]];
  // R7: the limbs are clamped on their own (limbClamp: hand/foot IK targets slide along the mesh, elbows/knees pull the
  // end in), so the torso push is torso-only and an arm at the fence never shoves the whole body around.
  const LIMBC = [['handL', 'LH', [0, -0.12, 0], 0.065, 'farmL', [0, 0, 0.03], 0.06], ['handR', 'RH', [0, -0.12, 0], 0.065, 'farmR', [0, 0, 0.03], 0.06],
    ['footL', 'LF', [0, -0.05, 0.08], 0.065, 'shinL', [0, 0, 0.03], 0.075], ['footR', 'RF', [0, -0.05, 0.08], 0.065, 'shinR', [0, 0, 0.03], 0.075]];
  const bodyW = BODY.map(() => new THREE.Vector3());
  const push = { x: 0, z: 0, t: null }, ppush = { x: 0, z: 0, y: 0 };
  const pvel = { x: 0, z: 0, y: 0, on: false };
  const CAP_ST = 0.3, CAP_VMAX = 0.8, CAP_GNP = 2.5;
  /** critically damped step of S[k] toward target (velocity in V[k]), speed-capped */
  function cdStep(S, V, k, target, h, st, vmax) {
    const w = 2 / st, q = w * h, ex = 1 / (1 + q + 0.48 * q * q + 0.235 * q * q * q);
    const c = S[k] - target, tmp = (V[k] + w * c) * h;
    let v = (V[k] - w * tmp) * ex, x = target + (c + tmp) * ex;
    if (Math.abs(v) > vmax) { v = Math.sign(v) * vmax; x = S[k] + v * h; }
    S[k] = x; V[k] = v;
  }
  const OCTN = [0, 1, 2, 3, 4, 5, 6, 7].map(k => [Math.cos(k * Math.PI / 4), Math.sin(k * Math.PI / 4)]);
  function measureBody() {
    for (let i = 0; i < BODY.length; i++) { const b = BODY[i]; bones[b[0]].localToWorld(bodyW[i].set(b[1], b[2], b[3])); }
  }
  /** world (dx, dz) that brings a sphere at p (radius r) back inside the fence (0,0 when inside) */
  function fenceOut(p, r, ap, out) {
    let nx = 0, nz = 0;
    for (const [cx, cz] of OCTN) { const dd = p.x * cx + p.z * cz + r - ap; if (dd > 0) { nx -= cx * dd; nz -= cz * dd; } }
    out[0] = nx; out[1] = nz; return out;
  }
  const _fo = [0, 0];
  let capMode = false;
  function neededPush(s) {
    capMode = false;
    let nx = 0, nz = 0;
    const F = s.fence;
    if (F) {
      const ap = (F.ap ?? 4.5) - (F.margin ?? 0.03);
      for (const [cx, cz] of OCTN) {
        let dd = 0;
        for (let i = 0; i < BODY.length; i++) { const p = bodyW[i]; dd = Math.max(dd, p.x * cx + p.z * cz + BODY[i][4] * d0S - ap); }
        if (dd > 0) { nx -= cx * dd; nz -= cz * dd; }
      }
    }
    let px = 0, pz = 0, py = 0;
    const pb = s.partnerBody;
    if (pb && pb.length && STANDING_POS.has(s.pos || 'stand') && STANDING_POS.has(s.partnerPos || 'stand') && !(s.action && HUG.has(s.action.tech)) && !(s.react && (s.react.kind === 'taken_down' || s.react.kind === 'subbed')) && !(s.partnerAct && HUG.has(s.partnerAct))) {
      let best = 0, bx = 0, bz = 0;
      for (let i = 0; i < BODY.length; i++) {
        const p = bodyW[i], r = BODY[i][4] * d0S * 0.85;
        for (const q of pb) {
          const dx = p.x - q[0], dy = p.y - q[1], dz = p.z - q[2];
          const d3 = Math.hypot(dx, dy, dz), ov = r + q[3] - d3;
          if (ov > best) { const h = Math.hypot(dx, dz) || 1; best = ov; bx = dx / h; bz = dz / h; }
        }
      }
      if (best > 0) { px = bx * best * 0.5; pz = bz * best * 0.5; }
    } else if (pb && pb.caps && capsOn(s)) {
      // R8: everything else (ground, scrambles, stand-ups, takedowns): own torso / head capsules vs the partner's, from
      // both RAW poses (no feedback between the two corrections). The push is the real separating distance along a chosen
      // direction (a short bisection on the capsule distance, not the contact depth: two torsos crossing deep inside each
      // other need more than their depth along any one axis). Standing over him / getting up: apart along the floor, half
      // each (leaning into him becomes leaning on him). Stacked on the mat: the man on top rides up on him (the man
      // underneath can't go into the canvas), or they slide apart if that is the shorter way. A little give is left.
      capMode = true;
      const best = capOverlap(pb.caps, 0, 0, 0);
      if (best > 0) {
        const me = s.pos || 'stand', him = s.partnerPos || 'stand';
        let rx = group.position.x - (s.partner ? s.partner.x : 0), rz = group.position.z - (s.partner ? s.partner.z : 0), rl = Math.hypot(rx, rz);
        if (rl < 1e-4) { rx = 1; rz = 0; rl = 1; }
        rx /= rl; rz /= rl;
        // apart along the deepest pair's own centre line (bodies overhang their roots: the root line can push them INTO
        // each other), fading to the root line when the centres sit on top of each other
        {
          const A = bestA, Q = bestQ;
          const cx = (A[0] + A[3] - Q[0] - Q[3]) * 0.5, cz = (A[2] + A[5] - Q[2] - Q[5]) * 0.5, cl = Math.hypot(cx, cz);
          const w = sm01(cl / 0.12);
          if (cl > 1e-5) { rx = rx * (1 - w) + cx / cl * w; rz = rz * (1 - w) + cz / cl * w; }
          const l = Math.hypot(rx, rz) || 1; rx /= l; rz /= l;
        }
        const lh = sepLambda(pb.caps, rx, 0, rz);
        const onMat = me.startsWith('ground') && him.startsWith('ground') && !RISE.has(s.action && s.action.tech) && !RISE.has(s.partnerAct);
        let wv = 0, up = false;
        if (onMat) {
          // whoever's torso is higher at the moment (the names lie mid-sweep / in back control); a soft share near a tie
          const myC = (capsW[0][1] + capsW[0][4]) * 0.5, hisC = (pb.caps[0][1] + pb.caps[0][4]) * 0.5;
          const share = sm01((myC - hisC) / 0.08 + 0.5);
          up = share > 0;
          // stacked: only the vertical way (sliding apart along the root line pushed bodies INTO each other where the
          // torsos overhang the roots); the length is the same for both men, the one on top takes it all
          wv = 1;
          if (up) py = sepLambda(pb.caps, 0, 1, 0) * share;
        }
        px = rx * lh * 0.5 * (1 - wv); pz = rz * lh * 0.5 * (1 - wv);
      }
    }
    return [nx, nz, px, pz, py];
  }
  // capsules [bone, offA, offB(on bone2), bone2, radius]: torso (hips -> upper chest) and head
  const CAPS = [['pelvis', [0, -0.02, 0], 'chest', [0, 0.2, 0], 0.125], ['head', [0, 0.1, 0.02], 'head', [0, 0.1, 0.02], 0.115]];
  const CAP_TOL = 0.025;
  const RISE = new Set(['stand_up', 'top_rise', 'recover']);
  const capsW = CAPS.map(() => [0, 0, 0, 0, 0, 0, 0]);
  const capsOut = CAPS.map(() => [0, 0, 0, 0, 0, 0, 0]);
  const _ca = new THREE.Vector3(), _cb = new THREE.Vector3(), _cc = new THREE.Vector3(), _cd = new THREE.Vector3(), _cp = new THREE.Vector3(), _cq = new THREE.Vector3(), _cn = new THREE.Vector3(), _ce = new THREE.Vector3();
  function measureCaps() {
    for (let i = 0; i < CAPS.length; i++) {
      const [b1, o1, b2, o2, r] = CAPS[i], W = capsW[i];
      bones[b1].localToWorld(_ce.set(o1[0], o1[1], o1[2])); W[0] = _ce.x; W[1] = _ce.y; W[2] = _ce.z;
      bones[b2].localToWorld(_ce.set(o2[0], o2[1], o2[2])); W[3] = _ce.x; W[4] = _ce.y; W[5] = _ce.z;
      W[6] = r * d.S;
      capsOut[i].splice(0, 7, ...W);
    }
  }
  // the capsule push runs wherever the standing sphere push does not, except while a submission is on (wrapped up on purpose)
  const GROUNDISH = (p) => !!p && (p.startsWith('ground') || p === 'down');
  const capsOn = (s) => (GROUNDISH(s.pos) || GROUNDISH(s.partnerPos) || RISE.has(s.action && s.action.tech) || RISE.has(s.partnerAct))
    && !(s.react && (s.react.kind === 'subbed' || s.react.kind === 'tap')) && !(s.action && ACTIONS[s.action.tech] && ACTIONS[s.action.tech].kind === 'sub');
  const sm01 = (x) => { x = x < 0 ? 0 : x > 1 ? 1 : x; return x * x * (3 - 2 * x); };
  /** deepest capsule overlap (beyond the give) of my capsules moved by (ox, oy, oz) vs the partner's */
  let bestA = null, bestQ = null;
  function capOverlap(pc, ox, oy, oz) {
    let best = 0;
    for (let i = 0; i < CAPS.length; i++) {
      const A = capsW[i];
      _ca.set(A[0] + ox, A[1] + oy, A[2] + oz); _cb.set(A[3] + ox, A[4] + oy, A[5] + oz);
      for (const Q of pc) {
        if (!(Q[6] > 0)) continue;
        _cc.set(Q[0], Q[1], Q[2]); _cd.set(Q[3], Q[4], Q[5]);
        const ov = A[6] + Q[6] - CAP_TOL - segClosest(_ca, _cb, _cc, _cd, _cp, _cq);
        if (ov > best) { best = ov; bestA = A; bestQ = Q; }
      }
    }
    return best;
  }
  /** how far my capsules must move along unit (ux, uy, uz) to clear the partner's (bisection, capped at 0.35 m) */
  function sepLambda(pc, ux, uy, uz) {
    let lo = 0, hi = 0.35;
    if (capOverlap(pc, ux * hi, uy * hi, uz * hi) > 0) return hi;
    for (let k = 0; k < 9; k++) { const m = (lo + hi) * 0.5; if (capOverlap(pc, ux * m, uy * m, uz * m) > 0) lo = m; else hi = m; }
    return hi;
  }
  /** closest points of segments p1q1 / p2q2 -> c1, c2; returns the distance */
  function segClosest(p1, q1, p2, q2, c1, c2) {
    const d1x = q1.x - p1.x, d1y = q1.y - p1.y, d1z = q1.z - p1.z, d2x = q2.x - p2.x, d2y = q2.y - p2.y, d2z = q2.z - p2.z;
    const rx = p1.x - p2.x, ry = p1.y - p2.y, rz = p1.z - p2.z;
    const a = d1x * d1x + d1y * d1y + d1z * d1z, e = d2x * d2x + d2y * d2y + d2z * d2z, f = d2x * rx + d2y * ry + d2z * rz;
    let s0 = 0, t0 = 0;
    if (a < 1e-9 && e < 1e-9) { s0 = t0 = 0; }
    else if (a < 1e-9) { t0 = Math.min(1, Math.max(0, f / e)); }
    else {
      const c = d1x * rx + d1y * ry + d1z * rz;
      if (e < 1e-9) { s0 = Math.min(1, Math.max(0, -c / a)); }
      else {
        const b = d1x * d2x + d1y * d2y + d1z * d2z, den = a * e - b * b;
        s0 = den > 1e-9 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
        t0 = (b * s0 + f) / e;
        if (t0 < 0) { t0 = 0; s0 = Math.min(1, Math.max(0, -c / a)); } else if (t0 > 1) { t0 = 1; s0 = Math.min(1, Math.max(0, (b - c) / a)); }
      }
    }
    c1.set(p1.x + d1x * s0, p1.y + d1y * s0, p1.z + d1z * s0); c2.set(p2.x + d2x * t0, p2.y + d2y * t0, p2.z + d2z * t0);
    return c1.distanceTo(c2);
  }
  let d0S = 1;
  const STANDING_POS = new Set(['stand', 'stunned', 'clinch']);
  const HUG = new Set(['embrace', 'glove_touch', 'double_leg', 'single_leg', 'body_lock_trip', 'hip_throw', 'guillotine', 'clinch_entry', 'pounce']);
  function bodyCorrect(P, s) {
    if (!s.fence && !(s.partnerBody && s.partnerBody.length)) { push.x = push.z = ppush.x = ppush.z = ppush.y = 0; pvel.x = pvel.z = pvel.y = 0; push.t = null; return false; }
    d0S = d.S;
    measureBody(); measureCaps();
    const [nx, nz, px, pz, py] = neededPush(s);
    const t = s.time ?? 0, dtp = push.t == null ? -1 : t - push.t;
    const cont = (!s.cut && dtp >= 0 && dtp < 0.25) || (s.cont === true && push.t != null);
    push.t = t;
    if (!cont) { push.x = nx; push.z = nz; ppush.x = px; ppush.z = pz; ppush.y = py; pvel.x = pvel.z = pvel.y = 0; }
    else {
      const dt = dtp > 0 && dtp < 0.25 ? dtp : (s.cont ? 1 / 30 : 0);
      const grow = nx * nx + nz * nz > push.x * push.x + push.z * push.z;
      const k = 1 - Math.exp(-dt / (grow ? 0.05 : 0.22));
      push.x += (nx - push.x) * k; push.z += (nz - push.z) * k;
      // the fence is hard: never less than what is needed along the needed direction (no frame left inside the fence)
      const nl = Math.hypot(nx, nz);
      if (nl > 1e-4) { const along = (push.x * nx + push.z * nz) / nl; if (along < nl) { push.x += nx / nl * (nl - along); push.z += nz / nl * (nl - along); } }
      // the partner is soft (R7): a quick ease in and out, no hard floor (a body brushing a body for a frame is fine,
      // a hip shoved 10 cm in one frame is a pop)
      const pg = px * px + pz * pz + py * py > ppush.x * ppush.x + ppush.z * ppush.z + ppush.y * ppush.y;
      if (capMode || pvel.on) {
        // R8b: capsule separation follows critically damped (no velocity step when contact starts / ends) with a
        // speed cap, so a capsule pair sliding past each other can't throw the torso around
        pvel.on = capMode || Math.hypot(ppush.x, ppush.z, ppush.y) > 1e-3;
        if (dt > 0) {
          // ground-and-pound: the torso dips at him on every strike; ride up / apart on the average, not on each punch
          const gnp = (s.action && /^gnp_/.test(s.action.tech)) || /^gnp_/.test(s.partnerAct || '') ? CAP_GNP : 1;
          cdStep(ppush, pvel, 'x', px, dt, (pg ? CAP_ST : CAP_ST * 1.5) * gnp, CAP_VMAX);
          cdStep(ppush, pvel, 'z', pz, dt, (pg ? CAP_ST : CAP_ST * 1.5) * gnp, CAP_VMAX);
          cdStep(ppush, pvel, 'y', py, dt, (py > ppush.y ? CAP_ST : CAP_ST * 1.5) * gnp, CAP_VMAX);
        }
      } else {
        const kp = 1 - Math.exp(-dt / (pg ? 0.07 : 0.2));
        ppush.x += (px - ppush.x) * kp; ppush.z += (pz - ppush.z) * kp;
        ppush.y += (py - ppush.y) * (1 - Math.exp(-dt / (py > ppush.y ? 0.1 : 0.2)));
        pvel.x = pvel.z = pvel.y = 0;
      }
    }
    const tx = push.x + ppush.x, tz = push.z + ppush.z, ty = ppush.y;
    if (Math.hypot(tx, tz, ty) < 1e-4) return false;
    // world push -> rig space (pelvis channel) or rig offset (ground / lying poses)
    _v1.set(tx, ty, tz);
    group.getWorldQuaternion(_q1); _v1.applyQuaternion(_q1.invert());
    const ground = (s.pos || '').startsWith('ground') || s.pos === 'down' || s.pos === 'ko';
    if (ground || Math.abs(P.rr[0]) > 0.3 || Math.abs(P.rr[2]) > 0.3) {
      P.off = [P.off[0] + _v1.x / d.S, P.off[1] + _v1.y / d.S, P.off[2] + _v1.z / d.S];
    } else {
      _v1.applyQuaternion(_q2.copy(rig.quaternion).invert()).multiplyScalar(1 / d.S);
      P.pel = [P.pel[0] + _v1.x, P.pel[1] + _v1.y, P.pel[2] + _v1.z];
    }
    return true;
  }
  // R7 limb clamp: after the torso is inside, each hand / foot IK target that would put the fist / toes (or the elbow /
  // knee) through a fence plane slides back along the plane normal (a projection: continuous, so a limb meeting the mesh
  // stops on it without a pop). A mid joint outside pulls its end in by twice its depth (the hinge folds back in).
  function limbClamp(P, s) {
    const F = s.fence;
    if (!F || (s.action && s.action.tech === 'cage_kick')) return false;
    const ap = (F.ap ?? 4.5) - (F.margin ?? 0.03);
    let any = false;
    for (const [eb, key, eo, er, mb, mo, mr] of LIMBC) {
      bones[eb].localToWorld(_v1.set(eo[0], eo[1], eo[2]));
      fenceOut(_v1, er * d.S, ap, _fo);
      let dx = _fo[0], dz = _fo[1];
      bones[mb].localToWorld(_v1.set(mo[0], mo[1], mo[2]));
      fenceOut(_v1, mr * d.S, ap, _fo);
      if (_fo[0] * _fo[0] + _fo[1] * _fo[1] > 1e-8) {
        const mx = _fo[0] * 2, mz = _fo[1] * 2;
        // the larger of the two along each axis direction (they point the same way: inward)
        if (Math.abs(mx) > Math.abs(dx)) dx = mx;
        if (Math.abs(mz) > Math.abs(dz)) dz = mz;
      }
      if (dx * dx + dz * dz < 1e-8) continue;
      // re-base on where the wrist / ankle really is (an out-of-reach target would only drag the limb part of the way)
      bones[eb].getWorldPosition(_v2);
      _v2.x += dx; _v2.z += dz;
      rig.worldToLocal(_v2);
      P[key] = [_v2.x, _v2.y, _v2.z];
      any = true;
    }
    return any;
  }
  // ---------------------------------------------------------------- floor (round 8)
  // No part of the body goes through the canvas, in any position. A pure function of the posed rig (replays stay exact):
  // the lowest support point of each part vs the mat, fixed IN THE POSE: a foot / glove that is under raises its IK
  // target (the limb bends), an elbow under lifts its glove twice as far (the hinge folds up), a knee / thigh under raises
  // the hips (the legs fold, the feet stay where they are), and whatever is still under after two passes (torso, head,
  // a posted elbow) lifts the whole body. Every correction runs through a smooth hinge (no velocity kink at contact).
  const FL_W = 0.05, FL_CLEAR = 0.002;   // R8b: 0.05 (was 0.03): a softer contact onset, at most 1.25 cm of lift at exact touch
  const CORE = ['pelvis', 'spine', 'chest', 'neck', 'head', 'clavL', 'clavR'];
  function lowY(name) {
    const pts = HULL[name]; if (!pts) return 1e9;
    const e = bones[name].matrixWorld.elements;
    let mn = 1e9;
    for (let k = 0; k < pts.length; k += 3) { const y = e[1] * pts[k] + e[5] * pts[k + 1] + e[9] * pts[k + 2] + e[13]; if (y < mn) mn = y; }
    return mn;
  }
  const under = (name) => hinge(floorY + FL_CLEAR - lowY(name), FL_W);
  function raiseEnd(key, bone, dy) {
    bones[bone].getWorldPosition(_v2); _v2.y += dy; rig.worldToLocal(_v2);
    P_[key] = [_v2.x, _v2.y, _v2.z];
  }
  let P_ = null;
  const flS = { t: null, L: { x: 0, v: 0 }, Pl: { x: 0, v: 0 } };
  // world-up offset on the hips channel; the look target rides with them (a fixed target made the neck re-aim and
  // the head pop by up to 0.1 m while the hips rose / settled)
  function raiseHips(P, dy) {
    _v3.set(0, dy, 0).applyQuaternion(_q1.copy(rigQ).invert()).multiplyScalar(1 / ws);
    P.pel = [P.pel[0] + _v3.x, P.pel[1] + _v3.y, P.pel[2] + _v3.z];
    if (P.lkT) P.lkT = [P.lkT[0] + _v3.x, P.lkT[1] + _v3.y, P.lkT[2] + _v3.z];
  }
  function floorBackstop(P) {
    rig.updateMatrixWorld(true);
    let dA = 0;
    for (const b in HULL) dA = Math.max(dA, floorY - 0.006 - lowY(b));
    if (dA > 0) { P.off = [P.off[0], P.off[1] + dA / d.S, P.off[2]]; limbFloor += dA; flS.L.x += dA; applyPose(P); }
  }
  /** the floor rules on the posed rig (P is edited in place); returns [rigid lift, hips raise, moved] */
  function floorSolve(P) {
    if (!HULL) buildHull();
    P_ = P;
    let any = false, liftTot = 0, pelTot = 0;
    for (let it = 0; it < FL_IT + 2; it++) {
      rig.updateMatrixWorld(true);
      let moved = false;
      if (it < FL_IT) {
        for (const k of ['L', 'R']) {
          const dF = under('foot' + k);
          if (dF > 0) { raiseEnd(k + 'F', 'foot' + k, dF); moved = true; }
          const dH = Math.max(under('hand' + k), 2 * under('farm' + k));
          if (dH > 0) { raiseEnd(k + 'H', 'hand' + k, dH); moved = true; }
        }
        const dK = Math.max(under('shinL'), under('shinR'), under('thighL'), under('thighR'));
        // a knee / thigh under raises the hips (the legs fold, the feet stay where they are)
        if (dK > 0) { pelTot += dK * 1.15; raiseHips(P, dK * 1.15); moved = true; }
        let dC = 0;
        for (const b of CORE) dC = Math.max(dC, under(b));
        if (dC > 0) { P.off = [P.off[0], P.off[1] + dC / d.S, P.off[2]]; limbFloor += dC; liftTot += dC; moved = true; }
      } else {
        let dA = 0;
        for (const b in HULL) dA = Math.max(dA, under(b));
        if (dA > 0) { P.off = [P.off[0], P.off[1] + dA / d.S, P.off[2]]; limbFloor += dA; liftTot += dA; moved = true; }
      }
      if (!moved) break;
      applyPose(P); any = true;
    }
    return [liftTot, pelTot, any];
  }
  // critically damped follower (no velocity step at contact), never more than `a` below the need (hard floor) and
  // letting go no faster than vmax; a cut snaps to the need
  function flFilter(S, need, cont, dt, st, a, vmax) {
    if (!cont) { S.x = need; S.v = 0; S.n = need; return need; }
    const h = dt > 0 ? dt : 1 / 30, w = 2 / st, k = w * h, ex = 1 / (1 + k + 0.48 * k * k + 0.235 * k * k * k);
    // a rising need is led a little (its own rate over FL_LEAD): the follower starts moving before the clamp takes over
    const rate = Math.max(0, need - (S.n ?? need)) / h; S.n = need;
    const goal = need + Math.min(0.06, rate * FL_LEAD);
    const c = S.x - goal, tmp = (S.v + w * c) * h;
    let v = (S.v - w * tmp) * ex, x = goal + (c + tmp) * ex;
    if (v < -vmax) { v = -vmax; x = S.x - vmax * h; }
    if (x < need - a) { const nx = need - a; v = Math.max(v, (nx - S.x) / h); x = nx; }
    S.x = x; S.v = v; return x;
  }
  /** the residual after inertialization (contact that the blends / spring / partner push create), eased over time */
  function floorClamp(P, s) {
    if (floorY == null) { flS.t = null; return false; }
    let [liftTot, pelTot, any] = floorSolve(P);
    const t = s.time ?? 0, dt = flS.t == null ? -1 : t - flS.t;
    const cont = (!s.cut && dt >= 0 && dt < 0.25) || (s.cont === true && flS.t != null);
    flS.t = t;
    const applied = flFilter(flS.L, liftTot, cont, dt, FL_ST, 0.008, FL_VMAX);
    const pApplied = flFilter(flS.Pl, pelTot, cont, dt, FL_ST, 0.008, FL_VMAX);
    const extra = applied - liftTot, pex = pApplied - pelTot;
    if (Math.abs(pex) > 1e-5) raiseHips(P, pex);
    if (Math.abs(extra) > 1e-5) { P.off = [P.off[0], P.off[1] + extra / d.S, P.off[2]]; limbFloor += extra; }
    if (Math.abs(extra) > 1e-5 || Math.abs(pex) > 1e-5) {
      applyPose(P); any = true;
      // the eased hips can leave a knee lower than solved: a hard backstop (rare) keeps every part within 6 mm of the mat
      floorBackstop(P);
    }
    return any;
  }

  // ---------------------------------------------------------------- somersault-kick aim (round 7)
  // The kick is authored in the root frame against one partner distance. In a real fight the partner's head is wherever
  // his build, stance, crouch and the sim's root travel put it, so the trailing foot could arrive at the chin or the
  // shoulder. Solve it: take the AUTHORED impact pose (u = impact), find where its kicking ankle lands in the world, and
  // carry the gap to the partner's head (sample.partnerBody[3]; aim by outcome: face / gloves / just short) on a smooth
  // airborne window (0 at take-off, 1 at impact, 0 before the landing): most of it as body travel (a longer/higher jump),
  // the rest on the kicking foot. A function of (sample, partner head) only: scrubbing and replays stay exact.
  const SK = ACTIONS.somersault_kick || { impact: 0.5, takeoff: 0.22, land: 0.8 };
  function kickAim(P, s) {
    const a = s.action;
    if (!a || a.tech !== 'somersault_kick' || !P.rr) return false;
    const pb = s.partnerBody;
    if (!pb || pb.length < 4 || s.noAim) return false;
    const imp = SK.impact ?? 0.5, u0 = (SK.takeoff ?? 0.22) + 0.03, u1 = imp + ((SK.land ?? 0.8) - imp) * 0.75, u = a.u;
    if (u <= u0 || u >= u1) return false;
    const w = u < imp ? smo((u - u0) / (imp - u0)) : smo((u1 - u) / (u1 - imp));
    if (w < 1e-3) return false;
    const south = s.stance === 'southpaw', kf = south ? 'LF' : 'RF';
    const Pi = computePose(Object.assign({}, s, { action: Object.assign({}, a, { u: imp }), react: null }), ctx);
    // where the authored impact pose really puts the kicking ankle (IK reach included): pose it, read the bone
    applyPose(Pi);
    bones[south ? 'footL' : 'footR'].getWorldPosition(_v1);
    // the target on the partner: his head sphere, offset toward the kicker by outcome
    const H = pb[3];
    _n.set(group.position.x - H[0], 0, group.position.z - H[2]);
    if (_n.lengthSq() < 1e-6) return false;
    _n.normalize();
    const oc = a.outcome;
    const into = oc === 'landed' ? 0.07 : (oc === 'blocked' || oc === 'parried' || oc === 'checked') ? 0.22 : 0.34;
    const up = oc === 'landed' ? -0.02 : (oc === 'blocked' || oc === 'parried' || oc === 'checked') ? -0.08 : 0.06;
    _T.set(H[0], H[1] + up, H[2]).addScaledVector(_n, into);
    // the gap, in the root frame (rig units); bounded so a stale partner never flings him across the cage
    _v4.subVectors(_T, _v1);
    group.getWorldQuaternion(_q2); _v4.applyQuaternion(_q2.invert()).multiplyScalar(1 / d.S);
    const L = _v4.length(), LIM = 0.75;
    if (L > LIM) _v4.multiplyScalar(LIM / L);
    // body travel takes the horizontal gap (a longer / shorter / angled jump) and part of the height; the foot the rest
    const by = Math.max(-0.12, _v4.y * 0.5);
    P.off = [P.off[0] + _v4.x * w, P.off[1] + by * w, P.off[2] + _v4.z * w];
    _eu.set(P.rr[0], P.rr[1], P.rr[2], 'YXZ'); _q3.setFromEuler(_eu).invert();
    _v3.set(0, _v4.y - by, 0).applyQuaternion(_q3);
    const F = P[kf];
    P[kf] = [F[0] + _v3.x * w, F[1] + _v3.y * w, F[2] + _v3.z * w];
    return true;
  }

  /** world-space torso spheres [x,y,z,r] after the last pose (for the partner check) */
  const bodyOut = BODY.map(() => [0, 0, 0, 0]);
  bodyOut.caps = capsOut;
  function bodySpheres() {
    for (let i = 0; i < BODY.length; i++) { const b = BODY[i]; bones[b[0]].localToWorld(_v1.set(b[1], b[2], b[3])); const o = bodyOut[i]; o[0] = _v1.x; o[1] = _v1.y; o[2] = _v1.z; o[3] = b[4] * d.S * 0.85; }
    return bodyOut;
  }

  const robot = {
    group, look, dims: d, bones, style, parts, _pl: pl,
    stats: { tris: Math.round(kit.tris), drawCalls: meshes.length + 1 },
    pose(sample = {}) {
      let P = computePose(sample, ctx);
      // R8: the canvas is a hard floor wherever the fighters are on it (the arena modes pass sample.fence)
      if ((sample.fence || sample.floor) && sample.floor !== false) { group.updateWorldMatrix(true, false); floorY = group.matrixWorld.elements[13]; } else floorY = null;
      limbFloor = floorY;
      if (sample.mix && sample.mix.w > 0) {
        // stateless blend toward a second sample (bell choreography: sit down / stand up, ground -> standing)
        const Q = computePose(Object.assign({}, sample, sample.mix.sample, { time: sample.time }), ctx);
        P = sample.mix.w >= 1 ? Q : Object.assign(blendPose(P, Q, sample.mix.w), { __g: sample.mix.w < 0.5 ? P.__g : Q.__g });
      }
      if (!globalThis.__NOINE) P = inertialize(P, sample);
      P = bodySpring(P, sample, ine.dtStep, ine.contStep);
      if (plantOn) plantFeet(P, sample);
      const pv = sample.pos === 'pads_coach'; if (pads[0].visible !== pv) pads[0].visible = pads[1].visible = pv;
      if (kickAim(P, sample)) robot.aimed = true;
      applyPose(P);
      if (bodyCorrect(P, sample)) applyPose(P);
      if (limbClamp(P, sample)) applyPose(P);
      // the floor can swing a knee / elbow out sideways: the fence clamp gets the last word on the limbs (both are hard)
      if (floorClamp(P, sample) && limbClamp(P, sample)) {
        applyPose(P);
        // a second look: the leg solve's own min-distance rule can carry a re-based foot target back out (R8b)
        if (limbClamp(P, sample)) applyPose(P);
        floorBackstop(P);
      }
      robot.body = sample.fence || sample.partnerBody ? bodySpheres() : null;
      updateFx(sample.time);
      return P;
    },
    setDamage(level) {
      damage = Math.min(1, Math.max(0, level || 0));
      mats.uDamage.value = damage;
    },
    getJointWorld(name, out = new THREE.Vector3()) {
      const J = JOINTS[name] || JOINTS.chest;
      const b = bones[J[0]];
      b.updateWorldMatrix(true, false);
      return b.localToWorld(out.set(J[1], J[2], J[3]));
    },
    dispose() {
      for (const m of meshes) m.geometry.dispose();
      spGeo.dispose(); spMat.dispose(); padGeo.dispose(); padMat.dispose();
      for (const k of ['body', 'chrome', 'accent', 'visor', 'glove', 'decal']) mats[k].dispose();
      group.removeFromParent();
    },
  };
  robot.pose({ time: 0, pos: 'stand' });
  return robot;
}
const frac = (x) => x - Math.floor(x);
const JOINTS = {
  head: ['head', 0, 0.11, 0.02], chest: ['chest', 0, 0.17, 0.06], pelvis: ['pelvis', 0, 0, 0],
  lfist: ['handL', 0, -0.12, 0], rfist: ['handR', 0, -0.12, 0],
  lfoot: ['footL', 0, -0.05, 0.08], rfoot: ['footR', 0, -0.05, 0.08],
  lknee: ['shinL', 0, 0, 0.03], rknee: ['shinR', 0, 0, 0.03], lshin: ['shinL', 0, -0.2, 0.05], rshin: ['shinR', 0, -0.2, 0.05],
  lelbow: ['farmL', 0, 0, 0.03], relbow: ['farmR', 0, 0, 0.03],
};
