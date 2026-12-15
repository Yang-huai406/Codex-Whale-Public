import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source = fs.readFileSync(new URL('../desktop/ui/hotkey-settings.js', import.meta.url), 'utf8');
class Element {
  constructor(tag) { this.tagName = tag; this.children = []; this.events = {}; this.isConnected = false; this.value = ''; }
  append(...children) { this.children.push(...children); for (const child of children) if (child instanceof Element) child.isConnected = this.isConnected; }
  setAttribute(name, value) { this[name] = value; }
  addEventListener(name, callback) { (this.events[name] ||= []).push(callback); }
  showModal() { this.open = true; }
  close() { this.open = false; for (const callback of this.events.close || []) callback(); }
  remove() { this.isConnected = false; }
  all() { return [this, ...this.children.filter(value => value instanceof Element).flatMap(child => child.all())]; }
}
function fixture({ get, save } = {}) {
  const calls = [], body = new Element('body'); body.isConnected = true;
  const window = { whaleDesktop: { platform: 'win32', keyboardFocus(value) { calls.push(['focus', value]); }, getHotkeys: get || (async () => ({ ok: true, config: { enabled: true, accelerator: 'Control+Alt+W' }, registered: true, activeAccelerator: 'Control+Alt+W' })), saveHotkeys: save || (async config => { calls.push(['save', config]); return { ok: true, config }; }) } };
  vm.runInNewContext(source, { window, document: { createElement: tag => new Element(tag), body } });
  return { window, calls, body, open: () => window.WhaleHotkeys.open(), button: (dialog, text) => dialog.all().find(e => e.tagName === 'button' && e.textContent === text) };
}
test('cancel and default draft changes never save keyboard settings', async () => {
  const f = fixture(); const dialog = await f.open(); f.button(dialog, '恢复默认').onclick(); f.button(dialog, '取消').onclick();
  assert.equal(f.calls.filter(value => value[0] === 'save').length, 0); assert.equal(dialog.isConnected, false);
});
test('disabled shortcut is submitted only on save and closes after success', async () => {
  const f = fixture(), dialog = await f.open(); const enabled = dialog.all().find(e => e.type === 'checkbox'); enabled.checked = false; enabled.onchange();
  await f.button(dialog, '保存').onclick(); const saved = f.calls.find(value => value[0] === 'save')[1];
  assert.equal(saved.enabled, false); assert.equal(saved.accelerator, 'Control+Alt+W'); assert.equal(dialog.isConnected, false);
});
test('registration error preserves the editable draft and does not close dialog', async () => {
  const f = fixture({ save: async () => ({ ok: false, error: 'occupied' }) }), dialog = await f.open();
  const input = dialog.all().find(e => e.type === 'text'); input.value = 'Ctrl+Shift+Y'; await f.button(dialog, '保存').onclick();
  assert.equal(dialog.isConnected, true); assert.equal(input.value, 'Ctrl+Shift+Y'); assert.equal(f.button(dialog, '保存').disabled, false); assert.ok(dialog.all().some(e => e.textContent === 'occupied'));
});
test('Escape before save leaves current keyboard settings untouched', async () => {
  const f = fixture(), dialog = await f.open(); dialog.close(); assert.equal(f.calls.filter(value => value[0] === 'save').length, 0);
});
test('closing during initial load does not resurrect or write a dialog', async () => {
  let resolve; const f = fixture({ get: () => new Promise(done => { resolve = done; }) }), pending = f.open(); const dialog = f.body.children[0];
  dialog.close(); resolve({ ok: true, config: { enabled: true, accelerator: 'F8' }, registered: true }); await pending;
  assert.equal(dialog.isConnected, false); assert.equal(f.calls.filter(value => value[0] === 'save').length, 0);
});
test('failed initial read disables save rather than replacing unknown settings', async () => {
  const f = fixture({ get: async () => { throw Error('offline'); } }), dialog = await f.open(); assert.equal(f.button(dialog, '保存').disabled, true);
});
