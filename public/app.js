'use strict';

const app = { data: null, draft: null, scan: null, selected: null, busy: false,
  bulkChoicesText: '', titleTouched: false, revision: 0, savedRevision: -1,
  saveTimer: null, saveState: 'pending', saveText: 'Choose a question to start.', scanVersion: 0,
  simulation: null, realWorkspace: null };
let saveQueue = Promise.resolve(true);
const defaultDisplay = { title: true, question: true, total: true, ranks: true, status: true };
const content = document.getElementById('content');
const notice = document.getElementById('notice');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

async function request(url, options = {}) {
  if (app.simulation && url.startsWith('/api/')) return app.simulation.handle(url, options);
  const response = await fetch(url, options);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'Request failed');
  return body;
}
const post = (url, value, method = 'POST') => request(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });

function message(text, error = false) {
  window.VoteFeedback.notify(text, error);
}

async function load() {
  app.data = await request('/api/state');
  render();
}

function renderNav() { window.VoteWorkspace.nav(); }

function render() {
  renderNav();
  if (app.draft) renderEditor(); else renderHome();
}

function renderHome() { window.VoteWorkspace.home(); }
function renderEditor() { window.VoteWorkspace.editor(); }

function setSaveState(text, state = 'pending') {
  app.saveText = text;
  app.saveState = state;
  const status = document.getElementById('saveStatus');
  if (status) { status.textContent = text; status.dataset.state = state; }
  const retry = document.getElementById('retrySave');
  if (retry) retry.hidden = state !== 'error';
}

function sendPreview(results) {
  const frame = document.querySelector('#previewBox iframe');
  if (!frame || !app.draft) return;
  const d = app.draft;
  frame.contentWindow.postMessage({ type: 'vote-stream:preview', overlay: {
    title: d.title, question: d.question, style: d.style, background: d.background, display: d.display, appearance: d.appearance
  } }, location.origin);
  if (results) frame.contentWindow.postMessage({ type: 'vote-stream:results', results }, location.origin);
}

function syncEditorChrome() {
  if (!app.draft) return;
  renderNav();
  document.getElementById('editorEyebrow').textContent = app.selected ? 'EDIT OVERLAY' : 'NEW OVERLAY';
  document.getElementById('editorTitle').textContent = app.selected ? app.draft.title : 'Build your overlay.';
  const panel = document.getElementById('obsPanel');
  panel.hidden = !app.selected;
  if (!app.selected) return;
  document.getElementById('obsUrl').value = `${location.origin}/overlay?id=${app.selected}`;
  document.getElementById('openOverlayLink').href = `/overlay?id=${app.selected}`;
  const box = document.getElementById('previewBox');
  const frame = box.querySelector('iframe');
  if (!frame || frame.dataset.overlayId !== app.selected) {
    const next = document.createElement('iframe');
    next.title = 'Overlay preview';
    next.dataset.overlayId = app.selected;
    next.src = app.simulation ? '/overlay?simulation=1&preview=1' : `/overlay?id=${app.selected}&preview=1`;
    box.replaceChildren(next);
  }
  sendPreview();
}

