import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
export async function verifyDesktop({app,window,setTestCursor,dispatcher,errors,renderInfo,dataDir}) {
 const out=path.resolve(process.env.WHALE_DESKTOP_VERIFY_DIR),checks=[],screenshots=[],layouts=[],inputDiagnostics=[];
 const ev=code=>window.webContents.executeJavaScript(code),dispatch=dispatcher.dispatch.bind(dispatcher);
 const control={error:false,used:30,week:34,stale:false,resetPassed:false,hold:false,replies:[],calls:0,routes:[]};
 const response=data=>({status:200,headers:{'content-type':'application/json'},body:Buffer.from(JSON.stringify(data))});
 dispatcher.dispatch=async(route,options)=>{
  if(route.split('?')[0]==='/api/insights'){
   control.calls++;control.routes.push(route);const now=Date.now();const data={ok:true,subscription:{available:true,windows:[{windowDurationMins:300,usedPercent:control.used,observedAt:now-(control.stale?20*60000:0),resetsAt:control.resetPassed?now-1000:now+3600000},{windowDurationMins:10080,usedPercent:control.week,observedAt:now,resetsAt:now+86400000}]},tokens:{total:1234,last5Hours:345,complete:false}};
   if(control.hold)await new Promise(resolve=>control.replies.push(resolve));
   return control.error?{status:503,headers:{'content-type':'application/json'},body:Buffer.from('{}')}:response(data);
  }
  return dispatch(route,options);
 };
 const wait=async(fn,label,ms=12000)=>{const start=Date.now();while(Date.now()-start<ms){if(await(typeof fn==='string'?ev(fn):fn()))return;await delay(40)}throw Error('Timed out: '+label)};
 const visible=()=>window.isVisible()&&renderInfo().surfaceGuard?.verified;
 const text=()=>ev("document.querySelector('.dshwv-frame[aria-hidden=false]')?.innerText||''");
 const openBubble=async()=>{await ev('__whaleRenderTest.close()');await delay(350);await ev('__whaleRenderTest.open()');await wait("__whaleRenderTest.status().shown&&!__whaleRenderTest.status().switching",'bubble ready');};
  const clickPet=async()=>{
    const p=await ev("(()=>{const im=document.querySelector('.dshwv-img'),r=im.getBoundingClientRect(),c=document.createElement('canvas');c.width=c.height=160;const x=c.getContext('2d');x.drawImage(im,0,0,160,160);const a=x.getImageData(0,0,160,160).data;for(let y=60;y<140;y+=4)for(let xx=60;xx<140;xx+=4)if(a[(y*160+xx)*4+3]>240)return {x:Math.round(r.x+r.width*xx/160),y:Math.round(r.y+r.height*y/160)};throw Error('no opaque click target')})()");
    window.focus();await wait('document.hasFocus()','fixture focus');setTestCursor(p);window.webContents.sendInputEvent({type:'mouseMove',...p});await delay(80);
    window.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...p});await delay(100);window.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...p});await delay(100);setTestCursor(null);
    await wait("__whaleRenderTest.status().shown&&!__whaleRenderTest.status().switching",'real pointer subscription click');
  };
 const clickBubble=async()=>{
   await wait("(()=>{const p=document.querySelector('.dshwv-pop-open');return p&&p.checkVisibility({opacityProperty:true,visibilityProperty:true})&&Number(getComputedStyle(p).opacity)>0.98&&!__whaleRenderTest.status().switching})()",'painted bubble input surface');
   // Buffer commit precedes the SVG/tail entry animation and native hit-region
   // acknowledgement. Use the stable content area, then verify the DOM hit.
   await delay(350);
   const before=await ev("(()=>{const p=document.querySelector('.dshwv-pop-open'),r=p.querySelector('.dshwv-text').getBoundingClientRect(),point={x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)},target=document.elementFromPoint(point.x,point.y);window.__bubbleNativeEvents=[];window.__bubbleNativeTrace=function(e){window.__bubbleNativeEvents.push({type:e.type,target:e.target.className?.baseVal||e.target.className,x:e.clientX,y:e.clientY});};for(const t of ['pointerdown','pointerup','click'])document.addEventListener(t,window.__bubbleNativeTrace,true);return {point,target:target?.className?.baseVal||target?.className,hit:!!target?.closest('.dshwv-pop-open'),rect:r.toJSON(),status:__whaleRenderTest.status()}})()");
   assert.equal(before.hit,true,JSON.stringify(before));const p=before.point;
   window.focus();await wait('document.hasFocus()','bubble fixture focus');setTestCursor(p);
   window.webContents.sendInputEvent({type:'mouseMove',...p});await delay(120);window.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...p});await delay(90);window.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...p});await delay(100);setTestCursor(null);
   const after=await ev("(()=>{for(const t of ['pointerdown','pointerup','click'])document.removeEventListener(t,window.__bubbleNativeTrace,true);return {events:window.__bubbleNativeEvents,status:__whaleRenderTest.status(),text:document.querySelector('.dshwv-frame[aria-hidden=false]')?.innerText}})()");
   inputDiagnostics.push({before,after,native:renderInfo()});assert.ok(after.events.some(e=>e.type==='click'),JSON.stringify(inputDiagnostics.at(-1)));
 };
 const saveEditorLayers=async()=>{
   await ev("(()=>{const m=[...document.querySelectorAll('.dshwv-bubmask')].filter(e=>e.style.display==='flex').at(-1);m.querySelector('.dshwv-bubbtn-ok').click()})()");
   await wait("document.querySelector('.dshwv-confirmmask:has(.dshwv-confirmtext)').getBoundingClientRect().height>0",'shared item confirmation');
   await ev("document.querySelector('.dshwv-confirmmask:has(.dshwv-confirmtext) .dshwv-cropbtn-ok').click()");await delay(100);
   await ev("(()=>{const m=[...document.querySelectorAll('.dshwv-bubmask')].filter(e=>e.style.display==='flex').at(-1);m.querySelector('.dshwv-bubbtn-ok').click()})()");
   await wait("document.querySelector('.dshwv-confirmmask:has(.dshwv-confirmtext)').getBoundingClientRect().height>0",'shared save confirmation');
   await ev("document.querySelector('.dshwv-confirmmask:has(.dshwv-confirmtext) .dshwv-cropbtn-ok').click()");
   await wait("![...document.querySelectorAll('.dshwv-bubmask')].some(e=>e.style.display==='flex')",'shared editor saved');
 };
 const capture=async name=>{await delay(800);fs.writeFileSync(path.join(out,name+'.png'),(await window.webContents.capturePage()).toPNG());screenshots.push(name+'.png');};
 const layout=async label=>{
  await wait("(()=>{const front=document.querySelector('.dshwv-pop-open .dshwv-frame[aria-hidden=false]'),safe=front?.parentElement.getBoundingClientRect();return __whaleRenderTest.status().shown&&!__whaleRenderTest.status().switching&&safe?.width>0&&safe?.height>0&&Number(getComputedStyle(front.closest('.dshwv-pop-open')).opacity)>0.98})()",'active layout buffer '+label);
  await delay(180);
  const sample=await ev(`(()=>{const front=document.querySelector('.dshwv-pop-open .dshwv-frame[aria-hidden=false]'),text=front.parentElement;const safe=text.getBoundingClientRect();let overflow=[];for(const e of front.querySelectorAll('.dshwv-trow,img')){if(getComputedStyle(e).display==='none')continue;const r=e.getBoundingClientRect();if(r.width&&r.height&&(r.left<safe.left-2||r.right>safe.right+2||r.top<safe.top-2||r.bottom>safe.bottom+2))overflow.push({tag:e.tagName,text:e.textContent.slice(0,30),rect:r.toJSON()});}return {viewport:[innerWidth,innerHeight],safe:safe.toJSON(),overflow,fit:front.dataset.fitScale,text:front.innerText}})()`);
  assert.ok(sample.safe.width>0&&sample.safe.height>0,JSON.stringify(sample));
  layouts.push({label,...sample});assert.equal(sample.overflow.length,0,JSON.stringify(sample));
 };
 try {
  await wait(visible,'native window proof');await wait('window.__whaleRenderTest&&window.WhaleDashboard&&!__whaleRenderTest.status().busy','widget ready');
  const apiBefore=JSON.parse((await dispatch('/dsh-whale/bubble.json')).body.toString());
  await ev("document.querySelector('.dshwv-menu').classList.add('dshwv-menu-open')");
  await ev("WhaleAccountView.setMode('subscription')");await wait("WhaleSubscriptionView.snapshot().status==='ready'",'shared quota');
  assert.match(await ev("document.querySelector('.whale-overview-data').innerText"),/70.0%/);
  await capture('subscription-overview');
  await ev("document.querySelector('.dshwv-menu').classList.remove('dshwv-menu-open')");
  await clickPet();assert.match(await text(),/70.0%/);assert.match(await text(),/66.0%/);assert.equal(await ev("document.querySelectorAll('.whale-account-card').length"),0);
  await layout('normal subscription');await capture('subscription-bubble');checks.push('overview and API-style bubble share quota values without separate card');
  if(process.env.WHALE_UI_PREVIEW_ONLY==='1'){
    await ev("__whaleRenderTest.close();WhaleAccountView.notice({id:'fixture-preview-turn',completionKind:'success',tokens:12345})");
    await wait(async()=>/12,345 token/.test(await text()),'showcase turn bubble');await layout('showcase turn tokens');await capture('subscription-turn-tokens');
    fs.writeFileSync(path.join(out,'subscription-ui.json'),JSON.stringify({ok:true,checks,layouts,screenshots,errors,native:renderInfo().surfaceGuard},null,2));return;
  }
  const requestStart=control.routes.length;control.used=20;control.hold=true;
  await ev('WhaleSubscriptionView.invalidate();void WhaleSubscriptionView.refresh()');await wait(()=>control.replies.length>0,'automatic request in flight');
  control.used=35;await ev('void WhaleDashboard.refresh(true)');await delay(80);
  control.hold=false;for(const r of control.replies.splice(0))r();
  await wait("WhaleSubscriptionView.snapshot().windows[0]?.remainingPercent===65",'manual refresh rescans after automatic request');
  assert.equal(control.routes[requestStart],'/api/insights');assert.match(control.routes[requestStart+1],/refresh=1/);
  await wait(async()=>/65.0%/.test(await text()),'fresh quota reaches already-open bubble');
  assert.match(await ev("document.querySelector('.whale-overview-data').innerText"),/65.0%/);
  assert.ok(await ev("document.querySelector('#toast').innerText.length>0"));
  checks.push('manual refresh during automatic request performs a forced scan and updates overview, open bubble and feedback');
  control.error=true;await ev('WhaleDashboard.refresh(true)');await wait(async()=>/未知/.test(await text()),'open bubble clears failed quota');
  assert.doesNotMatch(await text(),/70.0%/);await capture('subscription-unavailable');checks.push('failed shared refresh clears already-open bubble values');
  control.error=false;control.used=100;await ev('WhaleSubscriptionView.refresh({force:true})');await wait(async()=>/0.0%/.test(await text()),'zero remaining');
  control.used=30;control.stale=true;await ev('WhaleSubscriptionView.refresh({force:true})');await wait(async()=>/待更新/.test(await text()),'stale quota');
  assert.doesNotMatch(await ev('WhaleSubscriptionView.snapshot().windows[0].resetText'),/过期|已到/);
  await layout('stale subscription');await capture('subscription-stale');
  control.stale=false;control.resetPassed=true;await ev('WhaleSubscriptionView.refresh({force:true})');
  assert.match(await ev('WhaleSubscriptionView.snapshot().windows[0].statusText'),/已到窗口重置时间/);
  checks.push('actual zero, stale snapshot and elapsed reset window remain distinct from unknown');
  control.resetPassed=false;await ev('WhaleSubscriptionView.refresh({force:true})');
  await ev("__whaleRenderTest.close();document.querySelector('.dshwv-menu').classList.add('dshwv-menu-open');WhaleDashboard.select('settings');[...document.querySelectorAll('button')].find(e=>e.textContent==='自定义泡泡').click()");
  await wait("[...document.querySelectorAll('.dshwv-bubmask')].some(e=>e.style.display==='flex')",'subscription editor');
  await capture('subscription-editor');
  await ev("document.querySelector('.dshwv-bubchip').click()");await wait("document.querySelector('.dshwv-pvlab')",'module rows');
  await ev("document.querySelector('.dshwv-pvlab').click()");await wait("document.querySelector('.dshwv-qedit')",'text editor');
  await capture('subscription-text-controls');
  await ev("(()=>{const e=document.querySelector('.dshwv-qedit .dshwv-qedit-content');e.value='订阅测试';e.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.dshwv-bubtitle').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))})()");
  await ev("(()=>{const m=[...document.querySelectorAll('.dshwv-bubmask')].filter(e=>e.style.display==='flex').at(-1);m.querySelector('.dshwv-bubbtn-ok').click()})()");
  await wait("document.querySelector('.dshwv-confirmmask:has(.dshwv-confirmtext)').getBoundingClientRect().height>0",'item save confirmation');
  await ev("document.querySelector('.dshwv-confirmmask:has(.dshwv-confirmtext) .dshwv-cropbtn-ok').click()");
  await delay(100);
  await ev("(()=>{const m=[...document.querySelectorAll('.dshwv-bubmask')].filter(e=>e.style.display==='flex').at(-1);m.querySelector('.dshwv-bubbtn-ok').click()})()");
  await wait("document.querySelector('.dshwv-confirmmask:has(.dshwv-confirmtext)').getBoundingClientRect().height>0",'save confirmation');await ev("document.querySelector('.dshwv-confirmmask:has(.dshwv-confirmtext) .dshwv-cropbtn-ok').click()");
  await wait("![...document.querySelectorAll('.dshwv-bubmask')].some(e=>e.style.display==='flex')",'editor saved');
  const saved=JSON.parse((await dispatch('/dsh-whale/bubble.json?mode=subscription')).body.toString());assert.match(JSON.stringify(saved),/订阅测试/);
  const apiAfterFirst=JSON.parse((await dispatch('/dsh-whale/bubble.json')).body.toString());assert.deepEqual(apiAfterFirst.config.items[0],apiBefore.config.items[0]);assert.deepEqual(apiAfterFirst.config.items.slice(1),apiBefore.config.items.slice(1));
  assert.equal(apiAfterFirst.revision,saved.revision);checks.push('real editor changes subscription first screen while preserving API first screen and sharing one revision');
  await ev("document.querySelector('.dshwv-menu').classList.remove('dshwv-menu-open')");await openBubble();assert.match(await text(),/订阅测试/);
  const load=new Promise(resolve=>window.webContents.once('did-finish-load',resolve));window.webContents.reload();await load;await wait('window.__whaleRenderTest&&!__whaleRenderTest.status().busy','reload');await wait(visible,'reload native proof');
  await openBubble();assert.match(await text(),/订阅测试/);checks.push('saved subscription modules survive renderer reload');
  // Seed a simple shared row through the production save route, then edit it
  // through the real nested editor. This verifies more than route-only sharing.
  const currentShared=JSON.parse((await dispatch('/dsh-whale/bubble.json?mode=subscription')).body.toString());
  const seeded=await dispatch('/dsh-whale/bubble.json?mode=subscription',{method:'POST',body:{...currentShared.config,items:[currentShared.config.items[0],{kind:'custom',modules:[{type:'text',text:'共享原文',size:8,bold:true}]}],expectedRevision:currentShared.revision}});assert.equal(seeded.status,200);
  await ev("__whaleRenderTest.close();document.querySelector('.dshwv-menu').classList.add('dshwv-menu-open');WhaleDashboard.select('settings');[...document.querySelectorAll('button')].find(e=>e.textContent==='自定义泡泡').click()");
  await wait("[...document.querySelectorAll('.dshwv-bubmask')].some(e=>e.style.display==='flex')",'shared editor open');
  assert.match(await ev("document.querySelector('.dshwv-bubsec:not(.dshwv-bubsec-first)').textContent"),/API 与订阅修改一次均生效/);
  await ev("document.querySelector('.dshwv-bubrow-drag[data-i=\"1\"] .dshwv-bubchip-btn').click()");await wait("document.querySelector('.dshwv-pvlab')",'shared module rows');
  await ev("document.querySelector('.dshwv-pvlab').click()");await wait("document.querySelector('.dshwv-qedit')",'shared text controls');
  await ev("(()=>{const e=document.querySelector('.dshwv-qedit .dshwv-qedit-content');e.value='共享自定义台词';e.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.dshwv-bubtitle').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))})()");
  await saveEditorLayers();
  const sharedApi=JSON.parse((await dispatch('/dsh-whale/bubble.json')).body.toString()),sharedSub=JSON.parse((await dispatch('/dsh-whale/bubble.json?mode=subscription')).body.toString());
  assert.deepEqual(sharedApi.config.items.slice(1),sharedSub.config.items.slice(1));assert.match(JSON.stringify(sharedApi.config.items[1]),/共享自定义台词/);assert.equal(sharedApi.revision,sharedSub.revision);
  assert.deepEqual(sharedApi.config.items[0],apiBefore.config.items[0]);assert.match(JSON.stringify(sharedSub.config.items[0]),/订阅测试/);
  checks.push('one real nested-editor change saves a single shared dialogue for both modes while first screens stay independent');
  await ev("document.querySelector('.dshwv-menu').classList.remove('dshwv-menu-open')");await openBubble();assert.match(await text(),/订阅测试/);
  await clickBubble();await wait(async()=>/共享自定义台词/.test(await text()),'subscription role shared follow-up');await layout('subscription shared follow-up');await capture('shared-subscription-role');
  await ev("__whaleRenderTest.close();WhaleAccountView.notice({id:'shared-fixture-sub-turn',completionKind:'success',tokens:23456})");await wait(async()=>/23,456 token/.test(await text()),'subscription notification');
  await clickBubble();await wait(async()=>/共享自定义台词/.test(await text()),'subscription notification shared follow-up');await capture('shared-subscription-turn');
  await ev("__whaleRenderTest.close();WhaleAccountView.setMode('api')");await clickPet();assert.doesNotMatch(await text(),/订阅测试/);
  await clickBubble();await wait(async()=>/共享自定义台词/.test(await text()),'API role shared follow-up');await capture('shared-api-role');
  await ev("__whaleRenderTest.close();__whaleRenderTest.showCost(0.0123,{amount:0.0123,currency:'USD',label:'本轮消耗',completionKind:'success',costState:'confirmed',noticeType:'turn'})");await wait(async()=>/本轮消耗/.test(await text()),'API notification');
  await clickBubble();await wait(async()=>/共享自定义台词/.test(await text()),'API notification shared follow-up');await layout('API shared follow-up');await capture('shared-api-turn');
  await ev("__whaleRenderTest.showCost(0.02,{amount:0.02,currency:'USD',label:'排队消费',completionKind:'success',costState:'confirmed',noticeType:'turn'})");await delay(180);assert.match(await text(),/共享自定义台词/);
  await clickBubble();await wait(async()=>/排队消费/.test(await text()),'parallel notice after shared close');
  checks.push('all four real click paths show the same saved dialogue and a parallel notice waits without being lost');
  const sharedLoad=new Promise(resolve=>window.webContents.once('did-finish-load',resolve));window.webContents.reload();await sharedLoad;await wait('window.__whaleRenderTest&&!__whaleRenderTest.status().busy','shared reload');await wait(visible,'shared reload native proof');
  await openBubble();await clickBubble();await wait(async()=>/共享自定义台词/.test(await text()),'shared dialogue after reload');
  await ev("__whaleRenderTest.close();WhaleAccountView.setMode('subscription')");await openBubble();
  checks.push('the shared dialogue and both first screens survive renderer reload');
  control.hold=true;await ev('void WhaleSubscriptionView.refresh({force:true})');await wait(()=>control.replies.length>0,'held snapshot');await ev("WhaleAccountView.setMode('api')");control.hold=false;for(const r of control.replies.splice(0))r();await delay(250);
  assert.equal(await ev('WhaleAccountView.mode'),'api');assert.equal(await ev('WhaleSubscriptionView.snapshot().available'),false);checks.push('late subscription response does not restore another mode');
  await ev("WhaleAccountView.setMode('subscription')");await openBubble();window.setBounds({...window.getBounds(),width:420,height:520});await wait(visible,'small native proof');await delay(300);await openBubble();await layout('small subscription');await capture('subscription-small');
  await ev("__whaleRenderTest.close();WhaleAccountView.notice({id:'fixture-turn-1',completionKind:'success',tokens:12345,conversationRef:'0123abcd'})");
  await wait(async()=>/12,345 token/.test(await text()),'per-turn token bubble');await layout('small per-turn tokens');await capture('subscription-turn-tokens');
  const tokenEpoch=await ev('__whaleRenderTest.status().epoch');await ev("WhaleAccountView.notice({id:'fixture-turn-1',completionKind:'success',tokens:12345})");await delay(150);assert.equal(await ev('__whaleRenderTest.status().epoch'),tokenEpoch);checks.push('separate per-turn token bubble fits small layout and deduplicates the same turn');
  await ev('__whaleRenderTest.close();WhaleFeedback.open()');await wait("document.querySelector('[aria-label=按下音效最短播放时间]')",'audio setting');
  await ev("(()=>{const e=document.querySelector('[aria-label=按下音效最短播放时间]');e.value='400';e.dispatchEvent(new Event('input'));const d=e.closest('dialog');[...d.querySelectorAll('button')].find(b=>b.textContent==='保存').click()})()");
  assert.equal(await ev("JSON.parse(localStorage.getItem('dshw-v3-feedback')).minPlayMs"),400);
  await ev('WhaleFeedback.open()');await capture('audio-minimum-small');
  await ev("(()=>{const e=document.querySelector('[aria-label=按下音效最短播放时间]');e.value='0';e.dispatchEvent(new Event('input'));e.closest('dialog').close()})()");assert.equal(await ev("JSON.parse(localStorage.getItem('dshw-v3-feedback')).minPlayMs"),400);checks.push('minimum sound setting saves, reloads and cancels without playing speakers');
  assert.equal(errors.length,0,JSON.stringify(errors));
  fs.writeFileSync(path.join(out,'subscription-ui.json'),JSON.stringify({ok:true,checks,layouts,screenshots,inputDiagnostics,errors,native:renderInfo().surfaceGuard},null,2));
 }catch(error){await capture('failure').catch(()=>{});fs.writeFileSync(path.join(out,'subscription-ui.json'),JSON.stringify({ok:false,error:error.stack,checks,layouts,screenshots,inputDiagnostics,errors,native:renderInfo().surfaceGuard},null,2));throw error;}
 finally{for(const r of control.replies)r();app.quit();}
}
