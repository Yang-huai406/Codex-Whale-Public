import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { SessionReader, resolveSessionLineage } from '../runtime/session-monitor.mjs';
import { safeTurn } from '../runtime/turn-journal.mjs';

const base = Date.parse('2026-12-15T08:00:00Z');
const meta = (id, parentThreadId = '', extra = {}) => ({ type: 'session_meta', payload: {
  id, timestamp: new Date(base).toISOString(), ...(parentThreadId ? { thread_source: 'subagent', parent_thread_id: parentThreadId } : {}), ...extra,
} });
const event = (type, turnId, at, extra = {}) => ({ type: 'event_msg', timestamp: new Date(at).toISOString(), payload: { type, turn_id: turnId, ...extra } });
const start = (turnId, at, extra = {}) => event('task_started', turnId, at, { started_at: at / 1000, ...extra });
const counts = input => ({ input_tokens: input, output_tokens: 0, cached_input_tokens: 0 });
const tokens = (input, at) => event('token_count', undefined, at, { info: { total_token_usage: counts(input), last_token_usage: counts(input) } });
const rows = values => values.map(JSON.stringify).join('\n') + '\n';
function temporary(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-lineage-'));
  t.after(() => {
    const target = path.resolve(root);
    assert.ok(target.startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(target).startsWith('whale-lineage-'));
    fs.rmSync(target, { recursive: true, force: true });
  });
  return root;
}
function replay(t, files) {
  const root = temporary(t), events = [];
  for (const [name, values] of Object.entries(files)) fs.writeFileSync(path.join(root, name + '.jsonl'), rows(values));
  const reader = new SessionReader({ root, defaultModel: 'model', onStart: value => events.push({ type: 'start', meta: value }),
    onEnd: value => events.push({ type: 'end', meta: value }), onUpdate: value => events.push({ type: 'update', meta: value }) });
  reader.tick(false, { forceDiscover: true });
  return { root, reader, events, end: id => events.find(item => item.type === 'end' && item.meta.id === id)?.meta };
}
const root = (sessionId, turnId, startedAt, ts) => ({ id: sessionId + ':' + turnId, sessionId, turnId, startedAt, ts, outcome: 'completed', isSubagent: false });
const child = (id, parentThreadId, startedAt, extra = {}) => ({ id, sessionId: id.split(':')[0], turnId: id.split(':')[1],
  parentThreadId, startedAt, lineageTimestampReliable: true, isSubagent: true, ...extra });

test('original task timestamp resolves a late child to the prior completed root, not the active next turn', () => {
  const first = root('main', 'one', base, base + 1000), next = { ...root('main', 'two', base + 2000, base + 4000), outcome: undefined };
  const records = new Map([[first.id, first], [next.id, next]]);
  assert.deepEqual(resolveSessionLineage(child('agent:late', 'main', base + 100), records), { rootSessionId: 'main', rootTurnId: 'one', lineageComplete: true });
  assert.deepEqual(resolveSessionLineage(child('agent:reused', 'main', base + 2200), records), { rootSessionId: 'main', rootTurnId: 'two', lineageComplete: true });
});

test('nested parent chains identify the original root and prefer an explicit root turn', () => {
  const main = root('main', 'round', base, base + 4000), other = root('main', 'next', base + 5000, base + 9000);
  const parent = { ...child('agent:work', 'main', base + 100), ts: base + 3000, outcome: 'completed' };
  const records = new Map([main, other, parent].map(item => [item.id, item]));
  assert.deepEqual(resolveSessionLineage(child('nested:part', 'agent', base + 200), records), { rootSessionId: 'main', rootTurnId: 'round', lineageComplete: true });
  assert.deepEqual(resolveSessionLineage(child('late:part', 'main', base + 6000, { declaredRootTurnId: 'round' }), records), { rootSessionId: 'main', rootTurnId: 'round', lineageComplete: true });
});

