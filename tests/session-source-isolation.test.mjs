import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ConfigStore } from '../runtime/config.mjs';
import { WhaleService } from '../runtime/service.mjs';

const providers = `model_provider="a"
model="model-a"
[model_providers.a]
base_url="https://a.example.test/v1"
env_key="A_KEY"
[model_providers.b]
base_url="https://b.example.test/v1"
env_key="B_KEY"
[profiles.work]
model_provider="b"
model="model-b"
`;
const counts = input => ({ input_tokens: input, cached_input_tokens: 0, output_tokens: 0 });
const round = (id, extra = {}) => ({ id: 'main:' + id, sessionId: 'main', turnId: id, rootTurnId: id, ...extra });
const prices = { 'model-a': { input: 1, cachedInput: 1, output: 1 }, 'model-b': { input: 2, cachedInput: 1, output: 2 } };
function connection(id = 'wallet', patch = {}) {
  return { id, name: 'Fixture wallet', match: { providerId: 'wallet', profile: '' },
    baseUrl: 'https://wallet.example.test/v1', keyEnv: 'WALLET_KEY',
    balance: { adapter: 'custom-json', request: { url: '/wallet', auth: { type: 'inherit' } },
      mapping: { balanceField: 'amount', currency: 'CNY', confirmed: true } }, ...patch };
}
function fixture(t, { toml = providers, env = { A_KEY: 'SOURCE_A_SECRET', B_KEY: 'SOURCE_B_SECRET', WALLET_KEY: 'WALLET_SECRET' } } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-source-isolation-')), services = [];
  t.after(async () => {
    for (const service of services) await service.close({ timeoutMs: 25 });
    const target = path.resolve(root);
    assert.ok(target.startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(target).startsWith('whale-source-isolation-'));
    fs.rmSync(target, { recursive: true, force: true });
  });
  fs.writeFileSync(path.join(root, 'config.toml'), toml);
  const config = new ConfigStore({ codexHome: root, dataDir: path.join(root, 'data'), env });
  const provider = { calls: [], used: 0, async balance(context) {
    this.calls.push(context);
    return { ok: true, accountId: context.accountId, currency: context.setting.currency,
      totalUsed: this.used, totalBalance: 100 - this.used };
  } };
  const make = () => { const service = new WhaleService({ config, provider, noticeDelayMs: 1 }); services.push(service); return service; };
  const fixed = (connections = [connection()], selectedConnection = 'wallet') => config.save({ connectionMode: 'fixed', selectedConnection, connections, models: prices });
  return { root, config, provider, make, fixed };
}

test('fixed wallet display and exact matched Codex source resolve independently', t => {
  const { config, fixed } = fixture(t);
  fixed([connection(), connection('source-b', { match: { providerId: 'b', profile: 'work' }, baseUrl: 'https://b.example.test/v1', keyEnv: 'B_KEY' })]);
  config.save({ profile: 'work' });
  const display = config.resolve(), session = config.resolveSession();
  assert.equal(display.connectionId, 'wallet'); assert.equal(display.key, 'WALLET_SECRET');
  assert.equal(session.connectionId, 'source-b'); assert.equal(session.key, 'SOURCE_B_SECRET');
  assert.equal(session.model, 'model-b'); assert.equal(session.canQuery, true);
  assert.notEqual(session.accountId, display.accountId); assert.equal(session.setting.connectionMode, 'follow');
});

test('unmatched fixed source retains Codex identity and never reads wallet secrets', t => {
  let walletReads = 0;
  const env = Object.defineProperty({ A_KEY: 'SOURCE_A_SECRET', B_KEY: 'SOURCE_B_SECRET' }, 'WALLET_KEY', { get() { walletReads++; throw new Error('wallet secret must not be read'); } });
  const { config, fixed } = fixture(t, { env });
  fixed();
  const first = config.resolveSession();
  assert.equal(first.model, 'model-a'); assert.equal(first.setting.provider, 'none'); assert.equal(first.canQuery, false);
  assert.equal(first.baseUrl, 'https://a.example.test/v1'); assert.equal(first.key, 'SOURCE_A_SECRET'); assert.equal(walletReads, 0);
  config.save({ connections: [connection('second', { baseUrl: 'https://other-wallet.example.test/v1' })], selectedConnection: 'second' });
  assert.equal(config.resolveSession().accountId, first.accountId);
  config.save({ profile: 'work' });
  assert.notEqual(config.resolveSession().accountId, first.accountId);
});

