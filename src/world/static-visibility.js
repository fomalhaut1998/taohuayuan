import * as THREE from 'three';
import { isSkyAppearanceMaterial } from '../systems/scene-appearance.js';

const STATIC_ROOTS = new Set(['flora', 'scatter', 'village', 'house-interiors', 'hinterland', 'cliff', 'fallen-petals', 'exterior-exploration', 'habitat-details', 'pond-life', 'waterworks', 'leisure-grove', 'valley-borderlands', 'qianmo-paths', 'village-routes', 'outer-wilds', 'deep-hollows']);
const managedSources = new WeakSet();
// Only audited, fully baked, opaque single-material batches; never arbitrary meshes.
const STATIC_MESH_NAME = /^(terrain|ground-patch|houses-tiles|house-interiors-static|village-props|village-scenes-(solid|botanical|ground)|village-life-(solid|botanical|ground)|exterior-exploration-(solid|botanical|ground)|habitat-details-(solid|botanical|ground)|pond-life-(surface|underwater|shore)|waterworks-(static|water|stone-v-weir|mortar-grain|axle-frames)|leisure-grove-(solid|foliage)|valley-borderlands-(solid|ground|water)|qianmo-paths-(ground|solid)|village-routes-(ground|solid)|qin-han-static|qin-han-completion-static|easter-eggs-static|outer-wilds-static|outer-wilds-exterior-static|deep-hollows-static|wuling-outskirts-(ext|int)-(solid|foliage)|seasonal-road-(ext-)?(spring|summer|autumn|winter)|phenology-(spring|summer|autumn)-vignette)$/;
const DYNAMIC_NAME = /^(people|person|fauna|fish|boats?|petals|rain|interaction|mysteries|player)(-|$)/;

/**
 * Conservative per-instance frustum compaction, not distance/occlusion/LOD culling.
 * Construct after static world creation, then replace renderer.render(scene,camera)
 * with visibility.render(renderer,camera). update(camera) only computes buffers;
 * it does NOT change normal scene rendering. dispose() removes all owned proxies.
 *
 * Originals retain matrices, colors, count and instance IDs, including raycasts.
 * One identity-child proxy replaces each eligible source draw ONLY inside render;
 * finally restores source materials even if rendering throws. Proxies never raycast.
 * Geometry/materials are shared (weather tint/uniform changes remain live).
 * Audited terrain/props/scenes/life single-material baked meshes also use one
 * owned compact index proxy per source. Every triangle is assigned once to a
 * fixed XZ page; culling uses the full transformed union bounds of its vertices,
 * never centroids or cuts. All vertex attributes stay shared, originals untouched.
 *
 * options.roots: audited static Object3D roots (default: known static world roots).
 * options.exclude: objects/subtrees that must never be optimized (e.g. targets).
 * options.cellSize: local XZ page width for audited baked meshes (default 24).
 * Baked meshes with groups, partial ranges or custom vertex shaders are skipped.
 * options.include(mesh): additional filter, never overrides safety exclusions.
 * options.allowShader(mesh): explicit audit assertion that a custom vertex shader
 * stays inside the geometry box union local origin and does not use gl_InstanceID.
 * Reeds wind, skinning, morphs, custom instance attributes, transparent blending,
 * custom render callbacks and shadow casters are skipped. Do not opt dynamic roots
 * into this helper. Geometry/instance edits must set their attribute.needsUpdate;
 * topology/capacity changes require dispose() and recreation. No render-time world
 * mutation or nested rendering; unsupported cameras safely use original rendering.
 *
 * Storage O(instances + baked triangle indices), <=6 tests per instance/page; no per-frame
 * arrays/objects in this helper after initial bounds setup. GPU upload only when
 * selection/source data changes. Stats count all managed candidates, not actual
 * renderer.info submissions (original visibility/layers/whole-source frustum gates
 * still apply). CPU upload/copy cost trades against reduced vertex processing.
 */
