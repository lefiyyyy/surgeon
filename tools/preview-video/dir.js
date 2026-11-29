// Director: drives real gameplay (hand, tools, events) frame by frame with a cinematic camera.
(() => {
  const g = window.__game, I = window.__input, A = window.__audio;
  const V = g.camera.position.constructor;
  const D = { g, I, A, V, t: 0, fps: 30, cam: null, aimP: null, shot: null, aspect: 16 / 9, shakeMul: 1, log: [] };
  window.__dir = D;
  const L = () => g.level;
  D.L = L;
  // ---- hand aim: a straight-down ray at a world (x,z) instead of the mouse ray ----
  const lv = g.level;
  const origRay = lv.cursorRay.bind(lv);
  const ray = lv.ray.ray.clone();
  lv.cursorRay = (x, y) => {
    if (D.aimP) { ray.origin.set(D.aimP.x, 40, D.aimP.z); ray.direction.set(0, -1, 0); return ray; }
    return origRay(x, y);
  };
  D.aim = (x, z) => { D.aimP = { x, z }; };
  // ---- inputs ----
  D.grip = (on) => { if (on && !I.mouse.left) I.mouse.leftPressed = true; I.mouse.left = !!on; };
  D.press = (on) => { I.mouse.right = !!on; };
  D.keys = new Set();
  D.key = (code, on) => {
    if (on && D.keys.has(code)) return; if (!on && !D.keys.has(code)) return;
    if (on) D.keys.add(code); else D.keys.delete(code);
    window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, bubbles: true }));
  };
  D.use = (on) => D.key('Space', on);
  // ---- camera override (keeps the game's own screen shake) ----
  const rig = g.camRig, cam = g.camera;
  const origUpdate = rig.update.bind(rig);
  const nz = (x) => Math.sin(x * 1.7) * 0.5 + Math.sin(x * 3.1 + 1.3) * 0.3 + Math.sin(x * 5.3 + 4.1) * 0.2;
  rig.update = function (dt, focus) {
    if (!D.cam) return origUpdate(dt, focus);
    this.t += dt;
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    const s = this.trauma * this.trauma * D.shakeMul;
    const c = D.cam;
    const sx = nz(this.t * 23) * s * 0.6, sy = nz(this.t * 23 + 50) * s * 0.6, sz = nz(this.t * 23 + 99) * s * 0.4;
    cam.position.set(c.pos.x + sx, c.pos.y + sy, c.pos.z + sz);
    cam.lookAt(c.look.x + sx * 0.5, c.look.y + sy * 0.5, c.look.z);
    cam.rotateZ((c.roll || 0) + nz(this.t * 17 + 7) * s * 0.03);
    D.kickAmt = (D.kickAmt || 0) * Math.exp(-dt * 7);
    const fov = (D.portrait && !c.pfixed ? c.fov * (D.shot.pfov || 1.38) : c.fov) * (1 - D.kickAmt);
    if (Math.abs(cam.fov - fov) > 1e-4) { cam.fov = fov; cam.updateProjectionMatrix(); }
  };
  D.kick = (a) => { D.kickAmt = Math.min(0.35, (D.kickAmt || 0) + a); };
  // shorter forearm so it never fills a close-up frame
  const hand = g.hand;
  const origArm = hand.updateArm.bind(hand);
  D.armLen = 1.6;
  hand.updateArm = function () {
    origArm();
    const m = this.arm.fore;
    if (D.armLen === 0) { m.visible = false; return; }
    const len0 = m.scale.y, len = Math.min(len0, D.armLen);
    if (len < len0) {
      const v = new V(0, -1, 0).applyQuaternion(m.quaternion); // wrist -> shoulder
      m.position.addScaledVector(v, -(len0 - len) / 2);
      m.scale.y = len;
    }
  };
  // ---- easing / keyframes ----
  const E = {
    lin: (x) => x,
    smooth: (x) => x * x * (3 - 2 * x),
    out: (x) => 1 - Math.pow(1 - x, 3),
    in: (x) => x * x * x,
    expo: (x) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x)),
  };
  D.E = E;
  D.lerp = (a, b, k) => a + (b - a) * k;
  D.clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // keys: [[t, value(s)...], ...] ; value can be number or array. ease per destination key (index 2 when object form)
  D.track = (keys, t) => {
    if (t <= keys[0].t) return keys[0].v;
    for (let i = 1; i < keys.length; i++) {
      const k = keys[i];
      if (t <= k.t) {
        const p = keys[i - 1];
        const x = (E[k.e || 'smooth'])((t - p.t) / (k.t - p.t));
        if (Array.isArray(p.v)) return p.v.map((a, j) => a + (k.v[j] - a) * x);
        return p.v + (k.v - p.v) * x;
      }
    }
    return keys[keys.length - 1].v;
  };
  // camera keys: [{t, pos:[..], look:[..], fov, roll, e}]
  D.keyCam = (keys, t) => {
    const pk = keys.map((k) => ({ t: k.t, v: [...k.pos, ...k.look, k.fov, k.roll || 0], e: k.e }));
    const v = D.track(pk, t);
    return { pos: new V(v[0], v[1], v[2]), look: new V(v[3], v[4], v[5]), fov: v[6], roll: v[7] };
  };
  // ---- shot lifecycle ----
  D.hideUI = () => {
    const st = document.createElement('style');
    st.textContent = `.hud .objectives,.hud .hudbtns,.hud .tut,.hud .hint,.touch-pad,.toasts,.toast{display:none!important}
      .popups{font-size:${D.aspect < 1 ? 185 : 165}%}
      .hud .alert{top:9vh!important}
      .results{zoom:${D.aspect < 1 ? 1.75 : 1}}
      .hud .scorebox{font-size:${D.aspect < 1 ? 175 : 150}%}
      .hud .monitor{${D.aspect < 1 ? 'display:none!important' : ''}}`;
    document.head.appendChild(st);
  };
  D.setup = (name, opts) => {
    const sh = window.__SHOTS[name];
    if (!sh) throw new Error('no shot ' + name);
    D.shot = sh; D.name = name; D.fps = opts.fps || 30; D.aspect = opts.aspect; D.portrait = opts.aspect < 1;
    D.t = -(sh.pre || 0); D.cam = null; D.aimP = null; D.shakeMul = 1;
    window.__vt.enable();
    g.last = window.__vt.t; g.acc = 0; // identical physics phase on every run
    let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) | 0;
    window.__vt.seed(h ^ (opts.seed || 0));
    A.setMute('rec', true);
    g.autoQ = false;
    g.renderer.setQuality(opts.q || 'high');
    D.hideUI();
    sh.setup(D);
    const Lv = L();
    Lv.hintsOn = false;
    if (sh.hideMarker !== false) { const hd = Lv.hand; hd.marker.visible = false; hd.chev.visible = false; }
    // pre-roll (not captured)
    const n = Math.round((sh.pre || 0) * D.fps);
    for (let i = 0; i < n; i++) D.frame();
    return { frames: Math.round(sh.dur * D.fps) };
  };
  D.frame = () => {
    const sh = D.shot, t = D.t;
    if (sh.frame) sh.frame(D, t);
    D.cam = sh.cam ? sh.cam(D, t) : sh.cams ? D.keyCam(D.portrait ? (sh.cams.P || sh.cams.L) : sh.cams.L, t) : null;
    window.__vt.advance(1000 / D.fps);
    const hd = L().hand;
    if (sh.hideMarker !== false) { hd.marker.visible = false; hd.chev.visible = false; }
    if (sh.after) sh.after(D, t);
    D.t += 1 / D.fps;
  };
  // ---- helpers for staging ----
  D.start = (def) => {
    g.startLevel(def, {});
    const Lv = L();
    Lv.hintsOn = false;
    return Lv;
  };
  D.ent = (pred) => L().entities.find(pred);
  D.tool = (type) => D.ent((e) => e.kind === 'tool' && e.type === type);
  D.organ = (slot) => { const s = L().patient.slots[slot]; return s && s.occupant; };
  D.handTo = (p) => { L().hand.reset(new V(p[0], p[1], p[2])); };
  D.vec = (a) => new V(a[0], a[1], a[2]);
})();
