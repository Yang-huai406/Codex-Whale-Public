import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInsightsService } from '../runtime/insights.mjs';
import { createDispatcher } from '../runtime/dispatcher.mjs';

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-refresh-test-')), now = Date.now();
  fs.mkdirSync(path.join(root, 'sessions'));
  const auth = path.join(root, 'auth.json');
  fs.writeFileSync(auth, JSON.stringify({ auth_mode: 'chatgpt', tokens: { account_id: 'synthetic-account' } }));
  fs.utimesSync(auth, new Date(now - 3600000), new Date(now - 3600000));
  t.after(() => { assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir()) + path.sep)); fs.rmSync(root, { recursive: true, force: true }); });
  const current = { id: 'openai', accountId: 'synthetic-account', key: null, setting: { monitorSessions: true } };
  const config = { codexHome: root, resolve: () => current };
  const data = (used = 20, observedAt = now - 1000) => ({ windows: [{ windowDurationMins: 300, usedPercent: used, observedAt, resetsAt: now + 3600000 }], tokens: { total: 5, complete: true } });
  const write = (used = 20) => fs.writeFileSync(path.join(root, 'sessions', 'rollout-refresh.jsonl'), [
    { type: 'session_meta', payload: { id: 'synthetic-session' } },
    { type: 'event_msg', timestamp: new Date(now - 1000).toISOString(), payload: { type: 'token_count', rate_limits: {
      limit_id: 'codex', primary: { used_percent: used, window_minutes: 300, resets_at: (now + 3600000) / 1000 },
    } } },
  ].map(v => JSON.stringify(v)).join('\n') + '\n');
  return { root, now, config, current, data, write };
}

test('manual refresh bypasses the service cache while background reads remain cached', async t => {
  const f = fixture(t); let used = 20, calls = 0;
  const service = createInsightsService(f.config, { now: () => f.now, scan: async () => { calls++; return f.data(used); } }); t.after(() => service.close());
  assert.equal((await service.get()).subscription.windows[0].usedPercent, 20);
  used = 35; assert.equal((await service.get()).subscription.windows[0].usedPercent, 20); assert.equal(calls, 1);
  assert.equal((await service.get({ force: true })).subscription.windows[0].usedPercent, 35); assert.equal(calls, 2);
});

test('manual requests during a background scan share exactly one forced follow-up scan', async t => {
  const f = fixture(t), jobs = [];
  const service = createInsightsService(f.config, { now: () => f.now, scan: () => new Promise(resolve => jobs.push(resolve)) }); t.after(() => service.close());
  const background = service.get(); await flush();
  const a = service.get({ force: true }), b = service.get({ force: true }); assert.equal(jobs.length, 1);
  jobs[0](f.data(20)); await background; await flush(); assert.equal(jobs.length, 2);
  jobs[1](f.data(35)); assert.deepEqual((await Promise.all([a, b])).map(r => r.subscription.windows[0].usedPercent), [35, 35]);
  assert.equal((await service.get()).subscription.windows[0].usedPercent, 35); assert.equal(jobs.length, 2);
});

test('concurrent forced callers reuse an already forced scan', async t => {
  const f = fixture(t), jobs = [];
  const service = createInsightsService(f.config, { scan: () => new Promise(resolve => jobs.push(resolve)) }); t.after(() => service.close());
  const a = service.get({ force: true }), b = service.get({ force: true }); await flush(); assert.equal(jobs.length, 1);
  jobs[0](f.data(35)); await Promise.all([a, b]); assert.equal(jobs.length, 1);
});

test('switching context cancels the queued manual refresh and rejects old quota', async t => {
  const f = fixture(t), jobs = [];
  const service = createInsightsService(f.config, { scan: (_options, signal) => new Promise(resolve => jobs.push({ resolve, signal })) }); t.after(() => service.close());
  const old = service.get(); await flush(); const queued = service.get({ force: true });
  f.current.accountId = 'changed-context'; const next = service.get(); await flush();
  assert.equal(jobs[0].signal.aborted, true); jobs[1].resolve(f.data(10)); assert.equal((await next).subscription.windows[0].usedPercent, 10);
  jobs[0].resolve(f.data(99)); assert.equal((await old).subscription.available, false); assert.equal((await queued).subscription.available, false);
  assert.equal(jobs.length, 2); assert.equal((await service.get()).subscription.windows[0].usedPercent, 10);
});

test('an old snapshot remains old after manual refresh and scan limits are explicit', async t => {
  const f = fixture(t), at = f.now - 16 * 60000;
  const service = createInsightsService(f.config, { now: () => f.now, scan: async () => ({ ...f.data(20, at), quotaScan: { limited: true } }) }); t.after(() => service.close());
  const result = await service.get({ force: true });
  assert.equal(result.subscription.windows[0].observedAt, at); assert.equal(result.subscription.windows[0].stale, true);
  assert.equal(result.subscription.scanLimited, true); assert.match(result.subscription.reason, /待更新.*不代表订阅到期/);
});

test('failed refresh removes previously cached quota and tokens', async t => {
  const f = fixture(t); let fail = false;
  const service = createInsightsService(f.config, { scan: async () => fail ? { error: 'observation-timeout' } : f.data(20) }); t.after(() => service.close());
  assert.equal((await service.get()).subscription.available, true); fail = true;
  const result = await service.get({ force: true }); assert.equal(result.subscription.available, false); assert.deepEqual(result.subscription.windows, []); assert.equal(result.tokens, null);
});

test('the real dispatcher propagates refresh=1 through the worker to current file contents', async t => {
  const f = fixture(t); f.write(20);
  const server = createDispatcher({ dataDir: path.join(f.root, 'data'), service: { config: f.config, turns: new Map(), close: async () => {} }, monitor: false, autoRefresh: false }); t.after(() => server.close());
  const get = async route => JSON.parse((await server.dispatch(route)).body.toString());
  assert.equal((await get('/api/insights')).subscription.windows[0].usedPercent, 20); f.write(45);
  assert.equal((await get('/api/insights')).subscription.windows[0].usedPercent, 20);
  assert.equal((await get('/api/insights?refresh=1')).subscription.windows[0].usedPercent, 45);
});
