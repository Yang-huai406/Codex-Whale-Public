import fs from 'node:fs';

const KiB = 1024;
const MAX_LINE = 1024 * KiB;
const MAX_CONTEXT = 256 * KiB;
const SHORT_HEADER = Symbol('short-header');

export function sessionObservationContext(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { valid: false, skip: 0, created: 0, forked: false };
  const inherited = payload.subagent_history_start_ordinal ?? 0, created = Date.parse(payload.timestamp), forked = !!payload.forked_from_id;
  const ordinalValid = Number.isSafeInteger(inherited) && inherited >= 0;
  return { valid: ordinalValid && (!forked || Number.isFinite(created)), skip: ordinalValid ? inherited : 0,
    created: Number.isFinite(created) ? created : 0, forked };
}

// Read only a bounded snapshot of a candidate. Appends belong to the next scan;
// truncation/replacement must not splice a new file into an old observation.
function readSlice(file, start, length, budget) {
  const size = Math.max(0, Math.min(length, file.size - start, budget.limit - budget.used));
  if (!size) return Buffer.alloc(0);
  const fd = fs.openSync(file.f, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size < file.size || (file.ino && stat.ino !== file.ino) || (file.dev && stat.dev !== file.dev)) throw new Error('observation-file-changed');
    const buffer = Buffer.alloc(size); let used = 0;
    while (used < size) {
      const count = fs.readSync(fd, buffer, used, size - used, start + used);
      if (!count) break;
      used += count; budget.used += count;
    }
    return buffer.subarray(0, used);
  } finally { fs.closeSync(fd); }
}

function readContext(file, budget, maxBytes) {
  let bytes = Buffer.alloc(0), offset = 0, scanned = 0, meta = null, skip = null;
  const limit = Math.min(file.size, maxBytes);
  while (bytes.length < limit && budget.used < budget.limit) {
    const next = readSlice(file, bytes.length, Math.min(limit - bytes.length, Math.max(4 * KiB, bytes.length * 3)), budget);
    if (!next.length) break;
    bytes = Buffer.concat([bytes, next]);
    let end;
    while ((end = bytes.indexOf(10, offset)) >= 0 || bytes.length === file.size && offset < bytes.length && (end = bytes.length) >= 0) {
      if (skip === null) {
        const first = JSON.parse(bytes.subarray(offset, end).toString('utf8').replace(/^\uFEFF/, ''));
        // Legacy logs without session_meta are still readable. A broken header
        // is not equivalent to a log known to have no inherited-history guard.
        if (first?.type !== 'session_meta') return { meta: null, bodyOffset: 0 };
        meta = first;
        const context = sessionObservationContext(meta.payload);
        if (!context.valid) return null;
        skip = context.skip;
      } else scanned++;
      offset = end + (end < bytes.length ? 1 : 0);
      if (scanned === skip) {
        // The absolute byte boundary is proved by counting complete prefix
        // records. Never infer it from a tail event's timestamp alone.
        return { meta: { ...meta, payload: { ...meta.payload, subagent_history_start_ordinal: 0 } }, bodyOffset: offset };
      }
      if (end === bytes.length) break;
    }
  }
  // 只有首行被预算截断时才重试。已判定无效或继承历史未读完时仍保守跳过。
  if (skip === null && bytes.length === limit && limit < file.size && limit < MAX_CONTEXT) return SHORT_HEADER;
  return null;
}

function parseTail(state, createParser) {
  const parser = createParser();
  if (state.context.meta) parser.accept(state.context.meta);
  const bytes = state.tail;
  let start = state.start > state.context.bodyOffset ? bytes.indexOf(10) + 1 : 0;
  if (state.start > state.context.bodyOffset && !start) return { windows: [], clean: false };
  let clean = true;
  while (start < bytes.length) {
    let end = bytes.indexOf(10, start); if (end < 0) end = bytes.length;
    const line = bytes.subarray(start, end); start = end + 1;
    if (line.length > MAX_LINE) { clean = false; continue; }
    if (!line.includes('"token_count"')) continue;
    try {
      const event = JSON.parse(line.toString('utf8'));
      // The tail is a latest-quota source, never a token-counter baseline.
      if (event?.type === 'event_msg' && event.payload?.type === 'token_count') parser.accept({ ...event, payload: { ...event.payload, info: undefined } });
    } catch { clean = false; }
  }
  return { windows: parser.quota?.windows || [], clean };
}

