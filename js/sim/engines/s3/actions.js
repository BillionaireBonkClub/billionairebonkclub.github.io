// FROZEN SEASON-3 COPY (see engines/s3/engine.js). NEVER EDIT.
// SHARED CONTRACT — the single source of truth for technique timing.
// The sim engine schedules actions with these durations; the robot animator
// animates them with the SAME durations, so impacts line up on screen.
// dur    = total seconds of the action
// impact = fraction of dur (0..1) at which the strike connects / whiffs
// range  = ideal distance (metres, centre-to-centre) for the technique to land
// pos    = which positions the action can be thrown from
// sig    = counts as a "significant strike" in stats
export const ACTIONS = {
  // --- Standing punches ---
  jab:               { kind: 'strike', limb: 'lead_hand', dur: 0.34, impact: 0.45, range: 1.15, target: ['head', 'body'], pos: ['stand'], sig: true,  power: 0.25, stamina: 1.0 },
  cross:             { kind: 'strike', limb: 'rear_hand', dur: 0.46, impact: 0.48, range: 1.15, target: ['head', 'body'], pos: ['stand'], sig: true,  power: 0.55, stamina: 1.6 },
  hook:              { kind: 'strike', limb: 'lead_hand', dur: 0.52, impact: 0.52, range: 0.95, target: ['head', 'body'], pos: ['stand'], sig: true,  power: 0.70, stamina: 2.0 },
  rear_hook:         { kind: 'strike', limb: 'rear_hand', dur: 0.58, impact: 0.52, range: 0.95, target: ['head'],         pos: ['stand'], sig: true,  power: 0.80, stamina: 2.3 },
  uppercut:          { kind: 'strike', limb: 'rear_hand', dur: 0.52, impact: 0.52, range: 0.85, target: ['head', 'body'], pos: ['stand', 'clinch'], sig: true, power: 0.75, stamina: 2.0 },
  overhand:          { kind: 'strike', limb: 'rear_hand', dur: 0.66, impact: 0.55, range: 1.10, target: ['head'],         pos: ['stand'], sig: true,  power: 0.90, stamina: 2.8 },
  superman_punch:    { kind: 'strike', limb: 'rear_hand', dur: 0.80, impact: 0.62, range: 1.45, target: ['head'],         pos: ['stand'], sig: true,  power: 0.80, stamina: 3.5 },
  spinning_backfist: { kind: 'strike', limb: 'rear_hand', dur: 0.85, impact: 0.62, range: 1.05, target: ['head'],         pos: ['stand'], sig: true,  power: 0.85, stamina: 3.5 },
  // --- Standing kicks / knees / elbows (Muay Thai + kickboxing) ---
  teep:              { kind: 'strike', limb: 'lead_leg',  dur: 0.60, impact: 0.50, range: 1.45, target: ['body'],          pos: ['stand'], sig: true,  power: 0.30, stamina: 2.0 },
  leg_kick:          { kind: 'strike', limb: 'rear_leg',  dur: 0.68, impact: 0.50, range: 1.20, target: ['legs'],          pos: ['stand'], sig: true,  power: 0.50, stamina: 2.4 },
  calf_kick:         { kind: 'strike', limb: 'lead_leg',  dur: 0.55, impact: 0.50, range: 1.15, target: ['legs'],          pos: ['stand'], sig: true,  power: 0.40, stamina: 1.8 },
  body_kick:         { kind: 'strike', limb: 'rear_leg',  dur: 0.80, impact: 0.52, range: 1.30, target: ['body'],          pos: ['stand'], sig: true,  power: 0.75, stamina: 3.2 },
  head_kick:         { kind: 'strike', limb: 'rear_leg',  dur: 0.92, impact: 0.55, range: 1.30, target: ['head'],          pos: ['stand'], sig: true,  power: 1.00, stamina: 4.0 },
  spinning_back_kick:{ kind: 'strike', limb: 'rear_leg',  dur: 0.95, impact: 0.60, range: 1.35, target: ['body'],          pos: ['stand'], sig: true,  power: 0.95, stamina: 4.2 },
  knee:              { kind: 'strike', limb: 'rear_leg',  dur: 0.50, impact: 0.50, range: 0.65, target: ['body', 'head'], pos: ['clinch'], sig: true, power: 0.70, stamina: 2.2 },
  flying_knee:       { kind: 'strike', limb: 'rear_leg',  dur: 1.00, impact: 0.62, range: 1.35, target: ['head'],          pos: ['stand'], sig: true,  power: 1.00, stamina: 4.5 },
  elbow:             { kind: 'strike', limb: 'lead_hand', dur: 0.48, impact: 0.50, range: 0.70, target: ['head'],          pos: ['stand', 'clinch'], sig: true, power: 0.80, stamina: 1.8 },
  // --- Kung fu / taekwondo / "AI-extraordinary" techniques (v2) ---
  palm_strike:       { kind: 'strike', limb: 'rear_hand', dur: 0.40, impact: 0.45, range: 1.10, target: ['head', 'body'], pos: ['stand'], sig: true,  power: 0.50, stamina: 1.4 },
  side_kick:         { kind: 'strike', limb: 'lead_leg',  dur: 0.72, impact: 0.52, range: 1.60, target: ['body', 'head'], pos: ['stand'], sig: true,  power: 0.70, stamina: 2.8 },
  axe_kick:          { kind: 'strike', limb: 'rear_leg',  dur: 0.90, impact: 0.60, range: 1.35, target: ['head'],         pos: ['stand'], sig: true,  power: 0.85, stamina: 3.6 },
  spinning_hook_kick:{ kind: 'strike', limb: 'rear_leg',  dur: 1.00, impact: 0.62, range: 1.40, target: ['head'],         pos: ['stand'], sig: true,  power: 1.00, stamina: 4.2 },
  crane_kick:        { kind: 'strike', limb: 'rear_leg',  dur: 0.90, impact: 0.58, range: 1.35, target: ['head'],         pos: ['stand'], sig: true,  power: 0.90, stamina: 4.0 },  // jumping front kick
  tornado_kick:      { kind: 'strike', limb: 'rear_leg',  dur: 1.15, impact: 0.66, range: 1.45, target: ['head'],         pos: ['stand'], sig: true,  power: 1.10, stamina: 5.0 },  // jumping 360 roundhouse
  cage_kick:         { kind: 'strike', limb: 'rear_leg',  dur: 1.35, impact: 0.68, range: 1.50, target: ['head'],         pos: ['stand'], sig: true,  power: 1.15, stamina: 5.5, needsFence: true }, // runs up the fence, flips off it into a kick
  backflip:          { kind: 'misc',  dur: 0.95, pos: ['stand'], stamina: 3.0 },   // SEASON <= 2 ONLY (evasive backflip, root moves back ~1.4 m). The S3 engine never throws it; kept so S2 replays render.
  // v5 (Season 3+): the backflip kick / flash kick. Phases (fractions of dur): plant + sit back 0..takeoff, the lead leg swings up
  // and over while the body inverts, the TRAILING (rear) leg snaps into the face at `impact`, feet back on the canvas at `land`,
  // recover to stance by 1.0. The root drifts BACK `drift` metres (about 0.12 m before impact, the rest between impact and land).
  // Needs >= `room` metres of free space behind. A whiff leaves the thrower open (big recovery).
  somersault_kick:   { kind: 'strike', limb: 'rear_leg',  dur: 1.20, impact: 0.50, range: 1.40, target: ['head'],         pos: ['stand'], sig: true,  power: 1.40, stamina: 5.5, takeoff: 0.22, land: 0.80, drift: 0.6, room: 1.5 },
  // --- Ground strikes (thrown by the top fighter) ---
  gnp_punch:         { kind: 'strike', limb: 'rear_hand', dur: 0.48, impact: 0.55, range: 0.60, target: ['head'],          pos: ['ground_top'], sig: true, power: 0.55, stamina: 1.6 },
  gnp_elbow:         { kind: 'strike', limb: 'lead_hand', dur: 0.55, impact: 0.55, range: 0.60, target: ['head'],          pos: ['ground_top'], sig: true, power: 0.75, stamina: 2.0 },
  gnp_hammerfist:    { kind: 'strike', limb: 'rear_hand', dur: 0.40, impact: 0.55, range: 0.60, target: ['head'],          pos: ['ground_top'], sig: true, power: 0.45, stamina: 1.2 },
  gnp_body:          { kind: 'strike', limb: 'rear_hand', dur: 0.45, impact: 0.55, range: 0.60, target: ['body'],          pos: ['ground_top'], sig: true, power: 0.45, stamina: 1.3 },
  upkick:            { kind: 'strike', limb: 'rear_leg',  dur: 0.55, impact: 0.50, range: 0.90, target: ['head'],          pos: ['ground_bottom'], sig: true, power: 0.80, stamina: 2.0 },
  pass_guard:        { kind: 'grapple', dur: 1.20, impact: 1.00, range: 0.60, pos: ['ground_top'], stamina: 2.5 },   // gpos guard -> half -> side -> mount
  take_back:         { kind: 'grapple', dur: 1.20, impact: 1.00, range: 0.60, pos: ['ground_top'], stamina: 2.8 },   // -> gpos back (bottom becomes ground_back)
  bridge_escape:     { kind: 'grapple', dur: 1.10, impact: 0.60, range: 0.60, pos: ['ground_bottom', 'ground_back'], stamina: 3.0 }, // improve position / reversal
  // --- Grappling transitions ---
  clinch_entry:      { kind: 'grapple', dur: 0.60, impact: 0.60, range: 0.90, pos: ['stand'],  stamina: 1.5 },
  double_leg:        { kind: 'grapple', dur: 1.10, impact: 0.45, range: 1.20, pos: ['stand'],  stamina: 4.0 },  // impact = moment of contact; success ends on the ground
  single_leg:        { kind: 'grapple', dur: 1.30, impact: 0.45, range: 1.00, pos: ['stand'],  stamina: 3.5 },
  body_lock_trip:    { kind: 'grapple', dur: 1.00, impact: 0.50, range: 0.70, pos: ['clinch'], stamina: 3.0 },
  hip_throw:         { kind: 'grapple', dur: 1.20, impact: 0.55, range: 0.70, pos: ['clinch'], stamina: 3.8 },
  sweep:             { kind: 'grapple', dur: 1.10, impact: 0.50, range: 0.60, pos: ['ground_bottom'], stamina: 3.0 },
  stand_up:          { kind: 'grapple', dur: 1.40, impact: 1.00, range: 0.60, pos: ['ground_bottom', 'down'], stamina: 2.5 },
  // --- Submissions (dur is the attempt length; tap or escape happens at the end) ---
  guillotine:        { kind: 'sub', dur: 3.0, pos: ['clinch', 'ground_bottom'], stamina: 4.0 },
  arm_triangle:      { kind: 'sub', dur: 3.5, pos: ['ground_top'],    stamina: 4.0 },
  rear_naked_choke:  { kind: 'sub', dur: 3.5, pos: ['ground_top'],    stamina: 4.0 },
  armbar:            { kind: 'sub', dur: 3.0, pos: ['ground_bottom'], stamina: 4.0 },
  triangle:          { kind: 'sub', dur: 3.5, pos: ['ground_bottom'], stamina: 4.0 },
  kimura:            { kind: 'sub', dur: 3.0, pos: ['ground_top'],    stamina: 3.5 },
  // --- Non-attacking ---
  feint:             { kind: 'misc', dur: 0.30, pos: ['stand'], stamina: 0.2 },
  taunt:             { kind: 'misc', dur: 1.20, pos: ['stand'], stamina: 0.0 },
};

// Defensive reactions the engine can attach to a strike outcome.
export const DEFENCES = ['blocked', 'slipped', 'rolled', 'checked', 'parried', 'missed'];

// Positions (per fighter).
export const POSITIONS = ['stand', 'clinch', 'ground_top', 'ground_bottom', 'ground_back', 'down', 'stunned', 'corner', 'celebrate', 'ko'];

// Octagon geometry (metres). Fence is an octagon whose flat sides are APOTHEM from centre.
export const OCTAGON = { apothem: 4.5, fenceHeight: 1.8, startOffset: 3.0 };

// v2: ground sub-positions carried in frames as F.gpos while pos is ground_top/ground_bottom/ground_back.
export const GPOS = ['guard', 'half', 'side', 'mount', 'back'];

export const FIGHT = { rounds: 2, roundSecs: 60, hz: 20 };
