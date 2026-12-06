// Stand-in capsule robot with the contract §8 createRobot API (used only if js/render/robot.js is missing).
import * as THREE from 'three';
import { ACTIONS } from '../js/sim/actions.js';

export function createRobot(look = {}, opts = {}) {
  const scale = { light: 0.95, medium: 1.0, heavy: 1.06 }[look.build] || 1;
  const prim = new THREE.MeshStandardMaterial({ color: look.primary || '#888', metalness: look.finish === 'chrome' ? 0.9 : 0.4, roughness: look.finish === 'matte' ? 0.7 : 0.3 });
  const sec = new THREE.MeshStandardMaterial({ color: look.secondary || '#222', metalness: 0.5, roughness: 0.45 });
  const acc = new THREE.MeshStandardMaterial({ color: '#000', emissive: look.accent || '#0ff', emissiveIntensity: 3 });
  const glove = new THREE.MeshStandardMaterial({ color: look.secondary || '#111', roughness: 0.6 });
  const group = new THREE.Group();
  const body = new THREE.Group(); group.add(body);       // pelvis pivot
  body.position.y = 0.98;
  const cap = (r, l, m) => new THREE.Mesh(new THREE.CapsuleGeometry(r, l, 4, 10), m);
  const pelvis = cap(0.15, 0.12, sec); pelvis.rotation.z = Math.PI / 2; body.add(pelvis);
  const torso = new THREE.Group(); body.add(torso); torso.position.y = 0.08;
  const chest = cap(0.2, 0.34, prim); chest.position.y = 0.32; torso.add(chest);
  const neck = new THREE.Group(); neck.position.y = 0.66; torso.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), prim); head.position.y = 0.1; neck.add(head);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.06), acc); visor.position.set(0, 0.12, 0.11); neck.add(visor);
  const limbs = {};
  function arm(side) {
    const sh = new THREE.Group(); sh.position.set(side * 0.27, 0.55, 0); torso.add(sh);
    const up = cap(0.065, 0.22, prim); up.position.y = -0.15; sh.add(up);
    const el = new THREE.Group(); el.position.y = -0.3; sh.add(el);
    const lo = cap(0.055, 0.2, sec); lo.position.y = -0.13; el.add(lo);
    const fist = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), glove); fist.position.y = -0.3; el.add(fist);
    return { sh, el, fist };
  }
  function leg(side) {
    const hip = new THREE.Group(); hip.position.set(side * 0.12, -0.05, 0); body.add(hip);
    const th = cap(0.09, 0.3, sec); th.position.y = -0.22; hip.add(th);
    const kn = new THREE.Group(); kn.position.y = -0.45; hip.add(kn);
    const sh = cap(0.075, 0.3, prim); sh.position.y = -0.22; kn.add(sh);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.07, 0.24), sec); foot.position.set(0, -0.46, 0.05); kn.add(foot);
    return { hip, kn, foot };
  }
  limbs.L = arm(1); limbs.R = arm(-1);   // +X is the robot's left when it faces +Z
  limbs.LL = leg(1); limbs.RL = leg(-1);
  group.scale.setScalar(scale);
  group.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

  function guardArm(a, up) { a.sh.rotation.set(-0.9 - up * 0.5, 0, 0); a.el.rotation.set(-1.7 * up - 0.3, 0, 0); }
  function pose(s) {
    const t = s.time || 0;
    body.rotation.set(0, 0, 0); body.position.set(0, 0.98, 0); torso.rotation.set(0, 0, 0); neck.rotation.set(0, 0, 0);
    for (const k of ['LL', 'RL']) { limbs[k].hip.rotation.set(0, 0, 0); limbs[k].kn.rotation.set(0, 0, 0); }
    const g = s.guard ?? 0.8;
    guardArm(limbs.L, g); guardArm(limbs.R, g);
    const lead = s.stance === 'southpaw' ? 'R' : 'L', rear = lead === 'L' ? 'R' : 'L';
    switch (s.pos) {
      case 'ground_bottom': case 'ground_back': case 'ko':
        body.position.y = 0.15; body.rotation.x = s.pos === 'ground_back' ? Math.PI / 2 : -Math.PI / 2; break;
      case 'ground_top':
        body.position.y = 0.55; body.rotation.x = 0.7; limbs.LL.hip.rotation.x = -1.4; limbs.RL.hip.rotation.x = -1.4; limbs.LL.kn.rotation.x = 1.6; limbs.RL.kn.rotation.x = 1.6; break;
      case 'down': body.position.y = 0.35; body.rotation.x = -0.5; limbs.LL.hip.rotation.x = -1.3; limbs.RL.hip.rotation.x = -1.3; break;
      case 'corner': body.position.y = 0.6; limbs.LL.hip.rotation.x = -1.5; limbs.RL.hip.rotation.x = -1.5; limbs.LL.kn.rotation.x = 1.5; limbs.RL.kn.rotation.x = 1.5; guardArm(limbs.L, 0); guardArm(limbs.R, 0); break;
      case 'celebrate': limbs.L.sh.rotation.set(-3.0, 0, 0.3); limbs.R.sh.rotation.set(-3.0, 0, -0.3); limbs.L.el.rotation.x = 0; limbs.R.el.rotation.x = 0; body.position.y = 0.98 + Math.abs(Math.sin(t * 5)) * 0.08; break;
      case 'walkout': guardArm(limbs.L, 0.1); guardArm(limbs.R, 0.1); body.position.y = 0.98 + Math.abs(Math.sin(t * 4)) * 0.03; torso.rotation.y = Math.sin(t * 2) * 0.15; break;
      case 'clinch': limbs.L.sh.rotation.set(-1.7, 0, 0); limbs.R.sh.rotation.set(-1.7, 0, 0); body.rotation.x = 0.35; break;
      default: {
        body.position.y = 0.94 + Math.sin(t * 6.5) * 0.02 - (s.pos === 'stunned' ? Math.abs(Math.sin(t * 3)) * 0.08 : 0);
        torso.rotation.y = lead === 'L' ? 0.35 : -0.35;
        if (s.pos === 'stunned') body.rotation.z = Math.sin(t * 2.3) * 0.15;
      }
    }
    if (s.action && ACTIONS[s.action.tech]) {
      const A = ACTIONS[s.action.tech], u = s.action.u;
      const e = Math.max(0, 1 - Math.abs(u - (A.impact ?? 0.5)) / 0.45);
      const limb = A.limb || '';
      if (limb.endsWith('hand')) {
        const a = limbs[limb.startsWith('lead') ? lead : rear];
        a.sh.rotation.x = -0.9 - 0.7 * e; a.el.rotation.x = -2.0 * (1 - e); torso.rotation.y += (limb.startsWith('lead') ? 0.2 : -0.5) * e * (lead === 'L' ? 1 : -1);
      } else if (limb.endsWith('leg')) {
        const l = limbs[(limb.startsWith('lead') ? lead : rear) + 'L'];
        l.hip.rotation.x = -1.4 * e; l.hip.rotation.z = (A.target?.includes('head') ? 0.9 : 0.4) * e * (l === limbs.LL ? 1 : -1); body.rotation.z = -0.3 * e;
      } else if (A.kind === 'grapple') { body.rotation.x = 0.6 * Math.sin(u * Math.PI); }
    }
    if (s.react) {
      const k = s.react.kind, e = Math.sin(Math.min(1, s.react.u) * Math.PI) * (s.react.strength ?? 1);
      if (k === 'head_left') neck.rotation.y = 0.6 * e; else if (k === 'head_right') neck.rotation.y = -0.6 * e;
      else if (k === 'head_back' || k === 'head_up') neck.rotation.x = -0.5 * e;
      else if (k === 'body') torso.rotation.x = 0.4 * e;
      else if (k === 'knockdown' || k === 'ko_fall') { const u = s.react.u; body.position.y = 0.98 - 0.8 * u; body.rotation.x = -1.4 * u; }
      else if (k === 'slip') body.rotation.z = 0.3 * e; else if (k === 'roll') torso.rotation.x = 0.5 * e;
    }
  }
  const tmp = new THREE.Vector3();
  function getJointWorld(name, out = new THREE.Vector3()) {
    const o = { head, chest, lfist: limbs.L.fist, rfist: limbs.R.fist, lfoot: limbs.LL.foot, rfoot: limbs.RL.foot, pelvis }[name] || chest;
    group.updateMatrixWorld(true);
    return o.getWorldPosition(out);
  }
  return {
    group, pose, getJointWorld,
    setDamage(d) { acc.emissiveIntensity = 3 * (1 - 0.6 * d * (Math.random() < 0.1 ? 1 : 0)); },
    dispose() { group.traverse(o => { if (o.isMesh) o.geometry.dispose(); }); [prim, sec, acc, glove].forEach(m => m.dispose()); },
    isMock: true,
  };
}