function refreshDesignControls() {
  document.querySelectorAll('[data-action="style"], [data-action="background"]').forEach(button => {
    const active = app.draft[button.dataset.action] === button.dataset.value;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  document.querySelectorAll('[data-appearance]').forEach(input => { const value = app.draft.appearance?.[input.dataset.appearance] ?? window.VoteAppearance.defaults[input.dataset.appearance]; if(input.type === 'checkbox') input.checked = value; else input.value = value; });
  document.querySelectorAll('[data-display]').forEach(input => { input.checked = app.draft.display[input.dataset.display]; });
}

function draftProblem() {
  const d = app.draft;
  if (!d || !app.scan || !d.question || !d.tab) return 'Choose a question to save this overlay.';
  if (!d.title.trim()) return 'Enter an overlay title to save.';
  if (d.characters.some(item => !item.name.trim())) return 'Name or remove the empty choice to save.';
  return '';
}

function scheduleAutosave(delay = 350) {
  if (!app.draft) return;
  app.revision++;
  clearTimeout(app.saveTimer);
  sendPreview();
  const problem = draftProblem();
  if (problem) { setSaveState(problem); return; }
  setSaveState('Saving…', 'saving');
  app.saveTimer = setTimeout(() => { app.saveTimer = null; persistDraft(); }, delay);
}

async function persistDraft() {
  clearTimeout(app.saveTimer); app.saveTimer = null;
  const draft = app.draft;
  if (!draft) return true;
  const problem = draftProblem();
  if (problem) { setSaveState(problem); return false; }
  const snapshot = structuredClone(draft), revision = app.revision;
  const task = saveQueue.then(async () => {
    const result = draft.id ? await post(`/api/overlays/${draft.id}`, snapshot, 'PUT') : await post('/api/overlays', snapshot);
    draft.id = result.id;
    const index = app.data.overlays.findIndex(item => item.id === result.id);
    if (index < 0) app.data.overlays.push(result); else app.data.overlays[index] = result;
    if (app.draft === draft) {
      app.selected = result.id;
      app.savedRevision = Math.max(app.savedRevision, revision);
      if (app.revision === revision) setSaveState('All changes saved', 'saved');
      syncEditorChrome();
      loadStats();
    }
    return true;
  }).catch(error => {
    if (app.draft === draft) {
      setSaveState(`Could not save: ${error.message}`, 'error');
    }
    return false;
  });
  saveQueue = task;
  return task;
}

async function leaveEditor() {
  if (!app.draft) return true;
  clearTimeout(app.saveTimer); app.saveTimer = null;
  const problem = draftProblem();
  if (problem) {
    await saveQueue;
    if (app.revision > app.savedRevision && !await window.VoteFeedback.confirm(`${problem} Leave without saving these unfinished changes?`, {title:'Leave unfinished changes?',accept:'Leave without saving'})) return false;
    return true;
  }
  if (app.revision > app.savedRevision) return persistDraft();
  return saveQueue;
}

async function showHome() {
  if (!await leaveEditor()) return;
  app.draft = null; app.selected = null; app.scanVersion++;
  render();
}

function renderCharacters() {
  const list = document.getElementById('characterList');
  if (!list) return;
  list.innerHTML = app.draft.characters.length ? app.draft.characters.map((item, index) => `<div class="choice">
    <label class="thumb" title="Upload portrait"><input class="visually-hidden" type="file" data-image="${index}" accept="image/png,image/jpeg,image/webp,image/gif" aria-label="Upload portrait for ${esc(item.name || 'choice')}">${item.image ? `<img src="${esc(item.image)}" alt="">` : window.VoteIcons.render('image')}</label>
    <div class="choice-fields"><input data-character="${index}" data-property="name" value="${esc(item.name)}" placeholder="Display name" aria-label="Character name">
      <input data-character="${index}" data-property="aliases" value="${esc((item.aliases || []).join(', '))}" placeholder="Alternative answers, separated by commas" aria-label="Aliases">${item.image ? `<button class="photo-color" data-action="photo-color" data-index="${index}">Pick color from photo</button>` : ''}</div>
    <div class="field color-field"><label for="choiceColor${index}">Color</label><input id="choiceColor${index}" type="color" data-character="${index}" data-property="color" value="${esc(item.color || '#7c6cff')}"></div>
    <button class="remove" title="Remove choice" aria-label="Remove choice ${esc(item.name)}" data-action="remove-character" data-index="${index}">${window.VoteIcons.render('close')}</button></div>`).join('')
    : `<div class="empty"><strong>No choices yet</strong>Paste the Form options above to show them before anyone votes.</div>`;
}

async function loadScan(tab) {
  const draft = app.draft, version = ++app.scanVersion;
  clearTimeout(app.saveTimer); app.saveTimer = null;
  app.scan = null;
  setSaveState('Reading questions…', 'saving');
  render();
  try {
    const params = tab ? `?tab=${encodeURIComponent(tab)}` : '';
    const scan = await request(`/api/sources/${draft.sourceId}/scan${params}`);
    if (app.draft !== draft || version !== app.scanVersion) return;
    app.scan = scan;
    draft.tab = scan.tab;
    if (!scan.columns.some(col => col.index === draft.column)) draft.column = scan.columns.find(col => col.index > 0)?.index ?? scan.columns[0]?.index ?? 0;
    draft.question = scan.columns.find(col => col.index === draft.column)?.name || '';
    if (!app.titleTouched) draft.title = draft.question;
    if (draft.characters.length === 0) seedCharacters();
    render();
    scheduleAutosave(0);
  } catch (error) {
    if (app.draft !== draft || version !== app.scanVersion) return;
    setSaveState('Choose a question to start.'); message(error.message, true); render();
  }
}

function normalizeAnswer(value) { return String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase(); }

function addNames(names) {
  const existing = new Set(app.draft.characters.flatMap(c => [c.name, ...(c.aliases || [])]).map(normalizeAnswer));
  let added = 0;
  for (const value of names) {
    const name = String(value).trim().slice(0, 100);
    const key = normalizeAnswer(name);
    if (!key || existing.has(key)) continue;
    if (app.draft.characters.length >= 200) break;
    app.draft.characters.push({ id: crypto.randomUUID(), name, aliases: [], color: defaultColor(app.draft.characters.length), image: null });
    existing.add(key);
    added++;
  }
  return added;
}

function seedCharacters() {
  const answers = app.scan?.columns.find(col => col.index === app.draft.column)?.answers || [];
  return addNames(answers.map(item => item.name));
}

async function syncAnswers() {
  const params = new URLSearchParams({ tab: app.draft.tab });
  app.scan = await request(`/api/sources/${app.draft.sourceId}/scan?${params}`);
  const added = seedCharacters();
  renderCharacters();
  if (added) scheduleAutosave(0);
  message(added ? `${added} new choice${added === 1 ? '' : 's'} added.` : 'All answers seen in the Sheet are already listed.');
}

function defaultColor(index) { return ['#9d85ff','#ff738b','#51cfb5','#ffba69','#6aa8ff','#dd82dc'][index % 6]; }

async function openNew() {
  if (!app.data.sources.length) return message('Connect a Google Sheet or import a CSV first.', true);
  if (!await leaveEditor()) return;
  app.selected = null;
  app.bulkChoicesText = '';
  app.titleTouched = false;
  app.draft = { title: '', sourceId: app.data.sources[0].id, tab: '', column: 1,
    question: '', style: 'bars', background: 'transparent', appearance: window.VoteAppearance.normalize(), display: { ...defaultDisplay }, characters: [] };
  app.revision = 0; app.savedRevision = 0;
  await loadScan();
}

async function openEdit(id) {
  if (!await leaveEditor()) return;
  const item = app.data.overlays.find(item => item.id === id);
  if (!item) return;
  app.selected = id;
  app.bulkChoicesText = '';
  app.titleTouched = true;
  app.draft = { ...structuredClone(item), appearance: window.VoteAppearance.normalize(item.appearance), display: { ...defaultDisplay, ...(item.display || {}) } };
  app.revision = 0; app.savedRevision = 0;
  await loadScan(item.tab);
}

async function deleteOverlay(id) {
  const item = app.data.overlays.find(overlay => overlay.id === id);
  if (!item || !await window.VoteFeedback.confirm(`Delete “${item.title}”? This cannot be undone.`, {title:'Delete this overlay?',accept:'Delete overlay'})) return;
  if (app.selected === id) { clearTimeout(app.saveTimer); app.saveTimer = null; await saveQueue; }
  await request(`/api/overlays/${id}`, { method: 'DELETE' });
  if (app.selected === id) { app.draft = null; app.selected = null; }
  await load(); message('Overlay deleted.');
}

async function loadStats() {
  const target = document.getElementById('resultStats');
  if (!target || !app.selected) return;
  try {
    const result = await request(`/api/overlays/${app.selected}/results`);
    if (!target.isConnected) return;
    sendPreview(result);
    const newChoices = result.unmatchedCount ?? result.unmatched.length;
    target.innerHTML = `<div class="stat"><strong>${result.total}</strong>votes cast</div><div class="stat"><strong>${result.characters.length}</strong>choices shown</div><div class="stat ${newChoices ? 'warning' : ''}"><strong>${newChoices}</strong>new choices</div>`;
    if (newChoices) target.innerHTML += `<div class="hint">Shown automatically: ${esc(result.unmatched.slice(0, 5).map(item => `${item.name} (${item.votes})`).join(', '))}. Use “Add answers seen in Sheet” to customize portraits and colors.</div>`;
  } catch (error) { if (target.isConnected) target.textContent = error.message; }
}

async function imageColor(file) {
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 48;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0, 48, 48); bitmap.close();
    const pixels = context.getImageData(0, 0, 48, 48).data;
    const buckets = new Map();
    for (let i = 0; i < pixels.length; i += 16) {
      const [r,g,b,a] = pixels.slice(i, i + 4);
      const max = Math.max(r,g,b), min = Math.min(r,g,b), saturation = max - min;
      if (a <= 180 || saturation <= 35 || r + g + b <= 110 || r + g + b >= 690) continue;
      let hue = max === r ? (g - b) / saturation : max === g ? 2 + (b - r) / saturation : 4 + (r - g) / saturation;
      hue = (hue * 60 + 360) % 360;
      const bucket = Math.floor(hue / 30);
      const entry = buckets.get(bucket) || { weight: 0, channels: [0, 0, 0] };
      entry.weight += saturation;
      entry.channels[0] += r * saturation;
      entry.channels[1] += g * saturation;
      entry.channels[2] += b * saturation;
      buckets.set(bucket, entry);
    }
    if (!buckets.size) return null;
    const best = [...buckets.values()].sort((a, b) => b.weight - a.weight)[0];
    return '#' + best.channels.map(value => Math.round(value / best.weight).toString(16).padStart(2, '0')).join('');
  } catch { return null; }
}

