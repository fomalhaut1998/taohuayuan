import * as THREE from 'three';
import routesCfg from '../data/village-routes.json' with { type: 'json' };
import { chaikinSmooth, resamplePolyline, buildNaturalRoadRibbon } from './road-geometry.js';
import { createVertexColorBaker } from './valley-borderlands-geometry.js';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function makeRng(seed, tag = '') {
  let s = (seed >>> 0) || 20261214;
  for (let i = 0; i < tag.length; i++) {
    s = Math.imul(s ^ tag.charCodeAt(i), 16777619) >>> 0;
  }
  return function next() {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function toPair(p) {
  return Array.isArray(p) ? [p[0], p[1]] : [p.x, p.z];
}

function signedBoxGap(x, z, b) {
  const c = Math.cos(b.rot || 0);
  const s = Math.sin(b.rot || 0);
  const dx = x - b.x;
  const dz = z - b.z;
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const qx = Math.abs(lx) - (b.hw || 0);
  const qz = Math.abs(lz) - (b.hd || 0);
  const outDist = Math.hypot(Math.max(0, qx), Math.max(0, qz));
  const inDist = Math.min(Math.max(qx, qz), 0);
  let nxLocal = 0;
  let nzLocal = 0;
  if (outDist > 0) {
    nxLocal = qx > 0 ? Math.sign(lx) * (qx / outDist) : 0;
    nzLocal = qz > 0 ? Math.sign(lz) * (qz / outDist) : 0;
  } else if (qx > qz) {
    nxLocal = Math.sign(lx) || 1;
  } else {
    nzLocal = Math.sign(lz) || 1;
  }
  return {
    dist: outDist + inDist,
    nx: nxLocal * c + nzLocal * s,
    nz: -nxLocal * s + nzLocal * c
  };
}

function pushOutsideAABB(x, z, box, margin) {
  const cx = (box.xMin + box.xMax) * 0.5;
  const cz = (box.zMin + box.zMax) * 0.5;
  const hw = (box.xMax - box.xMin) * 0.5 + margin;
  const hd = (box.zMax - box.zMin) * 0.5 + margin;
  const dx = x - cx;
  const dz = z - cz;
  const ox = hw - Math.abs(dx);
  const oz = hd - Math.abs(dz);
  if (ox <= 0 || oz <= 0) return [x, z, false];
  if (ox < oz) {
    return [cx + (dx >= 0 ? hw : -hw), z, true];
  }
  return [x, cz + (dz >= 0 ? hd : -hd), true];
}

function collectObstacles(options) {
  const world = options.world || {};
  const village = options.village || null;
  const hinterland = options.hinterland || null;
  const pond = world.terrain?.pond || { x: 68, z: -152, radius: 13, waterRadius: 9.2 };

  const plotBoxes = [];
  for (const blk of world.village?.fields?.blocks || []) {
    const [pw, ph] = blk.plot || [7.4, 7.4];
    for (let r = 0; r < blk.rows; r++) {
      for (let c = 0; c < blk.cols; c++) {
        const xMin = blk.x + c * (pw + blk.gap);
        const zMax = blk.z - r * (ph + blk.gap);
        plotBoxes.push({ xMin, xMax: xMin + pw, zMin: zMax - ph, zMax });
      }
    }
  }

  const allBlockers = [];
  const seen = new Set();
  const pushBlocker = (b, extraPad = 0) => {
    if (!b || b.disabled || !(b.hw > 0 && b.hd > 0) || !Number.isFinite(b.x) || !Number.isFinite(b.z)) return;
    if (seen.has(b)) return;
    seen.add(b);
    const rBound = Math.hypot(b.hw + extraPad, b.hd + extraPad);
    allBlockers.push({
      x: b.x,
      z: b.z,
      hw: b.hw + extraPad,
      hd: b.hd + extraPad,
      rot: b.rot || 0,
      rBound
    });
  };

  for (const h of village?.houseInfo || []) {
    allBlockers.push({
      x: h.x,
      z: h.z,
      hw: (h.w || 6) * 0.5 + 0.55,
      hd: (h.d || 5) * 0.5 + 0.55,
      rot: h.rot || 0,
      rBound: Math.hypot((h.w || 6) * 0.5 + 0.55, (h.d || 5) * 0.5 + 0.55)
    });
  }

  const sources = [
    village?.blockers,
    village?.floraBlockers,
    options.props?.blockers,
    hinterland?.blockers,
    options.villageScenes?.blockers,
    options.villageScenes?.detailBlockers,
    options.mysteryWorld?.blockers,
    options.villageLife?.blockers,
    options.cliff?.blockers,
    options.pondLife?.blockers,
    options.waterworks?.blockers,
    options.leisureGrove?.blockers,
    options.hospitalityFeast?.blockers,
    options.qinHanHomestead?.blockers,
    options.qinHanCompletion?.blockers,
    options.easterEggs?.blockers,
    options.valleyBorderlands?.blockers,
    options.outerWilds?.blockers,
    options.deepHollows?.blockers,
    options.wildsEasterEggs?.blockers,
    options.wulingOutskirts?.blockers,
    options.houseInteriors?.blockers,
    options.exterior?.blockers,
    options.flora?.blockers,
    options.boats?.blockers
  ];
  if (Array.isArray(options.extraBlockers)) {
    for (const arr of options.extraBlockers) sources.push(arr);
  }
  for (const arr of sources) {
    if (!Array.isArray(arr)) continue;
    for (let i = 0; i < arr.length; i++) pushBlocker(arr[i], 0);
  }

  // Spatial cell hash (10m cells) for fast obstacle clearance queries
  const cellSize = 10;
  const grid = new Map();
  for (let i = 0; i < allBlockers.length; i++) {
    const b = allBlockers[i];
    const r = b.rBound + 2.2;
    const x0 = Math.floor((b.x - r) / cellSize);
    const x1 = Math.floor((b.x + r) / cellSize);
    const z0 = Math.floor((b.z - r) / cellSize);
    const z1 = Math.floor((b.z + r) / cellSize);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const key = `${cx}:${cz}`;
        let bucket = grid.get(key);
        if (!bucket) {
          bucket = [];
          grid.set(key, bucket);
        }
        bucket.push(b);
      }
    }
  }

  function queryNearby(x, z) {
    return grid.get(`${Math.floor(x / cellSize)}:${Math.floor(z / cellSize)}`) || null;
  }

  return { pond, plotBoxes, allBlockers, queryNearby };
}

