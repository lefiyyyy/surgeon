import { GLOVES } from '../gfx/models.js';
import { THEMES } from './room.js';
import { LEVELS, WARDS } from './levels.js';

export const RANKS = [
  { xp: 0, name: 'Intern' }, { xp: 1500, name: 'Junior Resident' }, { xp: 4000, name: 'Resident' }, { xp: 8000, name: 'Senior Resident' },
  { xp: 14000, name: 'Fellow' }, { xp: 22000, name: 'Attending' }, { xp: 32000, name: 'Chief Resident' }, { xp: 45000, name: 'Head of Surgery' },
  { xp: 65000, name: 'Surgeon General' }, { xp: 90000, name: 'Legend of Medicine' },
];
export function rankFor(xp) {
  let i = 0;
  for (let k = 0; k < RANKS.length; k++) if (xp >= RANKS[k].xp) i = k;
  const cur = RANKS[i], nxt = RANKS[i + 1];
  return { i, name: cur.name, next: nxt ? nxt.name : null, prog: nxt ? (xp - cur.xp) / (nxt.xp - cur.xp) : 1, toNext: nxt ? nxt.xp - xp : 0 };
}

export const UPGRADES = [
  { id: 'steady', name: 'Steady Hands', desc: 'Less tremor. Your hand obeys (more).', icon: '🫴', prices: [200, 600, 1500] },
  { id: 'grip', name: 'Iron Grip', desc: 'Fewer butterfinger slips, stronger pulls.', icon: '✊', prices: [250, 700, 1600] },
  { id: 'pockets', name: 'Deep Pockets', desc: '+1 Booster Shot on every tray.', icon: '💉', prices: [300, 900, 2000] },
  { id: 'reflex', name: 'Quick Reflexes', desc: 'Faster, snappier hand movement.', icon: '⚡', prices: [200, 650, 1500] },
  { id: 'sharp', name: 'Whetstone', desc: 'Saws, drills & hammers work faster.', icon: '🪚', prices: [250, 700, 1600] },
];
export const LASER_PRICE = 2400;
export { GLOVES, THEMES };

export const DAILY_REWARDS = [60, 90, 130, 180, 240, 320, 500];

export const ACHIEVEMENTS = [
  { id: 'first_op', name: 'Scrubbed In', desc: 'Complete your first operation', icon: '🩺' },
  { id: 'first_cut', name: 'First Incision', desc: 'Open a patient with a clean cut', icon: '🔪' },
  { id: 'tear', name: 'Tear-able Surgeon', desc: 'Rip a skin flap off with your bare hand', icon: '🫳' },
  { id: 'fist', name: 'Bare Knuckle', desc: 'Break a rib with your bare hand', icon: '👊' },
  { id: 'swish', name: 'Nothing But Net', desc: 'Throw something into the bin from far away', icon: '🏀' },
  { id: 'perfect', name: 'Textbook', desc: 'Get 3 stars on any operation', icon: '⭐' },
  { id: 'ward0', name: 'Teacher\'s Pet', desc: '3 stars on every General Ward operation', icon: '🍎' },
  { id: 'oops', name: 'Oops.', desc: 'Lose a patient', icon: '💀' },
  { id: 'oops10', name: 'Malpractice Magnet', desc: 'Lose 10 patients', icon: '⚖️' },
  { id: 'speed', name: 'Speed Surgeon', desc: 'Finish an op in under half the par time', icon: '⏱️' },
  { id: 'bloodless', name: 'Picture of Health', desc: 'Finish an op with 95%+ vitals', icon: '💚' },
  { id: 'leftover', name: 'Something Left Behind', desc: 'Finish an op with a tool still inside the patient', icon: '🧽' },
  { id: 'combo5', name: 'Juggler', desc: 'Reach a x5 combo', icon: '🤹' },
  { id: 'butter', name: 'Butterfingers', desc: 'Drop or slip 25 things in total', icon: '🧈' },
  { id: 'robot', name: 'Have You Tried Rebooting?', desc: 'Fix Unit B-0B', icon: '🤖' },
  { id: 'alien', name: 'Close Encounter', desc: 'Treat an alien patient', icon: '👽' },
  { id: 'brain', name: 'Big Brain Move', desc: 'Complete a brain transplant', icon: '🧠' },
  { id: 'rush5', name: 'Rush Hour', desc: 'Save 5 patients in a single ER Rush', icon: '🚑' },
  { id: 'rush12', name: 'Triage Machine', desc: 'Save 12 patients in a single ER Rush', icon: '🏥' },
  { id: 'daily', name: 'Daily Grind', desc: 'Complete a Daily Challenge', icon: '📅' },
  { id: 'streak3', name: 'Regular', desc: 'Log in 3 days in a row', icon: '🔥' },
  { id: 'fashion', name: 'Fashionista', desc: 'Buy a new pair of gloves', icon: '🧤' },
  { id: 'maxed', name: 'Fully Loaded', desc: 'Max out any upgrade', icon: '🛠️' },
  { id: 'organs50', name: 'Organ Donor', desc: 'Throw 50 things into the bin', icon: '🗑️' },
  { id: 'chief', name: 'Chief of Surgery', desc: 'Complete every operation', icon: '👑' },
  { id: 'legend', name: 'Living Legend', desc: '3 stars on every operation', icon: '🏆' },
];

