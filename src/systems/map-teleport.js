// 舆图缩地传送：支持全图任意选点安全落足（自动避开深水、山崖岩壁、陡坡与建筑碰撞体），
// 并完整同步人物姿态、舟船/落座/静听/飞览/巡游状态、洞口视野剔除、迷雾与第三幕封洞解封。
import { getBlockerGrid } from './spatial-grid.js';
import { sampleGroundSurface } from '../world/ground-surface.js';

const DEFAULT_VALLEY_SPLIT_Z = -26;
const SEARCH_RINGS = [
  { r: 1.5, n: 12 },
  { r: 3.0, n: 12 },
  { r: 5.0, n: 16 },
  { r: 7.5, n: 16 },
  { r: 10.5, n: 20 },
  { r: 14.0, n: 20 },
  { r: 18.0, n: 24 },
  { r: 23.0, n: 24 },
  { r: 29.0, n: 28 },
  { r: 36.0, n: 28 },
  { r: 45.0, n: 32 }
];

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function buildSlitFrame(cliff) {
  if (!cliff || !cliff.slit) return null;
  if (Array.isArray(cliff.slit) && cliff.center && Number.isFinite(cliff.radius)) {
    const cx = cliff.center[0];
    const cz = cliff.center[1];
    const ang = Math.atan2(cliff.slit[1] - cz, cliff.slit[0] - cx);
    const ux = Math.cos(ang);
    const uz = Math.sin(ang);
    return { x: cx + ux * cliff.radius, z: cz + uz * cliff.radius, ux, uz, tx: -uz, tz: ux };
  }
  if (Number.isFinite(cliff.slit.x) && Number.isFinite(cliff.slit.z)) {
    const ang = cliff.slit.angle || 0;
    const ux = Math.cos(ang);
    const uz = Math.sin(ang);
    return { x: cliff.slit.x, z: cliff.slit.z, ux, uz, tx: -uz, tz: ux };
  }
  return null;
}

function isInSlitCorridor(x, z, slitFrame) {
  if (!slitFrame) return false;
  const dx = x - slitFrame.x;
  const dz = z - slitFrame.z;
  const sAlong = dx * slitFrame.ux + dz * slitFrame.uz;
  if (sAlong < -28.0 || sAlong > 18.5) return false;
  const lat = Math.abs(dx * slitFrame.tx + dz * slitFrame.tz);
  return lat <= 2.4;
}

function isInsideCliffSolidArc(x, z, cliff, slitFrame) {
  if (!cliff || !cliff.center || !Number.isFinite(cliff.radius)) return false;
  if (isInSlitCorridor(x, z, slitFrame)) return false;
  const cx = cliff.center[0];
  const cz = cliff.center[1];
  const R = cliff.radius;
  const dx = x - cx;
  const dz = z - cz;
  const r = Math.hypot(dx, dz);
  if (r < R - 9.5 || r > R + 9.5) return false;
  const arcFrom = Number.isFinite(cliff.arcFrom) ? cliff.arcFrom : 0.55;
  const arcTo = Number.isFinite(cliff.arcTo) ? cliff.arcTo : 2.59;
  const ang = Math.atan2(dz, dx);
  return ang >= arcFrom - 0.04 && ang <= arcTo + 0.04;
}

function isInteriorPoint(x, z, cliff) {
  if (!cliff || !cliff.center || !Number.isFinite(cliff.radius)) return false;
  const cx = cliff.center[0];
  const cz = cliff.center[1];
  const R = cliff.radius;
  const arcFrom = Number.isFinite(cliff.arcFrom) ? cliff.arcFrom : 0.55;
  const flankZ = cz + Math.sin(arcFrom) * R;
  return Math.hypot(x - cx, z - cz) < R || z < flankZ;
}

