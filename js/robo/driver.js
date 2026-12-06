// ROBO ARENA driver agent: one per robot (drives every unit of a multibot). Perception in, throttle/turn out, plus
// thought events. r2: driver MEMORY (per-opponent / per-archetype notes from published results, js/robo/memory.js) biases
// tactics vs each opponent and is voiced in the feed (kind 'memory'); FORM (a seeded good/bad day) nudges the driver.
// Two layers: a TACTICAL layer (robot level: engage / retreat / hit-and-run / bait / vulture, with
// re-engage triggers and anti-passivity guards) and the unit STEERING layer (aim, push goals, hazard avoidance). Deterministic: seeded Rng passed in, dmath trig only, no Math.random / Date.
import { datan2, wrap, clamp, dsin, dcos, r3 } from './dmath.js';
import { biasFor, memoryNotes } from './memory.js';

const WPN = { drum: 'drum', vdisc: 'disc', hbar: 'bar', shell: 'shell', flipper: 'flipper', wedge: 'wedge', crusher: 'beak', clamp: 'clamp', hammer: 'axe', sidesaws: 'saws', tank: 'saw', multibot: 'swarm' };
// candidate break-away spots (two rings + the centre), fixed order for determinism
const CAND = [{ x: 0, z: 0 }];
for (let i = 0; i < 12; i++) CAND.push({ x: 5.2 * dsin(i * 0.5235987755982988), z: 5.2 * dcos(i * 0.5235987755982988) });
for (let i = 0; i < 8; i++) CAND.push({ x: 2.9 * dsin(0.39269908169872414 + i * 0.7853981633974483), z: 2.9 * dcos(0.39269908169872414 + i * 0.7853981633974483) });

const STYLE = {
  drum: 'spinner', vdisc: 'spinner', hbar: 'spinner', shell: 'spinner',
  flipper: 'flipper', wedge: 'pusher', crusher: 'grab', clamp: 'grab', hammer: 'hammer', sidesaws: 'saw', tank: 'saw', multibot: 'swarm',
};

export class DriverAgent {
  constructor(robot, rng, { memory = null, form = 0 } = {}) {
    this.id = robot.id;
    this.name = robot.name;
    this.arch = robot.archetype;
    this.style = STYLE[robot.archetype] || 'pusher';
    // form: a good day sharpens the driver a little, a bad day makes it nervy (more cautious, less focused)
    const d0 = robot.driver;
    this.form = form;
    this.base = { ...d0, aggression: clamp(d0.aggression + 0.08 * form, 0, 1), caution: clamp(d0.caution - 0.08 * form, 0, 1), focus: clamp(d0.focus + 0.1 * form, 0, 1) };
    this.p = this.base;
    this.memo = memory;          // MemoryInput (docs/robo-api.md v2) or null
    this.bias = null;            // bias vs the current target
    this.biasOf = new Map();     // oppId -> bias
    this.memSaid = 0; this.memCodes = new Set(); this.notes = null; this.formSaid = false;
    this.rng = rng;
    this.target = null;
    this.targetSince = -99;
    this.nextRetarget = 0;
    this.lastThought = -99;
    this.thoughts = [];
    this.u = new Map(); // per-unit memory
    this.retreatUntil = -1;
    this.lastRetreat = -99;
    this.orbitSign = rng.chance(0.5) ? 1 : -1;
    this.flankSign = rng.chance(0.5) ? 1 : -1;
    this.lastContact = 0;
    this.idleBoost = 0;
    // tactical layer
    const p = this.p;
    this.tac = { mode: 'engage', since: 0, lastSwitch: 4, disT: 0, point: null, pointT: -99, maxT: 0, why: '', baitCool: 0, tpCool: 0, retreats: 0 };
    this.hist = []; // [t, dealt, taken] triples over the last ~5 s
    this.minEngage = 3.2 + p.aggression * 3 - p.caution * 1.2;
    this.lastRpm = 0;
    this.vocab = new Map(); // kind -> next phrase index (rotating text, no immediate repeats)
  }
  say(t, kind, opts, why = null) { // pick the next phrase for this kind (rotating), always logged
    const i = this.vocab.get(kind) ?? this.rng.int(0, opts.length - 1);
    this.vocab.set(kind, (i + 1) % opts.length);
    this.lastThought = t;
    const th = { t: r3(t), robot: this.id, kind, text: opts[i % opts.length] };
    if (why) th.why = why;
    this.thoughts.push(th);
  }
  think(t, kind, text, force = false) {
    if (!force && t - this.lastThought < 2.5) return;
    this.lastThought = t;
    this.thoughts.push({ t: r3(t), robot: this.id, kind, text });
  }
  mem(key) {
    let m = this.u.get(key);
    if (!m) { m = { stuckT: 0, unstickUntil: -1, unstickTurn: 1, pushT: 0, backoffUntil: -1, lastRpm: 0 }; this.u.set(key, m); }
    return m;
  }