function minBlockerGap(x, z, obs) {
  let best = Infinity;
  const dp = Math.hypot(x - obs.pond.x, z - obs.pond.z) - ((obs.pond.waterRadius ?? 9.2) + 1.2);
  if (dp < best) best = dp;
  const near = obs.queryNearby(x, z);
  if (near) {
    for (let i = 0; i < near.length; i++) {
      const b = near[i];
      if (Math.abs(x - b.x) > b.rBound + 2.0 || Math.abs(z - b.z) > b.rBound + 2.0) continue;
      const g = signedBoxGap(x, z, b).dist;
      if (g < best) best = g;
    }
  }
  for (let i = 0; i < obs.plotBoxes.length; i++) {
    const pb = obs.plotBoxes[i];
    const qx = Math.max(pb.xMin - x, 0, x - pb.xMax);
    const qz = Math.max(pb.zMin - z, 0, z - pb.zMax);
    const inside = qx === 0 && qz === 0;
    const g = inside
      ? -Math.min(x - pb.xMin, pb.xMax - x, z - pb.zMin, pb.zMax - z)
      : Math.hypot(qx, qz);
    if (g < best) best = g;
  }
  return best;
}

function deflectPoint(x, z, obs, margin = 0.92) {
  let px = x;
  let pz = z;
  const minPondR = (obs.pond.waterRadius ?? 9.2) + 1.85;

  for (let pass = 0; pass < 10; pass++) {
    let moved = false;
    // 1. Pond water clearance
    const dp = Math.hypot(px - obs.pond.x, pz - obs.pond.z);
    if (dp < minPondR) {
      const inv = dp > 1e-4 ? 1 / dp : 1;
      px = obs.pond.x + ((px - obs.pond.x) * inv || 1) * minPondR;
      pz = obs.pond.z + ((pz - obs.pond.z) * inv || 0) * minPondR;
      moved = true;
    }
    // 2. Crop plot clearance
    for (let i = 0; i < obs.plotBoxes.length; i++) {
      const res = pushOutsideAABB(px, pz, obs.plotBoxes[i], margin + 0.15);
      if (res[2]) {
        px = res[0];
        pz = res[1];
        moved = true;
      }
    }
    // 3. All world blockers clearance
    const near = obs.queryNearby(px, pz);
    if (near) {
      for (let i = 0; i < near.length; i++) {
        const b = near[i];
        if (Math.abs(px - b.x) > b.rBound + margin + 0.5 || Math.abs(pz - b.z) > b.rBound + margin + 0.5) continue;
        const hit = signedBoxGap(px, pz, b);
        if (hit.dist < margin) {
          const push = margin - hit.dist + 0.08;
          px += hit.nx * push;
          pz += hit.nz * push;
          moved = true;
        }
      }
    }
    if (!moved) break;
  }

  // Fallback spiral search if tightly wedged between two blockers
  if (minBlockerGap(px, pz, obs) < margin - 0.12) {
    let bestX = px;
    let bestZ = pz;
    let bestScore = minBlockerGap(px, pz, obs);
    for (let rad = 0.8; rad <= 5.6; rad += 0.8) {
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const cx = x + Math.cos(a) * rad;
        const cz = z + Math.sin(a) * rad;
        const g = minBlockerGap(cx, cz, obs);
        if (g >= margin) return [cx, cz];
        if (g > bestScore) {
          bestScore = g;
          bestX = cx;
          bestZ = cz;
        }
      }
    }
    return [bestX, bestZ];
  }

  return [px, pz];
}

