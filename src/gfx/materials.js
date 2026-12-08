// Toon materials (3-band ramp + rim light + cartoon specular) and procedural canvas textures.
import * as THREE from 'three';

let gradient3 = null;
function gradientMap() {
  if (gradient3) return gradient3;
  const data = new Uint8Array([70, 70, 70, 255, 150, 150, 150, 255, 225, 225, 225, 255, 255, 255, 255, 255]);
  gradient3 = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  gradient3.minFilter = gradient3.magFilter = THREE.NearestFilter;
  gradient3.generateMipmaps = false;
  gradient3.needsUpdate = true;
  return gradient3;
}

const INJECT_PARS = `
uniform vec3 rimColor; uniform float rimStrength; uniform float specStrength; uniform float specPow; uniform float glow;
`;
const INJECT_MAIN = `
{
  vec3 vdir = normalize(vViewPosition);
  float rimF = 1.0 - max(dot(normal, vdir), 0.0);
  outgoingLight += rimColor * smoothstep(0.6, 0.85, rimF) * rimStrength;
  vec3 Ld = normalize(vec3(0.35, 0.85, 0.45));
  vec3 H = normalize(Ld + vdir);
  float sp = pow(max(dot(normal, H), 0.0), specPow);
  outgoingLight += vec3(1.0, 0.98, 0.94) * smoothstep(0.45, 0.55, sp) * specStrength;
  outgoingLight += diffuseColor.rgb * glow;
}
#include <opaque_fragment>
`;

// Stylised-realistic surface: PBR (standard / physical for wet tissue) + a soft rim light.
// The old option names are kept: spec -> glossiness, metal -> metalness, wet -> clearcoat.
export function toon(color, opts = {}) {
  const spec = opts.spec ?? 0;
  const params = {
    color: new THREE.Color(color),
    map: opts.map || null,
    transparent: !!opts.transparent,
    opacity: opts.opacity ?? 1,
    side: opts.side ?? THREE.FrontSide,
    emissive: new THREE.Color(opts.emissive ?? 0x000000),
    emissiveIntensity: opts.emissiveIntensity ?? 1,
    depthWrite: opts.depthWrite ?? true,
    roughness: opts.rough ?? (spec ? Math.max(0.14, 0.78 - spec * 0.55) : 0.82),
    metalness: opts.metal ?? 0,
  };
  let m;
  if (opts.wet || opts.sheen) {
    m = new THREE.MeshPhysicalMaterial({ ...params, clearcoat: opts.wet ? 1 : 0, clearcoatRoughness: opts.wet ? 0.12 : 0, sheen: opts.sheen ? 0.6 : 0, sheenColor: new THREE.Color(0xffffff), sheenRoughness: 0.4 });
  } else m = new THREE.MeshStandardMaterial(params);
  if (opts.bump) { m.bumpMap = opts.bump; m.bumpScale = opts.bumpScale ?? 1; }
  const u = {
    rimColor: { value: new THREE.Color(opts.rimColor ?? 0xbfe8ff) },
    rimStrength: { value: (opts.rim ?? 0.35) * 0.4 },
    specStrength: { value: 0 },
    specPow: { value: 40 },
    glow: { value: opts.glow ?? 0 },
  };
  m.userData.u = u;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = INJECT_PARS + sh.fragmentShader.replace('#include <opaque_fragment>', INJECT_MAIN);
  };
  m.customProgramCacheKey = () => 'pbrx';
  return m;
}

export function basic(color, opts = {}) {
  return new THREE.MeshBasicMaterial({ color, transparent: !!opts.transparent, opacity: opts.opacity ?? 1, side: opts.side ?? THREE.FrontSide, depthWrite: opts.depthWrite ?? true, map: opts.map || null, blending: opts.blending ?? THREE.NormalBlending, toneMapped: false });
}

// ---------------- canvas helpers ----------------
export function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
export function texFromCanvas(c, { repeat = null, srgb = true, nearest = false } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  if (nearest) { t.magFilter = THREE.NearestFilter; }
  t.anisotropy = 4;
  return t;
}
function rnd(a, b) { return a + Math.random() * (b - a); }

