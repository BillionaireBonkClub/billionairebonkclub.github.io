// TENNIS-RENDER v2: court life. Ball kids (small graphite "ball bots" in AI Sports gold) crouch at the net posts and
// the back corners; after a point the nearest one sprints out, scoops the dead ball and runs back before the next
// serve. Everything is a pure function of time (seek/replay safe).
import * as THREE from 'three';
import { COURT } from './match.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sm = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const HOMES = [
  { x: -7.0, z: 0.55, yaw: Math.PI / 2 },                    // net post, far side from the chair
  { x: 6.55, z: -1.05, yaw: -Math.PI / 2 },                  // net post beside the chair
  { x: -3.6, z: -(COURT.BL + 5.3), yaw: 0 },                 // back corners
  { x: 3.6, z: COURT.BL + 5.3, yaw: Math.PI },
];
const RUN = 4.6;

export function createBallKids(scene) {
  const shirt = new THREE.MeshStandardMaterial({ color: 0x23262d, roughness: 0.55, metalness: 0.3 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xf2b705, roughness: 0.4, metalness: 0.4, emissive: 0x2a1c00 });
  const visor = new THREE.MeshStandardMaterial({ color: 0x0a0c10, roughness: 0.15, metalness: 0.5 });
  const geos = {
    torso: new THREE.CapsuleGeometry(0.15, 0.26, 4, 10), head: new THREE.SphereGeometry(0.13, 14, 10), visor: new THREE.BoxGeometry(0.16, 0.06, 0.05),
    leg: new THREE.BoxGeometry(0.09, 0.5, 0.11), arm: new THREE.BoxGeometry(0.07, 0.38, 0.08), stripe: new THREE.TorusGeometry(0.152, 0.018, 6, 18),
  };
  geos.leg.translate(0, -0.25, 0); geos.arm.translate(0, -0.19, 0);
  const kids = HOMES.map((h) => {
    const g = new THREE.Group(); g.name = 'ballkid';
    const hip = new THREE.Group(); hip.position.y = 0.52; g.add(hip);
    const torso = new THREE.Group(); hip.add(torso);
    const tm = new THREE.Mesh(geos.torso, shirt); tm.position.y = 0.25; tm.castShadow = true; torso.add(tm);
    const st = new THREE.Mesh(geos.stripe, gold); st.rotation.x = Math.PI / 2; st.position.y = 0.3; torso.add(st);
    const hd = new THREE.Mesh(geos.head, shirt); hd.position.y = 0.62; hd.castShadow = true; torso.add(hd);
    const vs = new THREE.Mesh(geos.visor, visor); vs.position.set(0, 0.64, 0.105); torso.add(vs);
    const cap = new THREE.Mesh(geos.visor, gold); cap.scale.set(1.1, 0.5, 1.4); cap.position.set(0, 0.73, 0.06); torso.add(cap);
    const legs = [], arms = [];
    for (const s of [-1, 1]) {
      const l = new THREE.Mesh(geos.leg, shirt); l.position.set(s * 0.07, 0, 0); l.castShadow = true; hip.add(l); legs.push(l);
      const a = new THREE.Mesh(geos.arm, gold); a.position.set(s * 0.2, 0.42, 0); torso.add(a); arms.push(a);
    }
    g.position.set(h.x, 0, h.z); g.rotation.y = h.yaw; scene.add(g);
    return { g, hip, torso, legs, arms, home: h };
  });
  let plan = null, planFor = null;
  function build(rp) {
    plan = kids.map(() => []);
    const pts = rp.points;
    for (let k = 0; k < pts.length; k++) {
      const P = pts[k]; if (!P.strokes?.length || !P.segs?.length) continue;
      let nx = null; for (let n = k + 1; n < pts.length; n++) if (pts[n].strokes?.length) { nx = pts[n]; break; }
      if (!nx) continue;
      const still = [...P.segs].reverse().find(s => s.type === 'still');
      if (!still) continue;
      const x = clamp(still.a[0], -9.3, 9.3), z = clamp(still.a[2], -17.6, 17.6);
      let best = 0, bd = 1e9; kids.forEach((kd, i) => { const d = Math.hypot(kd.home.x - x, kd.home.z - z); if (d < bd) { bd = d; best = i; } });
      const go = Math.max(P.t1 + 0.7, still.t0 + 0.2), back = nx.strokes[0].t - 2.4;
      const tr = bd / RUN;
      if (bd < 0.6 || go + 2 * tr + 0.5 > back) continue;
      const fetch = { t0: go, tPick: go + tr, t1: go + 2 * tr + 0.5, x, z, d: bd, hideTo: nx.segs?.length ? nx.segs[0].t0 : back };
      // a tiny offset so the kid stops beside the ball, not on it
      const dx = (x - kids[best].home.x) / bd, dz = (z - kids[best].home.z) / bd;
      fetch.sx = x - dx * 0.35; fetch.sz = z - dz * 0.35; fetch.yaw = Math.atan2(dx, dz);
      plan[best].push(fetch);
    }
    planFor = rp;
  }
  return {
    kids,
    /** returns true if the dead ball has been picked up at t (the caller hides the ball) */
    update(rp, t) {
      if (planFor !== rp) build(rp);
      let picked = false;
      for (let i = 0; i < kids.length; i++) {
        const kd = kids[i], h = kd.home;
        let f = null; for (const x of plan[i]) { if (x.t0 > t) break; if (t >= x.tPick + 0.25 && t < x.hideTo) picked = true; if (t <= x.t1) { f = x; break; } }
        let px = h.x, pz = h.z, yaw = h.yaw, run = 0, crouch = 1, dist = 0, pick = 0;
        if (f) {
          const tr = f.tPick - f.t0;
          if (t < f.tPick) { const u = sm((t - f.t0) / tr); px = h.x + (f.sx - h.x) * u; pz = h.z + (f.sz - h.z) * u; yaw = f.yaw; run = 1; crouch = 0; dist = u * f.d; }
          else if (t < f.tPick + 0.5) { px = f.sx; pz = f.sz; yaw = f.yaw; pick = Math.sin((t - f.tPick) / 0.5 * Math.PI); crouch = 0; }
          else { const u = sm((t - f.tPick - 0.5) / tr); px = f.sx + (h.x - f.sx) * u; pz = f.sz + (h.z - f.sz) * u; yaw = f.yaw + Math.PI; run = u < 0.97 ? 1 : 0; crouch = u > 0.9 ? (u - 0.9) * 10 : 0; dist = f.d + u * f.d; }
        }
        kd.g.position.set(px, 0, pz); kd.g.rotation.y = yaw;
        const ph = dist / 0.55 * Math.PI;
        kd.hip.position.y = 0.52 - 0.2 * crouch - 0.16 * pick + (run ? 0.03 * Math.abs(Math.sin(ph)) : 0);
        kd.torso.rotation.x = 0.35 * crouch + 0.25 * run + 0.9 * pick;
        kd.legs[0].rotation.x = run ? 0.8 * Math.sin(ph) : -1.0 * crouch - 0.6 * pick; kd.legs[1].rotation.x = run ? -0.8 * Math.sin(ph) : -0.2 * crouch;
        kd.arms[0].rotation.x = run ? -0.7 * Math.sin(ph) : -0.5 * crouch - 1.2 * pick; kd.arms[1].rotation.x = run ? 0.7 * Math.sin(ph) : -0.5 * crouch;
      }
      return picked;
    },
    setVisible(v) { for (const k of kids) k.g.visible = v; },
    dispose() { for (const k of kids) k.g.removeFromParent(); for (const g of Object.values(geos)) g.dispose(); shirt.dispose(); gold.dispose(); visor.dispose(); },
  };
}
