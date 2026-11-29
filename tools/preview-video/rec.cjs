// Frame-exact gameplay recorder for the store preview videos.
// Needs `npm run build && npm run preview` (http://127.0.0.1:4173) and Playwright's Chromium.
// node rec.cjs --w 1920 --h 1080 --shots yank,cut,ribs,defib,laser,bugs,swap --out out/L [--q high] [--fps 30] [--crf 12]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => { if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : '1']); return acc; }, []));
const W = +args.w || 1920, H = +args.h || 1080, FPS = +args.fps || 30;
const OUT = args.out || path.join(__dirname, 'out');
const Q = args.q || 'high';
const CRF = args.crf || '12';
const HERE = __dirname;
fs.mkdirSync(OUT, { recursive: true });
const shots = (args.shots || '').split(',').filter(Boolean);

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
  for (const name of shots) {
    const t0 = Date.now();
    const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    page.on('pageerror', (e) => console.log(`[pageerror] ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' || m.text().startsWith('[dir]')) console.log(`[console] ${m.text()}`); });
    await page.route('https://sdk.crazygames.com/**', (r) => r.abort()); // game runs fine without the SDK
    await page.addInitScript({ path: path.join(HERE, 'vt.js') });
    await page.goto('http://127.0.0.1:4173/?debug', { waitUntil: 'load' });
    await page.waitForFunction(() => window.__game && window.__game.state === 'play' && !document.getElementById('boot'), null, { timeout: 60000 });
    await page.waitForTimeout(300);
    await page.addScriptTag({ path: path.join(HERE, 'dir.js') });
    await page.addScriptTag({ path: path.join(HERE, 'shots.js') });
    await page.waitForTimeout(300);
    const info = await page.evaluate(({ name, W, H, FPS, Q, seed }) => window.__dir.setup(name, { aspect: W / H, fps: FPS, q: Q, seed }), { name, W, H, FPS, Q, seed: +args.seed || 0 });
    const cdp = await page.context().newCDPSession(page);
    const file = path.join(OUT, `${name}.mp4`);
    const ff = spawn('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', CRF, '-pix_fmt', 'yuv420p', file], { stdio: ['pipe', 'inherit', 'inherit'] });
    const n = +args.frames || info.frames;
    for (let i = 0; i < n; i++) {
      await page.evaluate(() => window.__dir.frame());
      const r = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 95, optimizeForSpeed: true });
      const buf = Buffer.from(r.data, 'base64');
      if (!ff.stdin.write(buf)) await new Promise((res) => ff.stdin.once('drain', res));
      if (args.stills && i % +args.stills === 0) fs.writeFileSync(path.join(OUT, `${name}_${String(i).padStart(3, '0')}.jpg`), buf);
    }
    const log = await page.evaluate(() => window.__dir.log.join('\n'));
    if (log) console.log(log);
    ff.stdin.end();
    await new Promise((res) => ff.on('close', res));
    await page.close();
    console.log(`${name}: ${n} frames in ${((Date.now() - t0) / 1000).toFixed(1)}s -> ${file}`);
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
