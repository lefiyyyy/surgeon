import * as THREE from 'three';
import { Patient, SLOT_DEFS, REGIONS, TOP, HEAD } from './patient.js';
import { Organ, Tool, Prop, Stone, Parasite, Debris, Entity, ORGAN_NAMES, TOOL_NAMES } from './items.js';
import { Seam } from './closing.js';
import { Save } from '../core/save.js';
import { LAYOUT } from './room.js';
import { CANNON, G, MASK } from './physics.js';
import { toon, basic } from '../gfx/materials.js';
import { mesh } from '../gfx/models.js';
import { Audio } from '../core/audio.js';
import { Input } from '../core/input.js';
import { bus, rand, clamp, choice, formatTime } from '../core/util.js';

const CAMS = {
  torso: { pos: new THREE.Vector3(0.7, 16.2, 10.8), look: new THREE.Vector3(0.4, -0.4, 1.5) },
  head: { pos: new THREE.Vector3(-4.3, 10.6, 6.2), look: new THREE.Vector3(-4.6, 0.4, -1.1) },
  menu: { pos: new THREE.Vector3(9, 9.5, 12), look: new THREE.Vector3(-1, 1, 0) },
};
export { CAMS };

export class Level {
  constructor(game) {
    this.game = game;
    this.scene = game.scene; this.camera = game.camera; this.renderer = game.renderer;
    this.ph = game.ph; this.room = game.room; this.fx = game.fx; this.cam = game.camRig; this.hand = game.hand;
    this.layout = LAYOUT;
    this.entities = []; this.parasites = []; this.staples = []; this.seams = []; this.bleeders = [];
    this.patient = null; this.def = null;
    this.time = 0; this.elapsed = 0; this.running = false; this.ended = false;
    this.timeScale = 1; this.hitstopT = 0; this.slowT = 0; this.slowScale = 1;
    this.modifiers = {};
    this.upgrades = {};
    this.ray = new THREE.Raycaster();
    this.guide = this.makeGuideArrow();
    this.offs = [];
  }

