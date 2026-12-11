'use strict';
// Renders scene.html frame by frame with Electron's offscreen renderer.
//   electron render.cjs                 -> build/video.mp4 (silent)
//   electron render.cjs --stills 2,8.3  -> build/stills/t2.00.png ...
const { app, BrowserWindow } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.disableHardwareAcceleration();
const root = __dirname;
const build = path.join(root, 'build');
const TL = JSON.parse(fs.readFileSync(path.join(root, 'timeline.json'), 'utf8'));
const argv = process.argv;
const stillsArg = argv.includes('--stills') ? argv[argv.indexOf('--stills') + 1] : null;
const rangeArg = argv.includes('--range') ? argv[argv.indexOf('--range') + 1].split(',').map(Number) : null;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1920, height: 1081, useContentSize: true, show: false, frame: false, enableLargerThanScreen: true,
    webPreferences: { offscreen: true, backgroundThrottling: false } });
  win.setContentSize(1920, 1081);
  win.webContents.setFrameRate(60);
  await win.loadFile(path.join(root, 'scene.html'));
  const js = s => win.webContents.executeJavaScript(s);
  await js(`window.__TL = ${JSON.stringify(TL)}; document.fonts.ready.then(() => init())`);
  // Each render stamps a frame counter into an extra pixel row below the picture (y = 1080).
  // Capture until that counter matches, so a frame is never a stale paint; then crop the row off.
  let counter = 0;
  const readMarker = bmp => { let v = 0; for (let i = 0; i < 16; i++) if (bmp[(1080 * 1920 + i * 8 + 4) * 4 + 1] > 128) v |= 1 << i; return v; };
  const frame = async t => {
    const n = (++counter) & 0xffff;
    await js(`render(${t}, ${n}); new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))`);
    for (let tries = 0; tries < 200; tries++) {
      const img = await win.webContents.capturePage();
      const { width, height } = img.getSize();
      if (width !== 1920 || height !== 1081) throw new Error(`Captured ${width}x${height}`);
      const bmp = img.toBitmap();
      if (readMarker(bmp) === n) return { bitmap: bmp.subarray(0, 1920 * 1080 * 4), png: () => img.crop({ x: 0, y: 0, width: 1920, height: 1080 }).toPNG() };
      await new Promise(r => setTimeout(r, 8));
    }
    throw new Error('Frame ' + t + ' never painted');
  };
  for (let i = 0; i < 4; i++) await frame(0); // warm up fonts, images and the compositor
  if (stillsArg) {
    const dir = path.join(build, 'stills'); fs.mkdirSync(dir, { recursive: true });
    for (const t of stillsArg.split(',').map(Number)) {
      fs.writeFileSync(path.join(dir, `t${t.toFixed(2)}.png`), (await frame(t)).png());
      console.log('still', t);
    }
    app.quit(); return;
  }
  const fps = TL.fps, [from, to] = rangeArg || [0, TL.duration];
  const out = path.join(build, rangeArg ? 'preview.mp4' : 'video.mp4');
  const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', '1920x1080', '-r', String(fps), '-i', '-',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '15', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const total = Math.round((to - from) * fps);
  const started = Date.now();
  // Motion blur: average SAMPLES renders spread over a 180-degree shutter (half a frame).
  const SAMPLES = Number(argv.includes('--samples') ? argv[argv.indexOf('--samples') + 1] : 4);
  const acc = new Uint16Array(1920 * 1080 * 4), out8 = Buffer.alloc(1920 * 1080 * 4);
  for (let f = 0; f < total; f++) {
    let bitmap;
    if (SAMPLES <= 1) bitmap = (await frame(from + f / fps)).bitmap;
    else {
      acc.fill(0);
      for (let s = 0; s < SAMPLES; s++) {
        const sub = (await frame(from + (f + ((s + .5) / SAMPLES - .5) * .5) / fps)).bitmap;
        for (let i = 0; i < sub.length; i++) acc[i] += sub[i];
      }
      for (let i = 0; i < acc.length; i++) out8[i] = (acc[i] + (SAMPLES >> 1)) / SAMPLES;
      bitmap = out8;
    }
    if (!ff.stdin.write(Buffer.from(bitmap))) await new Promise(r => ff.stdin.once('drain', r));
    if (f % 120 === 0) console.log(`frame ${f}/${total} (${((Date.now() - started) / 1000).toFixed(0)}s)`);
  }
  ff.stdin.end();
  await new Promise(r => ff.on('close', r));
  console.log('wrote', out);
  app.quit();
}).catch(error => { console.error(error); app.exit(1); });
