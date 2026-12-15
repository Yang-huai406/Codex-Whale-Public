import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { bubbleView, createBubbleStore, migrateBubbleConfig, sharedBubbleRevision, SHARED_BUBBLE_FILE } from '../lib/bubble-config.mjs';
import { DEFAULT_API_ITEMS, DEFAULT_SUBSCRIPTION_FIRST } from '../lib/bubble-defaults.mjs';

const copy = value => JSON.parse(JSON.stringify(value));
const item = text => ({ kind: 'custom', name: text, modules: [{ type: 'text', text }] });
const old = (first, tail = [], lib = []) => ({ v: 1, items: [first, ...tail], lib });
function directory(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-shared-bubble-'));
  t.after(() => { assert.equal(path.dirname(dir), path.resolve(os.tmpdir())); assert.ok(path.basename(dir).startsWith('whale-shared-bubble-')); fs.rmSync(dir, { recursive: true, force: true }); });
  return dir;
}

test('package defaults match the actual API and subscription UI, including choice weights', () => {
  const source = fs.readFileSync(new URL('../assets/whale-widget.js', import.meta.url), 'utf8'), box = {};
  const start = source.indexOf('    var BUBBLE_DEFAULT_ITEMS'), end = source.indexOf('    function bubbleParseDefaultItems', start);
  vm.runInNewContext(source.slice(start, end), box);
  assert.deepEqual(copy(box.BUBBLE_DEFAULT_ITEMS), DEFAULT_API_ITEMS);
  const account = { module: { exports: {} }, window: { WhaleSubscriptionView: {} } };
  vm.runInNewContext(fs.readFileSync(new URL('../desktop/ui/account-view.js', import.meta.url), 'utf8'), account);
  assert.deepEqual(copy(account.module.exports.defaultBubbleModules()), DEFAULT_SUBSCRIPTION_FIRST.modules);
});
test('API custom tail is shared while a missing subscription keeps its real quota first screen', () => {
  const result = migrateBubbleConfig(old(item('API first'), [item('API tail')]), null);
  assert.deepEqual(result.first.subscription, DEFAULT_SUBSCRIPTION_FIRST);
  assert.equal(bubbleView(result, 'subscription').items[1].modules[0].text, 'API tail');
  assert.equal(result.first.api.modules[0].text, 'API first');
});
test('saved subscription default first cannot replace custom API first or tail', () => {
  const result = migrateBubbleConfig(old(item('API first'), [item('API tail')]), old(copy(DEFAULT_SUBSCRIPTION_FIRST)));
  assert.deepEqual(result.followUp, [item('API tail')]); assert.deepEqual(result.first.subscription, DEFAULT_SUBSCRIPTION_FIRST);
});
test('an explicitly saved API first screen without a tail keeps the intentionally empty shared tail', () => {
  assert.deepEqual(migrateBubbleConfig(old(item('API first')), old(copy(DEFAULT_SUBSCRIPTION_FIRST))).followUp, []);
  assert.deepEqual(migrateBubbleConfig(old(item('API first')), old(item('sub'), [item('sub tail')])).followUp, [item('sub tail')]);
  assert.deepEqual(migrateBubbleConfig(null, old(copy(DEFAULT_SUBSCRIPTION_FIRST))).followUp, DEFAULT_API_ITEMS.slice(1));
});
test('different tails retain API then subscription order, names, styles and weights', () => {
  const choice = { kind: 'choice', name: 'two choices', options: [{ w: 8, name: 'A', item: item('A') }, { w: 3, item: item('B') }] };
  const result = migrateBubbleConfig(old(item('API'), [choice]), old(item('subscription'), [item('subscription tail')]));
  assert.deepEqual(result.followUp, [choice, item('subscription tail')]);
});
test('identical full items deduplicate independent of object key order while different names survive', () => {
  const a = item('same'), b = { modules: a.modules, name: a.name, kind: a.kind };
  const result = migrateBubbleConfig(old(item('API'), [a]), old(item('sub'), [b, { ...b, name: 'another name' }]));
  assert.equal(result.followUp.length, 2);
});
test('library ID collisions retain both contents and recursively remap recognized references', () => {
  const apiModule = { id: 'bmod_same', name: 'API module', module: { type: 'text', text: 'API' } };
  const subModule = { id: 'bmod_same', name: 'sub module', module: { type: 'text', text: 'subscription' } };
  const subTail = { kind: 'choice', options: [{ w: 1, item: { kind: 'custom', modules: [{ type: 'text', text: 'lib:bmod_same', nested: { libId: 'bmod_same', ref: 'lib:bmod_same' }, imgId: 'bmod_same', url: '/dsh-whale/bubble-img.png?id=bmod_same' }] } }] };
  const result = migrateBubbleConfig(old(item('api'), [item('api tail')], [apiModule]), old(item('sub'), [subTail], [subModule]));
  assert.equal(result.lib.length, 2); const renamed = result.lib[1].id; assert.notEqual(renamed, apiModule.id);
  const module = result.followUp[1].options[0].item.modules[0];
  assert.equal(module.nested.libId, renamed); assert.equal(module.nested.ref, 'lib:' + renamed);
  assert.equal(module.text, 'lib:bmod_same'); assert.equal(module.imgId, 'bmod_same'); assert.equal(module.url, '/dsh-whale/bubble-img.png?id=bmod_same');
  assert.equal(result.lib[1].module.text, 'subscription');
});
test('identical library content deduplicates but aliases are remapped in both mode first screens', () => {
  const entry = { id: 'bmod_api', name: 'shared', module: { type: 'text', text: 'shared' } };
  const subFirst = item('sub'); subFirst.modules[0].nested = { moduleRef: 'bmod_sub' };
  const result = migrateBubbleConfig(old(item('api'), [], [entry]), old(subFirst, [], [{ ...entry, id: 'bmod_sub' }]));
  assert.equal(result.lib.length, 1); assert.equal(result.first.subscription.modules[0].nested.moduleRef, 'bmod_api');
});
test('ambiguous IDs inside one legacy library abort instead of selecting a wrong module', () => {
  const duplicate = [{ id: 'same', module: { type: 'text', text: 'A' } }, { id: 'same', module: { type: 'text', text: 'B' } }];
  assert.throws(() => migrateBubbleConfig(old(item('api'), [], duplicate), null), /同一模块库/);
});
test('empty and older library-only configurations supply both first screens and a shared default tail', () => {
  const result = migrateBubbleConfig({ v: 1, lib: [{ id: 'old', type: 'text' }] }, { v: 1, items: [], lib: [] });
  assert.deepEqual(result.first.api, DEFAULT_API_ITEMS[0]); assert.deepEqual(result.first.subscription, DEFAULT_SUBSCRIPTION_FIRST);
  assert.deepEqual(result.followUp, DEFAULT_API_ITEMS.slice(1)); assert.equal(result.lib[0].id, 'old');
});
test('legacy inputs and v1 view drafts never alias the canonical shared document', () => {
  const api = old(item('API'), [item('tail')]), sub = old(item('sub'), [item('sub tail')]), before = JSON.stringify([api, sub]);
  const result = migrateBubbleConfig(api, sub), a = bubbleView(result, 'api'), s = bubbleView(result, 'subscription');
  a.items[1].modules[0].text = 'unsaved'; assert.equal(s.items[1].modules[0].text, 'tail'); assert.equal(result.followUp[0].modules[0].text, 'tail');
  assert.equal(JSON.stringify([api, sub]), before);
});
test('oversized merge aborts even when both source documents individually fit', () => {
  const api = old(item('api'), [item('A'.repeat(140000))]), sub = old(item('sub'), [item('S'.repeat(140000))]);
  assert.ok(Buffer.byteLength(JSON.stringify(api)) < 512 * 1024); assert.ok(Buffer.byteLength(JSON.stringify(sub)) < 512 * 1024);
  assert.throws(() => migrateBubbleConfig(api, sub), /512 KiB/);
});
test('first GET migrates atomically, keeps both raw legacy files and writes reusable exact backups', t => {
  const dir = directory(t), apiFile = path.join(dir, '.dshw-bubble.json'), subFile = path.join(dir, '.dshw-bubble-subscription.json');
  const apiBytes = '\ufeff' + JSON.stringify(old(item('API'), [item('A')])), subBytes = JSON.stringify(old(item('sub'), [item('S')])), store = createBubbleStore(dir);
  fs.writeFileSync(apiFile, apiBytes); fs.writeFileSync(subFile, subBytes);
  const first = store.get('api'), second = store.get('subscription'); assert.equal(first.editable, true); assert.equal(first.revision, second.revision);
  assert.equal(fs.readFileSync(apiFile, 'utf8'), apiBytes); assert.equal(fs.readFileSync(subFile, 'utf8'), subBytes);
  const backups = fs.readdirSync(dir).filter(name => name.includes('.legacy-v1.'));
  assert.equal(backups.length, 2); assert.ok(backups.some(name => fs.readFileSync(path.join(dir, name), 'utf8') === apiBytes));
  assert.equal(JSON.parse(fs.readFileSync(store.file, 'utf8')).v, 2);
  store.get('api'); assert.deepEqual(fs.readdirSync(dir).filter(name => name.includes('.legacy-v1.')), backups);
});
test('corrupt legacy file prevents migration and corrupt canonical file prevents saves', t => {
  const dir = directory(t), legacy = path.join(dir, '.dshw-bubble-subscription.json'), store = createBubbleStore(dir);
  fs.writeFileSync(legacy, '{broken'); const blocked = store.get('api'); assert.equal(blocked.editable, false); assert.match(blocked.warning, /损坏/);
  assert.equal(fs.existsSync(store.file), false); assert.equal(fs.readFileSync(legacy, 'utf8'), '{broken');
  assert.throws(() => store.save('api', old(item('api'))), /损坏/);
  fs.writeFileSync(legacy, JSON.stringify(old(item('sub')))); store.get('api'); fs.writeFileSync(store.file, '{broken-shared');
  assert.equal(store.get('subscription').editable, false); assert.throws(() => store.save('api', { ...old(item('api')), expectedRevision: 'any' }), /损坏/);
  assert.equal(fs.readFileSync(store.file, 'utf8'), '{broken-shared');
});
test('cross-mode saves share a revision, reject stale/missing revisions and preserve other first screen', t => {
  const store = createBubbleStore(directory(t)), a = store.get('api'), s = store.get('subscription');
  const saved = store.save('subscription', { ...old(item('sub customized'), [item('shared customized')]), expectedRevision: s.revision });
  assert.notEqual(saved.revision, a.revision); assert.equal(store.get('api').config.items[1].modules[0].text, 'shared customized');
  assert.deepEqual(store.get('api').config.items[0], a.config.items[0]);
  assert.throws(() => store.save('api', { ...a.config, expectedRevision: a.revision }), error => error.status === 409);
  assert.throws(() => store.save('api', a.config), error => error.status === 409);
  assert.equal(store.get('subscription').revision, saved.revision);
});
test('unversioned first write is accepted only for a genuinely empty data directory', t => {
  const store = createBubbleStore(directory(t)), saved = store.save('api', old(item('initial')));
  assert.equal(saved.config.items[0].name, 'initial'); assert.throws(() => store.save('subscription', old(item('overwrite'))), error => error.status === 409);
});
test('failed canonical replacement keeps current data, its backup and raw old data with no temporary leftovers', t => {
  const dir = directory(t), store = createBubbleStore(dir), current = store.get('api'), bytes = fs.readFileSync(store.file);
  const failingFs = Object.create(fs); failingFs.renameSync = (from, to) => { if (to === store.file) throw Object.assign(Error('disk full'), { code: 'ENOSPC' }); return fs.renameSync(from, to); };
  assert.throws(() => createBubbleStore(dir, { fs: failingFs }).save('api', { ...old(item('new')), expectedRevision: current.revision }), /保存失败/);
  assert.deepEqual(fs.readFileSync(store.file), bytes); assert.deepEqual(fs.readFileSync(store.file + '.bak'), bytes);
  assert.equal(fs.readdirSync(dir).some(name => name.endsWith('.tmp')), false);
});
test('failed migration leaves source data and no canonical document', t => {
  const dir = directory(t), legacy = path.join(dir, '.dshw-bubble.json'), bytes = JSON.stringify(old(item('original'))); fs.writeFileSync(legacy, bytes);
  const failingFs = Object.create(fs); failingFs.writeFileSync = (file, ...args) => { if (String(file).endsWith('.tmp')) throw Object.assign(Error('disk full'), { code: 'ENOSPC' }); return fs.writeFileSync(file, ...args); };
  const result = createBubbleStore(dir, { fs: failingFs }).get('api'); assert.equal(result.editable, false); assert.equal(fs.readFileSync(legacy, 'utf8'), bytes);
  assert.equal(fs.existsSync(path.join(dir, SHARED_BUBBLE_FILE)), false); assert.equal(fs.readdirSync(dir).some(name => name.endsWith('.tmp')), false);
});
test('canonical revisions remain equal after serialized readback', () => {
  const result = migrateBubbleConfig(null, null); assert.equal(sharedBubbleRevision(JSON.parse(JSON.stringify(result))), sharedBubbleRevision(result));
});
