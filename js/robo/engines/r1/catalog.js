// ROBO ARENA parts catalogue (data) + the assembler that turns a roster build into parts with poses, colliders and
// weapon configs. Pure data/maths: no Rapier, no Math.random. Robot local frame: +Z forward, +Y up, +X left.
import { qaxis, qmul, qrot, QI, dsin, dcos } from './dmath.js';

export const WEIGHT_LIMIT = 110; // kg, the single Phase-1 class ("heavy")

export const CATALOG = {
  chassis: {
    box:       { mesh: 'box', hp: 260, note: 'welded box frame' },
    wedge_box: { mesh: 'wedge_box', hp: 260, note: 'box with a sloped nose' },
    hex:       { mesh: 'hex', hp: 250, note: 'hexagonal frame' },
    low_wedge: { mesh: 'low_wedge', hp: 280, note: 'full-length low wedge' },
    dome:      { mesh: 'dome', hp: 240, note: 'domed core under a shell' },
    tank_hull: { mesh: 'tank_hull', hp: 300, note: 'tracked hull' },
    pod:       { mesh: 'pod', hp: 120, note: 'multibot pod' },
  },
  drive: {
    '2wd':   { wheels: 2, mass: 3.0, hp: 55, traction: 0.85, note: 'light, spins easily, loses pushing matches' },
    '4wd':   { wheels: 4, mass: 3.0, hp: 55, traction: 1.0, note: 'pushing power + redundancy' },
    '6wd':   { wheels: 6, mass: 2.6, hp: 50, traction: 1.1, note: 'max grip' },
    tracks:  { wheels: 0, mass: 9.0, hp: 130, traction: 1.35, note: 'treads: huge push, slow, a thrown track = immobile side' },
  },
  armour: {
    light:  { hp: 60, thick: 0.02, massPerM2: 10 },
    medium: { hp: 90, thick: 0.03, massPerM2: 15 },
    heavy:  { hp: 130, thick: 0.045, massPerM2: 21 },
  },
  weapons: {
    drum:    { kind: 'drum', mesh: 'drum', hp: 160, family: 'spinner', note: 'small-radius thick drum, quick spin-up, invertible' },
    disc:    { kind: 'disc', mesh: 'disc', hp: 140, family: 'spinner', note: 'vertical disc, big uppercuts, gyro-limited turning' },
    bar:     { kind: 'bar', mesh: 'bar', hp: 170, family: 'spinner', note: 'horizontal bar, wheel-taker, useless upside down' },
    shell:   { kind: 'shell', mesh: 'shell', hp: 260, family: 'spinner', note: 'full-body shell, slow spin-up, huge stored energy' },
    flipper: { kind: 'flipper', mesh: 'flipper', hp: 140, family: 'flipper', note: 'pneumatic, limited gas, launches' },
    hammer:  { kind: 'hammer', mesh: 'hammer_arm', hp: 110, family: 'hammer', note: 'overhead axe, punches top armour' },
    beak:    { kind: 'beak', mesh: 'beak', hp: 130, family: 'grab', note: 'hydraulic crusher beak, grab + pierce' },
    clamp:   { kind: 'clamp', mesh: 'clamp', hp: 120, family: 'grab', note: 'clamp + carry' },
    saw:     { kind: 'saw', mesh: 'saw', hp: 70, family: 'saw', note: 'cutting blade, severs arms and wheels' },
    flamer:  { kind: 'flamer', mesh: 'nozzle', hp: 50, family: 'flamer', note: 'fuel-limited fire' },
    wedge:   { kind: 'wedge', mesh: 'wedge', hp: 120, family: 'wedge', note: 'passive ramp, gets underneath' },
    forks:   { kind: 'forks', mesh: 'forks', hp: 100, family: 'wedge', note: 'fork tines, lowest edge wins' },
    srimech: { kind: 'srimech', mesh: 'srimech', hp: 70, family: 'srimech', note: 'self-righting arm' },
    turret:  { kind: 'turret', mesh: 'turret', hp: 140, family: 'turret', note: 'rotating turret' },
    arm:     { kind: 'arm', mesh: 'arm', hp: 85, family: 'arm', note: 'articulated side arm' },
    spikes:  { kind: 'spikes', mesh: 'spikes', hp: 60, family: 'spikes', note: 'ramming spikes' },
  },
  // body add-ons (v2): shape the silhouette AND take hits (armour-like, severable, real colliders, mass from the budget)
  bodywork: {
    dome:  { kind: 'dome', mesh: 'dome_top', hp: 95, note: 'domed top cover (hump), deflects hammers' },
    skirt: { kind: 'skirt', mesh: 'angled_plate', hp: 70, note: 'angled side skirt, shields wheels/tracks' },
    nose:  { kind: 'nose', mesh: 'nose_plate', hp: 90, note: 'steep angled nose plate (armour, not a wedge)' },
    fin:   { kind: 'fin', mesh: 'fin', hp: 55, note: 'tall rear tail fin' },
    mast:  { kind: 'mast', mesh: 'mast', hp: 65, note: 'tall rear tower (tank, roll bar, sensor mast)' },
    cage:  { kind: 'cage', mesh: 'cage', hp: 80, note: 'roll cage hoop over the top' },
  },
  internals: {
    battery: { hp: 80, mass: 9, note: 'fire risk when breached' },
    motor:   { hp: 90, mass: 5, note: 'weapon motor: damage = slower spin-up, stall' },
    board:   { hp: 60, mass: 1.5, note: 'control board: damage = drive stutter' },
  },
};