  chooseTarget(P, t) {
    const me = P.me;
    const foes = P.others.filter((o) => o.team !== me.team && o.alive);
    if (!foes.length) { this.target = null; return; }
    // 2v2 rescue: a team-mate is on its back / stuck / held -> go for whoever is on it (bypasses the retarget timer)
    const mate = P.others.find((o) => o.team === me.team && o.alive);
    if (mate && (mate.helpless || mate.heldBy) && !(this.rescueUntil > t)) {
      let saviour = null, bd = 1e9;
      for (const f of foes) {
        if (mate.heldBy === f.id) { saviour = f; break; }
        const dx = f.centre.x - mate.centre.x, dz = f.centre.z - mate.centre.z, d = dx * dx + dz * dz;
        if (d < bd) { bd = d; saviour = f; }
      }
      this.rescueUntil = t + 6;
      if (saviour) {
        this.target = saviour.id; this.targetSince = t; this.nextRetarget = t + 4;
        if (this.tac.mode !== 'engage') this.setMode(t, 'engage', 'rescue');
        this.say(t, 'rescue', [`${this.name} races across to help ${mate.name}!`, `${this.name} goes after ${saviour.name} to get it off ${mate.name}.`, `Team-mate in trouble: ${this.name} piles in on ${saviour.name}.`], mate.heldBy ? 'held' : 'stuck');
        return;
      }
    }
    if (this.target && t < this.nextRetarget && foes.some((f) => f.id === this.target)) return;
    const c = me.centre;
    let leaderDealt = 0, leader = null;
    for (const o of P.others) if (o.alive && o.dealt > leaderDealt) { leaderDealt = o.dealt; leader = o.id; }
    let best = null, bestS = -1e9, curS = -1e9;
    for (const o of foes) {
      const dx = o.centre.x - c.x, dz = o.centre.z - c.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      let s = 3 / (d + 1) + (1 - o.hp) * 1.6 * (1 - this.p.focus * 0.3);
      if (o.id === me.lastHitBy) s += 1.2 * this.p.grudge;
      if (P.mode === 'ffa4' && o.id === leader && leaderDealt > 60) s += 0.9; // gang up on the leader
      if (o.helpless) s += 1.0; // finish it / push it
      if (mate && mate.target === o.id) s += 0.9; // 2v2: focus fire with the team-mate
      if (this.memo) { const b = this.biasFor(o); s += 0.5 * b.revenge + 0.3 * b.confidence; } // memory: payback / a known victim
      s += this.rng.range(0, 0.35);
      if (o.id === this.target) { curS = s; s *= 1.25 + this.p.focus * 0.3; }
      if (s > bestS) { bestS = s; best = o; }
    }
    if (best && best.id !== this.target) {
      const prev = this.target;
      this.target = best.id;
      this.targetSince = t;
      if (mate && mate.target === best.id && P.mode === '2v2') this.say(t, 'focus', [`${this.name} and ${mate.name} double up on ${best.name}.`, `${this.name} joins ${mate.name} on ${best.name}: two on one.`, `Focus fire: ${this.name} piles onto ${best.name} too.`]);
      else if (prev) this.think(t, 'target', `${this.name} switches to ${best.name}${best.id === me.lastHitBy ? ' (payback)' : ''}.`);
      else this.think(t, 'target', `${this.name} locks onto ${best.name}.`, true);
    }
    this.nextRetarget = t + 1.5 + this.p.focus * 2.5 + this.rng.range(0, 1);
  }

  biasFor(o) {
    let b = this.biasOf.get(o.id);
    if (!b) { b = biasFor(this.memo, o.id, o.archetype); this.biasOf.set(o.id, b); }
    return b;
  }
  // driver params vs the current target: base (form) + memory bias
  applyBias(tgt) {
    const b = tgt && this.memo ? this.biasFor(tgt) : null;
    this.bias = b;
    if (!b || (!b.respect && !b.confidence)) { this.p = this.base; return; }
    const q = this.base;
    this.p = { ...q, aggression: clamp(q.aggression + 0.15 * b.confidence - 0.12 * b.respect, 0, 1), caution: clamp(q.caution + 0.3 * b.respect, 0, 1),
      patience: clamp(q.patience + 0.15 * b.respect, 0, 1), flank: b.respect > 0.3 ? Math.max(q.flank, 0.6) : q.flank };
  }
  // memory + form lines in the feed (a few per match, early on, then when a remembered tactic is used)
  sayMemory(t, note, opp) {
    if (this.memSaid >= 3 || this.memCodes.has(note.code + ':' + (note.opp || ''))) return;
    this.memSaid++; this.memCodes.add(note.code + ':' + (note.opp || ''));
    this.lastThought = t;
    const th = { t: r3(t), robot: this.id, kind: 'memory', text: `${this.name}: "${note.text}"`, why: note.code };
    if (opp || note.opp) th.opp = opp || note.opp;
    if (note.ref) th.ref = note.ref;
    this.thoughts.push(th);
  }
  memoryThoughts(P, t) {
    if (!this.memo) return;
    if (!this.notes) {
      const foes = P.others.filter((o) => o.team !== P.me.team);
      const archOf = {}, names = {};
      for (const o of foes) { archOf[o.id] = o.archetype; names[o.id] = o.name; }
      this.notes = memoryNotes(this.memo, foes.map((o) => o.id), archOf, names);
    }
    const first = 1.2 + 0.7 * (P.me.idx || 0);
    if (this.memSaid === 0 && t >= first && this.notes.length) {
      const n = this.notes.find((x) => x.opp === this.target) || this.notes[0];
      this.sayMemory(t, n);
    }
    if (!this.formSaid && t >= first + 2.2 && Math.abs(this.form) > 0.55) {
      this.formSaid = true; this.lastThought = t;
      const good = this.form > 0;
      const txt = good ? [`${this.name} looks sharp today: crisp, confident driving.`, `${this.name}'s driver is on it today: every line is clean.`]
        : [`${this.name} looks nervy today: twitchy on the sticks.`, `Something's not right with ${this.name} today: hesitant driving.`];
      this.thoughts.push({ t: r3(t), robot: this.id, kind: 'form', text: txt[this.rng.int(0, txt.length - 1)], why: good ? 'good' : 'bad' });
    }
  }

  // returns [{ key, throttle, turn, release }]
  decide(P, t) {
    const prevT = this.target;
    this.chooseTarget(P, t);
    const out = [];
    const tgt = this.target ? P.others.find((o) => o.id === this.target) : null;
    if (this.target !== prevT || (this.memo && !this.bias && tgt)) this.applyBias(tgt);
    this.memoryThoughts(P, t);
    if (t - P.me.lastContact < 0.5) this.lastContact = t;
    const idle = t - Math.max(this.lastContact, 0);
    this.idleBoost = clamp((idle - 5) / 10, 0, 0.6);
    this.plan(P, t, tgt);
    for (const u of P.me.units) {
      if (!u.alive) continue;
      out.push(this.decideUnit(P, t, u, tgt));
    }
    return out;
  }

