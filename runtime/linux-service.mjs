import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { DATA_HOME, readJson, writeJson } from './paths.mjs';
import { bridgeRequest, pipeName, socketResponds } from './bridge.mjs';
const { assertLinuxRuntime } = createRequire(import.meta.url)('../desktop/linux-policy.cjs');
const { validateWindowShape } = createRequire(import.meta.url)('../desktop/window-shape.cjs');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

function linuxSurfaceReady(status) {
  if (status.modePending !== false || status.visibility?.pending !== false || status.windowShapeError ||
      !Array.isArray(status.windowShape) || !status.windowShape.length) return false;
  const shape = validateWindowShape(status.windowShape, status.windowBounds);
  if (!shape || shape.length !== status.windowShape.length || !shape.every((rect, index) =>
    ['x', 'y', 'width', 'height'].every(key => rect[key] === status.windowShape[index][key]))) return false;
  // A user's hidden-but-healthy desktop is still running. An unexpected hidden
  // surface must not pass launch verification merely because the renderer lives.
  return status.manuallyHidden === true || status.visible === true && status.visibility.desired === true;
}

export function validateLinuxConfig(config, dataDir) {
  if (config.platform !== 'linux' || config.enabled !== true || config.mode !== 'standalone' ||
      !config.installId || !config.revision || !['nodePath', 'electronPath', 'pluginRoot', 'supervisorPath'].every(key => typeof config[key] === 'string' && path.isAbsolute(config[key])) ||
      config.supervisorPath !== path.join(config.pluginRoot, 'desktop', 'linux', 'supervisor.mjs')) {
    throw new Error('Run node scripts/install-linux.mjs to install the Linux standalone preview.');
  }
  if (dataDir !== path.resolve(dataDir)) throw new Error('Invalid Linux data directory');
  return config;
}

export function processMatches(pid, script, dataDir, { fileSystem = fs } = {}) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    const args = fileSystem.readFileSync('/proc/' + pid + '/cmdline', 'utf8').split('\0');
    const dataIndex = args.indexOf('--data-dir');
    return args.includes(script) && dataIndex >= 0 && args[dataIndex + 1] === dataDir;
  } catch { return false; }
}

export async function linuxStatus(dataDir = DATA_HOME, { read = readJson, inspectProcess = processMatches, request = bridgeRequest, now = Date.now } = {}) {
  const config = read(path.join(dataDir, 'follow-config.json'), {});
  let installed = false;
  try { validateLinuxConfig(config, dataDir); installed = true; } catch {}
  const state = read(path.join(dataDir, 'supervisor-state.json'), {});
  const fresh = Number.isFinite(Date.parse(state.heartbeatAt)) && now() - Date.parse(state.heartbeatAt) >= -1000 && now() - Date.parse(state.heartbeatAt) < 5000;
  const supervisorAlive = installed && state.installId === config.installId && state.revision === config.revision &&
    state.platform === 'linux' && fresh && inspectProcess(state.pid, config.supervisorPath, dataDir);
  let desktop = null;
  if (supervisorAlive) {
    try {
      const runtime = read(path.join(dataDir, 'runtime.json'), {});
      const result = await request('/api/status', { dataDir, timeoutMs: 1500 });
      if (result.ok && runtime.pid === state.childPid && result.platform === 'linux' &&
          result.desktopMode === 'standalone' && result.rendererReady && result.startup?.revision === config.revision && linuxSurfaceReady(result)) desktop = result;
    } catch {}
  }
  return { ok: true, platform: 'linux', installed, running: !!desktop, supervisorAlive,
    ...(desktop || {}), supervisor: supervisorAlive ? state : null,
    paused: !!config.installId && read(path.join(dataDir, 'pause-until-host-exit.json'), {}).installId === config.installId,
    observedSupervisorPid: state.installId === config.installId ? state.pid || null : null,
    lastError: state.installId === config.installId ? state.error || null : null };
}

export async function startLinux(dataDir = DATA_HOME) {
  assertLinuxRuntime();
  const config = validateLinuxConfig(readJson(path.join(dataDir, 'follow-config.json'), {}), dataDir);
  for (const key of ['nodePath', 'electronPath', 'supervisorPath']) if (!fs.existsSync(config[key])) throw new Error('Linux runtime is missing: ' + key + '. Re-run the installer.');
  const current = await linuxStatus(dataDir);
  if (current.running) return current;
  let launchPid = current.supervisorAlive ? current.supervisor.pid : null;
  const pause = path.join(dataDir, 'pause-until-host-exit.json');
  const paused = readJson(pause, null);
  if (paused && paused.installId !== config.installId) throw new Error('Pause state belongs to another installation; inspect the previous installation before replacing it.');
  if (paused) fs.unlinkSync(pause);
  if (!current.supervisorAlive) {
    if (await socketResponds(pipeName(dataDir))) throw new Error('A desktop socket is active but its installation cannot be verified. Refusing a duplicate launch.');
    const log = fs.openSync(path.join(dataDir, 'linux-supervisor.log'), 'a', 0o600);
    try {
      const child = spawn(config.nodePath, [config.supervisorPath, '--data-dir', dataDir, '--plugin-root', config.pluginRoot], {
        detached: true, cwd: config.pluginRoot, env: { ...process.env }, stdio: ['ignore', log, log],
      });
      await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); });
      launchPid = child.pid;
      child.unref();
    } finally { fs.closeSync(log); }
  }
  for (let attempt = 0; attempt < 60; attempt++) {
    const status = await linuxStatus(dataDir);
    if (status.running) return status;
    if (status.lastError && !status.supervisorAlive && status.observedSupervisorPid === launchPid) throw new Error(status.lastError);
    await delay(200);
  }
  throw new Error('Linux desktop did not become ready. Inspect linux-supervisor.log and run node scripts/probe-linux.mjs; the runtime may lack desktop libraries or a working Chromium sandbox.');
}

export async function stopLinux(dataDir = DATA_HOME, { read = readJson, write = writeJson, request = bridgeRequest,
  inspectProcess = processMatches, socketAlive = socketResponds, wait = delay } = {}) {
  const config = validateLinuxConfig(read(path.join(dataDir, 'follow-config.json'), {}), dataDir);
  const state = read(path.join(dataDir, 'supervisor-state.json'), {});
  // The supervisor observes this intent before considering another launch.
  write(path.join(dataDir, 'pause-until-host-exit.json'), { pauseAll: true, installId: config.installId, requestedAt: new Date().toISOString() });
  try { await request('/api/stop', { method: 'POST', body: {}, dataDir, timeoutMs: 2000 }); } catch {}
  for (let attempt = 0; attempt < 60; attempt++) {
    const alive = inspectProcess(state.pid, config.supervisorPath, dataDir);
    if (!alive && !(await socketAlive(pipeName(dataDir)))) return { ok: true, stopped: true };
    await wait(200);
  }
  throw new Error('Linux supervisor did not stop. It was not force-killed; inspect its log before retrying.');
}

export async function restartLinux(dataDir = DATA_HOME) { await stopLinux(dataDir); return startLinux(dataDir); }
