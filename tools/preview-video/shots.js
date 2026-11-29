// Preview-video shots. Each: { dur, pre, setup(D), frame(D,t), after(D,t), cam(D,t) | cams:{L,P} }
// Camera fov values are for landscape; portrait multiplies by shot.pfov (default 1.38) unless pfixed.
(() => {
  const LV = () => window.__levels;
  const base = (id, over = {}) => ({ ...LV().find((l) => l.id === id), id: 'vid', tutorial: null, complications: [], ...over });
  const S = {};
  const pulse = (D, t, a, b) => t >= a && t < b;

  // ================================================================ 1. HOOK: yank the sick heart, throw it in the bin
  S.yank = {
    dur: 4.4, pre: 0.6,
    setup(D) {
      D.start(base('a2', { lids: [], open: true, ribs: false, bleedMul: 0.5, minBlood: 40, props: [] }));
      D.handTo([-1.2, 4.6, 0.6]);
      D.heart = D.organ('heart');
      D.aim(-1.4, 0.05);
    },
    frame(D, t) {
      const h = D.L().hand;
      if (t < 0.12) { D.aim(-1.4, 0.05); h.heightOff = 0.2; D.grip(false); return; }
      if (t < 1.45) {
        D.grip(true);
        h.heightOff = D.clamp((t - 0.3) * 3.2, 0, 4);
        D.aim(-1.4 + (t - 0.1) * 0.25, 0.05 + (t - 0.1) * 0.9);
        return;
      }
      if (!D.thrown) {
        const free = D.heart.vessels.every((v) => !v.alive);
        const k = D.clamp((t - 1.45) / 0.3, 0, 1);
        D.aim(-1.0 + D.E.in(k) * 6, 1.25 - k * 0.8);
        if (k >= 1 && free) { D.grip(false); D.thrown = true; }
      }
    },
    after(D, t) {
      const L = D.L(), heart = D.heart;
      const alive = heart.vessels.filter((v) => v.alive).length;
      if (D.lastAlive !== undefined && alive < D.lastAlive) {
        // each snapping vessel: punch-in + extra blood
        D.kick(0.09);
        const P = L.patient;
        L.fx.spurt(P.slots.heart.pos.clone().add(new D.V(0, 0.6, 0)), P.colors.blood, 26, 1.3);
        L.cam.shake(0.35);
      }
      D.lastAlive = alive;
      if (D.thrown && !D.launched && !heart.held) {
        D.launched = true; D.relT = t;
        const b = heart.body, B = L.layout.bin;
        const p0 = b.position, T = 0.95, gy = -38;
        b.velocity.set((B.x - 0.1 - p0.x) / T, (B.rim - 0.2 - p0.y - 0.5 * gy * T * T) / T, (B.z - p0.z) / T);
        b.angularVelocity.set(2, 9, 4);
        L.slowmo(0.3, 0.4);
      }
      if (D.launched && !D.nearBin) { const hp = heart.worldPos(), B = L.layout.bin; if (Math.hypot(hp.x - B.x, hp.z - B.z) < 3.2) { D.nearBin = true; L.slowmo(0.75, 0.28); } }
      if (heart.binned && !D.binned) { D.binned = true; D.kick(0.12); L.cam.shake(0.3); D.log.push(`[dir] yank: binned t=${t.toFixed(2)}`); }
    },
    cam(D, t) {
      const V = D.V, P = D.portrait;
      if (!D.relT) {
        const k1 = D.E.smooth(D.clamp(t / 1.6, 0, 1));
        const posA = P ? new V(1.9, 5.6, 9.4) : new V(2.4, 5.4, 10.4);
        const lookA = P ? new V(-1.3, 3.5, 0.4) : new V(-1.6, 3.4, 0.4);
        const posB = P ? new V(1.1, 5.5, 8.2) : new V(1.4, 5.2, 8.6);
        const lookB = P ? new V(-1.2, 4.6, 0.6) : new V(-1.3, 4.6, 0.6);
        return { pos: posA.lerp(posB, k1), look: lookA.lerp(lookB, k1), fov: 40 - k1 * 7 };
      }
      // hard cut to the bin: the heart flies at the camera and drops in
      const k = D.E.smooth(D.clamp((t - D.relT) / 1.6, 0, 1));
      const B = D.L().layout.bin, hp = D.heart.worldPos();
      const binPt = new V(B.x, B.rim + 0.4, B.z);
      const pos = (P ? new V(13.4, 3.4, 8.4) : new V(13.6, 2.8, 7.6)).lerp(P ? new V(12.8, 2.9, 6.6) : new V(12.9, 2.5, 6.4), k);
      if (!D.binLook) D.binLook = hp.clone().lerp(binPt, 0.5);
      const want = D.heart.binned ? binPt.clone().add(new V(-0.4, 0.6, 0)) : hp.clone().lerp(binPt, 0.5);
      D.binLook.lerp(want, 0.25);
      return { pos, look: D.binLook.clone(), fov: 46 - k * 6 };
    },
  };

  // ================================================================ 2. scalpel slices the dotted line
  S.cut = {
    dur: 2.2, pre: 0.7,
    setup(D) {
      const L = D.start(base('a1', { lids: ['chest'], ribs: false, bleedMul: 0.6, minBlood: 40 }));
      const lid = L.patient.lids.chest;
      D.pts = lid.points.map((p) => p.pos.clone());
      D.lid = lid;
      D.handTo([D.pts[0].x + 1, 4, D.pts[0].z + 1]);
      L.hand.attachTool(D.tool('scalpel'));
      D.aim(D.pts[0].x, D.pts[0].z);
    },
    frame(D, t) {
      D.grip(true);
      const n = D.pts.length;
      const T = 1.5, t0 = -0.3;
      if (t < t0) { D.aim(D.pts[0].x, D.pts[0].z); return; }
      const u = D.clamp((t - t0) / T, 0, 1);
      if (u < 1) {
        const s = u * (n + 0.6);
        const i = Math.floor(s) % n, f = s - Math.floor(s);
        const a = D.pts[i], b = D.pts[(i + 1) % n];
        D.aim(a.x + (b.x - a.x) * f, a.z + (b.z - a.z) * f);
        return;
      }
      // quick flick through any point the blade skipped
      const miss = D.lid.points.findIndex((p) => !p.done);
      if (miss >= 0 && D.lid.state === 'closed') {
        if (D.flick !== miss) { D.flick = miss; D.flickT = t; }
        const p = D.lid.points[miss].pos, k = D.clamp((t - D.flickT) / 0.2, 0, 1);
        D.aim(p.x - 0.8 + k * 1.6, p.z - 0.5 + k * 1.0);
      } else D.aim(0.4, 1.6);
    },
    after(D, t) {
      if (D.lid.state !== 'closed' && !D.opened) { D.opened = true; D.kick(0.12); D.L().cam.shake(0.25); D.log.push(`[dir] cut: opened t=${t.toFixed(2)}`); }
      if (t > 2.1 && !D.opened && !D.rl) { D.rl = 1; D.log.push(`[dir] cut: remaining ${D.lid.points.map((p, i) => p.done ? '' : i).filter(String).join(',')} of ${D.lid.points.length}`); }
    },
    cam(D, t) {
      const V = D.V;
      const k = D.E.smooth(D.clamp(t / 2.2, 0, 1));
      const a = -0.35 + k * 0.5;
      const r = 4.4 - k * 0.6;
      return { pos: new V(-1.4 + Math.sin(a) * r, 11.2 - k * 1.2, -0.2 + Math.cos(a) * r), look: new V(-1.4, 2.3, -0.3), fov: 40 - k * 5, roll: 0.03 };
    },
  };

  // ================================================================ 3. hammer smashes ribs
  S.ribs = {
    dur: 2.1, pre: 0.6,
    setup(D) {
      const L = D.start(base('a2', { lids: [], open: true, ribs: true, bleedMul: 0.5, minBlood: 40 }));
      D.handTo([-2.0, 4.5, 1.6]);
      L.hand.attachTool(D.tool('hammer'));
      D.order = [-2.4, -1.8, -1.2];
      for (const r of L.patient.ribs) r.hp = 1;
      D.aim(-2.4, 0.4);
      D.broken = 0;
    },
    frame(D, t) {
      D.grip(true);
      const per = 0.66, off = 0.3;
      const i = D.clamp(Math.floor((t + off) / per), 0, 2);
      D.aim(D.order[i] - 0.05, 0.45);
      D.L().hand.heightOff = -0.45;
      const ph = (t + off) - i * per;
      D.use(ph > 0.2 && ph < 0.24);
    },
    after(D, t) {
      const n = D.L().stats.ribs;
      if (n > D.broken) { D.broken = n; D.kick(0.13); D.log.push(`[dir] ribs: ${n} at t=${t.toFixed(2)}`); }
    },
    cam(D, t) {
      const V = D.V;
      const k = D.E.smooth(D.clamp(t / 2.1, 0, 1));
      return { pos: new V(-4.8 + k * 3.0, 5.2 - k * 0.4, 6.2 - k * 0.6), look: new V(-2.0 + k * 1.2, 2.2, 0.1), fov: 37 - k * 4, roll: -0.08 + k * 0.05 };
    },
  };

  // ================================================================ 4. cardiac arrest -> defibrillator CLEAR!
  S.defib = {
    dur: 2.2, pre: 0.9,
    setup(D) {
      const L = D.start(base('a1', { lids: ['chest'], ribs: false, bleedMul: 0.4, minBlood: 40, complications: [{ at: 0.05, type: 'arrest' }], tools: ['defib', 'syringe', 'scalpel'] }));
      D.handTo([-0.8, 4.5, 1.2]);
      L.hand.attachTool(D.tool('defib'));
      D.aim(-1.2, 0.2);
    },
    frame(D, t) {
      D.grip(true);
      D.aim(-1.2 + Math.sin(t * 3) * 0.05, 0.2);
      D.L().hand.heightOff = t < 0.25 ? 0.5 : 0;
      D.use(t >= 0.25 && t < 0.3);
    },
    after(D, t) {
      const P = D.L().patient;
      if (D.wasArrest && !P.arrest && !D.revived) { D.revived = true; D.kick(0.18); D.log.push(`[dir] defib: revived t=${t.toFixed(2)}`); }
      D.wasArrest = P.arrest;
    },
    cam(D, t) {
      const V = D.V;
      const k = D.E.smooth(D.clamp(t / 2.2, 0, 1));
      return { pos: new V(0.6 - k * 0.8, 5.2 - k * 0.3, -5.6 + k * 0.6), look: new V(-1.4, 2.7, 0.1), fov: 40 - k * 6, roll: 0.04 };
    },
  };

  // ================================================================ 5. alien bug hunt (night shift)
  S.bugs = {
    dur: 2.2, pre: 0.8,
    setup(D) {
      const L = D.start(base('c1', { lids: [], open: true, ribs: false, parasites: 4, bleedMul: 0.4, minBlood: 40 }));
      D.handTo([1.4, 4.8, 1.8]);
      L.hand.attachTool(D.tool('hammer'));
      D.kills = 0; D.target = null; D.swingAt = 99;
      const spots = [[1.1, 0.9], [2.1, 1.1], [1.0, -1.0], [2.3, -0.5]];
      L.parasites.forEach((p, i) => { const s2 = spots[i % spots.length]; p.body.position.set(s2[0], 1.9, s2[1]); p.body.previousPosition.copy(p.body.position); p.body.velocity.set(0, 0, 0); if (i < 2) p.hopT = 99; });
      D.targets = L.parasites.slice(0, 2);
    },
    frame(D, t) {
      const L = D.L();
      D.grip(true);
      if (!D.target || D.target.dead) {
        D.target = D.targets.find((p) => !p.dead) || L.parasites.find((p) => !p.dead && p.worldPos().z > 0.2);
        if (D.target) { D.target.hopT = 99; D.swingAt = Math.max(t + 0.3, 0.15); }
      }
      if (D.target) { const p = D.target.worldPos(); D.aim(p.x, p.z - (D.target === D.targets[1] ? 1.25 : 0.9)); }
      L.hand.heightOff = -1.0;
      const ready = t >= 0 && t >= D.swingAt && L.hand.swingT < 0 && (D.swungFor !== D.target || t - D.swungAt > 0.75);
      if (ready && !D.keys.has('Space')) { D.use(true); D.swungFor = D.target; D.swungAt = t; } else D.use(false);
    },
    after(D, t) {
      const n = D.L().counters.kills;
      if (n > D.kills) { D.kills = n; D.kick(0.14); D.log.push(`[dir] bugs: kill ${n} t=${t.toFixed(2)}`); }
    },
    cam(D, t) {
      const V = D.V;
      const k = D.E.smooth(D.clamp(t / 2.2, 0, 1));
      return { pos: new V(-0.6 + k * 0.6, 6.0 - k * 0.4, 4.8 - k * 0.4), look: new V(1.5, 1.7, -0.1), fov: 40 - k * 5, roll: -0.05 };
    },
  };

  // ================================================================ 6. eyeball yank
  S.eye = {
    dur: 1.9, pre: 0.6,
    setup(D) {
      D.start(base('b3', {}));
      D.eye = D.organ('eyeL');
      const p = D.eye.worldPos();
      D.handTo([p.x + 0.6, 4.2, p.z + 0.8]);
      D.aim(p.x, p.z);
    },
    frame(D, t) {
      const h = D.L().hand, p0 = D.eye.slot ? D.eye.slot.pos : D.eye.worldPos();
      if (t < 0.15) { D.aim(p0.x, p0.z); h.heightOff = 0; D.grip(false); return; }
      D.grip(true);
      h.heightOff = D.clamp((t - 0.2) * 2.4, 0, 2.0);
      D.aim(-4.28, -0.46 - D.clamp(t - 0.15, 0, 1) * 0.3);
    },
    after(D, t) {
      const alive = D.eye.vessels.filter((v) => v.alive).length;
      if (D.lastAlive !== undefined && alive < D.lastAlive) { D.kick(0.15); const L = D.L(); L.fx.spurt(new D.V(-4.3, 2.4, -0.45), L.patient.colors.blood, 20, 1.1); L.cam.shake(0.3); D.log.push(`[dir] eye: snap t=${t.toFixed(2)}`); }
      D.lastAlive = alive;
    },
    cam(D, t) {
      const V = D.V;
      const k = D.E.smooth(D.clamp(t / 1.9, 0, 1));
      const ep = D.eye.worldPos();
      const ly = D.clamp(ep.y, 2.4, 4.4);
      if (D.ly === undefined) D.ly = ly; D.ly += (ly - D.ly) * 0.15;
      return { pos: new V(-3.0 - k * 0.3, 3.3 + D.ly * 0.1, 5.8 - k * 0.8), look: new V(-4.3, 2.4 + D.ly * 0.3, -0.4), fov: 36 - k * 6, roll: -0.03 };
    },
  };

  // ================================================================ 7. new heart in -> SPEEDY SWAP -> success -> results
  S.swap = {
    dur: 5.0, pre: 1.6,
    setup(D) {
      const L = D.start(base('a1', { lids: [], open: true, ribs: false, bleedMul: 0.2, minBlood: 60, props: [] }));
      // old heart already out (binned off-screen during the pre-roll)
      const old = D.organ('heart');
      old.unpin();
      for (const v of old.vessels) v.snap(false);
      const B = L.layout.bin;
      old.body.position.set(B.x, B.rim + 1.2, B.z); old.body.previousPosition.copy(old.body.position); old.body.velocity.set(0, -2, 0);
      D.newHeart = D.ent((e) => e.kind === 'organ' && e.cond === 'new');
      D.handTo([-5.6, 4.6, 3.2]);
      L.hand.attachFree(D.newHeart, true);
      D.aim(-5.2, 3.0);
    },
    frame(D, t) {
      const L = D.L(), h = L.hand;
      if (t < 0) { D.grip(true); D.aim(-5.2, 3.0); h.heightOff = 1.2; return; }
      if (t < 0.75) {
        D.grip(true);
        const k = D.E.smooth(D.clamp(t / 0.7, 0, 1));
        D.aim(-5.2 + k * 3.8, 3.0 - k * 3.0);
        h.heightOff = 1.2 - k * 1.2;
        D.press(t > 0.55);
      } else { D.grip(false); D.press(false); D.aim(1.5, 2.5); h.heightOff = 1.5; }
      if (t > 0.3 && !D.speedy) { L.removedAt.heart = L.elapsed - 3; D.speedy = true; }
    },
    after(D, t) {
      const L = D.L();
      if (D.newHeart.connected && !D.conn) { D.conn = true; D.kick(0.15); D.log.push(`[dir] swap: connected t=${t.toFixed(2)}`); }
      if (L.ended && !D.endT) { D.endT = t; D.log.push(`[dir] swap: success t=${t.toFixed(2)}`); }
      if (D.g.state === 'results' && !D.resT) { D.resT = t; D.log.push(`[dir] swap: results t=${t.toFixed(2)}`); }
    },
    cam(D, t) {
      const V = D.V;
      const k = D.E.smooth(D.clamp(t / 0.9, 0, 1));
      const k2 = D.E.smooth(D.clamp((t - 1.0) / 2.0, 0, 1));
      const pos = new V(-3.6 + k * 2.4, 7.4 - k * 0.8 + k2 * 1.6, 7.4 - k * 1.0 + k2 * 1.4);
      const look = new V(-3.4 + k * 2.0, 2.0, 0.8 - k * 0.6);
      return { pos, look, fov: 42 - k * 4 + k2 * 4 };
    },
  };

  // ================================================================ 8. laser scalpel burns through ribs (night shift)
  S.laser = {
    dur: 2.4, pre: 0.6,
    setup(D) {
      const L = D.start(base('c3', { lids: [], open: true, ribs: true, tools: ['laser', 'scalpel', 'hammer'], modifiers: { night: true }, bleedMul: 0.4, minBlood: 40 }));
      D.handTo([-2.6, 4.6, 2.4]);
      L.hand.attachTool(D.tool('laser'));
      D.zOff = 1.2;
      D.aim(-2.6, D.zOff);
      D.broken = 0;
    },
    frame(D, t) {
      D.grip(true);
      // burn through one rib, then the next (each needs ~0.7s under the beam)
      const ribs = D.L().patient.ribs;
      const tgt = ribs.find((r) => !r.broken) || ribs[ribs.length - 1];
      if (D.cur !== tgt) { D.cur = tgt; D.ax = D.ax === undefined ? tgt.x - 0.1 : D.ax; }
      D.ax += ((tgt.x - 0.1) - D.ax) * 0.35;
      D.aim(D.ax + Math.sin(t * 13) * 0.06, D.zOff + Math.sin(t * 7) * 0.2);
      D.use(t > -0.45);
    },
    after(D, t) {
      const n = D.L().stats.ribs;
      if (n > D.broken) { D.broken = n; D.kick(0.1); D.log.push(`[dir] laser: rib ${n} t=${t.toFixed(2)}`); }
    },
    cam(D, t) {
      const V = D.V;
      const k = D.E.smooth(D.clamp(t / 2.1, 0, 1));
      return { pos: new V(-0.4 - k * 0.8, 5.0 - k * 0.3, -5.4 + k * 0.6), look: new V(-2.1 + k * 0.5, 2.3, 0.4), fov: 38 - k * 5, roll: -0.04 };
    },
  };

  window.__SHOTS = S;
})();
