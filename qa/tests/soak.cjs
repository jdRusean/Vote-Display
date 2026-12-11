'use strict';
// Long-running soak of the PACKAGED app (QA profile app2, fake Google via QA proxy).
// 5 floating overlay windows (one visible on top, three covered by it, one minimized) + an
// OBS-style poller + Studio's dashboard. New votes are appended every 30 s and the time
// until each window shows them is measured. A 60 s network outage is injected mid-run.
// Usage: node tests/soak.cjs <minutes>
const { execFileSync } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const { connect, targets } = require('../harness/cdp.cjs');
const { windows } = require('../harness/win.cjs');
const MIN = +(process.argv[2] || 30);
const QA = path.resolve(__dirname, '..'), OUT = path.join(QA, 'results');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fake = (p, body) => new Promise((resolve, reject) => {
  const data = body ? JSON.stringify(body) : null;
  const req = http.request({ host: '127.0.0.1', port: 3398, path: p, method: data ? 'POST' : 'GET', headers: data ? { 'content-type': 'application/json' } : {} }, res => { let s = ''; res.on('data', d => s += d); res.on('end', () => resolve(JSON.parse(s))); });
  req.on('error', reject); if (data) req.write(data); req.end();
});
const ps = cmd => execFileSync('powershell.exe', ['-NoProfile', '-Command', cmd]).toString().trim();
const mainPid = () => +ps("(Get-CimInstance Win32_Process -Filter \"Name='Vote Stream Studio.exe'\" | ? { $_.CommandLine -like '*remote-debugging-port=9333*' -and $_.CommandLine -notlike '*--type=*' }).ProcessId");
const log = fs.createWriteStream(path.join(OUT, 'soak.jsonl'));
const emit = o => { o.t = +((Date.now() - T0) / 60000).toFixed(2); log.write(JSON.stringify(o) + '\n'); };
let T0 = Date.now();

