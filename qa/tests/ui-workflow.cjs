'use strict';
// Packaged-app editor workflows, run section by section: node ui-workflow.cjs <section> <profileDir>
const fs = require('node:fs');
const path = require('node:path');
const { connect, targets } = require('../harness/cdp.cjs');
const QA = path.join(__dirname, '..');
const shots = path.join(QA, 'results', 'shots');
const img = name => path.join(QA, 'fixtures', 'images', name);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const [section, profileDir] = process.argv.slice(2);
const out = path.join(QA, 'results', `ui-${section}.json`);
const results = [];
const record = (name, pass, detail) => results.push({ name, result: pass === null ? 'NOT TESTED' : pass ? 'PASS' : 'FAIL', detail });
const G = 'http://127.0.0.1:3398';
const g = async (route, body) => (await fetch(G + route, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();
const api = async route => (await fetch('http://127.0.0.1:3297' + route)).json();
const saved = () => JSON.parse(fs.readFileSync(path.join(profileDir, 'data', 'projects.json'), 'utf8'));

async function typeInto(page, selector, text, { clear = true } = {}) {
  await page.click(selector);
  if (clear) await page.eval(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.select?.(); })()`);
  await page.type(text);
}
async function choose(page, selector, value) {
  // Native <select> popups are OS-drawn; set the value and fire change as the browser does.
  await page.eval(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.focus(); e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event('input', {bubbles:true})); e.dispatchEvent(new Event('change', {bubbles:true})); return e.value; })()`);
}
const saveState = page => page.eval(`document.getElementById('saveStatus')?.textContent`);
const waitSaved = page => page.waitFor(`document.getElementById('saveStatus')?.dataset.state === 'saved' && !app.saveTimer`, 20000);
const notice = page => page.eval(`document.getElementById('notice').hidden ? '' : document.getElementById('notice').innerText`);

