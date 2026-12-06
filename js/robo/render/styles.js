// ROBO ARENA render: per-robot visual identity. The sim gives box-ish colliders; this file turns each robot into its
// own silhouette: sculpted hull lofts, shaped/tilted armour, top treatments and a "signature" kit of non-colliding
// dressing (fins, stacks, tanks, rams, cages, cable runs). Builder frame: +x forward, +y up, +z right, metres.
// Unknown robots fall back to an archetype/mesh-driven style, so new roster entries still look designed.
import * as THREE from 'three';
import { boxGeo, cylGeo, extrudeProfile, mat4, loftGeo, hullSection } from './geo.js';

// race numbers (stable per robot; roster order)
const NUM = { gasfee: 7, liquidator: 100, coldwallet: 24, sendit: 1, bagholder: 69, hardfork: 2, doublespend: 22, burnaddress: 0, frontrunner: 3, flashcrash: 13, sybil: 33, bearmarket: 99 };
export function raceNumber(robot) { return NUM[robot?.id] ?? ((robot?.idx ?? 0) + 1); }

/**
 * hull keyframes [xFrac, yBottomFrac, yTopFrac, halfWidthFrac, topK] (fractions of L, H, frame half-width).
 * side: outline of the side armour (x,y in -0.5..0.5) ; tilt: inward lean of side armour (rad);
 * top: 'ridge' | 'pyramid' | 'dome' | 'vault' | 'louvres' | 'deck' | 'hump' ; rise: top relief height (m)
 */
const HULLS = {
  box: [[-0.5, -0.5, 0.25, 0.9, 0.8], [-0.42, -0.5, 0.5, 1, 0.84], [0.34, -0.5, 0.5, 1, 0.84], [0.5, -0.5, 0.12, 0.92, 0.8]],
  wedge: [[-0.5, -0.5, 0.36, 0.94, 0.8], [-0.4, -0.5, 0.5, 1, 0.82], [0.0, -0.5, 0.5, 1, 0.82], [0.5, -0.5, -0.34, 1, 0.95]],
  hex: [[-0.5, -0.3, 0.3, 0.84, 0.66], [-0.36, -0.5, 0.5, 1, 0.66], [0.36, -0.5, 0.5, 1, 0.66], [0.5, -0.3, 0.3, 0.84, 0.66]],
  low: [[-0.5, -0.5, 0.25, 0.9, 0.8], [-0.34, -0.5, 0.5, 1, 0.8], [0.08, -0.5, 0.5, 1, 0.8], [0.5, -0.5, -0.38, 0.97, 0.95]],
  dome: [[-0.5, -0.36, 0.2, 0.7, 0.6], [-0.3, -0.5, 0.5, 1, 0.7], [0.3, -0.5, 0.5, 1, 0.7], [0.5, -0.36, 0.2, 0.7, 0.6]],
  tank: [[-0.5, -0.22, 0.3, 0.92, 0.84], [-0.38, -0.5, 0.5, 1, 0.84], [0.2, -0.5, 0.5, 1, 0.84], [0.5, -0.28, -0.12, 0.94, 0.9]],
  // toll wedge: tall at the back (booth), dropping low to the drum
  toll: [[-0.5, -0.5, 0.42, 0.92, 0.8], [-0.36, -0.5, 0.5, 1, 0.8], [0.1, -0.5, 0.44, 1, 0.8], [0.5, -0.5, -0.1, 0.94, 0.86]],
  // launch ramp: long knife-low nose, climbing all the way to the rear
  ramp: [[-0.5, -0.5, 0.5, 0.94, 0.86], [-0.3, -0.5, 0.42, 1, 0.86], [0.1, -0.5, 0.12, 1, 0.9], [0.5, -0.5, -0.42, 0.98, 0.96]],
  // arrow head: narrow pointed nose in plan, full width at the barbs
  arrow: [[-0.5, -0.5, 0.2, 0.86, 0.8], [-0.3, -0.5, 0.5, 1, 0.8], [0.12, -0.5, 0.42, 0.9, 0.8], [0.5, -0.5, -0.36, 0.42, 0.9]],
  pod: [[-0.5, -0.4, 0.2, 0.78, 0.66], [-0.28, -0.5, 0.5, 1, 0.74], [0.3, -0.5, 0.5, 1, 0.74], [0.5, -0.4, 0.06, 0.72, 0.6]],
};
const MESH_HULL = { box: 'box', wedge_box: 'wedge', dome: 'dome', hex: 'hex', low_wedge: 'low', tank_hull: 'tank', pod: 'pod' };

