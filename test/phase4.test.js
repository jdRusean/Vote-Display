'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const script=name=>fs.readFileSync(path.join(__dirname,'..','public',name),'utf8');

test('tutorial Back restores practice votes and draft without touching the real workspace',()=>{
  const window={}; vm.runInNewContext(script('tutorial-history.js'),{window,structuredClone});
  const realWorkspace={data:{overlays:[{title:'Real stream'}]}};
  const app={realWorkspace,simulation:{source:{id:'practice'},overlays:[],votes:[]},data:{overlays:[]},draft:{title:'Practice'},scan:null,selected:null,revision:0};
  const before=window.VoteTourHistory.capture(app,{theme:'ube'});
  app.simulation.votes.push('Saitama','Saitama'); app.draft.title='Changed';
  const after=window.VoteTourHistory.capture(app,{theme:'ube'});
  window.VoteTourHistory.restore(app,before);
  assert.equal(app.simulation.votes.length,0); assert.equal(app.draft.title,'Practice'); assert.equal(app.realWorkspace,realWorkspace);
  window.VoteTourHistory.restore(app,after);
  assert.equal(app.simulation.votes.length,2);
  app.simulation.votes.push('Goku'); window.VoteTourHistory.restore(app,after);
  assert.equal(app.simulation.votes.length,2,'revisiting a step does not duplicate votes');
  assert.equal(realWorkspace.data.overlays[0].title,'Real stream');
  assert.throws(()=>window.VoteTourHistory.restore({simulation:null},after),/practice mode/);
});

