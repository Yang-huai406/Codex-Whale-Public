import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { DATA_HOME, ROOT, VERSION, readJson, writeJson } from '../runtime/paths.mjs';
import { stopLinux, validateLinuxConfig } from '../runtime/linux-service.mjs';
import { exportLegacyBubbles } from './export-legacy-bubbles.mjs';
const { assertLinuxRuntime, desktopExec } = createRequire(import.meta.url)('../desktop/linux-policy.cjs');
const ELECTRON_VERSION = '44.3.0';
const OPERATIONAL = ['follow-config.json', 'follow-install.json', 'pause-until-host-exit.json'];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export function linuxReceiptArgs(args) {
  const options = {};
  for (let index = 0; index < args.length; index++) {
    if (args[index] === '--check' && !options.check) options.check = true;
    else if (args[index] === '--receipt' && !options.receiptFile && args[index + 1] && !args[index + 1].startsWith('--')) options.receiptFile = args[++index];
    else throw new Error('Use [--receipt <private receipt.json>] [--check]');
  }
  return options;
}

export function backupLinuxSource(previousRoot, backupDir) {
  const sourceRoot = path.resolve(previousRoot), target = path.join(backupDir, 'previous-plugin');
  const excluded = new Set(['.git', 'node_modules', 'qa', 'references', 'dist']);
  fs.cpSync(sourceRoot, target, { recursive: true, verbatimSymlinks: true, filter: source => {
    const absolute = path.resolve(source), relative = path.relative(sourceRoot, absolute);
    if (absolute === path.resolve(backupDir) || absolute.startsWith(path.resolve(backupDir) + path.sep)) return false;
    // Release output and caches are top-level exclusions. vendor/*/dist is
    // executable application source, including smol-toml's only entry point.
    return !relative || !excluded.has(relative.split(path.sep)[0]);
  } });
  return target;
}

export function linuxInstallPlan({ dataDir = DATA_HOME, pluginRoot = ROOT, home = os.homedir(), env = process.env, nodePath = process.execPath, autostart = false, installId = randomUUID() } = {}) {
  const configHome = env.XDG_CONFIG_HOME || path.join(home, '.config'), appHome = env.XDG_DATA_HOME || path.join(home, '.local', 'share');
  for (const value of [dataDir, pluginRoot, configHome, appHome, nodePath]) if (!path.isAbsolute(value) || /[\r\n\0]/.test(value)) throw new Error('Linux installation paths must be absolute and contain no line breaks');
  const contains = (parent, child) => { const relative = path.relative(parent, child); return !relative || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative)); };
  if (contains(dataDir, pluginRoot) || contains(pluginRoot, dataDir)) throw new Error('Keep Linux plugin source and WHALE_HOME in separate directories; neither may contain the other.');
  const launcherPath = path.join(pluginRoot, 'scripts', 'launch-linux.mjs');
  const entry = '[Desktop Entry]\nType=Application\nName=API Balance Whale (Linux preview)\nComment=Standalone X11 companion\nExec=' + desktopExec([nodePath, launcherPath, '--data-dir', dataDir]) + '\nTerminal=false\nCategories=Utility;\nX-Whale-InstallId=' + installId + '\n';
  return { installId, dataDir, pluginRoot, nodePath, autostart, launcherPath,
    supervisorPath: path.join(pluginRoot, 'desktop', 'linux', 'supervisor.mjs'),
    electronPath: path.join(dataDir, 'desktop-runtime', 'node_modules', 'electron', 'dist', 'electron'),
    desktopEntryPath: path.join(appHome, 'applications', 'api-balance-whale.desktop'),
    autostartPath: path.join(configHome, 'autostart', 'api-balance-whale.desktop'), entry,
    backupDir: path.join(dataDir, 'backups', 'linux-' + installId),
    revision: readJson(path.join(pluginRoot, 'package.json'), {}).codexBuild || 'linux-x11-preview', version: VERSION };
}

