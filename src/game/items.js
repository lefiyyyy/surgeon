import * as THREE from 'three';
import { organMesh, toolMesh, propMesh, stoneMesh, parasiteMesh, ORGAN_STYLE, mesh, makeFace } from '../gfx/models.js';
import { toon, basic } from '../gfx/materials.js';
import { CANNON, G, MASK } from './physics.js';
import { Audio } from '../core/audio.js';
import { Input } from '../core/input.js';
import { clamp, rand, lerp, bus } from '../core/util.js';
import { TOP } from './patient.js';

const tv = new THREE.Vector3();
function segSegDist(p1, q1, p2, q2) {
  const d1 = q1.clone().sub(p1), d2 = q2.clone().sub(p2), r = p1.clone().sub(p2);
  const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r);
  let s, t;
  if (a <= 1e-6 && e <= 1e-6) return p1.distanceTo(p2);
  if (a <= 1e-6) { s = 0; t = clamp(f / e, 0, 1); }
  else {
    const c = d1.dot(r);
    if (e <= 1e-6) { t = 0; s = clamp(-c / a, 0, 1); }
    else {
      const b = d1.dot(d2), den = a * e - b * b;
      s = den !== 0 ? clamp((b * f - c * e) / den, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); } else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); }
    }
  }
  const c1 = p1.clone().addScaledVector(d1, s), c2 = p2.clone().addScaledVector(d2, t);
  return c1.distanceTo(c2);
}

export const ORGAN_NAMES = { heart: 'Heart', lung: 'Lung', kidney: 'Kidney', liver: 'Liver', stomach: 'Stomach', brain: 'Brain', eye: 'Eyeball', core: 'Power Core', gear: 'Gear', aheart: 'Alien Heart' };
export const TOOL_NAMES = { scalpel: 'Scalpel', saw: 'Bone Saw', hammer: 'Hammer', drill: 'Drill', syringe: 'Blood Booster', syringeBlue: 'Snooze Juice', syringeGold: 'Adrenaline', stapler: 'Staple Gun', defib: 'Defibrillator', laser: 'Laser Scalpel', suture: 'Needle & Thread' };
export const PROP_NAMES = { mug: 'Coffee Mug', duck: 'Rubber Duck', donut: 'Donut', banana: 'Banana', phone: 'Phone', keys: 'Car Keys', dice: 'Lucky Die', car: 'Toy Car', clock: 'Alarm Clock' };

// ====================================================================
export class Entity {
  constructor(level, o) {
    this.level = level;
    this.kind = o.kind; this.type = o.type;
    this.mesh = o.mesh; this.body = o.body;
    this.radius = o.radius ?? 0.4;
    this.grabbable = o.grabbable ?? true;
    this.tags = new Set(o.tags || []);
    this.name = o.name || o.type;
    this.held = false; this.binned = false; this.floorT = 0; this.dead = false;
    this.sq = 0; this.sqv = 0; this.baseScale = this.mesh.scale.clone();
    this.lastSound = 0;
    this._wp = new THREE.Vector3();
    this.home = { p: new THREE.Vector3(this.body.position.x, this.body.position.y, this.body.position.z), q: new THREE.Quaternion(this.body.quaternion.x, this.body.quaternion.y, this.body.quaternion.z, this.body.quaternion.w) };
    level.scene.add(this.mesh);
    this.body.userData = { ent: this };
    this.body.addEventListener('collide', (e) => this.onCollide(e));
  }
  worldPos() { const p = this.body.position; return this._wp.set(p.x, p.y, p.z); }
  sync(alpha) {
    const b = this.body;
    if (b.type === CANNON.Body.STATIC && !this.snapping) { this.mesh.position.set(b.position.x, b.position.y, b.position.z); this.mesh.quaternion.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w); }
    else {
      this.mesh.position.set(lerp(b.previousPosition.x, b.position.x, alpha), lerp(b.previousPosition.y, b.position.y, alpha), lerp(b.previousPosition.z, b.position.z, alpha));
      const q = this.mesh.quaternion; q.set(b.previousQuaternion.x, b.previousQuaternion.y, b.previousQuaternion.z, b.previousQuaternion.w);
      q.slerp(tmpQ.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w), alpha);
    }
  }
  squash(v) { this.sqv = clamp(this.sqv + v * 18, -12, 12); }
  animate(dt) {
    // sub-stepped spring so it stays stable at low frame rates
    let t = Math.min(dt, 0.1);
    while (t > 0) { const h = Math.min(t, 1 / 90); this.sqv += (-this.sq * 260 - this.sqv * 14) * h; this.sq += this.sqv * h; t -= h; }
    if (!isFinite(this.sq) || !isFinite(this.sqv)) { this.sq = 0; this.sqv = 0; }
    this.sq = clamp(this.sq, -0.5, 0.5); this.sqv = clamp(this.sqv, -12, 12);
    const s = clamp(this.sq, -0.4, 0.4);
    this.mesh.scale.set(this.baseScale.x * (1 + s * 0.5), this.baseScale.y * (1 - s), this.baseScale.z * (1 + s * 0.5));
  }
  impactSound(v) { Audio.play('thud', { x: this.body.position.x, vol: clamp(v / 10, 0.15, 1), throttle: 0.04 }); }
  onCollide(e) {
    let v = 0;
    try { v = Math.abs(e.contact.getImpactVelocityAlongNormal()); } catch { return; }
    if (v < 1.2) return;
    const now = this.level.time;
    if (now - this.lastSound > 0.08) { this.lastSound = now; this.impactSound(v, e.body); }
    this.squash(Math.min(0.5, v * 0.035));
    const other = e.body;
    const P = this.level.patient;
    if (!P || this.held) return;
    if (other.userData && other.userData.rib && v > 13) other.userData.rib.hit(1, 'impact');
    if (v > 8.5 && this.kind !== 'organ' && P.bodies.includes(other)) {
      const cp = new THREE.Vector3(e.contact.bi.position.x + e.contact.ri.x, e.contact.bi.position.y + e.contact.ri.y, e.contact.bi.position.z + e.contact.ri.z);
      P.hurt((v - 8.5) * 0.45, cp, 'impact');
      bus.emit('bonk', this, v);
    }
  }
  update(dt) {}
  dispose() {
    this.dead = true;
    this.level.ph.remove(this.body);
    this.level.scene.remove(this.mesh);
  }
}
const tmpQ = new THREE.Quaternion();

