// Closing up: after the inside work, stop the bleeding and sew the opening shut
// (or screw the robot's plate back on). The flap is shown ghosted in its place;
// every stitch you make adds a mark, the last one turns the ghost into a sewn-up patch.
import * as THREE from 'three';
import { basic, toon } from '../gfx/materials.js';
import { Audio } from '../core/audio.js';
import { bus } from '../core/util.js';
import { TOP, HEAD } from './patient.js';

const tmp = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class Seam {
  constructor(level, lid) {
    this.level = level; this.lid = lid; this.P = level.patient;
    this.tool = lid.tool === 'drill' ? 'drill' : 'suture';
    this.active = false; this.done = false; this.t = 0;
    this.group = new THREE.Group();
    this.P.group.add(this.group);
    const skull = lid.id === 'skull';
    this.pts = lid.points.map((p) => {
      const n = skull ? tmp.copy(p.pos).sub(new THREE.Vector3(HEAD.x, HEAD.y, HEAD.z)).normalize().clone() : UP.clone();
      return { pos: p.pos.clone(), n, prog: 0, done: false, dot: null };
    });
  }
  get remaining() { return this.pts.filter((p) => !p.done).length; }
  get progress() { return 1 - this.remaining / Math.max(1, this.pts.length); }
  next() { return this.pts.find((p) => !p.done) || null; }

  // a copy of the flap in its original place (ghosted while sewing, solid when done)
  restClone(ghost) {
    const L = this.lid;
    if (!L.restMatrix || !L.mesh) return null;
    const m = L.mesh.clone(true);
    m.traverse((o) => {
      if (o.userData && o.userData.dash) o.visible = false;
      o.castShadow = false;
      if (ghost && o.isMesh && o.material) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.3; o.material.depthWrite = false; }
    });
    m.matrixAutoUpdate = false; m.matrix.copy(L.restMatrix); m.matrixWorldNeedsUpdate = true;
    m.visible = true;
    return m;
  }

  // start sewing: close the hole for the hand (so the needle rests on the skin) and show the stitch dots
  activate() {
    if (this.active) return;
    this.active = true;
    const L = this.lid, B = L.box;
    // the loose flap goes back into place (shown as the ghost you sew down)
    const e = L.entity;
    if (e && !e.dead) { if (e.held) this.level.hand.forceRelease(e); this.level.removeEntity(e); L.entity = null; }
    const body = this.P.ph.staticBox(B.hx, B.hy, B.hz, B.x, B.y, B.z);
    body.material = this.P.ph.mats.flesh;
    L.body = body; L.state = 'closed'; L.sealed = true;
    this.ghost = this.restClone(true);
    if (this.ghost) this.group.add(this.ghost);
    const geo = new THREE.SphereGeometry(0.1, 10, 8);
    this.dotMat = basic(0xffd84d, { transparent: true, opacity: 0.95 });
    this.dotMat.depthTest = false;
    for (const p of this.pts) {
      const d = new THREE.Mesh(geo, this.dotMat);
      d.position.copy(p.pos).addScaledVector(p.n, 0.1);
      d.renderOrder = 8;
      this.group.add(d); p.dot = d;
    }
  }

  // tip work: horizontal distance (the needle rides on the skin), progress `amount` per call
  workAt(tip, prev, r, amount = 1) {
    if (!this.active || this.done) return 0;
    if (tip.y > TOP + 2.2) return 0;
    if (this.lid.id === 'skull') r *= 1.25; // stitches around a round head are harder to reach
    let hits = 0;
    for (const p of this.pts) {
      if (p.done) continue;
      let d = Math.hypot(p.pos.x - tip.x, p.pos.z - tip.z);
      if (prev) {
        // closest approach of the swept tip (xz) to the point
        const ax = prev.x, az = prev.z, bx = tip.x - ax, bz = tip.z - az;
        const l2 = bx * bx + bz * bz;
        if (l2 > 1e-6) { const k = Math.max(0, Math.min(1, ((p.pos.x - ax) * bx + (p.pos.z - az) * bz) / l2)); d = Math.min(d, Math.hypot(p.pos.x - (ax + bx * k), p.pos.z - (az + bz * k))); }
      }
      if (d < r) { p.prog += amount; hits++; if (p.prog >= 1) this.stitch(p); }
    }
    if (this.remaining === 0) this.complete();
    return hits;
  }

  stitch(p) {
    p.done = true;
    if (p.dot) p.dot.visible = false;
    const g = new THREE.Group();
    g.position.copy(p.pos).addScaledVector(p.n, 0.05);
    g.quaternion.setFromUnitVectors(UP, p.n);
    if (this.tool === 'drill') {
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 12), toon(0xc9d3d6, { metal: 0.9, rough: 0.3 }));
      const slot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 0.03), basic(0x1d1424)); slot.position.y = 0.035;
      g.add(head, slot);
      Audio.play('clank', { x: p.pos.x, pitch: 1.6, vol: 0.5 });
    } else {
      const mat = basic(0x3a1450);
      for (const a of [0.78, -0.78]) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.05, 0.07), mat); s.rotation.y = a; s.position.y = 0.03; g.add(s); }
      Audio.play('snip', { x: p.pos.x, pitch: 1.5, vol: 0.5 });
    }
    g.rotateY(Math.random() * 0.4 - 0.2);
    this.group.add(g);
    this.level.fx.sparkle(p.pos.clone().addScaledVector(p.n, 0.3), 2, 0xffffff);
    bus.emit('stitch', this, p);
  }

  complete() {
    if (this.done) return;
    this.done = true;
    if (this.ghost) { this.group.remove(this.ghost); this.ghost = null; }
    this.patch = this.restClone(false);
    if (this.patch) this.group.add(this.patch);
    for (const p of this.pts) if (p.dot) p.dot.visible = false;
    // sewn shut: the incision stops bleeding
    for (const w of this.P.wounds) if (w.kind === 'incision' && w.lid === this.lid) w.life = 0;
    const c = new THREE.Vector3(this.lid.box.x, TOP + 0.8, this.lid.box.z);
    if (this.lid.id === 'skull') c.set(HEAD.x - 0.4, HEAD.y + 1.6, HEAD.z);
    this.level.fx.sparkle(c, 16); this.level.fx.hearts(c, 4);
    bus.emit('sewn', this, c);
  }

  update(dt) {
    if (!this.active || this.done) return;
    this.t += dt;
    const s = 1 + Math.sin(this.t * 7) * 0.22;
    const nx = this.next();
    for (const p of this.pts) if (p.dot && !p.done) p.dot.scale.setScalar(p === nx ? s * 1.35 : s);
    if (this.ghost) this.ghost.traverse((o) => { if (o.isMesh && o.material && o.material.transparent) o.material.opacity = 0.25 + this.progress * 0.5; });
  }
}