test('unavailable Codex source uses a token-only scope without any credential lookup', t => {
  let reads = 0;
  const env = Object.defineProperty({}, 'OPENAI_API_KEY', { get() { reads++; throw new Error('no secret reads'); } });
  const { config, fixed } = fixture(t, { toml: 'model_provider="missing"\n', env });
  fixed([connection('wallet', { keyEnv: '' })]);
  const display = config.resolve(), session = config.resolveSession();
  assert.equal(display.connectionInfo.source, 'fixed'); assert.equal(session.connectionInfo.source, 'unavailable');
  assert.equal(session.canQuery, false); assert.equal(reads, 0); assert.notEqual(display.accountId, session.accountId);
});

test('follow mode retains existing resolved context and legacy ledger identity', t => {
  const { config } = fixture(t);
  assert.deepEqual(config.resolveSession(), config.resolve());
  config.save({ profile: 'work', provider: 'none' });
  assert.deepEqual(config.resolveSession(), config.resolve());
});

test('fixed unmatched lifecycle records complete tokens without a balance call or wallet ledger row', async t => {
  const { config, provider, make, fixed } = fixture(t); fixed();
  const service = make(), meta = round('unmatched'), context = config.resolveSession(), wallet = config.resolve();
  service.beginTurn(meta);
  assert.equal(service.turns.get(meta.id).start, null); assert.equal(provider.calls.length, 0);
  service.updateTurn({ ...meta, byModel: { 'model-a': counts(1000000) } });
  await service.finishTurn({ ...meta, outcome: 'completed', byModel: { 'model-a': counts(1000000) } });
  assert.equal(provider.calls.length, 0);
  const event = service.ledger.find(service.scope(context, 'USD'), meta);
  assert.equal(event.tokens, 1000000); assert.equal(event.cost, 1); assert.equal(service.lastTurn().seq, 1);
  assert.equal(service.ledger.find(service.scope(wallet, 'CNY'), meta), null);
  const persisted = fs.readFileSync(service.ledger.file(service.scope(context, 'USD')), 'utf8');
  for (const secret of ['SOURCE_A_SECRET', 'WALLET_SECRET', 'example.test', config.codexHome]) assert.ok(!persisted.includes(secret));
});

test('matched source requests and settlement never activate or populate the fixed wallet scope', async t => {
  const { config, provider, make, fixed } = fixture(t);
  fixed([connection(), connection('source-a', { match: { providerId: 'a', profile: '' }, baseUrl: 'https://a.example.test/v1', keyEnv: 'A_KEY' })]);
  const service = make(), wallet = config.resolve(), session = config.resolveSession(), meta = round('matched');
  await service.getBalance({ force: true }); const walletScope = service.activeScope;
  service.beginTurn(meta); await service.turns.get(meta.id).start; provider.used = 2;
  await service.finishTurn({ ...meta, outcome: 'completed', byModel: { 'model-a': counts(1000000) } });
  assert.equal(provider.calls[0].accountId, wallet.accountId);
  assert.ok(provider.calls.slice(1).every(c => c.accountId === session.accountId));
  assert.equal(service.activeScope, walletScope); assert.equal(service.ledger.find(walletScope, meta), null);
  assert.equal(service.ledger.find(service.scope(session, 'CNY'), meta).accountIntervalAmount, 2);
  assert.equal(service.lastTurn().tokens, 1000000);
  assert.equal(service.accountNotices().notices.length, 0);
});

