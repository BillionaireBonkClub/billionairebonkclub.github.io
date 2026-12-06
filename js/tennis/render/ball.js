// TENNIS-RENDER: the ball (slightly oversized for broadcast readability), its motion trail (sampled from the pure
// ball path, so it is exact after seeks and in replays), fading bounce marks, and a racket-contact flash.
import * as THREE from 'three';
import { ballAt } from './match.js';

const TRAIL = 14;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export function createBallFX(scene, Q) {
  const ballMat = new THREE.MeshStandardMaterial({ color: 0xd9f23a, emissive: 0x4a5a00, emissiveIntensity: 0.9, roughness: 0.55 });
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.033, 16, 10), ballMat);
  ball.castShadow = true; ball.scale.setScalar(1.5); scene.add(ball);
  // ribbon trail
  const tg = new THREE.BufferGeometry();
  const raw = new Float32Array(TRAIL * 3), tpos = new Float32Array(TRAIL * 2 * 3), talpha = new Float32Array(TRAIL * 2);
  tg.setAttribute('position', new THREE.BufferAttribute(tpos, 3)); tg.setAttribute('aA', new THREE.BufferAttribute(talpha, 1));
  const idx = []; for (let i = 0; i < TRAIL - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } tg.setIndex(idx);
  const tm = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `attribute float aA; varying float vA; void main(){ vA = aA; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    uniforms: { uHeat: { value: 0 } },
    fragmentShader: `uniform float uHeat; varying float vA; void main(){ vec3 c = mix(vec3(0.85,1.0,0.35), vec3(1.25,1.2,0.95), uHeat * vA); gl_FragColor = vec4(c * vA, vA); }`,
  });
  const trail = new THREE.Mesh(tg, tm); trail.frustumCulled = false; trail.renderOrder = 3; scene.add(trail);
  // bounce marks (pool)
  const markTex = (() => { const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d'); const gr = g.createRadialGradient(32, 32, 2, 32, 32, 30); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.ellipse(32, 32, 30, 18, 0, 0, 7); g.fill(); const t = new THREE.CanvasTexture(cv); return t; })();
  const marks = [];
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), new THREE.MeshBasicMaterial({ map: markTex, transparent: true, depthWrite: false, color: 0xcfe6ee, polygonOffset: true, polygonOffsetFactor: -4 }));
    m.rotation.x = -Math.PI / 2; m.visible = false; m.renderOrder = 2; scene.add(m); marks.push(m);
  }
  // contact flash (a quick additive sprite at the racket)
  const flashTex = (() => { const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,230,1)'); gr.addColorStop(0.3, 'rgba(230,255,150,0.5)'); gr.addColorStop(1, 'rgba(200,255,100,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(cv); })();
  const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  flash.scale.setScalar(0.5); flash.visible = false; scene.add(flash);
  const _c = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
  return {
    ball,
    /** place the ball at time t; handPos(q) -> Vector3 of player q's ball hand (for held balls) */
    update(rp, t, camera, handPos, replay = false) {
      const b = ballAt(rp, t);
      if (b.pos) { ball.visible = true; ball.position.set(b.pos[0], b.pos[1], b.pos[2]); }
      else if (b.hand != null) { ball.visible = true; handPos(b.hand, ball.position); }
      else ball.visible = false;
      // trail: the last ~0.17 s of flight (only while the ball is in play and moving fast)
      let n = 0;
      // pace: the speed off the racket of the shot in flight (serves / smashes / big drives streak, lobs barely)
      const st = b.seg && b.seg.j != null ? rp.points[b.k]?.strokes?.[b.seg.j] : null;
      const pk = st ? clamp01((st.shot.speed - 16) / 32) : 0.3;
      const dtS = 0.009 + 0.007 * pk;
      tm.uniforms.uHeat.value = pk * pk;
      if (st && b.pos && (b.seg.type === 'fly' || b.seg.type === 'quad')) {
        camera.getWorldPosition(_c);
        for (let i = 0; i < TRAIL; i++) {
          const ti = t - i * dtS;
          const q = ballAt(rp, ti); if (!q.pos) break;
          raw[i * 3] = q.pos[0]; raw[i * 3 + 1] = q.pos[1]; raw[i * 3 + 2] = q.pos[2];
          n++;
        }
      }
      if (n >= 3) {
        for (let i = 0; i < n; i++) {
          const j = Math.min(n - 1, i + 1), h = Math.max(0, i - 1);
          _p.set(raw[i * 3], raw[i * 3 + 1], raw[i * 3 + 2]);
          _d.set(raw[h * 3] - raw[j * 3], raw[h * 3 + 1] - raw[j * 3 + 1], raw[h * 3 + 2] - raw[j * 3 + 2]);
          _s.subVectors(_c, _p).cross(_d).normalize().multiplyScalar((0.022 + 0.016 * pk) * (1 - i / n) * (replay ? 1.4 : 1));
          const x = _p.x, y = _p.y, z = _p.z;
          tpos[i * 6] = x + _s.x; tpos[i * 6 + 1] = y + _s.y; tpos[i * 6 + 2] = z + _s.z;
          tpos[i * 6 + 3] = x - _s.x; tpos[i * 6 + 4] = y - _s.y; tpos[i * 6 + 5] = z - _s.z;
          const a = (1 - i / n) * (0.32 + 0.33 * pk); talpha[i * 2] = a; talpha[i * 2 + 1] = a;
        }
        for (let i = n; i < TRAIL; i++) { tpos.copyWithin(i * 6, (n - 1) * 6, (n - 1) * 6 + 6); talpha[i * 2] = talpha[i * 2 + 1] = 0; }
        tg.attributes.position.needsUpdate = true; tg.attributes.aA.needsUpdate = true; trail.visible = true;
      } else trail.visible = false;
      // bounce marks: real bounces of the last 4 s
      let m = 0;
      for (let i = rp.bounces.length - 1; i >= 0 && m < marks.length; i--) {
        const bo = rp.bounces[i]; if (bo.t > t) continue; if (t - bo.t > 4) break;
        if (bo.weak || bo.ritual) continue;
        const mk = marks[m++]; mk.visible = true; mk.position.set(bo.x, 0.006, bo.z);
        mk.material.opacity = 0.55 * (1 - (t - bo.t) / 4);
      }
      for (; m < marks.length; m++) marks[m].visible = false;
      // contact flash for 0.06 s after a hit
      let f = null;
      for (let i = rp.hits.length - 1; i >= 0; i--) { const h = rp.hits[i]; if (h.t > t) continue; if (t - h.t < 0.07) f = h; break; }
      if (f) { flash.visible = true; flash.position.set(f.pos[0], f.pos[1], f.pos[2]); flash.material.opacity = 1 - (t - f.t) / 0.07; flash.scale.setScalar(0.22 + 0.22 * Math.min(1, f.speed / 50)); }
      else flash.visible = false;
      return b;
    },
    setHidden(h) { for (const o of [ball, trail, flash, ...marks]) o.visible = !h && o === ball; },
    dispose() { for (const o of [ball, trail, flash, ...marks]) { o.removeFromParent(); o.geometry?.dispose(); o.material.dispose(); } markTex.dispose(); flashTex.dispose(); },
  };
}
