import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../assets/whale-widget.js', import.meta.url), 'utf8');
const extract = (start, end) => source.slice(source.indexOf('    function ' + start), source.indexOf('    function ' + end));
const modeStart = source.indexOf("    window.addEventListener('whale-account-view', function () {");
const modeHandler = source.slice(modeStart, source.indexOf('    function endDrag(', modeStart));
const functions = extract('openBubbleEditor()', 'buildBubbleEditor(') +
  extract('closeBubbleEditor(', 'bubbleEditorReset()') + extract('bubbleEditorSave()', 'bubbleStepToSaved(') +
  extract('loadBubbleCfg()', 'saveBubbleCfg(') + extract('saveBubbleCfg(', 'bubbleRowKeyOf(') +
  extract('showConfirm(', 'deleteRole(') + modeHandler;
const copy = value => JSON.parse(JSON.stringify(value));
const flush = async () => { for (let i = 0; i < 24; i++) await Promise.resolve(); };

function fixture({ manualReads = false, ignoreAbort = false } = {}) {
  const requests = [], errors = [], notices = [], warnings = [], events = {}, timers = new Map(); let timerId = 0;
  const configs = {
    api: { v: 1, items: [{ kind: 'custom', modules: [{ type: 'text', text: 'API draft' }] }], lib: [{ id: 'api-lib' }] },
    subscription: { v: 1, items: [{ kind: 'custom', modules: [{ type: 'quotaWeek' }] }], lib: [{ id: 'sub-lib' }] },
  };
  const box = {
    mode: 'api', bubbleModeRevision: 0, bubbleClickRevision: 0, bubbleCfgReadSeq: 0, bubbleCfgMode: null, bubbleCfgLoad: null,
    bubbleEditorSession: null, bubbleEditorSerial: 0, bubbleOpening: false, bubbleRevision: null, bubbleEditorRevision: null,
    bubbleCfg: null, bubbleLib: [], bubbleEditItems: [], bubbleEditorSnap: null, bubbleSeq: [], menuOpen: false,
    bubbleMask: { style: { display: 'none' } }, bubbleItemMask: { style: { display: 'none' } }, moduleMask: null,
    moduleNamePromptMask: null, dshwvTplHelpEl: null, confirmCb: null, confirmOwner: null,
    confirmMask: { style: { display: 'none' } }, confirmText: {}, confirmYesBtn: {}, AbortController,
    accountMode: () => box.mode,
    bubbleConfigUrl: mode => '/dsh-whale/bubble.json' + (mode === 'subscription' ? '?mode=subscription' : ''),
    setTimeout: fn => { timers.set(++timerId, fn); return timerId; }, clearTimeout: id => timers.delete(id),
    bubbleDefaultQueue: () => [{ kind: 'custom', modules: [] }], applyBubbleCfgSeq() {},
    requireSaved: data => { if (!data?.ok) throw Error(data?.error || 'save failed'); if (data.warning) warnings.push(data.warning); }, assetFailure: e => errors.push(e.message), assetNotice: value => notices.push(value),
    bubbleStepToSaved: copy, bubbleEditorDirty: () => true, closeBubbleItem() {}, qeditClose() {},
    hideBubble: () => { box.bubbleClickRevision++; }, refresh() {}, requestAnimationFrame() {},
    window: { WhaleAccountView: { refresh: async () => null }, addEventListener: (name, callback) => { events[name] = callback; } },
    buildBubbleEditor(session, config) {
      assert.equal(box.bubbleEditorCurrent(session), true);
      box.bubbleEditItems = copy(config?.items || []); box.bubbleLib = copy(config?.lib || []);
      box.bubbleEditorSnap = JSON.stringify([box.bubbleEditItems, box.bubbleLib]); box.bubbleMask.style.display = 'flex';
    },
    fetch(url, options = {}) {
      let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
      const mode = url.includes('mode=subscription') ? 'subscription' : 'api';
      const request = { url, mode, method: options.method || 'GET', body: options.body && JSON.parse(options.body),
        reply(data = { ok: true, config: configs[mode], revision: mode + '-r1' }) { resolve({ json: async () => copy(data) }); }, reject };
      requests.push(request);
      if (!ignoreAbort) options.signal?.addEventListener('abort', () => reject(Object.assign(Error('aborted'), { name: 'AbortError' })), { once: true });
      if (request.method === 'GET' && !manualReads) request.reply();
      return promise;
    },
  };
  vm.createContext(box); vm.runInContext(functions, box);
  return { box, requests, errors, notices, warnings, timers, configs,
    async open() { box.openBubbleEditor(); await flush(); return box.bubbleEditorSession; },
    async switch(mode) { box.mode = mode; events['whale-account-view'](); await flush(); },
    approve() { const callback = box.confirmCb; box.hideConfirm(); callback?.(); },
    posts: () => requests.filter(request => request.method === 'POST'),
  };
}

