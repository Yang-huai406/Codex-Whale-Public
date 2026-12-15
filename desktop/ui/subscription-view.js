(() => {
  'use strict';
  const number = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
  const percentage = value => number(value) !== null && value <= 100 ? value : null;
  const timestamp = value => number(value) !== null && value > 0 ? (value < 1e12 ? value * 1000 : value) : null;
  function date(value) { const at = timestamp(value); return at !== null && Number.isFinite(new Date(at).getTime()) ? new Date(at).toLocaleString() : '未知'; }
  function quotaLabel(item) { return item.windowDurationMins === 300 ? '5 小时额度' : item.windowDurationMins === 10080 ? '每周额度' : item.label || '额度窗口'; }
  function tokenText(value, complete) { const n = number(value); return n === null ? '暂无记录' : n.toLocaleString() + ' token' + (complete === false ? '（部分）' : ''); }
  function windowText(item) {
    const used = percentage(item.usedPercent);
    return used === null ? '额度比例未知' : `已用 ${used.toFixed(1)}% · 剩余 ${(100 - used).toFixed(1)}%${item.stale ? '（快照待更新）' : ''}`;
  }
  function normalize(data, { status = 'ready', reason = '', fetchedAt = null, now = Date.now() } = {}) {
    const sub = data?.subscription || {}, permitted = sub.available === true && status !== 'error';
    const input = permitted && Array.isArray(sub.windows) ? sub.windows : [];
    const windows = [300, 10080].map(minutes => {
      const item = input.filter(w => w && w.windowDurationMins === minutes)
        .sort((a, b) => (timestamp(b.observedAt) || 0) - (timestamp(a.observedAt) || 0))[0];
      const used = percentage(item?.usedPercent), observedAt = timestamp(item?.observedAt), resetsAt = timestamp(item?.resetsAt);
      const stale = !!item && (item.stale === true || observedAt === null || resetsAt === null || now - observedAt > 15 * 60000 || resetsAt <= now);
      const resetPassed = resetsAt !== null && resetsAt <= now;
      const suffix = stale ? '（待更新）' : '';
      return { windowDurationMins: minutes, label: quotaLabel({ windowDurationMins: minutes }), observed: !!item,
        usedPercent: used, remainingPercent: used === null ? null : 100 - used,
        usedText: used === null ? '未知' : used.toFixed(1) + '%' + suffix,
        remainingText: used === null ? '未知' : (100 - used).toFixed(1) + '%' + suffix,
        resetsAt, resetText: date(resetsAt) + (resetPassed ? '（已到重置时间）' : ''), observedAt, stale, resetPassed,
        statusText: stale ? (resetPassed ? '已到窗口重置时间，等待新快照' : '快照待更新') : '' };
    });
    const inputTokens = status === 'error' ? {} : sub.tokens || data?.tokens || {}, tokens = {};
    for (const key of ['total', 'last5Hours', 'input', 'output', 'cachedInput', 'reasoningOutput']) tokens[key] = number(inputTokens[key]);
    tokens.complete = inputTokens.complete === true ? true : inputTokens.complete === false ? false : null;
    if (tokens.complete === false) for (const key of ['total', 'last5Hours', 'input', 'output', 'cachedInput', 'reasoningOutput']) if (tokens[key] === 0) tokens[key] = null;
    const available = permitted && windows.some(w => w.observed);
    return { status: status === 'ready' && !available ? 'unavailable' : status, available,
      reason: reason || (status === 'loading' ? '正在刷新订阅快照…' : typeof sub.reason === 'string' && sub.reason ? sub.reason : windows.some(w => w.stale) ? '额度快照待更新；请在 Codex 完成一轮对话后刷新。这不代表订阅到期。' : available ? '额度来自本机会话中的官方快照' : '暂无可用订阅额度快照'),
      windows, tokens, observedAt: windows.reduce((at, w) => Math.max(at || 0, w.observedAt || 0), 0) || null,
      fetchedAt, scanLimited: sub.scanLimited === true, pricing: data?.pricing || null };
  }
  // Adapted from DenseFLoe's PR #19; all views now consume the shared normalized
  // snapshot, so a successful read is not confused with a new official sample.
  function refreshMessage(snapshot) {
    if (!snapshot || snapshot.status === 'error') return '订阅额度读取失败，请重试';
    if (snapshot.status === 'loading') return '正在重新读取订阅快照…';
    if (!snapshot.available) return snapshot.reason || '尚未观测到订阅额度快照';
    if (snapshot.windows.some(w => w.stale)) return '已重新读取本机记录，仍有快照待更新；请在 Codex 完成一轮对话后刷新';
    return snapshot.scanLimited ? '已刷新已观测额度；本次额度检索范围有限' : '订阅额度已刷新';
  }
  function bubbleValues(snapshot) {
    const five = snapshot.windows.find(w => w.windowDurationMins === 300), week = snapshot.windows.find(w => w.windowDurationMins === 10080);
    return { quota_5h_remaining: five?.remainingText || '未知', quota_week_remaining: week?.remainingText || '未知',
      quota_5h_used: five?.usedText || '未知', quota_week_used: week?.usedText || '未知',
      quota_5h_reset: five?.resetText || '未知', quota_week_reset: week?.resetText || '未知',
      tokens_5h: tokenText(snapshot.tokens.last5Hours, snapshot.tokens.complete), tokens_7d: tokenText(snapshot.tokens.total, snapshot.tokens.complete) };
  }
  function createStore({ fetchImpl, now = Date.now, schedule = setTimeout, cancel = clearTimeout, timeoutMs = 10000, cacheMs = 15000 } = {}) {
    let data = null, status = 'idle', reason = '', fetchedAt = null, generation = 0, pending = null, queuedForce = null, freshnessTimer = null;
    const listeners = new Set();
    const snapshot = () => normalize(data, { status, reason, fetchedAt, now: now() });
    const emit = () => { for (const listener of listeners) { try { listener(snapshot()); } catch {} } };
    function watchFreshness() {
      if (freshnessTimer !== null) cancel(freshnessTimer); freshnessTimer = null;
      const at = now(), deadlines = snapshot().windows.filter(w => w.observed)
        .flatMap(w => [w.observedAt + 15 * 60000 + 1, w.resetsAt]).filter(t => t > at);
      if (!deadlines.length) return;
      const own = generation;
      freshnessTimer = schedule(() => { freshnessTimer = null; if (own === generation) { emit(); watchFreshness(); } }, Math.min(...deadlines) - at);
      freshnessTimer?.unref?.();
    }
    function invalidate() {
      const previous = pending; generation++; pending = null; queuedForce = null; data = null; fetchedAt = null; status = 'idle'; reason = '';
      if (freshnessTimer !== null) cancel(freshnessTimer); freshnessTimer = null;
      previous?.controller.abort(); previous?.reject(new Error('subscription-context-changed')); emit();
    }
    function refresh({ force = false } = {}) {
      if (queuedForce) return queuedForce.promise;
      if (pending) {
        if (!force || pending.force) return pending.promise;
        // Before dispatch the same request can become forced. Once dispatched,
        // preserve one follow-up instead of silently swallowing the user's click.
        if (!pending.started) { pending.force = true; return pending.promise; }
        const own = generation, previous = pending.promise, queued = { promise: null };
        queuedForce = queued;
        queued.promise = previous.then(() => {
          if (own !== generation) return snapshot();
          if (queuedForce === queued) queuedForce = null;
          return refresh({ force: true });
        }).finally(() => { if (queuedForce === queued) queuedForce = null; });
        return queued.promise;
      }
      if (!force && fetchedAt !== null && now() - fetchedAt < cacheMs && status === 'ready') return Promise.resolve(snapshot());
      const own = generation, job = { force, started: false, controller: new AbortController(), timer: null, reject: null, promise: null };
      const deadline = new Promise((_, reject) => {
        job.reject = reject;
      });
      const request = Promise.resolve().then(() => {
        job.started = true;
        if (job.controller.signal.aborted) throw new Error('subscription-context-changed');
        job.timer = schedule(() => { job.controller.abort(); job.reject(new Error('subscription-timeout')); }, timeoutMs * (job.force ? 2 : 1));
        return fetchImpl('/api/insights' + (job.force ? '?refresh=1' : ''), { cache: 'no-store', signal: job.controller.signal });
      })
        .then(async response => { if (!response.ok) throw new Error('subscription-fetch-failed'); const value = await response.json();
          if (!value || typeof value !== 'object' || value.ok === false || value.error) throw new Error('subscription-data-unavailable'); return value; });
      pending = job; status = 'loading'; reason = '';
      job.promise = Promise.race([request, deadline]).then(value => {
        if (own === generation && pending === job && !queuedForce) { data = value; fetchedAt = now(); status = 'ready'; reason = ''; emit(); watchFreshness(); }
        return snapshot();
      }).catch(() => {
        if (own === generation && pending === job && !queuedForce) { data = null; fetchedAt = null; status = 'error'; reason = '订阅快照刷新失败，请重试'; emit(); watchFreshness(); }
        return snapshot();
      }).finally(() => { cancel(job.timer); if (pending === job) pending = null; });
      emit(); return job.promise;
    }
    return { snapshot, refresh, invalidate, onChange(listener) { listeners.add(listener); return () => listeners.delete(listener); } };
  }
  const helpers = { normalize, bubbleValues, createStore, number, percentage, date, quotaLabel, windowText, tokenText, refreshMessage };
  if (typeof module !== 'undefined' && module.exports) module.exports = helpers;
  if (typeof window !== 'undefined') {
    const store = createStore({ fetchImpl: (...args) => fetch(...args) });
    window.WhaleSubscriptionView = { ...helpers, ...store, bubbleValues: (value = store.snapshot()) => bubbleValues(value) };
  }
})();
