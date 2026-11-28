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

  // ---- touch (enabled only when the SDK says device is mobile/tablet) ----
  enableTouch(root) {
    if (this.touchMode) return;
    this.touchMode = true;
    const pad = document.createElement('div');
    pad.className = 'touch-pad';
    pad.innerHTML = `
      <div class="tp-left">
        <button data-k="rotL">⟲</button><button data-k="rotR">⟳</button>
        <button data-k="up">▲</button><button data-k="down">▼</button>
      </div>
      <div class="tp-right">
        <button data-k="use" class="tp-use">USE</button>
        <button data-k="grab" class="tp-grab">GRAB</button>
      </div>`;
    root.appendChild(pad);
    this.touchPad = pad;
    for (const b of pad.querySelectorAll('button')) {
      const k = b.dataset.k;
      const on = (e) => { e.preventDefault(); e.stopPropagation(); this.touch[k] = true; b.classList.add('on'); if (k === 'grab') this.mouse.leftPressed = true; if (k === 'use') pressed.add('Space'); };
      const off = (e) => { e.preventDefault(); e.stopPropagation(); this.touch[k] = false; b.classList.remove('on'); };
      b.addEventListener('touchstart', on, { passive: false });
      b.addEventListener('touchend', off, { passive: false });
      b.addEventListener('touchcancel', off, { passive: false });
    }
    // drag anywhere else on the game to move the hand (relative, like a trackpad)
    let last = null;
    this.el.addEventListener('touchstart', (e) => { const t = e.changedTouches[0]; last = { x: t.clientX, y: t.clientY, id: t.identifier }; e.preventDefault(); }, { passive: false });
    this.el.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (!last || t.identifier !== last.id) continue;
        const r = this.el.getBoundingClientRect();
        this.cursor.x = clamp(this.cursor.x + ((t.clientX - last.x) * 2.4) / r.width, -1, 1);
        this.cursor.y = clamp(this.cursor.y - ((t.clientY - last.y) * 2.4) / r.height, -1, 1);
        last.x = t.clientX; last.y = t.clientY;
      }
    }, { passive: false });
    this.el.addEventListener('touchend', () => { last = null; }, { passive: false });
  },
  showTouch(on) { if (this.touchPad) this.touchPad.style.display = on ? '' : 'none'; },
};