function segmentMinGap(a, b, obs) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const steps = Math.max(2, Math.ceil(len / 0.35));
  let worst = Infinity;
  let worstPt = null;
  for (let s = 1; s < steps; s++) {
    const u = s / steps;
    const x = a[0] + (b[0] - a[0]) * u;
    const z = a[1] + (b[1] - a[1]) * u;
    const g = minBlockerGap(x, z, obs);
    if (g < worst) {
      worst = g;
      worstPt = [x, z];
    }
  }
  return { gap: worst, pt: worstPt };
}

function prepareRoutePolyline(rawPoints, obs, halfWidth) {
  const margin = Math.max(0.88, halfWidth + 0.34);
  let pts = resamplePolyline(rawPoints, 2.2).map(toPair);
  pts = pts.map(([x, z]) => deflectPoint(x, z, obs, margin));

  // Subdivide any segment whose interior still grazes a blocker and push it around cleanly
  for (let round = 0; round < 5; round++) {
    const next = [pts[0]];
    let splitCount = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = next[next.length - 1];
      const b = pts[i];
      const check = segmentMinGap(a, b, obs);
      if (check.gap < margin - 0.08 && check.pt && Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.75) {
        const pushed = deflectPoint(check.pt[0], check.pt[1], obs, margin + 0.16);
        next.push(pushed);
        splitCount++;
      }
      next.push(b);
    }
    pts = next;
    // Gentle Laplacian smoothing only when it stays safely clear of blockers
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = pts[i][0] * 0.6 + (pts[i - 1][0] + pts[i + 1][0]) * 0.2;
      const mz = pts[i][1] * 0.6 + (pts[i - 1][1] + pts[i + 1][1]) * 0.2;
      if (minBlockerGap(mx, mz, obs) >= margin + 0.06 &&
          segmentMinGap(pts[i - 1], [mx, mz], obs).gap >= margin &&
          segmentMinGap([mx, mz], pts[i + 1], obs).gap >= margin) {
        pts[i] = [mx, mz];
      }
    }
    if (splitCount === 0) break;
  }

  // Final light resample + multi-pass segment verification push after Chaikin corner cutting
  let verified = chaikinSmooth(pts, 1).map(toPair).map(([x, z]) => deflectPoint(x, z, obs, margin));
  for (let pass = 0; pass < 4; pass++) {
    const next = [verified[0]];
    let changed = false;
    for (let i = 1; i < verified.length; i++) {
      const a = next[next.length - 1];
      const b = verified[i];
      const check = segmentMinGap(a, b, obs);
      if (check.gap < margin - 0.06 && check.pt) {
        const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const pushed = deflectPoint(check.pt[0], check.pt[1], obs, margin + 0.18);
        if (segLen > 0.55) {
          next.push(pushed);
        } else {
          // Very short grazing segment: replace b with the safer deflected point
          next.push(pushed);
          changed = true;
          continue;
        }
        changed = true;
      }
      next.push(b);
    }
    verified = next;
    if (!changed) break;
  }
  return verified;
}

