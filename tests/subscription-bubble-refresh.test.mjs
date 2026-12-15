import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../assets/whale-widget.js', import.meta.url), 'utf8');
const productionFunction = name => {
  const start = source.indexOf(`    function ${name}(`), end = source.indexOf('\n    }', start) + '\n    }'.length;
  assert.ok(start >= 0, name); return source.slice(start, end);
};
const helper = { module: { exports: {} } };
vm.runInNewContext(fs.readFileSync(new URL('../desktop/ui/subscription-view.js', import.meta.url), 'utf8'), helper);
const { normalize, bubbleValues } = helper.module.exports;
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };

function fixture() {
  let now = 1800000000000, visibleCloses = 0, timerId = 0;
  const timers = new Map(), jobs = [], paints = [];
  const data = (used = 30, status = 'ready') => normalize({ subscription: { available: true, windows: [
    { windowDurationMins: 300, usedPercent: used, observedAt: now, resetsAt: now + 3600000 },
    { windowDurationMins: 10080, usedPercent: 40, observedAt: now, resetsAt: now + 86400000 },
  ] }, tokens: { total: 10, last5Hours: 5, complete: true } }, { status, now });
  const initial = data();
  const quota = { type: 'quota5h', tpl: '剩余 {quota_5h_remaining}' }, random = { type: 'random' }, image = { type: 'image', imgId: 'unchanged' };
  const randomRow = Object.freeze({ txt: 'the already selected phrase', line: { color: '#123456' } });
  const frame = { modules: [quota, random, image], rows: new Map([[quota, { txt: '剩余 70.0%', line: null }], [random, randomRow], [image, { txt: '', line: null }]]) };
  const box = {
    mode: 'subscription', Date: { now: () => now }, Promise, Map,
    accountMode: () => box.mode, subscriptionModule: type => type === 'quota5h' ? { token: 'quota_5h_remaining' } : undefined,
    window: { WhaleAccountView: { bubbleValues } }, state: {},
    bubbleScene: { kind: 'custom', ttlMs: 5000, deadline: now + 5000, subscriptionFrame: frame, subscriptionKey: JSON.stringify(bubbleValues(initial)) },
    bubbleSceneEpoch: 1, bubbleShown: true, bubbleTtlTimer: null, bubbleBuilding: false, bubbleSeqIdx: 2, bubbleRoundOn: true,
    bubbleClickRevision: 0, bubbleRandomActive: false, bubbleRandomLines: null, costBubbleActive: false,
    whaleSysQueue: [], whaleSysItem: null, whaleSysTimer: null,
    gifEl: { style: {} }, labelEl: { style: {} }, amountEl: { style: {} }, hintEl: { style: {} }, bubbleTarget: {},
    bubbleBox: { classList: { add() {}, remove() {} } }, menuBox: {},
    bindBubbleParts() {}, WhaleMoney: { applyLatestQuote() {}, refreshBindings() {} }, WhaleRendering: { presentFor() {} },
    whaleSysTick() {}, whaleSysSwapNext: () => false,
    bubbleRowsTo: (_target, modules, rows) => paints.push({ modules, rows }),
    setTimeout(fn, ms) { timers.set(++timerId, { fn, ms }); return timerId; }, clearTimeout: id => timers.delete(id),
    bubbleFrames: { front: {}, cancel() {}, close() { visibleCloses++; }, open(build, ready) {
      const job = {}; job.promise = new Promise(resolve => { job.resolve = resolve; }); jobs.push(job); build({}); ready(); return job.promise;
    } },
  };
  vm.createContext(box);
  vm.runInContext(['sceneOpen', 'bubbleClearAll', 'bubbleCloseVisual', 'armBubbleDeadline', 'bubbleAutoClose', 'hideBubble',
    'bubbleContentTokenMap', 'bubbleContentText', 'bubbleRenderModuleSnapshot', 'updateSubscriptionBubble'].map(productionFunction).join('\n'), box);
  return { box, initial, data, frame, quota, random, randomRow, image, jobs, paints, timers, closes: () => visibleCloses, advance: ms => { now += ms; } };
}

test('shared error replaces live quota with unknown without rerolling content or resetting the click sequence', async () => {
  const f = fixture(), deadline = f.box.bubbleScene.deadline;
  f.box.updateSubscriptionBubble(f.data(30, 'error'));
  assert.equal(f.closes(), 1, 'old percentages are removed before asynchronous image/layout preparation');
  assert.equal(f.paints[0].rows.get(f.quota).txt, '剩余 未知'); assert.equal(f.paints[0].rows.get(f.random), f.randomRow);
  assert.equal(f.paints[0].modules[2], f.image); assert.equal(f.box.bubbleSeqIdx, 2);
  f.advance(300); f.jobs[0].resolve(true); await flush(); assert.equal(f.box.bubbleScene.deadline, deadline);
});

test('ready changes use the existing frozen rows and preserve the absolute close deadline', async () => {
  const f = fixture(), deadline = f.box.bubbleScene.deadline;
  f.box.updateSubscriptionBubble(f.data(50)); assert.equal(f.closes(), 0); assert.equal(f.paints[0].rows.get(f.quota).txt, '剩余 50.0%');
  assert.equal(f.paints[0].rows.get(f.random), f.randomRow); f.advance(800); f.jobs[0].resolve(true); await flush();
  assert.equal(f.box.bubbleScene.deadline, deadline); assert.equal(f.box.bubbleSeqIdx, 2);
});
test('subscription data refresh preserves the active shared follow-up and its queue ownership flag', async () => {
  const f = fixture(), deadline = f.box.bubbleScene.deadline;
  f.box.bubbleScene.followUp = true;
  f.box.updateSubscriptionBubble(f.data(50)); f.jobs[0].resolve(true); await flush();
  assert.equal(f.box.bubbleScene.followUp, true); assert.equal(f.box.bubbleScene.deadline, deadline);
  assert.equal(f.box.bubbleSeqIdx, 2); assert.equal(f.box.bubbleRoundOn, true);
});

test('failed subscription redraw never restores the superseded quota scene', async () => {
  const f = fixture(); f.box.updateSubscriptionBubble(f.data(30, 'error')); f.jobs[0].resolve(false); await flush();
  assert.equal(f.box.bubbleShown, false); assert.equal(f.box.bubbleScene, null); assert.equal(f.closes(), 2);
});

test('loading, unchanged values, API scenes and system notices do not trigger subscription redraw', () => {
  const f = fixture(); f.box.updateSubscriptionBubble({ ...f.initial, status: 'loading' }); f.box.updateSubscriptionBubble(f.initial);
  f.box.mode = 'api'; f.box.updateSubscriptionBubble(f.data(50));
  f.box.mode = 'subscription'; f.box.bubbleScene.systemItem = { kind: 'cost' }; f.box.updateSubscriptionBubble(f.data(50));
  assert.equal(f.jobs.length, 0); assert.equal(f.closes(), 0);
});

test('an inherited deadline expires even while the updated image frame is pending', async () => {
  const f = fixture(); f.box.updateSubscriptionBubble(f.data(50)); const timer = [...f.timers.values()][0];
  assert.equal(timer.ms, 5000); f.advance(5001); timer.fn(); assert.equal(f.box.bubbleShown, false);
  f.jobs[0].resolve(true); await flush(); assert.equal(f.box.bubbleShown, false); assert.equal(f.box.bubbleScene, null);
});