// ====================================================================
const ORGAN_SHAPES = {
  heart: () => ({ shapes: [{ shape: new CANNON.Sphere(0.55) }], r: 0.58, mass: 1.0 }),
  aheart: () => ({ shapes: [{ shape: new CANNON.Sphere(0.57) }], r: 0.6, mass: 1.0 }),
  lung: () => ({ shapes: [{ shape: new CANNON.Sphere(0.44), offset: [0, 0.45, 0] }, { shape: new CANNON.Sphere(0.44), offset: [0, -0.45, 0] }], r: 0.8, mass: 1.1 }),
  kidney: () => ({ shapes: [{ shape: new CANNON.Sphere(0.28), offset: [0, 0.18, 0] }, { shape: new CANNON.Sphere(0.28), offset: [0, -0.18, 0] }], r: 0.42, mass: 0.6 }),
  liver: () => ({ shapes: [-0.5, 0, 0.5].map((x) => ({ shape: new CANNON.Sphere(0.4), offset: [x, 0, 0] })), r: 0.85, mass: 1.4 }),
  stomach: () => ({ shapes: [{ shape: new CANNON.Sphere(0.48) }], r: 0.55, mass: 1.0 }),
  brain: () => ({ shapes: [{ shape: new CANNON.Sphere(0.55), offset: [0, 0, 0.28] }, { shape: new CANNON.Sphere(0.55), offset: [0, 0, -0.28] }], r: 0.75, mass: 1.2 }),
  eye: () => ({ shapes: [{ shape: new CANNON.Sphere(0.28) }], r: 0.3, mass: 0.25 }),
  core: () => ({ shapes: [{ shape: new CANNON.Box(new CANNON.Vec3(0.44, 0.38, 0.38)) }], r: 0.55, mass: 1.4 }),
  gear: () => ({ shapes: [{ shape: new CANNON.Cylinder(0.46, 0.46, 0.24, 10) }], r: 0.5, mass: 0.9 }),
};

