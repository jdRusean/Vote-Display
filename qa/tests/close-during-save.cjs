// Closes / kills the packaged app right after an edit, then reopens the same profile.
const { execFileSync, execSync } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path');
const { connect, targets } = require('../harness/cdp.cjs'); const { windows } = require('../harness/win.cjs');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const P = path.resolve('profiles/app2'), DB = P + '/data/projects.json';
const id = fs.readFileSync('results/overlay-a.txt', 'utf8');
const results = []; const record = (name, ok, detail) => { results.push({ name, result: ok ? 'PASS' : 'FAIL', detail }); console.log(`${ok ? 'PASS' : 'FAIL'} - ${name}`, detail ? JSON.stringify(detail) : ''); };
const qaPid = () => execFileSync('powershell.exe', ['-NoProfile', '-Command', "(Get-CimInstance Win32_Process -Filter \"Name='Vote Stream Studio.exe'\" | ? { $_.CommandLine -like '*remote-debugging-port=9333*' -and $_.CommandLine -notlike '*--type=*' }).ProcessId"]).toString().trim();
const launch = async () => { execSync('node harness/launch-app.cjs app2 --keep'); for (let i = 0; i < 40; i++) { await sleep(500); if ((await targets().catch(() => [])).some(t => t.url.endsWith(':3297/'))) break; } await sleep(1500); };
const waitExit = async pid => { for (let i = 0; i < 40; i++) { await sleep(250); try { process.kill(+pid, 0); } catch { return true; } } return false; };
const titleOnDisk = () => JSON.parse(fs.readFileSync(DB, 'utf8')).overlays.find(o => o.id === id).title;
async function editTitle(main, text) {
  if (await main.eval(`!!document.querySelector('.tour-layer')`)) { await main.click('[data-tour-action="skip"]'); await sleep(600); }
  await main.eval(`document.querySelector('[data-overlay-edit="${id}"]').click()`); await main.waitFor(`app.selected === ${JSON.stringify(id)}`); await sleep(400);
  await main.eval(`(() => { const f = document.getElementById('overlayTitle'); f.focus(); f.select(); })()`);
  await main.type(text);
}
(async () => {
  let main = await connect('main');
  // A: user closes the window (X) 100 ms after typing
  await editTitle(main, 'Closed right after typing');
  const hwnd = windows().find(w => w.app && w.title === 'Vote Stream Studio').hwnd; let pid = qaPid();
  await sleep(100);
  execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -Name W -Namespace Q -MemberDefinition '[DllImport("user32.dll")] public static extern bool PostMessage(System.IntPtr h,uint m,System.IntPtr w,System.IntPtr l);'; [void][Q.W]::PostMessage([System.IntPtr]${hwnd},0x10,[System.IntPtr]::Zero,[System.IntPtr]::Zero)`]);
  main.close();
  const exited = await waitExit(pid);
  record('Closing Studio with the window X quits the app (and its overlay windows)', exited, null);
  const tA = titleOnDisk();
  record('An edit made 0.1 s before closing the window is saved', tA === 'Closed right after typing', { onDisk: tA });
  // B: edit, wait for the save to be in flight, then force-kill (power loss / crash)
  await launch(); main = await connect('main');
  await editTitle(main, 'Killed during save');
  await sleep(360); pid = qaPid();
  execSync(`taskkill /PID ${pid} /T /F`);
  await waitExit(pid); await sleep(500);
  let parsed = true, tB; try { tB = titleOnDisk(); } catch (e) { parsed = false; tB = String(e); }
  const leftovers = fs.readdirSync(P + '/data').filter(f => f.includes('.tmp'));
  record('Force-killing the app during a save leaves projects.json readable', parsed, { onDisk: tB, leftoverTempFiles: leftovers });
  // C: reopen
  await launch(); main = await connect('main');
  const state = await main.eval(`(async () => ({ tour: !!document.querySelector('.tour-layer'), overlays: document.querySelectorAll('[data-overlay-edit]').length, theme: document.documentElement.dataset.theme, title: (await fetch('/api/state').then(r => r.json())).overlays.find(o => o.id === ${JSON.stringify(id)}).title }))()`);
  record('After reopening, overlays, theme and the last saved title are all there', state.overlays >= 3 && state.title === tB, state);
  // "Don't show today" persisted across a restart?
  if (state.tour) {
    await main.eval(`document.getElementById('tourToday').click()`); await sleep(300);
    main.close(); pid = qaPid(); execSync(`taskkill /PID ${pid} /T`); await waitExit(pid);
    await launch(); main = await connect('main');
    const again = await main.eval(`!!document.querySelector('.tour-layer')`);
    record('“Don’t show today” keeps the tutorial hidden after restarting', !again, { tutorialShown: again });
  }
  main.close();
  fs.writeFileSync('results/ui-close-save.json', JSON.stringify(results, null, 1));
})().catch(e => { console.error(e); process.exitCode = 1; });
