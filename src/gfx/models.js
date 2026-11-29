// Procedural low-poly models. Units: 1 = 10 cm.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toon, basic, canvas, texFromCanvas, noiseTexture, brushedTexture } from './materials.js';
import { noise1 } from '../core/util.js';

export function mesh(geo, mat, { cast = true, receive = true } = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast; m.receiveShadow = receive;
  return m;
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// deformable smooth blob with vertex-colour mottling
export function blob(fn, { seg = 28, color = 0xffffff, mottle = 0.12, seed = Math.random() * 100, spots = 0 } = {}) {
  let g = new THREE.SphereGeometry(1, seg, Math.round(seg * 0.7));
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g = mergeVertices(g);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  const colors = new Float32Array(p.count * 3);
  const base = new THREE.Color(color);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const r = fn(v.clone());
    p.setXYZ(i, r.x, r.y, r.z);
    const n = noise1(v.x * 5 + seed) * 0.5 + noise1(v.y * 7 + seed * 2) * 0.3 + noise1(v.z * 6 + seed * 3) * 0.2;
    let k = 1 + n * mottle;
    let cr = base.r, cg = base.g, cb = base.b;
    if (spots) {
      const sp = noise1(v.x * 9 + seed * 5) + noise1(v.y * 11 - seed) + noise1(v.z * 10 + seed * 3);
      if (sp > 0.9) { const t = Math.min(1, (sp - 0.9) * 1.4) * spots; cr = cr * (1 - t) + 0.16 * t; cg = cg * (1 - t) + 0.14 * t; cb = cb * (1 - t) + 0.08 * t; }
    }
    colors[i * 3] = cr * k; colors[i * 3 + 1] = cg * k; colors[i * 3 + 2] = cb * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}
export function vmat(opts = {}) { const m = toon(0xffffff, { rough: 0.42, wet: true, rim: 0.4, ...opts }); m.vertexColors = true; return m; }

// ---------------- Cartoon organ faces ----------------
const faceInk = basic(0x1d1424);
const faceWhite = basic(0xffffff);
const blushMat = basic(0xff7a8a, { transparent: true, opacity: 0.7 });
export function makeFace(mood = 'sick', scale = 1) {
  const g = new THREE.Group();
  g.userData.mood = mood;
  const eyeGeo = new THREE.SphereGeometry(0.06, 10, 8);
  const lineGeo = new THREE.CapsuleGeometry(0.022, 0.09, 3, 6);
  const parts = [];
  for (const sx of [-1, 1]) {
    if (mood === 'sick') {
      for (const r of [0.78, -0.78]) { const l = new THREE.Mesh(lineGeo, faceInk); l.rotation.z = r; l.rotation.x = Math.PI / 2; l.position.set(sx * 0.13, 0, 0); parts.push(l); }
    } else if (mood === 'happy') {
      const a = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.02, 5, 10, Math.PI), faceInk); a.position.set(sx * 0.13, 0, 0); a.rotation.x = -Math.PI / 2; parts.push(a);
      const b = new THREE.Mesh(new THREE.CircleGeometry(0.05, 10), blushMat); b.position.set(sx * 0.2, -0.01, 0.09); b.rotation.x = -Math.PI / 2; parts.push(b);
    } else {
      const e = new THREE.Mesh(eyeGeo, faceInk); e.scale.set(1, 0.5, 1.3); e.position.set(sx * 0.12, 0, 0); parts.push(e);
      const h = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 5), faceWhite); h.position.set(sx * 0.12 + 0.015, 0.03, -0.03); parts.push(h);
    }
  }
  // mouth
  if (mood === 'sick') {
    const pts = []; for (let i = 0; i <= 8; i++) pts.push(V(-0.1 + i * 0.025, 0, 0.12 + Math.sin(i * 1.6) * 0.018));
    const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, 0.016, 4), faceInk); parts.push(m);
    const tongue = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), basic(0xff8fa3)); tongue.position.set(0.05, -0.01, 0.15); tongue.scale.set(1, 0.4, 1.3); parts.push(tongue);
  } else if (mood === 'happy') {
    const m = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.018, 5, 12, Math.PI), faceInk); m.position.set(0, 0, 0.09); m.rotation.x = -Math.PI / 2; m.rotation.z = Math.PI; parts.push(m);
  } else {
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.06, 3, 6), faceInk); m.rotation.z = Math.PI / 2; m.rotation.x = Math.PI / 2; m.position.set(0, 0, 0.12); parts.push(m);
  }
  for (const p of parts) { p.castShadow = false; g.add(p); }
  g.scale.setScalar(scale);
  return g;
}

// ---------------- Organs ----------------
export const ORGAN_STYLE = {
  heart: { color: 0xe0485f, old: 0x8f6f73, size: 0.62 },
  lung: { color: 0xf08aa0, old: 0x5d5560, size: 0.7 },
  kidney: { color: 0xb84a4f, old: 0x8a7a55, size: 0.45 },
  liver: { color: 0x9c3b3f, old: 0x8c8a4a, size: 0.8 },
  stomach: { color: 0xf0a08c, old: 0xa09372, size: 0.6 },
  brain: { color: 0xf3a6b5, old: 0x9a8a96, size: 0.8 },
  eye: { color: 0xffffff, old: 0xf1e6c8, size: 0.28 },
  core: { color: 0x5fe0ff, old: 0x7a5b2f, size: 0.5 },
  gear: { color: 0xffcc4d, old: 0x6a5a48, size: 0.5 },
  aheart: { color: 0xa05fff, old: 0x4f6b3f, size: 0.62 },
};

