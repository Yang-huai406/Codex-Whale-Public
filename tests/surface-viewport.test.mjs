import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createSurfaceViewport } = require('../desktop/surface-viewport.cjs');
const { createSurfaceGuard } = require('../desktop/surface-guard.cjs');
const instance = 'viewport-test-instance', handle = '123';
const content = { width: 1586, height: 942 };
function fixture() {
  let time = 10000;
  const tracker = createSurfaceViewport({ instance, now: () => time });
  const packet = patch => ({ instance, handle, revision: 1, valid: true, dpi: 144, pixelWidth: 2379, pixelHeight: 1412, sampledAt: time, ...patch });
  return { tracker, packet, advance: ms => { time += ms; } };
}
test('a fresh native HWND/client/DPI observation is required; host and screen guesses grant nothing', () => {
  const f = fixture();
  assert.equal(f.tracker.sample(content, handle).viewport, null);
  assert.equal(f.tracker.observe({ dpi: 144, hostDpi: 144, scaleFactor: 1.5 }, handle), false);
  for (const patch of [{ instance: 'other' }, { handle: '456' }, { dpi: 0 }, { dpi: NaN }, { valid: false }]) {
    const candidate = fixture(); candidate.tracker.observe(candidate.packet(patch), handle);
    assert.equal(candidate.tracker.sample(content, handle).viewport, null);
  }
  f.tracker.observe(f.packet(), handle);
  assert.equal(f.tracker.sample(content, handle).viewport.nativeDpi, 144);
  assert.equal(f.tracker.sample(content, '456').viewport, null);
});
test('600 programmatic moves produce outer DIP resize events without changing the client proof', () => {
  const f = fixture(); f.tracker.observe(f.packet(), handle); f.tracker.sample(content, handle);
  const inverse = Math.fround(1 / 1.5), outer = x => Math.ceil(Math.fround((x + 2379) * inverse)) - Math.floor(Math.fround(x * inverse));
  let previous = outer(150), falseResizes = 0;
  for (let x = 151; x <= 750; x++) {
    const width = outer(x); if (width !== previous) falseResizes++;
    const state = f.tracker.sample({ ...content, x, y: 0, outerWidth: width }, handle);
    assert.equal(state.changed, false); assert.equal(state.viewport.width, 1586);
    previous = width;
  }
  assert.ok(falseResizes > 300);
});
test('DPI change without resize invalidates the old identity; a late healthy ACK cannot restore it', () => {
  const f = fixture(), failures = [];
  const guard = createSurfaceGuard({ instance, revoke: reason => failures.push(reason), retry() {} });
  f.tracker.observe(f.packet(), handle); const old = f.tracker.sample(content, handle);
  const request = guard.next([{ x: 20, y: 20, width: 100, height: 100 }], old.viewport, handle);
  const ack = { ...request, ok: true, dpi: 144, pixelWidth: 2379, pixelHeight: 1412, nativeViewportRevision: 1 };
  assert.equal(guard.accept(ack), true);
  // Client DIP dimensions intentionally stay identical across the DPI change.
  f.tracker.observe(f.packet({ revision: 2, dpi: 168, pixelWidth: 2775, pixelHeight: 1648 }), handle);
  const changed = f.tracker.sample(content, handle);
  assert.equal(changed.changed, true); assert.equal(changed.viewport.nativeDpi, 168);
  guard.reset('viewport-changed'); assert.equal(guard.accept(ack), false); assert.equal(guard.ready(), false);
  const fresh = guard.next(request.rects, changed.viewport, handle);
  assert.equal(guard.accept({ ...fresh, ok: true, dpi: 168, pixelWidth: 2775, pixelHeight: 1648, nativeViewportRevision: 2 }), true);
  assert.deepEqual(failures, ['viewport-changed']);
});
test('real content resize waits for matching native dimensions and gets a new revision', () => {
  const f = fixture(); f.tracker.observe(f.packet(), handle); f.tracker.sample(content, handle);
  const pending = f.tracker.sample({ width: 1200, height: 800 }, handle);
  assert.equal(pending.viewport, null); assert.equal(pending.changed, true);
  f.tracker.observe(f.packet({ revision: 2, pixelWidth: 1800, pixelHeight: 1200 }), handle);
  const state = f.tracker.sample({ width: 1200, height: 800 }, handle);
  assert.equal(state.changed, false); assert.equal(state.rawChanged, true); assert.equal(state.viewport.viewportRevision, 2);
});
test('175 percent legitimate quantization is accepted while materially wrong dimensions are not', () => {
  const f = fixture(); f.tracker.observe(f.packet({ dpi: 168, pixelWidth: 2797, pixelHeight: 1750 }), handle);
  assert.ok(f.tracker.sample({ width: 1599, height: 1000 }, handle).viewport);
  assert.equal(f.tracker.sample({ width: 1650, height: 1000 }, handle).viewport, null);
});
test('stale, contradictory, out-of-order and unknown native observations cannot bless a viewport', () => {
  const f = fixture(); f.tracker.observe(f.packet(), handle); f.tracker.sample(content, handle);
  f.advance(3001); assert.equal(f.tracker.sample(content, handle).viewport, null);
  assert.equal(f.tracker.observe(f.packet({ sampledAt: 10000 }), handle), false);
  assert.equal(f.tracker.observe(f.packet({ revision: 2 }), handle), true);
  assert.ok(f.tracker.sample(content, handle).viewport);
  assert.equal(f.tracker.observe(f.packet({ revision: 1, dpi: 96 }), handle), false);
  f.tracker.observe(f.packet({ revision: 2, dpi: 0 }), handle);
  assert.equal(f.tracker.sample(content, handle).viewport, null);
  f.tracker.observe(f.packet({ revision: 2 }), handle);
  assert.equal(f.tracker.sample(content, handle).viewport, null);
  f.tracker.observe(f.packet({ revision: 3 }), handle);
  assert.ok(f.tracker.sample(content, handle).viewport);
});
test('a successful ACK still requires the monitor to confirm the requested actual overlay DPI', () => {
  const f = fixture(); f.tracker.observe(f.packet(), handle);
  const failures = [], guard = createSurfaceGuard({ instance, revoke: reason => failures.push(reason), retry() {} });
  const request = guard.next([{ x: 20, y: 20, width: 100, height: 100 }], f.tracker.sample(content, handle).viewport, handle);
  assert.equal(guard.accept({ ...request, ok: true, dpi: 0, pixelWidth: 2379, pixelHeight: 1412, nativeViewportRevision: 1 }), false);
  assert.equal(guard.ready(), false); assert.deepEqual(failures, ['native-viewport-unverified']);
});

