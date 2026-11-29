// Renderer + stylized post pipeline:
// scene -> RT(color+depth) -> ink outlines (depth/colour edges), split-tone grade,
// paper grain, vignette, chromatic aberration, flash & desaturation.
import * as THREE from 'three';

const POST_VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const POST_FS = `
precision highp float;
varying vec2 vUv;
uniform sampler2D tColor; uniform sampler2D tDepth;
uniform vec2 res; uniform float cNear; uniform float cFar; uniform float time;
uniform float outline; uniform vec3 ink; uniform float grain; uniform float vignette;
uniform float aberr; uniform vec3 flashColor; uniform float flash; uniform float desat;
uniform vec3 shadowTint; uniform vec3 highTint; uniform float sat; uniform float contrast; uniform float exposure;
uniform float night;

float linD(vec2 uv){ float z = texture2D(tDepth, uv).x; float ndc = z*2.0-1.0; return (2.0*cNear*cFar)/(cFar+cNear-ndc*(cFar-cNear)); }
float luma(vec3 c){ return dot(c, vec3(0.299,0.587,0.114)); }
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
vec3 toSRGB(vec3 c){ c = max(c, vec3(0.0)); return mix(c*12.92, 1.055*pow(c, vec3(1.0/2.4))-0.055, step(vec3(0.0031308), c)); }

void main(){
  vec2 uv = vUv;
  vec2 cc = uv - 0.5;
  float r2 = dot(cc, cc);
  vec2 off = cc * aberr * 0.012;
  vec3 col;
  col.r = texture2D(tColor, uv + off).r;
  col.g = texture2D(tColor, uv).g;
  col.b = texture2D(tColor, uv - off).b;
  col *= exposure;

  // ---- ink outlines ----
  if (outline > 0.0) {
    vec2 px = outline / res;
    float d = linD(uv);
    float e = 0.0;
    float dn;
    dn = linD(uv + vec2(px.x, 0.0)); e = max(e, (dn - d));
    dn = linD(uv - vec2(px.x, 0.0)); e = max(e, (dn - d));
    dn = linD(uv + vec2(0.0, px.y)); e = max(e, (dn - d));
    dn = linD(uv - vec2(0.0, px.y)); e = max(e, (dn - d));
    float edgeD = smoothstep(0.035, 0.09, e / max(d, 0.001) * 3.0);
    float l0 = luma(texture2D(tColor, uv).rgb);
    float l1 = luma(texture2D(tColor, uv + vec2(px.x,0.0)).rgb);
    float l2 = luma(texture2D(tColor, uv + vec2(0.0,px.y)).rgb);
    float edgeC = smoothstep(0.16, 0.3, (abs(l1-l0)+abs(l2-l0)));
    float fade = 1.0 - smoothstep(30.0, 60.0, d);
    float edge = max(edgeD, edgeC * 0.2) * fade;
    col = mix(col, ink * (0.45 + 0.55*luma(col)), edge * 0.5);
  }

  // ---- grade (linear space) ----
  float L = luma(col);
  col = mix(vec3(L), col, sat);
  col *= mix(shadowTint, highTint, smoothstep(0.05, 0.7, L));
  col = (col - 0.18) * contrast + 0.18;
  col = mix(col, vec3(luma(col)) * vec3(0.95, 0.9, 0.85), desat);
  col = max(col, vec3(0.0));
  // filmic tonemap (ACES fit)
  col = clamp((col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14), 0.0, 1.0);

  vec3 s = toSRGB(col);
  // night tint
  s = mix(s, s * vec3(0.55, 0.7, 1.05), night * 0.6);
  // paper grain + film noise
  float n = hash(uv * res + fract(time) * 100.0) - 0.5;
  float paper = hash(floor(uv * res * 0.5)) - 0.5;
  s += n * grain + paper * grain * 0.35;
  // vignette
  s *= 1.0 - vignette * smoothstep(0.12, 0.75, r2 * 1.6);
  // flash
  s = mix(s, flashColor, clamp(flash, 0.0, 1.0));
  gl_FragColor = vec4(clamp(s, 0.0, 1.0), 1.0);
}`;