export function tileTexture(base = '#2f6b66', grout = '#1f3e3c', size = 512, tiles = 8, opts = {}) {
  const c = canvas(size, size), g = c.getContext('2d');
  g.fillStyle = grout; g.fillRect(0, 0, size, size);
  const ts = size / tiles;
  for (let y = 0; y < tiles; y++) for (let x = 0; x < tiles; x++) {
    const col = new THREE.Color(base);
    const hsl = {}; col.getHSL(hsl);
    col.setHSL(hsl.h + rnd(-0.01, 0.01), hsl.s * rnd(0.9, 1.05), hsl.l * rnd(0.9, 1.08));
    if (opts.checker && (x + y) % 2) col.lerp(new THREE.Color(opts.checker), 1);
    g.fillStyle = '#' + col.getHexString();
    const p = ts * 0.04;
    g.beginPath(); g.roundRect(x * ts + p, y * ts + p, ts - p * 2, ts - p * 2, ts * 0.08); g.fill();
    // highlight
    g.fillStyle = 'rgba(255,255,255,0.07)';
    g.fillRect(x * ts + p * 2, y * ts + p * 2, ts * 0.5, ts * 0.06);
  }
  // grime
  for (let i = 0; i < 70; i++) {
    g.fillStyle = `rgba(20,15,25,${rnd(0.02, 0.07)})`;
    g.beginPath(); g.arc(rnd(0, size), rnd(0, size), rnd(4, 40), 0, Math.PI * 2); g.fill();
  }
  return c;
}

export function noiseTexture(size = 256, base = '#ffffff', spots = 400, dark = 0.12, light = 0.08) {
  const c = canvas(size, size), g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, size, size);
  for (let i = 0; i < spots; i++) {
    const r = rnd(2, size * 0.06);
    g.fillStyle = Math.random() < 0.6 ? `rgba(0,0,0,${rnd(0, dark)})` : `rgba(255,255,255,${rnd(0, light)})`;
    g.beginPath(); g.arc(rnd(0, size), rnd(0, size), r, 0, Math.PI * 2); g.fill();
  }
  return c;
}

export function fleshTexture(size = 256, base = '#c94f5c') {
  const c = noiseTexture(size, base, 300, 0.15, 0.1), g = c.getContext('2d');
  g.strokeStyle = 'rgba(190,90,120,0.22)'; g.lineWidth = 2; // soft cartoon tissue lines (no blood-red streaks)
  for (let i = 0; i < 14; i++) {
    g.beginPath(); let x = rnd(0, size), y = rnd(0, size); g.moveTo(x, y);
    for (let k = 0; k < 6; k++) { x += rnd(-40, 40); y += rnd(-40, 40); g.lineTo(x, y); }
    g.stroke();
  }
  return c;
}

export function stripeTexture(a = '#3e8f7f', b = '#357b6e', n = 10, size = 256) {
  const c = canvas(size, size), g = c.getContext('2d');
  for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? a : b; g.fillRect((i * size) / n, 0, size / n + 1, size); }
  for (let i = 0; i < 200; i++) { g.fillStyle = `rgba(0,0,0,${rnd(0, 0.06)})`; g.fillRect(rnd(0, size), rnd(0, size), rnd(1, 4), rnd(4, 30)); }
  return c;
}