export function optimizeStaticVisibility(scene, options = {}) {
  const roots = options.roots ? new Set(options.roots) : null;
  const extraRoots = options.extraRoots ? new Set(options.extraRoots) : null;
  const excluded = new Set(options.exclude || []);
  const margin = options.margin ?? 0.0001;
  const cellSize = options.cellSize ?? 24;
  const getCellSize = typeof options.getCellSize === 'function' ? options.getCellSize : null;
  const getMaxDistance = typeof options.getMaxDistance === 'function' ? options.getMaxDistance : null;
  const getLod = typeof options.getLod === 'function' ? options.getLod : null;
  const cliffPortal = options.cliffPortal || null;
  const cullSchedule = options.cullSchedule || null;
  const useGuardBand = Boolean(cullSchedule && Number(cullSchedule.guardPos) > 0);
  const guardPos = useGuardBand ? Math.max(0.25, Number(cullSchedule.guardPos) || 1.45) : 0;
  const guardAngle = useGuardBand ? Math.max(0.01, Number(cullSchedule.guardAngle) || 0.068) : 0;
  const guardCohorts = useGuardBand ? Math.max(1, Math.min(8, Math.floor(Number(cullSchedule.cohorts) || 4))) : 1;
  const hardPosSq = (guardPos * 0.90) * (guardPos * 0.90);
  const softPosSq = (guardPos * 0.25) * (guardPos * 0.25);
  const tunnelGuardPos = Math.min(guardPos, 0.72);
  const tunnelHardPosSq = (tunnelGuardPos * 0.86) * (tunnelGuardPos * 0.86);
  const tunnelSoftPosSq = (tunnelGuardPos * 0.26) * (tunnelGuardPos * 0.26);
  const cosHard = Math.cos(guardAngle * 0.90);
  const cosSoft = Math.cos(guardAngle * 0.28);
  const hardFovDiff = guardAngle * 0.85;
  const softFovDiff = guardAngle * 0.25;
  let scheduleTick = 0;
  let camFx = 0, camFy = 0, camFz = -1;
  let camUx = 0, camUy = 1, camUz = 0;
  let camP0 = 0, camP5 = 0, camHalfFovY = 0, camAspect = 1;
  if (!Number.isFinite(cellSize) || cellSize <= 0) throw new RangeError('Visibility cell size must be finite and positive');
  if (!Number.isFinite(margin) || margin < 0) throw new RangeError('Visibility margin must be finite and nonnegative');
  let cullCamX = 0, cullCamY = 0, cullCamZ = 0, cullMaxDistSq = Infinity;
  let cullPortalMode = 0, cullPortalCx = 0, cullPortalCz = 0, cullPortalRInSq = 0, cullPortalROutSq = 0, cullPortalFlankZ = 0;
  let cullPortalUx = 0, cullPortalUz = 1, cullPortalSlitDotU = 0;
  let cullTunnelHideExt = false, prevTunnelHideExt = false;
  let portalOuterHidden = false, portalTunnelExtHidden = false;
  let wLx = 0, wLz = 0, wLd = 0, wLox = 0, wLoz = 2;
  let wRx = 0, wRz = 0, wRd = 0, wRox = 0, wRoz = 2;
  let wSmaxX = 0, wSmaxZ = 2, wSminX = 0, wSminZ = 2;
  let p0x = 0, p0y = 0, p0z = 0, p0w = 0, p0ox = 0, p0oy = 1, p0oz = 2;
  let p1x = 0, p1y = 0, p1z = 0, p1w = 0, p1ox = 0, p1oy = 1, p1oz = 2;
  let p2x = 0, p2y = 0, p2z = 0, p2w = 0, p2ox = 0, p2oy = 1, p2oz = 2;
  let p3x = 0, p3y = 0, p3z = 0, p3w = 0, p3ox = 0, p3oy = 1, p3oz = 2;
  let p4x = 0, p4y = 0, p4z = 0, p4w = 0, p4ox = 0, p4oy = 1, p4oz = 2;
  let p5x = 0, p5y = 0, p5z = 0, p5w = 0, p5ox = 0, p5oy = 1, p5oz = 2;
  const hiddenMaterial = new THREE.MeshBasicMaterial({ visible: false });
  const frustum = new THREE.Frustum();
  const guardFrustum = new THREE.Frustum();
  const projection = new THREE.Matrix4();
  const guardProjection = new THREE.Matrix4();
  const instance = new THREE.Matrix4();
  const combined = new THREE.Matrix4();
  const localBox = new THREE.Box3();
  const worldBox = new THREE.Box3();
  const origin = new THREE.Vector3();
  const point = new THREE.Vector3();
  const entries = [];
  const stats = { batches: 0, instances: 0, visibleInstances: 0, culledInstances: 0, trianglesBefore: 0, trianglesAfter: 0, staticMeshes: 0, pages: 0, visiblePages: 0 };
  const prevProj = new Float64Array(16);
  let hasCache = false;
  let prevCamX = 0, prevCamY = 0, prevCamZ = 0, prevMaxDistSq = -1;
  let prevPortalMode = 999, prevPortalCx = 0, prevPortalCz = 0, prevPortalRInSq = 0, prevPortalROutSq = 0, prevPortalFlankZ = 0;
  let disposed = false;
  let rendering = false;

  function isTreeVisible(obj) {
    for (let p = obj; p; p = p.parent) {
      if (!p.visible) return false;
    }
    return true;
  }

  function eligible(mesh) {
    if (managedSources.has(mesh) || !mesh.isMesh || mesh.isSkinnedMesh || mesh.castShadow || mesh.morphTexture) return false;
    const paged = !mesh.isInstancedMesh && STATIC_MESH_NAME.test(mesh.name);
    if (!paged && (!mesh.isInstancedMesh || mesh.instanceMatrix.usage !== THREE.StaticDrawUsage)) return false;
    let inRoot = paged && !roots;
    for (let p = mesh; p; p = p.parent) {
      if (excluded.has(p) || DYNAMIC_NAME.test(p.name) || p.userData.dynamic || p.userData.interactive || p.userData.staticVisibility === false) return false;
      if (roots ? roots.has(p) : (STATIC_ROOTS.has(p.name) || (extraRoots && extraRoots.has(p.name)))) inRoot = true;
    }
    if (!inRoot || (options.include && !options.include(mesh))) return false;
    if (mesh.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender || mesh.onAfterRender !== THREE.Object3D.prototype.onAfterRender) return false;
    const geometry = mesh.geometry;
    if (Object.keys(geometry.morphAttributes).length || !geometry.attributes.position) return false;
    for (const attribute of Object.values(geometry.attributes)) if (attribute.isInstancedBufferAttribute || attribute.isInterleavedBufferAttribute || attribute.usage !== THREE.StaticDrawUsage) return false;
    if (paged && (geometry.index?.usage === THREE.DynamicDrawUsage || (geometry.index?.count ?? geometry.attributes.position.count) % 3 !== 0 || Array.isArray(mesh.material) || geometry.groups.length || geometry.drawRange.start !== 0 || geometry.drawRange.count < (geometry.index?.count ?? geometry.attributes.position.count))) return false;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      if (!material || material.isShaderMaterial || material.isRawShaderMaterial || material.transparent || material.displacementMap) return false;
      if (material.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile && !isSkyAppearanceMaterial(material) && !options.allowShader?.(mesh)) return false;
    }
    return !mesh.instanceColor || (mesh.instanceColor.itemSize === 3 && !mesh.instanceColor.isInterleavedBufferAttribute);
  }

  function createPages(source) {
    const geometry = source.geometry, position = geometry.attributes.position, index = geometry.index;
    const capacity = index ? index.count : position.count;
    const pageCell = getCellSize ? Math.max(0.1, Number(getCellSize(source)) || cellSize) : cellSize;
    const buckets = new Map();
    // Every triangle belongs to exactly one page, but its WHOLE bounds are kept.
    // Grouping is camera-independent. Crossing a cell edge never clips a triangle.
    for (let t = 0; t + 2 < capacity; t += 3) {
      const a = index ? index.getX(t) : t, b = index ? index.getX(t + 1) : t + 1, c = index ? index.getX(t + 2) : t + 2;
      const x = Math.floor((position.getX(a) + position.getX(b) + position.getX(c)) / (3 * pageCell));
      const z = Math.floor((position.getZ(a) + position.getZ(b) + position.getZ(c)) / (3 * pageCell));
      const key = x + ':' + z;
      let bucket = buckets.get(key);
      if (!bucket) { bucket = []; buckets.set(key, bucket); }
      bucket.push(a, b, c);
    }
    const pages = Array.from(buckets.values(), indices => ({ indices: new Uint32Array(indices), box: new THREE.Box3() }));
    const renderGeometry = new THREE.BufferGeometry();
    for (const name of Object.keys(geometry.attributes)) renderGeometry.setAttribute(name, geometry.attributes[name]);
    renderGeometry.setIndex(new THREE.BufferAttribute(new Uint32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage));
    renderGeometry.setDrawRange(0, 0);
    const proxy = new THREE.Mesh(renderGeometry, source.material);
    return { kind: 'pages', source, proxy, geometry, originalIndex: index, indexVersion: index?.version ?? -1, capacity,
      pages, bounds: new Float64Array(pages.length * 6), indices: new Uint32Array(pages.length), visiblePages: -1, indexCount: 0,
      world: new THREE.Matrix4(), positionVersion: -1, material: source.material, raycast: source.raycast, chunks: null, wasHidden: false };
  }

  function attachEntries(rootObj) {
    if (!rootObj || typeof rootObj.traverse !== 'function') return 0;
    const added = [];
    // Traverse before attaching proxies; never accidentally include our own children.
    rootObj.traverse(source => {
      if (!eligible(source)) return;
      const capacity = source.instanceMatrix?.count;
      const entry = source.isInstancedMesh ? {
        kind: 'instances', source, capacity, bounds: new Float64Array(capacity * 6), indices: new Uint32Array(capacity),
        world: new THREE.Matrix4(), matrixVersion: -1, colorVersion: -1, positionVersion: -1, count: -1,
        material: source.material, raycast: source.raycast,
        triangleCount: (source.geometry.index ? source.geometry.index.count : source.geometry.attributes.position.count) / 3,
        dirty: true, chunks: null, wasHidden: false,
        proxy: new THREE.InstancedMesh(source.geometry, source.material, capacity)
      } : createPages(source);
      entry.extraMargin = options.extraMargin ? (Number(options.extraMargin(source)) || 0) : 0;
      entry.cullValid = false;
      entry.cullX = 0; entry.cullY = 0; entry.cullZ = 0;
      entry.cullFx = 0; entry.cullFy = 0; entry.cullFz = -1;
      entry.cullUx = 0; entry.cullUy = 1; entry.cullUz = 0;
      entry.cullP0 = 0; entry.cullP5 = 0; entry.cullHalfFovY = 0; entry.cullAspect = 1;
      entry.cullPortal = 999; entry.cullTunnelExt = false;
      let keepHorizon = source.name === 'terrain';
      for (let p = source; p && !keepHorizon; p = p.parent) if (p.name === 'cliff') keepHorizon = true;
      entry.keepHorizon = keepHorizon;
      const proxy = entry.proxy;
      proxy.name = 'static-visibility:' + source.name;
      proxy.matrixAutoUpdate = false;
      proxy.frustumCulled = false; // Full transformed instance boxes are tested below.
      proxy.visible = false;
      proxy.raycast = function () {};
      if (proxy.isInstancedMesh) {
        proxy.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        if (source.instanceColor) proxy.instanceColor = new THREE.InstancedBufferAttribute(new source.instanceColor.array.constructor(source.instanceColor.array.length), 3, source.instanceColor.normalized).setUsage(THREE.DynamicDrawUsage);
        if (getLod) {
          const lodSpec = getLod(source);
          if (lodSpec && lodSpec.geometry && Number.isFinite(lodSpec.distance) && lodSpec.distance > 0) {
            const lodGeo = lodSpec.geometry;
            const lodProxy = new THREE.InstancedMesh(lodGeo, source.material, capacity);
            lodProxy.name = 'static-visibility-lod:' + source.name;
            lodProxy.matrixAutoUpdate = false;
            lodProxy.frustumCulled = false;
            lodProxy.visible = false;
            lodProxy.raycast = function () {};
            lodProxy.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            if (source.instanceColor) {
              lodProxy.instanceColor = new THREE.InstancedBufferAttribute(
                new source.instanceColor.array.constructor(source.instanceColor.array.length),
                3,
                source.instanceColor.normalized
              ).setUsage(THREE.DynamicDrawUsage);
            }
            const hys = Math.max(0, Number(lodSpec.hysteresis ?? 8));
            const dNear = lodSpec.distance + hys;
            const dFar = Math.max(0, lodSpec.distance - hys);
            entry.lod = {
              geometry: lodGeo,
              proxy: lodProxy,
              indices: new Uint32Array(capacity),
              prevLod: null,
              stayNearSq: dNear * dNear,
              stayFarSq: dFar * dFar,
              triangleCount: (lodGeo.index ? lodGeo.index.count : lodGeo.attributes.position.count) / 3,
              syncGeometry: typeof lodSpec.syncGeometry === 'function' ? lodSpec.syncGeometry : null,
              colorAttrVersion: source.geometry.attributes.color?.version ?? -1,
              colorVersion: -1,
              dirty: true
            };
          }
        }
      }
      // Raycaster intentionally ignores Object3D.visible. Keep source hits/IDs even
      // during the render transaction, with the ORIGINAL material side semantics.
      entry.raycastWrapper = function (raycaster, hits) {
        const material = this.material;
        if (rendering) this.material = entry.material;
        try { return entry.raycast.call(this, raycaster, hits); }
        finally { this.material = material; }
      };
      added.push(entry);
      entries.push(entry);
    });
    for (let i = 0; i < added.length; i++) {
      const entry = added[i];
      managedSources.add(entry.source);
      entry.source.add(entry.proxy);
      if (entry.lod) entry.source.add(entry.lod.proxy);
      entry.source.raycast = entry.raycastWrapper;
    }
    if (added.length > 0 || stats.batches !== entries.length) {
      stats.batches = entries.length;
      stats.staticMeshes = entries.filter(entry => entry.kind === 'pages').length;
      stats.pages = entries.reduce((sum, entry) => sum + (entry.pages?.length || 0), 0);
      hasCache = false;
    }
    return added.length;
  }

  attachEntries(scene);

  function rebuildChunks(entry, count) {
    if (count < 64) {
      entry.chunks = null;
      return;
    }
    const b = entry.bounds;
    const buckets = new Map();
    for (let i = 0; i < count; i++) {
      const o = i * 6;
      const cx = (b[o] + b[o + 3]) * 0.5;
      const cz = (b[o + 2] + b[o + 5]) * 0.5;
      const gx = Math.floor(cx / 36);
      const gz = Math.floor(cz / 36);
      const key = (gx + 32768) * 65536 + (gz + 32768);
      let list = buckets.get(key);
      if (!list) { list = []; buckets.set(key, list); }
      list.push(i);
    }
    const chunks = [];
    for (const list of buckets.values()) {
      const cb = new Float64Array(6);
      cb[0] = cb[1] = cb[2] = Infinity;
      cb[3] = cb[4] = cb[5] = -Infinity;
      const items = new Uint32Array(list);
      for (let k = 0; k < items.length; k++) {
        const o = items[k] * 6;
        if (b[o] < cb[0]) cb[0] = b[o];
        if (b[o + 1] < cb[1]) cb[1] = b[o + 1];
        if (b[o + 2] < cb[2]) cb[2] = b[o + 2];
        if (b[o + 3] > cb[3]) cb[3] = b[o + 3];
        if (b[o + 4] > cb[4]) cb[4] = b[o + 4];
        if (b[o + 5] > cb[5]) cb[5] = b[o + 5];
      }
      chunks.push({ b: cb, items, wasActive: true });
    }
    entry.chunks = chunks;
  }

  function rebuildBounds(entry) {
    const source = entry.source;
    const geometry = source.geometry;
    geometry.computeBoundingBox();
    localBox.copy(geometry.boundingBox).expandByPoint(origin);
    const count = source.count;
    const expand = margin + (entry.extraMargin || 0);
    for (let i = 0; i < count; i++) {
      instance.fromArray(source.instanceMatrix.array, i * 16);
      combined.multiplyMatrices(source.matrixWorld, instance);
      worldBox.copy(localBox).applyMatrix4(combined).expandByScalar(expand);
      const b = entry.bounds, offset = i * 6;
      b[offset] = worldBox.min.x; b[offset + 1] = worldBox.min.y; b[offset + 2] = worldBox.min.z;
      b[offset + 3] = worldBox.max.x; b[offset + 4] = worldBox.max.y; b[offset + 5] = worldBox.max.z;
    }
    rebuildChunks(entry, count);
    entry.world.copy(source.matrixWorld);
    entry.matrixVersion = source.instanceMatrix.version;
    entry.positionVersion = geometry.attributes.position.version;
    entry.count = count;
    entry.triangleCount = (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3;
    entry.dirty = true;
  }

  function classifyChunkFrustum(b) {
    let allIn = true;
    let dMax = p0x * b[p0ox] + p0y * b[p0oy] + p0z * b[p0oz] + p0w;
    if (dMax < 0) return 0;
    if (allIn && p0x * b[3 - p0ox] + p0y * b[5 - p0oy] + p0z * b[7 - p0oz] + p0w < 0) allIn = false;
    dMax = p1x * b[p1ox] + p1y * b[p1oy] + p1z * b[p1oz] + p1w;
    if (dMax < 0) return 0;
    if (allIn && p1x * b[3 - p1ox] + p1y * b[5 - p1oy] + p1z * b[7 - p1oz] + p1w < 0) allIn = false;
    dMax = p2x * b[p2ox] + p2y * b[p2oy] + p2z * b[p2oz] + p2w;
    if (dMax < 0) return 0;
    if (allIn && p2x * b[3 - p2ox] + p2y * b[5 - p2oy] + p2z * b[7 - p2oz] + p2w < 0) allIn = false;
    dMax = p3x * b[p3ox] + p3y * b[p3oy] + p3z * b[p3oz] + p3w;
    if (dMax < 0) return 0;
    if (allIn && p3x * b[3 - p3ox] + p3y * b[5 - p3oy] + p3z * b[7 - p3oz] + p3w < 0) allIn = false;
    dMax = p4x * b[p4ox] + p4y * b[p4oy] + p4z * b[p4oz] + p4w;
    if (dMax < 0) return 0;
    if (allIn && p4x * b[3 - p4ox] + p4y * b[5 - p4oy] + p4z * b[7 - p4oz] + p4w < 0) allIn = false;
    dMax = p5x * b[p5ox] + p5y * b[p5oy] + p5z * b[p5oz] + p5w;
    if (dMax < 0) return 0;
    if (allIn && p5x * b[3 - p5ox] + p5y * b[5 - p5oy] + p5z * b[7 - p5oz] + p5w < 0) allIn = false;
    return allIn ? 2 : 1;
  }

  function chunkPortalAcceptsAll(cb) {
    if (cullPortalMode === 0 || cb[1] >= 24) return true;
    if (cullPortalMode === 2) return false;
    if (cullPortalMode < 0) {
      if (cb[5] <= cullPortalFlankZ + 8) return true;
      const adx0 = cullPortalCx - cb[0], adx1 = cullPortalCx - cb[3];
      const adz0 = cullPortalCz - cb[2], adz1 = cullPortalCz - cb[5];
      const rx = Math.abs(adx0) > Math.abs(adx1) ? adx0 : adx1;
      const rz = Math.abs(adz0) > Math.abs(adz1) ? adz0 : adz1;
      return rx * rx + rz * rz <= cullPortalROutSq;
    }
    if (cb[2] < cullPortalFlankZ - 12) return false;
    const rdx = cullPortalCx < cb[0] ? cb[0] - cullPortalCx : (cullPortalCx > cb[3] ? cullPortalCx - cb[3] : 0);
    const rdz = cullPortalCz < cb[2] ? cb[2] - cullPortalCz : (cullPortalCz > cb[5] ? cullPortalCz - cb[5] : 0);
    return rdx * rdx + rdz * rdz >= cullPortalRInSq;
  }

  function intersectsBounds(bounds, offset) {
    return (
      p0x * bounds[offset + p0ox] + p0y * bounds[offset + p0oy] + p0z * bounds[offset + p0oz] + p0w >= 0 &&
      p1x * bounds[offset + p1ox] + p1y * bounds[offset + p1oy] + p1z * bounds[offset + p1oz] + p1w >= 0 &&
      p2x * bounds[offset + p2ox] + p2y * bounds[offset + p2oy] + p2z * bounds[offset + p2oz] + p2w >= 0 &&
      p3x * bounds[offset + p3ox] + p3y * bounds[offset + p3oy] + p3z * bounds[offset + p3oz] + p3w >= 0 &&
      p4x * bounds[offset + p4ox] + p4y * bounds[offset + p4oy] + p4z * bounds[offset + p4oz] + p4w >= 0 &&
      p5x * bounds[offset + p5ox] + p5y * bounds[offset + p5oy] + p5z * bounds[offset + p5oz] + p5w >= 0
    );
  }

  function passesExtraCulling(bounds, offset, keepHorizon, maxDistSq = cullMaxDistSq) {
    if (keepHorizon) return true;
    if (maxDistSq < Infinity) {
      const minX = bounds[offset], minY = bounds[offset + 1], minZ = bounds[offset + 2];
      const maxX = bounds[offset + 3], maxY = bounds[offset + 4], maxZ = bounds[offset + 5];
      const dx = cullCamX < minX ? minX - cullCamX : (cullCamX > maxX ? cullCamX - maxX : 0);
      const dy = cullCamY < minY ? minY - cullCamY : (cullCamY > maxY ? cullCamY - maxY : 0);
      const dz = cullCamZ < minZ ? minZ - cullCamZ : (cullCamZ > maxZ ? cullCamZ - maxZ : 0);
      if (dx * dx + dy * dy + dz * dz > maxDistSq) return false;
    }
    if (cullPortalMode !== 0) {
      const maxY = bounds[offset + 4];
      if (maxY < 24) {
        if (cullPortalMode === 2) {
          const sMax = bounds[offset + wSmaxX] * cullPortalUx + bounds[offset + wSmaxZ] * cullPortalUz - cullPortalSlitDotU;
          if (sMax < -22.5) {
            if (wLx * bounds[offset + wLox] + wLz * bounds[offset + wLoz] < wLd) return false;
            if (wRx * bounds[offset + wRox] + wRz * bounds[offset + wRoz] < wRd) return false;
          } else if (cullTunnelHideExt) {
            const sMin = bounds[offset + wSminX] * cullPortalUx + bounds[offset + wSminZ] * cullPortalUz - cullPortalSlitDotU;
            if (sMin > 14.5) return false;
          }
        } else {
          const minX = bounds[offset], minZ = bounds[offset + 2], maxX = bounds[offset + 3], maxZ = bounds[offset + 5];
          if (cullPortalMode < 0) {
            const rdx = cullPortalCx < minX ? minX - cullPortalCx : (cullPortalCx > maxX ? cullPortalCx - maxX : 0);
            const rdz = cullPortalCz < minZ ? minZ - cullPortalCz : (cullPortalCz > maxZ ? cullPortalCz - maxZ : 0);
            if (rdx * rdx + rdz * rdz > cullPortalROutSq && minZ > cullPortalFlankZ + 8) return false;
          } else {
            const maxRx = Math.max(Math.abs(minX - cullPortalCx), Math.abs(maxX - cullPortalCx));
            const maxRz = Math.max(Math.abs(minZ - cullPortalCz), Math.abs(maxZ - cullPortalCz));
            if (maxRx * maxRx + maxRz * maxRz < cullPortalRInSq || maxZ < cullPortalFlankZ - 12) return false;
          }
        }
      }
    }
    return true;
  }

  function updatePages(entry, camUnchanged, sameDist, wasHidden) {
    const source = entry.source, geometry = source.geometry, position = geometry.attributes.position;
    if (Array.isArray(source.material) || geometry.groups.length || geometry !== entry.geometry || geometry.index !== entry.originalIndex || (geometry.index?.version ?? -1) !== entry.indexVersion || position !== entry.proxy.geometry.attributes.position || (geometry.index?.count ?? position.count) !== entry.capacity || geometry.drawRange.start !== 0 || geometry.drawRange.count < entry.capacity) throw new Error('Static visibility topology changed; recreate helper');
    const positionChanged = entry.positionVersion !== position.version;
    const worldChanged = !entry.world.equals(source.matrixWorld);
    if (!positionChanged && !worldChanged && camUnchanged && sameDist && !wasHidden && entry.visiblePages >= 0) {
      stats.visiblePages += entry.visiblePages;
      stats.trianglesBefore += entry.capacity / 3;
      stats.trianglesAfter += entry.indexCount / 3;
      return;
    }
    if (positionChanged || worldChanged) {
      const expand = margin + (entry.extraMargin || 0);
      for (let i = 0; i < entry.pages.length; i++) {
        const page = entry.pages[i];
        if (positionChanged) {
          page.box.makeEmpty();
          for (let j = 0; j < page.indices.length; j++) page.box.expandByPoint(point.fromBufferAttribute(position, page.indices[j]));
        }
        worldBox.copy(page.box).applyMatrix4(source.matrixWorld).expandByScalar(expand);
        const b = entry.bounds, offset = i * 6;
        b[offset] = worldBox.min.x; b[offset + 1] = worldBox.min.y; b[offset + 2] = worldBox.min.z;
        b[offset + 3] = worldBox.max.x; b[offset + 4] = worldBox.max.y; b[offset + 5] = worldBox.max.z;
      }
      rebuildChunks(entry, entry.pages.length);
      entry.positionVersion = position.version;
      entry.world.copy(source.matrixWorld);
    }
    if (!entry.prevPages || entry.prevPages.length !== entry.pages.length) entry.prevPages = new Uint8Array(entry.pages.length);
    const prevVisible = (positionChanged || worldChanged || entry.visiblePages < 0) ? 0 : entry.visiblePages;
    let visible = 0;
    let firstChanged = (positionChanged || worldChanged || entry.visiblePages < 0) ? 0 : Infinity;
    const chunks = entry.chunks;
    const b = entry.bounds;
    const prevPages = entry.prevPages;
    if (chunks) {
      for (let c = 0; c < chunks.length; c++) {
        const chunk = chunks[c];
        const cb = chunk.b;
        const items = chunk.items;
        const fr = classifyChunkFrustum(cb);
        let rejected = fr === 0;
        let dMinSq = 0;
        if (!rejected && !entry.keepHorizon) {
          const dxMin = cullCamX < cb[0] ? cb[0] - cullCamX : (cullCamX > cb[3] ? cullCamX - cb[3] : 0);
          const dyMin = cullCamY < cb[1] ? cb[1] - cullCamY : (cullCamY > cb[4] ? cullCamY - cb[4] : 0);
          const dzMin = cullCamZ < cb[2] ? cb[2] - cullCamZ : (cullCamZ > cb[5] ? cullCamZ - cb[5] : 0);
          dMinSq = dxMin * dxMin + dyMin * dyMin + dzMin * dzMin;
          if (dMinSq > entry.keepDistSq) rejected = true;
          else if (cullPortalMode !== 0 && cb[4] < 24 && !passesExtraCulling(cb, 0, false, Infinity)) rejected = true;
        }
        if (rejected) {
          if (chunk.wasActive) {
            for (let k = 0; k < items.length; k++) prevPages[items[k]] = 0;
            chunk.wasActive = false;
          }
          continue;
        }
        let acceptAll = false;
        if (fr === 2) {
          if (entry.keepHorizon) acceptAll = true;
          else {
            const adx0 = cullCamX - cb[0], adx1 = cullCamX - cb[3];
            const ady0 = cullCamY - cb[1], ady1 = cullCamY - cb[4];
            const adz0 = cullCamZ - cb[2], adz1 = cullCamZ - cb[5];
            const dxMax = Math.abs(adx0) > Math.abs(adx1) ? adx0 : adx1;
            const dyMax = Math.abs(ady0) > Math.abs(ady1) ? ady0 : ady1;
            const dzMax = Math.abs(adz0) > Math.abs(adz1) ? adz0 : adz1;
            const dMaxSq = dxMax * dxMax + dyMax * dyMax + dzMax * dzMax;
            if (dMaxSq <= entry.maxDistSq && chunkPortalAcceptsAll(cb)) acceptAll = true;
          }
        }
        if (acceptAll) {
          chunk.wasActive = true;
          for (let k = 0; k < items.length; k++) {
            const idx = items[k];
            prevPages[idx] = 1;
            if (visible >= prevVisible || entry.indices[visible] !== idx) {
              if (visible < firstChanged) firstChanged = visible;
            }
            entry.indices[visible++] = idx;
          }
        } else {
          let any = false;
          for (let k = 0; k < items.length; k++) {
            const idx = items[k];
            const offset = idx * 6;
            const lim = prevPages[idx] ? entry.keepDistSq : entry.maxDistSq;
            if ((fr !== 2 && !intersectsBounds(b, offset)) || !passesExtraCulling(b, offset, entry.keepHorizon, lim)) {
              prevPages[idx] = 0;
              continue;
            }
            prevPages[idx] = 1;
            any = true;
            if (visible >= prevVisible || entry.indices[visible] !== idx) {
              if (visible < firstChanged) firstChanged = visible;
            }
            entry.indices[visible++] = idx;
          }
          chunk.wasActive = any;
        }
      }
    } else {
      for (let i = 0; i < entry.pages.length; i++) {
        const offset = i * 6;
        const lim = prevPages[i] ? entry.keepDistSq : entry.maxDistSq;
        if (!intersectsBounds(b, offset) || !passesExtraCulling(b, offset, entry.keepHorizon, lim)) { prevPages[i] = 0; continue; }
        prevPages[i] = 1;
        if (visible >= prevVisible || entry.indices[visible] !== i) {
          if (visible < firstChanged) firstChanged = visible;
        }
        entry.indices[visible++] = i;
      }
    }
    const listChanged = firstChanged < visible || visible !== entry.visiblePages;
    if (listChanged) {
      let startOffset = 0;
      const copyStart = firstChanged < visible ? firstChanged : visible;
      for (let i = 0; i < copyStart; i++) {
        startOffset += entry.pages[entry.indices[i]].indices.length;
      }
      let offset = startOffset;
      if (copyStart < visible) {
        const index = entry.proxy.geometry.index;
        for (let i = copyStart; i < visible; i++) {
          const indices = entry.pages[entry.indices[i]].indices;
          index.array.set(indices, offset); offset += indices.length;
        }
        if (offset > startOffset) {
          index.clearUpdateRanges();
          index.addUpdateRange(startOffset, offset - startOffset);
          index.needsUpdate = true;
        }
      }
      entry.proxy.geometry.setDrawRange(0, offset);
      entry.indexCount = offset;
    }
    entry.visiblePages = visible;
    stampEntryCull(entry);
    stats.visiblePages += visible;
    stats.trianglesBefore += entry.capacity / 3;
    stats.trianglesAfter += entry.indexCount / 3;
  }

  function isEntryFresh(entry, e, camUnchanged) {
    if (camUnchanged) return true;
    if (!useGuardBand || !entry.cullValid) return false;
    if (entry.cullAspect !== camAspect) return false;
    const portalChanged = entry.cullPortal !== cullPortalMode || entry.cullTunnelExt !== cullTunnelHideExt;
    if (portalChanged) {
      const smoothTunnelExit = entry.cullPortal === 2 && (cullPortalMode === 0 || cullPortalMode === -1) && entry.cullTunnelExt === cullTunnelHideExt;
      if (!smoothTunnelExit) return false;
      return (e % guardCohorts) !== (scheduleTick % guardCohorts);
    }
    const fovDiff = Math.abs(camHalfFovY - entry.cullHalfFovY);
    if (fovDiff > hardFovDiff) return false;
    const dx = cullCamX - entry.cullX;
    const dy = cullCamY - entry.cullY;
    const dz = cullCamZ - entry.cullZ;
    const d2 = dx * dx + dy * dy + dz * dz;
    const dotF = camFx * entry.cullFx + camFy * entry.cullFy + camFz * entry.cullFz;
    const dotU = camUx * entry.cullUx + camUy * entry.cullUy + camUz * entry.cullUz;
    const hPosSq = cullPortalMode === 2 ? tunnelHardPosSq : hardPosSq;
    if (d2 > hPosSq || dotF < cosHard || dotU < cosHard) return false;
    const sPosSq = cullPortalMode === 2 ? tunnelSoftPosSq : softPosSq;
    if ((e % guardCohorts) === (scheduleTick % guardCohorts) && (d2 > sPosSq || dotF < cosSoft || dotU < cosSoft || fovDiff > softFovDiff)) {
      return false;
    }
    return true;
  }

  function stampEntryCull(entry) {
    entry.cullValid = true;
    entry.cullX = cullCamX; entry.cullY = cullCamY; entry.cullZ = cullCamZ;
    entry.cullFx = camFx; entry.cullFy = camFy; entry.cullFz = camFz;
    entry.cullUx = camUx; entry.cullUy = camUy; entry.cullUz = camUz;
    entry.cullP0 = camP0; entry.cullP5 = camP5;
    entry.cullHalfFovY = camHalfFovY;
    entry.cullAspect = camAspect;
    entry.cullPortal = cullPortalMode;
    entry.cullTunnelExt = cullTunnelHideExt;
  }

  function update(camera) {
    if (disposed) throw new Error('Static visibility helper is disposed');
    if (rendering) throw new Error('Static visibility does not support nested rendering');
    // Main world uses one perspective camera. Leave XR/array cameras untouched.
    if (!camera || camera.isArrayCamera || (!camera.isPerspectiveCamera && !camera.isOrthographicCamera)) return false;
    scene.updateMatrixWorld(false);
    camera.updateWorldMatrix(true, false);
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const camElements = camera.matrixWorld.elements;
    cullCamX = camElements[12]; cullCamY = camElements[13]; cullCamZ = camElements[14];
    camFx = -camElements[8]; camFy = -camElements[9]; camFz = -camElements[10];
    camUx = camElements[4]; camUy = camElements[5]; camUz = camElements[6];
    const pm = camera.projectionMatrix.elements;
    camP0 = pm[0]; camP5 = pm[5];
    const absP5Now = Math.max(1e-4, Math.abs(camP5));
    const absP0Now = Math.max(1e-4, Math.abs(camP0));
    camHalfFovY = Math.atan(1 / absP5Now);
    camAspect = Math.round((absP5Now / absP0Now) * 10000) / 10000;
    const maxDist = getMaxDistance ? Number(getMaxDistance(camera)) : Infinity;
    cullMaxDistSq = Number.isFinite(maxDist) && maxDist > 0 ? maxDist * maxDist : Infinity;
    cullPortalMode = 0;
    cullTunnelHideExt = false;
    if (cliffPortal && cullCamY < 18) {
      const slitX = cliffPortal.slit.x;
      const slitZ = cliffPortal.slit.z;
      const slitDist = Math.hypot(cullCamX - slitX, cullCamZ - slitZ);
      cullPortalCx = cliffPortal.center[0]; cullPortalCz = cliffPortal.center[1];
      const camR = Math.hypot(cullCamX - cullPortalCx, cullCamZ - cullPortalCz);
      const radius = cliffPortal.radius;
      const arcFrom = Number.isFinite(cliffPortal.arcFrom) ? cliffPortal.arcFrom : 0.55;
      cullPortalFlankZ = Number.isFinite(cliffPortal.flankZ) ? cliffPortal.flankZ : (cullPortalCz + Math.sin(arcFrom) * radius);
      if (slitDist > 26) {
        if (camR < radius - 14 || cullCamZ < cullPortalFlankZ - 14) {
          cullPortalMode = -1;
          cullPortalROutSq = (radius + 14) * (radius + 14);
          portalOuterHidden = false;
          portalTunnelExtHidden = true;
        } else if (camR > radius + 22 && cullCamZ > cullPortalFlankZ + 12) {
          cullPortalMode = 1;
          const rIn = Math.max(0, radius - 20);
          cullPortalRInSq = rIn * rIn;
          portalOuterHidden = true;
          portalTunnelExtHidden = false;
        } else {
          portalOuterHidden = false;
          portalTunnelExtHidden = false;
        }
      } else if (Number.isFinite(cliffPortal.slit?.angle)) {
        const ang = cliffPortal.slit.angle;
        const ux = Math.cos(ang);
        const uz = Math.sin(ang);
        const tx = -uz;
        const tz = ux;
        const sCam = (cullCamX - slitX) * ux + (cullCamZ - slitZ) * uz;
        const latCam = (cullCamX - slitX) * tx + (cullCamZ - slitZ) * tz;
        const slitGround = Number.isFinite(cliffPortal.slit.ground) ? cliffPortal.slit.ground : 2.0;
        if (cullCamY < slitGround + 7.5) {
          const outerThresh = portalOuterHidden ? 8.0 : 10.0;
          if (camR > radius + 4 && cullCamZ > cullPortalFlankZ + 12 && sCam > outerThresh) {
            portalOuterHidden = true;
            portalTunnelExtHidden = false;
            cullPortalMode = 1;
            const rIn = Math.max(0, radius - 20);
            cullPortalRInSq = rIn * rIn;
          } else {
            portalOuterHidden = false;
            const fwdX = -camElements[8];
            const fwdZ = -camElements[10];
            const lookOutDot = fwdX * ux + fwdZ * uz;
            const extSThresh = portalTunnelExtHidden ? 10.5 : 9.5;
            const extDotThresh = portalTunnelExtHidden ? 0.15 : 0.05;
            portalTunnelExtHidden =
              (sCam < extSThresh && Math.abs(latCam) < 4.5 && lookOutDot < extDotThresh) ||
              (sCam < -23.5 && lookOutDot < extDotThresh);
            cullTunnelHideExt = portalTunnelExtHidden;

            if (sCam <= 10.5 && sCam >= -23.6 && Math.abs(latCam) < 4.5) {
              const sEval = useGuardBand ? Math.max(-24.4, sCam - 0.45) : sCam;
              const ds1 = sEval - (-24.8);
              let mMin = (-2.55 - latCam) / ds1;
              let mMax = (3.10 - latCam) / ds1;
              if (sEval > -20.2) {
                const ds1b = sEval - (-21.0);
                const a1b = (-1.18 - latCam) / ds1b;
                const b1b = (2.28 - latCam) / ds1b;
                if (a1b > mMin) mMin = a1b;
                if (b1b < mMax) mMax = b1b;
              }
              if (sEval > -16.0) {
                const ds2 = sEval - (-17.0);
                const a2 = (-0.64 - latCam) / ds2;
                const b2 = (2.08 - latCam) / ds2;
                if (a2 > mMin) mMin = a2;
                if (b2 < mMax) mMax = b2;
              }
              if (sEval > -10.5) {
                const ds2b = sEval - (-11.5);
                const a2b = (-0.84 - latCam) / ds2b;
                const b2b = (1.80 - latCam) / ds2b;
                if (a2b > mMin) mMin = a2b;
                if (b2b < mMax) mMax = b2b;
              }
              if (sEval > -5.5) {
                const ds3 = sEval - (-6.5);
                const a3 = (-1.28 - latCam) / ds3;
                const b3 = (1.32 - latCam) / ds3;
                if (a3 > mMin) mMin = a3;
                if (b3 < mMax) mMax = b3;
              }
              if (mMin >= mMax) {
                const mid = (mMin + mMax) * 0.5;
                mMin = mid - 0.08;
                mMax = mid + 0.08;
              }
              mMin -= 0.022;
              mMax += 0.022;
              if (mMax - mMin < 5.0) {
                cullPortalMode = 2;
                cullPortalUx = ux;
                cullPortalUz = uz;
                cullPortalSlitDotU = slitX * ux + slitZ * uz;
                wSmaxX = ux >= 0 ? 3 : 0;
                wSmaxZ = uz >= 0 ? 5 : 2;
                wSminX = ux >= 0 ? 0 : 3;
                wSminZ = uz >= 0 ? 2 : 5;
                wLx = tx + mMin * ux;
                wLz = tz + mMin * uz;
                const wPadL = useGuardBand ? tunnelGuardPos * Math.hypot(wLx, wLz) : 0;
                wLd = wLx * cullCamX + wLz * cullCamZ - wPadL;
                wLox = wLx >= 0 ? 3 : 0;
                wLoz = wLz >= 0 ? 5 : 2;
                wRx = -tx - mMax * ux;
                wRz = -tz - mMax * uz;
                const wPadR = useGuardBand ? tunnelGuardPos * Math.hypot(wRx, wRz) : 0;
                wRd = wRx * cullCamX + wRz * cullCamZ - wPadR;
                wRox = wRx >= 0 ? 3 : 0;
                wRoz = wRz >= 0 ? 5 : 2;
              } else if (cullTunnelHideExt) {
                cullPortalMode = -1;
                cullPortalROutSq = (radius + 14) * (radius + 14);
              }
            } else if (cullTunnelHideExt) {
              cullPortalMode = -1;
              cullPortalROutSq = (radius + 14) * (radius + 14);
            }
          }
        } else {
          portalOuterHidden = false;
          portalTunnelExtHidden = false;
        }
      }
    } else {
      portalOuterHidden = false;
      portalTunnelExtHidden = false;
    }
    const pe = projection.elements;
    let camUnchanged = hasCache &&
      cullCamX === prevCamX && cullCamY === prevCamY && cullCamZ === prevCamZ &&
      cullMaxDistSq === prevMaxDistSq && cullPortalMode === prevPortalMode &&
      cullTunnelHideExt === prevTunnelHideExt &&
      (cullPortalMode === 0 || (
        cullPortalCx === prevPortalCx && cullPortalCz === prevPortalCz &&
        cullPortalRInSq === prevPortalRInSq && cullPortalROutSq === prevPortalROutSq &&
        cullPortalFlankZ === prevPortalFlankZ
      ));
    if (camUnchanged) {
      for (let i = 0; i < 16; i++) {
        if (pe[i] !== prevProj[i]) { camUnchanged = false; break; }
      }
    }
    if (!camUnchanged) {
      scheduleTick++;
      for (let i = 0; i < 16; i++) prevProj[i] = pe[i];
      prevCamX = cullCamX; prevCamY = cullCamY; prevCamZ = cullCamZ;
      prevMaxDistSq = cullMaxDistSq;
      prevPortalMode = cullPortalMode;
      prevTunnelHideExt = cullTunnelHideExt;
      prevPortalCx = cullPortalCx; prevPortalCz = cullPortalCz;
      prevPortalRInSq = cullPortalRInSq; prevPortalROutSq = cullPortalROutSq;
      prevPortalFlankZ = cullPortalFlankZ;
      hasCache = true;
      frustum.setFromProjectionMatrix(projection, camera.coordinateSystem);
      let planes = frustum.planes;
      if (useGuardBand && camera.isPerspectiveCamera) {
        const absP5 = Math.max(1e-4, Math.abs(camP5));
        const absP0 = Math.max(1e-4, Math.abs(camP0));
        const aspect = absP5 / absP0;
        const halfY = Math.atan(1 / absP5);
        const halfX = Math.atan(Math.tan(halfY) * aspect);
        const tanYFromY = Math.tan(Math.min(1.48, halfY + guardAngle));
        const tanYFromX = Math.tan(Math.min(1.48, halfX + guardAngle)) / aspect;
        const guardTanY = Math.max(tanYFromY, tanYFromX);
        guardProjection.copy(camera.projectionMatrix);
        const ge = guardProjection.elements;
        ge[5] = 1 / guardTanY;
        ge[0] = ge[5] / aspect;
        guardProjection.multiply(camera.matrixWorldInverse);
        guardFrustum.setFromProjectionMatrix(guardProjection, camera.coordinateSystem);
        const posPad = cullPortalMode === 2 ? tunnelGuardPos : guardPos;
        planes = guardFrustum.planes;
        for (let i = 0; i < 6; i++) planes[i].constant += posPad;
      }
      let pl = planes[0], n = pl.normal;
      p0x = n.x; p0y = n.y; p0z = n.z; p0w = pl.constant;
      p0ox = n.x >= 0 ? 3 : 0; p0oy = n.y >= 0 ? 4 : 1; p0oz = n.z >= 0 ? 5 : 2;
      pl = planes[1]; n = pl.normal;
      p1x = n.x; p1y = n.y; p1z = n.z; p1w = pl.constant;
      p1ox = n.x >= 0 ? 3 : 0; p1oy = n.y >= 0 ? 4 : 1; p1oz = n.z >= 0 ? 5 : 2;
      pl = planes[2]; n = pl.normal;
      p2x = n.x; p2y = n.y; p2z = n.z; p2w = pl.constant;
      p2ox = n.x >= 0 ? 3 : 0; p2oy = n.y >= 0 ? 4 : 1; p2oz = n.z >= 0 ? 5 : 2;
      pl = planes[3]; n = pl.normal;
      p3x = n.x; p3y = n.y; p3z = n.z; p3w = pl.constant;
      p3ox = n.x >= 0 ? 3 : 0; p3oy = n.y >= 0 ? 4 : 1; p3oz = n.z >= 0 ? 5 : 2;
      pl = planes[4]; n = pl.normal;
      p4x = n.x; p4y = n.y; p4z = n.z; p4w = pl.constant;
      p4ox = n.x >= 0 ? 3 : 0; p4oy = n.y >= 0 ? 4 : 1; p4oz = n.z >= 0 ? 5 : 2;
      pl = planes[5]; n = pl.normal;
      p5x = n.x; p5y = n.y; p5z = n.z; p5w = pl.constant;
      p5ox = n.x >= 0 ? 3 : 0; p5oy = n.y >= 0 ? 4 : 1; p5oz = n.z >= 0 ? 5 : 2;
    }
    const distGuardPad = useGuardBand ? (cullPortalMode === 2 ? tunnelGuardPos : guardPos) : 0;
    stats.instances = stats.visibleInstances = stats.trianglesBefore = stats.trianglesAfter = stats.visiblePages = 0;
    for (let e = 0; e < entries.length; e++) {
      const entry = entries[e], source = entry.source, proxy = entry.proxy;
      proxy.material = source.material;
      proxy.layers.mask = source.layers.mask;
      proxy.renderOrder = source.renderOrder;
      proxy.receiveShadow = source.receiveShadow;
      // Per-source distance cap: getMaxDistance(camera, mesh) may tighten the fog tail
      // for sub-pixel ground cover; undefined mesh keeps the global fog-tail value.
      let entryMaxDistSq;
      let mdEff = Infinity;
      if (getMaxDistance) {
        const md = Number(getMaxDistance(camera, source));
        if (Number.isFinite(md) && md > 0) {
          mdEff = md + distGuardPad;
          entryMaxDistSq = mdEff * mdEff;
        } else entryMaxDistSq = Infinity;
      } else if (cullMaxDistSq < Infinity && distGuardPad > 0) {
        mdEff = Math.sqrt(cullMaxDistSq) + distGuardPad;
        entryMaxDistSq = mdEff * mdEff;
      } else {
        entryMaxDistSq = cullMaxDistSq;
        if (cullMaxDistSq < Infinity) mdEff = Math.sqrt(cullMaxDistSq);
      }
      const prevMd = entry.maxDist;
      const sameDist = entryMaxDistSq === entry.maxDistSq ||
        (Number.isFinite(mdEff) && Number.isFinite(prevMd) && Math.abs(mdEff - prevMd) < 1.25);
      if (!sameDist || entry.keepDistSq === undefined) {
        entry.maxDist = mdEff;
        entry.maxDistSq = entryMaxDistSq;
        // 6-unit dead band: already-visible instances/pages stay until cap+6 so idle
        // camera sway at a distance boundary cannot churn full-prefix GPU uploads.
        if (entryMaxDistSq < Infinity) {
          const r = mdEff + 6;
          entry.keepDistSq = r * r;
        } else entry.keepDistSq = Infinity;
      }
      if (entry.kind === 'pages') {
        if (!isTreeVisible(source)) {
          const geometry = source.geometry, position = geometry.attributes.position;
          if (Array.isArray(source.material) || geometry.groups.length || geometry !== entry.geometry || geometry.index !== entry.originalIndex || (geometry.index?.version ?? -1) !== entry.indexVersion || position !== entry.proxy.geometry.attributes.position || (geometry.index?.count ?? position.count) !== entry.capacity || geometry.drawRange.start !== 0 || geometry.drawRange.count < entry.capacity) throw new Error('Static visibility topology changed; recreate helper');
          entry.wasHidden = true;
          stats.trianglesBefore += entry.capacity / 3;
          continue;
        }
        const wasHidden = entry.wasHidden;
        entry.wasHidden = false;
        updatePages(entry, isEntryFresh(entry, e, camUnchanged), sameDist, wasHidden);
        continue;
      }
      if (source.count > entry.capacity || source.geometry !== proxy.geometry || !!source.instanceColor !== !!proxy.instanceColor) throw new Error('Static visibility topology/capacity changed; recreate helper');
      if (!isTreeVisible(source)) {
        entry.wasHidden = true;
        stats.instances += source.count;
        stats.trianglesBefore += source.count * entry.triangleCount;
        continue;
      }
      const wasHidden = entry.wasHidden;
      entry.wasHidden = false;
      const boundsDirty = entry.count !== source.count || entry.matrixVersion !== source.instanceMatrix.version || entry.positionVersion !== source.geometry.attributes.position.version || !entry.world.equals(source.matrixWorld);
      const colorChanged = source.instanceColor && entry.colorVersion !== source.instanceColor.version;
      const lod = entry.lod;
      const lodColorDirty = lod && lod.syncGeometry && source.geometry.attributes.color && source.geometry.attributes.color.version !== lod.colorAttrVersion;
      const lodInstanceColorChanged = lod && source.instanceColor && lod.colorVersion !== source.instanceColor.version;
      if (isEntryFresh(entry, e, camUnchanged) && sameDist && !wasHidden && !entry.dirty && !boundsDirty && !colorChanged && !lodColorDirty && !lodInstanceColorChanged && proxy.count >= 0 && (!lod || (!lod.dirty && lod.proxy.count >= 0))) {
        stats.instances += source.count;
        stats.trianglesBefore += source.count * entry.triangleCount;
        if (lod) {
          lod.proxy.material = source.material;
          lod.proxy.layers.mask = source.layers.mask;
          lod.proxy.renderOrder = source.renderOrder;
          lod.proxy.receiveShadow = source.receiveShadow;
          stats.visibleInstances += proxy.count + lod.proxy.count;
          stats.trianglesAfter += proxy.count * entry.triangleCount + lod.proxy.count * lod.triangleCount;
        } else {
          stats.visibleInstances += proxy.count;
          stats.trianglesAfter += proxy.count * entry.triangleCount;
        }
        continue;
      }
      if (boundsDirty) {
        rebuildBounds(entry);
        if (lod) lod.dirty = true;
      }
      if (!entry.prev || entry.prev.length !== source.count) entry.prev = new Uint8Array(source.count);
      const b = entry.bounds;
      const chunks = entry.chunks;
      const prev = entry.prev;
      if (lod) {
        const lp = lod.proxy;
        lp.material = source.material;
        lp.layers.mask = source.layers.mask;
        lp.renderOrder = source.renderOrder;
        lp.receiveShadow = source.receiveShadow;
        if (lod.syncGeometry && source.geometry.attributes.color) {
          const cv = source.geometry.attributes.color.version;
          if (cv !== lod.colorAttrVersion) {
            lod.syncGeometry(source, lod.geometry);
            lod.colorAttrVersion = cv;
          }
        }
        if (!lod.prevLod || lod.prevLod.length !== source.count) lod.prevLod = new Uint8Array(source.count);
        const prevLod = lod.prevLod;
        const prevCount = entry.dirty ? 0 : proxy.count;
        const prevLodCount = lod.dirty ? 0 : lp.count;
        let visible = 0, lodVisible = 0;
        let firstChanged = entry.dirty ? 0 : Infinity;
        let lodFirstChanged = lod.dirty ? 0 : Infinity;
        if (chunks) {
          for (let c = 0; c < chunks.length; c++) {
            const chunk = chunks[c];
            const cb = chunk.b;
            const items = chunk.items;
            const fr = classifyChunkFrustum(cb);
            let rejected = fr === 0;
            let dMinSq = 0;
            const dxMin = cullCamX < cb[0] ? cb[0] - cullCamX : (cullCamX > cb[3] ? cullCamX - cb[3] : 0);
            const dyMin = cullCamY < cb[1] ? cb[1] - cullCamY : (cullCamY > cb[4] ? cullCamY - cb[4] : 0);
            const dzMin = cullCamZ < cb[2] ? cb[2] - cullCamZ : (cullCamZ > cb[5] ? cullCamZ - cb[5] : 0);
            dMinSq = dxMin * dxMin + dyMin * dyMin + dzMin * dzMin;
            if (!rejected && !entry.keepHorizon) {
              if (dMinSq > entry.keepDistSq) rejected = true;
              else if (cullPortalMode !== 0 && cb[4] < 24 && !passesExtraCulling(cb, 0, false, Infinity)) rejected = true;
            }
            if (rejected) {
              if (chunk.wasActive) {
                for (let k = 0; k < items.length; k++) prev[items[k]] = 0;
                chunk.wasActive = false;
              }
              continue;
            }
            const adx0 = cullCamX - cb[0], adx1 = cullCamX - cb[3];
            const ady0 = cullCamY - cb[1], ady1 = cullCamY - cb[4];
            const adz0 = cullCamZ - cb[2], adz1 = cullCamZ - cb[5];
            const dxMax = Math.abs(adx0) > Math.abs(adx1) ? adx0 : adx1;
            const dyMax = Math.abs(ady0) > Math.abs(ady1) ? ady0 : ady1;
            const dzMax = Math.abs(adz0) > Math.abs(adz1) ? adz0 : adz1;
            const dMaxSq = dxMax * dxMax + dyMax * dyMax + dzMax * dzMax;
            if (fr === 2 && (entry.keepHorizon || (dMaxSq <= entry.maxDistSq && chunkPortalAcceptsAll(cb)))) {
              if (dMaxSq <= lod.stayFarSq) {
                chunk.wasActive = true;
                for (let k = 0; k < items.length; k++) {
                  const idx = items[k];
                  prev[idx] = 1;
                  prevLod[idx] = 0;
                  if (visible >= prevCount || entry.indices[visible] !== idx) {
                    if (visible < firstChanged) firstChanged = visible;
                  }
                  entry.indices[visible++] = idx;
                }
                continue;
              }
              if (dMinSq > lod.stayNearSq) {
                chunk.wasActive = true;
                for (let k = 0; k < items.length; k++) {
                  const idx = items[k];
                  prev[idx] = 1;
                  prevLod[idx] = 1;
                  if (lodVisible >= prevLodCount || lod.indices[lodVisible] !== idx) {
                    if (lodVisible < lodFirstChanged) lodFirstChanged = lodVisible;
                  }
                  lod.indices[lodVisible++] = idx;
                }
                continue;
              }
            }
            let any = false;
            for (let k = 0; k < items.length; k++) {
              const idx = items[k];
              const offset = idx * 6;
              const lim = prev[idx] ? entry.keepDistSq : entry.maxDistSq;
              if ((fr !== 2 && !intersectsBounds(b, offset)) || !passesExtraCulling(b, offset, entry.keepHorizon, lim)) {
                prev[idx] = 0;
                continue;
              }
              prev[idx] = 1;
              any = true;
              const minX = b[offset], minY = b[offset + 1], minZ = b[offset + 2];
              const maxX = b[offset + 3], maxY = b[offset + 4], maxZ = b[offset + 5];
              const dx = cullCamX < minX ? minX - cullCamX : (cullCamX > maxX ? cullCamX - maxX : 0);
              const dy = cullCamY < minY ? minY - cullCamY : (cullCamY > maxY ? cullCamY - maxY : 0);
              const dz = cullCamZ < minZ ? minZ - cullCamZ : (cullCamZ > maxZ ? cullCamZ - maxZ : 0);
              const d2 = dx * dx + dy * dy + dz * dz;
              const useFar = prevLod[idx] ? (d2 > lod.stayFarSq) : (d2 > lod.stayNearSq);
              prevLod[idx] = useFar ? 1 : 0;
              if (useFar) {
                if (lodVisible >= prevLodCount || lod.indices[lodVisible] !== idx) {
                  if (lodVisible < lodFirstChanged) lodFirstChanged = lodVisible;
                }
                lod.indices[lodVisible++] = idx;
              } else {
                if (visible >= prevCount || entry.indices[visible] !== idx) {
                  if (visible < firstChanged) firstChanged = visible;
                }
                entry.indices[visible++] = idx;
              }
            }
            chunk.wasActive = any;
          }
        } else {
          for (let i = 0; i < source.count; i++) {
            const offset = i * 6;
            const lim = prev[i] ? entry.keepDistSq : entry.maxDistSq;
            if (!intersectsBounds(b, offset) || !passesExtraCulling(b, offset, entry.keepHorizon, lim)) {
              prev[i] = 0;
              continue;
            }
            prev[i] = 1;
            const minX = b[offset], minY = b[offset + 1], minZ = b[offset + 2];
            const maxX = b[offset + 3], maxY = b[offset + 4], maxZ = b[offset + 5];
            const dx = cullCamX < minX ? minX - cullCamX : (cullCamX > maxX ? cullCamX - maxX : 0);
            const dy = cullCamY < minY ? minY - cullCamY : (cullCamY > maxY ? cullCamY - maxY : 0);
            const dz = cullCamZ < minZ ? minZ - cullCamZ : (cullCamZ > maxZ ? cullCamZ - maxZ : 0);
            const d2 = dx * dx + dy * dy + dz * dz;
            const useFar = prevLod[i] ? (d2 > lod.stayFarSq) : (d2 > lod.stayNearSq);
            prevLod[i] = useFar ? 1 : 0;
            if (useFar) {
              if (lodVisible >= prevLodCount || lod.indices[lodVisible] !== i) {
                if (lodVisible < lodFirstChanged) lodFirstChanged = lodVisible;
              }
              lod.indices[lodVisible++] = i;
            } else {
              if (visible >= prevCount || entry.indices[visible] !== i) {
                if (visible < firstChanged) firstChanged = visible;
              }
              entry.indices[visible++] = i;
            }
          }
        }
        const sourceMatrices = source.instanceMatrix.array;
        const sourceColors = source.instanceColor?.array;
        if ((firstChanged < visible || colorChanged) && visible > 0) {
          if (firstChanged < visible) {
            const matrices = proxy.instanceMatrix.array;
            for (let i = firstChanged; i < visible; i++) {
              const dst = i * 16, src = entry.indices[i] * 16;
              matrices[dst] = sourceMatrices[src];
              matrices[dst + 1] = sourceMatrices[src + 1];
              matrices[dst + 2] = sourceMatrices[src + 2];
              matrices[dst + 3] = sourceMatrices[src + 3];
              matrices[dst + 4] = sourceMatrices[src + 4];
              matrices[dst + 5] = sourceMatrices[src + 5];
              matrices[dst + 6] = sourceMatrices[src + 6];
              matrices[dst + 7] = sourceMatrices[src + 7];
              matrices[dst + 8] = sourceMatrices[src + 8];
              matrices[dst + 9] = sourceMatrices[src + 9];
              matrices[dst + 10] = sourceMatrices[src + 10];
              matrices[dst + 11] = sourceMatrices[src + 11];
              matrices[dst + 12] = sourceMatrices[src + 12];
              matrices[dst + 13] = sourceMatrices[src + 13];
              matrices[dst + 14] = sourceMatrices[src + 14];
              matrices[dst + 15] = sourceMatrices[src + 15];
            }
            proxy.instanceMatrix.clearUpdateRanges();
            proxy.instanceMatrix.addUpdateRange(firstChanged * 16, (visible - firstChanged) * 16);
            proxy.instanceMatrix.needsUpdate = true;
          }
          const colors = proxy.instanceColor?.array;
          if (colors && sourceColors) {
            const cStart = colorChanged ? 0 : firstChanged;
            for (let i = cStart; i < visible; i++) {
              const dst = i * 3, src = entry.indices[i] * 3;
              colors[dst] = sourceColors[src];
              colors[dst + 1] = sourceColors[src + 1];
              colors[dst + 2] = sourceColors[src + 2];
            }
            proxy.instanceColor.clearUpdateRanges();
            proxy.instanceColor.addUpdateRange(cStart * 3, (visible - cStart) * 3);
            proxy.instanceColor.needsUpdate = true;
          }
        }
        if ((lodFirstChanged < lodVisible || lodInstanceColorChanged) && lodVisible > 0) {
          if (lodFirstChanged < lodVisible) {
            const matrices = lp.instanceMatrix.array;
            for (let i = lodFirstChanged; i < lodVisible; i++) {
              const dst = i * 16, src = lod.indices[i] * 16;
              matrices[dst] = sourceMatrices[src];
              matrices[dst + 1] = sourceMatrices[src + 1];
              matrices[dst + 2] = sourceMatrices[src + 2];
              matrices[dst + 3] = sourceMatrices[src + 3];
              matrices[dst + 4] = sourceMatrices[src + 4];
              matrices[dst + 5] = sourceMatrices[src + 5];
              matrices[dst + 6] = sourceMatrices[src + 6];
              matrices[dst + 7] = sourceMatrices[src + 7];
              matrices[dst + 8] = sourceMatrices[src + 8];
              matrices[dst + 9] = sourceMatrices[src + 9];
              matrices[dst + 10] = sourceMatrices[src + 10];
              matrices[dst + 11] = sourceMatrices[src + 11];
              matrices[dst + 12] = sourceMatrices[src + 12];
              matrices[dst + 13] = sourceMatrices[src + 13];
              matrices[dst + 14] = sourceMatrices[src + 14];
              matrices[dst + 15] = sourceMatrices[src + 15];
            }
            lp.instanceMatrix.clearUpdateRanges();
            lp.instanceMatrix.addUpdateRange(lodFirstChanged * 16, (lodVisible - lodFirstChanged) * 16);
            lp.instanceMatrix.needsUpdate = true;
          }
          const colors = lp.instanceColor?.array;
          if (colors && sourceColors) {
            const cStart = lodInstanceColorChanged ? 0 : lodFirstChanged;
            for (let i = cStart; i < lodVisible; i++) {
              const dst = i * 3, src = lod.indices[i] * 3;
              colors[dst] = sourceColors[src];
              colors[dst + 1] = sourceColors[src + 1];
              colors[dst + 2] = sourceColors[src + 2];
            }
            lp.instanceColor.clearUpdateRanges();
            lp.instanceColor.addUpdateRange(cStart * 3, (lodVisible - cStart) * 3);
            lp.instanceColor.needsUpdate = true;
          }
        }
        entry.colorVersion = source.instanceColor?.version ?? -1;
        lod.colorVersion = entry.colorVersion;
        entry.dirty = false;
        lod.dirty = false;
        proxy.count = visible;
        lp.count = lodVisible;
        stampEntryCull(entry);
        stats.instances += source.count;
        stats.visibleInstances += visible + lodVisible;
        stats.trianglesBefore += source.count * entry.triangleCount;
        stats.trianglesAfter += visible * entry.triangleCount + lodVisible * lod.triangleCount;
        continue;
      }
      const prevCount = entry.dirty ? 0 : proxy.count;
      let visible = 0;
      let firstChanged = entry.dirty ? 0 : Infinity;
      if (chunks) {
        for (let c = 0; c < chunks.length; c++) {
          const chunk = chunks[c];
          const cb = chunk.b;
          const items = chunk.items;
          const fr = classifyChunkFrustum(cb);
          let rejected = fr === 0;
          if (!rejected && !entry.keepHorizon) {
            const dxMin = cullCamX < cb[0] ? cb[0] - cullCamX : (cullCamX > cb[3] ? cullCamX - cb[3] : 0);
            const dyMin = cullCamY < cb[1] ? cb[1] - cullCamY : (cullCamY > cb[4] ? cullCamY - cb[4] : 0);
            const dzMin = cullCamZ < cb[2] ? cb[2] - cullCamZ : (cullCamZ > cb[5] ? cullCamZ - cb[5] : 0);
            if (dxMin * dxMin + dyMin * dyMin + dzMin * dzMin > entry.keepDistSq) rejected = true;
            else if (cullPortalMode !== 0 && cb[4] < 24 && !passesExtraCulling(cb, 0, false, Infinity)) rejected = true;
          }
          if (rejected) {
            if (chunk.wasActive) {
              for (let k = 0; k < items.length; k++) prev[items[k]] = 0;
              chunk.wasActive = false;
            }
            continue;
          }
          let acceptAll = false;
          if (fr === 2) {
            if (entry.keepHorizon) acceptAll = true;
            else {
              const adx0 = cullCamX - cb[0], adx1 = cullCamX - cb[3];
              const ady0 = cullCamY - cb[1], ady1 = cullCamY - cb[4];
              const adz0 = cullCamZ - cb[2], adz1 = cullCamZ - cb[5];
              const dxMax = Math.abs(adx0) > Math.abs(adx1) ? adx0 : adx1;
              const dyMax = Math.abs(ady0) > Math.abs(ady1) ? ady0 : ady1;
              const dzMax = Math.abs(adz0) > Math.abs(adz1) ? adz0 : adz1;
              if (dxMax * dxMax + dyMax * dyMax + dzMax * dzMax <= entry.maxDistSq && chunkPortalAcceptsAll(cb)) acceptAll = true;
            }
          }
          if (acceptAll) {
            chunk.wasActive = true;
            for (let k = 0; k < items.length; k++) {
              const idx = items[k];
              prev[idx] = 1;
              if (visible >= prevCount || entry.indices[visible] !== idx) {
                if (visible < firstChanged) firstChanged = visible;
              }
              entry.indices[visible++] = idx;
            }
          } else {
            let any = false;
            for (let k = 0; k < items.length; k++) {
              const idx = items[k];
              const offset = idx * 6;
              const lim = prev[idx] ? entry.keepDistSq : entry.maxDistSq;
              if ((fr !== 2 && !intersectsBounds(b, offset)) || !passesExtraCulling(b, offset, entry.keepHorizon, lim)) {
                prev[idx] = 0;
                continue;
              }
              prev[idx] = 1;
              any = true;
              if (visible >= prevCount || entry.indices[visible] !== idx) {
                if (visible < firstChanged) firstChanged = visible;
              }
              entry.indices[visible++] = idx;
            }
            chunk.wasActive = any;
          }
        }
      } else {
        for (let i = 0; i < source.count; i++) {
          const offset = i * 6;
          const lim = prev[i] ? entry.keepDistSq : entry.maxDistSq;
          if (!intersectsBounds(b, offset) || !passesExtraCulling(b, offset, entry.keepHorizon, lim)) { prev[i] = 0; continue; }
          prev[i] = 1;
          if (visible >= prevCount || entry.indices[visible] !== i) {
            if (visible < firstChanged) firstChanged = visible;
          }
          entry.indices[visible++] = i;
        }
      }
      if ((firstChanged < visible || colorChanged) && visible > 0) {
        if (firstChanged < visible) {
          const matrices = proxy.instanceMatrix.array, sourceMatrices = source.instanceMatrix.array;
          for (let i = firstChanged; i < visible; i++) {
            const dst = i * 16, src = entry.indices[i] * 16;
            matrices[dst] = sourceMatrices[src];
            matrices[dst + 1] = sourceMatrices[src + 1];
            matrices[dst + 2] = sourceMatrices[src + 2];
            matrices[dst + 3] = sourceMatrices[src + 3];
            matrices[dst + 4] = sourceMatrices[src + 4];
            matrices[dst + 5] = sourceMatrices[src + 5];
            matrices[dst + 6] = sourceMatrices[src + 6];
            matrices[dst + 7] = sourceMatrices[src + 7];
            matrices[dst + 8] = sourceMatrices[src + 8];
            matrices[dst + 9] = sourceMatrices[src + 9];
            matrices[dst + 10] = sourceMatrices[src + 10];
            matrices[dst + 11] = sourceMatrices[src + 11];
            matrices[dst + 12] = sourceMatrices[src + 12];
            matrices[dst + 13] = sourceMatrices[src + 13];
            matrices[dst + 14] = sourceMatrices[src + 14];
            matrices[dst + 15] = sourceMatrices[src + 15];
          }
          proxy.instanceMatrix.clearUpdateRanges();
          proxy.instanceMatrix.addUpdateRange(firstChanged * 16, (visible - firstChanged) * 16);
          proxy.instanceMatrix.needsUpdate = true;
        }
        const colors = proxy.instanceColor?.array, sourceColors = source.instanceColor?.array;
        if (colors && sourceColors) {
          const cStart = colorChanged ? 0 : firstChanged;
          for (let i = cStart; i < visible; i++) {
            const dst = i * 3, src = entry.indices[i] * 3;
            colors[dst] = sourceColors[src];
            colors[dst + 1] = sourceColors[src + 1];
            colors[dst + 2] = sourceColors[src + 2];
          }
          proxy.instanceColor.clearUpdateRanges();
          proxy.instanceColor.addUpdateRange(cStart * 3, (visible - cStart) * 3);
          proxy.instanceColor.needsUpdate = true;
        }
      }
      entry.colorVersion = source.instanceColor?.version ?? -1;
      entry.dirty = false;
      proxy.count = visible;
      stampEntryCull(entry);
      stats.instances += source.count;
      stats.visibleInstances += visible;
      stats.trianglesBefore += source.count * entry.triangleCount;
      stats.trianglesAfter += visible * entry.triangleCount;
    }
    stats.culledInstances = stats.instances - stats.visibleInstances;
    return true;
  }

  function restore() {
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      entry.source.material = entry.material;
      entry.proxy.visible = false;
      if (entry.lod) entry.lod.proxy.visible = false;
    }
    rendering = false;
  }

  function render(renderer, camera) {
    if (disposed) throw new Error('Static visibility helper is disposed');
    if (renderer.xr?.isPresenting) return renderer.render(scene, camera);
    if (!update(camera)) return renderer.render(scene, camera);
    rendering = true;
    // Snapshot every material first: even a bound-computation failure halfway
    // through activation must restore the current, not a previous-frame material.
    for (let i = 0; i < entries.length; i++) entries[i].material = entries[i].source.material;
    const prevAutoUpdate = scene.matrixWorldAutoUpdate;
    try {
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        entry.source.material = hiddenMaterial;
        if (entry.wasHidden) {
          entry.proxy.visible = false;
          if (entry.lod) entry.lod.proxy.visible = false;
          continue;
        }
        const inFrustum = !entry.source.frustumCulled || frustum.intersectsObject(entry.source);
        entry.proxy.visible = (entry.kind === 'pages' ? entry.indexCount : entry.proxy.count) > 0 && inFrustum;
        if (entry.lod) entry.lod.proxy.visible = entry.lod.proxy.count > 0 && inFrustum;
      }
      scene.matrixWorldAutoUpdate = false;
      return renderer.render(scene, camera);
    } finally {
      scene.matrixWorldAutoUpdate = prevAutoUpdate;
      restore();
    }
  }

  function scan(rootObj) {
    if (disposed) throw new Error('Static visibility helper is disposed');
    if (rendering) throw new Error('Static visibility does not support nested rendering');
    return attachEntries(rootObj);
  }

  function prewarm() {
    if (disposed) throw new Error('Static visibility helper is disposed');
    if (rendering) throw new Error('Static visibility does not support nested rendering');
    scene.updateMatrixWorld(true);
    let warmed = 0;
    for (let e = 0; e < entries.length; e++) {
      const entry = entries[e], source = entry.source;
      if (entry.kind === 'pages') {
        const geometry = source.geometry, position = geometry.attributes.position;
        const positionChanged = entry.positionVersion !== position.version;
        const worldChanged = !entry.world.equals(source.matrixWorld);
        if (positionChanged || worldChanged) {
          const expand = margin + (entry.extraMargin || 0);
          for (let i = 0; i < entry.pages.length; i++) {
            const page = entry.pages[i];
            if (positionChanged) {
              page.box.makeEmpty();
              for (let j = 0; j < page.indices.length; j++) page.box.expandByPoint(point.fromBufferAttribute(position, page.indices[j]));
            }
            worldBox.copy(page.box).applyMatrix4(source.matrixWorld).expandByScalar(expand);
            const b = entry.bounds, offset = i * 6;
            b[offset] = worldBox.min.x; b[offset + 1] = worldBox.min.y; b[offset + 2] = worldBox.min.z;
            b[offset + 3] = worldBox.max.x; b[offset + 4] = worldBox.max.y; b[offset + 5] = worldBox.max.z;
          }
          rebuildChunks(entry, entry.pages.length);
          entry.positionVersion = position.version;
          entry.world.copy(source.matrixWorld);
          warmed++;
        }
      } else {
        const boundsDirty = entry.count !== source.count || entry.matrixVersion !== source.instanceMatrix.version || entry.positionVersion !== source.geometry.attributes.position.version || !entry.world.equals(source.matrixWorld);
        if (boundsDirty) {
          rebuildBounds(entry);
          if (entry.lod) entry.lod.dirty = true;
          warmed++;
        }
      }
    }
    return warmed;
  }

  function dispose() {
    if (disposed) return;
    if (rendering) throw new Error('Cannot dispose static visibility during rendering');
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      managedSources.delete(entry.source);
      entry.source.remove(entry.proxy);
      if (entry.lod) {
        entry.source.remove(entry.lod.proxy);
        entry.lod.proxy.dispose();
        entry.lod.geometry.dispose();
      }
      if (entry.source.raycast === entry.raycastWrapper) entry.source.raycast = entry.raycast;
      if (entry.kind === 'pages') {
        // Release only OWNED index/VAO, never shared source vertex GPU buffers.
        const geometry = entry.proxy.geometry;
        for (const name of Object.keys(geometry.attributes)) geometry.deleteAttribute(name);
        geometry.dispose();
      } else entry.proxy.dispose();
    }
    hiddenMaterial.dispose();
    disposed = true;
  }

  return { update, render, scan, prewarm, dispose, entries, getStats: () => stats };
}
