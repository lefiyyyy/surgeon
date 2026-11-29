import { SDK } from './sdk.js';
import { todayKey } from './util.js';

const KEY = 'bfmd_save_v1';

export function defaultSave() {
  return {
    v: 1,
    coins: 0,
    coinsEarned: 0,
    xp: 0,
    levels: {},              // id -> { stars, best, bestTime, done, plays }
    gloves: { owned: ['classic'], equipped: 'classic' },
    themes: { owned: ['standard'], equipped: 'standard' },
    upgrades: { steady: 0, grip: 0, pockets: 0, reflex: 0, sharp: 0 },
    laser: false,
    achievements: {},
    stats: { ops: 0, wins: 0, deaths: 0, drops: 0, binned: 0, organsBinned: 0, ribs: 0, cuts: 0, injections: 0, playTime: 0, bestCombo: 0, erPatients: 0 },
    settings: { master: 0.8, music: 0.55, sfx: 0.9, sens: 1, chaos: 0, quality: 'auto', blood: 'red', shake: true, hints: true, invertY: false },
    daily: { last: null, streak: 0, claimed: null, challengeDone: null, challengeStreak: 0, challengeLast: null },
    er: { best: 0, bestPatients: 0 },
    learned: {},              // task id -> times taught (NEW TASK banners)
    tutorialDone: false,
    seenIntro: false,
  };
}

function merge(base, data) {
  if (!data || typeof data !== 'object') return base;
  for (const k of Object.keys(base)) {
    if (data[k] === undefined) continue;
    if (base[k] && typeof base[k] === 'object' && !Array.isArray(base[k]) && typeof data[k] === 'object' && !Array.isArray(data[k])) {
      // levels / achievements are free-form maps
      if (k === 'levels' || k === 'achievements' || k === 'learned') base[k] = { ...data[k] };
      else base[k] = merge(base[k], data[k]);
    } else base[k] = data[k];
  }
  return base;
}

export const Save = {
  data: defaultSave(),
  _timer: null,
  load() {
    try {
      const raw = SDK.dataGet(KEY);
      if (raw) this.data = merge(defaultSave(), JSON.parse(raw));
    } catch (e) { console.warn('save load failed', e); this.data = defaultSave(); }
    return this.data;
  },
  save(immediate = false) {
    clearTimeout(this._timer);
    const write = () => { try { SDK.dataSet(KEY, JSON.stringify(this.data)); } catch (e) { console.warn('save failed', e); } };
    if (immediate) write(); else this._timer = setTimeout(write, 250);
  },
  reset() { this.data = defaultSave(); this.save(true); },
  level(id) {
    if (!this.data.levels[id]) this.data.levels[id] = { stars: 0, best: 0, bestTime: null, done: false, plays: 0 };
    return this.data.levels[id];
  },
  get today() { return todayKey(); },
};