function checkObbPad(b, x, z, pad) {
  const dx = x - b.x;
  const dz = z - b.z;
  const reach = b.hw + b.hd + pad;
  if (dx * dx + dz * dz > reach * reach) return false;
  const ca = Math.cos(b.rot || 0);
  const sa = Math.sin(b.rot || 0);
  const lx = dx * ca - dz * sa;
  const lz = dx * sa + dz * ca;
  return Math.abs(lx) < b.hw + pad && Math.abs(lz) < b.hd + pad;
}

function isBlockerClear(x, z, gy, blockers, pad) {
  if (!Array.isArray(blockers) || !blockers.length) return true;
  const grid = blockers.length >= 24 ? getBlockerGrid(blockers, 8, Math.max(2.0, pad)) : null;
  if (grid) {
    const count = grid.collectPoint(x, z, pad);
    if (count >= 0) {
      const buf = grid.buf;
      for (let k = 0; k < count; k++) {
        const b = blockers[buf[k]];
        if (!b || ((b.hw ?? 0) <= 0 && (b.hd ?? 0) <= 0)) continue;
        if (Number.isFinite(b.maxY) && b.maxY < gy + 0.14) continue;
        if (Number.isFinite(b.minY) && b.minY > gy + 2.0) continue;
        if (checkObbPad(b, x, z, pad)) return false;
      }
      return true;
    }
  }
  for (let i = 0; i < blockers.length; i++) {
    const b = blockers[i];
    if (!b || ((b.hw ?? 0) <= 0 && (b.hd ?? 0) <= 0)) continue;
    if (Number.isFinite(b.maxY) && b.maxY < gy + 0.14) continue;
    if (Number.isFinite(b.minY) && b.minY > gy + 2.0) continue;
    if (checkObbPad(b, x, z, pad)) return false;
  }
  return true;
}

export function clampToPlayableBounds(rawX, rawZ, world, field) {
  const half = Number.isFinite(field?.half) ? field.half - 6 : 380;
  let x = clamp(rawX, -half, half);
  let z = clamp(rawZ, -half, half);

  const cliff = world?.cliff || null;
  const playerCfg = world?.player || {};
  const boundsRadius = Math.max(20, (Number.isFinite(playerCfg.boundsRadius) ? playerCfg.boundsRadius : 230) - 1.5);
  const maxInteriorR = Math.max(40, (Number.isFinite(playerCfg.interiorBoundsRadius) ? playerCfg.interiorBoundsRadius : 196) - 1.5);

  if (cliff && cliff.center && Number.isFinite(cliff.radius)) {
    const cx = cliff.center[0];
    const cz = cliff.center[1];
    const R = cliff.radius;
    const innerR = R - 6.5;
    const outerR = R + 6.5;
    const arcFrom = Number.isFinite(cliff.arcFrom) ? cliff.arcFrom : 0.55;
    const arcTo = Number.isFinite(cliff.arcTo) ? cliff.arcTo : 2.59;
    const flankZ = cz + Math.sin(arcFrom) * R;
    const flankZInner = cz + Math.sin(arcFrom) * innerR - 2.0;
    const flankZOuter = flankZ + 6.5;
    const dx = x - cx;
    const dz = z - cz;
    const r = Math.hypot(dx, dz) || 1e-6;
    const ang = Math.atan2(dz, dx);
    const inInterior = r < R || z < flankZ;
    const rimSealed = ang < arcFrom + 0.06 || ang > arcTo - 0.06;

    if (inInterior) {
      if (rimSealed) {
        if (r > maxInteriorR) {
          const s = maxInteriorR / r;
          x = cx + dx * s;
          z = cz + dz * s;
        }
        const rNow = Math.hypot(x - cx, z - cz);
        if (rNow > innerR - 1.5 && z > flankZInner - 1.0) {
          z = flankZInner - 1.0;
        }
      }
      return { x, z, inInterior: true };
    }

    if (rimSealed) {
      if (r < outerR + 1.5) {
        const s = (outerR + 1.5) / r;
        x = cx + dx * s;
        z = cz + dz * s;
      }
      if (z < flankZOuter + 1.5) {
        z = flankZOuter + 1.5;
      }
    }
    const dist = Math.hypot(x, z);
    if (dist > boundsRadius) {
      const k = boundsRadius / dist;
      x *= k;
      z *= k;
    }
    return { x, z, inInterior: false };
  }

  const dist = Math.hypot(x, z);
  if (dist > boundsRadius) {
    const k = boundsRadius / dist;
    x *= k;
    z *= k;
  }
  return { x, z, inInterior: false };
}