export class Organ extends Entity {
  constructor(level, type, cond, pos, rotZ = 0) {
    const sh = ORGAN_SHAPES[type]();
    const m = organMesh(type, cond);
    const body = level.ph.dynamic(sh.mass, sh.shapes, pos, { material: level.modifiers.bouncy ? 'bouncy' : 'flesh', linDamp: 0.25, angDamp: 0.45 });
    body.quaternion.setFromEuler(0, 0, rotZ);
    if (level.modifiers.tiny) m.scale.setScalar(0.75);
    super(level, { kind: 'organ', type, mesh: m, body, radius: sh.r, name: `${cond === 'old' ? 'Old ' : cond === 'new' ? 'New ' : ''}${ORGAN_NAMES[type]}` });
    this.cond = cond; this.hp = 100; this.ruined = false; this.vessels = []; this.slot = null; this.connected = cond !== 'new';
    this.tags.add('organ'); this.tags.add(type);
    this.beatT = rand(0, 1);
    if (cond === 'old' && type !== 'eye' && type !== 'core' && type !== 'gear') this.addFlies();
    if (cond === 'new') this.sparkT = 0;
    this.smokeT = rand(0.5, 2);
  }
  pin() {
    // attached organs rest kinematically in their slot until grabbed (rock-solid start, no settling)
    const b = this.body;
    this.pinned = true; this._mass = b.mass;
    b.type = CANNON.Body.STATIC; b.mass = 0; b.updateMassProperties();
    b.velocity.set(0, 0, 0); b.angularVelocity.set(0, 0, 0);
  }
  unpin() {
    if (!this.pinned) return;
    const b = this.body;
    this.pinned = false;
    b.type = CANNON.Body.DYNAMIC; b.mass = this._mass || 1; b.updateMassProperties();
    b.collisionFilterGroup = G.DYN; b.collisionFilterMask = MASK.DYN;
    b.wakeUp();
  }
  addFlies() {
    this.flies = [];
    for (let i = 0; i < 2; i++) { const f = mesh(new THREE.SphereGeometry(0.05, 5, 4), basic(0x1d1424), { cast: false }); this.mesh.add(f); this.flies.push({ m: f, a: rand(0, 6), s: rand(4, 7), r: rand(0.7, 1.0) }); }
  }
  impactSound(v) { Audio.play('squish', { x: this.body.position.x, vol: clamp(v / 9, 0.2, 1), pitch: this.type === 'eye' ? 1.6 : 1, throttle: 0.05 }); if (v > 4 && Math.random() < 0.4) this.level.fx.splatAt(this.body.position.x, this.level.fx.groundY(this.body.position.x, this.body.position.z), this.body.position.z, this.level.fx.bloodColor(this.level.patient.colors.blood), 0.8); }
  onCollide(e) {
    super.onCollide(e);
    let v = 0; try { v = Math.abs(e.contact.getImpactVelocityAlongNormal()); } catch { return; }
    if (v > 9 && !this.held) this.damage((v - 9) * 2.2, 'impact');
  }
  damage(n, why) {
    if (this.ruined || n <= 0) return;
    this.hp -= n;
    this.squash(0.4);
    const P = this.level.patient;
    if (this.slot && !this.slot.empty && this.slot.occupant === this && P) P.hurt(n * 0.25, this.worldPos(), 'organ', true);
    this.level.popupWorld(this.worldPos(), why === 'burn' ? 'SIZZLE!' : 'OUCH!', 'bad');
    bus.emit('organDamage', this, n, why);
    if (this.hp <= 0) {
      this.ruined = true;
      this.mesh.traverse((o) => { if (o.isMesh && o.material && o.material.color && o.material.vertexColors) o.material = o.material.clone(), o.material.color.set(0x6a5a5a); });
      if (this.mesh.userData.face) { const f = this.mesh.userData.face; const nf = makeFace('sick', f.scale.x); nf.position.copy(f.position); nf.quaternion.copy(f.quaternion); this.mesh.remove(f); this.mesh.add(nf); this.mesh.userData.face = nf; }
      this.level.popupWorld(this.worldPos(), 'RUINED!', 'bad');
      bus.emit('organRuined', this);
    }
  }
  update(dt) {
    const t = this.level.time;
    if (this.flies) for (const f of this.flies) { f.a += f.s * dt; f.m.position.set(Math.cos(f.a) * f.r, 0.6 + Math.sin(f.a * 2.3) * 0.2, Math.sin(f.a) * f.r); }
    const P = this.level.patient;
    if ((this.type === 'heart' || this.type === 'aheart') && this.connected && this.slot && P && !P.arrest && !P.dead && !this.ruined) {
      this.beatT += dt * P.bpm / 60;
      const ph = this.beatT % 1;
      const k = ph < 0.12 ? Math.sin(ph / 0.12 * Math.PI) * 0.12 : ph > 0.2 && ph < 0.3 ? Math.sin((ph - 0.2) / 0.1 * Math.PI) * 0.06 : 0;
      this.sq = -k;
    }
    if (this.type === 'lung' && this.cond === 'old') { this.smokeT -= dt; if (this.smokeT < 0) { this.smokeT = rand(1, 2.5); this.level.fx.smoke(this.worldPos().clone().add(new THREE.Vector3(0, 0.4, 0)), 2); } }
    if (this.cond === 'new' && !this.connected) { this.sparkT -= dt; if (this.sparkT < 0) { this.sparkT = rand(0.5, 1.2); this.level.fx.sparkle(this.worldPos(), 1); } }
    if (this.type === 'core' && this.cond === 'new') { const g = this.mesh.children[0]; if (g && g.material.userData.u) g.material.userData.u.glow.value = 1 + Math.sin(t * 6) * 0.4; }
  }
}

