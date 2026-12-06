// TENNIS-RENDER: stroke gallery (test/tennis.html?shots=1): every stroke on a robot athlete, looping or frozen at
// time u (relative to contact), with a ball marker on the measured racket-head contact point.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createAthlete } from './rig.js';
import { tennisPose, STROKES } from './strokes.js';

export function createStrokeGallery(container, o = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(1.5, devicePixelRatio || 1)); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  container.appendChild(renderer.domElement);
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x10151c);
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.6;
  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x303030, 1.0));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(4, 10, 8); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 8, bottom: -8 }); scene.add(sun);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 30), new THREE.MeshStandardMaterial({ color: 0x1e5a6e, roughness: 0.8 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  const strokes = o.only ? o.only : STROKES;
  const info = o.info || { id: 'g', colours: { primary: '#1d4fd0', secondary: '#e9edf2', accent: '#38f2ff' }, hand: o.lefty ? 'L' : 'R', backhand: o.bh1 ? 1 : 2 };
  const cols = Math.min(6, strokes.length), rows = Math.ceil(strokes.length / cols);
  const items = strokes.map((name, k) => {
    const a = createAthlete(info);
    const x = ((k % cols) - (cols - 1) / 2) * 2.3, z = (Math.floor(k / cols) - (rows - 1) / 2) * -3.0;
    a.group.position.set(x, 0, z); scene.add(a.group);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.033, 12, 8), new THREE.MeshBasicMaterial({ color: 0xd8ff3a })); scene.add(ball);
    // label
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 48; const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.font = 'bold 30px sans-serif'; g.textAlign = 'center'; g.fillText(name.toUpperCase(), 128, 34);
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.26), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true })); lab.position.set(x, 0.02, z + 0.9); lab.rotation.x = -Math.PI / 2; scene.add(lab);
    return { a, ball, name, x, z };
  });
  camera.position.set(o.view === 'side' ? 16 : o.view === 'back' ? 0 : 0, 4.8 + rows * 1.2, o.view === 'side' ? 0 : o.view === 'back' ? -(7.5 + rows * 2.8) : 7.5 + rows * 2.8); camera.lookAt(0, 0.9, 0);
  function resize() { const w = container.clientWidth, h = container.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  new ResizeObserver(resize).observe(container); resize();
  const t0 = performance.now();
  function frame() {
    requestAnimationFrame(frame);
    const T = (performance.now() - t0) / 1000;
    for (const it of items) {
      const u = o.u != null ? o.u : ((T * (o.rate || 0.5)) % 2.2) - 1.1;
      const pose = tennisPose({ t: T, act: 'rally', stroke: { name: it.name, u }, strokeW: 1, bh2: it.a.backhand2, lefty: it.a.lefty, S: it.a.S }, {});
      it.a.applyPose(pose);
      const c = tennisPose({ t: T, act: 'rally', stroke: { name: it.name, u: 0 }, strokeW: 1, bh2: it.a.backhand2, lefty: it.a.lefty, S: it.a.S }, {});
      if (o.u == null) { it.a.applyPose(c); it.a.racketHead(it.ball.position); it.a.applyPose(pose); }
      else it.a.racketHead(it.ball.position);
    }
    renderer.render(scene, camera);
  }
  frame();
  return { items, renderer, scene, camera };
}
