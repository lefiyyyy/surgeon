# Preview video tools

Records the CrazyGames hover-preview videos from real gameplay, frame by frame, so they are smooth even on a slow machine.

- `vt.js` freezes the page clock. `performance.now`, `requestAnimationFrame`, timers and CSS animations only advance one frame at a time.
- `dir.js` and `shots.js` script each shot: they drive the hand, tools and camera through the game's own systems.
- `rec.cjs` renders the shots and pipes the frames into ffmpeg.
- `assemble.py` cuts the shots together. The store cover is the first frame, there is no audio track and no sped-up footage, and the result is under 20 s.

```bash
npm run build && npm run preview          # in one terminal
node tools/preview-video/rec.cjs --w 1920 --h 1080 --shots yank,cut,ribs,defib,laser,bugs,swap --out tools/preview-video/out/L
node tools/preview-video/rec.cjs --w 1080 --h 1620 --shots yank,cut,ribs,defib,laser,bugs,swap --out tools/preview-video/out/P
python3 tools/preview-video/assemble.py L covers/preview-landscape-1920x1080.mp4
python3 tools/preview-video/assemble.py P covers/preview-portrait-1080x1620.mp4
```

Each shot takes 5–15 minutes at full resolution with software rendering.
