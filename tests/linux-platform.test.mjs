import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { linuxStatus, stopLinux, processMatches, validateLinuxConfig } from '../runtime/linux-service.mjs';
import { createLinuxChild } from '../desktop/linux/supervisor.mjs';
import { linuxInstallPlan, validateLinuxReceipt, linuxReceiptArgs, backupLinuxSource } from '../scripts/linux-installation.mjs';
const require = createRequire(import.meta.url);
const { linuxSession, assertLinuxRuntime, desktopExec } = require('../desktop/linux-policy.cjs');
const { validateWindowShape } = require('../desktop/window-shape.cjs');
const dataDir = path.resolve('../qa-linux-fixture'), pluginRoot = path.resolve('.');
const config = { platform: 'linux', mode: 'standalone', enabled: true, installId: '11111111-1111-4111-8111-111111111111', revision: 'linux-preview-test',
  pluginRoot, supervisorPath: path.join(pluginRoot, 'desktop', 'linux', 'supervisor.mjs'), electronPath: path.join(pluginRoot, 'electron'), nodePath: process.execPath };

test('X11 and XWayland are explicit, native Wayland and headless sessions fail', () => {
  assert.equal(linuxSession({ DISPLAY: ':0', XDG_SESSION_TYPE: 'x11' }).displaySession, 'x11-preview');
  assert.equal(linuxSession({ DISPLAY: ':1', WAYLAND_DISPLAY: 'wayland-0' }).displaySession, 'xwayland-experimental');
  assert.throws(() => linuxSession({ WAYLAND_DISPLAY: 'wayland-0' }), /XWayland/);
  assert.throws(() => linuxSession({}), /DISPLAY/);
});

test('Linux platform checks preserve the sandbox and reject unsupported runtimes', () => {
  const options = { platform: 'linux', arch: 'x64', uid: 1000, node: '24.0.0', env: { DISPLAY: ':0' }, argv: [] };
  assert.equal(assertLinuxRuntime(options).backend, 'x11');
  assert.throws(() => assertLinuxRuntime({ ...options, platform: 'win32' }), /only for Linux/);
  assert.throws(() => assertLinuxRuntime({ ...options, uid: 0 }), /without sudo/);
  assert.throws(() => assertLinuxRuntime({ ...options, arch: 'arm' }), /x64 or arm64/);
  assert.throws(() => assertLinuxRuntime({ ...options, node: '22.1.0' }), /24 or newer/);
  assert.throws(() => assertLinuxRuntime({ ...options, argv: ['--no-sandbox'] }), /does not allow/);
  assert.throws(() => assertLinuxRuntime({ ...options, env: { DISPLAY: ':0', ELECTRON_DISABLE_SANDBOX: '1' } }), /Remove ELECTRON/);
});

function parseDesktopExec(raw) {
  // Decode the desktop-entry string layer, then the quoted Exec argument layer.
  const value = raw.replace(/\\([snt r\\])/g, (_, char) => ({ s: ' ', n: '\n', t: '\t', r: '\r', '\\': '\\' }[char] || char));
  const args = []; let current = '', quote = false, escaping = false;
  for (const char of value) {
    if (escaping) { current += char; escaping = false; }
    else if (char === '\\') escaping = true;
    else if (char === '"') quote = !quote;
    else if (char === ' ' && !quote) { args.push(current.replaceAll('%%', '%')); current = ''; }
    else current += char;
  }
  args.push(current.replaceAll('%%', '%')); return args;
}

test('desktop entry keeps spaces, Chinese, quotes and shell metacharacters literal', () => {
  const args = ['/tmp/用户 1/bin/node', '/tmp/用户 1/whale "$(`test`)\\/launch.mjs', '--data-dir', '/tmp/用户 1/100%/whale'];
  assert.deepEqual(parseDesktopExec(desktopExec(args)), args);
  assert.throws(() => desktopExec(['/tmp/line\nbreak']), /line breaks/);
});

