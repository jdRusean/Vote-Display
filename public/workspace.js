'use strict';
/* Screen composition only. Data, saving, voting and navigation actions stay in app.js. */
(() => {
  const icon = name => window.VoteIcons.render(name);
  document.querySelectorAll('[data-icon]').forEach(node => { node.innerHTML = icon(node.dataset.icon); });
  let previewObserver, designObserver;
  function fitPreview() {
    const box = document.getElementById('previewBox'); if (!box) return;
    const cards = app.draft?.style === 'cards', width = cards ? 768 : 640, height = cards ? 432 : 400;
    box.style.setProperty('--preview-width', `${width}px`);
    box.style.setProperty('--preview-height', `${height}px`);
    box.style.setProperty('--preview-scale', Math.min(box.clientWidth / width, box.clientHeight / height));
  }
  const heading = (number, name, copy, glyph) => `<span class="section-number">${number}</span><span class="group-heading"><strong>${name}</strong><small>${copy}</small></span>${icon(glyph)}${icon('chevronDown')}`;
  function nav() {
    const home = document.getElementById('homeNav');
    home.classList.toggle('active', !app.draft);
    home.setAttribute('aria-current', !app.draft ? 'page' : 'false');
    document.getElementById('overlayNav').innerHTML = app.data.overlays.map(item =>
      `<button class="${app.selected === item.id ? 'active' : ''}" aria-current="${app.selected === item.id ? 'page' : 'false'}" data-action="edit" data-id="${item.id}" title="${esc(item.title)}">${icon(item.style === 'bars' ? 'overlay' : 'image')}<span>${esc(item.title)}</span></button>`).join('') || '<p class="nav-empty">Your saved overlays<br>will live here.</p>';
    document.getElementById('overlayCount').textContent = app.data.overlays.length;
    const badge = document.getElementById('accountBadge');
    badge.textContent = !app.data.auth.configured ? 'Google setup needed' : app.data.auth.signedIn ? 'Google connected' : 'Google not connected';
    badge.dataset.connected = String(app.data.auth.signedIn);
    document.getElementById('breadcrumb').innerHTML = app.draft ? `<span>Workspace</span><span class="breadcrumb-divider">/</span><strong>${app.selected ? esc(app.draft.title) : 'New overlay'}</strong>` : '<strong>Workspace</strong><span class="breadcrumb-divider">/</span><span>Overview</span>';
    document.body.classList.toggle('editing', Boolean(app.draft));
  }
  function miniature(item) {
    const characters = (item.characters || []).slice(0, 3);
    const portrait = c => c.image ? `<img src="${esc(c.image)}" alt="" loading="lazy">` : `<span>${esc(c.name.trim().slice(0, 1).toUpperCase())}</span>`;
    return `<div class="tile-design ${item.style === 'cards' ? 'mini-cards' : 'mini-bars'}" aria-hidden="true">${characters.length ? characters.map(c => {
      const color = /^#[\da-f]{6}$/i.test(c.color) ? c.color : 'var(--color-primary)';
      return `<div class="mini-choice" style="--choice-color:${color}"><div class="mini-portrait">${portrait(c)}</div><div class="mini-content"><span>${esc(c.name)}</span><i></i></div></div>`;
    }).join('') : `<div class="mini-placeholder">${icon('overlay')}<span>Your next audience moment</span></div>`}</div>`;
  }
  function tile(item, sources) {
    const source = sources.find(source => source.id === item.sourceId);
    return `<article class="overlay-card" data-overlay-edit="${item.id}" tabindex="0" aria-label="Edit ${esc(item.title)}">
      <div class="tile-art"><span class="tile-caption">DESIGN PREVIEW</span>${miniature(item)}<span class="tile-type">${icon(item.style === 'bars' ? 'overlay' : 'image')}${item.style === 'bars' ? 'Health bars' : 'Portrait cards'}</span></div>
      <details class="overlay-menu"><summary aria-label="More options for ${esc(item.title)}" title="More options">${icon('more')}</summary><div class="overlay-menu-list"><button aria-label="Edit overlay" data-action="edit" data-id="${item.id}">${icon('edit')}Edit overlay</button><button aria-label="Delete overlay" class="delete-option" data-action="delete-card-overlay" data-id="${item.id}">${icon('trash')}Delete overlay</button></div></details>
      <div class="tile-info"><div class="tile-meta"><span class="badge" data-tone="${source?.type === 'csv' ? 'info' : 'success'}">${source?.type === 'csv' ? 'CSV preview' : 'Google Sheet'}</span><span>${item.characters?.length || 0} choices</span></div><h3>${esc(item.title)}</h3><p>${esc(item.question || 'Question not set')}</p></div>
      <div class="tile-footer"><span title="${esc(source?.title || 'Source unavailable')}">${icon('sheet')}${esc(source?.title || 'Source unavailable')}</span><a class="secondary button-link" href="/overlay?id=${item.id}" target="_blank" rel="noopener">Open overlay${icon('external')}</a></div>
    </article>`;
  }
  function home() {
    previewObserver?.disconnect();
    designObserver?.disconnect();
    const {auth, sources, overlays} = app.data;
    content.innerHTML = `<div class="content-wrap dashboard">
      <header class="workspace-heading" data-tour="welcome"><div><div class="eyebrow">YOUR STREAM WORKSPACE</div><h1>${overlays.length ? 'Ready for your next stream.' : 'Give your audience a voice.'}</h1><p class="subtle">${overlays.length ? 'Your overlays, ready whenever you are.' : 'Connect your responses. Build an overlay. Let the votes roll in.'}</p></div><button class="primary" data-action="new" data-tour="new" ${sources.length ? '' : 'disabled'}>${icon('add')}New overlay</button></header>
      ${!overlays.length ? `<div class="welcome-strip"><div class="welcome-symbol">${icon('overlay')}</div><div><strong>Your first audience moment starts here</strong><p>Bring in a Google Sheet for live results, or try a CSV first.</p></div><ol><li><b>01</b>Connect</li><li><b>02</b>Customize</li><li><b>03</b>Go live</li></ol></div>` : ''}
      <section class="overlay-library" data-tour="saved"><div class="library-heading"><div><h2>Your overlays <span class="count-label">${overlays.length}</span></h2><p>${overlays.length ? 'Open a result on your desktop, or use its menu to keep editing.' : 'Your saved designs will appear here.'}</p></div><span class="library-note">${icon('window')}Made for OBS</span></div>
      ${overlays.length ? `<div class="overlay-grid">${overlays.map(item=>tile(item,sources)).join('')}</div>` : `<div class="library-empty">${icon('image')}<strong>A blank canvas for your next stream</strong><span>${sources.length ? 'Your source is connected. Create an overlay to get started.' : 'Start with a response source below, then create your first overlay.'}</span>${sources.length ? `<button class="secondary" data-action="new">${icon('add')}Create your first overlay</button>` : ''}</div>`}</section>
      <details class="connections" ${!overlays.length ? 'open' : ''}><summary><span class="connection-heading">${icon('sheet')}<strong>Connections & sources</strong><span class="count-label">${sources.length}</span></span><span class="connection-summary">${auth.signedIn ? 'Google connected' : 'Connect or import responses'}${icon('chevronDown')}</span></summary><div class="connections-body">
      <div class="setup-grid"><section class="connection-account" data-tour="google"><div class="section-kicker">01 / ACCOUNT</div><h2>Google connection</h2>
      ${auth.configured ? auth.signedIn ? `<span class="badge" data-tone="success">${icon('check')}Connected on this computer</span><p class="subtle small">Your login is saved for future streams. Google Testing mode requires a new sign-in after seven days.</p><div class="actions"><button class="secondary" data-action="signin">Reconnect Google</button><button class="ghost-button" data-action="signout">Sign out</button></div>` : `<p class="subtle small">Sign in with the account that can view your Form response sheet.</p><a class="secondary button-link" href="/oauth/start">Sign in with Google${icon('external')}</a>` : `<div class="hint">The developer needs to add Google desktop OAuth credentials to <code>config/google-oauth.json</code> before live Sheets can connect.</div>`}</section>
      <section class="connection-import" data-tour="sheet"><div class="section-kicker">02 / RESPONSES</div><h2>Add a response source</h2><p class="subtle small">Connect the Google Sheet linked to your Form. We’ll find its questions.</p><form id="sheetForm" class="form-row"><div class="field"><label for="sheetUrl">Google Sheets URL</label><input id="sheetUrl" type="url" placeholder="https://docs.google.com/spreadsheets/d/…" required></div><button class="primary" ${auth.signedIn ? '' : 'disabled'}>Connect</button></form><div class="csv-import"><div><strong>Or import a CSV</strong><span>Design preview only · does not update live</span></div><input id="csvFile" type="file" accept=".csv,text/csv" aria-label="Import CSV"></div></section></div>
      <section class="source-library"><div class="library-heading"><h3>Connected sources</h3><span class="muted small">One source can power several overlays</span></div>${sources.length ? `<div class="source-list">${sources.map(source=>`<div class="source-card"><div class="source-meta"><div class="source-icon">${icon('sheet')}</div><div><strong>${esc(source.title)}</strong><small>${source.type === 'sheet' ? 'Google Sheet · Live results' : 'CSV · Preview only'}</small></div></div><button class="ghost-button" data-action="delete-source" data-id="${source.id}">${icon('close')}Remove</button></div>`).join('')}</div>` : '<p class="source-empty">No sources connected yet. Add a Sheet or CSV above.</p>'}</section></div></details>
    </div>`;
    if (!overlays.length) {
      const library = content.querySelector('.overlay-library');
      library.before(content.querySelector('.connections'));
    }
  }
  function editor() {
    const d=app.draft, a=window.VoteAppearance.normalize(d.appearance), scan=app.scan, sources=app.data.sources, source=sources.find(s=>s.id===d.sourceId), columns=scan?.columns||[];
    content.innerHTML=`<div class="content-wrap editor-workspace">
      <header class="editor-heading"><div class="editor-title-row"><button class="icon-button" data-action="home" aria-label="Back to overview" title="Back to overview">${icon('home')}</button><div><div id="editorEyebrow" class="eyebrow">${app.selected?'EDIT OVERLAY':'NEW OVERLAY'}</div><h1 id="editorTitle">${app.selected?esc(d.title):'Build your overlay'}</h1></div></div><div class="autosave-status"><span id="saveStatus" role="status" data-state="${app.saveState}">${esc(app.saveText)}</span><button id="retrySave" class="tiny-btn" data-action="retry-save" ${app.saveState==='error'?'':'hidden'}>Retry save</button></div></header>
      <div class="editor-grid"><section class="inspector" aria-label="Overlay settings"><nav class="inspector-nav" aria-label="Editor sections"><a href="#group-question" data-section="group-question">Content</a><a href="#group-style" data-section="group-style">Appearance</a><a href="#obsPanel" data-section="obsPanel">Output${icon('external')}</a></nav><div class="editor-left" tabindex="0" aria-label="Scrollable configuration">
      <details class="config-group" id="group-question" data-tour="question" open><summary>${heading('01','Data & question','Choose what your audience votes on','sheet')}</summary><div class="config-body stack"><div class="field"><label for="overlayTitle">Overlay title</label><input id="overlayTitle" data-field="title" value="${esc(d.title)}" placeholder="Choose a question"><span class="field-note">Starts with your Sheet question. Rename it any time.</span></div><div class="field"><label for="sourceSelect">Data source</label><select id="sourceSelect">${sources.map(item=>`<option value="${item.id}" ${item.id===d.sourceId?'selected':''}>${esc(item.title)}${item.type==='csv'?' (CSV preview)':''}</option>`).join('')}</select></div><div class="field"><label for="tabSelect">Response tab</label><select id="tabSelect">${scan?.tabs.map(tab=>`<option value="${esc(tab)}" ${tab===d.tab?'selected':''}>${esc(tab)}</option>`).join('')||'<option>Loading…</option>'}</select></div><div class="field"><label for="columnSelect">Question to show live</label><select id="columnSelect">${columns.map(col=>`<option value="${col.index}" ${col.index===d.column?'selected':''}>${esc(col.name)} (${col.answers.length} answers seen)</option>`).join('')||'<option>Scanning questions…</option>'}</select></div><div class="hint">${source?.type==='csv'?'CSV is a snapshot. Connect its Google Sheet for live results.':'Results refresh from this question every few seconds.'}</div></div></details>
      <details class="config-group" id="group-choices" data-tour="choices" open><summary>${heading('02','Characters & choices','Portraits, names and matching answers','image')}</summary><div class="config-body"><div class="group-toolbar"><span class="field-note">Include every Form option to start at zero.</span><button class="tiny-btn" data-action="add-character">${icon('add')}Add one</button></div><details class="bulk-import" open><summary>Paste choices from your Form${icon('chevronDown')}</summary><div class="field"><label class="visually-hidden" for="bulkChoices">Paste Form choices, one per line</label><textarea id="bulkChoices" rows="3" placeholder="One choice per line…">${esc(app.bulkChoicesText)}</textarea></div><div class="actions"><button class="secondary" data-action="add-bulk-choices">Add pasted choices</button><button class="ghost-button" data-action="sync-answers">Add answers seen in Sheet</button></div></details><p class="field-note">New answers appear automatically in the result. Add them here to customize their portrait and color.</p><div id="characterList" class="choice-list"></div><p class="field-note">Aliases match alternate spellings. Separate them with commas.</p></div></details>
      <details class="config-group" id="group-style" data-tour="style" open><summary>${heading('03','Display style','Set the look of your result','overlay')}</summary><div class="config-body"><div class="toggle-options"><button data-action="style" data-value="bars" aria-pressed="${d.style==='bars'}" class="${d.style==='bars'?'active':''}">${icon('overlay')}Health bars<small>Vertical ranking</small></button><button data-action="style" data-value="cards" aria-pressed="${d.style==='cards'}" class="${d.style==='cards'?'active':''}">${icon('image')}Portrait cards<small>Image-focused grid</small></button></div><h3 class="setting-label">Background</h3><div class="toggle-options"><button data-action="background" data-value="transparent" aria-pressed="${d.background==='transparent'}" class="${d.background==='transparent'?'active':''}">Transparent<small>Show your scene behind it</small></button><button data-action="background" data-value="leader" aria-pressed="${d.background==='leader'}" class="${d.background==='leader'?'active':''}">Leader color<small>Follows first place</small></button></div><h3 class="setting-label">Overlay colors</h3><div class="overlay-color-fields"><div class="field"><label for="containerColor">Container color</label><input id="containerColor" type="color" data-appearance="containerColor" value="${a.containerColor}"></div><div class="field"><label for="overlayTextColor">Font color</label><input id="overlayTextColor" type="color" data-appearance="textColor" value="${a.textColor}"></div></div><button class="tiny-btn" data-action="reset-appearance">Reset colors</button><h3 class="setting-label">Leader emphasis</h3><label class="display-option"><input type="checkbox" data-appearance="enlargeLeader" ${a.enlargeLeader?'checked':''}><span>Make leading choices slightly bigger</span></label><p class="field-note">Applies to portrait cards and health bars. Tied leaders get the same emphasis.</p><p class="field-note">Portraits provide the bar colors. You can adjust each choice’s color.</p></div></details>
      <details class="config-group" id="group-details" data-tour="details" open><summary>${heading('04','On-screen details','Decide how much to show','edit')}</summary><div class="config-body"><div class="actions display-presets"><button class="tiny-btn" data-action="display-preset" data-value="ranking">Rankings only</button><button class="tiny-btn" data-action="display-preset" data-value="title">Title + rankings</button><button class="tiny-btn" data-action="display-preset" data-value="full">Show all</button></div><div class="display-options">${[['title','Title'],['question','Question'],['total','Total votes'],['ranks','Rank numbers'],['status','Live status']].map(([key,label])=>`<label class="display-option"><input type="checkbox" data-display="${key}" ${d.display[key]?'checked':''}><span>${label}</span></label>`).join('')}</div></div></details>
      <div class="inspector-end">${icon('check')}Your edits save automatically.</div></div></section>
      <section class="preview-panel" aria-label="Preview and stream output"><div class="preview-heading" data-tour="preview"><div><span class="eyebrow">ON YOUR STREAM</span><h2>Live preview</h2></div><span class="badge" data-tone="${source?.type==='csv'?'info':'success'}">${source?.type==='csv'?'CSV preview':'Sheet results'}</span></div><div id="previewBox" class="preview-box">${app.selected?`<iframe title="Overlay preview" data-overlay-id="${d.id}" src="${app.simulation?'/overlay?simulation=1&preview=1':`/overlay?id=${d.id}&preview=1`}"></iframe>`:'<div class="loading">Preparing your live preview…</div>'}</div><div class="preview-caption">${icon('check')}Edits appear here as you make them.</div><div id="resultStats" class="stats"></div>
      <section id="obsPanel" class="stream-output" data-tour="open" ${app.selected?'':'hidden'}><div class="output-heading"><h3>${icon('window')}Stream output</h3><details class="output-help"><summary aria-label="OBS setup help" title="OBS setup help">${icon('help')}</summary><p>Add a Browser Source in OBS and paste this URL above your game capture. Keep Studio running. Suggested size: 1000 × 800 for bars or 1280 × 720 for cards. A Display Capture shows only what is visible on your monitor.</p></details></div><div class="field"><label class="visually-hidden" for="obsUrl">Browser Source URL</label><input readonly id="obsUrl" value="${app.selected?`${location.origin}/overlay?id=${d.id}`:''}"></div><div class="output-actions"><button class="primary" data-action="copy">${icon('copy')}Copy OBS URL</button><a id="openOverlayLink" class="secondary button-link" href="${app.selected?`/overlay?id=${d.id}`:'#'}" target="_blank" rel="noopener">Open overlay${icon('external')}</a><button class="icon-button output-delete" aria-label="Delete overlay" title="Delete overlay" data-action="delete-overlay">${icon('trash')}</button></div></section>
      </section></div></div>`;
    renderCharacters(); sendPreview(); if(app.selected) loadStats();
    previewObserver?.disconnect();
    designObserver?.disconnect();
    previewObserver = new ResizeObserver(fitPreview);
    previewObserver.observe(document.getElementById('previewBox'));
    designObserver = new MutationObserver(fitPreview);
    designObserver.observe(document.querySelector('.toggle-options'), {attributes:true,subtree:true,attributeFilter:['aria-pressed']});
  }
  document.addEventListener('click', event => {
    for (const menu of document.querySelectorAll('.overlay-menu[open]')) {
      if (!menu.contains(event.target)) menu.open = false;
    }
    const tile = event.target.closest('[data-overlay-edit]');
    if (tile && !event.target.closest('button,a,summary,details,input')) { openEdit(tile.dataset.overlayEdit).catch(error => message(error.message,true)); return; }
    if (event.target.closest('[data-action="style"]')) requestAnimationFrame(fitPreview);
    const link=event.target.closest('[data-section]'); if(!link) return;
    event.preventDefault(); const target=document.getElementById(link.dataset.section); if(!target||target.hidden) return;
    for (const item of document.querySelectorAll('[data-section]')) {
      if (item === link) item.setAttribute('aria-current','location');
      else item.removeAttribute('aria-current');
    }
    if(target.tagName==='DETAILS') target.open=true;
    const scroller=target.closest('.editor-left');
    if (scroller) scroller.scrollTop += target.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    const focus=target.querySelector('summary,input,button'); focus?.focus({preventScroll:true});
  });
  document.addEventListener('keydown', event => {
    const tile = event.target?.closest?.('[data-overlay-edit]');
    if (tile && event.target === tile && ['Enter',' '].includes(event.key)) { event.preventDefault(); openEdit(tile.dataset.overlayEdit).catch(error => message(error.message,true)); return; }
    if (event.key !== 'Escape' || document.querySelector('dialog[open], .tour-layer')) return;
    const menus = [...document.querySelectorAll('.overlay-menu[open]')];
    if (!menus.length) return;
    for (const menu of menus) {
      const restoreFocus = menu.contains(document.activeElement);
      menu.open = false;
      if (restoreFocus) menu.querySelector('summary')?.focus();
    }
    event.preventDefault();
  });
  window.VoteWorkspace=Object.freeze({nav,home,editor});
})();
