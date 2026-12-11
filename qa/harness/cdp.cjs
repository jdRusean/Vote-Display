'use strict';
// Minimal Chrome DevTools Protocol client for driving the packaged app's windows.
// CLI: node cdp.cjs <targetMatch> <eval|shot|click|type|key|targets> [arg]
const fs = require('node:fs');
const DEBUG = process.env.QA_CDP || 'http://127.0.0.1:9333';

async function targets() { return (await fetch(`${DEBUG}/json/list`)).json(); }

async function connect(match) {
  const list = (await targets()).filter(t => t.type === 'page');
  const target = typeof match === 'function' ? list.find(match)
    : list.find(t => match === 'main' ? /:\d+\/(\?.*)?$/.test(t.url) && !t.url.includes('/overlay')
      : match === 'overlay' ? t.url.includes('/overlay?') && t.url.includes('desktop=1') : t.url.includes(match) || t.id === match);
  if (!target) throw new Error(`No target for ${match}: ${list.map(t => t.url).join(' | ')}`);
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0; const waiting = new Map(); const events = [];
  ws.onmessage = msg => { const data = JSON.parse(msg.data); if (data.id && waiting.has(data.id)) { waiting.get(data.id)(data); waiting.delete(data.id); } else events.push(data); };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const n = ++id; waiting.set(n, data => data.error ? reject(new Error(`${method}: ${data.error.message}`)) : resolve(data.result));
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const page = {
    target, send, events,
    async eval(expression) {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    },
    async shot(file, clip) {
      const r = await send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { ...clip, scale: 1 } } : {}) });
      fs.writeFileSync(file, Buffer.from(r.data, 'base64')); return file;
    },
    async rect(selector) {
      const r = await page.eval(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; e.scrollIntoView({block:'center',inline:'center',behavior:'instant'}); const b = e.getBoundingClientRect(); return {x:b.x+b.width/2,y:b.y+b.height/2,w:b.width,h:b.height}; })()`);
      if (!r) throw new Error(`Not found: ${selector}`); return r;
    },
    async clickAt(x, y) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    },
    async click(selector) { const r = await page.rect(selector); await page.clickAt(r.x, r.y); return r; },
    async type(text) { await send('Input.insertText', { text }); },
    async key(key, code = key, keyCode = 0, modifiers = 0) {
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, windowsVirtualKeyCode: keyCode, modifiers });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode, modifiers });
    },
    async setFiles(selector, files) {
      const { root } = await send('DOM.getDocument', { depth: 0 });
      const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector });
      if (!nodeId) throw new Error(`Not found: ${selector}`);
      await send('DOM.setFileInputFiles', { nodeId, files });
    },
    async waitFor(expression, timeout = 15000) {
      const t0 = Date.now();
      for (;;) { const v = await page.eval(expression).catch(() => null); if (v) return { value: v, ms: Date.now() - t0 }; if (Date.now() - t0 > timeout) throw new Error(`Timed out: ${expression}`); await new Promise(r => setTimeout(r, 50)); }
    },
    close() { ws.close(); }
  };
  await send('Runtime.enable'); await send('Page.enable');
  return page;
}

module.exports = { connect, targets };

if (require.main === module) (async () => {
  const [match, command, ...args] = process.argv.slice(2);
  if (match === 'targets') { console.log((await targets()).map(t => `${t.type} ${t.id} ${t.url}`).join('\n')); return; }
  const page = await connect(match);
  try {
    if (command === 'eval') console.log(JSON.stringify(await page.eval(args.join(' ')), null, 1));
    else if (command === 'shot') console.log(await page.shot(args[0]));
    else if (command === 'click') console.log(JSON.stringify(await page.click(args.join(' '))));
    else if (command === 'type') await page.type(args.join(' '));
    else if (command === 'key') await page.key(args[0], args[1] || args[0], Number(args[2] || 0));
  } finally { page.close(); }
})().catch(e => { console.error(e.message); process.exitCode = 1; });
