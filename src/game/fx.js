import * as THREE from 'three';
import { toon, basic, texFromCanvas, splatTexture, particleAtlas } from '../gfx/materials.js';
import { rand, clamp, choice, noise1, damp } from '../core/util.js';
import { Audio } from '../core/audio.js';

const BLOOD_STYLES = {
  red: null,
  ketchup: 0xff3b2f,
  slime: 0x7ee04a,
  confetti: 'confetti',
};
const CONFETTI = [0xff5d5d, 0xffcc4d, 0x5fe0b7, 0x7ab8ff, 0xff8fc8, 0xb28bff];

export class FX {
  constructor(scene, level) {
    this.scene = scene; this.level = level;
    this.bloodStyle = 'red';
    // ---- droplets (instanced) ----
    this.maxDrops = 700;
    const dg = new THREE.IcosahedronGeometry(0.07, 0);
    this.dropMat = toon(0xffffff, { spec: 0.8, rim: 0.2 });
    this.drops = new THREE.InstancedMesh(dg, this.dropMat, this.maxDrops);
    this.drops.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.drops.count = 0; this.drops.frustumCulled = false; this.drops.castShadow = false;
    this.dropColors = new THREE.InstancedBufferAttribute(new Float32Array(this.maxDrops * 3), 3);
    this.drops.instanceColor = this.dropColors;
    scene.add(this.drops);
    this.dropData = [];
    // ---- decals ----
    this.maxDecals = 260;
    const tex = texFromCanvas(splatTexture(128));
    this.decalMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, toneMapped: false });
    const pg = new THREE.PlaneGeometry(1, 1); pg.rotateX(-Math.PI / 2);
    this.decals = new THREE.InstancedMesh(pg, this.decalMat, this.maxDecals);
    this.decals.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.maxDecals * 3), 3);
    this.decals.count = 0; this.decals.frustumCulled = false; this.decals.renderOrder = 2;
    scene.add(this.decals);
    this.decalI = 0; this.decalCount = 0;
    // ---- sprites (Points w/ atlas) ----
    this.maxSprites = 500;
    const sg = new THREE.BufferGeometry();
    this.sPos = new Float32Array(this.maxSprites * 3); this.sCol = new Float32Array(this.maxSprites * 4); this.sSize = new Float32Array(this.maxSprites); this.sIdx = new Float32Array(this.maxSprites); this.sRot = new Float32Array(this.maxSprites);
    sg.setAttribute('position', new THREE.BufferAttribute(this.sPos, 3));
    sg.setAttribute('color', new THREE.BufferAttribute(this.sCol, 4));
    sg.setAttribute('size', new THREE.BufferAttribute(this.sSize, 1));
    sg.setAttribute('idx', new THREE.BufferAttribute(this.sIdx, 1));
    sg.setAttribute('rot', new THREE.BufferAttribute(this.sRot, 1));
    this.atlas = texFromCanvas(particleAtlas());
    this.spriteMat = new THREE.ShaderMaterial({
      uniforms: { atlas: { value: this.atlas }, scale: { value: 600 } },
      vertexShader: `attribute vec4 color; attribute float size; attribute float idx; attribute float rot; varying vec4 vC; varying float vI; varying float vR; uniform float scale;
        void main(){ vC = color; vI = idx; vR = rot; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D atlas; varying vec4 vC; varying float vI; varying float vR;
        void main(){ vec2 p = gl_PointCoord - 0.5; float c = cos(vR), s = sin(vR); p = vec2(c*p.x - s*p.y, s*p.x + c*p.y) + 0.5; if (p.x<0.0||p.y<0.0||p.x>1.0||p.y>1.0) discard;
          vec2 cell = vec2(mod(vI, 4.0), floor(vI / 4.0)); vec2 uv = vec2((cell.x + p.x) / 4.0, 1.0 - (cell.y + p.y) / 4.0);
          vec4 t = texture2D(atlas, uv); float a = t.a * vC.a; if (a < 0.02) discard; gl_FragColor = vec4(vC.rgb * t.rgb, a); }`,
      transparent: true, depthWrite: false,
    });
    this.sprites = new THREE.Points(sg, this.spriteMat);
    this.sprites.frustumCulled = false; this.sprites.renderOrder = 5;
    scene.add(this.sprites);
    this.spriteData = [];
    // ---- laser beam ----
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1, 6, 1, true), basic(0xff3df2, { transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.beam.visible = false; this.beam.renderOrder = 6; scene.add(this.beam);
    this.tmpM = new THREE.Matrix4(); this.tmpQ = new THREE.Quaternion(); this.tmpS = new THREE.Vector3(); this.tmpP = new THREE.Vector3();
  }

  bloodColor(base) {
    const st = BLOOD_STYLES[this.bloodStyle];
    if (st === 'confetti') return new THREE.Color(choice(CONFETTI));
    if (st && this.level.patient && this.level.patient.kind === 'human') return new THREE.Color(st);
    return new THREE.Color(base);
  }

  // ------------- droplets -------------
  drop(pos, vel, color, size = 1) {
    if (this.dropData.length >= this.maxDrops) this.dropData.shift();
    const c = this.bloodColor(color);
    this.dropData.push({ p: pos.clone(), v: vel.clone(), c, s: size * rand(0.7, 1.3), life: 3 });
  }
  // No blood in this game: hits and snaps are a cartoon "poof" (white stars + a ring)
  spurt(pos, color, n = 14, power = 1) {
    const k = Math.max(2, Math.min(10, Math.round(n / 3)));
    this.ring(pos.clone().add(new THREE.Vector3(0, 0.1, 0)), 0xffffff, 0.5 + Math.min(1, n / 25) * 0.5);
    for (let i = 0; i < k; i++) this.sprite(pos.clone().add(new THREE.Vector3(rand(-0.2, 0.2), 0.1, rand(-0.2, 0.2))), { idx: 2, color: 0xffffff, v: new THREE.Vector3(rand(-2, 2) * power, rand(2, 4.5) * power, rand(-2, 2) * power), g: 9, size: rand(0.2, 0.36), life: rand(0.35, 0.6), spin: rand(-6, 6), drag: 1.2 });
  }
  // an open wound / leak: a pulsing warning ring so you can find it (no drips)
  drip(pos, color, rate) {
    this.sprite(pos.clone().add(new THREE.Vector3(0, 0.08, 0)), { idx: 7, color: 0xffc23d, size: 0.15, grow: 1.6, life: 0.55, alpha: 0.95, rot: 0 });
  }
  splatAt(x, y, z, color, size = 1) {
    return; // no splat decals
    const i = this.decalI % this.maxDecals; this.decalI++;
    this.decalCount = Math.min(this.maxDecals, this.decalCount + 1);
    const s = size * rand(0.35, 0.8);
    this.tmpQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand(0, 6.28));
    this.tmpM.compose(this.tmpP.set(x, y + 0.012 + (i % 7) * 0.0015, z), this.tmpQ, this.tmpS.set(s, 1, s));
    this.decals.setMatrixAt(i, this.tmpM);
    const c = color.clone().multiplyScalar(0.8);
    this.decals.instanceColor.setXYZ(i, c.r, c.g, c.b);
    this.decals.count = this.decalCount;
    this.decals.instanceMatrix.needsUpdate = true; this.decals.instanceColor.needsUpdate = true;
  }
  clearDecals() { this.decalI = 0; this.decalCount = 0; this.decals.count = 0; this.dropData.length = 0; this.spriteData.length = 0; }

  // ------------- sprites -------------
  sprite(pos, o = {}) {
    if (this.spriteData.length >= this.maxSprites) this.spriteData.shift();
    this.spriteData.push({
      p: pos.clone(), v: o.v ? o.v.clone() : new THREE.Vector3(), g: o.g ?? 0, idx: o.idx ?? 0,
      c: new THREE.Color(o.color ?? 0xffffff), a: o.alpha ?? 1, size: o.size ?? 0.5, grow: o.grow ?? 0, life: o.life ?? 1, max: o.life ?? 1,
      rot: o.rot ?? rand(0, 6.28), spin: o.spin ?? 0, drag: o.drag ?? 0.5,
    });
  }
  zzz(pos) { this.sprite(pos, { idx: 5, color: 0xf6efe1, v: new THREE.Vector3(0.3, 0.9, 0), size: 0.35, grow: 0.25, life: 2.2, rot: 0, spin: 0.2, drag: 0 }); }
  sparkle(pos, n = 10, color = 0xfff1a0) {
    for (let i = 0; i < n; i++) this.sprite(pos.clone().add(new THREE.Vector3(rand(-0.6, 0.6), rand(-0.2, 0.6), rand(-0.6, 0.6))), { idx: 2, color, v: new THREE.Vector3(rand(-1, 1), rand(1, 3), rand(-1, 1)), size: rand(0.25, 0.5), life: rand(0.6, 1.2), spin: rand(-4, 4), g: -2 });
  }
  hearts(pos, n = 6) { for (let i = 0; i < n; i++) this.sprite(pos.clone().add(new THREE.Vector3(rand(-0.5, 0.5), 0, rand(-0.5, 0.5))), { idx: 4, color: 0xff6b8b, v: new THREE.Vector3(rand(-0.4, 0.4), rand(1.5, 2.5), rand(-0.4, 0.4)), size: rand(0.3, 0.5), life: 1.4, rot: 0, drag: 1 }); }
  smoke(pos, n = 4, color = 0x6a6470) { for (let i = 0; i < n; i++) this.sprite(pos.clone().add(new THREE.Vector3(rand(-0.3, 0.3), 0, rand(-0.3, 0.3))), { idx: 9, color, alpha: 0.7, v: new THREE.Vector3(rand(-0.3, 0.3), rand(0.6, 1.4), rand(-0.3, 0.3)), size: rand(0.6, 1.0), grow: 1.2, life: rand(1.2, 2), spin: rand(-1, 1), drag: 0.8 }); }
  sparks(pos, n = 10) { for (let i = 0; i < n; i++) this.sprite(pos.clone(), { idx: 3, color: choice([0xffe14d, 0xfff6d8, 0x5fe0ff]), v: new THREE.Vector3(rand(-5, 5), rand(2, 7), rand(-5, 5)), g: 18, size: rand(0.15, 0.3), life: rand(0.25, 0.6), drag: 0.2 }); }
  bits(pos, color, n = 8) { for (let i = 0; i < n; i++) this.sprite(pos.clone(), { idx: 8, color, v: new THREE.Vector3(rand(-3, 3), rand(3, 6), rand(-3, 3)), g: 20, size: rand(0.12, 0.22), life: rand(0.5, 0.9), spin: rand(-10, 10), drag: 0.1 }); }
  ring(pos, color = 0xffffff, size = 1) { this.sprite(pos.clone(), { idx: 7, color, size: size * 0.3, grow: size * 5, life: 0.4, alpha: 0.9, rot: 0 }); }
  bolt(pos, n = 5) { for (let i = 0; i < n; i++) this.sprite(pos.clone().add(new THREE.Vector3(rand(-1, 1), rand(0, 0.8), rand(-1, 1))), { idx: 10, color: 0x9ff6ff, size: rand(0.4, 0.8), life: 0.25, rot: rand(-0.5, 0.5) }); }
  confetti(pos, n = 40) { for (let i = 0; i < n; i++) this.sprite(pos.clone(), { idx: 8, color: choice(CONFETTI), v: new THREE.Vector3(rand(-5, 5), rand(5, 11), rand(-5, 5)), g: 12, size: rand(0.15, 0.3), life: rand(1.5, 2.5), spin: rand(-10, 10), drag: 0.6 }); }
  notes(pos) { this.sprite(pos.clone(), { idx: 11, color: choice(CONFETTI), v: new THREE.Vector3(rand(-0.5, 0.5), 1.5, 0), size: 0.4, life: 1.2, rot: 0, drag: 0.5 }); }

  showBeam(a, b) {
    const d = new THREE.Vector3().subVectors(b, a); const len = d.length();
    this.beam.visible = true;
    this.beam.position.copy(a).addScaledVector(d, 0.5);
    this.beam.scale.set(1 + Math.random() * 0.5, len, 1 + Math.random() * 0.5);
    this.beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  }
  hideBeam() { this.beam.visible = false; }

  update(dt) {
    const P = this.level.patient;
    const m = this.tmpM;
    // droplets
    let n = 0;
    for (let i = this.dropData.length - 1; i >= 0; i--) {
      const d = this.dropData[i];
      d.v.y -= 24 * dt;
      d.p.addScaledVector(d.v, dt);
      d.life -= dt;
      let ground = this.groundY(d.p.x, d.p.z);
      if (d.p.y <= ground || d.life <= 0) {
        if (d.life > 0) {
          this.splatAt(d.p.x, ground, d.p.z, d.c, d.s);
          if (Math.random() < 0.08) Audio.play('splat', { x: d.p.x, vol: 0.3, throttle: 0.05 });
        }
        this.dropData.splice(i, 1);
        continue;
      }
    }
    for (const d of this.dropData) {
      if (n >= this.maxDrops) break;
      const sp = d.v.length();
      this.tmpQ.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.v.clone().normalize());
      m.compose(d.p, this.tmpQ, this.tmpS.set(d.s, d.s * (1 + Math.min(2, sp * 0.15)), d.s));
      this.drops.setMatrixAt(n, m);
      this.dropColors.setXYZ(n, d.c.r, d.c.g, d.c.b);
      n++;
    }
    this.drops.count = n;
    this.drops.instanceMatrix.needsUpdate = true; this.dropColors.needsUpdate = true;
    // sprites
    let k = 0;
    for (let i = this.spriteData.length - 1; i >= 0; i--) {
      const s = this.spriteData[i];
      s.life -= dt;
      if (s.life <= 0) { this.spriteData.splice(i, 1); continue; }
      s.v.y -= s.g * dt;
      s.v.multiplyScalar(Math.max(0, 1 - s.drag * dt));
      s.p.addScaledVector(s.v, dt);
      s.rot += s.spin * dt;
      s.size += s.grow * dt;
    }
    for (const s of this.spriteData) {
      if (k >= this.maxSprites) break;
      this.sPos[k * 3] = s.p.x; this.sPos[k * 3 + 1] = s.p.y; this.sPos[k * 3 + 2] = s.p.z;
      const f = Math.min(1, s.life / Math.min(0.35, s.max));
      this.sCol[k * 4] = s.c.r; this.sCol[k * 4 + 1] = s.c.g; this.sCol[k * 4 + 2] = s.c.b; this.sCol[k * 4 + 3] = s.a * f;
      this.sSize[k] = s.size; this.sIdx[k] = s.idx; this.sRot[k] = s.rot;
      k++;
    }
    const g = this.sprites.geometry;
    g.setDrawRange(0, k);
    for (const a of ['position', 'color', 'size', 'idx', 'rot']) g.attributes[a].needsUpdate = true;
    void P;
  }
  groundY(x, z) {
    const P = this.level.patient;
    if (P) { const y = P.surfaceY(x, z); if (y !== null) return y; }
    const T = this.level.layout;
    if (x > T.table.x0 && x < T.table.x1 && z > T.table.z0 && z < T.table.z1) return 0.01;
    if (x > T.tray.x0 && x < T.tray.x1 && z > T.tray.z0 && z < T.tray.z1) return T.tray.top + 0.02;
    return T.floorY + 0.01;
  }
  setScale(h) { this.spriteMat.uniforms.scale.value = h * 0.9; }
}