// side armour outlines (x along length, y up; both -0.5..0.5 of the plate)
const SIDES = {
  rect: [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]],
  swept: [[-0.5, -0.5], [0.5, -0.5], [0.5, -0.05], [0.18, 0.5], [-0.44, 0.5], [-0.5, 0.3]],
  wedge: [[-0.5, -0.5], [0.5, -0.5], [0.5, -0.32], [-0.1, 0.5], [-0.5, 0.5]],
  arrow: [[-0.5, -0.5], [0.5, -0.5], [0.5, -0.36], [0.05, 0.42], [-0.3, 0.5], [-0.5, 0.25]],
  hump: [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.05], [0.3, 0.5], [-0.2, 0.5], [-0.5, 0.1]],
  hex: [[-0.5, -0.2], [-0.4, -0.5], [0.4, -0.5], [0.5, -0.2], [0.5, 0.2], [0.4, 0.5], [-0.4, 0.5], [-0.5, 0.2]],
  bolt: [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.1], [0.32, 0.5], [0.12, 0.18], [-0.08, 0.5], [-0.5, 0.5]],
  tank: [[-0.5, -0.2], [-0.42, -0.5], [0.42, -0.5], [0.5, -0.2], [0.42, 0.5], [-0.45, 0.5]],
};

export const STYLES = {
  gasfee: { hull: 'toll', side: 'swept', tilt: 0.16, top: 'slots', rise: 0.05, cutouts: 0, grime: 0.06, fin: 'toll', sig: sigGasFee },
  liquidator: { hull: 'low', side: 'arrow', tilt: 0.3, top: 'ridge', rise: 0.03, grime: 0.04, sig: sigLiquidator },
  coldwallet: { hull: 'dome', side: 'rect', tilt: 0, top: 'vault', rise: 0.02, grime: 0.02, sig: sigColdWallet },
  sendit: { hull: 'ramp', side: 'wedge', tilt: 0.22, top: 'deck', rise: 0.01, grime: 0.05, fin: 'rocket', sig: sigSendIt },
  bagholder: { hull: 'box', side: 'hump', tilt: 0.12, top: 'hump', rise: 0.06, grime: 0.08, sig: sigBagHolder },
  hardfork: { hull: 'box', side: 'hex', tilt: 0.05, top: 'deck', rise: 0.01, cutouts: 3, grime: 0.09, chain: true, front: 'split', sig: sigHardFork },
  doublespend: { hull: 'hex', side: 'hex', tilt: 0.2, top: 'pyramid', rise: 0.05, grime: 0.05, sig: sigDoubleSpend },
  burnaddress: { hull: 'box', side: 'swept', tilt: 0.1, top: 'deck', rise: 0.01, grime: 0.28, sig: sigBurnAddress },
  frontrunner: { hull: 'arrow', side: 'arrow', tilt: 0.36, top: 'arrow', rise: 0.03, grime: 0.03, sig: sigFrontRunner },
  flashcrash: { hull: 'box', side: 'bolt', tilt: 0.18, top: 'pyramid', rise: 0.045, grime: 0.05, sig: sigFlashCrash },
  sybil: { hull: 'pod', side: 'hump', tilt: 0.25, top: 'dome', rise: 0.07, grime: 0.04, sig: sigSybil },
  bearmarket: { hull: 'tank', side: 'tank', tilt: 0.3, top: 'ridge', rise: 0.03, grime: 0.18, sig: sigBearMarket },
};
const BY_ARCH = { drum: 'gasfee', hbar: 'liquidator', shell: 'coldwallet', flipper: 'sendit', crusher: 'bagholder', hammer: 'hardfork', sidesaws: 'doublespend', clamp: 'burnaddress', wedge: 'frontrunner', vdisc: 'flashcrash', multibot: 'sybil', tank: 'bearmarket' };

export function styleFor(robot, chassisMesh) {
  if (robot && STYLES[robot.id]) return STYLES[robot.id];
  const base = STYLES[BY_ARCH[robot?.archetype]] || STYLES.hardfork;
  return { ...base, hull: MESH_HULL[chassisMesh] || base.hull, sig: base.sig };
}
export function hullKeys(style, mesh) { return HULLS[style.hull] || HULLS[MESH_HULL[mesh]] || HULLS.box; }
export function sideOutline(style) { return SIDES[style.side] || SIDES.rect; }