// ====================================================================
const TOOL_DEF = {
  scalpel: { mass: 0.35, size: [0.09, 0.06, 0.6], off: [0, 0, 0.5], up: 0.55, down: -0.06, accent: 0x2ab7a9 },
  laser: { mass: 0.45, size: [0.14, 0.14, 0.5], off: [0, 0, 0.25], up: 1.25, down: 0.75, accent: 0xffffff },
  saw: { mass: 0.9, size: [0.3, 0.42, 0.62], off: [0.05, 0, 0.35], up: 0.35, down: -0.02, accent: 0xff6b4a },
  hammer: { mass: 0.8, size: [0.3, 0.14, 0.7], off: [0, 0, 0.5], up: 0.95, down: 0.35, accent: 0xb07a4a },
  drill: { mass: 0.8, size: [0.2, 0.3, 0.6], off: [0, 0.1, 0.4], up: 0.5, down: 0.0, accent: 0xffcc4d },
  syringe: { mass: 0.25, size: [0.13, 0.13, 0.7], off: [0, 0, 0.4], up: 0.55, down: -0.4, accent: 0xff4d6a },
  syringeBlue: { mass: 0.25, size: [0.13, 0.13, 0.7], off: [0, 0, 0.4], up: 0.55, down: -0.4, accent: 0x4da6ff },
  syringeGold: { mass: 0.25, size: [0.13, 0.13, 0.7], off: [0, 0, 0.4], up: 0.55, down: -0.4, accent: 0xffcc33 },
  stapler: { mass: 0.6, size: [0.16, 0.18, 0.5], off: [0, 0, 0.35], up: 0.5, down: 0.08, accent: 0x6b3a75 },
  defib: { mass: 0.7, size: [0.36, 0.08, 0.45], off: [0, 0, 0.4], up: 0.6, down: 0.06, accent: 0xffcc4d },
  suture: { mass: 0.3, size: [0.08, 0.06, 0.6], off: [0, 0, 0.45], up: 0.55, down: -0.06, accent: 0x7a3cff },
};

