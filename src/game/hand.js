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
const USE_TOOLS = new Set(['hammer', 'saw', 'drill', 'laser', 'stapler', 'defib']);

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
    const b = new CANNON.Body({ mass: 0, type: CANNON.Body.KINEMATIC, collisionFilterGroup: G.HAND, collisionFilterMask: 0 });
    b.addShape(new CANNON.Box(new CANNON.Vec3(0.58, 0.21, 0.56)));
    b.addShape(new CANNON.Box(new CANNON.Vec3(0.5, 0.15, 0.38)), new CANNON.Vec3(0, -0.03, -0.92));
    b.position.set(0, 4, 2);
    // never let the physics engine put the hand to sleep: a sleeping kinematic body ignores the
    // velocity we set, so a hand left still for a second would stop following the mouse / finger
    b.allowSleep = false;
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
    this.surfY = 0; this.pointed = null; this.carry = null;
  }

  configure({ steady = 0, grip = 0, reflex = 0, chaos = 0, glove = 'classic', modifiers = {} }) {
    // precise by default; 'Butterfingers' chaos brings back the wobble for players who want it
    this.tremor = (chaos === 2 ? 1.2 : chaos === 1 ? 0.12 : 0) * (1 - steady * 0.25) + (modifiers.jitters ? 0.9 : 0);
    this.dampRatio = chaos === 2 ? 0.6 : 1.0;
    this.stiff = 420 * (1 + reflex * 0.1);
    this.maxSpeed = 70;
    this.slip = chaos === 2 ? 0.6 * (1 - grip * 0.3) * (modifiers.slippery ? 2 : 1) : modifiers.slippery ? 0.5 : 0;
    this.scaleMul = (modifiers.bigHands ? 1.45 : 1) * 1.28;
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
    this.heightOff = 0; this.yaw = this.baseYaw || 0; this.pitch = 0;
  }

  get quat() { return this.tmpQ.set(this.body.quaternion.x, this.body.quaternion.y, this.body.quaternion.z, this.body.quaternion.w); }
  handQuatFor(yaw, pitch) { return new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')); }
  palmWorld() { return PALM_PT.clone().multiplyScalar(this.scaleMul || 1).applyQuaternion(this.quat).add(this.pos); }
  get heldTool() { return this.held && this.held.kind === 'tool' ? this.held : null; }

  // ------------------------------------------------------------------
  computeTarget(dt) {
    const L = this.level;
    const menu = L.mode === 'menu';
    const cur0 = menu && this.cursorOverride ? this.cursorOverride : Input.cursor;
    // phones: whatever you carry floats a finger-width above the touch point, so your finger never hides it
    this.lift = damp(this.lift || 0, Input.touchMode && !menu && this.held && Input.grip ? 1 : 0, 10, dt);
    const cur = this.lift > 0.001 ? { x: cur0.x, y: cur0.y + this.lift * Input.liftNdc() } : cur0;
    const cx = this.mirror ? -cur.x : cur.x;
    const ray = L.cursorRay(cx, cur.y);
    const far = ray.origin.clone().addScaledVector(ray.direction, 90);
    const hit = this.ph.raycast(ray.origin, far);
    let hp;
    if (hit) hp = new THREE.Vector3(hit.point.x, hit.point.y, hit.point.z);
    else { const t = (0 - ray.origin.y) / ray.direction.y; hp = ray.origin.clone().addScaledVector(ray.direction, t > 0 ? t : 20); }
    hp.x = clamp(hp.x, -12.5, 13.5); hp.z = clamp(hp.z, -6.5, 7.5);
    if (hp.y < -1.6) hp.y = -1.6;
    this.aim.copy(hp);
    // whatever the cursor points at is what you grab
    const ent = hit && hit.body && hit.body.userData && hit.body.userData.ent;
    this.pointed = ent && ent.grabbable && !ent.held && !ent.dead && !ent.binned && !(ent.pinned && L.lidCovering(ent.worldPos())) ? ent : null;

    if (!menu) this.heightOff = clamp(this.heightOff - Input.wheel * 0.35 + (Input.raise ? dt * 2.5 : 0) - (Input.raise ? 0 : 0), -1.0, 4);
    const down = !menu && Input.pressDown;
    const tool = this.heldTool;
    const q = this.handQuatFor(this.yaw, this.pitch);
    // smoothed surface height (no sudden jumps when the cursor crosses edges)
    let sy = hp.y;
    if (this.held && !tool) {
      for (const [ox, oz] of [[0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]]) {
        const o = new THREE.Vector3(hp.x + ox, hp.y + 6, hp.z + oz);
        const h2 = this.ph.raycast(o, new THREE.Vector3(o.x, hp.y - 0.5, o.z));
        if (h2 && h2.point.y > sy) sy = Math.min(h2.point.y, hp.y + 1.6);
      }
    }
    this.surfY = Math.abs(sy - this.surfY) > 6 ? sy : damp(this.surfY, sy, 14, dt);
    const base = new THREE.Vector3(hp.x, this.surfY, hp.z);
    let tgt;
    if (tool) {
      // the tool TIP follows the cursor and rests on the surface (auto contact)
      const clr = tool.clearance(down) + Math.max(0, this.heightOff);
      const tipW = tool.tipLocal.clone().applyQuaternion(GRIP_Q).add(GRIP_OFF).multiplyScalar(this.scaleMul).applyQuaternion(this.handQuatFor(this.yaw, 0));
      tgt = base.add(new THREE.Vector3(0, clr, 0)).sub(tipW);
    } else {
      const r = this.held ? (this.held.radius || 0.4) : 0;
      const hover = this.held ? r * 1.6 + 0.55 + this.heightOff - (down ? r * 1.0 + 0.4 : 0) : 0.95 + this.heightOff - (down ? 0.55 : 0);
      tgt = base.add(new THREE.Vector3(0, hover, 0));
      const palmOff = PALM_PT.clone().multiplyScalar(this.scaleMul).applyQuaternion(q);
      tgt.sub(new THREE.Vector3(palmOff.x, palmOff.y, palmOff.z));
    }
    // optional tremor ('Butterfingers' only)
    if (this.tremor > 0) {
      const tr = this.tremor * 0.07;
      this.t += dt;
      tgt.x += noise1(this.t * 3.1) * tr + noise1(this.t * 11) * tr * 0.4;
      tgt.y += noise1(this.t * 2.7 + 40) * tr * 0.6;
      tgt.z += noise1(this.t * 3.3 + 80) * tr + noise1(this.t * 12 + 9) * tr * 0.4;
    }
    // hammer swing
    if (this.swingT >= 0) {
      this.swingT += dt;
      const s = this.swingT;
      if (s < 0.1) this.pitch = lerp(0, 0.7, s / 0.1);
      else if (s < 0.19) this.pitch = lerp(0.7, -0.75, (s - 0.1) / 0.09);
      else if (s < 0.45) this.pitch = lerp(-0.75, 0, (s - 0.19) / 0.26);
      else { this.pitch = 0; this.swingT = -1; }
      if (s > 0.1 && s < 0.22) tgt.y -= 0.9;
    }
    tgt.y = clamp(tgt.y, -1.8, 10);
    // pulling on an attached organ feels taut: the hand gives way slowly until the vessels snap
    if (this.held && this.held.kind === 'organ' && this.held.vessels && this.held.vessels.some((v) => v.alive) && this.held.slot) {
      const sp = this.held.slot.pos;
      const d = tgt.clone().sub(sp); const len = d.length(); const lim = 4.6;
      if (len > lim) tgt.copy(sp).addScaledVector(d.normalize(), lim);
    }
    // anchored grab (rip a closed flap / rib by hand): limited range, strain builds up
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
    if (this.body.sleepState) this.body.wakeUp();
    // critically damped follow: fast, precise, no overshoot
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
    // carried object: kinematic, glued to the hand (never snags, never drops by itself)
    const C = this.carry;
    if (C && this.held && this.held.body) {
      const b = this.held.body;
      C.t = Math.min(1, C.t + dt / 0.12);
      const e = 1 - Math.pow(1 - C.t, 3);
      const local = C.from.clone().lerp(C.to, e);
      const lq = C.fromQ.clone().slerp(C.toQ, e);
      const hp = new THREE.Vector3(p.x + this.vel.x * dt, p.y + this.vel.y * dt, p.z + this.vel.z * dt);
      const want = local.applyQuaternion(q).add(hp);
      const wq = q.clone().multiply(lq);
      b.velocity.set((want.x - b.position.x) / dt, (want.y - b.position.y) / dt, (want.z - b.position.z) / dt);
      b.quaternion.set(wq.x, wq.y, wq.z, wq.w);
      b.angularVelocity.set(0, 0, 0);
    }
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
    // grabbing: press = grab what you point at (or the nearest thing in reach)
    if (Input.gripPressed) { this.reachT = Input.touchMode ? 0.6 : 0.35; if (!this.held) Audio.play('grab', { x: this.pos.x, vol: 0.5 }); }
    if (Input.grip) this.grip = Math.min(1, this.grip + dt * 9); else this.grip = Math.max(0, this.grip - dt * 9);
    this.reachT -= dt;
    if (!this.held && Input.grip && (this.reachT > 0 || (Input.touchMode && this.pointed))) this.tryGrab();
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
          if (A.lid.state !== 'closed') { const ent = A.lid.entity; this.anchor = null; this.held = null; A.lid.mesh.rotation.z = 0; if (ent) this.attachFree(ent, true); bus.emit('rippedLid', A.lid); }
        }
      } else if (A.kind === 'rib' && !A.rib.broken) {
        if (A.strain > 0.05 && Math.random() < dt * 5) Audio.play('crack', { x: this.pos.x, vol: 0.3, throttle: 0.3 });
        if (this.strainAcc > 1.0) { this.anchor = null; this.held = null; A.rib.break('fist'); if (A.rib.entity) this.attachFree(A.rib.entity, true); }
      } else { this.anchor = null; if (this.held && this.held.kind === 'anchor') this.held = null; }
    }
    // optional butterfingers slip (only in Butterfingers mode / slippery modifier)
    if (this.held && this.holdKind === 'free' && this.slip > 0 && this.accel > 900 && !this.held.noSlip) {
      if (Math.random() < this.slip * dt * 2) { const e = this.held; this.release(true); bus.emit('slip', e); }
    }
    // candidate highlight
    this.candidate = this.held ? null : this.pointed ? { ent: this.pointed } : L.findGrab(this.palmWorld(), Input.touchMode ? 1.4 : 1.15);
    if (this.candidate && !this.anchor) {
      const c = this.candidate;
      const cp = c.ent ? c.ent.worldPos() : c.point;
      this.chev.visible = true;
      this.chev.position.set(cp.x, cp.y + (c.ent ? c.ent.radius : 0.3) + 0.55 + Math.sin(L.time * 8) * 0.08, cp.z);
      this.chev.rotation.y += dt * 3;
    } else this.chev.visible = false;
    const tool = this.heldTool;
    if (tool) {
      // phones: tools work by themselves when they're over something to work on (USE still works manually)
      const auto = Input.touchMode && L.touchAssist ? tool.autoUse(dt) : null;
      if (Input.usePressed || (auto && auto.press)) tool.usePress();
      tool.useHeld = Input.use || !!(auto && auto.held);
    }
    if (Input.touchMode) Input.showUse(!!tool && USE_TOOLS.has(tool.type));
    this.render(alpha, dt);
  }

  tryGrab() {
    // phones: what's under (or right next to) the finger counts, wherever the hand currently is
    const c = this.pointed ? { ent: this.pointed } : (Input.touchMode && this.level.findGrab(this.aim, 1.25)) || this.level.findGrab(this.palmWorld(), Input.touchMode ? 1.4 : 1.15);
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

  // start carrying: body becomes kinematic, its pose blends into the hand over ~0.12s
  beginCarry(e, toLocal, toQ) {
    const b = e.body;
    if (e.pinned) e.unpin();
    e._mass = b.mass || e._mass || 1;
    e._angD = b.angularDamping;
    b.type = CANNON.Body.KINEMATIC; b.mass = 0; b.updateMassProperties();
    b.collisionFilterGroup = G.HELD; b.collisionFilterMask = 0;
    b.allowSleep = false; b.wakeUp();
    const q = this.quat.clone(), qi = q.clone().invert();
    const from = new THREE.Vector3(b.position.x, b.position.y, b.position.z).sub(this.pos).applyQuaternion(qi);
    const fromQ = qi.clone().multiply(new THREE.Quaternion(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w));
    this.carry = { from, to: toLocal, fromQ, toQ: toQ || fromQ.clone(), t: 0 };
  }

  attachTool(e) {
    this.held = e; this.holdKind = 'tool'; e.held = true;
    this.beginCarry(e, GRIP_OFF.clone().multiplyScalar(this.scaleMul), GRIP_Q.clone());
    e.onGrab && e.onGrab();
    Audio.play('tap', { x: this.pos.x, pitch: 1.3 });
    bus.emit('grab', e);
  }

  attachFree(e, silent = false) {
    if (this.held && this.held !== e && this.held.kind !== 'anchor') this.release();
    const b = e.body;
    if (b.type === CANNON.Body.STATIC && !e.pinned) return;
    this.held = e; this.holdKind = 'free'; e.held = true;
    const r = e.radius || 0.4;
    const to = PALM_PT.clone().multiplyScalar(this.scaleMul).add(new THREE.Vector3(0, -r * 0.75, 0));
    this.beginCarry(e, to, null);
    e.onGrab && e.onGrab();
    if (!silent) Audio.play(e.kind === 'organ' || e.kind === 'parasite' ? 'squish' : 'tap', { x: this.pos.x, vol: 0.6 });
    bus.emit('grab', e);
  }

  release(slipped = false) {
    const e = this.held;
    this.anchor = null;
    this.carry = null;
    if (e && e.kind !== 'anchor' && e.body) {
      const b = e.body;
      if (b.type === CANNON.Body.KINEMATIC) {
        b.type = CANNON.Body.DYNAMIC; b.mass = e._mass || 1; b.updateMassProperties();
        b.collisionFilterGroup = G.DYN; b.collisionFilterMask = MASK.DYN;
        b.allowSleep = true;
        if (e._angD !== undefined) b.angularDamping = e._angD;
        // inherit the hand's motion so flicks throw (gently capped)
        const v = this.vel.clone(); const sp = v.length(); if (sp > 26) v.multiplyScalar(26 / sp);
        b.velocity.set(v.x, v.y * 0.9, v.z);
        b.angularVelocity.set(rand(-1, 1), rand(-1, 1), rand(-1, 1));
        b.wakeUp();
        if (Input.touchMode && this.level.touchAssist && !slipped) this.dropAssist(e);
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
  // phones: let go near the bin (or flick toward it) and it lands inside; a new organ let go
  // near its empty spot drops right into it
  dropAssist(e) {
    const b = e.body, p = e.worldPos(), L = this.level;
    const g = this.ph.world.gravity.y || -38;
    const lob = (tx, ty, tz, T) => b.velocity.set((tx - p.x) / T, (ty - p.y - 0.5 * g * T * T) / T, (tz - p.z) / T);
    if (e.kind === 'organ' && e.cond === 'new') {
      const P = L.patient; if (!P) return;
      let best = null;
      for (const s of Object.values(P.slots)) {
        if (!s.empty || s.type !== e.type) continue;
        const d = Math.hypot(s.pos.x - p.x, s.pos.z - p.z);
        if (d < 3.0 && (!best || d < best.d)) best = { s, d };
      }
      if (best) lob(best.s.pos.x, best.s.pos.y + 0.6, best.s.pos.z, 0.42);
      return;
    }
    if (e.kind === 'tool') {
      // a tool let go over the patient goes back to its place on the tray instead of falling inside
      const overBody = (Math.abs(p.x) < 3.5 && Math.abs(p.z) < 2.7) || (Math.abs(p.x + 4.9) < 2.0 && Math.abs(p.z) < 2.0);
      if (overBody && e.home) { b.velocity.set(0, 3, 0); L.respawnHome(e); }
      return;
    }
    const vh = Math.hypot(b.velocity.x, b.velocity.z);
    let best = null;
    for (const B of L.layout.bins) {
      const dx = B.x - p.x, dz = B.z - p.z, dist = Math.hypot(dx, dz);
      // a deliberate flick straight at a nearby bin also counts (not just any fast release)
      const toward = e.cond !== 'ok' && vh > 9 && (b.velocity.x * dx + b.velocity.z * dz) / (vh * Math.max(0.01, dist)) > 0.92;
      if ((dist < 3.8 || (toward && dist < 9)) && (!best || dist < best.dist)) best = { B, dist };
    }
    if (best) lob(best.B.x, best.B.rim + 0.25, best.B.z, clamp(best.dist / 13, 0.32, 0.9));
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