test('broadcast markup preserves zero-vote, tie-winner, portrait, score and display bindings',()=>{
  const nodes=new Map(), listeners=new Map(); let markup='';
  const node=key=>{if(!nodes.has(key))nodes.set(key,{dataset:{},style:{setProperty(){}},classList:{add(){},toggle(){}},textContent:'',hidden:false});return nodes.get(key);};
  const window={VoteAppearance:require('../public/appearance'),addEventListener:(type,handler)=>listeners.set(type,handler),VoteBroadcast:{render:(_list,html)=>{markup=html;}}};
  const context=vm.createContext({window,document:{getElementById:node,querySelector:node,body:node('body')},URLSearchParams,location:{search:'?simulation=1&preview=1',origin:'http://local'},Date,setTimeout(){},fetch(){throw new Error('No network in this rendering test');}});
  vm.runInContext(script('overlay.js'),context);
  const data={overlay:{id:'demo',title:'Viewer vote',question:'Pick one',style:'bars',background:'transparent',display:{}},characters:[{id:'a',name:'A < B',votes:0,percentage:0,color:'#c8b1e4',image:'/images/11111111-1111-1111-1111-111111111111.png'},{id:'b',name:'Goku',votes:0,percentage:0,color:'#51cfb5'}],total:0,updatedAt:Date.now(),simulation:true};
  context.data=data; vm.runInContext('show(data)',context);
  assert.doesNotMatch(markup,/class="crown"/); assert.match(markup,/A &lt; B/); assert.match(markup,/aria-valuenow="0"/); assert.match(markup,/<img src="\/images\//);
  data.characters.forEach(c=>{c.votes=1;c.percentage=50;});data.total=2;vm.runInContext('show(data)',context);
  assert.equal((markup.match(/class="crown"/g)||[]).length,2,'existing equal-first-place rule remains');
  assert.match(markup,/50%/); assert.match(markup,/1 vote/);
  data.overlay.style='cards'; data.overlay.display={title:false,question:false,total:false,ranks:false,status:false}; vm.runInContext('show(data)',context);
  assert.match(markup,/class="vote-card winner"/);assert.equal(node('title').hidden,true);assert.equal(node('footer').hidden,true);
  const rendered=markup;listeners.get('message')({origin:'http://other',source:window.parent,data:{type:'vote-stream:results',results:{}}}); assert.equal(markup,rendered);
});

test('confirmation cancellation, acceptance and focus restoration retain decision semantics',async()=>{
  let focused=0;const dialogs=[];
  const previous={isConnected:true,focus(){focused++;}};
  const document={activeElement:previous,body:{append(dialog){dialogs.push(dialog);}},createElement(){
    const selectors=new Map(),events=new Map();return {className:'',returnValue:'',setAttribute(){},querySelector(key){if(!selectors.has(key))selectors.set(key,{});return selectors.get(key);},addEventListener(type,handler){events.set(type,handler);},showModal(){},remove(){},close(value=''){this.returnValue=value;events.get('close')();}};
  }};
  const window={VoteIcons:{render:()=>'<svg></svg>'}};
  vm.runInNewContext(script('feedback.js'),{window,document,Promise,setTimeout,clearTimeout});
  const cancelled=window.VoteFeedback.confirm('Delete item?',{title:'Delete?',accept:'Delete'});await Promise.resolve();
  dialogs[0].close(); assert.equal(await cancelled,false); assert.equal(focused,1);
  const accepted=window.VoteFeedback.confirm('Delete item?');await Promise.resolve();dialogs[1].close('confirm');assert.equal(await accepted,true);assert.equal(focused,2);
});

test('errors stay visible until dismissed while success feedback retains its timeout',()=>{
  let timeoutDelay=null, callback;
  const make=()=>({classList:{toggle(){}},children:[],setAttribute(){},replaceChildren(){this.children=[];},append(...items){this.children.push(...items);},addEventListener(type,handler){this[type]=handler;}});
  const notice=make(),window={VoteIcons:{render:()=>'<svg></svg>'}};
  vm.runInNewContext(script('feedback.js'),{window,document:{getElementById:()=>notice,createElement:make},Promise,setTimeout(fn,delay){callback=fn;timeoutDelay=delay;return 1;},clearTimeout(){timeoutDelay=null;callback=null;}});
  window.VoteFeedback.notify('Could not read the response sheet.',true);
  assert.equal(notice.hidden,false);assert.equal(timeoutDelay,null);
  notice.children[2].click();assert.equal(notice.hidden,true);
  window.VoteFeedback.notify('Overlay saved.');assert.equal(timeoutDelay,8000);callback();assert.equal(notice.hidden,true);
});

test('broadcast styling uses fixed broadcast roles rather than Studio surface and text colors',()=>{
  const css=script('overlay.css');
  assert.doesNotMatch(css,/var\(--color-(?:surface|text|background|primary|secondary)/);
  assert.match(css,/background: transparent/);
  assert.match(css,/:root\s*\{\s*color-scheme:\s*light;/,'broadcast root and preview iframe must agree on color scheme so the embedded canvas stays transparent');
  assert.match(css,/background: var\(--accent\)/,'portrait-derived color still fills progress bars');
});

test('floating controls preserve size cycling, pin, click-through and existing IPC commands',async()=>{
  const state={id:'overlay',size:'medium',alwaysOnTop:false,locked:false},calls=[],attributes=new Map(),classes=new Map(),listeners=new Map();
  const size={textContent:''},pin={setAttribute:(key,value)=>attributes.set(key,value),querySelector:()=>({textContent:''})};
  const toolbar={setAttribute(){},addEventListener:(type,handler)=>listeners.set(type,handler),querySelector:selector=>selector.includes('alwaysOnTop')?pin:size};
  const bridge={kind:'overlay',getInfo:async()=>({currentId:'overlay',windows:[state]}),onWindows(){},setWindow:async(id,command,value)=>{calls.push({id,command,value});if(command==='size')state.size=value;if(command==='alwaysOnTop')state.alwaysOnTop=value;if(command==='locked')state.locked=value;return [state];}};
  const window={voteDesktop:bridge,VoteIcons:{render:()=>'<svg></svg>'}};
  const document={createElement:()=>toolbar,body:{classList:{add(){},toggle:(name,value)=>classes.set(name,value)},append(){}},getElementById:()=>({textContent:''})};
  vm.runInNewContext(script('desktop-overlay.js'),{window,document,location:{search:'?desktop=1'},URLSearchParams});
  await Promise.resolve();
  const click=command=>listeners.get('click')({target:{closest:()=>({dataset:{command}})}});
  await click('size');await click('size');await click('size');
  assert.deepEqual(calls.slice(0,3).map(c=>c.value),['wide','small','medium']);
  await click('alwaysOnTop');assert.equal(state.alwaysOnTop,true);assert.equal(attributes.get('aria-pressed'),'true');
  await click('alwaysOnTop');assert.equal(state.alwaysOnTop,false);
  await click('locked');assert.equal(state.locked,true);assert.equal(classes.get('click-through'),true);
  await click('showMain');await click('close');assert.deepEqual(calls.slice(-2).map(c=>c.command),['showMain','close']);
  assert.ok(calls.every(c=>c.id==='overlay'));
});
