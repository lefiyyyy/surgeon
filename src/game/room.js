import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toon, basic, canvas, texFromCanvas, tileTexture, stripeTexture, brushedTexture, noiseTexture } from '../gfx/materials.js';
import { mesh } from '../gfx/models.js';
import { rand, clamp } from '../core/util.js';

export const THEMES = {
  standard: { name: 'St. Wobbly Standard', price: 0, wall: '#2f6b66', grout: '#1b3c39', floorA: '#cfe7da', floorB: '#9cc7b4', sheet: ['#3e8f7f', '#357b6e'], sky: 0xbfe6ff, ground: 0x5a3c4a, lamp: 0xfff1d6, fog: 0x10201f, accent: 0xffcc4d, mattress: 0x2a9d8f },
  retro: { name: 'Groovy \'70s', price: 600, wall: '#d98e4a', grout: '#7a4a24', floorA: '#f2e2c4', floorB: '#8f5b3a', sheet: ['#e0b04a', '#c99634'], sky: 0xffe0b0, ground: 0x6a3a2a, lamp: 0xffe2b0, fog: 0x2a160c, accent: 0xff7a3d, mattress: 0xb5562e },
  neon: { name: 'Neon Night Shift', price: 1500, wall: '#2b2350', grout: '#140f2a', floorA: '#2a2f45', floorB: '#1a1d30', sheet: ['#ff3df2', '#c72fbf'], sky: 0x9f7bff, ground: 0x200a30, lamp: 0xd8f6ff, fog: 0x0a0716, accent: 0x3dfcff, mattress: 0x3d2f8f },
  haunted: { name: 'Haunted Ward', price: 2000, wall: '#3d4a3a', grout: '#1c241b', floorA: '#6a6a5e', floorB: '#4a4a40', sheet: ['#7a6a8f', '#655878'], sky: 0x9fb8a0, ground: 0x2a1a2a, lamp: 0xd9ffd0, fog: 0x0b100b, accent: 0x9aff6a, mattress: 0x4b3f5a, flicker: true },
};

export const LAYOUT = {
  get bins() { return [this.bin, this.bin2]; },
  table: { x0: -7.2, x1: 8.6, z0: -3.1, z1: 3.1, top: 0 },
  tray: { x0: 2.6, x1: 9.6, z0: 3.75, z1: 6.25, top: 0.6 },
  cooler: { x0: -9.9, x1: -6.3, z0: 3.4, z1: 6.3, floor: -0.2, rim: 1.1 },
  bin: { x: 11.6, z: 0.4, r: 1.55, rim: 0.5, bottom: -4.2 },
  bin2: { x: -12.4, z: -1.2, r: 1.3, rim: 0.2, bottom: -4.2 },
  mayo: { x0: -9.6, x1: -3.6, z0: -6.4, z1: -4.2, top: 1.0 },
  floorY: -9,
};

export class Room {
  constructor(scene, physics) {
    this.scene = scene;
    this.ph = physics;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.theme = THEMES.standard;
    this.ekg = new Float32Array(200);
    this.ekgI = 0; this.ekgPhase = 0;
    this.incidentTime = 0;
    this.galleryFolk = [];
    this.flicker = 0;
    this.build();
  }

