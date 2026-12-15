import fs from 'node:fs';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { Worker } from 'node:worker_threads';
import { failureKind } from './failure-kind.mjs';

const fields = ['input_tokens', 'cached_input_tokens', 'cache_write_input_tokens', 'output_tokens', 'reasoning_output_tokens'];
const normalize = value => Object.fromEntries(fields.map(key => [key, Math.max(0, Number(value?.[key]) || 0)]));
const zero = () => normalize({});
const relevant = /"(?:session_meta|token_count|turn_context|task_started|task_complete|turn_started|turn_completed|turn_aborted|task_aborted|error|stream_error)"/;
const timestamp = value => typeof value === 'number' ? (value < 1e12 ? value * 1000 : value) : Date.parse(value);
const sessionId = value => typeof value === 'string' && value.length <= 500 && !/[\x00-\x1f]/.test(value) ? value : '';

export class SessionParser {
  constructor({ id, defaultModel = '', onStart = () => {}, onEnd = () => {}, onUpdate = () => {}, recoverIds = [] }) {
    this.id = id; this.model = ['__proto__', 'prototype', 'constructor'].includes(defaultModel) ? '' : defaultModel;
    this.onStart = onStart; this.onEnd = onEnd; this.onUpdate = onUpdate;
    this.total = null; this.active = null; this.priming = false;
    this.identity = null; this.skipHistory = 0; this.completed = new Set();
    this.recentEnds = new Map();
    this.recoverIds = new Set(recoverIds); this.recoverySeen = new Set();
  }
  identify(meta) {
    // Only the first header identifies this file; session_id may be inherited.
    if (this.identity || !meta || !(meta.id || meta.session_id)) return;
    this.id = String(meta.id || meta.session_id);
    const spawn = meta.source?.subagent?.thread_spawn || {};
    this.identity = { sessionId: this.id, parentThreadId: sessionId(meta.parent_thread_id || spawn.parent_thread_id) || null,
      rootSessionId: sessionId(meta.root_session_id || meta.root_thread_id || spawn.root_session_id || spawn.root_thread_id),
      rootTurnId: sessionId(meta.root_turn_id || spawn.root_turn_id),
      isSubagent: meta.thread_source === 'subagent' || !!meta.source?.subagent,
      createdAt: timestamp(meta.timestamp), forked: !!meta.forked_from_id };
    this.skipHistory = Number.isSafeInteger(meta.subagent_history_start_ordinal) ? Math.max(0, meta.subagent_history_start_ordinal) : 0;
  }
  prime(lines) {
    this.priming = true;
    for (const line of lines) this.accept(line);
    this.priming = false;
    if (this.active) {
      if (!this.active.recoverable) { this.active.byModel = {}; this.active.partial = true; }
      this.onStart({ ...this.active });
    }
  }
  accept(line) {
    if (this.skipHistory > 0) { this.skipHistory--; return; }
    if (typeof line === 'string' && !relevant.test(line)) return;
    let d;
    try { d = typeof line === 'string' ? JSON.parse(line) : line; } catch { return; }
    const p = d.payload || {};
    if (d.type === 'session_meta') { this.identify(p); return; }
    if (d.type === 'turn_context') {
      if (typeof p.model === 'string' && !['__proto__', 'prototype', 'constructor'].includes(p.model)) this.model = p.model;
      if (this.active && (!p.turn_id || p.turn_id === this.active.turnId)) {
        if (sessionId(p.root_turn_id) && p.root_turn_id !== this.active.turnId) this.active.declaredRootTurnId = p.root_turn_id;
        if (sessionId(p.root_session_id || p.root_thread_id)) this.active.declaredRootSessionId = p.root_session_id || p.root_thread_id;
        this.active.rootTurnId = this.active.declaredRootTurnId || this.active.turnId;
        if (!this.priming) this.onUpdate({ ...this.active });
      }
      return;
    }
    if (d.type !== 'event_msg') return;
    const turnId = p.turn_id || p.turnId;
    if (['error', 'stream_error'].includes(p.type)) {
      // stream_error can be a reconnect diagnostic. A turn-level error is
      // terminal unless it explicitly says it will retry; it often has no
      // following task_complete record after an API/transport failure.
      if (!this.active || turnId && turnId !== this.active.turnId) return;
      this.active.failureKind = failureKind(p);
      if (!this.priming) this.onUpdate({ ...this.active });
      if (p.will_retry === false || p.fatal === true || p.type === 'error' && p.will_retry !== true) this.end(timestamp(d.timestamp) || Date.now(), 'failed');
      return;
    }
    if (['task_started', 'turn_started'].includes(p.type)) {
      if (typeof turnId !== 'string' || !turnId || this.completed.has(turnId) || this.active?.turnId === turnId) return;
      const startedAt = timestamp(p.started_at);
      // Old forks can rewrite outer timestamps, but preserve original start seconds.
      if (this.identity?.forked && Number.isFinite(startedAt) && startedAt + 1000 < this.identity.createdAt) return;
      if (this.active) this.end(timestamp(d.timestamp) || Date.now(), 'superseded');
      const child = this.identity?.isSubagent || false;
      const declaredRootTurnId = sessionId(p.root_turn_id) && p.root_turn_id !== turnId ? p.root_turn_id : this.completed.size === 0 ? this.identity?.rootTurnId || '' : '';
      const declaredRootSessionId = sessionId(p.root_session_id || p.root_thread_id) || this.identity?.rootSessionId || '';
      this.active = { id: this.id + ':' + turnId, sessionId: this.id, turnId, rootTurnId: declaredRootTurnId || turnId,
        rootSessionId: child ? declaredRootSessionId : this.id, declaredRootTurnId, declaredRootSessionId,
        lineageComplete: !child || !!(declaredRootTurnId && declaredRootSessionId),
        lineageTimestampReliable: Number.isFinite(startedAt) || Number.isFinite(timestamp(d.timestamp)),
        isSubagent: this.identity?.isSubagent || false, parentThreadId: this.identity?.parentThreadId || null,
        byModel: {}, startedAt: startedAt || timestamp(d.timestamp) || Date.now(), ts: timestamp(d.timestamp) || Date.now(), partial: false };
      this.active.recoverable = this.recoverIds.has(this.active.id);
      if (this.active.recoverable) this.recoverySeen.add(this.active.id);
      if (!this.priming) this.onStart({ ...this.active });
      return;
    }
    if (p.type === 'token_count' && p.info?.total_token_usage) {
      const next = normalize(p.info.total_token_usage);
      let delta = zero();
      if (this.total) {
        const reset = next.input_tokens < this.total.input_tokens || next.output_tokens < this.total.output_tokens;
        delta = reset ? normalize(p.info.last_token_usage) : Object.fromEntries(fields.map(k => [k, Math.max(0, next[k] - this.total[k])]));
      } else if (this.active && (!this.priming || this.active.recoverable)) delta = normalize(p.info.last_token_usage || next);
      this.total = next;
      if (this.active && (!this.priming || this.active.recoverable) && delta.input_tokens + delta.output_tokens > 0) {
        const model = this.model || '未知模型';
        const counts = Object.hasOwn(this.active.byModel, model) ? this.active.byModel[model] : (this.active.byModel[model] = zero());
        for (const k of fields) counts[k] += delta[k];
        this.active.ts = timestamp(d.timestamp) || Date.now();
        if (!this.priming) this.onUpdate({ ...this.active });
      }
      return;
    }
    if (['task_complete', 'turn_completed', 'turn_aborted', 'task_aborted'].includes(p.type)) {
      const previous = this.recentEnds.get(turnId);
      if (/aborted$/.test(p.type) && previous?.outcome === 'failed') {
        const corrected = { ...previous, outcome: 'aborted', failureKind: null, notify: false, statusNotify: true, statusCorrection: true };
        this.recentEnds.set(turnId, corrected);
        if (!this.priming && !previous.historical) this.onEnd(corrected);
        return;
      }
      if (!this.active || !turnId || turnId !== this.active.turnId) return;
      const outcome = /aborted$/.test(p.type) || ['aborted','cancelled','canceled'].includes(p.status) ? 'aborted' :
        ['interrupted','incomplete'].includes(p.status) ? 'interrupted' : p.error || ['failed','error'].includes(p.status) ? 'failed' : 'completed';
      this.active.failureKind = outcome === 'failed' ? (p.error ? failureKind(p.error) : failureKind(p) || this.active.failureKind) : null;
      this.end(timestamp(d.timestamp) || Date.now(), outcome);
    }
  }
  end(ts, outcome) {
    if (!this.active) return;
    const completed = { ...this.active, ts, outcome, historical: this.priming,
      notify: !this.priming && outcome === 'completed' && !this.active.isSubagent,
      failureKind: outcome === 'failed' && this.active.failureKind === 'high-demand' ? 'high-demand' : null,
      statusNotify: !this.priming && ['aborted','failed','interrupted','superseded'].includes(outcome) && !this.active.isSubagent };
    this.active = null; this.completed.add(completed.turnId);
    this.recentEnds.set(completed.turnId, completed);
    if (this.recentEnds.size > 128) this.recentEnds.delete(this.recentEnds.keys().next().value);
    if (this.completed.size > 8192) this.completed.delete(this.completed.values().next().value);
    if (!this.priming || completed.recoverable) this.onEnd(completed);
  }
}