const tubeAlong = (pts, r, mat) => mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, r, 8), mat);
export function organMesh(type, cond = 'new') {
  const st = ORGAN_STYLE[type];
  const col = cond === 'old' ? st.old : st.color;
  const SP = cond === 'old' ? 0.85 : 0;
  const artery = toon(cond === 'old' ? 0x7d4a52 : 0xc8324a, { rough: 0.35, wet: true });
  const vein = toon(cond === 'old' ? 0x4f5570 : 0x4a62b8, { rough: 0.35, wet: true });
  const fatM = toon(0xf0cf73, { rough: 0.45, wet: true });
  const g = new THREE.Group();
  let body;
  let faceAt = V(0, 0.5, 0.25), faceScale = 1;
  if (type === 'heart' || type === 'aheart') {
    const lobes = type === 'aheart' ? 3 : 2;
    const geo = blob((v) => {
      let r = 1;
      for (let i = 0; i < lobes; i++) {
        const a = (i / lobes) * Math.PI * 2 + 0.6;
        const c = V(Math.cos(a) * 0.45, 0.55, Math.sin(a) * 0.3);
        r += 0.32 * Math.exp(-v.distanceToSquared(c) * 4);
      }
      if (v.y < 0) { const k = 1 + v.y * 0.45; v.x *= k; v.z *= k; }
      v.multiplyScalar(r);
      return v.multiply(V(0.62, 0.62, 0.52));
    }, { color: col, mottle: 0.18, spots: SP });
    body = mesh(geo, vmat());
    // aortic arch, pulmonary trunk, vena cava, coronary arteries and epicardial fat
    g.add(tubeAlong([V(0.08, 0.35, 0.05), V(0.12, 0.72, 0.02), V(-0.05, 0.92, -0.05), V(-0.3, 0.82, -0.1), V(-0.38, 0.6, -0.12)], 0.12, artery));
    g.add(tubeAlong([V(-0.12, 0.38, 0.18), V(-0.18, 0.66, 0.24), V(-0.36, 0.74, 0.2)], 0.1, vein));
    g.add(tubeAlong([V(0.3, 0.3, -0.1), V(0.42, 0.62, -0.18), V(0.4, 0.82, -0.2)], 0.09, vein));
    const coronary = toon(cond === 'old' ? 0x5a3a40 : 0xa8203a, { rough: 0.3, wet: true });
    for (const [a, b2] of [[0.2, 1], [-0.5, -1], [1.4, 1]]) {
      const pts = []; for (let i = 0; i <= 8; i++) { const t = i / 8; const ang = a + t * 0.5 * b2; const yy = 0.35 - t * 0.85; const rr = 0.56 * (yy < 0 ? 1 + yy * 0.42 : 1) + 0.025; pts.push(V(Math.cos(ang) * rr * 1.0, yy * 0.62 / 0.62, Math.sin(ang) * rr * 0.86)); }
      g.add(tubeAlong(pts, 0.028, coronary));
    }
    for (let i = 0; i < 4; i++) { const f = mesh(new THREE.SphereGeometry(0.09 + Math.random() * 0.05, 8, 6), fatM, { cast: false }); const a = Math.random() * 6.28; f.position.set(Math.cos(a) * 0.42, 0.32 + Math.random() * 0.1, Math.sin(a) * 0.34); f.scale.set(1.4, 0.6, 1); g.add(f); }
    faceAt = V(0, 0.15, 0.48); faceScale = 1.2;
  } else if (type === 'lung') {
    const geo = blob((v) => {
      v.multiply(V(0.55, 1.0, 0.45));
      if (v.x < -0.2) v.x = -0.2 + (v.x + 0.2) * 0.4;
      v.y += Math.sin(v.x * 4) * 0.05;
      return v;
    }, { color: col, mottle: 0.25, spots: SP });
    body = mesh(geo, vmat({ spec: 0.3 }));
    faceAt = V(0.05, 0.1, 0.42);
  } else if (type === 'kidney') {
    const geo = blob((v) => {
      v.multiply(V(0.32, 0.48, 0.26));
      if (v.x < 0) v.x *= 1 - 0.55 * Math.exp(-v.y * v.y * 30);
      return v;
    }, { color: col, mottle: 0.15, spots: SP });
    body = mesh(geo, vmat());
    faceAt = V(0.05, 0.05, 0.25); faceScale = 0.75;
  } else if (type === 'liver') {
    const geo = blob((v) => {
      v.multiply(V(0.95, 0.42, 0.6));
      v.y *= 1 - (v.x + 1) * 0.18;
      return v;
    }, { color: col, mottle: 0.15, spots: SP });
    body = mesh(geo, vmat());
    faceAt = V(-0.2, 0.25, 0.48); faceScale = 1.1;
  } else if (type === 'stomach') {
    const geo = blob((v) => {
      v.multiply(V(0.62, 0.45, 0.45));
      v.x += Math.max(0, -v.y) * 0.25;
      return v;
    }, { color: col, mottle: 0.12, spots: SP });
    body = mesh(geo, vmat());
    faceAt = V(0.05, 0.25, 0.4);
  } else if (type === 'brain') {
    const seed = Math.random() * 10;
    const geo = blob((v) => {
      const groove = 1 - 0.12 * Math.exp(-v.x * v.x * 60) * (v.y > -0.2 ? 1 : 0);
      const gyri = 1 + 0.06 * Math.sin(v.y * 14 + Math.sin(v.z * 9 + seed) * 2) * Math.sin(v.z * 12 + v.x * 6);
      v.multiplyScalar(groove * gyri);
      return v.multiply(V(0.68, 0.55, 0.85));
    }, { color: col, mottle: 0.15, seg: 40, spots: SP * 0.6 });
    body = mesh(geo, vmat({ spec: 0.4 }));
    faceAt = V(0, 0.3, 0.6);
  } else if (type === 'eye') {
    body = mesh(new THREE.SphereGeometry(0.28, 20, 14), toon(col, { spec: 0.9, specPow: 60, rim: 0.2 }));
    const irisDisc = mesh(new THREE.CircleGeometry(0.14, 18), toon(cond === 'old' ? 0x9a9a5a : 0x3aa6c9, { spec: 0.6 })); irisDisc.position.set(0, 0.279, 0); irisDisc.rotation.x = -Math.PI / 2; g.add(irisDisc);
    const pupil = mesh(new THREE.CircleGeometry(0.065, 14), basic(0x111111)); pupil.position.set(0, 0.282, 0); pupil.rotation.x = -Math.PI / 2; g.add(pupil);
    const glint = mesh(new THREE.CircleGeometry(0.025, 8), basic(0xffffff)); glint.position.set(0.04, 0.284, -0.04); glint.rotation.x = -Math.PI / 2; g.add(glint);
    if (cond === 'old') { // bloodshot
      for (let i = 0; i < 5; i++) { const s = mesh(new THREE.CapsuleGeometry(0.008, 0.12, 2, 4), basic(0xd03a4a)); const a = (i / 5) * Math.PI * 2; s.position.set(Math.cos(a) * 0.2, 0.17, Math.sin(a) * 0.2); s.lookAt(0, 0.4, 0); g.add(s); }
    }
    g.add(body);
    g.userData.body = body;
    return g;
  } else if (type === 'core') {
    body = mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.8, 16), toon(0x39424f, { spec: 0.6 }));
    const glow = mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.82, 16), toon(col, { glow: cond === 'old' ? 0.1 : 1.2, emissive: cond === 'old' ? 0x000000 : col, emissiveIntensity: 0.6 }));
    g.add(glow);
    for (const y of [-0.42, 0.42]) { const cap = mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.1, 16), toon(0x8d99a6, { spec: 0.8 })); cap.position.y = y; g.add(cap); }
    g.rotation.z = Math.PI / 2;
    faceAt = null;
  } else if (type === 'gear') {
    const parts = [new THREE.CylinderGeometry(0.38, 0.38, 0.22, 18)];
    for (let i = 0; i < 10; i++) { const b = new THREE.BoxGeometry(0.14, 0.2, 0.16); b.translate(0, 0, 0.44); b.rotateY((i / 10) * Math.PI * 2); parts.push(b); }
    const geo = mergeGeometries(parts.map((p) => p.toNonIndexed()));
    body = mesh(geo, toon(col, { spec: 0.8, specPow: 20 }));
    const hub = mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.26, 10), toon(0x39424f)); g.add(hub);
    faceAt = null;
  }
  g.add(body);
  g.userData.body = body;
  // anatomical extras per organ
  if (type === 'lung') {
    g.add(tubeAlong([V(-0.2, 0.62, 0.0), V(-0.35, 0.85, 0.0), V(-0.4, 1.12, 0.02)], 0.1, toon(0xe9d6c8, { rough: 0.4, wet: true })));
    for (let i = 0; i < 3; i++) g.add(tubeAlong([V(-0.15, 0.2 - i * 0.3, 0.32), V(0.15, 0.25 - i * 0.32, 0.4), V(0.4, 0.15 - i * 0.3, 0.32)], 0.018, toon(cond === 'old' ? 0x2a2428 : 0xc65a74, { rough: 0.5 })));
  } else if (type === 'kidney') {
    g.add(tubeAlong([V(-0.2, -0.05, 0), V(-0.35, -0.3, 0.05), V(-0.3, -0.7, 0.1)], 0.045, toon(0xe8d2b0, { rough: 0.4, wet: true })));
    g.add(tubeAlong([V(-0.2, 0.06, 0.06), V(-0.42, 0.12, 0.08)], 0.05, artery));
    g.add(tubeAlong([V(-0.2, 0.0, -0.06), V(-0.42, 0.02, -0.1)], 0.055, vein));
  } else if (type === 'liver') {
    const gb = mesh(blob((v) => v.multiply(V(0.22, 0.14, 0.14)), { color: cond === 'old' ? 0x4f5a2a : 0x4f9a46, mottle: 0.2 }), vmat()); gb.position.set(0.2, -0.32, 0.25); g.add(gb);
    g.add(tubeAlong([V(-0.7, 0.36, 0.2), V(0.0, 0.42, 0.28), V(0.6, 0.3, 0.2)], 0.02, toon(cond === 'old' ? 0x5a5a3a : 0x7a2a30, { rough: 0.5 })));
  } else if (type === 'stomach') {
    g.add(tubeAlong([V(-0.3, 0.32, 0), V(-0.38, 0.62, 0.02), V(-0.42, 0.95, 0.0)], 0.11, toon(cond === 'old' ? 0x9a8a70 : 0xe9a596, { rough: 0.4, wet: true })));
    g.add(tubeAlong([V(0.45, -0.18, 0.0), V(0.7, -0.28, 0.1), V(0.82, -0.05, 0.2)], 0.1, toon(cond === 'old' ? 0x9a8a70 : 0xe9a596, { rough: 0.4, wet: true })));
    for (let i = 0; i < 4; i++) g.add(tubeAlong([V(-0.35 + i * 0.2, 0.3, 0.38), V(-0.3 + i * 0.2, 0.0, 0.46), V(-0.25 + i * 0.2, -0.3, 0.38)], 0.012, artery));
  } else if (type === 'brain') {
    const cb = mesh(blob((v) => { v.multiplyScalar(1 + 0.05 * Math.sin(v.y * 30)); return v.multiply(V(0.32, 0.22, 0.5)); }, { color: cond === 'old' ? 0x8a7a86 : 0xe9909f, mottle: 0.2, seg: 30 }), vmat()); cb.position.set(-0.55, -0.28, 0); g.add(cb);
    g.add(mesh(new THREE.CylinderGeometry(0.12, 0.09, 0.45, 10), toon(cond === 'old' ? 0x9a8a90 : 0xf0b8c0, { rough: 0.4, wet: true })).translateY(-0.5).translateX(-0.25));
  }
  return g;
}

