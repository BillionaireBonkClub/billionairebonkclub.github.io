// TENNIS-RENDER v2: the robot coach. Built on the SAME robot rig as the players (MMA robot parts: bevelled armour,
// the same materials and finish) so it sits at their quality level, then dressed as staff: a coach jacket in the
// coach's kit colours (front panels, collar, zip piping, sleeve stripes, a COACH crest), optional long coat / vest /
// cardigan / hi-vis, a cap / flat cap / wool hat / headset with boom mic, glasses, scarf, a lanyard stopwatch or
// whistle, and a tablet (or clipboard) held at the chest. Variety from TSIM's coach.look:
//   body  tall | compact | broad | slim  -> robot build + scale (+ a slight older-coach stoop)
//   head  visor | dome | lens | block    -> robot head (visor / dome / mono / bucket)
//   extras                                -> wear + props;  the armour cut (shoulders / chest / forearms) hashes from id
// Original design. Posed by the tennis pose channels (stands, walks, talks with the free hand), pure function of time.
import * as THREE from 'three';
import { createAthlete } from './rig.js';
import { tennisPose } from './strokes.js';
import { rbox, cyl, sph, tor, xf } from '../../render/robot-parts.js';

const HEADS = { visor: 'visor', dome: 'dome', lens: 'mono', block: 'bucket' };
const BODIES = { tall: ['light', 1.05], slim: ['light', 0.99], compact: ['heavy', 0.93], broad: ['heavy', 1.02] };
const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _m = new THREE.Matrix4();

function boneBox(bone, bones) {
  const inv = new THREE.Matrix4().copy(bone.matrixWorld).invert(), bb = new THREE.Box3(), all = new Set(Object.values(bones));
  bone.traverse(o => {
    if (o !== bone && all.has(o)) return;
    if (!o.isMesh) return;
    let p = o.parent; while (p && p !== bone) { if (all.has(p)) return; p = p.parent; }
    o.geometry.computeBoundingBox();
    bb.union(o.geometry.boundingBox.clone().applyMatrix4(_m.multiplyMatrices(inv, o.matrixWorld)));
  });
  return bb;
}