function sessionFiles(root, recoverIds = []) {
  const files = [];
  let incomplete = false;
  function walk(dir, depth = 0) {
    if (depth > 4) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (error) { if (error.code !== 'ENOENT') incomplete = true; return; }
    for (const entry of entries) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file, depth + 1);
      else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        try { const stat = fs.statSync(file); files.push({ file, mtime: stat.mtimeMs, size: stat.size }); } catch { incomplete = true; }
      }
    }
  }
  walk(root);
  const sorted = files.sort((a, b) => b.mtime - a.mtime), sessions = recoverIds.map(id => id.slice(0, id.lastIndexOf(':'))).filter(Boolean);
  const selected = sorted.filter((item, index) => index < 64 || sessions.some(id => path.basename(item.file).includes(id)));
  const selectedFiles = new Set(selected.map(item => item.file));
  return { files: selected, incomplete, omittedNewestAt: sorted.find(item => !selectedFiles.has(item.file))?.mtime || 0 };
}

// Resolve parentage against the original task interval, including completed
// intervals. Reused agents and late log discovery must never inherit whichever
// root happens to be active when their records are read.
function lineageIndex(records) {
  const index = { bySession: new Map(), rootsByTurn: new Map(), rootsBySession: new Map(), resolved: new Map() };
  for (const item of records.values()) {
    for (const [map, key] of [[index.bySession, item.sessionId], ...(!item.isSubagent ?
      [[index.rootsByTurn, item.turnId], [index.rootsBySession, item.sessionId]] : [])]) {
      const entries = map.get(key) || []; entries.push(item); map.set(key, entries);
    }
  }
  return index;
}
export function resolveSessionLineage(meta, records, seen = new Set(), index = lineageIndex(records)) {
  meta = records.get(meta.id) || meta;
  if (index.resolved.has(meta.id)) return index.resolved.get(meta.id);
  if (!meta.isSubagent) return { rootSessionId: meta.sessionId, rootTurnId: meta.turnId, lineageComplete: true };
  const missing = { rootSessionId: '', rootTurnId: '', lineageComplete: false };
  if (seen.has(meta.id) || seen.size >= 64) return missing;
  const visiting = new Set(seen); visiting.add(meta.id);
  const rootTurn = meta.declaredRootTurnId || '', rootSession = meta.declaredRootSessionId || '';
  if (rootTurn && rootSession) return { rootSessionId: rootSession, rootTurnId: rootTurn, lineageComplete: true };
  const roots = (rootTurn ? index.rootsByTurn.get(rootTurn) || [] : rootSession ? index.rootsBySession.get(rootSession) || [] : [])
    .filter(item => !rootSession || item.sessionId === rootSession);
  if (rootTurn && roots.length === 1) return { rootSessionId: roots[0].sessionId, rootTurnId: roots[0].turnId, lineageComplete: true };
  const at = meta.startedAt;
  if (meta.lineageTimestampReliable === false || !Number.isFinite(at)) return missing;
  const parents = (index.bySession.get(meta.parentThreadId || rootSession) || []).filter(item =>
    Number.isFinite(item.startedAt) && item.startedAt <= at && (!item.outcome || at <= item.ts));
  if (!parents.length) return missing;
  const newest = Math.max(...parents.map(item => item.startedAt));
  const candidates = parents.filter(item => item.startedAt === newest).map(item => resolveSessionLineage(item, records, visiting, index))
    .filter(item => item.lineageComplete && (!rootTurn || item.rootTurnId === rootTurn) && (!rootSession || item.rootSessionId === rootSession));
  if (candidates.length !== 1) return missing;
  index.resolved.set(meta.id, candidates[0]); return candidates[0];
}

