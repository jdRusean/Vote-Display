'use strict';
(() => {
  const read = (storage, key) => { try { return storage.getItem(key); } catch { return null; } };
  const write = (storage, key, value) => { try { value === null ? storage.removeItem(key) : storage.setItem(key, value); } catch {} };
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
  const validTheme = value => ['dark','ube','cafe'].includes(value) ? value : 'dark';
  function applyTheme(value, persist = true) {
    const theme = validTheme(value);
    document.documentElement.dataset.theme = theme;
    if (persist) write(localStorage, 'voteStream:theme', theme);
    const select = document.getElementById('themeSelect'); if (select) select.value = theme;
    if (window.voteDesktop?.kind === 'main') window.voteDesktop.setTheme(theme).catch(() => {});
    window.dispatchEvent(new CustomEvent('vote:theme', { detail: theme }));
  }
  let browserLaunch = read(sessionStorage, 'voteStream:browserLaunch');
  if (!browserLaunch) { browserLaunch = crypto.randomUUID(); write(sessionStorage, 'voteStream:browserLaunch', browserLaunch); }
  const launch = window.voteDesktop?.launchId || browserLaunch;
  window.votePreferences = {
    applyTheme, theme: () => validTheme(read(localStorage, 'voteStream:theme')),
    isSnoozed: () => read(localStorage, 'voteStream:tutorialDay') === today(),
    snoozeToday: enabled => write(localStorage, 'voteStream:tutorialDay', enabled ? today() : null),
    shouldStartTutorial: () => read(sessionStorage, 'voteStream:tutorialLaunch') !== launch && read(localStorage, 'voteStream:tutorialDay') !== today(),
    markTutorialStarted: () => write(sessionStorage, 'voteStream:tutorialLaunch', launch)
  };
  applyTheme(window.votePreferences.theme(), false);
})();