test('manual installation plan excludes autostart by default and scopes rollback paths', () => {
  const plan = linuxInstallPlan({ dataDir, pluginRoot, installId: config.installId });
  assert.equal(plan.autostart, false);
  assert.throws(() => linuxInstallPlan({ dataDir: pluginRoot, pluginRoot }), /separate directories/);
  assert.throws(() => linuxInstallPlan({ dataDir: path.join(pluginRoot, 'data'), pluginRoot }), /separate directories/);
  const receipt = { version: 1, platform: 'linux', installId: config.installId, dataDir, backupDir: plan.backupDir,
    files: [{ target: path.join(dataDir, 'follow-config.json'), backup: path.join(plan.backupDir, 'follow-config.json') }] };
  const file = path.join(plan.backupDir, 'receipt.json');
  assert.equal(validateLinuxReceipt(receipt, file, dataDir), receipt);
  assert.throws(() => validateLinuxReceipt({ ...receipt, files: [{ target: path.resolve('unrelated-private-file') }] }, file, dataDir), /Invalid rollback/);
  assert.throws(() => validateLinuxReceipt(receipt, path.resolve('unrelated-receipt'), dataDir), /identity mismatch/);
  assert.throws(() => validateLinuxReceipt({ ...receipt, files: [...receipt.files, ...receipt.files] }, file, dataDir), /Duplicate/);
});
test('rollback arguments reject incomplete, repeated and unknown flags before mutation', () => {
  assert.deepEqual(linuxReceiptArgs(['--receipt', '/tmp/private receipt.json', '--check']), { receiptFile: '/tmp/private receipt.json', check: true });
  for (const args of [['nonsense'], ['--receipt'], ['--receipt', '--check'], ['--check', '--check'], ['--receipt', 'a', '--receipt', 'b']]) assert.throws(() => linuxReceiptArgs(args), /Use/);
});
test('source backup preserves vendor dist bytes and survives upgrade after rollback', () => {
  const taskRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-linux-backup-'));
  const source = path.join(taskRoot, 'old-source'), backup = path.join(taskRoot, 'data', 'backups', 'first'), again = path.join(taskRoot, 'data', 'backups', 'second');
  const content = new Map([['vendor/smol-toml/dist/index.js', Buffer.from('export const parse = () => "旧版";')], ['desktop/linux/supervisor.mjs', Buffer.from('old supervisor')], ['assets/image.png', Buffer.from([0, 1, 2, 255])]]);
  try {
    for (const [file, bytes] of content) { const target = path.join(source, file); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, bytes); }
    fs.mkdirSync(path.join(source, 'dist'), { recursive: true }); fs.writeFileSync(path.join(source, 'dist', 'old.zip'), 'output');
    fs.mkdirSync(backup, { recursive: true }); fs.mkdirSync(again, { recursive: true });
    const first = backupLinuxSource(source, backup), second = backupLinuxSource(first, again);
    const digest = bytes => createHash('sha256').update(bytes).digest('hex');
    for (const [file, bytes] of content) { assert.equal(digest(fs.readFileSync(path.join(first, file))), digest(bytes)); assert.equal(digest(fs.readFileSync(path.join(second, file))), digest(bytes)); }
    assert.equal(fs.existsSync(path.join(first, 'dist')), false); assert.equal(fs.existsSync(path.join(second, 'dist')), false);
  } finally {
    assert.equal(path.dirname(path.resolve(taskRoot)), path.resolve(os.tmpdir()));
    assert.match(path.basename(taskRoot), /^whale-linux-backup-/);
    fs.rmSync(taskRoot, { recursive: true, force: true });
  }
});

function restoreFixture({ exportFails = false } = {}) {
  const source = fs.readFileSync(new URL('../scripts/linux-installation.mjs', import.meta.url), 'utf8');
  const backupDir = path.join(dataDir, 'backups', 'linux-' + config.installId), previousSource = path.join(backupDir, 'previous-plugin');
  const target = path.join(dataDir, 'follow-config.json'), backup = path.join(backupDir, 'follow-config.json'), receiptFile = path.join(backupDir, 'receipt.json');
  const current = { ...config, receiptFile }, previous = { ...config, installId: 'old-install', revision: 'old-build' };
  const digest = bytes => createHash('sha256').update(bytes).digest('hex');
  const currentBytes = Buffer.from(JSON.stringify(current)), backupBytes = Buffer.from(JSON.stringify(previous));
  const receipt = { version: 1, platform: 'linux', installId: config.installId, dataDir, backupDir, previous, previousSource,
    files: [{ target, backup, previousHash: digest(backupBytes), installedHash: digest(currentBytes) }] };
  const files = new Map([[target, currentBytes], [backup, backupBytes], [receiptFile, Buffer.from(JSON.stringify(receipt))], [path.join(previousSource, 'desktop', 'linux', 'supervisor.mjs'), Buffer.from('previous code')]]);
  const order = [];
  const box = { DATA_HOME: dataDir, OPERATIONAL: ['follow-config.json', 'follow-install.json', 'pause-until-host-exit.json'], path, Buffer, hash: digest,
    assertLinuxRuntime() {}, validateLinuxReceipt: value => value,
    readJson: file => JSON.parse(files.get(file)), desktopExec,
    stopLinux: async () => order.push('stop'),
    exportLegacyBubbles: (_, options = {}) => { if (options.check) { order.push('export-check'); return; } order.push('export'); if (exportFails) throw new Error('legacy export failed'); },
    fs: { existsSync: file => files.has(file), lstatSync: () => ({ isFile: () => true, isSymbolicLink: () => false }),
      readFileSync: file => files.get(file), mkdirSync() {}, writeFileSync: (file, bytes) => { order.push('restore'); files.set(file, Buffer.from(bytes)); }, unlinkSync: file => files.delete(file) } };
  vm.createContext(box); vm.runInContext(source.slice(source.indexOf('export async function restoreLinux')).replace('export async', 'async'), box);
  return { box, order, target, receiptFile, previousSource, files, currentBytes };
}

