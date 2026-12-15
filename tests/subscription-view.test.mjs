import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const box={module:{exports:{}},Date,AbortController,setTimeout,clearTimeout};
vm.runInNewContext(fs.readFileSync(new URL('../desktop/ui/subscription-view.js',import.meta.url),'utf8'),box);
const {normalize,bubbleValues,createStore,windowText}=box.module.exports;
const now=1791460000000;
const record=(used=30)=>({ok:true,subscription:{available:true,windows:[{windowDurationMins:300,usedPercent:used,observedAt:now,resetsAt:now+3600000},{windowDurationMins:10080,usedPercent:34,observedAt:now,resetsAt:now+86400000}]},tokens:{total:123,last5Hours:42,complete:false}});
const response=data=>({ok:true,json:async()=>data});
test('one formatter supplies identical percentages, real zero and partial token labels',()=>{
 const s=normalize(record(),{now});assert.equal(s.windows[0].remainingText,'70.0%');assert.equal(bubbleValues(s).quota_week_remaining,'66.0%');assert.equal(bubbleValues(s).tokens_7d,'123 token（部分）');
 assert.equal(normalize(record(100),{now}).windows[0].remainingText,'0.0%');
 for(const v of [null,undefined,false,'30',-1,NaN,Infinity,101]){const d=record();d.subscription.windows[0].usedPercent=v;assert.equal(normalize(d,{now}).windows[0].remainingPercent,null);assert.equal(windowText({usedPercent:v}),'额度比例未知');}
});
test('unavailable login never displays residual window values and stale status advances with time',()=>{
 const data=record();data.subscription.available=false;assert.equal(normalize(data,{now}).windows[0].remainingText,'未知');
 assert.equal(normalize(record(),{now:now+16*60000}).windows[0].remainingText,'70.0%（待更新）');
 const zero=record(0);zero.subscription.windows[0].resetsAt=now;assert.equal(normalize(zero,{now}).windows[0].stale,true);
});
test('concurrent overview, bubble and detail refreshes share one request',async()=>{
 let calls=0,finish;const store=createStore({now:()=>now,fetchImpl:()=>{calls++;return new Promise(r=>finish=r)}});
 const a=store.refresh(),b=store.refresh({force:true});assert.equal(a,b);await Promise.resolve();assert.equal(calls,1);finish(response(record()));await a;
 await store.refresh();assert.equal(calls,1);assert.equal(store.snapshot().windows[0].remainingText,'70.0%');
});
test('failed refresh clears old percentages for every consumer',async()=>{
 let fail=false;const store=createStore({now:()=>now,fetchImpl:async()=>fail?{ok:false}:response(record())});await store.refresh();fail=true;await store.refresh({force:true});
 assert.equal(store.snapshot().status,'error');assert.equal(bubbleValues(store.snapshot()).quota_5h_remaining,'未知');assert.equal(store.snapshot().tokens.total,null);
});
test('mode invalidation prevents a late old response from replacing the new snapshot',async()=>{
 const responses=[];const store=createStore({now:()=>now,fetchImpl:()=>new Promise(r=>responses.push(r))});const old=store.refresh();await Promise.resolve();store.invalidate();const next=store.refresh();await Promise.resolve();responses[1](response(record(10)));await next;responses[0](response(record(80)));await old;
 assert.equal(store.snapshot().windows[0].remainingText,'90.0%');
});
test('a timed-out request cannot later resurrect values even if fetch ignores abort',async()=>{
 let trigger,finish;const store=createStore({now:()=>now,schedule:fn=>{trigger=fn;return 1},cancel:()=>{},fetchImpl:()=>new Promise(r=>finish=r)});
 const p=store.refresh();await Promise.resolve();trigger();await p;assert.equal(store.snapshot().status,'error');finish(response(record()));await Promise.resolve();await Promise.resolve();assert.equal(store.snapshot().available,false);
});
test('an open bubble is notified when a snapshot expires without another request',async()=>{
 let at=now,serial=0,calls=0;const timers=new Map(),events=[],data=record();data.subscription.windows[0].resetsAt=now+1000;
 const store=createStore({now:()=>at,fetchImpl:async()=>{calls++;return response(data)},schedule:(fn,ms)=>{const id=++serial;timers.set(id,{fn,ms});return id},cancel:id=>timers.delete(id)});
 store.onChange(s=>events.push(s));await store.refresh();const timer=[...timers.values()].find(t=>t.ms===1000);assert.ok(timer);at+=1000;timer.fn();
 assert.match(events.at(-1).windows[0].remainingText,/待更新/);assert.equal(calls,1);store.invalidate();assert.equal(store.snapshot().available,false);
});
