// ROBO ARENA render: geometry helpers + a per-node "bag" that merges static meshes by material
// (one draw call per material per moving node).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3();

export function mat4(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  _q.setFromEuler(_e.set(rx, ry, rz, 'XYZ'));
  return new THREE.Matrix4().compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
}

/** box with UVs scaled to metres (so tiling textures keep their density) */
export function boxGeo(w, h, d, k = 1.6) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
    const i = f * 4 + v; uv.setXY(i, uv.getX(i) * dims[f][0] * k, uv.getY(i) * dims[f][1] * k);
  }
  return g;
}
export function cylGeo(rt, rb, h, seg = 16, open = false, k = 1.6) {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
  const uv = g.attributes.uv, c = Math.PI * (rt + rb);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * c * k, uv.getY(i) * h * k);
  return g;
}
/** extrude a 2D profile (x,y) along z, centred, with a small bevel */
export function extrudeProfile(pts, depth, bevel = 0.01, curveSeg = 1) {
  const sh = new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1])));
  const g = new THREE.ExtrudeGeometry(sh, { depth: Math.max(0.001, depth - bevel * 2), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: curveSeg, curveSegments: 6 });
  g.translate(0, 0, -(depth - bevel * 2) / 2);
  scaleUV(g, 1.6);
  return g;
}
export function extrudeShape(shape, depth, bevel = 0, seg = 12) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: seg });
  g.translate(0, 0, -depth / 2);
  scaleUV(g, 1.6);
  return g;
}
export function scaleUV(g, k) { const uv = g.attributes.uv; if (uv) for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * k, uv.getY(i) * k); return g; }

/** inset a convex-ish polygon toward its centroid (cheap, fine for armour outlines) */
export function insetPoly(pts, d) {
  const n = pts.length, out = [];
  for (let i = 0; i < n; i++) {
    const a = pts[(i + n - 1) % n], b = pts[i], c = pts[(i + 1) % n];
    const e1 = norm2(b[0] - a[0], b[1] - a[1]), e2 = norm2(c[0] - b[0], c[1] - b[1]);
    const n1 = [-e1[1], e1[0]], n2 = [-e2[1], e2[0]];
    const bis = norm2(n1[0] + n2[0], n1[1] + n2[1]);
    const cosH = Math.max(0.3, bis[0] * n1[0] + bis[1] * n1[1]);
    const sgn = polyArea(pts) > 0 ? 1 : -1;
    out.push([b[0] + bis[0] * d / cosH * sgn, b[1] + bis[1] * d / cosH * sgn]);
  }
  return out;
}
function norm2(x, y) { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; }
export function polyArea(p) { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return a / 2; }

const unitGeo = new Map();
function cachedGeo(key, make) { if (!unitGeo.has(key)) unitGeo.set(key, make()); return unitGeo.get(key); }

/** accumulates geometry per material slot; build() returns a Group with one mesh per slot */
export class Bag {
  constructor(mats) { this.mats = mats; this.parts = new Map(); }
  add(slot, geo, m) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (m) g.applyMatrix4(m);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.clearGroups();
    if (!this.parts.has(slot)) this.parts.set(slot, []);
    this.parts.get(slot).push(g);
    return this;
  }
  box(slot, w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { return this.add(slot, boxGeo(w, h, d), mat4(x, y, z, rx, ry, rz)); }
  cyl(slot, rt, rb, h, seg, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { return this.add(slot, cylGeo(rt, rb, h, seg), mat4(x, y, z, rx, ry, rz)); }
  sphere(slot, r, x, y, z, seg = 10) { return this.add(slot, cachedGeo('sph' + seg, () => new THREE.SphereGeometry(1, seg, Math.max(4, seg >> 1))), mat4(x, y, z, 0, 0, 0, r, r, r)); }
  /** hex bolt / rivet head; normal = 'x'|'y'|'z' with sign */
  bolt(slot, x, y, z, r = 0.012, axis = 'y', sign = 1, hex = true) {
    const g = cachedGeo('bolt' + hex, () => hex ? new THREE.CylinderGeometry(1, 1, 1, 6) : new THREE.SphereGeometry(1, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2));
    const h = hex ? r * 0.7 : r;
    const rot = axis === 'y' ? [sign > 0 ? 0 : Math.PI, 0, 0] : axis === 'x' ? [0, 0, -Math.PI / 2 * sign] : [Math.PI / 2 * sign, 0, 0];
    const off = hex ? h / 2 : 0;
    const ox = axis === 'x' ? off * sign : 0, oy = axis === 'y' ? off * sign : 0, oz = axis === 'z' ? off * sign : 0;
    return this.add(slot, g, mat4(x + ox, y + oy, z + oz, rot[0], rot[1], rot[2], r, hex ? h : r, r));
  }
  /** row of bolts from a to b */
  boltRow(slot, a, b, n, r, axis, sign, hex = true) {
    for (let i = 0; i < n; i++) { const f = n === 1 ? 0.5 : i / (n - 1); this.bolt(slot, a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, r, axis, sign, hex); }
    return this;
  }
  /** tube along points (wires, hoses) */
  tube(slot, pts, r = 0.01, seg = 20) {
    const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)));
    return this.add(slot, new THREE.TubeGeometry(c, seg, r, 5, false));
  }
  /** chain of n interlocking oval links from a to b (alternating link planes); r = link half-width */
  chain(slot, a, b, n, r = 0.016) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), dir = B.clone().sub(A); dir.normalize();
    const g = cachedGeo('link', () => new THREE.TorusGeometry(1, 0.3, 4, 10));
    const q0 = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir), q90 = new THREE.Quaternion().setFromAxisAngle(dir, Math.PI / 2);
    for (let i = 0; i < n; i++) {
      const f = n === 1 ? 0.5 : i / (n - 1), q = i & 1 ? q90.clone().multiply(q0) : q0;
      this.add(slot, g, new THREE.Matrix4().compose(A.clone().lerp(B, f), q, new THREE.Vector3(r * 1.6, r, r)));
    }
    return this;
  }
  /** hydraulic / pneumatic ram between two points: body + chrome rod + clevis ends */
  ram(from, to, r = 0.03, ext = 0.5, slotBody = 'dark', slotRod = 'chrome') {
    const A = new THREE.Vector3(...from), B = new THREE.Vector3(...to), dir = B.clone().sub(A), L = dir.length(); dir.normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    const put = (geo, along, slot) => { const m = new THREE.Matrix4().compose(A.clone().addScaledVector(dir, along), q, new THREE.Vector3(1, 1, 1)); this.add(slot, geo, m); };
    const bodyL = L * (1 - ext * 0.5);
    put(cylGeo(r, r, bodyL, 12), bodyL / 2, slotBody);
    put(cylGeo(r * 1.15, r * 1.15, r * 0.6, 12), r * 0.3, slotBody);
    put(cylGeo(r * 1.15, r * 1.15, r * 0.5, 12), bodyL - r * 0.25, slotBody);
    put(cylGeo(r * 0.45, r * 0.45, L - bodyL + r, 10), bodyL + (L - bodyL) / 2 - r * 0.5, slotRod);
    put(cylGeo(r * 0.12, r * 0.12, r * 1.6, 6).rotateZ(Math.PI / 2), r * 0.6, 'hose');
    return this;
  }
  build(castShadow = true) {
    const grp = new THREE.Group();
    for (const [slot, geos] of this.parts) {
      const mat = this.mats[slot] || this.mats.steel;
      const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = castShadow; mesh.receiveShadow = true;
      mesh.userData.slot = slot;
      grp.add(mesh);
    }
    this.parts.clear();
    return grp;
  }
}

