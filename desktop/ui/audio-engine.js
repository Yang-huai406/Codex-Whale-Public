(() => {
  'use strict';
  let ctx, idle;
  const buffers = new Map(), pending = new Map(), active = new Map(), epochs = new Map(), tails = new Set();
  // Only interaction audio is coalesced. Pointer/animation events and complete
  // notification/preview sequences are independent of this sound scheduler.
  const FADE = .008, PRESS_GAP = .09, MAX_GESTURE_AGE = .25, MAX_LATE = .1;
  const gestures = new Map(), tasks = new Map();
  let clickPreviewTimer, previewGeneration = 0;
  const minDuration = value => {
    const number = typeof value === 'number' || typeof value === 'string' && value.trim() ? Number(value) : NaN;
    return Number.isFinite(number) ? Math.max(0, Math.min(600, Math.round(number))) : 0;
  };
  const clock = () => (typeof performance === 'object' ? performance.now() : Date.now()) / 1000;
  const hidden = () => typeof document !== 'undefined' && document.hidden;
  function context() { if (!ctx || ctx.state === 'closed') ctx = new AudioContext(); return ctx; }
  function touch() { clearTimeout(idle); idle = setTimeout(() => { stop(); buffers.clear(); pending.clear(); const old = ctx; ctx = null; old?.close().catch(() => {}); }, 60000); }
  async function warm(url) {
    if (!url) return null;
    touch();
    if (buffers.has(url)) return buffers.get(url);
    if (pending.has(url)) return pending.get(url);
    const c = context();
    const job = fetch(url).then(r => { if (!r.ok) throw Error('音频读取失败'); return r.arrayBuffer(); }).then(b => c.decodeAudioData(b)).then(b => { if (c === ctx) buffers.set(url, b); return b; }).finally(() => { if (pending.get(url) === job) pending.delete(url); });
    pending.set(url, job); return job;
  }
  function finish(voice) {
    if (voice.finished) return;
    voice.finished = true;
    voice.gain.disconnect();
    for (const node of voice.nodes) { try { node.disconnect(); } catch {} }
    tails.delete(voice);
    if (active.get(voice.channel) === voice) active.delete(voice.channel);
  }
  function silence(voice) {
    for (const node of voice.nodes) { try { node.stop(); } catch {} }
    finish(voice);
  }
  function levelAt(voice, at) {
    if (voice.fade) return voice.fade.level * Math.max(0, Math.min(1, (voice.fade.end - at) / voice.fade.duration));
    const t = at - voice.start;
    if (t <= 0 || at >= voice.end) return 0;
    if (voice.original) return voice.volume * Math.max(0, Math.min(1, t / voice.edge, (voice.end - at) / voice.edge));
    if (t < .012) return voice.volume * .15 * t / .012;
    if (t < .18) return voice.volume * .15 * Math.pow(.0001 / (voice.volume * .15), (t - .012) / .168);
    return .0001;
  }
  function fadeGesture(channel = 'gesture') {
    if (!ctx) return;
    const now = ctx.currentTime;
    const voices = new Set([...tails].filter(v => v.channel === channel));
    if (active.has(channel)) voices.add(active.get(channel));
    for (const voice of voices) {
      if (voice.end <= now || voice.fade && voice.fade.end <= now) { finish(voice); continue; }
      // Evaluate our envelope instead of AudioParam.value (which can be the
      // target value of a ramp). Retargeting an unfinished fade stays continuous.
      const level = levelAt(voice, now);
      if (!(level > 0)) { silence(voice); continue; }
      if (typeof voice.gain.gain.cancelAndHoldAtTime === 'function') voice.gain.gain.cancelAndHoldAtTime(now);
      else voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setValueAtTime(level, now);
      const end = Math.min(voice.end, now + FADE);
      voice.gain.gain.linearRampToValueAtTime(0, end);
      voice.fade = { level, end, duration: end - now };
      for (const node of voice.nodes) { try { node.stop(end); } catch {} }
      tails.add(voice);
    }
    active.delete(channel);
  }
  function currentVoice(channel) {
    const voice = active.get(channel);
    if (voice && ctx && voice.end <= ctx.currentTime) { finish(voice); return null; }
    return voice;
  }
  const protectedUntil = voice => Math.min(voice.end, voice.start + voice.minPlayMs / 1000);
  function coalesce(channel, event, now) {
    const gesture = gestures.get(channel) || {};
    gestures.set(channel, gesture);
    const voice = currentVoice(channel), previous = gesture.event;
    gesture.event = event;
    if (event === 'press') {
      // Keep an unfinished press syllable through a burst, but never queue a
      // later press or protect a release tail against the next real down.
      const protectedPress = voice?.event === 'press' && ctx.currentTime < protectedUntil(voice);
      gesture.mergedPress = previous === 'press' || protectedPress || gesture.pressAt !== undefined && now - gesture.pressAt < PRESS_GAP;
      if (!gesture.mergedPress) gesture.pressAt = now;
      return !!voice && gesture.mergedPress;
    } else if (event === 'release') {
      const merged = gesture.mergedPress; gesture.mergedPress = false;
      // Even a merged down must release an older still-held press. A duplicate
      // up can replace its pending wait without extending the original deadline.
      if (voice?.event !== 'press' && (merged || previous !== 'press' && gesture.releaseAt !== undefined && now - gesture.releaseAt < PRESS_GAP)) return true;
      gesture.releaseAt = now;
    } else {
      // Legacy direct gesture callers have no press/release contract. Keep their
      // restart rate bounded too, without guessing an event from a URL.
      if (gesture.pulseAt !== undefined && now - gesture.pulseAt < PRESS_GAP) return true;
      gesture.pulseAt = now;
    }
    return false;
  }
  function cancelTask(channel) {
    const task = tasks.get(channel);
    if (!task) return;
    task.cancelled = true;
    for (const cancel of [...task.cancelers]) cancel();
    tasks.delete(channel);
  }
  function alive(task, context) {
    return !task.cancelled && tasks.get(task.channel) === task && epochs.get(task.channel) === task.epoch && context === ctx && !hidden();
  }
  function readyWithin(promise, task) {
    return new Promise(resolve => {
      let done = false, timer;
      const settle = value => { if (done) return; done = true; clearTimeout(timer); task.cancelers.delete(cancel); resolve(value); };
      const cancel = () => settle(null);
      task.cancelers.add(cancel);
      timer = setTimeout(cancel, Math.max(0, (task.requestedAt + MAX_GESTURE_AGE - clock()) * 1000));
      promise.then(value => settle(value), cancel);
    });
  }
  function pause(task, milliseconds) {
    return new Promise(resolve => {
      let timer;
      const settle = result => { clearTimeout(timer); task.cancelers.delete(cancel); resolve(result); };
      const cancel = () => settle(false);
      task.cancelers.add(cancel);
      timer = setTimeout(() => settle(true), milliseconds);
    });
  }
  async function holdPress(task, context) {
    const voice = currentVoice(task.channel);
    if (voice?.event !== 'press') return true;
    const until = protectedUntil(voice);
    const deadline = clock() + Math.max(0, until - context.currentTime) + MAX_LATE;
    while (active.get(task.channel) === voice && context.currentTime < until) {
      if (!alive(task, context) || clock() > deadline) return false;
      if (!await pause(task, Math.max(1, Math.ceil(Math.min(until - context.currentTime, deadline - clock()) * 1000 - 1e-7)))) return false;
    }
    return alive(task, context) && clock() <= deadline;
  }
  function cancelClickPreview() {
    clearTimeout(clickPreviewTimer); clickPreviewTimer = undefined; previewGeneration++;
  }
  function stop(channel) {
    const keys = channel ? channel === 'preview' || channel === 'gesture' ? [channel, 'gesture-preview'] : [channel] : [...new Set([...active.keys(), ...epochs.keys(), ...tasks.keys(), 'gesture-preview', ...[...tails].map(v => v.channel)])];
    if (keys.includes('gesture-preview')) cancelClickPreview();
    for (const key of keys) {
      epochs.set(key, (epochs.get(key) || 0) + 1);
      cancelTask(key);
      for (const voice of new Set([active.get(key), ...[...tails].filter(v => v.channel === key)].filter(Boolean))) silence(voice);
      active.delete(key);
      gestures.delete(key);
    }
  }
  async function play({ channel = 'preview', event, url, urls, preset = 'original', volume = .9, minPlayMs = 0 } = {}) {
    const sources = (urls || [url]).filter(Boolean);
    if (hidden() || !(Number(volume) > 0) || preset === 'silent' || preset === 'original' && !sources.length) { stop(channel); return; }
    const interaction = channel === 'gesture' || channel === 'gesture-preview', requestedAt = clock();
    if (interaction) {
      epochs.set(channel, (epochs.get(channel) || 0) + 1);
      cancelTask(channel);
      if (coalesce(channel, event, requestedAt)) return;
    } else stop(channel);
    const epoch = epochs.get(channel);
    const task = interaction ? { channel, epoch, requestedAt, cancelers: new Set(), cancelled: false } : null;
    if (task) tasks.set(channel, task);
    try {
      const c = context(); touch();
      // Keep the current sound while a replacement decodes, but bound both
      // decoding and resume: a failed release must never latch a long press.
      const prepared = Promise.all([c.resume(), preset === 'original' ? Promise.all(sources.map(src => warm(src).catch(() => null))) : []]);
      const result = task ? await readyWithin(prepared, task) : await prepared;
      if (epochs.get(channel) !== epoch || c !== ctx || hidden()) return;
      const sequence = result?.[1].filter(Boolean) || [];
      if (!result || task && clock() - requestedAt > MAX_GESTURE_AGE || preset === 'original' && !sequence.length) { if (interaction) fadeGesture(channel); return; }
      if (task) {
        if (!alive(task, c)) return;
        if (event === 'release' && !await holdPress(task, c)) { if (alive(task, c)) fadeGesture(channel); return; }
        if (!alive(task, c)) return;
        fadeGesture(channel);
      }
      const gain = c.createGain(); gain.connect(c.destination);
      const now = c.currentTime, nodes = [];
      const voice = { channel, event, gain, nodes, start: now, volume: Math.min(1, Number(volume)), original: preset === 'original', minPlayMs: minDuration(minPlayMs) };
      if (preset === 'original') {
        if (!sequence.length) { gain.disconnect(); return; }
        voice.end = now + sequence.reduce((length, buffer) => length + buffer.duration, 0);
        if (interaction) {
          const edge = Math.min(FADE, (voice.end - now) / 2);
          gain.gain.setValueAtTime(0, now);
          gain.gain.linearRampToValueAtTime(voice.volume, now + edge);
          gain.gain.setValueAtTime(voice.volume, voice.end - edge);
          gain.gain.linearRampToValueAtTime(0, voice.end);
          voice.edge = edge;
        } else gain.gain.value = voice.volume;
        let offset = now;
        for (const buffer of sequence) {
          const source = c.createBufferSource(); source.buffer = buffer; source.connect(gain);
          nodes.push(source); source.start(offset); offset += buffer.duration;
        }
      } else {
        // Original procedural tones: no third-party samples or network assets.
        const tones = { pearl: [660, 880], bubble: [260, 520], glass: [1046, 1318] }[preset] || [440, 660];
        voice.end = now + .19;
        gain.gain.setValueAtTime(0, now); gain.gain.linearRampToValueAtTime(voice.volume * .15, now + .012);
        gain.gain.exponentialRampToValueAtTime(.0001, now + .18);
        for (let i = 0; i < tones.length; i++) { const o = c.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(tones[i], now); o.connect(gain); nodes.push(o); o.start(now + i * .035); o.stop(now + .19); }
      }
      active.set(channel, voice);
      let ended = 0;
      for (const node of nodes) node.onended = () => { if (++ended === nodes.length) finish(voice); };
    } catch { if (task && alive(task, ctx)) fadeGesture(channel); /* Audio must never block interaction. */ }
    finally { if (task && tasks.get(channel) === task) cancelTask(channel); }
  }
  function previewClick({ press, release } = {}) {
    stop('preview');
    if (hidden() || !press || !release) return false;
    play({ ...press, channel: 'gesture-preview', event: 'press' });
    const generation = previewGeneration, due = clock() + .1;
    clickPreviewTimer = setTimeout(() => {
      clickPreviewTimer = undefined;
      if (generation !== previewGeneration || hidden()) return;
      if (clock() > due + MAX_LATE) { stop('gesture-preview'); return; }
      play({ ...release, channel: 'gesture-preview', event: 'release' });
    }, 100);
    return true;
  }
  function cancelGesture() {
    stop('gesture');
    // The widget's later cancellation listener may emit its visual release.
    // Invalidate that callback before its asynchronous audio can start.
    Promise.resolve().then(() => stop('gesture'));
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => { if (document.hidden) { stop(); ctx?.suspend().catch(() => {}); } });
    document.addEventListener('pointercancel', cancelGesture, true);
  }
  window.addEventListener('blur', cancelGesture);
  window.addEventListener('beforeunload', () => { stop(); clearTimeout(idle); ctx?.close().catch(() => {}); });
  window.WhaleAudio = Object.freeze({ warm, play, stop, previewClick });
})();