test('rollback stops, exports shared content, then switches to the immutable old source', async () => {
  const f = restoreFixture(); await f.box.restoreLinux({ receiptFile: f.receiptFile });
  assert.deepEqual(f.order, ['export-check', 'stop', 'export', 'restore']);
  const restored = JSON.parse(f.files.get(f.target)); assert.equal(restored.pluginRoot, f.previousSource);
  assert.equal(restored.supervisorPath, path.join(f.previousSource, 'desktop', 'linux', 'supervisor.mjs'));
  assert.equal(restored.revision, 'old-build');
});

test('failed shared export aborts program rollback without replacing the active source', async () => {
  const f = restoreFixture({ exportFails: true });
  await assert.rejects(f.box.restoreLinux({ receiptFile: f.receiptFile }), /legacy export failed/);
  assert.deepEqual(f.order, ['export-check', 'stop', 'export']); assert.ok(f.files.get(f.target).equals(f.currentBytes));
});

function statusFixture(patch = {}, replyPatch = {}) {
  const now = 100000;
  const state = { pid: 123, childPid: 456, platform: 'linux', installId: config.installId, revision: config.revision, heartbeatAt: new Date(now).toISOString(), ...patch };
  const reply = { ok: true, platform: 'linux', desktopMode: 'standalone', rendererReady: true, startup: { revision: config.revision },
    windowBounds: { x: 0, y: 0, width: 1920, height: 1080 }, windowShape: [{ x: 20, y: 30, width: 100, height: 100 }],
    windowShapeError: null, modePending: false, visibility: { pending: false, desired: true }, visible: true, manuallyHidden: false, ...replyPatch };
  let requests = 0;
  return { state, options: { now: () => now, inspectProcess: () => true,
    read: file => path.basename(file) === 'follow-config.json' ? config : path.basename(file) === 'supervisor-state.json' ? state : path.basename(file) === 'runtime.json' ? { pid: 456 } : {},
    request: async () => { requests++; return reply; } }, requests: () => requests };
}

test('Linux status needs fresh supervisor identity and authenticated matching renderer', async () => {
  const f = statusFixture(); assert.equal((await linuxStatus(dataDir, f.options)).running, true);
  for (const patch of [{ installId: 'other' }, { revision: 'old' }, { heartbeatAt: new Date(0).toISOString() }, { heartbeatAt: new Date(120000).toISOString() }, { platform: 'win32' }]) {
    const bad = statusFixture(patch); assert.equal((await linuxStatus(dataDir, bad.options)).running, false); assert.equal(bad.requests(), 0);
  }
  for (const reply of [{ ok: false }, { rendererReady: false }, { platform: 'win32' }, { desktopMode: 'follow-codex' }, { startup: { revision: 'old' } }]) {
    const bad = statusFixture({}, reply); assert.equal((await linuxStatus(dataDir, bad.options)).running, false);
  }
  assert.equal((await linuxStatus(dataDir, { ...f.options, inspectProcess: () => false })).supervisorAlive, false);
  assert.equal((await linuxStatus(dataDir, { ...f.options, request: async () => { throw new Error('unauthorized'); } })).running, false);
});