test('ambiguous explicit turn ids, missing timestamps, missing parents and cycles stay unresolved', () => {
  const records = new Map([root('a', 'same', base, base + 1000), root('b', 'same', base, base + 1000)].map(item => [item.id, item]));
  const missing = { rootSessionId: '', rootTurnId: '', lineageComplete: false };
  assert.deepEqual(resolveSessionLineage(child('x:part', '', base + 100, { declaredRootTurnId: 'same' }), records), missing);
  assert.deepEqual(resolveSessionLineage(child('x:part', 'a', NaN), records), missing);
  assert.deepEqual(resolveSessionLineage(child('x:part', 'absent', base + 100), records), missing);
  const a = { ...child('a:cycle', 'b', base), ts: base + 1000 }, b = { ...child('b:cycle', 'a', base), ts: base + 1000 };
  assert.deepEqual(resolveSessionLineage(a, new Map([[a.id, a], [b.id, b]])), missing);
  assert.deepEqual(resolveSessionLineage(child('x:part', '', NaN, { declaredRootTurnId: 'same', declaredRootSessionId: 'b' }), records),
    { rootSessionId: 'b', rootTurnId: 'same', lineageComplete: true });
});

test('reader resolves nested and reused child tasks even when child files are scanned first', t => {
  const { end } = replay(t, {
    nested: [meta('nested', 'agent'), start('part', base + 200), tokens(5, base + 250), event('task_complete', 'part', base + 300)],
    agent: [meta('agent', 'main'), start('first', base + 100), tokens(10, base + 150), event('task_complete', 'first', base + 500),
      start('second', base + 2100), tokens(25, base + 2200), event('task_complete', 'second', base + 2300)],
    main: [meta('main'), start('one', base), event('task_complete', 'one', base + 1000), start('two', base + 2000), event('task_complete', 'two', base + 3000)],
  });
  assert.equal(end('nested:part').rootSessionId, 'main'); assert.equal(end('nested:part').rootTurnId, 'one');
  assert.equal(end('agent:first').rootTurnId, 'one'); assert.equal(end('agent:second').rootTurnId, 'two');
  assert.equal(end('agent:second').byModel.model.input_tokens, 15);
});

test('fresh scan reports missing association as incomplete without contaminating the next root', t => {
  const { reader, end } = replay(t, {
    unknown: [meta('unknown', 'absent'), start('part', base + 100), tokens(5, base + 150), event('task_complete', 'part', base + 200)],
    main: [meta('main'), start('one', base), event('task_complete', 'one', base + 1000), start('two', base + 2000), event('task_complete', 'two', base + 3000)],
  });
  assert.equal(end('unknown:part').lineageComplete, false); assert.equal(end('unknown:part').rootTurnId, '');
  assert.equal(reader.scanCompleteFor(end('main:one')), false); assert.equal(reader.scanCompleteFor(end('main:two')), true);
});

test('journal retains explicit unknown lineage and scan completeness without copying raw metadata', () => {
  const saved = safeTurn({ id: 'agent:part', sessionId: 'agent', turnId: 'part', isSubagent: true,
    rootSessionId: '', rootTurnId: '', lineageComplete: false, scanComplete: false, rawText: 'never-copy', providerUrl: 'never-copy' });
  assert.equal(saved.rootSessionId, ''); assert.equal(saved.rootTurnId, ''); assert.equal(saved.lineageComplete, false); assert.equal(saved.scanComplete, false);
  assert.ok(!JSON.stringify(saved).includes('never-copy'));
  assert.equal(Object.hasOwn(safeTurn({ id: 'legacy', turnId: 'turn' }), 'rootSessionId'), false);
});

test('late parent discovery corrects a previously unresolved completed child before the root ending', t => {
  const { root: directory, reader, events, end } = replay(t, {
    child: [meta('child', 'main'), start('part', base + 100), tokens(5, base + 150), event('task_complete', 'part', base + 200)],
  });
  assert.equal(end('child:part').lineageComplete, false); events.length = 0;
  fs.writeFileSync(path.join(directory, 'main.jsonl'), rows([meta('main'), start('round', base), event('task_complete', 'round', base + 1000)]));
  reader.tick(false, { forceDiscover: true });
  const correction = events.find(item => item.meta.lineageCorrection);
  assert.equal(correction.meta.id, 'child:part'); assert.equal(correction.meta.rootSessionId, 'main'); assert.equal(correction.meta.rootTurnId, 'round');
  assert.equal(correction.meta.byModel.model.input_tokens, 5);
  assert.equal(reader.scanCompleteFor(end('main:round')), true);
});