const TS = 1.45; // tool scale (readability)
const TOOL_CLEAR = { scalpel: 0.03, laser: 1.0, saw: 0.06, hammer: 0.95, drill: 0.04, syringe: 0.0, syringeBlue: 0.0, syringeGold: 0.0, stapler: 0.12, defib: 0.08, suture: 0.03 };
export class Tool extends Entity {
  constructor(level, type, pos, rotY = 0) {
    const d = TOOL_DEF[type];
    const m = toolMesh(type, d.accent);
    const inner = new THREE.Group(); inner.add(m); m.scale.setScalar(TS); inner.userData.info = m.userData.info;
    const body = level.ph.dynamic(d.mass, [{ shape: new CANNON.Box(new CANNON.Vec3(d.size[0] * TS, d.size[1] * TS, d.size[2] * TS)), offset: d.off.map((v) => v * TS) }], pos, { material: 'metal', linDamp: 0.2, angDamp: 0.4 });
    body.quaternion.setFromEuler(0, rotY, 0);
    super(level, { kind: 'tool', type, mesh: inner, body, radius: 0.7, name: TOOL_NAMES[type] });
    this.def = d; this.info = m.userData.info;
    this.tipLocal = this.info.tip.clone().multiplyScalar(TS);
    this.prevTip = new THREE.Vector3(); this.tip = new THREE.Vector3(); this.tipVel = new THREE.Vector3(); this.speed = 0;
    this.useHeld = false; this.cool = 0; this.inT = 0; this.empty = false; this.charge = -1; this.spin = 0;
    this.loop = null;
    this.tags.add('tool'); this.tags.add(type);
    if (type.startsWith('syringe')) this.tags.add('syringe');
    this.sharp = level.upgrades ? 1 + (level.upgrades.sharp || 0) * 0.25 : 1;
  }
  // where the tip rests above the surface under the cursor: cutting tools touch the skin by default
  clearance(down) { const c = TOOL_CLEAR[this.type] ?? 0.1; return c - (down ? 0.18 : 0); }
  impactSound(v) { Audio.play(v > 4 ? 'clank' : 'tap', { x: this.body.position.x, vol: clamp(v / 10, 0.15, 0.8), pitch: this.type === 'hammer' ? 0.7 : 1.1, throttle: 0.05 }); }
  tipWorld(out) {
    const b = this.body; tmpQ.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
    return out.copy(this.tipLocal).applyQuaternion(tmpQ).add(tv.set(b.position.x, b.position.y, b.position.z));
  }
  dirWorld(out) { const b = this.body; tmpQ.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w); return out.set(0, 0, 1).applyQuaternion(tmpQ); }
  onGrab() { this.tipWorld(this.prevTip); }
  onRelease() { this.useHeld = false; this.stopLoop(); this.level.fx.hideBeam(); }
  stopLoop() { if (this.loop) { this.loop.stop(); this.loop = null; } }
  usePress() {
    const L = this.level, P = L.patient;
    if (this.type === 'hammer') L.hand.swing();
    else if (this.type === 'stapler') {
      Audio.play('staple', { x: this.tip.x });
      if (this.info.trigger) { this.info.trigger.rotation.x = 0.2; setTimeout(() => { if (this.info.trigger) this.info.trigger.rotation.x = -0.4; }, 90); }
      const w = P && P.nearestWound(this.tip, 1.4);
      if (w) {
        w.stapled = true; w.life = 0;
        L.spawnStaple(w.pos);
        bus.emit('staple', w);
      } else {
        const org = L.nearestOrgan(this.tip, 0.1);
        if (org) { org.damage(3, 'staple'); L.popupWorld(this.tip, 'WHY?!', 'bad'); }
        L.spawnStaple(this.tip.clone());
      }
    } else if (this.type === 'defib') {
      if (this.charge < 0) { this.charge = 0; Audio.play('charge', { x: this.tip.x }); }
    } else if (this.type.startsWith('syringe')) {
      if (!this.empty && P && P.contains(this.tip, 0.25)) this.inject();
    }
  }
  // phones: work automatically when the tool is over something it can work on
  autoUse(dt) {
    const L = this.level, P = L.patient;
    if (!P) return null;
    this.autoCool = (this.autoCool || 0) - dt;
    const tip = this.tip;
    const flat = (p, r) => Math.hypot(p.x - tip.x, p.z - tip.z) < r;
    const open = !L.lidCovering(tip);
    const rib = () => open && P.ribs.some((r) => !r.broken && Math.abs(r.x - tip.x) < 0.6 && Math.abs(tip.z) < 1.9);
    const bug = () => L.parasites.some((p) => !p.dead && flat(p.worldPos(), 1.0));
    const pts = (ok, r) => Object.values(P.lids).some((l) => l.state === 'closed' && !l.sealed && ok(l.tool) && l.points.some((pt) => !pt.done && flat(pt.pos, r)));
    const once = (cool) => { if (this.autoCool > 0) return false; this.autoCool = cool; return true; };
    switch (this.type) {
      case 'saw': return { held: rib() || bug() || pts((t) => t === 'saw', 0.95) || pts((t) => t === 'cut', 0.7) };
      case 'drill': return { held: pts((t) => t === 'drill', 0.85) || rib() || L.seams.some((s) => s.active && !s.done && s.tool === 'drill' && s.pts.some((p) => !p.done && flat(p.pos, 0.85))) };
      case 'laser': return { held: rib() || bug() || pts((t) => t !== 'drill', 0.95) };
      case 'hammer': return { press: (rib() || bug()) && L.hand.swingT < 0 && once(0.55) };
      case 'stapler': return { press: !!P.nearestWound(tip, 1.1) && once(0.35) };
      case 'defib': {
        const onChest = tip.x > -3.3 && tip.x < 3.3 && Math.abs(tip.z) < 2.5 && tip.y < TOP + 1.4;
        return { press: P.arrest && onChest && this.charge < 0 && once(1.2) };
      }
      default: return null;
    }
  }
  inject() {
    if (this.empty) return;
    this.empty = true;
    const L = this.level, P = L.patient;
    Audio.play('inject', { x: this.tip.x });
    const liq = this.info.liquid, pl = this.info.plunger;
    let t = 0;
    const anim = () => { t += 0.05; if (pl) pl.position.z = -0.2 + Math.min(1, t) * 0.55; if (liq) { liq.scale.y = Math.max(0.02, 1 - t); liq.position.z = 0.3 + Math.min(1, t) * 0.32; } if (t < 1) setTimeout(anim, 30); else if (liq) liq.visible = false; };
    anim();
    const org = L.nearestOrgan(this.tip, 0.0);
    bus.emit('inject', this, org);
  }
  update(dt) {
    this.tip.copy(this.tipWorld(tv.clone()));
    if (dt > 0) { this.tipVel.subVectors(this.tip, this.prevTip).divideScalar(dt); this.speed = this.tipVel.length(); }
    const L = this.level, P = L.patient;
    this.cool -= dt;
    if (!this.held || !P) { this.prevTip.copy(this.tip); if (this.spin > 0) this.spin = Math.max(0, this.spin - dt * 3); if (this.info.spinner) this.info.spinner.rotation[this.info.spinAxis || 'x'] += this.spin * dt * 40; return; }
    const tip = this.tip, prev = this.prevTip;
    switch (this.type) {
      case 'scalpel': this.updateCutter(dt, tip, prev, Input.touchMode ? 0.68 : 0.42, 1); break;
      case 'suture': if (this.speed > 0.3) for (const s of L.seams) if (s.tool === 'suture') s.workAt(tip, prev, Input.touchMode ? 0.62 : 0.46, 1); break;
      case 'laser': this.updateLaser(dt); break;
      case 'saw': this.updateSpinner(dt, 'saw'); break;
      case 'drill': this.updateSpinner(dt, 'drill'); break;
      case 'hammer': this.updateHammer(dt); break;
      case 'syringe': case 'syringeBlue': case 'syringeGold':
        if (!this.empty && P.contains(tip, 0.14)) { this.inT += dt; if ((this.inT > 0.1 && (Input.pressDown || this.useHeld)) || this.inT > 0.35) this.inject(); } else this.inT = 0;
        break;
      case 'defib':
        if (this.charge >= 0) {
          this.charge += dt;
          if (Math.random() < 0.5) L.fx.sparks(tip, 1);
          if (this.charge > 0.7) { this.charge = -1; this.zap(); }
        }
        break;
    }
    this.prevTip.copy(tip);
  }
  updateCutter(dt, tip, prev, rad, power) {
    const L = this.level, P = L.patient;
    if (this.speed < 0.5) return;
    let cut = false;
    for (const lid of Object.values(P.lids)) if (lid.tool === 'cut' && lid.state === 'closed') { const h = lid.workAt(tip, 'scalpel', power, rad + 0.08, prev); if (h) cut = true; }
    if (cut) { Audio.play('slice', { x: tip.x, throttle: 0.07 }); if (Math.random() < 0.5) L.fx.drip(tip, P.colors.blood, 0.4); }
    for (const v of P.vessels) {
      if (!v.alive) continue;
      if (segSegDist(prev, tip, v.anchor, v.worldPoint()) < 0.22) v.snap(true);
    }
    if (this.speed > 7 && this.cool <= 0) {
      const org = L.nearestOrgan(tip, -0.15);
      if (org && !org.held) { org.damage(5, 'cut'); this.cool = 0.3; L.fx.spurt(tip, P.colors.blood, 4); }
    }
    for (const p of L.parasites) if (!p.dead && p.worldPos().distanceTo(tip) < 0.35) p.kill('scalpel');

  }
  updateLaser(dt) {
    const L = this.level, P = L.patient;
    if (!this.useHeld) { this.stopLoop(); L.fx.hideBeam(); if (this.info.emit) this.info.emit.scale.setScalar(1); return; }
    if (!this.loop) this.loop = Audio.loop('laser', this.tip.x);
    this.loop.set(0.12);
    const dir = this.dirWorld(new THREE.Vector3());
    const end = this.tip.clone().addScaledVector(dir, 4.5);
    const hit = L.ph.raycast(this.tip, end);
    const E = hit ? new THREE.Vector3(hit.point.x, hit.point.y, hit.point.z) : end;
    L.fx.showBeam(this.tip, E);
    if (this.info.emit) this.info.emit.scale.setScalar(1.3 + Math.random() * 0.4);
    if (Math.random() < 0.6) L.fx.sparks(E, 1);
    if (Math.random() < 0.15) L.fx.smoke(E, 1, 0x9a8a90);
    let any = false;
    for (const lid of Object.values(P.lids)) if (lid.state === 'closed' && lid.tool !== 'drill') { if (lid.workAt(E, 'laser', dt * 5, 0.45)) any = true; }
    for (const v of P.vessels) if (v.alive && segSegDist(this.tip, E, v.anchor, v.worldPoint()) < 0.16) v.snap(true);
    for (const r of P.ribs) if (!r.broken && r.dist(E) < 0.4) { r.addCut(dt * 1.4, 'laser'); any = true; }
    for (const p of L.parasites) if (!p.dead && p.worldPos().distanceTo(E) < 0.45) p.kill('laser');
    const org = L.nearestOrgan(E, 0.1);
    if (org && this.cool <= 0) { org.damage(6, 'burn'); this.cool = 0.4; }
    this.loop.param('grind', any ? 0.6 : 0.1);
    if (!any && !org && P.contains(E, 0) && !P.regionAt(E) && this.cool <= 0) { P.hurt(1, E, 'burn', true); this.cool = 0.5; L.popupWorld(E, 'OUCH', 'bad', 0.7); }
  }
  updateSpinner(dt, kind) {
    const L = this.level, P = L.patient;
    const on = this.useHeld;
    this.spin = on ? Math.min(1, this.spin + dt * 5) : Math.max(0, this.spin - dt * 3);
    if (this.info.spinner) this.info.spinner.rotation[this.info.spinAxis || 'x'] += this.spin * dt * 40;
    if (on && !this.loop) this.loop = Audio.loop(kind, this.tip.x);
    if (!on && this.loop) this.stopLoop();
    if (this.loop) this.loop.set(0.2 * this.spin);
    if (this.spin < 0.5) return;
    const tip = this.tip;
    let grind = false;
    const rate = this.sharp * (L.modifiers.fastTools ? 1.6 : 1);
    if (kind === 'saw') {
      for (const r of P.ribs) if (!r.broken && r.dist(tip) < 0.62) { r.addCut(dt * 1.25 * rate, 'saw'); grind = true; if (Math.random() < 0.5) L.fx.bits(tip, 0xfff3dc, 1); }
      for (const lid of Object.values(P.lids)) if (lid.tool === 'saw' && lid.state === 'closed') { if (lid.workAt(tip, 'saw', dt * 2.2 * rate, 0.55)) { grind = true; if (Math.random() < 0.4) L.fx.bits(tip, 0xfff3dc, 1); } }
      for (const lid of Object.values(P.lids)) if (lid.tool === 'cut' && lid.state === 'closed') { if (lid.workAt(tip, 'saw', dt * 3, 0.4)) grind = true; }
    } else {
      for (const lid of Object.values(P.lids)) if (lid.tool === 'drill' && lid.state === 'closed') { if (lid.workAt(tip, 'drill', dt * 1.6 * rate, 0.45)) { grind = true; L.fx.sparks(tip, 1); } }
      for (const s of L.seams) if (s.tool === 'drill' && s.workAt(tip, null, 0.5, dt * 1.8 * rate)) { grind = true; L.fx.sparks(tip, 1); }
      for (const r of P.ribs) if (!r.broken && r.dist(tip) < 0.4) { r.addCut(dt * 0.7 * rate, 'drill'); grind = true; }
    }
    for (const p of L.parasites) if (!p.dead && p.worldPos().distanceTo(tip) < 0.45) p.kill(kind);
    const org = L.nearestOrgan(tip, 0.05);
    if (org && this.cool <= 0 && !org.held) { org.damage(8, 'grind'); this.cool = 0.3; L.fx.spurt(tip, P.colors.blood, 6); }
    if (!grind && !org && P.contains(tip, 0) && !P.regionAt(tip) && this.cool <= 0) { P.hurt(1.6, tip.clone(), 'grind', true); this.cool = 0.35; L.fx.spurt(tip, P.colors.blood, 4); }
    if (this.loop) this.loop.param('grind', grind ? 0.9 : 0);
    if (grind) L.cam.shake(0.03);
  }
  updateHammer(dt) {
    const L = this.level, P = L.patient;
    const tip = this.tip;
    if (this.speed < 5 || this.tipVel.y > -2 || this.cool > 0) return;
    let hit = false;
    const power = this.speed > 12 ? 2 : 1;
    // check along the whole swing since the last frame, so fast swings on low-fps devices can't pass through targets
    const pts = [0.25, 0.5, 0.75, 1].map((k) => this.prevTip.clone().lerp(tip, k));
    const near = (f, r) => pts.some((q) => f(q) < r);
    for (const r of P.ribs) if (!r.broken && near((q) => r.dist(q), 0.55)) { r.hit(power * this.sharp, 'hammer'); hit = true; }
    for (const p of L.parasites) if (!p.dead && near((q) => p.worldPos().distanceTo(q), Input.touchMode ? 0.8 : 0.55)) { p.kill('hammer'); hit = true; }
    const org = L.nearestOrgan(tip, 0.25);
    if (org && !org.held) { org.damage(14, 'smash'); hit = true; }
    // swinging into an open cavity isn't a bonk on the patient (only skin/bone surfaces are)
    if (!hit && P.contains(tip, 0.12) && !(P.regionAt(tip) && !L.lidCovering(tip))) {
      P.hurt(3.5, tip.clone(), 'bonk');
      L.popupWorld(tip, 'BONK!', 'bad');
      hit = true;
      bus.emit('bonk', this, this.speed);
    }
    if (hit) {
      this.cool = 0.25;
      Audio.play('clank', { x: tip.x, pitch: 0.6, vol: 0.9 });
      L.cam.shake(0.22); L.hitstop(0.05);
      L.fx.ring(tip, 0xffffff, 0.8);
    }
  }
  zap() {
    const L = this.level, P = L.patient;
    Audio.play('zap', { x: this.tip.x });
    L.fx.bolt(this.tip, 6); L.fx.sparks(this.tip, 16);
    L.renderer.flash(0xd8f6ff, 0.7, 5);
    L.cam.shake(0.4);
    const onChest = this.tip.x > -3.3 && this.tip.x < 3.3 && Math.abs(this.tip.z) < 2.5 && this.tip.y < TOP + 1.2;
    if (onChest) {
      P.thrash(0.7);
      bus.emit('zap', true);
    } else bus.emit('zap', false);
  }
  dispose() { this.stopLoop(); super.dispose(); }
}

