// wisdom#23: drafts already saved on the device never hold shell updates.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../static/discussions.js',import.meta.url),'utf8');
const KEY='wisdom.discussions.v1:/wisdom/';
function boot(saved,{blocked=false}={}){
 const storage=new Map(saved===undefined?[]:[[KEY,JSON.stringify(saved)]]),holds=[];
 const ctx={URL,setTimeout,clearTimeout,location:{href:'https://fixture.invalid/wisdom/',origin:'https://fixture.invalid'},
  localStorage:{getItem(k){if(blocked)throw Error('blocked');return storage.get(k)??null},setItem(k,v){if(blocked)throw Error('blocked');storage.set(k,v)}},
  WizardApp:{update:{hold(reason){const h={reason,released:false,release(){this.released=true}};holds.push(h);return h}}}};
 ctx.window=ctx;vm.createContext(ctx);vm.runInContext(source,ctx);
 ctx.WisdomDiscussion.configure({base:'/wisdom/'});
 return {live:()=>holds.filter(h=>!h.released)};
}
test('a draft already saved on the device does not hold the update',()=>{
 assert.deepEqual(boot({'t1':{text:'my unsent question',anchor:{scope:'chapter'}}}).live(),[]);
});
test('a saved pending entry with no live request does not hold the update',()=>{
 assert.deepEqual(boot({'t2':{text:'',pending:{question:'q',request_id:'r1',web_enabled:false}}}).live(),[]);
});
test('no drafts, no hold',()=>{assert.deepEqual(boot(undefined).live(),[]);assert.deepEqual(boot(undefined,{blocked:true}).live(),[])});