export function stoneMesh() {
  const geo = new THREE.DodecahedronGeometry(0.16, 0);
  geo.scale(1, 0.8, 1.1);
  return mesh(geo, toon(0xd9c27a, { spec: 0.3 }));
}
export function parasiteMesh() {
  const g = new THREE.Group();
  const body = mesh(blob((v) => v.multiply(V(0.32, 0.18, 0.2)), { color: 0x8fe05a, mottle: 0.3 }), vmat({ spec: 0.8 }));
  g.add(body);
  for (const s of [-1, 1]) {
    const stalk = mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.2, 6), toon(0x6fbf3f)); stalk.position.set(0.22, 0.14, s * 0.06); stalk.rotation.z = -0.5; g.add(stalk);
    const eye = mesh(new THREE.SphereGeometry(0.05, 8, 6), toon(0xffffff)); eye.position.set(0.28, 0.24, s * 0.06); g.add(eye);
    const pu = mesh(new THREE.SphereGeometry(0.025, 6, 5), basic(0x111111)); pu.position.set(0.32, 0.25, s * 0.06); g.add(pu);
  }
  g.userData.body = body;
  return g;
}

// ---------------- Tools (local +Z = tip direction, origin = grip) ----------------
const metal = () => toon(0xdfe6ea, { metal: 1, rough: 0.26, rim: 0.3, map: texFromCanvas(brushedTexture()) });
export function toolMesh(type, colorAccent = 0x2ab7a9) {
  const g = new THREE.Group();
  const accent = toon(colorAccent, { spec: 0.4 });
  const steel = metal();
  const dark = toon(0x2b2f38, { spec: 0.3 });
  const info = { tip: V(0, 0, 1), length: 1 };
  if (type === 'scalpel') {
    const h = mesh(new RoundedBoxGeometry(0.16, 0.1, 1.0, 2, 0.04), accent); h.position.z = 0.15; g.add(h);
    const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(0.0, 0.5); sh.quadraticCurveTo(0.13, 0.22, 0.15, 0.0); sh.lineTo(0, 0);
    const bg = new THREE.ExtrudeGeometry(sh, { depth: 0.025, bevelEnabled: false });
    bg.rotateX(Math.PI / 2); bg.rotateZ(-Math.PI / 2);
    const b = mesh(bg, steel); b.position.set(0.012, 0.03, 0.62); g.add(b);
    const bolster = mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.08, 8), steel); bolster.rotation.x = Math.PI / 2; bolster.position.z = 0.64; g.add(bolster);
    info.tip = V(0, -0.02, 1.12); info.length = 1.12;
  } else if (type === 'suture') {
    // needle holder with a curved needle and a bright thread
    const h = mesh(new RoundedBoxGeometry(0.13, 0.08, 0.85, 2, 0.03), accent); h.position.z = 0.1; g.add(h);
    for (const s of [-1, 1]) { const ring = mesh(new THREE.TorusGeometry(0.09, 0.022, 6, 14), steel); ring.position.set(s * 0.08, 0, -0.42); ring.rotation.y = Math.PI / 2; g.add(ring); }
    const jaw = mesh(new THREE.CylinderGeometry(0.018, 0.04, 0.5, 6), steel); jaw.rotation.x = Math.PI / 2; jaw.position.z = 0.78; g.add(jaw);
    const needle = mesh(new THREE.TorusGeometry(0.14, 0.017, 6, 18, Math.PI * 1.25), steel); needle.position.set(0, -0.07, 1.06); needle.rotation.set(0, Math.PI / 2, 0.3); g.add(needle);
    const thread = mesh(new THREE.TorusGeometry(0.3, 0.014, 4, 24, Math.PI * 1.1), toon(0x9b5cff, { glow: 0.35 })); thread.position.set(0.12, 0.02, 0.8); thread.rotation.set(Math.PI / 2, 0, 0.4); g.add(thread);
    info.tip = V(0, -0.18, 1.14); info.length = 1.14;
  } else if (type === 'saw') {
    const body = mesh(new RoundedBoxGeometry(0.3, 0.36, 0.9, 2, 0.08), toon(0xff6b4a, { spec: 0.4 })); body.position.z = 0.15; g.add(body);
    const grip = mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.5, 10), dark); grip.rotation.x = Math.PI / 2; grip.position.set(0, 0, -0.45); g.add(grip);
    const blade = mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.03, 24), steel); blade.rotation.z = Math.PI / 2; blade.position.set(0.18, 0, 0.75); g.add(blade);
    for (let i = 0; i < 18; i++) { const t = mesh(new THREE.BoxGeometry(0.03, 0.07, 0.07), steel); const a = (i / 18) * Math.PI * 2; t.position.set(0, Math.cos(a) * 0.44, Math.sin(a) * 0.44); t.rotation.x = -a; blade.add(t); t.rotation.set(a, 0, 0); t.position.set(0, Math.sin(a) * 0.0, 0); }
    const guard = mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.08, 20, 1, false, 0, Math.PI), toon(0xffcc4d)); guard.rotation.z = Math.PI / 2; guard.position.set(0.24, 0, 0.75); guard.rotation.set(0, 0, Math.PI / 2); g.add(guard);
    info.spinner = blade; info.tip = V(0.18, -0.38, 0.85); info.length = 1.2;
  } else if (type === 'hammer') {
    const h = mesh(new THREE.CylinderGeometry(0.07, 0.08, 1.4, 10), toon(0xb07a4a, { spec: 0.2 })); h.rotation.x = Math.PI / 2; h.position.z = 0.35; g.add(h);
    const grip = mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.45, 10), toon(0x2b2f38)); grip.rotation.x = Math.PI / 2; grip.position.z = -0.15; g.add(grip);
    const head = mesh(new RoundedBoxGeometry(0.62, 0.26, 0.26, 2, 0.05), toon(0x9aa7b0, { spec: 0.9, specPow: 20 })); head.position.z = 1.08; g.add(head);
    const face = mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 12), toon(0xc9d3d6, { spec: 1 })); face.rotation.z = Math.PI / 2; face.position.set(0.33, 0, 1.08); g.add(face);
    info.tip = V(0, 0, 1.08); info.length = 1.2;
  } else if (type === 'drill') {
    const body = mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.8, 14), toon(0xffcc4d, { spec: 0.5 })); body.rotation.x = Math.PI / 2; body.position.z = 0.1; g.add(body);
    const handle = mesh(new RoundedBoxGeometry(0.18, 0.55, 0.22, 2, 0.06), dark); handle.position.set(0, 0.3, -0.1); handle.rotation.x = 0.3; g.add(handle);
    const chuck = mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.2, 10), steel); chuck.rotation.x = Math.PI / 2; chuck.position.z = 0.6; g.add(chuck);
    const bit = new THREE.Group(); bit.position.z = 0.7; g.add(bit);
    const bm = mesh(new THREE.CylinderGeometry(0.025, 0.04, 0.5, 6), steel); bm.rotation.x = Math.PI / 2; bm.position.z = 0.25; bit.add(bm);
    const fl = mesh(new THREE.BoxGeometry(0.1, 0.01, 0.45), steel); fl.position.z = 0.25; bit.add(fl);
    info.spinner = bit; info.spinAxis = 'z'; info.tip = V(0, 0, 1.2); info.length = 1.2;
  } else if (type === 'syringe' || type === 'syringeBlue' || type === 'syringeGold') {
    const liquid = type === 'syringe' ? 0xff4d6a : type === 'syringeBlue' ? 0x4da6ff : 0xffcc33;
    const barrel = mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.85, 14), toon(0xe9f6f7, { transparent: true, opacity: 0.55, spec: 0.9, depthWrite: false }), { cast: false }); barrel.rotation.x = Math.PI / 2; barrel.position.z = 0.25; g.add(barrel);
    const liq = mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.7, 12), toon(liquid, { glow: 0.35 })); liq.rotation.x = Math.PI / 2; liq.position.z = 0.3; g.add(liq);
    const plunger = new THREE.Group(); plunger.position.z = -0.2; g.add(plunger);
    const rod = mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.5, 6), toon(0xffffff)); rod.rotation.x = Math.PI / 2; rod.position.z = -0.1; plunger.add(rod);
    const thumb = mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.04, 14), toon(0xffffff)); thumb.rotation.x = Math.PI / 2; thumb.position.z = -0.35; plunger.add(thumb);
    const hub = mesh(new THREE.CylinderGeometry(0.06, 0.1, 0.1, 10), toon(liquid)); hub.rotation.x = Math.PI / 2; hub.position.z = 0.72; g.add(hub);
    const needle = mesh(new THREE.CylinderGeometry(0.01, 0.018, 0.55, 5), steel); needle.rotation.x = Math.PI / 2; needle.position.z = 1.02; g.add(needle);
    const flange = mesh(new THREE.BoxGeometry(0.4, 0.04, 0.06), toon(0xffffff)); flange.position.z = -0.17; g.add(flange);
    info.liquid = liq; info.plunger = plunger; info.tip = V(0, 0, 1.3); info.length = 1.3;
  } else if (type === 'stapler') {
    const body = mesh(new RoundedBoxGeometry(0.3, 0.32, 0.9, 2, 0.08), toon(0x6b3a75, { spec: 0.5 })); body.position.z = 0.2; g.add(body);
    const nose = mesh(new RoundedBoxGeometry(0.22, 0.2, 0.3, 2, 0.05), steel); nose.position.set(0, -0.06, 0.75); g.add(nose);
    const trig = mesh(new RoundedBoxGeometry(0.1, 0.35, 0.12, 2, 0.04), toon(0xffcc4d)); trig.position.set(0, 0.28, 0.1); trig.rotation.x = -0.4; g.add(trig);
    info.trigger = trig; info.tip = V(0, -0.1, 0.92); info.length = 0.95;
  } else if (type === 'defib') {
    const handle = mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.6, 12), toon(0xffcc4d, { spec: 0.4 })); handle.rotation.x = Math.PI / 2; handle.position.z = 0.05; g.add(handle);
    const pad = mesh(new RoundedBoxGeometry(0.7, 0.1, 0.55, 2, 0.04), toon(0x2b2f38)); pad.position.z = 0.6; g.add(pad);
    const plate = mesh(new THREE.BoxGeometry(0.62, 0.02, 0.47), toon(0xd8e0e3, { spec: 1 })); plate.position.set(0, -0.06, 0.6); g.add(plate);
    const bolt = mesh(new THREE.BoxGeometry(0.1, 0.12, 0.25), toon(0xff5d5d, { glow: 0.4 })); bolt.position.set(0, 0.07, 0.6); g.add(bolt);
    info.plate = plate; info.tip = V(0, -0.08, 0.6); info.length = 0.8;
  } else if (type === 'laser') {
    const body = mesh(new THREE.CylinderGeometry(0.12, 0.15, 1.0, 14), toon(0xeef3f5, { spec: 0.9 })); body.rotation.x = Math.PI / 2; body.position.z = 0.2; g.add(body);
    const ring = mesh(new THREE.TorusGeometry(0.14, 0.03, 6, 16), toon(0xff3df2, { glow: 1.0, emissive: 0xff3df2, emissiveIntensity: 0.6 })); ring.position.z = 0.5; g.add(ring);
    const emit = mesh(new THREE.SphereGeometry(0.06, 10, 8), toon(0xff3df2, { glow: 1.4, emissive: 0xff3df2 })); emit.position.z = 0.72; g.add(emit);
    info.tip = V(0, 0, 0.75); info.length = 0.8; info.emit = emit;
  }
  g.userData.info = info;
  return g;
}

