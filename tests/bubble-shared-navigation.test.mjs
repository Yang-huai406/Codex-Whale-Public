import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../assets/whale-widget.js', import.meta.url), 'utf8');
function productionFunction(name) {
  const start = source.indexOf(`    function ${name}(`), end = source.indexOf('\n    }', start) + '\n    }'.length;
  assert.ok(start >= 0, name); return source.slice(start, end);
}
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const shared = { kind: 'custom', modules: [{ type: 'text', text: 'one shared dialogue' }] };
function fixture(mode = 'api') {
  const paints = [], frames = [], errors = [], timers = new Map(), reads = []; let timerId = 0, clock = 1000, discarded = 0, shown = 0;
  const box = {
    mode, accountMode: () => box.mode, Date: { now: () => clock }, Promise, Set, WeakSet,
    bubbleOn: true, turnCostOn: true, turnCostCloseMs: 5000, USAGE_ALERT_TTL: 6500, BUBBLE_MS: 5000,
    bubbleCfgMode: mode, bubbleModeRevision: 0, bubbleClickRevision: 0, bubbleEditorSession: null,
    bubbleSeq: [{ kind: 'custom', modules: [{ type: 'text', text: mode + ' first' }] }, shared],
    bubbleSeqIdx: 0, bubbleRoundOn: false, bubbleScene: null, bubbleShown: false, bubbleSceneEpoch: 0,
    bubbleTtlTimer: null, bubbleBuilding: false, costBubbleActive: false, bubbleRandomActive: false, bubbleRandomLines: null,
    whaleSysItem: null, whaleSysQueue: [], whaleSysTimer: null, subscriptionTurnIds: new Set(), subscriptionTurnObjects: new WeakSet(),
    state: { currency: 'USD' }, menuBox: {}, bubbleBox: { classList: { add() {}, remove() {} } }, textBox: {},
    document: { hidden: false, querySelector: () => null, querySelectorAll: () => [] },
    window: { WhaleAccountView: { refresh: async () => null, turnNoticeModules: notice => [{ type: 'text', text: notice.tokens + ' token' }] } },
    bindBubbleParts() {}, WhaleMoney: { applyLatestQuote() {}, refreshBindings() {} }, WhaleRendering: { presentFor() {} },
    WhaleTurnNotice: { enabled: () => true, snapshot: record => record },
    bubbleRenderCost: amount => paints.push({ kind: 'cost', amount }), bubbleRenderModules: modules => paints.push({ kind: 'custom', text: modules[0]?.text }),
    bubbleIsChoice: step => step.kind === 'choice', bubblePickChoiceStep: step => step.options[0].item,
    pickRandomLines: () => [{ t: 'random' }], bubbleRenderRandom: () => paints.push({ kind: 'random' }), bubbleRenderDefault: () => paints.push({ kind: 'normal' }),
    loadBubbleCfg() { if (!box.holdReads) return Promise.resolve(); return new Promise(resolve => reads.push(resolve)); },
    assetFailure: error => errors.push(error.message),
    setTimeout(fn, ms) { const id = ++timerId; timers.set(id, { fn, ms }); return id; }, clearTimeout: id => timers.delete(id),
    bubbleFrames: { front: {}, cancel() {}, close() {}, open(build, ready) {
      let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); const job = { resolve, reject };
      frames.push(job); build({}); ready(); if (!box.holdFrames) resolve(true); return promise;
    } },
  };
  vm.createContext(box);
  vm.runInContext(['bubbleClearAll', 'bubbleCloseVisual', 'sceneOpen', 'armBubbleDeadline', 'bubbleAutoClose', 'bubbleResetTtl',
    'bubbleShowSeqNext', 'whaleClick', 'bubbleNext', 'bubbleNoticeFollowUp', 'showCostBubble', 'showSubscriptionTurnNotice',
    'hideBubble', 'hideCostBubble', 'hideUsageAlertBubble', 'whaleSysPush', 'whaleSysTick', 'whaleSysOpenNext', 'whaleSysOpenItem', 'whaleSysDone', 'whaleSysSwapNext'].map(productionFunction).join('\n'), box);
  async function notice(kind = mode === 'api' ? 'cost' : 'subscription-turn') {
    box.whaleSysPush({ kind, amount: 0.0123, mods: [{ type: 'text', text: '123 token' }], rank: 3, onShown: () => shown++, onDiscard: () => discarded++ });
    box.whaleSysTick(); await flush();
  }
  return { box, paints, errors, frames, reads, timers, notice, shown: () => shown, discarded: () => discarded, advance(ms) { clock += ms; } };
}
for (const mode of ['api', 'subscription']) {
  test(mode + ' character first screen advances on click to the same shared dialogue', async () => {
    const f = fixture(mode); f.box.whaleClick(); await flush(); assert.equal(f.paints.at(-1).text, mode + ' first');
    f.box.bubbleNext(); await flush(); assert.equal(f.paints.at(-1).text, 'one shared dialogue'); assert.equal(f.box.bubbleScene.followUp, true);
  });
  test(mode + ' notification click releases its committed item and opens shared dialogue once', async () => {
    const f = fixture(mode); await f.notice(); assert.equal(f.shown(), 1);
    f.box.bubbleNext(); await flush(); assert.equal(f.paints.at(-1).text, 'one shared dialogue'); assert.equal(f.discarded(), 1); assert.equal(f.shown(), 1);
    assert.equal(f.box.whaleSysItem, null); assert.equal(f.box.bubbleSeqIdx, 2); assert.equal(f.box.bubbleScene.followUp, true);
  });
  test(mode + ' notification timeout closes without opening a follow-up', async () => {
    const f = fixture(mode); await f.notice(); f.advance(6000); f.box.armBubbleDeadline(); await flush();
    assert.equal(f.box.bubbleShown, false); assert.equal(f.paints.length, 1); assert.equal(f.shown(), 1);
  });
}
test('a second notification waits through shared dialogue and remains available after user closes it', async () => {
  const f = fixture(); await f.notice(); f.box.bubbleNext(); await flush();
  f.box.whaleSysPush({ kind: 'cost', amount: 0.02, rank: 3 }); f.box.whaleSysTick(); await flush();
  assert.equal(f.box.whaleSysQueue.length, 1); assert.equal(f.paints.at(-1).text, 'one shared dialogue');
  f.box.bubbleNext(); await flush(); assert.equal(f.box.whaleSysQueue.length, 0); assert.equal(f.paints.at(-1).amount, 0.02);
});
test('shared dialogue timeout drains the parallel notification queue without adding more dialogue', async () => {
  const f = fixture(); await f.notice(); f.box.bubbleNext(); await flush();
  f.box.whaleSysPush({ kind: 'cost', amount: 0.02, rank: 3 }); f.box.whaleSysTick(); f.advance(6000); f.box.armBubbleDeadline(); await flush();
  assert.equal(f.paints.at(-1).amount, 0.02); assert.equal(f.paints.filter(p => p.text === 'one shared dialogue').length, 1);
});
test('late click read after explicit hide, timeout, replacement or mode switch cannot open shared content', async () => {
  for (const action of ['hide', 'timeout', 'replacement', 'mode']) {
    const f = fixture(); await f.notice(); f.box.holdReads = true; f.box.bubbleNext();
    if (action === 'hide') f.box.hideBubble();
    if (action === 'timeout') { f.advance(6000); f.box.armBubbleDeadline(); }
    if (action === 'replacement') { f.box.whaleSysPush({ kind: 'cost', amount: 0.04, rank: 3 }); f.box.whaleSysSwapNext(); }
    if (action === 'mode') { f.box.mode = 'subscription'; f.box.bubbleModeRevision++; f.box.hideBubble(); }
    for (const read of f.reads) read(); await flush();
    assert.equal(f.paints.some(p => p.text === 'one shared dialogue'), false, action);
  }
});
test('rapid duplicate notification clicks open the latest request only and do not release twice', async () => {
  const f = fixture(); await f.notice(); f.box.holdReads = true; f.box.bubbleNext(); f.box.bubbleNext();
  for (const read of f.reads) read(); await flush();
  assert.equal(f.paints.filter(p => p.text === 'one shared dialogue').length, 1); assert.equal(f.discarded(), 1); assert.equal(f.shown(), 1);
});
test('failed notification render cannot be clicked into follow-up and does not confirm the item', async () => {
  const f = fixture(); f.box.holdFrames = true; await f.notice(); f.box.bubbleNext();
  assert.equal(f.reads.length, 0); f.frames[0].resolve(false); await flush();
  assert.equal(f.shown(), 0); assert.equal(f.box.bubbleShown, false); assert.equal(f.paints.length, 1);
});
test('failed shared render consumes no queued notification and cannot restore a dismissed notification', async () => {
  const f = fixture(); await f.notice(); f.box.holdFrames = true; f.box.bubbleNext(); await flush();
  f.box.whaleSysPush({ kind: 'cost', amount: 0.05, rank: 3 }); f.box.whaleSysTick(); f.frames[1].resolve(false); await flush();
  assert.equal(f.box.bubbleScene.systemItem.amount, 0.05); assert.equal(f.discarded(), 1); assert.equal(f.shown(), 1);
  f.frames[2].resolve(true); await flush(); assert.equal(f.box.bubbleScene.pending, false);
});
test('generic budget alerts close without being mistaken for a subscription turn notification', async () => {
  const f = fixture('subscription'); await f.notice('budget-alert'); f.box.bubbleNext(); await flush();
  assert.equal(f.box.bubbleShown, false); assert.equal(f.paints.length, 1);
});
test('no-follow-up preference closes a notification while preserving a parallel item', async () => {
  const f = fixture(); f.box.bubbleSeq = f.box.bubbleSeq.slice(0, 1); await f.notice();
  f.box.whaleSysPush({ kind: 'cost', amount: 0.07, rank: 3 }); f.box.bubbleNext(); await flush();
  assert.equal(f.paints.at(-1).amount, 0.07); assert.equal(f.paints.some(p => p.text === 'one shared dialogue'), false);
});
