import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ui = name => fs.readFileSync(new URL('../desktop/ui/' + name, import.meta.url), 'utf8');
const widget = fs.readFileSync(new URL('../assets/whale-widget.js', import.meta.url), 'utf8');
const first = widget.indexOf('    function feedback(event) {');
const interactionFunctions = widget.slice(first, widget.indexOf('    function pressDown() {', first));

// Classic playback defaults to zero minimum. Separate cases below exercise
// deliberately enabled protection and all cancellation boundaries.
function fixture({ duration = .6, releaseDuration = duration, deferred = false, sample = () => 1, minPlayMs = 0, emptyRelease = false, missingRelease = false, savedSettings } = {}) {
  let now = 0, idle, contexts = 0, context, nextTimer = 0;
  const nodes = [], requests = [], documentEvents = {}, windowEvents = {}, timers = new Map(), elements = [];
  const storage = { value: savedSettings === undefined ? JSON.stringify({ minPlayMs }) : savedSettings };
  // Sample the actual scheduled envelope, including the history before a
  // cancelled ramp. This permits offline continuity checks without audio output.
  class Param {
    value = 0; events = []; revisions = [];
    setValueAtTime(value, at) { this.events.push({ kind: 'set', value, at }); }
    linearRampToValueAtTime(value, at) { this.events.push({ kind: 'linear', value, at }); }
    exponentialRampToValueAtTime(value, at) { this.events.push({ kind: 'exp', value, at }); }
    cancelScheduledValues(at) { this.revisions.push({ at, events: this.events.slice() }); this.events = this.events.filter(e => e.at < at); }
    at(at) {
      const snapshot = this.revisions.find(r => at < r.at);
      const events = (snapshot ? snapshot.events : this.events).slice().sort((a, b) => a.at - b.at);
      let last = { at: 0, value: this.value };
      for (const event of events) {
        if (at < event.at) {
          if (event.kind === 'linear') return last.value + (event.value - last.value) * (at - last.at) / (event.at - last.at);
          if (event.kind === 'exp' && last.value > 0) return last.value * (event.value / last.value) ** ((at - last.at) / (event.at - last.at));
          return last.value;
        }
        last = event;
      }
      return last.value;
    }
  }
  class AudioContext {
    state = 'running'; destination = {};
    constructor() { contexts++; context = this; }
    get currentTime() { return now; }
    resume() { this.state = 'running'; return Promise.resolve(); }
    suspend() { this.state = 'suspended'; return Promise.resolve(); }
    close() { this.state = 'closed'; return Promise.resolve(); }
    decodeAudioData(url) { return Promise.resolve({ duration: url.includes('release') ? releaseDuration : duration, url }); }
    createGain() { return { gain: new Param(), connect() {}, disconnect() { this.disconnectedAt = now; } }; }
    createBufferSource() {
      const node = {
        stopCalls: [], frequency: new Param(), connect(gain) { this.gain = gain; }, disconnect() { this.disconnectedAt = now; },
        start(at) { this.startAt = at; }, stop(at = now) { this.stopAt = at; this.stopCalls.push(at); },
      };
      nodes.push(node); return node;
    }
    createOscillator() { return this.createBufferSource(); }
  }
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.listeners = {}; this.attributes = {}; elements.push(this); }
    append(...items) { this.children.push(...items); if (this.tag === 'body') for (const e of items) e.isConnected = true; }
    add(item) { this.children.push(item); }
    setAttribute(name, value) { this.attributes[name] = value; }
    addEventListener(name, listener) { this.listeners[name] = listener; }
    showModal() { this.open = true; }
    close() { this.open = false; this.listeners.close?.(); }
    remove() { this.isConnected = false; }
  }
  const sandbox = {
    AudioContext, performance: { now: () => now * 1000 },
    setTimeout(fn, milliseconds) { if (milliseconds === 60000) idle = fn; const id = ++nextTimer; timers.set(id, { at: now + milliseconds / 1000, fn }); return id; },
    clearTimeout(id) { timers.delete(id); },
    window: { addEventListener: (name, fn) => { windowEvents[name] = fn; } },
    document: { hidden: false, body: new Element('body'), createElement: name => new Element(name), addEventListener: (name, fn) => { documentEvents[name] = fn; } },
    Option: function (label, value) { this.label = label; this.value = value; },
    localStorage: { getItem: () => storage.value, setItem: (_key, value) => { storage.value = value; } },
    fetch: url => new Promise(resolve => { const request = { url, resolve: () => resolve({ ok: !(missingRelease && url.includes('release')), arrayBuffer: async () => url }) }; requests.push(request); if (!deferred) request.resolve(); }),
    soundSet: 'duck', soundVol: .5, soundOn: true, releasePlayed: false, pressAudio: null, releaseAudio: null,
    audioGroupSlotEmpty: (_set, event) => emptyRelease && event === 'release',
  };
  vm.createContext(sandbox);
  for (const code of [ui('audio-engine.js'), ui('preferences-v3.js'), interactionFunctions]) vm.runInContext(code, sandbox);
  const endAt = node => Math.min(node.stopAt ?? Infinity, node.startAt + (node.buffer?.duration ?? Infinity));
  const setTime = time => { now = time; for (const node of nodes) if (!node.ended && endAt(node) <= now) { node.ended = true; node.onended?.(); } };
  const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
  return {
    api: sandbox.window.WhaleAudio, feedback: sandbox.window.WhaleFeedback, sandbox, nodes, requests, elements, storage,
    contexts: () => contexts, context: () => context, idle: () => idle(),
    setTime, flush,
    async advance(time, late = false) {
      for (let i = 0; ; i++) {
        assert.ok(i < 10000, 'timer loop must be bounded');
        const entry = [...timers].filter(([, t]) => t.at <= time + 1e-10).sort((a, b) => a[1].at - b[1].at)[0];
        if (!entry) break;
        setTime(late ? time : entry[1].at); timers.delete(entry[0]); entry[1].fn(); await flush();
      }
      setTime(time); await flush();
    },
    press() { sandbox.playPress(); }, release() { sandbox.playRelease(); },
    hidden() { sandbox.document.hidden = true; documentEvents.visibilitychange(); },
    cancelPointer() { documentEvents.pointercancel(); }, blur() { windowEvents.blur(); },
    unload() { windowEvents.beforeunload(); },
    liveAt: at => nodes.filter(n => n.startAt <= at && endAt(n) > at && (n.disconnectedAt ?? Infinity) > at),
    output(at) { return nodes.reduce((sum, n) => sum + (n.startAt <= at && endAt(n) > at && (n.disconnectedAt ?? Infinity) > at ? n.gain.gain.at(at) * sample(at - n.startAt, n.buffer?.url) : 0), 0); },
  };
}

