'use strict';
(() => {
  let layer, index = -1, active = false, busy = false, finishing = false, transition = Promise.resolve();
  let originalTheme, originalScroll, originalFocus, snapshots = [];
  function checkpoint() {
    return window.VoteTourHistory.capture(app, {
      theme: document.documentElement.dataset.theme,
      menuOpen: Boolean(document.querySelector('.overlay-menu[open]'))
    });
  }
  async function restore(snapshot) {
    // Only practice data is restored. The real workspace and saved login stay outside history.
    await saveQueue; clearTimeout(app.saveTimer); app.saveTimer = null;
    window.VoteTourHistory.restore(app,snapshot); app.scanVersion++;
    render(); window.votePreferences.applyTheme(snapshot.theme,false);
    const menu=document.querySelector('.overlay-menu'); if(menu&&snapshot.menuOpen) menu.open=true;
    if(window.voteDesktop) {
      await window.voteDesktop.closeDemo();
      if(index===10) await window.voteDesktop.openDemo(api().results());
    }
  }
  const api = () => window.voteApp;
  const steps = [
    { target:'[data-tour="welcome"]', title:'Welcome to your control room', text:'This is a practice run. We will create an overlay, change its look, and simulate some votes. Your real Sheets and saved overlays stay safe.' },
    { target:'.theme-picker', title:'Choose your mood', text:'Use Theme to switch between Dark, the lavender Ube theme, and the soft brown Café theme. We are trying Ube during this tour.', prepare:() => window.votePreferences.applyTheme('ube', false) },
    { target:'[data-tour="google"]', title:'Connect your Google account', text:'In the real app, sign in with the account that can view your response Sheet. The app saves that login on this computer. This practice account is already connected.' },
    { target:'[data-tour="sheet"]', title:'Bring in the responses', text:'Paste the Google Sheet linked to your Form and press Connect. One Sheet can power several question overlays. A CSV can also be imported for a static preview.', prepare:() => { document.getElementById('sheetUrl').value = 'https://docs.google.com/spreadsheets/d/practice'; } },
    { target:'[data-tour="new"]', title:'Make an overlay', text:'New overlay starts the setup. Once a question is selected, the app creates the overlay and saves changes automatically. Continue and we will open a practice overlay.' },
    { target:'[data-tour="question"]', title:'Pick the exact question', text:'Choose the response tab and the multiple-choice question to display. The title starts with that question. You can rename it here.', prepare:() => api().editor() },
    { target:'[data-tour="choices"]', title:'Show choices before voting', text:'Paste every Form option, one per line, then add portraits if you want them. All four practice characters are now visible at zero votes. Portraits also provide the accent colors.', prepare:() => api().addChoices() },
    { target:'[data-tour="style"]', title:'Try another display', text:'Health bars and Portrait cards use the same live results. We have switched to cards. Style and background changes appear immediately in the preview and save automatically.', prepare:() => api().style('cards') },
    { target:'[data-tour="details"]', title:'Keep only what you want', text:'Turn the title, question, vote total, rank numbers, or status on and off. Rankings only removes the extra headings. Watch the preview as we apply it.', prepare:() => api().details('ranking') },
    { target:'[data-tour="preview"]', title:'Here come the votes', text:'These six votes are simulated. The rankings and percentages update, and first place gets a gold crown. Real results update from the connected Sheet while the app is running.', prepare:() => api().votes() },
    { target:'[data-tour="open"]', title:'Float it on your desktop', text:'Open overlay creates a real transparent window. A small practice window is floating now: its empty areas show what is behind it. Copy OBS URL is also available for streaming. Continue to close this practice window.', prepare:async () => { await api().style('bars'); await api().details('title'); if (window.voteDesktop) await window.voteDesktop.openDemo(api().results()); }, placement:'left' },
    { target:'#windowsButton', fallback:'[data-tour="open"]', title:'Manage floating windows', text:'Always on top starts off, so your game can cover the overlay while votes keep updating. Turn it on here if needed. For streaming, add the OBS URL as a Browser Source above your game capture. Ctrl + Alt + O recovers the controls. Closing Studio quits all overlays.', prepare:async () => { if (window.voteDesktop) await window.voteDesktop.closeDemo(); } },
    { target:'[data-tour="saved"]', title:'Your overlays live here', text:'Open overlay shows the floating result. The three-dot menu has Edit and Delete. Deletion asks for confirmation. Your settings remain saved for the next stream.', prepare:() => api().menu() },
    { target:'.theme-picker', title:'You are ready', text:'Continue to return to your real workspace. Use Practice tour whenever you want a refresher. This tour runs each new launch; select “Don’t show today” to hide it until tomorrow.' }
  ];

  function position() {
    if (!active || !layer) return;
    const step = steps[index];
    let target = document.querySelector(step.target);
    if (!target || target.hidden || !target.getBoundingClientRect().width) target = document.querySelector(step.fallback || '[data-tour="welcome"]') || document.getElementById('content');
    const ring = layer.querySelector('.tour-spotlight'), card = layer.querySelector('.tour-card');
    let r = target.getBoundingClientRect();
    const scrollArea=target.closest('.editor-left, #content');
    if(scrollArea) { const clip=scrollArea.getBoundingClientRect(); r={left:Math.max(r.left,clip.left),right:Math.min(r.right,clip.right),top:Math.max(r.top,clip.top),bottom:Math.min(r.bottom,clip.bottom)}; }
    const left = Math.max(7,r.left-7), top = Math.max(7,r.top-7), right = Math.min(innerWidth-7,r.right+7), bottom = Math.min(innerHeight-7,r.bottom+7);
    Object.assign(ring.style,{left:`${left}px`,top:`${top}px`,width:`${Math.max(10,right-left)}px`,height:`${Math.max(10,bottom-top)}px`});
    const width = Math.min(340,innerWidth-32), height = card.getBoundingClientRect().height;
    let x, y;
    if (r.right+width+24<innerWidth) { x=r.right+20; y=Math.max(62,r.top); }
    else if (r.left-width-24>0) { x=r.left-width-20; y=Math.max(62,r.top); }
    else { x=Math.max(16,Math.min(innerWidth-width-16,r.left)); y=r.bottom+20; }
    x=Math.max(16,Math.min(innerWidth-width-16,x));
    y=Math.max(58,Math.min(innerHeight-height-18,y));
    Object.assign(card.style,{left:`${x}px`,top:`${y}px`});
  }

  async function advance(direction = 1) {
    if (!active || busy) return;
    if (index + direction < 0) return;
    if ((index += direction) >= steps.length) { await finish(); return; }
    busy=true; layer.classList.add('busy');
    const step=steps[index];
    layer.querySelector('.tour-label').textContent=`STEP ${index+1} OF ${steps.length}`;
    layer.querySelector('.tour-back').disabled=index===0;
    layer.querySelector('.tour-emblem').innerHTML=window.VoteIcons.render(index===steps.length-1?'check':'overlay');
    layer.querySelector('h2').textContent=step.title;
    layer.querySelector('.tour-copy').textContent=step.text;
    layer.querySelector('.tour-next').textContent=index===steps.length-1?'Let’s start':'Next →';
    layer.querySelector('.tour-progress').innerHTML=steps.map((_,n)=>`<i class="${n<=index?'done':''}"></i>`).join('');
    transition=(async () => {
      if (snapshots[index]) await restore(snapshots[index]);
      else { if (step.prepare) await step.prepare(); await saveQueue; snapshots[index]=checkpoint(); }
      if (!active) return;
      let target=document.querySelector(step.target);
      if (!target || target.hidden) target=document.querySelector(step.fallback || '[data-tour="welcome"]');
      if(target) {
        for(let parent=target.parentElement;parent;parent=parent.parentElement) if(parent.tagName==='DETAILS') parent.open=true;
        if(target.tagName==='DETAILS') target.open=true;
        const area=target.closest('.editor-left, #content');
        if(area) area.scrollTop += target.getBoundingClientRect().top - area.getBoundingClientRect().top - 8;
      }
      position();
    })();
    try { await transition; }
    catch (error) { layer.querySelector('.tour-copy').textContent=`The practice step could not finish: ${error.message}. You can skip and return to your workspace.`; }
    finally { busy=false; layer?.classList.remove('busy'); }
  }

  async function finish() {
    if (finishing || !active) return;
    finishing=true; active=false;
    window.removeEventListener('keydown',keyHandler,true);
    window.removeEventListener('resize',position);
    window.removeEventListener('scroll',position,true);
    try { await transition; } catch {}
    try { if (window.voteDesktop) await window.voteDesktop.closeDemo(); } catch {}
    layer?.remove(); layer=null;
    document.querySelector('.app-shell').inert=false;
    await api().finishPractice();
    window.votePreferences.applyTheme(originalTheme,false);
    window.scrollTo(0,originalScroll);
    if(originalFocus?.isConnected) originalFocus.focus({preventScroll:true});
    finishing=false;
  }

  function keyHandler(event) {
    if (!active || event.ctrlKey || event.altKey || event.metaKey || ['Shift','Control','Alt','Meta'].includes(event.key)) return;
    if(event.key==='Tab') {
      const controls=[...layer.querySelectorAll('button:not(:disabled),input')], first=controls[0], last=controls.at(-1);
      if(event.shiftKey&&document.activeElement===first) {event.preventDefault();last.focus();}
      else if(!event.shiftKey&&document.activeElement===last) {event.preventDefault();first.focus();}
      return;
    }
    if (event.target.closest?.('.tour-day, .tour-actions') && event.key!=='Escape') return;
    event.preventDefault(); event.stopImmediatePropagation();
    if(event.key==='Escape') finish(); else advance();
  }

  async function start() {
    if (active || finishing || !app.data) return;
    originalTheme=window.votePreferences.theme(); originalScroll=window.scrollY; originalFocus=document.activeElement; snapshots=[];
    if (!await api().startPractice()) return;
    window.votePreferences.markTutorialStarted();
    active=true; index=-1;
    layer=document.createElement('div'); layer.className='tour-layer';
    layer.setAttribute('role','dialog'); layer.setAttribute('aria-modal','true'); layer.setAttribute('aria-label','Practice tutorial'); layer.setAttribute('aria-describedby','tourCopy');
    layer.innerHTML=`<div class="tour-spotlight"></div><div class="tour-chip">${window.VoteIcons.render('play')}PRACTICE MODE · simulated data</div><section class="tour-card"><div class="tour-heading"><span class="tour-emblem" aria-hidden="true"></span><button class="ghost-button" data-tour-action="skip">Skip tutorial</button></div><div class="tour-label" aria-live="polite"></div><h2></h2><p id="tourCopy" class="tour-copy"></p><div class="tour-progress" aria-hidden="true"></div><div class="tour-actions"><button class="secondary tour-back" data-tour-action="back">Back</button><button class="primary tour-next" data-tour-action="next">Next →</button></div><p class="tour-hint">Click anywhere to continue · Esc to skip</p><label class="tour-day"><input type="checkbox" id="tourToday"> Don’t show today</label></section>`;
    document.body.append(layer);
    document.querySelector('.app-shell').inert=true;
    const checkbox=layer.querySelector('#tourToday'); checkbox.checked=window.votePreferences.isSnoozed();
    checkbox.addEventListener('change',()=>window.votePreferences.snoozeToday(checkbox.checked));
    layer.addEventListener('click',event=>{
      event.stopPropagation();
      if(event.target.closest('.tour-day')) return;
      if(event.target.closest('[data-tour-action="skip"]')) finish();
      else if(event.target.closest('[data-tour-action="back"]')) advance(-1);
      else advance();
    });
    window.addEventListener('keydown',keyHandler,true);
    window.addEventListener('resize',position);
    window.addEventListener('scroll',position,true);
    await advance();
    layer?.querySelector('.tour-next').focus();
  }
  window.addEventListener('vote:ready',()=>{ if(window.votePreferences.shouldStartTutorial()) start(); });
  window.addEventListener('vote:tutorial-request',start);
})();
