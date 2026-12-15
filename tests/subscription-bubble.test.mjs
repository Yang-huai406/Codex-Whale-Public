import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { Readable } from 'node:stream';
import { createWidgetHost } from '../lib/widget-host.mjs';

const subscription = { module: { exports: {} } };
vm.runInNewContext(fs.readFileSync(new URL('../desktop/ui/subscription-view.js', import.meta.url), 'utf8'), subscription);
const account = { module: { exports: {} }, require: name => { assert.equal(name, './subscription-view.js'); return subscription.module.exports; } };
vm.runInNewContext(fs.readFileSync(new URL('../desktop/ui/account-view.js', import.meta.url), 'utf8'), account);
const { defaultBubbleModules, bubbleModules, bubbleValues } = account.module.exports;

test('subscription defaults are independent editable modules using shared value formatting', () => {
  const first = defaultBubbleModules(); first[0].text = 'changed'; const second = defaultBubbleModules();
  assert.equal(second[0].text, 'Codex 订阅'); assert.deepEqual(Array.from(second, m => m.type), ['text', 'quota5h', 'quotaWeek']);
  assert.equal(bubbleValues, subscription.module.exports.bubbleValues, 'the account adapter does not define a second formatter');
  assert.equal(bubbleModules.tokens5h.tpl, '本机 5 小时 {tokens_5h}', 'shared formatted token units are not duplicated by the template');
});

test('actual bubble routes share the tail/library, preserve both first screens and enforce cross-mode revision protection', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-subscription-bubble-')), routes = new Map();
  createWidgetHost(dataDir).apply({ whale: {}, effect() {}, webServer: {
    register: route => { routes.set(route.path, route.handler); return () => {}; }, tapIndex: () => () => {},
  } });
  async function request(query = '', body) {
    const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    req.method = body === undefined ? 'GET' : 'POST'; req.url = '/dsh-whale/bubble.json' + query;
    let status, result; await routes.get('/dsh-whale/bubble.json')(req, { writeHead: value => { status = value; }, end: value => { result = JSON.parse(value); } });
    return { status, ...result };
  }
  try {
    const original = { v: 1, items: [{ kind: 'custom', modules: [{ type: 'text', text: 'Existing API content' }] }, { kind: 'custom', modules: [{ type: 'text', text: 'Existing shared dialogue' }] }], lib: [{ id: 'api-lib' }] };
    const apiFile = path.join(dataDir, '.dshw-bubble.json'), originalBytes = JSON.stringify(original, null, 2);
    fs.writeFileSync(apiFile, originalBytes); const api = await request();
    assert.deepEqual(api.config, original); assert.equal((await request('?mode=api')).revision, api.revision);
    const sub = await request('?mode=subscription'); assert.equal(sub.revision, api.revision); assert.deepEqual(sub.config.items[1], original.items[1]);
    assert.deepEqual(sub.config.lib, original.lib);
    const config = { v: 1, items: [{ kind: 'custom', modules: JSON.parse(JSON.stringify(defaultBubbleModules())) }, { kind: 'custom', modules: [{ type: 'text', text: 'New shared dialogue' }] }], lib: [...sub.config.lib, { id: 'sub-lib' }] };
    const saved = await request('?mode=subscription', { ...config, expectedRevision: sub.revision }); assert.equal(saved.status, 200);
    assert.deepEqual((await request('?mode=subscription')).config, config); assert.equal(fs.readFileSync(apiFile, 'utf8'), originalBytes);
    const changedApi = await request(); assert.equal(changedApi.revision, saved.revision); assert.deepEqual(changedApi.config.items[0], original.items[0]);
    assert.deepEqual(changedApi.config.items[1], config.items[1]); assert.deepEqual(changedApi.config.lib, config.lib);
    assert.equal((await request('?mode=subscription', { ...config, expectedRevision: sub.revision })).status, 409);
    assert.equal((await request('?mode=api', { ...original, expectedRevision: api.revision })).status, 409);
    assert.equal((await request('?mode=api', original)).status, 409);
    const latest = await request(), modified = { ...latest.config, items: [{ kind: 'custom', modules: [{ type: 'text', text: 'changed first screen' }] }, ...latest.config.items.slice(1)] };
    const changedSub = { ...config, items: [{ kind: 'custom', modules: [{ type: 'text', text: 'changed subscription screen' }] }, ...config.items.slice(1)] };
    const race = await Promise.all([request('?mode=api', { ...modified, expectedRevision: latest.revision }), request('?mode=subscription', { ...changedSub, expectedRevision: latest.revision })]);
    assert.deepEqual(race.map(value => value.status).sort(), [200, 409]);
    for (const query of ['?mode=', '?mode=bogus', '?mode=API', '?mode=../escape']) assert.equal((await request(query, config)).status, 400);
    const subFile = path.join(dataDir, '.dshw-bubble-subscription.json'); fs.writeFileSync(subFile, 'broken-json');
    assert.equal((await request('?mode=subscription')).editable, true); assert.equal(fs.readFileSync(subFile, 'utf8'), 'broken-json', 'canonical storage owns the migrated configuration');
    const sharedFile = path.join(dataDir, '.dshw-bubble-shared.json'); fs.writeFileSync(sharedFile, 'broken-json');
    assert.equal((await request('?mode=subscription')).editable, false); assert.equal((await request('?mode=subscription', { ...config, expectedRevision: latest.revision })).status, 400);
    assert.equal(fs.readFileSync(sharedFile, 'utf8'), 'broken-json');
  } finally {
    const resolved = path.resolve(dataDir);
    assert.equal(path.dirname(resolved), path.resolve(os.tmpdir())); assert.ok(path.basename(resolved).startsWith('whale-subscription-bubble-'));
    fs.rmSync(resolved, { recursive: true, force: true });
  }
});
