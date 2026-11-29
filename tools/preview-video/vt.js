// Virtual time for deterministic frame-by-frame capture.
// Before __vt.enable() everything runs on the real clock (boot, loading).
// After it: performance.now, requestAnimationFrame, setTimeout/setInterval and
// all CSS/Web animations only move when __vt.advance(ms) is called.
(() => {
  const realNow = performance.now.bind(performance);
  const realRAF = window.requestAnimationFrame.bind(window);
  const realCAF = window.cancelAnimationFrame.bind(window);
  const realST = window.setTimeout.bind(window), realCT = window.clearTimeout.bind(window);
  const realSI = window.setInterval.bind(window), realCI = window.clearInterval.bind(window);
  const VT = { on: false, t: 0, raf: [], timers: new Map(), id: 1e7, anims: new WeakMap() };
  window.__vt = VT;
  performance.now = () => (VT.on ? VT.t : realNow());
  // a real frame that fires after enable() is moved into the virtual queue (no second game loop)
  window.requestAnimationFrame = (cb) => {
    const id = ++VT.id;
    if (!VT.on) { realRAF((ts) => { if (VT.on) VT.raf.push([id, cb]); else cb(ts); }); return id; }
    VT.raf.push([id, cb]); return id;
  };
  window.cancelAnimationFrame = (id) => { VT.raf = VT.raf.filter((r) => r[0] !== id); realCAF(id); };
  const add = (fn, ms, args, every) => { const id = ++VT.id; VT.timers.set(id, { due: VT.t + Math.max(0, +ms || 0), fn, args, every }); return id; };
  window.setTimeout = (fn, ms = 0, ...args) => (VT.on ? add(fn, ms, args, 0) : realST(fn, ms, ...args));
  window.setInterval = (fn, ms = 0, ...args) => (VT.on ? add(fn, ms, args, Math.max(1, +ms || 1)) : realSI(fn, ms, ...args));
  window.clearTimeout = (id) => { if (VT.timers.has(id)) VT.timers.delete(id); else realCT(id); };
  window.clearInterval = (id) => { if (VT.timers.has(id)) VT.timers.delete(id); else realCI(id); };
  VT.enable = () => { if (!VT.on) { VT.t = realNow(); VT.on = true; } };
  VT.syncAnims = () => {
    for (const a of document.getAnimations()) {
      let st = VT.anims.get(a);
      if (st === undefined) { st = VT.t; VT.anims.set(a, st); try { a.pause(); } catch { /* */ } }
      try { a.currentTime = VT.t - st; } catch { /* */ }
    }
  };
  VT.advance = (ms) => {
    const end = VT.t + ms;
    for (let guard = 0; guard < 5000; guard++) {
      let best = null, bid = 0;
      for (const [id, tm] of VT.timers) if (tm.due <= end && (!best || tm.due < best.due)) { best = tm; bid = id; }
      if (!best) break;
      VT.t = Math.max(VT.t, best.due);
      if (best.every) best.due += best.every; else VT.timers.delete(bid);
      try { if (typeof best.fn === 'function') best.fn(...best.args); } catch (e) { console.error('timer', e); }
    }
    VT.t = end;
    const q = VT.raf; VT.raf = [];
    for (const [, cb] of q) { try { cb(VT.t); } catch (e) { console.error('raf', e); } }
    VT.syncAnims();
  };
  // deterministic randomness (re-seeded per shot)
  let s = 0x2545f491;
  Math.random = () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  VT.seed = (v) => { s = v | 0; };
})();