// ---------------- camera rig ----------------
export class CameraRig {
  constructor(camera) {
    this.cam = camera;
    this.basePos = new THREE.Vector3(0, 13, 10.5);
    this.baseLook = new THREE.Vector3(0, 0.4, 0.4);
    this.pos = this.basePos.clone(); this.look = this.baseLook.clone();
    this.trauma = 0;
    this.follow = new THREE.Vector3();
    this.followAmt = 0.12;
    this.zoom = 0; this.zoomTarget = 0;
    this.t = 0;
    this.orbit = false;
    this.shakeOn = true;
  }
  setPreset(p, instant = false) {
    this.basePos.copy(p.pos); this.baseLook.copy(p.look);
    if (instant) { this.pos.copy(p.pos); this.look.copy(p.look); }
  }
  shake(v) { if (this.shakeOn) this.trauma = Math.min(1, this.trauma + v); }
  // Frame a world box on any screen shape: camera looks along -dir and sits just far enough
  // back that every corner lands inside the NDC margins (keeps clear of HUD strips).
  fit(box, dir, aspect, fov, m) {
    const c = this._fitCam || (this._fitCam = new THREE.PerspectiveCamera());
    c.fov = fov; c.aspect = aspect; c.near = 0.3; c.far = 300; c.updateProjectionMatrix();
    const corners = [];
    for (const x of [box.x0, box.x1]) for (const y of [box.y0, box.y1]) for (const z of [box.z0, box.z1]) corners.push(new THREE.Vector3(x, y, z));
    const v = new THREE.Vector3();
    let look = new THREE.Vector3((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, (box.z0 + box.z1) / 2);
    const place = (d) => { c.position.copy(look).addScaledVector(dir, d); c.lookAt(look); c.updateMatrixWorld(); };
    const range = () => { let x0 = 9, x1 = -9, y0 = 9, y1 = -9, behind = false; for (const p of corners) { v.copy(p).project(c); if (v.z >= 1) behind = true; x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); } return { x0, x1, y0, y1, behind }; };
    const fits = (d) => { place(d); const r = range(); return !r.behind && r.x0 >= -m.x && r.x1 <= m.x && r.y0 >= m.bottom && r.y1 <= m.top; };
    const search = () => { let lo = 3, hi = 120; for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; } return hi; };
    let d = search();
    // centre the box in the usable band (between the HUD margins), then tighten again
    for (let k = 0; k < 2; k++) {
      place(d);
      const r = range();
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(c.quaternion), right = new THREE.Vector3(1, 0, 0).applyQuaternion(c.quaternion);
      const span = d * Math.tan((fov * Math.PI) / 360);
      const dy = (m.top + m.bottom) / 2 - (r.y0 + r.y1) / 2, dx = -(r.x0 + r.x1) / 2;
      look = look.clone().addScaledVector(up, -dy * span).addScaledVector(right, -dx * span * aspect);
      d = search();
    }
    return { pos: look.clone().addScaledVector(dir, d), look };
  }
  update(dt, focus) {
    this.t += dt;
    this.zoom = damp(this.zoom, this.zoomTarget, 5, dt);
    let tp = this.basePos.clone(), tl = this.baseLook.clone();
    if (this.orbit) {
      const a = Math.sin(this.t * 0.12) * 0.5;
      const r = 15;
      tp = new THREE.Vector3(Math.sin(a) * r * 0.6, 10.5 + Math.sin(this.t * 0.2) * 0.6, Math.cos(a) * r * 0.75);
      tl = new THREE.Vector3(Math.sin(a) * -2, 1.2, 0);
    }
    if (this.zoom > 0.001) tp.lerp(tl, this.zoom * 0.32);
    void focus;
    this.pos.x = damp(this.pos.x, tp.x, 4, dt); this.pos.y = damp(this.pos.y, tp.y, 4, dt); this.pos.z = damp(this.pos.z, tp.z, 4, dt);
    this.look.x = damp(this.look.x, tl.x, 5, dt); this.look.y = damp(this.look.y, tl.y, 5, dt); this.look.z = damp(this.look.z, tl.z, 5, dt);
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    const s = this.trauma * this.trauma;
    const sx = noise1(this.t * 23) * s * 0.6, sy = noise1(this.t * 23 + 50) * s * 0.6, sz = noise1(this.t * 23 + 99) * s * 0.4;
    this.cam.position.set(this.pos.x + sx, this.pos.y + sy, this.pos.z + sz);
    this.cam.lookAt(this.look.x + sx * 0.5, this.look.y + sy * 0.5, this.look.z);
    this.cam.rotateZ(noise1(this.t * 17 + 7) * s * 0.03);
  }
}