// ---------------- Props ----------------
function textCanvas(w, h, bg, draw) { const c = canvas(w, h); const x = c.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, w, h); draw(x, w, h); return c; }
export function propMesh(type) {
  const g = new THREE.Group();
  let info = { radius: 0.4 };
  if (type === 'mug') {
    const tex = texFromCanvas(textCanvas(256, 128, '#f6efe1', (x) => { x.fillStyle = '#ff5d5d'; x.font = 'bold 26px "Lilita One", sans-serif'; x.textAlign = 'center'; x.fillText("WORLD'S", 128, 44); x.fillText('OK-EST DOC', 128, 80); x.fillStyle = '#2b2233'; x.font = '18px sans-serif'; x.fillText('♥', 128, 110); }));
    const cup = mesh(new THREE.CylinderGeometry(0.32, 0.28, 0.7, 18, 1, true), toon(0xffffff, { map: tex, side: THREE.DoubleSide, spec: 0.5 })); g.add(cup);
    const bot = mesh(new THREE.CircleGeometry(0.28, 16), toon(0xf6efe1)); bot.rotation.x = -Math.PI / 2; bot.position.y = -0.34; g.add(bot);
    const coffee = mesh(new THREE.CircleGeometry(0.3, 16), toon(0x4a2c1a, { spec: 0.8 })); coffee.rotation.x = -Math.PI / 2; coffee.position.y = 0.22; g.add(coffee);
    const handle = mesh(new THREE.TorusGeometry(0.16, 0.05, 8, 14, Math.PI * 1.2), toon(0xf6efe1)); handle.position.set(0.34, 0, 0); handle.rotation.z = -Math.PI * 0.6; g.add(handle);
    info = { radius: 0.36, h: 0.7, shape: 'cyl' };
  } else if (type === 'duck') {
    const y = toon(0xffd23f, { spec: 0.6 });
    const b = mesh(new THREE.SphereGeometry(0.34, 16, 12), y); b.scale.set(1.2, 0.85, 1); g.add(b);
    const h = mesh(new THREE.SphereGeometry(0.22, 14, 10), y); h.position.set(0.28, 0.32, 0); g.add(h);
    const beak = mesh(new THREE.ConeGeometry(0.09, 0.22, 8), toon(0xff8a3d)); beak.rotation.z = -Math.PI / 2; beak.position.set(0.52, 0.3, 0); g.add(beak);
    for (const s of [-1, 1]) { const e = mesh(new THREE.SphereGeometry(0.035, 6, 5), basic(0x111111)); e.position.set(0.42, 0.42, s * 0.1); g.add(e); }
    info = { radius: 0.38 };
  } else if (type === 'donut') {
    const d = mesh(new THREE.TorusGeometry(0.26, 0.14, 10, 18), toon(0xd9a05b)); d.rotation.x = Math.PI / 2; g.add(d);
    const ic = mesh(new THREE.TorusGeometry(0.26, 0.11, 8, 18, Math.PI * 2), toon(0xff7ab8, { spec: 0.6 })); ic.rotation.x = Math.PI / 2; ic.position.y = 0.05; ic.scale.set(1, 1, 0.6); g.add(ic);
    for (let i = 0; i < 12; i++) { const s = mesh(new THREE.CapsuleGeometry(0.012, 0.05, 2, 4), basic([0xffffff, 0x5fe0b7, 0xffcc4d, 0x6b8cff][i % 4])); const a = (i / 12) * Math.PI * 2; s.position.set(Math.cos(a) * 0.26, 0.13, Math.sin(a) * 0.26); s.rotation.set(Math.random() * 3, Math.random() * 3, 0); g.add(s); }
    info = { radius: 0.4 };
  } else if (type === 'banana') {
    const pts = []; for (let i = 0; i <= 10; i++) { const a = -0.9 + (i / 10) * 1.8; pts.push(V(Math.sin(a) * 0.6, -Math.cos(a) * 0.6 + 0.5, 0)); }
    const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.11, 8);
    const b = mesh(tube, toon(0xffe14d, { spec: 0.3 })); g.add(b);
    const tip = mesh(new THREE.CylinderGeometry(0.03, 0.05, 0.1, 6), toon(0x5a4020)); tip.position.copy(pts[10]); g.add(tip);
    info = { radius: 0.45 };
  } else if (type === 'phone') {
    const body = mesh(new RoundedBoxGeometry(0.42, 0.08, 0.8, 2, 0.05), toon(0x2b2f38, { spec: 0.6 })); g.add(body);
    const scr = mesh(new THREE.PlaneGeometry(0.36, 0.7), basic(0x5fe0ff)); scr.rotation.x = -Math.PI / 2; scr.position.y = 0.045; g.add(scr);
    info = { radius: 0.42, screen: scr };
  } else if (type === 'keys') {
    const ring = mesh(new THREE.TorusGeometry(0.14, 0.025, 6, 14), metal()); ring.rotation.x = Math.PI / 2; g.add(ring);
    for (const [a, c] of [[0.3, 0xffcc4d], [-0.5, 0xd8e0e3]]) {
      const k = mesh(new RoundedBoxGeometry(0.1, 0.03, 0.42, 1, 0.01), toon(c, { spec: 0.9 })); k.position.set(Math.sin(a) * 0.3, 0, Math.cos(a) * 0.3); k.rotation.y = a; g.add(k);
    }
    info = { radius: 0.32 };
  } else if (type === 'dice') {
    const c = canvas(128, 128); const x = c.getContext('2d'); x.fillStyle = '#ff5d5d'; x.fillRect(0, 0, 128, 128); x.fillStyle = '#fff';
    for (const [px, py] of [[32, 32], [96, 96], [64, 64], [96, 32], [32, 96]]) { x.beginPath(); x.arc(px, py, 11, 0, 7); x.fill(); }
    const d = mesh(new RoundedBoxGeometry(0.4, 0.4, 0.4, 2, 0.06), toon(0xffffff, { map: texFromCanvas(c), spec: 0.5 })); g.add(d);
    info = { radius: 0.28 };
  } else if (type === 'car') {
    const b = mesh(new RoundedBoxGeometry(0.62, 0.22, 0.34, 2, 0.06), toon(0x3a7bff, { spec: 0.7 })); b.position.y = 0.08; g.add(b);
    const cab = mesh(new RoundedBoxGeometry(0.32, 0.16, 0.3, 2, 0.05), toon(0x9fd9ff, { spec: 0.9 })); cab.position.set(-0.04, 0.24, 0); g.add(cab);
    for (const [x, z] of [[0.2, 0.17], [-0.2, 0.17], [0.2, -0.17], [-0.2, -0.17]]) { const w = mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.06, 10), toon(0x222222)); w.rotation.x = Math.PI / 2; w.position.set(x, -0.02, z); g.add(w); }
    info = { radius: 0.36 };
  } else if (type === 'clock') {
    const b = mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.18, 18), toon(0xff5d5d, { spec: 0.6 })); b.rotation.x = Math.PI / 2; g.add(b);
    const f = mesh(new THREE.CircleGeometry(0.25, 18), basic(0xf6efe1)); f.position.z = 0.095; g.add(f);
    for (const s of [-1, 1]) { const bell = mesh(new THREE.SphereGeometry(0.11, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), toon(0xffcc4d, { spec: 0.8 })); bell.position.set(s * 0.2, 0.28, 0); bell.rotation.z = -s * 0.5; g.add(bell); }
    info = { radius: 0.36 };
  }
  g.userData.info = info;
  return g;
}