test('Linux status rejects recycled child PID and does not confuse missing config with pause', async () => {
  const f = statusFixture();
  assert.equal((await linuxStatus(dataDir, { ...f.options, read: file => path.basename(file) === 'runtime.json' ? { pid: 999 } : f.options.read(file) })).running, false);
  const missing = await linuxStatus(dataDir, { ...f.options, read: () => ({}) });
  assert.equal(missing.installed, false); assert.equal(missing.running, false); assert.equal(missing.paused, false);
});

test('Linux launch readiness rejects a failed or unsettled native shape while its process remains alive', async () => {
  const cases = [
    { windowShape: null, windowShapeError: 'X11 shape failed', visible: false, visibility: { pending: false, desired: false } },
    { windowShape: [] }, { windowShapeError: 'X11 region lost' }, { modePending: true },
    { visibility: { pending: true, desired: true } }, { visibility: null },
    { visible: false }, { visibility: { pending: false, desired: false } },
    { windowBounds: { width: 0, height: 1080 } },
    { windowShape: [{ x: 20, y: 30, width: -1, height: 100 }] },
    { windowShape: [{ x: 1900, y: 30, width: 100, height: 100 }] },
  ];
  for (const patch of cases) {
    const f = statusFixture({}, patch), status = await linuxStatus(dataDir, f.options);
    assert.equal(status.running, false, JSON.stringify(patch)); assert.equal(status.supervisorAlive, true);
  }
});

test('a deliberately hidden healthy Linux desktop is running without requiring visible pixels', async () => {
  const f = statusFixture({}, { manuallyHidden: true, visible: false, visibility: { pending: false, desired: false } });
  const status = await linuxStatus(dataDir, f.options);
  assert.equal(status.running, true); assert.equal(status.supervisorAlive, true); assert.equal(status.manuallyHidden, true);
  const failed = statusFixture({}, { manuallyHidden: true, visible: false, windowShapeError: 'region failed' });
  assert.equal((await linuxStatus(dataDir, failed.options)).running, false);
});

test('process identity checks exact script and data argument, never a substring or arbitrary PID', () => {
  const fsMock = text => ({ readFileSync: () => text });
  assert.equal(processMatches(123, config.supervisorPath, dataDir, { fileSystem: fsMock(['node', config.supervisorPath, '--data-dir', dataDir, ''].join('\0')) }), true);
  assert.equal(processMatches(123, config.supervisorPath, dataDir, { fileSystem: fsMock('node\0' + config.supervisorPath + '-other\0--data-dir\0' + dataDir) }), false);
  assert.equal(processMatches(123, config.supervisorPath, dataDir, { fileSystem: fsMock('node\0' + config.supervisorPath + '\0--data-dir\0elsewhere') }), false);
  assert.equal(processMatches(-1, config.supervisorPath, dataDir), false);
  assert.throws(() => validateLinuxConfig({ ...config, mode: 'follow-codex' }, dataDir), /standalone/);
});

test('stop writes pause before requesting exit and requires socket plus owned supervisor to disappear', async () => {
  const order = []; let checks = 0;
  const result = await stopLinux(dataDir, { read: file => path.basename(file) === 'follow-config.json' ? config : { pid: 123 },
    write: (_, value) => { order.push('pause'); assert.equal(value.installId, config.installId); assert.equal(value.pauseAll, true); },
    request: async () => { order.push('exit'); throw new Error('renderer already closed'); },
    inspectProcess: () => checks++ < 1, socketAlive: async () => checks < 3, wait: async () => order.push('wait') });
  assert.equal(result.stopped, true); assert.deepEqual(order.slice(0, 2), ['pause', 'exit']);
  await assert.rejects(stopLinux(dataDir, { read: file => path.basename(file) === 'follow-config.json' ? config : { pid: 123 }, write() {}, request: async () => {}, inspectProcess: () => true, socketAlive: async () => true, wait: async () => {} }), /not force-killed/);
});

function fakeChild() {
  const child = new EventEmitter(); child.pid = 456; child.exitCode = null; child.signalCode = null; child.signals = [];
  child.kill = signal => { child.signals.push(signal); child.signalCode = signal; child.emit('close', null, signal); };
  return child;
}

