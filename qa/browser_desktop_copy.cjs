// wisdom#21: on desktop (mouse) a selection never saves itself; Copy only copies and Highlight saves. Touch unchanged.
// Real HTTP fixture, disposable data, real mouse/touch via CDP. WISDOM_SWITCH=on flips the box switch
// (WIZARD_SWITCHES_DIR/switches.json) before the fixture starts; off checks today's behaviour is untouched.
const {chromium}=require(process.env.PLAYWRIGHT_DIR);
const {spawn}=require('child_process'),{createInterface}=require('readline');
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert');
const ON=process.env.WISDOM_SWITCH==='on',SW='desktop-select-no-autosave';
(async()=>{
 const evidence=process.env.WISDOM_QA_EVIDENCE||fs.mkdtempSync(path.join(os.tmpdir(),'wisdom-copy-'));fs.mkdirSync(evidence,{recursive:true});
 const swDir=fs.mkdtempSync(path.join(os.tmpdir(),'wisdom-sw-'));fs.writeFileSync(path.join(swDir,'switches.json'),JSON.stringify({[SW]:ON}));
 const fixture=spawn(process.env.PYTHON||'python3',['-m','qa.browser_fixture'],{env:{...process.env,WIZARD_SWITCHES_DIR:swDir},stdio:['ignore','pipe','inherit']});
 let browser;
 try{
  const info=await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('fixture timeout')),15000);fixture.once('exit',c=>reject(Error('fixture exit '+c)));createInterface({input:fixture.stdout}).once('line',l=>{clearTimeout(t);resolve(JSON.parse(l))})});
  browser=await chromium.launch({headless:true,channel:process.env.WISDOM_QA_BROWSER||'chromium-headless-shell'});
  const checks=[],errors=[],base=info.url;
  const setup=async(ctx,tag)=>{
   const page=await ctx.newPage();page.on('pageerror',e=>errors.push(tag+': '+e.message));
   await page.goto(base);await page.waitForSelector('.wb-home');
   const data=await page.evaluate(async()=>(await fetch('api/wisdom')).json());
   assert.equal(!!(data.switches&&data.switches[SW_ID()]),ON,'state carries the switch');
   // Each run starts with no saved highlights (contexts share the fixture's data).
   await page.evaluate(async ids=>{for(const id of ids)await api('wisdom/highlight',{action:'remove',id})},data.highlights.map(h=>h.id));
   const col=data.collections.find(c=>c.entries.some(i=>i!==c.overview)),A=col.entries.find(i=>i!==col.overview);
   const visibleWords=()=>page.evaluate(()=>{const st=document.querySelector('.wb-stage').getBoundingClientRect(),out=[];
    const w=document.createTreeWalker(document.querySelector('.wb-flow'),NodeFilter.SHOW_TEXT);let n;
    while((n=w.nextNode())&&out.length<60){const re=/\S+/g;let m;while((m=re.exec(n.data))&&out.length<60){const rg=document.createRange();rg.setStart(n,m.index);rg.setEnd(n,m.index+m[0].length);const b=rg.getBoundingClientRect();if(b.width>0&&b.left>=st.left&&b.right<=st.right&&b.top>st.top+40&&b.bottom<st.bottom-40)out.push({t:m[0],x:b.left+b.width/2,y:b.top+b.height/2})}}return out});
   const open=async()=>{await page.goto('about:blank');await page.goto(base+`#/read/${A}/${col.id}`);await page.waitForSelector(`.wb-reader[data-read="${A}"]`);await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(400);
    for(let i=0;i<6&&(await visibleWords()).length<14;i++){await page.keyboard.press('ArrowRight');await page.waitForTimeout(450)}
    assert((await visibleWords()).length>=14,'a page of body text')};
   const saved=async()=>(await page.evaluate(async()=>(await fetch('api/wisdom')).json())).highlights.length;
   const pop=()=>page.evaluate(()=>{const p=document.querySelector('.wb-hlpop');return {open:!!p&&!p.hidden,acts:[...(p?.querySelectorAll('[data-hl-act]')||[])].filter(b=>!b.hidden&&b.offsetParent).map(b=>b.dataset.hlAct),live:document.querySelectorAll('mark.wb-hl[data-hl="live"]').length,pending:document.querySelectorAll('mark.wb-hl.pending, mark.wb-hl[data-pending]').length}});
   return {page,open,visibleWords,saved,pop};
  };
  // Desktop, mouse.
  for(const skin of ['dark','light']){
   const ctx=await browser.newContext({viewport:{width:1280,height:820},colorScheme:skin,permissions:['clipboard-read','clipboard-write']});
   const {page,open,visibleWords,saved,pop}=await setup(ctx,'desktop-'+skin);
   await open();await skinIt(page,skin);const W=await visibleWords(),a=W[2],b=W[11],h0=await saved();
   const dragSel=async()=>{await page.mouse.move(a.x,a.y);await page.mouse.down();for(let i=1;i<=12;i++){await page.mouse.move(a.x+(b.x-a.x)*i/12,a.y+(b.y-a.y)*i/12);await page.waitForTimeout(16)}await page.mouse.up();await page.waitForTimeout(600)};
   await dragSel();
   const p1=await pop();assert(p1.open,'toolbar open after the mouse drag '+JSON.stringify(p1));
   await page.screenshot({path:path.join(evidence,`desktop-${skin}-${ON?'on':'off'}-selected.png`)});
   if(!ON){assert.equal(await saved(),h0+1,"switch off: a 10-word mouse drag still saves at once (unchanged)");checks.push(`switch off: mouse drag of 10 words saves at once (${skin})`);await ctx.close();continue}
   assert.equal(await saved(),h0,'no highlight saved on release');
   assert(['highlight','copy','note','ask'].every(x=>p1.acts.includes(x)),'pending toolbar: Highlight / Copy / Note / Ask '+JSON.stringify(p1));
   const expected=W.slice(2,12).map(w=>w.t).join(' ');
   await page.click('.wb-hlpop [data-hl-act="copy"]');await page.waitForTimeout(500);
   const clip=await page.evaluate(()=>navigator.clipboard.readText());
   assert.equal(clip.replace(/\s+/g,' ').trim(),expected,'clipboard has the selected text');
   assert.equal(await saved(),h0,'Copy saved nothing');
   assert.equal(await page.evaluate(()=>{const s=JSON.parse(localStorage.getItem('wisdom_state')||'null');return s?(s.highlights||[]).length:-1}).then(n=>n<=h0||n===-1),true,'wisdom_state unchanged');
   checks.push(`switch on: 10-word mouse drag stays a selection; Copy copies "${expected.slice(0,30)}…", nothing saved (${skin})`);
   await dragSel();await page.click('.wb-hlpop [data-hl-act="highlight"]');await page.waitForTimeout(700);
   assert.equal(await saved(),h0+1,'Highlight saved one');checks.push(`switch on: Highlight saves exactly one (${skin})`);
   await page.screenshot({path:path.join(evidence,`desktop-${skin}-on-highlighted.png`)});
   await page.mouse.click(5,400);await page.waitForTimeout(300);
   // Ask on a mouse selection opens the discussion and saves nothing.
   const c=W[14]||W[13],d=W[W.length-3];await page.mouse.move(c.x,c.y);await page.mouse.down();for(let i=1;i<=12;i++){await page.mouse.move(c.x+(d.x-c.x)*i/12,c.y+(d.y-c.y)*i/12);await page.waitForTimeout(16)}await page.mouse.up();await page.waitForTimeout(600);
   await page.click('.wb-hlpop [data-hl-act="ask"]');await page.waitForSelector('.wd-overlay:not([hidden]) .wd-panel',{timeout:5000});await page.waitForTimeout(700);
   assert.equal(await saved(),h0+1,'Ask saved nothing');checks.push(`switch on: Ask opens and saves no highlight (${skin})`);
   await ctx.close();
  }
  // Touch: a long-press drag over 8+ words still saves at once, switch on or off.
  {
   const ctx=await browser.newContext({viewport:{width:390,height:860},isMobile:true,hasTouch:true});
   const {page,open,visibleWords,saved}=await setup(ctx,'touch');const cdp=await ctx.newCDPSession(page);
   await open();const W=await visibleWords(),a=W[2],b=W[10],h0=await saved();
   const tp=(type,p)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:p?[{x:p.x,y:p.y}]:[]});
   await tp('touchStart',a);await page.waitForTimeout(650);for(let i=1;i<=10;i++){await tp('touchMove',{x:a.x+(b.x-a.x)*i/10,y:a.y+(b.y-a.y)*i/10});await page.waitForTimeout(20)}await tp('touchEnd');await page.waitForTimeout(800);
   assert.equal(await saved(),h0+1,'touch long-press drag over 9 words saves at once');checks.push('touch: long-press drag over 9 words still saves at once');
   await ctx.close();
  }
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({switch:ON?'on':'off',checks,evidence},null,1));
 }finally{if(browser)await browser.close();fixture.kill('SIGTERM')}
})().catch(e=>{console.error(e);process.exit(1)});
// A hosted Wizard skin, as wizard-appearance.js applies it (tokens on <html>), dark or light.
async function skinIt(page,scheme){
 const T=scheme==='light'?{canvas:'#f3eee5',base:'#f3eee5',chrome:'#ebe4d8',overlay:'rgba(255,255,255,.7)',surface:'#ffffff','surface-raised':'#faf6ef',text:'#1d1a16','text-secondary':'#4a443b','text-muted':'#7a7265',border:'#d9d0c2',accent:'#b8860b','accent-soft':'#f1e3bf','on-accent':'#ffffff','reader-surface':'#fbf7ef'}
  :{canvas:'#0c0b0a',base:'#0c0b0a',chrome:'#161412',overlay:'rgba(20,18,16,.8)',surface:'#1a1816','surface-raised':'#221f1c',text:'#f3ede2','text-secondary':'#cfc6b8','text-muted':'#958c7e',border:'#2e2a25',accent:'#e0b84c','accent-soft':'#3a2f14','on-accent':'#15110a','reader-surface':'#0f0e0c'};
 await page.evaluate(([T,scheme])=>{const r=document.documentElement;for(const k in T)r.style.setProperty('--wz-'+k,T[k]);r.style.colorScheme=scheme;r.dataset.skin=scheme==='light'?'qa-light':'qa-dark';r.dataset.presentation='window';r.dataset.colorScheme=scheme;r.setAttribute('data-wz-hosted','')},[T,scheme]);
 await page.waitForTimeout(200);
}
function SW_ID(){return 'desktop-select-no-autosave'}
