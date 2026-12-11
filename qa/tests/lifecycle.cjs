// Second copy with the same profile, a second profile on an occupied port, minimum Studio size.
const { spawn, execFileSync } = require('node:child_process');
const path = require('node:path'), fs = require('node:fs');
const { connect } = require('../harness/cdp.cjs'); const { windows } = require('../harness/win.cjs');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = []; const record = (name, ok, detail) => { results.push({ name, result: ok ? 'PASS' : 'FAIL', detail }); console.log(`${ok ? 'PASS' : 'FAIL'} - ${name}`, detail ? JSON.stringify(detail) : ''); };
const exeCount = () => +execFileSync('powershell.exe', ['-NoProfile', '-Command', "(Get-CimInstance Win32_Process -Filter \"Name='Vote Stream Studio.exe'\" | ? { $_.CommandLine -like '*--type=*' -eq $false }).Count"]).toString().trim();
const topWindows = () => execFileSync('powershell.exe', ['-NoProfile', '-Command', "Get-Process 'Vote Stream Studio' | ? MainWindowTitle | % { \"$($_.Id)|$($_.MainWindowTitle)\" }"]).toString().trim().split(/\r?\n/);
(async () => {
  const before = exeCount();
  // 1. same profile again: should hand over to the running copy and exit
  const env = { ...process.env, VOTE_OVERLAY_USER_DATA_DIR: path.resolve('profiles/app2/userData'), VOTE_OVERLAY_DATA_DIR: path.resolve('profiles/app2/data'), PORT: '3297' };
  const exe = path.resolve('../dist/desktop/Vote Stream Studio-win32-x64/Vote Stream Studio.exe');
  const t0 = Date.now(); const dup = spawn(exe, [], { env, stdio: 'ignore' });
  const code = await new Promise(r => { dup.on('exit', c => r(c)); setTimeout(() => r('still running'), 15000); });
  await sleep(800);
  const main = windows().find(w => w.app && w.title === 'Vote Stream Studio');
  record('Starting a second copy with the same profile exits and brings the running Studio forward', code === 0 && exeCount() === before && main.foreground, { exitCode: code, ms: Date.now() - t0, mainProcesses: [before, exeCount()], studioForeground: main.foreground });
  // 2. different profile, same port 3297 (occupied)
  const p3 = path.resolve('profiles/app3'); fs.mkdirSync(p3 + '/data', { recursive: true }); fs.mkdirSync(p3 + '/userData', { recursive: true });
  const env3 = { ...process.env, VOTE_OVERLAY_USER_DATA_DIR: p3 + '/userData', VOTE_OVERLAY_DATA_DIR: p3 + '/data', PORT: '3297' };
  const other = spawn(exe, [], { env: env3, stdio: 'ignore' });
  await sleep(6000);
  const tops = topWindows();
  const dialog = tops.find(t => t.startsWith(other.pid + '|'));
  record('Port already in use shows a clear error dialog instead of crashing', !!dialog && /could not start/i.test(dialog), { windows: tops });
  const text = execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -AssemblyName UIAutomationClient; $p=${other.pid}; $c=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ProcessIdProperty,$p); $w=[System.Windows.Automation.AutomationElement]::RootElement.FindFirst('Children',$c); if($w){ $w.FindAll('Descendants',[System.Windows.Automation.Condition]::TrueCondition) | % { $_.Current.Name } | ? { $_ } }`]).toString().trim();
  record('…and the dialog explains the port problem', /3297|already|in use|another/i.test(text), { text: text.split(/\r?\n/).slice(0, 6) });
  try { process.kill(other.pid); } catch {}
  await sleep(1000);
  // 3. minimum Studio size
  const m = await connect('main');
  const hwnd = windows().find(w => w.app && w.title === 'Vote Stream Studio').hwnd;
  execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -Name W -Namespace Q -MemberDefinition '[DllImport("user32.dll")] public static extern bool MoveWindow(System.IntPtr h,int x,int y,int w,int hh,bool r);'; [void][Q.W]::MoveWindow([System.IntPtr]${hwnd},100,60,600,400,$true)`]);
  await sleep(800);
  const small = windows().find(w => w.hwnd === hwnd);
  const layout = await m.eval(`(() => ({ vw: innerWidth, vh: innerHeight, scrollW: document.documentElement.scrollWidth, overflowX: document.documentElement.scrollWidth > innerWidth + 1,
     clipped: [...document.querySelectorAll('button, a, input, select')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1); }).map(e => e.textContent.trim().slice(0, 20) || e.id).slice(0, 8) }))()`);
  await m.shot('results/shots/studio-min-size.png');
  record('Studio cannot be made smaller than 940×680', small.w >= 940 && small.h >= 680, { requested: '600×400', got: `${small.w}×${small.h}` });
  record('At minimum size nothing is cut off horizontally', !layout.overflowX && layout.clipped.length === 0, layout);
  execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -Name W -Namespace Q -MemberDefinition '[DllImport("user32.dll")] public static extern bool MoveWindow(System.IntPtr h,int x,int y,int w,int hh,bool r);'; [void][Q.W]::MoveWindow([System.IntPtr]${hwnd},0,0,1920,1040,$true)`]);
  await sleep(800); await m.shot('results/shots/studio-large.png');
  const big = await m.eval(`({ vw: innerWidth, overflowX: document.documentElement.scrollWidth > innerWidth + 1 })`);
  record('At 1920 wide the layout fills without horizontal scrolling', !big.overflowX, big);
  execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -Name W -Namespace Q -MemberDefinition '[DllImport("user32.dll")] public static extern bool MoveWindow(System.IntPtr h,int x,int y,int w,int hh,bool r);'; [void][Q.W]::MoveWindow([System.IntPtr]${hwnd},280,66,1360,900,$true)`]);
  m.close();
  fs.writeFileSync('results/ui-lifecycle.json', JSON.stringify(results, null, 1));
})().catch(e => { console.error(e); process.exitCode = 1; });
