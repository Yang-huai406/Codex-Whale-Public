import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const box = { module: { exports: {} }, AbortController, setTimeout, clearTimeout };
vm.runInNewContext(fs.readFileSync(new URL('../desktop/ui/subscription-view.js', import.meta.url), 'utf8'), box);
const { createStore, normalize, refreshMessage, bubbleValues } = box.module.exports;
const now = Date.parse('2026-10-10T08:00:00Z');
const data = (used = 20, observedAt = now) => ({ ok: true, subscription: { available: true, windows: [
  { windowDurationMins: 300, usedPercent: used, observedAt, resetsAt: now + 3600000 },
  { windowDurationMins: 10080, usedPercent: 40, observedAt, resetsAt: now + 86400000 },
] }, tokens: { total: 20, complete: true } });
const response = value => ({ ok: true, json: async () => value });
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
function fixture(t) {
  const jobs = [], updates = [];
  const store = createStore({ now: () => now, fetchImpl: (url, options) => new Promise(resolve => jobs.push({ url, options, resolve })) });
  store.onChange(value => updates.push(value)); t.after(() => store.invalidate());
  return { jobs, updates, store };
}

test('manual refresh before dispatch upgrades the shared request to refresh=1', async t => {
  const f = fixture(t), a = f.store.refresh(), b = f.store.refresh({ force: true });
  assert.equal(a, b); await flush(); assert.equal(f.jobs.length, 1); assert.equal(f.jobs[0].url, '/api/insights?refresh=1');
  f.jobs[0].resolve(response(data())); await a;
});

test('manual refresh after background dispatch gets one forced follow-up for all consumers', async t => {
  const f = fixture(t), background = f.store.refresh(); await flush();
  const a = f.store.refresh({ force: true }), b = f.store.refresh({ force: true }); assert.equal(a, b);
  f.jobs[0].resolve(response(data(20))); await background; await flush();
  assert.deepEqual(f.jobs.map(j => j.url), ['/api/insights', '/api/insights?refresh=1']);
  assert.equal(f.updates.some(value => value.status === 'ready'), false, 'the superseded background response must not masquerade as completed manual refresh');
  f.jobs[1].resolve(response(data(35))); const [first, second] = await Promise.all([a, b]);
  assert.equal(first.windows[0].remainingText, '65.0%'); assert.equal(second.windows[0].remainingText, '65.0%');
  assert.equal(f.store.snapshot().windows[0].remainingText, '65.0%'); assert.equal(f.jobs.length, 2);
  assert.equal(refreshMessage(first), '订阅额度已刷新');
});

test('a failed background scan does not swallow the queued manual refresh', async t => {
  const f = fixture(t), background = f.store.refresh(); await flush(); const manual = f.store.refresh({ force: true });
  f.jobs[0].resolve({ ok: false }); await background; await flush(); assert.equal(f.jobs[1].url, '/api/insights?refresh=1');
  f.jobs[1].resolve(response(data(40))); assert.equal((await manual).windows[0].remainingText, '60.0%');
});

test('a mode/context change cancels the queued refresh without reviving old values', async t => {
  const f = fixture(t), old = f.store.refresh(); await flush(); const manual = f.store.refresh({ force: true });
  f.store.invalidate(); const next = f.store.refresh(); await flush();
  assert.equal(f.jobs[0].options.signal.aborted, true); f.jobs[1].resolve(response(data(10))); await next;
  f.jobs[0].resolve(response(data(99))); await Promise.all([old, manual]);
  assert.equal(f.jobs.length, 2); assert.equal(f.store.snapshot().windows[0].remainingText, '90.0%');
});

test('stale observation never labels a future reset as expired', () => {
  const value = normalize(data(30, now - 16 * 60000), { now });
  assert.equal(value.windows[0].remainingText, '70.0%（待更新）');
  assert.equal(value.windows[0].resetPassed, false); assert.equal(value.windows[0].statusText, '快照待更新');
  assert.doesNotMatch(value.windows[0].resetText, /过期|到期|已到/);
  assert.match(refreshMessage(value), /待更新/); assert.equal(value.windows[0].observedAt, now - 16 * 60000);
});

test('a reached reset stays distinct from age-only stale data', () => {
  const input = data(); input.subscription.windows[0].resetsAt = now;
  const value = normalize(input, { now });
  assert.equal(value.windows[0].resetPassed, true); assert.match(value.windows[0].resetText, /已到重置时间/);
  assert.equal(value.windows[1].resetPassed, false); assert.equal(value.windows[1].stale, false);
});

test('already age-stale snapshots still notify consumers when the future reset arrives', async () => {
  let at = now, serial = 0; const timers = new Map(), input = data(30, now - 16 * 60000);
  input.subscription.windows[0].resetsAt = now + 1000;
  const store = createStore({ now: () => at, fetchImpl: async () => response(input),
    schedule: (fn, ms) => { const id = ++serial; timers.set(id, { fn, ms }); return id; }, cancel: id => timers.delete(id) });
  const updates = []; store.onChange(value => updates.push(value)); await store.refresh();
  assert.equal(store.snapshot().windows[0].stale, true); assert.equal(store.snapshot().windows[0].resetPassed, false);
  const timer = [...timers.values()].find(value => value.ms === 1000); assert.ok(timer);
  at += 1000; timer.fn(); assert.equal(updates.at(-1).windows[0].resetPassed, true); store.invalidate();
});

test('partial zero totals remain unknown while complete recorded zeros remain zero', () => {
  const input = data(); input.tokens = { total: 0, last5Hours: 0, complete: false };
  assert.equal(bubbleValues(normalize(input, { now })).tokens_7d, '暂无记录');
  input.tokens.complete = true; assert.equal(bubbleValues(normalize(input, { now })).tokens_7d, '0 token');
});

test('refresh feedback distinguishes failure, no observation and bounded observation', () => {
  assert.match(refreshMessage(normalize(null, { status: 'error', now })), /失败/);
  assert.match(refreshMessage(normalize({ subscription: { available: false, reason: '尚未观测到额度' } }, { now })), /尚未观测/);
  const input = data(); input.subscription.scanLimited = true;
  assert.match(refreshMessage(normalize(input, { now })), /本次额度检索范围有限/);
});