export function inspectLinux({ plan = null, requireRuntime = false, env = process.env } = {}) {
  const session = assertLinuxRuntime({ env });
  plan ||= linuxInstallPlan();
  for (const source of [plan.supervisorPath, plan.launcherPath, path.join(plan.pluginRoot, 'desktop', 'main.cjs')]) if (!fs.existsSync(source)) throw new Error('Linux package source is missing: ' + source);
  const runtimePresent = fs.existsSync(plan.electronPath);
  const notes = [];
  if (!runtimePresent) {
    if (requireRuntime) throw new Error('Electron is missing. Run node scripts/install-linux.mjs first.');
    return { ok: true, ...session, architecture: process.arch, node: process.versions.node, runtimePresent, electron: ELECTRON_VERSION, notes: ['Installation will download the official Linux Electron runtime; --check does not download it.'] };
  }
  fs.accessSync(plan.electronPath, fs.constants.X_OK);
  const versionFile = path.join(path.dirname(plan.electronPath), 'version');
  if (fs.readFileSync(versionFile, 'utf8').trim() !== ELECTRON_VERSION) throw new Error('Linux Electron version does not match ' + ELECTRON_VERSION + '; re-run the installer.');
  const descriptor = fs.openSync(plan.electronPath, 'r'), header = Buffer.alloc(20);
  try { fs.readSync(descriptor, header, 0, header.length, 0); } finally { fs.closeSync(descriptor); }
  if (!header.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46])) || header[4] !== 2 || header[5] !== 1 || header.readUInt16LE(18) !== (process.arch === 'x64' ? 62 : 183)) throw new Error('Electron is not a Linux executable for this architecture.');
  const libraries = spawnSync('ldd', [plan.electronPath], { encoding: 'utf8', timeout: 5000 });
  if (libraries.error || libraries.status !== 0) throw new Error('Unable to inspect Electron libraries with ldd. Install your distribution runtime libraries and retry.');
  const missing = String(libraries.stdout).split('\n').filter(line => /not found/.test(line));
  if (missing.length) throw new Error('Missing Electron shared libraries:\n' + missing.join('\n'));
  let namespacesBlocked = false;
  for (const file of ['/proc/sys/kernel/unprivileged_userns_clone', '/proc/sys/user/max_user_namespaces']) {
    try { if (Number(fs.readFileSync(file, 'utf8').trim()) === 0) namespacesBlocked = true; } catch (failure) { if (failure.code !== 'ENOENT') notes.push('Could not inspect user namespaces: ' + path.basename(file)); }
  }
  const sandboxPath = path.join(path.dirname(plan.electronPath), 'chrome-sandbox');
  let setuidSandbox = false;
  try { const stat = fs.statSync(sandboxPath); setuidSandbox = stat.uid === 0 && (stat.mode & 0o4777) === 0o4755; } catch {}
  if (namespacesBlocked && !setuidSandbox) throw new Error('Chromium user namespaces are disabled and no valid setuid sandbox is available. Ask your Linux administrator to provide a supported sandbox configuration; do not use --no-sandbox.');
  return { ok: true, ...session, architecture: process.arch, node: process.versions.node, runtimePresent, electron: ELECTRON_VERSION, notes };
}

function snapshotFile(target, backupDir, name) {
  if (!fs.existsSync(target)) return { target, backup: null, previousHash: null };
  if (fs.lstatSync(target).isSymbolicLink() || !fs.lstatSync(target).isFile()) throw new Error('Installation target is not a regular file: ' + target);
  const backup = path.join(backupDir, name), bytes = fs.readFileSync(target);
  fs.writeFileSync(backup, bytes, { mode: 0o600, flag: 'wx' });
  return { target, backup, previousHash: hash(bytes) };
}

