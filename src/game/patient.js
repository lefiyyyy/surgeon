import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toon, basic, texFromCanvas, noiseTexture, fleshTexture, stripeTexture, brushedTexture } from '../gfx/materials.js';
import { mesh, blob, vmat } from '../gfx/models.js';
import { CANNON, G, MASK } from './physics.js';
import { clamp, rand, choice, lerp } from '../core/util.js';
import { Audio } from '../core/audio.js';
import { bus } from '../core/util.js';

export const TOP = 2.4;
export const FLOOR = 0.7;
export const REGIONS = {
  chest: { x0: -2.75, x1: -0.15, z0: -1.75, z1: 1.75 },
  belly: { x0: 0.15, x1: 2.75, z0: -1.75, z1: 1.75 },
};
export const HEAD = { x: -4.9, y: 1.35, z: 0, rx: 1.45, ry: 1.22, rz: 1.35 };

// Slot layout (organ type, position, rotation about z for long organs, vessel anchors)
export const SLOT_DEFS = {
  heart: { type: 'heart', region: 'chest', pos: [-1.4, 1.32, 0.0], anchors: [[-2.7, 1.7, 0.15], [-0.2, 1.6, -0.35], [-1.3, 0.72, 0.5]] },
  lungL: { type: 'lung', region: 'chest', pos: [-1.45, 1.26, -1.18], rotZ: Math.PI / 2, anchors: [[-2.7, 1.6, -1.2], [-1.4, 0.72, -1.4]] },
  lungR: { type: 'lung', region: 'chest', pos: [-1.45, 1.26, 1.18], rotZ: Math.PI / 2, anchors: [[-2.7, 1.6, 1.2], [-1.4, 0.72, 1.4]] },
  stomach: { type: 'stomach', region: 'belly', pos: [0.95, 1.22, -0.85], anchors: [[0.2, 1.7, -0.9], [1.0, 0.72, -1.3]] },
  liver: { type: 'liver', region: 'belly', pos: [0.95, 1.14, 0.88], anchors: [[0.2, 1.6, 0.9], [1.2, 0.72, 1.4]] },
  kidneyL: { type: 'kidney', region: 'belly', pos: [2.2, 1.0, -1.15], rotZ: Math.PI / 2, anchors: [[2.7, 1.3, -1.2], [2.2, 0.72, -0.7]] },
  kidneyR: { type: 'kidney', region: 'belly', pos: [2.2, 1.0, 1.15], rotZ: Math.PI / 2, anchors: [[2.7, 1.3, 1.2], [2.2, 0.72, 0.7]] },
  brain: { type: 'brain', region: 'skull', pos: [-5.2, 1.55, 0], anchors: [[-4.6, 0.85, 0.2], [-5.2, 0.85, -0.3]] },
  eyeL: { type: 'eye', region: 'face', pos: [-4.28, 2.36, -0.46], anchors: [[-4.3, 1.75, -0.42]] },
  eyeR: { type: 'eye', region: 'face', pos: [-4.28, 2.36, 0.46], anchors: [[-4.3, 1.75, 0.42]] },
  // robot
  core: { type: 'core', region: 'chest', pos: [-1.4, 1.2, 0], anchors: [[-2.7, 1.6, 0.2], [-0.2, 1.6, -0.2], [-1.4, 0.72, 0.6]] },
  gearL: { type: 'gear', region: 'chest', pos: [-1.45, 1.0, -1.15], anchors: [[-2.7, 1.4, -1.2]] },
  gearR: { type: 'gear', region: 'chest', pos: [-1.45, 1.0, 1.15], anchors: [[-2.7, 1.4, 1.2]] },
  // alien
  aheart: { type: 'aheart', region: 'chest', pos: [-1.4, 1.32, 0], anchors: [[-2.7, 1.7, 0.15], [-0.2, 1.6, -0.35], [-1.3, 0.72, 0.5]] },
};
export const RIB_X = [-2.4, -1.8, -1.2, -0.6];

const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);

function roundedRectShape(x0, x1, z0, z1, r) {
  // shape coords: (x, -z)
  const s = new THREE.Shape();
  const y0 = -z1, y1 = -z0;
  s.moveTo(x0 + r, y0); s.lineTo(x1 - r, y0); s.quadraticCurveTo(x1, y0, x1, y0 + r);
  s.lineTo(x1, y1 - r); s.quadraticCurveTo(x1, y1, x1 - r, y1); s.lineTo(x0 + r, y1);
  s.quadraticCurveTo(x0, y1, x0, y1 - r); s.lineTo(x0, y0 + r); s.quadraticCurveTo(x0, y0, x0 + r, y0);
  return s;
}
function bodyShape() {
  // organic torso outline (x along body, shape-y = -z): broad shoulders, waist, hips
  const s = new THREE.Shape();
  const top = [[-3.35, 1.2], [-3.25, 2.05], [-2.6, 2.55], [-1.2, 2.42], [0.6, 2.2], [1.8, 2.25], [2.9, 2.45], [3.3, 2.0], [3.35, 1.0]];
  const pts = [];
  for (const [x, w] of top) pts.push(new THREE.Vector2(x, w));
  for (let i = top.length - 1; i >= 0; i--) pts.push(new THREE.Vector2(top[i][0], -top[i][1]));
  const curve = new THREE.SplineCurve([...pts, pts[0]]);
  s.setFromPoints(curve.getPoints(80));
  return s;
}
function pathFromShape(shape) { const p = new THREE.Path(); p.setFromPoints(shape.getPoints(6)); return p; }
function extrudeY(shape, depth, opts = {}) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: !!opts.bevel, bevelThickness: opts.bevel || 0, bevelSize: opts.bevel || 0, bevelSegments: 3, curveSegments: 8 });
  g.rotateX(-Math.PI / 2); // extrusion +Z -> +Y, shape y -> -z
  return g;
}

const _ab = new THREE.Vector3(), _ap = new THREE.Vector3();
function distPointSeg(p, a, b) {
  _ab.subVectors(b, a); _ap.subVectors(p, a);
  const l2 = _ab.lengthSq();
  const t = l2 > 1e-8 ? clamp(_ap.dot(_ab) / l2, 0, 1) : 0;
  return _ap.sub(_ab.multiplyScalar(t)).length();
}

// ---------------- vessel tube with live vertices ----------------
class VesselMesh {
  constructor(mat, radius = 0.07, segs = 10, radial = 6) {
    this.segs = segs; this.radial = radial; this.radius = radius;
    const n = (segs + 1) * radial;
    this.pos = new Float32Array(n * 3);
    this.nrm = new Float32Array(n * 3);
    const idx = [];
    for (let i = 0; i < segs; i++) for (let j = 0; j < radial; j++) {
      const a = i * radial + j, b = i * radial + ((j + 1) % radial), c = (i + 1) * radial + j, d = (i + 1) * radial + ((j + 1) % radial);
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nrm, 3));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
  }
  update(a, b, sag, thin = 1) {
    const { segs, radial } = this;
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5); mid.y -= sag;
    const p = new THREE.Vector3(), t = new THREE.Vector3(), nA = new THREE.Vector3(), nB = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i <= segs; i++) {
      const s = i / segs, is = 1 - s;
      p.set(is * is * a.x + 2 * is * s * mid.x + s * s * b.x, is * is * a.y + 2 * is * s * mid.y + s * s * b.y, is * is * a.z + 2 * is * s * mid.z + s * s * b.z);
      t.set(2 * is * (mid.x - a.x) + 2 * s * (b.x - mid.x), 2 * is * (mid.y - a.y) + 2 * s * (b.y - mid.y), 2 * is * (mid.z - a.z) + 2 * s * (b.z - mid.z)).normalize();
      nA.crossVectors(t, Math.abs(t.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : up).normalize();
      nB.crossVectors(t, nA).normalize();
      const r = this.radius * thin * (1 - 0.35 * Math.sin(s * Math.PI));
      for (let j = 0; j < radial; j++) {
        const ang = (j / radial) * Math.PI * 2;
        const cx = Math.cos(ang), cy = Math.sin(ang);
        const k = (i * radial + j) * 3;
        const nx = nA.x * cx + nB.x * cy, ny = nA.y * cx + nB.y * cy, nz = nA.z * cx + nB.z * cy;
        this.pos[k] = p.x + nx * r; this.pos[k + 1] = p.y + ny * r; this.pos[k + 2] = p.z + nz * r;
        this.nrm[k] = nx; this.nrm[k + 1] = ny; this.nrm[k + 2] = nz;
      }
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.normal.needsUpdate = true;
    this.mesh.geometry.computeBoundingSphere();
  }
}

