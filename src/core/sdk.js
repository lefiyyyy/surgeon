// CrazyGames SDK v3 wrapper.
// - Safe when the SDK is missing / blocked / 'disabled' (every call is guarded).
// - gameplayStart / gameplayStop are de-duplicated so we never double-fire.
// - Ads: midgame only, at natural breaks. During Basic Launch the SDK answers
//   with adError('adsDisabled') and the game continues immediately.
//   Rewarded ads are intentionally NOT exposed (no reward buttons without effect).

const state = {
  sdk: null,
  env: 'none',          // 'local' | 'crazygames' | 'disabled' | 'none'
  ready: false,
  inGameplay: false,
  loading: false,
  settingsListeners: new Set(),
  settings: { muteAudio: false, disableChat: false },
  adPlaying: false,
};

function usable() {
  return state.ready && state.sdk && (state.env === 'crazygames' || state.env === 'local');
}
function safe(fn) {
  if (!usable()) return undefined;
  try { return fn(state.sdk); } catch (e) { console.warn('[SDK]', e); return undefined; }
}

export const SDK = {
  get env() { return state.env; },
  get available() { return usable(); },
  get muteAudio() { return !!state.settings.muteAudio; },
  get adPlaying() { return state.adPlaying; },

  async init(timeoutMs = 5000) {
    const g = window.CrazyGames && window.CrazyGames.SDK;
    if (!g) { state.env = 'none'; return; }
    state.sdk = g;
    try {
      await Promise.race([
        g.init(),
        new Promise((_, rej) => setTimeout(() => rej(new Error('SDK init timeout')), timeoutMs)),
      ]);
      state.env = g.environment || 'disabled';
      state.ready = true;
    } catch (e) {
      console.warn('[SDK] init failed', e);
      state.env = (g && g.environment) || 'disabled';
      state.ready = state.env === 'crazygames' || state.env === 'local';
    }
    if (usable()) {
      safe((s) => {
        state.settings = { ...state.settings, ...(s.game.settings || {}) };
        s.game.addSettingsChangeListener((ns) => {
          state.settings = { ...state.settings, ...(ns || {}) };
          for (const fn of state.settingsListeners) fn(state.settings);
        });
      });
    }
  },

  onSettings(fn) { state.settingsListeners.add(fn); return () => state.settingsListeners.delete(fn); },

  // ---- game module ----
  loadingStart() { if (state.loading) return; state.loading = true; safe((s) => s.game.loadingStart()); },
  loadingStop() { if (!state.loading) return; state.loading = false; safe((s) => s.game.loadingStop()); },
  gameplayStart() {
    if (state.inGameplay) return;
    state.inGameplay = true;
    safe((s) => s.game.gameplayStart());
  },
  gameplayStop() {
    if (!state.inGameplay) return;
    state.inGameplay = false;
    safe((s) => s.game.gameplayStop());
  },
  get inGameplay() { return state.inGameplay; },
  happytime() { safe((s) => s.game.happytime()); },
  setContext(ctx) { safe((s) => s.game.setGameContext && s.game.setGameContext(ctx)); },
  clearContext() { safe((s) => s.game.clearGameContext && s.game.clearGameContext()); },
  reportProgress(pct) {
    safe((s) => s.game.reportGameCompletedPercentage && s.game.reportGameCompletedPercentage(Math.max(0, Math.min(100, Math.round(pct)))));
  },

  // ---- system info (device type for mobile controls; never rely on touch detection) ----
  get deviceType() {
    const info = safe((s) => s.user && s.user.systemInfo);
    return (info && info.device && info.device.type) || null; // 'desktop' | 'tablet' | 'mobile'
  },
  get locale() {
    const info = safe((s) => s.user && s.user.systemInfo);
    return (info && info.locale) || navigator.language || 'en';
  },

  // ---- data module (falls back to localStorage outside CrazyGames) ----
  dataGet(key) {
    if (usable()) { const v = safe((s) => s.data.getItem(key)); return v === undefined ? null : v; }
    try { return localStorage.getItem(key); } catch { return null; }
  },
  dataSet(key, value) {
    if (usable()) { safe((s) => s.data.setItem(key, value)); return; }
    try { localStorage.setItem(key, value); } catch { /* storage blocked */ }
  },

  // ---- ads: midgame at natural breaks only ----
  // hooks: { onStart(), onEnd() } -> game mutes/pauses on real start only.
  requestMidgame(hooks = {}) {
    return new Promise((resolve) => {
      if (!usable()) { resolve('unavailable'); return; }
      let settled = false, started = false;
      const finish = (why) => {
        if (settled) return; settled = true;
        if (started) { state.adPlaying = false; hooks.onEnd && hooks.onEnd(); }
        resolve(why);
      };
      // Safety net: if the SDK never answers (should not happen), don't soft-lock the player.
      const guard = setTimeout(() => { if (!started) finish('timeout'); }, 12000);
      try {
        state.sdk.ad.requestAd('midgame', {
          adStarted: () => { started = true; state.adPlaying = true; clearTimeout(guard); hooks.onStart && hooks.onStart(); },
          adFinished: () => { clearTimeout(guard); finish('finished'); },
          adError: (err) => { clearTimeout(guard); finish((err && err.code) || 'error'); },
        });
      } catch (e) { clearTimeout(guard); finish('error'); }
    });
  },
};