async function uploadImage(file, index) {
  if (file.size > 5 * 1024 * 1024) return message('Image must be under 5 MB.', true);
  try {
    const color = await imageColor(file);
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    const result = await post('/api/images', { data: btoa(binary) });
    app.draft.characters[index].image = result.url;
    if (color) app.draft.characters[index].color = color;
    renderCharacters(); scheduleAutosave(0); message('Portrait added.');
  } catch (error) { message(error.message, true); }
}

document.addEventListener('click', async event => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const action = button.dataset.action;
  try {
    if (action === 'home') await showHome();
    else if (action === 'new') await openNew();
    else if (action === 'edit') await openEdit(button.dataset.id);
    else if (action === 'retry-save') await persistDraft();
    else if (action === 'add-character') { app.draft.characters.push({ id: crypto.randomUUID(), name: '', aliases: [], color: defaultColor(app.draft.characters.length), image: null }); renderCharacters(); scheduleAutosave(); }
    else if (action === 'add-bulk-choices') {
      const added = addNames(app.bulkChoicesText.split(/\r?\n/));
      app.bulkChoicesText = ''; document.getElementById('bulkChoices').value = '';
      renderCharacters();
      if (added) scheduleAutosave(0);
      message(added ? `${added} choice${added === 1 ? '' : 's'} added.` : 'No new choices found. Paste one choice per line.');
    }
    else if (action === 'sync-answers') await syncAnswers();
    else if (action === 'remove-character') { app.draft.characters.splice(Number(button.dataset.index), 1); renderCharacters(); scheduleAutosave(0); }
    else if (action === 'photo-color') {
      const index = Number(button.dataset.index);
      const response = await fetch(app.draft.characters[index].image);
      if (!response.ok) throw new Error('Portrait could not be loaded');
      const color = await imageColor(await response.blob());
      if (!color) throw new Error('No strong color was found in this portrait. Choose a color manually.');
      app.draft.characters[index].color = color;
      renderCharacters(); scheduleAutosave(0); message('Color picked from portrait.');
    }
    else if (action === 'reset-appearance') { app.draft.appearance = window.VoteAppearance.normalize({enlargeLeader:app.draft.appearance.enlargeLeader}); refreshDesignControls(); scheduleAutosave(150); }
    else if (action === 'display-preset') {
      app.draft.display = button.dataset.value === 'full' ? { ...defaultDisplay }
        : { title: button.dataset.value === 'title', question: false, total: false, ranks: true, status: false };
      refreshDesignControls(); scheduleAutosave(150);
    }
    else if (action === 'style' || action === 'background') { app.draft[action] = button.dataset.value; refreshDesignControls(); scheduleAutosave(150); }
    else if (action === 'copy') { if (await persistDraft()) { const text = document.getElementById('obsUrl').value; if (window.voteDesktop) await window.voteDesktop.copyText(text); else await navigator.clipboard.writeText(text); message('OBS URL copied.'); } }
    else if (action === 'delete-overlay' || action === 'delete-card-overlay') await deleteOverlay(button.dataset.id || app.selected);
    else if (action === 'delete-source') {
      if (!await window.VoteFeedback.confirm('Remove this data source?', {title:'Remove source?',accept:'Remove source'})) return;
      await request(`/api/sources/${button.dataset.id}`, { method: 'DELETE' }); await load(); message('Data source removed.');
    } else if (action === 'signin') { if (window.voteDesktop) await window.voteDesktop.signIn(); else location.href = '/oauth/start'; }
    else if (action === 'signout') { if (!await window.VoteFeedback.confirm('Disconnect Google from this app?', {title:'Disconnect Google?',accept:'Disconnect'})) return; await post('/api/sign-out', {}); await load(); }
  } catch (error) { message(error.message, true); }
});

