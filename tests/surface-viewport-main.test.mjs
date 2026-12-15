import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createSurfaceViewport } = require('../desktop/surface-viewport.cjs');
const { createSurfaceGuard } = require('../desktop/surface-guard.cjs');
const { createVisibilityController } = require('../desktop/visibility.cjs');
const { syncNativeViewport } = require('../desktop/native-viewport.cjs');
const { validateWindowShape, EMPTY_SHAPE } = require('../desktop/window-shape.cjs');
const source = fs.readFileSync(new URL('../desktop/main.cjs', import.meta.url), 'utf8');
const slice = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));

function fixture() {
  let time = 10000, timerSerial = 0, hostSerial = 0;
  const timers = new Map(), events = [], handlers = new Map(), packets = [];
  const schedule = (fn, delay) => { const id = ++timerSerial; timers.set(id, { at: time + delay, fn }); return id; };
  const advance = async ms => {
    const end = time + ms;
    while (true) {
      const next = [...timers].filter(([, task]) => task.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      timers.delete(next[0]); time = next[1].at; await next[1].fn();
    }
    time = end;
  };
  const handle = '123', instance = 'main-viewport-test-instance';
  const state = { visible: false, content: { width: 1586, height: 942 }, outer: { x: 100, y: 80, width: 1586, height: 942 },
    native: { instance, handle, revision: 1, valid: true, dpi: 144, pixelWidth: 2379, pixelHeight: 1412 } };
  const box = { usesWindowShape: true, usesSurfaceGuard: true, fixture: true, quitting: false, isMac: false, isLinux: false, ignoreMouseOptions: { forward: false },
    rendererReady: true, modePending: false, desktopMode: 'follow-codex', manuallyHidden: false,
    hostSequence: -1, hostHeartbeat: time, lastHost: null, owner: '', appliedNativeSize: '', appliedBounds: '',
    windowShape: null, windowShapeError: null, deferredShape: null, inputEnabled: false, surfaceLastReport: '',
    recoveryAttempts: 0, surfaceInstance: instance, EMPTY_SHAPE, validateWindowShape, syncNativeViewport,
    diagnose() {}, invalidate() {}, sendCursor() {}, markStartup() {}, surfaceHandle: () => handle,
    visibilityRecorder: { sample() {} }, screen: {}, app: { quit() { assert.fail('fixture host stays alive'); } },
    createSurfaceGuard: options => createSurfaceGuard({ ...options, now: () => time }),
    surfaceViewport: createSurfaceViewport({ instance, now: () => time }),
  };
  box.window = {
    isDestroyed: () => false, isVisible: () => state.visible,
    getContentBounds: () => ({ ...state.content }), getBounds: () => ({ ...state.outer }),
    setShape() {}, setIgnoreMouseEvents() {},
    hide() { events.push({ at: time, visible: false }); state.visible = false; },
    showInactive() { events.push({ at: time, visible: true }); state.visible = true; },
    on(name, callback) { handlers.set(name, callback); },
    webContents: { isDestroyed: () => false, send(name) {
      if (name === 'whale-shape-request') schedule(() => box.applyWindowShape([{ x: 20, y: 20, width: 100, height: 100 }]), 16);
    } },
  };
  const host = (report = null) => {
    const viewport = { ...state.native, sampledAt: time };
    return { serial: ++hostSerial, hostAlive: true, visible: true, attached: true,
      hostPid: 10, window: '0', widgetVisible: true, nativeFollowing: true, mode: 'follow-codex',
      surfaceBatch: { generation: hostSerial, heartbeat: time, viewport,
        report: report ? { ...report, sampledAt: time, observedViewportRevision: viewport.revision } : null } };
  };
  const ack = request => ({ ...request, ok: true, revocations: 0, dpi: request.nativeDpi,
    regionVerified: true, logicalVerified: true,
    pixelWidth: request.nativePixelWidth, pixelHeight: request.nativePixelHeight, nativeViewportRevision: request.viewportRevision });
  box.publishSurface = request => { packets.push(request); schedule(() => box.setHost(host(ack(request))), 120); };
  box.visibilityController = createVisibilityController({ getWindow: () => box.window,
    getState: () => ({ ready: box.rendererReady && box.surfaceGuard?.ready(), host: box.lastHost, fixture: true }),
    now: () => time, schedule, cancel: id => timers.delete(id) });
  box.visibility = () => box.visibilityController.update();
  vm.createContext(box);
  const guardFactory = slice('const surfaceGuard = createSurfaceGuard(', '\nconst pendingCommands').replace('const surfaceGuard =', 'globalThis.surfaceGuard =');
  vm.runInContext(guardFactory + '\n' + slice('function syncSurfaceViewport()', '\nfunction publishSurface(') + '\n' +
    slice('function applyWindowShape(', '\nfunction setKeyboardFocus(') + '\n' +
    slice('async function setHost(', '\nif (!lock)') + '\n' +
    slice("    window.on('resize',", "    window.webContents.on('did-start-loading'"), box);
  return { box, state, events, packets, host, ack, advance, resize: () => handlers.get('resize')() };
}

test('real main callbacks keep healthy proof through a storm of false resize events and delayed ACKs', async () => {
  const f = fixture();
  await f.box.setHost(f.host()); await f.advance(400);
  assert.equal(f.state.visible, true); assert.equal(f.box.surfaceGuard.ready(), true);
  const epoch = f.box.surfaceGuard.snapshot().epoch, start = f.events.length, requests = f.packets.length;
  for (let index = 0; index < 100; index++) {
    f.state.outer.x++; f.state.outer.width = index % 2 ? 1586 : 1587;
    f.resize(); await f.advance(20);
  }
  assert.equal(f.box.surfaceGuard.snapshot().epoch, epoch);
  assert.equal(f.packets.length, requests, 'false resize must not restart a pending native request');
  assert.equal(f.events.slice(start).filter(event => !event.visible).length, 0);
  assert.equal(f.state.visible, true);
});

test('the real host callback processes actual overlay DPI changes even without a resize event', async () => {
  const f = fixture(); await f.box.setHost(f.host()); await f.advance(400);
  const previous = f.packets.at(-1), epoch = f.box.surfaceGuard.snapshot().epoch;
  f.state.native = { ...f.state.native, revision: 2, dpi: 168, pixelWidth: 2775, pixelHeight: 1648 };
  await f.box.setHost(f.host());
  assert.ok(f.box.surfaceGuard.snapshot().epoch > epoch); assert.equal(f.state.visible, false);
  await f.box.setHost(f.host(f.ack(previous)));
  assert.equal(f.state.visible, false, 'the old DPI ACK must not reopen the window');
  await f.advance(250);
  assert.equal(f.state.visible, true); assert.equal(f.box.surfaceGuard.ready(), true);
  assert.equal(f.packets.at(-1).nativeDpi, 168);
});

test('real resize and loss of native DPI still revoke main visibility until fresh proof', async () => {
  const f = fixture(); await f.box.setHost(f.host()); await f.advance(400);
  f.state.content = { width: 1200, height: 800 }; f.resize();
  assert.equal(f.state.visible, false);
  f.state.native = { ...f.state.native, revision: 2, pixelWidth: 1800, pixelHeight: 1200 };
  await f.box.setHost(f.host()); await f.advance(250); assert.equal(f.state.visible, true);
  f.state.native = { ...f.state.native, revision: 3, valid: false, dpi: 0 };
  await f.box.setHost(f.host()); assert.equal(f.state.visible, false);
  await f.advance(500); assert.equal(f.state.visible, false);
  f.state.native = { ...f.state.native, revision: 4, valid: true, dpi: 144 };
  await f.box.setHost(f.host()); await f.advance(250); assert.equal(f.state.visible, true);
});

test('real main raw pixel refreshes keep the verified window visible through delayed ACKs', async () => {
  const f = fixture(); f.state.content = { width: 1098, height: 836 };
  f.state.native = { ...f.state.native, pixelWidth: 1646, pixelHeight: 1254 };
  await f.box.setHost(f.host()); await f.advance(400);
  const epoch = f.box.surfaceGuard.snapshot().epoch, begin = f.events.length;
  for (let index = 0; index < 30; index++) {
    const previous = f.packets.at(-1);
    f.state.native = { ...f.state.native, revision: index + 2, pixelWidth: index % 2 ? 1646 : 1647 };
    await f.box.setHost(f.host({ ...f.ack(previous), ok: false, geometryPending: true, reason: 'native-geometry-pending' }));
    await f.advance(40); f.box.surfaceGuard.tick(); assert.equal(f.state.visible, true);
  }
  await f.advance(250); assert.equal(f.box.surfaceGuard.snapshot().epoch, epoch);
  assert.equal(f.events.slice(begin).filter(event => !event.visible).length, 0);
});

test('real main short invalid native reads retain only the previously verified bounded surface', async () => {
  const f = fixture(); await f.box.setHost(f.host()); await f.advance(400);
  const previous = f.packets.at(-1), epoch = f.box.surfaceGuard.snapshot().epoch, begin = f.events.length;
  f.state.native = { ...f.state.native, revision: 2, valid: false, pixelWidth: 0, pixelHeight: 0 };
  await f.box.setHost(f.host({ ...f.ack(previous), ok: false, geometryPending: true, logicalVerified: false }));
  await f.advance(80); f.box.surfaceGuard.tick(); assert.equal(f.state.visible, true);
  f.state.native = { ...f.state.native, revision: 3, valid: true, pixelWidth: 2379, pixelHeight: 1412 };
  await f.box.setHost(f.host({ ...f.ack(previous), ok: false, geometryPending: true }));
  await f.advance(250); f.box.surfaceGuard.tick(); assert.equal(f.state.visible, true);
  assert.equal(f.box.surfaceGuard.snapshot().epoch, epoch); assert.equal(f.events.slice(begin).filter(event => !event.visible).length, 0);
});

test('real main rejects a split-generation success instead of granting raw viewport retention', async () => {
  const f = fixture(); await f.box.setHost(f.host()); await f.advance(400);
  const previous = f.packets.at(-1);
  f.state.native = { ...f.state.native, revision: 2, pixelWidth: 2378 };
  const split = f.host(f.ack(previous)); split.surfaceBatch.report.observedViewportRevision = 1;
  await f.box.setHost(split); assert.equal(f.state.visible, false); assert.equal(f.box.surfaceGuard.ready(), false);
  await f.box.setHost(f.host(f.ack(previous))); assert.equal(f.state.visible, false);
});

test('fresh complete native proof keeps settled raw geometry safe even when animation outruns exact ACKs', async () => {
  const f = fixture(); await f.box.setHost(f.host()); await f.advance(400);
  const previous = f.packets.at(-1), epoch = f.box.surfaceGuard.snapshot().epoch, begin = f.events.length;
  f.box.publishSurface = request => f.packets.push(request);
  f.state.native = { ...f.state.native, revision: 2, pixelWidth: 2378 };
  await f.box.setHost(f.host({ ...f.ack(previous), ok: false, geometryPending: true }));
  for (let index = 0; index < 120; index++) {
    const nativeRequest = f.packets.at(-1);
    f.box.applyWindowShape([{ x: 20, y: 20, width: 100, height: 100 }]);
    await f.box.setHost(f.host(f.ack(nativeRequest)));
    await f.advance(40); f.box.surfaceGuard.tick(); assert.equal(f.state.visible, true);
  }
  assert.equal(f.box.surfaceGuard.snapshot().epoch, epoch);
  assert.equal(f.events.slice(begin).filter(event => !event.visible).length, 0);
});
