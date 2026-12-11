'use strict';
(() => {
  const bridge = window.voteDesktop;
  const theme = document.getElementById('themeSelect');
  theme.value = window.votePreferences.theme();
  theme.addEventListener('change', () => window.votePreferences.applyTheme(theme.value));
  document.getElementById('tutorialButton').addEventListener('click', () => window.dispatchEvent(new Event('vote:tutorial-request')));
  if (!bridge || bridge.kind !== 'main') return;
  document.body.classList.add('is-desktop');
  document.getElementById('runtimeLabel').textContent = 'Desktop app · OBS ready';
  const manager = document.getElementById('windowManager');
  const list = document.getElementById('windowList');
  const button = document.getElementById('windowsButton');
  button.hidden = false;
  let windows = [];
  const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
  function renderWindows(items) {
    const focused = list.contains(document.activeElement) ? {command:document.activeElement.dataset.command,window:document.activeElement.dataset.window} : null;
    windows = items;
    document.getElementById('windowCount').textContent = String(items.length);
    const icon = name => window.VoteIcons.render(name);
    list.innerHTML = items.length ? items.map(item => `<section class="floating-window"><div class="window-row-heading"><span class="window-row-icon">${icon('overlay')}</span><div><strong>${escape(item.title)}</strong><small>${item.simulation ? 'Practice window · simulated results' : 'Floating result · transparent window'}</small></div><button class="icon-button" data-command="close" data-window="${item.id}" aria-label="Close ${escape(item.title)}" title="Close overlay">${icon('close')}</button></div><div class="window-settings"><label class="switch"><input type="checkbox" role="switch" data-command="alwaysOnTop" data-window="${item.id}" ${item.alwaysOnTop ? 'checked' : ''}><span class="switch-track" aria-hidden="true"></span><span>Always on top</span></label><label class="switch"><input type="checkbox" role="switch" data-command="locked" data-window="${item.id}" ${item.locked ? 'checked' : ''}><span class="switch-track" aria-hidden="true"></span><span>Click through</span></label><div class="window-size"><label for="window-size-${item.id}">Window size</label><select id="window-size-${item.id}" aria-label="Overlay size for ${escape(item.title)}" data-command="size" data-window="${item.id}">${[['small','Small'],['medium','Medium'],['wide','Wide']].map(([value,label]) => `<option value="${value}" ${item.size === value ? 'selected' : ''}>${label}</option>`).join('')}</select></div><button class="secondary" data-command="focus" data-window="${item.id}">${icon('external')}Show window</button></div></section>`).join('') : `<div class="empty">${icon('window')}<strong>Your stream, one window away</strong>Use Open overlay on a saved design to show its floating result.</div>`;

    if (focused?.command) list.querySelector(`[data-command="${focused.command}"][data-window="${focused.window}"]`)?.focus({preventScroll:true});
  }
  button.addEventListener('click', () => { renderWindows(windows); manager.showModal(); });
  document.getElementById('closeWindowManager').addEventListener('click', () => manager.close());
  async function command(event) {
    const target = event.target.closest('[data-command]');
    if (!target || (event.type === 'click' && target.tagName !== 'BUTTON') || (event.type === 'change' && target.tagName === 'BUTTON')) return;
    const value = target.type === 'checkbox' ? target.checked : target.value;
    try { renderWindows(await bridge.setWindow(target.dataset.window, target.dataset.command, value)); }
    catch (error) { message(error.message, true); }
  }
  list.addEventListener('click', command); list.addEventListener('change', command);
  bridge.onWindows(renderWindows);
  bridge.getInfo().then(info => renderWindows(info.windows)).catch(error => message(error.message, true));
  bridge.onTutorial(() => window.dispatchEvent(new Event('vote:tutorial-request')));
  bridge.onGoogleConnected(async () => {
    if (app.simulation) return;
    const state = await request('/api/state'); app.data.auth = state.auth;
    renderNav(); if (!app.draft) renderHome(); message('Google connected. Your login is saved on this computer.');
  });
  document.addEventListener('click', event => {
    const link = event.target.closest('a[href="/oauth/start"]');
    if (link) { event.preventDefault(); bridge.signIn().catch(error => message(error.message, true)); }
  });
})();