// ---------------- Hand ----------------
export const GLOVES = {
  classic: { name: 'Classic Blue', color: 0x7ab8ff, price: 0 },
  mint: { name: 'Minty Fresh', color: 0x5fe0b7, price: 150 },
  bubblegum: { name: 'Bubblegum', color: 0xff8fc8, price: 300 },
  midnight: { name: 'Midnight', color: 0x3b3a6b, price: 450, rim: 0xff8fc8 },
  leopard: { name: 'Leopard', color: 0xf2b84b, price: 800, pattern: 'leopard' },
  zombie: { name: 'Zombie', color: 0x9acd6a, price: 900, pattern: 'stitch' },
  chrome: { name: 'Chrome Bot', color: 0xd8e0e3, price: 1200, spec: 1.0 },
  gold: { name: 'Solid Gold', color: 0xffcc33, price: 2500, spec: 1.0 },
  galaxy: { name: 'Galaxy', color: 0x6b4bd8, price: 3500, pattern: 'galaxy' },
  disco: { name: 'Disco Fever', color: 0xff5d5d, price: 5000, disco: true, spec: 0.8 },
};

function patternTexture(kind, base) {
  const c = canvas(256, 256), x = c.getContext('2d');
  x.fillStyle = '#' + new THREE.Color(base).getHexString(); x.fillRect(0, 0, 256, 256);
  if (kind === 'leopard') {
    for (let i = 0; i < 40; i++) { const px = Math.random() * 256, py = Math.random() * 256, r = 8 + Math.random() * 10; x.fillStyle = '#5a3412'; x.beginPath(); x.ellipse(px, py, r, r * 0.7, Math.random() * 3, 0, 7); x.fill(); x.fillStyle = '#c9862a'; x.beginPath(); x.ellipse(px, py, r * 0.5, r * 0.35, 0, 0, 7); x.fill(); }
  } else if (kind === 'stitch') {
    x.strokeStyle = '#3a2a2a'; x.lineWidth = 3;
    for (let i = 0; i < 6; i++) { const y = Math.random() * 256; x.beginPath(); x.moveTo(0, y); x.lineTo(256, y + Math.random() * 40 - 20); x.stroke(); for (let k = 0; k < 256; k += 14) { x.beginPath(); x.moveTo(k, y - 6); x.lineTo(k + 4, y + 6); x.stroke(); } }
    for (let i = 0; i < 20; i++) { x.fillStyle = 'rgba(80,120,40,0.4)'; x.beginPath(); x.arc(Math.random() * 256, Math.random() * 256, 6 + Math.random() * 14, 0, 7); x.fill(); }
  } else if (kind === 'galaxy') {
    const gr = x.createLinearGradient(0, 0, 256, 256); gr.addColorStop(0, '#2a1650'); gr.addColorStop(0.5, '#6b2fb8'); gr.addColorStop(1, '#1a3a8a'); x.fillStyle = gr; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 160; i++) { x.fillStyle = `rgba(255,255,255,${Math.random()})`; x.fillRect(Math.random() * 256, Math.random() * 256, 1.5, 1.5); }
    for (let i = 0; i < 6; i++) { const g2 = x.createRadialGradient(Math.random() * 256, Math.random() * 256, 0, 128, 128, 90); g2.addColorStop(0, 'rgba(255,120,220,0.25)'); g2.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g2; x.fillRect(0, 0, 256, 256); }
  }
  return texFromCanvas(c, { repeat: [1, 1] });
}

