'use strict';
// Local stand-in for the Google Sheets v4 API and OAuth token endpoint.
// Used only by QA runs; nothing here talks to Google.
const http = require('node:http');

const PORT = Number(process.env.FAKE_GOOGLE_PORT || 3399);

// ---------- deterministic data generation ----------
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

const FEW = ['Kael', 'Aria', 'Mira', 'Juno', 'Rook'];
const FEW_WEIGHTS = [40, 30, 15, 10, 5];
const VARIANTS = { Kael: ['kael', ' KAEL ', 'Kael  ', 'K.'], Aria: ['aria', 'ARIA'], Mira: ['mira'], Juno: ['juno', 'Juno-chan'], Rook: ['rook'] };
const UNICODE = ['Zoë', 'Ōkami', '李小龍', 'Ünïcødé Ñame', '🐉 Dragon', '🔥🔥', 'Ⅻ Roman', 'ｆｕｌｌｗｉｄｔｈ', 'a'.repeat(140), 'Name, with comma', 'Quote "q" name', '=SUM(1,2)'];

function pickWeighted(r, items, weights) {
  const total = weights.reduce((a, b) => a + b, 0); let x = r() * total;
  for (let i = 0; i < items.length; i++) { x -= weights[i]; if (x < 0) return items[i]; }
  return items[items.length - 1];
}

function makeTab(spec) {
  const r = rng(spec.seed || 7);
  const header = ['Timestamp', 'Favourite character?', 'Best map?', 'Email Address', 'Comments'];
  const rows = [header];
  for (let i = 0; i < spec.rows; i++) {
    let answer;
    const x = r();
    if (spec.profile === 'many') answer = `Choice ${String(Math.floor(r() * (spec.distinct || 500))).padStart(4, '0')}`;
    else if (spec.profile === 'unique') answer = `Unique answer ${i}`;
    else {
      answer = pickWeighted(r, FEW, FEW_WEIGHTS);
      if (spec.variants && x < 0.15) { const v = VARIANTS[answer]; answer = v[Math.floor(r() * v.length)]; }
    }
    if (spec.unicode && x > 0.97) answer = UNICODE[Math.floor(r() * UNICODE.length)];
    if (spec.blanks && r() < spec.blanks) answer = '';
    const map = ['Harbor', 'Ruins', 'Sky Gate'][Math.floor(r() * 3)];
    const email = spec.duplicates ? `viewer${Math.floor(r() * 50)}@example.test` : `viewer${i}@example.test`;
    const row = [`2026-12-11 12:${String(i % 60).padStart(2, '0')}:00`, answer, map, email, i % 10 === 0 ? 'gg' : ''];
    while (row.length && row[row.length - 1] === '') row.pop(); // Sheets omits trailing empty cells
    rows.push(row);
  }
  if (spec.blankRows) for (let i = 0; i < spec.blankRows; i++) rows.splice(2 + Math.floor(r() * (rows.length - 2)), 0, []);
  return rows;
}

// ---------- state ----------
const state = {
  sheets: {},           // id -> { title, tabs: { name: rows[][] } }
  mode: 'ok',           // ok | 403 | 404 | 429 | 500 | hang | reset | slow
  latencyMs: 0,
  tokenMode: 'ok',      // ok | invalid_grant
  stats: null
};
function resetStats() {
  state.stats = { started: Date.now(), byType: {}, bytesOut: 0, inFlight: 0, maxInFlight: 0, log: [] };
}
resetStats();

function defineSheet(id, title, tabs) {
  state.sheets[id] = { title, tabs: Object.fromEntries(Object.entries(tabs).map(([name, spec]) => [name, Array.isArray(spec) ? spec : makeTab(spec)])) };
}
defineSheet('qa-small', 'QA Small Poll (Responses)', { 'Form Responses 1': { rows: 12, seed: 1 } });

// ---------- http ----------
function sendJson(res, code, body) {
  const text = JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(text);
  return Buffer.byteLength(text);
}