// ---------- pose helpers ----------
const A = (v) => ({ x: v[0], y: v[1], z: v[2] });
const Q = (q) => ({ x: q[0], y: q[1], z: q[2], w: q[3] });
const qa = (q) => [q.x, q.y, q.z, q.w];
const va = (v) => [v.x, v.y, v.z];
function compose(parent, pos, quat) { // parent {p,q} * T(pos) R(quat)
  const p = qrot(parent.q, pos);
  return { p: { x: parent.p.x + p.x, y: parent.p.y + p.y, z: parent.p.z + p.z }, q: qmul(parent.q, quat) };
}
const yawQ = (a) => qaxis(0, 1, 0, a);
const pitchQ = (a) => qaxis(1, 0, 0, a);
const r4 = (v) => Math.round(v * 10000) / 10000;

function wedgeHull(w, h, l) { // ramp: full height at -Z, knife edge at +Z (centred box frame)
  const x = w / 2, y = h / 2, z = l / 2;
  return [-x, -y, -z, x, -y, -z, -x, y, -z, x, y, -z, -x, -y, z, x, -y, z, -x, -y + 0.01, z, x, -y + 0.01, z];
}
function noseHull(w, h, l, nose) { // box with a sloped nose over the front `nose` metres
  const x = w / 2, y = h / 2, z = l / 2, zn = z - nose;
  return [-x, -y, -z, x, -y, -z, -x, y, -z, x, y, -z, -x, y, zn, x, y, zn, -x, -y, z, x, -y, z, -x, -y + h * 0.25, z, x, -y + h * 0.25, z];
}

function domeHull(rx, h, rz) { // half-ellipsoid cap, base at y=0 (part origin), apex at y=h
  const pts = [0, h, 0];
  for (const [k, y] of [[1, 0], [0.82, h * 0.55], [0.5, h * 0.88]]) {
    for (let i = 0; i < 8; i++) { const a = i * 0.7853981633974483; pts.push(rx * k * dcos(a), y, rz * k * dsin(a)); }
  }
  return pts;
}
function noseWedgeHull(w, h, l) { // steep plate: full height at -Z, low edge (20 %) at +Z
  const x = w / 2, y = h / 2, z = l / 2;
  return [-x, -y, -z, x, -y, -z, -x, y, -z, x, y, -z, -x, -y, z, x, -y, z, -x, -y + h * 0.2, z, x, -y + h * 0.2, z];
}
// mesh -> collider shape (part-centred). null = no collider.
function shapeFor(mesh, dims, extra) {
  switch (mesh) {
    case 'wheel': case 'drum': case 'disc': case 'saw':
      return { type: 'cyl', axis: 'x', r: dims[0], hh: dims[1] / 2 };
    case 'bar': return { type: 'cyl', axis: 'y', r: dims[0] / 2, hh: Math.max(0.03, dims[1] / 2) };
    case 'shell': case 'turret': return { type: 'cyl', axis: 'y', r: dims[0], hh: dims[1] / 2 };
    case 'wedge': return { type: 'hull', points: wedgeHull(dims[0], dims[1], dims[2]) };
    case 'low_wedge': return { type: 'hull', points: wedgeHull(dims[0], dims[1], dims[2]) };
    case 'wedge_box': return { type: 'hull', points: noseHull(dims[0], dims[1], dims[2], extra && extra.nose || dims[2] * 0.3) };
    case 'nozzle': return { type: 'box', hx: dims[0], hy: dims[0], hz: dims[1] / 2 };
    case 'dome_top': return { type: 'hull', points: domeHull(dims[0], dims[1], dims[2] || dims[0]) };
    case 'nose_plate': return { type: 'hull', points: noseWedgeHull(dims[0], dims[1], dims[2]) };
    case 'cage': return { type: 'box', hx: dims[0] / 2, hy: 0.02, hz: dims[2] / 2 };
    case 'internal': case 'beacon': return null;
    default: return { type: 'box', hx: dims[0] / 2, hy: dims[1] / 2, hz: dims[2] / 2 };
  }
}

