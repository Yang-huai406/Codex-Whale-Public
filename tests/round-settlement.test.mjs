import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { WhaleService } from '../runtime/service.mjs';
import { UsageLedger } from '../runtime/ledger.mjs';
import { DEFAULT_CONFIG } from '../runtime/config.mjs';

function fixture(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-root-settlement-'));
  const context = { accountId: 'a'.repeat(24), model: 'model', setting: {
    ...structuredClone(DEFAULT_CONFIG), models: { model: { input: 1, cachedInput: 1, output: 1 } }, ...options.setting } };
  const config = { dataDir: dir, codexHome: dir, resolve: () => structuredClone(context) };
  const provider = { used: 0, async balance(c) { return { ok: true, accountId: c.accountId, currency: 'USD', totalUsed: this.used, totalBalance: 100 - this.used }; } };
  const services = [], make = extra => { const s = new WhaleService({ config, provider, ...extra }); services.push(s); return s; };
  t.after(async () => {
    for (const service of services) await service.close();
    const target = path.resolve(dir);
    assert.ok(target.startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(target).startsWith('whale-root-settlement-'));
    fs.rmSync(target, { recursive: true, force: true });
  });
  return { dir, context, provider, make };
}
const usage = input => ({ model: { input_tokens: input, cached_input_tokens: 0, output_tokens: 0 } });
const root = (session = 'root', turn = 'round') => ({ id: session + ':' + turn, sessionId: session, turnId: turn, rootTurnId: turn, rootSessionId: session });
const child = (session, owner = root()) => ({ id: session + ':work', sessionId: session, turnId: 'work',
  isSubagent: true, rootTurnId: owner.turnId, rootSessionId: owner.sessionId, parentThreadId: owner.sessionId, lineageComplete: true });

test('ordinary repeated debit samples update the live ledger and produce only one terminal root notice', async t => {
  const { make, provider } = fixture(t, { setting: { models: {} } }), service = make(), main = root();
  service.beginTurn(main); await service.turns.get(main.id).start;
  for (const used of [.1, .2, .3]) {
    provider.used = used; await service.getBalance({ force: true });
    assert.equal(service.lastTurn().seq, 0); assert.deepEqual(service.accountNotices().notices, []);
  }
  assert.equal(service.usageRecords().today.total, .3);
  await service.finishTurn({ ...main, outcome: 'completed', byModel: usage(100), notify: true });
  assert.equal(service.lastTurn().seq, 1); assert.equal(service.lastTurn().tokens, 100);
  assert.equal(service.lastTurn().amount, null); assert.equal(service.lastTurn().accountIntervalAmount, .3);
  assert.deepEqual(service.accountNotices().notices, []);
  await service.finishTurn({ ...main, outcome: 'completed', byModel: usage(100) });
  assert.equal(service.lastTurn().seq, 1);
});

test('Ultra root waits for known children and estimates their final tokens exactly once', async t => {
  const { make } = fixture(t), service = make({ childSettleMs: 2000 }), main = root(), sub = child('child', main);
  service.beginTurn(main); await service.turns.get(main.id).start; service.beginTurn(sub);
  service.updateTurn({ ...sub, byModel: usage(1000000) });
  const finishing = service.finishTurn({ ...main, outcome: 'completed', byModel: usage(1000000), notify: true });
  await new Promise(resolve => setImmediate(resolve)); assert.equal(service.lastTurn().seq, 0);
  await service.finishTurn({ ...sub, outcome: 'completed', byModel: usage(2000000), notify: false });
  await finishing;
  assert.equal(service.lastTurn().seq, 1); assert.equal(service.lastTurn().amount, 3);
  assert.equal(service.lastTurn().tokens, 3000000); assert.equal(service.lastTurn().childTurns, 1);
  assert.equal(service.lastTurn().aggregateState, 'complete');
});