function isWithinPlayableBounds(x, z, world, field, expectInterior) {
  const half = Number.isFinite(field?.half) ? field.half - 6 : 380;
  if (Math.abs(x) > half || Math.abs(z) > half) return false;

  const cliff = world?.cliff || null;
  const playerCfg = world?.player || {};
  const boundsRadius = (Number.isFinite(playerCfg.boundsRadius) ? playerCfg.boundsRadius : 230) - 1.0;
  const maxInteriorR = (Number.isFinite(playerCfg.interiorBoundsRadius) ? playerCfg.interiorBoundsRadius : 196) - 1.0;

  if (cliff && cliff.center && Number.isFinite(cliff.radius)) {
    const cx = cliff.center[0];
    const cz = cliff.center[1];
    const R = cliff.radius;
    const innerR = R - 6.5;
    const outerR = R + 6.5;
    const arcFrom = Number.isFinite(cliff.arcFrom) ? cliff.arcFrom : 0.55;
    const arcTo = Number.isFinite(cliff.arcTo) ? cliff.arcTo : 2.59;
    const flankZ = cz + Math.sin(arcFrom) * R;
    const flankZInner = cz + Math.sin(arcFrom) * innerR - 2.0;
    const flankZOuter = flankZ + 6.5;
    const dx = x - cx;
    const dz = z - cz;
    const r = Math.hypot(dx, dz);
    const ang = Math.atan2(dz, dx);
    const inInterior = r < R || z < flankZ;
    if (expectInterior !== null && inInterior !== expectInterior) return false;
    const rimSealed = ang < arcFrom + 0.06 || ang > arcTo - 0.06;
    if (inInterior) {
      if (rimSealed) {
        if (r > maxInteriorR) return false;
        if (r > innerR - 1.0 && z > flankZInner - 0.5) return false;
      }
      return true;
    }
    if (rimSealed) {
      if (r < outerR + 1.0) return false;
      if (z < flankZOuter + 1.0) return false;
    }
    return Math.hypot(x, z) <= boundsRadius;
  }

  return Math.hypot(x, z) <= boundsRadius;
}