export function brushedTexture(size = 256, base = '#c9d3d6') {
  const c = canvas(size, size), g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, size, size);
  for (let i = 0; i < 600; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${rnd(0.02, 0.08)})`; g.fillRect(0, rnd(0, size), size, rnd(0.5, 2)); }
  return c;
}

export function splatTexture(size = 128) {
  const c = canvas(size, size), g = c.getContext('2d');
  g.fillStyle = '#fff';
  const cx = size / 2, cy = size / 2;
  g.beginPath();
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2, r = size * rnd(0.22, 0.34);
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.fill();
  for (let i = 0; i < 9; i++) {
    const a = rnd(0, Math.PI * 2), d = rnd(size * 0.3, size * 0.47), r = rnd(2, size * 0.06);
    g.beginPath(); g.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r, 0, Math.PI * 2); g.fill();
  }
  return c;
}

// particle atlas 4x4: 0 circle, 1 soft, 2 star, 3 spark, 4 heart, 5 Z, 6 cross, 7 ring, 8 square, 9 smoke, 10 bolt, 11 note
export function particleAtlas() {
  const S = 64, c = canvas(S * 4, S * 4), g = c.getContext('2d');
  const cell = (i, fn) => { g.save(); g.translate((i % 4) * S + S / 2, Math.floor(i / 4) * S + S / 2); fn(); g.restore(); };
  g.fillStyle = '#fff'; g.strokeStyle = '#fff';
  cell(0, () => { g.beginPath(); g.arc(0, 0, S * 0.42, 0, Math.PI * 2); g.fill(); });
  cell(1, () => { const gr = g.createRadialGradient(0, 0, 0, 0, 0, S * 0.48); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(-S / 2, -S / 2, S, S); });
  cell(2, () => { g.beginPath(); for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? S * 0.18 : S * 0.45; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.fill(); });
  cell(3, () => { g.beginPath(); g.moveTo(0, -S * 0.46); g.lineTo(S * 0.08, 0); g.lineTo(0, S * 0.46); g.lineTo(-S * 0.08, 0); g.fill(); });
  cell(4, () => { g.beginPath(); g.moveTo(0, S * 0.35); g.bezierCurveTo(-S * 0.55, 0, -S * 0.3, -S * 0.45, 0, -S * 0.15); g.bezierCurveTo(S * 0.3, -S * 0.45, S * 0.55, 0, 0, S * 0.35); g.fill(); });
  cell(5, () => { g.font = `900 ${S * 0.8}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('Z', 0, 2); });
  cell(6, () => { g.lineWidth = S * 0.16; g.lineCap = 'round'; g.beginPath(); g.moveTo(-S * 0.3, -S * 0.3); g.lineTo(S * 0.3, S * 0.3); g.moveTo(S * 0.3, -S * 0.3); g.lineTo(-S * 0.3, S * 0.3); g.stroke(); });
  cell(7, () => { g.lineWidth = S * 0.1; g.beginPath(); g.arc(0, 0, S * 0.36, 0, Math.PI * 2); g.stroke(); });
  cell(8, () => { g.fillRect(-S * 0.3, -S * 0.2, S * 0.6, S * 0.4); });
  cell(9, () => { for (let i = 0; i < 5; i++) { const gr = g.createRadialGradient(rnd(-8, 8), rnd(-8, 8), 0, 0, 0, S * 0.45); gr.addColorStop(0, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.arc(rnd(-8, 8), rnd(-8, 8), S * rnd(0.25, 0.45), 0, Math.PI * 2); g.fill(); } });
  cell(10, () => { g.beginPath(); g.moveTo(S * 0.1, -S * 0.45); g.lineTo(-S * 0.25, S * 0.05); g.lineTo(0, S * 0.05); g.lineTo(-S * 0.1, S * 0.45); g.lineTo(S * 0.25, -S * 0.05); g.lineTo(0, -S * 0.05); g.closePath(); g.fill(); });
  cell(11, () => { g.beginPath(); g.ellipse(-S * 0.1, S * 0.25, S * 0.16, S * 0.12, -0.4, 0, Math.PI * 2); g.fill(); g.fillRect(S * 0.02, -S * 0.4, S * 0.08, S * 0.65); g.fillRect(S * 0.02, -S * 0.4, S * 0.3, S * 0.1); });
  return c;
}

// Text sign (used for posters / boards in the room)
export function signTexture(w, h, draw) {
  const c = canvas(w, h), g = c.getContext('2d');
  draw(g, w, h);
  return c;
}