const sections = {
  async connect(main) {
    await g('/__sheet', { id: 'qa-ui2', title: 'QA Ten Thousand (Responses)', tabs: { 'Form Responses 1': { rows: 10000, seed: 31, variants: true, blanks: 0.02, unicode: true }, 'Second tab': { rows: 40, seed: 3 } } });
    await main.eval('location.reload()'); await sleep(2500);
    await main.eval(`document.querySelector('details.connections').open = true`);
    // invalid URLs first
    for (const [url, expect] of [['https://docs.google.com/forms/d/abc/viewform', /Google Sheets URL/], ['https://docs.google.com/spreadsheets/d/missing-sheet/edit', /not found|entity/i]]) {
      await typeInto(main, '#sheetUrl', url); await main.click('#sheetForm button.primary'); await sleep(800);
      const n = await notice(main); record(`Connect rejects ${url.includes('forms') ? 'a Forms link' : 'an unknown Sheet'} with a message`, expect.test(n), n);
    }
    await typeInto(main, '#sheetUrl', 'https://docs.google.com/spreadsheets/d/qa-ui2/edit#gid=0');
    const t0 = Date.now(); await main.click('#sheetForm button.primary');
    const w = await main.waitFor(`[...document.querySelectorAll('.source-card strong')].some(e => e.textContent.includes('Ten Thousand'))`);
    record('Connect a 10,000-row Google Sheet (fake API) and show its source card', true, { ms: Date.now() - t0, notice: await notice(main) });
    // CSV import with tricky content
    await main.eval(`document.querySelector('details.connections').open = true`);
    await main.setFiles('#csvFile', [path.join(QA, 'fixtures', 'tricky.csv')]);
    await main.waitFor(`[...document.querySelectorAll('.source-card strong')].some(e => e.textContent.includes('tricky.csv'))`);
    record('Import a CSV with quotes, commas, blanks, emoji and newlines', true, await notice(main));
    await main.shot(path.join(shots, 'ui-connect-sources.png'));
    // Remove source with Cancel, then confirm on an unused source
    const ids = await main.eval(`app.data.sources.map(s => [s.id, s.title])`);
    record('Sources listed', ids.length >= 2, ids);
  },

  async create(main) {
    await main.click('button[data-action="new"]');
    const scanT0 = Date.now();
    await main.waitFor(`document.querySelectorAll('#characterList .choice').length > 0`, 20000);
    const scanMs = Date.now() - scanT0;
    // pick the 10k sheet explicitly
    const src = await main.eval(`app.data.sources.find(s => s.title.includes('Ten Thousand')).id`);
    await choose(main, '#sourceSelect', src);
    await main.waitFor(`app.scan && app.draft.sourceId === ${JSON.stringify(src)} && document.querySelectorAll('#characterList .choice').length > 0`, 20000);
    await waitSaved(main);
    const d = await main.eval(`({title: app.draft.title, tab: app.draft.tab, column: app.draft.column, question: app.draft.question, n: app.draft.characters.length, names: app.draft.characters.map(c=>c.name), id: app.selected, tabs: [...document.querySelectorAll('#tabSelect option')].map(o=>o.value), cols: [...document.querySelectorAll('#columnSelect option')].map(o=>o.textContent)})`);
    record('New overlay scans the Sheet, picks question 1 and seeds choices from answers', d.question === 'Favourite character?' && d.n > 0 && d.id, { scanMs, ...d, names: d.names.slice(0, 30) });
    record('Seeding merges case and spacing variants (one Kael)', d.names.some(n => /^kael$/i.test(n.trim())) && d.names.filter(n => n.trim().toLowerCase() === 'kael').length === 1, d.names.filter(n => /kael/i.test(n)));
    await main.waitFor(`(() => { const f = document.querySelector('#previewBox iframe'); return f?.contentDocument?.querySelectorAll('.bar-row').length > 0; })()`, 15000);
    record('Preview iframe shows results after first save', true, null);
    // Tab change resets choices; then back
    await choose(main, '#tabSelect', 'Second tab'); await main.waitFor(`app.scan?.tab === 'Second tab'`, 15000); await waitSaved(main);
    const t2 = await main.eval(`({tab: app.draft.tab, n: app.draft.characters.length})`);
    await choose(main, '#tabSelect', 'Form Responses 1'); await main.waitFor(`app.scan?.tab === 'Form Responses 1'`, 15000); await waitSaved(main);
    record('Changing the response tab rescans and reseeds choices', t2.tab === 'Second tab' && t2.n > 0, t2);
    // Column change
    await choose(main, '#columnSelect', '2'); await waitSaved(main);
    const c2 = await main.eval(`({q: app.draft.question, names: app.draft.characters.map(c=>c.name)})`);
    record('Choosing another question column switches choices', c2.q === 'Best map?' && c2.names.includes('Harbor'), c2);
    await choose(main, '#columnSelect', '1'); await waitSaved(main);
    // Replace seeded list with a clean set via bulk paste
    await main.eval(`app.draft.characters.splice(0); renderCharacters(); scheduleAutosave(0);`); await waitSaved(main);
    await typeInto(main, '#bulkChoices', 'Kael\nAria\nMira\nJuno\nRook\nZero Votes\nkael\n');
    await main.click('[data-action="add-bulk-choices"]'); await waitSaved(main);
    const names = await main.eval(`app.draft.characters.map(c=>c.name)`);
    record('Bulk paste adds one choice per line and skips duplicates', JSON.stringify(names) === JSON.stringify(['Kael', 'Aria', 'Mira', 'Juno', 'Rook', 'Zero Votes']), { names, notice: await notice(main) });
    fs.writeFileSync(path.join(QA, 'results', 'overlay-a.txt'), d.id);
  },

  async edit(main) {
    // Title: rapid typing then verify the saved value
    await typeInto(main, '#overlayTitle', 'Character showdown — QA ✨ 李小龍 🐉');
    await waitSaved(main);
    const t = saved().overlays.find(o => o.id === fs.readFileSync(path.join(QA, 'results', 'overlay-a.txt'), 'utf8'));
    record('Rapid title typing autosaves the final text', t.title === 'Character showdown — QA ✨ 李小龍 🐉', t.title);
    // Aliases on Kael and Juno
    await typeInto(main, '[data-character="0"][data-property="aliases"]', 'K., Kael  ');
    await typeInto(main, '[data-character="3"][data-property="aliases"]', 'Juno-chan');
    await waitSaved(main);
    await sleep(4600);
    const r = await api(`/api/overlays/${t.id}/results`);
    const rows = (await g('/__rows', { id: 'qa-ui2', tab: 'Form Responses 1' })).rows;
    const k = s => String(s ?? '').normalize('NFKC').trim().split(/\s+/).join(' ').toLowerCase();
    const expected = { Kael: 0, Juno: 0 };
    for (const row of rows.slice(1)) { const v = k(row[1]); if (['kael', 'k.'].includes(v)) expected.Kael++; if (['juno', 'juno-chan'].includes(v)) expected.Juno++; }
    const got = Object.fromEntries(r.characters.filter(c => ['Kael', 'Juno'].includes(c.name)).map(c => [c.name, c.votes]));
    record('Aliases merge votes into the right choice, matching an independent count', got.Kael === expected.Kael && got.Juno === expected.Juno, { got, expected, unmatched: r.unmatched.slice(0, 5) });
    record('Zero-vote choice stays visible in results', r.characters.some(c => c.name === 'Zero Votes' && c.votes === 0), null);
    // Rename a choice
    await typeInto(main, '[data-character="4"][data-property="name"]', 'Rook the Wanderer'); await waitSaved(main);
    // Color
    await main.eval(`(() => { const e = document.querySelector('[data-character="1"][data-property="color"]'); e.value = '#00c2a8'; e.dispatchEvent(new Event('input', {bubbles:true})); })()`); await waitSaved(main);
    record('Choice color edits save', saved().overlays.find(o => o.id === t.id).characters[1].color === '#00c2a8', null);
    // Portraits: square, wide, tall, webp, large, oversize, bmp, svg, fake, truncated
    const portrait = async (index, file) => {
      await main.eval(`document.getElementById('notice').hidden = true`);
      await main.setFiles(`[data-image="${index}"]`, [img(file)]);
      await sleep(1500); try { await waitSaved(main); } catch {}
      return { notice: await notice(main), image: await main.eval(`app.draft.characters[${index}].image`) };
    };
    const p0 = await portrait(0, 'square.png'); record('Upload square PNG portrait', /^\/images\/.+\.png$/.test(p0.image || ''), p0);
    const p1 = await portrait(1, 'wide.jpg'); record('Upload wide JPEG portrait', /\.jpg$/.test(p1.image || ''), p1);
    const p2 = await portrait(2, 'tall.png'); record('Upload tall PNG portrait', /\.png$/.test(p2.image || ''), p2);
    const p3 = await portrait(3, 'red.webp'); record('Upload WebP portrait (color picked from photo)', /\.webp$/.test(p3.image || '') , { ...p3, color: await main.eval(`app.draft.characters[3].color`) });
    const p4 = await portrait(4, 'large.png'); record('Upload 4 MB PNG portrait', /\.png$/.test(p4.image || ''), p4);
    const before0 = p0.image;
    const p5 = await portrait(0, 'oversize.png'); record('Reject portrait over 5 MB with a message (old portrait kept)', /under 5 MB/.test(p5.notice) && p5.image === before0, p5);
    const p6 = await portrait(0, 'image.bmp'); record('Reject BMP with a message', /PNG, JPEG, WebP, or GIF/.test(p6.notice) && p6.image === before0, p6);
    const p7 = await portrait(0, 'vector.svg'); record('Reject SVG with a message', /PNG, JPEG, WebP, or GIF/.test(p7.notice), p7);
    const p8 = await portrait(0, 'fake.png'); record('Reject a text file named .png', /PNG, JPEG, WebP, or GIF/.test(p8.notice), p8);
    const p9 = await portrait(5, 'truncated.png'); record('Truncated PNG (valid header, broken data)', null, p9);
    const p10 = await portrait(0, 'wide.jpg'); record('Replace an existing portrait', p10.image !== before0 && /\.jpg$/.test(p10.image), p10);
    record('Remove a portrait without removing the choice', false, 'No control exists: the only way to drop a portrait is to remove the whole choice.');
    await main.shot(path.join(shots, 'ui-edit-portraits.png'));
    fs.writeFileSync(path.join(QA, 'results', 'images-after-edit.json'), JSON.stringify(fs.readdirSync(path.join(profileDir, 'data', 'images'))));
  },

  async design(main) {
    const id = fs.readFileSync(path.join(QA, 'results', 'overlay-a.txt'), 'utf8');
    const frameEval = expr => main.eval(`(() => { const d = document.querySelector('#previewBox iframe').contentDocument; return (${expr})(d); })()`);
    for (const style of ['cards', 'bars', 'cards']) {
      await main.click(`[data-action="style"][data-value="${style}"]`); await waitSaved(main); await sleep(400);
      const st = await frameEval(`d => ({style: d.getElementById('stage').dataset.style, cards: d.querySelectorAll('.vote-card').length, bars: d.querySelectorAll('.bar-row').length})`);
      record(`Switch to ${style} updates preview and saves`, st.style === style && saved().overlays.find(o => o.id === id).style === style, st);
    }
    await main.shot(path.join(shots, 'ui-design-cards.png'));
    await main.click('[data-action="background"][data-value="leader"]'); await waitSaved(main);
    record('Leader-colored background saves and previews', saved().overlays.find(o => o.id === id).background === 'leader' && (await frameEval(`d => d.getElementById('stage').dataset.background`)) === 'leader', null);
    await main.click('[data-action="background"][data-value="transparent"]'); await waitSaved(main);
    const enlarge = async checked => {
      const cur = await main.eval(`document.querySelector('[data-appearance="enlargeLeader"]').checked`);
      if (cur !== checked) await main.click('[data-appearance="enlargeLeader"]');
      await waitSaved(main); await sleep(300);
      return { saved: saved().overlays.find(o => o.id === id).appearance.enlargeLeader, cls: await frameEval(`d => d.getElementById('stage').classList.contains('enlarge-leader')`) };
    };
    const off = await enlarge(false), on = await enlarge(true);
    record('Leader enlargement off/on saves and applies in preview', off.saved === false && !off.cls && on.saved === true && on.cls, { off, on });
    for (const [key, value] of [['containerColor', '#203040'], ['textColor', '#ffe8a0']]) {
      await main.eval(`(() => { const e = document.querySelector('[data-appearance="${key}"]'); e.value = '${value}'; e.dispatchEvent(new Event('input', {bubbles:true})); })()`); await waitSaved(main);
    }
    const ap = saved().overlays.find(o => o.id === id).appearance;
    const css = await frameEval(`d => getComputedStyle(d.getElementById('stage')).getPropertyValue('--broadcast-surface').trim() + '|' + getComputedStyle(d.getElementById('stage')).getPropertyValue('--broadcast-text').trim()`);
    record('Container and font colors save and reach the preview', ap.containerColor === '#203040' && ap.textColor === '#ffe8a0' && css === '#203040|#ffe8a0', { ap, css });
    for (const key of ['title', 'question', 'total', 'ranks', 'status']) {
      await main.click(`[data-display="${key}"]`); await waitSaved(main);
      const v = saved().overlays.find(o => o.id === id).display[key];
      await main.click(`[data-display="${key}"]`); await waitSaved(main);
      record(`On-screen detail “${key}” toggles and saves`, v === false && saved().overlays.find(o => o.id === id).display[key] === true, null);
    }
    for (const [preset, want] of [['ranking', { title: false, total: false, ranks: true }], ['title', { title: true, total: false }], ['full', { title: true, question: true, total: true, ranks: true, status: true }]]) {
      await main.click(`[data-action="display-preset"][data-value="${preset}"]`); await waitSaved(main);
      const dsp = saved().overlays.find(o => o.id === id).display;
      record(`Display preset “${preset}”`, Object.entries(want).every(([k, v]) => dsp[k] === v), dsp);
    }
    await main.click('[data-action="reset-appearance"]'); await waitSaved(main);
    const reset = saved().overlays.find(o => o.id === id).appearance;
    record('Reset appearance restores default colors and keeps leader setting', reset.containerColor === '#181b26' && reset.textColor === '#f7f5fc' && reset.enlargeLeader === true, reset);
    // Section links
    for (const s of ['group-style', 'obsPanel', 'group-question']) { await main.click(`[data-section="${s}"]`); await sleep(300); }
    record('Inspector section links scroll and set aria-current', (await main.eval(`document.querySelector('[data-section="group-question"]').getAttribute('aria-current')`)) === 'location', null);
    // Copy OBS URL (writes the clipboard)
    await main.click('[data-action="copy"]'); await sleep(600);
    record('Copy OBS URL shows confirmation', /copied/i.test(await notice(main)), await notice(main));
    fs.writeFileSync(path.join(QA, 'results', 'obs-url.txt'), await main.eval(`document.getElementById('obsUrl').value`));
  }
};

