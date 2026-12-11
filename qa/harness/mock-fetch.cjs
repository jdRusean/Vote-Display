'use strict';
// Preloaded with NODE_OPTIONS=--require only in QA launches. Redirects the app's
// Google calls to the local fake server and refuses any other Google host, so
// a QA run can never reach a real account.
const target = process.env.QA_FAKE_GOOGLE;
if (target && typeof globalThis.fetch === 'function') {
  const real = globalThis.fetch;
  const hosts = { 'sheets.googleapis.com': '', 'oauth2.googleapis.com': '' };
  globalThis.fetch = (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    if (Object.hasOwn(hosts, url.hostname)) {
      const path = url.hostname === 'oauth2.googleapis.com' ? '/token' : url.pathname;
      return real(`${target}${path}${url.search}`, init);
    }
    if (/google/.test(url.hostname)) return Promise.reject(new Error(`QA mock blocked ${url.hostname}`));
    return real(input, init);
  };
  process.env.QA_MOCK_ACTIVE = '1';
}

// QA instrumentation: sample this process's CPU and memory once a second.
if (process.env.QA_STATS_FILE) {
  const fs = require('node:fs');
  let last = process.cpuUsage(), lastT = performance.now();
  const timer = setInterval(() => {
    const now = performance.now(), cpu = process.cpuUsage(last);
    last = process.cpuUsage(); const dt = now - lastT; lastT = now;
    const m = process.memoryUsage();
    fs.appendFileSync(process.env.QA_STATS_FILE, JSON.stringify({ t: Date.now(), cpuPct: +((cpu.user + cpu.system) / 1000 / dt * 100).toFixed(1),
      rssMB: +(m.rss / 1048576).toFixed(1), heapMB: +(m.heapUsed / 1048576).toFixed(1) }) + '\n');
  }, 1000);
  timer.unref();
}