// Give every candidate a small first look, then deepen unresolved tails in
// rounds. A newest multi-GB conversation cannot consume the other files' first
// look, and token-history work cannot consume this independent quota budget.
export function scanQuotaFiles(files, { createParser, mergeWindows, maxBytes = 4 * 1024 * KiB, maxFileBytes = 2 * 1024 * KiB, enumerationComplete = true } = {}) {
  const budget = { used: 0, limit: Math.max(0, maxBytes) }, states = [];
  // Reserve at least half the global budget for tails. Many large inherited
  // prefixes must not exhaust the scan before any candidate gets a tail read.
  const contextBytes = Math.min(MAX_CONTEXT, Math.floor(budget.limit / Math.max(1, files.length) / 2));
  const retry = [];
  const initialState = (file, context) => ({
    file, context, tail: Buffer.alloc(0), start: file.size, target: 8 * KiB, done: false, resolved: false,
  });
  let windows = [], contextLimited = 0, readErrors = 0;
  for (const file of files) {
    if (file.size === 0) { states.push({ done: true, resolved: true }); continue; }
    if (budget.used >= budget.limit) break;
    try {
      const context = readContext(file, budget, contextBytes);
      if (!context || context === SHORT_HEADER) {
        if (context === SHORT_HEADER) retry.push({ file, index: states.length });
        contextLimited++;
        states.push({ done: true, resolved: false });
        continue;
      }
      states.push(initialState(file, context));
    } catch { readErrors++; states.push({ done: true, resolved: false }); }
  }
  let progress = true;
  while ((progress || retry.length) && budget.used < budget.limit) {
    if (!progress) {
      // 常规尾读结束后才使用剩余预算，避免挤占其他文件的读取机会。
      // 按原顺序优先重试最新文件，至少留一半余量给这些文件的尾部。
      const limit = budget.used + Math.floor((budget.limit - budget.used) / 2);
      for (const { file, index } of retry) {
        const available = Math.min(MAX_CONTEXT, limit - budget.used);
        if (available <= contextBytes) break;
        try {
          const context = readContext(file, budget, available);
          if (!context || context === SHORT_HEADER) continue;
          states[index] = initialState(file, context);
          contextLimited--;
        } catch { readErrors++; contextLimited--; }
      }
      retry.length = 0;
    }
    progress = false;
    for (const state of states) {
      if (state.done || budget.used >= budget.limit) continue;
      try {
        const target = Math.min(state.target, maxFileBytes, state.file.size - state.context.bodyOffset);
        const start = Math.max(state.context.bodyOffset, state.file.size - target);
        // Read nearest to the previous tail if the remaining global budget is
        // shorter than this round; the assembled range must stay contiguous.
        const length = Math.min(state.start - start, budget.limit - budget.used);
        const nextStart = state.start - length;
        const next = readSlice(state.file, nextStart, length, budget);
        if (next.length !== length) throw new Error('observation-short-read');
        state.tail = Buffer.concat([next, state.tail]); state.start = nextStart;
        const result = parseTail(state, createParser);
        windows = mergeWindows(windows, result.windows);
        const hasBoth = [300, 10080].every(minutes => result.windows.some(w => w.windowDurationMins === minutes && w.source === 'codex'));
        state.resolved = result.clean && (state.start === state.context.bodyOffset || hasBoth);
        state.done = state.resolved || state.tail.length >= maxFileBytes || length === 0;
        state.target *= 4; progress ||= !state.done;
      } catch { readErrors++; state.done = true; state.resolved = false; }
    }
  }
  const limited = !enumerationComplete || states.length !== files.length || states.some(s => !s.resolved);
  return { windows, scan: { limited, scannedBytes: budget.used, scannedFiles: states.filter(s => s.file).length, candidateFiles: files.length, contextLimited, readErrors } };
}
