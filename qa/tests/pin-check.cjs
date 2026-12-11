const { connect } = require('../harness/cdp.cjs'); const { windows } = require('../harness/win.cjs');
const id = require('fs').readFileSync(__dirname + '/../results/overlay-a.txt', 'utf8'); const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => { const m = await connect('main'); const mode = process.argv[2];
  if (mode === 'fresh') { await m.eval(`window.voteDesktop.setWindow('${id}','close').catch(()=>{})`); await sleep(700); await m.eval(`window.voteDesktop.openOverlay('${id}')`); await sleep(1500); }
  else { const r = await m.eval(`window.voteDesktop.setWindow('${id}','alwaysOnTop',true).then(r=>r[0].alwaysOnTop)`); await sleep(500); const w = windows().find(w => w.app && w.title !== 'Vote Stream Studio'); console.log('pin reported', r, 'native', w.topmost, 'z', w.z); await m.eval(`window.voteDesktop.setWindow('${id}','alwaysOnTop',false)`); }
  console.log(JSON.stringify(windows().filter(w => w.app).map(w => [w.title, w.x, w.y, w.z, w.foreground]))); m.close(); })();
