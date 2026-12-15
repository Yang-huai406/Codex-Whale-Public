import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readJson, writeJson } from '../../runtime/paths.mjs';
import { bridgeRequest, pipeName, socketResponds } from '../../runtime/bridge.mjs';
import { validateLinuxConfig, processMatches } from '../../runtime/linux-service.mjs';
const { assertLinuxRuntime, retryDelay } = createRequire(import.meta.url)('../linux-policy.cjs');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

// Only the ChildProcess returned by our spawn is ever signalled. A PID from
// runtime.json, a stale lock or /proc is used for inspection, never termination.
export function createLinuxChild({ launch, now = Date.now, log = () => {}, changed = () => {} }) {
  let child = null, stopping = false, failures = 0, nextAt = 0, startedAt = 0, error = null;
  return {
    tick() {
      if (stopping || child || now() < nextAt || retryDelay(failures) === null) return;
      startedAt = now();
      let current;
      try { current = launch(); } catch (failure) { error = String(failure.message); failures++; nextAt = now() + (retryDelay(failures) || 0); changed(); return; }
      child = current; changed();
      current.once('error', failure => { error = String(failure.message); log(error); });
      current.once('close', (code, signal) => {
        if (child !== current) return;
        child = null;
        if (!stopping) {
          if (now() - startedAt >= 30000) failures = 0;
          failures++;
          error = 'Electron exited (code=' + String(code) + ', signal=' + String(signal) + '). Check linux-supervisor.log for display libraries and sandbox errors.';
          nextAt = now() + (retryDelay(failures) || 0);
        }
        changed();
      });
    },
    async stop({ graceful = async () => {}, waitMs = 7500 } = {}) {
      stopping = true;
      const owned = child;
      if (!owned) return;
      const exited = () => owned.exitCode !== null || owned.signalCode !== null;
      const wait = async ms => {
        if (exited()) return true;
        let timer, listener;
        const result = await new Promise(resolve => {
          listener = () => resolve(true);
          owned.once('close', listener);
          timer = setTimeout(() => resolve(false), ms);
        });
        clearTimeout(timer); owned.removeListener('close', listener); return result;
      };
      await graceful().catch(() => {});
      if (await wait(waitMs)) return;
      owned.kill('SIGTERM');
      if (await wait(1500)) return;
      owned.kill('SIGKILL');
      if (!(await wait(1000))) throw new Error('Owned Electron child did not exit');
    },
    snapshot: () => ({ childPid: child?.pid || null, failures, exhausted: retryDelay(failures) === null, stopping, error }),
  };
}

