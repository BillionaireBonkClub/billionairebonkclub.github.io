// The ONLY wrapper around Rapier (@dimforge/rapier3d-deterministic-compat, vendored in /vendor/rapier).
// Cross-platform deterministic WASM. Rules: fixed step, fixed insertion order, no wall clock, no Math.random.
import RAPIER from '../../../../vendor/rapier/rapier.mjs';
import { qmul, QI } from './dmath.js';

let ready = null;
export function initPhysics() {
  if (!ready) ready = RAPIER.init();
  return ready;
}

// unit-quaternion that turns Rapier's Y-axis cylinder onto another axis
const AXIS_Q = {
  y: QI,
  x: { x: 0, y: 0, z: -0.7071067811865476, w: 0.7071067811865476 }, // rotate Y onto X
  z: { x: 0.7071067811865476, y: 0, z: 0, w: 0.7071067811865476 },  // rotate Y onto Z
};

export const GROUP_ARENA = 0x0001, GROUP_ROBOT = 0x0002, GROUP_DEBRIS = 0x0004;
function groups(member, filter) { return ((member & 0xffff) << 16) | (filter & 0xffff); }

export class PhysicsWorld {
  constructor({ gravity = -9.81, dt = 1 / 120, iterations = 4 } = {}) {
    this.R = RAPIER;
    this.world = new RAPIER.World({ x: 0, y: gravity, z: 0 });
    this.world.timestep = dt;
    this.world.numSolverIterations = iterations;
    this.events = new RAPIER.EventQueue(true);
    this.dt = dt;
  }
  free() { this.events.free(); this.world.free(); }

  shapeDesc(s) {
    const R = RAPIER;
    if (s.type === 'box') return R.ColliderDesc.cuboid(s.hx, s.hy, s.hz);
    if (s.type === 'ball') return R.ColliderDesc.ball(s.r);
    if (s.type === 'cyl') return R.ColliderDesc.cylinder(s.hh, s.r);
    if (s.type === 'hull') return R.ColliderDesc.convexHull(new Float32Array(s.points));
    throw new Error('bad shape ' + s.type);
  }

  // fixed arena geometry
  addFixed(shape, pos, quat = QI, { friction = 0.6, restitution = 0.15 } = {}) {
    const d = this.shapeDesc(shape);
    const q = shape.type === 'cyl' && shape.axis ? qmul(quat, AXIS_Q[shape.axis]) : quat;
    d.setTranslation(pos.x, pos.y, pos.z).setRotation(q).setFriction(friction).setRestitution(restitution)
      .setCollisionGroups(groups(GROUP_ARENA, 0xffff));
    return this.world.createCollider(d);
  }

  addBody({ pos, quat = QI, linDamp = 0.05, angDamp = 0.4, ccd = true, lin = null, ang = null }) {
    const d = RAPIER.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z).setRotation(quat)
      .setLinearDamping(linDamp).setAngularDamping(angDamp).setCcdEnabled(ccd).setCanSleep(true);
    if (lin) d.setLinvel(lin.x, lin.y, lin.z);
    if (ang) d.setAngvel(ang);
    return this.world.createRigidBody(d);
  }

  // shape on a body. pos/quat relative to the body. Returns the collider.
  // only: 'arena' = touches arena geometry only; 'bodies' = touches robots/debris only; null = everything
  addCollider(body, shape, pos, quat, { mass, friction = 0.35, restitution = 0.1, debris = false, forceEvents = 0, only = null } = {}) {
    const d = this.shapeDesc(shape);
    const q = shape.type === 'cyl' && shape.axis ? qmul(quat, AXIS_Q[shape.axis]) : quat;
    d.setTranslation(pos.x, pos.y, pos.z).setRotation(q).setFriction(friction).setRestitution(restitution)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
      .setCollisionGroups(groups(debris ? GROUP_DEBRIS : GROUP_ROBOT, only === 'arena' ? GROUP_ARENA : only === 'bodies' ? (GROUP_ROBOT | GROUP_DEBRIS) : 0xffff));
    if (mass != null) d.setMass(mass);
    if (forceEvents > 0) {
      d.setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(forceEvents);
    }
    return this.world.createCollider(d, body);
  }

  removeCollider(c) { this.world.removeCollider(c, true); }
  removeBody(b) { this.world.removeRigidBody(b); }

  fixedJoint(b1, b2, a1, a2, frame1, frame2) {
    const jd = RAPIER.JointData.fixed(a1, frame1, a2, frame2);
    return this.world.createImpulseJoint(jd, b1, b2, true);
  }
  removeJoint(j) { this.world.removeImpulseJoint(j, true); }

  step() { this.world.step(this.events); }

  // contact-force events since the last step: cb(collider1Handle, collider2Handle, totalForce)
  drainForces(cb) {
    this.events.drainContactForceEvents((e) => cb(e.collider1(), e.collider2(), e.totalForceMagnitude()));
    this.events.drainCollisionEvents(() => {});
  }

  // colliders in contact with `c` (actual touching contact). cb(otherCollider, worldPoint|null)
  touching(c, cb) {
    const w = this.world;
    w.contactPairsWith(c, (other) => {
      let hit = false, pt = null;
      w.contactPair(c, other, (m) => {
        const n = m.numContacts();
        for (let i = 0; i < n; i++) {
          if (m.contactDist(i) < 0.03) { hit = true; break; }
        }
        if (hit && m.numSolverContacts() > 0) {
          const p = m.solverContactPoint(0);
          if (p) pt = { x: p.x, y: p.y, z: p.z };
        }
      });
      if (hit) cb(other, pt);
    });
  }

  // first hit straight down from a point (excluding one body). Returns distance or -1.
  rayDown(origin, maxDist, excludeBody) {
    const ray = new RAPIER.Ray(origin, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(ray, maxDist, true, undefined, undefined, undefined, excludeBody);
    return hit ? hit.timeOfImpact : -1;
  }

  collider(handle) { return this.world.getCollider(handle); }
}
