// AI SPORTS — the arena: octagon, fence, apron, light rig, haze, seating bowl, screens, LED ribbons,
// commentary desk, tunnel, tripod cameras and the studio lighting. Static geometry is merged per material.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { OCTAGON } from '../sim/actions.js';

export const AP = OCTAGON.apothem;                    // 4.5
export const COS8 = Math.cos(Math.PI / 8);
export const CR = AP / COS8;                          // circumradius of the fence (4.87)
export const FENCE_H = OCTAGON.fenceHeight;           // 1.8
export const FLOOR_Y = -1.2;
export const APRON_AP = 5.7;
export const TRUSS_Y = 8.2;
export const TUNNEL_THETA = Math.PI / 4;              // tunnel / walkway direction (x = r cos θ, z = r sin θ)
export const GATE_THETAS = [Math.PI / 4, -3 * Math.PI / 4];
export const DESK_THETA = 0;
// lower bowl + upper deck rows (used by crowd.js)
export const BOWL = {
  lower: { r0: 11.0, dr: 0.95, y0: FLOOR_Y + 0.35, dy: 0.42, rows: 14, gap: 0.19 },
  upper: { r0: 25.2, dr: 1.0, y0: 7.9, dy: 0.55, rows: 10, gap: 0 },
};
export const VIP = { rows: [7.4, 8.2, 9.0], seatY: FLOOR_Y + 0.46 };
// fighters' corners: red = the vertex nearest (−x,−z) side of red's start, blue opposite
const vtx = (k, ap = AP) => { const a = Math.PI / 8 + k * Math.PI / 4, r = ap / COS8; return [r * Math.cos(a), r * Math.sin(a)]; };
export const CORNERS = { red: vtx(5), blue: vtx(1) };    // (-1.86,-4.5)  /  (1.86, 4.5)

export const SPONSORS = ['VOLTAREX', 'NEUROGRID', 'CHROMEDOG', 'HELIX MOTORS', 'IRONCLAD OIL', 'BYTEFORGE', 'OMNIFUEL', 'SYNAPSE CLOUD', 'TORQUE+', 'KILOWATT COLA'];
export const FONT = '"Arial Black", "Segoe UI Black", "Segoe UI", Impact, sans-serif';

// ---------------------------------------------------------------- canvas helpers
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c, opts = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = opts.aniso ?? 8;
  if (opts.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...opts.repeat); }
  return t;
}

