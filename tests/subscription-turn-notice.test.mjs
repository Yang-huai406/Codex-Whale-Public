import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const helpers = { module: { exports: {} } };
vm.runInNewContext(fs.readFileSync(new URL('../desktop/ui/subscription-view.js', import.meta.url), 'utf8'), helpers);
const account = { module: { exports: {} }, require: () => helpers.module.exports };
vm.runInNewContext(fs.readFileSync(new URL('../desktop/ui/account-view.js', import.meta.url), 'utf8'), account);
const { turnNoticeModules } = account.module.exports;
const source = fs.readFileSync(new URL('../assets/whale-widget.js', import.meta.url), 'utf8');
const productionFunction = name => {
  const start = source.indexOf(`    function ${name}(`), end = source.indexOf('\n    }', start) + '\n    }'.length;
  assert.ok(start >= 0, name); return source.slice(start, end);
};

function fixture() {
  const opened = [], timers = new Map(); let timerId = 0, soundCalls = 0;
  const box = {
    mode: 'subscription', bubbleModeRevision: 0, bubbleOn: true, turnCostOn: true, turnCostCloseMs: 4200, USAGE_ALERT_TTL: 6500,
    bubbleEditorSession: null, subscriptionTurnIds: new Set(), subscriptionTurnObjects: new WeakSet(),
    whaleSysQueue: [], whaleSysItem: null, whaleSysTimer: null, bubbleBox: {}, textBox: {}, bubbleScene: null, bubbleShown: false,
    accountMode: () => box.mode, document: { hidden: false, querySelector: () => null, querySelectorAll: () => [] },
    window: { WhaleAccountView: { turnNoticeModules }, WhaleFeedback: { play: () => soundCalls++ } },
    setTimeout: (fn, ms) => { timers.set(++timerId, { fn, ms }); return timerId; }, clearTimeout: id => timers.delete(id),
    bubbleRenderModules: mods => { opened.at(-1).mods = mods; }, bubbleRenderCost: amount => { opened.at(-1).amount = amount; },
    sceneOpen(kind, render, ttl, item) {
      opened.push({ kind, ttl, item }); render(); box.bubbleScene = { kind, systemItem: item }; box.bubbleShown = true;
      item.onShown?.();
    },
  };
  vm.createContext(box);
  vm.runInContext(['showSubscriptionTurnNotice', 'whaleSysPush', 'whaleSysTick', 'whaleSysOpenNext', 'whaleSysOpenItem', 'whaleSysSwapNext'].map(productionFunction).join('\n'), box);
  return { box, opened, timers, sounds: () => soundCalls };
}

test('subscription turn content is exactly three text rows with observed tokens, never account quota or money', () => {
  const rows = turnNoticeModules({ tokens: 12345, amount: 999, currency: 'USD', completionKind: 'success', conversationRef: '0123abcd', subscription: { usedPercent: 30 } });
  assert.equal(rows.length, 3); assert.equal(rows[0].text, '本轮已观测用量'); assert.equal(rows[1].text, '12,345 token');
  assert.match(rows[2].text, /本轮已完成.*对话 0123abcd/); assert.ok(rows.every(row => row.type === 'text'));
  assert.doesNotMatch(rows.map(row => row.text).join(' '), /USD|999|%|5 小时|每周/);
});

test('unknown observed tokens stay unknown while a real zero is shown as zero', () => {
  assert.equal(turnNoticeModules({ tokens: 0 })[1].text, '0 token');
  for (const tokens of [null, undefined, -1, '0', NaN, Infinity, 1.5]) assert.equal(turnNoticeModules({ tokens })[1].text, '暂无记录');
  assert.equal(turnNoticeModules({ notify: false }).length, 0);
});