async function workerFixture(t, rootContent, { discoverMs = 1000000 } = {}) {
  const dir = temporary(t); fs.writeFileSync(path.join(dir, 'main.jsonl'), rows(rootContent));
  const messages = [], worker = new Worker(new URL('../runtime/session-worker.mjs', import.meta.url), { workerData: {
    root: dir, defaultModel: 'model', intervalMs: 20, discoverMs, enabled: true, recoverIds: [],
  } });
  t.after(() => worker.terminate()); worker.on('message', message => messages.push(message));
  const waitFor = async predicate => { const deadline = Date.now() + 5000;
    while (!predicate()) { assert.ok(Date.now() < deadline, 'worker completion timed out'); await new Promise(resolve => setTimeout(resolve, 10)); }
  };
  await waitFor(() => messages.length > 0);
  return { dir, messages, waitFor, events: () => messages.flatMap(message => message.events) };
}

test('root ending forces new-file discovery before releasing the child and root together', async t => {
  const { dir, waitFor, events } = await workerFixture(t, [meta('main'), start('round', base), tokens(10, base + 50)]);
  fs.writeFileSync(path.join(dir, 'child.jsonl'), rows([meta('child', 'main'), start('part', base + 100), tokens(25, base + 150), event('task_complete', 'part', base + 200)]));
  fs.appendFileSync(path.join(dir, 'main.jsonl'), rows([event('task_complete', 'round', base + 1000)]));
  await waitFor(() => events().some(item => item.type === 'end' && item.meta.id === 'main:round'));
  const endings = events().filter(item => item.type === 'end');
  assert.deepEqual(endings.map(item => item.meta.id), ['child:part', 'main:round']);
  assert.equal(endings[0].meta.rootSessionId, 'main'); assert.equal(endings[0].meta.rootTurnId, 'round');
  assert.equal(endings[1].meta.scanComplete, true);
});

test('root release waits for a newly discovered child file to catch up past the scan chunk', async t => {
  const { dir, messages, waitFor, events } = await workerFixture(t, [meta('main'), start('round', base), tokens(10, base + 50)]);
  const padding = { type: 'response_item', payload: { text: 'x'.repeat(5 * 1024 * 1024) } };
  fs.writeFileSync(path.join(dir, 'child.jsonl'), rows([meta('child', 'main'), start('part', base + 100), padding, tokens(25, base + 150), event('task_complete', 'part', base + 200)]));
  fs.appendFileSync(path.join(dir, 'main.jsonl'), rows([event('task_complete', 'round', base + 1000)]));
  await waitFor(() => events().some(item => item.type === 'end' && item.meta.id === 'main:round'));
  assert.ok(messages.some(message => message.status.catchingUp));
  const endings = events().filter(item => item.type === 'end');
  assert.deepEqual(endings.map(item => item.meta.id), ['child:part', 'main:round']);
  assert.equal(endings[0].meta.byModel.model.input_tokens, 25); assert.equal(endings[1].meta.scanComplete, true);
});

test('worker sends a reliable late-child lineage correction before the related root ending', async t => {
  const { dir, waitFor, events } = await workerFixture(t, [meta('main')], { discoverMs: 20 });
  fs.writeFileSync(path.join(dir, 'child.jsonl'), rows([meta('child', 'main'), start('part', base + 100), tokens(5, base + 150), event('task_complete', 'part', base + 200)]));
  await waitFor(() => events().some(item => item.type === 'end' && item.meta.id === 'child:part'));
  assert.equal(events().find(item => item.type === 'end' && item.meta.id === 'child:part').meta.lineageComplete, false);
  fs.appendFileSync(path.join(dir, 'main.jsonl'), rows([start('round', base), event('task_complete', 'round', base + 1000)]));
  await waitFor(() => events().some(item => item.type === 'end' && item.meta.id === 'main:round'));
  const endings = events().filter(item => item.type === 'end');
  const correctionIndex = endings.findIndex(item => item.meta.lineageCorrection), rootIndex = endings.findIndex(item => item.meta.id === 'main:round');
  assert.ok(correctionIndex >= 0 && correctionIndex < rootIndex);
  assert.equal(endings[correctionIndex].meta.rootSessionId, 'main'); assert.equal(endings[rootIndex].meta.scanComplete, true);
});