// ------------------------------------------------------------------ signature dressing helpers
const partOf = (robot, pid) => (robot?.parts || []).find(q => q.pid === pid);
const T = (x, y, z, rx = 0, ry = 0, rz = 0) => mat4(x, y, z, rx, ry, rz);
function fin(b, slot, pts, thick, x, y, z, ry = 0, rx = 0) { b.add(slot, extrudeProfile(pts, thick, 0.003), T(x, y, z, rx, ry, 0)); }
function stack(b, x, y, z, h, r = 0.028, bend = 0) {
  b.add('dark', cylGeo(r, r * 1.1, h, 12), T(x, y + h / 2, z));
  b.add('steel', cylGeo(r * 1.25, r * 1.25, 0.02, 12), T(x, y + 0.02, z));
  b.add('black', cylGeo(r * 0.95, r * 0.95, 0.04, 12), T(x - bend * 0.5, y + h + 0.01, z, 0, 0, bend));
  b.add('steel', cylGeo(r * 1.15, r * 1.15, 0.015, 12), T(x, y + h * 0.6, z));
}
function bottle(b, slot, x, y, z, len, r, axis = 'x') {
  const rot = axis === 'x' ? [0, 0, Math.PI / 2] : axis === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, 0];
  b.add(slot, cylGeo(r, r, len, 16), T(x, y, z, ...rot));
  const o = len / 2;
  const off = axis === 'x' ? [o, 0, 0] : axis === 'z' ? [0, 0, o] : [0, o, 0];
  b.sphere(slot, r, x + off[0], y + off[1], z + off[2], 12);
  b.sphere(slot, r, x - off[0], y - off[1], z - off[2], 12);
  b.add('brass', cylGeo(r * 0.25, r * 0.25, r * 0.9, 8), T(x + off[0] * 1.25, y + off[1] * 1.25, z + off[2] * 1.25, ...rot));
  // strap clamps
  for (const f of [-0.3, 0.3]) b.add('dark', cylGeo(r * 1.06, r * 1.06, 0.018, 16), T(x + off[0] * f * 2, y + off[1] * f * 2, z + off[2] * f * 2, ...rot));
}
function cable(b, slot, pts, r = 0.008) { b.tube(slot, pts, r, 18); }
function cage(b, slot, pts, r = 0.014) { for (let i = 0; i + 1 < pts.length; i++) b.tube(slot, [pts[i], pts[i + 1]], r, 1); }
function spikeRow(b, x0, x1, y, z, n, len, dir = [0, 1, 0]) {
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...dir).normalize());
  for (let i = 0; i < n; i++) {
    const x = x0 + (x1 - x0) * (n === 1 ? 0.5 : i / (n - 1));
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1)).multiply(new THREE.Matrix4().makeTranslation(0, len / 2, 0));
    b.add('chrome', cylGeo(0.002, len * 0.22, len, 7), m);
  }
}
function gauge(b, x, y, z, r = 0.03, face = 'y') {
  const rot = face === 'y' ? [0, 0, 0] : face === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, Math.PI / 2];
  b.add('chrome', cylGeo(r, r, 0.012, 16), T(x, y, z, ...rot));
  b.add('accent', cylGeo(r * 0.82, r * 0.82, 0.014, 16), T(x, y, z, ...rot));
  b.add('black', cylGeo(r * 0.1, r * 0.1, 0.02, 6), T(x, y, z, ...rot));
}