  decideUnit(P, t, u, tgt) {
    const m = this.mem(u.key);
    const res = { key: u.key, throttle: 0, turn: 0, release: false };
    if (!tgt) { // nobody left: idle in the middle
      return this.steer(res, u, { x: 0, z: 0 }, 0.3, P, false);
    }
    // nearest unit of the target robot
    let tu = tgt.units[0], bd = 1e9;
    for (const x of tgt.units) {
      if (!x.alive && tgt.units.some((y) => y.alive)) continue;
      const dx = x.pos.x - u.pos.x, dz = x.pos.z - u.pos.z, d = dx * dx + dz * dz;
      if (d < bd) { bd = d; tu = x; }
    }
    const dx = tu.pos.x - u.pos.x, dz = tu.pos.z - u.pos.z;
    const dist = Math.sqrt(dx * dx + dz * dz);
    const bearing = wrap(datan2(dx, dz) - u.yaw);   // where the target is, relative to my nose
    const theirBearing = wrap(datan2(-dx, -dz) - tu.yaw); // where I am, relative to their nose
    const contact = dist < u.radius + tu.radius + 0.35;
    const aggr = clamp(this.p.aggression + this.idleBoost, 0, 1.2);

    // unstick
    if (t < m.unstickUntil) { res.throttle = -0.8; res.turn = m.unstickTurn; return res; }
    if (u.cmdThrottle > 0.4 && u.speed < 0.12 && !contact && u.grounded) {
      m.stuckT += P.dt;
      if (m.stuckT > 1.2) {
        m.stuckT = 0; m.unstickUntil = t + 0.8; m.unstickTurn = this.rng.chance(0.5) ? 1 : -1;
        this.think(t, 'unstick', `${this.name} is wedged on something, backing out.`);
      }
    } else m.stuckT = 0;

    // holding someone (grab): carry to a hazard
    if (P.me.holding) {
      const goal = this.pushGoal(P, tu.pos, true);
      if (goal && goal.kind !== 'wall' && this.saidCarry !== P.me.holdSince) this.saidCarry = P.me.holdSince, this.think(t, 'carry', `${this.name} has ${tgt.name} in its grip, heading for the ${goal.label}.`, true);
      return this.steer(res, u, goal ? goal.p : { x: 0, z: 0 }, 0.9, P, true);
    }

    // tactical modes (retreat / hit-and-run / bait / vulture) take over the steering
    if (this.tac.mode !== 'engage') return this.tacticalUnit(P, t, u, tu, tgt, res, dist, bearing);

    // after-hit back-off (spinners regain RPM)
    if (t < m.backoffUntil) { res.throttle = -0.7; res.turn = clamp(-bearing, -1, 1) * 0.5; return res; }
    // stalemate breaker: in contact but nobody has moved for 3 s -> back off and come again
    if (!m.anchor || !contact) m.anchor = { x: u.pos.x, z: u.pos.z, t };
    else if (t - m.anchor.t > 3) {
      const mx = u.pos.x - m.anchor.x, mz = u.pos.z - m.anchor.z;
      if (mx * mx + mz * mz < 0.3 * 0.3 && !P.me.holding) {
        m.backoffUntil = t + 0.7 + this.rng.range(0, 0.6);
        this.orbitSign = -this.orbitSign; this.flankSign = -this.flankSign;
        this.think(t, 'reset', `${this.name} breaks off the shoving match and resets.`);
      }
      m.anchor = { x: u.pos.x, z: u.pos.z, t };
    }

    let aim = { x: tu.pos.x + tu.vel.x * 0.25, z: tu.pos.z + tu.vel.z * 0.25 };
    let speed = 0.65 + 0.35 * clamp(aggr, 0, 1);
    let pushing = false;

    const s = P.me.armed ? this.style : 'pusher';
    if (!P.me.armed && !this.saidDisarmed) { this.saidDisarmed = true; this.think(t, 'disarmed', `${this.name} has lost its weapon: it is a pusher now.`, true); }
    if (s === 'spinner') {
      const gate = 0.45 + this.p.patience * 0.35 - this.idleBoost * 0.5;
      if (P.me.rpmFrac < gate && dist > 1.6 && t < 25) {
        // circle at range while the weapon spins up
        const a = datan2(u.pos.x - tu.pos.x, u.pos.z - tu.pos.z) + this.orbitSign * 0.7;
        aim = { x: tu.pos.x + dsin(a) * 3.2, z: tu.pos.z + dcos(a) * 3.2 };
        speed = 0.55;
        this.think(t, 'spinup', `${this.name} circles, letting the ${this.arch === 'shell' ? 'shell' : 'weapon'} wind up.`);
      } else {
        if (this.arch === 'shell' && contact && P.me.rpmFrac < 0.25) {
          m.backoffUntil = t + 0.5 + this.p.patience * 0.6;
          this.think(t, 'backoff', `${this.name} lands it and peels away to spin back up.`);
        }
        if (this.arch === 'hbar') { // hit with the bar tip: aim off-centre
          aim = { x: aim.x + dcos(u.yaw) * 0.3 * this.orbitSign, z: aim.z - dsin(u.yaw) * 0.3 * this.orbitSign };
        }
        speed = 0.85 + 0.15 * aggr;
      }
      m.lastRpm = P.me.rpmFrac;
    } else {
      // flank dangerous fronts (spinners facing me)
      const danger = tgt.frontDanger && Math.abs(theirBearing) < 0.7 && dist > 1.2 && dist < 5;
      if (danger && (this.p.flank > 0.3 || s === 'flipper' || s === 'pusher')) {
        const b = this.bias;
        if (b && b.avoidSide && this.memNoteFor(tgt.id, 'lost_part')) {
          // remembered weak side: approach so its weapon passes my strong side (their left = my right on the way in)
          this.flankSign = b.avoidSide === 'left' ? 1 : -1;
          this.sayMemory(t, this.memNoteFor(tgt.id, 'lost_part'), tgt.id);
        }
        const side = this.flankSign;
        const px = dcos(tu.yaw) * side, pz = -dsin(tu.yaw) * side; // their left/right
        aim = { x: tu.pos.x + px * 1.8 - dsin(tu.yaw) * 0.4, z: tu.pos.z + pz * 1.8 - dcos(tu.yaw) * 0.4 };
        speed = 1.0;
        this.think(t, 'flank', `${this.name} swings wide to dodge ${tgt.name}'s weapon.`);
      }
      // push / carry toward hazards once the target is on my nose
      const ph = this.bias ? this.bias.pushHazard : 0;
      if (contact && Math.abs(bearing) < 0.6 && (s === 'pusher' || s === 'flipper' || s === 'swarm' || s === 'grab' || tgt.helpless || this.rng.chance(0.15 + 0.35 * ph))) {
        m.pushT += P.dt;
        if (m.pushT > 7 + this.p.patience * 2 && tu.speed < 0.3) { // pin limit: let go and re-engage
          m.pushT = 0; m.backoffUntil = t + 1.0;
          this.think(t, 'release', `${this.name} has to release the pin.`);
        } else {
          const goal = this.pushGoal(P, tu.pos, false);
          if (goal) {
            aim = { x: goal.p.x, z: goal.p.z };
            pushing = true;
            if (goal.kind !== 'wall') {
              const n = ph > 0 && (goal.kind === 'pit' || goal.kind === 'out') ? this.memNoteFor(tgt.id, 'beat_before') : null;
              if (n) this.sayMemory(t, n, tgt.id);
              else this.think(t, 'push', `${this.name} drives ${tgt.name} toward the ${goal.label}!`);
            }
          }
          speed = 1.0;
        }
      } else if (!contact) m.pushT = Math.max(0, m.pushT - P.dt);
      if (s === 'hammer' && dist < 1.3 && Math.abs(bearing) < 0.35) speed = 0.35; // hold position for the swing
      if (s === 'swarm') { // spread the pods around the target
        const k = u.idx - 1;
        if (!contact && dist > 1.2) {
          const a = datan2(u.pos.x - tu.pos.x, u.pos.z - tu.pos.z) + k * 0.5;
          aim = { x: tu.pos.x + dsin(a) * 0.6, z: tu.pos.z + dcos(a) * 0.6 };
        }
      }
    }
    return this.steer(res, u, aim, speed, P, pushing);
  }

