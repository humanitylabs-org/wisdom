/* Real-browser check for wisdom#23 (reopened): a fresh load of Wisdom with old state on the box and on the device,
 * and nobody touching Wisdom, holds no shell update.
 * Old state seeded before the load: a server discussion whose reply is stuck (cancel_unconfirmed, or streaming with no
 * live reply behind it), an old Request-a-collection draft, an old discussion draft and a stale `pending` question.
 * Then an owner tap elsewhere in Wisdom (a chapter rating) must not turn the old request draft into a hold either.
 * Runs the real server (python -m qa.browser_fixture) and the real shared app-client (WISDOM_QA_CORE); the harness only
 * exposes the standalone client's private hold map (window.__wzHolds).
 *   PLAYWRIGHT_DIR=.../node_modules/playwright WISDOM_QA_CORE=.../app-client.js node qa/browser_fresh_load_hold.cjs
 */
'use strict';
const {chromium}=require(process.env.PLAYWRIGHT_DIR);
const {spawn,spawnSync}=require('child_process'),{createInterface}=require('readline');
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const shots=process.env.WISDOM_QA_EVIDENCE||'';
const results=[];
function check(name,ok,detail){results.push({name,ok,detail});console.log((ok?'PASS ':'FAIL ')+name+(detail?' :: '+JSON.stringify(detail):''));}
function sql(db,statements){
 const r=spawnSync('python3',['-c','import sqlite3,sys,json\nc=sqlite3.connect(sys.argv[1])\nfor s,a in json.loads(sys.argv[2]): c.execute(s,a)\nc.commit()',db,JSON.stringify(statements)],{encoding:'utf8'});
 assert.equal(r.status,0,r.stderr);
}
(async()=>{
 const tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||os.tmpdir(),'wisdom-23-fresh-'));
 const fixture=spawn('python3',['-m','qa.browser_fixture'],{stdio:['ignore','pipe','inherit'],env:{...process.env,TMPDIR:tmp}});
 const line=await new Promise(r=>createInterface({input:fixture.stdout}).once('line',r));
 const url=JSON.parse(line).url;
 const db=fs.readdirSync(tmp).map(d=>path.join(tmp,d,'data','wisdom.sqlite')).find(f=>fs.existsSync(f));
 assert(db,'fixture database');
 const browser=await chromium.launch({channel:'chromium-headless-shell'});
 try{
  const core=fs.readFileSync(process.env.WISDOM_QA_CORE,'utf8');
  const marker="const id = {}; localHolds.set(id, String(reason || 'Unsaved work'));";
  assert(core.includes(marker),'app-client standalone hold shape');
  const exposed=core.replace(marker,marker+' globalThis.__wzHolds = localHolds;');
  const context=await browser.newContext({viewport:{width:412,height:860},hasTouch:true,isMobile:true,serviceWorkers:'block'});
  await context.route('**/wizard-os-home/core/app-client.js',r=>r.fulfill({contentType:'application/javascript',body:exposed}));
  const page=await context.newPage();
  const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('pageerror',e.message)});
  const holds=()=>page.evaluate(()=>[...(globalThis.__wzHolds||new Map()).values()].filter(r=>/Wisdom/.test(r)));
  await page.goto(url);await page.waitForFunction(()=>window.WisdomDiscussion&&window.WizardApp);
  // Old state on the box: two discussions whose replies never finished (no reply runs behind them now).
  const made=await page.evaluate(async()=>{
   const w=await (await fetch('api/wisdom')).json(),out=[];
   for(const e of w.entries.slice(0,2)){
    const r=await fetch('api/discussions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({entry_id:e.id,body_sha256:e.body_sha256,scope:'chapter'})});
    out.push((await r.json()).id);
   }
   return out;
  });
  assert.equal(made.filter(Boolean).length,2,'two fixture discussions');
  const at=new Date().toISOString(),stuck=[['cancel_unconfirmed',made[0]],['streaming',made[1]]];
  sql(db,stuck.flatMap(([state,id],i)=>[
   ["INSERT INTO wisdom_discussion_messages(id,thread_id,role,content,state,request_id,payload_hash,created) VALUES(?,?,?,?,?,?,?,?)",['u'+i+'0'.repeat(31),id,'user','An old question','complete','old-request-'+i,'x',at]],
   ["INSERT INTO wisdom_discussion_messages(id,thread_id,role,content,state,error,created) VALUES(?,?,?,?,?,?,?)",['a'+i+'0'.repeat(31),id,'assistant','part of an old reply',state,state==='cancel_unconfirmed'?'The model has not confirmed Stop. Tap Stop again to retry cancellation.':null,at]]]));
  const listed=await page.evaluate(async()=>(await (await fetch('api/discussions')).json()).threads.filter(t=>t.active).length);
  check('setup: the box lists two discussions with a stuck reply',listed===2,{listed});
  // Old state on the device: a request draft, a discussion draft and a stale pending question.
  await page.evaluate(()=>{
   localStorage.setItem('wisdom:/:request-draft-v1',JSON.stringify({text:'Old request: Stoics on grief'}));
   localStorage.setItem('wisdom.discussions.v1:/',JSON.stringify({'old-a':{text:'an old discussion draft'},'old-b':{text:'',pending:{question:'q',request_id:'00000000-0000-4000-8000-000000000000',web_enabled:false}}}));
  });
  // 5. Fresh load, nobody touches Wisdom; wait past the discussion monitor's first poll.
  await page.goto('about:blank');await page.goto(url);await page.waitForFunction(()=>window.WisdomDiscussion);await sleep(7000);
  const fresh=await holds();
  check('5 fresh load with old state on box and device holds no update',fresh.length===0,fresh);
  // 5. An owner tap elsewhere (rating a chapter) settles without leaving a hold behind for the old request draft.
  await page.goto('about:blank');await page.goto(url+'#/read/example-chapter');await page.waitForSelector('.wb-reader .wb-flow');await sleep(1500);
  const rated=await page.evaluate(async()=>{const b=document.querySelector('[data-wisdom-rate]');if(!b)return false;b.click();return true});
  await sleep(2500);
  const afterTap=await holds();
  check('5 a rating tap leaves no hold for the old request draft',afterTap.length===0,{rated,afterTap});
  // 6. The old states are visible, saved drafts: the request draft reopens in the Request sheet, the stuck reply
  //    opens in its discussion with Stop, and the request draft is still on the device.
  const kept=await page.evaluate(()=>JSON.parse(localStorage.getItem('wisdom:/:request-draft-v1')||'null')?.text);
  check('6 the old request draft is still saved on the device',kept==='Old request: Stoics on grief',{kept});
  await page.goto('about:blank');await page.goto(url+'#/browse');await sleep(1500);
  const reqOpened=await page.evaluate(()=>{const b=document.querySelector('[data-wisdom-request]');if(b){b.click();return true}return false});
  if(reqOpened){
   await page.waitForSelector('#wb-req-text');
   const shown=await page.$eval('#wb-req-text',t=>t.value);
   check('6 the Request sheet shows the old draft',shown==='Old request: Stoics on grief',{shown});
   await page.evaluate(()=>history.back());await sleep(500);
  }
  await page.goto('about:blank');await page.goto(url+'#/read/example-chapter');await page.waitForSelector('.wb-reader .wb-flow');
  await page.waitForFunction(()=>window.WisdomDiscussion);await sleep(1000);
  await page.evaluate(()=>WisdomDiscussion.open({scope:'chapter'}));
  await page.waitForFunction(()=>document.querySelector('.wd-composer textarea')&&!document.querySelector('.wd-status')?.textContent.includes('Opening'),null,{timeout:20000});
  const mid=await page.evaluate(()=>document.querySelector('.wd-send')?.dataset.mode);
  check('6 the stuck reply opens as a visible discussion with Stop',mid==='stop',{mode:mid});
  if(shots)await page.screenshot({path:shots+'/stuck-reply-open.png'});
  await page.evaluate(()=>WisdomDiscussion.close());await sleep(800);
  check('5 opening and closing the stuck discussion leaves no hold',(await holds()).length===0,await holds());
  check('no page errors',errors.length===0,errors);
 }finally{await browser.close();fixture.kill('SIGTERM');}
 const failed=results.filter(r=>!r.ok);console.log(failed.length?failed.length+' failed':'all passed');process.exit(failed.length?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