function readBody(req) {
  return new Promise(resolve => { const c = []; req.on('data', d => c.push(d)); req.on('end', () => resolve(Buffer.concat(c).toString('utf8'))); });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (url.pathname.startsWith('/__')) return control(req, res, url);
  const type = url.pathname === '/token' ? 'token' : url.pathname.includes('/values/') ? 'values' : 'describe';
  const s = state.stats, t0 = Date.now();
  s.inFlight++; s.maxInFlight = Math.max(s.maxInFlight, s.inFlight);
  const done = bytes => {
    s.inFlight--; s.byType[type] = (s.byType[type] || 0) + 1; s.bytesOut += bytes || 0;
    s.log.push({ t: t0 - s.started, type, ms: Date.now() - t0, bytes: bytes || 0, mode: state.mode });
  };
  res.on('close', () => { if (!res.writableEnded) done(0); });
  if (type === 'token') {
    await readBody(req);
    if (state.tokenMode === 'invalid_grant') return done(sendJson(res, 400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }));
    return done(sendJson(res, 200, { access_token: `fake-access-${Date.now()}`, expires_in: state.tokenTtl || 3599, token_type: 'Bearer' }));
  }
  if (!/^Bearer fake-access-/.test(req.headers.authorization || '')) return done(sendJson(res, 401, { error: { code: 401, message: 'Request had invalid authentication credentials.' } }));
  const mode = state.mode;
  if (mode === 'hang') return; // never answers; counted on close
  if (mode === 'reset') { req.socket.destroy(); return; }
  if (mode === '401') return done(sendJson(res, 401, { error: { code: 401, message: 'Request had invalid authentication credentials. Expected OAuth 2 access token, login cookie or other valid authentication credential.', status: 'UNAUTHENTICATED' } }));
  const delay = mode === 'slow' ? state.latencyMs : state.latencyMs;
  if (delay) await new Promise(r => setTimeout(r, delay));
  if (mode === '403') return done(sendJson(res, 403, { error: { code: 403, message: 'The caller does not have permission', status: 'PERMISSION_DENIED' } }));
  if (mode === '429') return done(sendJson(res, 429, { error: { code: 429, message: "Quota exceeded for quota metric 'Read requests' and limit 'Read requests per minute per user'", status: 'RESOURCE_EXHAUSTED' } }));
  if (mode === '500') return done(sendJson(res, 500, { error: { code: 500, message: 'Internal error encountered.', status: 'INTERNAL' } }));
  const m = url.pathname.match(/^\/v4\/spreadsheets\/([^/]+)(?:\/values\/(.+))?$/);
  const sheet = m && state.sheets[decodeURIComponent(m[1])];
  if (!sheet || mode === '404') return done(sendJson(res, 404, { error: { code: 404, message: 'Requested entity was not found.', status: 'NOT_FOUND' } }));
  if (!m[2]) return done(sendJson(res, 200, { properties: { title: sheet.title }, sheets: Object.keys(sheet.tabs).map(title => ({ properties: { title } })) }));
  const range = decodeURIComponent(m[2]);
  const tabName = range.match(/^'((?:[^']|'')*)'!/)?.[1]?.replaceAll("''", "'");
  const rows = sheet.tabs[tabName];
  if (!rows) return done(sendJson(res, 400, { error: { code: 400, message: `Unable to parse range: ${range}`, status: 'INVALID_ARGUMENT' } }));
  let last = rows.length; while (last > 0 && !rows[last - 1].length) last--; // trailing empty rows omitted
  return done(sendJson(res, 200, { range, majorDimension: 'ROWS', values: rows.slice(0, last) }));
});

async function control(req, res, url) {
  const body = req.method === 'POST' ? JSON.parse(await readBody(req) || '{}') : {};
  if (url.pathname === '/__stats') return sendJson(res, 200, { ...state.stats, now: Date.now() - state.stats.started, mode: state.mode });
  if (url.pathname === '/__reset-stats') { resetStats(); return sendJson(res, 200, { ok: true }); }
  if (url.pathname === '/__mode') { Object.assign(state, body); return sendJson(res, 200, { mode: state.mode, latencyMs: state.latencyMs, tokenMode: state.tokenMode }); }
  if (url.pathname === '/__sheet') { defineSheet(body.id, body.title, body.tabs); return sendJson(res, 200, { ok: true, tabs: Object.fromEntries(Object.entries(state.sheets[body.id].tabs).map(([k, v]) => [k, v.length])) }); }
  if (url.pathname === '/__rename-tab') { const s = state.sheets[body.id]; s.tabs[body.to] = s.tabs[body.from]; delete s.tabs[body.from]; return sendJson(res, 200, { ok: true }); }
  if (url.pathname === '/__header') { const s = state.sheets[body.id]; s.tabs[body.tab][0] = body.header; return sendJson(res, 200, { ok: true }); }
  if (url.pathname === '/__append') {
    const rows = state.sheets[body.id].tabs[body.tab];
    for (const answer of body.answers) rows.push([new Date().toISOString(), answer]);
    return sendJson(res, 200, { rows: rows.length });
  }
  if (url.pathname === '/__rows') { const rows = state.sheets[body.id].tabs[body.tab]; return sendJson(res, 200, { rows }); }
  return sendJson(res, 404, { error: 'unknown control' });
}

if (require.main === module) server.listen(PORT, '127.0.0.1', () => console.log(`fake google on ${PORT}`));
module.exports = { makeTab };
