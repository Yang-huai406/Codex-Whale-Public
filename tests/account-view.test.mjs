import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
const source = await fs.readFile(new URL('../desktop/ui/account-view.js', import.meta.url), 'utf8');
const subscriptionSource = await fs.readFile(new URL('../desktop/ui/subscription-view.js', import.meta.url), 'utf8');
const subscriptionModule = { module: { exports: {} } }; vm.runInNewContext(subscriptionSource, subscriptionModule);
const exported = { module: { exports: {} }, require: name => { assert.equal(name, './subscription-view.js'); return subscriptionModule.module.exports; } }; vm.runInNewContext(source, exported);
const { windowText, tokenText, noticeText, quotaLabel } = exported.module.exports;

test('quota periods remain distinct regardless of incoming label',()=>{
  assert.equal(quotaLabel({windowDurationMins:300,label:'primary'}),'5 小时额度');
  assert.equal(quotaLabel({windowDurationMins:10080,label:'secondary'}),'每周额度');
  assert.equal(quotaLabel({windowDurationMins:60,label:'独立窗口'}),'独立窗口');
});

test('missing snapshot values never become zero quota or tokens', () => {
  for (const value of [null, undefined, NaN, Infinity, -1, '50']) {
    assert.equal(windowText({ usedPercent: value }), '额度比例未知');
    assert.equal(tokenText(value), '暂无记录');
  }
  assert.match(windowText({ usedPercent: 25.5, stale: true }), /已用 25.5% · 剩余 74.5%（快照待更新）/);
  assert.equal(tokenText(0), '0 token');
});
test('subscription failure consumption displays tokens without API money or fun failure text', () => {
  assert.equal(noticeText({ completionKind: 'failed', tokens: 10, amount: 5 }), '本轮本机已观测：10 token');
  assert.equal(noticeText({ completionKind: 'failed', failureKind: 'high-demand' }), '挤不进去...');
  assert.equal(noticeText({ completionKind: 'completed', tokens: 10, amount: 5 }), '本轮本机已观测：10 token');
});
function runtime(fetch) {
  const storage = new Map(); const events = [];
  const context = { document: { documentElement: {dataset:{}}, readyState: 'loading', addEventListener() {}, querySelectorAll(){return []} }, window: { dispatchEvent(e) { events.push(e); } }, localStorage: { getItem(k) { return storage.get(k); }, setItem(k,v) { storage.set(k,v); } }, fetch, AbortController, setTimeout, clearTimeout, Event: class { constructor(type) { this.type = type; } }, CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options.detail; } } };
  vm.runInNewContext(subscriptionSource, context);
  vm.runInNewContext(source, context);
  return { api: context.window.WhaleAccountView, storage, events, window:context.window };
}
test('subscription completion and cancellation dispatch the shared token bubble without API money or a toast',async()=>{
  const r=runtime(async()=>({ok:true,json:async()=>({mode:'subscription'})}));
  const messages=[];r.window.whaleToast=message=>messages.push(message);
  r.api.notice({completionKind:'success',tokens:12,amount:100});assert.equal(messages.length,0);
  await r.api.setMode('subscription');
  r.api.notice({completionKind:'success',tokens:12480,amount:100,currency:'USD'});
  r.api.notice({completionKind:'cancelled',tokens:12,amount:10});
  r.api.notice({completionKind:'success',tokens:12,notify:false});
  assert.equal(messages.length,0);
  const notices=r.events.filter(event=>event.type==='whale-subscription-turn-notice').map(event=>r.api.turnNoticeModules(event.detail));
  assert.equal(notices.length,2);assert.match(notices[0][1].text,/12,480 token/);assert.match(notices[1][1].text,/12 token/);
  assert.ok(notices.every(modules=>!/[\$¥]|USD|API|%/.test(modules.map(m=>m.text).join(' '))));
});
test('a rejected save preserves mode and does not emit false switch events', async () => {
  for (const fetch of [async () => ({ ok: false }), async () => ({ ok: true, json: async () => ({ mode: 'api' }) }), async () => { throw Error('offline'); }]) {
    const { api, storage, events } = runtime(fetch);
    assert.equal(await api.setMode('subscription'), false);
    assert.equal(api.mode, 'api'); assert.equal(storage.size, 0); assert.equal(events.length, 0);
  }
});
test('successful switches persist display mode only after server acknowledgement', async () => {
  let resolve; let request;
  const { api, storage, events } = runtime((url, options) => { request = { url, options }; return new Promise(r => { resolve = r; }); });
  const pending = api.setMode('subscription');
  assert.equal(api.mode, 'api'); assert.equal(storage.size, 0);
  assert.equal(await api.setMode('api'), false);
  resolve({ ok: true, json: async () => ({ mode: 'subscription' }) });
  assert.equal(await pending, true); assert.equal(api.mode, 'subscription');
  assert.equal(storage.get('dshw-account-view'), 'subscription');
  assert.equal(request.url, '/api/display-mode'); assert.equal(request.options.body, '{"mode":"subscription"}');
  assert.equal(events[0].type, 'whale-account-view'); assert.equal(events[0].detail.mode, 'subscription');
});