test('classic default: actual widget press/release crossfades nonzero samples in 8 ms with prompt release', async () => {
  const f = fixture({ duration: 20 });
  f.press(); await f.flush(); f.setTime(.04); f.release(); await f.flush();
  assert.equal(f.nodes.length, 2);
  assert.equal(f.nodes[0].stopAt, .048);
  assert.equal(f.nodes[1].startAt, .04);
  // A constant nonzero input exposes hard cuts independently of sample phase.
  for (let i = 0; i < 384; i++) assert.ok(Math.abs(f.output(.04 + i / 48000) - .4) < 1e-9);
  f.setTime(.048); assert.equal(f.liveAt(.048).length, 1);
});

test('real press/release call chain is bounded at 1, 5, 10, 20 and 100 clicks/second with no queued replay', async () => {
  for (const rate of [1, 5, 10, 20, 100]) {
    const f = fixture(), count = rate * 2;
    for (let click = 0; click < count; click++) {
      f.setTime(click / rate); f.press(); await f.flush();
      f.setTime((click + .4) / rate); f.release(); await f.flush();
      assert.ok(f.liveAt((click + .4) / rate).length <= 3);
    }
    const started = f.nodes.length;
    assert.ok(started <= 46, `${rate} Hz started ${started} voices in two seconds`);
    if (rate <= 10) assert.equal(started, count * 2);
    else assert.ok(started < count * 2);
    f.setTime(3); await f.flush();
    assert.equal(f.nodes.length, started); assert.equal(f.liveAt(3).length, 0);
    // Same-sign full-scale samples stay within the selected event/master gain.
    for (let at = 0; at < 2.7; at += 1 / 48000) assert.ok(f.output(at) <= .40000001);
  }
});

