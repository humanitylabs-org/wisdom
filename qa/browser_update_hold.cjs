/* Real-browser check for wisdom#23: Wisdom holds a shell update only for work a reload would lose.
 * Runs the real server (python -m qa.browser_fixture) and the real shared app-client (WISDOM_QA_CORE).
 * The standalone app-client keeps holds in a private map; this harness only exposes that map
 * (window.__wzHolds) so the check can read which holds are live.
 *   PLAYWRIGHT_DIR=.../node_modules/playwright WISDOM_QA_CORE=.../app-client.js node qa/browser_update_hold.cjs
 */
'use strict';
const {chromium}=require(process.env.PLAYWRIGHT_DIR);
const {spawn}=require('child_process'),{createInterface}=require('readline');
const fs=require('fs'),assert=require('assert/strict');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const shots=process.env.WISDOM_QA_EVIDENCE||'';
const results=[];
function check(name,ok,detail){results.push({name,ok,detail});console.log((ok?'PASS ':'FAIL ')+name+(detail?' :: '+JSON.stringify(detail):''));}
(async()=>{
 const fixture=spawn('python3',['-m','qa.browser_fixture'],{stdio:['ignore','pipe','inherit']});
 const line=await new Promise(r=>createInterface({input:fixture.stdout}).once('line',r));
 const url=JSON.parse(line).url;
 const browser=await chromium.launch({channel:'chromium-headless-shell'});
 try{
  const core=fs.readFileSync(process.env.WISDOM_QA_CORE,'utf8');
  const marker="const id = {}; localHolds.set(id, String(reason || 'Unsaved work'));";
  assert(core.includes(marker),'app-client standalone hold shape');
  const exposed=core.replace(marker,marker+' globalThis.__wzHolds = localHolds;');
  const context=await browser.newContext({viewport:{width:412,height:860},hasTouch:true,isMobile:true,serviceWorkers:'block'});
  await context.route('**/wizard-os-home/core/app-client.js',r=>r.fulfill({contentType:'application/javascript',body:exposed}));
  const page=await context.newPage();
  page.on('pageerror',e=>console.log('pageerror',e.message));
  const holds=()=>page.evaluate(()=>[...(globalThis.__wzHolds||new Map()).values()].filter(r=>/Wisdom/.test(r)));
  const key='wisdom.discussions.v1:/';
  // 1. A draft already written to this device, Wisdom loaded in the background (no sheet open).
  await page.goto(url);await page.waitForFunction(()=>window.WisdomDiscussion&&window.WizardApp);
  await page.evaluate(k=>localStorage.setItem(k,JSON.stringify({'thread-a':{text:'my unsent question about this passage'}})),key);
  await page.reload();await page.waitForFunction(()=>window.WisdomDiscussion);await sleep(1500);
  const h1=await holds();
  check('1 saved discussion draft does not hold the update',h1.length===0,h1);
  check('1 the draft is still on the device after reload',JSON.parse(await page.evaluate(k=>localStorage.getItem(k),key))['thread-a']?.text==='my unsent question about this passage');
  // 3. A persisted entry with pending: true and no live request.
  await page.evaluate(k=>localStorage.setItem(k,JSON.stringify({'thread-b':{text:'',pending:{question:'q',request_id:'00000000-0000-4000-8000-000000000000',web_enabled:false}}})),key);
  await page.reload();await page.waitForFunction(()=>window.WisdomDiscussion);await sleep(1500);
  const h3=await holds();
  check('3 stale pending entry does not hold after refresh',h3.length===0,h3);
  // 1b. Typing a draft in the real sheet, then leaving it.
  await page.evaluate(k=>localStorage.removeItem(k),key);
  await page.reload();await page.waitForFunction(()=>window.WisdomDiscussion);
  let gate,asked=0;const released=new Promise(r=>gate=r);
  await context.route('**/api/discussions/*/ask',async r=>{asked++;await released;await r.fulfill({status:503,json:{error:'fixture offline'}})});
  await page.goto('about:blank');await page.goto(url+'#/read/example-chapter');await page.waitForSelector('.wb-reader .wb-flow');
  await page.waitForFunction(()=>window.WisdomDiscussion);await sleep(1500);
  await page.evaluate(()=>WisdomDiscussion.open({scope:'chapter'}));
  await page.waitForFunction(()=>document.querySelector('.wd-composer textarea')&&!document.querySelector('.wd-status')?.textContent.includes('Opening'),null,{timeout:20000});
  await page.fill('.wd-composer textarea','What does this chapter mean?');await sleep(300);
  if(shots)await page.screenshot({path:shots+'/typed.png'});
  const typed=await holds();
  await page.evaluate(()=>WisdomDiscussion.close());await sleep(500);
  const left=await holds();
  check('1 typed draft left in the sheet does not hold the update',left.length===0,{typed,left});
  const stored=JSON.parse(await page.evaluate(k=>localStorage.getItem(k)||'{}',key));
  check('1 typed draft is saved on the device',Object.values(stored).some(d=>d?.text==='What does this chapter mean?'),stored);
  // 2. Mid-send holds, then releases when the request settles.
  await page.evaluate(()=>WisdomDiscussion.open({scope:'chapter'}));
  await page.waitForFunction(()=>document.querySelector('.wd-composer textarea')?.value==='What does this chapter mean?',null,{timeout:20000});
  await page.waitForFunction(()=>!document.querySelector('.wd-send')?.disabled,null,{timeout:20000}).catch(()=>{});
  await page.evaluate(()=>document.querySelector('.wd-send')?.click());await sleep(800);
  const sending=await holds();
  check('2 request in flight holds the update',asked===1&&sending.length>0,{asked,sending});
  gate();await sleep(1500);
  const after=await holds();
  check('2 hold releases once the request settles',after.length===0,after);
  // A draft the device refused to store is real unsaved work: it still holds.
  await context.unroute('**/api/discussions/*/ask');
  await page.evaluate(()=>WisdomDiscussion.close());
  await page.evaluate(()=>{Storage.prototype.setItem=function(){throw new Error('quota')}});
  await page.evaluate(()=>WisdomDiscussion.open({scope:'chapter'}));
  await page.waitForFunction(()=>document.querySelector('.wd-composer textarea')&&!document.querySelector('.wd-status')?.textContent.includes('Opening'),null,{timeout:20000});
  await page.fill('.wd-composer textarea','A draft this device cannot store');await sleep(300);
  await page.evaluate(()=>WisdomDiscussion.close());await sleep(300);
  const refused=await holds();
  check('draft the device refused to store still holds',refused.length>0,refused);
 }finally{await browser.close();fixture.kill('SIGTERM');}
 const failed=results.filter(r=>!r.ok);console.log(failed.length?failed.length+' failed':'all passed');process.exit(failed.length?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
