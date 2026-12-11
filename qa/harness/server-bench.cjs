'use strict';
// Drives the real server.js (run by plain Node or, with --electron, nothing else) against the
// local fake Google API. Prints one JSON report. Usage: node server-bench.cjs [scenario,...]
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { makeProfile } = require('./profile.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const QA = path.resolve(__dirname, '..');
const APP_PORT = 3298, G_PORT = 3399;
const base = `http://127.0.0.1:${APP_PORT}`, gbase = `http://127.0.0.1:${G_PORT}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const only = (process.argv[2] || '').split(',').filter(Boolean);
const want = name => !only.length || only.includes(name);
const report = {};

async function call(route, method = 'GET', body, { timeout = 30000, origin } = {}) {
  const t0 = performance.now();
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(base + route, { method, signal: controller.signal,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(origin ? { Origin: origin } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, body: json, ms: +(performance.now() - t0).toFixed(1), bytes: Buffer.byteLength(text) };
  } catch (e) { return { status: 0, error: e.name === 'AbortError' ? `client gave up after ${timeout} ms` : e.message, ms: +(performance.now() - t0).toFixed(1) };
  } finally { clearTimeout(timer); }
}
const g = async (route, body) => (await fetch(gbase + route, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();

async function waitUp(url) { for (let i = 0; i < 100; i++) { try { await fetch(url); return; } catch { await sleep(100); } } throw new Error('not up ' + url); }

function statsSummary(file, from) {
  if (!fs.existsSync(file)) return null;
  const rows = fs.readFileSync(file, 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(r => !from || r.t >= from);
  if (!rows.length) return null;
  const cpu = rows.map(r => r.cpuPct), rss = rows.map(r => r.rssMB);
  return { samples: rows.length, cpuAvg: +(cpu.reduce((a, b) => a + b, 0) / cpu.length).toFixed(1), cpuMax: Math.max(...cpu),
    rssStart: rss[0], rssEnd: rss[rss.length - 1], rssMax: Math.max(...rss) };
}

// Emulates public/overlay.js: fetch results, then wait 4 s (8 s after an error) and repeat.
function poller(id, ms, onResult) {
  let stop = false, count = 0, errors = 0;
  const loop = async () => {
    while (!stop) {
      const r = await call(`/api/overlays/${id}/results`, 'GET', null, { timeout: 600000 });
      count++; if (r.status !== 200) errors++;
      onResult?.(r);
      await sleep(r.status === 200 ? 4000 : 8000);
    }
  };
  const done = loop();
  return { stop: async () => { stop = true; await done; return { count, errors }; } };
}

const FIVE = ['Kael', 'Aria', 'Mira', 'Juno', 'Rook'].map((name, i) => ({ name, aliases: name === 'Kael' ? ['K.'] : [], color: ['#9d85ff', '#ff738b', '#51cfb5', '#ffba69', '#6aa8ff'][i] }));

async function makeOverlay(sheetId, title = 'QA overlay', characters = FIVE, column = 1) {
  const src = await call('/api/sources', 'POST', { url: `https://docs.google.com/spreadsheets/d/${sheetId}/edit#gid=0` });
  const scan = await call(`/api/sources/${src.body.id}/scan`);
  const ov = await call('/api/overlays', 'POST', { sourceId: src.body.id, title, tab: scan.body.tab, column, question: scan.body.columns?.[column]?.name, style: 'bars', background: 'transparent', characters });
  return { src, scan, ov, id: ov.body.id, sourceId: src.body.id };
}