/** The AI SPORTS emblem: chrome ring, blue disc, chunky italic AI, SPORTS beside it. Returns width drawn. */
export function drawLogo(g, x, y, h, opts = {}) {
  const r = h / 2, cx = x + r, cy = y + r;
  g.save();
  const ring = g.createLinearGradient(cx, cy - r, cx, cy + r);
  ring.addColorStop(0, '#f4f7fb'); ring.addColorStop(0.45, '#8d96a3'); ring.addColorStop(0.55, '#5b636e'); ring.addColorStop(1, '#e6ebf2');
  g.fillStyle = ring; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
  const disc = g.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.1, cx, cy, r * 0.86);
  disc.addColorStop(0, '#4fa3ff'); disc.addColorStop(0.6, '#1546b8'); disc.addColorStop(1, '#0a1f5c');
  g.fillStyle = disc; g.beginPath(); g.arc(cx, cy, r * 0.84, 0, Math.PI * 2); g.fill();
  g.font = `italic 900 ${h * 0.56}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = h * 0.05; g.strokeStyle = '#06122e'; g.strokeText('AI', cx + h * 0.01, cy + h * 0.03);
  const ai = g.createLinearGradient(cx, cy - r * 0.5, cx, cy + r * 0.5);
  ai.addColorStop(0, '#ffffff'); ai.addColorStop(0.5, '#dfe8f5'); ai.addColorStop(0.52, '#9fb1c9'); ai.addColorStop(1, '#ffffff');
  g.fillStyle = ai; g.fillText('AI', cx + h * 0.01, cy + h * 0.03);
  let w = h;
  if (opts.words !== false) {
    g.font = `italic 900 ${h * 0.5}px ${FONT}`; g.textAlign = 'left';
    const sx = x + h * 1.12;
    g.lineWidth = h * 0.04; g.strokeStyle = opts.stroke || 'rgba(0,0,0,0.0)'; if (opts.stroke) g.strokeText('SPORTS', sx, cy + h * 0.04);
    g.fillStyle = opts.color || '#ffffff'; g.fillText('SPORTS', sx, cy + h * 0.04);
    w = h * 1.12 + g.measureText('SPORTS').width;
  }
  g.restore();
  return w;
}

function sponsorText(g, name, x, y, size, style = 0, color = '#ffffff') {
  g.save();
  g.font = `${style % 2 ? 'italic ' : ''}900 ${size}px ${FONT}`;
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = color;
  g.fillText(name, x, y);
  g.restore();
}

// ---------------------------------------------------------------- textures
function makeMatTexture() {
  const S = 2048, R = APRON_AP / COS8;           // canvas covers [-R, R] in x and z
  const [c, g] = canvas(S, S);
  const P = (v) => (v / R + 1) / 2 * S;           // world -> px (x->px, z->py)
  const m = S / (2 * R);                          // px per metre
  g.fillStyle = '#07090d'; g.fillRect(0, 0, S, S);
  const oct = (ap) => { g.beginPath(); for (let k = 0; k < 8; k++) { const [x, z] = vtx(k, ap); k ? g.lineTo(P(x), P(z)) : g.moveTo(P(x), P(z)); } g.closePath(); };
  // apron: dark blue-black vinyl with a fine weave
  oct(APRON_AP); g.fillStyle = '#0d1118'; g.fill();
  // canvas: light grey with a fibre texture and darker scuffed edges
  oct(AP + 0.02);
  const cg = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, AP * m * 1.05);
  cg.addColorStop(0, '#c9cdd3'); cg.addColorStop(0.75, '#bcc1c8'); cg.addColorStop(1, '#9ea4ad');
  g.fillStyle = cg; g.fill();
  g.save(); oct(AP); g.clip();
  const img = g.getImageData(0, 0, S, S), d = img.data;
  let seed = 1;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < d.length; i += 4) { const n = (rnd() - 0.5) * 14; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(img, 0, 0);
  // scuff marks
  g.globalAlpha = 0.05; g.fillStyle = '#20242b';
  for (let i = 0; i < 260; i++) { const a = rnd() * 6.28, rr = Math.sqrt(rnd()) * AP * 0.9 * m; g.beginPath(); g.ellipse(S / 2 + Math.cos(a) * rr, S / 2 + Math.sin(a) * rr, 4 + rnd() * 26, 2 + rnd() * 8, rnd() * 3, 0, 6.28); g.fill(); }
  g.globalAlpha = 1;
  // sponsor prints on each face sector, readable from outside that face
  for (let k = 0; k < 8; k++) {
    const th = (k + 1) * Math.PI / 4;           // face normal (between vertex k and k+1)
    if (Math.abs(th - Math.PI) < 0.01) continue;   // hard-cam side keeps the canvas clean under the logo
    const rr = 3.35;
    g.save(); g.translate(P(Math.cos(th) * rr), P(Math.sin(th) * rr)); g.rotate(th - Math.PI / 2);
    g.globalAlpha = 0.82;
    const name = SPONSORS[k % SPONSORS.length];
    const col = ['#14213d', '#a4161a', '#1b263b', '#3a0ca3'][k % 4];
    g.fillStyle = col; const w = 1.9 * m, h = 0.5 * m;
    if (k % 2) { g.fillRect(-w / 2, -h / 2, w, h); sponsorText(g, name, 0, 2, h * 0.5, k, '#e9edf2'); }
    else sponsorText(g, name, 0, 0, h * 0.62, k, col);
    g.restore();
  }
  // red / blue corner wedges near the corner posts
  for (const [corner, col] of [[CORNERS.red, '#c8102e'], [CORNERS.blue, '#1f5bd8']]) {
    const [x, z] = corner, l = Math.hypot(x, z);
    g.save(); g.translate(P(x * (1 - 0.55 / l)), P(z * (1 - 0.55 / l))); g.rotate(Math.atan2(z, x));
    g.globalAlpha = 0.75; g.fillStyle = col; g.beginPath(); g.moveTo(0.45 * m, 0); g.lineTo(-0.2 * m, -0.38 * m); g.lineTo(-0.2 * m, 0.38 * m); g.closePath(); g.fill();
    g.restore();
  }
  // big centre logo, rotated to read from the hard camera (at −X looking +X)
  g.save(); g.translate(S / 2, S / 2); g.rotate(Math.PI / 2); g.globalAlpha = 0.93;
  const h = 1.55 * m;
  g.font = `italic 900 ${h * 0.5}px ${FONT}`;
  const tw = h * 1.12 + g.measureText('SPORTS').width;
  drawLogo(g, -tw / 2, -h / 2, h, { color: '#0c1a3d' });
  g.font = `900 ${h * 0.13}px ${FONT}`; g.textAlign = 'center'; g.fillStyle = '#7a0f1c';
  g.fillText('FIGHT NIGHT  ·  OCTAGON SERIES', 0, h * 0.75);
  g.restore();
  g.restore();
  // fence line + inner ring line
  oct(AP); g.lineWidth = 0.09 * m; g.strokeStyle = '#11151c'; g.stroke();
  oct(AP - 0.35); g.lineWidth = 0.02 * m; g.strokeStyle = 'rgba(20,30,50,0.35)'; g.stroke();
  // apron prints
  for (let k = 0; k < 8; k++) {
    const th = (k + 1) * Math.PI / 4, rr = (AP + APRON_AP) / 2 + 0.05;
    g.save(); g.translate(P(Math.cos(th) * rr), P(Math.sin(th) * rr)); g.rotate(th - Math.PI / 2);
    g.globalAlpha = 0.6; drawLogo(g, -0.9 * m, -0.22 * m, 0.44 * m, { color: '#cfd6e0' });
    g.restore();
  }
  return tex(c, { aniso: 16 });
}

function makeFenceTexture() {
  const S = 64; const [c, g] = canvas(S, S);
  g.clearRect(0, 0, S, S);
  g.strokeStyle = '#ffffff'; g.lineWidth = 6.5; g.lineCap = 'round';
  for (const [ax, ay, bx, by] of [[0, 0, S, S], [S, 0, 0, S], [-S, 0, 0, S], [S, 0, 2 * S, S], [0, -S, S, 0], [0, S, S, 2 * S]]) {
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
  }
  // knuckle highlights at the crossings
  g.fillStyle = '#ffffff'; for (const [x, y] of [[S / 2, S / 2], [0, 0], [S, 0], [0, S], [S, S]]) { g.beginPath(); g.arc(x, y, 5, 0, 6.28); g.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16;
  return t;
}

function makeBandTexture(w, h, draw) { const [c, g] = canvas(w, h); draw(g, w, h); return tex(c); }

function drawSkirt(g, w, h) {
  g.fillStyle = '#0b0c0f'; g.fillRect(0, 0, w, h);
  const n = 2;
  for (let i = 0; i < n; i++) sponsorText(g, SPONSORS[(i * 3 + 1) % SPONSORS.length], (i + 0.5) * w / n, h / 2 + 2, h * 0.36, i, i === 1 ? '#e4e8ee' : '#8f98a6');
}
function drawApronSide(g, w, h) {
  const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#15181f'); gr.addColorStop(1, '#05060a');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.fillStyle = '#1f5bd8'; g.fillRect(0, 0, w, h * 0.04);
  drawLogo(g, w * 0.08, h * 0.22, h * 0.56, { color: '#e8edf5' });
  sponsorText(g, 'FIGHT NIGHT', w * 0.72, h * 0.52, h * 0.28, 1, '#c8102e');
}

function drawLed(g, w, h) {
  g.fillStyle = '#020309'; g.fillRect(0, 0, w, h);
  const segs = 8, sw = w / segs;
  for (let i = 0; i < segs; i++) {
    const x = i * sw;
    if (i % 4 === 0) { drawLogo(g, x + 18, 4, h - 8, { color: '#ffffff' }); continue; }
    if (i % 4 === 2) {
      const gr = g.createLinearGradient(x, 0, x + sw, 0); gr.addColorStop(0, '#c8102e'); gr.addColorStop(1, '#ff4f2e');
      g.fillStyle = gr; g.fillRect(x + 4, 4, sw - 8, h - 8);
      sponsorText(g, 'FIGHT NIGHT', x + sw / 2, h / 2 + 2, h * 0.58, 1, '#ffffff'); continue;
    }
    sponsorText(g, SPONSORS[i % SPONSORS.length], x + sw / 2, h / 2 + 2, h * 0.55, i, i % 3 ? '#7fd3ff' : '#ffd23f');
  }
  // LED pixel grid
  g.fillStyle = 'rgba(0,0,0,0.35)'; for (let x = 0; x < w; x += 4) g.fillRect(x, 0, 1, h); for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1);
}

function drawScreen(g, w, h, red, blue, phase = '') {
  const bg = g.createLinearGradient(0, 0, w, h); bg.addColorStop(0, '#050a1c'); bg.addColorStop(0.5, '#0b1640'); bg.addColorStop(1, '#03060f');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  // diagonal red/blue halves
  g.globalAlpha = 0.55;
  g.fillStyle = '#9c0d24'; g.beginPath(); g.moveTo(0, h * 0.42); g.lineTo(w * 0.46, h * 0.42); g.lineTo(w * 0.40, h); g.lineTo(0, h); g.fill();
  g.fillStyle = '#123f9e'; g.beginPath(); g.moveTo(w, h * 0.42); g.lineTo(w * 0.54, h * 0.42); g.lineTo(w * 0.60, h); g.lineTo(w, h); g.fill();
  g.globalAlpha = 1;
  const lh = h * 0.24;
  g.font = `italic 900 ${lh * 0.5}px ${FONT}`;
  const tw = lh * 1.12 + g.measureText('SPORTS').width;
  drawLogo(g, w / 2 - tw / 2, h * 0.05, lh, { color: '#ffffff' });
  sponsorText(g, 'FIGHT NIGHT', w / 2, h * 0.355, h * 0.075, 1, '#ffd23f');
  const rn = red ? red.name : 'RED CORNER', bn = blue ? blue.name : 'BLUE CORNER';
  const fit = (txt, max, size) => { g.font = `italic 900 ${size}px ${FONT}`; const m = g.measureText(txt).width; return m > max ? size * max / m : size; };
  const s1 = fit(rn, w * 0.38, h * 0.16), s2 = fit(bn, w * 0.38, h * 0.16);
  sponsorText(g, rn, w * 0.22, h * 0.66, s1, 1, '#ffffff');
  sponsorText(g, bn, w * 0.78, h * 0.66, s2, 1, '#ffffff');
  sponsorText(g, 'VS', w / 2, h * 0.68, h * 0.11, 1, '#ffd23f');
  if (red?.record) sponsorText(g, `${red.record.w}-${red.record.l}-${red.record.d || 0}`, w * 0.22, h * 0.83, h * 0.06, 0, '#ffb3bd');
  if (blue?.record) sponsorText(g, `${blue.record.w}-${blue.record.l}-${blue.record.d || 0}`, w * 0.78, h * 0.83, h * 0.06, 0, '#b3cdff');
  if (phase) sponsorText(g, phase, w / 2, h * 0.93, h * 0.05, 0, '#9fb1c9');
  g.fillStyle = 'rgba(0,0,0,0.25)'; for (let y = 0; y < h; y += 3) g.fillRect(0, y, w, 1);
}

// ---------------------------------------------------------------- geometry helpers
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
function place(geo, x, y, z, ry = 0, rx = 0, rz = 0) {
  const g = geo.clone(); g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')).setPosition(x, y, z)); return g;
}
/** yaw so that local +Z faces direction (dx,dz) */
const yawTo = (dx, dz) => Math.atan2(dx, dz);
function strip(geos) { return geos.map(g => { const n = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k); return n; }); }
function merged(geos, mat, opts = {}) {
  const m = new THREE.Mesh(mergeGeometries(strip(geos)), mat);
  m.castShadow = !!opts.cast; m.receiveShadow = !!opts.receive; m.matrixAutoUpdate = false; m.updateMatrix();
  return m;
}
function beamInstances(segs, radius, mat, sides = 6) {
  const geo = new THREE.CylinderGeometry(radius, radius, 1, sides, 1, true);
  const im = new THREE.InstancedMesh(geo, mat, segs.length);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
  segs.forEach(([p, q], i) => {
    a.set(...p); b.set(...q); d.subVectors(b, a); const L = d.length(); d.normalize();
    _q.setFromUnitVectors(_up, d); _p.addVectors(a, b).multiplyScalar(0.5); _s.set(1, L, 1);
    im.setMatrixAt(i, _m.compose(_p, _q, _s));
  });
  _s.set(1, 1, 1);
  im.instanceMatrix.needsUpdate = true; im.frustumCulled = false;
  return im;
}

// ---------------------------------------------------------------- haze cone shader
export function hazeMaterial(color, intensity) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uInt: { value: intensity }, uTime: { value: 0 }, uLevel: { value: 1 } },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vW;
      void main(){ vUv=uv; vec4 mv=modelViewMatrix*vec4(position,1.0); vN=normalize(normalMatrix*normal); vV=-mv.xyz; vW=(modelMatrix*vec4(position,1.0)).xyz; gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uInt; uniform float uTime; uniform float uLevel; varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vW;
      void main(){
        float f=abs(dot(normalize(vN),normalize(vV)));
        float along=vUv.y;
        float a=uInt*uLevel*pow(f,1.6)*smoothstep(0.0,0.35,along)*(0.35+0.65*along)*smoothstep(1.5,6.0,length(vV));
        a*=0.8+0.2*sin(vW.y*1.7+uTime*0.6+vW.x*0.9)*sin(vW.z*1.3-uTime*0.4);
        gl_FragColor=vec4(uColor*a,1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  });
}

// ---------------------------------------------------------------- build
export function buildArena(scene, renderer) {
  const root = new THREE.Group(); root.name = 'arena'; scene.add(root);
  const anim = [];          // per-frame callbacks
  const dispose = [];

  // ===== materials
  const M = {
    black: new THREE.MeshStandardMaterial({ color: 0x0a0b0e, roughness: 0.55, metalness: 0.1 }),
    pad: new THREE.MeshPhysicalMaterial({ color: 0x0d0e11, roughness: 0.42, metalness: 0.0, clearcoat: 0.6, clearcoatRoughness: 0.35 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x3a3e46, roughness: 0.3, metalness: 0.9 }),
    truss: new THREE.MeshStandardMaterial({ color: 0x23262c, roughness: 0.35, metalness: 0.85 }),
    floor: new THREE.MeshStandardMaterial({ color: 0x07080b, roughness: 0.32, metalness: 0.3 }),
    seats: new THREE.MeshStandardMaterial({ color: 0x101217, roughness: 0.9, metalness: 0.0 }),
    wall: new THREE.MeshStandardMaterial({ color: 0x07080b, roughness: 0.95 }),
    redPad: new THREE.MeshPhysicalMaterial({ color: 0xb30f26, roughness: 0.4, clearcoat: 0.6 }),
    bluePad: new THREE.MeshPhysicalMaterial({ color: 0x1a4fc4, roughness: 0.4, clearcoat: 0.6 }),
    led: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 0.55, 1.6) }),
    ledRed: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 0.12, 0.18) }),
    ledWhite: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.1, 1.9) }),
    lens: new THREE.MeshBasicMaterial({ color: new THREE.Color(5.0, 4.7, 4.2) }),
    housing: new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.5, metalness: 0.6 }),
  };
  dispose.push(...Object.values(M));

  // ===== platform + canvas
  const matTex = makeMatTexture();
  const canvasMat = new THREE.MeshStandardMaterial({ map: matTex, roughness: 0.82, metalness: 0.0 });
  const top = new THREE.Mesh(new THREE.CircleGeometry(APRON_AP / COS8, 8, Math.PI / 8), canvasMat);
  top.rotation.x = -Math.PI / 2; top.receiveShadow = true; root.add(top);
  const apronTex = makeBandTexture(2048, 256, drawApronSide); apronTex.wrapS = THREE.RepeatWrapping; apronTex.repeat.set(8, 1);
  const apronSide = new THREE.Mesh(new THREE.CylinderGeometry(APRON_AP / COS8, APRON_AP / COS8 + 0.02, -FLOOR_Y, 8, 1, true, Math.PI / 8),
    new THREE.MeshStandardMaterial({ map: apronTex, roughness: 0.6, metalness: 0.1, emissive: 0xffffff, emissiveMap: apronTex, emissiveIntensity: 0.18 }));
  apronSide.position.y = FLOOR_Y / 2; root.add(apronSide);
  // apron edge light strip
  {
    const geos = [];
    for (let k = 0; k < 8; k++) {
      const [x1, z1] = vtx(k, APRON_AP + 0.01), [x2, z2] = vtx(k + 1, APRON_AP + 0.01);
      const L = Math.hypot(x2 - x1, z2 - z1);
      geos.push(place(new THREE.BoxGeometry(L, 0.025, 0.02), (x1 + x2) / 2, -0.03, (z1 + z2) / 2, -Math.atan2(z2 - z1, x2 - x1)));
    }
    root.add(merged(geos, M.led));
  }
  // arena floor
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(220, 220), M.floor);
  floor.rotation.x = -Math.PI / 2; floor.position.y = FLOOR_Y; floor.receiveShadow = false; root.add(floor);

  // ===== fence
  const gates = [];
  const sideLen = 2 * CR * Math.sin(Math.PI / 8);
  const skirtH = 0.24;
  const fenceTex = makeFenceTexture();
  const cell = 0.07;
  fenceTex.repeat.set(sideLen / cell, (FENCE_H - skirtH) / cell);
  const fenceMat = new THREE.MeshStandardMaterial({ color: 0x1b1e24, metalness: 0.75, roughness: 0.38, alphaMap: fenceTex, transparent: true, alphaTest: 0.04, side: THREE.DoubleSide, depthWrite: false });
  // a camera close to the fence sees it out of focus: fade + soften the near mesh
  fenceMat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
      float fenceNear = smoothstep(1.2, 4.5, length(vViewPosition));
      diffuseColor.a *= mix(0.28, 1.0, fenceNear);
      diffuseColor.rgb *= mix(0.5, 1.0, fenceNear);`);
  };
  dispose.push(fenceTex, fenceMat);
  const fenceGeos = [], postGeos = [], railGeos = [], skirtGeos = [], redGeos = [], blueGeos = [], gateGeos = [];
  const GATE_W = 1.05, GATE_H = 1.5;
  /** a piece of a fence side (local x a0..a1, height y0..y1) with the same UV mapping as the full side */
  const fenceSub = (a0, a1, y0, y1) => {
    const w = a1 - a0, hh = y1 - y0, g = new THREE.PlaneGeometry(w, hh), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (a0 + uv.getX(i) * w + sideLen / 2) / sideLen, (y0 + uv.getY(i) * hh - skirtH) / (FENCE_H - skirtH));
    return g;
  };
  for (let k = 0; k < 8; k++) {
    const th = (k + 1) * Math.PI / 4, nx = Math.cos(th), nz = Math.sin(th);
    const ry = yawTo(nx, nz);         // local +Z = outward normal
    const cx = nx * AP, cz = nz * AP;
    const isGateSide = GATE_THETAS.some(g => Math.abs(Math.atan2(Math.sin(g - th), Math.cos(g - th))) < 0.01);
    if (!isGateSide) fenceGeos.push(place(new THREE.PlaneGeometry(sideLen, FENCE_H - skirtH), cx, skirtH + (FENCE_H - skirtH) / 2, cz, ry));
    else {
      // gate side: the mesh around the doorway (the door itself is a hinged panel, see `gates` below)
      for (const [a0, a1, y0, y1] of [[-sideLen / 2, -GATE_W / 2, skirtH, FENCE_H], [GATE_W / 2, sideLen / 2, skirtH, FENCE_H], [-GATE_W / 2, GATE_W / 2, skirtH + GATE_H, FENCE_H]]) {
        const am = (a0 + a1) / 2;
        fenceGeos.push(place(fenceSub(a0, a1, y0, y1), cx + nz * am, (y0 + y1) / 2, cz - nx * am, ry));
      }
    }
    skirtGeos.push(place(new THREE.BoxGeometry(sideLen, skirtH, 0.07), cx + nx * 0.01, skirtH / 2, cz + nz * 0.01, ry));
    railGeos.push(place(new THREE.BoxGeometry(sideLen, 0.16, 0.2, 1, 1, 1), cx + nx * 0.02, FENCE_H + 0.04, cz + nz * 0.02, ry));
    railGeos.push(place(new THREE.CylinderGeometry(0.1, 0.1, sideLen, 10, 1), cx + nx * 0.02, FENCE_H + 0.12, cz + nz * 0.02, ry, 0, Math.PI / 2));
    // posts at vertices
    const [px, pz] = vtx(k);
    const isRed = Math.abs(px - CORNERS.red[0]) < 0.01 && Math.abs(pz - CORNERS.red[1]) < 0.01;
    const isBlue = Math.abs(px - CORNERS.blue[0]) < 0.01 && Math.abs(pz - CORNERS.blue[1]) < 0.01;
    const postPad = place(new THREE.CylinderGeometry(0.135, 0.15, FENCE_H + 0.2, 16), px * 1.012, (FENCE_H + 0.2) / 2, pz * 1.012);
    (isRed ? redGeos : isBlue ? blueGeos : postGeos).push(postPad);
    postGeos.push(place(new THREE.SphereGeometry(0.15, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), px * 1.012, FENCE_H + 0.2, pz * 1.012));
    // gate frames
    if (GATE_THETAS.some(g => Math.abs(Math.atan2(Math.sin(g - th), Math.cos(g - th))) < 0.01)) {
      const gw = GATE_W, gh = GATE_H, ox = cx + nx * 0.035, oz = cz + nz * 0.035;
      const tx = -nz, tz = nx;  // tangent
      for (const s of [-1, 1]) gateGeos.push(place(new THREE.CylinderGeometry(0.03, 0.03, gh, 8), ox + tx * s * (gw / 2 + 0.03), skirtH + gh / 2, oz + tz * s * (gw / 2 + 0.03)));
      gateGeos.push(place(new THREE.CylinderGeometry(0.025, 0.025, gw + 0.1, 8), ox, skirtH + gh + 0.02, oz, ry, 0, Math.PI / 2));
      // the door: a hinged fence panel (pivot on the -tangent jamb), swings outward onto the apron
      const pivot = new THREE.Group(); pivot.name = 'gate';
      pivot.position.set(ox - tx * gw / 2, 0, oz - tz * gw / 2); pivot.rotation.y = ry; pivot.userData.ry = ry;
      // in the pivot frame local +x runs along the door (toward +tangent... see sign below), +z = outward
      const sx = Math.sign(Math.cos(ry) * tx - Math.sin(ry) * tz) || 1;   // local x axis direction vs the tangent
      const panel = new THREE.Mesh(fenceSub(-gw / 2, gw / 2, skirtH + 0.02, skirtH + gh), fenceMat);
      panel.position.set(sx * gw / 2, skirtH + 0.02 + (gh - 0.02) / 2, 0); panel.renderOrder = 2; pivot.add(panel);
      const bar = (len, x, y, rotZ) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, len, 8), M.metal); m.position.set(x, y, 0.01); m.rotation.z = rotZ; m.castShadow = true; pivot.add(m); };
      bar(gw, sx * gw / 2, skirtH + 0.03, Math.PI / 2); bar(gw, sx * gw / 2, skirtH + gh - 0.01, Math.PI / 2);
      bar(gh, sx * (gw - 0.02), skirtH + gh / 2, 0); bar(gh, sx * 0.02, skirtH + gh / 2, 0);
      const latch = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 0.08), M.metal); latch.position.set(sx * (gw - 0.03), skirtH + gh * 0.55, 0.04); pivot.add(latch);
      pivot.userData.sx = sx;
      root.add(pivot); gates.push(pivot);
    }
  }
  const fence = merged(fenceGeos, fenceMat); fence.renderOrder = 2; fence.name = 'fence'; root.add(fence);
  const skirtTex = makeBandTexture(1024, 96, drawSkirt);
  root.add(merged(skirtGeos, new THREE.MeshStandardMaterial({ map: skirtTex, roughness: 0.5 }), { receive: true }));
  root.add(merged(railGeos, M.pad, { cast: true }));
  root.add(merged(postGeos, M.pad, { cast: true }));
  root.add(merged(redGeos, M.redPad, { cast: true }));
  root.add(merged(blueGeos, M.bluePad, { cast: true }));
  root.add(merged(gateGeos, M.metal));

  // ===== steps at the gates + walkway to the tunnel
  {
    const geos = [], led = [];
    for (const th of GATE_THETAS) {
      const nx = Math.cos(th), nz = Math.sin(th), ry = yawTo(nx, nz);
      for (let i = 0; i < 4; i++) {
        const h = -FLOOR_Y * (4 - i) / 4, d = APRON_AP + 0.2 + i * 0.36;
        geos.push(place(new THREE.BoxGeometry(1.5, h, 0.36), nx * d, FLOOR_Y + h / 2, nz * d, ry));
        led.push(place(new THREE.BoxGeometry(1.5, 0.015, 0.02), nx * (d + 0.18), FLOOR_Y + h, nz * (d + 0.18), ry));
      }
    }
    // walkway (tunnel -> gate)
    const th = TUNNEL_THETA, nx = Math.cos(th), nz = Math.sin(th), ry = yawTo(nx, nz);
    const a = APRON_AP + 1.6, b = BOWL.lower.r0 + 3.5, L = b - a, mid = (a + b) / 2;
    geos.push(place(new THREE.BoxGeometry(2.0, 0.06, L), nx * mid, FLOOR_Y + 0.03, nz * mid, ry));
    for (const s of [-1, 1]) led.push(place(new THREE.BoxGeometry(0.03, 0.03, L), nx * mid + -nz * s * 1.0, FLOOR_Y + 0.06, nz * mid + nx * s * 1.0, ry));
    root.add(merged(geos, M.black, { receive: true }));
    root.add(merged(led, M.led));
  }

  // ===== seating bowl (stepped lathe) + walls
  function bowlProfile(B, frontBottom, backTop) {
    const pts = [new THREE.Vector2(B.r0 - 0.25, frontBottom)];
    for (let i = 0; i < B.rows; i++) {
      const r = B.r0 + i * B.dr, y = B.y0 + i * B.dy;
      pts.push(new THREE.Vector2(r - 0.25, y), new THREE.Vector2(r + B.dr - 0.25, y));
    }
    const last = B.r0 + B.rows * B.dr - 0.25;
    pts.push(new THREE.Vector2(last, backTop));
    return pts;
  }
  const tPhi = Math.PI / 2 - TUNNEL_THETA;   // lathe phi of the tunnel
  {
    const L = BOWL.lower, gap = L.gap;
    const lower = new THREE.Mesh(new THREE.LatheGeometry(bowlProfile(L, FLOOR_Y, L.y0 + L.rows * L.dy + 1.2), 96, tPhi + gap, Math.PI * 2 - gap * 2), M.seats);
    root.add(lower);
    const U = BOWL.upper;
    const upper = new THREE.Mesh(new THREE.LatheGeometry(bowlProfile(U, U.y0 - 1.6, U.y0 + U.rows * U.dy + 3), 96), M.seats);
    root.add(upper);
    // back walls / concourse void
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(42, 42, 40, 48, 1, true), M.wall); wall.position.y = 14; wall.material.side = THREE.BackSide; root.add(wall);
    const ceil = new THREE.Mesh(new THREE.CircleGeometry(42, 48), M.wall); ceil.rotation.x = Math.PI / 2; ceil.position.y = 26; root.add(ceil);
    // underside of the upper deck
    const under = new THREE.Mesh(new THREE.CylinderGeometry(U.r0 + 12, U.r0 - 0.7, 0.6, 96, 1, true), M.wall); under.position.y = U.y0 - 1.8; root.add(under);
  }

  // ===== LED ribbon boards
  const ledTex = makeBandTexture(2048, 64, drawLed); ledTex.wrapS = THREE.RepeatWrapping;
  const ledTex2 = ledTex.clone(); ledTex2.needsUpdate = true;
  ledTex.repeat.set(-5, 1); ledTex2.repeat.set(-8, 1);
  const ribbonMat1 = new THREE.MeshBasicMaterial({ map: ledTex, color: new THREE.Color(1.25, 1.25, 1.25), side: THREE.DoubleSide });
  const ribbonMat2 = new THREE.MeshBasicMaterial({ map: ledTex2, color: new THREE.Color(1.1, 1.1, 1.1), side: THREE.DoubleSide });
  {
    const L = BOWL.lower;
    const r1 = new THREE.Mesh(new THREE.CylinderGeometry(L.r0 - 0.3, L.r0 - 0.3, 0.55, 128, 1, true, tPhi + L.gap, Math.PI * 2 - L.gap * 2), ribbonMat1);
    r1.position.y = FLOOR_Y + 0.33; root.add(r1);
    const U = BOWL.upper;
    const r2 = new THREE.Mesh(new THREE.CylinderGeometry(U.r0 - 0.32, U.r0 - 0.32, 0.9, 128, 1, true), ribbonMat2);
    r2.position.y = U.y0 - 1.0; root.add(r2);
  }
  anim.push((t) => { ledTex.offset.x = -t * 0.012; ledTex2.offset.x = t * 0.008; });

  // ===== light rig: square truss with lamps, banner skirt
  const T = 5.9;   // half size
  {
    const segs = [];
    const beam = (a, b, w = 0.42) => {   // a,b = [x,z] at TRUSS_Y; 4 chords + lattice
      const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, px = -uz * w / 2, pz = ux * w / 2;
      const ch = [[px, w / 2, pz], [-px, w / 2, -pz], [-px, -w / 2, -pz], [px, -w / 2, pz]];
      for (const [ox, oy, oz] of ch) segs.push([[a[0] + ox, TRUSS_Y + oy, a[1] + oz], [b[0] + ox, TRUSS_Y + oy, b[1] + oz]]);
      const n = Math.round(L / w);
      for (let i = 0; i < n; i++) {
        const s0 = i * L / n, s1 = (i + 1) * L / n;
        for (let f = 0; f < 4; f++) {
          const c0 = ch[f], c1 = ch[(f + 1) % 4];
          const p0 = [a[0] + ux * s0 + c0[0], TRUSS_Y + c0[1], a[1] + uz * s0 + c0[2]];
          const p1 = [a[0] + ux * s1 + c1[0], TRUSS_Y + c1[1], a[1] + uz * s1 + c1[2]];
          segs.push(i % 2 ? [p0, p1] : [[a[0] + ux * s0 + c1[0], TRUSS_Y + c1[1], a[1] + uz * s0 + c1[2]], [a[0] + ux * s1 + c0[0], TRUSS_Y + c0[1], a[1] + uz * s1 + c0[2]]]);
        }
      }
    };
    const C = [[-T, -T], [T, -T], [T, T], [-T, T]];
    for (let i = 0; i < 4; i++) beam(C[i], C[(i + 1) % 4]);
    // hanging cables up into the dark
    for (const [x, z] of C) segs.push([[x, TRUSS_Y, z], [x * 0.8, 30, z * 0.8]]);
    const tr = beamInstances(segs, 0.028, M.truss); root.add(tr);
    // lamps under the side beams + cross beams, aimed at the canvas
    const lamps = [];
    const addRow = (a, b, n) => { for (let i = 0; i < n; i++) { const u = (i + 0.5) / n; lamps.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]); } };
    for (let i = 0; i < 4; i++) addRow(C[i], C[(i + 1) % 4], 14);
    const hGeo = new THREE.CylinderGeometry(0.13, 0.11, 0.3, 10); hGeo.translate(0, 0.15, 0);
    const lGeo = new THREE.CircleGeometry(0.105, 12); lGeo.rotateX(Math.PI / 2); lGeo.translate(0, -0.005, 0);
    const hous = new THREE.InstancedMesh(hGeo, M.housing, lamps.length), lens = new THREE.InstancedMesh(lGeo, M.lens, lamps.length);
    const e = new THREE.Euler(), pos = new THREE.Vector3(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
    lamps.forEach(([x, z], i) => {
      // tilt toward the centre a little; local -Y = beam direction
      const d = new THREE.Vector3(-x * 0.18, -TRUSS_Y, -z * 0.18).normalize();
      q.setFromUnitVectors(new THREE.Vector3(0, -1, 0), d);
      pos.set(x, TRUSS_Y - 0.55, z);
      _m.compose(pos, q, one); hous.setMatrixAt(i, _m); lens.setMatrixAt(i, _m);
    });
    hous.frustumCulled = lens.frustumCulled = false;
    root.add(hous, lens);
    // banner skirt around the rig
    const banTex = makeBandTexture(2048, 200, (g, w, h) => {
      g.fillStyle = '#05070c'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#c8102e'; g.fillRect(0, h - 10, w, 10); g.fillStyle = '#1f5bd8'; g.fillRect(0, 0, w, 8);
      drawLogo(g, 60, 30, 140, { color: '#ffffff' });
      sponsorText(g, 'FIGHT NIGHT', w * 0.52, h / 2 + 4, 92, 1, '#ffffff');
      sponsorText(g, SPONSORS[0], w * 0.83, h / 2 + 4, 64, 0, '#7fd3ff');
    });
    const banMat = new THREE.MeshBasicMaterial({ map: banTex, color: new THREE.Color(0.85, 0.85, 0.85) });
    const bg = [];
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2;
      bg.push(place(new THREE.PlaneGeometry(2 * T + 0.5, 1.15), Math.sin(a) * (T + 0.26), TRUSS_Y + 0.85, Math.cos(a) * (T + 0.26), a));            // faces out
      bg.push(place(new THREE.PlaneGeometry(2 * T + 0.5, 1.15), Math.sin(a) * (T + 0.24), TRUSS_Y + 0.85, Math.cos(a) * (T + 0.24), a + Math.PI)); // faces in
    }
    root.add(merged(bg, banMat));
    // the bright "box": a soft emissive underside glow panel to read as the light box in wide shots
  }

  // ===== haze cones (volumetric beams from the rig)
  const hazeMats = [];
  {
    const cones = [];
    const tgt = [];
    for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4 + Math.PI / 8; tgt.push([[Math.cos(a) * T * 0.92, Math.sin(a) * T * 0.92], [Math.cos(a) * 2.4, Math.sin(a) * 2.4]]); }
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; tgt.push([[Math.cos(a) * T, Math.sin(a) * T], [Math.cos(a) * 0.9, Math.sin(a) * 0.9]]); }
    const mat = hazeMaterial(0xfff1dc, 0.03); hazeMats.push(mat);
    for (const [[ax, az], [bx, bz]] of tgt) {
      const A = new THREE.Vector3(ax, TRUSS_Y - 0.6, az), B = new THREE.Vector3(bx, -0.05, bz);
      const d = new THREE.Vector3().subVectors(B, A); const L = d.length(); d.normalize();
      const g = new THREE.ConeGeometry(1.9, L, 28, 1, true); g.translate(0, -L / 2, 0); // apex at origin
      const q2 = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), d);
      g.applyQuaternion(q2); g.translate(A.x, A.y, A.z);
      cones.push(g);
    }
    // the big soft column over the whole cage
    {
      const g = new THREE.CylinderGeometry(T * 0.95, AP * 1.15, TRUSS_Y - 0.7, 8, 1, true, Math.PI / 8); g.translate(0, (TRUSS_Y - 0.7) / 2, 0);
      const colMat = hazeMaterial(0xdfe8ff, 0.008); hazeMats.push(colMat);
      const col = new THREE.Mesh(g, colMat); col.renderOrder = 3; col.name = 'hazeColumn'; root.add(col);
    }
    const haze = new THREE.Mesh(mergeGeometries(cones), mat); haze.renderOrder = 3; haze.name = 'haze'; haze.frustumCulled = false; root.add(haze);
  }
  anim.push((t) => { for (const m of hazeMats) m.uniforms.uTime.value = t; });

  // ===== screens: centre-hung cube + two end screens
  const [scC, scG] = canvas(1024, 576);
  drawScreen(scG, 1024, 576, null, null);
  const scTex = tex(scC);
  const scMat = new THREE.MeshBasicMaterial({ map: scTex, color: new THREE.Color(1.05, 1.05, 1.05) });
  {
    const W = 5.2, H = W * 9 / 16, Y = 14.2;
    const faces = [];
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; faces.push(place(new THREE.PlaneGeometry(W, H), Math.sin(a) * W / 2, Y, Math.cos(a) * W / 2, a)); }
    root.add(merged(faces, scMat));
    const frame = new THREE.Mesh(new THREE.BoxGeometry(W + 0.2, 0.35, W + 0.2), M.housing); frame.position.y = Y + H / 2 + 0.17; root.add(frame);
    const frame2 = frame.clone(); frame2.position.y = Y - H / 2 - 0.17; root.add(frame2);
    const rg = [];
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; rg.push(place(new THREE.BoxGeometry(W + 0.24, 0.06, 0.06), Math.sin(a) * (W / 2 + 0.12), Y - H / 2 - 0.37, Math.cos(a) * (W / 2 + 0.12), a)); }
    root.add(merged(rg, M.led));
    for (const th of [Math.PI, 0]) {
      const r = 36.5, x = Math.cos(th) * r, z = Math.sin(th) * r, Wb = 13, Hb = Wb * 9 / 16;
      const s = new THREE.Mesh(new THREE.PlaneGeometry(Wb, Hb), scMat);
      s.position.set(x, 15.5, z); s.rotation.y = yawTo(-x, -z); root.add(s);
      const fr = new THREE.Mesh(new THREE.BoxGeometry(Wb + 0.4, Hb + 0.4, 0.3), M.housing); fr.position.copy(s.position).addScaledVector(new THREE.Vector3(x, 0, z).normalize(), 0.2); fr.rotation.y = s.rotation.y; root.add(fr);
    }
  }

  // ===== tunnel
  {
    const th = TUNNEL_THETA, nx = Math.cos(th), nz = Math.sin(th), ry = yawTo(nx, nz), tx = -nz, tz = nx;
    const r0 = BOWL.lower.r0 - 0.3, depth = 5, W = 3.4, H = 3.4;
    const at = (d, s, y) => [nx * d + tx * s, y, nz * d + tz * s];
    const geos = [];
    for (const s of [-1, 1]) { const p = at(r0 + depth / 2, s * (W / 2 + 0.2), FLOOR_Y + H / 2); geos.push(place(new THREE.BoxGeometry(0.4, H, depth), p[0], p[1], p[2], ry)); }
    { const p = at(r0 + depth / 2, 0, FLOOR_Y + H + 0.3); geos.push(place(new THREE.BoxGeometry(W + 0.8, 0.6, depth), p[0], p[1], p[2], ry)); }
    root.add(merged(geos, M.black));
    // LED outline of the mouth
    const led = [];
    for (const s of [-1, 1]) { const p = at(r0 - 0.02, s * W / 2, FLOOR_Y + H / 2); led.push(place(new THREE.BoxGeometry(0.06, H, 0.06), p[0], p[1], p[2], ry)); }
    { const p = at(r0 - 0.02, 0, FLOOR_Y + H); led.push(place(new THREE.BoxGeometry(W, 0.06, 0.06), p[0], p[1], p[2], ry)); }
    root.add(merged(led, M.ledWhite));
    // inner glow at the back of the tunnel
    const glowTex = makeBandTexture(64, 256, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#05070d'); gr.addColorStop(0.55, '#16264a'); gr.addColorStop(1, '#4a6fb8'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: glowTex }));
    const gp = at(r0 + depth, 0, FLOOR_Y + H / 2); glow.position.set(...gp); glow.rotation.y = ry + Math.PI; root.add(glow);
    // sign
    const signTex = makeBandTexture(1024, 256, (g, w, h) => { g.fillStyle = '#04060c'; g.fillRect(0, 0, w, h); drawLogo(g, 40, 53, 150, { color: '#ffffff' }); sponsorText(g, 'WALKOUT', w * 0.8, h / 2 + 4, 64, 1, '#ff3046'); });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.1), new THREE.MeshBasicMaterial({ map: signTex, color: new THREE.Color(1.3, 1.3, 1.3) }));
    const sp = at(r0 - 0.25, 0, FLOOR_Y + H + 0.95); sign.position.set(...sp); sign.rotation.y = ry + Math.PI; root.add(sign);
  }

  // ===== commentary desk (cageside, +X face)
  const desk = { seats: [] };
  {
    const th = DESK_THETA, nx = Math.cos(th), nz = Math.sin(th), tx = -nz, tz = nx, d = 7.2;
    const deskTex = makeBandTexture(1024, 256, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#111827'); gr.addColorStop(1, '#05070c');
      g.fillStyle = gr; g.fillRect(0, 0, w, h); g.fillStyle = '#1f5bd8'; g.fillRect(0, h - 14, w, 6);
      drawLogo(g, 70, 50, 150, { color: '#ffffff' }); sponsorText(g, 'LIVE DESK', w * 0.78, h / 2, 64, 1, '#c8d4e8');
    });
    const deskFace = new THREE.MeshStandardMaterial({ map: deskTex, emissive: 0xffffff, emissiveMap: deskTex, emissiveIntensity: 0.35, roughness: 0.5 });
    const front = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.78, 0.7), [M.black, M.black, M.black, M.black, deskFace, deskFace]);
    front.position.set(nx * d, FLOOR_Y + 0.39, nz * d); front.rotation.y = yawTo(-nx, -nz); front.castShadow = false; root.add(front);
    const topSlab = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.05, 0.9), new THREE.MeshPhysicalMaterial({ color: 0x0c0d10, roughness: 0.15, clearcoat: 1 }));
    topSlab.position.set(nx * (d + 0.05), FLOOR_Y + 0.8, nz * (d + 0.05)); topSlab.rotation.y = front.rotation.y; root.add(topSlab);
    // monitors facing the commentators
    const monScreen = new THREE.MeshBasicMaterial({ map: scTex, color: new THREE.Color(0.9, 0.9, 0.9) });
    desk.monitors = [];
    for (const s of [-1, 1]) {
      const p = [nx * (d - 0.15) + tx * s * 0.75, FLOOR_Y + 1.0, nz * (d - 0.15) + tz * s * 0.75];
      const mg = new THREE.Group(); mg.position.set(...p); mg.rotation.order = 'YXZ'; mg.rotation.y = yawTo(nx, nz); mg.rotation.x = -0.12; root.add(mg);
      const mon = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.34, 0.04), M.housing); mg.add(mon);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.29), monScreen); scr.position.z = 0.025; mg.add(scr);
      // fight mode: on the desk facing the commentators; desk mode: at the desk ends, angled to the show camera
      const q = [nx * (d - 0.1) + tx * s * 1.42, FLOOR_Y + 1.0, nz * (d - 0.1) + tz * s * 1.42];
      desk.monitors.push({ g: mg, fight: { p: p.slice(), ry: yawTo(nx, nz) }, show: { p: q, ry: yawTo(nx, nz) - s * 0.35 } });
      // desk-show seat: cage side of the desk, facing out (the cage behind them)
      desk.showSeats = desk.showSeats || [];
      // (robot 'desk_talk' expects a ~0.48 m seat with the desk edge ~0.3 m in front of the root)
      desk.showSeats.push({ x: nx * (d - 0.66) + tx * s * 0.72, y: FLOOR_Y, z: nz * (d - 0.66) + tz * s * 0.72, yaw: yawTo(nx, nz), cohost: -s });
      const st2 = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.06, 16), M.housing); st2.position.set(desk.showSeats.at(-1).x, FLOOR_Y + 0.46, desk.showSeats.at(-1).z - nz * 0.0); root.add(st2);
      const po2 = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.46, 8), M.metal); po2.position.set(st2.position.x, FLOOR_Y + 0.23, st2.position.z); root.add(po2);
      // seat behind the desk, facing the cage
      desk.seats.push({ x: nx * (d + 0.75) + tx * s * 0.75, y: FLOOR_Y, z: nz * (d + 0.75) + tz * s * 0.75, yaw: yawTo(-nx, -nz) });
      const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.06, 16), M.housing); stool.position.set(desk.seats.at(-1).x, FLOOR_Y + 0.55, desk.seats.at(-1).z); root.add(stool);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.55, 8), M.metal); pole.position.set(stool.position.x, FLOOR_Y + 0.27, stool.position.z); root.add(pole);
    }
    // a warm desk key light (no shadows) so the commentators read
    const dl = new THREE.SpotLight(0xffe2c4, 30, 0, 0.6, 0.8, 2); dl.position.set(nx * (d - 1.5), FLOOR_Y + 3.2, nz * (d - 1.5)); dl.target.position.set(nx * (d + 0.8), FLOOR_Y + 1.1, nz * (d + 0.8));
    root.add(dl, dl.target);
    // desk-show key (off outside desk mode): from the show camera side, soft and warm
    const sk = new THREE.SpotLight(0xfff0e0, 0, 0, 0.55, 0.9, 2); sk.position.set(nx * (d + 2.8) + tx * 2.6, FLOOR_Y + 3.2, nz * (d + 2.8) + tz * 2.6); sk.target.position.set(nx * (d - 0.7), FLOOR_Y + 1.15, nz * (d - 0.7));
    root.add(sk, sk.target); desk.showKey = sk;
    // tall show monitors flanking the desk (desk mode only): the fight graphic
    desk.pylons = new THREE.Group(); desk.pylons.visible = false; root.add(desk.pylons);
    for (const s of [-1, 1]) {
      const px = nx * (d - 0.55) + tx * s * 2.45, pz = nz * (d - 0.55) + tz * s * 2.45;
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.25, 2.3, 0.14), M.black); body.position.set(px, FLOOR_Y + 1.25, pz); body.rotation.y = yawTo(nx, nz) - s * 0.42; desk.pylons.add(body);
      const sc = new THREE.Mesh(new THREE.PlaneGeometry(2.1 * 0.54, 2.1 * 0.54 * 9 / 16), monScreen); sc.position.set(0, 0.5, 0.075); body.add(sc);
      const lg = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.275), new THREE.MeshBasicMaterial({ map: deskTex, color: new THREE.Color(1.2, 1.2, 1.2) })); lg.position.set(0, -0.55, 0.075); body.add(lg);
    }
  }

  // ===== broadcast cameras on tripods (floor level, looking over the apron)
  {
    const body = [], lensG = [], legs = [];
    const spots = [[Math.PI, 6.5], [Math.PI / 2 + 0.3, 6.6], [-Math.PI / 2 - 0.3, 6.6], [-Math.PI / 4 + 0.5, 6.7]];
    for (const [th, r] of spots) {
      const x = Math.cos(th) * r, z = Math.sin(th) * r, ry = yawTo(-x, -z), y = FLOOR_Y + 1.62;
      body.push(place(new THREE.BoxGeometry(0.24, 0.26, 0.5), x, y, z, ry));
      body.push(place(new THREE.BoxGeometry(0.18, 0.14, 0.2), x, y + 0.2, z, ry));
      lensG.push(place(new THREE.CylinderGeometry(0.075, 0.09, 0.32, 14), x - Math.sin(ry) * -0.38, y, z - Math.cos(ry) * -0.38, ry, Math.PI / 2));
      for (let i = 0; i < 3; i++) {
        const a = i * 2.094; const fx = x + Math.cos(a) * 0.45, fz = z + Math.sin(a) * 0.45;
        legs.push([[x, y - 0.18, z], [fx, FLOOR_Y, fz]]);
      }
    }
    root.add(merged(body, M.housing, { cast: false }));
    root.add(merged(lensG, M.black));
    root.add(beamInstances(legs, 0.018, M.metal));
  }

  // ===== stools + buckets for the corners (shown in the break)
  const stools = {};
  for (const [name, [cx, cz]] of Object.entries(CORNERS)) {
    const g = new THREE.Group();
    const l = Math.hypot(cx, cz), ix = cx * (1 - 0.75 / l), iz = cz * (1 - 0.75 / l);
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.07, 18), new THREE.MeshStandardMaterial({ color: name === 'red' ? 0x8f0d1f : 0x153f9c, roughness: 0.5 }));
    seat.position.y = 0.52; g.add(seat);
    for (let i = 0; i < 3; i++) { const a = i * 2.094; const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.54, 6), M.metal); leg.position.set(Math.cos(a) * 0.13, 0.26, Math.sin(a) * 0.13); leg.rotation.set(Math.sin(a) * 0.15, 0, -Math.cos(a) * 0.15); g.add(leg); }
    g.traverse(o => { if (o.isMesh) o.castShadow = true; });
    g.position.set(ix, 0, iz); g.visible = false; root.add(g);
    stools[name] = { group: g, x: ix, z: iz, yaw: yawTo(-ix, -iz) };
  }

  // ===== lights
  const lights = {};
  const key = new THREE.SpotLight(0xfff3e6, 175, 0, 0.6, 0.55, 2);
  key.position.set(0.4, 11.5, 0.6); key.target.position.set(0, 0, 0);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.00025; key.shadow.normalBias = 0.025;
  key.shadow.camera.near = 6; key.shadow.camera.far = 14; key.shadow.radius = 3;
  root.add(key, key.target); lights.key = key;
  const key2 = new THREE.SpotLight(0xe8efff, 70, 0, 0.64, 0.7, 2);
  key2.position.set(-1.2, 11.0, -1.0); key2.target.position.set(0, 0, 0); root.add(key2, key2.target); lights.key2 = key2;
  // broadcast front fill from the hard-cam side + a soft back fill
  const fill = new THREE.SpotLight(0xdde6ff, 260, 0, 0.32, 0.9, 2);
  fill.position.set(-16, 7, 0); fill.target.position.set(0, 1.1, 0); root.add(fill, fill.target); lights.fill = fill;
  const fill2 = new THREE.SpotLight(0xffe9d6, 150, 0, 0.32, 0.9, 2);
  fill2.position.set(16, 7, 2); fill2.target.position.set(0, 1.1, 0); root.add(fill2, fill2.target); lights.fill2 = fill2;
  // coloured rims from the corners
  const rimR = new THREE.DirectionalLight(0xff3344, 1.1); rimR.position.set(-5, 3.0, -9); root.add(rimR); lights.rimR = rimR;
  const rimB = new THREE.DirectionalLight(0x3b7bff, 1.3); rimB.position.set(5, 3.0, 9); root.add(rimB); lights.rimB = rimB;
  const hemi = new THREE.HemisphereLight(0x22304a, 0x040405, 0.5); root.add(hemi); lights.hemi = hemi;
  // walkout follow spot (no shadows)
  const follow = new THREE.SpotLight(0xffffff, 0, 0, 0.14, 0.6, 2);
  follow.position.set(0, 14, -6); root.add(follow, follow.target); lights.follow = follow;
  // walkout: a corner-coloured wash down the aisle + a glow at the tunnel mouth (both off unless the viewer drives them)
  {
    const nx = Math.cos(TUNNEL_THETA), nz = Math.sin(TUNNEL_THETA);
    const aisle = new THREE.SpotLight(0xffffff, 0, 0, 0.42, 0.8, 2);
    aisle.position.set(nx * 6.5, 10.5, nz * 6.5); aisle.target.position.set(nx * 10.5, FLOOR_Y, nz * 10.5);
    root.add(aisle, aisle.target); lights.aisle = aisle;
    const mouth = new THREE.PointLight(0xffffff, 0, 9, 2);
    mouth.position.set(nx * (BOWL.lower.r0 - 0.8), FLOOR_Y + 2.2, nz * (BOWL.lower.r0 - 0.8)); root.add(mouth); lights.mouth = mouth;
  }
  const base = { key: key.intensity, key2: key2.intensity, fill: fill.intensity, fill2: fill2.intensity, rimR: rimR.intensity, rimB: rimB.intensity };

  // ===== environment map for reflections: a dark room with the light box overhead and LED strips
  {
    const envScene = new THREE.Scene(); envScene.background = new THREE.Color(0x020203);
    const box = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 5.7, 5.2), side: THREE.DoubleSide }));
    box.rotation.x = Math.PI / 2; box.position.y = 9; envScene.add(box);
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2;
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(40, 1.2), new THREE.MeshBasicMaterial({ color: k % 2 ? new THREE.Color(0.2, 0.45, 1.6) : new THREE.Color(1.4, 0.18, 0.25), side: THREE.DoubleSide }));
      strip.position.set(Math.sin(a) * 14, 0.5, Math.cos(a) * 14); strip.rotation.y = a; envScene.add(strip);
    }
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(14, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 0.5, 1.0), side: THREE.DoubleSide }));
    scr.position.set(-20, 12, 0); scr.rotation.y = Math.PI / 2; envScene.add(scr);
    const pm = new THREE.PMREMGenerator(renderer);
    const env = pm.fromScene(envScene, 0.02).texture; pm.dispose();
    scene.environment = env; dispose.push(env);
    if ('environmentIntensity' in scene) scene.environmentIntensity = 0.55;
  }

  // ===== API
  let house = 1;
  return {
    group: root, lights, stools, desk, hazeMats, gates,
    /** open the cage door at gate i (0 = the tunnel side) by u 0..1 (swings outward ~100 degrees) */
    setGate(i, u) { const g = gates[i]; if (!g) return; const e = u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u); g.rotation.y = g.userData.ry + g.userData.sx * -1.75 * e; },
    corners: CORNERS,
    setNames(red, blue, phase = '') { drawScreen(scG, 1024, 576, red, blue, phase); scTex.needsUpdate = true; },
    /** house: 1 = full fight lighting, ~0.35 = walkout darkness */
    setHouse(v) { house = v; },
    update(t, dt) {
      for (const f of anim) f(t, dt);
      const k = house;
      key.intensity = base.key * k; key2.intensity = base.key2 * k;
      fill.intensity = base.fill * (0.3 + 0.7 * k); fill2.intensity = base.fill2 * (0.3 + 0.7 * k);
      M.lens.color.setRGB(1, 0.94, 0.84).multiplyScalar(1.2 + 3.8 * k);
      for (const m of hazeMats) m.uniforms.uLevel.value = 0.25 + 0.75 * k;
    },
    dispose() {
      root.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) [].concat(o.material).forEach(m => { m.map?.dispose(); m.dispose(); }); });
      dispose.forEach(d => d.dispose?.());
      scene.remove(root);
    },
  };
}