export function resolveSafeTeleportSpot(rawX, rawZ, env = {}) {
  const { world = null, field = null, blockers = [], barrier = null } = env;
  const cliff = env.cliff || world?.cliff || null;
  const terrainCfg = world?.terrain || {};
  const playerCfg = world?.player || {};
  const waterLevel = Number.isFinite(terrainCfg.waterLevel) ? terrainCfg.waterLevel : -1;
  const wadeDepth = Number.isFinite(playerCfg.wadeDepth) ? playerCfg.wadeDepth : 0.9;
  const pond = terrainCfg.pond || null;
  const slitFrame = buildSlitFrame(cliff);
  let caveSealed = false;
  if (Array.isArray(blockers)) {
    for (let i = 0; i < blockers.length; i++) {
      const b = blockers[i];
      if (b && b.source === 'act3-cave-seal' && b.hw > 0 && b.hd > 0) {
        caveSealed = true;
        break;
      }
    }
  }

  const clamped = clampToPlayableBounds(rawX, rawZ, world, field);
  let baseX = clamped.x;
  let baseZ = clamped.z;
  const inSealedSlit = Boolean(caveSealed && isInSlitCorridor(baseX, baseZ, slitFrame));
  if (inSealedSlit && slitFrame) {
    // 封洞状态下点击山口通道（如「山有小口」）：落在封石外侧（南侧）而非被挤入山谷内侧
    baseX = slitFrame.x + slitFrame.ux * 9.5;
    baseZ = slitFrame.z + slitFrame.uz * 9.5;
  }
  const clickedCliffWall = !inSealedSlit && isInsideCliffSolidArc(baseX, baseZ, cliff, slitFrame);
  const expectInterior = inSealedSlit ? false : (clickedCliffWall ? null : isInteriorPoint(baseX, baseZ, cliff));

  function baseMeshHeightAt(x, z) {
    if (!field) return 0;
    if (typeof field.sampleMesh === 'function') return field.sampleMesh(x, z);
    return typeof field.sample === 'function' ? field.sample(x, z) : sampleGroundSurface(field, x, z);
  }

  function evaluate(x, z, strict) {
    if (!isWithinPlayableBounds(x, z, world, field, expectInterior)) return null;
    if (isInsideCliffSolidArc(x, z, cliff, slitFrame)) return null;

    const rawY = baseMeshHeightAt(x, z);
    const surfY = field ? sampleGroundSurface(field, x, z) : 0;
    if (!Number.isFinite(surfY) || !Number.isFinite(rawY)) return null;
    const onRaisedSurface = surfY > rawY + 0.08;

    const minRiverY = strict ? (waterLevel + 0.12) : (waterLevel - Math.min(0.32, wadeDepth * 0.4));
    if (surfY < minRiverY) return null;
    if (pond && Number.isFinite(pond.x) && Number.isFinite(pond.z)) {
      const pondRad = (pond.waterRadius || pond.radius || 9.2) + (strict ? 0.55 : 0.2);
      const pondY = Number.isFinite(pond.waterY) ? pond.waterY : waterLevel;
      if (Math.hypot(x - pond.x, z - pond.z) < pondRad && surfY < pondY + 0.10) {
        return null;
      }
    }

    const slope = typeof field?.slope === 'function' ? field.slope(x, z) : 0;
    const maxSlope = strict ? 0.78 : 1.28;
    if (!onRaisedSurface && Number.isFinite(slope) && slope > maxSlope) return null;

    const pad = strict ? 0.56 : 0.46;
    if (!isBlockerClear(x, z, surfY, blockers, pad)) return null;

    return { x, y: surfY, z, slope: Number.isFinite(slope) ? slope : 0 };
  }

  let chosen = evaluate(baseX, baseZ, true);

  if (!chosen) {
    for (let pass = 0; pass < 2 && !chosen; pass++) {
      const strict = pass === 0;
      for (let ri = 0; ri < SEARCH_RINGS.length && !chosen; ri++) {
        const ring = SEARCH_RINGS[ri];
        let best = null;
        let bestScore = Infinity;
        for (let k = 0; k < ring.n; k++) {
          const ang = (k / ring.n) * Math.PI * 2;
          const cx = baseX + Math.cos(ang) * ring.r;
          const cz = baseZ + Math.sin(ang) * ring.r;
          const cand = evaluate(cx, cz, strict);
          if (!cand) continue;
          const distToClick = Math.hypot(cx - rawX, cz - rawZ);
          const score = distToClick + cand.slope * 2.2;
          if (score < bestScore) {
            bestScore = score;
            best = cand;
          }
        }
        if (best) chosen = best;
      }
    }
  }

  if (!chosen) {
    const fallbackY = field ? sampleGroundSurface(field, baseX, baseZ) : 0;
    chosen = { x: baseX, y: Math.max(fallbackY, waterLevel - wadeDepth), z: baseZ };
  }

  // Final barrier resolve so the landed player never clips an adjacent OBB
  const probe = { x: chosen.x, y: chosen.y, z: chosen.z, vx: 0, vz: 0, airborne: false, onObstacle: false };
  barrier?.resolve?.(probe, 0.42);
  const finalBounds = clampToPlayableBounds(probe.x, probe.z, world, field);
  const finalX = Math.round(finalBounds.x * 100) / 100;
  const finalZ = Math.round(finalBounds.z * 100) / 100;
  const rawFinalY = field ? sampleGroundSurface(field, finalX, finalZ) : chosen.y;
  const finalY = Math.max(Number.isFinite(rawFinalY) ? rawFinalY : 0, waterLevel - wadeDepth);

  const shift = Math.hypot(finalX - rawX, finalZ - rawZ);
  const adjusted = shift > 0.6;
  const suggestedYaw = shift > 1.2
    ? Math.atan2(-(rawX - finalX), -(rawZ - finalZ))
    : null;

  return {
    x: finalX,
    y: finalY,
    z: finalZ,
    adjusted,
    shift,
    suggestedYaw
  };
}

