// A renderer-ready flag is not proof that the native clipping region exists.
// Ordinary animation updates retain the last verified surface; only an ACK for
// the current instance, viewport and shape can restore a revoked surface.
function createSurfaceGuard({ instance, revoke, retry, restored = () => {}, stable = () => {}, changed = () => {}, now = Date.now, maxAttempts = 3, requireHeartbeat = false }) {
  let epoch = 1, sequence = 0, current = null, verified = false, attempts = 0;
  let lastFailure = null, recoveryAt = 0, waitingSince = null, revocations = 0, disposed = false;
  let heartbeat = 0;
  let healthySince = null, proof = null, geometryWaitingSince = null, geometryUnknownSince = null;
  const logical = packet => JSON.stringify([packet.handle, packet.width, packet.height, packet.nativeDpi]);
  const physical = packet => JSON.stringify([packet.nativePixelWidth, packet.nativePixelHeight, packet.viewportRevision]);
  function fail(reason) {
    if (disposed) return;
    // Revoke the proof itself, not only the visible flag: a delayed success for
    // the pre-failure shape must not reopen the HWND before a fresh reapply.
    epoch++; current = null; proof = null; verified = false; healthySince = null; waitingSince = null; geometryWaitingSince = null; geometryUnknownSince = null; lastFailure = reason; revoke(reason);
    if (!recoveryAt && attempts < maxAttempts) recoveryAt = now() + 250 * (++attempts);
    changed();
  }
  return {
    next(rects, viewport, handle, { retainProof = true } = {}) {
      if (disposed) return null;
      if (!viewport || !Number.isSafeInteger(viewport.nativeDpi) || viewport.nativeDpi < 96 || viewport.nativeDpi > 768 ||
          !['nativePixelWidth', 'nativePixelHeight', 'viewportRevision'].every(key => Number.isSafeInteger(viewport[key]) && viewport[key] > 0)) {
        fail('native-viewport-unavailable'); return null;
      }
      if (!retainProof) { verified = false; healthySince = null; }
      current = { instance, epoch, sequence: ++sequence, handle: String(handle), width: viewport.width, height: viewport.height, rects,
        nativeDpi: viewport.nativeDpi, nativePixelWidth: viewport.nativePixelWidth, nativePixelHeight: viewport.nativePixelHeight,
        viewportRevision: viewport.viewportRevision };
      if (verified && proof && logical(current) !== logical(proof)) { fail('logical-viewport-changed'); return null; }
      if (verified && proof && physical(current) !== physical(proof) && geometryWaitingSince === null) geometryWaitingSince = now();
      if (!verified && waitingSince === null) waitingSince = now();
      return current;
    },
    canApply: () => !disposed && (verified || current === null),
    observeHeartbeat(at) { if (Number.isSafeInteger(at) && at > heartbeat && at <= now() + 1000) heartbeat = at; },
    reset(reason = 'viewport-changed') {
      if (disposed) return;
      epoch++; current = null; proof = null; verified = false; healthySince = null; recoveryAt = 0; waitingSince = null; geometryWaitingSince = null; geometryUnknownSince = null; lastFailure = reason; revoke(reason); changed();
    },
    pendingGeometry(reason, boundedProof) {
      if (disposed || !verified) return false;
      const safe = proof && boundedProof?.regionVerified === true && boundedProof.instance === instance &&
        String(boundedProof.handle) === proof.handle && boundedProof.epoch === epoch &&
        Number.isSafeInteger(boundedProof.sequence) && boundedProof.sequence >= proof.sequence && boundedProof.sequence <= sequence &&
        Number.isSafeInteger(boundedProof.revocations) && boundedProof.revocations >= 0 && boundedProof.revocations <= revocations &&
        boundedProof.dpi === proof.nativeDpi && logical(boundedProof) === logical(proof);
      if (!safe) { fail(reason || 'native-geometry-unverified'); return false; }
      if (boundedProof.logicalVerified === true) { geometryUnknownSince = null; geometryWaitingSince = null; }
      else if (geometryUnknownSince === null) geometryUnknownSince = now();
      return true;
    },
    fail,
    accept(report) {
      if (disposed || !current || !report || report.instance !== instance || String(report.handle) !== current.handle) return false;
      const exact = report.epoch === epoch && report.sequence === sequence && report.width === current.width && report.height === current.height &&
        ['nativeDpi', 'nativePixelWidth', 'nativePixelHeight', 'viewportRevision'].every(key => report[key] === current[key]);
      const nativeRevoked = Number.isSafeInteger(report.revocations) && report.revocations > revocations;
      if (nativeRevoked && Number.isSafeInteger(report.epoch) && report.epoch > 0 && report.epoch <= epoch) {
        revocations = report.revocations;
        // A native hide is an irreversible observed event, even if animation
        // advanced the shape meanwhile. It can revoke, never grant readiness.
        if (!exact || report.ok !== true) { fail('native-surface-revoked'); return false; }
        verified = false; revoke('native-surface-revoked');
      }
      // Success always requires the exact current viewport and shape.
      if (!exact) return false;
      if (report.ok !== true) {
        if (report.geometryPending === true && report.regionVerified === true) return this.pendingGeometry('native-geometry-timeout', report);
        fail(String(report.reason || 'native-region-mismatch')); return false;
      }
      if (report.dpi !== current.nativeDpi || report.pixelWidth !== current.nativePixelWidth || report.pixelHeight !== current.nativePixelHeight ||
          report.nativeViewportRevision !== current.viewportRevision) { fail('native-viewport-unverified'); return false; }
      const resumed = !verified;
      verified = true; proof = current; recoveryAt = 0; waitingSince = null; geometryWaitingSince = null; geometryUnknownSince = null; lastFailure = null;
      if (resumed) healthySince = now();
      changed(); if (resumed) restored(); return true;
    },
    tick() {
      if (!disposed && verified && requireHeartbeat && now() - heartbeat > 3000) fail('native-monitor-timeout');
      if (!disposed && verified && geometryUnknownSince !== null && now() - geometryUnknownSince >= 200) fail('native-geometry-timeout');
      if (!disposed && verified && geometryWaitingSince !== null && now() - geometryWaitingSince >= 2000) fail('native-verification-timeout');
      if (!disposed && verified && healthySince !== null && now() - healthySince >= 30000) { attempts = 0; healthySince = null; stable(); }
      if (!disposed && current && !verified && !recoveryAt && waitingSince !== null && now() - waitingSince >= 2000) fail('native-verification-timeout');
      if (disposed || !recoveryAt || now() < recoveryAt) return;
      recoveryAt = 0; retry();
    },
    manualRecovery() { attempts = 0; recoveryAt = 0; fail('manual-surface-recovery'); },
    ready: () => !disposed && verified,
    snapshot: () => ({ epoch, sequence, verified, attempts, revocations, failure: lastFailure, pendingRecovery: !!recoveryAt,
      geometryPending: geometryWaitingSince !== null || geometryUnknownSince !== null }),
    dispose() { disposed = true; recoveryAt = 0; verified = false; },
  };
}
module.exports = { createSurfaceGuard };
