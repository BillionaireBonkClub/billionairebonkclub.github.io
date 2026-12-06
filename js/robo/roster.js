// ROBO ARENA first roster (Phase 1): 12 original robots. Robots are data. All names, liveries and personalities are
// original (see docs/robo-arena-research.md section 8 for the do-not-use list).
// driver: aggression (0..1 push to engage), caution (retreat when hurt), focus (stick to one target), flank (prefers
// side/rear attacks), patience (willing to wait for spin-up / an opening), grudge (retaliates on whoever hit it).

export const ROSTER = [
  {
    id: 'gasfee', name: 'GAS FEE', nickname: 'The Toll Booth', archetype: 'drum', team: 'Mempool Motorworks',
    lore: 'Charges you on the way in and again on the way out. Invertible drum on a squat wedge chassis.',
    personality: 'Relentless and petty. Hits small, hits often, never refunds.',
    colours: { primary: '#d9a21b', secondary: '#2b2b2b', accent: '#ff5a1f' }, decals: ['gwei', 'priority-lane', 'hazard-stripe'],
    build: {
      chassis: { type: 'wedge_box', dims: [0.72, 0.26, 0.8], clearance: 0.02, nose: 0.2 },
      drive: { type: '4wd', r: 0.17, width: 0.09, speed: 4.0, turn: 4.2 },
      weapons: [
        { type: 'drum', r: 0.14, width: 0.56, mass: 20, rpm: 2600, spinUp: 1.5, teeth: 2, y: -0.01 },
        { type: 'wedge', at: 'rear', length: 0.16, height: 0.14, mass: 3 },
      ],
      armour: { grade: 'medium', faces: ['left', 'right', 'top', 'rear'] },
      extras: [{ type: 'skirt', tilt: 0.45, mass: 1.5 }, { type: 'fin', h: 0.2, mass: 1 }],
      invertible: true,
    },
    driver: { aggression: 0.85, caution: 0.25, focus: 0.6, flank: 0.2, patience: 0.3, grudge: 0.7 },
  },
  {
    id: 'liquidator', name: 'LIQUIDATOR', nickname: 'Margin Call', archetype: 'hbar', team: 'Leverage Labs',
    lore: 'A 1.4 m undercutter bar on a low boom. Takes wheels first and questions never. Useless upside down, and it knows it.',
    personality: 'Cold, patient, all-in. Waits for full RPM, then sends it.',
    colours: { primary: '#b3121b', secondary: '#1a1a1a', accent: '#f2f2f2' }, decals: ['100x', 'rekt-counter', 'chevrons'],
    build: {
      chassis: { type: 'box', dims: [0.66, 0.2, 0.78], clearance: 0.07 },
      drive: { type: '4wd', r: 0.17, width: 0.08, speed: 3.6, turn: 3.2 },
      weapons: [{ type: 'bar', length: 1.36, thick: 0.05, chord: 0.12, y: -0.115, z: 0.66, mass: 24, rpm: 1500, spinUp: 2.6 }],
      armour: { grade: 'light', faces: ['left', 'right', 'rear', 'top'] },
      extras: [{ type: 'skirt', tilt: 0.6, h: 0.16, mass: 1.5 }],
      invertible: false,
    },
    driver: { aggression: 0.7, caution: 0.45, focus: 0.7, flank: 0.55, patience: 0.75, grudge: 0.4 },
  },
  {
    id: 'coldwallet', name: 'COLD WALLET', nickname: 'Offline Storage', archetype: 'shell', team: 'Seed Phrase Syndicate',
    lore: 'A 40 kg spinning steel shell over a tiny drivetrain. Touch it anywhere and you get hit. Slow to wake up.',
    personality: 'Unbothered. Rolls forward like a vault door that learned to drive.',
    colours: { primary: '#5aa7c8', secondary: '#c9d1d6', accent: '#1d3b4a' }, decals: ['24-words', 'airgap', 'frost'],
    build: {
      chassis: { type: 'dome', dims: [0.56, 0.2, 0.56], clearance: 0.04 },
      drive: { type: '2wd', r: 0.14, width: 0.07, speed: 2.7, turn: 2.6, grip: 0.95 },
      weapons: [{ type: 'shell', r: 0.56, height: 0.24, y: 0.03, mass: 42, rpm: 900, spinUp: 3.4 }],
      armour: { grade: 'light', faces: ['top'] },
      invertible: true,
    },
    driver: { aggression: 0.65, caution: 0.2, focus: 0.5, flank: 0.0, patience: 0.8, grudge: 0.3 },
  },
  {
    id: 'sendit', name: 'SEND IT', nickname: 'Full Port', archetype: 'flipper', team: 'Ape Aerospace',
    lore: 'A nitrogen-fed flipper with twelve shots and zero hesitation. Flips you, then flips itself back.',
    personality: 'Loud, impatient, lives for the launch. Always looking for the pit.',
    colours: { primary: '#2fbf4a', secondary: '#0f2b14', accent: '#e9ff3b' }, decals: ['to-the-moon', 'psi-gauge', 'flame-lick'],
    build: {
      chassis: { type: 'wedge_box', dims: [0.76, 0.24, 0.9], clearance: 0.015, nose: 0.3 },
      drive: { type: '4wd', r: 0.15, width: 0.08, speed: 4.2, turn: 4.4 },
      weapons: [
        { type: 'flipper', width: 0.62, length: 0.58, gas: 12, power: 1.0, mass: 9 },
        { type: 'wedge', length: 0.18, height: 0.1, width: 0.74, mass: 4 },
      ],
      armour: { grade: 'medium', faces: ['left', 'right', 'rear'] },
      extras: [{ type: 'fin', h: 0.26, l: 0.3, mass: 1.2 }],
      invertible: false,
    },
    driver: { aggression: 0.9, caution: 0.2, focus: 0.5, flank: 0.75, patience: 0.2, grudge: 0.5 },
  },
  {
    id: 'bagholder', name: 'BAG HOLDER', nickname: 'Never Selling', archetype: 'crusher', team: 'HODL Hydraulics',
    lore: 'A hydraulic beak that bites down and does not let go. Six seconds of pressure, then it carries you to the hazards.',
    personality: 'Stubborn to the bone. Once it grabs a position it holds it.',
    colours: { primary: '#7a3fb0', secondary: '#1b1325', accent: '#ffcc00' }, decals: ['diamond-grip', 'down-only', 'bolts'],
    build: {
      chassis: { type: 'box', dims: [0.74, 0.3, 0.88], clearance: 0.02 },
      drive: { type: '4wd', r: 0.16, width: 0.09, speed: 3.5, turn: 3.6, grip: 1.1 },
      weapons: [
        { type: 'beak', length: 0.6, width: 0.22, mass: 14, dps: 28, hold: 6 },
        { type: 'wedge', length: 0.24, height: 0.13, width: 0.66, mass: 5 },
        { type: 'srimech', mass: 3 },
      ],
      armour: { grade: 'heavy', faces: ['left', 'right', 'rear', 'top'] },
      extras: [{ type: 'dome', r: 0.26, h: 0.14, z: -0.2, mass: 3 }],
      invertible: false,
    },
    driver: { aggression: 0.7, caution: 0.35, focus: 0.85, flank: 0.3, patience: 0.5, grudge: 0.6 },
  },
  {
    id: 'hardfork', name: 'HARD FORK', nickname: 'Chain Splitter', archetype: 'hammer', team: 'Consensus Forge',
    lore: 'A 1 m overhead axe on a pneumatic pivot. Splits your top armour into two incompatible versions.',
    personality: 'Methodical. Lines up, waits for the window, and swings with conviction.',
    colours: { primary: '#e2e2e2', secondary: '#3a3f44', accent: '#e03131' }, decals: ['block-height', 'split', 'rivets'],
    build: {
      chassis: { type: 'box', dims: [0.74, 0.26, 0.92], clearance: 0.02 },
      drive: { type: '4wd', r: 0.15, width: 0.08, speed: 3.8, turn: 4.0 },
      weapons: [
        { type: 'hammer', length: 0.95, mass: 12, dmg: 34, refire: 1.5 },
        { type: 'wedge', length: 0.2, height: 0.12, width: 0.72, mass: 4 },
      ],
      armour: { grade: 'medium', faces: ['left', 'right', 'rear', 'front'] },
      extras: [{ type: 'skirt', tilt: 0.5, mass: 1.5 }, { type: 'cage', h: 0.1, mass: 2 }],
      invertible: false,
    },
    driver: { aggression: 0.75, caution: 0.35, focus: 0.75, flank: 0.35, patience: 0.55, grudge: 0.5 },
  },
  {
    id: 'doublespend', name: 'DOUBLE SPEND', nickname: 'Two-Way Cut', archetype: 'sidesaws', team: 'Byzantine Fabrication',
    lore: 'Two articulated arms, one buzzsaw on each. Spends the same opponent twice, once from each side.',
    personality: 'Sneaky and greedy. Loves sliding up alongside and sawing off whatever sticks out.',
    colours: { primary: '#ff7ab6', secondary: '#24151d', accent: '#7af2ff' }, decals: ['nonce', 'cross-cut', 'teeth'],
    build: {
      chassis: { type: 'hex', dims: [0.64, 0.26, 0.82], clearance: 0.02 },
      drive: { type: '4wd', r: 0.15, width: 0.08, speed: 4.3, turn: 4.6 },
      weapons: [
        { type: 'sidearms', length: 0.56, splay: 0.42, r: 0.21, y: 0.08, armMass: 4.5, sawMass: 4, dps: 52, rpm: 4200 },
        { type: 'wedge', length: 0.16, height: 0.1, width: 0.6, mass: 3 },
      ],
      armour: { grade: 'medium', faces: ['rear', 'top', 'left', 'right'] },
      extras: [{ type: 'nose', l: 0.14, mass: 2.5 }],
      invertible: false,
    },
    driver: { aggression: 0.8, caution: 0.3, focus: 0.55, flank: 0.6, patience: 0.35, grudge: 0.5 },
  },
  {
    id: 'burnaddress', name: 'BURN ADDRESS', nickname: '0xDEAD', archetype: 'clamp', team: 'Deflationary Dynamics',
    lore: 'Clamps you, cooks you with a propane nozzle, and carries what is left to the nearest hole.',
    personality: 'Theatrical pyromaniac. Every grab is a supply cut.',
    colours: { primary: '#ff3d00', secondary: '#141414', accent: '#ffb000' }, decals: ['0xdead', 'supply-cut', 'scorch'],
    build: {
      chassis: { type: 'box', dims: [0.76, 0.3, 0.92], clearance: 0.02 },
      drive: { type: '6wd', r: 0.15, width: 0.08, speed: 3.6, turn: 3.6, grip: 1.05 },
      weapons: [
        { type: 'clamp', length: 0.62, width: 0.5, mass: 12, dps: 5, hold: 8 },
        { type: 'forks', length: 0.3, height: 0.05, width: 0.66, tines: 3, mass: 4, liftPower: 1.2 },
        { type: 'flamer', mass: 3, fuel: 26, dps: 9, pos: [0.22, 0.2, 0.3] },
      ],
      armour: { grade: 'medium', faces: ['left', 'right', 'rear'] },
      extras: [{ type: 'mast', h: 0.36, w: 0.16, pos: [-0.2, 0.33, -0.34], mass: 2.5 }],
      invertible: false,
    },
    driver: { aggression: 0.75, caution: 0.3, focus: 0.8, flank: 0.3, patience: 0.4, grudge: 0.55 },
  },
  {
    id: 'frontrunner', name: 'FRONT RUNNER', nickname: 'MEV Bot', archetype: 'wedge', team: 'Sandwich Systems',
    lore: 'A knife-edge fork wedge with a heavy drive train. Gets under you first and pushes you into the next block.',
    personality: 'Hyper-aggressive bully. Scans for hazards and shoves people into them.',
    colours: { primary: '#00c2a8', secondary: '#062a26', accent: '#ffffff' }, decals: ['first-in-line', 'arrow', 'gas-war'],
    build: {
      chassis: { type: 'low_wedge', dims: [0.8, 0.22, 0.96], clearance: 0.015 },
      drive: { type: '4wd', r: 0.135, width: 0.09, speed: 4.6, turn: 4.4, grip: 1.25 },
      weapons: [
        { type: 'forks', length: 0.28, height: 0.04, width: 0.74, tines: 4, mass: 5, liftPower: 1.3 },
        { type: 'forks', at: 'rear', length: 0.22, height: 0.04, width: 0.7, tines: 4, mass: 4, liftPower: 1.1 },
      ],
      armour: { grade: 'heavy', faces: ['left', 'right', 'top'], hpMul: 1.15 },
      invertible: true,
    },
    driver: { aggression: 0.95, caution: 0.15, focus: 0.6, flank: 0.4, patience: 0.1, grudge: 0.4 },
  },
  {
    id: 'flashcrash', name: 'FLASH CRASH', nickname: 'Circuit Breaker', archetype: 'vdisc', team: 'Volatility Works',
    lore: 'A 66 cm vertical disc at 3000 RPM. Turns like a shopping trolley, hits like a margin cascade.',
    personality: 'All-or-nothing. Lines up the uppercut; if it misses it gets spun around.',
    colours: { primary: '#1f6bff', secondary: '#0b0f1f', accent: '#ff2d55' }, decals: ['red-candle', 'halted', 'tick-marks'],
    build: {
      chassis: { type: 'box', dims: [0.62, 0.24, 0.86], clearance: 0.03 },
      drive: { type: '4wd', r: 0.15, width: 0.08, speed: 3.9, turn: 3.3 },
      weapons: [{ type: 'disc', r: 0.34, width: 0.04, z: 0.5, y: 0.2, mass: 16, rpm: 2800, spinUp: 2.2 }],
      armour: { grade: 'medium', faces: ['left', 'right', 'rear', 'top'] },
      extras: [{ type: 'dome', r: 0.2, h: 0.1, z: -0.22, rz: 0.26, mass: 2 }, { type: 'fin', h: 0.18, mass: 1 }],
      invertible: false,
    },
    driver: { aggression: 0.8, caution: 0.3, focus: 0.7, flank: 0.2, patience: 0.55, grudge: 0.6 },
  },
  {
    id: 'sybil', name: 'SYBIL', nickname: 'Three Wallets, One Brain', archetype: 'multibot', team: 'Airdrop Farmers Co-op',
    lore: 'Three 36 kg wedge pods with spiked noses. Counts as one robot; out when two of the three are out.',
    personality: 'Swarming opportunist. Surrounds, pokes, and steals position.',
    colours: { primary: '#9bff4a', secondary: '#1c2a12', accent: '#ff4ad8' }, decals: ['wallet-1', 'wallet-2', 'wallet-3'],
    build: {
      units: 3,
      chassis: { type: 'pod', dims: [0.42, 0.18, 0.5], clearance: 0.015, hp: 125 },
      drive: { type: '2wd', r: 0.115, width: 0.06, speed: 4.4, turn: 5.2, z: -0.05, grip: 1.05 },
      weapons: [
        { type: 'wedge', length: 0.16, height: 0.1, width: 0.42, mass: 2.5, liftPower: 0.9 },
        { type: 'drum', unit: 0, r: 0.09, width: 0.36, mass: 7, rpm: 3200, spinUp: 1.0, teeth: 2, z: 0.31, y: 0.0 },
      ],
      armour: { grade: 'light', faces: ['left', 'right', 'top'] },
      extras: [{ type: 'spikes', dims: [0.3, 0.05, 0.07] }, { type: 'fin', h: 0.12, l: 0.16, mass: 0.6 }],
      invertible: true,
    },
    driver: { aggression: 0.85, caution: 0.2, focus: 0.45, flank: 0.7, patience: 0.2, grudge: 0.35 },
  },
  {
    id: 'bearmarket', name: 'BEAR MARKET', nickname: 'Capitulation Engine', archetype: 'tank', team: 'Drawdown Defence',
    lore: 'A tracked hull with a slewing saw turret. Slow, heavy, and grinds everything down to zero.',
    personality: 'Grim and unstoppable. Takes the long road, but it always arrives.',
    colours: { primary: '#6b5a3a', secondary: '#23201a', accent: '#ff8a00' }, decals: ['-80%', 'claw-marks', 'camo'],
    build: {
      chassis: { type: 'tank_hull', dims: [0.66, 0.26, 1.0], clearance: 0.03 },
      drive: { type: 'tracks', width: 0.13, speed: 2.9, turn: 2.6 },
      weapons: [
        { type: 'turretsaw', r: 0.22, turretMass: 9, boom: 0.62, sawR: 0.24, sawMass: 5, dps: 46, rpm: 3600, rate: 2.4 },
        { type: 'wedge', length: 0.2, height: 0.12, width: 0.9, mass: 4 },
      ],
      armour: { grade: 'heavy', faces: ['front', 'rear', 'top'] },
      extras: [{ type: 'skirt', tilt: 0.35, h: 0.2, mass: 2 }],
      invertible: false,
    },
    driver: { aggression: 0.7, caution: 0.15, focus: 0.8, flank: 0.2, patience: 0.6, grudge: 0.6 },
  },
];

export const ARCHETYPES = ['drum', 'hbar', 'shell', 'flipper', 'crusher', 'hammer', 'sidesaws', 'clamp', 'wedge', 'vdisc', 'multibot', 'tank'];

export function getRobot(id) {
  const r = ROSTER.find((x) => x.id === id);
  if (!r) throw new Error('unknown robot ' + id);
  return r;
}