function clampRibbonOutsideObstacles(sink, obs, field, lift) {
  const pos = sink.pos;
  for (let i = 0; i < pos.length; i += 3) {
    let vx = pos[i];
    let vz = pos[i + 2];
    let changed = false;
    for (let p = 0; p < obs.plotBoxes.length; p++) {
      const res = pushOutsideAABB(vx, vz, obs.plotBoxes[p], 0.08);
      if (res[2]) {
        vx = res[0];
        vz = res[1];
        changed = true;
      }
    }
    const dp = Math.hypot(vx - obs.pond.x, vz - obs.pond.z);
    const minPondR = (obs.pond.waterRadius ?? 9.2) + 0.5;
    if (dp < minPondR) {
      const inv = dp > 1e-4 ? 1 / dp : 1;
      vx = obs.pond.x + ((vx - obs.pond.x) * inv || 1) * minPondR;
      vz = obs.pond.z + ((vz - obs.pond.z) * inv || 0) * minPondR;
      changed = true;
    }
    if (changed) {
      pos[i] = vx;
      pos[i + 2] = vz;
      pos[i + 1] = field.sample(vx, vz) + lift;
    }
  }
}

function polylineLength(pts) {
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }
  return len;
}

function segDist2D(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  if (l2 < 1e-8) return Math.hypot(px - ax, pz - az);
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1);
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

function trimScatterAlongRoutes(scatter, routes) {
  if (!scatter?.group || !routes.length) return 0;
  let trimmed = 0;
  const mat = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();

  const rBounds = routes.map((r) => {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    const hw = (r.halfWidth || 0.62) + 0.22;
    for (const p of r.points) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minZ) minZ = p[1];
      if (p[1] > maxZ) maxZ = p[1];
    }
    return { points: r.points, hw, minX: minX - hw, maxX: maxX + hw, minZ: minZ - hw, maxZ: maxZ + hw };
  });

  scatter.group.traverse((obj) => {
    if (!obj.isInstancedMesh || !obj.instanceMatrix) return;
    if (!/tuft|flower|grass|fern/i.test(obj.name || '')) return;
    let dirty = false;
    for (let i = 0; i < obj.count; i++) {
      obj.getMatrixAt(i, mat);
      mat.decompose(pos, quat, scl);
      if (scl.y < 0.05) continue;
      let onTread = false;
      for (let r = 0; r < rBounds.length && !onTread; r++) {
        const rb = rBounds[r];
        if (pos.x < rb.minX || pos.x > rb.maxX || pos.z < rb.minZ || pos.z > rb.maxZ) continue;
        const pts = rb.points;
        for (let k = 1; k < pts.length; k++) {
          if (segDist2D(pos.x, pos.z, pts[k - 1][0], pts[k - 1][1], pts[k][0], pts[k][1]) < rb.hw) {
            onTread = true;
            break;
          }
        }
      }
      if (onTread) {
        scl.multiplyScalar(0.001);
        mat.compose(pos, quat, scl);
        obj.setMatrixAt(i, mat);
        dirty = true;
        trimmed++;
      }
    }
    if (dirty) obj.instanceMatrix.needsUpdate = true;
  });
  return trimmed;
}

