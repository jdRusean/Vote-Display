'use strict';
// QA-only forward proxy for the packaged app's main process (NODE_USE_ENV_PROXY=1).
// Terminates TLS for the two Google API hosts with a QA certificate that only the
// test process trusts (NODE_EXTRA_CA_CERTS), and forwards to the local fake API.
// Every other destination is refused and logged, so nothing reaches the internet.
const http = require('node:http');
const tls = require('node:tls');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PROXY_PORT || 3397);
const FAKE = process.env.FAKE_URL || 'http://127.0.0.1:3398';
const LOG = process.env.PROXY_LOG || path.join(__dirname, '..', 'results', 'proxy.log');
const certs = path.join(__dirname, 'certs');
const context = tls.createSecureContext({ key: fs.readFileSync(path.join(certs, 'leaf.key')), cert: fs.readFileSync(path.join(certs, 'leaf.pem')) });
const ALLOWED = new Set(['sheets.googleapis.com:443', 'oauth2.googleapis.com:443']);
const log = line => fs.appendFileSync(LOG, `${new Date().toISOString()} ${line}\n`);

// Inner HTTP server receives the decrypted requests and forwards them.
const inner = http.createServer((req, res) => {
  const host = req.headers.host?.split(':')[0];
  const target = new URL(host === 'oauth2.googleapis.com' ? '/token' : req.url, FAKE);
  const up = http.request(target, { method: req.method, headers: { ...req.headers, host: target.host } }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  up.on('error', e => { res.destroy(e); });
  req.pipe(up);
  res.on('close', () => { if (!res.writableEnded) up.destroy(); });
});

const proxy = http.createServer((req, res) => { log(`REFUSED plain ${req.method} ${req.url}`); res.writeHead(403); res.end('QA proxy: refused'); });
proxy.on('connect', (req, socket) => {
  if (!ALLOWED.has(req.url)) { log(`REFUSED CONNECT ${req.url}`); socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
  log(`CONNECT ${req.url}`);
  socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
  const secure = new tls.TLSSocket(socket, { isServer: true, secureContext: context });
  secure.on('error', () => {});
  inner.emit('connection', secure);
});
proxy.listen(PORT, '127.0.0.1', () => console.log(`qa proxy on ${PORT} -> ${FAKE}`));