(async () => {
  const main = await connect('main');
  const api = (p, method = 'GET', body) => main.eval(`fetch(${JSON.stringify(p)}, { method: ${JSON.stringify(method)}, headers: { 'content-type': 'application/json' }, body: ${body ? JSON.stringify(JSON.stringify(body)) : 'undefined'} }).then(r => r.json())`);
  // ---- setup
  await fake('/__mode', { mode: 'ok', latencyMs: 0, tokenMode: 'ok' });
  if (await main.eval(`!!document.querySelector('.tour-layer')`)) { await main.click('[data-tour-action="skip"]'); await sleep(600); }
  await fake('/__sheet', { id: 'qa-soak2', title: 'QA Soak Second', tabs: { 'Form Responses 1': { rows: 10000, seed: 7 } } });
  const state = await api('/api/state');
  const sheet1 = state.sources.find(s => s.type === 'sheet'), csv = state.sources.find(s => s.type === 'csv');
  const base = state.overlays.find(o => o.sourceId === sheet1.id && o.column === 1);
  const want = ['Soak duplicate (same Sheet, same question)', 'Soak second Sheet', 'Soak CSV'];
  for (const o of state.overlays.filter(o => want.includes(o.title))) await api(`/api/overlays/${o.id}`, 'DELETE');
  const dup = await api('/api/overlays', 'POST', { sourceId: sheet1.id, title: want[0], tab: base.tab, column: 1, question: base.question, style: 'bars', background: 'transparent', characters: base.characters.map(({ name, aliases, color }) => ({ name, aliases, color })) });
  const src2 = await api('/api/sources', 'POST', { url: 'https://docs.google.com/spreadsheets/d/qa-soak2/edit' });
  const scan2 = await api(`/api/sources/${src2.id}/scan`);
  if (!scan2.columns) throw new Error('scan of second Sheet failed: ' + JSON.stringify(scan2));
  const ov2 = await api('/api/overlays', 'POST', { sourceId: src2.id, title: want[1], tab: scan2.tab, column: 1, question: scan2.columns[1].name, style: 'cards', background: 'leader', characters: ['Kael', 'Aria', 'Mira', 'Juno', 'Rook'].map(name => ({ name })) });
  const scanC = await api(`/api/sources/${csv.id}/scan`);
  const ovC = await api('/api/overlays', 'POST', { sourceId: csv.id, title: want[2], tab: scanC.tab, column: 1, question: scanC.columns[1]?.name || 'CSV', style: 'bars', background: 'transparent', characters: [{ name: 'Aria' }, { name: 'Kael' }] });
  const ids = { visible: base.id, minimized: dup.id, coveredCol2: state.overlays.find(o => o.column === 2).id, coveredSheet2: ov2.id, coveredCsv: ovC.id };
  const hwndOf = {};
  for (const id of Object.values(ids).reverse()) {
    const before = new Set(windows().filter(w => w.app).map(w => w.hwnd));
    await main.eval(`window.voteDesktop.openOverlay(${JSON.stringify(id)})`); await sleep(1500);
    hwndOf[id] = windows().find(w => w.app && !before.has(w.hwnd))?.hwnd;
  }
  ps(`Add-Type -Name W -Namespace Q -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr h, int c);'; [void][Q.W]::ShowWindow([System.IntPtr]${hwndOf[ids.minimized]}, 6)`);
  await main.eval(`window.voteDesktop.openOverlay(${JSON.stringify(ids.visible)})`); await sleep(800);
  // Studio shows the dashboard (it polls stats too)
  await main.eval(`document.querySelector('[data-action="home"]')?.click()`);
  const pages = {};
  for (const [k, id] of Object.entries(ids)) pages[k] = await connect(t => t.url.includes(`id=${id}&desktop=1`));
  const winState = windows().filter(w => w.app).map(w => ({ title: w.title, z: w.z, minimized: w.minimized, x: w.x, y: w.y }));
  emit({ type: 'setup', ids, windows: winState, overlaysOpen: (await main.eval(`window.voteDesktop.getInfo()`)).windows.length });
  // OBS-style browser-source client polling the same overlay every 4 s (no Origin header)
  let obsPolls = 0, obsErrors = 0, obsStop = false;
  (async () => { while (!obsStop) { await new Promise(res => http.get({ host: '127.0.0.1', port: 3297, path: `/api/overlays/${ids.visible}/results` }, r => { r.resume(); r.on('end', () => { obsPolls++; if (r.statusCode !== 200) obsErrors++; res(); }); }).on('error', () => { obsErrors++; res(); })); await sleep(4000); } })();

  // ---- run
  await fake('/__reset-stats'); T0 = Date.now();
  const pid = mainPid();
  let lastCpu = null, lastStats = await fake('/__stats'), appended = 0;
  const outageAt = MIN * 0.6, outageLen = 1;
  let outage = 'before';
  const end = T0 + MIN * 60000;
  let nextSample = Date.now(), nextVote = Date.now() + 20000, nextGoogle = Date.now() + 60000;
  while (Date.now() < end) {
    const tMin = (Date.now() - T0) / 60000;
    if (outage === 'before' && tMin >= outageAt) { await fake('/__mode', { mode: 'reset' }); outage = 'during'; emit({ type: 'outage-start' }); }
    if (outage === 'during' && tMin >= outageAt + 0.5) {
      const shown = {}; for (const [k, p] of Object.entries(pages)) shown[k] = await p.eval(`[document.getElementById('connection').textContent, document.getElementById('total').textContent, document.querySelectorAll('.bar-row, .vote-card, .vote-row').length]`).catch(e => String(e));
      const studio = await main.eval(`fetch('/api/overlays/${ids.visible}/results').then(r => r.json().then(j => [r.status, j.error]))`);
      emit({ type: 'outage-view', overlays: shown, studioResultsApi: studio }); outage = 'viewed';
    }
    if (outage === 'viewed' && tMin >= outageAt + outageLen) {
      await fake('/__mode', { mode: 'ok' }); outage = 'after'; const t = Date.now(), back = {};
      while (Date.now() - t < 30000 && Object.keys(back).length < 4) {
        for (const k of ['visible', 'minimized', 'coveredCol2', 'coveredSheet2']) if (!(k in back) && /LIVE/.test(await pages[k].eval(`document.getElementById('connection').textContent`))) back[k] = Date.now() - t;
        await sleep(200);
      }
      emit({ type: 'outage-end', recoveredMs: back });
    }
    if (Date.now() >= nextSample) {
      nextSample += 15000;
      const raw = ps(`$ids = @(${pid}) + @((Get-CimInstance Win32_Process -Filter "ParentProcessId=${pid}").ProcessId); Get-Process -Id $ids -ErrorAction SilentlyContinue | % { "$($_.Id),$($_.WorkingSet64),$($_.PrivateMemorySize64),$($_.TotalProcessorTime.TotalMilliseconds),$($_.HandleCount)" }`);
      const procs = raw.split(/\r?\n/).filter(Boolean).map(l => l.split(',').map(Number));
      const ws = procs.reduce((a, p) => a + p[1], 0), priv = procs.reduce((a, p) => a + p[2], 0), cpu = procs.reduce((a, p) => a + p[3], 0), handles = procs.reduce((a, p) => a + p[4], 0);
      const mainProc = procs.find(p => p[0] === pid);
      const now = Date.now();
      const cpuPct = lastCpu ? +((cpu - lastCpu.cpu) / (now - lastCpu.at) / require('node:os').cpus().length * 100).toFixed(2) : null;
      lastCpu = { cpu, at: now };
      const t1 = Date.now(); await main.eval('1'); const evalMs = Date.now() - t1;
      const t2 = Date.now(); await main.eval(`fetch('/api/state').then(r => r.text()).then(t => t.length)`); const stateMs = Date.now() - t2;
      const heaps = {}; for (const [k, p] of Object.entries(pages)) heaps[k] = await p.eval(`[Math.round(performance.memory.usedJSHeapSize/1048576*10)/10, document.getElementsByTagName('*').length]`).catch(() => null);
      emit({ type: 'sample', processes: procs.length, wsMB: +(ws / 1048576).toFixed(1), privateMB: +(priv / 1048576).toFixed(1), mainWsMB: +((mainProc?.[1] || 0) / 1048576).toFixed(1), cpuPct, handles, studioEvalMs: evalMs, studioApiStateMs: stateMs, heaps });
    }
    if (Date.now() >= nextVote && outage !== 'during' && outage !== 'viewed') {
      nextVote += 30000;
      const before = {}; for (const [k, p] of Object.entries(pages)) before[k] = +(await p.eval(`document.getElementById('total').textContent`));
      await fake('/__append', { id: 'qa-ui2', tab: 'Form Responses 1', answers: ['Aria', 'Aria', 'K.'] }); appended += 3;
      const t = Date.now(), seen = {};
      while (Date.now() - t < 20000 && Object.keys(seen).length < 2) {
        for (const k of ['visible', 'minimized']) if (!(k in seen)) { const v = +(await pages[k].eval(`document.getElementById('total').textContent`)); if (v >= before[k] + 3) seen[k] = Date.now() - t; }
        await sleep(100);
      }
      const totals = {}; for (const [k, p] of Object.entries(pages)) totals[k] = +(await p.eval(`document.getElementById('total').textContent`));
      emit({ type: 'vote', appendedTotal: appended, latencyMs: seen, totals });
    }
    if (Date.now() >= nextGoogle) {
      nextGoogle += 60000;
      const s = await fake('/__stats');
      emit({ type: 'google-minute', values: (s.byType.values || 0) - (lastStats.byType.values || 0), token: (s.byType.token || 0) - (lastStats.byType.token || 0), metadata: (s.byType.metadata || s.byType.spreadsheet || 0) - (lastStats.byType.metadata || lastStats.byType.spreadsheet || 0), MB: +((s.bytesOut - lastStats.bytesOut) / 1048576).toFixed(2), maxInFlight: s.maxInFlight, obsPolls, obsErrors });
      lastStats = s;
    }
    await sleep(500);
  }
  obsStop = true;
  // ---- final correctness: the visible overlay vs independent count of the fake Sheet
  const rows = (await fake('/__rows', { id: 'qa-ui2', tab: 'Form Responses 1' })).rows;
  const independentTotal = rows.slice(1).filter(r => String(r[1] ?? '').trim()).length;
  const finalTotals = {}; for (const [k, p] of Object.entries(pages)) finalTotals[k] = +(await p.eval(`document.getElementById('total').textContent`));
  emit({ type: 'final', independentTotal, finalTotals, appended, desktopTargets: (await targets()).filter(t => t.url.includes('desktop=1')).length, windowsOpen: (await main.eval(`window.voteDesktop.getInfo()`)).windows.length, appProcessAlive: (() => { try { process.kill(pid, 0); return true; } catch { return false; } })() });
  for (const p of Object.values(pages)) p.close(); main.close(); log.end(); setTimeout(() => process.exit(0), 1000);
})().catch(e => { emit({ type: 'error', error: String(e.stack || e) }); log.end(); fake('/__mode', { mode: 'ok' }).finally(() => setTimeout(() => process.exit(1), 500)); });
// If the app goes away mid-run, record when.
process.on('exit', () => { try { fs.appendFileSync(path.join(OUT, 'soak.jsonl'), JSON.stringify({ type: 'process-exit', t: +((Date.now() - T0) / 60000).toFixed(2) }) + '\n'); } catch {} });
