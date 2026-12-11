'use strict';
/* Reference-page interactions only; this page never calls the app's APIs. */
(() => {
  const theme = document.getElementById('themeSelect');
  const status = document.getElementById('demoStatus');
  theme.value = window.votePreferences.theme();
  theme.addEventListener('change', () => {
    window.votePreferences.applyTheme(theme.value);
    status.textContent = `${theme.options[theme.selectedIndex].text} theme applied.`;
  });
  document.querySelectorAll('[data-icon]').forEach(element => {
    element.innerHTML = window.VoteIcons.render(element.dataset.icon);
  });
  const iconGrid = document.getElementById('iconGrid');
  for (const name of window.VoteIcons.names) {
    const item = document.createElement('div'); item.className = 'ds-icon-item';
    item.innerHTML = window.VoteIcons.render(name);
    const label = document.createElement('span'); label.textContent = name;
    item.append(label); iconGrid.append(item);
  }
  document.addEventListener('click', event => {
    const option = event.target.closest('[data-demo-option]');
    if (option) document.querySelectorAll('[data-demo-option]').forEach(item => item.setAttribute('aria-pressed',String(item === option)));
    const open = event.target.closest('[data-open-dialog]');
    if (open) {
      open.closest('details')?.removeAttribute('open');
      document.getElementById(open.dataset.openDialog).showModal();
    }
    const close = event.target.closest('[data-close-dialog]');
    if (close) close.closest('dialog').close();
    const feedback = event.target.closest('[data-demo-feedback]');
    if (feedback) {
      status.textContent = feedback.dataset.demoFeedback;
      feedback.closest('details')?.removeAttribute('open');
    }
  });
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  function selectTab(tab) {
    for (const item of tabs) {
      const selected = item === tab;
      item.setAttribute('aria-selected', String(selected)); item.tabIndex = selected ? 0 : -1;
      document.getElementById(item.getAttribute('aria-controls')).hidden = !selected;
    }
  }
  for (const tab of tabs) {
    tab.addEventListener('click', () => selectTab(tab));
    tab.addEventListener('keydown', event => {
      if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
      event.preventDefault();
      const delta = event.key === 'ArrowLeft' ? -1 : 1;
      const index = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (tabs.indexOf(tab) + delta + tabs.length) % tabs.length;
      selectTab(tabs[index]); tabs[index].focus();
    });
  }
})();
