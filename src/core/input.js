// Input: virtual cursor (pointer-lock confined to the game, as required for
// mouse-gesture games on CrazyGames), keyboard by physical key code (works on
// AZERTY/QWERTZ), wheel, and optional touch controls.
import { clamp } from './util.js';

const keys = new Set();
const pressed = new Set();
const released = new Set();

export const Input = {
  el: null,
  cursor: { x: 0, y: 0 },        // NDC -1..1
  locked: false,
  wantLock: false,               // gameplay wants pointer lock
  lockSupported: 'pointerLockElement' in document,
  lockFailed: false,
  mouse: { left: false, right: false, leftPressed: false, leftReleased: false, rightPressed: false },
  wheel: 0,
  sens: 1,
  touchMode: false,
  touch: { grab: false, use: false, down: false, up: false, rotL: false, rotR: false },
  onUnlock: null,                // callback when lock lost during gameplay (-> pause)
  layoutMap: null,
  lastMoveTime: 0,
  speed: 0,                      // cursor speed (NDC/s) for "whoosh" effects
  travel: 0,                     // total cursor distance travelled (NDC)

  init(el) {
    this.el = el;
    const prevent = (e) => e.preventDefault();
    el.addEventListener('contextmenu', prevent);
    document.addEventListener('contextmenu', prevent);
    window.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.wheel += clamp(e.deltaY, -120, 120) / 120;
    }, { passive: false });

    window.addEventListener('keydown', (e) => {
      // stop the page from scrolling inside the CrazyGames iframe
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
      if (!keys.has(e.code)) pressed.add(e.code);
      keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => { keys.delete(e.code); released.add(e.code); });
    window.addEventListener('blur', () => { keys.clear(); this.mouse.left = this.mouse.right = false; });

    el.addEventListener('mousedown', (e) => {
      if (this.wantLock && !this.locked && this.lockSupported && !this.lockFailed) this.requestLock();
      if (e.button === 0) { this.mouse.left = true; this.mouse.leftPressed = true; }
      if (e.button === 2) { this.mouse.right = true; this.mouse.rightPressed = true; }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) { if (this.mouse.left) this.mouse.leftReleased = true; this.mouse.left = false; }
      if (e.button === 2) this.mouse.right = false;
    });
    window.addEventListener('mousemove', (e) => {
      const now = performance.now();
      const ox = this.cursor.x, oy = this.cursor.y;
      if (this.locked) {
        const r = el.getBoundingClientRect();
        const k = 2 * this.sens;
        this.cursor.x = clamp(this.cursor.x + (e.movementX * k) / r.width, -1, 1);
        this.cursor.y = clamp(this.cursor.y - (e.movementY * k) / r.height, -1, 1);
      } else {
        const r = el.getBoundingClientRect();
        if (r.width === 0) return;
        this.cursor.x = clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1, 1);
        this.cursor.y = clamp(-(((e.clientY - r.top) / r.height) * 2 - 1), -1, 1);
      }
      const dt = Math.max(1, now - this.lastMoveTime) / 1000;
      const dist = Math.hypot(this.cursor.x - ox, this.cursor.y - oy);
      this.travel += dist;
      this.speed = dist / dt;
      this.lastMoveTime = now;
    });
    document.addEventListener('pointerlockchange', () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === el;
      if (was && !this.locked && this.wantLock && this.onUnlock) this.onUnlock();
    });
    document.addEventListener('pointerlockerror', () => { this.lockFailed = true; this.locked = false; });

    if (navigator.keyboard && navigator.keyboard.getLayoutMap) {
      navigator.keyboard.getLayoutMap().then((m) => { this.layoutMap = m; }).catch(() => {});
    }
  },

  requestLock() {
    if (!this.lockSupported || this.lockFailed) return;
    try {
      const p = this.el.requestPointerLock();
      if (p && p.catch) p.catch(() => { this.lockFailed = true; });
    } catch { this.lockFailed = true; }
  },
  releaseLock() { if (document.pointerLockElement) document.exitPointerLock(); },
  setGameplay(on) {
    this.wantLock = on;
    if (!on) this.releaseLock();
  },

  // human-readable key label for a physical code (adapts to keyboard layout)
  label(code) {
    if (this.layoutMap && this.layoutMap.get(code)) return this.layoutMap.get(code).toUpperCase();
    if (code.startsWith('Key')) return code.slice(3);
    if (code === 'Space') return 'SPACE';
    if (code.startsWith('Shift')) return 'SHIFT';
    return code.replace('Arrow', '');
  },

  down(code) { return keys.has(code); },
  pressed(code) { return pressed.has(code); },
  any(...codes) { return codes.some((c) => keys.has(c)); },
  anyPressed(...codes) { return codes.some((c) => pressed.has(c)); },

  // derived gameplay intents
  get grip() { return this.mouse.left || this.touch.grab; },
  get gripPressed() { return this.mouse.leftPressed; },
  get pressDown() { return this.mouse.right || this.any('ShiftLeft', 'ShiftRight', 'KeyS', 'ArrowDown') || this.touch.down; },
  get raise() { return this.any('KeyW', 'ArrowUp') || this.touch.up; },
  get use() { return this.down('Space') || this.down('KeyF') || this.touch.use; },
  get usePressed() { return this.pressed('Space') || this.pressed('KeyF'); },
  get rotate() { return (this.any('KeyE', 'ArrowRight') || this.touch.rotR ? 1 : 0) - (this.any('KeyQ', 'ArrowLeft') || this.touch.rotL ? 1 : 0); },

  endFrame() {
    pressed.clear(); released.clear();
    this.mouse.leftPressed = false; this.mouse.leftReleased = false; this.mouse.rightPressed = false;
    this.wheel = 0;
  },

  // ---- touch controls (enabled from SDK systemInfo; without the SDK: coarse pointer or first real touch) ----
  unlatchGrab() { this.grabLatched = false; this.touch.grab = false; const b = this.touchPad && this.touchPad.querySelector('.tp-grab'); if (b) b.classList.remove('on'); },
  setGrabLabel(holding) { const b = this.touchPad && this.touchPad.querySelector('.tp-grab'); if (b && b.dataset.label !== String(holding)) { b.dataset.label = String(holding); b.textContent = holding ? 'DROP' : 'GRAB'; } },
  haptic(ms = 12) { if (this.touchMode && navigator.vibrate) { try { navigator.vibrate(ms); } catch { /* not allowed */ } } },
  enableTouch(root) {
    if (this.touchMode) return;
    this.touchMode = true;
    document.body.classList.add('touch');
    const pad = document.createElement('div');
    pad.className = 'touch-pad';
    pad.innerHTML = `
      <div class="tp-left">
        <button data-k="up" class="tp-s" aria-label="Lift hand">▲<small>LIFT</small></button>
        <div class="tp-row"><button data-k="rotL" class="tp-s" aria-label="Rotate left">⟲</button><button data-k="rotR" class="tp-s" aria-label="Rotate right">⟳</button></div>
      </div>
      <div class="tp-right">
        <button data-k="use" class="tp-use">USE</button>
        <button data-k="down" class="tp-down">PRESS</button>
        <button data-k="grab" class="tp-grab">GRAB</button>
      </div>`;
    root.appendChild(pad);
    this.touchPad = pad;
    for (const b of pad.querySelectorAll('button')) {
      const k = b.dataset.k;
      const on = (e) => {
        e.preventDefault(); e.stopPropagation();
        if (k === 'grab') {
          // tap toggles (grab / drop), a long press works like holding the mouse button
          if (this.grabLatched) { this.unlatchGrab(); b.dataset.release = '1'; return; }
          b.dataset.release = ''; this.grabT0 = e.timeStamp || performance.now();
          this.touch.grab = true; b.classList.add('on');
          this.mouse.leftPressed = true; this.haptic(10);
          return;
        }
        if (this.touch[k]) return;
        this.touch[k] = true; b.classList.add('on');
        if (k === 'use') pressed.add('Space');
      };
      const off = (e) => {
        e.preventDefault(); e.stopPropagation();
        if (k === 'grab') {
          if (b.dataset.release) { b.dataset.release = ''; return; }
          if ((e.timeStamp || performance.now()) - (this.grabT0 || 0) < 320) { this.grabLatched = true; return; }
          this.touch.grab = false; b.classList.remove('on'); return;
        }
        this.touch[k] = false; b.classList.remove('on');
      };
      b.addEventListener('touchstart', on, { passive: false });
      b.addEventListener('touchend', off, { passive: false });
      b.addEventListener('touchcancel', off, { passive: false });
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    // one finger anywhere on the game moves the hand (relative, like a trackpad: precise on small screens)
    const drag = new Map();
    const start = (e) => {
      if (e.target.closest && e.target.closest('.touch-pad button, .hudbtns, .btn, .screen:not(.hud)')) return;
      for (const t of e.changedTouches) drag.set(t.identifier, { x: t.clientX, y: t.clientY });
      if (this.wantLock) e.preventDefault();
    };
    const move = (e) => {
      if (!drag.size) return;
      if (this.wantLock) e.preventDefault();
      const r = this.el.getBoundingClientRect();
      const k = 2.1 * this.sens * (r.width < 700 ? 1.15 : 1);
      for (const t of e.changedTouches) {
        const d = drag.get(t.identifier);
        if (!d) continue;
        const nx = clamp(this.cursor.x + ((t.clientX - d.x) * k) / r.width, -1, 1);
        const ny = clamp(this.cursor.y - ((t.clientY - d.y) * k) / r.height, -1, 1);
        this.travel += Math.hypot(nx - this.cursor.x, ny - this.cursor.y);
        this.cursor.x = nx; this.cursor.y = ny;
        d.x = t.clientX; d.y = t.clientY;
      }
    };
    const end = (e) => { for (const t of e.changedTouches) drag.delete(t.identifier); };
    window.addEventListener('touchstart', start, { passive: false });
    window.addEventListener('touchmove', move, { passive: false });
    window.addEventListener('touchend', end, { passive: true });
    window.addEventListener('touchcancel', end, { passive: true });
    if (this.onTouchEnabled) this.onTouchEnabled();
  },
  showTouch(on) { if (this.touchPad) this.touchPad.style.display = on ? '' : 'none'; },
};