(async () => {
  const profile = makeProfile(path.join(QA, 'profiles', 'server-bench'));
  const statsFile = path.join(profile.root, 'server-stats.jsonl');
  const fake = spawn(process.execPath, [path.join(__dirname, 'fake-google.cjs')], { env: { ...process.env, FAKE_GOOGLE_PORT: String(G_PORT) }, stdio: 'ignore' });
  const serverLog = fs.openSync(path.join(profile.root, 'server.log'), 'w');
  const server = spawn(process.execPath, [path.join(ROOT, 'server.js')], { cwd: ROOT, stdio: ['ignore', serverLog, serverLog], env: { ...process.env,
    PORT: String(APP_PORT), VOTE_OVERLAY_DATA_DIR: profile.data, VOTE_OVERLAY_NO_BROWSER: '1',
    NODE_OPTIONS: `--require "${path.join(__dirname, 'mock-fetch.cjs').replaceAll('\\', '/')}"`, QA_FAKE_GOOGLE: gbase, QA_STATS_FILE: statsFile } });
  try {
    await waitUp(gbase + '/__stats'); await waitUp(base + '/api/state');
    report.state = (await call('/api/state')).body.auth;

    if (want('sizes')) {
      report.sizes = [];
      const cases = [[0, {}], [1, {}], [100, {}], [1000, {}], [10000, {}], [50000, {}], ['10k-distinct', { rows: 10000, profile: 'unique' }], ['10k-600choices', { rows: 10000, profile: 'many', distinct: 600 }]];
      for (const [label, extra] of cases) {
        const n = typeof label === 'number' ? label : extra.rows;
        const id = `qa-size-${label}`;
        await g('/__sheet', { id, title: `QA ${label} (Responses)`, tabs: { 'Form Responses 1': { rows: n, seed: 5, variants: true, blanks: 0.02, unicode: true, ...extra } } });
        await g('/__reset-stats');
        const src = await call('/api/sources', 'POST', { url: `https://docs.google.com/spreadsheets/d/${id}/edit` });
        const scan = await call(`/api/sources/${src.body.id}/scan`);
        const ov = await call('/api/overlays', 'POST', { sourceId: src.body.id, title: `Size ${label}`, tab: 'Form Responses 1', column: 1, question: 'Favourite character?', style: 'bars', background: 'transparent', characters: FIVE });
        const warm = await call(`/api/overlays/${ov.body.id}/results`);
        await sleep(4700);
        const cold = await call(`/api/overlays/${ov.body.id}/results`);
        const gs = await g('/__stats');
        const sheetBytes = gs.log.filter(l => l.type === 'values').map(l => l.bytes);
        report.sizes.push({ rows: label, connectMs: src.ms, scanMs: scan.ms, scanBytes: scan.bytes, responseCount: scan.body.responseCount,
          answersListed: scan.body.columns?.[1]?.answers?.length, resultsWarmMs: warm.ms, resultsColdMs: cold.ms, resultsBytes: cold.bytes,
          total: cold.body.total, shown: cold.body.characters?.length, unmatched: cold.body.unmatched?.length,
          googleCalls: gs.byType, sheetDownloadBytes: sheetBytes[sheetBytes.length - 1] });
      }
    }

    if (want('polling')) {
      await g('/__sheet', { id: 'qa-poll', title: 'QA Poll (Responses)', tabs: { 'Form Responses 1': { rows: 10000, seed: 9 } } });
      const ids = [];
      for (let i = 0; i < 6; i++) ids.push((await makeOverlay('qa-poll', `Poll ${i}`)).id);
      report.polling = [];
      for (const k of [1, 2, 3, 6]) {
        await sleep(5000); await g('/__reset-stats'); const from = Date.now();
        const ps = ids.slice(0, k).map(id => poller(id));
        await sleep(60000);
        const counts = await Promise.all(ps.map(p => p.stop()));
        const gs = await g('/__stats');
        report.polling.push({ overlays: k, seconds: 60, appPolls: counts.reduce((a, b) => a + b.count, 0),
          googleValueCalls: gs.byType.values || 0, googleCallsPerMin: +((gs.byType.values || 0) * 60000 / gs.now).toFixed(1),
          googleMB: +(gs.bytesOut / 1048576).toFixed(2), maxConcurrentGoogle: gs.maxInFlight, server: statsSummary(statsFile, from) });
      }
      report.pollIds = ids;
    }

    if (want('slow')) {
      await g('/__sheet', { id: 'qa-slow', title: 'QA Slow', tabs: { 'Form Responses 1': { rows: 10000, seed: 3 } } });
      const ids = []; for (let i = 0; i < 3; i++) ids.push((await makeOverlay('qa-slow', `Slow ${i}`)).id);
      report.slow = [];
      for (const latencyMs of [6000, 12000]) {
        await sleep(5000); await g('/__mode', { mode: 'slow', latencyMs }); await g('/__reset-stats');
        const durations = [];
        const ps = ids.map(id => poller(id, 4000, r => durations.push(r.ms)));
        await sleep(45000);
        const counts = await Promise.all(ps.map(p => p.stop()));
        const gs = await g('/__stats');
        report.slow.push({ latencyMs, overlays: 3, appPolls: counts.reduce((a, b) => a + b.count, 0), googleValueCalls: gs.byType.values, maxConcurrentGoogle: gs.maxInFlight,
          resultMsMin: Math.min(...durations), resultMsMax: Math.max(...durations) });
        await g('/__mode', { mode: 'ok', latencyMs: 0 });
      }
    }

    if (want('errors')) {
      // Each case uses its own Sheet so a remembered (backed-off) error from one case
      // can't leak into the next.
      let n = 0;
      const fresh = async (rows = 50) => { const id = `qa-err-${n++}`; await g('/__sheet', { id, title: 'QA Errors', tabs: { 'Form Responses 1': { rows, seed: 2 } } }); const made = { sheet: id, ...(await makeOverlay(id, 'Errors')) }; await sleep(16000); return made; }; // wait out the shared refresh window
      const untilOk = async (id, limit = 45000) => { const t = Date.now(); for (;;) { const r = await call(`/api/overlays/${id}/results`); if (r.status === 200 || Date.now() - t > limit) return { status: r.status, total: r.body?.total, afterMs: Date.now() - t }; await sleep(500); } };
      report.errors = {};
      for (const mode of ['403', '404', '429', '500', 'reset']) {
        const o = await fresh(); await g('/__mode', { mode });
        const r = await call(`/api/overlays/${o.id}/results`);
        const again = await call(`/api/overlays/${o.id}/results`);
        const st = await g('/__stats');
        await g('/__mode', { mode: 'ok' });
        report.errors[mode] = { status: r.status, message: r.body?.error || r.error, ms: r.ms, immediateRepeatServedFromMemory: again.body?.error === r.body?.error, recovery: await untilOk(o.id) };
      }
      { const o = await fresh(); await g('/__mode', { mode: 'hang' });
        const hung = await call(`/api/overlays/${o.id}/results`, 'GET', null, { timeout: 20000 });
        const gsHang = await g('/__stats'); await g('/__mode', { mode: 'ok' });
        report.errors.hang = { clientResult: hung.error || hung.status, message: hung.body?.error, ms: hung.ms, googleInFlight: gsHang.inFlight, recovery: await untilOk(o.id) }; }
      { const o = await fresh();
        await g('/__rename-tab', { id: o.sheet, from: 'Form Responses 1', to: 'Renamed tab' });
        const renamed = await call(`/api/overlays/${o.id}/results`);
        report.errors.tabRenamed = { status: renamed.status, message: renamed.body?.error }; }
      { const o = await fresh();
        await g('/__header', { id: o.sheet, tab: 'Form Responses 1', header: ['Timestamp', 'NEW question inserted', 'Favourite character?'] });
        const moved = await call(`/api/overlays/${o.id}/results`);
        report.errors.columnMoved = { status: moved.status, total: moved.body?.total, note: 'overlay keeps column index 1 regardless of header text' }; }
      report.errors.badUrls = {};
      for (const url of ['not a url', 'https://example.com/spreadsheets/d/abc', 'https://docs.google.com/forms/d/abc/edit', 'https://docs.google.com/spreadsheets/d/does-not-exist/edit']) {
        const r = await call('/api/sources', 'POST', { url }); report.errors.badUrls[url] = { status: r.status, message: r.body?.error };
      }
      { const o = await fresh(); await g('/__mode', { mode: '401' });
        const unauth = await call(`/api/overlays/${o.id}/results`);
        await g('/__mode', { mode: 'ok' });
        report.errors.accessToken401 = { status: unauth.status, message: unauth.body?.error, recovery: await untilOk(o.id), tokenRefreshes: (await g('/__stats')).byType.token }; }
      { const o = await fresh(); await g('/__mode', { mode: '401', tokenMode: 'invalid_grant' });
        await call(`/api/overlays/${o.id}/results`); // access token rejected -> refresh attempted next time
        await g('/__mode', { mode: 'ok' }); await sleep(5500);
        const revoked = await call(`/api/overlays/${o.id}/results`);
        const state = await call('/api/state');
        report.errors.revoked = { status: revoked.status, message: revoked.body?.error, stillShownSignedIn: state.body.auth.signedIn }; }
      await g('/__mode', { mode: 'ok', tokenMode: 'ok', tokenTtl: 0 });
    }

    if (want('backoff')) {
      await g('/__sheet', { id: 'qa-backoff', title: 'Backoff', tabs: { 'Form Responses 1': { rows: 10000, seed: 3 } } });
      const ids = []; for (let i = 0; i < 6; i++) ids.push((await makeOverlay('qa-backoff', `Backoff ${i}`)).id);
      let lastOk = 0; const ps = [];
      for (const id of ids) { ps.push(poller(id, 4000, r => { if (r.status === 200) lastOk = Date.now(); })); await sleep(700); }
      report.backoff = [];
      for (const mode of ['ok', 'reset', '500', '429']) {
        await g('/__mode', { mode }); await g('/__reset-stats');
        await sleep(60000);
        const st = await g('/__stats');
        const row = { mode, overlays: 6, googleAttemptsPerMin: st.byType.values || 0 };
        if (mode !== 'ok') { await g('/__mode', { mode: 'ok' }); const t = Date.now(); while (lastOk < t && Date.now() - t < 90000) await sleep(100); row.recoveredAfterMs = lastOk >= t ? lastOk - t : 'not within 90 s'; await sleep(10000); }
        report.backoff.push(row);
      }
      await Promise.all(ps.map(p => p.stop()));
    }

    if (want('multisheet')) {
      const ids = [];
      for (let i = 0; i < 6; i++) { await g('/__sheet', { id: `qa-multi-${i}`, title: `Multi ${i}`, tabs: { 'Form Responses 1': { rows: 2000, seed: i } } }); ids.push((await makeOverlay(`qa-multi-${i}`, `Multi ${i}`)).id); }
      report.multisheet = [];
      for (const k of [1, 3, 6]) {
        await sleep(31000); await g('/__reset-stats');
        const ps = ids.slice(0, k).map(id => poller(id));
        await sleep(60000);
        const counts = await Promise.all(ps.map(p => p.stop()));
        const gs = await g('/__stats');
        report.multisheet.push({ distinctSheets: k, appPolls: counts.reduce((a, b) => a + b.count, 0), googleReadsPerMin: +((gs.byType.values || 0) * 60000 / gs.now).toFixed(1) });
      }
    }

    if (want('race')) {
      await g('/__sheet', { id: 'qa-race', title: 'QA Race', tabs: { 'Form Responses 1': { rows: 20, seed: 4 } } });
      const a = await makeOverlay('qa-race', 'Race A'), b = await makeOverlay('qa-race', 'Race B');
      const slowPut = (id, body, delay) => new Promise(resolve => {
        const text = JSON.stringify(body);
        const req = http.request(`${base}/api/overlays/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text) } }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
        req.flushHeaders(); setTimeout(() => req.end(text), delay);
      });
      const A = (await call('/api/state')).body.overlays.find(o => o.id === a.id), B = (await call('/api/state')).body.overlays.find(o => o.id === b.id);
      const codes = await Promise.all([slowPut(a.id, { ...A, title: 'Race A edited' }, 400), slowPut(b.id, { ...B, title: 'Race B edited' }, 50)]);
      const after = (await call('/api/state')).body.overlays;
      report.race = { putStatus: codes, aTitle: after.find(o => o.id === a.id).title, bTitle: after.find(o => o.id === b.id).title };
      // same overlay, rapid sequential autosaves keep the last value
      for (let i = 0; i < 30; i++) await call(`/api/overlays/${a.id}`, 'PUT', { ...A, title: `Rapid ${i}` });
      report.race.rapidLast = (await call('/api/state')).body.overlays.find(o => o.id === a.id).title;
    }

    if (want('csv')) {
      report.csv = [];
      for (const n of [10000, 20000, 50000]) {
        const rows = ['Timestamp,Favourite character?,Note'];
        for (let i = 0; i < n; i++) rows.push(`2026-12-11 10:00:${i % 60},${['Kael', '"Aria, the Bright"', 'Mira', '', 'Zoë 🐉'][i % 5]},"note ""${i}"""`);
        const text = rows.join('\r\n');
        const r = await call('/api/csv', 'POST', { name: `qa-${n}.csv`, text });
        const entry = { rows: n, chars: text.length, status: r.status, ms: r.ms, message: r.body?.error };
        if (r.status === 201) {
          const scan = await call(`/api/sources/${r.body.id}/scan`);
          const ov = await call('/api/overlays', 'POST', { sourceId: r.body.id, title: `CSV ${n}`, tab: 'CSV responses', column: 1, question: 'Favourite character?', style: 'cards', background: 'leader', characters: [{ name: 'Kael' }, { name: 'Aria, the Bright' }, { name: 'Mira' }, { name: 'Zoë 🐉' }] });
          const res = await call(`/api/overlays/${ov.body.id}/results`);
          const stateCall = await call('/api/state');
          Object.assign(entry, { scanMs: scan.ms, resultsMs: res.ms, total: res.body.total, votes: res.body.characters.map(c => [c.name, c.votes]),
            stateMs: stateCall.ms, projectsJsonKB: Math.round(fs.statSync(path.join(profile.data, 'projects.json')).size / 1024) });
        }
        report.csv.push(entry);
      }
    }

    if (want('security')) {
      report.security = {
        foreignOriginPost: (await call('/api/csv', 'POST', { name: 'x', text: 'a,b\n1,2' }, { origin: 'https://evil.example' })).status,
        badHost: await new Promise(resolve => http.get({ host: '127.0.0.1', port: APP_PORT, path: '/api/state', headers: { Host: 'attacker.example:3298' } }, res => { res.resume(); resolve(res.statusCode); }).on('error', () => resolve('error'))),
        pathTraversal: (await call('/assets/..%2Fserver.js')).status,
        imageNotImage: (await call('/api/images', 'POST', { data: Buffer.from('<svg/>').toString('base64') })).body.error
      };
    }
    report.serverOverall = statsSummary(statsFile);
    report.serverStderr = fs.readFileSync(path.join(profile.root, 'server.log'), 'utf8').split('\n').filter(l => /^\w*Error/.test(l)).slice(0, 15);
  } finally { server.kill(); fake.kill(); }
  console.log(JSON.stringify(report, null, 1));
})();
