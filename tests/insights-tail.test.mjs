import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collectInsights } from '../runtime/insights-worker.mjs';

const now = Date.parse('2026-10-10T08:00:00Z');
const row = value => JSON.stringify(value) + '\n';
const meta = extra => ({ type: 'session_meta', payload: { id: 'synthetic-session', ...extra } });
const quota = (at = now - 1000, used = 35, extra = {}) => ({ type: 'event_msg', timestamp: new Date(at).toISOString(), payload: {
  type: 'token_count', rate_limits: { limit_id: 'codex', primary: { used_percent: used, window_minutes: 300, resets_at: (now + 3600000) / 1000 },
    secondary: { used_percent: 38, window_minutes: 10080, resets_at: (now + 86400000) / 1000 }, ...extra },
} });
const filler = row({ type: 'response_item', payload: { text: 'synthetic padding '.repeat(16) } });
function files(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-tail-test-'));
  t.after(() => { assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir()) + path.sep)); fs.rmSync(root, { recursive: true, force: true }); });
  return { root, write(name, contents, mtime = now) { const target = path.join(root, 'sessions', name); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, contents); fs.utimesSync(target, new Date(mtime), new Date(mtime)); } };
}

test('large head scan cannot consume the independent latest quota budget', t => {
  const f = files(t); f.write('rollout-large.jsonl', row(meta()) + filler.repeat(10000) + row(quota()));
  const result = collectInsights({ codexHome: f.root, now, maxBytes: 1024 * 1024 });
  assert.deepEqual(result.windows.map(w => [w.windowDurationMins, w.usedPercent]), [[300, 35], [10080, 38]]);
  assert.equal(result.tokens.complete, false); assert.equal(result.tokens.total, null);
  assert.ok(result.quotaScan.scannedBytes <= 4 * 1024 * 1024);
});

test('adaptive tails find quota more than 512 KiB behind the current end', t => {
  const f = files(t); f.write('rollout-deep.jsonl', row(meta()) + filler.repeat(5000) + row(quota()) + filler.repeat(3000));
  const result = collectInsights({ codexHome: f.root, now, maxBytes: 4096 });
  assert.equal(result.windows.length, 2); assert.ok(result.quotaScan.scannedBytes > 512 * 1024);
  assert.ok(result.quotaScan.scannedBytes <= 4 * 1024 * 1024);
});

test('a large newest file cannot starve another file first tail look', t => {
  const f = files(t); f.write('rollout-a-large.jsonl', row(meta()) + filler.repeat(14000));
  f.write('rollout-b-current.jsonl', row(meta({ id: 'other' })) + row(quota()), now - 10);
  const result = collectInsights({ codexHome: f.root, now, maxBytes: 4096 });
  assert.equal(result.windows.length, 2); assert.equal(result.quotaScan.limited, true);
  assert.ok(result.quotaScan.scannedBytes <= 4 * 1024 * 1024);
});

test('many large inherited prefixes cannot consume the budget reserved for other tails', t => {
  const f = files(t), inherited = row(meta({ subagent_history_start_ordinal: 2000 })) + filler.repeat(1100);
  for (let index = 0; index < 16; index++) f.write(`rollout-prefix-${index}.jsonl`, inherited);
  f.write('rollout-last-current.jsonl', row(meta({ id: 'current' })) + row(quota(now - 1000, 12)), now - 10);
  const result = collectInsights({ codexHome: f.root, now, maxBytes: 0, maxQuotaBytes: 1024 * 1024 });
  assert.equal(result.windows[0].usedPercent, 12); assert.equal(result.quotaScan.contextLimited, 16);
  assert.ok(result.quotaScan.scannedBytes <= 1024 * 1024); assert.equal(result.quotaScan.limited, true);
});

