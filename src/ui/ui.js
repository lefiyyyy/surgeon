import * as THREE from 'three';
import { LEVELS, WARDS, MODIFIERS, dailyChallenge } from '../game/levels.js';
import { RANKS, rankFor, UPGRADES, GLOVES, THEMES, ACHIEVEMENTS, LASER_PRICE, DAILY_REWARDS, totalStars, MAX_STARS, isUnlocked } from '../game/progression.js';
import { ORGAN_NAMES, TOOL_NAMES } from '../game/items.js';
import { Save } from '../core/save.js';
import { SDK } from '../core/sdk.js';
import { Audio } from '../core/audio.js';
import { Input } from '../core/input.js';
import { formatTime, clamp, choice, rand } from '../core/util.js';

const $ = (sel, root = document) => root.querySelector(sel);
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const TIPS = [
  'Hold RIGHT CLICK (or SHIFT) to press tools down. Gentle! Like icing a cake. A very wet cake.',
  'Blood running low? Stab them with a red Blood Booster. Any limb works. Mostly.',
  'Ribs in the way? Hammer them, saw them, or punch them if you hate your knuckles.',
  'Toss old organs in the bin from far away. The interns in the gallery LOVE a trick shot.',
  'The Staple Gun stops bleeding spots. Point, SPACE, done. Like a very angry office.',
  'An empty chest bleeds fast. Swap organs quickly — hearts don\'t wait.',
  'Please do not leave tools inside the patient. We have had... complaints.',
  'Scroll the mouse wheel to lift or lower your hand. W lifts it too.',
  'Q and E rotate your wrist. Useful for aiming saws. Allegedly.',
  'Dropped something on the floor? We\'ll sterilize it. For a small fee.',
  'Yank too hard and you\'ll tear the skin. Fast, yes. Classy, no.',
];

