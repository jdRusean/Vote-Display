'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { dataDir, read, write } = require('./lib/store');
const google = require('./lib/google');
const { normalize: cleanAppearance } = require('./public/appearance');
const { countVotes, parseCsv, normalize } = require('./lib/votes');

const PORT = Number(process.env.PORT || 3217);
const publicDir = path.join(__dirname, 'public');
const cache = new Map();
const inFlight = new Map();
const recentKeys = new Map();
const failures = new Map();
const id = () => crypto.randomUUID();

function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-src 'self'; object-src 'none'; base-uri 'self'" });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}

function fail(res, error) {
  const code = error.status || 400;
  send(res, code, { error: error.message || 'Unexpected error' });
}

async function json(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new Error('JSON request required');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 8 * 1024 * 1024) throw new Error('Upload is too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

function safeMutation(req) {
  const origin = req.headers.origin;
  if (origin && origin !== `http://127.0.0.1:${PORT}` && origin !== `http://localhost:${PORT}`) {
    throw new Error('This request must come from the local app');
  }
}

function sourceById(db, sourceId) {
  const source = db.sources.find(item => item.id === sourceId);
  if (!source) throw new Error('Data source not found');
  return source;
}

// One Sheet tab is downloaded at most once per refresh window, however many
// overlays or previews poll it. Requests already on their way are shared, so a
// slow Google response never stacks up duplicates. When several different tabs
// are live at once the window grows so all reads together stay near 40 a minute,
// well inside Google's 60-per-minute-per-user Sheets quota.
function refreshWindow(now) {
  for (const [key, seen] of recentKeys) if (now - seen > 30_000) recentKeys.delete(key);
  return Math.max(4500, recentKeys.size * 1500);
}

// After a failed read, every overlay on that tab shares the same error until the
// next attempt is due, instead of each one asking Google again. Errors that never
// reached Google (no internet, timeout) retry on the normal refresh window, so
// results come back within seconds of the connection returning. Errors Google
// itself returned back off from 5 s up to 30 s, and a rate limit waits 30 s.
function backoffFor(error, previous) {
  if (error.code === 'offline' || error.code === 'timeout') return 4500;
  const delay = previous ? Math.min(previous.delay * 2, 30_000) : 5000;
  return error.code === 'rate-limited' ? Math.max(delay, 30_000) : delay;
}

async function sourceRows(source, tab, { userAction = false } = {}) {
  if (source.type === 'csv') return source.rows;
  const key = `${source.id}\n${tab}`, now = Date.now();
  recentKeys.set(key, now);
  const previous = cache.get(key);
  if (previous?.expires > now) return previous.rows;
  if (inFlight.has(key)) return inFlight.get(key);
  const failed = failures.get(key);
  // A click in Studio (scan, choose tab) may retry early, except during a rate limit.
  if (failed?.until > now && (!userAction || failed.error.code === 'rate-limited')) throw failed.error;
  const task = google.rowsForTab(source.sheetId, tab).then(rows => {
    failures.delete(key);
    cache.set(key, { rows, expires: Date.now() + refreshWindow(Date.now()) });
    return rows;
  }, error => {
    const delay = backoffFor(error, failures.get(key));
    failures.set(key, { error, delay, until: Date.now() + delay });
    throw error;
  }).finally(() => inFlight.delete(key));
  inFlight.set(key, task);
  return task;
}

async function sourceScan(source, requestedTab) {
  let tabs;
  if (source.type === 'csv') tabs = ['CSV responses'];
  else {
    const info = await google.describeSpreadsheet(source.sheetId);
    tabs = (info.sheets || []).map(sheet => sheet.properties.title);
  }
  const tab = requestedTab && tabs.includes(requestedTab) ? requestedTab : tabs[0];
  if (!tab) throw new Error('No sheet tabs were found');
  const rows = await sourceRows(source, tab, { userAction: true });
  const headers = (rows[0] || []).map((name, index) => ({ index, name: String(name || `Column ${index + 1}`) }));
  const columns = headers.map(header => {
    const values = new Map();
    for (const row of rows.slice(1)) {
      const answer = String(row[header.index] || '').trim();
      if (answer) values.set(answer, (values.get(answer) || 0) + 1);
    }
    return { ...header, answers: [...values].sort((a, b) => b[1] - a[1]).slice(0, 100)
      .map(([name, votes]) => ({ name, votes })) };
  });
  return { tabs, tab, columns, responseCount: Math.max(0, rows.length - 1), live: source.type === 'sheet' };
}

function publicSource(source) {
  const { rows, ...safe } = source;
  return safe;
}

function imageType(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (bytes.toString('ascii', 0, 6) === 'GIF89a' || bytes.toString('ascii', 0, 6) === 'GIF87a') return 'gif';
  throw new Error('Use a PNG, JPEG, WebP, or GIF image');
}

function cleanCharacters(items) {
  if (!Array.isArray(items) || items.length > 200) throw new Error('Invalid character list');
  const seen = new Set();
  const answers = new Map();
  return items.map(item => {
    const name = String(item.name || '').trim().slice(0, 100);
    if (!name) throw new Error('Every character needs a name');
    const cid = /^[0-9a-f-]{36}$/.test(item.id || '') ? item.id : id();
    if (seen.has(cid)) throw new Error('Duplicate character ID');
    seen.add(cid);
    const aliases = Array.isArray(item.aliases)
      ? item.aliases.map(value => String(value).trim().slice(0, 100)).filter(Boolean).slice(0, 30) : [];
    for (const answer of [name, ...aliases]) {
      const key = normalize(answer);
      if (answers.has(key) && answers.get(key) !== cid) throw new Error(`The answer “${answer}” is assigned to more than one character`);
      answers.set(key, cid);
    }
    return { id: cid, name, aliases: Array.isArray(item.aliases)
      ? aliases : [],
      image: /^\/images\/[0-9a-f-]+\.(png|jpg|webp|gif)$/.test(item.image || '') ? item.image : null,
      color: /^#[0-9a-fA-F]{6}$/.test(item.color || '') ? item.color : '#7c6cff',
      hidden: Boolean(item.hidden) };
  });
}

const defaultDisplay = { title: true, question: true, total: true, ranks: true, status: true };

function cleanDisplay(value) {
  const input = value && typeof value === 'object' ? value : {};
  return Object.fromEntries(Object.entries(defaultDisplay).map(([key, fallback]) =>
    [key, typeof input[key] === 'boolean' ? input[key] : fallback]));
}

function saveOverlay(db, input, existing) {
  const source = sourceById(db, input.sourceId || existing?.sourceId);
  const tab = String(input.tab || existing?.tab || '').slice(0, 200);
  if (source.type === 'csv' && tab !== 'CSV responses') throw new Error('Invalid CSV tab');
  const column = Number(input.column ?? existing?.column);
  if (!Number.isInteger(column) || column < 0 || column > 701) throw new Error('Choose a question column');
  const style = input.style || existing?.style || 'bars';
  const background = input.background || existing?.background || 'transparent';
  if (!['bars', 'cards'].includes(style) || !['transparent', 'leader'].includes(background)) throw new Error('Invalid overlay style');
  return {
    id: existing?.id || id(), sourceId: source.id, title: String(input.title || existing?.title || 'New overlay').trim().slice(0, 100),
    tab, column, question: String(input.question || existing?.question || '').slice(0, 200),
    style, background, display: cleanDisplay(input.display ?? existing?.display), appearance: cleanAppearance(input.appearance ?? existing?.appearance),
    characters: cleanCharacters(input.characters || existing?.characters || []),
    updatedAt: new Date().toISOString()
  };
}

async function route(req, res) {
  if (![ `127.0.0.1:${PORT}`, `localhost:${PORT}` ].includes(req.headers.host)) {
    const error = new Error('Use the local app address'); error.status = 403; throw error;
  }
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const route = url.pathname;
  if (req.method === 'GET' && route === '/oauth/start') {
    res.writeHead(302, { Location: google.authUrl(PORT) }); res.end(); return;
  }
  if (req.method === 'GET' && route === '/oauth/callback') {
    if (url.searchParams.has('error')) throw new Error(url.searchParams.get('error'));
    await google.exchange(url.searchParams.get('code'), url.searchParams.get('state'));
    failures.clear(); // a fresh login retries every Sheet straight away
    if (process.env.VOTE_OVERLAY_DESKTOP === '1') {
      send(res, 200, '<!doctype html><html><head><meta charset="utf-8"><title>Google connected</title></head><body style="font-family:Segoe UI,sans-serif;background:#101522;color:#e9edf7;padding:60px;text-align:center"><h1>Google is connected</h1><p>Return to Vote Stream Studio. Your login is saved on this computer.</p><p>You can close this browser tab.</p></body></html>', 'text/html; charset=utf-8');
      server.emit('google-connected');
      return;
    }
    res.writeHead(302, { Location: '/?signed-in=1' }); res.end(); return;
  }
  if (req.method === 'GET' && route === '/api/state') {
    const db = read();
    return send(res, 200, { auth: google.status(), sources: db.sources.map(publicSource), overlays: db.overlays });
  }
  if (req.method === 'POST') safeMutation(req);
  if (req.method === 'POST' && route === '/api/sign-out') {
    google.signOut(); return send(res, 200, { ok: true });
  }
  if (req.method === 'POST' && route === '/api/sources') {
    const input = await json(req);
    const sheetId = google.sheetIdFromUrl(input.url);
    const info = await google.describeSpreadsheet(sheetId);
    const db = read();
    const existing = db.sources.find(source => source.type === 'sheet' && source.sheetId === sheetId);
    if (existing) return send(res, 200, publicSource(existing));
    const source = { id: id(), type: 'sheet', title: info.properties?.title || 'Google Sheet', sheetId, url: input.url };
    db.sources.push(source); write(db);
    return send(res, 201, publicSource(source));
  }
  if (req.method === 'POST' && route === '/api/csv') {
    const input = await json(req);
    if (String(input.text || '').length > 2_000_000) throw new Error('CSV is too large');
    const rows = parseCsv(input.text || '');
    if (!rows.length) throw new Error('CSV has no rows');
    const db = read();
    const source = { id: id(), type: 'csv', title: String(input.name || 'CSV preview').slice(0, 100), rows };
    db.sources.push(source); write(db);
    return send(res, 201, publicSource(source));
  }
  const scan = route.match(/^\/api\/sources\/([0-9a-f-]+)\/scan$/);
  if (req.method === 'GET' && scan) {
    const source = sourceById(read(), scan[1]);
    return send(res, 200, await sourceScan(source, url.searchParams.get('tab')));
  }
  const sourceDelete = route.match(/^\/api\/sources\/([0-9a-f-]+)$/);
  if (req.method === 'DELETE' && sourceDelete) {
    safeMutation(req);
    const db = read();
    if (db.overlays.some(item => item.sourceId === sourceDelete[1])) throw new Error('Delete overlays using this source first');
    db.sources = db.sources.filter(item => item.id !== sourceDelete[1]); write(db);
    return send(res, 200, { ok: true });
  }
  if (req.method === 'POST' && route === '/api/images') {
    const input = await json(req);
    const bytes = Buffer.from(String(input.data || ''), 'base64');
    if (!bytes.length || bytes.length > 5 * 1024 * 1024) throw new Error('Image must be under 5 MB');
    const extension = imageType(bytes);
    const name = `${id()}.${extension}`;
    fs.writeFileSync(path.join(dataDir, 'images', name), bytes);
    return send(res, 201, { url: `/images/${name}` });
  }
  if (req.method === 'POST' && route === '/api/overlays') {
    const input = await json(req);
    const db = read(); // read after the body arrives so a concurrent save is not overwritten
    const overlay = saveOverlay(db, input);
    db.overlays.push(overlay); write(db);
    return send(res, 201, overlay);
  }
  const overlayRoute = route.match(/^\/api\/overlays\/([0-9a-f-]+)$/);
  if (overlayRoute && ['PUT', 'DELETE'].includes(req.method)) {
    safeMutation(req);
    const input = req.method === 'PUT' ? await json(req) : null;
    const db = read(); // read after the body arrives so a concurrent save is not overwritten
    const index = db.overlays.findIndex(item => item.id === overlayRoute[1]);
    if (index < 0) throw new Error('Overlay not found');
    if (req.method === 'DELETE') {
      db.overlays.splice(index, 1); write(db); return send(res, 200, { ok: true });
    }
    db.overlays[index] = saveOverlay(db, input, db.overlays[index]);
    write(db); return send(res, 200, db.overlays[index]);
  }
  const resultRoute = route.match(/^\/api\/overlays\/([0-9a-f-]+)\/results$/);
  if (req.method === 'GET' && resultRoute) {
    const db = read();
    const overlay = db.overlays.find(item => item.id === resultRoute[1]);
    if (!overlay) { const error = new Error('Overlay not found'); error.status = 404; throw error; }
    const source = sourceById(db, overlay.sourceId);
    const rows = await sourceRows(source, overlay.tab);
    const counted = countVotes(rows, overlay.column, overlay.characters);
    // Overlays poll every few seconds; send only the top unexpected answers, not
    // every distinct one (10,000 distinct answers was ~400 KB per poll).
    const unmatchedCount = counted.unmatched.length;
    counted.unmatched = counted.unmatched.slice(0, 50);
    return send(res, 200, { ...counted, unmatchedCount,
      overlay: { id: overlay.id, title: overlay.title, question: overlay.question,
        style: overlay.style, background: overlay.background, display: cleanDisplay(overlay.display), appearance: cleanAppearance(overlay.appearance) },
      live: source.type === 'sheet' });
  }
  const imageRoute = route.match(/^\/images\/([0-9a-f-]+\.(?:png|jpg|webp|gif))$/);
  if (req.method === 'GET' && imageRoute) {
    const file = path.join(dataDir, 'images', imageRoute[1]);
    if (!fs.existsSync(file)) return send(res, 404, { error: 'Image not found' });
    const type = imageRoute[1].split('.').pop();
    return send(res, 200, fs.readFileSync(file), `image/${type === 'jpg' ? 'jpeg' : type}`);
  }
  if (req.method === 'GET' && (route === '/' || route === '/overlay' || route.startsWith('/assets/'))) {
    const name = route === '/' ? 'index.html' : route === '/overlay' ? 'overlay.html' : route.slice('/assets/'.length);
    if (!/^[a-z0-9.-]+$/i.test(name)) throw new Error('Invalid asset');
    const file = path.join(publicDir, name);
    if (!fs.existsSync(file)) return send(res, 404, { error: 'Not found' });
    const type = name.endsWith('.css') ? 'text/css' : name.endsWith('.js') ? 'text/javascript' : 'text/html';
    return send(res, 200, fs.readFileSync(file), `${type}; charset=utf-8`);
  }
  return send(res, 404, { error: 'Not found' });
}

const server = http.createServer((req, res) => { route(req, res).catch(error => { if (error.status !== 404) console.error(error); fail(res, error); }); });
const ready = new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(PORT, '127.0.0.1', () => {
    if (require.main === module) console.log(`Vote Stream Overlay is running at http://127.0.0.1:${PORT}`);
    if (require.main === module && process.env.VOTE_OVERLAY_NO_BROWSER !== '1' && process.platform === 'win32') {
      require('node:child_process').spawn('cmd.exe', ['/c', 'start', '', `http://127.0.0.1:${PORT}`], {
        windowsHide: true, detached: true, stdio: 'ignore'
      }).unref();
    }
    resolve(server);
  });
});
if (require.main === module) ready.catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { server, ready };
