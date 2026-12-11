'use strict';
// Narrows down which action leaves a floating overlay unable to pin.
const { connect } = require('../harness/cdp.cjs');
const { windows } = require('../harness/win.cjs');
const { execFileSync } = require('node:child_process');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const id = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'results', 'overlay-a.txt'), 'utf8');
const ov = () => windows().find(w => w.app && w.title !== 'Vote Stream Studio');
const showWindow = (hwnd, cmd) => execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -Name W -Namespace Q -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr h, int c);'; [Q.W]::ShowWindow([System.IntPtr]${hwnd}, ${cmd})`]);

(async () => {
  const main = await connect('main');
  const cmd = (c, v) => main.eval(`window.voteDesktop.setWindow(${JSON.stringify(id)}, ${JSON.stringify(c)}, ${JSON.stringify(v)}).then(r => r[0])`);
  const fresh = async () => { await main.eval(`window.voteDesktop.setWindow(${JSON.stringify(id)}, 'close').catch(()=>{})`); await sleep(700); await main.eval(`window.voteDesktop.openOverlay(${JSON.stringify(id)})`); await sleep(1500); };
  const pinTest = async label => { const r = await cmd('alwaysOnTop', true); await sleep(500); const n = ov().topmost; await cmd('alwaysOnTop', false); await sleep(300); console.log(`${label}: reported=${r.alwaysOnTop} native=${n}`); return n; };
  const steps = {
    'fresh window': async () => {},
    'after open-again (show+focus)': async () => { await main.eval(`window.voteDesktop.openOverlay(${JSON.stringify(id)})`); await sleep(500); },
    'after size cycle x3': async () => { for (let i = 0; i < 3; i++) { await cmd('size', ['wide', 'small', 'medium'][i]); await sleep(300); } },
    'after click-through on/off': async () => { await cmd('locked', true); await sleep(300); await cmd('locked', false); await sleep(300); },
    'after Ctrl+Alt+O recovery path': async () => { await cmd('locked', true); await sleep(300); execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('^%o')`]); await sleep(800); },
    'after minimize + dialog Show': async () => { showWindow(ov().hwnd, 6); await sleep(600); await cmd('focus'); await sleep(800); },
    'after minimize + restore by Windows': async () => { showWindow(ov().hwnd, 6); await sleep(600); showWindow(ov().hwnd, 9); await sleep(800); },
    'after pin while minimized': async () => { showWindow(ov().hwnd, 6); await sleep(600); const r = await cmd('alwaysOnTop', true); console.log('   pin while minimized reported', r.alwaysOnTop, 'native', ov().topmost); await cmd('alwaysOnTop', false); showWindow(ov().hwnd, 9); await sleep(800); }
  };
  for (const [label, action] of Object.entries(steps)) { await fresh(); await action(); await pinTest(label); }
  // cumulative: does the state persist once broken?
  main.close();
})().catch(e => { console.error(e); process.exitCode = 1; });