export async function runLinuxSupervisor({ dataDir, pluginRoot }) {
  const session = assertLinuxRuntime();
  const config = validateLinuxConfig(readJson(path.join(dataDir, 'follow-config.json'), {}), dataDir);
  if (pluginRoot !== config.pluginRoot) throw new Error('Linux supervisor source identity mismatch');
  const main = path.join(pluginRoot, 'desktop', 'main.cjs');
  if (!fs.existsSync(main) || !fs.existsSync(config.electronPath)) throw new Error('Linux desktop runtime is missing');
  const lock = path.join(dataDir, 'linux-supervisor.lock'), ownerFile = path.join(lock, 'owner.json');
  const stateFile = path.join(dataDir, 'supervisor-state.json'), pauseFile = path.join(dataDir, 'pause-until-host-exit.json');
  const sessionId = randomUUID();
  const log = text => process.stderr.write(new Date().toISOString() + ' ' + String(text).slice(0, 4000) + '\n');
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  if (fs.existsSync(lock)) {
    const owner = readJson(ownerFile, {});
    if (processMatches(owner.pid, config.supervisorPath, dataDir)) return;
    if (!owner.sessionId && Date.now() - fs.statSync(lock).mtimeMs < 5000) return;
    // No recursive delete: only the known owner file and an empty private lock.
    if (fs.lstatSync(lock).isSymbolicLink() || !fs.lstatSync(lock).isDirectory()) throw new Error('Invalid Linux supervisor lock');
    try { fs.unlinkSync(ownerFile); } catch (failure) { if (failure.code !== 'ENOENT') throw failure; }
    fs.rmdirSync(lock);
  }
  try { fs.mkdirSync(lock, { mode: 0o700 }); } catch (failure) { if (failure.code === 'EEXIST') return; throw failure; }
  writeJson(ownerFile, { pid: process.pid, sessionId, installId: config.installId });
  let engine, heartbeat, stopped = false, pumping = false, serial = 0, terminalError = null;
  const startedAt = new Date().toISOString();
  const writeState = () => writeJson(stateFile, { pid: process.pid, sessionId, installId: config.installId,
    platform: 'linux', revision: config.revision, startedAt, heartbeatAt: new Date().toISOString(),
    ...session, ...engine?.snapshot(), error: terminalError || engine?.snapshot().error || null });
  const host = () => ({ hostAlive: false, visible: false, attached: false, nativeFollowing: false,
    mode: 'standalone', followMode: 'linux-x11-standalone', serial: ++serial });
  const shutdown = async reason => {
    if (stopped) return;
    stopped = true; clearInterval(heartbeat); log('stopping: ' + reason);
    try {
      await engine?.stop({ graceful: () => bridgeRequest('/internal/host', { method: 'POST', dataDir,
        timeoutMs: 1500, body: { ...host(), monitorExit: true } }) });
    } finally {
      writeState();
      if (readJson(ownerFile, {}).sessionId === sessionId) { fs.unlinkSync(ownerFile); fs.rmdirSync(lock); }
    }
  };
  try {
    if (await socketResponds(pipeName(dataDir))) throw new Error('An existing desktop socket is active; refusing duplicate supervisor');
    engine = createLinuxChild({ now: Date.now, log, changed: writeState, launch: () => {
      const current = spawn(config.electronPath, ['--ozone-platform=x11', main, '--whale-data=' + dataDir, '--supervised'], {
        cwd: pluginRoot, stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, WHALE_SUPERVISOR_PID: String(process.pid),
          WHALE_LAUNCH_TIME: String(Date.now()), WHALE_INITIAL_HOST: JSON.stringify(host()) },
      });
      for (const stream of [current.stdout, current.stderr]) stream.on('data', value => log('electron: ' + String(value)));
      return current;
    } });
    const tick = async () => {
      if (stopped) return;
      const latest = readJson(path.join(dataDir, 'follow-config.json'), {}), pause = readJson(pauseFile, {});
      if (latest.installId !== config.installId || latest.enabled !== true || pause.pauseAll === true) {
        await shutdown('manual stop or installation changed'); return;
      }
      engine.tick(); writeState();
      if (engine.snapshot().exhausted) { terminalError = engine.snapshot().error; await shutdown('restart limit reached'); return; }
      if (!pumping && engine.snapshot().childPid) {
        pumping = true;
        try { await bridgeRequest('/internal/host', { method: 'POST', body: host(), dataDir, timeoutMs: 1000 }); } catch {}
        finally { pumping = false; }
      }
    };
    writeState();
    await tick();
    if (!stopped) heartbeat = setInterval(() => { tick().catch(failure => { terminalError = String(failure.message); shutdown('supervisor error').catch(log); }); }, 500);
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { shutdown(signal).catch(log); });
  } catch (failure) { terminalError = String(failure.message); await shutdown('startup error'); throw failure; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argument = key => { const index = process.argv.indexOf(key); return index >= 0 ? process.argv[index + 1] : null; };
  try {
    const dataDir = argument('--data-dir'), pluginRoot = argument('--plugin-root');
    if (!dataDir || !pluginRoot || !path.isAbsolute(dataDir) || !path.isAbsolute(pluginRoot)) throw new Error('Absolute --data-dir and --plugin-root are required');
    await runLinuxSupervisor({ dataDir, pluginRoot });
  } catch (failure) { process.stderr.write(failure.message + '\n'); process.exitCode = 1; }
}