  build() {
    const L = LAYOUT;
    const th = this.theme;
    const G = this.group;
    // --- lights ---
    this.hemi = new THREE.HemisphereLight(th.sky, th.ground, 0.5);
    this.scene.add(this.hemi);
    this.spot = new THREE.SpotLight(th.lamp, 2.5, 0, 0.62, 0.65, 0);
    this.spot.position.set(1.5, 24, 4);
    this.spot.target.position.set(0, 0, 0.5);
    this.spot.castShadow = true;
    this.spot.shadow.mapSize.set(1024, 1024);
    this.spot.shadow.camera.near = 8; this.spot.shadow.camera.far = 40;
    this.spot.shadow.bias = -0.0008; this.spot.shadow.normalBias = 0.03;
    this.scene.add(this.spot, this.spot.target);
    this.fill = new THREE.DirectionalLight(0x9fd0ff, 0.3); this.fill.position.set(-8, 10, 14); this.scene.add(this.fill);
    this.rim = new THREE.DirectionalLight(0xff9ad5, 0.35); this.rim.position.set(6, 8, -14); this.scene.add(this.rim);
    this.monLight = new THREE.PointLight(0x5fe0b7, 1.2, 14, 1.5); this.monLight.position.set(-6.5, 5.5, -5.5); this.scene.add(this.monLight);
    this.redLight = new THREE.PointLight(0xff2a2a, 0, 40, 1); this.redLight.position.set(0, 12, -4); this.scene.add(this.redLight);

    // --- floor / walls ---
    this.floorTex = texFromCanvas(tileTexture(th.floorA, '#6a8a7f', 512, 4, { checker: th.floorB }), { repeat: [10, 10] });
    this.wallTex = texFromCanvas(tileTexture(th.wall, th.grout, 512, 6), { repeat: [10, 4] });
    this.floor = mesh(new THREE.PlaneGeometry(60, 60), toon(0xffffff, { map: this.floorTex, rim: 0 }), { cast: false });
    this.floor.rotation.x = -Math.PI / 2; this.floor.position.y = L.floorY; G.add(this.floor);
    this.wallMat = toon(0xffffff, { map: this.wallTex, rim: 0 });
    const back = mesh(new THREE.PlaneGeometry(60, 34), this.wallMat, { cast: false }); back.position.set(0, 8, -13.2); G.add(back);
    for (const s of [-1, 1]) { const w = mesh(new THREE.PlaneGeometry(40, 34), this.wallMat, { cast: false }); w.position.set(s * 25, 8, 6); w.rotation.y = -s * Math.PI / 2; G.add(w); }
    const base = mesh(new THREE.BoxGeometry(60, 1.2, 0.4), toon(0x1d1424)); base.position.set(0, L.floorY + 0.6, -13); G.add(base);
    // physics: floor + walls
    this.ph.staticBox(40, 1, 40, 0, L.floorY - 1, 0);
    this.ph.staticBox(40, 20, 1, 0, 8, -14.2);
    this.ph.staticBox(1, 20, 40, -26, 8, 0); this.ph.staticBox(1, 20, 40, 26, 8, 0);
    this.ph.staticBox(40, 20, 1, 0, 8, 16);

    // --- operating table ---
    const tw = L.table.x1 - L.table.x0, td = L.table.z1 - L.table.z0, tcx = (L.table.x0 + L.table.x1) / 2;
    this.mattressMat = toon(th.mattress, { rim: 0.3, spec: 0.15 });
    const pad = mesh(new RoundedBoxGeometry(tw, 0.6, td, 3, 0.22), this.mattressMat); pad.position.set(tcx, -0.3, 0); G.add(pad);
    const steel = toon(0xc9d3d6, { spec: 0.7, specPow: 20, map: texFromCanvas(brushedTexture()) });
    const frame = mesh(new RoundedBoxGeometry(tw + 0.4, 0.5, td + 0.4, 2, 0.15), steel); frame.position.set(tcx, -0.85, 0); G.add(frame);
    const col = mesh(new THREE.CylinderGeometry(1.0, 1.4, 7.5, 16), steel); col.position.set(tcx, L.floorY + 3.8, 0); G.add(col);
    const foot = mesh(new RoundedBoxGeometry(8, 0.6, 4, 2, 0.2), toon(0x8a979c)); foot.position.set(tcx, L.floorY + 0.3, 0); G.add(foot);
    this.ph.staticBox(tw / 2, 0.5, td / 2, tcx, -0.5, 0);

    // --- instrument cart / tray ---
    const T = L.tray; const trw = T.x1 - T.x0, trd = T.z1 - T.z0, trx = (T.x0 + T.x1) / 2, trz = (T.z0 + T.z1) / 2;
    const tray = mesh(new RoundedBoxGeometry(trw, 0.3, trd, 2, 0.1), steel); tray.position.set(trx, T.top - 0.15, trz); G.add(tray);
    const towel = mesh(new THREE.PlaneGeometry(trw - 0.5, trd - 0.4), toon(0x7fd1c7, { map: texFromCanvas(stripeTexture('#89d6cc', '#7cc9bf', 16)), rim: 0 }), { cast: false });
    towel.rotation.x = -Math.PI / 2; towel.position.set(trx, T.top + 0.01, trz); G.add(towel);
    for (const [hx, hz, x, z] of [[trw / 2, 0.1, trx, T.z0], [trw / 2, 0.1, trx, T.z1], [0.1, trd / 2, T.x0, trz], [0.1, trd / 2, T.x1, trz]]) {
      const r = mesh(new THREE.BoxGeometry(hx * 2, 0.35, hz * 2), steel); r.position.set(x, T.top + 0.05, z); G.add(r);
      this.ph.staticBox(hx, 0.2, hz, x, T.top + 0.05, z);
    }
    this.ph.staticBox(trw / 2, 0.15, trd / 2, trx, T.top - 0.15, trz);
    for (const [x, z] of [[T.x0 + 0.4, T.z0 + 0.4], [T.x1 - 0.4, T.z0 + 0.4], [T.x0 + 0.4, T.z1 - 0.4], [T.x1 - 0.4, T.z1 - 0.4]]) {
      const leg = mesh(new THREE.CylinderGeometry(0.12, 0.12, 9.6, 8), steel); leg.position.set(x, T.top - 4.8, z); G.add(leg);
    }

    // --- organ cooler ---
    const C = L.cooler; const cw = C.x1 - C.x0, cd = C.z1 - C.z0, ccx = (C.x0 + C.x1) / 2, ccz = (C.z0 + C.z1) / 2;
    const white = toon(0xf6f3ea, { spec: 0.3 }), blue = toon(0x3a86c8, { spec: 0.3 });
    const wallT = 0.25, h = C.rim - (C.floor - 0.3);
    const cy = (C.rim + C.floor - 0.3) / 2;
    for (const [hx, hz, x, z] of [[cw / 2, wallT / 2, ccx, C.z0], [cw / 2, wallT / 2, ccx, C.z1], [wallT / 2, cd / 2, C.x0, ccz], [wallT / 2, cd / 2, C.x1, ccz]]) {
      const w = mesh(new RoundedBoxGeometry(hx * 2, h, hz * 2, 2, 0.08), white); w.position.set(x, cy, z); G.add(w);
      this.ph.staticBox(hx, h / 2, hz, x, cy, z);
    }
    const stripe = mesh(new THREE.BoxGeometry(cw + 0.06, 0.35, cd + 0.06), blue); stripe.position.set(ccx, C.rim - 0.4, ccz); G.add(stripe);
    const cfloor = mesh(new THREE.BoxGeometry(cw, 0.3, cd), toon(0xbfe9ff)); cfloor.position.set(ccx, C.floor - 0.15, ccz); G.add(cfloor);
    this.ph.staticBox(cw / 2, 0.15, cd / 2, ccx, C.floor - 0.15, ccz);
    const lid = mesh(new RoundedBoxGeometry(cw, 0.3, cd, 2, 0.1), blue); lid.position.set(ccx, C.rim + cd / 2 - 0.1, C.z0 - 0.1); lid.rotation.x = -Math.PI / 2 + 0.25; G.add(lid);
    // ice cubes
    const ice = toon(0xd9f6ff, { transparent: true, opacity: 0.75, spec: 1, rim: 0.8 });
    for (let i = 0; i < 26; i++) { const c = mesh(new RoundedBoxGeometry(0.4, 0.4, 0.4, 1, 0.08), ice, { cast: false }); c.position.set(rand(C.x0 + 0.4, C.x1 - 0.4), C.floor + rand(0, 0.15), rand(C.z0 + 0.4, C.z1 - 0.4)); c.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3)); G.add(c); }
    const cstand = mesh(new THREE.BoxGeometry(cw - 0.4, 8.4, cd - 0.4), toon(0x5a6b70)); cstand.position.set(ccx, L.floorY + 4.2 - 0.1, ccz); G.add(cstand);
    const label = mesh(new THREE.PlaneGeometry(2.4, 0.7), basic(0xffffff, { map: texFromCanvas(this.labelCanvas('ORGANS · FRAGILE', '#ff5d5d')) })); label.position.set(ccx, C.rim - 0.4, C.z1 + 0.14); G.add(label);

    // --- biohazard bins ---
    for (const B of [L.bin, L.bin2]) this.buildBin(B);
    // --- Mayo stand (instrument table by the head) ---
    const M = L.mayo; const mw = M.x1 - M.x0, md = M.z1 - M.z0, mx = (M.x0 + M.x1) / 2, mz = (M.z0 + M.z1) / 2;
    const mtray = mesh(new RoundedBoxGeometry(mw, 0.24, md, 2, 0.08), steel); mtray.position.set(mx, M.top - 0.12, mz); G.add(mtray);
    const mtow = mesh(new THREE.PlaneGeometry(mw - 0.4, md - 0.3), toon(0x7fd1c7, { map: texFromCanvas(stripeTexture('#89d6cc', '#7cc9bf', 16)), rim: 0 }), { cast: false });
    mtow.rotation.x = -Math.PI / 2; mtow.position.set(mx, M.top + 0.01, mz); G.add(mtow);
    this.ph.staticBox(mw / 2, 0.12, md / 2, mx, M.top - 0.12, mz);
    for (const [hx, hz, x, z] of [[mw / 2, 0.08, mx, M.z0], [mw / 2, 0.08, mx, M.z1], [0.08, md / 2, M.x0, mz], [0.08, md / 2, M.x1, mz]]) {
      const r = mesh(new THREE.BoxGeometry(hx * 2, 0.3, hz * 2), steel); r.position.set(x, M.top + 0.05, z); G.add(r);
      this.ph.staticBox(hx, 0.18, hz, x, M.top + 0.05, z);
    }
    const mpole = mesh(new THREE.CylinderGeometry(0.18, 0.18, 9.8, 8), steel); mpole.position.set(mx, L.floorY + 4.9, mz); G.add(mpole);

    // --- IV stand ---
    const pole = mesh(new THREE.CylinderGeometry(0.08, 0.08, 19, 8), steel); pole.position.set(-9.5, L.floorY + 9.5, -4.2); G.add(pole);
    const bag = mesh(new RoundedBoxGeometry(1.2, 1.7, 0.4, 2, 0.2), toon(0xff4d6a, { transparent: true, opacity: 0.85, spec: 0.8 })); bag.position.set(-9.5, 8.6, -4.2); G.add(bag);
    this.ivBag = bag;
    const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-9.5, 7.7, -4.2), new THREE.Vector3(-8.6, 4, -3.4), new THREE.Vector3(-7.4, 1.2, -2.6), new THREE.Vector3(-4.6, 0.6, -2.7)]), 24, 0.05, 5);
    G.add(mesh(tube, toon(0xe9f6f7, { transparent: true, opacity: 0.6 }), { cast: false }));

    // --- vitals monitor (live canvas) ---
    this.monCanvas = canvas(320, 220);
    this.monTex = texFromCanvas(this.monCanvas);
    const mon = new THREE.Group();
    const housing = mesh(new RoundedBoxGeometry(4.6, 3.4, 1.2, 2, 0.25), toon(0xe8e2d4, { spec: 0.3 })); mon.add(housing);
    const scr = mesh(new THREE.PlaneGeometry(3.9, 2.7), basic(0xffffff, { map: this.monTex })); scr.position.z = 0.61; mon.add(scr);
    const arm = mesh(new THREE.CylinderGeometry(0.15, 0.15, 6, 8), steel); arm.position.set(0, -4.5, -0.3); mon.add(arm);
    mon.position.set(-7.2, 7.2, -7.5); mon.rotation.set(-0.25, 0.4, 0);
    G.add(mon);
    this.monitor = mon;

    // --- "seconds since last incident" board ---
    this.boardCanvas = canvas(512, 160);
    this.boardTex = texFromCanvas(this.boardCanvas);
    const board = mesh(new THREE.PlaneGeometry(8, 2.5), basic(0xffffff, { map: this.boardTex })); board.position.set(7.5, 11.2, -13.1); G.add(board);
    const bframe = mesh(new RoundedBoxGeometry(8.4, 2.9, 0.2, 2, 0.08), toon(0x1d1424)); bframe.position.set(7.5, 11.2, -13.2); G.add(bframe);

    // --- gallery window with spectators ---
    const win = mesh(new THREE.PlaneGeometry(11, 4.2), toon(0x183a46, { glow: 0.25, spec: 0.6 })); win.position.set(-6.5, 10.6, -13.1); G.add(win);
    const wframe = mesh(new RoundedBoxGeometry(11.6, 4.8, 0.3, 2, 0.1), toon(0xe8e2d4)); wframe.position.set(-6.5, 10.6, -13.25); G.add(wframe);
    const silMat = toon(0x0d1b22, { rim: 0.8, rimColor: 0x5fe0b7 });
    for (let i = 0; i < 6; i++) {
      const p = new THREE.Group();
      const body = mesh(new THREE.CapsuleGeometry(0.7, 0.8, 4, 8), silMat, { cast: false }); body.position.y = -1.2; p.add(body);
      const head = mesh(new THREE.SphereGeometry(0.55, 12, 10), silMat, { cast: false }); head.position.y = 0.2; p.add(head);
      const cap = mesh(new THREE.SphereGeometry(0.58, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), toon(0x2a6f64, { rim: 0.6 }), { cast: false }); cap.position.y = 0.3; p.add(cap);
      p.position.set(-11 + i * 1.8 + rand(-0.2, 0.2), 9.6, -13.05);
      p.scale.setScalar(rand(0.85, 1.05));
      p.userData = { base: p.position.y, vy: 0, off: 0, mood: 0 };
      G.add(p);
      this.galleryFolk.push(p);
    }
    const sill = mesh(new THREE.BoxGeometry(11.6, 0.4, 0.8), toon(0xe8e2d4)); sill.position.set(-6.5, 8.3, -12.9); G.add(sill);

    // --- shelves with specimen jars ---
    const shelf = toon(0x8a5b3a);
    for (const y of [3, 6]) { const s = mesh(new THREE.BoxGeometry(6, 0.25, 1.6), shelf); s.position.set(16.5, y, -12.4); G.add(s); }
    const jarCols = [0x9fe0b0, 0xffd1a0, 0xd0b0ff, 0xa0e0ff, 0xffa0b0];
    for (let i = 0; i < 7; i++) {
      const y = i < 4 ? 3.12 : 6.12; const x = 14.2 + (i % 4) * 1.5;
      const jar = mesh(new THREE.CylinderGeometry(0.5, 0.5, 1.4, 12), toon(jarCols[i % 5], { transparent: true, opacity: 0.7, spec: 1, rim: 0.7 })); jar.position.set(x, y + 0.7, -12.3); G.add(jar);
      const lidj = mesh(new THREE.CylinderGeometry(0.52, 0.52, 0.2, 12), toon(0x2b2f38)); lidj.position.set(x, y + 1.5, -12.3); G.add(lidj);
      const blobm = mesh(new THREE.SphereGeometry(0.28, 10, 8), toon(0xd96a7a)); blobm.scale.set(1, 0.8, 1.2); blobm.position.set(x, y + 0.6, -12.3); G.add(blobm);
    }
    // poster
    const poster = mesh(new THREE.PlaneGeometry(3.2, 4.2), basic(0xffffff, { map: texFromCanvas(this.posterCanvas()) })); poster.position.set(17, 10.5, -13.1); G.add(poster);
    // decorative surgical lamp head
    const lampG = new THREE.Group();
    const lh = mesh(new THREE.CylinderGeometry(2.6, 3.0, 0.9, 24), toon(0xe8e2d4, { spec: 0.4 })); lampG.add(lh);
    const bulbs = mesh(new THREE.CircleGeometry(2.4, 24), toon(0xfff6d8, { glow: 1.4, emissive: 0xfff1c8, emissiveIntensity: 0.6 })); bulbs.rotation.x = Math.PI / 2; bulbs.position.y = -0.46; lampG.add(bulbs);
    const larm = mesh(new THREE.CylinderGeometry(0.25, 0.25, 8, 8), steel); larm.position.set(0, 4.3, 0); lampG.add(larm);
    lampG.position.set(6.5, 15.5, -9); lampG.rotation.set(0.5, 0, 0.35);
    G.add(lampG);
    this.lampBulbs = bulbs;

    this.buildEquipment(steel);
    this.applyTheme(this.theme);
  }

  buildEquipment(steel) {
    const G = this.group, L = LAYOUT;
    // two-tone wall: painted upper wall above the tiled wainscot
    this.paintMat = toon(0xdfe9e4, { rough: 0.9, rim: 0 });
    const paint = mesh(new THREE.PlaneGeometry(60, 22), this.paintMat, { cast: false }); paint.position.set(0, 16.2, -13.17); G.add(paint);
    const trim = mesh(new THREE.BoxGeometry(60, 0.35, 0.3), toon(0xb9c8c2, { rough: 0.6 })); trim.position.set(0, 5.2, -13.05); G.add(trim);
    // anesthesia machine with breathing bellows
    const am = new THREE.Group(); am.position.set(-12.9, L.floorY, -6.6); G.add(am);
    const body = mesh(new RoundedBoxGeometry(3.0, 12.5, 2.4, 3, 0.25), toon(0xe9ece8, { rough: 0.5 })); body.position.y = 6.25; am.add(body);
    const panel = mesh(new RoundedBoxGeometry(2.4, 2.2, 0.2, 2, 0.08), toon(0x253038, { rough: 0.3 })); panel.position.set(0, 9.6, 1.25); am.add(panel);
    const scr = mesh(new THREE.PlaneGeometry(2.0, 1.6), basic(0x9ff0c8)); scr.position.set(0, 9.6, 1.36); am.add(scr);
    for (let i = 0; i < 4; i++) { const k = mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.18, 14), toon([0x3a86c8, 0x5fe0b7, 0xffcc4d, 0xff5d5d][i], { rough: 0.35 })); k.rotation.x = Math.PI / 2; k.position.set(-0.9 + i * 0.6, 7.8, 1.25); am.add(k); }
    const flowTube = mesh(new THREE.CylinderGeometry(0.12, 0.12, 1.6, 10), toon(0xdff6ff, { transparent: true, opacity: 0.55, rough: 0.1 })); flowTube.position.set(1.15, 8.4, 1.25); am.add(flowTube);
    const bellowsBase = mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.2, 18), steel); bellowsBase.position.y = 12.6; am.add(bellowsBase);
    this.bellows = new THREE.Group(); this.bellows.position.y = 12.7; am.add(this.bellows);
    for (let i = 0; i < 6; i++) { const r = mesh(new THREE.TorusGeometry(0.55, 0.1, 6, 18), toon(0x5a7a8c, { rough: 0.4 })); r.rotation.x = Math.PI / 2; r.position.y = 0.15 + i * 0.22; this.bellows.add(r); }
    const dome = mesh(new THREE.CylinderGeometry(0.85, 0.85, 1.8, 18, 1, true), toon(0xe0f4ff, { transparent: true, opacity: 0.35, rough: 0.05, side: THREE.DoubleSide, depthWrite: false }), { cast: false }); dome.position.y = 13.55; am.add(dome);
    this.anesthesiaPort = new THREE.Vector3(-11.6, 3.6, -5.4);
    // crash cart
    const cart = new THREE.Group(); cart.position.set(15.6, L.floorY, -6.5); G.add(cart);
    const cb = mesh(new RoundedBoxGeometry(3.6, 8.5, 2.6, 2, 0.15), toon(0xd8343f, { rough: 0.45 })); cb.position.y = 4.6; cart.add(cb);
    for (let i = 0; i < 5; i++) { const dr = mesh(new THREE.BoxGeometry(3.2, 0.06, 0.1), toon(0x7a1a22)); dr.position.set(0, 1.6 + i * 1.5, 1.32); cart.add(dr); const hd = mesh(new THREE.BoxGeometry(1.0, 0.15, 0.2), steel); hd.position.set(0, 2.2 + i * 1.5, 1.4); cart.add(hd); }
    const defibBox = mesh(new RoundedBoxGeometry(2.4, 1.2, 1.6, 2, 0.12), toon(0xffcc4d, { rough: 0.4 })); defibBox.position.y = 9.5; cart.add(defibBox);
    // X-ray light box with a chest film
    const xc = canvas(256, 320), x = xc.getContext('2d');
    x.fillStyle = '#0d1418'; x.fillRect(0, 0, 256, 320);
    const gr = x.createRadialGradient(128, 150, 20, 128, 160, 170); gr.addColorStop(0, 'rgba(90,120,140,.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gr; x.fillRect(0, 0, 256, 320);
    x.strokeStyle = 'rgba(220,240,255,.85)'; x.lineCap = 'round';
    x.lineWidth = 10; x.beginPath(); x.moveTo(128, 30); x.lineTo(128, 300); x.stroke();
    x.lineWidth = 6; for (let i = 0; i < 9; i++) { const y = 60 + i * 24; for (const sd of [-1, 1]) { x.beginPath(); x.moveTo(128, y); x.bezierCurveTo(128 + sd * 60, y - 18, 128 + sd * 110, y + 10, 128 + sd * 96, y + 40); x.stroke(); } }
    x.lineWidth = 8; x.beginPath(); x.moveTo(40, 52); x.quadraticCurveTo(128, 30, 216, 52); x.stroke();
    x.fillStyle = 'rgba(220,240,255,.18)'; x.beginPath(); x.ellipse(110, 200, 46, 52, 0.3, 0, 7); x.fill();
    const xr = mesh(new THREE.PlaneGeometry(2.6, 3.25), basic(0xffffff, { map: texFromCanvas(xc) })); xr.position.set(1.3, 10.4, -13.12); G.add(xr);
    const xf = mesh(new RoundedBoxGeometry(3.0, 3.65, 0.2, 2, 0.08), toon(0xdfe9f0, { rough: 0.4, glow: 0.3 })); xf.position.set(1.3, 10.4, -13.25); G.add(xf);
    // wall clock showing the real time
    this.clockCanvas = canvas(200, 200); this.clockTex = texFromCanvas(this.clockCanvas);
    const clock = mesh(new THREE.CircleGeometry(1.15, 32), basic(0xffffff, { map: this.clockTex })); clock.position.set(1.3, 14.3, -13.12); G.add(clock);
    const cr = mesh(new THREE.TorusGeometry(1.18, 0.12, 8, 32), toon(0x2b2f38, { rough: 0.4 })); cr.position.set(1.3, 14.3, -13.1); G.add(cr);
    this.drawClock();
    // second surgical lamp
    const lamp2 = new THREE.Group();
    const lh = mesh(new THREE.CylinderGeometry(2.2, 2.6, 0.8, 24), toon(0xe8e2d4, { rough: 0.4 })); lamp2.add(lh);
    const bl = mesh(new THREE.CircleGeometry(2.0, 24), toon(0xfff6d8, { glow: 1.4, emissive: 0xfff1c8, emissiveIntensity: 0.6 })); bl.rotation.x = Math.PI / 2; bl.position.y = -0.41; lamp2.add(bl);
    const la = mesh(new THREE.CylinderGeometry(0.22, 0.22, 7, 8), steel); la.position.y = 3.8; lamp2.add(la);
    lamp2.position.set(-5.5, 16.2, -9.4); lamp2.rotation.set(0.55, 0, -0.3); G.add(lamp2);
    // sharps container on the wall
    const sharps = mesh(new RoundedBoxGeometry(1.2, 1.4, 0.8, 2, 0.1), toon(0xffcc4d, { rough: 0.5 })); sharps.position.set(12.2, 7.0, -12.8); G.add(sharps);
    const sl = mesh(new RoundedBoxGeometry(1.0, 0.3, 0.7, 2, 0.08), toon(0xd8343f, { rough: 0.5 })); sl.position.set(12.2, 7.8, -12.8); G.add(sl);
  }

  drawClock() {
    const x = this.clockCanvas.getContext('2d'), d = new Date();
    x.fillStyle = '#f6f3ea'; x.fillRect(0, 0, 200, 200);
    x.strokeStyle = '#2b2233'; x.lineCap = 'round';
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; x.lineWidth = i % 3 ? 3 : 6; x.beginPath(); x.moveTo(100 + Math.sin(a) * 78, 100 - Math.cos(a) * 78); x.lineTo(100 + Math.sin(a) * 90, 100 - Math.cos(a) * 90); x.stroke(); }
    const hand = (a, len, w, col) => { x.strokeStyle = col; x.lineWidth = w; x.beginPath(); x.moveTo(100, 100); x.lineTo(100 + Math.sin(a) * len, 100 - Math.cos(a) * len); x.stroke(); };
    const h = d.getHours() % 12 + d.getMinutes() / 60, m = d.getMinutes() + d.getSeconds() / 60;
    hand((h / 12) * Math.PI * 2, 48, 7, '#2b2233'); hand((m / 60) * Math.PI * 2, 70, 5, '#2b2233'); hand((d.getSeconds() / 60) * Math.PI * 2, 76, 2, '#d8343f');
    x.fillStyle = '#d8343f'; x.beginPath(); x.arc(100, 100, 5, 0, 7); x.fill();
    this.clockTex.needsUpdate = true;
  }

  buildBin(B) {
    const L = LAYOUT, G = this.group;
    const bh = B.rim - (L.floorY);
    const binM = mesh(new THREE.CylinderGeometry(B.r, B.r * 0.85, bh, 20, 1, true), toon(0xff5d5d, { side: THREE.DoubleSide, spec: 0.4 })); binM.position.set(B.x, L.floorY + bh / 2, B.z); G.add(binM);
    const rimM = mesh(new THREE.TorusGeometry(B.r, 0.12, 8, 24), toon(0xffcc4d, { spec: 0.6 })); rimM.rotation.x = Math.PI / 2; rimM.position.set(B.x, B.rim, B.z); G.add(rimM);
    const inner = mesh(new THREE.CircleGeometry(B.r * 0.95, 20), toon(0x2b1a22)); inner.rotation.x = -Math.PI / 2; inner.position.set(B.x, B.bottom, B.z); G.add(inner);
    const hz = mesh(new THREE.PlaneGeometry(1.4, 1.4), basic(0xffffff, { transparent: true, map: texFromCanvas(this.biohazardCanvas()) })); hz.position.set(B.x, B.rim - 2.0, B.z + B.r + 0.02); G.add(hz);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      this.ph.staticBox(0.12, bh / 2, B.r * 0.33, B.x + Math.cos(a) * B.r, L.floorY + bh / 2, B.z + Math.sin(a) * B.r, [0, -a, 0]);
    }
    this.ph.staticBox(B.r, 0.2, B.r, B.x, B.bottom - 0.2, B.z);
  }

  labelCanvas(text, color) {
    const c = canvas(512, 150), x = c.getContext('2d');
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, 512, 150);
    x.fillStyle = color; x.font = 'bold 64px "Lilita One", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 256, 78);
    return c;
  }
  biohazardCanvas() {
    const c = canvas(256, 256), x = c.getContext('2d');
    x.fillStyle = '#ffcc4d'; x.beginPath(); x.arc(128, 128, 120, 0, 7); x.fill();
    x.strokeStyle = '#1d1424'; x.lineWidth = 16;
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 - Math.PI / 2; x.beginPath(); x.arc(128 + Math.cos(a) * 38, 128 + Math.sin(a) * 38, 40, 0, 7); x.stroke(); }
    x.beginPath(); x.arc(128, 128, 18, 0, 7); x.fillStyle = '#1d1424'; x.fill();
    x.font = 'bold 30px "Lilita One", sans-serif'; x.textAlign = 'center'; x.fillText('ORGANS', 128, 236);
    return c;
  }
  posterCanvas() {
    const c = canvas(256, 336), x = c.getContext('2d');
    x.fillStyle = '#f6efe1'; x.fillRect(0, 0, 256, 336);
    x.fillStyle = '#ff5d5d'; x.fillRect(0, 0, 256, 70);
    x.fillStyle = '#fff'; x.font = 'bold 34px "Lilita One", sans-serif'; x.textAlign = 'center'; x.fillText('WASH YOUR', 128, 46);
    x.fillStyle = '#2b2233'; x.font = 'bold 70px "Lilita One", sans-serif'; x.fillText('HANDS', 128, 140);
    x.font = '22px "Permanent Marker", sans-serif'; x.fillText('(both of them)', 128, 180);
    x.strokeStyle = '#2b2233'; x.lineWidth = 6; x.beginPath(); x.arc(128, 255, 50, 0, 7); x.stroke();
    x.font = '60px sans-serif'; x.fillText('🧼', 128, 275);
    return c;
  }

  applyTheme(th) {
    this.theme = th;
    this.floorTex.image = tileTexture(th.floorA, '#6a8a7f', 512, 4, { checker: th.floorB }); this.floorTex.needsUpdate = true;
    this.wallTex.image = tileTexture(th.wall, th.grout, 512, 6); this.wallTex.needsUpdate = true;
    this.hemi.color.set(th.sky); this.hemi.groundColor.set(th.ground);
    this.spot.color.set(th.lamp);
    this.mattressMat.color.set(th.mattress);
    if (this.paintMat) this.paintMat.color.set(new THREE.Color(th.wall).lerp(new THREE.Color(0xffffff), 0.72));
    this.scene.fog = new THREE.Fog(th.fog, 30, 70);
    this.scene.background = new THREE.Color(th.fog);
  }

  incident() { this.incidentTime = 0; this.drawBoard(true); }

  drawBoard(reset = false) {
    const x = this.boardCanvas.getContext('2d');
    x.fillStyle = '#1a1420'; x.fillRect(0, 0, 512, 160);
    x.fillStyle = '#f6efe1'; x.font = 'bold 30px "Lilita One", sans-serif'; x.textAlign = 'left'; x.textBaseline = 'middle';
    x.fillText('SECONDS SINCE', 24, 50); x.fillText('LAST INCIDENT', 24, 110);
    const n = Math.floor(this.incidentTime);
    x.fillStyle = reset ? '#ff5d5d' : '#ffcc4d';
    x.fillRect(318, 22, 170, 116);
    x.fillStyle = '#1a1420'; x.font = 'bold 92px "VT323", monospace'; x.textAlign = 'center';
    x.fillText(String(Math.min(999, n)).padStart(3, '0'), 403, 84);
    this.boardTex.needsUpdate = true;
  }

  // vitals: { bpm, blood, arrest, label }
  updateScreens(dt, v) {
    this.incidentTime += dt;
    this._bt = (this._bt || 0) + dt;
    if (this._bt > 0.5) { this._bt = 0; this.drawBoard(); }
    // EKG synth
    const bpm = v ? v.bpm : 0;
    const rate = bpm / 60;
    const steps = Math.max(1, Math.round(dt * 90));
    for (let s = 0; s < steps; s++) {
      this.ekgPhase += (rate / 90);
      const ph = this.ekgPhase % 1;
      let y = 0;
      if (v && !v.arrest && bpm > 0) {
        if (ph < 0.06) y = Math.sin(ph / 0.06 * Math.PI) * 0.12;
        else if (ph > 0.12 && ph < 0.15) y = -0.15;
        else if (ph >= 0.15 && ph < 0.19) y = 1.0 - Math.abs(ph - 0.17) * 40;
        else if (ph >= 0.19 && ph < 0.22) y = -0.3;
        else if (ph > 0.32 && ph < 0.42) y = Math.sin((ph - 0.32) / 0.1 * Math.PI) * 0.22;
      }
      y += (Math.random() - 0.5) * 0.03;
      this.ekg[this.ekgI++ % this.ekg.length] = y;
    }
    this._mt = (this._mt || 0) + dt;
    if (this._mt < 1 / 20) return;
    this._mt = 0;
    const x = this.monCanvas.getContext('2d');
    const W = 320, H = 220;
    x.fillStyle = '#062019'; x.fillRect(0, 0, W, H);
    x.strokeStyle = 'rgba(95,224,183,0.12)'; x.lineWidth = 1;
    for (let i = 0; i < W; i += 20) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, H); x.stroke(); }
    for (let i = 0; i < H; i += 20) { x.beginPath(); x.moveTo(0, i); x.lineTo(W, i); x.stroke(); }
    const col = v && v.blood < 30 ? '#ff5d5d' : '#5fe0b7';
    x.strokeStyle = col; x.lineWidth = 3; x.beginPath();
    const n = this.ekg.length;
    for (let i = 0; i < n; i++) {
      const val = this.ekg[(this.ekgI + i) % n];
      const px = (i / n) * W, py = 95 - val * 60;
      i ? x.lineTo(px, py) : x.moveTo(px, py);
    }
    x.stroke();
    x.fillStyle = col; x.font = '40px "VT323", monospace'; x.textAlign = 'left';
    x.fillText(v ? `♥ ${Math.round(bpm)}` : '♥ --', 12, 196);
    x.fillStyle = '#ffcc4d';
    x.fillText(v ? `${v.label || 'BLD'} ${Math.max(0, Math.round(v.blood))}%` : 'BLD --', 150, 196);
    this.monTex.needsUpdate = true;
  }

  gallery(kind) {
    for (const p of this.galleryFolk) {
      const u = p.userData;
      if (kind === 'cheer') { u.vy = rand(5, 9); u.mood = 1; }
      if (kind === 'gasp') { u.vy = rand(1, 3); u.mood = -1; u.off = -0.5; }
    }
  }

  update(dt, t) {
    if (this.bellows) this.bellows.scale.y = 1 + Math.sin(t * 1.6) * 0.3;
    this._ct = (this._ct || 0) + dt; if (this._ct > 1) { this._ct = 0; this.drawClock(); }
    for (const p of this.galleryFolk) {
      const u = p.userData;
      u.vy -= 30 * dt;
      u.off += u.vy * dt;
      if (u.off < 0) { u.off = 0; u.vy = u.mood > 0 && Math.random() < 0.3 ? rand(3, 6) : 0; if (Math.random() < 0.02) u.mood = 0; }
      p.position.y = u.base + u.off + Math.sin(t * 1.3 + p.position.x) * 0.05;
    }
    if (this.theme.flicker || this.flicker > 0) {
      this.flicker = Math.max(0, this.flicker - dt);
      const f = Math.random() < 0.06 ? 0.3 : 1;
      this.spot.intensity = this.baseSpot * (this.flicker > 0 ? (Math.random() < 0.3 ? 0.05 : 0.4) : f);
    }
  }
  set lampIntensity(v) { this.baseSpot = v; this.spot.intensity = v; }
}
