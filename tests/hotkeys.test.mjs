import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { defaultConfig, normalizeAccelerator, createHotkeyController } = createRequire(import.meta.url)('../desktop/hotkeys.cjs');
function fixture(options = {}) {
  const registered = new Set(), writes = [], calls = []; let failWrite = false;
  const globalShortcut = { register(key) { calls.push(['register', key]); if (options.conflict === key) return false; registered.add(key); return true; }, unregister(key) { calls.push(['unregister', key]); registered.delete(key); } };
  const controller = createHotkeyController({ globalShortcut, toggle() {}, platform: options.platform || 'win32', read: options.read || (() => defaultConfig(options.platform || 'win32')), write(config) { if (failWrite) throw Error('disk'); writes.push({ ...config }); } });
  return { controller, registered, writes, calls, failWrites: () => { failWrite = true; } };
}
test('defaults and aliases keep familiar Windows and Mac shortcuts', () => {
  assert.equal(defaultConfig('win32').accelerator, 'Control+Alt+W'); assert.equal(defaultConfig('darwin').accelerator, 'Command+Option+W');
  assert.equal(normalizeAccelerator(' shift + ctrl + w ', 'win32'), 'Control+Shift+W'); assert.equal(normalizeAccelerator('F8'), 'F8');
  for (const input of ['Control+Ctrl+W', 'Alt+Option+W', 'Ctrl++W', 'Ctrl+W+A', 'A', 'Unknown+W', 'F25']) assert.throws(() => normalizeAccelerator(input));
});
test('initialization does not write settings and reports registration conflict', () => {
  const f = fixture({ conflict: 'Control+Alt+W' }); const value = f.controller.initialize();
  assert.equal(value.registered, false); assert.match(value.error, /占用/); assert.equal(f.writes.length, 0);
});
test('startup conflict keeps the saved custom key visible without overwriting it', () => {
  const f = fixture({ conflict: 'F8', read: () => ({ version: 1, enabled: true, accelerator: 'F8' }) });
  const value = f.controller.initialize();
  assert.equal(value.registered, false); assert.match(value.error, /占用/);
  assert.equal(value.config.accelerator, 'F8'); assert.equal(value.config.enabled, true); assert.equal(f.writes.length, 0);
});
test('successful replacement registers new key before saving and releasing old key', () => {
  const f = fixture(); f.controller.initialize(); const result = f.controller.set({ enabled: true, accelerator: 'Ctrl+Shift+Y' });
  assert.equal(result.ok, true); assert.deepEqual([...f.registered], ['Control+Shift+Y']); assert.equal(f.writes[0].accelerator, 'Control+Shift+Y');
  assert.deepEqual(f.calls.slice(-2), [['register', 'Control+Shift+Y'], ['unregister', 'Control+Alt+W']]);
});
test('conflicting replacement preserves prior key and configuration', () => {
  const f = fixture({ conflict: 'Control+Shift+Y' }); f.controller.initialize(); const result = f.controller.set({ enabled: true, accelerator: 'Ctrl+Shift+Y' });
  assert.equal(result.ok, false); assert.deepEqual([...f.registered], ['Control+Alt+W']); assert.equal(f.writes.length, 0); assert.equal(f.controller.get().config.accelerator, 'Control+Alt+W');
});
test('failed persistence removes tentative registration and retains previous key', () => {
  const f = fixture(); f.controller.initialize(); f.failWrites(); const result = f.controller.set({ enabled: true, accelerator: 'Ctrl+Shift+Y' });
  assert.equal(result.ok, false); assert.deepEqual([...f.registered], ['Control+Alt+W']); assert.equal(f.controller.get().config.accelerator, 'Control+Alt+W');
});
test('disable, restore default, same-key save and dispose own only the toggle key', () => {
  const f = fixture(); f.controller.initialize();
  assert.equal(f.controller.set({ enabled: false, accelerator: 'Control+Alt+W' }).status, 'disabled'); assert.equal(f.registered.size, 0);
  assert.equal(f.controller.set(defaultConfig('win32')).registered, true);
  const calls = f.calls.length; f.controller.set(defaultConfig('win32')); assert.equal(f.calls.length, calls);
  f.controller.dispose(); assert.equal(f.registered.size, 0);
});
test('reserved diagnostic key and malformed configuration cannot replace a working key', () => {
  const f = fixture(); f.controller.initialize();
  assert.equal(f.controller.set({ enabled: true, accelerator: 'Shift+Alt+Ctrl+F10' }).ok, false);
  assert.equal(f.controller.set({ enabled: 'yes', accelerator: 'F8' }).ok, false); assert.deepEqual([...f.registered], ['Control+Alt+W']);
  assert.equal(f.controller.set({ enabled: true, accelerator: '' }).ok, false);
  assert.equal(f.controller.set({ enabled: true, accelerator: 0 }).ok, false);
});
test('equivalent modifier aliases keep the existing registration', () => {
  const f = fixture(); f.controller.initialize(); const count = f.calls.length;
  const result = f.controller.set({ enabled: true, accelerator: 'Ctrl+Option+W' });
  assert.equal(result.ok, true); assert.equal(f.calls.length, count); assert.deepEqual([...f.registered], ['Control+Alt+W']);
});
test('corrupt saved settings use a temporary default without overwriting the file', () => {
  const f = fixture({ read() { throw Error('corrupt'); } }); const value = f.controller.initialize();
  assert.equal(value.registered, true); assert.match(value.error, /不可读/); assert.equal(f.writes.length, 0);
});