export async function installLinux({ autostart = false } = {}) {
  assertLinuxRuntime();
  const plan = linuxInstallPlan({ autostart });
  inspectLinux({ plan });
  const previous = readJson(path.join(DATA_HOME, 'follow-config.json'), null);
  if (previous && previous.platform !== 'linux') throw new Error('Existing desktop configuration belongs to another platform; choose a separate WHALE_HOME.');
  if (previous) {
    validateLinuxConfig(previous, DATA_HOME);
    const sourceMetadata = readJson(path.join(previous.pluginRoot, 'package.json'), {});
    if (sourceMetadata.codexBuild !== previous.revision || !fs.existsSync(path.join(previous.pluginRoot, 'desktop', 'linux', 'supervisor.mjs'))) throw new Error('Previous Linux source is missing or was replaced before this upgrade. Restore its intact source first, or use a separate WHALE_HOME; upgrade by extracting the new version into a new directory.');
  }
  for (const target of [plan.desktopEntryPath, ...(autostart || previous?.autostartPath === plan.autostartPath ? [plan.autostartPath] : [])]) {
    if (fs.existsSync(target) && (!previous?.installId || !fs.readFileSync(target, 'utf8').includes('X-Whale-InstallId=' + previous.installId + '\n'))) throw new Error('Existing desktop entry is not owned by the previous whale installation; preserve it and choose its installation explicitly: ' + target);
  }
  fs.mkdirSync(plan.backupDir, { recursive: true, mode: 0o700 });
  const files = OPERATIONAL.map(name => snapshotFile(path.join(DATA_HOME, name), plan.backupDir, name));
  files.push(snapshotFile(plan.desktopEntryPath, plan.backupDir, 'desktop-entry.desktop'));
  if (autostart || previous?.autostartPath === plan.autostartPath) files.push(snapshotFile(plan.autostartPath, plan.backupDir, 'autostart.desktop'));
  let previousSource = null;
  if (previous?.pluginRoot && fs.existsSync(previous.pluginRoot)) {
    previousSource = backupLinuxSource(previous.pluginRoot, plan.backupDir);
  }
  const receipt = { version: 1, platform: 'linux', installId: plan.installId, dataDir: DATA_HOME,
    backupDir: plan.backupDir, previous, previousSource, files, createdAt: new Date().toISOString(), runtimeCreated: !fs.existsSync(path.join(DATA_HOME, 'desktop-runtime')) };
  const receiptFile = path.join(plan.backupDir, 'receipt.json');
  writeJson(receiptFile, receipt);
  process.stdout.write('Rollback receipt: ' + receiptFile + '\n');
  if (previous) await stopLinux(DATA_HOME);
  if (!fs.existsSync(plan.electronPath) || !fs.existsSync(path.join(path.dirname(plan.electronPath), 'version')) || fs.readFileSync(path.join(path.dirname(plan.electronPath), 'version'), 'utf8').trim() !== ELECTRON_VERSION) {
    const install = spawnSync(plan.nodePath, [path.join(ROOT, 'scripts', 'install-desktop.mjs')], { stdio: 'inherit', env: { ...process.env, WHALE_HOME: DATA_HOME } });
    if (install.error || install.status !== 0) throw new Error('Electron installation failed. Backup retained: ' + receiptFile);
  }
  inspectLinux({ plan, requireRuntime: true });
  const config = { platform: 'linux', mode: 'standalone', enabled: true, version: VERSION, revision: plan.revision,
    installId: plan.installId, nodePath: plan.nodePath, pluginRoot: ROOT, supervisorPath: plan.supervisorPath,
    electronPath: plan.electronPath, desktopEntryPath: plan.desktopEntryPath, autostartPath: autostart ? plan.autostartPath : null, receiptFile };
  for (const file of files) {
    let value;
    if (path.basename(file.target) === 'follow-config.json') value = JSON.stringify(config, null, 2);
    else if (path.basename(file.target) === 'follow-install.json') value = JSON.stringify({ ...config, installedAt: new Date().toISOString() }, null, 2);
    else if (path.basename(file.target) === 'pause-until-host-exit.json' || (file.target === plan.autostartPath && !autostart)) value = null;
    else value = plan.entry;
    // Re-check the old bytes before replacing a user-edited desktop entry.
    const currentHash = fs.existsSync(file.target) ? hash(fs.readFileSync(file.target)) : null;
    if (currentHash !== file.previousHash && path.basename(file.target) !== 'pause-until-host-exit.json') throw new Error('Installation target changed concurrently: ' + file.target);
    if (value === null) { if (fs.existsSync(file.target)) fs.unlinkSync(file.target); file.installedHash = null; }
    else { fs.mkdirSync(path.dirname(file.target), { recursive: true, mode: 0o700 }); fs.writeFileSync(file.target, value, { mode: 0o600 }); file.installedHash = hash(Buffer.from(value)); }
    writeJson(receiptFile, receipt);
  }
  writeJson(path.join(DATA_HOME, 'linux-rollback-receipt.json'), receipt);
  process.stdout.write('Linux standalone preview installed. Start: node scripts/control.mjs desktop\nAutostart: ' + (autostart ? 'enabled for the next desktop login' : 'disabled') + '\n');
  return receipt;
}

export function validateLinuxReceipt(receipt, receiptFile, dataDir = DATA_HOME) {
  const expected = path.join(dataDir, 'backups', 'linux-' + receipt.installId);
  if (receipt.version !== 1 || receipt.platform !== 'linux' || receipt.dataDir !== dataDir || receipt.backupDir !== expected ||
      !/^[0-9a-f-]{36}$/.test(receipt.installId) || path.resolve(receiptFile) !== path.join(expected, 'receipt.json') || !Array.isArray(receipt.files)) throw new Error('Linux rollback receipt identity mismatch');
  const plan = linuxInstallPlan({ dataDir });
  const allowed = new Set([...OPERATIONAL.map(name => path.join(dataDir, name)), plan.desktopEntryPath, plan.autostartPath]);
  const targets = new Set(), backups = new Set();
  for (const file of receipt.files) {
    if (!allowed.has(file.target) || (file.backup && path.dirname(file.backup) !== expected)) throw new Error('Invalid rollback file path');
    if (targets.has(file.target) || file.backup && backups.has(file.backup)) throw new Error('Duplicate Linux rollback file path');
    targets.add(file.target); if (file.backup) backups.add(file.backup);
  }
  if (receipt.previousSource && receipt.previousSource !== path.join(expected, 'previous-plugin')) throw new Error('Invalid previous source backup');
  return receipt;
}