function bakeRouteAccents(baker, builtRoutes, obs, field, pal, rng) {
  const waystones = [];
  const stepSlabs = [];
  const usedForks = new Set();

  for (const r of builtRoutes) {
    const pts = r.points;
    if (pts.length < 2) continue;

    // 1. Place weathered fork waystones strictly beside junctions, clear of all blockers and treads
    const anchors = [
      { pt: pts[0], next: pts[1] },
      { pt: pts[pts.length - 1], next: pts[pts.length - 2] }
    ];
    for (const anc of anchors) {
      const fKey = `${Math.round(anc.pt[0] / 6)}:${Math.round(anc.pt[1] / 6)}`;
      if (usedForks.has(fKey)) continue;
      const dx = anc.next[0] - anc.pt[0];
      const dz = anc.next[1] - anc.pt[1];
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len;
      const nz = dx / len;
      const firstSide = rng() < 0.5 ? 1 : -1;
      let wx = 0, wz = 0, ok = false;
      for (const side of [firstSide, -firstSide]) {
        const cx = anc.pt[0] + nx * side * (r.halfWidth + 0.65);
        const cz = anc.pt[1] + nz * side * (r.halfWidth + 0.65);
        if (minBlockerGap(cx, cz, obs) >= 0.65) {
          wx = cx;
          wz = cz;
          ok = true;
          break;
        }
      }
      if (!ok) continue;

      usedForks.add(fKey);
      const wy = field.sample(wx, wz);
      const yaw = Math.atan2(dx, dz) + (rng() - 0.5) * 0.45;
      const h = r.tier === 'alley' ? 0.54 + rng() * 0.14 : 0.68 + rng() * 0.22;
      const w = 0.22 + rng() * 0.06;
      const d = 0.16 + rng() * 0.05;
      baker.addBox('solid', wx, wy + h * 0.44, wz, w, h, d, yaw, pal.waystone || '#8D9388', pal.waystoneDark || '#686E65');
      baker.addBox('solid', wx, wy + h * 0.89, wz, w * 0.92, 0.06, d * 0.92, yaw + 0.08, pal.moss || '#6A8652');
      const sx = wx + (dx / len) * 0.32;
      const sz = wz + (dz / len) * 0.32;
      baker.addBox('solid', sx, field.sample(sx, sz) + 0.09, sz, 0.22, 0.20, 0.20, yaw + 0.6, pal.waystoneDark || '#686E65');
      waystones.push({ x: wx, y: wy, z: wz, routeId: r.id, routeName: r.name });
    }

    // 2. Embedded flat flagstone stepping slabs along flagstone alleys & climbs
    if (r.kind === 'flagstone') {
      let acc = 0.8;
      for (let i = 1; i < pts.length; i++) {
        const ax = pts[i - 1][0], az = pts[i - 1][1];
        const bx = pts[i][0], bz = pts[i][1];
        const segLen = Math.hypot(bx - ax, bz - az);
        if (segLen < 0.01) continue;
        const yaw = Math.atan2(bx - ax, bz - az);
        const stepGap = r.tier === 'alley' ? 1.4 : 1.8;
        let t = acc;
        while (t < segLen) {
          const u = t / segLen;
          const sx = ax + (bx - ax) * u;
          const sz = az + (bz - az) * u;
          const sy = field.sample(sx, sz);
          const sw = r.halfWidth * (0.95 + rng() * 0.22);
          const sd = 0.38 + rng() * 0.15;
          baker.addBox('solid', sx, sy + 0.018, sz, sw, 0.048, sd, yaw + (rng() - 0.5) * 0.12, pal.flagstone || '#9BA093', pal.flagstoneDark || '#798075');
          stepSlabs.push({ x: sx, z: sz, routeId: r.id });
          t += stepGap;
        }
        acc = t - segLen;
      }
    }
  }

  return { waystones, stepSlabs };
}