test('a merged press/release pair keeps the existing release tail, while a later long press is interruptible', async () => {
  const f = fixture({ duration: 20 });
  f.press(); await f.flush(); f.setTime(.03); f.release(); await f.flush();
  f.setTime(.05); f.press(); await f.flush(); f.setTime(.07); f.release(); await f.flush();
  assert.equal(f.nodes.length, 2); assert.equal(f.nodes[1].stopAt, undefined);
  f.setTime(.2); f.press(); await f.flush(); f.setTime(3); f.release(); await f.flush();
  assert.equal(f.nodes.length, 4); assert.equal(f.nodes[2].stopAt, 3.008); assert.equal(f.nodes[3].startAt, 3);
});

test('release-only and legacy direct gesture callers also have a bounded restart rate', async () => {
  for (const event of ['release', undefined]) {
    const f = fixture();
    for (let i = 0; i < 100; i++) { f.setTime(i / 100); await f.api.play({ channel: 'gesture', event, url: '/same' }); }
    assert.ok(f.nodes.length <= 12); assert.ok(f.liveAt(.99).length <= 2);
  }
});

test('a duplicate down never swallows the real release of a held custom clip', async () => {
  const f = fixture({ duration: 20 });
  await f.api.play({ channel: 'gesture', event: 'press', url: '/held', minPlayMs: 0 });
  f.setTime(.01); await f.api.play({ channel: 'gesture', event: 'press', url: '/held' });
  f.setTime(.02); await f.api.play({ channel: 'gesture', event: 'release', url: '/up' });
  assert.equal(f.nodes.length, 2); assert.equal(f.nodes[0].stopAt, .028); assert.equal(f.nodes[1].startAt, .02);
});

test('a fresh release wins cold-cache races; obsolete or delayed sounds never replay', async () => {
  const f = fixture({ deferred: true });
  f.press(); await f.flush(); f.setTime(.04); f.release(); await f.flush();
  f.requests.find(r => r.url.includes('release')).resolve(); await f.flush();
  f.requests.find(r => r.url.includes('press')).resolve(); await f.flush();
  assert.equal(f.nodes.length, 1); assert.match(f.nodes[0].buffer.url, /release/);
  const delayed = fixture({ deferred: true });
  delayed.press(); await delayed.flush(); delayed.setTime(.3);
  delayed.requests[0].resolve(); await delayed.flush(); assert.equal(delayed.nodes.length, 0);
  const cancelled = fixture({ deferred: true });
  cancelled.press(); await cancelled.flush(); cancelled.api.stop('gesture');
  cancelled.requests[0].resolve(); await cancelled.flush(); assert.equal(cancelled.nodes.length, 0);
});

test('mute, hiding and shutdown stop active and fading voices and reset the interaction gate', async () => {
  for (const stop of [f => f.api.play({ channel: 'gesture', event: 'press', volume: 0 }), f => f.hidden(), f => f.unload(), f => f.idle()]) {
    const f = fixture();
    f.press(); await f.flush(); f.setTime(.04); f.release(); await f.flush();
    f.setTime(.044); await stop(f); assert.equal(f.liveAt(.044).length, 0);
    assert.ok(f.nodes.every(n => n.disconnectedAt !== undefined));
  }
  const f = fixture(); await f.api.play({ channel: 'gesture', volume: 0 });
  assert.equal(f.contexts(), 0); assert.equal(f.requests.length, 0);
  f.press(); await f.flush(); f.api.stop('gesture'); f.setTime(.01); f.press(); await f.flush(); assert.equal(f.nodes.length, 2);
});

test('late decode from a closed context cannot fill or remove a replacement cache request', async () => {
  const f = fixture({ deferred: true });
  const before = f.api.warm('/same'); await f.flush(); f.idle();
  const after = f.api.warm('/same'); await f.flush();
  f.requests[0].resolve(); await before;
  const joined = f.api.warm('/same'); await f.flush(); assert.equal(f.requests.length, 2);
  f.requests[1].resolve(); await Promise.all([after, joined]); assert.equal(f.contexts(), 2);
});

