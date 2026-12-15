import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exportLegacyBubbles } from '../scripts/export-legacy-bubbles.mjs';
import { createBubbleStore, migrateBubbleConfig, SHARED_BUBBLE_FILE } from '../lib/bubble-config.mjs';

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-compat-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const shared = path.join(dir, SHARED_BUBBLE_FILE);
  const item = text => ({ kind: 'custom', modules: [{ type: 'text', text }] });
  const config = migrateBubbleConfig({ v: 1, items: [item('API 首屏'), item('新增共享台词')], lib: [] }, { v: 1, items: [item('订阅首屏')], lib: [] });
  fs.writeFileSync(shared, JSON.stringify(config));
  return { dir, shared, config, item };
}
test('rollback exports latest shared content for both old modes and archives v2', t => {
  const h = fixture(t), result = exportLegacyBubbles(h.dir);
  assert.equal(result.exported, true); assert.equal(fs.existsSync(h.shared), false);
  for (const name of ['.dshw-bubble.json', '.dshw-bubble-subscription.json']) {
    const saved = JSON.parse(fs.readFileSync(path.join(h.dir, name), 'utf8'));
    assert.equal(saved.items[1].modules[0].text, '新增共享台词');
  }
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(h.dir, result.archived), 'utf8')), h.config);
});
test('later upgrade sees edits made after program rollback', t => {
  const h = fixture(t); exportLegacyBubbles(h.dir);
  const file = path.join(h.dir, '.dshw-bubble.json');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8')); saved.items.push(h.item('旧程序中新增'));
  fs.writeFileSync(file, JSON.stringify(saved));
  const next = createBubbleStore(h.dir).get('subscription');
  assert.ok(next.config.items.some(item => item.modules[0].text === '旧程序中新增'));
});
test('preflight is read-only and never replaces legacy contents', t => {
  const h = fixture(t), file = path.join(h.dir, '.dshw-bubble.json'); fs.writeFileSync(file, 'original');
  const before = fs.readdirSync(h.dir); assert.equal(exportLegacyBubbles(h.dir, { check: true }).check, true);
  assert.equal(fs.readFileSync(file, 'utf8'), 'original'); assert.deepEqual(fs.readdirSync(h.dir), before);
});
test('corrupt shared config aborts export without falling back to defaults', t => {
  const h = fixture(t), file = path.join(h.dir, '.dshw-bubble.json'); fs.writeFileSync(file, 'original'); fs.writeFileSync(h.shared, '{broken');
  assert.throws(() => exportLegacyBubbles(h.dir), /损坏/); assert.equal(fs.readFileSync(file, 'utf8'), 'original');
});
test('second export failure restores first legacy file and leaves active shared data', t => {
  const h = fixture(t), api = path.join(h.dir, '.dshw-bubble.json'); fs.writeFileSync(api, 'original');
  const fileSystem = Object.create(fs);
  fileSystem.renameSync = (from, to) => {
    if (to === path.join(h.dir, '.dshw-bubble-subscription.json')) throw Object.assign(new Error('denied'), { code: 'EACCES' });
    return fs.renameSync(from, to);
  };
  assert.throws(() => exportLegacyBubbles(h.dir, { fs: fileSystem }), /保存失败/);
  assert.equal(fs.readFileSync(api, 'utf8'), 'original'); assert.equal(fs.existsSync(h.shared), true);
  assert.equal(fs.existsSync(path.join(h.dir, '.dshw-bubble-subscription.json')), false);
});
test('missing shared config is an idempotent no-op', t => {
  const h = fixture(t); fs.unlinkSync(h.shared);
  assert.equal(exportLegacyBubbles(h.dir).exported, false); assert.deepEqual(fs.readdirSync(h.dir), []);
});