export async function restoreLinux({ receiptFile = readJson(path.join(DATA_HOME, 'follow-config.json'), {}).receiptFile,
  restartPrevious = false, check = false } = {}) {
  assertLinuxRuntime({ requireDisplay: false });
  if (!receiptFile) throw new Error('Provide --receipt <private receipt.json>');
  const receipt = validateLinuxReceipt(readJson(receiptFile, {}), receiptFile);
  const config = readJson(path.join(DATA_HOME, 'follow-config.json'), {});
  if (config.installId !== receipt.installId && receipt.files.some(file => file.installedHash !== undefined)) throw new Error('Current Linux installation differs from this receipt; refusing to overwrite it.');
  for (const file of receipt.files.filter(file => file.installedHash !== undefined)) {
    if (fs.existsSync(file.target) && (fs.lstatSync(file.target).isSymbolicLink() || !fs.lstatSync(file.target).isFile())) throw new Error('Rollback target is not a regular file: ' + file.target);
    const currentHash = fs.existsSync(file.target) ? hash(fs.readFileSync(file.target)) : null;
    const operational = OPERATIONAL.includes(path.basename(file.target));
    if (!operational && currentHash !== file.installedHash) throw new Error('Desktop entry changed after installation; preserve it and reconcile manually: ' + file.target);
    if (file.backup && (!fs.existsSync(file.backup) || fs.lstatSync(file.backup).isSymbolicLink() || !fs.lstatSync(file.backup).isFile() || hash(fs.readFileSync(file.backup)) !== file.previousHash)) throw new Error('Rollback backup is missing or changed: ' + file.backup);
  }
  let previous = receipt.previous;
  if (previous) {
    if (!receipt.previousSource || !fs.existsSync(path.join(receipt.previousSource, 'desktop', 'linux', 'supervisor.mjs'))) throw new Error('Previous Linux source backup is missing; restore it before retrying rollback.');
    previous = { ...previous, pluginRoot: receipt.previousSource, supervisorPath: path.join(receipt.previousSource, 'desktop', 'linux', 'supervisor.mjs') };
  }
  exportLegacyBubbles(DATA_HOME, { check: true });
  if (check) return { ok: true, receipt: receiptFile, previousInstalled: !!receipt.previous };
  if (config.installId === receipt.installId && config.enabled === true) await stopLinux(DATA_HOME);
  // Older programs must see both current modes, and a later upgrade must be
  // allowed to migrate edits made while that older program was running.
  exportLegacyBubbles(DATA_HOME);
  for (const file of receipt.files.filter(file => file.installedHash !== undefined)) {
    if (file.backup) {
      fs.mkdirSync(path.dirname(file.target), { recursive: true });
      let bytes = fs.readFileSync(file.backup);
      if (previous && ['follow-config.json', 'follow-install.json'].includes(path.basename(file.target))) {
        const old = JSON.parse(bytes.toString('utf8'));
        bytes = Buffer.from(JSON.stringify({ ...old, ...previous }, null, 2));
      } else if (previous && bytes.toString('utf8').includes('X-Whale-InstallId=' + previous.installId)) {
        bytes = Buffer.from(bytes.toString('utf8').replace(/^Exec=.*$/m, 'Exec=' + desktopExec([previous.nodePath, path.join(previous.pluginRoot, 'scripts', 'launch-linux.mjs'), '--data-dir', DATA_HOME])));
      }
      fs.writeFileSync(file.target, bytes, { mode: 0o600 });
    }
    else if (fs.existsSync(file.target)) fs.unlinkSync(file.target);
  }
  // Runtime, extracted source, user settings, accounts, custom art and usage
  // records are deliberately retained. No recursive deletion of user data.
  if (restartPrevious && receipt.previous?.enabled === true) {
    const { startLinux } = await import('../runtime/linux-service.mjs');
    await startLinux(DATA_HOME);
  }
  return { ok: true, restored: true, previousInstalled: !!receipt.previous, dataRetained: true };
}
