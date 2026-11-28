import * as CANNON from 'cannon-es';

export const G = { STATIC: 1, DYN: 2, HAND: 4, HELD: 8, TOOLHELD: 16 };
export const MASK = {
  STATIC: G.DYN | G.HELD | G.TOOLHELD,
  DYN: G.STATIC | G.DYN | G.HAND | G.HELD | G.TOOLHELD,
  HAND: G.DYN,
  HELD: G.STATIC | G.DYN,
  TOOLHELD: G.DYN,
  RAY: G.STATIC | G.DYN,
};

export class Physics {
  constructor() {
    const w = new CANNON.World({ gravity: new CANNON.Vec3(0, -38, 0) });
    w.broadphase = new CANNON.SAPBroadphase(w);
    w.allowSleep = true;
    w.solver.iterations = 14;
    w.solver.tolerance = 1e-4;
    w.defaultContactMaterial.friction = 0.45;
    w.defaultContactMaterial.restitution = 0.12;
    w.defaultContactMaterial.contactEquationStiffness = 5e6;
    w.defaultContactMaterial.contactEquationRelaxation = 3;
    this.world = w;
    this.mats = {
      flesh: new CANNON.Material('flesh'),
      metal: new CANNON.Material('metal'),
      soft: new CANNON.Material('soft'),
      bouncy: new CANNON.Material('bouncy'),
    };
    const add = (a, b, f, r) => w.addContactMaterial(new CANNON.ContactMaterial(a, b, { friction: f, restitution: r, contactEquationStiffness: 5e6, contactEquationRelaxation: 3 }));
    add(this.mats.flesh, this.mats.flesh, 0.6, 0.05);
    add(this.mats.flesh, this.mats.metal, 0.4, 0.08);
    add(this.mats.metal, this.mats.metal, 0.25, 0.25);
    add(this.mats.soft, this.mats.metal, 0.5, 0.1);
    add(this.mats.bouncy, this.mats.flesh, 0.3, 0.75);
    add(this.mats.bouncy, this.mats.metal, 0.3, 0.75);
    add(this.mats.bouncy, this.mats.bouncy, 0.3, 0.75);
  }

  setGravity(y) { this.world.gravity.set(0, y, 0); }

  staticBox(hx, hy, hz, x, y, z, rot = null) {
    const b = new CANNON.Body({ mass: 0, type: CANNON.Body.STATIC, collisionFilterGroup: G.STATIC, collisionFilterMask: MASK.STATIC, material: this.mats.metal });
    b.addShape(new CANNON.Box(new CANNON.Vec3(hx, hy, hz)));
    b.position.set(x, y, z);
    if (rot) b.quaternion.setFromEuler(rot[0], rot[1], rot[2]);
    this.world.addBody(b);
    return b;
  }
  staticSphere(r, x, y, z) {
    const b = new CANNON.Body({ mass: 0, type: CANNON.Body.STATIC, collisionFilterGroup: G.STATIC, collisionFilterMask: MASK.STATIC, material: this.mats.flesh });
    b.addShape(new CANNON.Sphere(r));
    b.position.set(x, y, z);
    this.world.addBody(b);
    return b;
  }
  dynamic(mass, shapes, pos, { material = 'flesh', linDamp = 0.12, angDamp = 0.3 } = {}) {
    const b = new CANNON.Body({ mass, collisionFilterGroup: G.DYN, collisionFilterMask: MASK.DYN, material: this.mats[material] || this.mats.flesh, linearDamping: linDamp, angularDamping: angDamp });
    for (const s of shapes) b.addShape(s.shape, s.offset ? new CANNON.Vec3(...s.offset) : undefined, s.quat ? new CANNON.Quaternion(...s.quat) : undefined);
    b.position.set(pos.x, pos.y, pos.z);
    b.sleepSpeedLimit = 0.25; b.sleepTimeLimit = 0.8;
    this.world.addBody(b);
    return b;
  }
  remove(b) { if (b && b.world) this.world.removeBody(b); }

  raycast(from, to, mask = MASK.RAY) {
    const res = new CANNON.RaycastResult();
    this.world.raycastClosest(new CANNON.Vec3(from.x, from.y, from.z), new CANNON.Vec3(to.x, to.y, to.z), { collisionFilterMask: mask, skipBackfaces: true }, res);
    return res.hasHit ? { point: res.hitPointWorld, normal: res.hitNormalWorld, body: res.body, dist: res.distance } : null;
  }
}

export { CANNON };