// ====================================================================
export class Prop extends Entity {
  constructor(level, type, pos, tags = []) {
    const m = propMesh(type);
    const r = m.userData.info.radius;
    const shapes = type === 'mug' ? [{ shape: new CANNON.Cylinder(0.32, 0.3, 0.7, 10) }] : type === 'phone' ? [{ shape: new CANNON.Box(new CANNON.Vec3(0.21, 0.05, 0.4)) }] : type === 'dice' ? [{ shape: new CANNON.Box(new CANNON.Vec3(0.2, 0.2, 0.2)) }] : [{ shape: new CANNON.Sphere(r * 0.75) }];
    const body = level.ph.dynamic(type === 'mug' ? 0.5 : 0.35, shapes, pos, { material: type === 'duck' ? 'bouncy' : 'soft', linDamp: 0.15, angDamp: 0.3 });
    body.quaternion.setFromEuler(rand(-0.2, 0.2), rand(0, 6), rand(-0.2, 0.2));
    super(level, { kind: 'prop', type, mesh: m, body, radius: r, name: PROP_NAMES[type], tags: ['prop', ...tags] });
    this.info = m.userData.info;
    this.ringT = rand(2, 5);
  }
  impactSound(v) { if (this.type === 'duck') Audio.play('squeak', { x: this.body.position.x, vol: 0.6, throttle: 0.15 }); else super.impactSound(v); }
  onGrab() { if (this.type === 'duck') Audio.play('squeak', { x: this.body.position.x }); }
  update(dt) {
    if (this.type === 'phone' && this.tags.has('foreign') && !this.binned) {
      this.ringT -= dt;
      if (this.ringT < 0) {
        this.ringT = rand(4, 7);
        this.ringing = 1.4;
        if (!this.loop) this.loop = Audio.loop('ring', this.body.position.x);
      }
      if (this.ringing > 0) {
        this.ringing -= dt;
        this.loop && this.loop.set(0.08);
        if (this.body.type === CANNON.Body.DYNAMIC && !this.held) { this.body.wakeUp(); this.body.applyImpulse(new CANNON.Vec3(rand(-0.2, 0.2), 0.25, rand(-0.2, 0.2))); }
        if (this.info.screen) this.info.screen.material.color.set(Math.floor(this.level.time * 8) % 2 ? 0xffffff : 0x5fe0ff);
        if (Math.random() < 0.1) this.level.fx.notes(this.worldPos().clone().add(new THREE.Vector3(0, 0.6, 0)));
      } else if (this.loop) this.loop.set(0);
    }
  }
  dispose() { if (this.loop) this.loop.stop(); super.dispose(); }
}

