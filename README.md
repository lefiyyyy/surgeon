# Butterfingers M.D.

**Surgery. With hands that have a mind of their own.**

A wobbly, physics-driven surgery comedy for the web, built for CrazyGames. You control one clumsy gloved hand: cut along the dotted line, crack ribs, yank out sick organs (they have little faces), toss them into the bin from across the room, and drop a fresh heart in before the patient runs dry. It's an original game in the "clumsy surgeon" genre, with its own characters, levels, art and audio.

- **Engine:** Three.js (r187) + cannon-es physics, bundled with Vite
- **Build size:** about 5 MB unpacked, 4 MB zipped, 20 files, all paths relative. The audio streams in after the first playable frame, so the initial download stays around 1 MB.
- **Assets:**
  - Models and textures are procedural (generated in code).
  - **Sound effects and music are real CC0 recordings** from OpenGameArt: wet squishes, bone snaps, metal tools, a buzzsaw, electric sparks, a monitor beep, heartbeat, applause and four music tracks. They're packed into one SFX sprite (`public/audio/sfx.mp3`) plus streamed music, about 3.8 MB in total. Sources are listed in `public/audio/CREDITS.txt`.
  - Fonts are OFL (Lilita One, Permanent Marker, VT323, Nunito via @fontsource).

## Run / build / package

```bash
npm install
npm run dev        # local dev server (127.0.0.1:5173)
npm run build      # production build -> dist/
npm run zip        # dist/ -> release/butterfingers-md.zip (index.html at zip root)
```

Upload `release/butterfingers-md.zip` (or the `dist/` folder) in the CrazyGames Developer Portal. On `localhost` the CrazyGames SDK runs in `local` mode, so you can watch the SDK events in the console. Add `?debug` to the URL to expose `window.__game` for testing.

## Controls (shown in-game, layout-aware labels)

Phones and tablets play in landscape and use direct touch. In portrait a rotate prompt appears and the operation waits.
- **Hand:** it goes where your finger is. Touch an object to pick it up and lift your finger to put it down. Whatever you carry floats a finger-width above the touch point, so your finger never hides it.
- **Camera:** it frames the operating room for any phone shape and zooms in on the patient while you hold a tool over them.
- **Tools work by themselves** over a target: the hammer swings at ribs, the saw and laser cut, the stapler patches wounds, the defibrillator zaps during an arrest. A USE button only appears while you hold one, as a manual override.
- **Assists:**
  - Let go of something near a bin and it drops in.
  - A new organ let go near its empty spot drops into place.
  - A tool let go over the patient returns to the tray.

| Action | Mouse / keyboard | Touch (mobile/tablet) |
|---|---|---|
| Move hand | Mouse (pointer-locked to the game; Esc releases) | Touch and drag: the hand follows your finger |
| Grab / hold / throw | Hold **Left click**, flick & release to throw | Touch the object, lift your finger to let go (flick to throw) |
| Push the hand down (optional; held tools already touch the body) | Hold **Right click** / **Shift** / **S** / **↓** | Automatic |
| Raise hand | **Mouse wheel** / **W** / **↑** | Automatic |
| Use tool (saw, hammer, drill, laser, stapler, defib) | **Space** / **F** | Automatic over a target (USE button as override) |
| Rotate wrist | **Q / E** / **← →** | Automatic |
| Pause | **P** (or Esc) | II |
| Zoom camera / mute | **C** / **M** | |

## Game content

- **12 hand-built operations in 3 wards**:
  - **General Ward:** Orientation Day (interactive tutorial), Rib Tickler, Breathe Easy, Kidney Kerfuffle
  - **Emergency Room:** What's In There?, Mind Over Matter (brain), Eye Spy, Gut Feeling
  - **Night Shift:** Bug Hunt (alien), Turn It Off & On (robot), Heartbreak Hotel, The Chief's Exam
- **Original patients with portraits:** Gary Gutsworth, "Big" Tony Two-Hearts, Grandma Gloria, Professor Noggin, Zorp of Glorp-7, Unit B-0B and more. Each patient's head, hair and face are generated from their traits.
- **11 tools:** scalpel, needle & thread, bone saw, hammer, drill, three syringes (booster shot, snooze juice, adrenaline), staple gun, defibrillator, and an unlockable laser scalpel.
- **Closing up:** every operation after the tutorial ends the way real surgery does.
  - Fresh leaks open up and must be patched with the staple gun.
  - The opening is then sewn shut with the Needle & Thread by following the yellow stitch dots. The robot's plate is screwed back on with the drill.
  - The open incision keeps draining vitals until it's sewn.