export class Vessel {
  constructor(patient, organ, anchor, localPt, color) {
    this.p = patient; this.organ = organ;
    this.anchor = anchor.clone();
    this.local = localPt.clone();
    this.alive = true;
    const wp = this.worldPoint();
    this.rest = wp.distanceTo(this.anchor) * 0.9;
    this.breakLen = this.rest + 2.2;
    this.k = 22;
    this.vm = new VesselMesh(toon(color, { spec: 0.5, rim: 0.3 }), patient.kind === 'robot' ? 0.06 : 0.075);
    patient.group.add(this.vm.mesh);
    this.vm.update(this.anchor, wp, 0.2);
  }
  worldPoint() {
    const b = this.organ.body;
    const q = new THREE.Quaternion(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
    return this.local.clone().applyQuaternion(q).add(new THREE.Vector3(b.position.x, b.position.y, b.position.z));
  }
  fixedUpdate() {
    if (!this.alive) return;
    const b = this.organ.body;
    if (b.type === CANNON.Body.STATIC) return;
    const wp = this.worldPoint();
    const d = new THREE.Vector3().subVectors(this.anchor, wp);
    const len = d.length();
    const held = b.type === CANNON.Body.KINEMATIC;
    if (len > (held ? this.rest + 1.45 : this.breakLen)) { this.snap(false); return; }
    if (held) { this.tension = (len - this.rest) / 1.45; return; }
    const stretch = len - this.rest;
    if (stretch > 0.02) {
      d.normalize();
      const f = this.k * stretch;
      const rel = new CANNON.Vec3(wp.x - b.position.x, wp.y - b.position.y, wp.z - b.position.z);
      b.applyForce(new CANNON.Vec3(d.x * f, d.y * f, d.z * f), new CANNON.Vec3(wp.x, wp.y, wp.z));
      // damping along the vessel
      const vel = b.velocity;
      const vd = vel.x * d.x + vel.y * d.y + vel.z * d.z;
      b.applyForce(new CANNON.Vec3(-d.x * vd * 1.5, -d.y * vd * 1.5, -d.z * vd * 1.5), b.position);
      if (stretch > 0.4 && b.sleepState) b.wakeUp();
      this.tension = stretch / (this.breakLen - this.rest);
      void rel;
    } else this.tension = 0;
  }
  render() {
    if (!this.alive) return;
    const wp = this.worldPoint();
    const len = wp.distanceTo(this.anchor);
    const sag = Math.max(0, (this.rest * 1.1 - len)) * 0.6 + 0.08;
    const thin = 1 - clamp((len - this.rest) / (this.breakLen - this.rest), 0, 1) * 0.55;
    this.vm.update(this.anchor, wp, sag, thin);
  }
  snap(clean) {
    if (!this.alive) return;
    this.alive = false;
    this.vm.mesh.visible = false;
    const wp = this.worldPoint();
    this.p.onVesselSnap(this, wp, clean);
  }
  dispose() { this.vm.mesh.geometry.dispose(); this.p.group.remove(this.vm.mesh); }
}

// ---------------- lids (skin flap, skull cap, robot plate) ----------------
export class Lid {
  constructor(p, opts) {
    this.p = p; this.id = opts.id; this.tool = opts.tool; // 'cut' | 'saw' | 'drill'
    this.mesh = opts.mesh; this.points = opts.points.map((pt) => ({ pos: pt.clone(), prog: 0, done: false }));
    this.state = 'closed';
    this.box = opts.box; // {hx,hy,hz,x,y,z}
    this.region = opts.region;
    this.screws = opts.screws || null;
    this.body = p.ph.staticBox(this.box.hx, this.box.hy, this.box.hz, this.box.x, this.box.y, this.box.z);
    this.body.material = p.ph.mats.flesh;
    this.mass = opts.mass ?? 1.2;
    this.strain = 0;
    // incision dashes
    this.dashes = [];
    if (opts.dashes !== false) {
      const dashGeo = new THREE.BoxGeometry(0.26, 0.035, 0.1);
      const n = this.points.length;
      for (let i = 0; i < n; i++) {
        const a = this.points[i].pos, b = this.points[(i + 1) % n].pos;
        const d = new THREE.Mesh(dashGeo, basic(opts.dashColor ?? 0x6b3a75));
        d.userData.dash = true;
        d.position.copy(a).add(new THREE.Vector3(0, 0.012, 0));
        d.lookAt(b.x, a.y + 0.012, b.z); d.rotateY(Math.PI / 2);
        if (opts.dashNormal) { d.position.copy(a); }
        this.mesh.add(d);
        d.position.sub(this.mesh.position);
        this.dashes.push(d);
      }
    }
  }
  get remaining() { return this.points.filter((p) => !p.done).length; }
  workAt(tip, tool, amount, radius = 0.35, prev = null) {
    if (this.state !== 'closed' || this.sealed) return 0;
    let hits = 0;
    for (let i = 0; i < this.points.length; i++) {
      const pt = this.points[i];
      if (pt.done) continue;
      if ((prev ? distPointSeg(pt.pos, prev, tip) : pt.pos.distanceTo(tip)) < radius) {
        pt.prog += amount;
        hits++;
        if (pt.prog >= 1) {
          pt.done = true;
          if (this.dashes[i]) { this.dashes[i].material = basic(0xb3122e); this.dashes[i].scale.set(1.25, 1.5, 2.2); }
          if (this.screws && this.screws[i]) this.p.popScrew(this.screws[i]);
          bus.emit('lidPoint', this, pt, tool);
        }
      }
    }
    if (this.remaining === 0) this.release(false);
    return hits;
  }
  release(ripped) {
    if (this.state !== 'closed' || this.sealed) return;
    // remember where the flap sat (it gets sewn back in this exact place at the end)
    this.mesh.updateMatrixWorld(true);
    this.restMatrix = this.mesh.matrixWorld.clone();
    const L = this.p.level;
    if (L.closeEnabled) {
      const c = this.id === 'skull' ? new THREE.Vector3(HEAD.x - 0.3, HEAD.y + 1.1, HEAD.z) : new THREE.Vector3(this.box.x, TOP + 0.02, this.box.z);
      const w = this.p.addWound(c, this.p.kind === 'robot' ? 0.12 : 0.2, Infinity, 'incision');
      w.lid = this;
    }
    this.state = 'loose';
    const b = this.body;
    b.type = CANNON.Body.DYNAMIC; b.mass = this.mass; b.updateMassProperties();
    b.collisionFilterGroup = G.DYN; b.collisionFilterMask = MASK.DYN;
    b.linearDamping = 0.2; b.angularDamping = 0.5;
    b.wakeUp();
    b.velocity.set(0, ripped ? 4 : 2.5, 0);
    b.angularVelocity.set(rand(-1, 1), 0, rand(-1, 1));
    this.p.level.makeLidEntity(this);
    bus.emit('lidOpen', this, ripped);
  }
}

// ---------------- ribs ----------------
class Rib {
  constructor(p, x, mat) {
    this.p = p; this.x = x; this.hp = 2; this.cut = 0; this.broken = false;
    const pts = [];
    for (let i = 0; i <= 8; i++) { const z = -1.85 + (i / 8) * 3.7; pts.push(new THREE.Vector3(0, Math.cos((z / 1.85) * 1.2) * 0.12, z)); }
    const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.13, 7);
    this.mesh = mesh(geo, mat);
    this.mesh.position.set(x, 2.02, 0);
    p.group.add(this.mesh);
    this.body = p.ph.staticBox(0.14, 0.14, 1.78, x, 2.05, 0);
    this.body.material = p.ph.mats.metal;
    this.body.userData = { rib: this };
  }
  closest(pt) { return new THREE.Vector3(this.x, 2.05, clamp(pt.z, -1.78, 1.78)); }
  dist(pt) { return this.closest(pt).distanceTo(pt); }
  hit(power, by) {
    if (this.broken) return;
    this.hp -= power;
    Audio.play('crack', { x: this.x, vol: 0.6 + power * 0.2 });
    if (this.hp <= 0) this.break(by);
  }
  addCut(v, by) {
    if (this.broken) return;
    this.cut += v;
    if (this.cut >= 1) this.break(by);
  }
  break(by) {
    if (this.broken) return;
    this.broken = true;
    const b = this.body;
    b.type = CANNON.Body.DYNAMIC; b.mass = 0.4; b.updateMassProperties();
    b.collisionFilterGroup = G.DYN; b.collisionFilterMask = MASK.DYN;
    b.wakeUp(); b.velocity.set(rand(-1, 1), 5, rand(-1, 1)); b.angularVelocity.set(rand(-4, 4), rand(-2, 2), rand(-4, 4));
    this.p.level.makeRibEntity(this);
    this.p.onRibBreak(this, by);
  }
}