  makeGuideArrow() {
    const g = new THREE.Group();
    const shaft = mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.6, 8), toon(0xffcc4d, { glow: 0.5, rim: 0.6 }), { cast: false }); shaft.position.y = 0.55; g.add(shaft);
    const head = mesh(new THREE.ConeGeometry(0.32, 0.5, 10), toon(0xffcc4d, { glow: 0.5, rim: 0.6 }), { cast: false }); head.rotation.x = Math.PI; g.add(head);
    g.visible = false; this.scene.add(g);
    return g;
  }

  // Phones: a camera that fills the screen with the operating area (landscape or portrait).
  // Portrait looks along the patient (head at the top), so the long body fits the tall screen.
  touchView() {
    const kind = this.def && this.def.camera === 'head' ? 'head' : 'torso';
    const B = kind === 'head'
      ? { x0: -13.4, x1: -2.2, y0: 0, y1: 2.9, z0: -6.5, z1: 1.9 }
      : { x0: -10.0, x1: 13.1, y0: 0, y1: 2.6, z0: -3.0, z1: 6.3 };
    return this.fitTouch(B, kind);
  }
  // close-up of the operating area, used while a tool is over the patient
  touchFocusView() {
    const kind = this.def && this.def.camera === 'head' ? 'head' : 'torso';
    const B = kind === 'head' ? { x0: -6.7, x1: -3.1, y0: 0.4, y1: 3.4, z0: -1.9, z1: 1.9 } : { x0: -3.1, x1: 3.1, y0: 0.6, y1: 2.8, z0: -2.5, z1: 2.5 };
    return this.fitTouch(B, kind);
  }
  fitTouch(B, kind) {
    const cam = this.camera, portrait = cam.aspect < 1;
    const base = CAMS[kind];
    const d = base.pos.clone().sub(base.look).normalize();
    // portrait: look along the patient from the feet, steep (near top-down) so a finger move means
    // the same distance everywhere on the tall screen
    const el = (72 * Math.PI) / 180;
    const dir = portrait ? new THREE.Vector3(Math.cos(el), Math.sin(el), 0) : d;
    const h = Math.max(1, (this.game.renderer && this.game.renderer.canvas && this.game.renderer.canvas.clientHeight) || innerHeight);
    const px = (n) => (2 * n) / h;
    // keep clear of the tutorial banner (top) and the score / USE button (bottom)
    const m = { x: 0.97, top: 1 - px(portrait ? 92 : 64), bottom: -1 + px(portrait ? 96 : 34) };
    return this.cam.fit(B, dir, cam.aspect, cam.fov, m);
  }
  applyTouchView(instant) {
    if (!this.def) return;
    this.tv = { full: this.touchView(), focus: this.touchFocusView() };
    this.focusK = 0;
    this.cam.setPreset(this.tv.full, instant);
    this.cam.zoomTarget = 0;
    // fingers point "up the screen" in both orientations
    this.hand.baseYaw = this.camera.aspect < 1 ? Math.PI / 2 : 0;
    this.hand.yaw = this.hand.baseYaw;
  }

  // phones: zoom in while a tool is over the patient (precise cuts), back out when you leave
  updateTouchCamera(dt) {
    if (!this.tv) return;
    const h = this.hand, tool = h.heldTool;
    const head = this.def.camera === 'head';
    const p = h.pos;
    const inside = (m) => (head ? Math.abs(p.x + 4.9) < 1.9 + m && Math.abs(p.z) < 1.9 + m : Math.abs(p.x) < 3.1 + m && Math.abs(p.z) < 2.5 + m);
    const want = tool && Input.grip && inside(this.focusK > 0.5 ? 1.6 : 0.2) ? 1 : 0;
    this.focusK = clamp(this.focusK + (want ? dt * 2.2 : -dt * 2.6), 0, 1);
    const k = this.focusK * this.focusK * (3 - 2 * this.focusK);
    const F = this.tv.full, Z = this.tv.focus;
    this.cam.basePos.copy(F.pos).lerp(Z.pos, k);
    this.cam.baseLook.copy(F.look).lerp(Z.look, k);
  }

  // ---------------- closing up ----------------
  startClosing() {
    this.closing = true;
    const P = this.patient;
    const opened = Object.values(P.lids).filter((l) => !l.sealed && l.state !== 'closed' && l.restMatrix);
    // where fresh bleeders can open up: on the organs you worked on
    const spots = [];
    for (const l of opened) {
      if (l.id === 'skull') { spots.push(new THREE.Vector3(HEAD.x - 0.5, HEAD.y + 0.85, rand(-0.4, 0.4))); continue; }
      const R = REGIONS[l.id === 'belly' ? 'belly' : 'chest'];
      for (const s of Object.values(P.slots)) {
        if (!s.occupant || s.empty || s.pos.x < R.x0 || s.pos.x > R.x1 || s.pos.z < R.z0 || s.pos.z > R.z1) continue;
        const o = s.occupant;
        spots.push(s.pos.clone().add(new THREE.Vector3(rand(-0.35, 0.35), (o.radius || 0.6) * 0.75, rand(-0.35, 0.35))));
      }
    }
    if (this.def.eyeOp) for (const id of ['eyeL', 'eyeR']) if (P.slots[id]) spots.push(P.slots[id].pos.clone().add(new THREE.Vector3(0, 0.15, 0)));
    const ward = Math.max(0, this.def.ward ?? 0);
    const want = clamp(this.def.bleeders ?? 1 + ward, 1, 3);
    this.bleeders = P.wounds.filter((w) => w.life === Infinity && !w.stapled && w.kind !== 'incision');
    for (let i = 0; i < want && spots.length; i++) {
      const p = spots.splice(Math.floor(Math.random() * spots.length), 1)[0];
      this.bleeders.push(P.addWound(p, P.kind === 'robot' ? 0.25 : 0.35, Infinity, 'burst'));
      this.fx.spurt(p, P.colors.blood, 18, 1.1);
    }
    if (this.bleeders.length) this.objectives.push({ id: 'bleed', kind: 'bleed', text: P.kind === 'robot' ? 'Staple every oil leak' : 'Staple every bleeding spot', count: this.bleeders.length, prog: 0, done: false });
    for (const l of opened) {
      const s = new Seam(this, l);
      this.seams.push(s);
      const text = l.id === 'plate' ? 'Screw the plate back on' : l.id === 'skull' ? 'Sew the scalp shut' : `Sew the ${l.id === 'belly' ? 'belly' : 'chest'} shut`;
      this.objectives.push({ id: `sew_${l.id}`, kind: 'sew', seam: s, text, count: s.pts.length, prog: 0, done: false });
    }
    if (!this.bleeders.length) for (const s of this.seams) s.activate();
    if (this.bleeders.length || this.seams.length) {
      this.game.ui && this.game.ui.alert(this.seams.length ? 'CLOSE UP! Stop the bleeding, then sew the patient shut' : 'ALMOST DONE! Stop the bleeding', 'good');
      Audio.play('ding', { pitch: 0.8 });
    }
  }

  // ---------------- teaching every new task (NEW TASK banner + arrow) ----------------
  coachDefs() {
    if (this._coachDefs) return this._coachDefs;
    const P = () => this.patient, h = this.hand;
    const held = (t) => h.heldTool && h.heldTool.type === t;
    const toolThen = (types, at) => () => {
      const want = [].concat(types);
      if (!want.some(held)) { for (const t of want) { const tool = this.entities.find((e) => e.kind === 'tool' && e.type === t && !e.empty && !e.dead); if (tool) return { ent: tool }; } }
      const p = at && at(); return p ? (p.isVector3 ? { pos: p } : p) : null;
    };
    const obj = (k) => this.objectives.find((o) => o.kind === k);
    const open = (id) => { const l = P().lids[id]; return this.def.open || (l ? l.state !== 'closed' && !l.sealed : true); };
    const lidPt = (id) => () => { const l = P().lids[id]; const p = l && l.points.find((x) => !x.done); return p ? p.pos.clone() : null; };
    const chestWork = () => this.objectives.some((o) => !o.done && (o.kind === 'remove' || o.kind === 'insert') && P().slots[o.slot] && P().slots[o.slot].def.region === 'chest');
    const syr = (t) => this.entities.some((e) => e.kind === 'tool' && e.type === t && !e.empty);
    const ent = (f) => () => { const e = this.entities.find(f); return e ? { ent: e } : null; };
    this._coachDefs = [
      { id: 'arrest', urgent: true, when: () => P().arrest, done: () => !P().arrest || P().dead,
        text: 'CARDIAC ARREST! Grab the DEFIBRILLATOR and press SPACE on the chest', ttext: 'CARDIAC ARREST! Grab the DEFIBRILLATOR and touch the chest', target: toolThen('defib', () => new THREE.Vector3(-1.4, TOP + 0.5, 0)) },
      { id: 'wake', urgent: true, when: () => this.activeComp.wake && P().wake > 25 && syr('syringeBlue'), done: () => P().wake < 8 || P().dead || !syr('syringeBlue'),
        text: 'The patient is waking up! Grab the blue SNOOZE JUICE and poke the patient', target: toolThen('syringeBlue', () => new THREE.Vector3(1, TOP + 0.3, 2.2)) },
      { id: 'blood', urgent: true, when: () => P().blood < 45 && !P().dead && syr('syringe'), done: () => P().blood > 62 || P().dead || !syr('syringe'),
        text: 'Low blood! Grab a red BLOOD BOOSTER and poke the patient with it', target: toolThen('syringe', () => new THREE.Vector3(-1.2, TOP + 0.3, 2.1)) },
      { id: 'skull', when: () => P().lids.skull && !open('skull'), done: () => open('skull'),
        text: 'Open the skull! Grab the BONE SAW, hold SPACE and trace the dotted line', ttext: 'Open the skull! Grab the BONE SAW and move it along the dotted line', target: toolThen(['saw', 'laser'], lidPt('skull')) },
      { id: 'plate', when: () => P().lids.plate && !open('plate'), done: () => open('plate'),
        text: 'Unscrew the plate! Grab the DRILL and hold SPACE on each screw', ttext: 'Unscrew the plate! Grab the DRILL and hold it on each screw', target: toolThen('drill', lidPt('plate')) },
      { id: 'ribs', when: () => P().ribs.some((r) => !r.broken) && open('chest') && chestWork(), done: () => P().ribs.filter((r) => r.broken).length >= 2 || !chestWork(),
        text: 'Ribs in the way! Grab the HAMMER and press SPACE over a rib (the saw works too)', ttext: 'Ribs in the way! Grab the HAMMER and hold it over a rib', target: toolThen(['hammer', 'saw'], () => { const r = P().ribs.find((x) => !x.broken); return r ? new THREE.Vector3(r.x, 2.3, 0.3) : null; }) },
      { id: 'stones', when: () => obj('stones') && !obj('stones').done && open('belly'), done: () => obj('stones').done || (obj('stones').prog || 0) >= 1,
        text: 'Kidney stones! Grab each stone and throw it in the BIN', target: ent((e) => e.tags.has('stone') && !e.held && !e.binned) },
      { id: 'foreign', when: () => obj('foreign') && !obj('foreign').done && open(this.def.foreignRegion || 'belly'), done: () => obj('foreign').done || (obj('foreign').prog || 0) >= 1,
        text: 'Junk inside the patient! Grab each item and toss it in the BIN', target: ent((e) => e.tags.has('foreign') && !e.held && !e.binned) },
      { id: 'worms', when: () => obj('parasites') && !obj('parasites').done && open(this.def.parasiteRegion || 'belly'), done: () => obj('parasites').done || (obj('parasites').prog || 0) >= 1,
        text: 'Space worms! Smash them with the HAMMER or throw them in the BIN', ttext: 'Space worms! Hold the HAMMER over one, or throw them in the BIN', target: ent((e) => e.kind === 'parasite' && !e.dead) },
      { id: 'eyes', when: () => !!this.def.eyeOp && this.objectives.some((o) => o.kind === 'remove' && !o.done), done: () => this.objectives.some((o) => o.kind === 'remove' && o.done),
        text: 'Grab an old eye and pull it out, then pop a fresh one in its place', target: ent((e) => e.kind === 'organ' && e.type === 'eye' && e.cond === 'old' && e.slot) },
      { id: 'bleed', when: () => obj('bleed') && !obj('bleed').done, done: () => obj('bleed').done,
        text: "It's bleeding! Grab the STAPLE GUN and press SPACE on each bleeding spot", ttext: "It's bleeding! Grab the STAPLE GUN and move it over each bleeding spot", target: toolThen('stapler', () => { const w = this.bleeders.find((x) => x.life > 0 && !x.stapled); return w ? w.pos.clone() : null; }) },
      { id: 'sew', when: () => this.seams.some((s) => s.active && !s.done && s.tool === 'suture'), done: () => this.seams.every((s) => s.tool !== 'suture' || s.done),
        text: 'Sew it shut! Grab the NEEDLE and slide it over the yellow dots', target: toolThen('suture', () => { const s = this.seams.find((x) => x.active && !x.done && x.tool === 'suture'); const p = s && s.next(); return p ? p.pos.clone() : null; }) },
      { id: 'screw', when: () => this.seams.some((s) => s.active && !s.done && s.tool === 'drill'), done: () => this.seams.every((s) => s.tool !== 'drill' || s.done),
        text: 'Screw the plate back on! Grab the DRILL and hold SPACE on each yellow dot', ttext: 'Screw the plate back on! Grab the DRILL and hold it on each yellow dot', target: toolThen('drill', () => { const s = this.seams.find((x) => x.active && !x.done && x.tool === 'drill'); const p = s && s.next(); return p ? p.pos.clone() : null; }) },
    ];
    return this._coachDefs;
  }
  updateCoach() {
    if (!this.patient || this.mode === 'menu' || (this.tutorial && this.tutorial.i < this.tutorial.steps.length)) return;
    const learned = Save.data.learned || (Save.data.learned = {});
    const defs = this.coachDefs();
    const pick = (urgentOnly) => defs.find((d) => (!urgentOnly || d.urgent) && !this.coachSeen[d.id] && d !== this.coach && d.when());
    if (this.coach) {
      if (this.coach.done()) {
        learned[this.coach.id] = (learned[this.coach.id] || 0) + 1; Save.save();
        this.coachSeen[this.coach.id] = true;
        this.setCoach(null);
        Audio.play('ding', { vol: 0.45, pitch: 1.3 });
      } else if (!this.coach.urgent) { const u = pick(true); if (u) this.setCoach(u); }
      return;
    }
    for (;;) {
      const d = pick(false);
      if (!d) return;
      // teach each task the first few times; after that a short alert is enough
      if ((learned[d.id] || 0) >= 3) { this.coachSeen[d.id] = true; continue; }
      this.setCoach(d); return;
    }
  }
  setCoach(d) {
    this.coach = d;
    this.game.ui && this.game.ui.coachBanner(d ? (Input.touchMode && d.ttext ? d.ttext : d.text) : null);
  }

  cursorRay(x, y) { this.ray.setFromCamera({ x, y }, this.camera); return this.ray.ray; }

  // ===================================================================
  start(def, opts = {}) {
    this.clear();
    this.def = def; this.mode = opts.mode || 'campaign';
    // after the tutorial every operation ends with closing up: stop the bleeding, sew it shut
    this.closeEnabled = !def.tutorial && this.mode !== 'menu' && this.mode !== 'rush' && def.close !== false;
    this.closing = false; this.seams = []; this.bleeders = [];
    this.coach = null; this.coachSeen = {};
    this.modifiers = { ...(def.modifiers || {}), ...(opts.modifiers || {}) };
    this.upgrades = opts.upgrades || {};
    this.settings = opts.settings || {};
    this.hintsOn = this.settings.hints !== false;
    this.time = 0; this.elapsed = 0; this.ended = false; this.running = true;
    this.score = 0; this.style = 0; this.penalty = 0; this.combo = 0; this.comboT = 0; this.bestCombo = 0;
    this.log = []; this.malpractice = [];
    this.stats = { drops: 0, binned: 0, organsBinned: 0, ribs: 0, cuts: 0, injections: 0, slips: 0, rips: 0, fistRibs: 0, longShots: 0, staples: 0, kills: 0 };
    this.counters = { inject: {}, staple: 0, kills: 0, evicted: 0, revives: 0, foundForeign: 0 };
    this.removedAt = {};
    this.rush = this.mode === 'rush' ? { timer: 100, patients: 0, total: 0 } : null;
    this.ph.setGravity(this.modifiers.lowGravity ? -16 : -38);
    this.room.lampIntensity = this.modifiers.night ? 1.3 : 2.5;
    this.room.hemi.intensity = this.modifiers.night ? 0.2 : 0.5;
    this.renderer.post.uniforms.night.value = this.modifiers.night ? 1 : 0;
    this.renderer.fx.desat = 0;
    this.cam.setPreset(CAMS[def.camera || 'torso']);
    this.hand.configure({ steady: this.upgrades.steady || 0, grip: this.upgrades.grip || 0, reflex: this.upgrades.reflex || 0, chaos: this.settings.chaos ?? 1, glove: opts.glove || 'classic', modifiers: this.modifiers });
    this.hand.setVisible(true);
    this.hand.enabled = true;
    this.touchAssist = Input.touchMode && this.mode !== 'menu';
    this.buildPatient(def);
    if (this.touchAssist) this.patient.bleedMul *= 0.65;
    this.buildTools(def, opts);
    this.cam.zoomTarget = 0;
    this.cam.followAmt = 0;
    this.objectives = this.makeObjectives(def);
    this.complications = (def.complications || []).map((c) => ({ ...c, fired: false }));
    this.activeComp = {};
    this.tutorial = def.tutorial && !opts.skipTutorial ? this.makeTutorial(def.tutorial) : null;
    this.hand.baseYaw = 0;
    if (this.touchAssist) this.applyTouchView(false);
    this.hand.reset(new THREE.Vector3(3, 4, 3));
    this.bindEvents();
    this.room.incident();
    this.alerts = [];
    return this;
  }

  buildPatient(def) {
    const pd = def.patient;
    this.patient = new Patient(this, { open: !!def.open, kind: pd.kind || 'human', traits: pd.traits || {}, lids: def.lids || [], sealed: def.sealed || [], ribs: !!def.ribs, bleedMul: (def.bleedMul ?? 1) * (this.modifiers.bloody ? 1.5 : 1), minBlood: def.minBlood ?? 0, eyeOp: !!def.eyeOp });
    const P = this.patient;
    P.ensureHeadCollider();
    // organs
    for (const [slot, cond] of Object.entries(def.organs || {})) {
      const sd = SLOT_DEFS[slot];
      const o = new Organ(this, sd.type, cond, new THREE.Vector3(...sd.pos), sd.rotZ || 0);
      this.addEntity(o);
      P.addSlot(slot, o);
      o.pin();
    }
    // foreign objects / stones / parasites inside cavities
    const fr = def.foreignRegion ? REGIONS[def.foreignRegion] : REGIONS.belly;
    (def.foreign || []).forEach((t, i) => {
      const p = new Prop(this, t, new THREE.Vector3(rand(fr.x0 + 0.5, fr.x1 - 0.5), 1.9 + i * 0.25, rand(fr.z0 + 0.5, fr.z1 - 0.5)), ['foreign']);
      this.addEntity(p);
    });
    for (let i = 0; i < (def.stones || 0); i++) { const s = new Stone(this, new THREE.Vector3(rand(1.6, 2.6), 1.7 + i * 0.2, rand(-1.4, 1.4))); this.addEntity(s); }
    const pr = def.parasiteRegion ? REGIONS[def.parasiteRegion] : REGIONS.belly;
    for (let i = 0; i < (def.parasites || 0); i++) { const s = new Parasite(this, new THREE.Vector3(rand(pr.x0 + 0.4, pr.x1 - 0.4), 1.8 + i * 0.2, rand(pr.z0 + 0.4, pr.z1 - 0.4)), pr); this.addEntity(s); this.parasites.push(s); }
    P.maxBlood = 100; P.blood = def.startBlood || 100;
  }

  buildTools(def, opts) {
    const T = LAYOUT.tray;
    let tools = [...(def.tools || [])];
    const extra = this.upgrades.pockets || 0;
    for (let i = 0; i < extra; i++) tools.push('syringe');
    if (opts.laser && !tools.includes('laser') && this.mode !== 'tutorial') tools.push('laser');
    if (this.closeEnabled) {
      if (!tools.includes('stapler')) tools.push('stapler');
      const sew = (def.lids || []).some((l) => l !== 'plate');
      if (sew && !tools.includes('suture')) tools.splice(Math.min(1, tools.length), 0, 'suture');
      if ((def.lids || []).includes('plate') && !tools.includes('drill')) tools.push('drill');
    }
    tools = tools.slice(0, 10);
    const n = tools.length;
    const onMayo = def.camera === 'head';
    const M = LAYOUT.mayo;
    const x0 = onMayo ? M.x0 + 0.45 : T.x0 + 0.6, span = onMayo ? M.x1 - M.x0 - 2.6 : T.x1 - T.x0 - 1.0;
    tools.forEach((t, i) => {
      const x = x0 + (n === 1 ? span / 2 : (i / (n - 1)) * span);
      const tool = onMayo ? new Tool(this, t, new THREE.Vector3(x, M.top + 0.35, -5.6), 0) : new Tool(this, t, new THREE.Vector3(x, T.top + 0.35, 5.2), Math.PI);
      this.addEntity(tool);
    });
    const C = LAYOUT.cooler;
    const coolerItems = def.cooler || [];
    coolerItems.forEach((type, i) => {
      if (onMayo) {
        const o = new Organ(this, type, 'new', new THREE.Vector3(M.x1 - 0.7 - (i % 2) * 0.0, M.top + 0.7, M.z0 + 0.6 + i * 1.0), 0);
        o.connected = false; this.addEntity(o); return;
      }
      const cols = Math.min(2, coolerItems.length);
      const cx = C.x0 + 0.9 + (i % cols) * ((C.x1 - C.x0 - 1.8) / Math.max(1, cols - 1 || 1));
      const cz = C.z0 + 0.9 + Math.floor(i / cols) * 1.2;
      const o = new Organ(this, type, 'new', new THREE.Vector3(cols === 1 ? (C.x0 + C.x1) / 2 : cx, C.floor + 0.8, cz + (coolerItems.length <= 2 ? 0.5 : 0)), type === 'lung' || type === 'kidney' ? Math.PI / 2 : 0);
      o.connected = false;
      this.addEntity(o);
    });
    for (const [type, where] of def.props || []) {
      const pos = where === 'table' ? new THREE.Vector3(rand(-6.5, -6), 0.8, rand(-2.5, -1.5)) : new THREE.Vector3(T.x1 - 0.5, T.top + 0.6, T.z0 + 0.6);
      this.addEntity(new Prop(this, type, pos));
    }
  }

  addEntity(e) { this.entities.push(e); return e; }
  removeEntity(e) {
    if (e.dead) return;
    if (this.hand.held === e) this.hand.release(true);
    e.dispose();
    const i = this.entities.indexOf(e); if (i >= 0) this.entities.splice(i, 1);
    const j = this.parasites.indexOf(e); if (j >= 0) this.parasites.splice(j, 1);
  }

  makeLidEntity(lid) {
    const pivot = new THREE.Group();
    const b = lid.body;
    pivot.position.set(b.position.x, b.position.y, b.position.z);
    this.scene.add(pivot);
    pivot.attach(lid.mesh);
    const e = new Entity(this, { kind: 'lid', type: lid.id, mesh: pivot, body: b, radius: 1.1, name: lid.id === 'skull' ? 'Skull Cap' : lid.id === 'plate' ? 'Chest Plate' : 'Skin Flap', tags: ['junk', 'lid'] });
    e.impactSound = (v) => Audio.play(lid.id === 'plate' ? 'clank' : 'squish', { x: b.position.x, vol: clamp(v / 10, 0.2, 0.8), pitch: 0.7, throttle: 0.06 });
    this.addEntity(e);
    lid.entity = e;
  }
  makeRibEntity(rib) {
    const pivot = new THREE.Group();
    const b = rib.body;
    pivot.position.set(b.position.x, b.position.y, b.position.z);
    this.scene.add(pivot);
    pivot.attach(rib.mesh);
    const e = new Entity(this, { kind: 'bone', type: 'rib', mesh: pivot, body: b, radius: 0.5, name: 'Rib', tags: ['junk', 'rib'] });
    e.impactSound = (v) => Audio.play('tap', { x: b.position.x, vol: clamp(v / 10, 0.2, 0.6), pitch: 0.9, throttle: 0.06 });
    this.addEntity(e);
    rib.entity = e;
  }
  spawnDebrisScrew(wp) {
    const m = new THREE.Group();
    const h = mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.08, 10), toon(0xffcc4d, { spec: 1 })); m.add(h);
    const s = mesh(new THREE.CylinderGeometry(0.05, 0.03, 0.4, 6), toon(0xc9d3d6)); s.position.y = -0.22; m.add(s);
    const b = this.ph.dynamic(0.08, [{ shape: new CANNON.Sphere(0.12) }], wp, { material: 'metal' });
    b.velocity.set(rand(-2, 2), 6, rand(-2, 2)); b.angularVelocity.set(rand(-8, 8), rand(-8, 8), rand(-8, 8));
    const e = new Debris(this, 'screw', m, b, 0.2, 'Screw');
    e.impactSound = (v) => Audio.play('tap', { x: b.position.x, pitch: 2, vol: clamp(v / 10, 0.1, 0.5), throttle: 0.05 });
    this.addEntity(e);
  }
  spawnStaple(p) {
    const s = mesh(new THREE.TorusGeometry(0.1, 0.025, 4, 8, Math.PI), toon(0xd8e0e3, { spec: 1 }), { cast: false });
    s.position.copy(p); s.position.y = Math.max(p.y, this.fx.groundY(p.x, p.z) + 0.02); s.rotation.set(0, rand(0, 3), 0);
    this.scene.add(s); this.staples.push(s);
  }

  nearestOrgan(pt, margin = 0) {
    let best = null, bd = Infinity;
    for (const e of this.entities) {
      if (e.kind !== 'organ' || e.dead) continue;
      const d = e.worldPos().distanceTo(pt) - e.radius * 0.85;
      if (d < margin && d < bd) { bd = d; best = e; }
    }
    return best;
  }

  findGrab(palm, maxD) {
    let best = null, bd = maxD;
    for (const e of this.entities) {
      if (!e.grabbable || e.held || e.dead || e.binned) continue;
      if (e.body.type !== CANNON.Body.DYNAMIC && !e.pinned) continue;
      if (e.snapping) continue;
      if (e.pinned && this.patient && this.lidCovering(e.worldPos())) continue;
      const d = e.worldPos().distanceTo(palm) - e.radius;
      if (d < bd) { bd = d; best = { ent: e }; }
    }
    if (best) return best;
    // anchored: closed lids & unbroken ribs (rip by force)
    const P = this.patient; if (!P) return null;
    for (const r of P.ribs) {
      if (r.broken) continue;
      const cp = r.closest(palm);
      const d = cp.distanceTo(palm) - 0.15;
      if (d < bd && !this.lidCovering(cp)) { bd = d; best = { anchor: { kind: 'rib', rib: r, point: cp, strain: 0 }, point: cp }; }
    }
    if (best) return best;
    for (const lid of Object.values(P.lids)) {
      if (lid.state !== 'closed' || lid.sealed) continue;
      const B = lid.box;
      if (Math.abs(palm.x - B.x) < B.hx + 0.1 && Math.abs(palm.z - B.z) < B.hz + 0.1 && palm.y - (B.y + B.hy) < maxD + 0.2 && palm.y > B.y - 0.5) {
        const pt = new THREE.Vector3(palm.x, B.y + B.hy, palm.z);
        return { anchor: { kind: 'lid', lid, point: pt, strain: 0 }, point: pt };
      }
    }
    return null;
  }
  lidCovering(p) {
    for (const lid of Object.values(this.patient.lids)) {
      if (lid.state !== 'closed') continue;
      const B = lid.box; if (Math.abs(p.x - B.x) < B.hx && Math.abs(p.z - B.z) < B.hz) return true;
    }
    return false;
  }

  popupWorld(pos, text, cls = 'good', scale = 1) { this.game.ui && this.game.ui.popupWorld(pos, text, cls, scale); }
  hitstop(t) { this.hitstopT = Math.max(this.hitstopT, t); }
  slowmo(t, s = 0.35) { this.slowT = Math.max(this.slowT, t); this.slowScale = s; }

  // ===================================================================
  makeObjectives(def) {
    const list = [];
    for (const o of def.objectives || []) {
      if (o.t === 'swap') {
        const n = ORGAN_NAMES[SLOT_DEFS[o.slot].type].toLowerCase();
        const side = /L$/.test(o.slot) ? ' (left)' : /R$/.test(o.slot) ? ' (right)' : '';
        list.push({ ...o, id: `rm_${o.slot}`, kind: 'remove', text: `Remove the old ${n}${side}`, done: false });
        list.push({ ...o, id: `in_${o.slot}`, kind: 'insert', text: `Install the new ${n}${side}`, done: false });
      } else if (o.t === 'foreign') list.push({ ...o, id: 'foreign', kind: 'foreign', text: `Fish out the swallowed junk`, count: o.count, done: false, prog: 0 });
      else if (o.t === 'stones') list.push({ ...o, id: 'stones', kind: 'stones', text: `Extract the kidney stones`, count: o.count, done: false, prog: 0 });
      else if (o.t === 'parasites') list.push({ ...o, id: 'parasites', kind: 'parasites', text: `Evict the space worms`, count: o.count, done: false, prog: 0 });
      else if (o.t === 'inject') list.push({ ...o, id: `inj_${o.kind2}`, kind: 'inject', text: o.text || 'Give a booster shot', count: o.count || 1, done: false, prog: 0 });
      else if (o.t === 'staple') list.push({ ...o, id: 'staple', kind: 'staple', text: `Staple ${o.count} bleeding wounds`, count: o.count, done: false, prog: 0 });
    }
    return list;
  }

  checkObjectives() {
    const P = this.patient;
    let all = true;
    for (const o of this.objectives) {
      if (o.kind === 'remove') {
        const s = P.slots[o.slot];
        if (!o.done && s && (s.empty || (s.occupant && s.occupant.cond === 'new'))) { o.done = true; this.onObjective(o); }
      } else if (o.kind === 'insert') {
        const s = P.slots[o.slot];
        const ok = s && !s.empty && s.occupant && s.occupant.cond === 'new' && !s.occupant.snapping;
        if (ok && !o.done) { o.done = true; this.onObjective(o); }
        if (!ok) o.done = false;
      } else if (o.kind === 'foreign' || o.kind === 'stones') {
        const tag = o.kind === 'foreign' ? 'foreign' : 'stone';
        let n = 0;
        for (const e of this.entities) if (e.tags.has(tag) && !e.held && (e.binned || !P.regionAt(e.worldPos()))) n++;
        n += this.counters[tag + 'Gone'] || 0;
        o.prog = Math.min(o.count, n);
        if (o.prog >= o.count && !o.done) { o.done = true; this.onObjective(o); }
      } else if (o.kind === 'parasites') {
        o.prog = Math.min(o.count, this.counters.kills + this.counters.evicted);
        if (o.prog >= o.count && !o.done) { o.done = true; this.onObjective(o); }
      } else if (o.kind === 'inject') {
        o.prog = Math.min(o.count, this.counters.inject[o.kind2] || 0);
        if (o.prog >= o.count && !o.done) { o.done = true; this.onObjective(o); }
      } else if (o.kind === 'bleed') {
        const left = this.bleeders.filter((w) => w.life > 0 && !w.stapled).length;
        o.prog = o.count - left;
        if (left === 0 && !o.done) { o.done = true; this.onObjective(o); for (const s of this.seams) s.activate(); }
      } else if (o.kind === 'sew') {
        o.prog = o.seam.pts.length - o.seam.remaining;
        if (o.seam.done && !o.done) { o.done = true; this.onObjective(o); }
      } else if (o.kind === 'staple') {
        o.prog = Math.min(o.count, this.counters.staple);
        if (o.prog >= o.count && !o.done) { o.done = true; this.onObjective(o); }
      }
      if (!o.done) all = false;
    }
    return all;
  }
  onObjective(o) {
    Audio.play('ding', { vol: 0.6 });
    this.game.ui && this.game.ui.objectiveDone(o);
  }

  // ---------------- tutorial ----------------
  makeTutorial(kind) {
    const lidOpen = () => !this.patient.lids.chest || this.patient.lids.chest.state !== 'closed';
    const heartOut = () => this.patient.slots.heart.empty || this.patient.slots.heart.occupant.cond === 'new';
    const newIn = () => !this.patient.slots.heart.empty && this.patient.slots.heart.occupant.cond === 'new';
    const steps = [
      { id: 'move', text: 'Move the MOUSE to move your hand', ttext: 'Touch and drag anywhere: the hand follows your finger', icon: 'mouse', check: () => Input.travel - this.tutorial.travel0 > 1.6 || !!this.hand.held },
      { id: 'scalpel', text: 'HOLD LEFT CLICK on the SCALPEL to pick it up', ttext: 'Touch the SCALPEL to pick it up', icon: 'lmb', target: () => this.findTool('scalpel'), check: () => (this.hand.heldTool && this.hand.heldTool.type === 'scalpel') || lidOpen() },
      { id: 'cut', text: 'Hold RIGHT CLICK (or SHIFT) to press down, then trace the dotted line', ttext: 'Keep your finger down and drag along the dotted line', icon: 'rmb', target: () => { const l = this.patient.lids.chest; if (!l || l.state !== 'closed') return null; const pt = l.points.find((p) => !p.done); return pt ? { worldPos: () => pt.pos } : this.lidCenter(l); }, check: lidOpen, progress: () => { const l = this.patient.lids.chest; return l ? 1 - l.remaining / l.points.length : 1; } },
      { id: 'flap', text: 'Let go of the scalpel, grab the skin flap & toss it aside', ttext: 'Lift your finger, then drag the skin flap off the body', icon: 'lmb', target: () => this.patient.lids.chest && this.patient.lids.chest.entity, check: (T) => { const e = this.patient.lids.chest && this.patient.lids.chest.entity; if (heartOut() || T.stepT > 25) return true; if (!e) return false; const p = e.worldPos(); return e.binned || e.dead || Math.abs(p.x + 1.45) > 3.2 || Math.abs(p.z) > 2.8 || p.y > 4.5; } },
      { id: 'yank', text: 'Grab the sick heart and YANK it out!', ttext: 'Touch the sick heart and drag it out!', icon: 'lmb', target: () => this.patient.slots.heart.occupant, check: heartOut },
      { id: 'bin', text: 'Throw the old heart into the BIN', ttext: 'Drag it into the BIN and let go', icon: 'throw', target: () => ({ worldPos: () => new THREE.Vector3(LAYOUT.bin.x, LAYOUT.bin.rim + 0.5, LAYOUT.bin.z) }), check: (T) => this.stats.organsBinned > 0 || T.stepT > 22 || newIn() || (this.hand.held && this.hand.held.cond === 'new') },
      { id: 'new', text: 'Grab the shiny NEW heart from the cooler', ttext: 'Touch the shiny NEW heart in the cooler', icon: 'lmb', target: () => this.entities.find((e) => e.kind === 'organ' && e.cond === 'new' && !e.connected), check: () => (this.hand.held && this.hand.held.kind === 'organ' && this.hand.held.cond === 'new') || newIn() },
      { id: 'place', text: 'Drop it into the empty chest!', ttext: 'Drag it into the empty chest and let go', icon: 'rmb', target: () => ({ worldPos: () => this.patient.slots.heart.pos }), check: newIn },
    ];
    return { steps, i: 0, kind, stepT: 0, travel0: Input.travel };
  }
  findTool(type) { return this.entities.find((e) => e.kind === 'tool' && e.type === type && !e.dead); }
  lidCenter(lid) { const B = lid.box; return { worldPos: () => new THREE.Vector3(B.x, B.y + 0.3, B.z) }; }

  // ---------------- guidance ----------------
  nextGuide() {
    const P = this.patient; if (!P) return null;
    const holding = this.hand.held;
    const toolHeld = this.hand.heldTool;
    if (P.blood < 35 && !this.ended) {
      const s = this.entities.find((e) => e.kind === 'tool' && e.type === 'syringe' && !e.empty);
      if (s) return toolHeld === s ? { pos: new THREE.Vector3(-1.2, TOP + 0.4, 2.0), text: 'Stab the patient to inject!' } : { ent: s, text: 'Low blood! Grab a Blood Booster' };
    }
    if (this.activeComp.wake && P.wake > 40) { const s = this.entities.find((e) => e.type === 'syringeBlue' && !e.empty); if (s) return { ent: s }; }
    if (P.arrest) { const s = this.findTool('defib'); if (s) return toolHeld === s ? { pos: new THREE.Vector3(-1.4, TOP + 0.5, 0) } : { ent: s }; }
    for (const o of this.objectives) {
      if (o.done) continue;
      if (o.kind === 'bleed') { const s = this.findTool('stapler'); if (s && toolHeld !== s) return { ent: s }; const w = this.bleeders.find((x) => x.life > 0 && !x.stapled); if (w) return { pos: w.pos.clone() }; }
      if (o.kind === 'sew' && o.seam.active) { const t = this.findTool(o.seam.tool); if (t && toolHeld !== t) return { ent: t }; const p = o.seam.next(); if (p) return { pos: p.pos.clone() }; }
      if (o.kind === 'remove' || o.kind === 'insert') {
        const s = P.slots[o.slot];
        const region = s.def.region;
        const lid = region === 'skull' ? P.lids.skull : region === 'chest' ? (P.lids.chest || P.lids.plate) : region === 'belly' ? P.lids.belly : null;
        if (lid && lid.state === 'closed') {
          const need = lid.tool === 'drill' ? 'drill' : lid.tool === 'saw' ? 'saw' : 'scalpel';
          const has = toolHeld && (toolHeld.type === need || toolHeld.type === 'laser' || (need === 'scalpel' && toolHeld.type === 'saw'));
          if (!has) { const t = this.findTool(need) || this.findTool('laser'); if (t) return { ent: t }; }
          const pt = lid.points.find((p) => !p.done);
          return { pos: pt ? pt.pos.clone() : this.lidCenter(lid).worldPos() };
        }
        const blocking = P.ribs.filter((r) => !r.broken && Math.abs(r.x - s.pos.x) < (o.kind === 'remove' && s.occupant ? s.occupant.radius : 0.6) + 0.15 && region === 'chest');
        if (blocking.length) {
          const has = toolHeld && ['hammer', 'saw', 'laser', 'drill'].includes(toolHeld.type);
          if (!has) { const t = this.findTool('hammer') || this.findTool('saw'); if (t) return { ent: t }; }
          return { pos: new THREE.Vector3(blocking[0].x, 2.3, s.pos.z) };
        }
        if (o.kind === 'remove' && s.occupant && s.occupant.cond !== 'new') return { ent: s.occupant };
        if (o.kind === 'insert' && s.empty) {
          const want = s.type;
          if (holding && holding.kind === 'organ' && holding.type === want && holding.cond === 'new') return { pos: s.pos.clone().add(new THREE.Vector3(0, 0.6, 0)) };
          const n = this.entities.find((e) => e.kind === 'organ' && e.type === want && e.cond === 'new' && !e.connected && !e.ruined) || this.entities.find((e) => e.kind === 'organ' && e.type === want && e.cond === 'new' && !e.connected);
          if (n) return { ent: n };
        }
      }
      if (o.kind === 'foreign' || o.kind === 'stones') {
        const tag = o.kind === 'foreign' ? 'foreign' : 'stone';
        const region = o.kind === 'stones' ? 'belly' : (this.def.foreignRegion || 'belly');
        const lid = P.lids[region]; if (lid && lid.state === 'closed') { const t = this.findTool('scalpel') || this.findTool('laser'); if (!toolHeld && t) return { ent: t }; const pt = lid.points.find((p) => !p.done); if (pt) return { pos: pt.pos.clone() }; }
        const item = this.entities.find((e) => e.tags.has(tag) && !e.held && P.regionAt(e.worldPos()));
        if (item) return { ent: item };
      }
      if (o.kind === 'parasites') {
        const lid = P.lids[this.def.parasiteRegion || 'belly']; if (lid && lid.state === 'closed') { const pt = lid.points.find((p) => !p.done); if (pt) return { pos: pt.pos.clone() }; }
        const p = this.parasites.find((e) => !e.dead && !e.held); if (p) return { ent: p };
      }
      if (o.kind === 'inject') { const s = this.entities.find((e) => e.type === o.kind2 && !e.empty); if (s) return toolHeld === s ? { pos: new THREE.Vector3(1, TOP + 0.3, 2.3) } : { ent: s }; }
      if (o.kind === 'staple') { const s = this.findTool('stapler'); if (s && toolHeld !== s) return { ent: s }; const w = P.wounds.find((w) => w.life > 0 && !w.stapled); if (w) return { pos: w.pos.clone() }; }
    }
    if (holding && holding.kind === 'organ' && holding.cond === 'old') { const hp = holding.worldPos(); const B = LAYOUT.bins.reduce((a, b) => (Math.hypot(a.x - hp.x, a.z - hp.z) < Math.hypot(b.x - hp.x, b.z - hp.z) ? a : b)); return { pos: new THREE.Vector3(B.x, B.rim + 0.3, B.z) }; }
    return null;
  }

  // ===================================================================
  bindEvents() {
    this.unbindEvents();
    const on = (ev, fn) => this.offs.push(bus.on(ev, fn));
    on('lidPoint', (lid, pt, tool) => { if (tool !== 'rip') { this.stats.cuts++; } this.room.incidentTime += 0; });
    on('lidOpen', (lid, ripped) => {
      if (ripped) { this.award(60, 'RIPPED IT OFF!', lid.entity ? lid.entity.worldPos() : null); this.malp(40, 'Tore the skin open by hand'); this.stats.rips++; this.room.gallery('gasp'); Audio.play('gasp'); this.room.incident(); }
      else this.award(lid.id === 'plate' ? 120 : 100, lid.id === 'skull' ? 'SKULL POPPED!' : lid.id === 'plate' ? 'UNSCREWED!' : 'CLEAN INCISION!', new THREE.Vector3(lid.box.x, TOP + 0.8, lid.box.z));
      Audio.play('pop', { pitch: 0.7 });
    });
    on('ribBreak', (rib, by) => { this.stats.ribs++; if (by === 'fist') { this.stats.fistRibs++; this.award(80, 'BARE-KNUCKLE!', new THREE.Vector3(rib.x, 2.6, 0)); this.room.gallery('gasp'); } else this.award(40, 'CRACK!', new THREE.Vector3(rib.x, 2.6, 0)); this.cam.shake(0.2); });
    on('vesselSnap', (v, clean) => { this.award(clean ? 30 : 15, clean ? 'SNIP!' : 'YOINK!', v.anchor.clone().add(new THREE.Vector3(0, 0.5, 0)), 0.75); });
    on('organConnected', (org, slot) => {
      const p = slot.pos.clone().add(new THREE.Vector3(0, 0.8, 0));
      if (org.cond === 'new') {
        const fast = this.removedAt[slot.id] !== undefined && this.elapsed - this.removedAt[slot.id] < 12;
        this.award(fast ? 450 : 300, fast ? 'SPEEDY SWAP!' : 'TRANSPLANTED!', p, 1.3);
        this.fx.sparkle(p, 18); this.fx.hearts(p, 6); Audio.play('sparkle'); this.slowmo(0.45, 0.4); this.room.gallery('cheer'); Audio.play('cheer', { vol: 0.7 });
        if (org.ruined) this.malp(200, `Installed a ruined ${ORGAN_NAMES[org.type].toLowerCase()}`);
      } else if (org.cond === 'old') { this.popupWorld(p, 'PUT IT BACK?!', 'bad'); }
      else this.popupWorld(p, 'RE-ATTACHED', 'good');
    });
    on('inject', (tool, org) => {
      const P = this.patient; this.stats.injections++;
      this.counters.inject[tool.type] = (this.counters.inject[tool.type] || 0) + 1;
      const pos = tool.tip.clone().add(new THREE.Vector3(0, 0.6, 0));
      if (tool.type === 'syringe') { P.heal(this.modifiers.weakShots ? 22 : 35); this.award(org && (org.type === 'heart' || org.type === 'aheart') ? 150 : 50, org && (org.type === 'heart' || org.type === 'aheart') ? 'RIGHT IN THE TICKER!' : '+BLOOD!', pos); this.fx.sparkle(pos, 8, 0xff8fa3); }
      else if (tool.type === 'syringeBlue') { const was = P.wake; P.wake = 0; P.setMood('sleep'); this.award(was > 40 ? 120 : 30, was > 40 ? 'BACK TO SLEEP!' : 'SNOOZE+', pos); this.fx.zzz(pos); this.fx.zzz(pos.clone().add(new THREE.Vector3(0.3, 0.3, 0))); if (this.activeComp.wake) this.activeComp.wake.resetT = 0; }
      else if (tool.type === 'syringeGold') { P.heal(15); if (P.arrest) { P.arrest = false; this.stopFlatline(); this.award(200, 'JUMP STARTED!', pos); } else this.award(60, 'ADRENALINE!', pos); P.stress = 1; }
    });
    on('stitch', () => { if (!this.ended) this.style += 6; });
    on('sewn', (seam, c) => { this.award(250, seam.tool === 'drill' ? 'BOLTED ON!' : 'SEWN UP!', c, 1.3); this.room.gallery('cheer'); Audio.play('cheer', { vol: 0.5 }); this.slowmo(0.35, 0.45); });
    on('staple', (w) => { this.counters.staple++; this.stats.staples++; this.award(40, 'PATCHED!', w.pos.clone().add(new THREE.Vector3(0, 0.5, 0)), 0.8); });
    on('parasiteKill', (p, by) => { this.counters.kills++; this.stats.kills++; this.award(100, 'SQUISH!', p.worldPos().clone().add(new THREE.Vector3(0, 0.5, 0))); });
    on('zap', (onChest) => {
      const P = this.patient;
      if (onChest && P.arrest) { P.arrest = false; this.stopFlatline(); this.counters.revives++; this.award(250, 'CLEAR! IT BEATS!', new THREE.Vector3(-1.4, 3.2, 0), 1.3); this.room.gallery('cheer'); }
      else if (onChest) { P.hurt(3, new THREE.Vector3(-1.4, TOP, 0), 'zap'); this.popupWorld(new THREE.Vector3(-1.4, 3.3, 0), 'UH... WHY?', 'bad'); this.room.incident(); }
    });
    on('slip', (e) => { this.stats.slips++; this.malp(15, null); this.popupWorld(e.worldPos(), 'BUTTERFINGERS!', 'bad', 1.1); this.room.incident(); Audio.play('whoosh'); });
    on('bonk', () => { this.room.incident(); });
    on('patientHurt', (amt) => { if (amt > 4) { this.renderer.kickAberration(0.6); this.cam.shake(0.08 + amt * 0.01); } });
    on('organDamage', (o, n) => { if (n > 6) this.room.incident(); });
  }
  unbindEvents() { for (const f of this.offs) f(); this.offs = []; }

  award(points, label, pos, scale = 1) {
    if (this.ended) return;
    if (this.comboT > 0) this.combo = Math.min(9, this.combo + 1); else this.combo = 1;
    this.comboT = 3.5;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    const mult = 1 + (this.combo - 1) * 0.25;
    const pts = Math.round(points * mult);
    this.style += pts;
    if (this.rush) this.rush.total += pts;
    if (pos) this.popupWorld(pos, `${label} +${pts}`, 'good', scale);
    if (this.combo >= 2) Audio.play('combo', { n: this.combo, vol: 0.6 });
    this.game.ui && this.game.ui.comboUpdate(this.combo, pts);
    bus.emit('award', points, label, this.combo);
  }
  malp(points, reason) {
    this.penalty += points;
    if (reason) this.malpractice.push({ reason, points });
    this.combo = 0; this.comboT = 0;
    this.game.ui && this.game.ui.comboUpdate(0, -points);
  }

  // ===================================================================
  fixedUpdate(dt) {
    this.hand.fixedUpdate(dt);
    if (this.patient) this.patient.fixedUpdate(dt);
  }

  update(dt, alpha) {
    this.time += dt;
    const P = this.patient;
    if (this.running && !this.ended) this.elapsed += dt;
    this.hand.update(dt, alpha);
    for (const e of this.entities) { e.sync(alpha); e.animate(dt); e.update(dt); }
    if (P) P.update(dt, this.time);
    this.comboT -= dt; if (this.comboT <= 0 && this.combo > 0) { this.combo = 0; this.game.ui && this.game.ui.comboUpdate(0, 0); }
    if (this.touchAssist && !this.ended) this.updateTouchCamera(dt);
    if (!this.ended) {
      this.checkBinAndFloor(dt);
      this.checkSlots();
      this.updateComplications(dt);
      this.updateTutorial(dt);
      if (this.rush) this.updateRush(dt);
      for (const s of this.seams) s.update(dt);
      this.updateCoach(dt);
      if (this.checkObjectives() && this.objectives.length) {
        if (this.rush) this.nextRushPatient();
        else if (this.closeEnabled && !this.closing) this.startClosing();
        else this.finish(true);
      }
      if (P && P.blood <= 0 && !P.dead) this.die();
      // music intensity
      Audio.music.setIntensity(P ? clamp((60 - P.blood) / 50, 0, 1) + (P.arrest ? 0.5 : 0) : 0);
      // heart monitor beep
      if (P && !P.dead) {
        const bpm = P.bpm;
        if (bpm > 0) { this.beepT = (this.beepT || 0) - dt; if (this.beepT <= 0) { this.beepT = 60 / bpm; Audio.play('beep', { vol: P.blood < 30 ? 0.9 : 0.5, pitch: P.blood < 30 ? 1.15 : 1, vary: false, throttle: 0 }); if (P.blood < 25) Audio.play('heartbeat', { vol: 0.5 }); } this.stopFlatline(true); }
        else this.startFlatline();
      }
    }
    // guide arrow
    const g = this.hintsOn && !this.ended ? (this.tutorial && this.tutorial.i < this.tutorial.steps.length ? this.tutorialTarget() : (this.coach && this.coach.target && this.coach.target()) || this.nextGuide()) : null;
    this.currentGuide = g;
    if (g) {
      const p = g.ent ? g.ent.worldPos().clone().add(new THREE.Vector3(0, (g.ent.radius || 0.4) + 0.9, 0)) : g.pos.clone().add(new THREE.Vector3(0, 0.9, 0));
      this.guide.visible = true;
      this.guide.position.lerp(p, Math.min(1, dt * 10));
      this.guide.position.y = p.y + Math.abs(Math.sin(this.time * 5)) * 0.35;
      this.guide.rotation.y += dt * 2;
      const near = this.hand.held && g.ent === this.hand.held;
      this.guide.scale.setScalar(near ? 0.001 : 1);
    } else this.guide.visible = false;
    this.room.updateScreens(dt, P ? { bpm: P.bpm, blood: P.blood, arrest: P.arrest, label: P.colors.bloodName } : null);
    this.room.update(dt, this.time);
    this.fx.update(dt);
    // timescale
    if (this.hitstopT > 0) { this.hitstopT -= dt / Math.max(0.05, this.timeScale); this.timeScale = 0.02; }
    else if (this.slowT > 0) { this.slowT -= dt / Math.max(0.05, this.timeScale); this.timeScale = this.slowScale; }
    else this.timeScale = 1;
  }

  startFlatline() { if (!this.flat) { this.flat = Audio.loop('flatline'); this.flat.set(0.06); } }
  stopFlatline() { if (this.flat) { this.flat.stop(); this.flat = null; } }

  tutorialTarget() {
    const st = this.tutorial.steps[this.tutorial.i];
    if (!st || !st.target) return null;
    const t = st.target();
    if (!t) return null;
    if (t.worldPos && !(t instanceof Entity)) return { pos: t.worldPos() };
    return { ent: t };
  }
  updateTutorial(dt) {
    const T = this.tutorial; if (!T) return;
    this.tutorialAge = (this.tutorialAge || 0) + dt;
    const st = T.steps[T.i];
    if (!st) return;
    T.stepT += dt;
    if (st.check(T)) {
      if (T.i === 0) this.tutorial.travel0 = Input.travel;
      T.i++; T.stepT = 0; this.tutorialAge = 0;
      Audio.play('ding', { vol: 0.5, pitch: 1.2 });
      this.game.ui && this.game.ui.tutorialStep(T);
    }
  }

  checkSlots() {
    const P = this.patient;
    for (const s of Object.values(P.slots)) {
      if (!s.empty && s.occupant) {
        const o = s.occupant;
        if (o.connected && o.vessels.length && o.vessels.every((v) => !v.alive) && o.body.type === CANNON.Body.DYNAMIC) {
          if (o.worldPos().distanceTo(s.pos) > 1.6) {
            s.empty = true; s.occupant = null; o.slot = null; o.connected = false;
            this.removedAt[s.id] = this.elapsed;
            if (o.cond === 'ok') this.malp(150, `Removed a perfectly healthy ${ORGAN_NAMES[o.type].toLowerCase()}`);
            this.award(o.cond === 'ok' ? 0 : 80, o.cond === 'ok' ? 'WRONG ORGAN!' : 'EXTRACTED!', o.worldPos().clone().add(new THREE.Vector3(0, 0.6, 0)));
            if (o.cond === 'ok') this.room.gallery('gasp');
            Audio.play('squish', { pitch: 0.6 });
          }
        }
      } else if (s.empty) {
        // look for a matching organ to connect
        for (const e of this.entities) {
          if (e.kind !== 'organ' || e.type !== s.type || e.connected || e.dead || e.binned || e.snapping) continue;
          if (e.worldPos().distanceTo(s.pos) < (this.touchAssist ? 1.45 : 0.95) && e.body.velocity.length() < 6) {
            P.connectOrgan(e, s);
            break;
          }
        }
      }
    }
  }

  checkBinAndFloor(dt) {
    for (const e of [...this.entities]) {
      if (e.dead || e.held || e.body.type !== CANNON.Body.DYNAMIC) continue;
      const p = e.worldPos();
      if (!e.binned) for (const B of LAYOUT.bins) if (Math.hypot(p.x - B.x, p.z - B.z) < B.r - 0.05 && p.y < B.rim && p.y > B.bottom - 1) {
        e.binned = true; e.binT = 0;
        this.onBinned(e, B);
        break;
      }
      if (e.binned) { e.binT += dt; if (e.binT > 2.2) this.removeEntity(e); continue; }
      // anything you still need that lands somewhere you can't reach comes back to its place (never get stuck)
      if (e.kind === 'tool' || (e.kind === 'organ' && e.cond === 'new' && !e.connected) || (e.kind === 'prop' && !e.tags.has('foreign'))) {
        const C = LAYOUT.cooler;
        const inCooler = p.x > C.x0 && p.x < C.x1 && p.z > C.z0 && p.z < C.z1;
        const lost = (p.y < -0.7 && !inCooler) || p.x < -12.7 || p.x > 13.7 || p.z < -6.7 || p.z > 7.7 || p.y > 14;
        e.lostT = lost ? (e.lostT || 0) + dt : 0;
        if (e.lostT > 1.0 && p.y > LAYOUT.floorY + 2.5) { e.lostT = -9; this.respawnHome(e); }
      }
      if (p.y < LAYOUT.floorY + 2.5 || p.y < -30 || Math.abs(p.x) > 30 || Math.abs(p.z) > 30) {
        e.floorT += dt;
        if (e.floorT > 0.9) this.onFloor(e);
      } else e.floorT = 0;
    }
  }
  onBinned(e, B = LAYOUT.bin) {
    const dist = e.releasePos ? Math.hypot(e.releasePos.x - B.x, e.releasePos.z - B.z) : 0;
    const p = new THREE.Vector3(B.x, B.rim + 1, B.z);
    Audio.play('bin', { x: B.x });
    this.stats.binned++;
    const long = dist > 7 && e.releasedAt && this.time - e.releasedAt < 2.5;
    if (long) { this.stats.longShots++; this.award(200, 'NOTHING BUT NET!', p, 1.3); Audio.play('swish'); this.room.gallery('cheer'); Audio.play('cheer', { vol: 0.6 }); this.fx.confetti(p, 30); bus.emit('longshot'); }
    if (e.kind === 'organ') {
      this.stats.organsBinned++;
      if (e.cond === 'new') { this.malp(200, `Threw the new ${ORGAN_NAMES[e.type].toLowerCase()} in the trash`); this.popupWorld(p, 'THAT WAS THE NEW ONE!', 'bad'); this.respawnNew(e); }
      else if (e.cond === 'ok') { this.malp(100, `Binned a healthy ${ORGAN_NAMES[e.type].toLowerCase()}`); }
      else if (!long) this.award(60, 'DISPOSED!', p);
    } else if (e.tags.has('foreign')) { this.award(120, 'FOUND IT!', p); this.counters.foundForeign++; this.counters.foreignGone = (this.counters.foreignGone || 0) + 1; }
    else if (e.tags.has('stone')) { this.award(60, 'STONE COLD!', p); this.counters.stoneGone = (this.counters.stoneGone || 0) + 1; }
    else if (e.kind === 'parasite') { this.counters.evicted++; this.award(80, 'EVICTED!', p); }
    else if (e.kind === 'tool') { if (e.empty) this.award(10, 'TIDY', p, 0.7); else { this.malp(20, null); this.popupWorld(p, 'WE NEED THAT!', 'bad'); this.respawnHome(e); } }
    else if (!long) this.award(20, 'TIDY', p, 0.7);
    bus.emit('binned', e, long);
    // binned foreign/stones are removed from the world, so count them separately
    if (e.tags.has('foreign') || e.tags.has('stone')) { e.tags.delete('foreign'); e.tags.delete('stone'); }
  }
  respawnNew(e) {
    // a fresh replacement organ arrives (with a fee)
    const C = LAYOUT.cooler;
    setTimeout(() => { if (this.ended || !this.patient) return; const o = new Organ(this, e.type, 'new', new THREE.Vector3((C.x0 + C.x1) / 2, C.floor + 1.5, (C.z0 + C.z1) / 2), 0); o.connected = false; this.addEntity(o); this.fx.sparkle(o.worldPos(), 10); }, 900);
  }
  respawnHome(e) {
    if (e.respawning) return;
    e.respawning = true;
    setTimeout(() => {
      e.respawning = false; e.lostT = 0;
      if (e.dead || e.held) return;
      e.binned = false; e.floorT = 0;
      const b = e.body;
      b.position.set(e.home.p.x, e.home.p.y + 0.4, e.home.p.z); b.quaternion.set(e.home.q.x, e.home.q.y, e.home.q.z, e.home.q.w);
      b.previousPosition.copy(b.position); b.velocity.set(0, 0, 0); b.angularVelocity.set(0, 0, 0); b.wakeUp();
      this.fx.sparkle(e.home.p, 6, 0xbfe6ff);
    }, 500);
  }
  onFloor(e) {
    e.floorT = 0;
    this.stats.drops++;
    this.room.incident();
    if (e.kind === 'tool' || e.kind === 'prop' || (e.kind === 'organ' && e.cond !== 'old') || e.kind === 'parasite') {
      if (e.kind === 'parasite') { const P = this.patient; const R = e.region; e.body.position.set(rand(R.x0 + 0.4, R.x1 - 0.4), TOP + 2, rand(R.z0 + 0.4, R.z1 - 0.4)); e.body.previousPosition.copy(e.body.position); e.body.velocity.set(0, 0, 0); this.popupWorld(e.worldPos(), 'IT CAME BACK!', 'bad'); void P; return; }
      if (e.tags.has('foreign')) { this.popupWorld(e.worldPos(), 'ON THE FLOOR. CLASSY.', 'bad'); this.counters.foreignGone = (this.counters.foreignGone || 0) + 1; e.tags.delete('foreign'); this.removeEntity(e); return; }
      this.malp(20, null);
      this.popupWorld(new THREE.Vector3(e.home.p.x, e.home.p.y + 1, e.home.p.z), 'DROPPED! −20', 'bad');
      if (e.kind === 'organ') { e.damage(10, 'drop'); }
      this.respawnHome(e);
    } else {
      this.malp(10, null);
      this.removeEntity(e);
    }
  }

  // ---------------- complications ----------------
  updateComplications(dt) {
    const P = this.patient;
    for (const c of this.complications) {
      if (c.fired) continue;
      const trig = c.at !== undefined ? this.elapsed >= c.at : c.after ? this.objectives.some((o) => o.id === c.after && o.done) : false;
      if (trig) { c.fired = true; this.startComplication(c); }
    }
    const W = this.activeComp.wake;
    if (W) {
      P.wake = Math.min(100, P.wake + dt * (W.rate || 5));
      if (P.wake >= 100) {
        if (P.mood !== 'awake' && P.mood !== 'pain') P.setMood('awake');
        W.thrashT = (W.thrashT || 0) - dt;
        if (W.thrashT <= 0) { W.thrashT = 2.4; P.thrash(0.65); P.hurt(2, new THREE.Vector3(0, TOP, 0), 'thrash', true); Audio.play('mumble', { n: 4, pitchHz: (P.traits.voice || 140) * 1.4 }); this.popupWorld(new THREE.Vector3(HEAD.x, 3.6, 0), choice(['WHERE AM I?!', 'IS THAT MY LIVER?', 'AAAAH!', 'MOMMY?!']), 'bad'); }
      } else if (P.wake > 60 && Math.random() < dt * 0.6) { Audio.play('mumble', { n: 2, pitchHz: P.traits.voice || 140 }); }
    }
    const H = this.activeComp.hiccup;
    if (H) { H.t -= dt; H.n -= dt; if (H.n <= 0) { H.n = rand(1.6, 2.8); P.thrash(0.3); Audio.play('voice', { vowel: 'i', pitchHz: 320 }); this.popupWorld(new THREE.Vector3(HEAD.x, 3.4, 0), 'HIC!', 'bad', 0.8); } if (H.t <= 0) delete this.activeComp.hiccup; }
    const B = this.activeComp.blackout;
    if (B) {
      B.t -= dt;
      this.room.spot.intensity = 0.08; this.room.hemi.intensity = 0.12;
      this.room.redLight.intensity = 2.5 + Math.sin(this.time * 6) * 2.5;
      if (B.t <= 0) { delete this.activeComp.blackout; this.room.redLight.intensity = 0; this.room.lampIntensity = this.modifiers.night ? 1.3 : 2.5; this.room.hemi.intensity = this.modifiers.night ? 0.2 : 0.5; Audio.play('clank', { pitch: 0.4 }); this.game.ui && this.game.ui.alert('POWER RESTORED', 'good'); }
    }
  }
  startComplication(c) {
    const P = this.patient;
    const ui = this.game.ui;
    Audio.play('alarm');
    if (c.type === 'wake') { this.activeComp.wake = { rate: c.rate || 5 }; ui && ui.alert('PATIENT WAKING UP! Use the blue SNOOZE JUICE', 'warn'); }
    else if (c.type === 'arrest') { P.arrest = true; ui && ui.alert('CARDIAC ARREST! Grab the DEFIBRILLATOR & zap the chest', 'warn'); this.renderer.flash(0xff2a2a, 0.35, 2); }
    else if (c.type === 'blackout') { this.activeComp.blackout = { t: c.dur || 8 }; ui && ui.alert('POWER OUTAGE!', 'warn'); }
    else if (c.type === 'hiccup') { this.activeComp.hiccup = { t: c.dur || 14, n: 0.5 }; ui && ui.alert('PATIENT HAS THE HICCUPS', 'warn'); }
    else if (c.type === 'bleed') { for (let i = 0; i < (c.n || 3); i++) P.addWound(new THREE.Vector3(rand(-2.5, 2.5), TOP + 0.02, rand(-1.8, 1.8)), 0.5, Infinity, 'burst'); ui && ui.alert('BURST VESSELS! Staple the bleeding', 'warn'); }
    this.cam.shake(0.25);
  }

  // ---------------- ER rush ----------------
  updateRush(dt) {
    this.rush.timer -= dt;
    if (this.rush.timer <= 0) { this.rush.timer = 0; this.finish(false, 'time'); }
  }
  nextRushPatient() {
    const R = this.rush;
    R.patients++;
    R.timer += 22;
    const bonus = 150 + R.patients * 25;
    R.total += bonus + Math.round(this.patient.blood * 2);
    this.game.ui && this.game.ui.alert(`PATIENT ${R.patients} SAVED! +22s`, 'good');
    Audio.play('fanfare', { vol: 0.6 });
    this.fx.confetti(new THREE.Vector3(0, 4, 0), 30);
    this.room.gallery('cheer');
    const nextDef = this.game.makeRushPatient(R.patients);
    // tear down patient-related entities, keep tools
    this.hand.release(true);
    for (const e of [...this.entities]) if (e.kind !== 'tool') this.removeEntity(e);
    for (const e of this.entities) if (e.kind === 'tool') { if (e.type.startsWith('syringe') && e.empty) { e.empty = false; if (e.info.liquid) { e.info.liquid.visible = true; e.info.liquid.scale.y = 1; e.info.liquid.position.z = 0.3; } if (e.info.plunger) e.info.plunger.position.z = -0.2; } this.respawnHome(e); }
    this.stopFlatline();
    this.patient.dispose();
    for (const s of this.staples) this.scene.remove(s); this.staples = [];
    this.fx.clearDecals();
    this.def = { ...this.def, ...nextDef };
    this.activeComp = {};
    this.buildPatient(this.def);
    const C = LAYOUT.cooler;
    (nextDef.cooler || []).forEach((type, i) => { const o = new Organ(this, type, 'new', new THREE.Vector3(C.x0 + 1.1 + i * 1.4, C.floor + 0.9, (C.z0 + C.z1) / 2), type === 'lung' || type === 'kidney' ? Math.PI / 2 : 0); o.connected = false; this.addEntity(o); });
    this.objectives = this.makeObjectives(this.def);
    this.counters = { inject: {}, staple: 0, kills: 0, evicted: 0, revives: 0, foundForeign: 0 };
    this.game.ui && this.game.ui.setupHUD(this);
    Audio.play('gurney');
  }

  // ---------------- end ----------------
  die() {
    const P = this.patient;
    P.dead = true; P.setMood('dead');
    this.room.gallery('gasp'); Audio.play('gasp');
    this.startFlatline();
    this.finish(false, 'dead');
  }
  finish(success, why) {
    if (this.ended) return;
    this.setCoach(null);
    this.ended = true; this.running = false;
    this.hand.enabled = true;
    const P = this.patient;
    if (success) {
      P.setMood('happy');
      this.slowmo(1.2, 0.35);
      Audio.play('fanfare');
      this.fx.confetti(new THREE.Vector3(-1, 4, 0), 60);
      this.room.gallery('cheer'); Audio.play('cheer');
      this.renderer.flash(0xffffff, 0.35, 3);
    } else {
      this.renderer.fx.desat = 0.85;
      this.slowmo(1.4, 0.3);
      Audio.play('fail');
    }
    const res = this.computeResult(success, why);
    setTimeout(() => { this.stopFlatline(); this.game.onLevelEnd(res); }, success ? 1600 : 2200);
  }
  computeResult(success, why) {
    const P = this.patient;
    const def = this.def;
    const time = this.elapsed;
    // left inside the patient
    const left = [];
    if (success) for (const e of this.entities) {
      if (e.dead || e.kind === 'organ' || e.kind === 'lid' || e.kind === 'bone' || e.kind === 'debris') continue;
      if (P.regionAt(e.worldPos())) left.push(e);
    }
    for (const e of left) this.malp(100, `Left a ${e.name.toLowerCase()} inside the patient`);
    const base = success ? 400 + this.objectives.length * 150 : 0;
    const par = def.par * (this.touchAssist ? 1.3 : 1) + (this.closing ? 45 : 0);
    const timeBonus = success && !this.rush ? Math.max(0, Math.round((par - time) * 4)) : 0;
    const bloodBonus = success ? Math.round(Math.max(0, P.blood) * 5) : 0;
    const chaosMul = this.settings.chaos === 2 ? 1.25 : this.settings.chaos === 0 ? 0.85 : 1;
    let total = this.rush ? this.rush.total : Math.max(0, Math.round((base + timeBonus + bloodBonus + this.style - this.penalty) * chaosMul));
    if (!success && !this.rush) total = Math.round(this.style * 0.25);
    const stars = success && !this.rush ? 1 + (P.blood >= 50 ? 1 : 0) + (time <= par ? 1 : 0) : 0;
    return {
      success, why, time, blood: Math.max(0, P.blood), stars, base, timeBonus, bloodBonus, style: this.style, penalty: this.penalty, malpractice: this.malpractice,
      total, chaosMul, bestCombo: this.bestCombo, stats: this.stats, def, mode: this.mode, rush: this.rush, leftInside: left.length,
    };
  }

  clear() {
    this.unbindEvents();
    this.coach = null; this.seams = []; this.bleeders = []; this.closing = false;
    this.stopFlatline();
    if (this.hand) { this.hand.release(true); }
    for (const e of [...this.entities]) this.removeEntity(e);
    this.entities = []; this.parasites = [];
    if (this.patient) { this.patient.dispose(); this.patient = null; }
    for (const s of this.staples) this.scene.remove(s); this.staples = [];
    this.fx.clearDecals(); this.fx.hideBeam();
    this.guide.visible = false;
    this.room.redLight.intensity = 0;
    this.activeComp = {};
    this.running = false; this.ended = true;
    this.timeScale = 1; this.slowT = 0; this.hitstopT = 0;
  }
}
