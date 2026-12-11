'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

test('CSV setup, question scan and OBS results work end to end', async () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'vote-overlay-'));
  const port = 33000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(port), VOTE_OVERLAY_DATA_DIR: temporary, VOTE_OVERLAY_NO_BROWSER: '1' },
    stdio: 'ignore'
  });
  const base = `http://127.0.0.1:${port}`;
  const call = async (route, method, body) => {
    const response = await fetch(base + route, { method, headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, body: await response.json() };
  };
  try {
    let ready = false;
    for (let i = 0; i < 40; i++) {
      try { await fetch(base + '/api/state'); ready = true; break; }
      catch { await new Promise(resolve => setTimeout(resolve, 100)); }
    }
    assert.ok(ready, 'server started');
    const csv = await call('/api/csv', 'POST', { name: 'sample.csv', text: 'Timestamp,Favourite couple?\n1,Anna and Ben\n2,Cara and Dan\n3,Anna and Ben\n' });
    assert.equal(csv.status, 201);
    const sourceId = csv.body.id;
    const scan = await call(`/api/sources/${sourceId}/scan`, 'GET');
    assert.equal(scan.body.columns[1].name, 'Favourite couple?');
    assert.deepEqual(scan.body.columns[1].answers[0], { name: 'Anna and Ben', votes: 2 });
    const overlay = await call('/api/overlays', 'POST', { sourceId, title: 'Couple vote', tab: 'CSV responses', column: 1,
      question: 'Favourite couple?', style: 'bars', background: 'transparent', characters: [
        { name: 'Anna and Ben', aliases: [], color: '#ff0000' },
        { name: 'Cara and Dan', aliases: [], color: '#00ff00' }
      ] });
    assert.equal(overlay.status, 201);
    const results = await call(`/api/overlays/${overlay.body.id}/results`, 'GET');
    assert.equal(results.body.total, 3);
    assert.equal(results.body.characters[0].votes, 2);
    assert.equal(results.body.live, false);
    assert.deepEqual(results.body.overlay.display,
      { title: true, question: true, total: true, ranks: true, status: true });
    const updated = await call(`/api/overlays/${overlay.body.id}`, 'PUT', {
      ...overlay.body, display: { title: true, question: false, total: false, ranks: true, status: false }
    });
    assert.equal(updated.status, 200);
    const minimal = await call(`/api/overlays/${overlay.body.id}/results`, 'GET');
    assert.deepEqual(minimal.body.overlay.display,
      { title: true, question: false, total: false, ranks: true, status: false });
    assert.deepEqual(minimal.body.overlay.appearance, require('../public/appearance').defaults);
    const custom = await call(`/api/overlays/${overlay.body.id}`, 'PUT', {
      ...updated.body, appearance: {containerColor:'#ffffff',textColor:'#222222',enlargeLeader:false}
    });
    assert.equal(custom.status,200);
    const customResults = await call(`/api/overlays/${overlay.body.id}/results`, 'GET');
    assert.deepEqual(customResults.body.overlay.appearance,
      {containerColor:'#ffffff',textColor:'#222222',enlargeLeader:false});
    const partial = await call(`/api/overlays/${overlay.body.id}`, 'PUT', {title:'Renamed'});
    assert.deepEqual(partial.body.appearance,customResults.body.overlay.appearance);
    const page = await fetch(base + `/overlay?id=${overlay.body.id}`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Vote Stream Overlay/);
    const removed = await call(`/api/overlays/${overlay.body.id}`, 'DELETE');
    assert.equal(removed.status, 200);
    const missing = await call(`/api/overlays/${overlay.body.id}/results`, 'GET');
    assert.equal(missing.status, 404);
  } finally {
    if (child.exitCode === null) {
      const exited = new Promise(resolve => child.once('exit', resolve));
      child.kill();
      await exited;
    }
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});
