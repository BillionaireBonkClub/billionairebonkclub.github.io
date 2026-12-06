// Fighter portraits: a stylised SVG robot bust in the fighter's colours (always available), upgraded to a
// real render of the robot (createRobot from js/render/robot.js) in an offscreen renderer when that exists.
import { api } from './api.js';

let uid = 0;
export function portraitSVG(f, { corner = null } = {}) {
  const L = f.look || {}, p = L.primary || '#888', s = L.secondary || '#222', a = L.accent || '#2be4ff';
  const u = 'pt' + (++uid);
  const chrome = L.finish === 'chrome', gloss = L.finish === 'gloss' || chrome, carbon = L.finish === 'carbon';
  const heavy = L.build === 'heavy', light = L.build === 'light';
  const sw = heavy ? 1.12 : light ? 0.9 : 1;
  const bgc = corner === 1 ? '#0d2a66' : corner === 0 ? '#5a0d18' : '#0d1834';
  let head = '';
  const shell = `url(#${u}shell)`;
  switch (L.head) {
    case 'dome':
      head = `<ellipse cx="100" cy="84" rx="42" ry="44" fill="${shell}"/><path d="M62 84 Q100 70 138 84 L136 100 Q100 90 64 100 Z" fill="${s}"/>
      ${[0, 1, 2, 3, 4].map(i => `<circle cx="${74 + i * 13}" cy="${91 - Math.abs(i - 2) * 1.5}" r="4" fill="${a}" filter="url(#${u}g)"/>`).join('')}`; break;
    case 'mono':
      head = `<path d="M60 70 Q60 38 100 38 Q140 38 140 70 L136 112 Q100 126 64 112 Z" fill="${shell}"/><circle cx="100" cy="82" r="17" fill="${s}"/><circle cx="100" cy="82" r="10" fill="${a}" filter="url(#${u}g)"/><circle cx="96" cy="78" r="3" fill="#fff" opacity=".8"/>
      <rect x="70" y="104" width="60" height="6" rx="3" fill="${s}"/>`; break;
    case 'crest':
      head = `<path d="M100 18 L112 46 L100 42 L88 46 Z" fill="${a}" opacity=".9"/><path d="M62 72 Q62 42 100 40 Q138 42 138 72 L132 110 Q100 124 68 110 Z" fill="${shell}"/>
      <path d="M68 80 L100 94 L132 80 L128 90 L100 104 L72 90 Z" fill="${a}" filter="url(#${u}g)"/><path d="M100 40 L100 70" stroke="${s}" stroke-width="5"/>`; break;
    case 'skull':
      head = `<path d="M60 66 Q60 36 100 36 Q140 36 140 66 L138 96 L126 120 L74 120 L62 96 Z" fill="${shell}"/><path d="M70 74 L92 76 L90 92 L72 90 Z M130 74 L108 76 L110 92 L128 90 Z" fill="${s}"/>
      <circle cx="82" cy="83" r="5" fill="${a}" filter="url(#${u}g)"/><circle cx="118" cy="83" r="5" fill="${a}" filter="url(#${u}g)"/><path d="M84 106 h32 M88 106 v8 M96 106 v9 M104 106 v9 M112 106 v8" stroke="${s}" stroke-width="3"/>`; break;
    case 'horned':
      head = `<path d="M66 60 Q40 50 36 22 Q56 40 76 48 Z M134 60 Q160 50 164 22 Q144 40 124 48 Z" fill="${s}" stroke="${a}" stroke-width="1.5"/>
      <path d="M62 70 Q62 40 100 40 Q138 40 138 70 L134 108 Q100 124 66 108 Z" fill="${shell}"/><path d="M70 80 L94 86 L92 94 L70 90 Z M130 80 L106 86 L108 94 L130 90 Z" fill="${a}" filter="url(#${u}g)"/>`; break;
    default: // visor
      head = `<path d="M62 74 Q62 40 100 40 Q138 40 138 74 L134 108 Q100 124 66 108 Z" fill="${shell}"/><path d="M64 74 Q100 64 136 74 L134 94 Q100 86 66 94 Z" fill="${s}"/>
      <path d="M70 78 Q100 70 130 78 L129 88 Q100 81 71 88 Z" fill="${a}" filter="url(#${u}g)"/>`;
  }
  const decal = L.decal === 'stripes' ? `<path d="M${100 - 70 * sw} 168 l20 -14 h8 l-20 14 Z M${100 - 58 * sw} 168 l20 -14 h8 l-20 14 Z" fill="${a}" opacity=".85"/>`
    : L.decal === 'number' ? `<text x="${100 + 48 * sw}" y="190" font-family="Impact, sans-serif" font-size="26" fill="${a}" text-anchor="middle" opacity=".9">${L.number ?? ''}</text>`
    : L.decal === 'flames' ? `<path d="M${100 - 66 * sw} 196 q6 -22 14 -18 q-2 -12 10 -16 q-2 10 6 14 q6 -6 4 -14 q12 10 6 34 Z" fill="${a}" opacity=".7"/>`
    : L.decal === 'circuit' ? `<path d="M${100 + 30 * sw} 160 v14 h16 v12 M${100 + 40 * sw} 160 v8 h18" stroke="${a}" stroke-width="2" fill="none" opacity=".85"/><circle cx="${100 + 46 * sw}" cy="186" r="2.5" fill="${a}"/>` : '';
  return `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" class="portrait-svg">
  <defs>
    <radialGradient id="${u}bg" cx=".5" cy=".35" r=".8"><stop offset="0" stop-color="${bgc}"/><stop offset="1" stop-color="#03060f"/></radialGradient>
    <linearGradient id="${u}shell" x1="0" y1="0" x2=".3" y2="1">
      <stop offset="0" stop-color="${chrome ? '#ffffff' : mix(p, '#ffffff', gloss ? 0.45 : 0.15)}"/>
      <stop offset="${chrome ? .45 : .5}" stop-color="${p}"/>
      ${chrome ? `<stop offset=".52" stop-color="${mix(p, '#000', .55)}"/><stop offset=".7" stop-color="${mix(p, '#fff', .3)}"/>` : ''}
      <stop offset="1" stop-color="${mix(p, '#000000', 0.55)}"/>
    </linearGradient>
    <linearGradient id="${u}body" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${mix(p, '#000', .1)}"/><stop offset="1" stop-color="${mix(p, '#000', .75)}"/></linearGradient>
    <pattern id="${u}cf" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="${s}"/><rect width="3" height="6" fill="${mix(s, '#fff', .08)}"/></pattern>
    <filter id="${u}g" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs>
  <rect width="200" height="200" fill="url(#${u}bg)"/>
  <circle cx="100" cy="86" r="70" fill="${a}" opacity=".08"/>
  <g transform="translate(100 0) scale(${sw} 1) translate(-100 0)">
    <path d="M18 200 Q22 150 58 140 L142 140 Q178 150 182 200 Z" fill="url(#${u}body)"/>
    <path d="M30 200 Q34 158 64 150 L136 150 Q166 158 170 200 Z" fill="${carbon ? `url(#${u}cf)` : s}" opacity=".95"/>
    <path d="M40 150 Q36 140 54 134 L76 132 L70 152 Z M160 150 Q164 140 146 134 L124 132 L130 152 Z" fill="url(#${u}shell)"/>
    <path d="M86 150 L100 176 L114 150" stroke="${a}" stroke-width="3" fill="none" filter="url(#${u}g)" opacity=".9"/>
    <rect x="86" y="114" width="28" height="26" rx="4" fill="${s}"/><path d="M90 120 h20 M90 126 h20 M90 132 h20" stroke="${mix(s, '#fff', .25)}" stroke-width="2"/>
  </g>
  ${decal}
  ${head}
  ${gloss ? `<path d="M74 52 Q90 42 110 44" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".55" fill="none"/>` : ''}
</svg>`;
}
function mix(a, b, t) {
  const pa = hex(a), pb = hex(b);
  return '#' + pa.map((v, i) => Math.round(v + (pb[i] - v) * t).toString(16).padStart(2, '0')).join('');
}
function hex(c) { c = String(c).replace('#', ''); if (c.length === 3) c = c.split('').map(x => x + x).join(''); const n = parseInt(c, 16) || 0; return [n >> 16 & 255, n >> 8 & 255, n & 255]; }

/* ------------------------------ real robot snapshots ------------------------------ */
const cache = new Map();
let three = null, renderer = null, chain = Promise.resolve(), failed = false;
export function robotPortrait(f) {
  if (!api.createRobot || failed) return Promise.resolve(null);
  if (cache.has(f.id)) return cache.get(f.id);
  const p = chain = chain.then(() => snap(f)).catch((e) => { console.warn('[portrait] robot snapshot failed', e?.message); failed = true; return null; });
  cache.set(f.id, p);
  return p;
}
async function snap(f) {
  three = three || await import('three');
  const THREE = three;
  const W = 360, H = 360;
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setSize(W, H, false); renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
  }
  const scene = new THREE.Scene();
  const L = f.look || {};
  scene.add(new THREE.HemisphereLight(0x9fc4ff, 0x10131c, 0.9));
  const key = new THREE.DirectionalLight(0xffffff, 3.2); key.position.set(2, 4, 4); scene.add(key);
  const rim = new THREE.DirectionalLight(new THREE.Color(L.accent || '#2be4ff'), 2.4); rim.position.set(-3, 2, -3); scene.add(rim);
  const fill = new THREE.DirectionalLight(0x6688ff, 0.8); fill.position.set(-4, 1, 3); scene.add(fill);
  // a simple environment for metals
  try { const { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js'); const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; } catch {}
  const robot = api.createRobot(L, { lod: 'high' });
  scene.add(robot.group);
  const sample = { time: 0.6, pos: 'stand', stance: f.stance || 'orthodox', move: { fwd: 0, side: 0 }, action: null, react: null, guard: 0.95, fatigue: 0, damage: 0, wobble: 0, partnerDist: 2 };
  try { robot.pose(sample); } catch {}
  robot.group.rotation.y = -0.38;
  robot.group.updateMatrixWorld(true);
  const head = new THREE.Vector3(0, 1.65, 0), chest = new THREE.Vector3(0, 1.3, 0);
  try { robot.getJointWorld('head', head); robot.getJointWorld('chest', chest); } catch {}
  const cam = new THREE.PerspectiveCamera(28, W / H, 0.05, 50);
  const target = new THREE.Vector3().lerpVectors(head, chest, 0.5);
  cam.position.set(target.x + 0.45, target.y + 0.1, target.z + 1.55);
  cam.lookAt(target);
  renderer.setClearColor(0x000000, 0);
  renderer.render(scene, cam);
  const url = renderer.domElement.toDataURL('image/png');
  try { robot.dispose(); } catch {}
  scene.environment?.dispose?.();
  return url;
}

/** Render a portrait element; upgrades to the robot render when available. */
export function portraitEl(f, cls = '', corner = null) {
  const wrap = document.createElement('div');
  wrap.className = 'portrait ' + cls;
  wrap.style.setProperty('--pc', f.look?.primary || '#888'); wrap.style.setProperty('--pa', f.look?.accent || '#2be4ff');
  wrap.innerHTML = portraitSVG(f, { corner });
  robotPortrait(f).then(url => {
    if (!url) return;
    const img = new Image(); img.src = url; img.alt = f.name; img.className = 'portrait-img';
    img.onload = () => { wrap.classList.add('has-img'); wrap.append(img); };
  });
  return wrap;
}