test('failure and cancellation captions remain neutral and high-demand wording is retained', () => {
  assert.match(turnNoticeModules({ completionKind: 'failed', tokens: 12 })[2].text, /本轮失败/);
  assert.match(turnNoticeModules({ completionKind: 'cancelled', tokens: 12 })[2].text, /本轮已取消/);
  assert.match(turnNoticeModules({ completionKind: 'failed', failureKind: 'high-demand', tokens: null })[2].text, /挤不进去\.\.\./);
});

test('subscription turn notifications use the system scene once, current TTL, and no extra sound', () => {
  const f = fixture(), notice = { id: 'turn-1', completionKind: 'success', tokens: 12345 };
  assert.equal(f.box.showSubscriptionTurnNotice(notice), true); assert.equal(f.box.showSubscriptionTurnNotice({ ...notice }), false);
  f.box.whaleSysTick(); assert.equal(f.opened.length, 1); assert.equal(f.opened[0].kind, 'alert'); assert.equal(f.opened[0].ttl, 4200);
  assert.equal(f.opened[0].mods[1].text, '12,345 token'); assert.equal(f.sounds(), 0);
});

test('editor deferral retains the notice and allows another eligible API queue item through', () => {
  const f = fixture(); f.box.bubbleEditorSession = {};
  f.box.showSubscriptionTurnNotice({ id: 'wait-editor', tokens: 7 }); f.box.whaleSysTick();
  assert.equal(f.opened.length, 0); assert.equal(f.box.whaleSysQueue.length, 1); assert.equal(f.timers.size, 1);
  let apiShown = 0;
  f.box.whaleSysPush({ kind: 'cost', amount: 5, rank: 3, isValid: () => true, onShown: () => apiShown++ }); f.box.whaleSysTick();
  assert.equal(apiShown, 1); assert.equal(f.opened[0].amount, 5); assert.equal(f.box.whaleSysQueue.length, 1);
  f.box.bubbleEditorSession = null; f.box.turnCostCloseMs = 1000; f.box.bubbleScene = null; f.box.bubbleShown = false; f.box.whaleSysTick();
  assert.equal(f.opened.length, 2); assert.equal(f.opened[1].ttl, 1000); assert.equal(f.box.whaleSysQueue.length, 0);
});

test('mode changes invalidate queued subscription notices without discarding a valid API notice', () => {
  const f = fixture(); f.box.bubbleEditorSession = {}; f.box.showSubscriptionTurnNotice({ id: 'old-mode', tokens: 7 });
  const pending = f.box.whaleSysQueue[0]; f.box.mode = 'api'; f.box.bubbleModeRevision++;
  assert.equal(pending.isValid(), false); f.box.whaleSysPush({ kind: 'cost', amount: 2, rank: 3 }); f.box.whaleSysTick();
  assert.equal(f.opened.length, 1); assert.equal(f.opened[0].amount, 2); assert.equal(f.box.whaleSysQueue.length, 0);
});

test('bubble/turn switches suppress enqueue and can invalidate already queued subscription notices', () => {
  for (const key of ['bubbleOn', 'turnCostOn']) {
    const f = fixture(); f.box[key] = false; assert.equal(f.box.showSubscriptionTurnNotice({ id: key, tokens: 1 }), false);
    assert.equal(f.box.whaleSysQueue.length, 0);
  }
  const f = fixture(); f.box.bubbleEditorSession = {}; f.box.showSubscriptionTurnNotice({ id: 'disabled-later', tokens: 1 });
  f.box.turnCostOn = false; f.box.whaleSysTick(); assert.equal(f.box.whaleSysQueue.length, 0); assert.equal(f.opened.length, 0);
});

test('anonymous notice object replay is suppressed and a zero auto-close preference stays persistent', () => {
  const f = fixture(), notice = { tokens: 0 }; f.box.turnCostCloseMs = 0;
  assert.equal(f.box.showSubscriptionTurnNotice(notice), true); assert.equal(f.box.showSubscriptionTurnNotice(notice), false);
  f.box.whaleSysTick(); assert.equal(f.opened[0].ttl, 0);
});