(async () => {
  const main = await connect('main');
  try { await sections[section](main); }
  catch (e) { record(`${section} section crashed`, false, e.message); await main.shot(path.join(shots, `crash-${section}.png`)).catch(() => {}); }
  finally { main.close(); }
  fs.writeFileSync(out, JSON.stringify(results, null, 1));
  for (const r of results) console.log(r.result, '-', r.name, r.result !== 'PASS' ? JSON.stringify(r.detail)?.slice(0, 400) : '');
})();

sections.dashboard = async main => {
  if (process.env.SKIP_TO_SOURCE) return sections.dashboardTail(main);
  const call = async (route, method, body) => (await fetch('http://127.0.0.1:3297' + route, { method, headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1:3297' }, body: JSON.stringify(body) })).json();
  const st = await api('/api/state');
  const sheet = st.sources.find(s => s.title.includes('Ten Thousand')), csv = st.sources.find(s => s.type === 'csv');
  const b = await call('/api/overlays', 'POST', { sourceId: sheet.id, title: 'Best map vote', tab: 'Form Responses 1', column: 2, question: 'Best map?', style: 'bars', background: 'transparent', characters: [{ name: 'Harbor' }, { name: 'Ruins' }, { name: 'Sky Gate' }] });
  const c = await call('/api/overlays', 'POST', { sourceId: csv.id, title: 'CSV winner', tab: 'CSV responses', column: 1, question: 'Who should win, really?', style: 'cards', background: 'leader', characters: [{ name: 'Kael, the Bold' }, { name: 'Aria' }, { name: 'Zoë 🐉' }] });
  await main.eval('location.reload()'); await sleep(2500);
  // CSV results with tricky content
  const cr = await api(`/api/overlays/${c.id}/results`);
  record('CSV results: quoted comma, case/space-insensitive Aria, blanks excluded, HTML/formula text kept as plain answers', cr.total === 8 && cr.characters.find(x => x.name === 'Aria').votes === 2 && cr.characters.find(x => x.name === 'Kael, the Bold').votes === 1 && cr.unmatched.some(u => u.name.startsWith('<img')), { total: cr.total, chars: cr.characters.map(x => [x.name, x.votes]) });
  await main.shot(path.join(shots, 'ui-dashboard.png'));
  const tiles = await main.eval(`[...document.querySelectorAll('[data-overlay-edit]')].map(t => [t.dataset.overlayEdit, t.querySelector('h3').textContent])`);
  for (const [id, title] of tiles) {
    await main.click(`[data-overlay-edit="${id}"] h3`);
    await main.waitFor(`app.selected === ${JSON.stringify(id)} && app.scan && document.getElementById('saveStatus')`, 15000);
    const shown = await main.eval(`({sel: app.selected, title: document.getElementById('editorTitle').textContent, field: document.getElementById('overlayTitle').value, saveState: document.getElementById('saveStatus').textContent})`);
    record(`Clicking tile “${title}” opens its own editor`, shown.sel === id && shown.field === title, shown);
    const untouched = saved().overlays.find(o => o.id === id);
    await main.click('[data-action="home"]'); await main.waitFor(`!app.draft && document.querySelector('[data-overlay-edit]')`);
    // opening/closing without edits must not rewrite characters/columns
    const again = saved().overlays.find(o => o.id === id);
    record(`Opening “${title}” without edits leaves it unchanged`, JSON.stringify({ ...untouched, updatedAt: 0 }) === JSON.stringify({ ...again, updatedAt: 0 }), { before: untouched.updatedAt, after: again.updatedAt });
  }
  // keyboard: Enter on focused tile
  await main.eval(`document.querySelector('[data-overlay-edit="${tiles[1][0]}"]').focus()`); await main.key('Enter', 'Enter', 13);
  await main.waitFor(`app.selected === ${JSON.stringify(tiles[1][0])}`); record('Enter on a focused tile opens its editor', true, null);
  await main.click('[data-action="home"]'); await main.waitFor(`!app.draft && document.querySelector('[data-overlay-edit]')`);
  // three-dot menu
  const tid = tiles[2][0];
  await main.click(`[data-overlay-edit="${tid}"] .overlay-menu summary`);
  record('Three-dot menu opens', await main.eval(`document.querySelector('[data-overlay-edit="${tid}"] .overlay-menu').open`), null);
  await main.key('Escape', 'Escape', 27);
  const esc = await main.eval(`({open: document.querySelector('[data-overlay-edit="${tid}"] .overlay-menu').open, focus: document.activeElement.matches('[data-overlay-edit="${tid}"] summary')})`);
  record('Esc closes the menu and returns focus to its button', !esc.open && esc.focus, esc);
  await main.click(`[data-overlay-edit="${tid}"] .overlay-menu summary`); await main.clickAt(900, 60);
  record('Clicking outside closes the menu', !(await main.eval(`document.querySelector('[data-overlay-edit="${tid}"] .overlay-menu').open`)), null);
  await main.click(`[data-overlay-edit="${tid}"] .overlay-menu summary`); await main.click(`[data-overlay-edit="${tid}"] [data-action="edit"]`);
  await main.waitFor(`app.selected === ${JSON.stringify(tid)}`); record('Menu → Edit overlay opens that overlay', true, null);
  await main.click('[data-action="home"]'); await main.waitFor(`!app.draft && document.querySelector('[data-overlay-edit]')`);
  // delete dialog: cancel button, Escape, focus
  const openDelete = async () => { if (!(await main.eval(`document.querySelector('[data-overlay-edit="${tid}"] .overlay-menu').open`))) await main.click(`[data-overlay-edit="${tid}"] .overlay-menu summary`); await main.click(`[data-overlay-edit="${tid}"] [data-action="delete-card-overlay"]`); await main.waitFor(`document.querySelector('dialog[open]')`); };
  await openDelete();
  const dlg = await main.eval(`({title: document.querySelector('dialog[open] h2').textContent, copy: document.querySelector('dialog[open] p').textContent, focus: document.activeElement.textContent, modal: document.querySelector('dialog[open]').matches(':modal')})`);
  await main.shot(path.join(shots, 'ui-delete-dialog.png'));
  record('Delete asks for confirmation in a modal dialog with Cancel focused first', dlg.modal && dlg.focus === 'Cancel' && dlg.copy.includes(tiles[2][1]), dlg);
  await main.click('dialog[open] button[value="cancel"]'); await sleep(300);
  const afterCancel = await main.eval(`({exists: !!document.querySelector('[data-overlay-edit="${tid}"]'), dialog: !!document.querySelector('dialog[open]'), focus: document.activeElement.outerHTML.slice(0,80)})`);
  record('Cancel keeps the overlay', afterCancel.exists && !afterCancel.dialog && saved().overlays.some(o => o.id === tid), afterCancel);
  record('Focus returns to the menu after Cancel', /delete-card-overlay|summary/.test(afterCancel.focus), afterCancel.focus);
  await openDelete(); await main.key('Escape', 'Escape', 27); await sleep(300);
  record('After Esc on the dialog, the three-dot menu is left open behind it', null, await main.eval(`document.querySelector('[data-overlay-edit="${tid}"] .overlay-menu').open`));
  record('Escape closes the dialog without deleting', saved().overlays.some(o => o.id === tid) && !(await main.eval(`!!document.querySelector('dialog[open]')`)), null);
  await openDelete(); await main.click('dialog[open] button[value="confirm"]');
  await main.waitFor(`!document.querySelector('[data-overlay-edit="${tid}"]')`);
  record('Confirm deletes the overlay from the dashboard and disk', !saved().overlays.some(o => o.id === tid), await notice(main));
  // Delete from inside the editor (trash icon) — Cancel only
  await main.click(`[data-overlay-edit="${tiles[0][0]}"] h3`); await main.waitFor(`app.selected === ${JSON.stringify(tiles[0][0])} && app.scan`, 15000);
  await main.click('[data-action="delete-overlay"]'); await main.waitFor(`document.querySelector('dialog[open]')`);
  await main.click('dialog[open] button[value="cancel"]'); await sleep(300);
  const ef = await main.eval(`document.activeElement.matches('[data-action="delete-overlay"]')`);
  record('Editor trash button: Cancel keeps overlay and returns focus to the trash button', ef && saved().overlays.some(o => o.id === tiles[0][0]), ef);
  await main.click('[data-action="home"]'); await main.waitFor(`!app.draft && document.querySelector('[data-overlay-edit]')`);
  // Remove source in use
  await sleep(600); await main.eval(`document.querySelector('details.connections').open = true`); await sleep(300);
  await main.click(`[data-action="delete-source"][data-id="${sheet.id}"]`); await main.waitFor(`document.querySelector('dialog[open]')`);
  await main.click('dialog[open] button[value="confirm"]'); await sleep(800);
  record('Removing a source that overlays use is refused with a clear message', /Delete overlays using this source first/.test(await notice(main)), await notice(main));
  fs.writeFileSync(path.join(QA, 'results', 'overlay-b.txt'), b.id);
};
sections.dashboardTail = async main => {
  const st = await api('/api/state'); const sheet = st.sources.find(s => s.title.includes('Ten Thousand'));
  const tiles = await main.eval(`[...document.querySelectorAll('[data-overlay-edit]')].map(t => [t.dataset.overlayEdit, t.querySelector('h3').textContent])`);
  await main.click(`[data-overlay-edit="${tiles[0][0]}"] h3`); await main.waitFor(`app.selected === ${JSON.stringify(tiles[0][0])} && app.scan`, 15000);
  await main.click('[data-action="delete-overlay"]'); await main.waitFor(`document.querySelector('dialog[open]')`);
  await main.click('dialog[open] button[value="cancel"]'); await sleep(300);
  const ef = await main.eval(`document.activeElement.matches('[data-action="delete-overlay"]')`);
  record('Editor trash button: Cancel keeps overlay and returns focus to the trash button', ef && saved().overlays.some(o => o.id === tiles[0][0]), ef);
  await main.click('[data-action="home"]'); await main.waitFor(`!app.draft && document.querySelector('[data-overlay-edit]')`);
  await sleep(600); await main.eval(`document.querySelector('details.connections').open = true`); await sleep(300);
  await main.click(`[data-action="delete-source"][data-id="${sheet.id}"]`); await main.waitFor(`document.querySelector('dialog[open]')`);
  await main.click('dialog[open] button[value="confirm"]'); await sleep(800);
  record('Removing a source that overlays use is refused with a clear message', /Delete overlays using this source first/.test(await notice(main)), await notice(main));
  const unused = st.sources.find(s => !st.overlays.some(o => o.sourceId === s.id));
  if (unused) {
    await sleep(600); await main.eval(`document.querySelector('details.connections').open = true`); await sleep(300);
    await main.click(`[data-action="delete-source"][data-id="${unused.id}"]`); await main.waitFor(`document.querySelector('dialog[open]')`);
    await main.click('dialog[open] button[value="confirm"]'); await sleep(800);
    record('Removing an unused source works', !(await api('/api/state')).sources.some(s => s.id === unused.id), unused.title);
  } else record('Removing an unused source works', null, 'no unused source');
  const ids = (await api('/api/state')).overlays.filter(o => o.title === 'Best map vote').map(o => o.id);
  if (ids.length) fs.writeFileSync(path.join(QA, 'results', 'overlay-b.txt'), ids[0]);
};

sections.switching = async main => {
  const a = fs.readFileSync(path.join(QA, 'results', 'overlay-a.txt'), 'utf8'), b = fs.readFileSync(path.join(QA, 'results', 'overlay-b.txt'), 'utf8');
  await main.click(`#overlayNav [data-id="${a}"]`); await main.waitFor(`app.selected === '${a}' && app.scan`, 15000); await waitSaved(main).catch(() => {});
  // edit A, then immediately switch to B while the save is pending
  await main.click('#overlayTitle'); await main.eval(`document.getElementById('overlayTitle').select()`); await main.type('Switched mid-save A');
  await main.click(`#overlayNav [data-id="${b}"]`);
  await main.waitFor(`app.selected === '${b}' && app.scan`, 15000);
  await sleep(500);
  const A = saved().overlays.find(o => o.id === a), B = saved().overlays.find(o => o.id === b);
  record('Switching overlays during a pending save keeps the first overlay’s edit', A.title === 'Switched mid-save A', A.title);
  record('…and does not copy it into the second overlay', B.title === 'Best map vote', B.title);
  // rapid edits across many fields then leave
  await main.click('#overlayTitle'); await main.eval(`document.getElementById('overlayTitle').select()`);
  for (const ch of 'Map vote rapid'.split('')) await main.type(ch);
  await main.click(`[data-action="style"][data-value="cards"]`); await main.click(`[data-action="style"][data-value="bars"]`); await main.click(`[data-action="style"][data-value="cards"]`);
  await main.click('[data-action="home"]'); await main.waitFor(`!app.draft`);
  await sleep(500);
  const B2 = saved().overlays.find(o => o.id === b);
  record('Rapid edits then leaving the editor saves the final state', B2.title === 'Map vote rapid' && B2.style === 'cards', { title: B2.title, style: B2.style });
};

sections.themes = async main => {
  const ovTargets = (await targets()).filter(t => t.url.includes('/overlay?id='));
  const overlayColors = async () => {
    const list = (await targets()).filter(t => t.url.includes('desktop=1'));
    if (!list.length) return null;
    const ov = await connect(t => t.url.includes('desktop=1'));
    const v = await ov.eval(`(() => { const s = getComputedStyle(document.getElementById('stage')); const r = document.querySelector('.bar-panel, .vote-card'); return [s.getPropertyValue('--broadcast-surface').trim(), s.getPropertyValue('--broadcast-text').trim(), r ? getComputedStyle(r).backgroundColor : null, document.documentElement.dataset.theme].join(' | '); })()`);
    ov.close(); return v;
  };
  const results2 = {};
  if (!(await targets()).some(t => t.url.includes('desktop=1'))) {
    const id = require('node:fs').readFileSync(path.join(__dirname, '..', 'results', 'overlay-a.txt'), 'utf8');
    await main.eval(`window.voteDesktop.openOverlay(${JSON.stringify(id)})`); await sleep(2000);
  }
  for (const theme of ['ube', 'cafe', 'dark']) {
    await choose(main, '#themeSelect', theme); await sleep(700);
    await main.shot(path.join(shots, `theme-${theme}.png`));
    results2[theme] = { studio: await main.eval(`getComputedStyle(document.documentElement).backgroundColor`), overlay: await overlayColors() };
  }
  record('Dark, Ube and Café themes change Studio colors', new Set(Object.values(results2).map(r => r.studio)).size === 3, results2);
  const ov = Object.values(results2).map(r => r.overlay?.split(' | ').slice(0, 3).join('|'));
  record('Broadcast overlay colors stay the same under every Studio theme', ov[0] !== undefined && ov[0] !== null && new Set(ov).size === 1, results2);
  record('Theme choice persists in this profile', (await main.eval(`localStorage.getItem('voteStream:theme')`)) === 'dark', null);
};