document.addEventListener('input', event => {
  if (event.target.id === 'bulkChoices') app.bulkChoicesText = event.target.value;
  if (event.target.dataset.appearance && app.draft && event.target.type !== 'checkbox') { app.draft.appearance = window.VoteAppearance.normalize({...app.draft.appearance,[event.target.dataset.appearance]:event.target.value}); scheduleAutosave(150); }
  const field = event.target.dataset.field;
  if (field && app.draft) { app.draft[field] = event.target.value; if (field === 'title') app.titleTouched = true; scheduleAutosave(); }
  const index = event.target.dataset.character;
  if (index !== undefined && app.draft) {
    const prop = event.target.dataset.property;
    app.draft.characters[Number(index)][prop] = prop === 'aliases'
      ? event.target.value.split(',').map(value => value.trim()).filter(Boolean) : event.target.value;
    scheduleAutosave();
  }
});

document.addEventListener('change', async event => {
  if (event.target.id === 'sourceSelect') {
    app.draft.sourceId = event.target.value; app.draft.characters = []; app.draft.column = 1; await loadScan();
  } else if (event.target.id === 'tabSelect') {
    app.draft.characters = []; app.draft.column = 1; await loadScan(event.target.value);
  } else if (event.target.id === 'columnSelect') {
    app.draft.column = Number(event.target.value);
    app.draft.question = app.scan.columns.find(col => col.index === app.draft.column)?.name || '';
    if (!app.titleTouched) app.draft.title = app.draft.question;
    app.draft.characters = []; seedCharacters(); renderCharacters();
    if (!app.titleTouched) document.querySelector('[data-field="title"]').value = app.draft.title;
    scheduleAutosave(0);
  } else if (event.target.dataset.appearance && app.draft && event.target.type === 'checkbox') {
    app.draft.appearance = window.VoteAppearance.normalize({...app.draft.appearance,[event.target.dataset.appearance]:event.target.checked}); scheduleAutosave(150);
  } else if (event.target.dataset.display && app.draft) {
    app.draft.display[event.target.dataset.display] = event.target.checked;
    scheduleAutosave(150);
  } else if (event.target.dataset.image !== undefined) {
    if (event.target.files[0]) await uploadImage(event.target.files[0], Number(event.target.dataset.image));
  } else if (event.target.id === 'csvFile' && event.target.files[0]) {
    try { const file = event.target.files[0]; await post('/api/csv', { name: file.name, text: await file.text() }); await load(); message('CSV imported for preview.'); }
    catch (error) { message(error.message, true); }
  }
});

