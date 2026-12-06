// ROBO ARENA render: a robot assembled from robo-api v1 parts. Drives part frames from MatchData
// (body poses, joint channels, spinner angles, wheel roll), moves severed parts onto debris bodies,
// and feeds the damage shader.
import * as THREE from 'three';
import { buildPart, BUILDER_TO_PART } from './parts.js';
import { styleFor } from './styles.js';
import { robotMats, MAX_PARTS } from './mats.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bodyPose, chanAt, hpAt, partDamageAt, lastPartHit } from './match.js';

const SPIN_MESH = new Set(['drum', 'disc', 'saw', 'bar', 'shell']);
const COLOUR_SLOT = { primary: 'paint', secondary: 'paint2', accent: 'accent', steel: 'steel', dark: 'dark', rubber: 'rubber', blade: 'blade', copper: 'copper' };
const _p = [0, 0, 0], _q = [0, 0, 0, 1], _v = new THREE.Vector3(), _qq = new THREE.Quaternion(), _ax = new THREE.Vector3();
const toBuilder = BUILDER_TO_PART.clone().invert();

function hashStr(s) { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }

export function createRoboModel(robot, kit, opts = {}) {
  const group = new THREE.Group(); group.name = 'robot:' + robot.id;
  const colours = robot.colours || {};
  const units = new Map();          // chassis pid -> Group (body driven)
  const parts = new Map();          // pid -> record
  const unitPids = robot.units && robot.units.length ? robot.units : (robot.parts || []).filter(p => !p.parent).map(p => p.pid);
  for (const u of unitPids) { const g = new THREE.Group(); g.name = 'unit:' + u; units.set(u, g); group.add(g); }

  // build every part: one shared material set per robot, per-part damage through the aPart attribute
  const list = robot.parts || [];
  const MR = robotMats(kit, colours, hashStr(robot.id));
  const severable = opts.severable || null;     // Set of pids that sever in this match (null = none, e.g. gallery)
  let pi = 0;
  for (const p of list) {
    const M = { ...MR };
    // re-point the main 'paint' slot at the part's colour role
    // armour reads as the robot's livery (primary); frames stay dark steel
    const role = p.kind === 'armour' && p.colour === 'secondary' ? 'paint' : COLOUR_SLOT[p.colour];
    if (role && role !== 'paint' && p.kind !== 'chassis' && M[role] && ['paint2', 'accent', 'steel', 'dark'].includes(role)) M.paint = M[role];
    const idx = Math.min(MAX_PARTS - 1, pi++);
    const out = buildPart(p, M, { ...robot, idx: robot.idx });
    tagPart(out.root, idx); if (out.base) tagPart(out.base, idx);
    const rest = new THREE.Group(), joint = new THREE.Group(), wrap = new THREE.Group();
    rest.position.fromArray(p.pos || [0, 0, 0]); rest.quaternion.fromArray(p.quat || [0, 0, 0, 1]);
    wrap.quaternion.copy(BUILDER_TO_PART);
    if (out.centred && p.offset) wrap.position.fromArray(p.offset);
    rest.add(joint); joint.add(wrap); wrap.add(out.root);
    if (out.base) { const bw = new THREE.Group(); bw.quaternion.copy(BUILDER_TO_PART); bw.add(out.base); rest.add(bw); }
    if (out.hidden) out.root.visible = false;
    const isSpin = SPIN_MESH.has(p.mesh);
    const jAxis = p.joint?.axis ? new THREE.Vector3(...p.joint.axis).normalize() : null;
    const spinAxisB = out.spin ? (jAxis ? jAxis.clone().applyQuaternion(toBuilder) : out.spinAxis) : null;
    const wpn = (robot.weaponsMeta || []).find(w => w.pid === p.pid);
    if (out.blur) out.blur.userData.noMerge = true;
    parts.set(p.pid, {
      p, M, idx, out, rest, joint, wrap, isSpin, jAxis, spinAxisB,
      angleCh: p.joint?.ch ?? wpn?.angleCh, rpmCh: wpn?.rpmCh,
      restAngle: p.restAngle || 0, severedTo: null, wheelDist: null,
    });
  }
  // parent links
  for (const r of parts.values()) {
    const par = r.p.parent;
    if (par == null) (units.get(r.p.pid) || group).add(r.rest);
    else (parts.get(par)?.joint || group).add(r.rest);
  }
  // rest pose with joint rest angles (gallery / pre-roll)
  for (const r of parts.values()) if (r.jAxis && !r.isSpin) r.joint.quaternion.setFromAxisAngle(r.jAxis, r.restAngle);
  // small/bright bits don't need to cast shadows (saves a shadow-pass draw per merged material)
  const noShadow = new Set([MR.chrome, MR.wireR, MR.wireY, MR.wireB, MR.wireK, MR.hose, MR.lamp, MR.lampRed, MR.brass, MR.copper]);
  group.traverse(o => { if (o.isMesh) { o.castShadow = opts.shadow !== false && !o.material.transparent && !noShadow.has(o.material); o.receiveShadow = true; } });
  // static batching: everything rigidly attached to the same moving node becomes one mesh per material
  const keepGeo = new Set();
  if (opts.merge !== false) {
    const dyn = new Set([group, ...units.values()]);
    const hasKids = new Set(list.map(q => q.parent).filter(Boolean));
    for (const r of parts.values()) {
      if (r.jAxis && !r.isSpin) dyn.add(r.joint);
      if (severable && severable.has(r.p.pid)) {
        // static leaf parts (armour, wedges, forks...) stay merged into the hull and are hidden there by a per-part
        // mask when they come off; an unmerged twin rides the debris body. Moving parts keep their own node.
        const leaf = !hasKids.has(r.p.pid) && !r.jAxis && !r.out.spin && !r.out.wheel && !r.out.track && !r.out.leg;
        if (leaf) {
          // the twin gets its own geometry tagged with a mirror slot (never hidden; damage copied each frame)
          r.twin = r.rest.clone(true); r.twinIdx = MAX_PARTS - 1 - r.idx;
          r.twin.traverse(o => { if (o.isMesh) { o.geometry = o.geometry.clone(); o.geometry.attributes.aPart?.array.fill(r.twinIdx); } });
          r.twin.position.set(0, 0, 0); r.twin.quaternion.identity();
          mergeStatic(r.twin, new Set([r.twin]));
        }
        else dyn.add(r.rest);
      }
      if (r.out.spin) dyn.add(r.out.spin);
      if (r.out.wheel) dyn.add(r.out.wheel.node);
      if (r.out.leg) { dyn.add(r.out.leg.hip); dyn.add(r.out.leg.knee); }
    }
    // a severable part's ancestors' joints stay dynamic too (the subtree moves to the debris body)
    mergeStatic(group, dyn, keepGeo);
  }
  // per-part hide mask in every robot material (+ the shadow depth pass)
  const depth = hideMaterial(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), MR.u);
  const tagged = (o) => o.isMesh && o.geometry.attributes.aPart;
  const fixMats = (root) => root.traverse(o => {
    if (!tagged(o)) return;
    if (!o.material.userData.dmg && !o.material.userData.hide && o.material.isMeshStandardMaterial) hideMaterial(o.material, MR.u);
    if (o.castShadow) o.customDepthMaterial = depth;
  });
  fixMats(group);
  for (const r of parts.values()) if (r.twin) r.twin.traverse(o => { if (o.isMesh) o.customDepthMaterial = undefined; });

  const debris = new Map();   // bid -> Group
  const severs = [];
  let lampT = 0;

  /** wheel roll: integrate distance along the body's forward axis at each wheel (call once per match) */
  const unitBody = new Map();
  function prepare(rp) {
    unitBody.clear();
    for (const upid of units.keys()) unitBody.set(upid, rp.bodies.find(b => !b.debris && b.robot === robot.id && b.pid === upid));
    severs.length = 0;
    for (const e of rp.severs) if (e.robot === robot.id) severs.push({ ...e, on: false });
    // severed spinners: freeze the blade angle at the sever time (the sim's channel may keep integrating)
    for (const r of parts.values()) r.frozenAng = null;
    for (const e of severs) for (const pid of e.parts || [e.pid]) {
      const r = parts.get(pid);
      if (r && r.isSpin && r.angleCh != null) r.frozenAng = e.angles?.[pid] ?? chanAt(rp, r.angleCh, e.t, 0);
    }
    for (const g of debris.values()) group.remove(g);
    debris.clear();
    for (const e of severs) { const g = new THREE.Group(); g.name = 'debris:' + e.bid; g.visible = false; group.add(g); debris.set(e.bid, g); }
    // wheel/track roll distance per frame
    const tmpPos = new THREE.Vector3(), q = new THREE.Quaternion(), fwd = new THREE.Vector3();
    for (const [upid, ug] of units) {
      const body = rp.bodies.find(b => !b.debris && b.robot === robot.id && b.pid === upid);
      if (!body) continue;
      ug.position.set(0, 0, 0); ug.quaternion.identity(); ug.updateMatrixWorld(true);
      const drivers = [...parts.values()].filter(r => (r.out.wheel || r.out.track) && unitOf(r) === upid);
      for (const r of drivers) {
        const local = new THREE.Vector3().setFromMatrixPosition(r.rest.matrixWorld);
        const n = body.n, dist = new Float32Array(n);
        let px = 0, py = 0, pz = 0, d = 0;
        for (let i = 0; i < n; i++) {
          const f = body.f, a = i * 7;
          q.set(f[a + 3], f[a + 4], f[a + 5], f[a + 6]);
          tmpPos.copy(local).applyQuaternion(q).add(_v.set(f[a], f[a + 1], f[a + 2]));
          if (i > 0) { fwd.set(0, 0, 1).applyQuaternion(q); d += (tmpPos.x - px) * fwd.x + (tmpPos.y - py) * fwd.y + (tmpPos.z - pz) * fwd.z; }
          px = tmpPos.x; py = tmpPos.y; pz = tmpPos.z; dist[i] = d;
        }
        r.wheelDist = dist; r.wheelF0 = body.f0;
      }
    }
  }
  function unitOf(r) { let c = r; while (c && c.p.parent != null) c = parts.get(c.p.parent); return c ? c.p.pid : null; }
  function distAt(r, rp, t) {
    const D = r.wheelDist; if (!D || !D.length) return 0;
    const fr = Math.max(0, t * rp.hz - (r.wheelF0 || 0)), i = Math.min(D.length - 1, Math.floor(fr)), u = fr - i;
    return i + 1 < D.length ? D[i] + (D[i + 1] - D[i]) * u : D[i];
  }

  function setSevered(e, on) {
    const g = debris.get(e.bid);
    const root = parts.get(e.pid);
    if (!root || !g) return;
    if (on) {
      const node = root.twin || root.rest;
      g.add(node);
      node.position.set(0, 0, 0); node.quaternion.identity();
      if (root.twin) HIDE[root.idx] = 1;
      root.frozen = true;
      for (const pid of e.parts || [e.pid]) {
        const r = parts.get(pid); if (!r) continue;
        r.severed = true;
        const a = e.angles?.[pid];
        if (a != null && r.jAxis && !r.isSpin) r.joint.quaternion.setFromAxisAngle(r.jAxis, a);
        if (r.out.blur) r.out.blur.visible = false;
      }
      if (root.jAxis && !root.isSpin) root.joint.quaternion.identity();   // debris pose bakes the joint
    } else if (root.twin) {
      root.twin.parent?.remove(root.twin); HIDE[root.idx] = 0;
      root.frozen = false;
      for (const pid of e.parts || [e.pid]) { const r = parts.get(pid); if (r) r.severed = false; }
    } else {
      const par = root.p.parent;
      (par == null ? (units.get(root.p.pid) || group) : parts.get(par).joint).add(root.rest);
      root.rest.position.fromArray(root.p.pos || [0, 0, 0]); root.rest.quaternion.fromArray(root.p.quat || [0, 0, 0, 1]);
      root.frozen = false;
      for (const pid of e.parts || [e.pid]) { const r = parts.get(pid); if (r) { r.severed = false; if (r.out.blur) r.out.blur.visible = true; } }
    }
    e.on = on;
  }

  const state = { hp: 1, burning: false };
  const DA = MR.u.uDmgA.value, HA = MR.u.uHeatA.value, HIDE = MR.u.uHideA.value;
  const grime = styleFor(robot, list.find(q => !q.parent)?.mesh).grime || 0;
  DA.fill(grime);
  /** pose everything at match time t */
  function update(rp, t, dt = 0) {
    for (const [upid, ug] of units) {
      const body = unitBody.get(upid);
      if (body && bodyPose(rp, body, t, _p, _q)) { ug.visible = true; ug.position.fromArray(_p); ug.quaternion.fromArray(_q); }
    }
    for (const e of severs) {
      const on = t >= e.t;
      if (on !== e.on) setSevered(e, on);
      const g = debris.get(e.bid), body = rp.byBid.get(e.bid);
      if (on && body && bodyPose(rp, body, t, _p, _q)) { g.visible = true; g.position.fromArray(_p); g.quaternion.fromArray(_q); }
      else g.visible = false;
    }
    const hp = hpAt(rp, robot.id, t); state.hp = hp;
    lampT += dt;
    for (const r of parts.values()) {
      // joints / spinners
      if (r.isSpin && r.out.spin) {
        const a = r.angleCh != null ? chanAt(rp, r.angleCh, t, 0) : 0;
        const ang = r.severed && r.frozenAng != null ? r.frozenAng : a;
        r.out.spin.quaternion.setFromAxisAngle(r.spinAxisB, ang);
        const rpm = r.rpmCh != null ? chanAt(rp, r.rpmCh, t, 0) : 0;
        if (r.out.blur) { const s = r.severed ? 0 : smooth(120, 900, Math.abs(rpm)); r.out.blur.material.uniforms.uSpeed.value = s; r.out.blur.material.uniforms.uTime.value = t; }
      } else if (r.jAxis && r.angleCh != null && !r.severed) {
        r.joint.quaternion.setFromAxisAngle(r.jAxis, chanAt(rp, r.angleCh, t, r.restAngle));
      }
      if (r.out.wheel && !r.severed) r.out.wheel.node.quaternion.setFromAxisAngle(_ax.set(0, 0, -1), distAt(r, rp, t) / Math.max(0.03, r.out.wheel.r));
      if (r.out.track && !r.severed) r.out.track.tex.offset.x = -distAt(r, rp, t) / r.out.track.len;
      // damage look
      const pd = partDamageAt(rp, robot.id, r.p.pid, t);
      DA[r.idx] = Math.min(0.92, Math.max(grime, pd * 1.2, (1 - hp) * (r.p.kind === 'chassis' ? 0.95 : 0.75)));
      const lh = lastPartHit(rp, robot.id, r.p.pid, t);
      HA[r.idx] = t >= lh ? Math.exp(-(t - lh) * 2.2) : 0;
      if (r.twin) { DA[r.twinIdx] = DA[r.idx]; HA[r.twinIdx] = HA[r.idx]; }
    }
    MR.lamp.emissiveIntensity = hp > 0.05 ? 3 + Math.sin(lampT * 9 + MR.u.uSeed.value) * 1.5 : 0.15;
  }
  /** gallery: no match, idle animation */
  function idle(time) {
    for (const r of parts.values()) {
      if (r.isSpin && r.out.spin) { r.out.spin.quaternion.setFromAxisAngle(r.spinAxisB, time * 5); if (r.out.blur) { r.out.blur.material.uniforms.uSpeed.value = 0.25; r.out.blur.material.uniforms.uTime.value = time; } }
      if (r.out.wheel) r.out.wheel.node.quaternion.setFromAxisAngle(_ax.set(0, 0, -1), time * 2);
      if (r.out.track) r.out.track.tex.offset.x = -time * 0.3;
    }
    MR.lamp.emissiveIntensity = 3 + Math.sin(time * 9) * 1.5;
  }
  /** world position of a part (smoke/fire anchors); falls back to the first unit */
  function anchor(pid, out = new THREE.Vector3()) {
    const r = pid != null ? parts.get(pid) : null;
    const o = r ? r.rest : units.values().next().value;
    o.updateWorldMatrix(true, false);
    return out.setFromMatrixPosition(o.matrixWorld);
  }
  function unitPositions() { return [...units.values()]; }
  function dispose() {
    group.traverse(o => { if (o.isMesh) { o.geometry.dispose(); if (o.userData.ownMat) o.material.dispose(); } });
    for (const k of Object.keys(MR)) if (MR[k]?.isMaterial) MR[k].dispose();
  }
  // bounding radius for camera framing
  const box = new THREE.Box3().setFromObject(group), bsize = box.getSize(new THREE.Vector3());
  const radius = Math.max(0.4, bsize.length() / 2);
  return { group, robot, units, parts, prepare, update, idle, anchor, unitPositions, dispose, state, radius, box };
}
/** collapse the vertices of hidden parts (severed pieces baked into a merged hull mesh) */
function hideMaterial(mat, u) {
  const prev = mat.onBeforeCompile;
  mat.userData.hide = true;
  mat.onBeforeCompile = (sh, r) => {
    if (prev && prev !== THREE.Material.prototype.onBeforeCompile) prev.call(mat, sh, r);
    sh.uniforms.uHideA = u.uHideA;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aPart;
uniform float uHideA[${MAX_PARTS}];`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
if (uHideA[int(aPart + 0.5)] > 0.5) transformed = vec3(0.0);`);
  };
  mat.customProgramCacheKey = () => 'robohide';
  return mat;
}
function tagPart(root, idx) {
  root.traverse(o => {
    if (!o.isMesh || !o.geometry?.attributes?.position) return;
    const n = o.geometry.attributes.position.count;
    o.geometry.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(n).fill(idx), 1));
  });
}
const _inv = new THREE.Matrix4(), _rel = new THREE.Matrix4();
/** merge every visible mesh into its nearest dynamic ancestor, one mesh per (material, shadow) */
function mergeStatic(group, dyn, keep = new Set()) {
  group.updateMatrixWorld(true);
  const buckets = new Map();
  const victims = [];
  group.traverse(o => {
    if (!o.isMesh || o.userData.noMerge) return;
    let n = o.parent, vis = o.visible;
    while (n && !dyn.has(n)) { if (!n.visible) vis = false; n = n.parent; }
    if (!n || !vis) return;
    const key = n.uuid + '|' + o.material.uuid + '|' + (o.castShadow ? 1 : 0) + '|' + o.renderOrder;
    let B = buckets.get(key);
    if (!B) { B = { node: n, mat: o.material, cast: o.castShadow, ro: o.renderOrder, geos: [] }; buckets.set(key, B); }
    _inv.copy(n.matrixWorld).invert(); _rel.multiplyMatrices(_inv, o.matrixWorld);
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'aPart'].includes(k)) g.deleteAttribute(k);
    const c = g.attributes.position.count;
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(c * 2), 2));
    if (!g.attributes.aPart) g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(c), 1));
    g.morphAttributes = {}; g.clearGroups();
    g.applyMatrix4(_rel);
    B.geos.push(g);
    victims.push(o);
  });
  for (const o of victims) { o.parent.remove(o); if (!keep.has(o.geometry)) o.geometry.dispose(); }
  for (const B of buckets.values()) {
    const merged = B.geos.length === 1 ? B.geos[0] : mergeGeometries(B.geos, false);
    if (!merged) continue;
    merged.computeBoundingSphere();
    const m = new THREE.Mesh(merged, B.mat);
    m.castShadow = B.cast; m.receiveShadow = true; m.renderOrder = B.ro;
    B.node.add(m);
  }
}
function smooth(a, b, x) { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); }
