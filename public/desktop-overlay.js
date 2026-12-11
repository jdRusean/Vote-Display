'use strict';
(() => {
  const bridge = window.voteDesktop;
  if (!bridge || bridge.kind !== 'overlay' || !new URLSearchParams(location.search).has('desktop')) return;
  document.body.classList.add('desktop-overlay');
  let id, current;
  const toolbar = document.createElement('nav'); toolbar.className = 'desktop-toolbar';
  toolbar.setAttribute('aria-label','Floating overlay controls');
  const icon = name => window.VoteIcons.render(name);
  toolbar.innerHTML = `<span class="overlay-drag" title="Drag to move">${icon('overlay')}<span>Move</span></span><button data-command="showMain" title="Show control window">${icon('home')}Studio</button><button data-command="size" title="Change window size">${icon('window')}<span>Size</span></button><button data-command="alwaysOnTop" title="Allow other apps to cover this overlay, or keep it above them" aria-pressed="false">${icon('pin')}<span>Pin: off</span></button><button data-command="locked" title="Let mouse clicks pass through; unlock from Studio">${icon('external')}Click through</button><button data-command="close" aria-label="Close overlay" title="Close this overlay">${icon('close')}</button>`;
  document.body.append(toolbar);
  function sync(windows) {
    current = windows.find(item => item.id === id);
    if (!current) return;
    document.body.classList.toggle('click-through', current.locked);
    const pin = toolbar.querySelector('[data-command="alwaysOnTop"]');
    pin.setAttribute('aria-pressed',String(current.alwaysOnTop));
    pin.querySelector('span').textContent = `Pin: ${current.alwaysOnTop ? 'on' : 'off'}`;
    pin.setAttribute('aria-label', `Always on top: ${current.alwaysOnTop ? 'on' : 'off'}`);
    toolbar.querySelector('[data-command="size"] span').textContent = `Size: ${current.size}`;
  }
  bridge.getInfo().then(info => {
    id=info.currentId; sync(info.windows);
    if(info.demoResults) {
      document.body.classList.add('preview');
      window.dispatchEvent(new CustomEvent('vote:demo-results',{detail:info.demoResults}));
    }
  }).catch(error => { document.getElementById('updated').textContent=error.message; });
  bridge.onWindows(sync);
  toolbar.addEventListener('click',async event => {
    const button=event.target.closest('[data-command]'); if(!button||!id||!current)return;
    const command=button.dataset.command;
    const value=command==='locked'?true:command==='alwaysOnTop'?!current.alwaysOnTop:command==='size'?['small','medium','wide'][(['small','medium','wide'].indexOf(current.size)+1)%3]:undefined;
    try { sync(await bridge.setWindow(id,command,value)); } catch(error) { document.getElementById('updated').textContent=error.message; }
  });
})();
