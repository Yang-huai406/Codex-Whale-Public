// Only the supervised native monitor knows this HWND's real DPI. Screen bounds
// and the host's DPI are not substitutes: a programmatic move can round the
// outer DIP size differently while its client area is completely unchanged.
function createSurfaceViewport({ instance, now = Date.now, maxAgeMs = 3000 }) {
  let native = null, identity = null, rawIdentity = null, last = null, knownDpi = null;
  const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
  const handleText = value => typeof value === 'string' && /^[1-9]\d*$/.test(value) ? value : null;
  function observe(report, handle, regionReport = null) {
    if (!report || report.instance !== instance || !handleText(report.handle) || report.handle !== String(handle) ||
        !integer(report.revision, 1, Number.MAX_SAFE_INTEGER) || !integer(report.sampledAt, 1, Number.MAX_SAFE_INTEGER) ||
        report.sampledAt > now() + 1000 || now() - report.sampledAt > maxAgeMs) return false;
    if (native?.handle === report.handle && (report.revision < native.revision || report.sampledAt < native.sampledAt)) return false;
    const valid = report.valid === true && integer(report.dpi, 96, 768) &&
      integer(report.pixelWidth, 1, 262144) && integer(report.pixelHeight, 1, 262144);
    const next = { instance, handle: report.handle, revision: report.revision, sampledAt: report.sampledAt,
      valid, dpi: report.dpi, pixelWidth: report.pixelWidth, pixelHeight: report.pixelHeight,
      reason: valid ? null : 'native-viewport-unavailable' };
    // One revision must describe one geometry. An inconsistent reply cannot
    // bless an old proof; a subsequent native revision is needed to recover.
    if (native?.handle === next.handle && native.revision === next.revision &&
        ['valid', 'dpi', 'pixelWidth', 'pixelHeight'].some(key => native[key] !== next[key])) {
      next.valid = false; next.reason = 'native-viewport-conflict';
    }
    // A same-round native region comparison is the only permission to keep a
    // previously verified bounded surface during an unavailable/raw-size sample.
    next.boundedProof = next.reason !== 'native-viewport-conflict' && regionReport?.regionVerified === true && regionReport.instance === instance &&
      String(regionReport.handle) === next.handle && regionReport.sampledAt === next.sampledAt &&
      regionReport.observedViewportRevision === next.revision ? { ...regionReport } : null;
    native = next;
    return true;
  }
  function read(content, handle) {
    const h = String(handle);
    if (!handleText(h) || !content || !integer(content.width, 1, 32768) || !integer(content.height, 1, 32768))
      return { viewport: null, reason: 'invalid-content-viewport' };
    if (!native || native.handle !== h || !native.valid || now() - native.sampledAt > maxAgeMs)
      return { viewport: null, reason: native?.reason || 'native-viewport-unavailable' };
    const scale = Math.fround(native.dpi / 96), tolerance = Math.ceil(scale);
    if (Math.abs(native.pixelWidth - Math.fround(content.width * scale)) > tolerance ||
        Math.abs(native.pixelHeight - Math.fround(content.height * scale)) > tolerance)
      return { viewport: null, reason: 'native-content-viewport-pending' };
    return { viewport: { width: content.width, height: content.height, nativeDpi: native.dpi,
      nativePixelWidth: native.pixelWidth, nativePixelHeight: native.pixelHeight, viewportRevision: native.revision }, reason: null };
  }
  function sample(content, handle) {
    const value = read(content, handle);
    const dpi = native?.handle === String(handle) && integer(native.dpi, 96, 768) ? native.dpi : knownDpi;
    if (dpi !== null) knownDpi = dpi;
    // A physical pixel/revision change is an ACK refresh, not a new logical
    // viewport. Position and enclosing DIP rounding never revoke this identity.
    const key = JSON.stringify([String(handle), content?.width, content?.height, dpi]);
    const rawKey = value.viewport ? JSON.stringify(Object.values(value.viewport)) : JSON.stringify([null, value.reason, native?.revision]);
    const changed = identity !== key;
    const rawChanged = rawIdentity !== rawKey;
    identity = key; rawIdentity = rawKey;
    const proof = native?.boundedProof;
    const boundedProof = proof && proof.width === content?.width && proof.height === content?.height &&
      proof.nativeDpi === dpi && now() - proof.sampledAt <= maxAgeMs ? proof : null;
    last = { ...value, boundedProof };
    return { ...last, changed, rawChanged };
  }
  return { observe, sample, read, snapshot: () => ({ ...(last || {}), native: native ? { ...native } : null }) };
}
module.exports = { createSurfaceViewport };
