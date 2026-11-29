import * as THREE from 'three';
import { handMesh, setHandGrip, armMeshes, gloveMaterial, mesh } from '../gfx/models.js';
import { basic, toon } from '../gfx/materials.js';
import { CANNON, G, MASK } from './physics.js';
import { Input } from '../core/input.js';
import { Audio } from '../core/audio.js';
import { clamp, damp, noise1, rand, lerp, bus } from '../core/util.js';

const GRIP_Q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.85, Math.PI, 0, 'XYZ'));
const GRIP_OFF = new THREE.Vector3(0, -0.28, -0.32);
const PALM_PT = new THREE.Vector3(0, -0.32, -0.35);

export class Hand {
  constructor(level) {
    this.level = level;
    this.scene = level.scene;
    this.ph = level.ph;
    this.mesh = handMesh('classic');
    this.scene.add(this.mesh);
    this.arm = armMeshes();
    this.scene.add(this.arm.upper, this.arm.fore, this.arm.elbow);
    // physics (kinematic)
    const b = new CANNON.Body({ mass: 0, type: CANNON.Body.KINEMATIC, collisionFilterGroup: G.HAND, collisionFilterMask: MASK.HAND });
    b.addShape(new CANNON.Box(new CANNON.Vec3(0.58, 0.21, 0.56)));
    b.addShape(new CANNON.Box(new CANNON.Vec3(0.5, 0.15, 0.38)), new CANNON.Vec3(0, -0.03, -0.92));
    b.position.set(0, 4, 2);
    this.ph.world.addBody(b);
    this.body = b;
    this.vel = new THREE.Vector3();
    this.pos = new THREE.Vector3(0, 4, 2);
    this.target = new THREE.Vector3(0, 4, 2);
    this.aim = new THREE.Vector3(0, 0, 0); // surface point under cursor
    this.yaw = 0; this.pitch = 0; this.swingT = -1;
    this.grip = 0;
    this.held = null; this.constraint = null; this.holdKind = null;
    this.anchor = null; this.strainAcc = 0;
    this.heightOff = 0;
    this.reachT = 0;
    this.tremor = 1; this.stiff = 150; this.dampRatio = 0.7; this.maxSpeed = 42; this.gripForce = 320; this.slip = 0.35;
    this.prevVel = new THREE.Vector3(); this.accel = 0;
    this.candidate = null;
    this.t = 0;
    this.enabled = true;
    // aim marker
    this.marker = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.38, 24), basic(0x5fe0b7, { transparent: true, opacity: 0.85, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; this.marker.add(ring);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.08, 12), basic(0x5fe0b7, { transparent: true, opacity: 0.9, depthWrite: false }));
    dot.rotation.x = -Math.PI / 2; this.marker.add(dot);
    this.markerRing = ring;
    this.marker.renderOrder = 4;
    this.scene.add(this.marker);
    // hover chevron over grab candidate
    this.chev = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.32, 4), toon(0xffcc4d, { glow: 0.6 }));
    this.chev.rotation.x = Math.PI; this.chev.visible = false; this.scene.add(this.chev);
    this.tmpQ = new THREE.Quaternion(); this.tmpV = new THREE.Vector3();
    this.scaleMul = 1.28; this.mesh.scale.setScalar(1.28);
  }

  configure({ steady = 0, grip = 0, reflex = 0, chaos = 1, glove = 'classic', modifiers = {} }) {
    this.tremor = (chaos === 0 ? 0.35 : chaos === 2 ? 1.8 : 1) * (1 - steady * 0.22) * (modifiers.jitters ? 3 : 1);
    this.dampRatio = chaos === 0 ? 0.95 : chaos === 2 ? 0.5 : 0.68;
    this.stiff = 150 * (1 + reflex * 0.15);
    this.maxSpeed = 40 * (1 + reflex * 0.1);
    this.gripForce = 300 * (1 + grip * 0.25) * (modifiers.slippery ? 0.55 : 1);
    this.slip = (chaos === 0 ? 0 : chaos === 2 ? 0.9 : 0.35) * (1 - grip * 0.3) * (modifiers.slippery ? 2.5 : 1);
    this.scaleMul = (modifiers.bigHands ? 1.45 : 1) * 1.28;
    if (Input.touchMode) { this.tremor *= 0.35; this.dampRatio = Math.max(this.dampRatio, 0.92); this.slip = 0; this.stiff *= 1.15; }
    this.mesh.scale.setScalar(this.scaleMul);
    this.mirror = !!modifiers.mirror;
    this.setGlove(glove);
  }
  setGlove(id) {
    const mat = gloveMaterial(id);
    this.mesh.traverse((o) => { if (o.isMesh) o.material = mat; });
    this.mesh.userData.mat = mat;
    this.gloveId = id;
  }

  reset(pos) {
    this.forceRelease();
    this.pos.copy(pos); this.target.copy(pos); this.vel.set(0, 0, 0);
    this.body.position.set(pos.x, pos.y, pos.z); this.body.velocity.set(0, 0, 0);
    this.body.previousPosition.copy(this.body.position);
    this.heightOff = 0; this.yaw = 0; this.pitch = 0;
  }

  get quat() { return this.tmpQ.set(this.body.quaternion.x, this.body.quaternion.y, this.body.quaternion.z, this.body.quaternion.w); }
  handQuatFor(yaw, pitch) { return new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')); }
  palmWorld() { return PALM_PT.clone().multiplyScalar(this.scaleMul || 1).applyQuaternion(this.quat).add(this.pos); }
  get heldTool() { return this.held && this.held.kind === 'tool' ? this.held : null; }

  // ------------------------------------------------------------------
  computeTarget(dt) {
    const L = this.level;
    const menu = L.mode === 'menu';
    const cur = menu && this.cursorOverride ? this.cursorOverride : Input.cursor;
    const cx = this.mirror ? -cur.x : cur.x;
    const ray = L.cursorRay(cx, cur.y);
    const far = ray.origin.clone().addScaledVector(ray.direction, 90);
    let hit = this.ph.raycast(ray.origin, far);
    let hp;
    if (hit) hp = new THREE.Vector3(hit.point.x, hit.point.y, hit.point.z);
    else { const t = (0 - ray.origin.y) / ray.direction.y; hp = ray.origin.clone().addScaledVector(ray.direction, t > 0 ? t : 20); }
    hp.x = clamp(hp.x, -12.5, 13.5); hp.z = clamp(hp.z, -6.5, 7.5);
    if (hp.y < -1.6) hp.y = -1.6;
    this.aim.copy(hp);

    // wheel / W adjust
    if (!menu) this.heightOff = clamp(this.heightOff - Input.wheel * 0.35 + (Input.raise ? dt * 2.5 : 0), -1.2, 4);
    // on touch, a held tool presses down by itself (no third finger needed)
    const down = !menu && (Input.pressDown || (Input.touchMode && !!this.heldTool));
    const tool = this.heldTool;
    const q = this.handQuatFor(this.yaw, this.pitch);
    let tgt;
    if (tool) {
      const clr = tool.clearance(down);
      const tipLocal = tool.tipLocal.clone().applyQuaternion(GRIP_Q).add(GRIP_OFF).multiplyScalar(this.scaleMul);
      const tipW = tipLocal.applyQuaternion(this.handQuatFor(this.yaw, 0));
      tgt = hp.clone().add(new THREE.Vector3(0, clr + Math.max(0, this.heightOff), 0)).sub(tipW);
    } else {
      // surface max around for hovering (avoid clipping walls)
      let sy = hp.y;
      const reaching = !menu && Input.grip && !this.held;
      if (!reaching) {
        for (const [ox, oz] of [[0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]]) {
          const o = new THREE.Vector3(hp.x + ox, hp.y + 6, hp.z + oz);
          const h2 = this.ph.raycast(o, new THREE.Vector3(o.x, hp.y - 0.5, o.z));
          if (h2 && h2.point.y > sy) sy = Math.min(h2.point.y, hp.y + 1.6);
        }
      }
      let hover;
      if (this.held) hover = 1.35 + (this.held.radius || 0.4) * 1.1 + this.heightOff - (down ? 1.25 : 0);
      else if (reaching) hover = 0.28;
      else hover = 1.05 + this.heightOff - (down ? 0.6 : 0);
      tgt = new THREE.Vector3(hp.x, Math.max(sy, hp.y) + hover, hp.z);
      const palmOff = PALM_PT.clone().multiplyScalar(this.scaleMul).applyQuaternion(q);
      tgt.sub(new THREE.Vector3(palmOff.x * 0.5, palmOff.y, palmOff.z * 0.5));
    }
    // tremor
    const tr = this.tremor * 0.07;
    this.t += dt;
    tgt.x += noise1(this.t * 3.1) * tr + noise1(this.t * 11) * tr * 0.4;
    tgt.y += noise1(this.t * 2.7 + 40) * tr * 0.6;
    tgt.z += noise1(this.t * 3.3 + 80) * tr + noise1(this.t * 12 + 9) * tr * 0.4;
    // swing (hammer)
    if (this.swingT >= 0) {
      this.swingT += dt;
      const s = this.swingT;
      if (s < 0.12) this.pitch = lerp(0, 0.7, s / 0.12);
      else if (s < 0.22) this.pitch = lerp(0.7, -0.75, (s - 0.12) / 0.1);
      else if (s < 0.5) this.pitch = lerp(-0.75, 0, (s - 0.22) / 0.28);
      else { this.pitch = 0; this.swingT = -1; }
      if (s > 0.12 && s < 0.24) tgt.y -= 0.9;
    }
    tgt.y = clamp(tgt.y, -1.8, 10);
    // anchored grab (lid/rib): restrict range and accumulate strain
    if (this.anchor) {
      const a = this.anchor.point;
      const d = tgt.clone().sub(a);
      const len = d.length();
      const range = 0.9;
      if (len > range) {
        const over = len - range;
        tgt.copy(a).addScaledVector(d.normalize(), range + Math.min(over, 0.6) * 0.3);
        this.strainAcc += Math.min(over, 2.5) * dt * (this.anchor.kind === 'rib' ? 0.55 : 0.9);
        this.anchor.strain = over;
      } else { this.anchor.strain = 0; this.strainAcc = Math.max(0, this.strainAcc - dt * 0.3); }
    }
    this.target.copy(tgt);
  }

  fixedUpdate(dt) {
    if (!this.enabled) { this.body.velocity.set(0, 0, 0); return; }
    // spring-damper towards target (gives the wobbly, weighty feel)
    const p = this.body.position;
    this.pos.set(p.x, p.y, p.z);
    const k = this.stiff, c = 2 * Math.sqrt(k) * this.dampRatio;
    const ax = (this.target.x - p.x) * k - this.vel.x * c;
    const ay = (this.target.y - p.y) * k - this.vel.y * c;
    const az = (this.target.z - p.z) * k - this.vel.z * c;
    this.vel.x += ax * dt; this.vel.y += ay * dt; this.vel.z += az * dt;
    const sp = this.vel.length();
    if (sp > this.maxSpeed) this.vel.multiplyScalar(this.maxSpeed / sp);
    this.body.velocity.set(this.vel.x, this.vel.y, this.vel.z);
    const q = this.handQuatFor(this.yaw, this.pitch);
    this.body.quaternion.set(q.x, q.y, q.z, q.w);
    this.accel = Math.hypot(ax, ay, az);
    if (this.held && this.holdKind === 'free') { this.held.body.wakeUp(); }
  }

  // ------------------------------------------------------------------
  update(dt, alpha) {
    if (!this.enabled) return;
    const L = this.level;
    const menu = L.mode === 'menu';
    if (!menu) this.yaw -= Input.rotate * dt * 2.6;
    this.computeTarget(dt);
    if (menu) { this.grip = 0.3 + Math.sin(L.time * 2) * 0.3; this.candidate = null; this.chev.visible = false; this.render(alpha, dt); this.arm.fore.visible = false; this.marker.visible = false; return; }
    this.arm.fore.visible = this.mesh.visible; this.marker.visible = this.mesh.visible;
    // grabbing
    if (Input.gripPressed) { this.reachT = 0.55; if (!this.held) Audio.play('grab', { x: this.pos.x, vol: 0.5 }); }
    if (Input.grip) this.grip = Math.min(1, this.grip + dt * 7); else this.grip = Math.max(0, this.grip - dt * 7);
    this.reachT -= dt;
    if (!this.held && Input.grip && this.reachT > 0) this.tryGrab();
    if (Input.touchMode) {
      if (Input.grabLatched && !this.held && this.reachT <= 0) Input.unlatchGrab();
      Input.setGrabLabel(!!this.held);
    }
    if (this.held && !Input.grip) this.release();
    // anchor strain -> rips
    if (this.anchor) {
      const A = this.anchor;
      if (A.kind === 'lid' && A.lid.state === 'closed') {
        A.lid.mesh.rotation.z = Math.sin(L.time * 40) * 0.01 * A.strain;
        if (A.strain > 0.05 && Math.random() < dt * 6) Audio.play('rip', { x: this.pos.x, vol: 0.35, throttle: 0.25, len: 0.5 });
        if (this.strainAcc > 0.7) {
          this.strainAcc = 0;
          const pts = A.lid.points.filter((pp) => !pp.done).slice(0, 3);
          for (const pt of pts) { pt.prog = 1; A.lid.workAt(pt.pos, 'rip', 2, 0.05); }
          if (pts[0]) { L.patient.hurt(2.5, pts[0].pos, 'rip'); L.fx.spurt(pts[0].pos, L.patient.colors.blood, 12); L.cam.shake(0.15); Audio.play('rip', { x: pts[0].pos.x, vol: 0.8 }); }
          if (A.lid.state !== 'closed') { const ent = A.lid.entity; this.anchor = null; A.lid.mesh.rotation.z = 0; if (ent) this.attachFree(ent, true); bus.emit('rippedLid', A.lid); }
        }
      } else if (A.kind === 'rib' && !A.rib.broken) {
        if (A.strain > 0.05 && Math.random() < dt * 5) Audio.play('crack', { x: this.pos.x, vol: 0.3, throttle: 0.3 });
        if (this.strainAcc > 1.0) { this.anchor = null; A.rib.break('fist'); if (A.rib.entity) this.attachFree(A.rib.entity, true); }
      } else this.anchor = null;
    }
    // butterfingers slip
    if (this.held && this.holdKind === 'free' && this.slip > 0 && this.accel > 520 && !this.held.noSlip) {
      if (Math.random() < this.slip * dt * 3) { const e = this.held; this.release(true); bus.emit('slip', e); }
    }
    // candidate highlight
    this.candidate = this.held ? null : L.findGrab(this.palmWorld(), Input.touchMode ? 1.15 : 0.75);
    if (this.candidate && !this.anchor) {
      const c = this.candidate;
      const cp = c.ent ? c.ent.worldPos() : c.point;
      this.chev.visible = true;
      this.chev.position.set(cp.x, cp.y + (c.ent ? c.ent.radius : 0.3) + 0.55 + Math.sin(L.time * 8) * 0.08, cp.z);
      this.chev.rotation.y += dt * 3;
    } else this.chev.visible = false;
    // tool usage input
    const tool = this.heldTool;
    if (tool) {
      if (Input.usePressed) tool.usePress();
      tool.useHeld = Input.use;
    }
    this.render(alpha, dt);
  }

  tryGrab() {
    const c = this.level.findGrab(this.palmWorld(), Input.touchMode ? 0.95 : 0.5);
    if (!c) return;
    if (c.anchor) {
      this.anchor = c.anchor; this.strainAcc = 0;
      this.held = { kind: 'anchor', radius: 0.4, anchorObj: c.anchor };
      this.holdKind = 'anchor';
      Audio.play('squish', { x: this.pos.x, vol: 0.4 });
      return;
    }
    const e = c.ent;
    if (e.kind === 'tool') this.attachTool(e); else this.attachFree(e);
  }

  attachTool(e) {
    const q = this.quat.clone();
    const pos = GRIP_OFF.clone().multiplyScalar(this.scaleMul).applyQuaternion(q).add(this.pos);
    const tq = q.clone().multiply(GRIP_Q);
    const b = e.body;
    b.position.set(pos.x, pos.y, pos.z); b.quaternion.set(tq.x, tq.y, tq.z, tq.w);
    b.previousPosition.copy(b.position); b.previousQuaternion.copy(b.quaternion);
    b.velocity.set(0, 0, 0); b.angularVelocity.set(0, 0, 0);
    b.collisionFilterGroup = G.TOOLHELD; b.collisionFilterMask = MASK.TOOLHELD;
    b.wakeUp(); b.allowSleep = false;
    this.constraint = new CANNON.LockConstraint(this.body, b, { maxForce: 4e4 });
    this.ph.world.addConstraint(this.constraint);
    this.held = e; this.holdKind = 'tool'; e.held = true;
    e.onGrab && e.onGrab();
    Audio.play('tap', { x: this.pos.x, pitch: 1.3 });
    bus.emit('grab', e);
  }

  attachFree(e, silent = false) {
    if (this.held && this.held !== e && this.held.kind !== 'anchor') this.release();
    if (e.pinned) e.unpin();
    const b = e.body;
    if (b.type !== CANNON.Body.DYNAMIC) return;
    const palm = this.palmWorld();
    const c = new THREE.Vector3(b.position.x, b.position.y, b.position.z);
    const dir = palm.clone().sub(c); const dist = dir.length();
    const surf = c.clone().addScaledVector(dir.normalize(), Math.min(dist, e.radius * 0.75));
    const pivB = b.pointToLocalFrame(new CANNON.Vec3(surf.x, surf.y, surf.z));
    const pivA = new CANNON.Vec3(PALM_PT.x * this.scaleMul, PALM_PT.y * this.scaleMul, PALM_PT.z * this.scaleMul);
    this.constraint = new CANNON.PointToPointConstraint(this.body, pivA, b, pivB, this.gripForce * Math.max(1, b.mass));
    this.ph.world.addConstraint(this.constraint);
    b.collisionFilterGroup = G.HELD; b.collisionFilterMask = MASK.HELD;
    e._angD = b.angularDamping; b.angularDamping = 0.85; b.allowSleep = false; b.wakeUp();
    this.held = e; this.holdKind = 'free'; e.held = true;
    e.onGrab && e.onGrab();
    if (!silent) Audio.play(e.kind === 'organ' || e.kind === 'parasite' ? 'squish' : 'tap', { x: this.pos.x, vol: 0.6 });
    bus.emit('grab', e);
  }

  release(slipped = false) {
    const e = this.held;
    this.anchor = null;
    if (this.constraint) { this.ph.world.removeConstraint(this.constraint); this.constraint = null; }
    if (e && e.kind !== 'anchor' && e.body) {
      const b = e.body;
      if (b.type === CANNON.Body.DYNAMIC) {
        b.collisionFilterGroup = G.DYN; b.collisionFilterMask = MASK.DYN;
        b.allowSleep = true;
        if (e._angD !== undefined) b.angularDamping = e._angD;
        // a little throw boost
        b.velocity.set(b.velocity.x * 1.12, b.velocity.y * 1.05, b.velocity.z * 1.12);
      }
      e.held = false;
      e.onRelease && e.onRelease();
      e.releasedAt = this.level.time;
      e.releasePos = e.worldPos().clone();
      if (!slipped) Audio.play('release', { x: this.pos.x, vol: 0.5 });
      bus.emit('release', e, slipped);
    }
    this.held = null; this.holdKind = null;
  }
  forceRelease(onlyIf) {
    if (!this.held) return;
    if (onlyIf && this.held !== onlyIf) return;
    this.release();
  }
  swing() { if (this.swingT < 0) { this.swingT = 0; Audio.play('whoosh', { x: this.pos.x, vol: 0.6 }); } }

  // ------------------------------------------------------------------
  render(alpha, dt) {
    const b = this.body;
    const px = lerp(b.previousPosition.x, b.position.x, alpha), py = lerp(b.previousPosition.y, b.position.y, alpha), pz = lerp(b.previousPosition.z, b.position.z, alpha);
    this.mesh.position.set(px, py, pz);
    // tilt from velocity
    const tiltX = clamp(-this.vel.z * 0.012, -0.35, 0.35), tiltZ = clamp(-this.vel.x * 0.012, -0.35, 0.35);
    this.mesh.quaternion.copy(this.quat);
    if (!this.heldTool) { this.mesh.rotateX(tiltX * 0.8); this.mesh.rotateZ(tiltZ); }
    // fingers
    const holdSize = this.held ? (this.heldTool ? 0.2 : (this.held.radius || 0.3)) : 0;
    setHandGrip(this.mesh, this.held ? (this.heldTool ? 1 : 0.85) : this.grip, holdSize);
    const mat = this.mesh.userData.mat;
    if (mat && mat.userData.disco) mat.color.setHSL((this.level.time * 0.4) % 1, 0.8, 0.6);
    // marker
    this.marker.position.set(this.aim.x, this.aim.y + 0.03, this.aim.z);
    const hDiff = clamp((py - this.aim.y) * 0.12, 0, 1);
    const sc = 1 + hDiff * 0.8 + (this.candidate ? Math.sin(this.level.time * 10) * 0.12 : 0);
    this.marker.scale.setScalar(sc);
    this.markerRing.material.color.set(this.candidate ? 0xffcc4d : this.held ? 0xff8fc8 : 0x5fe0b7);
    // arm IK
    this.updateArm();
  }

  updateArm() {
    // forearm: from the wrist toward an off-screen point at the bottom-right of the view
    const cam = this.level.camera;
    const q = this.mesh.quaternion;
    const W = new THREE.Vector3(0, 0, 0.95).multiplyScalar(this.scaleMul).applyQuaternion(q).add(this.mesh.position);
    const hs = this.mesh.position.clone().project(cam);
    const ndc = new THREE.Vector3(clamp(hs.x + 0.6, 0.35, 1.1), -1.5, 0.5).unproject(cam);
    const dir = ndc.sub(cam.position).normalize();
    const S = cam.position.clone().addScaledVector(dir, 9);
    const v = S.sub(W);
    const len = Math.min(v.length(), Input.touchMode ? 4.2 : 9);
    v.normalize();
    const m = this.arm.fore;
    m.position.copy(W).addScaledVector(v, len / 2);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.clone().negate());
    m.scale.set(this.scaleMul, len, this.scaleMul);
    this.arm.elbow.visible = false; this.arm.upper.visible = false;
  }

  setVisible(v) {
    this.mesh.visible = v; this.marker.visible = v;
    this.arm.fore.visible = v;
    if (!v) this.chev.visible = false;
  }
}

export { GRIP_Q, GRIP_OFF };
