// ROBO ARENA render: roster gallery. All robots on lit plinths, one renderer, a scissored viewport each
// (4x3 for 12), slow turntable + idle spinners, with DOM name plates.
import * as THREE from 'three';
import { createMaterialKit } from './mats.js';
import { createRoboModel } from './robot.js';
import { createRenderer, detectTier } from './viewer.js';

const SHOW_POSE = { hammer_arm: 0.12 };   // joint angle (rad) for the gallery only; matches still follow the sim channels

/** robots: [{ id, name, nickname, archetype, colours, decals, units, parts }] (parts per robo-api v1; restAngle honoured) */
export function createRoboGallery(container, robots, opts = {}) {
  const tier = opts.quality || detectTier();
  const Q = { tier, pr: Math.min(window.devicePixelRatio || 1, tier === 'low' ? 1 : 1.5), exposure: 1.1 };
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
  const renderer = createRenderer(container, Q);
  renderer.setScissorTest(true);
  const kit = createMaterialKit(tier);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07080a);
  // env for the metals
  const pm = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene(); envScene.background = new THREE.Color(0x0b0c0f);
  const lampM = new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 7, 6.5) });
  for (let i = 0; i < 6; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), lampM); m.position.set((i % 3 - 1) * 4, 8, (i < 3 ? -1 : 1) * 3); m.rotation.x = Math.PI / 2; envScene.add(m); }
  const warm = new THREE.Mesh(new THREE.PlaneGeometry(20, 1.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.5, 0.5) })); warm.position.set(0, 3, -10); envScene.add(warm);
  scene.environment = pm.fromScene(envScene, 0.02).texture; scene.environmentIntensity = 0.7; pm.dispose();

  const plinthMat = new THREE.MeshStandardMaterial({ color: 0x2a2c30, map: kit.G.map, roughnessMap: kit.G.orm, normalMap: kit.G.normalMap, metalness: 0.85, roughness: 0.9 });
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x0d0e10, roughness: 0.9, metalness: 0.2 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), floorMat); floor.rotation.x = -Math.PI / 2; floor.position.y = -0.12; floor.receiveShadow = true; scene.add(floor);
  scene.fog = new THREE.Fog(0x07080a, 6, 13);
  const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.6, 0.2) });
  const hemi = new THREE.HemisphereLight(0x9aa6b8, 0x18140f, 0.5); scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffffff, 2.6); key.position.set(4, 12, 6); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  const SP = 5, cols = opts.cols || 4;
  const rows = Math.ceil(robots.length / cols);
  Object.assign(key.shadow.camera, { left: -SP * cols, right: SP * cols, top: SP * rows, bottom: -SP * rows, near: 1, far: 40 });
  key.shadow.bias = -0.0005; key.shadow.normalBias = 0.02;
  scene.add(key, key.target);

  const cells = [];
  robots.forEach((r, i) => {
    const cx = (i % cols - (cols - 1) / 2) * SP, cz = (Math.floor(i / cols) - (rows - 1) / 2) * SP;
    const stage = new THREE.Group(); stage.position.set(cx, 0, cz); scene.add(stage);
    const pl = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.35, 0.12, 48), plinthMat); pl.position.y = -0.06; pl.receiveShadow = true; stage.add(pl);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.012, 6, 64), ringMat); ring.rotation.x = Math.PI / 2; ring.position.y = 0.002; stage.add(ring);
    const rim = new THREE.SpotLight(new THREE.Color(r.colours?.primary || '#ffffff').lerp(new THREE.Color(1, 1, 1), 0.5), 22, 8, 0.6, 0.8, 1.5);
    rim.position.set(cx - 2.2, 2.2, cz - 2.4); rim.target.position.set(cx, 0.2, cz); scene.add(rim, rim.target);
    const m = createRoboModel({ ...r, idx: i }, kit, { shadow: true });
    // showroom pose: an overhead hammer rests forward with the head down instead of standing straight up like a pole
    for (const pr of m.parts.values()) if (pr.jAxis && SHOW_POSE[pr.p.mesh] != null) pr.joint.quaternion.setFromAxisAngle(pr.jAxis, SHOW_POSE[pr.p.mesh]);
    // multibots: spread the units out on the plinth
    const us = [...m.units.values()];
    if (us.length > 1) us.forEach((u, k) => { const a = k / us.length * Math.PI * 2; u.position.set(Math.cos(a) * 0.55, 0, Math.sin(a) * 0.55); u.rotation.y = -a + Math.PI / 2; });
    // sit the robot on the plinth: chassis restY from the build when known
    const turn = new THREE.Group(); stage.add(turn); turn.add(m.group);
    const box = new THREE.Box3().setFromObject(m.group);
    m.group.position.y = -box.min.y + 0.002;
    const size = box.getSize(new THREE.Vector3());
    const cam = new THREE.PerspectiveCamera(32, 1, 0.05, 60);
    const dist = Math.max(1.5, Math.max(size.x, size.z) * 1.25 + size.y * 0.8);
    cells.push({ r, m, turn, cam, dist, h: size.y, cx, cz, ph: i * 0.7 });
  });

  // DOM labels
  const lab = document.createElement('div');
  Object.assign(lab.style, { position: 'absolute', inset: '0', pointerEvents: 'none', display: 'grid', gridTemplateColumns: `repeat(${cols},1fr)`, gridTemplateRows: `repeat(${rows},1fr)`, fontFamily: '"Bahnschrift SemiBold Condensed","Bahnschrift","Arial Narrow",Impact,sans-serif', color: '#eef0f2', textTransform: 'uppercase' });
  for (const c of cells) {
    const d = document.createElement('div');
    d.style.cssText = 'position:relative;border:1px solid rgba(255,255,255,.06)';
    d.innerHTML = `<div style="position:absolute;left:10px;bottom:10px;right:10px;display:flex;align-items:flex-end;justify-content:space-between;gap:8px">
      <div style="border-left:5px solid ${c.r.colours?.primary || '#f2b705'};padding:2px 8px;background:rgba(0,0,0,.6)">
        <div style="font-size:20px;letter-spacing:.05em;line-height:1">${c.r.name}</div>
        <div style="font-size:11px;letter-spacing:.18em;color:#9aa1aa;margin-top:2px">${c.r.nickname || ''}</div></div>
      <div style="font-size:11px;letter-spacing:.2em;background:#f2b705;color:#111;padding:2px 6px">${(c.r.archetype || '').toUpperCase()}</div></div>`;
    lab.appendChild(d);
  }
  container.appendChild(lab);

  let raf = 0, t0 = performance.now();
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const t = opts.time != null ? opts.time : (now - t0) / 1000;
    const W = container.clientWidth, H = container.clientHeight;
    const cw = W / cols, ch = H / rows;
    renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true;
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      c.turn.rotation.y = opts.angle != null ? opts.angle : t * 0.35 + c.ph;
      c.m.idle(t);
      const x = (i % cols) * cw, y = H - (Math.floor(i / cols) + 1) * ch;
      renderer.setViewport(x, y, cw, ch); renderer.setScissor(x, y, cw, ch);
      c.cam.aspect = cw / ch; c.cam.updateProjectionMatrix();
      c.cam.position.set(c.cx + c.dist * 0.8, c.h * 0.5 + c.dist * 0.3, c.cz + c.dist * 0.8);
      c.cam.lookAt(c.cx, c.h * 0.4, c.cz);
      renderer.render(scene, c.cam);
    }
  }
  function resize() { renderer.setSize(container.clientWidth, container.clientHeight, false); }
  const ro = new ResizeObserver(resize); ro.observe(container); resize();
  raf = requestAnimationFrame(frame);
  return { dispose() { cancelAnimationFrame(raf); ro.disconnect(); renderer.dispose(); lab.remove(); renderer.domElement.remove(); }, renderer, scene };
}