test('bounded child timeout records known tokens and a late completion silently revises the same root', async t => {
  const { make } = fixture(t), service = make({ childSettleMs: 5 }), main = root(), sub = child('late', main);
  service.beginTurn(main); await service.turns.get(main.id).start; service.beginTurn(sub);
  service.updateTurn({ ...sub, byModel: usage(1000000) });
  await service.finishTurn({ ...main, outcome: 'completed', byModel: usage(1000000), notify: true });
  const before = service.lastTurn();
  assert.equal(before.seq, 1); assert.equal(before.amount, null); assert.equal(before.tokens, 2000000);
  assert.equal(before.aggregateState, 'partial'); assert.equal(before.pendingChildTurns, 1);
  await service.finishTurn({ ...sub, outcome: 'completed', byModel: usage(2000000), notify: false });
  const after = service.lastTurn();
  assert.equal(after.seq, 1); assert.equal(after.tokens, 3000000); assert.equal(after.amount, 3);
  assert.equal(after.aggregateState, 'complete'); assert.equal(after.notificationAt, before.notificationAt);
});

test('equal turn ids in different sessions cannot mix child usage', async t => {
  const { make } = fixture(t), service = make(), a = root('A'), b = root('B'), ca = child('CA', a), cb = child('CB', b);
  service.beginTurn(a); service.beginTurn(b); await Promise.all([service.turns.get(a.id).start, service.turns.get(b.id).start]);
  service.beginTurn(ca); service.beginTurn(cb);
  await service.finishTurn({ ...ca, byModel: usage(10), outcome: 'completed' });
  await service.finishTurn({ ...cb, byModel: usage(100), outcome: 'completed' });
  await service.finishTurn({ ...a, byModel: usage(1), outcome: 'completed', notify: true });
  assert.equal(service.lastTurn().tokens, 11);
  await service.finishTurn({ ...b, byModel: usage(2), outcome: 'completed', notify: true });
  assert.equal(service.lastTurn().tokens, 102); assert.equal(service.lastTurn().seq, 2);
});

test('a late child revises root tokens when the provider currency differs from the token-price scope', async t => {
  const { make } = fixture(t, { setting: { currency: 'CNY', models: {} } }), service = make(), main = root(), sub = child('late-currency', main);
  service.beginTurn(main); await service.turns.get(main.id).start;
  await service.finishTurn({ ...main, outcome: 'completed', byModel: usage(10), notify: true });
  assert.equal(service.lastTurn().currency, 'USD'); assert.equal(service.lastTurn().tokens, 10);
  service.beginTurn(sub); await service.finishTurn({ ...sub, outcome: 'completed', byModel: usage(20), notify: false });
  assert.equal(service.lastTurn().tokens, 30); assert.equal(service.lastTurn().seq, 1);
  assert.equal(service.lastTurn().amount, null); assert.equal(service.lastTurn().currency, 'USD');
});

test('late reliable lineage revises only an existing child before one unified root notice', async t => {
  const { make, context } = fixture(t), service = make(), main = root(), sub = {
    ...child('unresolved', main), rootSessionId: '', rootTurnId: '', lineageComplete: false };
  service.beginTurn(sub); await service.finishTurn({ ...sub, outcome: 'completed', byModel: usage(20), notify: false });
  assert.equal(service.lastTurn().seq, 0);
  service.beginTurn(main); await service.turns.get(main.id).start;
  const correction = { ...sub, rootSessionId: main.sessionId, rootTurnId: main.turnId,
    lineageComplete: true, lineageCorrection: true, byModel: usage(9999) };
  await service.finishTurn(correction);
  const stored = service.ledger.find(context.accountId + '-USD', sub);
  assert.equal(stored.tokens, 20); assert.equal(stored.rootSessionId, main.sessionId);
  await service.finishTurn({ ...main, outcome: 'completed', byModel: usage(10), notify: true });
  assert.equal(service.lastTurn().seq, 1); assert.equal(service.lastTurn().tokens, 30);
  const revision = stored.revision;
  await service.finishTurn(correction);
  assert.equal(service.ledger.find(context.accountId + '-USD', sub).revision, revision);
  assert.equal(service.lastTurn().seq, 1);
  await service.finishTurn({ ...correction, id: 'unknown:child' });
  assert.equal(service.ledger.load(context.accountId + '-USD').events.length, 2);
});