export function createMapTeleport(deps = {}) {
  const {
    world = null,
    field = null,
    blockers = [],
    barrier = null,
    player = null,
    avatar = null,
    camera = null,
    sound = null,
    mountains = null,
    petals = null,
    valleySplitZ = DEFAULT_VALLEY_SPLIT_Z,
    getMap = () => deps.map || null,
    getJournal = () => deps.journal || null,
    getScrollStudio = () => deps.scrollStudio || null,
    getTravelerGuide = () => deps.travelerGuide || null,
    getGodFlight = () => deps.godFlight || null,
    getRiverSkiff = () => deps.riverSkiff || null,
    getSituationalRest = () => deps.situationalRest || null,
    getQuiet = () => deps.quiet || null,
    getDialogue = () => deps.dialogue || null,
    getAct3Finale = () => deps.act3Finale || null,
    getPortalVisibility = () => deps.portalVisibility || null,
    getSessionResume = () => deps.sessionResume || null,
    doc = typeof document !== 'undefined' ? document : null,
    win = typeof window !== 'undefined' ? window : null
  } = deps;

  let count = 0;
  let lastTeleport = null;
  let flashEl = null;
  let flashTimer = 0;
  let disposed = false;

  function triggerInkFlash() {
    if (!doc?.body || !doc?.createElement || disposed) return;
    const reduced = Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    if (reduced) return;
    if (!flashEl) {
      flashEl = doc.getElementById?.('teleport-flash') || null;
      if (!flashEl) {
        flashEl = doc.createElement('div');
        flashEl.id = 'teleport-flash';
        flashEl.className = 'teleport-flash';
        flashEl.setAttribute?.('aria-hidden', 'true');
        doc.body.appendChild?.(flashEl);
      }
    }
    if (flashTimer && win?.clearTimeout) {
      win.clearTimeout(flashTimer);
      flashTimer = 0;
    }
    flashEl.classList?.remove?.('is-active');
    // Force layout flush so consecutive teleports replay the brief fade cleanly
    void flashEl.offsetWidth;
    flashEl.classList?.add?.('is-active');
    if (win?.setTimeout) {
      flashTimer = win.setTimeout(() => {
        flashTimer = 0;
        flashEl?.classList?.remove?.('is-active');
      }, 380);
    }
  }

  function resolveSafeSpot(x, z) {
    return resolveSafeTeleportSpot(x, z, {
      world,
      field,
      blockers,
      barrier,
      cliff: world?.cliff || null
    });
  }

  function teleportTo(target) {
    if (disposed || !target || !player?.state) return null;
    const rawX = Number(target.x);
    const rawZ = Number(target.z);
    if (!Number.isFinite(rawX) || !Number.isFinite(rawZ)) return null;

    const map = getMap();
    const journal = getJournal();
    const scrollStudio = getScrollStudio();
    const travelerGuide = getTravelerGuide();
    const godFlight = getGodFlight();
    const riverSkiff = getRiverSkiff();
    const situationalRest = getSituationalRest();
    const quiet = getQuiet();
    const dialogue = getDialogue();
    const act3Finale = getAct3Finale();
    const portalVisibility = getPortalVisibility();
    const sessionResume = getSessionResume();

    // 1. Cleanly exit conflicting overlays and active movement modes
    if (scrollStudio?.isOpen?.()) scrollStudio.close?.();
    if (journal?.isOpen?.()) journal.close?.();
    if (map?.isOpen?.()) map.close?.();
    if (travelerGuide?.cruiseActive) travelerGuide.stopCruise?.();
    if (godFlight?.active) godFlight.exit?.();
    if (riverSkiff?.isAboard?.()) riverSkiff.disembark?.();
    if (situationalRest?.active) situationalRest.standUp?.(true);
    if (quiet?.active) quiet.exit?.();
    if (dialogue?.isOpen?.()) dialogue.close?.();

    // 2. Unseal Act 3 cave if teleporting back into the valley
    let unsealedAct3 = false;
    if (rawZ < valleySplitZ && act3Finale?.getState?.()?.caveSealed) {
      act3Finale.reset?.({ respawn: false, resetDialogue: false });
      unsealedAct3 = true;
    }

    // 3. Resolve safe dry walkable landing spot (avoiding water, cliff walls, steep faces, and blockers)
    const safe = resolveSafeSpot(rawX, rawZ);

    const st = player.state;
    const nextYaw = Number.isFinite(Number(target.yaw))
      ? Number(target.yaw)
      : (Number.isFinite(safe.suggestedYaw) ? safe.suggestedYaw : (st.yaw || 0));

    st.aboardSkiff = false;
    st.still = false;
    st.seated = false;
    st.seatId = null;
    st.x = safe.x;
    st.y = safe.y;
    st.z = safe.z;
    st.vx = 0;
    st.vy = 0;
    st.vz = 0;
    st.speed = 0;
    st.grounded = true;
    st.airborne = false;
    st.onObstacle = false;
    st.jumpHeight = 0;
    st.jumpPhase = 0;
    st.landImpulse = 0;
    st.yaw = nextYaw;
    st.targetYaw = nextYaw;
    st.camYaw = nextYaw;
    st.pitch = 0;
    st.targetPitch = 0;
    st.camPitch = 0;
    player.clearInput?.();

    if (camera) {
      player.syncCamera?.(camera);
      portalVisibility?.update?.(camera, false);
      mountains?.position?.set?.(camera.position.x, 0, camera.position.z);
      petals?.fill?.(camera.position.x, camera.position.y + 1.5, camera.position.z);
    }
    if (avatar?.update) {
      avatar.update(0.016, 0, st);
    }

    // 4. Sync map fog, region, destination state, and toast feedback
    const placeLabel = typeof target.name === 'string' && target.name.trim()
      ? target.name.trim()
      : (map?.regionAt?.(safe.x, safe.z) || '桃花源');

    map?.onTeleported?.({
      x: safe.x,
      z: safe.z,
      rawX,
      rawZ,
      targetId: target.id || null,
      name: placeLabel,
      adjusted: safe.adjusted,
      unsealedAct3
    });

    // 5. Gentle ink-wash visual pulse, guqin harmonic, and session persistence
    triggerInkFlash();
    try {
      sound?.unlock?.();
      sound?.guqinPluck?.(safe.x, safe.z, 2);
    } catch (_) {}
    sessionResume?.saveNow?.(false);

    count++;
    lastTeleport = {
      x: safe.x,
      y: safe.y,
      z: safe.z,
      rawX,
      rawZ,
      yaw: nextYaw,
      adjusted: safe.adjusted,
      unsealedAct3,
      name: placeLabel
    };
    return lastTeleport;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (flashTimer && win?.clearTimeout) {
      win.clearTimeout(flashTimer);
      flashTimer = 0;
    }
    flashEl?.remove?.();
    flashEl = null;
  }

  return {
    resolveSafeSpot,
    teleportTo,
    getStats: () => ({ count, lastTeleport }),
    dispose
  };
}