// ---------------- SVG bits ----------------
const ICON = {
  mouse: `<svg viewBox="0 0 48 48"><rect x="12" y="4" width="24" height="40" rx="12" fill="#f6efe1" stroke="#1d1424" stroke-width="3"/><line x1="24" y1="4" x2="24" y2="20" stroke="#1d1424" stroke-width="3"/><path d="M4 24h5M39 24h5M24 0v0" stroke="#ff5d5d" stroke-width="3" stroke-linecap="round"><animate attributeName="opacity" values="1;.2;1" dur="1s" repeatCount="indefinite"/></path></svg>`,
  lmb: `<svg viewBox="0 0 48 48"><rect x="12" y="4" width="24" height="40" rx="12" fill="#f6efe1" stroke="#1d1424" stroke-width="3"/><path d="M12 16a12 12 0 0 1 12-12v16H12z" fill="#5fe0b7" stroke="#1d1424" stroke-width="3"><animate attributeName="fill" values="#5fe0b7;#ffcc4d;#5fe0b7" dur=".8s" repeatCount="indefinite"/></path><line x1="24" y1="4" x2="24" y2="20" stroke="#1d1424" stroke-width="3"/></svg>`,
  rmb: `<svg viewBox="0 0 48 48"><rect x="12" y="4" width="24" height="40" rx="12" fill="#f6efe1" stroke="#1d1424" stroke-width="3"/><path d="M36 16a12 12 0 0 0-12-12v16h12z" fill="#ff8fc8" stroke="#1d1424" stroke-width="3"><animate attributeName="fill" values="#ff8fc8;#ffcc4d;#ff8fc8" dur=".8s" repeatCount="indefinite"/></path><line x1="24" y1="4" x2="24" y2="20" stroke="#1d1424" stroke-width="3"/></svg>`,
  throw: `<svg viewBox="0 0 48 48"><path d="M6 38 Q20 4 40 20" fill="none" stroke="#1d1424" stroke-width="3" stroke-dasharray="4 4"><animate attributeName="stroke-dashoffset" values="16;0" dur=".6s" repeatCount="indefinite"/></path><rect x="32" y="22" width="12" height="18" rx="2" fill="#ff5d5d" stroke="#1d1424" stroke-width="3"/><circle cx="8" cy="36" r="5" fill="#e0485f" stroke="#1d1424" stroke-width="3"/></svg>`,
  finger: `<svg viewBox="0 0 48 48"><path d="M20 44V22a3 3 0 0 1 6 0v10l10 2a4 4 0 0 1 3 5l-2 5" fill="#f6efe1" stroke="#1d1424" stroke-width="3" stroke-linejoin="round"/><circle cx="23" cy="10" r="5" fill="none" stroke="#ff5d5d" stroke-width="3"><animate attributeName="r" values="3;8;3" dur="1s" repeatCount="indefinite"/></circle></svg>`,
  pause: `<svg viewBox="0 0 24 24" class="ico"><rect x="5" y="4" width="5" height="16" rx="1.5" fill="currentColor"/><rect x="14" y="4" width="5" height="16" rx="1.5" fill="currentColor"/></svg>`,
  back: `<svg viewBox="0 0 24 24" class="ico"><path d="M15 4 7 12l8 8" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  gear: `<svg viewBox="0 0 24 24" class="ico"><path fill="currentColor" d="M12 8.5A3.5 3.5 0 1 0 12 15.5 3.5 3.5 0 0 0 12 8.5zm9 4.6v-2.2l-2.3-.5a7 7 0 0 0-.8-1.9l1.3-2-1.6-1.6-2 1.3a7 7 0 0 0-1.9-.8L13.1 3h-2.2l-.5 2.3a7 7 0 0 0-1.9.8l-2-1.3-1.6 1.6 1.3 2a7 7 0 0 0-.8 1.9L3 10.9v2.2l2.3.5c.2.7.4 1.3.8 1.9l-1.3 2 1.6 1.6 2-1.3c.6.4 1.2.6 1.9.8l.5 2.3h2.2l.5-2.3c.7-.2 1.3-.4 1.9-.8l2 1.3 1.6-1.6-1.3-2c.4-.6.6-1.2.8-1.9z"/></svg>`,
  play: `<svg viewBox="0 0 24 24" class="ico"><path d="M7 4v16l13-8z" fill="currentColor"/></svg>`,
};
const CHIEF_SVG = `<svg viewBox="0 0 100 100" class="face"><circle cx="50" cy="54" r="40" fill="#e0a47a" stroke="#1d1424" stroke-width="4"/><path d="M12 44 Q50 -2 88 44 Q50 30 12 44z" fill="#2a9d8f" stroke="#1d1424" stroke-width="4"/><circle cx="35" cy="52" r="11" fill="#fff" stroke="#1d1424" stroke-width="4"/><circle cx="65" cy="52" r="11" fill="#fff" stroke="#1d1424" stroke-width="4"/><circle cx="37" cy="53" r="4" fill="#1d1424"/><circle cx="63" cy="53" r="4" fill="#1d1424"/><path d="M46 52h8" stroke="#1d1424" stroke-width="4"/><path d="M24 36l20 6M76 36l-20 6" stroke="#1d1424" stroke-width="5" stroke-linecap="round"/><path d="M40 72 Q50 66 60 72" fill="none" stroke="#1d1424" stroke-width="4" stroke-linecap="round"/><path d="M22 80 Q50 98 78 80 L74 92 Q50 104 26 92z" fill="#7fd1c7" stroke="#1d1424" stroke-width="4"/></svg>`;

function keyHTML(code, cls = '') { return `<span class="key ${cls}">${esc(Input.label(code))}</span>`; }
const K = { LMB: '<span class="key m">LMB</span>', RMB: '<span class="key r">RMB</span>', WHEEL: '<span class="key">WHEEL</span>' };

// ---------------- patient portrait ----------------
export function drawPortrait(cv, p, sick = true) {
  const W = cv.width, H = cv.height, x = cv.getContext('2d');
  const t = p.traits || {};
  const bgs = ['#9fd8ea', '#ffd9a0', '#c9b8ff', '#b8f0d0', '#ffc2d6'];
  x.fillStyle = bgs[(p.name.length + (p.age || 0)) % bgs.length]; x.fillRect(0, 0, W, H);
  x.fillStyle = 'rgba(255,255,255,.25)'; for (let i = 0; i < 9; i++) { x.beginPath(); x.arc((i * 47) % W, (i * 31) % H, 14 + (i % 3) * 8, 0, 7); x.fill(); }
  const cx = W / 2, cy = H * 0.52, r = H * 0.3;
  const ink = '#1d1424';
  x.lineWidth = Math.max(3, W / 60); x.strokeStyle = ink; x.lineJoin = 'round';
  // gown shoulders
  x.fillStyle = p.kind === 'robot' ? '#8d99a6' : '#9fd8ea';
  x.beginPath(); x.ellipse(cx, H + r * 0.25, r * 1.6, r * 0.95, 0, Math.PI, 0); x.fill(); x.stroke();
  if (p.kind === 'robot') {
    x.fillStyle = '#aab6bf'; x.beginPath(); x.roundRect(cx - r, cy - r * 0.95, r * 2, r * 1.8, r * 0.35); x.fill(); x.stroke();
    x.fillStyle = '#1d2430'; x.beginPath(); x.roundRect(cx - r * 0.75, cy - r * 0.35, r * 1.5, r * 0.5, r * 0.2); x.fill();
    x.fillStyle = '#5fe0ff'; for (const s of [-1, 1]) { x.beginPath(); x.arc(cx + s * r * 0.38, cy - r * 0.1, r * 0.13, 0, 7); x.fill(); }
    x.strokeStyle = ink; x.beginPath(); x.moveTo(cx, cy - r * 0.95); x.lineTo(cx + r * 0.4, cy - r * 1.4); x.stroke();
    x.fillStyle = '#ff5d5d'; x.beginPath(); x.arc(cx + r * 0.4, cy - r * 1.4, r * 0.12, 0, 7); x.fill(); x.stroke();
    x.fillStyle = ink; x.fillRect(cx - r * 0.4, cy + r * 0.45, r * 0.8, r * 0.08);
    return;
  }
  const skin = p.kind === 'alien' ? '#8fd16a' : '#' + new THREE.Color(t.skin ?? 0xf2c29b).getHexString();
  const hair = '#' + new THREE.Color(t.hairColor ?? 0x3a2418).getHexString();
  // ears
  x.fillStyle = skin;
  for (const s of [-1, 1]) { x.beginPath(); x.ellipse(cx + s * r * 0.98, cy + r * 0.05, r * 0.18, r * 0.26, 0, 0, 7); x.fill(); x.stroke(); }
  if (t.hair === 'bun') { x.fillStyle = hair; x.beginPath(); x.arc(cx, cy - r * 1.05, r * 0.38, 0, 7); x.fill(); x.stroke(); }
  // head
  x.fillStyle = skin; x.beginPath(); x.ellipse(cx, cy, r * 0.95, r * 1.02, 0, 0, 7); x.fill(); x.stroke();
  // hair
  x.fillStyle = hair;
  if (t.hair === 'bowl') { x.beginPath(); x.ellipse(cx, cy - r * 0.35, r * 1.0, r * 0.75, 0, Math.PI, 0); x.lineTo(cx + r, cy - r * 0.2); x.lineTo(cx - r, cy - r * 0.2); x.fill(); x.stroke(); }
  else if (t.hair === 'mohawk') { for (let i = -2; i <= 2; i++) { x.beginPath(); x.moveTo(cx + i * r * 0.18 - r * 0.1, cy - r * 0.85); x.lineTo(cx + i * r * 0.18, cy - r * 1.45 + Math.abs(i) * r * 0.12); x.lineTo(cx + i * r * 0.18 + r * 0.1, cy - r * 0.85); x.fill(); x.stroke(); } }
  else if (t.hair === 'curly') { for (let i = 0; i < 9; i++) { const a = Math.PI + (i / 8) * Math.PI; x.beginPath(); x.arc(cx + Math.cos(a) * r * 0.88, cy - r * 0.15 + Math.sin(a) * r * 0.9, r * 0.28, 0, 7); x.fill(); x.stroke(); } }
  else if (t.hair === 'swoop' || t.hair === 'bun') { x.beginPath(); x.ellipse(cx + r * 0.1, cy - r * 0.6, r * 0.95, r * 0.5, -0.2, Math.PI, 0); x.fill(); x.stroke(); }
  if (p.kind === 'alien') {
    for (const s of [-1, 1]) { x.beginPath(); x.moveTo(cx + s * r * 0.35, cy - r * 0.9); x.lineTo(cx + s * r * 0.6, cy - r * 1.5); x.stroke(); x.fillStyle = '#ffcc4d'; x.beginPath(); x.arc(cx + s * r * 0.6, cy - r * 1.5, r * 0.14, 0, 7); x.fill(); x.stroke(); }
  }
  // eyes
  const eyes = p.kind === 'alien' ? [-0.4, 0, 0.4] : [-0.36, 0.36];
  x.lineWidth = Math.max(3, W / 55);
  for (const e of eyes) {
    const ex = cx + e * r, ey = cy - r * 0.05 - (e === 0 && eyes.length === 3 ? r * 0.25 : 0);
    if (sick) { x.beginPath(); x.moveTo(ex - r * 0.12, ey - r * 0.1); x.lineTo(ex + r * 0.12, ey + r * 0.1); x.moveTo(ex + r * 0.12, ey - r * 0.1); x.lineTo(ex - r * 0.12, ey + r * 0.1); x.stroke(); }
    else { x.fillStyle = '#fff'; x.beginPath(); x.arc(ex, ey, r * 0.16, 0, 7); x.fill(); x.stroke(); x.fillStyle = ink; x.beginPath(); x.arc(ex + r * 0.03, ey + r * 0.02, r * 0.07, 0, 7); x.fill(); }
  }
  if (t.glasses) { x.lineWidth = Math.max(2, W / 80); for (const e of [-0.36, 0.36]) { x.beginPath(); x.arc(cx + e * r, cy - r * 0.05, r * 0.25, 0, 7); x.stroke(); } x.beginPath(); x.moveTo(cx - r * 0.11, cy - r * 0.05); x.lineTo(cx + r * 0.11, cy - r * 0.05); x.stroke(); }
  // nose
  x.fillStyle = 'rgba(0,0,0,.12)'; x.beginPath(); x.ellipse(cx, cy + r * 0.22, r * 0.13, r * 0.1, 0, 0, 7); x.fill();
  // mouth
  x.lineWidth = Math.max(3, W / 60);
  x.beginPath();
  if (sick) { x.moveTo(cx - r * 0.3, cy + r * 0.55); for (let i = 1; i <= 6; i++) x.lineTo(cx - r * 0.3 + i * r * 0.1, cy + r * 0.55 + (i % 2 ? -1 : 1) * r * 0.06); }
  else x.arc(cx, cy + r * 0.42, r * 0.25, 0.2, Math.PI - 0.2);
  x.stroke();
  if (sick) { x.fillStyle = '#ff8fa3'; x.beginPath(); x.ellipse(cx + r * 0.12, cy + r * 0.67, r * 0.1, r * 0.08, 0, 0, 7); x.fill(); x.stroke(); }
  if (t.mustache) { x.fillStyle = hair; x.beginPath(); x.ellipse(cx - r * 0.18, cy + r * 0.38, r * 0.2, r * 0.08, 0.3, 0, 7); x.ellipse(cx + r * 0.18, cy + r * 0.38, r * 0.2, r * 0.08, -0.3, 0, 7); x.fill(); }
  if (sick) { x.fillStyle = 'rgba(143,224,90,.25)'; x.beginPath(); x.ellipse(cx, cy + r * 0.1, r * 0.9, r * 0.6, 0, 0, 7); x.fill(); }
}

function gloveSVG(id) {
  const g = GLOVES[id];
  const col = '#' + new THREE.Color(g.color).getHexString();
  const fill = g.pattern === 'leopard' ? 'url(#leo)' : g.pattern === 'galaxy' ? 'url(#gal)' : g.disco ? 'url(#dis)' : col;
  return `<svg viewBox="0 0 64 64" class="sw"><defs>
    <pattern id="leo" width="12" height="12" patternUnits="userSpaceOnUse"><rect width="12" height="12" fill="#f2b84b"/><circle cx="4" cy="4" r="2.6" fill="#5a3412"/><circle cx="10" cy="9" r="2" fill="#5a3412"/></pattern>
    <linearGradient id="gal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2a1650"/><stop offset=".5" stop-color="#6b2fb8"/><stop offset="1" stop-color="#1a3a8a"/></linearGradient>
    <linearGradient id="dis" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ff5d5d"/><stop offset=".33" stop-color="#ffcc4d"/><stop offset=".66" stop-color="#5fe0b7"/><stop offset="1" stop-color="#b28bff"/></linearGradient></defs>
    <path d="M18 60 L18 34 Q12 30 10 22 Q9 17 13 17 Q16 17 18 24 L20 10 Q21 6 24 6 Q27 6 27 10 L27 26 L28 6 Q29 2 32 2 Q35 2 35 6 L35 26 L36 8 Q37 4 40 4 Q43 4 43 8 L43 28 L44 14 Q45 10 48 10 Q51 10 51 14 L50 40 Q49 52 42 60 Z" fill="${fill}" stroke="#1d1424" stroke-width="3" stroke-linejoin="round"/>
    <rect x="16" y="54" width="30" height="8" rx="3" fill="${fill}" stroke="#1d1424" stroke-width="3"/>
    ${g.spec ? '<path d="M24 14 L24 24" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".7"/>' : ''}</svg>`;
}

// ======================================================================
export class UI {
  constructor(root, game) {
    this.root = root; this.game = game;
    this.screens = {};
    this.popupLayer = h('<div class="popups"></div>');
    this.toastLayer = h('<div class="toasts"></div>');
    this.splatLayer = h('<div class="splat-ov"></div>');
    this.rotateOv = h(`<div class="rotate-ov"><div class="rot-ico">📱</div><b>Turn your phone sideways</b><p>Surgery needs a wide view. Rotate your phone to landscape to play.</p></div>`);
    this.rotateOv.addEventListener('click', (e) => { if (e.target.closest('[data-a=anyway]')) document.body.classList.add('portrait-ok'); });
    root.append(this.splatLayer, this.popupLayer, this.toastLayer, this.rotateOv);
    this.cur = null;
    this.hudCache = {};
    this.v = new THREE.Vector3();
    root.addEventListener('mouseover', (e) => { if (e.target.closest && e.target.closest('.btn,.case,.tab,.special,.seg button')) Audio.play('hover', { throttle: 0.04 }); });
    root.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('.btn,.case,.tab,.special,.seg button')) Audio.play('click', { throttle: 0.04 }); });
  }

  clear() { for (const s of Object.values(this.screens)) s.remove(); this.screens = {}; }
  mount(name, el) { if (this.screens[name]) this.screens[name].remove(); this.screens[name] = el; this.root.insertBefore(el, this.splatLayer); return el; }
  unmount(name) { if (this.screens[name]) { this.screens[name].remove(); delete this.screens[name]; } }
  only(...keep) { for (const k of Object.keys(this.screens)) if (!keep.includes(k)) this.unmount(k); }

  // ---------------- TITLE ----------------
  showTitle() {
    this.only();
    const S = Save.data;
    const rk = rankFor(S.xp);
    const next = this.game.nextLevelDef();
    const dailyReady = S.daily.challengeDone !== Save.today;
    const el = h(`<div class="screen title-screen">
      <div class="scrim"></div><div class="halftone"></div>
      <div class="topbar">
        <div class="chip rankchip" title="Rank">🩺 ${esc(rk.name)} <span class="bar"><i style="width:${Math.round(rk.prog * 100)}%"></i></span></div>
        <div class="chip"><span class="coin">${S.coins}</span></div>
        <button class="btn paper iconbtn small" data-a="settings" aria-label="Settings" style="font-size:1.1em">⚙️</button>
      </div>
      <div class="left">
        <div class="logo">
          <span class="l1">${'BUTTER'.split('').map((c, i) => `<span style="animation-delay:${i * 0.12}s">${c}</span>`).join('')}<br>${'FINGERS'.split('').map((c, i) => `<span style="animation-delay:${(i + 6) * 0.12}s">${c}</span>`).join('')}</span>
          <span class="md"><span class="cross"></span>M.D.</span>
          <div class="tag">Surgery. With hands that have a mind of their own.</div>
        </div>
        <div class="menu-btns">
          <button class="btn big coral" data-a="play">${ICON.play} ${next ? 'Play' : 'Play Again'}</button>
          <div class="menu-row">
            <button class="btn mint" data-a="board">Operations</button>
            <button class="btn sky" data-a="rush" ${S.levels.a2 && S.levels.a2.done ? '' : 'disabled title="Finish Rib Tickler to unlock"'}>🚑 ER Rush</button>
            <button class="btn lilac" data-a="daily" style="position:relative">📅 Daily${dailyReady ? '<span class="dailybadge">NEW</span>' : ''}</button>
          </div>
          <div class="menu-row">
            <button class="btn paper" data-a="locker">🧤 Locker</button>
            <button class="btn paper" data-a="awards">🏆 Awards</button>
          </div>
        </div>
      </div>
    </div>`);
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]'); if (!b || b.disabled) return;
      const a = b.dataset.a;
      if (a === 'play') this.game.playNext();
      else if (a === 'board') this.showBoard();
      else if (a === 'rush') this.game.startRush();
      else if (a === 'daily') this.showBrief(dailyChallenge(), { mode: 'daily' });
      else if (a === 'locker') this.showLocker();
      else if (a === 'awards') this.showAwards();
      else if (a === 'settings') this.showSettings();
    });
    this.mount('title', el);
    this.game.maybeShowDaily();
  }

  // ---------------- BOARD ----------------
  showBoard(ward = null) {
    this.only();
    const S = Save.data;
    if (ward === null) { const nx = this.game.nextLevelDef(); ward = nx ? nx.ward : 0; }
    this.boardWard = ward;
    const stars = totalStars(S);
    const w = WARDS[ward];
    const lvls = LEVELS.filter((l) => l.ward === ward);
    const daily = dailyChallenge();
    const dailyDone = S.daily.challengeDone === Save.today;
    const rushOk = S.levels.a2 && S.levels.a2.done;
    const el = h(`<div class="screen board-screen">
      <div class="halftone"></div>
      <div class="board-head">
        <button class="btn paper iconbtn" data-a="back" aria-label="Back">${ICON.back}</button>
        <h2>Operations Board</h2>
        <div style="flex:1"></div>
        <div class="chip">⭐ ${stars} / ${MAX_STARS}</div>
        <div class="chip"><span class="coin">${S.coins}</span></div>
      </div>
      <div class="cork">
        <div class="tabs">${WARDS.map((wd) => `<div class="tab ${wd.id === ward ? 'on' : ''} ${stars < wd.need ? 'locked' : ''}" style="--c:${wd.color}" data-w="${wd.id}">${stars < wd.need ? '🔒 ' : ''}${esc(wd.name)}${stars < wd.need ? ` · ${wd.need}★` : ''}</div>`).join('')}
          <div style="flex:1"></div><div class="marker" style="color:#fff;text-shadow:0 2px 0 #1d1424;align-self:center">${esc(w.sub)}</div></div>
        <div class="cases">${lvls.map((l) => {
          const st = S.levels[l.id] || {}; const un = isUnlocked(S, l);
          return `<div class="case ${un.ok ? '' : 'locked'}" data-id="${l.id}"><div class="pin"></div><canvas width="240" height="180"></canvas>
            <div class="ttl">${esc(l.title)}</div><div class="proc">${esc(l.proc)}</div>
            <div class="row"><span class="stars">${[0, 1, 2].map((i) => `<i class="star ${i < (st.stars || 0) ? 'on' : ''}"></i>`).join('')}</span><span class="proc">${st.best ? 'Best ' + st.best : ''}</span></div>
            ${un.ok ? (st.done ? '' : '<div class="new">NEW</div>') : `<div class="lockmsg">${esc(un.why)}</div>`}</div>`;
        }).join('')}</div>
        <div class="specials">
          <div class="special paper" data-a="daily"><div class="big">📅</div><div><h3>Daily Challenge ${dailyDone ? '✔' : ''}</h3><p>${esc(daily.title.replace('Daily: ', ''))} · ${daily.mods.map((m) => MODIFIERS[m].icon + ' ' + MODIFIERS[m].name).join(' + ')} · ${dailyDone ? 'Done today!' : '<span class="coin">300</span> bonus'}</p></div></div>
          <div class="special paper ${rushOk ? '' : 'locked'}" data-a="rush" style="${rushOk ? '' : 'opacity:.6'}"><div class="big">🚑</div><div><h3>ER Rush</h3><p>${rushOk ? `Endless patients against the clock · Best: ${S.er.best} (${S.er.bestPatients} saved)` : 'Unlocks after "Rib Tickler"'}</p></div></div>
        </div>
      </div>
    </div>`);
    el.querySelectorAll('.case').forEach((c) => { const l = LEVELS.find((x) => x.id === c.dataset.id); drawPortrait(c.querySelector('canvas'), l.patient, !(S.levels[l.id] && S.levels[l.id].done)); });
    el.addEventListener('click', (e) => {
      const t = e.target.closest('[data-w],[data-id],[data-a]'); if (!t) return;
      if (t.dataset.w !== undefined) { this.showBoard(+t.dataset.w); return; }
      if (t.dataset.id) { const l = LEVELS.find((x) => x.id === t.dataset.id); if (isUnlocked(S, l).ok) this.showBrief(l); else { Audio.play('tap', { pitch: 0.6 }); t.classList.remove('pop'); void t.offsetWidth; t.classList.add('pop'); } return; }
      if (t.dataset.a === 'back') this.showTitle();
      if (t.dataset.a === 'daily') this.showBrief(dailyChallenge(), { mode: 'daily' });
      if (t.dataset.a === 'rush' && rushOk) this.game.startRush();
    });
    this.mount('board', el);
    this.game.maybeShowDaily();
  }

  // ---------------- BRIEF ----------------
  showBrief(def, opts = {}) {
    this.only();
    const p = def.patient;
    const objs = [];
    for (const o of def.objectives || []) {
      if (o.t === 'swap') objs.push(`Swap the ${ORGAN_NAMES[o.slot.replace(/L$|R$/, '').replace('kidney', 'kidney')] ? ORGAN_NAMES[o.slot.replace(/L$|R$/, '')] : o.slot} ${/L$/.test(o.slot) ? '(left)' : /R$/.test(o.slot) ? '(right)' : ''}`.replace('Swap the undefined', 'Swap the organ'));
      if (o.t === 'foreign') objs.push(`Remove ${o.count} swallowed objects`);
      if (o.t === 'stones') objs.push(`Extract ${o.count} kidney stones`);
      if (o.t === 'parasites') objs.push(`Evict ${o.count} space worms`);
    }
    // every operation after the tutorial ends with closing up
    if (!def.tutorial && def.close !== false) objs.push((def.lids || []).includes('plate') ? 'Stop the oil leaks, screw the plate back on' : (def.lids || []).length ? 'Stop the bleeding, sew the patient shut' : 'Stop the bleeding');
    const mods = Object.keys(def.modifiers || {}).filter((m) => MODIFIERS[m]);
    const tip = choice(TIPS);
    const el = h(`<div class="screen brief-screen"><div class="halftone"></div>
      <div class="clipboard brief pop"><div class="paper lined sheet">
        <canvas width="300" height="225"></canvas>
        <div>
          <h1>${esc(p.name)}</h1>
          <div class="meta">Age ${p.age} · ${p.kind === 'robot' ? 'Model' : p.kind === 'alien' ? 'Species: Glorpian' : 'Human (probably)'} · Case #${(def.id || 'x').toUpperCase()}${(p.age * 7) % 100}</div>
          <p class="complaint"><b>Complaint:</b> ${esc(p.complaint)}</p>
          <div class="display" style="font-size:1.05em">Procedure: ${esc(def.proc)}</div>
          <ul>${objs.map((o) => `<li>${esc(o)}</li>`).join('')}</ul>
          ${mods.length ? `<div class="mods">${mods.map((m) => `<span class="mod">${MODIFIERS[m].icon} ${esc(MODIFIERS[m].name)}</span>`).join('')}</div>` : ''}
          <div class="chief">${CHIEF_SVG}<div class="bubble"><b>Dr. Stitch:</b> ${esc(tip)}</div></div>
          <div class="foot">
            <button class="btn paper" data-a="back">${ICON.back} Back</button>
            <span class="marker">Par ${formatTime(def.par)} ⏱</span>
            <button class="btn big coral" data-a="go">Scrub In!</button>
          </div>
        </div>
        <div class="stamp"><div class="stampmark">${opts.mode === 'daily' ? 'DAILY' : 'URGENT'}</div></div>
      </div></div></div>`);
    drawPortrait(el.querySelector('canvas'), p, true);
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]'); if (!b) return;
      if (b.dataset.a === 'back') opts.mode === 'daily' ? this.showTitle() : this.showBoard(def.ward >= 0 ? def.ward : 0);
      if (b.dataset.a === 'go') this.game.startLevel(def, opts);
    });
    this.mount('brief', el);
    setTimeout(() => Audio.speak(tip, 200), 250);
  }

  // ---------------- HUD ----------------
  setupHUD(level) {
    this.unmount('hud');
    const tut = level.tutorial;
    const el = h(`<div class="screen hud">
      <div class="vign"></div>
      <div class="clipboard objectives"><div class="paper lined sheet"><h4><span class="obj-title"></span><small class="timer"></small></h4><div class="objlist"></div></div></div>
      <div class="monitor"><canvas width="300" height="70"></canvas>
        <div class="vit"><span>♥ <b class="bpm">--</b></span><span class="bl"><b class="blood">100</b>%</span></div>
        <div class="bloodbar"><i class="bb" style="width:100%"></i></div>
        <div class="row2"><span class="lbl">BLOOD</span><span class="clock">0:00</span></div>
        <div class="wakebar"><span>WAKEFULNESS</span><div class="bloodbar"><i class="wk" style="width:0%"></i></div></div>
      </div>
      <div class="scorebox"><div class="sc">0</div><div class="combo"></div><div class="rushT"></div></div>
      <div class="hint"></div>
      ${tut ? '<div class="tut paper"></div>' : ''}
      <div class="hudbtns"><button class="btn paper small" data-a="pause">${ICON.pause} ${keyHTML('KeyP')}</button></div>
    </div>`);
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]'); if (!b) return;
      if (b.dataset.a === 'pause') this.game.pause();
      if (b.dataset.a === 'skip') { level.tutorial = null; el.querySelector('.tut')?.remove(); el.classList.remove('tut-on'); this.hud.tut = null; Save.data.tutorialDone = true; Save.save(); }
    });
    this.mount('hud', el);
    if (tut) el.classList.add('tut-on');
    // head operations keep their tools on the stand at the top of the view: banners go to the bottom
    if (level.def && level.def.camera === 'head') el.classList.add('cam-head');
    const ob = el.querySelector('.objectives');
    if (Input.touchMode) ob.classList.add('collapsed');
    ob.addEventListener('click', () => { if (Input.touchMode) ob.classList.toggle('collapsed'); });
    this.hud = {
      el, objlist: $('.objlist', el), title: $('.obj-title', el), timer: $('.timer', el), bpm: $('.bpm', el), blood: $('.blood', el), bb: $('.bb', el), clock: $('.clock', el),
      mon: $('.monitor', el), ekg: $('canvas', el), sc: $('.sc', el), combo: $('.combo', el), hint: $('.hint', el), tut: $('.tut', el), vign: $('.vign', el), wake: $('.wakebar', el), wk: $('.wk', el), rushT: $('.rushT', el), lbl: $('.lbl', el),
    };
    this.hud.title.textContent = level.rush ? `ER Rush · Patient ${level.rush.patients + 1}` : level.def.title;
    this.hud.lbl.textContent = level.patient.kind === 'robot' ? 'OIL' : level.patient.kind === 'alien' ? 'GOO' : 'BLOOD';
    this.hudCache = {};
    if (tut) this.tutorialStep(tut);
  }

  tutorialStep(T) {
    if (!this.hud || !this.hud.tut) return;
    const st = T.steps[T.i];
    if (!st) { this.hud.tut.remove(); this.hud.tut = null; this.hud.el.classList.remove('tut-on'); Save.data.tutorialDone = true; Save.save(); return; }
    const touch = Input.touchMode && st.ttext;
    const txt = touch
      ? esc(st.ttext)
      : st.text.replace('LEFT CLICK', `<span class="key m">LEFT CLICK</span>`).replace('RIGHT CLICK', `<span class="key r">RIGHT CLICK</span>`).replace('SHIFT', keyHTML('ShiftLeft'));
    this.hud.tut.innerHTML = `${touch ? ICON.finger : ICON[st.icon] || ICON.mouse}<div class="tbody"><div class="step">Step ${T.i + 1} / ${T.steps.length} <button class="tskip" data-a="skip">Skip tutorial</button></div><div class="txt">${txt}</div>${st.progress ? '<div class="prog"><i style="width:0%"></i></div>' : ''}</div>`;
    this.hud.tut.style.animation = 'none'; void this.hud.tut.offsetWidth; this.hud.tut.style.animation = '';
  }

  // NEW TASK banner: teaches whatever the operation suddenly needs (same look as the tutorial)
  coachBanner(text) {
    if (!this.hud) return;
    const H = this.hud;
    if (!text) {
      if (H.coach) { const el = H.coach; el.classList.add('out'); setTimeout(() => el.remove(), 260); H.coach = null; }
      H.el.classList.remove('tut-on');
      return;
    }
    if (!H.coach) { H.coach = h(`<div class="tut paper coach"></div>`); H.el.appendChild(H.coach); }
    H.el.classList.add('tut-on');
    H.coach.innerHTML = `${Input.touchMode ? ICON.finger : ICON.lmb || ICON.mouse}<div class="tbody"><div class="step">New task</div><div class="txt">${esc(text)}</div></div>`;
    H.coach.style.animation = 'none'; void H.coach.offsetWidth; H.coach.style.animation = '';
    Audio.play('pop', { pitch: 1.2, vol: 0.6 });
  }

  updateHUD(level, dt) {
    const H = this.hud; if (!H) return;
    const P = level.patient; if (!P) return;
    // objectives
    const objKey = level.objectives.map((o) => `${o.done ? 1 : 0}${o.prog ?? ''}`).join('|');
    if (objKey !== this.hudCache.obj) {
      this.hudCache.obj = objKey;
      H.objlist.innerHTML = level.objectives.map((o) => `<div class="obj ${o.done ? 'done' : ''}"><span>${esc(o.text)}</span>${o.count ? `<span class="p">${o.prog || 0}/${o.count}</span>` : ''}</div>`).join('') +
        (level.rush ? '' : `<div class="obj bonus"><span>★ Keep blood above 50%</span></div><div class="obj bonus"><span>★ Finish under ${formatTime(level.def.par)}</span></div>`);
    }
    H.timer.textContent = (Input.touchMode ? `${level.objectives.filter((o) => o.done).length}/${level.objectives.length} · ` : '') + (level.rush ? '' : formatTime(level.elapsed));
    const bpm = Math.round(P.bpm), bl = Math.max(0, Math.round(P.blood));
    if (bpm !== this.hudCache.bpm) { H.bpm.textContent = bpm > 0 ? bpm : 'FLAT'; this.hudCache.bpm = bpm; }
    if (bl !== this.hudCache.bl) { H.blood.textContent = bl; H.bb.style.width = bl + '%'; this.hudCache.bl = bl; }
    H.clock.textContent = formatTime(level.elapsed);
    const crit = bl < 30 || P.arrest || P.heartMissing;
    H.mon.classList.toggle('crit', crit);
    H.vign.classList.toggle('low', bl < 25);
    const wakeOn = !!level.activeComp.wake;
    H.wake.classList.toggle('on', wakeOn);
    if (wakeOn) H.wk.style.width = Math.round(P.wake) + '%';
    // EKG
    const c = H.ekg, x = c.getContext('2d');
    x.clearRect(0, 0, c.width, c.height);
    x.strokeStyle = crit ? '#ff5d5d' : '#5fe0b7'; x.lineWidth = 3; x.shadowColor = x.strokeStyle; x.shadowBlur = 6;
    x.beginPath();
    const E = level.room.ekg, n = E.length, i0 = level.room.ekgI;
    for (let i = 0; i < n; i++) { const v = E[(i0 + i) % n]; const px = (i / n) * c.width, py = c.height * 0.62 - v * c.height * 0.5; i ? x.lineTo(px, py) : x.moveTo(px, py); }
    x.stroke(); x.shadowBlur = 0;
    // score
    const sc = level.rush ? level.rush.total : level.style;
    if (sc !== this.hudCache.sc) { H.sc.textContent = (level.rush ? 'SCORE ' : 'STYLE ') + sc.toLocaleString(); this.hudCache.sc = sc; }
    if (level.rush) { H.rushT.textContent = `⏱ ${formatTime(level.rush.timer)}`; H.rushT.style.color = level.rush.timer < 15 ? '#ff5d5d' : ''; }
    // tutorial progress
    if (level.tutorial && H.tut) { const st = level.tutorial.steps[level.tutorial.i]; const bar = $('.prog i', H.tut); if (st && st.progress && bar) bar.style.width = Math.round(st.progress() * 100) + '%'; }
    // context hint
    this.hintT = (this.hintT || 0) - dt;
    if (this.hintT <= 0) { this.hintT = 0.12; const hint = this.contextHint(level); if (hint !== this.hudCache.hint) { H.hint.innerHTML = hint; this.hudCache.hint = hint; } }
  }

  contextHint(level) {
    if (!level.hintsOn) return '';
    const hand = level.hand;
    const tool = hand.heldTool;
    if (Input.touchMode) return this.touchHint(level, hand, tool);
    const down = `${K.RMB}/${keyHTML('ShiftLeft')}`;
    const sp = keyHTML('Space', 's');
    if (hand.anchor) return `Keep pulling to rip it! ${hand.anchor.kind === 'lid' ? '(ouch)' : '(OUCH)'} · release ${K.LMB} to let go`;
    if (tool) {
      const nm = TOOL_NAMES[tool.type];
      const m = {
        scalpel: `${nm}: hold ${down} to press down & slice the dotted line / veins`,
        laser: `${nm}: hold ${sp} to fire the beam`,
        saw: `${nm}: hold ${sp} to spin · touch ribs or skull line`,
        hammer: `${nm}: ${sp} to swing at ribs`,
        drill: `${nm}: hold ${sp} on a screw`,
        suture: `${nm}: slide it over the yellow dots to sew`,
        syringe: tool.empty ? 'Empty! Bin it.' : `${nm}: press ${down} into the patient to inject`,
        syringeBlue: tool.empty ? 'Empty! Bin it.' : `${nm}: press ${down} into the patient`,
        syringeGold: tool.empty ? 'Empty! Bin it.' : `${nm}: press ${down} into the patient`,
        stapler: `${nm}: ${sp} on a bleeding spot`,
        defib: `${nm}: ${sp} on the chest to shock`,
      };
      return `${m[tool.type] || nm} · ${keyHTML('KeyQ')}${keyHTML('KeyE')} rotate · release ${K.LMB} to drop`;
    }
    if (hand.held) return `Carrying ${esc(hand.held.name || '')} · release ${K.LMB} to drop · flick & release to throw · ${down} lower`;
    if (hand.candidate) { const c = hand.candidate; const nm = c.ent ? c.ent.name : c.anchor.kind === 'rib' ? 'Rib (rip by hand!)' : 'Skin (rip by hand!)'; return `Hold ${K.LMB} to grab <b>${esc(nm)}</b>`; }
    return `Move the mouse · hold ${K.LMB} to grab · ${K.WHEEL}/${keyHTML('KeyW')} raise hand · ${keyHTML('KeyP')} pause`;
  }

  touchHint(level, hand, tool) {
    if (hand.anchor) return 'Keep dragging to rip it! Lift your finger to stop';
    if (tool) {
      const nm = TOOL_NAMES[tool.type];
      const m = { scalpel: 'slide the blade along the dotted line', laser: 'point it at the line or the ribs, it fires by itself', saw: 'move it over the ribs, it saws by itself', hammer: 'hold it over a rib, it swings by itself', drill: 'hold it over a screw, it drills by itself', stapler: 'move it over a bleeding spot, it staples by itself', defib: 'cardiac arrest? touch the chest, it zaps by itself', suture: 'slide it over the yellow dots to sew' };
      const syr = tool.empty ? 'Empty! Drop it in the bin.' : 'touch the patient to inject';
      return `${nm}: ${tool.type.startsWith('syringe') ? syr : m[tool.type] || ''} · lift finger to put down`;
    }
    if (hand.held) return hand.held.kind === 'organ' && hand.held.cond === 'new' ? 'Let go over its empty spot and it drops in' : 'Let go near the bin and it drops in';
    return 'Touch an object to pick it up · drag to move';
  }
  onTouchMode() { this.hudCache.hint = null; if (this.game.level && this.game.level.tutorial) this.tutorialStep(this.game.level.tutorial); }

  objectiveDone(o) { this.toast('✔', 'Objective complete', o.text); }
  comboUpdate(combo, pts) {
    if (!this.hud) return;
    const c = this.hud.combo;
    if (combo >= 2) { c.textContent = `COMBO x${combo}`; c.classList.remove('on'); void c.offsetWidth; c.classList.add('on'); }
    else c.classList.remove('on');
  }
  alert(text, cls = 'warn') {
    if (!this.hud) return;
    const a = h(`<div class="alert ${cls === 'good' ? 'good' : ''}">${esc(text)}</div>`);
    this.hud.el.appendChild(a);
    setTimeout(() => a.classList.add('out'), 2600); setTimeout(() => a.remove(), 3100);
    if (cls !== 'good') Audio.speak(text, 210);
  }
  popupWorld(pos, text, cls = 'good', scale = 1) {
    if (this.popupLayer.childElementCount > 14) this.popupLayer.firstElementChild.remove();
    const v = this.v.copy(pos).project(this.game.camera);
    if (v.z > 1) return;
    const r = this.root.getBoundingClientRect();
    const el = h(`<div class="popup ${cls}">${esc(text)}</div>`);
    el.style.left = ((v.x + 1) / 2) * r.width + 'px';
    el.style.top = ((1 - v.y) / 2) * r.height + 'px';
    el.style.fontSize = (1.15 * scale) + 'em';
    this.popupLayer.appendChild(el);
    setTimeout(() => el.remove(), 1250);
  }
  splatter(color = '#d7263d') {
    const s = h(`<svg viewBox="0 0 100 100" style="left:${rand(5, 75)}%;top:${rand(5, 65)}%;width:${rand(14, 26)}vh;height:${rand(14, 26)}vh"><path d="M50 15 C62 18 60 32 72 30 C84 28 88 44 78 52 C70 58 82 70 70 78 C58 86 52 74 44 82 C34 92 22 80 26 68 C30 58 14 56 18 44 C22 32 36 38 38 26 C40 18 44 14 50 15z" fill="${color}" opacity=".85"/><circle cx="85" cy="20" r="5" fill="${color}"/><circle cx="14" cy="80" r="4" fill="${color}"/><path d="M48 82 L47 98" stroke="${color}" stroke-width="5" stroke-linecap="round"/></svg>`);
    this.splatLayer.appendChild(s); setTimeout(() => s.remove(), 2700);
  }
  toast(icon, title, sub = '') {
    const t = h(`<div class="toast"><span class="em">${icon}</span><div><b>${esc(title)}</b><small>${esc(sub)}</small></div></div>`);
    this.toastLayer.appendChild(t);
    setTimeout(() => t.classList.add('out'), 3200); setTimeout(() => t.remove(), 3700);
  }

  // ---------------- PAUSE ----------------
  showPause() {
    const el = h(`<div class="screen modal-screen"><div class="paper modal"><div class="tape"></div><h2>Paused</h2>
      <div class="btns"><button class="btn big mint" data-a="resume">${ICON.play} Resume</button><button class="btn paper" data-a="restart">↻ Restart Operation</button><button class="btn paper" data-a="settings">⚙️ Settings</button><button class="btn coral" data-a="quit">Leave Operation</button></div>
      <p class="marker" style="text-align:center;margin:.8em 0 0;opacity:.7">The patient will wait. Probably.</p></div></div>`);
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]'); if (!b) return;
      const a = b.dataset.a;
      if (a === 'resume') this.game.resume();
      if (a === 'restart') this.game.restartLevel();
      if (a === 'settings') this.showSettings(true);
      if (a === 'quit') this.game.quitLevel();
    });
    this.mount('pause', el);
  }
  hidePause() { this.unmount('pause'); this.unmount('settings'); }

  showLockHint(on) {
    if (!on) { this.unmount('lock'); return; }
    const el = h(`<div class="screen lockhint" style="pointer-events:auto;background:rgba(18,15,23,.45)"><div class="paper pop">🖱️ Click to take control of your hand</div></div>`);
    el.addEventListener('mousedown', () => { this.game.resume(); });
    this.mount('lock', el);
  }

  // ---------------- RESULTS ----------------
  showResults(res, reward) {
    this.only('hud');
    const ok = res.success;
    const rush = !!res.rush;
    const lines = [];
    if (rush) {
      lines.push(['Patients saved', res.rush.patients]);
      lines.push(['Style points', res.style]);
    } else if (ok) {
      lines.push(['Procedure fee', res.base]);
      lines.push([`Time bonus (${formatTime(res.time)})`, res.timeBonus]);
      lines.push([`Blood bonus (${Math.round(res.blood)}%)`, res.bloodBonus]);
      lines.push([`Style points (best combo x${res.bestCombo})`, res.style]);
      if (res.penalty) lines.push(['Malpractice', -res.penalty]);
      for (const m of res.malpractice.slice(0, 4)) lines.push([`· ${m.reason}`, -m.points, 'small']);
      if (res.chaosMul !== 1) lines.push([`Chaos multiplier`, `x${res.chaosMul}`]);
    } else {
      lines.push(['Style points (consolation 25%)', res.total]);
    }
    const notes = this.funnyNote(res);
    const S = Save.data;
    const rk = rankFor(S.xp);
    const stampTxt = rush ? 'SHIFT OVER' : ok ? 'DISCHARGED' : res.why === 'time' ? 'TIME UP' : 'OOPS';
    const el = h(`<div class="screen modal-screen"><div class="clipboard"><div class="paper lined results">
      <div class="stampwrap"><div class="stampmark ${ok || rush ? 'mint' : ''}">${stampTxt}</div></div>
      <h2>${rush ? 'ER Rush Report' : ok ? 'Operation Report' : 'Incident Report'}</h2>
      <div class="sub">${esc(res.def.patient.name)} · ${esc(res.def.proc)}</div>
      ${!rush && ok ? `<div class="bigstars">${[0, 1, 2].map((i) => `<i class="star ${i < res.stars ? 'on' : ''}" style="animation-delay:${0.5 + i * 0.25}s"></i>`).join('')}</div>` : ''}
      <div class="lines">${lines.map((l, i) => `<div class="line ${typeof l[1] === 'number' && l[1] < 0 ? 'neg' : ''} ${l[2] || ''}" style="animation-delay:${0.15 + i * 0.12}s"><span>${esc(l[0])}</span><b>${typeof l[1] === 'number' ? (l[1] > 0 ? '+' : '') + l[1].toLocaleString() : l[1]}</b></div>`).join('')}</div>
      <div class="total"><span>Total</span><span>${res.total.toLocaleString()}${reward.best ? ' <small style="color:#ff5d5d;font-size:.55em">NEW BEST!</small>' : ''}</span></div>
      <div class="earn"><span class="coin">+${reward.coins}</span><span class="display">🩺 ${esc(rk.name)}</span><div class="xpbar"><i style="width:${Math.round(reward.prevProg * 100)}%"></i></div><span class="display">+${reward.xp} XP</span></div>
      <div class="notes">“${esc(notes)}” — Dr. Stitch</div>
      <div class="btns">${ok && !rush && reward.nextDef ? '<button class="btn big coral" data-a="next">Next Patient ▶</button>' : ''}
        <button class="btn ${ok && !rush && reward.nextDef ? 'paper' : 'big coral'}" data-a="retry">↻ ${ok ? 'Replay' : 'Try Again'}</button>
        <button class="btn paper" data-a="home">⌂ Home</button></div>
    </div></div></div>`);
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]'); if (!b) return;
      el.querySelectorAll('button').forEach((x) => { x.disabled = true; });
      const a = b.dataset.a;
      if (a === 'next') this.game.breakThen(() => this.showBrief(reward.nextDef));
      if (a === 'retry') this.game.breakThen(() => this.game.retry());
      if (a === 'home') { this.game.toMenu(); this.showTitle(); }
    });
    this.mount('results', el);
    setTimeout(() => { const bar = $('.xpbar i', el); if (bar) bar.style.width = Math.round(reward.newProg * 100) + '%'; }, 700);
    // sounds for line ticks + stamp
    lines.forEach((_, i) => setTimeout(() => Audio.play('tap', { pitch: 1.4, vol: 0.5 }), 150 + i * 120));
    setTimeout(() => Audio.play('stamp'), 260);
    if (ok) for (let i = 0; i < res.stars; i++) setTimeout(() => Audio.play('combo', { n: 2 + i * 2 }), 550 + i * 250);
    setTimeout(() => Audio.play('coin'), 900);
    setTimeout(() => Audio.speak(notes, 200), 1100);
  }
  funnyNote(r) {
    if (r.rush) return r.rush.patients >= 8 ? 'Triage at the speed of chaos. I\'m almost impressed.' : r.rush.patients >= 3 ? 'Decent shift. Fewer screams next time.' : 'The waiting room is still full. Coffee, then again.';
    if (!r.success) return choice(['We don\'t talk about this one.', 'Time of death: whenever you touched him.', 'Maybe start with the dummy next time?', 'The family has been informed. They were not surprised.']);
    if (r.leftInside) return 'You left something inside. Again. Billing will love this.';
    if (r.stars === 3) return choice(['Textbook. Ugly textbook, but textbook.', 'Clean, fast, and only mildly traumatic. Bravo.', 'The gallery is still clapping. Make it stop.']);
    if (r.blood < 30) return 'He\'s alive, technically. Mostly ketchup now.';
    if (r.stats.slips > 3) return 'Did you butter your gloves? Be honest.';
    if (r.time > r.def.par) return 'Slow and steady. Emphasis on slow.';
    return choice(['Not bad, intern. Not bad at all.', 'The patient will live. The carpet will not.', 'I\'ve seen worse. I\'ve DONE worse.']);
  }

  // ---------------- LOCKER ----------------
  showLocker(tab = 'gloves') {
    this.only();
    const S = Save.data;
    const tabs = [['gloves', '🧤 Gloves'], ['upgrades', '🛠️ Upgrades'], ['rooms', '🏥 Operating Rooms'], ['gadgets', '🔦 Gadgets']];
    let body = '';
    if (tab === 'gloves') body = Object.entries(GLOVES).map(([id, g]) => { const own = S.gloves.owned.includes(id); const eq = S.gloves.equipped === id; return `<div class="item ${eq ? 'on' : ''}">${gloveSVG(id)}<div class="nm">${esc(g.name)}</div>${own ? `<button class="btn small ${eq ? 'mint' : 'paper'}" data-eq="${id}">${eq ? 'Equipped' : 'Equip'}</button>` : `<button class="btn small" data-buyg="${id}" ${S.coins < g.price ? 'disabled' : ''}><span class="coin">${g.price}</span></button>`}</div>`; }).join('');
    if (tab === 'upgrades') body = UPGRADES.map((u) => { const lv = S.upgrades[u.id] || 0; const price = u.prices[lv]; return `<div class="item"><div class="em" style="font-size:2.4em">${u.icon}</div><div class="nm">${esc(u.name)}</div><div class="ds">${esc(u.desc)}</div><div class="lv">${[0, 1, 2].map((i) => `<i class="${i < lv ? 'on' : ''}"></i>`).join('')}</div>${price ? `<button class="btn small" data-up="${u.id}" ${S.coins < price ? 'disabled' : ''}><span class="coin">${price}</span></button>` : '<span class="display">MAXED</span>'}</div>`; }).join('');
    if (tab === 'rooms') body = Object.entries(THEMES).map(([id, t]) => { const own = S.themes.owned.includes(id); const eq = S.themes.equipped === id; return `<div class="item ${eq ? 'on' : ''}"><div class="sw" style="border-radius:.5em;border:.12em solid #1d1424;background:linear-gradient(135deg,${t.wall} 0 50%,${t.floorA} 50% 75%,${t.floorB} 75%)"></div><div class="nm">${esc(t.name)}</div>${own ? `<button class="btn small ${eq ? 'mint' : 'paper'}" data-eqt="${id}">${eq ? 'Equipped' : 'Equip'}</button>` : `<button class="btn small" data-buyt="${id}" ${S.coins < t.price ? 'disabled' : ''}><span class="coin">${t.price}</span></button>`}</div>`; }).join('');
    if (tab === 'gadgets') body = `<div class="item ${S.laser ? 'on' : ''}"><div class="em" style="font-size:2.4em">🔫</div><div class="nm">Laser Scalpel</div><div class="ds">Cuts skin, veins, ribs and worms from a distance. Added to every tray.</div>${S.laser ? '<span class="display">OWNED</span>' : `<button class="btn small" data-laser="1" ${S.coins < LASER_PRICE ? 'disabled' : ''}><span class="coin">${LASER_PRICE}</span></button>`}</div>`;
    const el = h(`<div class="screen panel-screen"><div class="halftone"></div>
      <div class="board-head"><button class="btn paper iconbtn" data-a="back">${ICON.back}</button><h2>Locker</h2><div style="flex:1"></div><div class="chip"><span class="coin">${S.coins}</span></div></div>
      <div class="paper panel"><div class="tabs">${tabs.map(([id, n]) => `<div class="tab ${id === tab ? 'on' : ''}" data-tab="${id}">${n}</div>`).join('')}</div><div class="grid">${body}</div>
      <div class="marker" style="opacity:.7">Earn coins by operating. Better grades, more coins. Every purchase is permanent.</div></div></div>`);
    el.addEventListener('click', (e) => {
      const t = e.target.closest('[data-tab],[data-a],[data-eq],[data-buyg],[data-up],[data-eqt],[data-buyt],[data-laser]'); if (!t || t.disabled) return;
      const d = t.dataset;
      if (d.tab) return this.showLocker(d.tab);
      if (d.a === 'back') return this.showTitle();
      if (d.eq) { S.gloves.equipped = d.eq; this.game.hand.setGlove(d.eq); }
      if (d.buyg) { const g = GLOVES[d.buyg]; if (S.coins >= g.price) { S.coins -= g.price; S.gloves.owned.push(d.buyg); S.gloves.equipped = d.buyg; this.game.hand.setGlove(d.buyg); Audio.play('unlock'); } }
      if (d.up) { const u = UPGRADES.find((x) => x.id === d.up); const lv = S.upgrades[u.id] || 0; const p = u.prices[lv]; if (p && S.coins >= p) { S.coins -= p; S.upgrades[u.id] = lv + 1; Audio.play('unlock'); } }
      if (d.eqt) { S.themes.equipped = d.eqt; this.game.room.applyTheme(THEMES[d.eqt]); }
      if (d.buyt) { const th = THEMES[d.buyt]; if (S.coins >= th.price) { S.coins -= th.price; S.themes.owned.push(d.buyt); S.themes.equipped = d.buyt; this.game.room.applyTheme(th); Audio.play('unlock'); } }
      if (d.laser && S.coins >= LASER_PRICE) { S.coins -= LASER_PRICE; S.laser = true; Audio.play('unlock'); }
      Audio.play('coin');
      Save.save(); this.game.checkAch(); this.showLocker(tab);
    });
    this.mount('locker', el);
  }

  // ---------------- AWARDS ----------------
  showAwards() {
    this.only();
    const S = Save.data; const st = S.stats;
    const got = ACHIEVEMENTS.filter((a) => S.achievements[a.id]).length;
    const el = h(`<div class="screen panel-screen"><div class="halftone"></div>
      <div class="board-head"><button class="btn paper iconbtn" data-a="back">${ICON.back}</button><h2>Awards · ${got}/${ACHIEVEMENTS.length}</h2><div style="flex:1"></div><div class="chip">🩺 ${esc(rankFor(S.xp).name)} · ${S.xp.toLocaleString()} XP</div></div>
      <div class="paper panel">
        <div class="marker" style="display:flex;gap:1.4em;flex-wrap:wrap;opacity:.85">
          <span>Operations: ${st.wins}/${st.ops}</span><span>Patients lost: ${st.deaths}</span><span>Things binned: ${st.binned}</span><span>Ribs broken: ${st.ribs}</span><span>Butterfingers: ${st.drops}</span><span>Best combo: x${st.bestCombo}</span><span>Time scrubbed in: ${Math.round(st.playTime / 60)} min</span>
        </div>
        <div class="grid">${ACHIEVEMENTS.map((a) => `<div class="item ach ${S.achievements[a.id] ? 'got' : ''}"><div class="em">${a.icon}</div><div class="nm">${esc(a.name)}</div><div class="ds">${esc(a.desc)}</div></div>`).join('')}</div>
      </div></div>`);
    el.addEventListener('click', (e) => { if (e.target.closest('[data-a=back]')) this.showTitle(); });
    this.mount('awards', el);
  }

  // ---------------- SETTINGS ----------------
  showSettings(fromPause = false) {
    const S = Save.data.settings;
    const seg = (key, opts) => `<div class="seg" data-k="${key}">${opts.map(([v, n]) => `<button data-v="${v}" class="${String(S[key]) === String(v) ? 'on' : ''}">${n}</button>`).join('')}</div>`;
    const el = h(`<div class="screen modal-screen" style="z-index:5"><div class="paper modal" style="width:min(560px,92vw)"><div class="tape"></div><h2>Settings</h2>
      ${SDK.muteAudio ? '<p class="marker" style="color:#c2304a;text-align:center">Audio is muted by the platform.</p>' : ''}
      <div class="setrow"><label>Master</label><input type="range" min="0" max="1" step="0.05" value="${S.master}" data-r="master"></div>
      <div class="setrow"><label>Music</label><input type="range" min="0" max="1" step="0.05" value="${S.music}" data-r="music"></div>
      <div class="setrow"><label>Sound FX</label><input type="range" min="0" max="1" step="0.05" value="${S.sfx}" data-r="sfx"></div>
      <div class="setrow"><label>Mouse speed</label><input type="range" min="0.4" max="2.2" step="0.1" value="${S.sens}" data-r="sens"></div>
      <div class="setrow"><label>Hand chaos</label>${seg('chaos', [[0, 'Precise'], [1, 'Normal'], [2, 'Butterfingers (+25%)']])}</div>
      <div class="setrow"><label>Graphics</label>${seg('quality', [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']])}</div>
      <div class="setrow"><label>Blood style</label>${seg('blood', [['red', 'Red'], ['ketchup', 'Ketchup'], ['slime', 'Slime'], ['confetti', 'Confetti']])}</div>
      <div class="setrow"><label>Screen shake</label>${seg('shake', [[true, 'On'], [false, 'Off']])}</div>
      <div class="setrow"><label>Guide arrows</label>${seg('hints', [[true, 'On'], [false, 'Off']])}</div>
      <div class="btns row" style="margin-top:.8em"><button class="btn mint" data-a="close">Done</button>${fromPause ? '' : '<button class="btn paper small" data-a="reset">Reset progress</button>'}</div>
    </div></div>`);
    el.addEventListener('input', (e) => { const r = e.target.dataset.r; if (!r) return; S[r] = +e.target.value; this.game.applySettings(); });
    el.addEventListener('click', (e) => {
      const b = e.target.closest('.seg button');
      if (b) { const k = b.parentElement.dataset.k; let v = b.dataset.v; v = v === 'true' ? true : v === 'false' ? false : isNaN(+v) ? v : +v; S[k] = v; b.parentElement.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); this.game.applySettings(); return; }
      const a = e.target.closest('[data-a]'); if (!a) return;
      if (a.dataset.a === 'close') { Save.save(); this.unmount('settings'); }
      if (a.dataset.a === 'reset') { if (a.dataset.sure) { Save.reset(); location.reload(); } else { a.dataset.sure = 1; a.textContent = 'Really? Click again'; a.classList.add('coral'); } }
    });
    this.mount('settings', el);
  }

  // ---------------- DAILY BONUS ----------------
  showDailyBonus(streak, reward, onClaim) {
    const day = ((streak - 1) % 7);
    const el = h(`<div class="screen modal-screen" style="z-index:6"><div class="paper modal" style="text-align:center"><div class="tape"></div><h2>Daily Shift Bonus</h2>
      <p class="marker" style="margin:.2em 0 .8em">Day ${streak} streak! Come back tomorrow for more.</p>
      <div style="display:flex;gap:.4em;justify-content:center;flex-wrap:wrap;margin-bottom:1em">${DAILY_REWARDS.map((r, i) => `<div class="item ${i === day ? 'on' : ''}" style="min-width:4.6em;padding:.35em;${i < day ? 'opacity:.5' : ''}"><div class="display">Day ${i + 1}</div><span class="coin">${r}</span>${i < day ? '✔' : ''}</div>`).join('')}</div>
      <button class="btn big coral" data-a="claim">Claim <span class="coin">${reward}</span></button></div></div>`);
    el.addEventListener('click', (e) => { if (e.target.closest('[data-a=claim]')) { Audio.play('coin'); Audio.play('sparkle'); this.unmount('daily'); onClaim(); } });
    this.mount('daily', el);
  }

  adOverlay(on) {
    if (!on) { this.unmount('ad'); return; }
    const el = h(`<div class="screen adblock"><div class="spinner"></div><div>Prepping the next patient…</div></div>`);
    this.mount('ad', el);
  }
}
