'use strict';
/* Shared themed feedback. Callers retain their existing decision and action paths. */
(() => {
  let queue = Promise.resolve(), timer;
  function confirm(message, {title = 'Confirm action', accept = 'Continue', tone = 'danger'} = {}) {
    const task = queue.then(() => new Promise(resolve => {
      const previous = document.activeElement;
      const dialog = document.createElement('dialog'); dialog.className = 'dialog confirmation-dialog';
      dialog.setAttribute('aria-labelledby','confirmationTitle'); dialog.setAttribute('aria-describedby','confirmationCopy');
      dialog.innerHTML = `<form method="dialog"><div class="confirmation-icon" aria-hidden="true">${window.VoteIcons.render(tone === 'danger' ? 'warning' : 'info')}</div><h2 id="confirmationTitle"></h2><p id="confirmationCopy"></p><div class="dialog-actions"><button class="secondary" value="cancel" autofocus>Cancel</button><button class="${tone === 'danger' ? 'danger' : 'primary'}" value="confirm"></button></div></form>`;
      dialog.querySelector('h2').textContent = title;
      dialog.querySelector('p').textContent = message;
      dialog.querySelector('[value="confirm"]').textContent = accept;
      dialog.addEventListener('close', () => {
        const accepted = dialog.returnValue === 'confirm'; dialog.remove();
        // A button inside a menu that closed meanwhile cannot take focus; return it to the menu's toggle.
        const closedMenu = previous?.closest?.('details:not([open])');
        const target = closedMenu ? closedMenu.querySelector('summary') : previous;
        if (target?.isConnected) target.focus({preventScroll:true});
        resolve(accepted);
      }, {once:true});
      document.body.append(dialog); dialog.showModal();
    }));
    queue = task.catch(() => false); return task;
  }
  function notify(text, error = false) {
    const notice = document.getElementById('notice');
    clearTimeout(timer); notice.replaceChildren();
    notice.classList.toggle('error',error); notice.setAttribute('role',error ? 'alert' : 'status');
    notice.setAttribute('aria-live',error ? 'assertive' : 'polite');
    const symbol = document.createElement('span'); symbol.className = 'feedback-symbol'; symbol.innerHTML = window.VoteIcons.render(error ? 'warning' : 'check');
    const copy = document.createElement('span'); copy.className = 'feedback-copy'; copy.textContent = text;
    const close = document.createElement('button'); close.className = 'icon-button'; close.type = 'button'; close.setAttribute('aria-label','Dismiss notification'); close.innerHTML = window.VoteIcons.render('close');
    close.addEventListener('click',()=>{notice.hidden=true;clearTimeout(timer);});
    notice.append(symbol,copy,close); notice.hidden = false;
    if (!error) timer = setTimeout(()=>{notice.hidden=true;},8000);
  }
  window.VoteFeedback = Object.freeze({confirm,notify});
})();
