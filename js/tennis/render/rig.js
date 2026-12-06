// TENNIS-RENDER: robot athlete = the MMA robot body (js/render/robot.js, imported, never edited) driven by our own
// tennis pose channels through a two-bone IK (a trimmed copy of robot.js applyPose/solveLimb: no canvas floor, no
// fence). Adds a racket in the playing hand. Pose channels are robot-anim's: rig space, robot faces +Z, +X = its left.
import * as THREE from 'three';
import { createRobot } from '../../render/robot.js';

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
const _S0 = new THREE.Vector3(), _T = new THREE.Vector3(), _E = new THREE.Vector3(), _n = new THREE.Vector3(), _pp = new THREE.Vector3();
const _X = new THREE.Vector3(), _Y = new THREE.Vector3(), _Z = new THREE.Vector3(), _Yl = new THREE.Vector3(), _Zl = new THREE.Vector3();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qi = new THREE.Quaternion();
const _m = new THREE.Matrix4(), _eu = new THREE.Euler();
const basisQuat = (X, Y, Z, out) => { _m.makeBasis(X, Y, Z); return out.setFromRotationMatrix(_m); };
function perp(v, axis, out, fallback) {
  out.copy(v).addScaledVector(axis, -v.dot(axis));
  if (out.lengthSq() < 1e-6) { out.copy(fallback).addScaledVector(axis, -fallback.dot(axis)); if (out.lengthSq() < 1e-6) out.set(axis.y, axis.z, axis.x); }
  return out.normalize();
}

// ---------------------------------------------------------------- racket (shared geometry)
let RG = null;
function racketGeo() {
  if (RG) return RG;
  // built along -Y from the grip (y=0 at the hand), head centre at y = -0.50, face normal = +Z
  const handle = new THREE.CylinderGeometry(0.016, 0.018, 0.2, 8); handle.translate(0, -0.06, 0);
  const butt = new THREE.CylinderGeometry(0.02, 0.02, 0.025, 8); butt.translate(0, 0.045, 0);
  const curve = new THREE.EllipseCurve(0, 0, 0.128, 0.162, 0, Math.PI * 2);
  const pts = curve.getPoints(40).map(p => new THREE.Vector3(p.x, p.y - 0.50, 0));
  const frame = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 48, 0.011, 6, true);
  const throatL = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, -0.16, 0), new THREE.Vector3(-0.05, -0.27, 0), new THREE.Vector3(-0.1, -0.36, 0)]), 8, 0.009, 5);
  const throatR = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, -0.16, 0), new THREE.Vector3(0.05, -0.27, 0), new THREE.Vector3(0.1, -0.36, 0)]), 8, 0.009, 5);
  const strings = new THREE.CircleGeometry(1, 28); strings.scale(0.124, 0.158, 1); strings.translate(0, -0.50, 0);
  // string grid texture
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d');
  g.clearRect(0, 0, 128, 128); g.strokeStyle = 'rgba(235,238,240,0.85)'; g.lineWidth = 1.6;
  for (let i = 4; i < 128; i += 8) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 128); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(128, i); g.stroke(); }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  RG = { handle, butt, frame, throatL, throatR, strings, tex };
  return RG;
}

