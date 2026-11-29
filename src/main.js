import './ui/ui.css';
import * as THREE from 'three';
import { SDK } from './core/sdk.js';
import { Save } from './core/save.js';
import { Audio } from './core/audio.js';
import { Input } from './core/input.js';
import { clamp, updateTweens, todayKey, dayDiff, bus } from './core/util.js';
import { Renderer } from './gfx/renderer.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Physics } from './game/physics.js';
import { Room, THEMES } from './game/room.js';
import { FX, CameraRig } from './game/fx.js';
import { Hand } from './game/hand.js';
import { Level, CAMS } from './game/level.js';
import { LEVELS, WARDS, rushLevelDef, rushPatient, dailyChallenge, levelIndex } from './game/levels.js';
import { rankFor, checkAchievements, completionPct, isUnlocked, nextLevel, DAILY_REWARDS } from './game/progression.js';
import { UI } from './ui/ui.js';

let FIXED = 1 / 120;
const bootbar = document.getElementById('bootbar');
const setBoot = (p) => { if (bootbar) bootbar.style.width = Math.round(p * 100) + '%'; };

// Menu "attract mode" patient
const MENU_DEF = {
  id: 'menu', ward: -1, title: 'Menu', proc: '', par: 999, camera: 'torso',
  patient: { name: 'Menu', age: 40, kind: 'human', traits: { skin: 0xe0a47a, hair: 'bowl', hairColor: 0x6b3a1f, mustache: true, voice: 120 } },
  lids: ['chest', 'belly'], ribs: false, organs: {}, cooler: ['heart', 'kidney'], tools: ['scalpel', 'hammer', 'saw', 'syringe', 'stapler'], props: [['mug', 'tray']], objectives: [],
};