export function createCoach(look = {}) {
  const ex = (look.extras || []).map(x => String(x).toLowerCase());
  const has = (...k) => ex.some(e => k.some(w => e.includes(w)));
  const [build, scale] = BODIES[look.body] || BODIES.broad;
  const jacketC = new THREE.Color(look.primary || '#3a4250'), sec = new THREE.Color(look.secondary || '#e9edf2'), acc = new THREE.Color(look.accent || '#38f2ff');
  // the robot underneath: armour in the coach's second colour (darkened), joints graphite, glow in the accent
  const armour = sec.clone().lerp(new THREE.Color('#2a2e35'), 0.45);
  const ath = createAthlete({ id: look.id || ('coach-' + jacketC.getHexString() + (look.body || '') + (look.head || '')), name: look.name || 'Coach',
    colours: { primary: '#' + armour.getHexString(), secondary: '#2b2f36', accent: '#' + acc.getHexString() },
    head: HEADS[look.head] || 'visor', build, finish: 'matte', hand: 'R', backhand: 2 });
  ath.setRacketVisible(false);
  const { bones, group } = ath;
  group.name = 'coach';
  group.updateMatrixWorld(true);

  const geos = [], mats = [];
  const G = (g) => { geos.push(g); return g; };
  const Mt = (m) => { mats.push(m); return m; };
  const add = (bone, geo, mat, cast = true) => { const o = new THREE.Mesh(G(geo), mat); o.castShadow = cast; bone.add(o); return o; };
  // fabric / trim / glow materials (the robot keeps its own armour materials)
  const fabric = Mt(new THREE.MeshStandardMaterial({ color: jacketC, roughness: 0.72, metalness: 0.05 }));
  const fabricDk = Mt(new THREE.MeshStandardMaterial({ color: jacketC.clone().multiplyScalar(0.62), roughness: 0.8, metalness: 0.05 }));
  const trim = Mt(new THREE.MeshStandardMaterial({ color: sec, roughness: 0.55, metalness: 0.1 }));
  const dark = Mt(new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.35, metalness: 0.6 }));
  const lum = 0.2126 * acc.r + 0.7152 * acc.g + 0.0722 * acc.b;
  const glow = Mt(new THREE.MeshStandardMaterial({ color: acc, emissive: acc, emissiveIntensity: lum > 0.6 ? 0.45 : lum > 0.35 ? 0.8 : 1.3, roughness: 0.4 }));
  const hiVis = has('hi-vis');
  // crest texture: a small COACH badge in the accent colour
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128;
  { const g = cv.getContext('2d'); g.fillStyle = '#' + jacketC.getHexString(); g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#' + acc.getHexString(); g.beginPath(); g.moveTo(64, 8); g.lineTo(116, 30); g.lineTo(104, 96); g.lineTo(64, 122); g.lineTo(24, 96); g.lineTo(12, 30); g.closePath(); g.fill();
    g.fillStyle = '#0b0d12'; g.font = '900 30px Impact, sans-serif'; g.textAlign = 'center'; g.fillText('AI', 64, 62); g.font = '800 22px Impact, sans-serif'; g.fillText('COACH', 64, 92); }
  const crestTex = new THREE.CanvasTexture(cv); crestTex.colorSpace = THREE.SRGBColorSpace;
  const crestM = Mt(new THREE.MeshStandardMaterial({ map: crestTex, roughness: 0.5 }));

  // ---- fit the wear to this robot's armour (bone-local boxes in the rest pose)
  const B = {}; for (const n of ['pelvis', 'spine', 'chest', 'head', 'uarmL', 'uarmR', 'farmL', 'farmR', 'thighL', 'thighR']) B[n] = boneBox(bones[n], bones);
  const kind = has('long coat', 'cardigan', 'coat') ? 'coat' : has('vest', 'apron') ? 'vest' : 'jacket';
  const pad = 0.022;
  // torso: chest + abdomen shells, open front showing the robot core, lapels / collar, zip piping, crest
  {
    const c = B.chest, w = c.max.x - c.min.x + 2 * pad, h = c.max.y - c.min.y + 0.02, d = c.max.z - c.min.z + 2 * pad, cx = (c.max.x + c.min.x) / 2, cy = (c.max.y + c.min.y) / 2, cz = (c.max.z + c.min.z) / 2;
    const fz = c.max.z + pad;                                  // jacket front plane
    add(bones.chest, xf(rbox(w * 0.96, h, d * 0.8, 0.1, 4), cx, cy, cz - d * 0.1), fabric);        // back + sides (padded, rounded)
    for (const sd of [-1, 1]) {                                 // front panels (open centre)
      const pw = w * 0.36;
      const panel = add(bones.chest, xf(rbox(pw, h * 0.98, 0.06, 0.03, 3), cx + sd * (w / 2 - pw / 2), cy, fz - 0.03, 0, sd * 0.1, 0), fabric);
      add(bones.chest, xf(rbox(0.016, h * 0.96, 0.02, 0.006, 1), cx + sd * (w / 2 - pw - 0.002), cy, fz - 0.002, 0, sd * 0.1, 0), hiVis ? trim : glow, false);   // zip piping
      // lapel / collar wings in the trim colour
      add(bones.chest, xf(rbox(0.06, 0.2, 0.02, 0.01, 1), cx + sd * 0.07, c.max.y - 0.12, fz - 0.004, -0.12, sd * 0.12, sd * 0.32), trim);
      if (kind !== 'vest') add(bones.chest, xf(rbox(pw * 0.55, 0.012, 0.03, 0.004, 1), cx + sd * (w / 2 - pw / 2), cy - h * 0.15, fz + 0.002, 0, sd * 0.1, 0), trim, false);   // chest pocket line
    }
    const crest = add(bones.chest, xf(new THREE.PlaneGeometry(0.075, 0.075), cx + 0.13 * w / 0.47, cy + h * 0.12, fz + 0.006, 0, 0.1, 0), crestM, false);
    crest.renderOrder = 1;
    // stand-up collar behind the neck
    add(bones.chest, xf(cyl(0.11, 0.13, 0.07, 18, true), cx, c.max.y + 0.01, cz - 0.03), fabricDk);
    if (hiVis) for (const yy of [0.3, 0.62]) add(bones.chest, xf(rbox(w + 0.004, 0.035, d * 0.72 + 0.004, 0.01, 1), cx, c.min.y + h * yy, cz - d * 0.14), trim, false);
    // abdomen
    const s = B.spine, sw = Math.max(s.max.x - s.min.x, w * 0.8) + 2 * pad, sh = s.max.y - s.min.y + 0.02, sd2 = s.max.z - s.min.z + 2 * pad;
    add(bones.spine, xf(rbox(sw * 0.94, sh, sd2, 0.08, 4), (s.max.x + s.min.x) / 2, (s.max.y + s.min.y) / 2, (s.max.z + s.min.z) / 2 - 0.005), fabric);
    add(bones.spine, xf(rbox(0.016, sh * 0.96, 0.02, 0.006, 1), 0.012, (s.max.y + s.min.y) / 2, s.max.z + pad + 0.002), hiVis ? trim : glow, false);
    // hem / waistband (+ coat tails over the hips)
    const p = B.pelvis, pw2 = p.max.x - p.min.x + 2 * pad, pd = p.max.z - p.min.z + 2 * pad;
    add(bones.pelvis, xf(rbox(pw2, 0.07, pd, 0.03, 2), 0, p.max.y - 0.02, (p.max.z + p.min.z) / 2), kind === 'vest' ? fabric : fabricDk);
    if (kind === 'coat') {
      for (const sd of [-1, 1]) add(bones.pelvis, xf(rbox(pw2 * 0.5, 0.42, 0.05, 0.02, 2), sd * pw2 * 0.25, p.max.y - 0.24, p.max.z + pad, 0.08, 0, sd * 0.06), fabric);
      add(bones.pelvis, xf(rbox(pw2, 0.46, 0.05, 0.02, 2), 0, p.max.y - 0.25, p.min.z - pad, -0.08, 0, 0), fabric);
      for (const sd of [-1, 1]) add(bones.pelvis, xf(rbox(0.05, 0.4, pd * 0.9, 0.02, 2), sd * (pw2 / 2 + 0.005), p.max.y - 0.22, (p.max.z + p.min.z) / 2), fabric);
    }
  }
  // sleeves (jacket / coat): padded upper sleeve + forearm sleeve with a stripe and a glowing cuff
  if (kind !== 'vest') for (const sd of ['L', 'R']) {
    const u = B['uarm' + sd], f = B['farm' + sd];
    const ur = Math.max(u.max.x - u.min.x, u.max.z - u.min.z) / 2 + pad, ul = u.max.y - u.min.y;
    add(bones['uarm' + sd], xf(cyl(ur * 0.98, ur * 0.88, ul * 0.92, 16), (u.max.x + u.min.x) / 2, (u.max.y + u.min.y) / 2 - 0.01, (u.max.z + u.min.z) / 2), fabric);
    add(bones['uarm' + sd], xf(cyl(ur * 1.005, ur * 0.985, 0.03, 16, true), (u.max.x + u.min.x) / 2, u.min.y + ul * 0.55, (u.max.z + u.min.z) / 2), trim, false);
    const fr = Math.max(f.max.x - f.min.x, f.max.z - f.min.z) / 2 + pad * 0.6, fl = (f.max.y - f.min.y) * 0.72;
    add(bones['farm' + sd], xf(cyl(fr, fr * 0.92, fl, 14), (f.max.x + f.min.x) / 2, f.max.y - fl / 2 - 0.01, (f.max.z + f.min.z) / 2), fabric);
    add(bones['farm' + sd], xf(tor(fr * 0.93, 0.011, 6, 18), (f.max.x + f.min.x) / 2, f.max.y - fl - 0.01, (f.max.z + f.min.z) / 2, Math.PI / 2), glow, false);
  }
  // ---- head wear
  const hb = B.head, hw = (hb.max.x - hb.min.x) / 2, hcx = (hb.max.x + hb.min.x) / 2, hcz = (hb.max.z + hb.min.z) / 2, top = hb.max.y, hh = hb.max.y - hb.min.y;
  const hdW = Math.max(hw, (hb.max.z - hb.min.z) / 2) * 0.92, crown = hb.min.y + hh * 0.7;
  const wantHat = has('wool hat', 'beanie'), wantCap = has('cap') || (!wantHat && !has('headset', 'headphones') && look.head !== 'dome');
  if (wantHat) {
    add(bones.head, xf(new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), hcx, crown - 0.03, hcz, 0, 0, 0, hdW * 1.1, hh * 0.5, hdW * 1.1), fabric);
    add(bones.head, xf(cyl(hdW * 1.12, hdW * 1.12, 0.06, 20, true), hcx, crown - 0.03, hcz), trim);
    add(bones.head, xf(sph(0.04, 10, 8), hcx, crown - 0.03 + hh * 0.5, hcz), trim, false);
  } else if (wantCap) {
    const flat = has('flat cap');
    add(bones.head, xf(new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), hcx, crown, hcz - 0.005, 0, 0, 0, hdW * 1.08, hh * (flat ? 0.2 : 0.34), hdW * 1.08), fabric);
    add(bones.head, xf(cyl(hdW * 0.9, hdW * 0.9, 0.014, 20, false, 0), hcx, crown + 0.004, hcz + hdW * 0.75, -0.12, 0, 0, 1, 1, flat ? 0.5 : 0.75), flat ? fabric : trim);
    add(bones.head, xf(sph(0.018, 8, 6), hcx, crown + hh * (flat ? 0.2 : 0.34), hcz - 0.005), trim, false);
  }
  if (has('headset', 'headphones', 'radio') || (!wantHat && !wantCap && !ex.length) || look.head === 'dome' && !wantHat) {
    const cupX = hw + 0.018, cy = hb.min.y + hh * 0.48;
    add(bones.head, xf(tor(cupX, 0.012, 6, 24, Math.PI), hcx, cy, hcz, 0, 0, 0, 1, (top - cy + 0.03) / cupX, 1), dark);
    for (const sd of [-1, 1]) {
      add(bones.head, xf(cyl(0.05, 0.05, 0.04, 16), hcx + sd * cupX, cy, hcz, 0, 0, Math.PI / 2), dark);
      add(bones.head, xf(tor(0.04, 0.007, 6, 16), hcx + sd * (cupX + 0.021), cy, hcz, 0, Math.PI / 2, 0), glow, false);
    }
    if (!has('headphones')) {        // boom mic to the mouth
      const L = Math.hypot(0.1, hb.max.z - hcz) + 0.02;
      const boom = add(bones.head, cyl(0.007, 0.007, L, 6), dark);
      boom.position.set(hcx - cupX + 0.01, cy - 0.05, hcz + (hb.max.z - hcz) / 2); boom.rotation.set(Math.PI / 2 - 0.35, 0, 0.3);
      add(bones.head, xf(sph(0.016, 8, 6), hcx - cupX * 0.55, cy - 0.085, hb.max.z + 0.01), glow, false);
    }
  }
  if (has('glasses', 'sunglasses')) {
    const gy = hb.min.y + hh * 0.58, gz = hb.max.z + 0.008, sun = has('sunglasses');
    for (const sd of [-1, 1]) add(bones.head, xf(rbox(hw * 0.62, 0.045, 0.012, 0.01, 1), hcx + sd * hw * 0.38, gy, gz), sun ? dark : glow, false);
    add(bones.head, xf(rbox(hw * 1.9, 0.01, 0.012, 0.004, 1), hcx, gy + 0.012, gz), dark, false);
  }
  // ---- scarf / shawl, lanyard + stopwatch / whistle
  const c = B.chest;
  if (has('scarf', 'shawl')) {
    add(bones.chest, xf(tor(0.13, 0.045, 10, 24), 0, c.max.y + 0.0, (c.max.z + c.min.z) / 2 + 0.01, Math.PI / 2 + 0.15, 0, 0, 1.15, 1, 0.9), trim);
    add(bones.chest, xf(rbox(0.07, 0.24, 0.035, 0.015, 2), 0.06, c.max.y - 0.13, c.max.z + pad + 0.02, -0.08, 0, 0.08), trim);
  }
  if (has('stopwatch', 'whistle')) {
    add(bones.chest, xf(tor(0.12, 0.005, 4, 20, Math.PI), 0, c.max.y - 0.01, c.max.z + pad - 0.03, Math.PI / 2 + 0.6, 0, Math.PI, 1, 1.6, 1), dark, false);
    if (has('stopwatch')) add(bones.chest, xf(cyl(0.032, 0.032, 0.014, 16), 0, c.max.y - 0.17, c.max.z + pad + 0.012, Math.PI / 2), glow, false);
    else add(bones.chest, xf(cyl(0.014, 0.018, 0.06, 10), 0, c.max.y - 0.17, c.max.z + pad + 0.012, 0, 0, Math.PI / 2), trim, false);
  }
  // ---- tablet (or clipboard) held in the right hand, placed in world space each frame
  const paper = has('clipboard', 'notebook');
  const tcv = document.createElement('canvas'); tcv.width = 128; tcv.height = 96;
  { const g = tcv.getContext('2d');
    if (paper) { g.fillStyle = '#f1efe6'; g.fillRect(0, 0, 128, 96); g.strokeStyle = '#8a8f99'; g.lineWidth = 2; for (let y = 22; y < 90; y += 10) { g.beginPath(); g.moveTo(10, y); g.lineTo(118, y); g.stroke(); } g.strokeStyle = '#' + acc.getHexString(); g.lineWidth = 3; g.strokeRect(70, 30, 40, 50); }
    else { g.fillStyle = '#0d2a35'; g.fillRect(0, 0, 128, 96); g.strokeStyle = '#e9f3f2'; g.lineWidth = 2; g.strokeRect(14, 10, 100, 76); g.beginPath(); g.moveTo(14, 48); g.lineTo(114, 48); g.moveTo(64, 26); g.lineTo(64, 70); g.moveTo(14, 26); g.lineTo(114, 26); g.moveTo(14, 70); g.lineTo(114, 70); g.stroke();
      g.strokeStyle = '#' + acc.getHexString(); g.lineWidth = 3; g.beginPath(); g.moveTo(40, 80); g.quadraticCurveTo(70, 50, 100, 18); g.stroke(); g.fillStyle = '#f2b705'; g.beginPath(); g.arc(100, 18, 5, 0, 7); g.fill(); } }
  const tabTex = new THREE.CanvasTexture(tcv); tabTex.colorSpace = THREE.SRGBColorSpace;
  const scrM = Mt(new THREE.MeshStandardMaterial({ map: tabTex, roughness: 0.3, emissive: 0xffffff, emissiveMap: tabTex, emissiveIntensity: paper ? 0.05 : 0.7 }));
  const tablet = new THREE.Group(); tablet.name = 'tablet'; group.add(tablet);
  { const body = new THREE.Mesh(G(rbox(paper ? 0.23 : 0.27, paper ? 0.3 : 0.2, 0.014, 0.008, 2)), paper ? Mt(new THREE.MeshStandardMaterial({ color: 0x8a6a45, roughness: 0.7 })) : dark); body.castShadow = true; tablet.add(body);
    const scr = new THREE.Mesh(G(new THREE.PlaneGeometry(paper ? 0.2 : 0.245, paper ? 0.26 : 0.175)), scrM); scr.position.z = 0.0075; tablet.add(scr);
    if (paper) { const clip = new THREE.Mesh(G(rbox(0.08, 0.03, 0.02, 0.006, 1)), trim); clip.position.set(0, 0.145, 0.01); tablet.add(clip); }
    else { const logo = new THREE.Mesh(G(new THREE.CircleGeometry(0.022, 16)), glow); logo.position.z = -0.0075; logo.rotation.y = Math.PI; tablet.add(logo); } }

  group.scale.setScalar(scale);
  const S = ath.S * scale;
  const standY = (ath.dims.thigh + ath.dims.shin) * 0.985 + 0.16;
  const coach = {
    group, bones, S, ath, look, lefty: false, backhand2: true,
    height: 1.75 * scale,
    headPos(out = new THREE.Vector3()) { return bones.head.getWorldPosition(out); },
    /** t: seconds; talk 0..1; o.look = tennis look param (scenes.lookAt), o.move = { lz, speed, dist } (walking) */
    update(t, talk = 0, o = {}) {
      const mv = o.move, walking = mv && mv.speed > 0.05;
      const RH = [-0.12 + 0.01 * Math.sin(t * 0.9), 1.1 + 0.012 * Math.sin(t * 1.3), 0.32];
      const P = tennisPose({ t, act: walking ? 'walk' : 'idle', move: mv || null, talk, look: o.look || null, hold: { RH, RHn: [0.2, 0.9, 0.4], RHp: [-0.7, -1, -0.2] }, bh2: true, lefty: false, S });
      // older coach: a touch of stoop, weight back on the heels
      P.ch = [P.ch[0] + 0.07, P.ch[1], P.ch[2]]; P.sp = [P.sp[0] + 0.03, P.sp[1], P.sp[2]];
      if (!walking) { P.pel = [P.pel[0], standY + 0.004 * Math.sin(t * 1.1), P.pel[2]]; P.LF = [0.15, 0.085, 0.02]; P.RF = [-0.15, 0.085, -0.03]; }
      ath.applyPose(P);
      // tablet: in the right hand, screen tilted up toward the coach's face
      bones.handR.getWorldPosition(_v);
      group.getWorldQuaternion(_q);
      tablet.parent.worldToLocal(_v);
      tablet.position.copy(_v).add(new THREE.Vector3(0.03, 0.03, 0.07).multiplyScalar(1 / scale));
      tablet.quaternion.setFromEuler(_e.set(-1.35 - 0.1 * talk * Math.sin(t * 2.1), 0.15, 0));
    },
    setVisible(v) { group.visible = v; },
    dispose() { group.removeFromParent(); for (const g of geos) g.dispose(); for (const m of mats) m.dispose(); crestTex.dispose(); tabTex.dispose(); ath.dispose(); },
  };
  return coach;
}

