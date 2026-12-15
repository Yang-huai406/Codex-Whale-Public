import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { atomicResourceWrite, readResourceJson, validResourceId } from './resource-store.mjs';
import { DEFAULT_API_ITEMS, DEFAULT_SUBSCRIPTION_FIRST } from './bubble-defaults.mjs';

export const MAX_BUBBLE_BYTES = 512 * 1024;
export const SHARED_BUBBLE_FILE = '.dshw-bubble-shared.json';
const clone = value => JSON.parse(JSON.stringify(value));
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function ordered(value) {
  if (Array.isArray(value)) return value.map(ordered);
  if (record(value)) return Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])]));
  return value;
}
const identity = value => JSON.stringify(ordered(value));
export const sharedBubbleRevision = value => createHash('sha256').update(identity(value)).digest('hex');
const invalid = message => new Error('气泡配置' + message + '；原文件已保留');
function checkBytes(value) {
  if (Buffer.byteLength(JSON.stringify(value, null, 2)) > MAX_BUBBLE_BYTES) throw invalid('合并后超过 512 KiB，请先精简旧配置');
}
function checkItems(items) {
  if (!Array.isArray(items)) throw invalid('中的点击序列无效');
  for (const item of items) {
    if (!record(item) || item.kind !== undefined && !['normal', 'random', 'custom', 'choice'].includes(item.kind)) throw invalid('中的气泡条目已损坏');
    if (item.modules !== undefined && !Array.isArray(item.modules)) throw invalid('中的模块列表已损坏');
    if (item.kind === 'choice') {
      if (!Array.isArray(item.options)) throw invalid('中的随机选项已损坏');
      for (const option of item.options) {
        if (!record(option) || !record(option.item)) throw invalid('中的随机选项已损坏');
        checkItems([option.item]);
      }
    }
  }
}
function checkLibrary(lib) {
  if (!Array.isArray(lib)) throw invalid('中的模块库无效');
  const ids = new Map();
  for (const item of lib) {
    if (!record(item) || !validResourceId(item.id)) throw invalid('中的模块编号已损坏');
    const content = { ...item }; delete content.id;
    const key = identity(content);
    if (ids.has(item.id) && ids.get(item.id) !== key) throw invalid('在同一模块库中存在重复编号和不同内容，请先修复冲突');
    ids.set(item.id, key);
  }
}
export function validateLegacyBubble(value) {
  if (!record(value) || value.v !== undefined && value.v !== 1) throw invalid('已损坏');
  // Older configurations may contain only a library or an empty sequence.
  checkItems(value.items ?? []); checkLibrary(value.lib ?? []);
  checkBytes(value);
  return { v: 1, items: clone(value.items ?? []), lib: clone(value.lib ?? []) };
}
export function validateSharedBubble(value) {
  if (!record(value) || value.v !== 2 || !record(value.first)) throw invalid('已损坏');
  checkItems([value.first.api, value.first.subscription]); checkItems(value.followUp); checkLibrary(value.lib);
  checkBytes(value);
  return value;
}
// Saved widget items embed module copies. Only recognized library references
// are rewritten; literal text, templates and image-gallery IDs keep their meaning.
function remapReferences(value, ids, key = '') {
  if (typeof value === 'string') {
    if (['libId', 'libraryId', 'moduleRef'].includes(key) && ids.has(value)) return ids.get(value);
    if (['ref', 'dragKey', 'key'].includes(key) && value.startsWith('lib:') && ids.has(value.slice(4))) return 'lib:' + ids.get(value.slice(4));
    return value;
  }
  if (Array.isArray(value)) return value.map(item => remapReferences(item, ids, key));
  if (record(value)) return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, remapReferences(item, ids, name)]));
  return value;
}
export function migrateBubbleConfig(api, subscription) {
  const originals = { api: api === null ? null : validateLegacyBubble(api), subscription: subscription === null ? null : validateLegacyBubble(subscription) };
  const result = { v: 2, first: {}, followUp: [], lib: [] }, maps = {}, usedIds = new Set(), contents = new Map(), sources = [];
  for (const mode of ['api', 'subscription']) {
    const previous = originals[mode], ids = new Map(); maps[mode] = ids;
    result.first[mode] = clone(previous?.items[0] ?? (mode === 'api' ? DEFAULT_API_ITEMS[0] : DEFAULT_SUBSCRIPTION_FIRST));
    for (const entry of previous?.lib ?? []) {
      const content = { ...entry }; delete content.id;
      const key = identity(content);
      if (contents.has(key)) { ids.set(entry.id, contents.get(key)); continue; }
      let id = entry.id;
      if (usedIds.has(id)) id = 'bmod_migrated_' + sharedBubbleRevision({ mode, entry }).slice(0, 24);
      if (usedIds.has(id)) throw invalid('中的迁移编号冲突');
      usedIds.add(id); contents.set(key, id); ids.set(entry.id, id);
      result.lib.push({ ...clone(entry), id }); sources.push(mode);
    }
  }
  const tails = [];
  for (const mode of ['api', 'subscription']) {
    result.first[mode] = remapReferences(result.first[mode], maps[mode]);
    for (const item of originals[mode]?.items.slice(1) ?? []) tails.push(remapReferences(clone(item), maps[mode]));
  }
  // Preserve API order first, then the subscription order. Deduplicate only
  // identical complete items, including names, styling and choice weights.
  const seen = new Set();
  // An explicitly saved API first screen with no tail means the user removed
  // the tail. Missing/empty API configuration still owns the original defaults.
  const fallback = originals.api?.items.length ? [] : clone(DEFAULT_API_ITEMS.slice(1));
  for (const item of tails.length ? tails : fallback) {
    const key = identity(item); if (seen.has(key)) continue;
    seen.add(key); result.followUp.push(item);
  }
  result.lib = result.lib.map((entry, index) => remapReferences(entry, maps[sources[index]]));
  return validateSharedBubble(result);
}
export function bubbleView(config, mode) {
  if (!['api', 'subscription'].includes(mode)) throw invalid('模式无效');
  validateSharedBubble(config);
  return { v: 1, items: [clone(config.first[mode]), ...clone(config.followUp)], lib: clone(config.lib) };
}
export function updateBubbleView(current, mode, incoming) {
  const validated = validateLegacyBubble(incoming), next = clone(current);
  if (!['api', 'subscription'].includes(mode)) throw invalid('模式无效');
  next.first[mode] = validated.items[0] ?? clone(mode === 'api' ? DEFAULT_API_ITEMS[0] : DEFAULT_SUBSCRIPTION_FIRST);
  next.followUp = validated.items.slice(1); next.lib = validated.lib;
  return validateSharedBubble(next);
}
export function createBubbleStore(dataDir, { fs: fileSystem = fs } = {}) {
  const file = path.join(dataDir, SHARED_BUBBLE_FILE), legacyFiles = { api: path.join(dataDir, '.dshw-bubble.json'), subscription: path.join(dataDir, '.dshw-bubble-subscription.json') };
  const read = target => readResourceJson(target, null, value => { validateLegacyBubble(value); return true; }, { fs: fileSystem, maxBytes: MAX_BUBBLE_BYTES });
  function load() {
    const saved = readResourceJson(file, null, value => { validateSharedBubble(value); return true; }, { fs: fileSystem, maxBytes: MAX_BUBBLE_BYTES });
    if (saved) return saved;
    // Both old documents must be readable before any migration is written.
    const originals = { api: read(legacyFiles.api), subscription: read(legacyFiles.subscription) };
    const migrated = migrateBubbleConfig(originals.api, originals.subscription);
    for (const mode of ['api', 'subscription']) {
      if (originals[mode] === null) continue;
      const bytes = fileSystem.readFileSync(legacyFiles[mode]);
      const backup = legacyFiles[mode] + '.legacy-v1.' + createHash('sha256').update(bytes).digest('hex').slice(0, 16) + '.bak';
      if (fileSystem.existsSync(backup)) {
        if (!fileSystem.readFileSync(backup).equals(bytes)) throw invalid('迁移备份冲突');
      } else atomicResourceWrite(backup, bytes, { fs: fileSystem, exclusive: true });
    }
    atomicResourceWrite(file, JSON.stringify(migrated, null, 2), { fs: fileSystem, exclusive: true });
    return migrated;
  }
  function get(mode) {
    try { const current = load(); return { config: bubbleView(current, mode), revision: sharedBubbleRevision(current), shared: true, editable: true }; }
    catch (error) {
      const fallback = migrateBubbleConfig(null, null);
      return { config: bubbleView(fallback, mode), revision: sharedBubbleRevision(fallback), shared: true, editable: false, warning: error.message };
    }
  }
  function save(mode, value) {
    validateLegacyBubble(value);
    const hadConfiguration = fileSystem.existsSync(file) || Object.values(legacyFiles).some(target => fileSystem.existsSync(target));
    const current = load();
    if (hadConfiguration && value.expectedRevision === undefined) throw Object.assign(new Error('共享气泡保存需要最新版本，请先读取配置后再保存；原配置已保留'), { status: 409 });
    if (value.expectedRevision !== undefined && value.expectedRevision !== sharedBubbleRevision(current)) throw Object.assign(new Error('共享气泡已被其他窗口或另一模式修改，请重新打开编辑器后重试；当前草稿已保留'), { status: 409 });
    const next = updateBubbleView(current, mode, value);
    atomicResourceWrite(file, JSON.stringify(next, null, 2), { fs: fileSystem, backup: true });
    return { config: bubbleView(next, mode), revision: sharedBubbleRevision(next), shared: true };
  }
  return { get, save, load, file, legacyFiles };
}