test('supervisor backs off, stops after five crashes, and never overlaps children', () => {
  let now = 10000, launches = 0, child;
  const engine = createLinuxChild({ now: () => now, launch: () => { launches++; return child = fakeChild(); } });
  for (let failure = 1; failure <= 5; failure++) {
    engine.tick(); assert.equal(launches, failure); engine.tick(); assert.equal(launches, failure);
    child.exitCode = 1; child.emit('close', 1, null); engine.tick(); assert.equal(launches, failure); now += 8000;
  }
  engine.tick(); assert.equal(launches, 5); assert.equal(engine.snapshot().exhausted, true);
});

test('manual stop cancels restart and only signals the owned child after graceful deadline', async () => {
  const child = fakeChild(); let launches = 0, graceful = 0;
  const engine = createLinuxChild({ launch: () => { launches++; return child; } });
  engine.tick(); await engine.stop({ graceful: async () => graceful++, waitMs: 0 });
  engine.tick(); assert.equal(launches, 1); assert.equal(graceful, 1); assert.deepEqual(child.signals, ['SIGTERM']);
  assert.equal(engine.snapshot().stopping, true);
});

test('a stable child resets crash budget while synchronous spawn errors remain bounded', () => {
  let now = 0, child;
  const engine = createLinuxChild({ now: () => now, launch: () => child = fakeChild() });
  engine.tick(); child.emit('close', 1, null); now += 1000; engine.tick(); now += 31000; child.emit('close', 1, null);
  assert.equal(engine.snapshot().failures, 1);
  const bad = createLinuxChild({ now: () => now, launch: () => { throw new Error('missing runtime'); } });
  for (let n = 0; n < 6; n++) { bad.tick(); now += 8000; }
  assert.equal(bad.snapshot().failures, 5); assert.equal(bad.snapshot().exhausted, true);
});

test('actual Linux apply uses native region without Windows ACK and enables input before polling', () => {
  const source = fs.readFileSync(new URL('../desktop/main.cjs', import.meta.url), 'utf8');
  const apply = source.slice(source.indexOf('function applyWindowShape('), source.indexOf('function setKeyboardFocus('));
  const calls = [], viewport = { width: 1920, height: 1080 };
  const box = { usesWindowShape: true, usesSurfaceGuard: false, isLinux: true, rendererReady: true, quitting: false,
    windowShapeError: null, windowShape: null, validateWindowShape, invalidate() {}, visibility() {}, diagnose() {}, ignoreMouseOptions: undefined,
    window: { isDestroyed: () => false, getContentBounds: () => viewport, webContents: { isDestroyed: () => false },
      setShape: value => calls.push(['shape', value]), setIgnoreMouseEvents: value => calls.push(['ignore', value]) } };
  vm.runInNewContext(apply + ';applyWindowShape([{x:20,y:30,width:100,height:100}]);', box);
  assert.deepEqual(calls.map(value => value[0]), ['shape', 'ignore']); assert.equal(calls[1][1], false);
  assert.equal(box.windowShape.length, 1); assert.equal(box.windowShapeError, null);
});

test('Linux native shape failure stays hidden instead of exposing an unbounded overlay', () => {
  const source = fs.readFileSync(new URL('../desktop/main.cjs', import.meta.url), 'utf8');
  const apply = source.slice(source.indexOf('function applyWindowShape('), source.indexOf('function setKeyboardFocus('));
  const calls = [];
  const box = { usesWindowShape: true, usesSurfaceGuard: false, isLinux: true, rendererReady: true, quitting: false, windowShape: null,
    validateWindowShape, diagnose() {}, ignoreMouseOptions: undefined,
    window: { isDestroyed: () => false, getContentBounds: () => ({ width: 1920, height: 1080 }), webContents: { isDestroyed: () => false },
      setShape() { throw new Error('unsupported X11 region'); }, setIgnoreMouseEvents: value => calls.push(value), hide: () => calls.push('hide') } };
  vm.runInNewContext(apply + ';applyWindowShape([{x:20,y:30,width:100,height:100}]);', box);
  assert.deepEqual(calls, [true, 'hide']); assert.match(box.windowShapeError, /unsupported/);
});

test('Windows Linux installer check rejects before creating any data directories', { skip: process.platform !== 'win32' }, () => {
  const unused = path.resolve('qa-linux-check-must-not-exist');
  assert.equal(fs.existsSync(unused), false);
  const result = spawnSync(process.execPath, ['scripts/install-linux.mjs', '--check'], { env: { ...process.env, WHALE_HOME: unused }, encoding: 'utf8' });
  assert.equal(result.status, 1); assert.match(result.stderr, /only for Linux/); assert.equal(fs.existsSync(unused), false);
});