  // ======================= TACTICAL LAYER =======================
  // Robot-level mode machine, evaluated every AI tick (30 Hz):
  //   engage   -> retreat   (losing the exchange over ~5 s / badly hurt / disarmed vs a live weapon / being ganged)
  //            -> hitrun    (spinner: landed a big hit and lost its RPM: peel away and spin back up)
  //            -> bait      (wedge / flipper vs a spun-up front spinner: hold just outside range, wait for it to commit)
  //            -> vulture   (ffa4: my target is busy with someone else: circle and wait to third-party the loser)
  //   any      -> engage    (re-engage: weapon back up, opponent exposed / turned / stuck, cornered, time limit, the
  //                          match clock or the idle timer: no passivity loops)
  // Guards: a minimum engage time between disengages, a cap on total disengaged time (28 % of the match), and the
  // idle timer (no contact for ~9 s) forces a re-engage.
  plan(P, t, tgt) {
    const me = P.me, T = this.tac, p = this.p;
    this.hist.push(t, me.dealt, me.taken);
    while (this.hist.length > 3 && t - this.hist[0] > 5) this.hist.splice(0, 3);
    const dD = me.dealt - this.hist[1], dT = me.taken - this.hist[2];
    if (T.mode !== 'engage') T.disT += P.dt;
    if (!tgt) { if (T.mode !== 'engage') this.setMode(t, 'engage', 'none'); return; }
    const dx = tgt.centre.x - me.centre.x, dz = tgt.centre.z - me.centre.z;
    const dist = Math.sqrt(dx * dx + dz * dz);
    const rr = (me.units[0].radius || 0.5) + (tgt.units[0].radius || 0.5);
    const gap = dist - rr;
    const left = (P.secs || 180) - t;
    const pressure = left < 35 || this.idleBoost > 0.42;
    const capped = T.disT > 0.34 * Math.max(25, t);
    const rpm = me.rpmFrac;
    const elapsed = t - T.since;
    const foeName = tgt.name, wpn = WPN[tgt.archetype] || 'weapon';
    // who is on me (ffa gang) + is my target busy with someone else (ffa third-party)
    let onMe = 0, busy = null;
    for (const o of P.others) {
      if (!o.alive || o.team === me.team) continue;
      const ox = o.centre.x - me.centre.x, oz = o.centre.z - me.centre.z;
      if (o.target === me.id && ox * ox + oz * oz < 2.6 * 2.6) onMe++;
    }
    if (P.mode === 'ffa4') for (const o of P.others) {
      if (!o.alive || o.id === tgt.id) continue;
      const ox = o.centre.x - tgt.centre.x, oz = o.centre.z - tgt.centre.z;
      const r2 = (o.units[0].radius || 0.5) + (tgt.units[0].radius || 0.5) + 0.6;
      if (ox * ox + oz * oz < r2 * r2) { busy = o; break; }
    }
    const theirBearing = (() => { const tu = tgt.units.find((u) => u.alive) || tgt.units[0]; return Math.abs(wrap(datan2(me.centre.x - tu.pos.x, me.centre.z - tu.pos.z) - tu.yaw)); })();
    if (T.mode === 'engage') {
      this.lastRpmSeen = Math.max(this.lastRpmSeen || 0, rpm);
      // the target breaks away: chase it down, or let it go and take the middle (spin up, reset)?
      const fleeing = (tgt.tac === 'retreat' || tgt.tac === 'hitrun') && tgt.target === me.id;
      if (!pressure && !me.holding && fleeing && this.lastFleeSeen !== tgt.id + ':' + Math.floor(t)) {
        this.lastFleeSeen = tgt.id + ':' + Math.floor(t);
        if (!this.fleeDecided || t - this.fleeDecided > 4) {
          this.fleeDecided = t;
          let chase = 0.05 + p.aggression * 0.35 + (tgt.hp < me.hp - 0.15 ? 0.2 : 0) - (this.style === 'spinner' && rpm < 0.8 ? 0.3 : 0) - p.patience * 0.15;
          if (P.mode === 'ffa4') chase -= 0.1;
          if (this.rng.chance(clamp(chase, 0.05, 0.75))) {
            this.say(t, 'pursue', [`${this.name} smells blood and chases ${foeName} down.`, `${this.name} won't let ${foeName} get away.`, `${this.name} follows ${foeName} all the way.`], 'chase');
          } else {
            T.maxT = 2 + p.patience * 2.5;
            this.setMode(t, 'reset', 'let_go');
            this.say(t, 'reposition', [`${this.name} lets ${foeName} go and takes the centre of the arena.`, `${this.name} doesn't chase: it resets and waits.`, `${this.name} holds its ground and lets ${foeName} come back to it.`, `No chase from ${this.name}: it squares up in open floor.`], 'let_go');
            this.lastRpm = rpm;
            return;
          }
        }
      }
      if (pressure || capped || tgt.helpless || me.holding) { this.lastRpm = rpm; return; }
      const settled = t - T.lastSwitch >= this.minEngage;
      const near = gap < 1.2;
      let why = null, mode = 'retreat';
      const drop = this.lastRpm - rpm;
      if (this.style === 'spinner' && me.armed && t - T.lastSwitch > 1.2 && drop > 0.18 && rpm < 0.72 && gap < 1.8 && this.rng.chance(0.35 + p.patience * 0.55)) { why = 'hitrun'; mode = 'hitrun'; }
      else if (!settled) why = null;
      else if (near && dT > 16 && dT > dD * (1.25 + p.aggression * 0.9)) why = 'losing';
      else if (near && me.hp < 0.3 + p.caution * 0.12 && tgt.hp > me.hp + 0.12 && this.rng.chance(0.03 + p.caution * 0.05)) why = 'hurt';
      else if (near && !me.armed && tgt.armed && tgt.frontDanger && theirBearing < 0.8) why = 'disarmed';
      else if (P.mode !== '1v1' && onMe >= 2 && near) { why = 'gang'; }
      if (why) {
        T.maxT = mode === 'hitrun' ? 3.4 : 3.2 + p.caution * 3.5 + p.patience * 1.5 + (why === 'hurt' ? 1.5 : 0);
        this.setMode(t, mode, why);
        const txt = {
          hitrun: [`${this.name} lands it and peels away to spin back up.`, `Hit and run from ${this.name}: in, bang, out again.`, `${this.name} backs off to wind the weapon back up.`, `${this.name} takes its shot and gets out of there.`],
          losing: [`${this.name} backs off: it has had enough of that ${wpn}.`, `${this.name} is losing that exchange and breaks away.`, `${this.name} gets out of there: ${foeName} was winning that one.`, `Too hot for ${this.name}: it retreats from the ${wpn}.`],
          hurt: [`${this.name} is smoking and backs off to regroup.`, `${this.name} limps away to buy some time.`, `Badly hurt, ${this.name} runs for open floor.`],
          disarmed: [`No weapon left: ${this.name} stays away from that ${wpn}.`, `${this.name} has nothing to hit back with and keeps its distance.`],
          gang: [`${this.name} is being ganged up on and slips out of the crowd.`, `Two on one: ${this.name} gets out of the sandwich.`, `${this.name} escapes the pile-up.`],
        }[why];
        this.say(t, mode === 'hitrun' ? 'hitrun' : why === 'gang' ? 'avoid_gang' : 'retreat', txt, why);
      } else if ((this.style === 'pusher' || this.style === 'flipper') && me.armed !== false && tgt.frontDanger && theirBearing < 0.7 && gap > 0.8 && gap < 3.2 && t > T.baitCool && left > 50) {
        T.maxT = 2.2 + p.patience * 1.6; T.baitCool = t + 9;
        this.setMode(t, 'bait', 'spinner');
        this.say(t, 'bait', [`${this.name} hangs just outside the ${wpn}, daring ${foeName} to commit.`, `${this.name} feints and waits for ${foeName} to overreach.`, `Cat and mouse: ${this.name} baits the ${wpn}.`], 'spinner');
      } else if (settled && busy && gap > 0.8 && t > T.tpCool && tgt.hp > 0.3) {
        T.maxT = 2.5 + p.patience * 2.5; T.tpCool = t + 10;
        this.setMode(t, 'vulture', 'busy');
        this.vultureOn = busy.id;
        this.say(t, 'third_party', [`${this.name} lets ${foeName} and ${busy.name} fight it out, waiting to pounce.`, `${this.name} circles the brawl like a vulture.`, `${this.name} hangs back while ${foeName} and ${busy.name} trade blows.`], 'wait');
      }
      this.lastRpm = rpm;
      return;
    }
    // ---- disengaged: re-engage triggers ----
    let back = null;
    if (pressure) back = left < 35 ? 'clock' : 'idle';
    else if (capped) back = 'cap';
    else if (tgt.helpless) back = 'exposed';
    else if (T.mode === 'hitrun' && rpm > 0.88 && elapsed > 1.2) back = 'spun_up';
    else if (T.mode === 'bait' && gap < 1.2 && elapsed > 0.4) back = 'counter';
    else if (T.mode === 'bait' && !tgt.frontDanger) back = 'weapon_down';
    else if (T.mode === 'vulture') {
      const o = P.others.find((x) => x.id === this.vultureOn);
      if (!busy || !o || !o.alive) back = 'third_party';
      else if (tgt.hp < 0.45 || o.hp < 0.4) back = 'third_party';
      else if (onMe) back = 'attacked';
    } else if (T.mode === 'retreat' && tgt.stalled) back = 'stalled';
    else if (T.mode === 'reset' && tgt.tac === 'engage' && elapsed > 0.6 && gap < 3.5) back = 'meet';
    const pursued = tgt.tac === 'engage' && tgt.target === me.id;
    if (!back && T.mode !== 'vulture' && T.mode !== 'reset' && gap < 0.45 && elapsed > 1.6 && (pursued || elapsed > 2.6)) back = 'cornered';
    if (!back && T.mode === 'reset' && gap < 0.6 && elapsed > 0.8) back = 'meet';
    if (!back && (T.mode === 'retreat' || T.mode === 'hitrun') && theirBearing > 2.3 && gap > 0.8 && gap < 3 && elapsed > 2.2 + p.caution && (!tgt.frontSpinner || this.style !== 'spinner' || rpm > 0.6)) back = 'opening';
    if (!back && elapsed > T.maxT) back = 'time';
    if (back) {
      if (T.mode === 'vulture' && back === 'third_party') {
        // pounce on the weaker of the two
        const o = P.others.find((x) => x.id === this.vultureOn);
        if (o && o.alive && o.team !== me.team && o.hp < tgt.hp) { this.target = o.id; this.targetSince = t; this.nextRetarget = t + 4; }
        const v = P.others.find((x) => x.id === this.target) || tgt;
        this.setMode(t, 'engage', back);
        this.say(t, 'third_party', [`${this.name} pounces on a weakened ${v.name}!`, `Third-party! ${this.name} steals in on ${v.name}.`, `${this.name} picks its moment and hits ${v.name} while it is distracted.`], 'pounce');
        return;
      }
      const txt = {
        clock: [`The clock is running down: ${this.name} has to go and win it.`, `${this.name} knows the judges are watching and goes back in.`],
        idle: [`${this.name} has waited long enough and charges back in.`, `No more dancing: ${this.name} goes again.`, `${this.name} stops circling and attacks.`],
        cap: [`${this.name} cannot run forever: back into the fight.`, `${this.name} turns and commits.`],
        exposed: [`${foeName} is in trouble and ${this.name} goes for the kill!`, `${this.name} sees ${foeName} stranded and moves in.`],
        spun_up: [`Weapon back to full speed: ${this.name} comes again.`, `${this.name} is spun up and lining up another hit.`, `Full RPM: ${this.name} turns back in.`],
        counter: [`${foeName} commits and ${this.name} counters!`, `The bait works: ${this.name} drives in under ${foeName}.`],
        weapon_down: [`${foeName}'s weapon is slowing: ${this.name} attacks.`, `${this.name} sees the ${wpn} winding down and goes in.`],
        stalled: [`${foeName}'s weapon has stalled: ${this.name} takes the chance!`],
        attacked: [`${this.name} is jumped while waiting and has to fight.`],
        cornered: [`${this.name} is cornered and has to fight back.`, `Nowhere left to run: ${this.name} turns on ${foeName}.`],
        opening: [`${foeName} turns its back and ${this.name} pounces.`, `${this.name} spots an opening behind ${foeName}.`],
        meet: [`${this.name} meets ${foeName} head on.`, `${foeName} comes back and ${this.name} is ready for it.`, `${this.name} goes to meet ${foeName}.`],
        time: [`${this.name} has regrouped and goes back in.`, `${this.name} squares up to ${foeName} again.`, `Back on the attack: ${this.name}.`, `${this.name} re-engages.`],
        none: null,
      }[back];
      this.setMode(t, 'engage', back);
      if (txt) this.say(t, 'reengage', txt, back);
    }
    this.lastRpm = rpm;
  }

