'use strict';
// Packaged-app tutorial walkthrough via DevTools input events.
const fs = require('node:fs');
const path = require('node:path');
const { connect, targets } = require('../harness/cdp.cjs');
const shots = path.join(__dirname, '..', 'results', 'shots');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const record = (name, pass, detail) => { results.push({ name, result: pass ? 'PASS' : 'FAIL', detail }); };

(async () => {
  const projects = path.join(process.argv[2], 'data', 'projects.json');
  const before = fs.existsSync(projects) ? fs.readFileSync(projects, 'utf8') : null;
  const main = await connect('main');
  const state = () => main.eval(`({step: document.querySelector('.tour-label')?.textContent, title: document.querySelector('.tour-card h2')?.textContent, theme: document.documentElement.dataset.theme, back: document.querySelector('.tour-back')?.disabled, active: !!document.querySelector('.tour-layer'), busy: document.querySelector('.tour-layer')?.classList.contains('busy')})`);
  const waitIdle = async () => { for (let i = 0; i < 60; i++) { const s = await state(); if (!s.busy) return s; await sleep(100); } return state(); };
  let s = await waitIdle();
  record('Tutorial starts on first launch', s.active && s.step === 'STEP 1 OF 14', s);
  record('Back disabled on step 1', s.back === true, s);
  const seen = [];
  for (let i = 0; i < 13; i++) {
    await main.click('.tour-next'); s = await waitIdle(); seen.push(`${s.step} ${s.title} [${s.theme}]`);
    if (s.step === 'STEP 2 OF 14') record('Tour step 2 previews Ube theme', s.theme === 'ube', s.theme);
    if (s.step === 'STEP 4 OF 14') {
      // Back then Next restores the same step
      await main.click('.tour-back'); const b = await waitIdle();
      await main.click('.tour-next'); const n = await waitIdle();
      record('Tutorial Back returns one step and Next resumes', b.step === 'STEP 3 OF 14' && n.step === 'STEP 4 OF 14', [b.step, n.step]);
    }
    if (s.step === 'STEP 10 OF 14') await main.shot(path.join(shots, 'tour-10-votes.png'));
    if (s.step === 'STEP 11 OF 14') {
      await sleep(1500);
      const t = (await targets()).filter(x => x.url.includes('simulation=1&desktop=1'));
      record('Step 11 opens a real floating practice window', t.length === 1, t.map(x => x.url));
      if (t.length) { const ov = await connect(x => x.url.includes('simulation=1&desktop=1')); await ov.shot(path.join(shots, 'tour-11-practice-window.png'));
        const txt = await ov.eval(`document.getElementById('connection').textContent + ' | ' + [...document.querySelectorAll('.bar-name')].map(e=>e.textContent).join(',')`); record('Practice window shows simulated results', /PRACTICE/.test(txt), txt); ov.close(); }
    }
    if (s.step === 'STEP 12 OF 14') {
      await sleep(800);
      const t = (await targets()).filter(x => x.url.includes('simulation=1&desktop=1'));
      record('Step 12 closes the practice window', t.length === 0, t.length);
    }
    if (s.step === 'STEP 13 OF 14') {
      const menu = await main.eval(`!!document.querySelector('.overlay-menu[open]')`);
      record('Step 13 opens the three-dot menu on the practice tile', menu, menu);
      await main.shot(path.join(shots, 'tour-13-menu.png'));
    }
  }
  record('All 14 steps reachable', s.step === 'STEP 14 OF 14', seen);
  const lastLabel = await main.eval(`document.querySelector('.tour-next').textContent`);
  record('Final button reads "Let’s start"', /start/i.test(lastLabel), lastLabel);
  await main.click('.tour-next'); await sleep(1500);
  const after = await main.eval(`({active: !!document.querySelector('.tour-layer'), theme: document.documentElement.dataset.theme, sources: app.data.sources.map(s=>s.title), overlays: app.data.overlays.length, inert: document.querySelector('.app-shell').inert})`);
  record('Finishing returns to the real workspace with original theme', !after.active && after.theme === 'dark' && !after.sources.some(t => /Practice/.test(t)) && !after.inert, after);
  const now = fs.existsSync(projects) ? fs.readFileSync(projects, 'utf8') : null;
  record('Practice mode wrote nothing to saved data', now === before, { changed: now !== before });

  // Esc skips immediately; Skip button skips; click-anywhere advances
  await main.click('[data-action="none"], #tutorialButton'); s = await waitIdle();
  await main.clickAt(1200, 700); const s2 = await waitIdle();
  record('Click anywhere advances the tour', s2.step === 'STEP 2 OF 14', s2.step);
  await main.key('Escape', 'Escape', 27); await sleep(1200);
  record('Esc skips the tour', !(await state()).active, null);
  await main.click('#tutorialButton'); await waitIdle();
  await main.click('[data-tour-action="skip"]'); await sleep(1200);
  record('Skip tutorial button ends the tour', !(await state()).active, null);
  // Don't show today
  await main.click('#tutorialButton'); await waitIdle();
  await main.click('#tourToday'); await sleep(200);
  const snooze = await main.eval(`localStorage.getItem('voteStream:tutorialDay')`);
  record('Don’t show today stores today’s date', /^\d{4}-\d\d-\d\d$/.test(snooze || ''), snooze);
  const stillOpen = (await state()).active;
  record('Ticking Don’t show today does not close or advance the tour', stillOpen, null);
  await main.key('Escape', 'Escape', 27); await sleep(1000);
  main.close();
  fs.writeFileSync(path.join(__dirname, '..', 'results', 'ui-tutorial.json'), JSON.stringify(results, null, 1));
  for (const r of results) console.log(r.result, '-', r.name, r.result === 'FAIL' ? JSON.stringify(r.detail) : '');
})().catch(e => { console.error(e); process.exitCode = 1; });