test('1646 to 1647 physical pixels refresh the raw ACK while 1098 DIP identity stays stable', () => {
  const f = fixture(), bounds = { width: 1098, height: 836 };
  f.tracker.observe(f.packet({ pixelWidth: 1646, pixelHeight: 1254 }), handle); f.tracker.sample(bounds, handle);
  f.advance(40);
  const native = f.packet({ revision: 2, pixelWidth: 1647, pixelHeight: 1254 });
  const report = { instance, handle, epoch: 1, sequence: 1, ...bounds, nativeDpi: 144,
    regionVerified: true, logicalVerified: true, sampledAt: native.sampledAt, observedViewportRevision: 2 };
  f.tracker.observe(native, handle, report);
  const state = f.tracker.sample(bounds, handle);
  assert.equal(state.changed, false); assert.equal(state.rawChanged, true);
  assert.equal(state.viewport.nativePixelWidth, 1647); assert.ok(state.boundedProof);
});

test('a region report from a different native measurement cannot retain raw geometry proof', () => {
  for (const patch of [{ sampledAt: 9999 }, { observedViewportRevision: 2 }, { regionVerified: false }]) {
    const f = fixture(), native = f.packet();
    f.tracker.observe(native, handle, { instance, handle, ...content, nativeDpi: 144,
      regionVerified: true, sampledAt: native.sampledAt, observedViewportRevision: 1, ...patch });
    assert.equal(f.tracker.sample(content, handle).boundedProof, null);
  }
});

test('a temporary unavailable client read keeps logical identity only with same-round complete region proof', () => {
  const f = fixture(); f.tracker.observe(f.packet(), handle); f.tracker.sample(content, handle); f.advance(40);
  const native = f.packet({ revision: 2, valid: false, pixelWidth: 0, pixelHeight: 0 });
  f.tracker.observe(native, handle, { instance, handle, ...content, nativeDpi: 144, regionVerified: true,
    logicalVerified: false, sampledAt: native.sampledAt, observedViewportRevision: 2 });
  const state = f.tracker.sample(content, handle);
  assert.equal(state.changed, false); assert.equal(state.rawChanged, true);
  assert.equal(state.viewport, null); assert.ok(state.boundedProof);
});