  memNoteFor(opp, code) { return this.notes ? this.notes.find((n) => n.opp === opp && n.code === code) || null : null; }

  setMode(t, mode, why) {
    const T = this.tac;
    if (mode !== 'engage') T.retreats++;
    T.mode = mode; T.since = t; T.lastSwitch = t; T.why = why; T.point = null; T.pointT = -99;
  }

  // unit steering while disengaged
  tacticalUnit(P, t, u, tu, tgt, res, dist, bearing) {
    const T = this.tac;
    const mode = T.mode, elapsed = t - T.since;
    if (mode === 'bait') { // hold ~1.9 m outside their weapon, sliding sideways, nose on them
      const a = datan2(u.pos.x - tu.pos.x, u.pos.z - tu.pos.z) + this.orbitSign * 0.35;
      const R = 1.5 + u.radius + tu.radius * 0.5;
      const aim = { x: tu.pos.x + dsin(a) * R, z: tu.pos.z + dcos(a) * R };
      if (dist < R - 0.4) { res.throttle = -0.6; res.turn = clamp(bearing * 2, -1, 1); return res; }
      return this.steer(res, u, aim, 0.55, P, false);
    }
    if (mode === 'reset') { // take a central spot (off hazards), nose on them, let the weapon wind up
      if (elapsed < 0.6 && dist < 2) { res.throttle = -0.7; res.turn = clamp(bearing * 1.5, -1, 1); return res; }
      if (!T.point) { const np = this.escapePoint(P, u, tgt, true); T.point = np; T.pointScore = np.score; }
      const d = Math.sqrt((T.point.x - u.pos.x) * (T.point.x - u.pos.x) + (T.point.z - u.pos.z) * (T.point.z - u.pos.z));
      if (d < 0.8) { res.turn = clamp(bearing * 2.2, -1, 1); res.throttle = 0.05; return res; }
      return this.steer(res, u, T.point, 0.7, P, false);
    }
    if (mode === 'vulture') { // circle the brawl at ~3 m
      const a = datan2(u.pos.x - tu.pos.x, u.pos.z - tu.pos.z) + this.orbitSign * 0.45;
      const aim = { x: tu.pos.x + dsin(a) * 3.0, z: tu.pos.z + dcos(a) * 3.0 };
      return this.steer(res, u, aim, 0.6, P, false);
    }
    // retreat / hitrun: first break contact straight away from them (reverse if they're on my nose), then run to the
    // best open spot
    if ((elapsed < 1.1 && dist < 2.6) || dist < 1.3) {
      let ax = u.pos.x - tu.pos.x, az = u.pos.z - tu.pos.z;
      const al = Math.sqrt(ax * ax + az * az) || 1; ax /= al; az /= al;
      const wall = clamp((Math.max(Math.abs(u.pos.x), Math.abs(u.pos.z)) - 4.5) / 2.5, 0, 1);
      ax -= u.pos.x / 8 * wall * 1.6; az -= u.pos.z / 8 * wall * 1.6; // slide off the walls toward open floor
      const head = datan2(ax, az);
      const errRear = wrap(head - u.yaw - 3.141592653589793);
      if (Math.abs(errRear) < 1.7) { res.throttle = -1.0 * (1 - Math.abs(errRear) * 0.3); res.turn = clamp(errRear * 2.4, -1, 1); return res; }
      return this.steer(res, u, { x: u.pos.x + ax * 3, z: u.pos.z + az * 3 }, 1.0, P, false);
    }
    if (!T.point || t - T.pointT > 1.4) {
      const np = this.escapePoint(P, u, tgt);
      if (!T.point || np.score > T.pointScore + 0.8 || t - T.pointT > 2.8) {
        if (np.shield && (!T.point || !T.point.shield) && t - (this.lastRepo || -99) > 6) {
          this.lastRepo = t;
          this.say(t, 'reposition', [`${this.name} puts the ${np.shield} between itself and ${tgt.name}.`, `${this.name} uses the ${np.shield} as cover.`, `Clever from ${this.name}: it hides behind the ${np.shield}.`], np.shield);
        }
        T.point = np; T.pointScore = np.score;
      }
      T.pointT = t;
    }
    const d = Math.sqrt((T.point.x - u.pos.x) * (T.point.x - u.pos.x) + (T.point.z - u.pos.z) * (T.point.z - u.pos.z));
    if (d < 0.7) { // arrived: turn to face them, creep
      res.turn = clamp(bearing * 2.2, -1, 1); res.throttle = Math.abs(bearing) < 0.5 ? 0.15 : 0.05;
      return res;
    }
    // still close and the spot is behind us: reverse straight out (a pinned robot can't turn away)
    if (dist < 2.2) {
      const head = datan2(T.point.x - u.pos.x, T.point.z - u.pos.z);
      const errRear = wrap(head - u.yaw - 3.141592653589793);
      if (Math.abs(errRear) < 1.3) { res.throttle = -1.0 * (1 - Math.abs(errRear) * 0.35); res.turn = clamp(errRear * 2.4, -1, 1); return res; }
    }
    return this.steer(res, u, T.point, mode === 'hitrun' ? 0.85 : 1.0, P, false);
  }

