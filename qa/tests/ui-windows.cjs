'use strict';
// Floating overlay window tests: toolbar via DevTools input, native state via Win32.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { connect, targets } = require('../harness/cdp.cjs');
const { windows, at } = require('../harness/win.cjs');
const QA = path.join(__dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const record = (name, pass, detail) => results.push({ name, result: pass === null ? 'NOT TESTED' : pass ? 'PASS' : 'FAIL', detail });
const a = fs.readFileSync(path.join(QA, 'results', 'overlay-a.txt'), 'utf8');
const ovWin = () => windows().find(w => w.app && w.title !== 'Vote Stream Studio');
const mainWin = () => windows().find(w => w.app && w.title === 'Vote Stream Studio');
const ps = cmd => execFileSync('powershell.exe', ['-NoProfile', '-Command', cmd], { encoding: 'utf8' });
const showWindow = (hwnd, cmd) => ps(`Add-Type -Name W -Namespace Q -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr h, int c);'; [Q.W]::ShowWindow([System.IntPtr]${hwnd}, ${cmd})`);

(async () => {
  const main = await connect('main');
  const getOv = async () => { for (let i = 0; i < 80; i++) { if ((await targets()).some(t => t.url.includes(`id=${a}&desktop=1`))) return connect(t => t.url.includes(`id=${a}&desktop=1`)); await sleep(100); } throw new Error('overlay window missing'); };
  let ov = await getOv();
  const tb = cmd => ov.click(`.desktop-toolbar [data-command="${cmd}"]`);
  const label = cmd => ov.eval(`document.querySelector('.desktop-toolbar [data-command="${cmd}"]').textContent.trim()`);
  await ov.waitFor(`document.querySelector('.desktop-toolbar')`);
  let w = ovWin();
  record('Floating overlay opens at Medium 1000×800, not pinned', w.w === 1000 && w.h === 800 && !w.topmost, w);
  record('Overlay window is frameless and transparent (no opaque background)', (await ov.eval(`getComputedStyle(document.body).backgroundColor`)) === 'rgba(0, 0, 0, 0)', null);
  // Pin
  await tb('alwaysOnTop'); await sleep(500); w = ovWin();
  record('Pin on sets the native always-on-top flag and toolbar label', w.topmost && /on/.test(await label('alwaysOnTop')), { topmost: w.topmost, label: await label('alwaysOnTop') });
  // focus Studio: pinned overlay must stay above it
  await tb('showMain'); await sleep(800);
  let ws = windows(); let O = ws.find(x => x.app && x.title !== 'Vote Stream Studio'), M = ws.find(x => x.app && x.title === 'Vote Stream Studio');
  record('Studio button brings the control window to the foreground', M.foreground, M);
  record('Pinned overlay stays above the focused Studio window (z-order)', O.z < M.z, { overlayZ: O.z, studioZ: M.z });
  // Size cycle with pin on
  const sizes = [];
  for (let i = 0; i < 3; i++) { await tb('size'); await sleep(500); const s = ovWin(); sizes.push([await label('size'), s.w, s.h, s.topmost]); }
  record('Size cycles Medium → Wide → Small → Medium with matching native bounds', JSON.stringify(sizes.map(s => s.slice(0, 3))) === JSON.stringify([['Size: wide', 1280, 720], ['Size: small', 720, 600], ['Size: medium', 1000, 800]]), sizes);
  record('Pin stays on through size changes', sizes.every(s => s[3]), sizes);
  // Unpin then focus Studio: Studio should cover overlay where they overlap
  await tb('alwaysOnTop'); await sleep(400);
  await tb('showMain'); await sleep(800);
  ws = windows(); O = ws.find(x => x.app && x.title !== 'Vote Stream Studio'); M = ws.find(x => x.app && x.title === 'Vote Stream Studio');
  record('Pin off: the focused Studio window covers the overlay', !O.topmost && M.z < O.z, { overlayZ: O.z, studioZ: M.z, topmost: O.topmost });
  // Pin set after a size change
  await tb('size'); await sleep(400); await tb('alwaysOnTop'); await sleep(400);
  record('Pin can be turned on after resizing', ovWin().topmost, ovWin());
  await tb('alwaysOnTop'); await sleep(300); await tb('size'); await sleep(300); await tb('size'); await sleep(300);
  // Click-through
  w = ovWin();
  await tb('locked'); await sleep(600);
  w = ovWin();
  const cx = w.x + Math.round(w.w / 2), cy = w.y + Math.round(w.h / 2);
  const hit = at(cx, cy);
  const tbHidden = await ov.eval(`getComputedStyle(document.querySelector('.desktop-toolbar')).display`);
  record('Click-through sets WS_EX_TRANSPARENT and mouse hits pass to the window behind', w.clickThrough && !(hit.app && hit.hwnd === w.hwnd), { clickThrough: w.clickThrough, hitIsOverlay: hit.hwnd === w.hwnd });
  record('Toolbar hides while click-through is on', tbHidden === 'none', tbHidden);
  // Recovery shortcut Ctrl+Alt+O (real keystroke through Windows; Studio is focused first so nothing else receives it)
  await main.eval('window.focus()'); await sleep(300);
  ps(`Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('^%o')`); await sleep(1000);
  w = ovWin(); M = mainWin();
  record('Ctrl+Alt+O turns click-through off and shows Studio', !w.clickThrough && M.foreground, { clickThrough: w.clickThrough, studioForeground: M.foreground });
  // Window manager dialog in Studio
  await main.click('#windowsButton'); await main.waitFor(`document.getElementById('windowManager').open`);
  const rows = await main.eval(`[...document.querySelectorAll('#windowList .floating-window strong')].map(e=>e.textContent)`);
  record('Overlay windows dialog lists the open overlay', rows.length === 1, rows);
  await main.click(`#windowList input[data-command="alwaysOnTop"]`); await sleep(500);
  record('Dialog “Always on top” switch pins the overlay', ovWin().topmost && /on/.test(await label('alwaysOnTop')), null);
  await main.click(`#windowList input[data-command="alwaysOnTop"]`); await sleep(500);
  record('Dialog switch unpins it again', !ovWin().topmost, null);
  const sizeCtl = await main.eval(`(() => { const e = document.querySelector('#windowList [data-command="size"]'); return e ? e.tagName + ':' + [...(e.options||[])].map(o=>o.value).join(',') : null; })()`);
  if (sizeCtl?.startsWith('SELECT')) {
    await main.eval(`(() => { const e = document.querySelector('#windowList select[data-command="size"]'); e.value='small'; e.dispatchEvent(new Event('change', {bubbles:true})); })()`); await sleep(600);
    record('Dialog size control resizes the overlay', ovWin().w === 720 && ovWin().h === 600, ovWin());
    await main.eval(`(() => { const e = document.querySelector('#windowList select[data-command="size"]'); e.value='medium'; e.dispatchEvent(new Event('change', {bubbles:true})); })()`); await sleep(600);
  } else record('Dialog size control resizes the overlay', null, sizeCtl);
  await main.click(`#windowList input[data-command="locked"]`); await sleep(500);
  record('Dialog click-through switch works', ovWin().clickThrough, null);
  await main.click(`#windowList input[data-command="locked"]`); await sleep(500);
  record('Dialog click-through switch turns off', !ovWin().clickThrough, null);
  // Minimize from Windows, then "Show" from the dialog
  const hwnd = ovWin().hwnd; showWindow(hwnd, 6); await sleep(600);
  record('Overlay can be minimized by Windows', windows().find(x => x.hwnd === hwnd)?.minimized === true, null);
  const focusBtn = await main.eval(`!!document.querySelector('#windowList button[data-command="focus"]')`);
  if (focusBtn) { await main.click('#windowList button[data-command="focus"]'); await sleep(800); }
  const restored = windows().find(x => x.hwnd === hwnd);
  record('Dialog “Show” restores a minimized overlay', focusBtn && restored && !restored.minimized, restored);
  if (restored?.minimized) showWindow(hwnd, 9);
  await main.eval(`document.getElementById('windowManager').open && document.getElementById('closeWindowManager').click()`);
  // Close and reopen
  await tb('close'); await sleep(800);
  record('Toolbar Close closes the overlay window', !windows().some(x => x.app && x.title !== 'Vote Stream Studio') && (await main.eval(`document.getElementById('windowCount').textContent`)) === '0', null);
  await main.eval(`location.hash=''`);
  await main.click(`[data-overlay-edit="${a}"] a.button-link`).catch(async () => { await main.click('[data-action="home"]'); await sleep(800); await main.click(`[data-overlay-edit="${a}"] a.button-link`); });
  ov = await getOv(); await sleep(800);
  w = ovWin();
  record('Reopening gives a fresh Medium, unpinned window (window settings are not remembered)', w && w.w === 1000 && !w.topmost, w);
  // Opening the same overlay twice focuses the existing window
  await main.click(`[data-overlay-edit="${a}"] a.button-link`); await sleep(800);
  record('Opening an already-open overlay focuses it instead of duplicating', windows().filter(x => x.app && x.title !== 'Vote Stream Studio').length === 1, null);
  ov.close(); main.close();
  fs.writeFileSync(path.join(QA, 'results', 'ui-windows.json'), JSON.stringify(results, null, 1));
  for (const r of results) console.log(r.result, '-', r.name, r.result !== 'PASS' ? JSON.stringify(r.detail)?.slice(0, 300) : '');
})().catch(e => { console.error(e); fs.writeFileSync(path.join(QA, 'results', 'ui-windows.json'), JSON.stringify(results, null, 1)); for (const r of results) console.log(r.result, '-', r.name); process.exitCode = 1; });
