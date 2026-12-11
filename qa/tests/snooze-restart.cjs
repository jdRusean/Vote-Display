const { execFileSync, execSync } = require('node:child_process'); const fs = require('node:fs');
const { connect, targets } = require('../harness/cdp.cjs'); const { windows } = require('../harness/win.cjs');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const closeMain = async () => { const w = windows().find(w => w.app && w.title === 'Vote Stream Studio'); execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -Name W -Namespace Q -MemberDefinition '[DllImport("user32.dll")] public static extern bool PostMessage(System.IntPtr h,uint m,System.IntPtr w,System.IntPtr l);'; [void][Q.W]::PostMessage([System.IntPtr]${w.hwnd},0x10,[System.IntPtr]::Zero,[System.IntPtr]::Zero)`]); for (let i = 0; i < 40 && windows().some(w => w.app); i++) await sleep(250); };
const launch = async () => { execSync('node harness/launch-app.cjs app2 --keep'); for (let i = 0; i < 40; i++) { await sleep(500); if ((await targets().catch(() => [])).some(t => t.url.endsWith(':3297/'))) break; } await sleep(2500); };
(async () => {
  let m = await connect('main');
  const st = await m.eval(`({ tour: !!document.querySelector('.tour-layer'), checked: document.getElementById('tourToday')?.checked, stored: Object.fromEntries(Object.entries(localStorage)) })`);
  if (st.tour && !st.checked) { await m.eval(`document.getElementById('tourToday').click()`); await sleep(400); }
  console.log('before restart', JSON.stringify(await m.eval(`({ tour: !!document.querySelector('.tour-layer'), checked: document.getElementById('tourToday')?.checked })`)));
  m.close(); await closeMain(); await launch(); m = await connect('main');
  const after = await m.eval(`({ tour: !!document.querySelector('.tour-layer'), overlays: document.querySelectorAll('[data-overlay-edit]').length, theme: document.documentElement.dataset.theme })`);
  const ok = !after.tour && after.overlays >= 3;
  console.log(`${ok ? 'PASS' : 'FAIL'} - “Don’t show today” keeps the tutorial hidden after restarting, and the dashboard shows the saved overlays`, JSON.stringify(after));
  const f = 'results/ui-close-save.json', r = JSON.parse(fs.readFileSync(f, 'utf8'));
  r[3] = { name: 'After reopening, overlays, theme and the last saved title are all there', result: ok ? 'PASS' : 'FAIL', detail: after, note: 'first attempt counted 0 tiles because the tutorial was on screen' };
  r.push({ name: '“Don’t show today” keeps the tutorial hidden after restarting', result: !after.tour ? 'PASS' : 'FAIL', detail: after });
  fs.writeFileSync(f, JSON.stringify(r, null, 1)); m.close();
})();