test('tail observations keep auth cutoff and explicit quota-source filtering', t => {
  const f = files(t), recent = quota(); delete recent.payload.rate_limits.primary;
  f.write('rollout-boundaries.jsonl', row(meta()) + filler.repeat(1000) + row(quota(now - 20000, 90)) + row(recent) + row(quota(now, 99, { limit_id: 'codex_review' })));
  const result = collectInsights({ codexHome: f.root, now, maxBytes: 4096, quotaAfterMs: now - 10000 });
  assert.deepEqual(result.windows.map(w => [w.windowDurationMins, w.usedPercent]), [[10080, 38]]);
});

test('tail parsing preserves fork creation metadata instead of accepting inherited quota', t => {
  const f = files(t); f.write('rollout-fork.jsonl', row(meta({ timestamp: new Date(now).toISOString(), forked_from_id: 'synthetic-parent' })) + filler.repeat(1000) + row(quota(now - 1000, 99)));
  const result = collectInsights({ codexHome: f.root, now, maxBytes: 4096 });
  assert.equal(result.windows.length, 0);
});

test('subagent skip ordinals remain absolute even with recent inherited timestamps', t => {
  const f = files(t);
  f.write('rollout-subagent.jsonl', row(meta({ subagent_history_start_ordinal: 2 })) + row(quota(now, 99)) + filler + filler.repeat(1000) + row(quota(now - 1000, 12)));
  const result = collectInsights({ codexHome: f.root, now, maxBytes: 4096 });
  assert.equal(result.windows[0].usedPercent, 12);
});

test('unresolved huge inherited prefix is reported as limited, never guessed from timestamps', t => {
  const f = files(t); f.write('rollout-subagent-large.jsonl', row(meta({ subagent_history_start_ordinal: 6001 })) + filler.repeat(6000) + row(quota(now, 99)));
  const result = collectInsights({ codexHome: f.root, now, maxBytes: 4096 });
  assert.equal(result.windows.length, 0); assert.equal(result.quotaScan.contextLimited, 1); assert.equal(result.quotaScan.limited, true);
});

test('a full head scan cannot bypass malformed fork or inherited-history context', t => {
  const f = files(t);
  for (const [index, extra] of [{ forked_from_id: 'synthetic-parent', timestamp: 'invalid' }, { subagent_history_start_ordinal: '2' }].entries()) {
    f.write(`rollout-invalid-context-${index}.jsonl`, row(meta(extra)) + row(quota(now, 99)));
  }
  for (const [index, payload] of [null, [], 'invalid'].entries()) f.write(`rollout-invalid-payload-${index}.jsonl`, row({ type: 'session_meta', payload }) + row(quota(now, 99)));
  const result = collectInsights({ codexHome: f.root, now });
  assert.equal(result.windows.length, 0); assert.equal(result.tokens.complete, false); assert.equal(result.tokens.total, null);
  assert.equal(result.quotaScan.contextLimited, 5);
});

test('truncated tail fragment does not become an independent quota record', t => {
  const f = files(t), embedded = JSON.stringify(quota());
  f.write('rollout-fragment.jsonl', row(meta()) + row({ type: 'response_item', payload: { text: 'x'.repeat(40000) + embedded } }) + filler.repeat(80));
  const result = collectInsights({ codexHome: f.root, now, maxBytes: 1024 });
  assert.equal(result.windows.length, 0);
});

test('no-newline final quota record is accepted when it is a complete JSON object', t => {
  const f = files(t); f.write('rollout-final.jsonl', row(meta()) + JSON.stringify(quota()));
  const result = collectInsights({ codexHome: f.root, now });
  assert.equal(result.windows.length, 2); assert.equal(result.tokens.complete, true); assert.equal(result.tokens.total, 0);
});

test('known partial positive tokens are retained and unobserved partial zeros stay unknown', t => {
  const f = files(t); const token = { type: 'event_msg', timestamp: new Date(now).toISOString(), payload: { type: 'token_count', info: {
    total_token_usage: { input_tokens: 10, output_tokens: 0 }, last_token_usage: { input_tokens: 10, output_tokens: 0 },
  } } };
  f.write('rollout-tokens.jsonl', row(meta()) + row(token) + filler.repeat(1000));
  const result = collectInsights({ codexHome: f.root, now, maxBytes: 4096 });
  assert.equal(result.tokens.total, 10); assert.equal(result.tokens.complete, false); assert.equal(result.tokens.output, null);
});