// ======================================================================
export class Patient {
  constructor(level, def) {
    this.level = level;
    this.ph = level.ph;
    this.def = def;
    this.kind = def.kind || 'human';
    this.group = new THREE.Group();
    level.scene.add(this.group);
    this.bodies = [];
    this.vessels = [];
    this.wounds = [];
    this.lids = {};
    this.ribs = [];
    this.slots = {};
    this.blood = 100;
    this.maxBlood = 100;
    this.arrest = false;
    this.wake = 0;            // 0 asleep .. 100 awake
    this.thrashT = 0;
    this.mood = 'sleep'; this.moodT = 0;
    this.stress = 0;
    this.dead = false;
    this.bleedMul = def.bleedMul ?? 1;
    this.minBlood = def.minBlood ?? 0;
    this.zzzT = 0;
    this.traits = def.traits || {};
    this.colors = this.kind === 'robot'
      ? { skin: 0xaab6bf, blood: 0x2b2b33, bloodName: 'OIL', flesh: '#3a414c', vessel: [0xff5d5d, 0x3a86ff, 0xffcc4d] }
      : this.kind === 'alien'
        ? { skin: 0x8fd16a, blood: 0x9a4dff, bloodName: 'GOO', flesh: '#5b3a7a', vessel: [0x9a4dff, 0x5fe0b7] }
        : { skin: this.traits.skin ?? 0xf2c29b, blood: 0xd7263d, bloodName: 'BLD', flesh: '#c94f5c', vessel: [0xd94a6a, 0x6a7fd8] };
    this.build();
  }

  addStatic(hx, hy, hz, x, y, z) { const b = this.ph.staticBox(hx, hy, hz, x, y, z); b.material = this.ph.mats.flesh; this.bodies.push(b); return b; }