  // best spot to break away to: far from foes, off hazards, not along a wall, not through the foe, ideally with a
  // hazard or another robot between us. Deterministic candidate grid.
  escapePoint(P, u, tgt, central = false) {
    const foes = P.others.filter((o) => o.alive && o.team !== P.me.team);
    const tp = (tgt.units.find((x) => x.alive) || tgt.units[0]).pos;
    let best = null;
    const hz = P.hazards.filter((h) => (h.kind === 'pit' && (h.state === 'open' || h.state === 'warn')) || ((h.kind === 'vent' || h.kind === 'floorsaw' || h.kind === 'plate' || h.kind === 'forge') && h.state !== 'idle' && h.state !== 'down'));
    const shields = P.hazards.filter((h) => h.kind === 'pit' || h.kind === 'vent' || h.kind === 'floorsaw' || h.kind === 'forge' || h.kind === 'carousel');
    const mx = tp.x - u.pos.x, mz = tp.z - u.pos.z, ml = Math.sqrt(mx * mx + mz * mz) || 1;
    for (let i = 0; i < CAND.length; i++) {
      const c = CAND[i];
      let s = 0;
      let dmin = 99;
      for (const f of foes) { const dx = c.x - f.centre.x, dz = c.z - f.centre.z; const d = Math.sqrt(dx * dx + dz * dz); if (d < dmin) dmin = d; }
      s += Math.min(dmin, 6.5) * 1.0;
      for (const h of hz) { const dx = c.x - h.pos[0], dz = c.z - h.pos[2]; if (dx * dx + dz * dz < 2.4 * 2.4) s -= 6; }
      if (Math.abs(c.x) > 6.2 || Math.abs(c.z) > 6.2) s -= 1.5; // don't get pinned on a wall
      if (P.kerb && c.z > 5.2 && c.x > P.kerb.x0 - 1 && c.x < P.kerb.x1 + 1) s -= 4;
      const cx = c.x - u.pos.x, cz = c.z - u.pos.z, cl = Math.sqrt(cx * cx + cz * cz) || 1;
      const cos = (cx * mx + cz * mz) / (cl * ml);
      if (cos > 0.2) s -= 4 * cos; // would drive through / past them
      s -= cl * 0.12;
      if (central) s -= (Math.abs(c.x) + Math.abs(c.z)) * 0.35 + Math.max(0, 3 - dmin) * 1.5 - Math.min(dmin, 6.5) * 0.7;
      // shield: a hazard near the segment foe -> candidate
      let shield = null;
      for (const h of shields) {
        const sx = c.x - tp.x, sz = c.z - tp.z, sl2 = sx * sx + sz * sz || 1;
        const k = clamp(((h.pos[0] - tp.x) * sx + (h.pos[2] - tp.z) * sz) / sl2, 0, 1);
        if (k < 0.25 || k > 0.8) continue;
        const px = tp.x + sx * k - h.pos[0], pz = tp.z + sz * k - h.pos[2];
        if (px * px + pz * pz < 1.4 * 1.4) { shield = h.kind === 'pit' ? 'pit' : h.name.toLowerCase().replace(/^the /, ''); s += 1.6; break; }
      }
      if (!best || s > best.score) best = { x: c.x, z: c.z, score: s, shield };
    }
    return best;
  }