/** a hand-held interview microphone with an AI SPORTS flag (cube), along +Y from the grip */
export function createMic() {
  const g = new THREE.Group(); g.name = 'mic';
  const dark = new THREE.MeshStandardMaterial({ color: 0x141619, metalness: 0.5, roughness: 0.4 });
  const mesh = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 0.8, roughness: 0.35 });
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128;
  { const c = cv.getContext('2d'); c.fillStyle = '#0b0d12'; c.fillRect(0, 0, 128, 128); c.fillStyle = '#f2b705'; c.fillRect(0, 0, 128, 10); c.fillRect(0, 118, 128, 10);
    c.textAlign = 'center'; c.fillStyle = '#f2b705'; c.font = '900 50px Impact, sans-serif'; c.fillText('AI', 64, 62); c.fillStyle = '#fff'; c.font = '800 30px Impact, sans-serif'; c.fillText('SPORTS', 64, 100); }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const flagM = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 });
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.013, 0.2, 10), dark); handle.position.y = 0.07; g.add(handle);
  const flag = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.06, 0.075), flagM); flag.position.y = 0.17; g.add(flag);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.034, 14, 10), mesh); head.position.y = 0.225; g.add(head);
  return { group: g, dispose() { g.removeFromParent(); g.traverse(o => o.geometry?.dispose()); dark.dispose(); mesh.dispose(); flagM.dispose(); tex.dispose(); } };
}