export function totalStars(save) { return LEVELS.reduce((a, l) => a + ((save.levels[l.id] && save.levels[l.id].stars) || 0), 0); }
export const MAX_STARS = LEVELS.length * 3;

export function isUnlocked(save, lv) {
  const idx = LEVELS.indexOf(lv);
  if (idx <= 0) return { ok: true };
  const prev = LEVELS[idx - 1];
  const prevDone = save.levels[prev.id] && save.levels[prev.id].done;
  const w = WARDS[lv.ward];
  const stars = totalStars(save);
  if (!prevDone) return { ok: false, why: `Finish "${prev.title}" first` };
  if (stars < w.need) return { ok: false, why: `Need ${w.need} ★ (you have ${stars})`, needStars: w.need };
  return { ok: true };
}
export function nextLevel(save) {
  for (const l of LEVELS) { const s = save.levels[l.id]; if (!s || !s.done) return isUnlocked(save, l).ok ? l : null; }
  return null;
}
export function completionPct(save) {
  const done = LEVELS.filter((l) => save.levels[l.id] && save.levels[l.id].done).length;
  return (done / LEVELS.length) * 80 + (totalStars(save) / MAX_STARS) * 20;
}

export function checkAchievements(save, ctx = {}) {
  const A = save.achievements; const st = save.stats; const unlocked = [];
  const give = (id) => { if (!A[id]) { A[id] = Date.now(); unlocked.push(ACHIEVEMENTS.find((a) => a.id === id)); } };
  const r = ctx.result;
  if (r) {
    if (r.success) give('first_op');
    if (r.success && r.stars === 3) give('perfect');
    if (!r.success && r.why === 'dead') give('oops');
    if (r.success && r.def.par < 9000 && r.time < r.def.par * 0.5) give('speed');
    if (r.success && r.blood >= 95) give('bloodless');
    if (r.success && r.leftInside > 0) give('leftover');
    if (r.bestCombo >= 5) give('combo5');
    if (r.success && r.def.patient && r.def.patient.kind === 'robot') give('robot');
    if (r.success && r.def.patient && r.def.patient.kind === 'alien') give('alien');
    if (r.success && (r.def.organs || {}).brain === 'old') give('brain');
    if (r.rush && r.rush.patients >= 5) give('rush5');
    if (r.rush && r.rush.patients >= 12) give('rush12');
    if (r.success && r.mode === 'daily') give('daily');
    if (r.stats.cuts > 0 && r.stats.rips === 0 && r.success) give('first_cut');
    if (r.stats.rips > 0) give('tear');
    if (r.stats.fistRibs > 0) give('fist');
    if (r.stats.longShots > 0) give('swish');
  }
  if (st.deaths >= 10) give('oops10');
  if (st.drops >= 25) give('butter');
  if (st.binned >= 50) give('organs50');
  if (save.daily.streak >= 3) give('streak3');
  if (save.gloves.owned.length > 1) give('fashion');
  if (Object.values(save.upgrades).some((v) => v >= 3)) give('maxed');
  if (LEVELS.filter((l) => l.ward === 0).every((l) => save.levels[l.id] && save.levels[l.id].stars === 3)) give('ward0');
  if (LEVELS.every((l) => save.levels[l.id] && save.levels[l.id].done)) give('chief');
  if (LEVELS.every((l) => save.levels[l.id] && save.levels[l.id].stars === 3)) give('legend');
  return unlocked;
}