export function gloveMaterial(id) {
  const gl = GLOVES[id] || GLOVES.classic;
  const m = toon(gl.pattern ? 0xffffff : gl.color, { rough: gl.spec ? 0.22 : 0.36, metal: id === 'chrome' || id === 'gold' ? 0.9 : 0, sheen: true, rim: 0.55, rimColor: gl.rim ?? 0xd6f3ff, map: gl.pattern ? patternTexture(gl.pattern, gl.color) : null });
  m.userData.disco = !!gl.disco;
  return m;
}

export function handMesh(gloveId = 'classic') {
  const root = new THREE.Group();
  const mat = gloveMaterial(gloveId);
  const palm = mesh(new RoundedBoxGeometry(0.95, 0.36, 0.95, 3, 0.16), mat);
  palm.position.set(0, 0, 0);
  root.add(palm);
  const fingers = [];
  const fx = [-0.33, -0.11, 0.11, 0.33];
  const fl = [0.38, 0.44, 0.42, 0.34];
  for (let i = 0; i < 4; i++) {
    const knuckle = new THREE.Group(); knuckle.position.set(fx[i], 0.02, -0.42); root.add(knuckle);
    const seg1 = mesh(new THREE.CapsuleGeometry(0.1, fl[i], 4, 8), mat); seg1.rotation.x = Math.PI / 2; seg1.position.z = -fl[i] / 2; knuckle.add(seg1);
    const j2 = new THREE.Group(); j2.position.z = -fl[i]; knuckle.add(j2);
    const seg2 = mesh(new THREE.CapsuleGeometry(0.092, fl[i] * 0.8, 4, 8), mat); seg2.rotation.x = Math.PI / 2; seg2.position.z = -fl[i] * 0.4; j2.add(seg2);
    knuckle.rotation.y = (i - 1.5) * -0.06;
    fingers.push({ k: knuckle, j: j2 });
  }
  const thumbBase = new THREE.Group(); thumbBase.position.set(-0.46, -0.02, -0.05); root.add(thumbBase);
  thumbBase.rotation.set(0, 0.9, 0.3);
  const t1 = mesh(new THREE.CapsuleGeometry(0.11, 0.3, 4, 8), mat); t1.rotation.x = Math.PI / 2; t1.position.z = -0.17; thumbBase.add(t1);
  const tj = new THREE.Group(); tj.position.z = -0.34; thumbBase.add(tj);
  const t2 = mesh(new THREE.CapsuleGeometry(0.1, 0.24, 4, 8), mat); t2.rotation.x = Math.PI / 2; t2.position.z = -0.12; tj.add(t2);
  const cuff = mesh(new THREE.CylinderGeometry(0.42, 0.38, 0.4, 14, 1, true), mat); cuff.rotation.x = Math.PI / 2; cuff.position.z = 0.62; cuff.scale.set(1, 0.7, 1); root.add(cuff);
  const roll = mesh(new THREE.TorusGeometry(0.42, 0.06, 6, 16), mat); roll.position.z = 0.82; roll.scale.set(1, 0.7, 1); root.add(roll);
  root.userData = { fingers, thumb: { k: thumbBase, j: tj }, mat, palm };
  return root;
}

export function setHandGrip(hand, grip, holdSize = 0) {
  const { fingers, thumb } = hand.userData;
  const g = Math.min(grip, holdSize > 0 ? 0.55 : 1);
  for (let i = 0; i < fingers.length; i++) {
    const f = fingers[i];
    f.k.rotation.x = -g * 1.25 - 0.08;
    f.j.rotation.x = -g * 1.35 - 0.1;
  }
  thumb.k.rotation.x = -g * 0.6;
  thumb.j.rotation.x = -g * 0.8;
}

// sleeve (two segments) for the arm
export function armMeshes() {
  const sleeve = toon(0x4fb3a2, { rim: 0.4, map: null });
  const upper = mesh(new THREE.CylinderGeometry(0.44, 0.4, 1, 12, 1, true), sleeve, { receive: false });
  const fore = mesh(new THREE.CylinderGeometry(0.36, 0.27, 1, 14, 1, true), sleeve, { receive: false, cast: false });
  const elbow = mesh(new THREE.SphereGeometry(0.41, 12, 10), sleeve, { receive: false });
  return { upper, fore, elbow };
}