export class Stone extends Entity {
  constructor(level, pos) {
    const m = stoneMesh();
    const body = level.ph.dynamic(0.15, [{ shape: new CANNON.Sphere(0.15) }], pos, { material: 'bouncy' });
    super(level, { kind: 'stone', type: 'stone', mesh: m, body, radius: 0.22, name: 'Kidney Stone', tags: ['stone'] });
  }
  impactSound(v) { Audio.play('tap', { x: this.body.position.x, pitch: 1.6, vol: clamp(v / 8, 0.1, 0.6) }); }
}

export class Parasite extends Entity {
  constructor(level, pos, region) {
    const m = parasiteMesh();
    const body = level.ph.dynamic(0.3, [{ shape: new CANNON.Sphere(0.22) }], pos, { linDamp: 0.4, angDamp: 0.8 });
    super(level, { kind: 'parasite', type: 'parasite', mesh: m, body, radius: 0.3, name: 'Space Worm', tags: ['parasite'] });
    this.region = region;
    this.hopT = rand(0.3, 1.2);
    this.wriggleT = 0;
  }
  impactSound() { Audio.play('chitter', { x: this.body.position.x, vol: 0.4, throttle: 0.2 }); }
  update(dt) {
    if (this.dead) return;
    const b = this.body;
    this.hopT -= dt;
    if (this.held) {
      this.wriggleT += dt;
      this.mesh.rotation.z += Math.sin(this.level.time * 30) * 0.1;
      if (this.wriggleT > 1.2 && Math.random() < dt * 0.9) { this.level.hand.release(true); this.level.popupWorld(this.worldPos(), 'WRIGGLED FREE!', 'bad'); b.velocity.set(rand(-4, 4), 8, rand(-4, 4)); }
      return;
    }
    this.wriggleT = 0;
    if (this.hopT <= 0 && b.position.y < TOP + 1) {
      this.hopT = rand(0.6, 1.6);
      const R = this.level.patient ? this.region : null;
      const tx = R ? rand(R.x0 + 0.3, R.x1 - 0.3) : b.position.x, tz = R ? rand(R.z0 + 0.3, R.z1 - 0.3) : b.position.z;
      b.wakeUp();
      b.velocity.set(clamp((tx - b.position.x) * 2.5, -4, 4), rand(4, 7), clamp((tz - b.position.z) * 2.5, -4, 4));
      if (Math.random() < 0.4) Audio.play('chitter', { x: b.position.x, vol: 0.35, throttle: 0.3 });
    }
    // face direction of travel
    const v = b.velocity;
    if (Math.abs(v.x) + Math.abs(v.z) > 0.5) b.quaternion.setFromEuler(0, Math.atan2(-v.z, v.x), 0);
  }
  kill(by) {
    if (this.dead) return;
    const p = this.worldPos().clone();
    this.level.fx.spurt(p, 0x8fe05a, 16, 0.8);
    Audio.play('squish', { x: p.x, pitch: 1.4 }); Audio.play('chitter', { x: p.x, pitch: 0.6 });
    bus.emit('parasiteKill', this, by);
    if (this.held) this.level.hand.release(true);
    this.level.removeEntity(this);
  }
}

export class Debris extends Entity {
  constructor(level, type, m, body, radius, name) {
    super(level, { kind: 'debris', type, mesh: m, body, radius, name, tags: ['debris', type] });
  }
}