- **Every new task is taught:** the first times something new comes up, a NEW TASK banner and a guide arrow explain it. This covers ribs, skull, plate, stones, junk, worms, eyes, leaks, sewing, low blood, a waking patient and cardiac arrest.
- **Never stuck:** a tool, a new organ or a prop that falls on the floor or lands out of reach comes back to its place within about 2 seconds. The run only ends when the patient dies.
- **Surgery systems:**
  - Skin flaps cut along a dotted line, or ripped off by hand (faster, messier).
  - Breakable ribs that can be hammered, sawed or punched out.
  - Stretchy vessels that snap (with a cartoon puff).
  - Leaks you can staple shut (shown as pulsing rings).
  - Live vitals: EKG, flatline, a missing heart drains vitals faster.
  - Organ damage, plus bin and floor penalties.
- **Complications:** the patient wakes up mid-surgery, cardiac arrest (defibrillate!), power outages, hiccups, burst vessels.
- **Look:**
  - Physically based materials with environment reflections: wet glossy organs, steel tools, latex gloves.
  - Surgical drapes with an operating window and iodine-stained skin.
  - Fat and tissue layers in the cavity.
  - Anatomical organ detail: coronary arteries, aorta, bronchi, ureters, gallbladder.
  - Operating-room equipment: anesthesia machine with breathing bellows, crash cart, X-ray light box, real-time wall clock.
- **Juice:**
  - Combo scoring with style points: "NOTHING BUT NET!" bin trick shots, speedy swaps.
  - Hit-stop, slow-mo, screen shake, particles and splat decals.
  - A spectator gallery that cheers and gasps.
  - A "SECONDS SINCE LAST INCIDENT" board that resets every time you mess up.
- **Modes:**
  - Campaign with 1–3 stars per operation.
  - **ER Rush:** endless patients against the clock.
  - **Daily Challenge:** seeded operation plus 2 random modifiers such as Moon Surgery, Butter Gloves, Triple Espresso, Mirror Mode.
- **Progression:**
  - Coins, XP and 10 ranks (Intern → Legend of Medicine).
  - Locker: 10 glove skins, 5 upgrade trees × 3 levels, 4 operating-room themes, the laser scalpel.
  - 26 achievements.
  - 7-day login streak bonus.
- **Settings:**
  - Volume for master, music and SFX.
  - Mouse speed.
  - Hand chaos: Precise / Normal / Butterfingers (+25% score).
  - Graphics quality, including auto.
  - Screen shake and guide arrows on/off.

## CrazyGames requirements: what was implemented

Requirements below are from docs.crazygames.com (technical, gameplay, ads and quality pages, plus the Basic Launch metrics guide).

**Technical**
- [x] Initial download ≤ 50 MB (≤ 20 MB for the mobile homepage): the whole game is about 1 MB.
- [x] File count ≤ 1500: 20 files. Only relative paths (`base: './'`).
- [x] SDK v3 loaded in `<head>` before game code, `await SDK.init()` during the loading screen, and every call guarded for `disabled` / missing / adblocked environments.
- [x] `loadingStart` → `loadingStop` → **first `gameplayStart` when the player is actually in an operation** (used to measure initial download size).
- [x] `gameplayStop` on pause, results, menus. `gameplayStart` on resume and new operation. Both are de-duplicated. Not called on tab or focus changes; the game just freezes internally.
- [x] `muteAudio` setting respected (and the settings-change listener), with priority over in-game volume.
- [x] Progress saved through the **Data module** (falls back to localStorage outside CrazyGames). Remember to enable the **Progress Save** toggle in the submission form.
- [x] `reportGameCompletedPercentage` (campaign progress), `setGameContext` / `clearGameContext` (level id), `happytime` used sparingly (rank-ups, new ER Rush record, finishing the final exam).
- [x] Works in Chrome and Edge. The physics runs on a **fixed 120 Hz timestep**, so it behaves the same at 60, 144 and 165 Hz.
- [x] `user-select: none` and no tap-highlight. Page scroll is prevented for wheel, Space and arrow keys inside the iframe. The context menu is disabled.
- [x] Mouse confinement: pointer lock during gameplay with a custom on-screen hand and aim ring, Esc to unlock (which pauses), and an absolute-mouse fallback. The HUD pause button shows its key (P).
- [x] Key bindings use physical key codes, so they work on AZERTY and QWERTZ, and on-screen labels follow the keyboard layout map.
- [x] Mobile controls are only enabled when the SDK `systemInfo` says mobile or tablet, never from touch detection. AudioContext is resumed on `touchend` for iOS.
- [x] Auto graphics quality, and the internal resolution is capped for 4 GB Chromebooks.