// ---------- the assembler ----------
// def.build = { units?: n, chassis:{ type, dims:[w,h,l], clearance }, drive:{ type, r, width },
//               weapons:[{ type, ...params }], armour:{ grade, faces:[...] }, extras:[...] }
// returns { parts, units, weapons, drive, invertible, srimech, mass }
export function assembleRobot(def) {
  const b = def.build;
  const nUnits = b.units || 1;
  const parts = [];
  const weapons = [];
  const unitMass = (b.mass || WEIGHT_LIMIT) / nUnits;
  const units = [];
  const drive = { type: b.drive.type, maxSpeed: b.drive.speed, turnRate: b.drive.turn, traction: CATALOG.drive[b.drive.type].traction * (b.drive.grip || 1), units: [] };

  for (let u = 0; u < nUnits; u++) {
    const sfx = nUnits > 1 ? '_' + u : '';
    const [w, h, l] = b.chassis.dims;
    const clr = b.chassis.clearance ?? 0.02;
    const cpid = 'chassis' + sfx;
    units.push(cpid);
    const restY = clr + h / 2; // body origin height at rest
    const cdef = CATALOG.chassis[b.chassis.type];
    const add = (p) => { parts.push(p); return p; };
    const chassis = add({ pid: cpid, kind: 'chassis', mesh: cdef.mesh, dims: [w, h, l], parent: null, pos: [0, 0, 0], quat: [0, 0, 0, 1],
      hp: b.chassis.hp || cdef.hp, colour: 'primary', mass: 0, unit: u, nose: b.chassis.nose, restY });

    // drive
    const dd = CATALOG.drive[b.drive.type];
    const driveUnit = { unit: u, chassis: cpid, left: [], right: [], track: (l * 0.8), halfWidth: w / 2 };
    if (b.drive.type === 'tracks') {
      const tw = b.drive.width || 0.14, th = h + clr;
      for (const side of [1, -1]) {
        const pid = (side > 0 ? 'track_l' : 'track_r') + sfx;
        add({ pid, kind: 'track', mesh: 'track', dims: [tw, th, l * 0.96], parent: cpid, pos: [side * (w / 2 + tw / 2), -clr / 2, 0], quat: [0, 0, 0, 1],
          hp: dd.hp, colour: 'rubber', mass: dd.mass, unit: u });
        (side > 0 ? driveUnit.left : driveUnit.right).push(pid);
      }
    } else {
      const r = b.drive.r, ww = b.drive.width || 0.08;
      const wy = r - restY; // wheel centre in chassis frame
      const n = dd.wheels / 2;
      const zs = n === 1 ? [b.drive.z ?? 0] : n === 2 ? [l / 2 - r - 0.03, -(l / 2 - r - 0.03)] : [l / 2 - r - 0.02, 0, -(l / 2 - r - 0.02)];
      const inset = b.drive.outboard ? w / 2 + ww / 2 + 0.005 : w / 2 - ww / 2 - 0.005;
      const names = n === 1 ? ['m'] : n === 2 ? ['f', 'r'] : ['f', 'm', 'r'];
      for (let i = 0; i < zs.length; i++) {
        for (const side of [1, -1]) {
          const pid = 'wheel_' + names[i] + (side > 0 ? 'l' : 'r') + sfx;
          add({ pid, kind: 'wheel', mesh: 'wheel', dims: [r, ww], parent: cpid, pos: [side * inset, wy, zs[i]], quat: [0, 0, 0, 1],
            hp: dd.hp, colour: 'rubber', mass: dd.mass, unit: u });
          (side > 0 ? driveUnit.left : driveUnit.right).push(pid);
        }
      }
    }
    drive.units.push(driveUnit);

    // armour
    if (b.armour) {
      const g = CATALOG.armour[b.armour.grade];
      const t = g.thick;
      for (const face of b.armour.faces) {
        let pos, dims;
        if (face === 'front') { pos = [0, 0, l / 2 + t / 2]; dims = [w, h, t]; }
        else if (face === 'rear') { pos = [0, 0, -l / 2 - t / 2]; dims = [w, h, t]; }
        else if (face === 'left') { pos = [w / 2 + t / 2 + (b.drive.outboard ? (b.drive.width || 0.08) + 0.01 : 0), 0.02, 0]; dims = [t, h * 0.8, l * 0.9]; }
        else if (face === 'right') { pos = [-(w / 2 + t / 2 + (b.drive.outboard ? (b.drive.width || 0.08) + 0.01 : 0)), 0.02, 0]; dims = [t, h * 0.8, l * 0.9]; }
        else if (face === 'top') { pos = [0, h / 2 + t / 2, 0]; dims = [w * 0.92, t, l * 0.9]; }
        else if (face === 'bottom') { pos = [0, -h / 2 + t / 2 + 0.001, 0]; dims = [w * 0.9, t, l * 0.9]; }
        const area = dims[0] * dims[1] + dims[1] * dims[2] + dims[0] * dims[2] - (t * t);
        add({ pid: 'armour_' + face + sfx, kind: 'armour', mesh: 'plate', dims, face, parent: cpid, pos, quat: [0, 0, 0, 1],
          hp: g.hp * (b.armour.hpMul || 1), colour: 'secondary', mass: r4(area * g.massPerM2 * 0.6 + 1), unit: u });
      }
    }

    // internals
    add({ pid: 'battery' + sfx, kind: 'battery', mesh: 'internal', internal: true, dims: [w * 0.4, h * 0.5, l * 0.25], parent: cpid,
      pos: [0, -h * 0.1, -l * 0.2], quat: [0, 0, 0, 1], hp: CATALOG.internals.battery.hp, colour: 'dark', mass: CATALOG.internals.battery.mass / nUnits, unit: u });
    add({ pid: 'board' + sfx, kind: 'board', mesh: 'internal', internal: true, dims: [w * 0.3, 0.03, l * 0.2], parent: cpid,
      pos: [0, h * 0.2, 0], quat: [0, 0, 0, 1], hp: CATALOG.internals.board.hp, colour: 'dark', mass: CATALOG.internals.board.mass, unit: u });

    // weapons / tools
    for (const wp of b.weapons) {
      if (wp.unit != null && wp.unit !== u) continue;
      mountWeapon(wp, { add, cpid, w, h, l, restY, sfx, weapons, u, b });
    }
    for (const ex of b.extras || []) {
      if (ex.type === 'spikes') add({ pid: 'spikes' + (ex.at || '') + sfx, kind: 'spikes', mesh: 'spikes', dims: ex.dims || [w * 0.8, 0.06, 0.08], parent: cpid,
        pos: ex.pos || [0, 0, -l / 2 - 0.04], quat: [0, 0, 0, 1], hp: CATALOG.weapons.spikes.hp, colour: 'steel', mass: 2, unit: u });
      const BW = CATALOG.bodywork;
      if (ex.type === 'dome') { const r = ex.r || Math.min(w, l) * 0.42, hh = ex.h || 0.12;
        add({ pid: 'dome' + sfx, kind: 'dome', mesh: 'dome_top', dims: [r, hh, ex.rz || r], parent: cpid, pos: [0, h / 2, ex.z ?? 0], quat: [0, 0, 0, 1], face: 'top',
          hp: ex.hp || BW.dome.hp, colour: ex.colour || 'secondary', mass: ex.mass || 4, unit: u }); }
      if (ex.type === 'skirt') for (const side of ex.side === 'left' ? [1] : ex.side === 'right' ? [-1] : [1, -1]) {
        const ww = (b.drive.outboard ? (b.drive.width || 0.08) + 0.01 : 0) + (b.drive.type === 'tracks' ? (b.drive.width || 0.14) : 0);
        const tilt = ex.tilt ?? 0.5, sh = ex.h || h * 0.9, sl = ex.l || l * 0.85;
        add({ pid: 'skirt_' + (side > 0 ? 'l' : 'r') + sfx, kind: 'skirt', mesh: 'angled_plate', dims: [0.025, sh, sl], parent: cpid,
          pos: [side * (w / 2 + ww + 0.03 + sh * 0.5 * Math.min(1, tilt)), -0.01, ex.z ?? 0], quat: qa(qaxis(0, 0, 1, -side * tilt)), face: side > 0 ? 'left' : 'right',
          hp: ex.hp || BW.skirt.hp, colour: ex.colour || 'secondary', mass: ex.mass || 2, unit: u }); }
      if (ex.type === 'nose') { const nl = ex.l || 0.16, nh = ex.h || h * 0.85;
        add({ pid: 'nose' + sfx, kind: 'nose', mesh: 'nose_plate', dims: [ex.w || w * 0.9, nh, nl], parent: cpid, pos: [0, -h / 2 + nh / 2 + 0.005, l / 2 + nl / 2], quat: [0, 0, 0, 1], face: 'front',
          hp: ex.hp || BW.nose.hp, colour: ex.colour || 'secondary', mass: ex.mass || 3, unit: u }); }
      if (ex.type === 'fin') { const fh = ex.h || 0.22, fl = ex.l || l * 0.35;
        add({ pid: 'fin' + sfx, kind: 'fin', mesh: 'fin', dims: [0.025, fh, fl], parent: cpid, pos: [0, h / 2 + fh / 2, -l / 2 + fl / 2 + 0.02], quat: [0, 0, 0, 1], face: 'top',
          hp: ex.hp || BW.fin.hp, colour: ex.colour || 'accent', mass: ex.mass || 1.2, unit: u }); }
      if (ex.type === 'mast') { const mh = ex.h || 0.34, mw = ex.w || 0.12;
        add({ pid: 'mast' + sfx, kind: 'mast', mesh: 'mast', dims: [mw, mh, ex.l || mw], parent: cpid, pos: ex.pos || [0, h / 2 + mh / 2, -l / 2 + 0.1], quat: [0, 0, 0, 1], face: 'top',
          hp: ex.hp || BW.mast.hp, colour: ex.colour || 'steel', mass: ex.mass || 2.5, unit: u }); }
      if (ex.type === 'cage') { const ch = ex.h || 0.12;
        add({ pid: 'cage' + sfx, kind: 'cage', mesh: 'cage', dims: [w * 0.95, ch, l * 0.7], parent: cpid, pos: [0, h / 2, ex.z ?? -l * 0.05], quat: [0, 0, 0, 1], face: 'top',
          hp: ex.hp || BW.cage.hp, colour: ex.colour || 'steel', mass: ex.mass || 3, unit: u }); }
      if (ex.type === 'beacon') add({ pid: 'beacon' + sfx, kind: 'beacon', mesh: 'beacon', dims: [0.035, 0.05], parent: cpid,
        pos: ex.pos || [0, h / 2 + 0.03, -l * 0.3], quat: [0, 0, 0, 1], hp: 20, colour: 'accent', mass: 0.2, unit: u });
    }
  }

  // chassis mass = budget remainder per unit
  for (let u = 0; u < nUnits; u++) {
    let m = 0;
    for (const p of parts) if (p.unit === u && p.kind !== 'chassis') m += p.mass;
    const ch = parts.find((p) => p.kind === 'chassis' && p.unit === u);
    ch.mass = r4(Math.max(unitMass * 0.22, unitMass - m));
  }

  // body-relative rest poses + colliders
  const byPid = new Map(parts.map((p) => [p.pid, p]));
  const restPose = (p) => {
    if (p._rest) return p._rest;
    let base;
    if (!p.parent) base = { p: { x: 0, y: 0, z: 0 }, q: QI };
    else base = restPose(byPid.get(p.parent));
    let fr = compose(base, A(p.pos), Q(p.quat));
    if (p.joint && p.restAngle) fr = { p: fr.p, q: qmul(fr.q, qaxis(p.joint.axis[0], p.joint.axis[1], p.joint.axis[2], p.restAngle)) };
    p._rest = fr;
    return fr;
  };
  let total = 0;
  for (const p of parts) {
    const fr = restPose(p);
    total += p.mass;
    const shape = p.noCollider ? null : shapeFor(p.mesh, p.dims, { nose: p.nose });
    if (shape) {
      const off = p.offset ? qrot(fr.q, A(p.offset)) : { x: 0, y: 0, z: 0 };
      p.collider = { shape, pos: va({ x: fr.p.x + off.x, y: fr.p.y + off.y, z: fr.p.z + off.z }), quat: qa(fr.q) };
    } else p.collider = null;
    p.bodyPos = va(fr.p); p.bodyQuat = qa(fr.q);
    delete p._rest;
  }
  const invertible = !!b.invertible;
  const srimech = !!b.srimech || weapons.some((x) => x.srimech);
  return { parts, units, weapons, drive, invertible, srimech, mass: r4(total) };
}

