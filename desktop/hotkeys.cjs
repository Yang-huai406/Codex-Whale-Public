const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');

const defaults = platform => ({ version: 1, enabled: true, accelerator: platform === 'darwin' ? 'Command+Option+W' : 'Control+Alt+W' });
const aliases = new Map(Object.entries({ ctrl: 'Control', control: 'Control', alt: 'Alt', option: 'Option', shift: 'Shift', cmd: 'Command', command: 'Command', meta: 'Super', win: 'Super', super: 'Super', commandorcontrol: 'CommandOrControl', cmdorctrl: 'CommandOrControl' }));
const namedKeys = new Map(['Space', 'Tab', 'Enter', 'Escape', 'Backspace', 'Delete', 'Insert', 'Home', 'End', 'PageUp', 'PageDown', 'Up', 'Down', 'Left', 'Right', 'Plus', 'Minus'].map(value => [value.toLowerCase(), value]));
namedKeys.set('esc', 'Escape'); namedKeys.set('return', 'Enter');
const order = ['Control', 'CommandOrControl', 'Command', 'Super', 'Alt', 'Option', 'Shift'];
const effectiveModifier = (modifier, platform) => modifier === 'CommandOrControl' ? platform === 'darwin' ? 'Command' : 'Control' : modifier === 'Option' ? 'Alt' : modifier === 'Super' && platform === 'darwin' ? 'Command' : modifier;
function normalizeAccelerator(value, platform = process.platform) {
  if (typeof value !== 'string' || !value.trim() || value.length > 120) throw new Error('请输入快捷键，例如 Ctrl+Alt+W 或 F8。');
  const tokens = value.split('+').map(part => part.trim());
  if (tokens.some(part => !part)) throw new Error('快捷键中不能有空白按键；加号键请写 Plus。');
  const last = tokens.pop(), lower = last.toLowerCase();
  const key = /^[a-z0-9]$/i.test(last) ? last.toUpperCase() : /^f(?:[1-9]|1\d|2[0-4])$/i.test(last) ? last.toUpperCase() : namedKeys.get(lower);
  if (!key) throw new Error('不支持这个按键，请使用字母、数字、F1–F24 或常用命名键。');
  const modifiers = tokens.map(token => aliases.get(token.toLowerCase()));
  if (modifiers.some(value => !value)) throw new Error('修饰键应写在最后一个按键之前，例如 Ctrl+Shift+W。');
  const effective = modifiers.map(value => effectiveModifier(value, platform));
  if (new Set(effective).size !== effective.length) throw new Error('快捷键含有重复或等价的修饰键。');
  if (!modifiers.length && !/^F\d+$/.test(key)) throw new Error('普通按键需搭配 Ctrl、Alt 等修饰键，以免影响日常输入。');
  return [...order.filter(modifier => modifiers.includes(modifier)), key].join('+');
}
function normalizeConfig(input, platform = process.platform) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || typeof input.enabled !== 'boolean') throw new Error('快捷键设置格式无效。');
  if (input.accelerator !== undefined && typeof input.accelerator !== 'string') throw new Error('快捷键必须是文本。');
  const accelerator = input.accelerator === undefined || !input.enabled && !input.accelerator ? defaults(platform).accelerator : input.accelerator;
  return { version: 1, enabled: input.enabled, accelerator: normalizeAccelerator(accelerator, platform) };
}
function comparable(value, platform) {
  const parts = normalizeAccelerator(value, platform).split('+'), key = parts.pop();
  return [...parts.map(value => effectiveModifier(value, platform)).sort(), key].join('+');
}
function atomicWrite(file, config) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = file + '.' + process.pid + '.' + randomBytes(6).toString('hex') + '.tmp';
  try { fs.writeFileSync(temporary, JSON.stringify(config, null, 2) + '\n', { flag: 'wx', mode: 0o600 }); fs.renameSync(temporary, file); }
  catch (error) { try { fs.unlinkSync(temporary); } catch {} throw error; }
}
function createHotkeyController({ globalShortcut, toggle, platform = process.platform, file, read = () => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch (error) { if (error.code === 'ENOENT') return defaults(platform); throw error; }
}, write = config => atomicWrite(file, config), reserved = 'Control+Alt+Shift+F10' }) {
  let config = defaults(platform), active = '', error = null, disposed = false;
  const status = () => ({ ok: true, config: { ...config }, registered: !!active, activeAccelerator: active || null, status: active ? 'registered' : config.enabled ? 'unavailable' : 'disabled', error });
  function update(input, { persist = true } = {}) {
    if (disposed) return { ...status(), ok: false, error: '挂件正在退出。' };
    let next;
    try {
      next = normalizeConfig(input, platform);
      if (next.enabled && comparable(next.accelerator, platform) === comparable(reserved, platform)) throw new Error('该组合键用于显示诊断，请选择其他快捷键。');
    } catch (failure) { return { ...status(), ok: false, error: failure.message }; }
    const requested = next.enabled ? next.accelerator : '', previous = active;
    const nextActive = requested && previous && comparable(requested, platform) === comparable(previous, platform) ? previous : requested;
    let added = false;
    if (nextActive && nextActive !== previous) {
      try { added = globalShortcut.register(nextActive, toggle) === true; } catch {}
      if (!added) return { ...status(), ok: false, error: '快捷键被系统或其他程序占用，未改变原设置。' };
    }
    try { if (persist) write(next); }
    catch {
      if (added) globalShortcut.unregister(nextActive);
      return { ...status(), ok: false, error: '快捷键设置未能保存，原设置保持不变。' };
    }
    if (previous && previous !== nextActive) globalShortcut.unregister(previous);
    active = nextActive; config = next; error = null;
    return status();
  }
  function initialize() {
    let initial;
    try { initial = normalizeConfig(read(), platform); }
    catch { initial = defaults(platform); error = '原快捷键配置不可读，暂用默认值；保存前不会覆盖原文件。'; }
    // An unavailable saved key is still the user's configured key. Reporting
    // defaults here would invite the settings UI to overwrite that choice.
    config = initial;
    const warning = error, result = update(initial, { persist: false });
    error = result.ok ? warning : result.error;
    return status();
  }
  function dispose() { disposed = true; if (active) globalShortcut.unregister(active); active = ''; }
  return { initialize, get: status, set: update, dispose };
}
module.exports = { defaultConfig: defaults, normalizeAccelerator, normalizeConfig, createHotkeyController };