**Gameplay**
- [x] Lands new players **directly in gameplay**: the first operation is an interactive, skippable tutorial. Returning players reach the next operation in 1 click (PLAY).
- [x] Readable at 800×450 up to 1920×1080. The UI scales with the viewport.
- [x] English throughout.
- [x] No custom fullscreen button, no external links, no cross-promotion, no login wall.
- [x] No blood or gore: cartoon organs with faces, comedy tone. Hits and snaps make white cartoon puffs, leaks show as pulsing yellow rings, and the cavity is soft pink tissue.

**Ads (Basic Launch: ads disabled)**
- [x] Only **midgame** ads, requested at natural breaks: "Next Patient" or "Replay" from the report card. Never on navigation buttons.
- [x] UI is blocked until `adFinished` / `adError`. Audio mutes only on `adStarted`. During Basic Launch the SDK answers `adsDisabled` immediately and the game continues with no freeze.
- [x] **No rewarded-ad buttons**, so there are none "without effect" during Basic Launch.

**Basic Launch metrics: design choices**
- **Conversion** (play ≥ 1 min; target 80%+, load < 10 s, build < 20 MB): about 1 MB build, instant procedural assets, lands straight in the tutorial operation.
- **Average play time** (target 10+ min): 12 operations of 2–8 minutes each, three stars per operation, a combo and style score chase, ER Rush endless mode, and complications that change pacing.
- **Day-1 retention** (target 10–15%):
  - Daily Challenge with fresh modifiers each day.
  - 7-day login streak.
  - Persistent progress.
  - Upgrades, gloves and rooms to buy.
  - Ranks and achievements.
- **CTR:** three cover images in `covers/` (1920×1080, 800×1200, 800×800), each with one focal point (the glove yanking a sick heart) and only the title on the cover.

## Before you submit

The ready-to-upload build is committed in `dist/` (zipped: `release/butterfingers-md.zip`). The form texts (category, tags, description, controls) and the file list are in `SUBMISSION.md`.


1. `npm run build && npm run zip` and upload the zip.
2. Submission form:
   - Orientation: landscape.
   - Desktop, with mobile optional (touch controls exist).
   - Turn on **Progress Save (Data module)**.
3. Upload the covers from `covers/`.
4. Upload the preview videos from `covers/`: `preview-landscape-1920x1080.mp4` and `preview-portrait-1080x1620.mp4`. Both are 19.5 s of real gameplay, open on the static cover, have no audio and no sped-up footage, and are under 30 MB each. `tools/preview-video/` re-records them after game updates.
5. Test it in the CrazyGames Preview tool (QA environment).

## Project structure

```
index.html              boot screen + CrazyGames SDK <script>
src/main.js             game flow, loop (fixed timestep), rewards, ads, saving
src/core/               sdk.js (SDK wrapper), save.js, audio.js (synth SFX + music), input.js, util.js
src/gfx/                renderer.js (post FX: ink outlines, grain, grade), materials.js (toon shading, canvas textures), models.js (procedural meshes)
src/game/               level.js (objectives, tutorial, scoring, complications), patient.js (body, lids, ribs, vessels, vitals),
                        hand.js (spring-damped hand + grabbing), items.js (organs, tools, props), room.js, fx.js, levels.js, progression.js
src/ui/                 ui.js (all screens + HUD), ui.css
scripts/zip.mjs         release packer (Node built-ins only)
covers/                 store cover images + hover preview videos
tools/preview-video/    frame-exact gameplay recorder for the preview videos
```