document.addEventListener('submit', async event => {
  if (event.target.id !== 'sheetForm') return;
  event.preventDefault();
  try { await post('/api/sources', { url: document.getElementById('sheetUrl').value }); await load(); message('Google Sheet connected. Choose a question in a new overlay.'); }
  catch (error) { message(error.message, true); }
});

content.addEventListener('load', event => {
  if (event.target.matches('#previewBox iframe')) { sendPreview(); if (app.simulation && app.selected) loadStats(); }
}, true);
document.getElementById('homeNav').addEventListener('click', showHome);
document.getElementById('newNav').addEventListener('click', openNew);

window.voteApp = {
  async startPractice() {
    if (app.simulation) return true;
    if (!await leaveEditor()) return false;
    const keys = ['data','draft','scan','selected','bulkChoicesText','titleTouched','revision','savedRevision','saveState','saveText'];
    app.realWorkspace = Object.fromEntries(keys.map(key => [key, app[key]]));
    app.simulation = new window.VoteSimulation();
    app.data = structuredClone(app.simulation.state()); app.draft = null; app.selected = null; app.scan = null;
    app.bulkChoicesText = ''; app.titleTouched = false; app.revision = 0; app.savedRevision = 0; app.scanVersion++;
    notice.hidden = true; render(); return true;
  },
  async finishPractice() {
    if (!app.simulation) return;
    clearTimeout(app.saveTimer); app.saveTimer = null; await saveQueue;
    const real = app.realWorkspace;
    app.simulation = null; app.realWorkspace = null; Object.assign(app, real); app.scanVersion++;
    notice.hidden = true; render();
  },
  home: showHome,
  async editor() { if (!app.draft) await openNew(); await persistDraft(); },
  async addChoices() { addNames(['Itadori','Tojo','Goku','Saitama']); renderCharacters(); scheduleAutosave(0); await persistDraft(); },
  async style(value) { app.draft.style = value; refreshDesignControls(); scheduleAutosave(0); await persistDraft(); },
  async details(preset) {
    app.draft.display = preset === 'full' ? { ...defaultDisplay } : { title: preset === 'title', question: false, total: false, ranks: true, status: false };
    refreshDesignControls(); scheduleAutosave(0); await persistDraft();
  },
  async votes() { app.simulation.cast('Tojo', 2); app.simulation.cast('Saitama', 3); app.simulation.cast('Goku'); await loadStats(); },
  results: () => app.simulation?.results(app.selected),
  async menu() { await showHome(); const menu = document.querySelector('.overlay-menu'); if (menu) menu.open = true; }
};
load().then(() => window.dispatchEvent(new Event('vote:ready'))).catch(error => { content.innerHTML = `<div class="loading">${esc(error.message)}</div>`; });