test('notification groups and repeated previews remain complete and independent of gesture coalescing', async () => {
  const f = fixture({ duration: .3 });
  await f.api.play({ channel: 'notice', urls: ['/first', '/second'], volume: .3 });
  const notice = f.nodes.slice();
  f.press(); await f.flush(); f.setTime(.01); f.release(); await f.flush();
  f.feedback.play('press', '/preview', 1, undefined, true); await f.flush();
  f.feedback.play('press', '/preview', 1, undefined, true); await f.flush();
  assert.deepEqual(notice.map(n => n.startAt), [0, .3]); assert.ok(notice.every(n => n.stopAt === undefined));
  assert.equal(f.nodes.filter(n => n.buffer?.url === '/preview').length, 2);
  f.api.stop('gesture'); assert.ok(notice.every(n => n.stopAt === undefined));
});

test('a retargeted fade and short clips stay continuous, including procedural presets', async () => {
  const f = fixture();
  f.press(); await f.flush(); f.setTime(.1); f.release(); await f.flush();
  f.setTime(.104); f.press(); await f.flush();
  assert.ok(f.liveAt(.104).length <= 3);
  for (let i = 0; i < 384; i++) assert.ok(Math.abs(f.output(.104 + i / 48000) - .4) < 1e-9);
  const short = fixture({ duration: .004 });
  short.press(); await short.flush(); short.setTime(.001); short.release(); await short.flush();
  assert.ok(Math.abs(short.nodes[0].gain.gain.at(.001) - .2) < 1e-9);
  const tones = fixture();
  await tones.api.play({ channel: 'gesture', event: 'press', preset: 'pearl', minPlayMs: 0 });
  tones.setTime(.03); await tones.api.play({ channel: 'gesture', event: 'release', preset: 'glass' });
  assert.equal(tones.nodes.length, 4); assert.ok(tones.nodes.slice(0, 2).every(n => n.stopAt === .038));
});

test('the production default has no forced hold even when the old settings contain no minimum field', async () => {
  const f = fixture({ duration: 1, savedSettings: null });
  f.press(); await f.flush(); await f.advance(.1); f.release(); await f.flush();
  assert.equal(f.nodes.length, 2);
  assert.equal(f.nodes[1].startAt, .1); assert.ok(Math.abs(f.nodes[0].stopAt - .108) < 1e-9);
});

test('saved opt-in values remain supported while missing or invalid inputs use the zero-hold default', async () => {
  for (const [input, minimum] of [[0, 0], ['0', 0], [180, 180], [400, 400], [600, 600], [999, 600], [-1, 0], ['bad', 0], [null, 0], [true, 0], ['', 0]]) {
    const f = fixture({ duration: 1, minPlayMs: input });
    f.press(); await f.flush(); await f.advance(.1); f.release(); await f.flush();
    await f.advance(.7);
    assert.equal(f.nodes.length, 2, String(input));
    assert.ok(Math.abs(f.nodes[1].startAt - Math.max(.1, minimum / 1000)) < 1e-9, String(input));
  }
});

test('short clips end naturally, long holds release immediately, and release tails never delay the next press', async () => {
  const short = fixture({ duration: .06, minPlayMs: 600 });
  short.press(); await short.flush(); await short.advance(.03); short.release(); await short.flush();
  await short.advance(.06); assert.equal(short.nodes[1].startAt, .06);
  assert.equal(short.nodes[0].stopAt, undefined);
  const long = fixture({ duration: 20, minPlayMs: 600 });
  long.press(); await long.flush(); await long.advance(1); long.release(); await long.flush();
  assert.equal(long.nodes[1].startAt, 1); assert.equal(long.nodes[0].stopAt, 1.008);
  await long.advance(1.04); long.press(); await long.flush();
  assert.equal(long.nodes[2].startAt, 1.04); assert.equal(long.nodes[1].stopAt, 1.048);
});

test('a merged new down invalidates a pending old release; its own release still ends the protected sound', async () => {
  const f = fixture({ duration: 20, minPlayMs: 180 });
  f.press(); await f.flush(); await f.advance(.04); f.release(); await f.flush();
  await f.advance(.05); f.press(); await f.flush(); await f.advance(.3);
  assert.equal(f.nodes.length, 1); assert.equal(f.nodes[0].stopAt, undefined);
  f.release(); await f.flush();
  assert.equal(f.nodes.length, 2); assert.equal(f.nodes[1].startAt, .3); assert.ok(Math.abs(f.nodes[0].stopAt - .308) < 1e-9);
});