test('mode switch cancels an old save confirmation before it can mix module libraries', async () => {
  const f = fixture(); await f.open(); f.box.bubbleEditorSave(); const oldApproval = f.box.confirmCb;
  await f.switch('subscription');
  assert.equal(f.box.confirmCb, null); assert.equal(f.box.confirmMask.style.display, 'none');
  assert.equal(f.box.bubbleLib[0].id, 'sub-lib'); oldApproval(); await flush();
  assert.equal(f.posts().length, 0);
});

test('confirmation payload is frozen before later draft or library mutations', async () => {
  const f = fixture(); await f.open(); f.box.bubbleEditorSave();
  f.box.bubbleEditItems[0].modules[0].text = 'changed after approval prompt'; f.box.bubbleLib.push({ id: 'later-lib' });
  f.approve();
  assert.equal(f.posts().length, 1); assert.equal(f.posts()[0].mode, 'api');
  assert.equal(f.posts()[0].body.items[0].modules[0].text, 'API draft');
  assert.deepEqual(f.posts()[0].body.lib, [{ id: 'api-lib' }]); assert.equal(f.posts()[0].body.expectedRevision, 'api-r1');
});

test('a delayed save success cannot close a newly opened editor in the same mode', async () => {
  const f = fixture(); const old = await f.open(); f.box.bubbleEditorSave(); f.approve();
  f.box.closeBubbleEditor(); const current = await f.open(); f.box.bubbleEditItems[0].modules[0].text = 'new unsaved draft';
  f.posts()[0].reply({ ok: true, config: f.configs.api, revision: 'saved-old' }); await flush();
  assert.notEqual(current, old); assert.equal(f.box.bubbleEditorSession, current); assert.equal(f.box.bubbleMask.style.display, 'flex');
  assert.equal(f.box.bubbleEditItems[0].modules[0].text, 'new unsaved draft'); assert.equal(current.revision, 'api-r1');
});

test('edits made after confirmation remain open and unsaved when the earlier payload commits', async () => {
  const f = fixture(); const session = await f.open(); f.box.bubbleEditorSave(); f.approve();
  f.box.bubbleEditItems[0].modules[0].text = 'typed while saving';
  f.posts()[0].reply({ ok: true, config: f.posts()[0].body, revision: 'api-r2' }); await flush();
  assert.equal(f.box.bubbleEditorSession, session); assert.equal(f.box.bubbleMask.style.display, 'flex');
  assert.equal(f.box.bubbleEditItems[0].modules[0].text, 'typed while saving'); assert.equal(session.revision, 'api-r2');
  assert.equal(f.notices.length, 1); assert.ok(!f.box.bubbleEditorSnap.includes('typed while saving'));
});

test('a delayed save error cannot warn in or mutate a newer editor session', async () => {
  const f = fixture(); await f.open(); f.box.bubbleEditorSave(); f.approve();
  f.box.closeBubbleEditor(); const current = await f.open(); f.posts()[0].reply({ ok: false, error: 'old conflict' }); await flush();
  assert.equal(f.box.bubbleEditorSession, current); assert.deepEqual(f.errors, []); assert.equal(f.box.bubbleMask.style.display, 'flex');
});