  // best hazard to shove a robot at `tp` into
  pushGoal(P, tp, carrying) {
    let best = null, bs = -1e9;
    const consider = (p, val, kind, label) => {
      const dx = p.x - tp.x, dz = p.z - tp.z, d = Math.sqrt(dx * dx + dz * dz);
      const s = val - d * 0.45;
      if (s > bs) { bs = s; best = { p, kind, label }; }
    };
    for (const h of P.hazards) {
      if (h.kind === 'pit' && (h.state === 'open' || h.state === 'warn')) consider({ x: h.pos[0], z: h.pos[2] }, 6, 'pit', 'pit');
      else if (h.kind === 'kerb') consider({ x: h.pos[0], z: h.pos[2] + 1 }, 5.5, 'out', 'open edge');
      else if ((h.kind === 'floorsaw' || h.kind === 'vent' || h.kind === 'plate') && (h.state === 'up' || h.state === 'active' || h.state === 'warn')) consider({ x: h.pos[0], z: h.pos[2] }, 2.5, h.kind, h.name.toLowerCase());
      else if (h.kind === 'forge' && h.state === 'warn') consider({ x: h.pos[0], z: h.pos[2] }, 3.5, 'forge', 'drop forge');
      else if (h.kind === 'rasp') consider({ x: h.pos[0] - h.params.normal[0] * 0.2, z: h.pos[2] - h.params.normal[2] * 0.2 }, 1.8, 'rasp', 'rasp wall');
      else if (h.kind === 'carousel' && carrying) consider({ x: h.pos[0], z: h.pos[2] }, 0.8, 'carousel', 'carousel');
    }
    // walls: push straight on
    const H = P.half;
    const walls = [{ x: tp.x, z: H }, { x: tp.x, z: -H }, { x: H, z: tp.z }, { x: -H, z: tp.z }];
    for (const w of walls) consider(w, 1.0, 'wall', 'wall');
    return best;
  }