test('profile switches preserve an active captured source and hide an old-source notice', async t => {
  const { config, provider, make, fixed } = fixture(t); fixed();
  const service = make(), meta = round('switch'), first = config.resolveSession();
  service.beginTurn(meta); config.save({ profile: 'work' });
  await service.finishTurn({ ...meta, outcome: 'completed', byModel: { 'model-a': counts(1000000) } });
  assert.equal(provider.calls.length, 0);
  assert.equal(service.ledger.find(service.scope(first, 'USD'), meta).cost, 1);
  assert.equal(service.lastTurn().turn, null);
  config.save({ profile: '' }); assert.equal(service.lastTurn().turn, null);
  // Publication intentionally does not surface a task after switching away
  // and back; its source-specific ledger remains available for history.
});

test('recovery remains in the Codex scope when the fixed wallet selection changes', async t => {
  const { config, provider, make, fixed } = fixture(t); fixed();
  const first = make(), meta = round('recover'), session = config.resolveSession();
  first.beginTurn(meta); first.updateTurn({ ...meta, byModel: { 'model-a': counts(1000000) } }); await first.close();
  config.save({ connections: [connection('second')], selectedConnection: 'second' });
  const second = make(); assert.deepEqual(second.prepareRecovery(), [meta.id]);
  assert.equal(second.turns.get(meta.id).context.accountId, session.accountId); assert.equal(second.turns.get(meta.id).canQuery, false);
  await second.finishTurn({ ...meta, outcome: 'completed', historical: true, notify: false, byModel: { 'model-a': counts(1000000) } });
  assert.equal(provider.calls.length, 0); assert.equal(second.ledger.find(second.scope(session, 'USD'), meta).tokens, 1000000);
  assert.equal(second.journal.entries.size, 0); assert.equal(second.lastTurn().seq, 0);
});

test('changed-source recovery keeps historical tokens without querying the new source', async t => {
  const { config, provider, make, fixed } = fixture(t); fixed();
  const first = make(), meta = round('old-source'), session = config.resolveSession();
  first.beginTurn(meta); first.updateTurn({ ...meta, byModel: { 'model-a': counts(1000000) } }); await first.close();
  config.save({ profile: 'work' }); const second = make(); second.prepareRecovery();
  assert.equal(second.turns.get(meta.id).context.accountId, session.accountId); assert.equal(second.turns.get(meta.id).canQuery, false);
  second.finishMissingRecovery([]); await Promise.allSettled([...second.jobs]);
  assert.equal(provider.calls.length, 0); assert.equal(second.ledger.find(second.scope(session, 'USD'), meta).outcome, 'interrupted');
});

test('follow provider none is a zero-network token recording mode', async t => {
  const { config, provider, make } = fixture(t); config.save({ provider: 'none', models: prices });
  const service = make(), meta = round('none'); service.beginTurn(meta);
  await service.finishTurn({ ...meta, outcome: 'completed', byModel: { 'model-a': counts(1) } });
  assert.equal(provider.calls.length, 0); assert.equal(service.lastTurn().tokens, 1);
});

test('cancellation correction targets the source row and notice while a fixed wallet is displayed', async t => {
  const { config, make, fixed } = fixture(t); fixed();
  const service = make(), meta = round('cancel'), session = config.resolveSession(); service.beginTurn(meta);
  await service.finishTurn({ ...meta, outcome: 'failed', statusNotify: true, byModel: { 'model-a': counts(1) } });
  assert.equal(service.lastTurn().outcome, 'failed');
  await service.finishTurn({ ...meta, outcome: 'aborted', statusCorrection: true });
  assert.equal(service.ledger.find(service.scope(session, 'USD'), meta).outcome, 'aborted');
  assert.equal(service.lastTurn().completionKind, 'cancelled');
});

test('cancellation after changing the Codex source corrects the captured row without a cross-source popup', async t => {
  const { config, make, fixed } = fixture(t); fixed();
  const service = make(), meta = round('changed-cancel'), session = config.resolveSession(); service.beginTurn(meta);
  config.save({ profile: 'work' });
  await service.finishTurn({ ...meta, outcome: 'failed', statusNotify: true, byModel: { 'model-a': counts(1) } });
  await service.finishTurn({ ...meta, outcome: 'aborted', statusCorrection: true });
  assert.equal(service.ledger.find(service.scope(session, 'USD'), meta).outcome, 'aborted');
  assert.equal(service.lastTurn().turn, null);
});
