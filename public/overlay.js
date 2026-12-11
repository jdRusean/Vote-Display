'use strict';

const params = new URLSearchParams(location.search);
const overlayId = params.get('id');
const stage = document.getElementById('stage');
const list = document.getElementById('list');
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const isPreview = params.has('preview');
const isSimulation = params.has('simulation');
if (isPreview) document.body.classList.add('preview');
let previousSignature = '';
let wasError = false;
let stopped = false;
let latestResults = null;
let previewSettings = null;
const failedImages = new Set();
const crown = '<span class="crown" aria-label="First place"><svg viewBox="0 0 64 64" aria-hidden="true"><path d="M7 19 18 31 31 12 45 31 57 19 52 46H12L7 19Zm7 32h36v6H14v-6Z"/></svg></span>';

function itemMarkup(character, rank, style, winner) {
  const name = escapeHtml(character.name);
  const initial = escapeHtml(String(character.name).trim().slice(0, 1).toUpperCase());
  const voteLabel = character.votes === 1 ? 'vote' : 'votes';
  const color = /^#[0-9a-fA-F]{6}$/.test(character.color) ? character.color : '#9c85ff';
  const portrait = character.image && !failedImages.has(character.image) && /^\/images\/[0-9a-f-]+\.(png|jpg|webp|gif)$/.test(character.image)
    ? `<img src="${character.image}" alt="">` : '';
  if (style === 'cards') return `<article data-choice-id="${escapeHtml(character.id)}" class="vote-card ${winner ? 'winner' : ''}" style="--accent:${color}">
    <div class="card-portrait">${portrait || `<span class="card-monogram">${initial}</span>`}<span class="rank">#${rank}</span>${winner ? crown : ''}<div class="card-score">${character.percentage}%</div><div class="card-count">${character.votes} ${voteLabel}</div></div>
    <div class="card-name">${name}</div><div class="card-stripe"></div></article>`;
  return `<article data-choice-id="${escapeHtml(character.id)}" class="bar-row ${winner ? 'winner' : ''}" style="--accent:${color}">
    <div class="portrait-frame">${portrait || `<span>${initial}</span>`}<span class="rank">#${rank}</span>${winner ? crown : ''}</div>
    <div class="bar-panel"><div class="bar-top"><span class="bar-name">${name}</span><span class="bar-score">${character.percentage}% <small>· ${character.votes} ${voteLabel}</small></span></div>
    <div class="bar-track" role="meter" aria-label="${name} vote share" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${character.percentage}"><div class="bar-fill" style="width:${Math.min(100, Math.max(0, character.percentage))}%"></div></div></div></article>`;
}

function show(data) {
  latestResults = data;
  stage.dataset.state = 'ready';
  const overlay = { ...data.overlay, ...(isPreview ? previewSettings : null) };
  const appearance = window.VoteAppearance.normalize(overlay.appearance);
  stage.style.setProperty('--broadcast-surface',appearance.containerColor);
  stage.style.setProperty('--broadcast-text',appearance.textColor);
  stage.style.setProperty('--broadcast-muted',appearance.textColor);
  stage.classList.toggle('enlarge-leader',appearance.enlargeLeader);
  const { characters } = data;
  const visible = characters.filter(item => !item.hidden);
  const display = { title: true, question: true, total: true, ranks: true, status: true, ...(overlay.display || {}) };
  stage.dataset.style = overlay.style;
  stage.dataset.background = overlay.background;
  stage.classList.toggle('hide-ranks', !display.ranks);
  stage.style.setProperty('--leader', visible[0]?.color || '#5d53a6');
  document.querySelector('.overlay-header').hidden = !(display.title || display.question || display.total);
  document.querySelector('.title-lockup').hidden = !(display.title || display.question);
  document.getElementById('title').hidden = !display.title;
  document.getElementById('question').hidden = !display.question;
  document.getElementById('totalBox').hidden = !display.total;
  document.querySelector('footer').hidden = !display.status;
  document.getElementById('title').textContent = overlay.title;
  document.getElementById('question').textContent = overlay.question;
  document.getElementById('total').textContent = data.total;
  document.getElementById('connection').textContent = data.simulation ? '● PRACTICE — SIMULATED VOTES' : data.live ? '● LIVE FROM GOOGLE SHEETS' : '● CSV PREVIEW — NOT LIVE';
  document.getElementById('updated').textContent = `UPDATED ${new Date(data.updatedAt).toLocaleTimeString()}`;
  const signature = JSON.stringify([overlay.style, failedImages.size, visible.map(item => [item.id, item.name, item.image, item.color, item.votes, item.percentage])]);
  if (signature !== previousSignature) {
    window.VoteBroadcast.render(list, visible.length ? visible.map((item, index) => itemMarkup(item, index + 1, overlay.style, item.votes > 0 && item.votes === visible[0].votes)).join('')
      : '<div class="broadcast-empty" role="status"><strong>The stage is ready.</strong><span>Add choices in Studio to show them here before voting begins.</span></div>');
    previousSignature = signature;
  }
  wasError = false;
}

// A portrait that cannot be decoded (missing or damaged file) falls back to the
// choice's initial instead of a broken-image icon.
window.addEventListener('error', event => {
  if (event.target?.tagName !== 'IMG') return;
  failedImages.add(new URL(event.target.src).pathname);
  if (latestResults) show(latestResults);
}, true);

window.addEventListener('message', event => {
  if (!isPreview || event.origin !== location.origin || event.source !== window.parent) return;
  if (event.data?.type === 'vote-stream:preview') {
    previewSettings = event.data.overlay;
    if (latestResults) show(latestResults);
  } else if (event.data?.type === 'vote-stream:results' && (isSimulation || event.data.results?.overlay?.id === overlayId)) {
    show(event.data.results);
  }
});
window.addEventListener('vote:demo-results', event => { if (isSimulation && event.detail) show(event.detail); });

async function poll() {
  if (stopped) return;
  if (!overlayId) { document.getElementById('title').textContent = 'Overlay link is missing an ID'; window.VoteBroadcast.render(list,'<div class="broadcast-empty" role="alert"><strong>Open a saved overlay from Studio.</strong><span>This link does not identify an overlay.</span></div>'); return; }
  try {
    const response = await fetch(`/api/overlays/${encodeURIComponent(overlayId)}/results`, { cache: 'no-store' });
    const body = await response.json();
    if (response.status === 404) { stopped = true; throw new Error('This overlay was deleted'); }
    if (!response.ok) throw new Error(body.error || 'Unable to load votes');
    show(body);
  } catch (error) {
    stage.dataset.state = 'error';
    if (!latestResults) window.VoteBroadcast.render(list,`<div class="broadcast-empty" role="alert"><strong>Results are unavailable.</strong><span>${escapeHtml(error.message)}</span></div>`);
    document.getElementById('connection').textContent = '● CONNECTION ISSUE';
    document.getElementById('updated').textContent = error.message;
    wasError = true;
  } finally { if (!stopped) setTimeout(poll, wasError ? 8000 : 4000); }
}
if (isSimulation) document.getElementById('title').textContent = 'Practice overlay';
else poll();