/**
 * Loft a hull through cross-sections along x. sections: [{ x, pts:[[z,y],...] }] (same point count, CCW seen from +x),
 * capped at both ends. Flat-shaded, UVs projected per face onto its dominant plane (metre-scaled).
 */
export function loftGeo(sections, k = 1.6) {
  const pos = [];
  const tri = (a, b, c) => { pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); };
  const P = sections.map(s => s.pts.map(p => [s.x, p[1], p[0]]));
  const n = P[0].length;
  for (let i = 0; i + 1 < P.length; i++) {
    const A = P[i], B = P[i + 1];
    for (let j = 0; j < n; j++) {
      const j1 = (j + 1) % n;
      tri(A[j], A[j1], B[j1]); tri(A[j], B[j1], B[j]);
    }
  }
  // caps (fan, convex sections)
  const c0 = P[0], c1 = P[P.length - 1];
  for (let j = 1; j + 1 < n; j++) { tri(c0[0], c0[j + 1], c0[j]); tri(c1[0], c1[j], c1[j + 1]); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  // fix winding-independent normals: make every face point away from the section centroid line
  const pa = g.attributes.position, na = g.attributes.normal, uv = new Float32Array(pa.count * 2);
  const cy = sections.reduce((m, s) => m + s.pts.reduce((a, p) => a + p[1], 0) / n, 0) / sections.length;
  for (let f = 0; f < pa.count; f += 3) {
    let mx = 0, my = 0, mz = 0;
    for (let v = 0; v < 3; v++) { mx += pa.getX(f + v); my += pa.getY(f + v); mz += pa.getZ(f + v); }
    mx /= 3; my /= 3; mz /= 3;
    const nx = na.getX(f), ny = na.getY(f), nz = na.getZ(f);
    const xs = sections.map(s => s.x), xmin = Math.min(...xs), xmax = Math.max(...xs);
    const outward = (mx - (xmin + xmax) / 2) * nx + (my - cy) * ny + mz * nz;
    if (outward < 0) {
      // flip the triangle
      for (let c = 0; c < 3; c++) { const t = pa.getComponent(f + 1, c); pa.setComponent(f + 1, c, pa.getComponent(f + 2, c)); pa.setComponent(f + 2, c, t); }
    }
  }
  g.computeVertexNormals();
  for (let i = 0; i < pa.count; i++) {
    const ax = Math.abs(na.getX(i)), ay = Math.abs(na.getY(i)), az = Math.abs(na.getZ(i));
    let u, v;
    if (ay >= ax && ay >= az) { u = pa.getX(i); v = pa.getZ(i); } else if (ax >= az) { u = pa.getZ(i); v = pa.getY(i); } else { u = pa.getX(i); v = pa.getY(i); }
    uv[i * 2] = u * k; uv[i * 2 + 1] = v * k;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** octagonal-ish hull cross-section: half-width hw, bottom yb, top yt, chamfers cb/ct, top width factor tk */
export function hullSection(hw, yb, yt, { cb = 0.03, ct = 0.04, tk = 0.82, bk = 1 } = {}) {
  const h = yt - yb, cbx = Math.min(cb, h * 0.3, hw * 0.4), ctx = Math.min(ct, h * 0.45, hw * 0.5);
  const hb = hw * bk, ht = hw * tk;
  return [[-hb + cbx, yb], [hb - cbx, yb], [hw, yb + cbx], [hw, yt - ctx * 0.8 - (hw - ht) * 0.4], [ht, yt], [-ht, yt], [-hw, yt - ctx * 0.8 - (hw - ht) * 0.4], [-hw, yb + cbx]]
    .map(([z, y]) => [z, Math.min(yt, Math.max(yb, y))]);
}
