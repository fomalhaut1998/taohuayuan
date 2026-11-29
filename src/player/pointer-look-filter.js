/**
 * Sanitizes pointer-lock and drag mouse-look deltas against Chromium/Windows
 * cursor-recenter (SetCursorPos) warps, high-polling-rate packet spikes,
 * post-lock acquisition jumps, and non-finite synthetic deltas.
 *
 * Reuses one output object per filter instance to stay zero-allocation even
 * on 1000Hz-4000Hz mice.
 */
export function createPointerLookFilter(options = {}) {
  const nowFn = typeof options.now === 'function'
    ? options.now
    : () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());

  const hardAngleX = Number.isFinite(options.hardAngleX) ? options.hardAngleX : 0.32;
  const hardAngleY = Number.isFinite(options.hardAngleY) ? options.hardAngleY : 0.28;
  const postLockWindowMs = Number.isFinite(options.postLockWindowMs) ? options.postLockWindowMs : 140;
  const postLockMaxEvents = Number.isFinite(options.postLockMaxEvents) ? options.postLockMaxEvents : 2;
  const postLockMaxAngle = Number.isFinite(options.postLockMaxAngle) ? options.postLockMaxAngle : 0.12;
  const postLockMaxPx = Number.isFinite(options.postLockMaxPx) ? options.postLockMaxPx : 56;

  let lockedAt = -Infinity;
  let postLockCount = 0;
  let lastTime = -Infinity;
  let recentMag = 0;
  let recentDx = 0;
  let recentDy = 0;
  let recentCount = 0;
  let lastDroppedAt = -Infinity;
  let lastDroppedDx = 0;
  let lastDroppedDy = 0;
  let droppedSpikes = 0;
  const out = { dx: 0, dy: 0 };

  function resetMotion() {
    lastTime = -Infinity;
    recentMag = 0;
    recentDx = 0;
    recentDy = 0;
    recentCount = 0;
    lastDroppedAt = -Infinity;
    lastDroppedDx = 0;
    lastDroppedDy = 0;
  }

  function reset() {
    lockedAt = -Infinity;
    postLockCount = 0;
    resetMotion();
  }

  function onLockAcquired(nowOverride) {
    resetMotion();
    lockedAt = Number.isFinite(nowOverride) ? nowOverride : nowFn();
    postLockCount = 0;
  }

  function filter(rawDx, rawDy, meta = {}) {
    if (!Number.isFinite(rawDx) || !Number.isFinite(rawDy)) {
      return null;
    }
    if (rawDx === 0 && rawDy === 0) {
      out.dx = 0;
      out.dy = 0;
      return out;
    }

    const now = Number.isFinite(meta.now) ? meta.now : nowFn();
    const sens = Number.isFinite(meta.sensitivity) && meta.sensitivity > 0 ? meta.sensitivity : 0.0021;
    const vw = Number.isFinite(meta.viewportW) && meta.viewportW > 0 ? meta.viewportW : 1280;
    const vh = Number.isFinite(meta.viewportH) && meta.viewportH > 0 ? meta.viewportH : 720;

    // 1. Hard single-event ceiling (both viewport-bounded pixels and max angular turn per event).
    // Rejects giant Chromium SetCursorPos warps (typically 200px-2000px) unconditionally.
    const hardPxX = Math.max(160, Math.min(320, vw * 0.25));
    const hardPxY = Math.max(130, Math.min(260, vh * 0.28));
    const limitX = Math.min(hardPxX, hardAngleX / sens);
    const limitY = Math.min(hardPxY, hardAngleY / sens);

    const absX = Math.abs(rawDx);
    const absY = Math.abs(rawDy);
    if (absX > limitX || absY > limitY) {
      droppedSpikes++;
      return null;
    }

    // 2. Post-pointer-lock acquisition transient guard:
    // First 1-2 events immediately after pointer lock often carry cursor-to-center warp offsets.
    if (lockedAt !== -Infinity && now >= lockedAt && now - lockedAt <= postLockWindowMs && postLockCount < postLockMaxEvents) {
      postLockCount++;
      const initLimitX = Math.min(limitX, postLockMaxPx, postLockMaxAngle / sens);
      const initLimitY = Math.min(limitY, postLockMaxPx, postLockMaxAngle / sens);
      if (absX > initLimitX || absY > initLimitY) {
        droppedSpikes++;
        return null;
      }
    }

    // 3. Motion continuity tracking across events.
    const dtMs = lastTime === -Infinity ? Infinity : Math.max(0, now - lastTime);
    if (dtMs > 150) {
      recentCount = 0;
      recentMag = 0;
      recentDx = 0;
      recentDy = 0;
      lastDroppedAt = -Infinity;
    }

    const mag = Math.hypot(rawDx, rawDy);
    const decay = dtMs < 150 ? Math.exp(-dtMs / 75) : 0;
    const decayedMag = recentMag * decay;
    const decayedDx = recentDx * decay;
    const decayedDy = recentDy * decay;

    // 4. Adaptive mid-gesture outlier rejection:
    // Rejects isolated medium-sized warp/polling spikes interrupting smooth panning,
    // especially opposite-direction cursor recenter warps.
    if (recentCount >= 1 && dtMs <= 120) {
      const baseline = Math.max(decayedMag, 6);
      const recentDirMag = Math.hypot(decayedDx, decayedDy);
      const dot = rawDx * decayedDx + rawDy * decayedDy;
      const isReverse = dot < 0 && recentDirMag >= 2.0;
      const angMag = mag * sens;

      const reverseSpike = isReverse &&
        angMag > 0.095 &&
        (mag > baseline * 3.5 || (angMag > 0.14 && mag > recentDirMag * 1.35));

      const forwardSpike = !isReverse &&
        angMag > 0.16 &&
        mag > baseline * 4.8;

      if (reverseSpike || forwardSpike) {
        // Genuine abrupt flicks persist across consecutive frames (>= 6ms apart) in the same direction.
        const dropGap = now - lastDroppedAt;
        const sustained = lastDroppedAt !== -Infinity &&
          dropGap >= 6 &&
          dropGap <= 35 &&
          (rawDx * lastDroppedDx + rawDy * lastDroppedDy) > 0;
        if (!sustained) {
          lastDroppedAt = now;
          lastDroppedDx = rawDx;
          lastDroppedDy = rawDy;
          droppedSpikes++;
          return null;
        }
      }
    }

    lastDroppedAt = -Infinity;
    lastTime = now;
    recentCount = Math.min(recentCount + 1, 100);
    recentMag = recentCount === 1 ? mag : Math.max(mag, decayedMag * 0.72 + mag * 0.28);
    recentDx = recentCount === 1 ? rawDx : decayedDx * 0.55 + rawDx * 0.45;
    recentDy = recentCount === 1 ? rawDy : decayedDy * 0.55 + rawDy * 0.45;

    out.dx = rawDx;
    out.dy = rawDy;
    return out;
  }

  function getStats() {
    return {
      droppedSpikes,
      recentCount,
      recentMag
    };
  }

  return {
    filter,
    onLockAcquired,
    reset,
    getStats
  };
}