  build() {
    const d = this.def;
    const skinCol = this.colors.skin;
    const skinTex = texFromCanvas(noiseTexture(256, '#' + new THREE.Color(skinCol).getHexString(), 260, 0.08, 0.06), { repeat: [0.25, 0.25] });
    this.skinMat = this.kind === 'robot'
      ? toon(skinCol, { spec: 0.9, specPow: 18, rim: 0.5, map: texFromCanvas(brushedTexture(256, '#aab6bf'), { repeat: [0.3, 0.3] }) })
      : toon(0xffffff, { map: skinTex, rim: 0.3, rimColor: 0xffd8c8 });
    const fleshTex = texFromCanvas(fleshTexture(256, this.colors.flesh), { repeat: [0.35, 0.35] });
    this.fleshMat = toon(0xffffff, { map: fleshTex, side: THREE.BackSide, rim: 0 });

    // ---- torso with two cavities ----
    const outer = bodyShape();
    const holeChest = roundedRectShape(REGIONS.chest.x0, REGIONS.chest.x1, REGIONS.chest.z0, REGIONS.chest.z1, 0.45);
    const holeBelly = roundedRectShape(REGIONS.belly.x0, REGIONS.belly.x1, REGIONS.belly.z0, REGIONS.belly.z1, 0.45);
    outer.holes.push(pathFromShape(holeChest), pathFromShape(holeBelly));
    const torsoGeo = extrudeY(outer, TOP - 0.3, { bevel: 0.15 });
    const torso = mesh(torsoGeo, this.skinMat);
    torso.position.y = 0.15;
    this.group.add(torso);
    this.torso = torso;
    // liners (cavity interiors)
    const fatMat = toon(this.kind === 'robot' ? 0x59616b : this.kind === 'alien' ? 0xb6d36a : 0xf2cf6b, { side: THREE.BackSide, rough: 0.5, wet: this.kind !== 'robot', rim: 0 });
    const poolMat = toon(this.colors.blood, { rough: 0.08, wet: true, transparent: true, opacity: 0.9, rim: 0 });
    this.pools = {};
    for (const [name] of [['chest', holeChest], ['belly', holeBelly]]) {
      // inset by the torso bevel so the flesh lining (not the skin edge) forms the cavity walls
      const Rr = REGIONS[name];
      const sh = roundedRectShape(Rr.x0 + 0.16, Rr.x1 - 0.16, Rr.z0 + 0.16, Rr.z1 - 0.16, 0.36);
      const lg = extrudeY(sh, TOP - FLOOR - 0.02);
      const liner = mesh(lg, this.fleshMat, { cast: false });
      liner.position.y = FLOOR;
      this.group.add(liner);
      // subcutaneous fat layer just under the skin edge
      const fat = mesh(extrudeY(sh, 0.24), [new THREE.MeshBasicMaterial({ visible: false }), fatMat], { cast: false });
      fat.position.y = TOP - 0.3; this.group.add(fat);
      // pooled blood that rises as the patient bleeds out
      const pool = mesh(new THREE.ShapeGeometry(sh, 8).rotateX(-Math.PI / 2), poolMat, { cast: false, receive: false });
      pool.position.y = FLOOR + 0.03; pool.visible = false; pool.renderOrder = 1;
      this.group.add(pool); this.pools[name] = pool;
      if (this.kind !== 'robot') {
        // spine running along the cavity floor
        const R = REGIONS[name];
        for (let x = R.x0 + 0.25; x < R.x1 - 0.1; x += 0.42) {
          const v = mesh(new RoundedBoxGeometry(0.3, 0.16, 0.42, 2, 0.06), toon(0xf1dcc0, { rough: 0.45, wet: true }), { cast: false });
          v.position.set(x, FLOOR + 0.06, 0); this.group.add(v);
        }
      }
      if (name === 'belly' && this.kind !== 'robot') {
        // coiled small intestine (tube along a winding path)
        const pts = [];
        for (let i = 0; i <= 46; i++) { const a = i * 0.62; const r = 0.22 + (i % 9) * 0.045; pts.push(new THREE.Vector3(1.9 + Math.cos(a) * r * 1.2, 0.86 + Math.sin(i * 0.9) * 0.08, Math.sin(a) * r * 1.5)); }
        const gut = mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 220, 0.12, 8), toon(this.kind === 'alien' ? 0x8d6fd0 : 0xe8949a, { rough: 0.38, wet: true }));
        this.group.add(gut);
        this.addStatic(0.55, 0.22, 0.7, 1.9, 0.9, 0);
      }
    }
    // physics: torso solid parts
    this.addStatic(3.2, FLOOR / 2, 2.35, 0, FLOOR / 2, 0);
    const wallH = (TOP - FLOOR) / 2, wy = FLOOR + wallH;
    this.addStatic(3.2, wallH, 0.3, 0, wy, 2.05);
    this.addStatic(3.2, wallH, 0.3, 0, wy, -2.05);
    this.addStatic(0.22, wallH, 1.75, -2.97, wy, 0);
    this.addStatic(0.15, wallH, 1.75, 0, wy, 0);
    this.addStatic(0.22, wallH, 1.75, 2.97, wy, 0);

    // ---- head ----
    this.buildHead();
    // ---- arms / legs: colliders only, the surgical drape covers them ----
    for (const sd of [-1, 1]) this.addStatic(2.9, 0.5, 0.5, -0.2, 0.62, sd * 2.85);
    this.addStatic(2.8, 0.8, 2.45, 5.85, 0.8, 0);

    // ---- lids ----
    const L = d.lids || [];
    for (const id of L) this.buildLid(id);
    const seal = new Set(d.sealed || []);
    if (!d.open) {
      if (!L.includes('belly')) seal.add('belly');
      if (!L.includes('chest') && !L.includes('plate')) seal.add(this.kind === 'robot' ? 'plate' : 'chest');
    }
    for (const id of seal) if (!this.lids[id]) this.buildLid(id, true);
    // ---- surgical drape with operating windows ----
    const win = [];
    const open = (id) => this.lids[id] && !this.lids[id].sealed;
    if (d.open || open('chest') || open('plate')) win.push(REGIONS.chest);
    if (d.open || open('belly')) win.push(REGIONS.belly);
    this.buildDrape(win);
    // ---- ribs ----
    if (d.ribs) {
      const boneMat = toon(this.kind === 'robot' ? 0x8d99a6 : this.kind === 'alien' ? 0xd8f0a0 : 0xfff3dc, { spec: 0.35, rim: 0.4 });
      for (const x of RIB_X) this.ribs.push(new Rib(this, x, boneMat));
    }
  }

  buildHead() {
    const H = HEAD;
    const head = new THREE.Group();
    head.position.set(H.x, H.y, H.z);
    this.group.add(head);
    this.head = head;
    const needCap = (this.def.lids || []).includes('skull');
    const isEyeOp = !!this.def.eyeOp;
    const skin = this.skinMat;
    // head shape (robot = boxy)
    let geo;
    if (this.kind === 'robot') geo = new RoundedBoxGeometry(2.7, 2.2, 2.5, 3, 0.5);
    else geo = new THREE.SphereGeometry(1, 30, 22).scale(H.rx, H.ry, H.rz);
    if (needCap) {
      // split head into lower part + cap by plane
      const n = new THREE.Vector3(-1, 0.75, 0).normalize(), dd = 0.45;
      const ng = geo.toNonIndexed(); const p = ng.attributes.position; const nr = ng.attributes.normal;
      const lower = [], cap = [], lowerN = [], capN = [];
      const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
      for (let i = 0; i < p.count; i += 3) {
        a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
        const cen = a.clone().add(b).add(c).multiplyScalar(1 / 3);
        const tgt = n.dot(cen) > dd ? cap : lower; const tn = tgt === cap ? capN : lowerN;
        for (let k = 0; k < 3; k++) { tgt.push(p.getX(i + k), p.getY(i + k), p.getZ(i + k)); tn.push(nr.getX(i + k), nr.getY(i + k), nr.getZ(i + k)); }
      }
      const mk = (arr, narr) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(narr, 3)); return g; };
      const lowerM = mesh(mk(lower, lowerN), skin); head.add(lowerM);
      // cranium liner
      const lin = mesh(new THREE.SphereGeometry(0.97, 20, 14).scale(H.rx, H.ry, H.rz), this.fleshMat, { cast: false }); head.add(lin);
      const capGroup = new THREE.Group();
      const capM = mesh(mk(cap, capN), skin); capGroup.add(capM);
      // cap underside (bone)
      const capInner = mesh(mk(cap, capN), toon(0xfff3dc, { side: THREE.BackSide }));
      capInner.scale.setScalar(0.97); capGroup.add(capInner);
      this.level.scene.add(capGroup);
      capGroup.position.copy(head.position);
      this.capGroup = capGroup;
      this.capNormal = n; this.capD = dd;
    } else {
      const hm = mesh(geo, skin); head.add(hm);
    }
    const hairParent = this.capGroup ? this.capGroup : head;
    const ink = basic(0x1d1424);
    const F = { x: 0.55, y: 1.07 };
    // face group on top of head, facing +Y
    const face = new THREE.Group(); head.add(face);
    this.face = face;
    if (this.kind === 'robot') {
      const visor = mesh(new RoundedBoxGeometry(1.4, 0.2, 1.6, 2, 0.08), toon(0x1d2430, { spec: 0.9 })); visor.position.set(0.45, 1.1, 0); face.add(visor);
      this.robotEyes = [];
      for (const s of [-1, 1]) { const e = mesh(new THREE.CircleGeometry(0.2, 12), basic(0x5fe0ff)); e.rotation.x = -Math.PI / 2; e.position.set(0.45, 1.21, s * 0.42); face.add(e); this.robotEyes.push(e); }
      const ant = mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.2, 6), toon(0x8d99a6)); ant.position.set(-1.1, 1.3, 0); ant.rotation.z = 0.8; hairParent.add(ant);
      const ball = mesh(new THREE.SphereGeometry(0.16, 10, 8), toon(0xff5d5d, { glow: 0.8 })); ball.position.set(-1.55, 1.75, 0); hairParent.add(ball);
      this.antBall = ball;
      return;
    }
    // ears
    for (const s of [-1, 1]) { const ear = mesh(new THREE.SphereGeometry(0.32, 10, 8), skin); ear.scale.set(0.8, 1, 0.45); ear.position.set(0.15, 0.1, s * H.rz * 0.98); head.add(ear); }
    // nose
    const nose = mesh(new THREE.SphereGeometry(0.22, 12, 10), skin); nose.scale.set(1.25, 1, 0.9); nose.position.set(0.85, 0.98, 0); face.add(nose);
    // eyes
    this.eyeParts = { closed: [], open: [], dead: [] };
    const eyeCount = this.kind === 'alien' ? 3 : 2;
    const eyeZ = eyeCount === 3 ? [-0.5, 0, 0.5] : [-0.46, 0.46];
    const eyeX = 0.5;
    for (const z of eyeZ) {
      const ex = eyeCount === 3 && z === 0 ? eyeX - 0.35 : eyeX;
      const ey = Math.sqrt(Math.max(0.01, 1 - (ex / H.rx) ** 2 - (z / H.rz) ** 2)) * H.ry;
      if (isEyeOp) {
        const sock = mesh(new THREE.CircleGeometry(0.3, 14), basic(0x3a1520)); sock.position.set(ex - 0.05, ey + 0.01, z); sock.rotation.x = -Math.PI / 2; face.add(sock);
        continue;
      }
      const cl = mesh(new THREE.TorusGeometry(0.15, 0.035, 5, 12, Math.PI), ink); cl.position.set(ex, ey + 0.02, z); cl.rotation.set(-Math.PI / 2, 0, Math.PI / 2); face.add(cl); this.eyeParts.closed.push(cl);
      const op = new THREE.Group(); op.position.set(ex, ey, z); face.add(op);
      const w = mesh(new THREE.SphereGeometry(0.2, 12, 10), toon(0xffffff)); w.scale.set(1, 0.6, 1); op.add(w);
      const pu = mesh(new THREE.SphereGeometry(0.09, 8, 6), ink); pu.position.set(0.05, 0.11, 0); op.add(pu);
      op.visible = false; this.eyeParts.open.push(op);
      const xg = new THREE.Group(); xg.position.set(ex, ey + 0.03, z);
      for (const r of [0.78, -0.78]) { const l = mesh(new THREE.CapsuleGeometry(0.03, 0.22, 2, 4), ink); l.rotation.set(Math.PI / 2, 0, r); xg.add(l); }
      xg.visible = false; face.add(xg); this.eyeParts.dead.push(xg);
    }
    // brows
    if (!this.traits.noBrows) for (const s of [-1, 1]) { const br = mesh(new THREE.CapsuleGeometry(0.04, 0.26, 2, 4), basic(new THREE.Color(this.traits.hairColor ?? 0x3a2418).getHex())); br.position.set(0.22, 1.2, s * 0.46); br.rotation.set(Math.PI / 2, 0, Math.PI / 2 + s * 0.15); face.add(br); this.brows = this.brows || []; this.brows.push(br); }
    // mouth
    this.mouth = mesh(new THREE.TorusGeometry(0.13, 0.04, 6, 14), basic(0x6b1d2a)); this.mouth.rotation.x = -Math.PI / 2; this.mouth.position.set(1.18, 0.6, 0); this.mouth.scale.set(1, 0.35, 1); face.add(this.mouth);
    this.mouth.lookAt(this.mouth.position.clone().add(new THREE.Vector3(0.9, 0.6, 0)).add(head.position)); this.mouth.position.set(1.17, 0.62, 0);
    this.mouth.rotation.set(0, Math.PI / 2, 0); this.mouth.rotateX(-0.9);
    // mustache / glasses
    if (this.traits.mustache) {
      for (const s of [-1, 1]) { const m = mesh(new THREE.CapsuleGeometry(0.09, 0.32, 3, 6), toon(this.traits.hairColor ?? 0x3a2418)); m.position.set(1.05, 0.8, s * 0.2); m.rotation.set(Math.PI / 2, 0, s * 0.5); face.add(m); }
    }
    if (this.traits.glasses) {
      const gm = toon(0x1d1424);
      for (const z of [-0.46, 0.46]) { const r = mesh(new THREE.TorusGeometry(0.26, 0.04, 6, 16), gm); r.position.set(0.5, 1.12, z); r.rotation.x = -Math.PI / 2; face.add(r); }
      const br = mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.4, 5), gm); br.rotation.x = Math.PI / 2; br.position.set(0.5, 1.15, 0); face.add(br);
    }
    if (this.kind === 'alien') {
      for (const s of [-1, 1]) {
        const st = mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.0, 6), toon(0x6fbf3f)); st.position.set(-1.2, 1.2, s * 0.5); st.rotation.set(s * 0.4, 0, 0.7); hairParent.add(st);
        const bl = mesh(new THREE.SphereGeometry(0.15, 10, 8), toon(0xffcc4d, { glow: 0.6 })); bl.position.set(-1.6, 1.6, s * 0.72); hairParent.add(bl);
      }
    }
    // anesthesia mask + corrugated hose to the machine
    if (!this.def.eyeOp) {
      const maskM = toon(0x9fe0c8, { transparent: true, opacity: 0.6, rough: 0.15, depthWrite: false });
      const mask = mesh(new THREE.SphereGeometry(0.42, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), maskM, { cast: false });
      mask.position.set(1.0, 0.86, 0); mask.lookAt(new THREE.Vector3(2.0, 1.75, 0).add(head.position)); mask.rotateX(Math.PI / 2);
      mask.scale.set(1, 0.75, 1); face.add(mask);
      const port = this.level.room.anesthesiaPort;
      if (port) {
        const start = new THREE.Vector3(1.25, 1.15, 0).add(head.position);
        const curve = new THREE.CatmullRomCurve3([start, start.clone().add(new THREE.Vector3(0.2, 0.9, -0.6)), new THREE.Vector3(-7.5, 2.4, -3.2), port]);
        const hc2 = document.createElement('canvas'); hc2.width = 64; hc2.height = 8; const hx = hc2.getContext('2d');
        for (let i = 0; i < 64; i += 4) { hx.fillStyle = i % 8 ? '#5a90b0' : '#8fc0d8'; hx.fillRect(i, 0, 4, 8); }
        const hoseTex = texFromCanvas(hc2, { repeat: [60, 1] });
        const hose = mesh(new THREE.TubeGeometry(curve, 80, 0.16, 10), toon(0xffffff, { map: hoseTex, rough: 0.35 }));
        this.group.add(hose);
      }
    }
    // hair
    const hc = this.traits.hairColor ?? 0x3a2418;
    const hairMat = toon(hc, { rim: 0.4 });
    const hp = (x, y, z) => { const v = new THREE.Vector3(x, y, z); if (this.capGroup) v.add(new THREE.Vector3(0, 0, 0)); return v; };
    const style = this.traits.hair || 'none';
    if (style === 'bowl') {
      const cap = mesh(new THREE.SphereGeometry(1.06, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.42), hairMat); cap.scale.set(H.rx, H.ry, H.rz); cap.rotation.z = Math.PI * 0.3; cap.position.copy(hp(-0.15, 0.08, 0)); hairParent.add(cap);
    } else if (style === 'mohawk') {
      for (let i = 0; i < 6; i++) { const a = -0.2 + i * 0.32; const sp = mesh(new THREE.ConeGeometry(0.2, 0.7, 6), hairMat); sp.position.set(-Math.cos(a) * 1.35, Math.sin(a) * 1.2 + 0.1, 0); sp.rotation.z = a - Math.PI / 2 + Math.PI; sp.rotation.z = -(Math.PI / 2 - a) + Math.PI / 2 - Math.PI / 2; sp.lookAt(sp.position.clone().multiplyScalar(2)); sp.rotateX(Math.PI / 2); hairParent.add(sp); }
    } else if (style === 'curly') {
      for (let i = 0; i < 22; i++) { const th = rand(0.2, 1.4), ph = rand(-1.3, 1.3); const c = mesh(new THREE.SphereGeometry(rand(0.28, 0.4), 8, 6), hairMat); c.position.set(-Math.cos(th) * 1.3 * Math.cos(ph), Math.sin(th) * 1.15, Math.sin(ph) * 1.2 * Math.cos(th * 0.5)); hairParent.add(c); }
    } else if (style === 'bun') {
      const cap = mesh(new THREE.SphereGeometry(1.05, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.45), hairMat); cap.scale.set(H.rx, H.ry, H.rz); cap.rotation.z = Math.PI * 0.45; hairParent.add(cap);
      const bun = mesh(new THREE.SphereGeometry(0.55, 12, 10), hairMat); bun.position.set(-1.65, 0.4, 0); hairParent.add(bun);
    } else if (style === 'swoop') {
      const cap = mesh(new THREE.SphereGeometry(1.07, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.4), hairMat); cap.scale.set(H.rx, H.ry, H.rz); cap.rotation.z = Math.PI * 0.4; hairParent.add(cap);
      const sw = mesh(new THREE.SphereGeometry(0.6, 12, 8), hairMat); sw.scale.set(1.5, 0.6, 1.2); sw.position.set(-0.3, 1.25, 0.3); hairParent.add(sw);
    }
    if (this.capGroup) {
      // hair children were positioned in head-local space; capGroup shares head position.
    }
    this.setMood('sleep');
  }

  buildLid(id, sealed = false) {
    if (id === 'chest' || id === 'belly' || id === 'plate') {
      const R = id === 'belly' ? REGIONS.belly : REGIONS.chest;
      const inset = 0.04;
      const sh = roundedRectShape(R.x0 + inset, R.x1 - inset, R.z0 + inset, R.z1 - inset, 0.42);
      const thick = id === 'plate' ? 0.22 : 0.3;
      const g = extrudeY(sh, thick, { bevel: 0.06 });
      const cx = (R.x0 + R.x1) / 2;
      g.translate(-cx, 0, 0);
      const mat = id === 'plate' ? toon(0x8d99a6, { metal: 0.85, rough: 0.35, map: texFromCanvas(brushedTexture(256, '#8d99a6'), { repeat: [0.4, 0.4] }) }) : (sealed || this.kind !== 'human') ? this.skinMat : this.iodineMat();
      const m = mesh(g, mat);
      // sealed (unused) regions sit just under the surgical drape so the skin never pokes through it
      const y0 = TOP - thick + 0.02 - (sealed ? 0.12 : 0);
      m.position.set(cx, y0, 0);
      this.group.add(m);
      // decorations
      if (id === 'belly' && this.kind !== 'robot') { const nav = mesh(new THREE.TorusGeometry(0.09, 0.04, 6, 10), toon(0xc08a6a)); nav.rotation.x = -Math.PI / 2; nav.position.set(0.3, thick + 0.07, 0); m.add(nav); }
      if (id === 'chest' && this.traits.tattoo) {
        const tex = texFromCanvas(this.tattooCanvas(this.traits.tattoo));
        const tt = mesh(new THREE.PlaneGeometry(1.6, 1.1), basic(0xffffff, { transparent: true, map: tex, depthWrite: false }), { cast: false });
        tt.rotation.x = -Math.PI / 2; tt.position.set(0.1, thick + 0.071, -0.2); m.add(tt);
      }
      if (id === 'chest' && this.traits.chestHair) {
        for (let i = 0; i < 26; i++) { const h = mesh(new THREE.CapsuleGeometry(0.018, 0.12, 2, 3), basic(0x3a2418)); h.position.set(rand(-1, 1), thick + 0.07, rand(-1.2, 1.2)); h.rotation.set(Math.PI / 2, rand(0, 3), rand(0, 3)); m.add(h); }
      }
      // incision points along perimeter (or screws)
      const pts = [];
      let screws = null;
      if (id === 'plate') {
        screws = [];
        const c = [[R.x0 + 0.35, R.z0 + 0.35], [R.x1 - 0.35, R.z0 + 0.35], [R.x1 - 0.35, R.z1 - 0.35], [R.x0 + 0.35, R.z1 - 0.35]];
        for (const [x, z] of c) {
          pts.push(new THREE.Vector3(x, TOP + 0.06, z));
          const s = new THREE.Group();
          const head = mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.08, 10), toon(0xffcc4d, { spec: 1 })); s.add(head);
          const slot = mesh(new THREE.BoxGeometry(0.22, 0.02, 0.04), basic(0x1d1424)); slot.position.y = 0.045; s.add(slot);
          s.position.set(x - cx, thick + 0.06, z); m.add(s);
          screws.push(s);
        }
      } else {
        const ins = 0.3;
        const x0 = R.x0 + ins, x1 = R.x1 - ins, z0 = R.z0 + ins, z1 = R.z1 - ins;
        const per = []; const N = 14;
        // rectangle perimeter points
        const total = 2 * ((x1 - x0) + (z1 - z0));
        for (let i = 0; i < N; i++) {
          let s = (i / N) * total; let x, z;
          if (s < x1 - x0) { x = x0 + s; z = z0; } else if ((s -= x1 - x0) < z1 - z0) { x = x1; z = z0 + s; } else if ((s -= z1 - z0) < x1 - x0) { x = x1 - s; z = z1; } else { s -= x1 - x0; x = x0; z = z1 - s; }
          per.push(new THREE.Vector3(x, TOP + 0.07, z));
        }
        pts.push(...per);
      }
      const lid = new Lid(this, {
        id, tool: id === 'plate' ? 'drill' : 'cut', mesh: m, points: sealed ? [] : pts, region: id === 'belly' ? 'belly' : 'chest',
        box: { hx: (R.x1 - R.x0) / 2 - 0.05, hy: thick / 2, hz: (R.z1 - R.z0) / 2 - 0.05, x: cx, y: y0 + thick / 2, z: 0 },
        screws, dashes: id !== 'plate' && !sealed, mass: id === 'plate' ? 2 : 1.1,
      });
      lid.sealed = sealed;
      this.lids[id] = lid;
    } else if (id === 'skull') {
      const cap = this.capGroup;
      const H = HEAD;
      const n = this.capNormal;
      // cut ring points around the plane on the head surface
      const pts = [];
      const N = 10;
      const tmp = new THREE.Vector3(0, 0, 1);
      const u = new THREE.Vector3().crossVectors(n, tmp).normalize(); const w = new THREE.Vector3().crossVectors(n, u).normalize();
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2;
        // find point on ellipsoid along plane circle
        const dir = n.clone().multiplyScalar(this.capD).add(u.clone().multiplyScalar(Math.cos(a) * 0.95)).add(w.clone().multiplyScalar(Math.sin(a) * 0.95));
        dir.normalize();
        const p = new THREE.Vector3(dir.x * H.rx, dir.y * H.ry, dir.z * H.rz).multiplyScalar(1.1).add(this.head.position);
        if (p.y < 0.6) continue;
        pts.push(p);
      }
      // dashes as small markers on the cap
      const lid = new Lid(this, {
        id, tool: 'saw', mesh: cap, points: pts, region: 'skull', dashes: false,
        box: { hx: 0.95, hy: 0.35, hz: 1.0, x: H.x - 0.55, y: 2.15, z: 0 }, mass: 1.0,
      });
      for (const p of pts) {
        const d = mesh(new THREE.SphereGeometry(0.11, 8, 6), basic(0x6b3a75)); d.position.copy(p).sub(cap.position); cap.add(d); lid.dashes.push(d);
      }
      this.lids.skull = lid;
      // skull bowl physics around brain
      const bx = SLOT_DEFS.brain.pos[0];
      this.addStatic(0.9, 0.2, 0.95, bx, 0.75, 0);
      this.addStatic(0.15, 0.6, 0.95, bx - 1.0, 1.4, 0);
      this.addStatic(0.15, 0.6, 0.95, bx + 0.95, 1.4, 0);
      this.addStatic(0.9, 0.6, 0.15, bx, 1.4, 1.05);
      this.addStatic(0.9, 0.6, 0.15, bx, 1.4, -1.05);
    }
    if (!this.lids.skull && !this.headBody) {
      // head collider (smaller for eye ops so eyes sit proud)
      const b = this.ph.staticSphere(this.def.eyeOp ? 1.0 : 1.25, HEAD.x, this.def.eyeOp ? 1.15 : HEAD.y, 0);
      this.bodies.push(b); this.headBody = b;
    }
  }

  iodineMat() {
    // skin painted with povidone-iodine antiseptic for the incision
    if (this._iodine) return this._iodine;
    const base = new THREE.Color(this.colors.skin).lerp(new THREE.Color(0xa8541c), 0.42);
    const c = noiseTexture(256, '#' + base.getHexString(), 340, 0.14, 0.05);
    this._iodine = toon(0xffffff, { map: texFromCanvas(c, { repeat: [0.3, 0.3] }), rough: 0.5, wet: true, rim: 0.25 });
    return this._iodine;
  }

  ensureHeadCollider() {
    if (this.headBody || this.lids.skull) return;
    const b = this.ph.staticSphere(this.def.eyeOp ? 1.0 : 1.25, HEAD.x, this.def.eyeOp ? 1.15 : HEAD.y, 0);
    this.bodies.push(b); this.headBody = b;
  }

  buildDrape(windows) {
    const th = this.level.room.theme;
    const W = 14.4, Dz = 10.4, nx = 144, nz = 104;
    let g = new THREE.PlaneGeometry(W, Dz, nx, nz);
    g.rotateX(-Math.PI / 2);
    g.translate(-3.55 + W / 2, 0, 0);
    const T = this.level.layout.table;
    const sstep = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    const outside = (x, z, x0, x1, z0, z1, r) => { const dx = Math.max(x0 + r - x, 0, x - (x1 - r)); const dz = Math.max(z0 + r - z, 0, z - (z1 - r)); return Math.hypot(dx, dz) - r; };
    const shapes = [
      [-3.35, 3.35, -2.5, 2.5, TOP + 0.07, 0.9], [3.0, 8.7, -2.45, 2.45, 1.66, 0.6],
      [-2.9, 3.35, -3.4, -2.25, 1.18, 0.45], [-2.9, 3.35, 2.25, 3.4, 1.18, 0.45], [8.4, 9.1, -1.5, 1.5, 1.75, 0.45],
    ];
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const tOut = outside(x, z, T.x0, T.x1, T.z0, T.z1, 0.2);
      let y = tOut <= 0 ? 0.04 : 0.04 - 4.2 * sstep(0, 2.2, tOut) - tOut * 0.15;
      for (const [x0, x1, z0, z1, h, r] of shapes) {
        const o = outside(x, z, x0, x1, z0, z1, r);
        const hy = o <= 0 ? h : h - (h - 0.04) * sstep(0, 1.25, o) - Math.max(0, o - 1.25) * 0.2;
        if (hy > y) y = hy;
      }
      // cloth folds, stronger where it hangs
      const hang = Math.min(1, Math.max(0, tOut) * 0.8);
      y += (Math.sin(x * 2.3 + z * 0.7) * 0.025 + Math.sin(z * 3.1 - x * 0.4) * 0.02) * (0.3 + hang * 2.5);
      p.setY(i, y);
    }
    g = g.toNonIndexed();
    // cut the operating windows (slightly larger than the cavities, so the iodine-stained skin shows)
    const pos = g.attributes.position, uv = g.attributes.uv;
    const keep = [], keepUv = [];
    const inWin = (x, z) => windows.some((R) => x > R.x0 - 0.22 && x < R.x1 + 0.22 && z > R.z0 - 0.22 && z < R.z1 + 0.22);
    for (let i = 0; i < pos.count; i += 3) {
      const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3, cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
      if (inWin(cx, cz)) continue;
      for (let k = 0; k < 3; k++) { keep.push(pos.getX(i + k), pos.getY(i + k), pos.getZ(i + k)); keepUv.push(uv.getX(i + k), uv.getY(i + k)); }
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.Float32BufferAttribute(keep, 3));
    dg.setAttribute('uv', new THREE.Float32BufferAttribute(keepUv, 2));
    dg.computeVertexNormals();
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
    x.fillStyle = th.sheet ? th.sheet[0] : '#3e8f7f'; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 256; i += 2) { x.fillStyle = `rgba(0,0,0,${0.03 + (i % 4) * 0.01})`; x.fillRect(0, i, 256, 1); x.fillRect(i, 0, 1, 256); }
    for (let i = 0; i < 300; i++) { x.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`; x.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
    const tex = texFromCanvas(c, { repeat: [10, 7] });
    const drape = mesh(dg, toon(0x9fb8bf, { map: tex, side: THREE.DoubleSide, rough: 0.92, sheen: true, rim: 0.2 }));
    this.group.add(drape);
    this.drape = drape;
    // window edge: adhesive incise-drape border
    for (const R of windows) {
      const sh = roundedRectShape(R.x0 - 0.3, R.x1 + 0.3, R.z0 - 0.3, R.z1 + 0.3, 0.3);
      sh.holes.push(pathFromShape(roundedRectShape(R.x0 - 0.18, R.x1 + 0.18, R.z0 - 0.18, R.z1 + 0.18, 0.25)));
      const rim = mesh(new THREE.ShapeGeometry(sh, 6).rotateX(-Math.PI / 2), toon(0xdfeee8, { rough: 0.35, transparent: true, opacity: 0.85 }), { cast: false });
      rim.position.y = TOP + 0.085; this.group.add(rim);
    }
  }

  tattooCanvas(text) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 176; const x = c.getContext('2d');
    x.fillStyle = 'rgba(40,60,120,0.85)';
    x.beginPath(); x.moveTo(128, 150); x.bezierCurveTo(10, 80, 50, 5, 128, 50); x.bezierCurveTo(206, 5, 246, 80, 128, 150); x.fill();
    x.fillStyle = '#f6efe1'; x.fillRect(30, 70, 196, 44);
    x.fillStyle = 'rgba(40,60,120,0.9)'; x.font = 'bold 36px "Permanent Marker", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 128, 93);
    return c;
  }

  // ---- slots & organs ----
  addSlot(id, organEntity) {
    const sd = SLOT_DEFS[id];
    const slot = { id, def: sd, type: sd.type, pos: v3(sd.pos), occupant: organEntity, empty: !organEntity, filledNew: false, wounds: [] };
    this.slots[id] = slot;
    if (organEntity) {
      organEntity.slot = slot;
      this.attachVessels(organEntity, slot);
    }
    return slot;
  }
  attachVessels(org, slot) {
    org.vessels = [];
    const cols = this.colors.vessel;
    slot.def.anchors.forEach((a, i) => {
      const anchor = v3(a);
      // local attach point: toward the anchor on organ surface
      const b = org.body;
      const q = new THREE.Quaternion(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
      const dirW = anchor.clone().sub(new THREE.Vector3(b.position.x, b.position.y, b.position.z)).normalize();
      const local = dirW.applyQuaternion(q.clone().invert()).multiplyScalar(org.radius * 0.7);
      const v = new Vessel(this, org, anchor, local, cols[i % cols.length]);
      org.vessels.push(v); this.vessels.push(v);
    });
  }
  onVesselSnap(v, wp, clean) {
    const slot = v.organ.slot;
    const rate = (this.kind === 'robot' ? 0.35 : 0.48) * (clean ? 0.8 : 1.2);
    const w = this.addWound(v.anchor, rate, Infinity, 'vessel');
    if (slot) slot.wounds.push(w);
    this.level.fx.spurt(v.anchor, this.colors.blood, clean ? 10 : 20);
    if (this.kind === 'robot') { this.level.fx.sparks(v.anchor, 14); Audio.play('sparks', { x: v.anchor.x }); }
    Audio.play(clean ? 'snip' : 'squish', { x: wp.x, pitch: clean ? 1 : 0.8 });
    if (!clean) { this.hurt(3, v.anchor, 'tear', true); }
    bus.emit('vesselSnap', v, clean);
  }
  connectOrgan(org, slot) {
    slot.empty = false; slot.occupant = org; org.slot = slot;
    // tween organ to slot pose then lock static
    const b = org.body;
    org.connected = true;
    this.level.hand.forceRelease(org);
    b.type = CANNON.Body.STATIC; b.mass = 0; b.updateMassProperties();
    b.velocity.set(0, 0, 0); b.angularVelocity.set(0, 0, 0);
    const from = new THREE.Vector3(b.position.x, b.position.y, b.position.z);
    const fromQ = new THREE.Quaternion(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
    const toQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, slot.def.rotZ || 0));
    org.snapT = 0; org.snapFrom = from; org.snapFromQ = fromQ; org.snapToQ = toQ;
    org.snapping = true;
    // seal this slot's vessel wounds
    for (const w of slot.wounds) w.life = 0;
    slot.wounds = [];
    org.vessels = [];
    setTimeout(() => {
      if (this.disposed) return;
      this.attachVessels(org, slot);
      for (const v of org.vessels) { v.k = 0; }
    }, 380);
    bus.emit('organConnected', org, slot);
  }

  // ---- wounds & vitals ----
  addWound(pos, rate, life = 6, kind = 'impact') {
    const w = { pos: pos.clone(), rate, life, kind, dripT: 0, stapled: false };
    this.wounds.push(w);
    return w;
  }
  hurt(amount, pos, kind = 'impact', silent = false) {
    if (this.dead) return;
    this.blood -= amount;
    if (amount > 0.5) this.addWound(pos, Math.min(1.2, amount * 0.06), 5 + amount * 0.3, kind);
    this.stress = Math.min(1, this.stress + amount * 0.05);
    if (this.kind !== 'robot') { this.setMood('pain', 0.8); if (!silent) Audio.play('mumble', { n: 2, pitchHz: this.traits.voice || 140, throttle: 0.4 }); }
    else if (!silent) Audio.play('sparks', { x: pos.x, throttle: 0.2 });
    if (amount >= 3) this.level.fx.spurt(pos, this.colors.blood, Math.min(30, 6 + amount * 2));
    bus.emit('patientHurt', amount, pos, kind);
  }
  heal(amount) { this.blood = Math.min(this.maxBlood, this.blood + amount); }
  nearestWound(pos, maxD = 1.2) {
    let best = null, bd = maxD;
    // the open incision is closed by sewing, not stapling
    for (const w of this.wounds) { if (w.life <= 0 || w.stapled || w.kind === 'incision') continue; const d = Math.hypot(w.pos.x - pos.x, (w.pos.y - pos.y) * 0.45, w.pos.z - pos.z); /* height counts less: you can staple from just above */ if (d < bd) { bd = d; best = w; } }
    return best;
  }
  get heartMissing() {
    const h = this.slots.heart || this.slots.aheart || this.slots.core;
    return !!(h && h.empty);
  }
  get lungsMissing() { return ['lungL', 'lungR'].filter((s) => this.slots[s] && this.slots[s].empty).length; }
  get bpm() {
    if (this.dead || this.arrest || this.heartMissing) return 0;
    return 64 + (100 - this.blood) * 0.75 + this.stress * 35 + this.wake * 0.25;
  }
  get drainRate() {
    let r = 0;
    for (const w of this.wounds) if (w.life > 0 && !w.stapled) r += w.rate;
    let mul = this.bleedMul;
    if (this.heartMissing) mul *= 1.7;
    if (this.arrest) { r += 1.6; }
    mul *= 1 + this.lungsMissing * 0.25;
    return r * mul;
  }

  setMood(m, t = 0) {
    this.mood = m; this.moodT = t;
    if (!this.eyeParts) {
      if (this.robotEyes) for (const e of this.robotEyes) e.material.color.set(m === 'dead' ? 0x333333 : m === 'pain' ? 0xff5d5d : m === 'happy' ? 0x5fe0b7 : 0x5fe0ff);
      return;
    }
    const closed = m === 'sleep' || m === 'happy';
    for (const e of this.eyeParts.closed) { e.visible = closed || m === 'pain'; e.rotation.z = m === 'happy' ? -Math.PI / 2 : Math.PI / 2; e.scale.set(m === 'pain' ? 1.2 : 1, 1, 1); }
    for (const e of this.eyeParts.open) e.visible = m === 'awake';
    for (const e of this.eyeParts.dead) e.visible = m === 'dead';
    if (this.mouth) {
      if (m === 'pain' || m === 'awake') this.mouth.scale.set(1, 1, 1);
      else if (m === 'happy') this.mouth.scale.set(1.2, 0.6, 1);
      else if (m === 'dead') this.mouth.scale.set(1.2, 0.2, 1);
      else this.mouth.scale.set(0.8, 0.35, 1);
    }
  }

  // tip/point is inside the patient's flesh (for syringes)
  contains(p, margin = 0.15) {
    if (p.x > -3.3 && p.x < 3.3 && Math.abs(p.z) < 2.45 && p.y > 0 && p.y < TOP + margin) {
      // inside a cavity region counts too
      return true;
    }
    const hx = (p.x - HEAD.x) / (HEAD.rx + margin), hy = (p.y - HEAD.y) / (HEAD.ry + margin), hz = (p.z - HEAD.z) / (HEAD.rz + margin);
    if (hx * hx + hy * hy + hz * hz < 1) return true;
    for (const s of [-1, 1]) if (p.x > -2.8 && p.x < 3.2 && Math.abs(p.z - s * 2.85) < 0.55 + margin && p.y < 1.2 + margin) return true;
    return false;
  }
  regionAt(p) {
    for (const [k, R] of Object.entries(REGIONS)) if (p.x > R.x0 && p.x < R.x1 && p.z > R.z0 && p.z < R.z1 && p.y < TOP + 0.6 && p.y > FLOOR - 0.3) return k;
    if (this.lids.skull) { const bx = SLOT_DEFS.brain.pos[0]; if (Math.abs(p.x - bx) < 1.0 && Math.abs(p.z) < 1.05 && p.y < 2.6 && p.y > 0.6) return 'skull'; }
    return null;
  }
  // approximate surface height (for blood particle landing)
  surfaceY(x, z) {
    if (x > -3.2 && x < 3.2 && Math.abs(z) < 2.35) {
      for (const [k, R] of Object.entries(REGIONS)) if (x > R.x0 && x < R.x1 && z > R.z0 && z < R.z1) { const lid = k === 'chest' ? (this.lids.chest || this.lids.plate) : this.lids.belly; if (lid && lid.state === 'closed') return TOP + 0.02; return FLOOR + 0.05; }
      return TOP;
    }
    const hx = (x - HEAD.x) / HEAD.rx, hz = (z - HEAD.z) / HEAD.rz; const r = hx * hx + hz * hz;
    if (r < 1) return HEAD.y + Math.sqrt(1 - r) * HEAD.ry;
    if (x > 3.0 && x < 8.6 && Math.abs(z) < 2.45) return 1.6;
    if (x > -2.8 && x < 3.2 && Math.abs(Math.abs(z) - 2.85) < 0.5) return 1.1;
    return null;
  }

  onRibBreak(rib, by) {
    this.level.fx.bits(new THREE.Vector3(rib.x, 2.1, 0), 0xfff3dc, 10);
    Audio.play('crack', { x: rib.x, vol: 1.2 });
    const bleed = by === 'fist' ? 6 : by === 'hammer' ? 2 : 1;
    this.hurt(bleed, new THREE.Vector3(rib.x, 2.0, rand(-1, 1)), 'rib', true);
    bus.emit('ribBreak', rib, by);
  }
  popScrew(screw) {
    const wp = new THREE.Vector3(); screw.getWorldPosition(wp);
    screw.parent.remove(screw);
    this.level.spawnDebrisScrew(wp);
    Audio.play('screw', { x: wp.x });
  }

  thrash(power = 1) {
    // patient flails: jolt every dynamic body near the torso
    for (const e of this.level.entities) {
      if (!e.body || e.body.type !== CANNON.Body.DYNAMIC || e.held) continue;
      const p = e.body.position;
      if (Math.abs(p.x) < 3.5 && Math.abs(p.z) < 2.6 && p.y < 4) { e.body.wakeUp(); e.body.applyImpulse(new CANNON.Vec3(rand(-1, 1) * power * e.body.mass * 2, rand(3, 6) * power * e.body.mass, rand(-1, 1) * power * e.body.mass * 2)); }
    }
    this.level.cam.shake(0.35 * power);
    this.torso.position.y = 0.15 + 0.2 * power;
  }

  update(dt, t) {
    // drain
    const drain = this.drainRate;
    if (!this.dead && this.level.running) {
      this.blood -= drain * dt;
      if (this.blood < this.minBlood) this.blood = this.minBlood;
    }
    this.stress = Math.max(0, this.stress - dt * 0.15);
    for (const w of this.wounds) {
      if (w.life <= 0 || w.stapled) continue;
      w.life -= dt;
      w.dripT -= dt;
      if (w.dripT <= 0) {
        w.dripT = clamp(0.5 / (w.rate * 3 + 0.01), 0.06, 0.8);
        this.level.fx.drip(w.pos, this.colors.blood, w.rate);
      }
    }
    if (this.wounds.length > 60) this.wounds = this.wounds.filter((w) => w.life > 0 && !w.stapled);
    // vessels visuals
    for (const v of this.vessels) v.render();
    // blood pools rise in opened cavities
    if (this.pools) for (const [k, pool] of Object.entries(this.pools)) {
      const lid = k === 'chest' ? (this.lids.chest || this.lids.plate) : this.lids.belly;
      const open = !lid || lid.state !== 'closed';
      pool.visible = open && this.kind !== 'robot' ? true : open;
      const lost = Math.max(0, 100 - this.blood) / 100;
      const target = FLOOR + 0.05 + lost * 0.95 + Math.sin(t * 2 + (k === 'chest' ? 0 : 1)) * 0.004;
      pool.position.y += (target - pool.position.y) * Math.min(1, dt * 1.5);
    }
    // organ snapping tween
    for (const s of Object.values(this.slots)) {
      const o = s.occupant;
      if (o && o.snapping) {
        o.snapT += dt / 0.35;
        const k = Math.min(1, o.snapT); const e = 1 - Math.pow(1 - k, 3);
        const p = o.snapFrom.clone().lerp(s.pos, e);
        const q = o.snapFromQ.clone().slerp(o.snapToQ, e);
        o.body.position.set(p.x, p.y + Math.sin(k * Math.PI) * 0.4, p.z);
        o.body.quaternion.set(q.x, q.y, q.z, q.w);
        o.body.previousPosition.copy(o.body.position); o.body.previousQuaternion.copy(o.body.quaternion);
        o.body.aabbNeedsUpdate = true;
        if (k >= 1) { o.snapping = false; o.squash(0.5); }
      }
    }
    // mood timers & idle anim
    if (this.moodT > 0) { this.moodT -= dt; if (this.moodT <= 0) this.setMood(this.dead ? 'dead' : this.wake > 70 ? 'awake' : 'sleep'); }
    if (this.mood === 'sleep' && this.kind !== 'robot') {
      this.zzzT -= dt;
      if (this.zzzT <= 0) { this.zzzT = rand(1.4, 2.2); this.level.fx.zzz(new THREE.Vector3(HEAD.x + 0.9, HEAD.y + 1.3, rand(-0.2, 0.2))); }
    }
    if (this.antBall) this.antBall.material.userData.u.glow.value = 0.5 + Math.sin(t * 4) * 0.4;
    this.torso.position.y = lerp(this.torso.position.y, 0.15, Math.min(1, dt * 8));
    // breathing (lids)
    const br = Math.sin(t * 1.6) * 0.015;
    for (const l of Object.values(this.lids)) if (l.state === 'closed' && l.id !== 'skull' && !l.sealed) l.mesh.scale.y = 1 + br * 6;
  }

  fixedUpdate() { for (const v of this.vessels) v.fixedUpdate(); }

  dispose() {
    this.disposed = true;
    for (const v of this.vessels) v.dispose();
    for (const b of this.bodies) this.ph.remove(b);
    for (const l of Object.values(this.lids)) if (l.state === 'closed') this.ph.remove(l.body);
    for (const r of this.ribs) if (!r.broken) this.ph.remove(r.body);
    this.level.scene.remove(this.group);
    if (this.capGroup && this.lids.skull && this.lids.skull.state === 'closed') this.level.scene.remove(this.capGroup);
    this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  }
}
