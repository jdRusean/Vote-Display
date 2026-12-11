'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {normalize,defaults}=require('../public/appearance');
test('old overlays get safe defaults and invalid CSS colors cannot enter appearance styles',()=>{
  assert.deepEqual(normalize(),defaults);
  assert.deepEqual(normalize(null),defaults);
  assert.deepEqual(normalize({containerColor:'red;position:fixed',textColor:'#000000',enlargeLeader:false}),
    {...defaults,textColor:'#000000',enlargeLeader:false});
});
test('tile click and keyboard activation edit without intercepting child actions',()=>{
  const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
  const events={},opened=[];
  const tile={dataset:{overlayEdit:'saved-id'}};
  const document={querySelectorAll:()=>[],addEventListener:(type,fn)=>events[type]=fn};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../public/workspace.js'),'utf8'),
    {document,window:{},openEdit:id=>{opened.push(id);return Promise.resolve();}});
  events.click({target:{closest:selector=>selector==='[data-overlay-edit]'?tile:null}});
  assert.deepEqual(opened,['saved-id']);
  events.click({target:{closest:selector=>selector==='[data-overlay-edit]'?tile:selector==='button,a,summary,details,input'?{}:null}});
  assert.equal(opened.length,1);
  tile.closest=()=>tile;
  let prevented=false;
  events.keydown({target:tile,key:'Enter',preventDefault(){prevented=true;}});
  assert.equal(opened.length,2);assert.equal(prevented,true);
});