test('explicit unknown lineage clears both stale ownership fields on an active child update', async t => {
  const { make } = fixture(t), service = make(), main = root(), sub = child('cleared', main);
  service.beginTurn(main); service.beginTurn(sub);
  service.updateTurn({ ...sub, rootSessionId: '', rootTurnId: '', lineageComplete: false, byModel: usage(20) });
  assert.equal(service.turns.get(sub.id).rootSessionId, ''); assert.equal(service.turns.get(sub.id).rootTurnId, '');
  await service.finishTurn({ ...main, scanComplete: false, outcome: 'completed', byModel: usage(10), notify: true });
  assert.equal(service.lastTurn().tokens, 10); assert.equal(service.lastTurn().amount, null);
  assert.equal(service.lastTurn().aggregateState, 'partial');
});

test('cancelled roots publish once with neutral consumption and restored completions stay silent', async t => {
  const { make, provider } = fixture(t), service = make(), main = root();
  service.beginTurn(main); await service.turns.get(main.id).start; provider.used = .2;
  await service.finishTurn({ ...main, byModel: usage(10), outcome: 'aborted', statusNotify: true });
  assert.equal(service.lastTurn().seq, 1); assert.equal(service.lastTurn().completionKind, 'cancelled');
  assert.equal(service.lastTurn().failureKind, null); assert.equal(service.lastTurn().accountIntervalAmount, .2);
  const restored = root('restored'); service.beginTurn(restored);
  await service.finishTurn({ ...restored, outcome: 'completed', historical: true, byModel: usage(5), notify: false });
  assert.equal(service.lastTurn().seq, 1);
});

test('upgrade retires issued and pending legacy debit batches without changing observed totals or replay on restart', async t => {
  const { make, dir, context, provider } = fixture(t), legacy = new UsageLedger(dir), scope = context.accountId + '-USD', meter = 'b'.repeat(64);
  legacy.observe(scope, { ok: true, totalUsed: 0, meterKey: meter });
  legacy.observe(scope, { ok: true, totalUsed: .1, meterKey: meter });
  const issued = legacy.accountNotice(scope, meter);
  legacy.observe(scope, { ok: true, totalUsed: .3, meterKey: meter });
  const service = make(), state = legacy.load(scope).accountNotices;
  assert.equal(state.policy, 'root-turn'); assert.equal(state.pending, null); assert.equal(state.issued, null);
  assert.equal(state.acknowledgedSequence, state.sequence); assert.equal(legacy.load(scope).observed, .3);
  assert.deepEqual(legacy.acknowledgeNotices(scope, meter, [issued.id]), [issued.id]);
  provider.used = .4; await service.getBalance({ force: true });
  assert.deepEqual(service.accountNotices().notices, []); assert.equal(legacy.load(scope).accountNotices.pending, null);
  await service.close(); const restarted = make(); assert.deepEqual(restarted.accountNotices().notices, []);
});

test('frontend polls only terminal root notices and preserves safe interval currency in one snapshot', () => {
  const widget = fs.readFileSync(new URL('../assets/whale-widget.js', import.meta.url), 'utf8');
  assert.ok(!widget.includes('setInterval(pollAccountNotices'));
  assert.ok(!widget.includes('WhaleAccountNotices.create('));
  assert.ok(widget.includes('期间账户新增消耗'));
  const box = { module: { exports: {} } };
  vm.runInNewContext(fs.readFileSync(new URL('../desktop/ui/turn-notice.js', import.meta.url), 'utf8'), box);
  const notice = box.module.exports.snapshot({ amount: null, tokens: 20, accountIntervalAmount: .3, accountIntervalCurrency: 'USD', currency: 'CNY', aggregateState: 'partial' });
  assert.equal(notice.amount, null); assert.equal(notice.accountIntervalAmount, .3); assert.equal(notice.accountIntervalCurrency, 'USD');
  assert.equal(notice.aggregateState, 'partial'); assert.ok(Object.isFrozen(notice));
});
