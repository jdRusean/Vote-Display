'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const script=name=>fs.readFileSync(require('node:path').join(__dirname,'../public',name),'utf8');

test('broadcast refresh preserves identity and avoids moving unchanged rows',()=>{
  let moves=0;
  const list={children:[],insertBefore(node,before){moves++;this.children=this.children.filter(n=>n!==node);const i=before?this.children.indexOf(before):this.children.length;this.children.splice(i,0,node);node.parent=this;}};
  function row(id){return {nodeType:1,nodeName:'ARTICLE',dataset:{choiceId:id},attributes:[],childNodes:[],classList:{contains:()=>false},hasAttribute:()=>false,remove(){list.children=list.children.filter(n=>n!==this);}};}
  const window={addEventListener(){}};
  const document={createElement(){return {content:{children:[]},set innerHTML(value){this.content.children=JSON.parse(value).map(row);}};}};
  vm.runInNewContext(script('broadcast-ui.js'),{window,document,Map});
  window.VoteBroadcast.render(list,'["a","b"]');
  const [a,b]=list.children;moves=0;
  window.VoteBroadcast.render(list,'["a","b"]');
  assert.equal(moves,0);assert.equal(list.children[0],a);assert.equal(list.children[1],b);
  window.VoteBroadcast.render(list,'["b","a"]');
  assert.equal(moves,1);assert.equal(list.children[0],b);assert.equal(list.children[1],a);
  window.VoteBroadcast.render(list,'["a"]');assert.deepEqual(list.children,[a]);
});

test('menu Escape restores summary focus without consuming dialog Escape',()=>{
  const listeners={};let focused=0,prevented=0,dialog=false;
  const menu={open:true,contains:()=>true,querySelector:()=>({focus(){focused++;}})};
  const document={activeElement:{},querySelectorAll:s=>s==='[data-icon]'?[]:[menu],querySelector:()=>dialog?{}:null,addEventListener:(name,fn)=>listeners[name]=fn};
  vm.runInNewContext(script('workspace.js'),{window:{},document});
  const event={key:'Escape',preventDefault(){prevented++;}};
  dialog=true;listeners.keydown(event);assert.equal(menu.open,true);assert.equal(prevented,0);
  dialog=false;listeners.keydown(event);assert.equal(menu.open,false);assert.equal(focused,1);assert.equal(prevented,1);
});