test('empty releases, muted releases, explicit stop and gesture cancellation cannot latch a long press', async () => {
  for (const action of ['empty', 'muted', 'stop', 'pointercancel', 'blur']) {
    const f = fixture({ duration: 20, minPlayMs: 600, emptyRelease: action === 'empty' });
    f.press(); await f.flush(); await f.advance(.1);
    if (action === 'muted') f.sandbox.soundOn = false;
    if (action === 'stop') f.api.stop('gesture');
    else {
      if (action === 'pointercancel') f.cancelPointer();
      if (action === 'blur') f.blur();
      f.release();
    }
    await f.flush(); await f.advance(1);
    assert.equal(f.nodes.length, 1, action); assert.equal(f.nodes[0].stopAt, .1, action);
  }
});

test('a missing or stalled replacement has a finite 250 ms decode/resume budget and cannot resurrect later', async () => {
  const missing = fixture({ duration: 20, minPlayMs: 600, missingRelease: true });
  missing.press(); await missing.flush(); await missing.advance(.1); missing.release(); await missing.flush();
  assert.equal(missing.nodes.length, 1); assert.ok(Math.abs(missing.nodes[0].stopAt - .108) < 1e-9);
  for (const stage of ['decode', 'resume']) {
    const f = fixture({ duration: 20, minPlayMs: 600, deferred: stage === 'decode' });
    f.press(); await f.flush(); if (stage === 'decode') { f.requests[0].resolve(); await f.flush(); }
    let resume;
    if (stage === 'resume') f.context().resume = () => new Promise(resolve => { resume = resolve; });
    await f.advance(.1); f.release(); await f.flush();
    await f.advance(.349); assert.equal(f.nodes[0].stopAt, undefined);
    await f.advance(.35); assert.ok(Math.abs(f.nodes[0].stopAt - .358) < 1e-9, stage);
    if (stage === 'decode') f.requests.find(r => r.url.includes('release')).resolve(); else resume();
    await f.flush(); await f.advance(1); assert.equal(f.nodes.length, 1, stage);
  }
});

test('a replacement decodes before fading the current voice, then honors the remaining press minimum', async () => {
  const f = fixture({ duration: 1, minPlayMs: 180, deferred: true });
  f.press(); await f.flush(); f.requests[0].resolve(); await f.flush();
  await f.advance(.1); f.release(); await f.flush(); await f.advance(.15);
  assert.equal(f.nodes[0].stopAt, undefined);
  f.requests.find(r => r.url.includes('release')).resolve(); await f.flush();
  await f.advance(.179); assert.equal(f.nodes[0].stopAt, undefined);
  await f.advance(.18); assert.equal(f.nodes[1].startAt, .18);
});

test('a legal 600 ms hold survives the decode age check, but a late hold timer discards obsolete audio', async () => {
  const legal = fixture({ duration: 20, minPlayMs: 600 });
  legal.press(); await legal.flush(); await legal.advance(.1); legal.release(); await legal.flush();
  await legal.advance(.6); assert.equal(legal.nodes[1].startAt, .6);
  const late = fixture({ duration: 20, minPlayMs: 180 });
  late.press(); await late.flush(); await late.advance(.1); late.release(); await late.flush();
  await late.advance(1, true); assert.equal(late.nodes.length, 1); assert.equal(late.nodes[0].stopAt, 1.008);
  await late.advance(2); assert.equal(late.nodes.length, 1);
});

test('opt-in protection stays bounded during bursts and does not build a replay queue', async () => {
  for (const rate of [5, 10, 20, 100]) {
    const f = fixture({ minPlayMs: 180 }), count = rate * 2;
    for (let i = 0; i < count; i++) {
      await f.advance(i / rate); f.press(); await f.flush();
      await f.advance((i + .4) / rate); f.release(); await f.flush();
      assert.ok(f.liveAt((i + .4) / rate).length <= 3);
    }
    await f.advance(2.3); const started = f.nodes.length;
    assert.ok(started <= count * 2, String(rate));
    if (rate >= 10) assert.ok(started < count * 2, String(rate));
    await f.advance(3); assert.equal(f.nodes.length, started); assert.equal(f.liveAt(3).length, 0);
  }
});