function mountWeapon(wp, ctx) {
  const { add, cpid, w, h, l, restY, sfx, weapons, u } = ctx;
  const C = CATALOG.weapons;
  const id = (base) => (wp.pid || base) + sfx;
  switch (wp.type) {
    case 'drum': case 'disc': {
      const r = wp.r, wd = wp.width;
      const z = wp.z ?? (l / 2 + r * 0.75);
      const y = wp.y ?? 0;
      const pid = id(wp.type);
      add({ pid, kind: wp.type, mesh: wp.type, dims: [r, wd], parent: cpid, pos: [0, y, z], quat: [0, 0, 0, 1], joint: { axis: [1, 0, 0] },
        hp: C[wp.type].hp, colour: 'blade', mass: wp.mass, teeth: wp.teeth || 2, unit: u });
      if (wp.type === 'disc') { // forks/uprights either side of the disc
        add({ pid: 'mount' + sfx, kind: 'armour', face: 'front', mesh: 'plate', dims: [0.04, 0.08, r * 1.4], parent: cpid, pos: [wd / 2 + 0.05, y - 0.05, l / 2 + r * 0.45], quat: [0, 0, 0, 1],
          hp: 110, colour: 'steel', mass: 2.5, unit: u });
        add({ pid: 'mount2' + sfx, kind: 'armour', face: 'front', mesh: 'plate', dims: [0.04, 0.08, r * 1.4], parent: cpid, pos: [-wd / 2 - 0.05, y - 0.05, l / 2 + r * 0.45], quat: [0, 0, 0, 1],
          hp: 110, colour: 'steel', mass: 2.5, unit: u });
      }
      weapons.push({ type: 'spinner', style: wp.type === 'drum' ? 'drum' : 'vertical', pid, axis: [1, 0, 0], dir: -1, r, mass: wp.mass,
        rpmMax: wp.rpm, spinUp: wp.spinUp, I: wp.type === 'drum' ? 0.5 * wp.mass * r * r : 0.5 * wp.mass * r * r, srimech: wp.type === 'disc',
        invertedOk: wp.type === 'drum', gyro: wp.type === 'disc' ? 1.0 : 0.5, unit: u });
      break;
    }
    case 'bar': {
      const len = wp.length;
      const pid = id('bar');
      add({ pid, kind: 'bar', mesh: 'bar', dims: [len, wp.thick || 0.05, wp.chord || 0.12], parent: cpid, pos: [0, wp.y, wp.z], quat: [0, 0, 0, 1], joint: { axis: [0, 1, 0] },
        hp: C.bar.hp, colour: 'blade', mass: wp.mass, unit: u });
      add({ pid: 'boom' + sfx, kind: 'armour', face: 'front', mesh: 'plate', dims: [0.16, 0.06, wp.z - l / 2 + 0.1], parent: cpid, pos: [0, wp.y + 0.06, (wp.z + l / 2) / 2], quat: [0, 0, 0, 1],
        hp: 140, colour: 'steel', mass: 4, unit: u });
      weapons.push({ type: 'spinner', style: 'horizontal', pid, axis: [0, 1, 0], dir: 1, r: len / 2, mass: wp.mass, rpmMax: wp.rpm, spinUp: wp.spinUp,
        I: (1 / 12) * wp.mass * len * len, invertedOk: false, gyro: 0.6, unit: u });
      break;
    }
    case 'shell': {
      const pid = id('shell');
      add({ pid, kind: 'shell', mesh: 'shell', dims: [wp.r, wp.height], parent: cpid, pos: [0, wp.y ?? 0, 0], quat: [0, 0, 0, 1], joint: { axis: [0, 1, 0] },
        hp: C.shell.hp, colour: 'secondary', mass: wp.mass, unit: u });
      weapons.push({ type: 'spinner', style: 'shell', pid, axis: [0, 1, 0], dir: 1, r: wp.r, mass: wp.mass, rpmMax: wp.rpm, spinUp: wp.spinUp,
        I: wp.mass * wp.r * wp.r * 0.85, invertedOk: true, gyro: 0.35, unit: u });
      break;
    }
    case 'flipper': {
      const pid = id('flipper');
      const fl = wp.length, fw = wp.width;
      // hinge at the rear of the lid, on the top surface
      add({ pid, kind: 'flipper', mesh: 'flipper', dims: [fw, 0.03, fl], parent: cpid, pos: [0, h / 2 + 0.02, l / 2 - fl + 0.08], quat: [0, 0, 0, 1],
        joint: { axis: [1, 0, 0] }, offset: [0, 0, fl / 2], hp: C.flipper.hp, colour: 'accent', mass: wp.mass, unit: u });
      weapons.push({ type: 'flipper', pid, gas: wp.gas, power: wp.power, reach: l / 2 + 0.55, width: fw / 2 + 0.25, srimech: true, unit: u });
      break;
    }
    case 'hammer': {
      const pid = id('hammer');
      const al = wp.length;
      add({ pid, kind: 'hammer', mesh: 'hammer_arm', dims: [0.08, 0.08, al], parent: cpid, pos: [0, h / 2 + 0.06, -l * 0.18], quat: [0, 0, 0, 1],
        joint: { axis: [1, 0, 0] }, restAngle: -1.75, offset: [0, 0, al / 2], hp: C.hammer.hp, colour: 'steel', mass: wp.mass * 0.45, unit: u });
      add({ pid: 'axe' + sfx, kind: 'axe_head', mesh: 'axe', dims: [0.06, 0.26, 0.2], parent: pid, pos: [0, 0, al], quat: [0, 0, 0, 1],
        offset: [0, 0.05, 0], hp: 120, colour: 'blade', mass: wp.mass * 0.55, unit: u });
      weapons.push({ type: 'hammer', pid, head: 'axe' + sfx, length: al, dmg: wp.dmg, refire: wp.refire, srimech: true, unit: u, rest: -1.75, strike: 0.32 });
      break;
    }
    case 'beak': case 'clamp': {
      const pid = id(wp.type);
      const jl = wp.length;
      add({ pid, kind: wp.type, mesh: wp.type, dims: [wp.width, 0.08, jl], parent: cpid, pos: [0, h / 2 + 0.06, l / 2 - 0.2], quat: [0, 0, 0, 1],
        joint: { axis: [1, 0, 0] }, restAngle: -0.6, offset: [0, 0, jl / 2], hp: C[wp.type].hp, colour: 'accent', mass: wp.mass, unit: u });
      weapons.push({ type: 'grab', style: wp.type === 'beak' ? 'crusher' : 'clamp', pid, reach: l / 2 + jl * 0.75, width: wp.width / 2 + 0.2, dps: wp.dps,
        hold: wp.hold, srimech: wp.type === 'clamp', unit: u });
      break;
    }
    case 'sidearms': {
      for (const side of [1, -1]) {
        const s = side > 0 ? 'l' : 'r';
        const apid = 'arm_' + s + sfx, spid = 'saw_' + s + sfx;
        add({ pid: apid, kind: 'arm', mesh: 'arm', dims: [0.07, 0.07, wp.length], parent: cpid, pos: [side * (w / 2 - 0.02), wp.y ?? 0.06, l / 2 - 0.12],
          quat: qa(yawQ(side * wp.splay)), joint: { axis: [0, 1, 0] }, offset: [0, 0, wp.length / 2], hp: C.arm.hp, colour: 'steel', mass: wp.armMass, unit: u });
        add({ pid: spid, kind: 'saw', mesh: 'saw', dims: [wp.r, 0.012], parent: apid, pos: [0, 0, wp.length], quat: [0, 0, 0, 1], joint: { axis: [1, 0, 0] },
          hp: C.saw.hp, colour: 'blade', mass: wp.sawMass, unit: u });
        weapons.push({ type: 'saw', pid: spid, arm: apid, side, splay: wp.splay, length: wp.length, dps: wp.dps, rpm: wp.rpm, unit: u });
      }
      break;
    }
    case 'turretsaw': {
      const tpid = id('turret');
      add({ pid: tpid, kind: 'turret', mesh: 'turret', dims: [wp.r, 0.14], parent: cpid, pos: [0, h / 2 + 0.07, 0.05], quat: [0, 0, 0, 1], joint: { axis: [0, 1, 0] },
        hp: C.turret.hp, colour: 'secondary', mass: wp.turretMass, unit: u });
      add({ pid: 'boom' + sfx, kind: 'arm', mesh: 'arm', dims: [0.08, 0.08, wp.boom], parent: tpid, pos: [0, 0.03, wp.r * 0.6], quat: qa(pitchQ(0.32)),
        offset: [0, 0, wp.boom / 2], hp: C.arm.hp + 15, colour: 'steel', mass: 4, unit: u });
      add({ pid: 'saw' + sfx, kind: 'saw', mesh: 'saw', dims: [wp.sawR, 0.014], parent: 'boom' + sfx, pos: [0, 0, wp.boom], quat: [0, 0, 0, 1], joint: { axis: [1, 0, 0] },
        hp: C.saw.hp + 20, colour: 'blade', mass: wp.sawMass, unit: u });
      weapons.push({ type: 'turret', pid: tpid, boom: 'boom' + sfx, rate: wp.rate, unit: u });
      weapons.push({ type: 'saw', pid: 'saw' + sfx, arm: 'boom' + sfx, side: 0, dps: wp.dps, rpm: wp.rpm, unit: u });
      break;
    }
    case 'flamer': {
      const pid = id('flamer');
      add({ pid, kind: 'flamer', mesh: 'nozzle', dims: [0.035, 0.22], parent: cpid, pos: wp.pos || [0.16, h / 2 + 0.05, l / 2 - 0.1], quat: [0, 0, 0, 1],
        hp: C.flamer.hp, colour: 'copper', mass: wp.mass, unit: u });
      weapons.push({ type: 'flamer', pid, fuel: wp.fuel, dps: wp.dps, range: wp.range || 1.7, unit: u });
      break;
    }
    case 'wedge': case 'forks': {
      const pid = id(wp.type) + (wp.at === 'rear' ? '_rear' : '');
      const wl = wp.length, wh = wp.height ?? h * 0.8;
      const front = wp.at !== 'rear';
      const z = front ? l / 2 + wl / 2 - 0.02 : -(l / 2 + wl / 2 - 0.02);
      add({ pid, kind: wp.type, mesh: wp.type, dims: [wp.width ?? w, wh, wl], parent: cpid, pos: [0, -restY + wh / 2 + (wp.lift ?? 0.004), z],
        quat: front ? [0, 0, 0, 1] : [0, 1, 0, 0], tines: wp.tines, hp: C[wp.type].hp, colour: wp.type === 'forks' ? 'steel' : 'secondary', mass: wp.mass, unit: u });
      weapons.push({ type: 'wedge', pid, front, unit: u, lift: wp.liftPower || 1 });
      break;
    }
    case 'srimech': {
      const pid = id('srimech');
      add({ pid, kind: 'srimech', mesh: 'srimech', dims: [0.3, 0.04, 0.35], parent: cpid, pos: [0, h / 2 + 0.03, -l / 2 + 0.02], quat: [0, 1, 0, 0],
        joint: { axis: [1, 0, 0] }, offset: [0, 0, 0.175], hp: C.srimech.hp, colour: 'steel', mass: wp.mass || 3, unit: u });
      weapons.push({ type: 'srimech', pid, srimech: true, unit: u });
      break;
    }
    default: throw new Error('unknown weapon type ' + wp.type);
  }
}
