'use strict';
// Runs the actual production Look up functions in an isolated VM against a stand-in for the system Look up
// (WizardApp.lookup.explain, wizard-agent-service issue 885); no model or network.
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('static/wisdom.js','utf8');
assert(src.includes('data-hl-act="lookup"'));assert(src.includes('data-hl-act="ask"'));
assert(!src.includes('dictionary?q='));assert(!src.includes('dictionaryCache'));
assert(src.includes('context=lookupContext(r,cur.start,cur.end-cur.start)'));
assert(src.includes('if(glossOpen())closeGloss();deactivate();hlSel='));
assert(!src.includes('api/lookup'),'Wisdom carries no Look up route of its own');
const fn=src.slice(src.indexOf(' // Look up is the system'),src.indexOf(' function activate('));
const close=src.slice(src.indexOf(' function closeGloss('),src.indexOf(' function openGloss('));
const r={dataset:{read:'fixture',bodySha256:'a'.repeat(64)},querySelector:()=>popover,querySelectorAll:()=>[]};
const popover={hidden:false},seen=[],calls=[];let active=r;
const tick=()=>new Promise(res=>setImmediate(res));
const ANSWER='Synthetic compact explanation in context.';
let respond=()=>Promise.resolve({text:' '+ANSWER+' ',model:'claude-haiku-4-5'});
const window={WizardApp:{lookup:{explain:q=>{calls.push(q);return respond(q)}}}};
const ctx={window,data:{glosses:{Sōtō:{en:'STATIC MUST NOT WIN'}}},reader:()=>active,glossOpen:()=>!popover.hidden,glossHist:false,glossBack:false,
 setTimeout,clearTimeout,Promise,Error,
 showDefinition:(reader,term,g)=>{popover.hidden=false;seen.push({term,text:g.en,label:g.language})},
 fetch:async()=>{throw Error('Look up must use the system Look up, never a fetch of its own')}};
vm.createContext(ctx);vm.runInContext(fn+close,ctx);
// Paragraph context uses the rendered offset, including UTF-16 and inline nodes, and is split round the words.
const earlier={nodeValue:'Earlier block'},before={nodeValue:'😀 Context before '},termNode={nodeValue:'Sōtō'},after={nodeValue:' after the term.'};
const block={textContent:before.nodeValue+termNode.nodeValue+after.nodeValue};
for(const node of [before,termNode,after])node.parentElement={closest:()=>block};
ctx.flowOf=()=>({});ctx.highlightNodes=()=>[earlier,before,termNode,after];
ctx.document={createRange:()=>({selectNodeContents:b=>assert.equal(b,block),setEnd:(n,offset)=>{assert.equal(n,termNode);assert.equal(offset,0)},toString:()=>before.nodeValue})};
assert.deepEqual({...ctx.lookupContext(r,earlier.nodeValue.length+before.nodeValue.length,4)},{before:'😀 Context before ',after:' after the term.'});
(async()=>{
 for(const term of ['ontology','Sōtō','dhātu-vāda','無為','ālaya']){
  await ctx.lookupFor(r,term,{},{before:'Context with ',after:' here.'});
  assert.deepEqual({...calls.at(-1)},{text:term,before:'Context with ',after:' here.'},'only the words and their passage cross');
  assert.notEqual(seen.at(-1).text,'STATIC MUST NOT WIN');assert.equal(seen.at(-1).text,ANSWER);assert.equal(seen.at(-1).label,'AI explanation');
 }
 // Success cache: chapter, edition and context keyed.
 const count=calls.length;await ctx.lookupFor(r,'ontology',{},{before:'Context with ',after:' here.'});assert.equal(calls.length,count);
 await ctx.lookupFor(r,'ontology',{},{before:'Different ',after:''});assert.equal(calls.length,count+1);
 r.dataset.bodySha256='b'.repeat(64);await ctx.lookupFor(r,'ontology',{},{before:'Different ',after:''});assert.equal(calls.length,count+2);
 r.dataset.read='other';await ctx.lookupFor(r,'ontology',{},{before:'Different ',after:''});assert.equal(calls.length,count+3);
 // Whichever fast model the system picked is accepted and named.
 respond=()=>Promise.resolve({text:'A creator god of the material world.',model:'gpt-5.4-mini'});
 await ctx.lookupFor(r,'demiurge',{});assert.equal(seen.at(-1).text,'A creator god of the material world.');assert.equal(seen.at(-1).label,'Answered by gpt-5.4-mini');
 // "Explaining…" paints first; dismissal and a newer selection fence late answers.
 const waits=[];respond=q=>new Promise(res=>waits.push(()=>res({text:'Late '+q.text+' explanation in context.',model:'claude-haiku-4-5'})));
 const slow=ctx.lookupFor(r,'slow',{});await tick();assert.equal(seen.at(-1).text,'Explaining…');
 ctx.closeGloss(true);popover.hidden=true;const shown=seen.length;waits.shift()();await slow;assert.equal(seen.length,shown);popover.hidden=false;
 const old=ctx.lookupFor(r,'older',{});await tick();const newer=ctx.lookupFor(r,'newer',{});await tick();
 waits[1]();await newer;assert.equal(seen.at(-1).text,'Late newer explanation in context.');waits[0]();await old;assert.equal(seen.at(-1).text,'Late newer explanation in context.');
 waits.length=0;const stale=ctx.lookupFor(r,'stale',{});await tick();r.dataset.bodySha256='c'.repeat(64);const staleCount=seen.length;waits.shift()();await stale;assert.equal(seen.length,staleCount);
 const navigation=ctx.lookupFor(r,'navigate',{});await tick();active={};const navCount=seen.length;waits.shift()();await navigation;assert.equal(seen.length,navCount);active=r;
 // The system's plain reason is shown (what is missing), never cached, and Look up again asks again.
 let attempts=0;respond=()=>{attempts++;return Promise.resolve({unavailable:true,reason:'Look up needs a connected Claude, ChatGPT or Tinfoil subscription. Connect one in its app, then tap Retry.'})};
 await ctx.lookupFor(r,'failure',{});assert.match(seen.at(-1).text,/needs a connected Claude, ChatGPT or Tinfoil subscription/);await ctx.lookupFor(r,'failure',{});assert.equal(attempts,2);
 respond=()=>{attempts++;return Promise.reject(Error('secret transport detail'))};await ctx.lookupFor(r,'broken',{});assert(seen.at(-1).text.includes('retry'));assert(!seen.at(-1).text.includes('secret'));
 respond=()=>Promise.reject(Error('Select a word or short phrase to explain.'));await ctx.lookupFor(r,'bad',{});assert.equal(seen.at(-1).text,'Select a word or short phrase to explain.');
 for(const bad of [{text:'',model:'m'},{text:'- a list',model:''},{text:'word '.repeat(71),model:'m'},null]){respond=()=>Promise.resolve(bad);await ctx.lookupFor(r,'invalid',{});assert(seen.at(-1).text.includes('retry'),JSON.stringify(bad))}
 const m=calls.length;await ctx.lookupFor(r,'word '.repeat(9),{});assert.equal(calls.length,m);assert(seen.at(-1).text.includes('short phrase'));
 // An older Wizard without the system Look up says so instead of failing silently.
 delete window.WizardApp;await ctx.lookupFor(r,'older-shell',{});assert.match(seen.at(-1).text,/needs a newer Wizard/);
 console.log('PASS: system Look up only (words + passage); any server-picked fast model; plain reasons; chapter/edition/context cache; dismissal/newer/edition/navigation fences; input bounds; older Wizard message');
})().catch(error=>{console.error(error);process.exitCode=1});