  steer(res, u, aim, speed, P, pushing) {
    let vx = aim.x - u.pos.x, vz = aim.z - u.pos.z;
    const d = Math.sqrt(vx * vx + vz * vz) || 1;
    vx /= d; vz /= d;
    // hazard + wall avoidance (unless shoving someone in)
    let rx = 0, rz = 0;
    const wary = this.bias ? this.bias.hazardWary : 0; // memory: the pit / hazards caught it before
    for (const h of P.hazards) {
      let rad = 0, w = 0;
      if (h.kind === 'pit' && (h.state === 'open' || h.state === 'warn')) { rad = 2.4; w = 2.5; }
      else if (h.kind === 'kerb') { rad = 0; }
      else if ((h.kind === 'vent' || h.kind === 'floorsaw' || h.kind === 'plate') && (h.state === 'active' || h.state === 'up' || h.state === 'warn')) { rad = 1.9; w = 1.0 + this.p.caution; }
      else if (h.kind === 'forge' && (h.state === 'warn' || h.state === 'active')) { rad = 2.4; w = 1.5 + this.p.caution; }
      if (!w || pushing) continue;
      if (wary > 0) { rad *= 1 + 0.3 * wary; w *= 1 + wary; }
      const hx = u.pos.x - h.pos[0], hz = u.pos.z - h.pos[2];
      const hd = Math.sqrt(hx * hx + hz * hz) || 0.01;
      if (hd < rad) { const k = w * (rad - hd) / rad; rx += hx / hd * k; rz += hz / hd * k; }
    }
    if (P.kerb && !pushing && u.pos.z > P.half - 2.2 && u.pos.x > P.kerb.x0 - 0.5 && u.pos.x < P.kerb.x1 + 0.5) rz -= 1.6 * (u.pos.z - (P.half - 2.2)) / 2.2;
    const H = P.half - 0.9;
    if (!pushing) {
      if (u.pos.x > H) rx -= (u.pos.x - H) * 1.2; if (u.pos.x < -H) rx += (-H - u.pos.x) * 1.2;
      if (u.pos.z > H) rz -= (u.pos.z - H) * 1.2; if (u.pos.z < -H) rz += (-H - u.pos.z) * 1.2;
    }
    vx += rx; vz += rz;
    const heading = datan2(vx, vz);
    const err = wrap(heading - u.yaw);
    const ae = Math.abs(err);
    res.turn = clamp(err * 2.4, -1, 1);
    res.throttle = ae < 1.4 ? speed * (1 - ae * 0.5) : 0.12;
    if (d < 0.5 && !pushing) res.throttle *= d / 0.5;
    return res;
  }
}