// Synchronous scanning is confined to the worker or isolated replay tests.
export class SessionReader {
  constructor({ root, defaultModel = '', onStart = () => {}, onEnd = () => {}, onUpdate = () => {}, discoverMs = 3000, recoverIds = [] }) {
    Object.assign(this, { root, defaultModel, onStart, onEnd, onUpdate, discoverMs, recoverIds });
    this.files = new Map(); this.lastDiscovery = 0; this.error = '';
    this.emissions = []; this.lineageRecords = new Map(); this.lineageSignatures = new Map();
    this.discoveryGeneration = 0; this.omittedNewestAt = 0; this.unreadHeaders = new Map(); this.lineageIncompleteCount = 0;
    this.unresolvedPublishedChildren = new Map();
  }
  add(info, initial) {
    const parser = new SessionParser({ id: path.basename(info.file, '.jsonl'), defaultModel: this.defaultModel,
      onStart: meta => this.emissions.push({ type: 'start', meta }), onEnd: meta => this.emissions.push({ type: 'end', meta }),
      onUpdate: meta => this.emissions.push({ type: 'update', meta }), recoverIds: this.recoverIds });
    const fd = fs.openSync(info.file, 'r');
    try {
      const head = Buffer.alloc(Math.min(info.size, 1024 * 1024));
      fs.readSync(fd, head, 0, head.length, 0);
      const newline = head.indexOf(10);
      if (newline < 0) { this.unreadHeaders.set(info.file, info.mtime); return; }
      const metadata = JSON.parse(head.subarray(0, newline).toString('utf8').replace(/^\uFEFF/, ''));
      if (metadata.type !== 'session_meta') return;
      parser.identify(metadata.payload);
      const state = { parser, offset: newline + 1, pending: '', skipLine: false, decoder: new StringDecoder('utf8') };
      if (initial || info.mtime < Date.now() - 30000) {
        // Long Ultra turns can start well before the last megabyte. Bootstrap
        // the lifecycle in bounded chunks on the worker, without replaying any
        // completions. The UI and native follower never wait for this scan.
        parser.priming = true;
        while (state.offset < info.size) {
          const previous = state.offset;
          this.readNew(info.file, state, info.size);
          if (state.offset <= previous) break; // Concurrent truncation cannot trap the worker.
        }
        parser.prime([]);
      }
      this.files.set(info.file, state);
      this.unreadHeaders.delete(info.file);
    } finally { fs.closeSync(fd); }
  }
  tick(initial = false, { forceDiscover = false } = {}) {
    this.error = '';
    this.emissions = [];
    if (initial || forceDiscover || Date.now() - this.lastDiscovery > this.discoverMs) {
      const discovery = sessionFiles(this.root, this.recoverIds), listed = discovery.files;
      this.discoveryGeneration++; this.omittedNewestAt = discovery.omittedNewestAt;
      if (discovery.incomplete) this.error = '部分会话记录暂不可读';
      for (const info of listed) if (!this.files.has(info.file)) {
        try { this.add(info, initial); } catch { this.error = '部分会话记录暂不可读'; }
      }
      const keep = new Set(listed.map(x => x.file));
      for (const [file, state] of this.files) if (!keep.has(file) && !state.parser.active) this.files.delete(file);
      for (const file of this.unreadHeaders.keys()) if (!keep.has(file)) this.unreadHeaders.delete(file);
      this.lastDiscovery = Date.now();
    }
    for (const [file, state] of this.files) {
      try { this.readNew(file, state); } catch { this.error = '部分会话记录暂不可读'; }
    }
    this.flushLineage();
  }
  flushLineage() {
    const remember = meta => {
      const fields = ['id', 'sessionId', 'turnId', 'isSubagent', 'parentThreadId', 'startedAt', 'ts', 'outcome',
        'declaredRootTurnId', 'declaredRootSessionId', 'lineageTimestampReliable'];
      this.lineageRecords.set(meta.id, Object.fromEntries(fields.map(key => [key, meta[key]])));
    };
    for (const state of this.files.values()) {
      for (const meta of state.parser.recentEnds.values()) remember(meta);
      if (state.parser.active) remember(state.parser.active);
    }
    while (this.lineageRecords.size > 8192) this.lineageRecords.delete(this.lineageRecords.keys().next().value);
    this.lineageIndex = lineageIndex(this.lineageRecords);
    const resolve = meta => resolveSessionLineage(meta, this.lineageRecords, new Set(), this.lineageIndex);
    this.lineageIncompleteCount = [...this.lineageRecords.values()].filter(meta => meta.isSubagent && !resolve(meta).lineageComplete).length;
    for (const [id, previous] of this.unresolvedPublishedChildren) if (resolve(previous).lineageComplete) {
      this.emissions.push({ type: 'end', meta: { ...previous, lineageCorrection: true } }); this.unresolvedPublishedChildren.delete(id);
    }
    const emittedIds = new Set(this.emissions.map(item => item.meta.id));
    for (const state of this.files.values()) {
      const active = state.parser.active;
      if (!active) continue;
      const lineage = resolve(active), signature = JSON.stringify(lineage);
      if (this.lineageSignatures.has(active.id) && this.lineageSignatures.get(active.id) !== signature && !emittedIds.has(active.id)) {
        this.emissions.push({ type: 'update', meta: { ...active } });
      }
      Object.assign(active, lineage); this.lineageSignatures.set(active.id, signature);
    }
    while (this.lineageSignatures.size > 8192) this.lineageSignatures.delete(this.lineageSignatures.keys().next().value);
    for (const item of this.emissions) {
      const meta = { ...item.meta, ...resolve(item.meta) };
      delete meta.declaredRootTurnId; delete meta.declaredRootSessionId; delete meta.lineageTimestampReliable;
      if (item.type === 'start') this.onStart(meta);
      else if (item.type === 'update') this.onUpdate(meta);
      else {
        if (meta.isSubagent && !meta.lineageComplete) this.unresolvedPublishedChildren.set(meta.id, meta);
        while (this.unresolvedPublishedChildren.size > 8192) this.unresolvedPublishedChildren.delete(this.unresolvedPublishedChildren.keys().next().value);
        this.onEnd(meta);
      }
    }
  }
  scanCompleteFor(root) {
    if (this.error || this.status().catchingUp || this.omittedNewestAt >= root.startedAt) return false;
    if ([...this.unreadHeaders.values()].some(at => at >= root.startedAt)) return false;
    for (const state of this.files.values()) if (state.pending) {
      const current = state.parser.active || [...state.parser.recentEnds.values()].at(-1);
      if (state.parser.id === root.sessionId || current && this.annotateLineage(current).rootSessionId === root.sessionId &&
        this.annotateLineage(current).rootTurnId === root.turnId) return false;
    }
    for (const child of this.lineageRecords.values()) {
      if (!child.isSubagent || resolveSessionLineage(child, this.lineageRecords, new Set(), this.lineageIndex).lineageComplete) continue;
      if (child.declaredRootTurnId && child.declaredRootTurnId !== root.turnId) continue;
      if (child.startedAt >= root.startedAt && child.startedAt <= root.ts ||
        child.parentThreadId === root.sessionId && child.lineageTimestampReliable === false) return false;
    }
    return true;
  }
  annotateLineage(meta) {
    return { ...meta, ...resolveSessionLineage(meta, this.lineageRecords, new Set(), this.lineageIndex || lineageIndex(this.lineageRecords)) };
  }
  readNew(file, state, through = Infinity) {
    const size = Math.min(fs.statSync(file).size, through);
    if (size < state.offset) { this.files.delete(file); this.lastDiscovery = 0; return; }
    if (size === state.offset) return;
    const count = Math.min(size - state.offset, 4 * 1024 * 1024);
    const fd = fs.openSync(file, 'r'); let buf;
    try { buf = Buffer.alloc(count); fs.readSync(fd, buf, 0, count, state.offset); } finally { fs.closeSync(fd); }
    state.offset += count; state.more = state.offset < size;
    const lines = (state.pending + state.decoder.write(buf)).split('\n'); state.pending = lines.pop() || '';
    for (const line of lines) {
      if (state.skipLine) { state.skipLine = false; state.parser.accept(''); continue; }
      state.parser.accept(line);
    }
    if (state.pending.length > 8 * 1024 * 1024) { state.pending = ''; state.skipLine = true; }
  }
  status() { return { watching: this.files.size, error: this.error, catchingUp: [...this.files.values()].some(s => s.more),
    discoveryGeneration: this.discoveryGeneration, lineageIncompleteCount: this.lineageIncompleteCount,
    recoverySeen: [...new Set([...this.files.values()].flatMap(s => [...s.parser.recoverySeen]))] }; }
}

