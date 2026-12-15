import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const usage=n=>({fixture:{input_tokens:n,cached_input_tokens:0,output_tokens:0}});
const main=(name)=>({id:name+':round',sessionId:name,turnId:'round',rootSessionId:name,rootTurnId:'round',scanComplete:true});
const child=(name,root)=>({id:name+':work',sessionId:name,turnId:'work',isSubagent:true,parentThreadId:root.sessionId,rootSessionId:root.sessionId,rootTurnId:root.turnId,lineageComplete:true});
export async function verifyDesktop({app,window,screen,setHost,dispatcher,errors}) {
  const output=process.env.WHALE_DESKTOP_VERIFY_DIR,checks=[],requests=[],commits=[],geometry=[];
  const ev=code=>window.webContents.executeJavaScript(code),service=dispatcher.whale;
  const originalDispatch=dispatcher.dispatch,front=`document.querySelector('.dshwv-frame[aria-hidden="false"]')`;
  const wait=async(predicate,label)=>{for(let i=0;i<120;i++){if(await predicate())return;await delay(60);}throw Error('Timed out: '+label);};
  const count=()=>ev('__terminalCommits.length');
  async function shown(expected) {
    await wait(()=>ev(`!__whaleRenderTest.status().switching && __whaleRenderTest.status().shown && ${front}?.textContent.includes(${JSON.stringify(expected)})`),'terminal '+expected);
    await delay(100);
  }
  async function capture(name) {
    const metric=await ev(`(()=>{const pop=document.querySelector('.dshwv-pop').getBoundingClientRect(),frame=${front};
      const cx=pop.left+pop.width*454/1026,cy=pop.top+pop.height*248/700,rx=pop.width*354/1026,ry=pop.height*213/700;
      const elements=[...frame.children].filter(e=>getComputedStyle(e).display!=='none'&&e.textContent).map(e=>{const r=e.getBoundingClientRect();return {text:e.textContent,inside:Math.max(...[r.left,r.right].flatMap(x=>[r.top,r.bottom].map(y=>((x-cx)/rx)**2+((y-cy)/ry)**2)))<=1.03};});
      return {text:frame.textContent,elements,pop:pop.toJSON()};})()`);
    assert.ok(metric.elements.every(item=>item.inside),'unified cost fits ellipse');geometry.push({name,...metric});
    const p=metric.pop,clip={x:Math.max(0,Math.floor(p.x)-8),y:Math.max(0,Math.floor(p.y)-8),width:Math.ceil(p.width)+16,height:Math.ceil(p.height)+16};
    fs.writeFileSync(path.join(output,name+'.png'),(await window.webContents.capturePage(clip)).toPNG());
  }
  dispatcher.dispatch=async(url,options={})=>{
    if(url.startsWith('/api/account-notices'))requests.push(url);
    return originalDispatch(url,options);
  };
  try {
    assert.equal(dispatcher.watcher,null,'live session monitor disabled');
    const area=screen.getPrimaryDisplay().workArea;
    await setHost({hostAlive:true,hostPid:123456,window:'0',visible:true,attached:true,bounds:screen.dipToScreenRect(null,{x:area.x+30,y:area.y+30,width:900,height:720})});
    window.setIgnoreMouseEvents(true,{forward:false});
    await wait(()=>ev('window.__whaleRenderTest && document.querySelector(".dshwv-img")?.naturalWidth>0'),'renderer ready');
    await delay(650);
    await ev(`(()=>{
      window.__terminalCommits=[];window.__terminalSounds=[];
      const open=WhaleRendering.BubbleRenderer.prototype.open;
      WhaleRendering.BubbleRenderer.prototype.open=async function(...args){const committed=await open.apply(this,args);if(committed&&this.front.root.textContent.includes('本轮'))__terminalCommits.push({text:this.front.root.textContent,at:Date.now()});return committed;};
      const play=WhaleFeedback.play;WhaleFeedback.play=function(...args){__terminalSounds.push(args[0]);return play.apply(this,args);};
      __whaleRenderTest.scale(1);__whaleRenderTest.place(250,280,false);__whaleRenderTest.close();
    })()`);
    await service.getBalance({force:true});
    const ordinary=main('ordinary');service.beginTurn(ordinary);await service.turns.get(ordinary.id).start;
    for(const balance of [12.2456,12.1456,12.0456]){service.provider.amount=balance;await service.getBalance({force:true});await delay(1100);assert.equal(await count(),0);}
    assert.equal(service.usageRecords().today.total,0.3);assert.deepEqual(service.accountNotices().notices,[]);
    await service.finishTurn({...ordinary,outcome:'completed',notify:true,byModel:usage(10)});
    await shown('10 tokens');assert.equal(await count(),1);await capture('ordinary-unified');
    assert.match(geometry.at(-1).text,/期间账户新增消耗/);assert.ok(geometry.at(-1).text.includes('0.30'));
    checks.push('three ordinary debit polls keep daily 0.30 and show no intermediate bubble; one terminal bubble contains 10 tokens and labelled account interval');
    await ev('__whaleRenderTest.close()');await delay(1100);
    const ultra=main('ultra'),first=child('first',ultra),second=child('second',ultra);
    service.beginTurn(ultra);await service.turns.get(ultra.id).start;service.beginTurn(first);service.beginTurn(second);
    await service.finishTurn({...first,outcome:'completed',notify:false,byModel:usage(20)});
    service.updateTurn({...second,byModel:usage(30)});await delay(1100);assert.equal(await count(),1);
    const ending=service.finishTurn({...ultra,outcome:'completed',notify:true,byModel:usage(10)});
    await delay(150);assert.equal(service.lastTurn().seq,1);
    await service.finishTurn({...second,outcome:'completed',notify:false,byModel:usage(30)});await ending;
    await shown('60 tokens');assert.equal(await count(),2);assert.equal(service.lastTurn().childTurns,2);await capture('ultra-unified');
    const late=child('late',ultra);service.beginTurn(late);await service.finishTurn({...late,outcome:'completed',notify:false,byModel:usage(5)});
    assert.equal(service.lastTurn().tokens,65);assert.equal(service.lastTurn().seq,2);await delay(1200);assert.equal(await count(),2);
    checks.push('Ultra child ends stay silent; root waits known child then displays one 60-token summary; late child silently revises same seq to 65');
    await ev('__whaleRenderTest.close()');
    assert.equal(await ev("WhaleAccountView.setMode('subscription')"),true);await delay(200);
    const subscription=main('subscription');service.beginTurn(subscription);await service.turns.get(subscription.id).start;
    await service.finishTurn({...subscription,outcome:'completed',notify:true,byModel:usage(42)});
    await shown('42 token');assert.equal(await count(),3);await capture('subscription-unified');
    checks.push('subscription display receives the same terminal-only root notification once');
    await ev('__whaleRenderTest.close()');await delay(1100);
    assert.equal(await ev("WhaleAccountView.setMode('api')"),true);await delay(200);
    const cancelled=main('cancelled');service.beginTurn(cancelled);await service.turns.get(cancelled.id).start;
    await service.finishTurn({...cancelled,outcome:'aborted',statusNotify:true,byModel:usage(7)});
    await shown('7 tokens');assert.equal(await count(),4);assert.match(await ev(`${front}.textContent`),/取消/);
    checks.push('cancelled root reports recorded consumption neutrally once');
    commits.push(...await ev('__terminalCommits'));
    assert.deepEqual(requests,[],'retired account popup endpoints are never polled by real UI');
    assert.deepEqual(await ev('__terminalSounds'),[],'fixture user sound settings preserved');
    assert.equal(errors.length,0,JSON.stringify(errors));
    fs.writeFileSync(path.join(output,'account-notices.json'),JSON.stringify({ok:true,policy:'root-turn',checks,commits,geometry,requests},null,2));
    dispatcher.dispatch=originalDispatch;await setHost({hostAlive:false});
  } catch(error) {
    dispatcher.dispatch=originalDispatch;
    fs.writeFileSync(path.join(output,'account-notices.json'),JSON.stringify({ok:false,error:error.stack,checks,commits,geometry,requests,errors},null,2));app.exit(1);
  }
}
