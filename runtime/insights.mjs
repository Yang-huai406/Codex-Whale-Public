import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { pricingSchedule } from './pricing-schedule.mjs';

function collectInWorker(options, signal) {
  return new Promise(resolve => {
    if (signal.aborted) { resolve({ error: 'observation-cancelled' }); return; }
    const worker = new Worker(new URL('./insights-worker.mjs', import.meta.url), { workerData: options });
    let finished = false;
    const done = data => {
      if (finished) return;
      finished = true; clearTimeout(timeout); signal.removeEventListener('abort', abort);
      void worker.terminate(); resolve(data);
    };
    const abort = () => done({ error: 'observation-cancelled' });
    const timeout = setTimeout(() => done({ error: 'observation-timeout' }), 8000); timeout.unref();
    signal.addEventListener('abort', abort, { once: true });
    worker.once('message', done); worker.once('error', () => done({ error: 'local-observation-unavailable' }));
    worker.once('exit', () => done({ error: 'local-observation-unavailable' }));
  });
}

// Manual cache bypass and the distinction between stale snapshots and expired
// subscriptions adapt DenseFLoe's PR #19. The shared in-flight/queued scan
// ownership below also preserves refresh requests made during a background scan.
export function createInsightsService(config, { scan = collectInWorker, now = Date.now } = {}) {
  let cache = null, pending = null, queuedForce = null, lastKey = '', closed = false;
  function view() {
    const c = config.resolve(), monitored = c.setting.monitorSessions !== false;
    let auth = {}, authChangedAt = 0, authSize = 0;
    try {
      const file = path.join(config.codexHome, 'auth.json'), stat = fs.statSync(file);
      authChangedAt = stat.mtimeMs; authSize = stat.size;
      if (stat.size < 1024 * 1024) auth = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {}
    const subscribed = !c.key && c.id === 'openai' && (auth.auth_mode === 'chatgpt' || !!auth.tokens?.access_token);
    // Rotation establishes a new observation boundary; no credential is kept
    // in the cache key or in the worker's input.
    const key = crypto.createHash('sha256').update(JSON.stringify([c.accountId, auth.tokens?.account_id || '',
      monitored, subscribed, auth.auth_mode || '', authChangedAt, authSize])).digest('hex');
    return { c, monitored, subscribed, authChangedAt, key };
  }
  const changedData = () => ({ error: 'observation-context-changed' });
  function startScan(context, force) {
    const job = { key: context.key, force, controller: new AbortController(), promise: null };
    pending = job;
    job.promise = Promise.resolve().then(() => scan({ codexHome: config.codexHome, now: now(), quotaAfterMs: context.authChangedAt }, job.controller.signal))
      .catch(() => ({ error: 'local-observation-unavailable' }))
      .then(data => {
        if (!data || typeof data !== 'object') data = { error: 'local-observation-unavailable' };
        if (!closed && pending === job && lastKey === job.key && view().key === job.key) cache = { at: now(), data };
        return data;
      }).finally(() => { if (pending === job) pending = null; });
    return job.promise;
  }
  function read(context, force) {
    if (queuedForce?.key === context.key) return queuedForce.promise;
    if (pending?.key === context.key) {
      if (!force || pending.force) return pending.promise;
      const previous = pending.promise, queued = { key: context.key, promise: null };
      queuedForce = queued;
      queued.promise = previous.then(() => {
        if (closed || lastKey !== context.key || view().key !== context.key) return changedData();
        if (queuedForce === queued) queuedForce = null;
        return startScan(context, true);
      }).finally(() => { if (queuedForce === queued) queuedForce = null; });
      return queued.promise;
    }
    if (!force && cache && now() - cache.at <= 30000) return Promise.resolve(cache.data);
    return startScan(context, force);
  }
  async function get({ force = false } = {}) {
    const context = view(), { c, monitored, subscribed, authChangedAt, key } = context;
    if (lastKey !== key) {
      cache = null; lastKey = key; const previous = pending; pending = null; queuedForce = null; previous?.controller.abort();
    }
    if (!monitored || closed) return { ok: true, pricing: pricingSchedule(c, now()), subscription: { available: false, windows: [], reason: '本机会话观测已关闭' }, tokens: null };
    const data = await read(context, force);
    if (closed || key !== lastKey || key !== view().key) return { ok: true, pricing: pricingSchedule(c, now()), tokens: null,
      subscription: { available: false, windows: [], observedAt: null, reason: '连接已变更，请刷新订阅额度' } };
    const at = now();
    const windows = subscribed && !data.error ? (data.windows || []).filter(w => Number.isFinite(w.observedAt) && w.observedAt >= authChangedAt)
      .map(w => ({ ...w, stale: at - w.observedAt > 15 * 60000 || !Number.isFinite(w.resetsAt) || w.resetsAt <= at })) : [];
    const observedAt = windows.length ? Math.max(...windows.map(w => w.observedAt)) : null;
    const limited = data.quotaScan?.limited === true;
    const reason = !subscribed ? '当前连接不是可识别的 ChatGPT 订阅登录' : data.error ? '本机记录读取失败，请重试'
      : windows.some(w => w.stale) ? '已读取本机记录，额度快照待更新；请在 Codex 完成一轮对话后刷新。快照待更新不代表订阅到期。'
      : limited ? (windows.length ? '本次额度检索范围有限，当前显示已观测到的官方快照。' : '本次额度检索范围有限，暂未读到可用订阅快照；可在 Codex 完成一轮对话后刷新。')
      : windows.length ? '来自本机会话的官方额度快照；不能换算为固定 token 配额' : '尚未观测到订阅额度快照，请在订阅登录下使用 Codex 后刷新';
    return { ok: true, pricing: pricingSchedule(c, at), tokens: data.error ? null : data.tokens || null,
      subscription: { available: windows.length > 0, windows, observedAt, reason, scanLimited: limited }, error: data.error || null };
  }
  return { get, close() { closed = true; const previous = pending; pending = null; queuedForce = null; cache = null; previous?.controller.abort(); } };
}