test('empty or malformed last usage cannot certify a zero-token complete scan', t => {
  const f = files(t);
  for (const [index, last] of [{}, { input_tokens: '0', output_tokens: 0 }, { input_tokens: 999, output_tokens: 0 }].entries()) {
    f.write(`rollout-invalid-last-${index}.jsonl`, row(meta({ id: `counter-${index}` })) + row({ type: 'event_msg', timestamp: new Date(now).toISOString(), payload: {
      type: 'token_count', info: { total_token_usage: { input_tokens: 321, output_tokens: 654 }, last_token_usage: last },
    } }));
  }
  const result = collectInsights({ codexHome: f.root, now });
  assert.equal(result.tokens.total, null); assert.equal(result.tokens.complete, false);
});

test('zero quota budget and file-count truncation explicitly report incomplete observation', t => {
  const f = files(t); f.write('rollout-only.jsonl', row(meta()) + row(quota()));
  const result = collectInsights({ codexHome: f.root, now, maxBytes: 0, maxQuotaBytes: 0 });
  assert.equal(result.windows.length, 0); assert.equal(result.quotaScan.limited, true); assert.equal(result.tokens.total, null);
  assert.equal(collectInsights({ codexHome: f.root, now, maxFiles: 0 }).quotaScan.limited, true);
});

test('many large session headers do not hide the newest quota behind the per-file context share', t => {
  const f = files(t);
  // 128 个候选文件平分 2 MiB，每个头部只有 16 KiB，完整的元数据行需要 20 KiB 以上。
  const header = row(meta({ base_instructions: 'x'.repeat(20 * 1024) }));
  for (let i = 0; i < 128; i++) {
    f.write(`rollout-wide-${i}.jsonl`, header + (i === 0 ? row(quota()) : filler), now - i);
  }
  const result = collectInsights({ codexHome: f.root, now, maxBytes: 4096 });
  assert.deepEqual(result.windows.map(w => [w.windowDurationMins, w.usedPercent]), [[300, 35], [10080, 38]]);
  assert.equal(result.observedAt, now - 1000);
  assert.equal(result.tokens.complete, false);
  assert.equal(result.quotaScan.limited, true);
  assert.ok(result.quotaScan.scannedBytes <= 4 * 1024 * 1024);
});

test('recovered headers still exclude inherited history and snapshots before login', t => {
  const f = files(t);
  const wide = { base_instructions: 'x'.repeat(20 * 1024) };
  f.write('rollout-child.jsonl', row(meta({ ...wide, subagent_history_start_ordinal: 1 })) +
    row(quota(now, 99)) + row(quota(now - 5000, 85)) + row(quota(now - 1000, 25)));
  f.write('rollout-fork.jsonl', row(meta({ ...wide, forked_from_id: 'parent', timestamp: new Date(now).toISOString() })) +
    row(quota(now - 100, 98)), now - 1);
  f.write('rollout-old.jsonl', row(meta(wide)) + row(quota(now - 5000, 85)), now - 2);
  for (let i = 0; i < 13; i++) f.write(`rollout-other-${i}.jsonl`, row(meta()) + filler, now - 10);
  const options = { codexHome: f.root, now, maxBytes: 0, maxQuotaBytes: 512 * 1024 };
  const result = collectInsights({ ...options, quotaAfterMs: now - 2000 });
  assert.equal(result.windows[0]?.usedPercent, 25);
  assert.equal(result.quotaScan.contextLimited, 0);
  assert.equal(result.quotaScan.limited, false);
  assert.ok(result.quotaScan.scannedBytes <= options.maxQuotaBytes);
  assert.deepEqual(collectInsights({ ...options, quotaAfterMs: now - 500 }).windows, []);
});