export class Renderer {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', alpha: false, stencil: false });
    this.renderer.setPixelRatio(1);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);
    this.canvas = this.renderer.domElement;
    this.canvas.id = 'gl';

    this.quality = 'medium';
    this.scale = 1;
    this.useHalf = !!(this.renderer.extensions.has('EXT_color_buffer_float') || this.renderer.extensions.has('EXT_color_buffer_half_float'));
    this.rt = null;
    this.postScene = new THREE.Scene();
    this.postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.post = new THREE.ShaderMaterial({
      vertexShader: POST_VS, fragmentShader: POST_FS, depthTest: false, depthWrite: false,
      uniforms: {
        tColor: { value: null }, tDepth: { value: null }, res: { value: new THREE.Vector2(1, 1) },
        cNear: { value: 0.1 }, cFar: { value: 100 }, time: { value: 0 },
        outline: { value: 1.0 }, ink: { value: new THREE.Color(0x1d1424) }, grain: { value: 0.018 }, vignette: { value: 0.5 },
        aberr: { value: 0.15 }, flashColor: { value: new THREE.Color(1, 1, 1) }, flash: { value: 0 }, desat: { value: 0 },
        shadowTint: { value: new THREE.Vector3(0.92, 0.96, 1.1) }, highTint: { value: new THREE.Vector3(1.06, 1.0, 0.92) },
        sat: { value: 1.08 }, contrast: { value: 1.04 }, exposure: { value: 0.95 }, night: { value: 0 },
      },
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.post);
    quad.frustumCulled = false;
    this.postScene.add(quad);
    this.fx = { flash: 0, flashDecay: 4, aberrBase: 0.15, aberrKick: 0, desat: 0 };
    window.addEventListener('resize', () => this.resize());
  }

  setQuality(q) {
    this.quality = q;
    const dpr = window.devicePixelRatio || 1;
    // render near the screen's real pixel density (blur came from rendering below CSS resolution),
    // and cap total pixels so phones and Chromebooks stay smooth
    if (q === 'high') { this.scale = Math.min(dpr, 2); this.samples = 4; this.maxPx = 3.6e6; this.renderer.shadowMap.enabled = true; }
    else if (q === 'low') { this.scale = Math.min(dpr, 1.25); this.samples = 0; this.maxPx = 1.1e6; this.renderer.shadowMap.enabled = false; }
    else { this.scale = Math.min(dpr, 1.6); this.samples = 4; this.maxPx = 2.2e6; this.renderer.shadowMap.enabled = true; }
    this.post.uniforms.outline.value = 1.0;
    this.resize();
    if (this.onQuality) this.onQuality(q);
  }

  resize() {
    const w = Math.max(1, this.container.clientWidth), h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = '100%'; this.canvas.style.height = '100%';
    let s = this.scale;
    const maxPx = this.maxPx || 2.2e6;
    if (w * h * s * s > maxPx) s = Math.sqrt(maxPx / (w * h));
    // final pass draws straight to the canvas at the same internal resolution (no second upscale)
    const rw = Math.max(2, Math.floor(w * s)), rh = Math.max(2, Math.floor(h * s));
    this.renderer.setPixelRatio(s);
    this.renderer.setSize(w, h, false);
    if (this.rt) { this.rt.dispose(); this.rt.depthTexture && this.rt.depthTexture.dispose(); }
    const dt = new THREE.DepthTexture(rw, rh);
    dt.type = THREE.UnsignedIntType;
    this.rt = new THREE.WebGLRenderTarget(rw, rh, {
      type: this.useHalf ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthTexture: dt, depthBuffer: true, samples: this.samples || 0,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    });
    this.post.uniforms.tColor.value = this.rt.texture;
    this.post.uniforms.tDepth.value = dt;
    this.post.uniforms.res.value.set(rw, rh);
    this.w = w; this.h = h;
    if (this.onResize) this.onResize(w, h);
  }

  flash(color = 0xffffff, amount = 0.6, decay = 4) {
    this.post.uniforms.flashColor.value.set(color);
    this.fx.flash = Math.max(this.fx.flash, amount); this.fx.flashDecay = decay;
  }
  kickAberration(v) { this.fx.aberrKick = Math.max(this.fx.aberrKick, v); }

  render(scene, camera, dt, t) {
    const u = this.post.uniforms;
    this.fx.flash = Math.max(0, this.fx.flash - dt * this.fx.flashDecay);
    this.fx.aberrKick = Math.max(0, this.fx.aberrKick - dt * 2.5);
    u.flash.value = this.fx.flash;
    u.aberr.value = this.fx.aberrBase + this.fx.aberrKick;
    u.desat.value = this.fx.desat;
    u.time.value = t;
    u.cNear.value = camera.near; u.cFar.value = camera.far;
    this.renderer.setRenderTarget(this.rt);
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCam);
  }
}