export function createVillageRoutes(options = {}) {
  const {
    field,
    config = routesCfg
  } = options;

  const group = new THREE.Group();
  group.name = 'village-routes';

  if (!config?.enabled || !field?.sample) {
    return {
      group,
      groundMesh: null,
      solidMesh: null,
      blockers: [],
      targets: [],
      layout: { enabled: false, routes: [], waystones: [], totalLengthMeters: 0 },
      update() {},
      getStats: () => ({ enabled: false, routes: 0, waystones: 0, totalLengthMeters: 0, totalTris: 0 }),
      dispose() {}
    };
  }

  const pal = config.palette || {};
  const obs = collectObstacles(options);
  const rng = makeRng(config.seed, 'village-routes');
  const builtRoutes = [];

  for (const spec of config.routes || []) {
    if (!spec || !Array.isArray(spec.points) || spec.points.length < 2) continue;
    const width = Number.isFinite(spec.width) ? spec.width : 1.24;
    const halfWidth = width * 0.5;
    const pts = prepareRoutePolyline(spec.points, obs, halfWidth);
    if (pts.length < 2) continue;
    builtRoutes.push({
      id: spec.id,
      name: spec.name || spec.id,
      tier: spec.tier || 'mountain',
      kind: spec.kind || 'earth',
      width,
      halfWidth,
      vergeWidth: spec.tier === 'alley' ? 0.24 : 0.28,
      points: pts
    });
  }

  const pathField = {
    sample: (x, z) => field.sample(x, z),
    slope: (x, z) => field.slope(x, z),
    colorAt: typeof options.colorAt === 'function'
      ? options.colorAt
      : (typeof options.terrain?.colorAt === 'function' ? options.terrain.colorAt : null)
  };

  const ribbonSink = { pos: [], nor: [], col: [] };
  for (const r of builtRoutes) {
    const isFlagstone = r.kind === 'flagstone';
    const isAlley = r.tier === 'alley';
    const roadColor = isFlagstone
      ? (pal.flagstone || '#9BA093')
      : (isAlley ? (pal.alleyRoad || '#C2B18C') : (pal.mountainRoad || '#BDAE89'));
    const vergeColor = isFlagstone
      ? (pal.flagstoneVerge || '#7A9454')
      : (isAlley ? (pal.alleyVerge || '#819956') : (pal.mountainVerge || '#748E50'));

    buildNaturalRoadRibbon(r.points, {
      field: pathField,
      halfWidth: r.halfWidth,
      lift: 0.018,
      sampleStep: r.tier === 'alley' ? 0.95 : 1.45,
      smoothPasses: 0,
      roadColor,
      vergeColor,
      camber: isFlagstone ? 0.010 : 0.015,
      vergeWidth: r.vergeWidth,
      rutDepth: isFlagstone ? 0.002 : 0.005,
      startFlare: 0.22,
      endFlare: 0.22,
      flareDist: 1.4,
      endFlareDist: 1.4,
      scatterPebbles: false,
      rand: rng,
      sink: ribbonSink
    });
  }

  clampRibbonOutsideObstacles(ribbonSink, obs, field, 0.015);

  const groundMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -3
  });
  const solidMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    flatShading: true
  });

  let groundMesh = null;
  if (ribbonSink.pos.length > 0) {
    const gGeo = new THREE.BufferGeometry();
    gGeo.setAttribute('position', new THREE.Float32BufferAttribute(ribbonSink.pos, 3));
    gGeo.setAttribute('normal', new THREE.Float32BufferAttribute(ribbonSink.nor, 3));
    gGeo.setAttribute('color', new THREE.Float32BufferAttribute(ribbonSink.col, 3));
    gGeo.computeBoundingBox();
    gGeo.computeBoundingSphere();
    groundMesh = new THREE.Mesh(gGeo, groundMat);
    groundMesh.name = 'village-routes-ground';
    groundMesh.castShadow = false;
    groundMesh.receiveShadow = true;
    group.add(groundMesh);
  } else {
    groundMat.dispose();
  }

  const baker = createVertexColorBaker();
  const { waystones, stepSlabs } = bakeRouteAccents(baker, builtRoutes, obs, field, pal, rng);
  const solidMesh = baker.buildMesh('solid', solidMat, 'village-routes-solid');
  if (solidMesh) {
    group.add(solidMesh);
  } else {
    solidMat.dispose();
  }

  const trimmedScatter = trimScatterAlongRoutes(options.scatter, builtRoutes);
  const totalLengthMeters = Math.round(builtRoutes.reduce((acc, r) => acc + polylineLength(r.points), 0));

  const anchorRoute = builtRoutes[0];
  const midPt = anchorRoute?.points?.[Math.floor((anchorRoute.points.length || 1) * 0.4)] || [10.4, -114.0];
  const targets = [
    {
      id: 'village-alleys',
      x: midPt[0],
      y: field.sample(midPt[0], midPt[1]) + 0.65,
      z: midPt[1],
      range: 9.0
    }
  ];

  const layout = {
    enabled: true,
    routes: builtRoutes.map((r) => ({
      id: r.id,
      name: r.name,
      tier: r.tier,
      kind: r.kind,
      width: r.width,
      points: r.points
    })),
    waystones,
    stepSlabsCount: stepSlabs.length,
    totalLengthMeters
  };

  function getStats() {
    const gTris = groundMesh?.geometry?.attributes?.position ? groundMesh.geometry.attributes.position.count / 3 : 0;
    const sTris = solidMesh?.geometry?.attributes?.position ? solidMesh.geometry.attributes.position.count / 3 : 0;
    return {
      enabled: true,
      routes: builtRoutes.length,
      alleyRoutes: builtRoutes.filter((r) => r.tier === 'alley').length,
      mountainRoutes: builtRoutes.filter((r) => r.tier === 'mountain' || r.tier === 'foothill' || r.tier === 'orchard').length,
      waystones: waystones.length,
      stepSlabs: stepSlabs.length,
      trimmedScatter,
      totalLengthMeters,
      groundTris: Math.round(gTris),
      solidTris: Math.round(sTris),
      totalTris: Math.round(gTris + sTris)
    };
  }

  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    if (groundMesh) {
      groundMesh.geometry?.dispose?.();
      groundMesh.material?.dispose?.();
    }
    if (solidMesh) {
      solidMesh.geometry?.dispose?.();
      solidMesh.material?.dispose?.();
    }
    group.removeFromParent?.();
  }

  return {
    group,
    groundMesh,
    solidMesh,
    blockers: [],
    targets,
    layout,
    update() {},
    getStats,
    dispose
  };
}