class Game {
  async boot() {
    setBoot(0.05);
    await SDK.init();
    SDK.loadingStart();
    setBoot(0.2);
    Save.load();
    // fonts are used inside canvas textures, make sure they're ready
    try { await Promise.race([Promise.all(['40px "Lilita One"', '30px "Permanent Marker"', '40px "VT323"', '20px "Nunito"'].map((f) => document.fonts.load(f))), new Promise((r) => setTimeout(r, 2500))]); } catch { /* */ }
    setBoot(0.35);
    const gameEl = document.getElementById('game');
    this.renderer = new Renderer(gameEl);
    this.scene = new THREE.Scene();
    // image-based lighting so wet organs, latex and steel get real reflections
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer.renderer);
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      this.scene.environmentIntensity = 0.4;
      pmrem.dispose();
    } catch (e) { console.warn('env map failed', e); }
    this.camera = new THREE.PerspectiveCamera(44, 16 / 9, 0.3, 120);
    this.camRig = new CameraRig(this.camera);
    this.renderer.onResize = (w, h) => {
      const a = w / h;
      this.camera.aspect = a;
      // keep the whole table in view on any aspect (phones in portrait get a wider lens)
      const hHalf = Math.atan(Math.tan((22 * Math.PI) / 180) * 1.78);
      this.camera.fov = a >= 1.7 ? 44 : Math.min(100, (2 * Math.atan(Math.tan(hHalf) / a) * 180) / Math.PI);
      // phones: a normal lens, the camera moves to frame the operating area instead (any orientation)
      if (Input.touchMode) this.camera.fov = a < 1 ? 52 : 44;
      this.camera.updateProjectionMatrix();
      if (this.level && this.level.touchAssist && this.state !== 'menu') this.level.applyTouchView(true);
      this.fx && this.fx.setScale(this.renderer.rt.height);
    };
    this.ph = new Physics();
    setBoot(0.5);
    this.room = new Room(this.scene, this.ph);
    this.room.applyTheme(THEMES[Save.data.themes.equipped] || THEMES.standard);
    this.level = null;
    this.fx = new FX(this.scene, { patient: null, layout: null });
    this.hand = new Hand({ scene: this.scene, ph: this.ph, level: null });
    this.level = new Level(this);
    this.fx.level = this.level;
    this.hand.level = this.level;
    setBoot(0.7);
    this.ui = new UI(document.getElementById('ui'), this);
    Input.init(this.renderer.canvas);
    Input.onUnlock = () => { if (this.state === 'play') this.pause(); };
    this.applySettings(true);
    SDK.onSettings((s) => Audio.setMute('sdk', s.muteAudio));
    Audio.setMute('sdk', SDK.muteAudio);
    // touch controls: trust CrazyGames systemInfo when the SDK is there; otherwise coarse pointer / first real touch
    const uiRoot = document.getElementById('ui');
    Input.onTouchEnabled = () => {
      Input.showTouch(this.state === 'play');
      if (this.level && (this.state === 'play' || this.state === 'paused')) { this.level.touchAssist = true; this.renderer.resize(); this.level.applyTouchView(false); } if (Save.data.settings.quality === 'auto' && !this.autoPicked) { this.autoPicked = 'medium'; this.renderer.setQuality('medium'); } this.ui && this.ui.onTouchMode && this.ui.onTouchMode(); };
    const sdkTouch = SDK.deviceType === 'mobile' || SDK.deviceType === 'tablet';
    const coarse = !SDK.available && window.matchMedia && window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(pointer: fine)').matches;
    if (sdkTouch || coarse) Input.enableTouch(uiRoot);
    else if (!SDK.available) window.addEventListener('touchstart', () => Input.enableTouch(uiRoot), { once: true, passive: true });
    this.hand.setGlove(Save.data.gloves.equipped);
    this.renderer.resize();
    this.bindGlobal();
    setBoot(0.9);
    // warm-up render (compiles shaders before first gameplay)
    this.camRig.setPreset(CAMS.torso, true);
    this.camRig.update(0.016, null);
    this.state = 'menu';
    const firstTime = !Save.data.tutorialDone && !(Save.data.levels.a1 && Save.data.levels.a1.done);
    this.checkDaily();
    this.toMenu();
    this.renderer.render(this.scene, this.camera, 0.016, 0);
    SDK.reportProgress(completionPct(Save.data));
    setBoot(1);
    SDK.loadingStop();
    if (firstTime) {
      // land new players directly in gameplay (tutorial operation)
      this.startLevel(LEVELS[0], {});
    } else { this.ui.showTitle(); }
    // real recorded SFX + music stream in after the first playable frame (keeps initial download tiny)
    setTimeout(() => Audio.preload(), 1200);
    const boot = document.getElementById('boot');
    boot.classList.add('hide'); setTimeout(() => boot.remove(), 600);
    this.last = performance.now(); this.acc = 0; this.t = 0;
    this.fpsT = 0; this.fpsN = 0; this.autoQ = Save.data.settings.quality === 'auto';
    requestAnimationFrame((t) => this.frame(t));
  }

  bindGlobal() {
    const unlockAudio = () => { Audio.unlock(); if (!this.musicStarted) { this.musicStarted = true; this.playMusic(); } };
    window.addEventListener('pointerdown', unlockAudio, true);
    window.addEventListener('keydown', unlockAudio, true);
    document.addEventListener('touchend', () => Audio.resume(), true);
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyP' || e.code === 'Escape') { if (this.state === 'play') this.pause(); else if (this.state === 'paused' && e.code === 'KeyP') this.resume(); }
      if (e.code === 'KeyC' && this.state === 'play') this.camRig.zoomTarget = this.camRig.zoomTarget > 0 ? 0 : 1;
      if (e.code === 'KeyM') { this.userMute = !this.userMute; Audio.setMute('user', this.userMute); }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { Audio.suspend(); if (this.state === 'play') this.pause(false); }
      else Audio.resume();
    });
    bus.on('slip', () => { Save.data.stats.drops++; });
  }

  playMusic() {
    if (this.state === 'play' || this.state === 'paused') {
      const d = this.level.def;
      Audio.music.play(this.level.mode === 'rush' ? 'rush' : d.ward >= 0 ? WARDS[d.ward].music : (d.modifiers && d.modifiers.night ? 'night' : 'op'));
    } else Audio.music.play('menu');
  }

  applySettings(initial = false) {
    const S = Save.data.settings;
    Audio.setVolumes(S.master, S.music, S.sfx);
    Input.sens = S.sens;
    this.camRig.shakeOn = S.shake;
    this.fx.bloodStyle = S.blood;
    const q = S.quality === 'auto' ? (this.autoPicked || 'medium') : S.quality;
    if (q !== this.renderer.quality || initial) this.renderer.setQuality(q);
    this.autoQ = S.quality === 'auto';
    if (this.level) this.level.hintsOn = S.hints;
    if (this.level && this.level.settings) this.level.settings.chaos = S.chaos;
    if (!initial) Save.save();
  }

  // ---------------- flow ----------------
  nextLevelDef() { return nextLevel(Save.data); }
  playNext() {
    const first = !(Save.data.levels.a1 && Save.data.levels.a1.done);
    if (first) return this.startLevel(LEVELS[0], {});
    const n = this.nextLevelDef();
    if (n) this.ui.showBrief(n); else this.ui.showBoard();
  }
  startRush() { this.startLevel(rushLevelDef(), { mode: 'rush' }); }
  makeRushPatient(n) { return rushPatient(n); }

  startLevel(def, opts = {}) {
    this.lastStart = { def, opts };
    this.ui.only();
    const S = Save.data;
    const mode = opts.mode || 'campaign';
    this.level.start(def, {
      mode, upgrades: S.upgrades, settings: { ...S.settings }, glove: S.gloves.equipped, laser: S.laser,
      skipTutorial: def.tutorial && S.tutorialDone && (S.levels[def.id] && S.levels[def.id].done),
    });
    if (def.startBlood) this.level.patient.blood = def.startBlood;
    this.camRig.orbit = false;
    this.ui.setupHUD(this.level);
    this.state = 'play';
    Input.setGameplay(true);
    Input.showTouch(true);
    SDK.setContext({ level: def.id, mode });
    SDK.gameplayStart();
    this.playMusic();
    Audio.play('gurney', { vol: 0.7 });
    this.levelStartT = performance.now();
  }
  retry() { if (this.lastStart) this.startLevel(this.lastStart.def.id === 'rush' ? rushLevelDef() : this.lastStart.def, this.lastStart.opts); }
  restartLevel() { this.ui.hidePause(); this.retry(); }
  quitLevel() {
    this.ui.hidePause();
    const d = this.level.def;
    this.toMenu();
    this.ui.showTitle();
  }
  toMenu() {
    SDK.gameplayStop();
    SDK.clearContext();
    Input.setGameplay(false);
    Input.showTouch(false);
    this.state = 'menu';
    this.level.start(MENU_DEF, { mode: 'menu', settings: { ...Save.data.settings, hints: false }, glove: Save.data.gloves.equipped, upgrades: {} });
    this.level.running = false;
    this.camRig.orbit = true;
    this.ui.unmount('hud');
    if (this.musicStarted) Audio.music.play('menu');
  }
  pause(showMenu = true) {
    if (this.state !== 'play') return;
    this.state = 'paused';
    Input.setGameplay(false);
    if (showMenu !== false) SDK.gameplayStop();
    this.ui.showPause();
    Audio.music.setIntensity(0);
  }
  resume() {
    if (this.state !== 'paused') return;
    this.ui.hidePause();
    this.state = 'play';
    Input.setGameplay(true);
    Input.requestLock();
    SDK.gameplayStart();
    this.last = performance.now();
  }

  // natural break -> midgame ad (no-op during Basic Launch: SDK replies adsDisabled)
  async breakThen(fn) {
    let shown = false;
    const t = setTimeout(() => { shown = true; this.ui.adOverlay(true); }, 200);
    await SDK.requestMidgame({ onStart: () => { Audio.setMute('ad', true); this.ui.adOverlay(true); }, onEnd: () => Audio.setMute('ad', false) });
    clearTimeout(t);
    Audio.setMute('ad', false);
    this.ui.adOverlay(false);
    void shown;
    fn();
  }

  onLevelEnd(res) {
    SDK.gameplayStop();
    Input.setGameplay(false);
    Input.showTouch(false);
    this.state = 'results';
    const S = Save.data; const st = S.stats;
    st.ops++; if (res.success) st.wins++; else if (res.why === 'dead') st.deaths++;
    st.drops += res.stats.drops; st.binned += res.stats.binned; st.ribs += res.stats.ribs; st.cuts += res.stats.cuts; st.injections += res.stats.injections;
    st.bestCombo = Math.max(st.bestCombo, res.bestCombo);
    st.playTime += res.time;
    const prevXp = S.xp; const prevRank = rankFor(prevXp);
    let coins = Math.round(res.total / (res.success ? 8 : 10));
    let best = false;
    if (res.mode === 'campaign' && res.def.id !== 'menu') {
      const L = Save.level(res.def.id);
      L.plays++;
      if (res.success) {
        L.done = true;
        L.stars = Math.max(L.stars, res.stars);
        if (res.total > L.best) { best = L.best > 0; L.best = res.total; }
        if (L.bestTime === null || res.time < L.bestTime) L.bestTime = Math.round(res.time);
        if (res.def.id === 'a1') S.tutorialDone = true;
      }
    } else if (res.mode === 'daily' && res.success && S.daily.challengeDone !== Save.today) {
      S.daily.challengeDone = Save.today; coins += 300;
      this.ui.toast('📅', 'Daily Challenge complete!', '+300 bonus coins');
    } else if (res.mode === 'rush') {
      st.erPatients += res.rush.patients;
      if (res.total > S.er.best) { best = S.er.best > 0; S.er.best = res.total; S.er.bestPatients = Math.max(S.er.bestPatients, res.rush.patients); if (best) SDK.happytime(); }
      coins = Math.round(res.total / 9);
    }
    const xp = res.success || res.mode === 'rush' ? res.total : Math.round(res.total * 0.5);
    S.coins += coins; S.coinsEarned += coins; S.xp += xp;
    const newRank = rankFor(S.xp);
    if (newRank.i > prevRank.i) { setTimeout(() => { this.ui.toast('🎖️', `Promoted: ${newRank.name}!`, 'New rank unlocked'); Audio.play('fanfare'); }, 1800); SDK.happytime(); }
    const unlocked = checkAchievements(S, { result: res });
    unlocked.forEach((a, i) => setTimeout(() => { this.ui.toast(a.icon, `Award: ${a.name}`, a.desc); Audio.play('unlock'); }, 2200 + i * 900));
    if (res.success && res.mode === 'campaign' && res.def.id === 'c4' && Save.level('c4').plays === 1) SDK.happytime();
    SDK.reportProgress(completionPct(S));
    Save.save(true);
    let nextDef = null;
    if (res.mode === 'campaign' && res.success) {
      const i = levelIndex(res.def.id);
      const n = LEVELS[i + 1];
      if (n && isUnlocked(S, n).ok) nextDef = n;
    }
    this.ui.showResults(res, { coins, xp, best, prevProg: prevRank.i === newRank.i ? prevRank.prog : 0, newProg: newRank.prog, nextDef });
  }

  checkAch() { const u = checkAchievements(Save.data, {}); u.forEach((a) => this.ui.toast(a.icon, `Award: ${a.name}`, a.desc)); if (u.length) Save.save(); }

  checkDaily() {
    const D = Save.data.daily; const today = todayKey();
    if (D.last === today) return;
    D.streak = D.last && dayDiff(D.last, today) === 1 ? D.streak + 1 : 1;
    D.last = today;
    this.pendingDaily = { streak: D.streak, reward: DAILY_REWARDS[Math.min(D.streak, 7) - 1] };
    Save.save();
  }
  maybeShowDaily() {
    if (!this.pendingDaily || this.state === 'play' || this.state === 'results') return;
    const p = this.pendingDaily; this.pendingDaily = null;
    setTimeout(() => this.ui.showDailyBonus(p.streak, p.reward, () => { Save.data.coins += p.reward; Save.data.coinsEarned += p.reward; Save.save(); this.checkAch(); if (this.ui.screens.title) this.ui.showTitle(); else if (this.ui.screens.board) this.ui.showBoard(this.ui.boardWard); }), 500);
  }

  // ---------------- loop ----------------
  frame(now) {
    requestAnimationFrame((t) => this.frame(t));
    let dtReal = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (dtReal <= 0) dtReal = 0.0001;
    this.t += dtReal;
    const L = this.level;
    const ts = L ? L.timeScale : 1;
    const dt = dtReal * ts;
    // phones in portrait see the rotate prompt: the operation waits (no bleeding out behind it)
    const portraitHold = Input.touchMode && this.state === 'play' && innerHeight > innerWidth * 1.05;
    if (!portraitHold && (this.state === 'play' || this.state === 'results' || this.state === 'menu')) {
      if (this.state === 'menu') this.menuCursor(dtReal);
      this.acc += dt;
      let n = 0;
      const maxSteps = Input.touchMode ? 4 : 8;
      if (Input.touchMode) FIXED = 1 / 90; // lighter physics on phones (still a fixed step: same behaviour at any refresh rate)
      while (this.acc >= FIXED && n < maxSteps) { L.fixedUpdate(FIXED); this.ph.world.step(FIXED); this.acc -= FIXED; n++; }
      if (n >= maxSteps) this.acc = 0;
      L.update(dt, clamp(this.acc / FIXED, 0, 1));
      if (this.state === 'play') this.ui.updateHUD(L, dtReal);
    }
    updateTweens(dtReal);
    const focus = this.state === 'play' ? L.hand.mesh.position : null;
    this.camRig.update(dtReal, focus);
    this.renderer.render(this.scene, this.camera, dtReal, this.t);
    Input.endFrame();
    // auto quality
    if (this.autoQ && this.state === 'play') {
      this.fpsT += dtReal; this.fpsN++;
      if (this.fpsT > (Input.touchMode ? 2.5 : 4)) {
        const fps = this.fpsN / this.fpsT; this.fpsT = 0; this.fpsN = 0;
        if (fps < (Input.touchMode ? 45 : 38) && this.renderer.quality !== 'low') { this.autoPicked = this.renderer.quality === 'high' ? 'medium' : 'low'; this.renderer.setQuality(this.autoPicked); this.qLocked = true; }
        else if (fps > 57 && this.renderer.quality === 'low' && !this.qLocked) { this.autoPicked = 'medium'; this.renderer.setQuality('medium'); this.qLocked = true; }
      }
    }
  }
  menuCursor(dt) {
    const t = this.t;
    this.level.hand.cursorOverride = { x: Math.sin(t * 0.55) * 0.35 + 0.05, y: Math.sin(t * 0.8) * 0.18 - 0.05 };
  }
}

const game = new Game();
if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { __game: game, __input: Input, __levels: LEVELS, __audio: Audio });
game.boot().catch((e) => { console.error(e); const b = document.querySelector('#boot .t'); if (b) b.textContent = 'Something went wrong. Please reload.'; });