export class SessionMonitor {
  constructor(service, { intervalMs = 750, discoverMs = 3000 } = {}) {
    Object.assign(this, { service, intervalMs, discoverMs });
    this.pending = new Set(); this.snapshot = { watching: 0, error: '', initializing: true }; this.stopped = false;
  }
  start() {
    if (this.worker) return;
    let c;
    try { c = this.service.sessionContext?.() || this.service.config.resolve(); }
    catch { c = { model: '', setting: { monitorSessions: false } }; }
    this.worker = new Worker(new URL('./session-worker.mjs', import.meta.url), { workerData: {
      root: path.join(this.service.config.codexHome, 'sessions'), defaultModel: c.model,
      intervalMs: this.intervalMs, discoverMs: this.discoverMs, enabled: c.setting.monitorSessions,
      recoverIds: this.service.prepareRecovery?.() || [],
    } });
    this.worker.on('message', message => {
      if (this.stopped) return;
      if (message.status) this.snapshot = { ...message.status, initializing: false };
      for (const item of message.events || []) {
        if (item.type === 'start') this.service.beginTurn(item.meta);
        else if (item.type === 'update') this.service.updateTurn?.(item.meta);
        else this.dispatch(item.meta);
      }
      if (message.recoveryComplete) this.service.finishMissingRecovery?.(message.status?.recoverySeen || []);
    });
    this.worker.on('error', () => { this.snapshot.error = '会话监测线程异常；余额查询仍可使用'; });
    this.worker.on('exit', code => { if (!this.stopped && code) this.snapshot.error = '会话监测线程退出'; });
    this.worker.unref();
    this.timer = setInterval(() => {
      try { const current = this.service.sessionContext?.() || this.service.config.resolve(); this.worker.postMessage({ enabled: current.setting.monitorSessions, defaultModel: current.model }); } catch {}
    }, 3000); this.timer.unref();
  }
  async stop({ timeoutMs = 1200 } = {}) {
    this.stopped = true; clearInterval(this.timer); await this.worker?.terminate();
    if (!this.pending.size) return;
    let timer;
    await Promise.race([Promise.allSettled([...this.pending]), new Promise(resolve => { timer = setTimeout(resolve, timeoutMs); })]);
    clearTimeout(timer);
  }
  dispatch(meta) {
    const p = this.service.finishTurn(meta).catch(() => { this.snapshot.error = '一条会话用量记录未能写入'; }).finally(() => this.pending.delete(p));
    this.pending.add(p);
  }
  status() { return { ...this.snapshot, activeTurns: [...this.service.turns.values()].filter(x => !x.isSubagent).length,
    recovery: { pending: this.service.journal?.entries.size || 0, error: this.service.journal?.error || this.service.recoveryError || '' }, worker: true }; }
}