// ------------------------------------------------------------------ the 12 signatures (c: { L, H, W, FW, top, R })
function sigGasFee(b, c) {
  const { L, H, W, top, robot } = c;
  const dr = partOf(robot, 'drum'), dx = dr ? dr.pos[2] : L * 0.63, dy = dr ? dr.pos[1] : 0, R = dr ? dr.dims[0] * 1.13 : 0.16, dw = dr ? dr.dims[1] : W * 0.75;
  // toll-booth canopy: a sloped shell from the deck out over the drum (clears the tooth sweep by 2 cm)
  const clr = (x) => dy + Math.sqrt(Math.max(0, R * R - (x - dx) * (x - dx))) + 0.02;
  const xs = [L * 0.34, dx - R * 0.45, dx + R * 0.2, dx + R * 0.62, dx + R * 0.86];
  const yb = xs.map((x, i) => i === 0 ? top - 0.03 : Math.max(clr(x), i === 1 ? top - 0.005 : 0));
  const hw = dw / 2 + 0.035;
  const th = [0.075, 0.06, 0.05, 0.04, 0.022];
  const secs = xs.map((x, i) => ({ x, pts: hullSection(hw * (i === 4 ? 0.94 : 1), yb[i], yb[i] + th[i], { cb: 0.004, ct: th[i] * 0.8, tk: 0.3 }) }));
  b.add('paint', loftGeo(secs));
  // coin-slot vents along the canopy + hazard visor lip
  const yAt = (x) => { for (let i = 0; i + 1 < xs.length; i++) if (x <= xs[i + 1]) { const f = (x - xs[i]) / (xs[i + 1] - xs[i]); return yb[i] + th[i] + (yb[i + 1] + th[i + 1] - yb[i] - th[i]) * f; } return yb[4]; };
  for (let k = 0; k < 3; k++) { const x = xs[0] + 0.05 + k * 0.07; b.box('chrome', 0.05, 0.006, 0.04, x, yAt(x) + 0.001, 0); b.box('black', 0.036, 0.008, 0.01, x, yAt(x) + 0.002, 0); }
  for (const s of [-1, 1]) for (let k = 0; k < 4; k++) b.box('black', 0.012, 0.03, 0.05, xs[0] + 0.04 + k * 0.045, yAt(xs[0] + 0.04 + k * 0.045) - 0.03, s * hw * 0.72, s * 0.75, 0, 0);
  b.add('hazard', boxGeo(0.05, 0.006, hw * 1.8), mat4(dx + R * 0.74, yAt(dx + R * 0.74) - 0.004, 0, 0, 0, -0.75));
  // lane lights in the visor corners
  for (const s of [-1, 1]) { b.box('dark', 0.04, 0.03, 0.06, xs[3], yb[3] + 0.012, s * hw * 0.78); b.box('lamp', 0.006, 0.018, 0.045, xs[3] + 0.021, yb[3] + 0.012, s * hw * 0.78); }
  // drum cheeks: tall swept hazard plates carrying the canopy edges
  for (const s of [-1, 1]) {
    fin(b, 'hazard', [[L * 0.22, -H * 0.42], [dx - 0.02, -H * 0.42], [dx + R * 0.95, dy - 0.02], [dx + R * 0.8, yb[3] + 0.01], [dx - R * 0.2, yb[2] + 0.03], [L * 0.3, top + 0.01]], 0.026, 0, 0, s * (hw + 0.016));
    b.boltRow('chrome', [L * 0.3, H * 0.28, s * (hw + 0.03)], [dx - 0.04, H * 0.28, s * (hw + 0.03)], 4, 0.012, 'z', s);
  }
  // twin rear exhausts (horizontal, inside the hull height)
  for (const s of [-1, 1]) {
    b.add('dark', cylGeo(0.03, 0.034, 0.14, 12), T(-L / 2 - 0.05, H * 0.12, s * W * 0.22, 0, 0, Math.PI / 2));
    b.add('black', cylGeo(0.026, 0.026, 0.02, 12), T(-L / 2 - 0.12, H * 0.12, s * W * 0.22, 0, 0, Math.PI / 2));
  }
  // the toll booth: a little cabin on the rear-left deck, dark glass, overhanging roof with a lane light
  const bx = -L * 0.3, bz = -W * 0.27, bw = 0.16, bh = 0.17;
  b.box('paint2', bw, bh, bw * 0.9, bx, top + bh / 2, bz);
  for (const [fx, fz, ry] of [[bw / 2 + 0.002, 0, 0], [0, -bw * 0.45 - 0.002, Math.PI / 2], [0, bw * 0.45 + 0.002, Math.PI / 2]]) {
    b.box('chrome', 0.006, bh * 0.5, bw * 0.72, bx + fx, top + bh * 0.6, bz + fz, 0, ry, 0);
    b.box('black', 0.008, bh * 0.42, bw * 0.64, bx + fx, top + bh * 0.6, bz + fz, 0, ry, 0);
  }
  b.box('dark', bw + 0.06, 0.018, bw * 0.9 + 0.06, bx, top + bh + 0.009, bz);
  b.box('hazard', bw + 0.062, 0.012, bw * 0.9 + 0.062, bx, top + bh + 0.002, bz);
  b.cyl('lamp', 0.02, 0.024, 0.03, 10, bx, top + bh + 0.033, bz);
  b.box('black', 0.004, 0.03, 0.05, bx + bw / 2 + 0.004, top + bh * 0.22, bz);
  gauge(b, -L * 0.05, top + 0.008, W * 0.22, 0.035);
  for (let i = 0; i < 3; i++) b.box(i % 2 ? 'lampRed' : 'lamp', 0.04, 0.016, 0.03, -L * 0.42 + i * 0.05, top + 0.008, W * 0.3);
  cable(b, 'wireY', [[bx + bw / 2, top + 0.02, bz + 0.05], [-L * 0.12, top + 0.04, W * 0.05], [-L * 0.05, top + 0.01, W * 0.18]]);
}
function sigLiquidator(b, c) {
  const { L, H, W, top } = c;
  // shark-fin tail: tall swept fin at the rear centre
  fin(b, 'paint', [[-L * 0.5, top - 0.01], [-L * 0.1, top - 0.01], [-L * 0.42, top + 0.2], [-L * 0.62, top + 0.26], [-L * 0.56, top + 0.12]], 0.024, 0, 0, 0);
  fin(b, 'accent', [[-L * 0.47, top + 0.02], [-L * 0.25, top + 0.02], [-L * 0.45, top + 0.13], [-L * 0.55, top + 0.15]], 0.028, 0, 0, 0);
  // exposed weapon motor + belt run toward the bar boom
  b.add('dark', cylGeo(0.06, 0.06, 0.12, 16), T(L * 0.22, top + 0.06, 0));
  b.add('steel', cylGeo(0.064, 0.064, 0.02, 16), T(L * 0.22, top + 0.12, 0));
  for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; b.box('dark', 0.006, 0.1, 0.014, L * 0.22 + Math.cos(a) * 0.062, top + 0.06, Math.sin(a) * 0.062, 0, -a, 0); }
  b.box('black', L * 0.36, 0.035, 0.03, L * 0.4, top - 0.02, 0, 0, 0, -0.35);
  cable(b, 'wireR', [[L * 0.16, top + 0.08, 0.06], [L * 0.0, top + 0.06, 0.12], [-L * 0.2, top + 0.01, 0.1]]);
  cable(b, 'wireK', [[L * 0.16, top + 0.04, -0.06], [L * 0.02, top + 0.04, -0.12], [-L * 0.2, top + 0.01, -0.1]]);
  // twin side intakes (louvres)
  for (const s of [-1, 1]) for (let k = 0; k < 4; k++) b.box('black', 0.012, 0.02, 0.06, -L * 0.05 + k * 0.03, top - 0.0, s * W * 0.32, 0, 0, 0.5);
}
function sigColdWallet(b, c) {
  const { H, top } = c;
  // frost antenna array (crystal spikes) poking through the vault crown
  for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; b.add('accent', cylGeo(0.002, 0.012, 0.09 + (k % 2) * 0.05, 5), T(Math.cos(a) * 0.05, top + 0.08 + (k % 2) * 0.025, Math.sin(a) * 0.05, Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3)); }
  void H;
}
function sigSendIt(b, c) {
  const { L, H, W, top, robot } = c;
  const fl = partOf(robot, 'flipper'), hx = fl ? fl.pos[2] : -L * 0.05;
  // launch ramp: rails climb from the lid hinge to the rear, on posts, with a rung at the very back
  const rz = W * 0.455, y0 = top + 0.05, y1 = top + 0.15, xa = hx + 0.01, xb = -L / 2 + 0.02;
  for (const s of [-1, 1]) {
    cage(b, 'steel', [[xa, y0, s * rz], [xb, y1, s * rz]], 0.015);
    cage(b, 'paint2', [[xa + 0.02, top - 0.01, s * rz], [xa, y0, s * rz]], 0.012);
    for (const f of [0.45, 0.95]) { const x = xa + (xb - xa) * f, y = y0 + (y1 - y0) * f; cage(b, 'paint2', [[x, top - 0.01, s * rz], [x, y, s * rz]], 0.012); b.box('dark', 0.035, 0.02, 0.035, x, y, s * rz); }
    b.add('accent', boxGeo(Math.hypot(xa - xb, y1 - y0), 0.008, 0.02), T((xa + xb) / 2, (y0 + y1) / 2 + 0.017, s * rz, 0, 0, Math.atan2(y0 - y1, xa - xb)));
  }
  cage(b, 'steel', [[xb, y1, -rz], [xb, y1, rz]], 0.013);
  // fuel bottles slung low on the rear deck, lines to the ram
  for (const s of [-1, 1]) {
    bottle(b, 'paint2', -L * 0.3, top + 0.045, s * W * 0.25, L * 0.26, 0.042, 'x');
    cable(b, 'hose', [[-L * 0.15, top + 0.05, s * W * 0.25], [-L * 0.08, top + 0.04, s * W * 0.18], [hx + 0.02, top - 0.01, s * W * 0.1]], 0.011);
  }
  gauge(b, -L * 0.42, top + 0.012, 0, 0.026);
  // twin side boosters + nozzle bells in the rear face (glowing)
  for (const z of [-W * 0.25, 0, W * 0.25]) {
    b.add('dark', cylGeo(0.035, 0.055, 0.07, 14), T(-L / 2 - 0.04, -H * 0.02, z, 0, 0, Math.PI / 2));
    b.add('lampRed', cylGeo(0.04, 0.04, 0.006, 14), T(-L / 2 - 0.07, -H * 0.02, z, 0, 0, Math.PI / 2));
  }
}
function sigBagHolder(b, c) {
  const { L, H, W, top } = c;
  // roll-cage hoop over the body + twin uprights flanking the beak pivot
  const y0 = top - 0.02, y1 = top + 0.2;
  cage(b, 'dark', [[-L * 0.1, y0, -W * 0.44], [-L * 0.1, y1 - 0.04, -W * 0.36], [-L * 0.05, y1, -W * 0.18], [-L * 0.05, y1, W * 0.18], [-L * 0.1, y1 - 0.04, W * 0.36], [-L * 0.1, y0, W * 0.44]], 0.018);
  cage(b, 'dark', [[-L * 0.05, y1, -W * 0.18], [L * 0.2, top + 0.08, -W * 0.16]], 0.014);
  cage(b, 'dark', [[-L * 0.05, y1, W * 0.18], [L * 0.2, top + 0.08, W * 0.16]], 0.014);
  // upright hydraulic accumulators at the rear corners
  for (const s of [-1, 1]) { bottle(b, 'accent', -L * 0.38, top + 0.09, s * W * 0.32, 0.14, 0.04, 'y'); cable(b, 'hose', [[-L * 0.38, top + 0.17, s * W * 0.32], [-L * 0.2, top + 0.14, s * W * 0.2], [L * 0.05, top + 0.05, s * W * 0.08]], 0.011); }
  // knuckle-duster spikes along the hump edges
  spikeRow(b, -L * 0.3, L * 0.1, top + 0.03, -W * 0.42, 4, 0.06, [0, 1, -0.6]);
  spikeRow(b, -L * 0.3, L * 0.1, top + 0.03, W * 0.42, 4, 0.06, [0, 1, 0.6]);
  void H;
}
function sigHardFork(b, c) {
  const { L, H, W, top, robot } = c;
  const hm = partOf(robot, 'hammer'), px = hm ? hm.pos[2] : -L * 0.185, py = hm ? hm.pos[1] : top + 0.06;
  // hammer gantry: twin A-frame towers either side of the swing plane, sheaves on top, drive chains to the pivot gears
  const ap = top + 0.34;
  for (const s of [-1, 1]) {
    const zb = s * 0.2, za = s * 0.15;
    cage(b, 'paint2', [[px - 0.19, top, zb], [px - 0.01, ap, za]], 0.018);
    cage(b, 'paint2', [[px + 0.17, top, zb], [px - 0.01, ap, za]], 0.018);
    cage(b, 'dark', [[px - 0.1, top + 0.17, s * 0.176], [px + 0.08, top + 0.17, s * 0.176]], 0.012);
    cage(b, 'dark', [[px - 0.1, top + 0.17, s * 0.176], [px + 0.17, top, zb]], 0.009);
    b.box('dark', 0.42, 0.02, 0.06, px - 0.01, top + 0.01, zb);
    b.add('steel', cylGeo(0.055, 0.055, 0.022, 20), T(px - 0.01, ap, za + s * 0.02, Math.PI / 2));
    b.add('accent', cylGeo(0.022, 0.022, 0.03, 12), T(px - 0.01, ap, za + s * 0.02, Math.PI / 2));
    b.chain('steel', [px + 0.045, ap - 0.01, s * 0.16], [px + 0.1, py + 0.02, s * 0.16], 9, 0.013);
    b.chain('steel', [px - 0.065, ap - 0.01, s * 0.16], [px - 0.11, py + 0.02, s * 0.16], 9, 0.013);
    // toothed gear sector at the pivot
    const gs = new THREE.Shape(); const R0 = 0.11, n = 14;
    gs.moveTo(0, 0);
    for (let i = 0; i <= n; i++) { const a = Math.PI * 0.15 + i / n * Math.PI * 0.7, rr = i % 2 ? R0 : R0 * 0.88; gs.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
    gs.lineTo(0, 0);
    b.add('steel', new THREE.ExtrudeGeometry(gs, { depth: 0.016, bevelEnabled: false }).translate(0, 0, -0.008), T(px, py - 0.07, s * 0.145, 0, 0, Math.PI * 0.5));
  }
  // split hull: a black throat down the centre line where the axe lands, hazard edges, twin raised deck halves
  b.box('black', L * 0.5, 0.008, 0.08, L * 0.18, top + 0.004, 0);
  for (const s of [-1, 1]) {
    b.add('hazard', boxGeo(L * 0.5, 0.006, 0.02), T(L * 0.18, top + 0.008, s * 0.05));
    b.box('paint', L * 0.42, 0.014, W * 0.26, L * 0.2, top + 0.007, s * W * 0.25);
    b.boltRow('chrome', [L * 0.02, top + 0.016, s * W * 0.37], [L * 0.38, top + 0.016, s * W * 0.37], 5, 0.009, 'y', 1);
  }
  // winch motor + cable run on the rear deck, exposed spine rails
  b.add('dark', cylGeo(0.055, 0.055, 0.13, 16), T(-L * 0.4, top + 0.06, W * 0.3, Math.PI / 2));
  cable(b, 'black', [[-L * 0.4, top + 0.06, W * 0.23], [-L * 0.33, top + 0.12, W * 0.2], [px - 0.1, top + 0.1, 0.2]], 0.01);
  for (const s of [-1, 1]) b.box('steel', L * 0.8, 0.025, 0.025, 0, top - 0.005, s * W * 0.34);
  cable(b, 'wireR', [[L * 0.35, top, -W * 0.3], [L * 0.1, top + 0.02, -W * 0.32], [-L * 0.3, top + 0.01, -W * 0.3]]);
  void H;
}
function sigDoubleSpend(b, c) {
  const { L, W, top } = c;
  // mohawk: a row of shark-tooth fins down the spine
  for (let i = 0; i < 5; i++) {
    const x = -L * 0.32 + i * L * 0.14, h = 0.07 + (i % 2) * 0.03;
    fin(b, i % 2 ? 'accent' : 'blade', [[x - 0.05, top + 0.04], [x + 0.05, top + 0.04], [x - 0.04, top + 0.04 + h]], 0.016, 0, 0, 0);
  }
  // cross-cut: X braces across the deck
  cage(b, 'dark', [[-L * 0.35, top + 0.045, -W * 0.3], [L * 0.2, top + 0.045, W * 0.3]], 0.012);
  cage(b, 'dark', [[-L * 0.35, top + 0.045, W * 0.3], [L * 0.2, top + 0.045, -W * 0.3]], 0.012);
}
function sigBurnAddress(b, c) {
  const { L, W, top } = c;
  // propane tank on the rear deck + smokestack + pilot light
  bottle(b, 'hazard', -L * 0.26, top + 0.085, -W * 0.08, L * 0.4, 0.075, 'x');
  stack(b, -L * 0.43, top - 0.01, W * 0.3, 0.3, 0.032, 0.5);
  stack(b, -L * 0.43, top - 0.01, W * 0.16, 0.22, 0.026, 0.4);
  cable(b, 'hose', [[-L * 0.05, top + 0.09, -W * 0.08], [L * 0.08, top + 0.1, W * 0.12], [L * 0.24, top + 0.06, W * 0.34]], 0.013);
  b.box('lampRed', 0.03, 0.03, 0.03, L * 0.05, top + 0.02, -W * 0.3);
  // front grille bars
  for (let k = 0; k < 6; k++) b.box('black', 0.012, 0.05, 0.012, L * 0.32, top - 0.03, -W * 0.3 + k * W * 0.12);
}
function sigFrontRunner(b, c) {
  const { L, W, top } = c;
  // raked rear wing on swan-neck struts, big endplates
  const wx = -L * 0.5, wy = top + 0.17, span = W * 0.94, rake = 0.3;
  for (const s of [-1, 1]) b.add('dark', extrudeProfile([[-L * 0.36, top - 0.02], [-L * 0.3, top - 0.02], [wx + 0.02, wy - 0.01], [wx - 0.02, wy - 0.01]], 0.018, 0.003), T(0, 0, s * W * 0.2));
  b.add('accent', extrudeProfile([[-0.1, 0.0], [0.08, 0.012], [0.07, 0.03], [-0.1, 0.022]], span, 0.003), T(wx, wy, 0, 0, 0, rake));
  b.add('black', extrudeProfile([[-0.11, -0.03], [-0.04, -0.02], [-0.04, -0.008], [-0.11, -0.012]], span * 0.98, 0.002), T(wx, wy, 0, 0, 0, rake));
  for (const s of [-1, 1]) {
    b.add('paint2', extrudeProfile([[-0.14, -0.07], [0.1, -0.05], [0.09, 0.05], [-0.16, 0.09]], 0.012, 0.002), T(wx, wy, s * span / 2));
    b.add('accent', boxGeo(0.2, 0.012, 0.014), T(wx - 0.02, wy - 0.035, s * (span / 2 + 0.006), 0, 0, 0.12));
  }
  // fletching barbs at the rear corners, swept back and out
  for (const s of [-1, 1]) b.add('blade', extrudeProfile([[0, 0], [-0.22, s * 0.0], [-0.28, s * 0.09], [-0.06, s * 0.02]], 0.014, 0.002), T(-L * 0.18, top - 0.03, s * W * 0.43, Math.PI / 2, 0, 0));
  // chrome arrow tip over the fork root
  b.add('chrome', extrudeProfile([[0, -0.045], [0.12, 0], [0, 0.045]], 0.02, 0.003), T(L * 0.42, top - 0.075, 0, Math.PI / 2, 0, 0));
  // side intake louvres
  for (const s of [-1, 1]) for (let k = 0; k < 3; k++) b.box('black', 0.05, 0.012, 0.02, -L * 0.12 + k * 0.06, top - 0.0, s * W * 0.36, 0, 0, -0.3);
}
function sigFlashCrash(b, c) {
  const { L, W, top } = c;
  // lightning-bolt fins either side of the rear deck
  for (const s of [-1, 1]) fin(b, 'accent', [[-L * 0.46, top - 0.01], [-L * 0.2, top - 0.01], [-L * 0.27, top + 0.09], [-L * 0.2, top + 0.09], [-L * 0.36, top + 0.26], [-L * 0.32, top + 0.13], [-L * 0.4, top + 0.13]], 0.02, 0, 0, s * W * 0.3);
  // circuit-breaker panel: red candle lamps on the deck
  for (let i = 0; i < 3; i++) { b.box('lampRed', 0.022, 0.03 + i * 0.02, 0.022, -L * 0.05 + i * 0.05, top + 0.015 + i * 0.01, -W * 0.12); b.box('black', 0.004, 0.06 + i * 0.03, 0.004, -L * 0.05 + i * 0.05, top + 0.02 + i * 0.01, -W * 0.12); }
  cable(b, 'wireR', [[-L * 0.25, top, W * 0.12], [-L * 0.1, top + 0.03, W * 0.05], [L * 0.1, top + 0.02, 0]]);
}
function sigSybil(b, c) {
  const { L, W, top } = c;
  // bug-eye light bar + whip antenna + mandible spikes
  for (const s of [-1, 1]) { b.sphere('lampRed', 0.022, L * 0.36, top - 0.04, s * W * 0.2, 10); b.add('chrome', cylGeo(0.028, 0.028, 0.012, 12), T(L * 0.35, top - 0.04, s * W * 0.2, 0, 0, Math.PI / 2)); }
  b.add('black', cylGeo(0.003, 0.005, 0.3, 5), T(-L * 0.3, top + 0.2, W * 0.2, 0.2, 0, 0.3));
  b.sphere('lamp', 0.012, -L * 0.3 - 0.045, top + 0.35, W * 0.2 + 0.03, 8);
}
function sigBearMarket(b, c) {
  const { L, W, top } = c;
  // twin exhaust stacks + sloped fenders over the tracks + bear claws on the glacis
  stack(b, -L * 0.42, top - 0.02, W * 0.28, 0.16, 0.03, -0.4);
  stack(b, -L * 0.42, top - 0.02, -W * 0.28, 0.16, 0.03, -0.4);
  for (const s of [-1, 1]) {
    b.add('paint2', extrudeProfile([[-L * 0.52, -0.02], [L * 0.5, -0.02], [L * 0.56, -0.07], [L * 0.5, 0.0], [-L * 0.52, 0.0]], 0.15, 0.003), T(0, top - 0.02, s * (W / 2 + 0.07)));
    b.boltRow('chrome', [-L * 0.45, top - 0.01, s * (W / 2 + 0.07)], [L * 0.45, top - 0.01, s * (W / 2 + 0.07)], 9, 0.011, 'y', 1);
  }
  for (let i = 0; i < 3; i++) {
    const z = (i - 1) * W * 0.3;
    b.add('blade', extrudeProfile([[0, 0], [0.11, -0.02], [0.17, -0.09], [0.1, -0.04], [0, -0.035]], 0.024, 0.003), T(L * 0.47, top - 0.06, z));
  }
}