test('closing an opening editor prevents a late configuration read from reopening it', async () => {
  const f = fixture({ manualReads: true }); f.box.openBubbleEditor(); f.box.closeBubbleEditor();
  f.requests[0].reply(); await flush(); assert.equal(f.box.bubbleEditorSession, null); assert.equal(f.box.bubbleMask.style.display, 'none');
});

test('switching API to subscription and back cannot revive an earlier same-mode editor', async () => {
  const f = fixture({ manualReads: true, ignoreAbort: true }); f.box.openBubbleEditor(); const old = f.box.bubbleEditorSession;
  await f.switch('subscription'); await f.switch('api'); f.box.openBubbleEditor(); const current = f.box.bubbleEditorSession;
  f.requests[0].reply(); await flush(); assert.notEqual(current, old); assert.equal(f.box.bubbleMask.style.display, 'none');
  f.requests.at(-1).reply(); await flush(); assert.equal(f.box.bubbleEditorSession, current); assert.equal(f.box.bubbleMask.style.display, 'flex');
  for (const request of f.requests) request.reply(); await flush();
});

test('an unrelated confirmation is not dismissed when closing the bubble editor', async () => {
  const f = fixture(); await f.open(); f.box.confirmOwner = null; f.box.confirmCb = () => {}; f.box.confirmMask.style.display = 'flex';
  f.box.closeBubbleEditor(); assert.equal(f.box.confirmMask.style.display, 'flex'); assert.equal(typeof f.box.confirmCb, 'function');
});

test('current-session conflict preserves its draft and permits a retry', async () => {
  const f = fixture(); const session = await f.open(); f.box.bubbleEditorSave(); f.approve();
  f.posts()[0].reply({ ok: false, error: 'revision conflict' }); await flush();
  assert.equal(f.box.bubbleEditorSession, session); assert.equal(session.saving, false); assert.equal(f.box.bubbleMask.style.display, 'flex');
  assert.deepEqual(f.errors, ['revision conflict']); assert.equal(f.box.bubbleLib[0].id, 'api-lib');
});

test('runtime configuration refresh cannot overwrite an active unsaved module library', async () => {
  const f = fixture(); await f.open(); f.box.bubbleLib.push({ id: 'unsaved-lib' });
  await f.box.loadBubbleCfg(); assert.deepEqual(Array.from(f.box.bubbleLib, item => item.id), ['api-lib', 'unsaved-lib']);
});

test('a successful active save closes only its own session and invalidates older shared reads', async () => {
  const f = fixture(); const session = await f.open(); f.box.bubbleEditorSave(); f.approve();
  f.box.bubbleCfgLoad = { mode: 'api', modeRevision: 0, promise: Promise.resolve({ revision: 'stale' }) };
  f.posts()[0].reply({ ok: true, config: f.configs.api, revision: 'api-r2' }); await flush();
  assert.equal(session.revision, 'api-r2'); assert.equal(f.box.bubbleCfgLoad, null); assert.equal(f.box.bubbleMask.style.display, 'none');
});

test('configuration reads coalesce without sharing editor session ownership', async () => {
  const f = fixture({ manualReads: true }); const first = f.box.loadBubbleCfg(), second = f.box.loadBubbleCfg();
  assert.equal(first, second); assert.equal(f.requests.length, 1); f.requests[0].reply(); await Promise.all([first, second]);
  assert.equal(f.timers.size, 0);
});

test('a stale configuration warning cannot surface in the newly selected mode', async () => {
  const f = fixture({ manualReads: true, ignoreAbort: true }); const old = f.box.loadBubbleCfg();
  await f.switch('subscription'); f.requests[0].reply({ ok: true, config: f.configs.api, revision: 'api-r1', warning: 'old API storage warning' });
  await old; assert.deepEqual(f.warnings, []); f.requests[1].reply(); await flush();
});