test('click-preview release timers and protected waits obey stop, hide, close, blur and replacement', async () => {
  for (const when of [.05, .12]) for (const action of ['stop-all', 'stop-gesture', 'stop-preview', 'hide', 'close', 'blur']) {
    const f = fixture({ duration: 20, minPlayMs: 180 }); f.feedback.open();
    f.elements.find(e => e.textContent === '试听点按').onclick(); await f.flush(); await f.advance(when);
    if (action === 'stop-all') f.api.stop();
    else if (action === 'stop-gesture') f.api.stop('gesture');
    else if (action === 'stop-preview') f.api.stop('preview');
    else if (action === 'hide') f.hidden();
    else if (action === 'blur') f.blur();
    else f.elements.find(e => e.tag === 'dialog').close();
    await f.flush(); await f.advance(1);
    assert.equal(f.nodes.length, 1, action + when); assert.equal(f.nodes[0].stopAt, when, action + when);
  }
  const f = fixture({ minPlayMs: 180 }); f.feedback.open();
  const preview = f.elements.find(e => e.textContent === '试听点按');
  preview.onclick(); await f.flush(); await f.advance(.04); preview.onclick(); await f.flush();
  await f.advance(.219); assert.equal(f.nodes.length, 2);
  await f.advance(.22); assert.equal(f.nodes.length, 3); assert.ok(Math.abs(f.nodes[2].startAt - .22) < 1e-9);
});

test('hidden playback requests and tardy preview timers cannot reopen audio output', async () => {
  const hidden = fixture(); hidden.hidden();
  await hidden.api.play({ channel: 'gesture', event: 'press', url: '/press' });
  hidden.api.previewClick({ press: { url: '/press' }, release: { url: '/release' } });
  await hidden.advance(1); assert.equal(hidden.contexts(), 0); assert.equal(hidden.requests.length, 0);
  const late = fixture({ duration: 20, minPlayMs: 180 }); late.feedback.open();
  late.elements.find(e => e.textContent === '试听点按').onclick(); await late.flush();
  await late.advance(.5, true); assert.equal(late.nodes.length, 1); assert.equal(late.nodes[0].stopAt, .5);
});

test('settings preview uses the draft; cancel preserves saved values, while save and reload keep a legal zero', async () => {
  const f = fixture({ duration: 1, minPlayMs: 180 }); const before = f.storage.value; f.feedback.open();
  const slider = f.elements.find(e => e.attributes['aria-label'] === '按下音效最短播放时间');
  slider.value = '400'; slider.oninput(); f.elements.find(e => e.textContent === '试听点按').onclick(); await f.flush();
  await f.advance(.399); assert.equal(f.nodes.length, 1); assert.equal(f.storage.value, before);
  await f.advance(.4); assert.equal(f.nodes[1].startAt, .4);
  f.elements.find(e => e.textContent === '取消').onclick(); assert.equal(f.storage.value, before);
  const save = fixture({ minPlayMs: 180 }); save.feedback.open();
  const control = save.elements.find(e => e.attributes['aria-label'] === '按下音效最短播放时间'); control.value = '0'; control.oninput();
  save.elements.find(e => e.textContent === '保存').onclick(); assert.equal(JSON.parse(save.storage.value).minPlayMs, 0);
  const reload = fixture({ savedSettings: save.storage.value }); reload.feedback.open();
  assert.equal(reload.elements.find(e => e.attributes['aria-label'] === '按下音效最短播放时间').value, 0);
});

test('closing interaction preview does not stop the independent complete notification sequence', async () => {
  const f = fixture({ duration: 1, minPlayMs: 180 });
  await f.api.play({ channel: 'notice', urls: ['/notice-press', '/notice-release'] }); const notice = f.nodes.slice();
  f.feedback.open(); f.elements.find(e => e.textContent === '试听点按').onclick(); await f.flush();
  await f.advance(.12); f.elements.find(e => e.tag === 'dialog').close(); await f.advance(.5);
  assert.ok(notice.every(n => n.stopAt === undefined)); assert.equal(f.nodes.length, 3);
});