export function createAthlete(info, opts = {}) {
  const col = info.colours || info.colors || info.kit || {};
  const look = {
    primary: col.primary || '#2a6bd6', secondary: col.secondary || '#e9edf2', accent: col.accent || '#38f2ff',
    head: info.head || 'visor', build: info.build || 'medium', finish: info.finish || 'gloss', decal: info.decal || 'none',
    number: info.number || 0, id: info.id, glove: col.secondary || '#e9edf2',
  };
  const robot = createRobot(look, { style: 'default', plant: false, role: opts.role });
  const { bones, dims: d, group } = robot;
  const rig = group.children.find(c => c.name === 'rig');
  const lefty = (info.hand || 'R').toUpperCase().startsWith('L');
  const handName = lefty ? 'handL' : 'handR';
  // ---- racket in the playing hand: the shaft leaves the fist toward the thumb, tilted ~35 deg off the forearm
  const R = racketGeo();
  const frameMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(col.primary || '#2a6bd6'), metalness: 0.4, roughness: 0.32 });
  const gripMat = new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.8 });
  const strMat = new THREE.MeshBasicMaterial({ map: R.tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0.9 });
  const racket = new THREE.Group(); racket.name = 'racket';
  const m1 = new THREE.Mesh(R.handle, gripMat), m2 = new THREE.Mesh(R.butt, gripMat), m3 = new THREE.Mesh(R.frame, frameMat), m4 = new THREE.Mesh(R.throatL, frameMat), m5 = new THREE.Mesh(R.throatR, frameMat), m6 = new THREE.Mesh(R.strings, strMat);
  for (const m of [m1, m2, m3, m4, m5]) m.castShadow = true;
  racket.add(m1, m2, m3, m4, m5, m6);
  const thumb = lefty ? 1 : -1;            // hand-local x of the thumb (robot-parts: R thumb at -x, L at +x)
  racket.position.set(0, -0.075, 0.01);
  racket.rotation.set(0, 0, thumb * -1.25);  // shaft leaves the fist toward the thumb (laid-back wrist)
  bones[handName].add(racket);
  const headPt = new THREE.Object3D(); headPt.position.set(0, -0.5, 0); racket.add(headPt);
  const ballPt = new THREE.Object3D(); ballPt.position.set(0, -0.11, 0.05); bones[lefty ? 'handR' : 'handL'].add(ballPt);

  // ---- IK (trimmed copy of robot.js)
  const rigQ = new THREE.Quaternion(); let ws = 1;
  function setWorldQuat(bone, qWorld) { bone.parent.getWorldQuaternion(_qp); bone.quaternion.copy(_qp.invert().multiply(qWorld)); }
  function solveLimb(up, lo, end, L1, L2, tgt, pole, isLeg, palmOrFoot) {
    up.getWorldPosition(_S0);
    _T.fromArray(tgt); rig.localToWorld(_T);
    _pp.fromArray(pole).applyQuaternion(rigQ).normalize();
    const a = L1 * ws, b = L2 * ws;
    _n.subVectors(_T, _S0);
    { const minD = (a + b) * 0.5, d0 = _n.length();
      if (d0 < minD) { const w = (minD - d0) / minD; _v3.set(0, isLeg ? -1 : 0.3, isLeg ? 0 : 1).normalize().applyQuaternion(rigQ);
        _n.multiplyScalar(d0 > 1e-6 ? (1 - w) / d0 : 0).addScaledVector(_v3, w).normalize().multiplyScalar(minD); _T.copy(_S0).add(_n); } }
    let dist = _n.length();
    if (dist < 1e-5) { _n.set(0, -1, 0); dist = 1e-5; } else _n.multiplyScalar(1 / dist);
    dist = Math.min(Math.max(dist, Math.abs(a - b) + 1e-4), (a + b) * 0.9995);
    const cosA = Math.min(1, Math.max(-1, (a * a + dist * dist - b * b) / (2 * a * dist)));
    const sinA = Math.sqrt(1 - cosA * cosA);
    _v1.copy(_pp).addScaledVector(_n, -_pp.dot(_n));
    { const L1v = _v1.length();
      if (L1v < 0.5) { _v4.set(isLeg ? 0 : (up === bones.uarmL ? 0.35 : -0.35), isLeg ? 0 : -0.25, isLeg ? 1 : -1).applyQuaternion(rigQ);
        _v4.addScaledVector(_n, -_v4.dot(_n)); const l4 = _v4.length();
        if (l4 > 1e-5) { const w = (0.5 - L1v) / 0.5; _v1.addScaledVector(_v4, (w * w * (3 - 2 * w)) * 0.6 / l4); } }
      if (_v1.lengthSq() < 1e-10) _v1.set(_n.y, _n.z, _n.x);
      _v1.normalize(); }
    _E.copy(_S0).addScaledVector(_n, a * cosA).addScaledVector(_v1, a * sinA);
    _T.copy(_S0).addScaledVector(_n, dist);
    _Y.subVectors(_S0, _E).normalize(); perp(_pp, _Y, _Z, _v1); _X.crossVectors(_Y, _Z).normalize();
    basisQuat(_X, _Y, _Z, _q1); setWorldQuat(up, _q1);
    _Yl.subVectors(_E, _T).normalize(); _Zl.crossVectors(_X, _Yl).normalize();
    basisQuat(_X, _Yl, _Zl, _q2); lo.quaternion.copy(_qi.copy(_q1).invert().multiply(_q2));
    if (!isLeg) { _v2.fromArray(palmOrFoot).applyQuaternion(rigQ).normalize(); perp(_v2, _Yl, _v3, _Zl); _v4.crossVectors(_Yl, _v3).normalize(); basisQuat(_v4, _Yl, _v3, _q3); }
    else { _eu.set(palmOrFoot[1], palmOrFoot[0], palmOrFoot[2], 'YXZ'); _q3.setFromEuler(_eu).premultiply(rigQ); }
    end.quaternion.copy(_qi.copy(_q2).invert().multiply(_q3));
  }
  function lookAt(P) {
    if (!(P.look > 0.002)) return;
    _T.fromArray(P.lkT); rig.localToWorld(_T);
    for (const [bone, share] of [[bones.neck, 0.45], [bones.head, 1]]) {
      bones.head.getWorldPosition(_v1); bone.getWorldQuaternion(_q1);
      _v2.set(0, 0, 1).applyQuaternion(_q1); _v3.subVectors(_T, _v1).normalize(); _q2.setFromUnitVectors(_v2, _v3);
      const ang = 2 * Math.acos(Math.min(1, Math.abs(_q2.w))); let w = P.look * share; if (ang > 1.1) w *= 1.1 / ang;
      _q2.slerp(_qi.identity(), 1 - w); _q1.premultiply(_q2); setWorldQuat(bone, _q1); bone.updateMatrixWorld(true);
    }
  }
  function applyPose(P) {
    _eu.set(P.rr[0], P.rr[1], P.rr[2], 'YXZ'); rig.quaternion.setFromEuler(_eu);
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
    rig.getWorldQuaternion(rigQ); ws = rig.matrixWorld.getMaxScaleOnAxis();
    lookAt(P);
    solveLimb(bones.uarmL, bones.farmL, bones.handL, d.upper, d.fore, P.LH, P.LHp, false, P.LHn);
    solveLimb(bones.uarmR, bones.farmR, bones.handR, d.upper, d.fore, P.RH, P.RHp, false, P.RHn);
    solveLimb(bones.thighL, bones.shinL, bones.footL, d.thigh, d.shin, P.LF, P.LFp, true, P.LFo);
    solveLimb(bones.thighR, bones.shinR, bones.footR, d.thigh, d.shin, P.RF, P.RFp, true, P.RFo);
    if (P.RD && opts.role !== 'referee') aimRacket(P.RD, P.RN);
    group.updateMatrixWorld(true);
  }
  // the racket is aimed explicitly (grip stays in the fist): -Y of the racket = P.RD, +Z (string face) ~ P.RN
  const _rq = new THREE.Quaternion(), _hq = new THREE.Quaternion(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
  function aimRacket(RD, RN) {
    _a.fromArray(RD).applyQuaternion(rigQ).normalize().negate();          // racket +Y (toward the butt)
    _b.fromArray(RN).applyQuaternion(rigQ);
    _b.addScaledVector(_a, -_b.dot(_a)); if (_b.lengthSq() < 1e-6) _b.set(_a.y, _a.z, _a.x).cross(_a); _b.normalize();
    _c.crossVectors(_a, _b).normalize();
    basisQuat(_c, _a, _b, _rq);
    const hand = bones[handName]; hand.updateWorldMatrix(true, false); hand.getWorldQuaternion(_hq);
    racket.quaternion.copy(_hq.invert().multiply(_rq));
  }
  const ath = {
    info, robot, group, bones, dims: d, lefty, racket, S: d.S,
    backhand2: (info.backhand ?? info.bh ?? (info.style === 'lefty_slicer' ? 1 : 2)) === 2 || info.backhand === 'two' || info.backhand === '2h',
    applyPose,
    racketHead(out = new THREE.Vector3()) { return headPt.getWorldPosition(out); },
    ballHand(out = new THREE.Vector3()) { return ballPt.getWorldPosition(out); },
    racketNormal(out = new THREE.Vector3()) { racket.getWorldQuaternion(_q1); return out.set(0, 0, 1).applyQuaternion(_q1); },
    setRacketVisible(v) { racket.visible = v; },
    dispose() { robot.dispose(); frameMat.dispose(); gripMat.dispose(); strMat.dispose(); },
  };
  return ath;
}
