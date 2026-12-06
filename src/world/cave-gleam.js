import * as THREE from 'three';

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smooth01(v) {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
}

function buildQuad(pos, col, a, b, c, d, ca, cb, cc, cd, uvs, ua, ub, uc, ud) {
  const push = (p, color, uv) => {
    pos.push(p[0], p[1], p[2]);
    col.push(color.r, color.g, color.b);
    if (uvs && uv) uvs.push(uv[0], uv[1]);
  };
  push(a, ca, ua); push(b, cb, ub); push(c, cc, uc);
  push(a, ca, ua); push(c, cc, uc); push(d, cd, ud);
}

// Procedural 64x64 volumetric shaft feather mask (works in both browser & headless Node tests).
// u in [0,1] = cross-section bell curve (strictly 0 at both sides); v in [0,1] = smooth fade-in at aperture & long tail decay.
function buildShaftFeatherTexture() {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let iy = 0; iy < size; iy++) {
    const v = iy / (size - 1);
    const along = smooth01(v / 0.22) * Math.pow(1 - v, 1.75);
    for (let ix = 0; ix < size; ix++) {
      const u = ix / (size - 1);
      const across = Math.pow(Math.sin(u * Math.PI), 2.35);
      // Subtle volumetric dust streaks along the beam
      const streak = 0.88 + 0.12 * Math.sin(u * Math.PI * 5.0 + v * 1.4);
      const val = Math.round(clamp01(across * along * streak) * 255);
      const off = (iy * size + ix) * 4;
      data[off] = val;
      data[off + 1] = val;
      data[off + 2] = val;
      data[off + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

const TINT_DAY = new THREE.Color('#FFF5E0');
const TINT_DUSK = new THREE.Color('#FFC996');
const TINT_NIGHT = new THREE.Color('#9EC0E6');
const MOTE_DAY = new THREE.Color('#FFE5B4');
const MOTE_INNER_DAY = new THREE.Color('#FFE2C6');
const MOTE_DUSK = new THREE.Color('#FFC48E');
const MOTE_NIGHT = new THREE.Color('#ACC9EA');

// Additive cave-mouth faint light ("山有小口，仿佛若有光") + inner valley Tyndall shafts ("复行数十步，豁然开朗").
export function createCaveGleam(options = {}) {
  const { cliff, field, emergenceAlong = -13.5, outerMouthAlong = 4.7 } = options;
  const slit = cliff?.slit;
  const group = new THREE.Group();
  group.name = 'cave-gleam';
  group.userData.dynamic = true;

  if (!slit || !Number.isFinite(slit.x) || !Number.isFinite(slit.z)) {
    return {
      group,
      update() {},
      setSuppressed() {},
      reset() {},
      getStats: () => ({
        intensity: 0,
        outerIntensity: 0,
        innerIntensity: 0,
        valleyOpened: false,
        suppressed: false,
        triangles: 0,
        degraded: true
      }),
      dispose() { group.removeFromParent(); }
    };
  }

  const outX = Math.cos(slit.angle || 0);
  const outZ = Math.sin(slit.angle || 0);
  const groundY = Number.isFinite(slit.ground) ? slit.ground : (field ? field.sample(slit.x, slit.z) : 1.5);
  group.position.set(slit.x, groundY, slit.z);
  group.rotation.y = Math.atan2(-outZ, outX);

  const pos = [];
  const col = [];
  const uvs = [];
  const shaftFeatherTex = buildShaftFeatherTexture();
  const cCore = new THREE.Color('#FFF2D6');
  const cWarm = new THREE.Color('#FFE5B8');
  const cSheen = new THREE.Color('#CFAF82');
  const cZero = new THREE.Color('#000000');

  const isExtended = outerMouthAlong > 6.5;
  // 1. Radial aperture glow disc recessed inside the outer rock cleft mouth.
  const segs = 24;
  const cx = isExtended ? outerMouthAlong - 12.2 : -5.5;
  const cy = 1.45;
  const rDisc = 1.65;
  const shaftStartX = isExtended ? cx + 0.1 : -5.4;
  const shaftEndX = isExtended ? outerMouthAlong + 5.5 : 4.7;
  const floorEndX = isExtended ? outerMouthAlong + 4.8 : 4.2;
  const uvPeak = [0.5, 0.22];
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    pos.push(
      cx, cy, 0,
      cx - 0.08, cy + Math.sin(a0) * rDisc, Math.cos(a0) * rDisc * 0.72,
      cx - 0.08, cy + Math.sin(a1) * rDisc, Math.cos(a1) * rDisc * 0.72
    );
    col.push(cCore.r, cCore.g, cCore.b, cZero.r, cZero.g, cZero.b, cZero.r, cZero.g, cZero.b);
    uvs.push(uvPeak[0], uvPeak[1], uvPeak[0], uvPeak[1], uvPeak[0], uvPeak[1]);
  }

  // 2. Three slanted soft volumetric light shafts spilling toward exterior stream (+x).
  buildQuad(pos, col, [shaftStartX, 2.05, -0.35], [shaftEndX - 0.2, 1.15, -0.95], [shaftEndX - 0.2, 0.35, -0.95], [shaftStartX, 0.85, -0.35], cWarm, cWarm, cWarm, cWarm, uvs, [0, 0], [0, 1], [1, 1], [1, 0]);
  buildQuad(pos, col, [shaftStartX, 2.15, 0.0], [shaftEndX, 1.35, 0.0], [shaftEndX, 0.4, 0.0], [shaftStartX, 0.78, 0.0], cCore, cCore, cCore, cCore, uvs, [0, 0], [0, 1], [1, 1], [1, 0]);
  buildQuad(pos, col, [shaftStartX, 2.05, 0.35], [shaftEndX - 0.2, 1.15, 0.95], [shaftEndX - 0.2, 0.35, 0.95], [shaftStartX, 0.85, 0.35], cWarm, cWarm, cWarm, cWarm, uvs, [0, 0], [0, 1], [1, 1], [1, 0]);

  // 3. Subtle wet floor bounce ribbon along slit floor.
  buildQuad(pos, col, [shaftStartX + 0.3, 0.06, -0.52], [floorEndX, 0.06, -0.68], [floorEndX, 0.06, 0.68], [shaftStartX + 0.3, 0.06, 0.52], cSheen, cSheen, cSheen, cSheen, uvs, [0, 0], [0, 1], [1, 1], [1, 0]);

  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  glowGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  glowGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  const glowMat = new THREE.MeshBasicMaterial({
    color: '#FFF5E0',
    map: shaftFeatherTex,
    vertexColors: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false
  });
  glowMat.userData.skyIgnore = true;
  const glowMesh = new THREE.Mesh(glowGeo, glowMat);
  glowMesh.name = 'cave-gleam-shafts';
  glowMesh.frustumCulled = false;
  glowMesh.renderOrder = 3;
  group.add(glowMesh);

  // 4. 16 gentle golden floating dust motes near the outer aperture mouth.
  const moteGeo = new THREE.IcosahedronGeometry(0.017, 1);
  const moteMat = new THREE.MeshBasicMaterial({
    color: '#FFE5B4',
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false
  });
  moteMat.userData.skyIgnore = true;
  const moteCount = 16;
  const motes = new THREE.InstancedMesh(moteGeo, moteMat, moteCount);
  motes.name = 'cave-gleam-motes';
  motes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  motes.frustumCulled = false;
  motes.renderOrder = 4;
  group.add(motes);

  const moteMinX = isExtended ? outerMouthAlong - 4.0 : -4.2;
  const moteSeeds = Array.from({ length: moteCount }, (_, i) => ({
    x: moteMinX + ((i * 37) % 100) / 100 * 7.8,
    y: 0.45 + ((i * 53) % 100) / 100 * 1.65,
    z: -0.55 + ((i * 71) % 100) / 100 * 1.1,
    phase: i * 1.37
  }));

  // 5. Inner valley emergence Tyndall light-shaft assembly (洞口丁达尔斜射天光) when extended cave is active.
  let innerGlowGeo = null;
  let innerGlowMat = null;
  let innerGlowMesh = null;
  let innerMoteMat = null;
  let innerMotes = null;
  let innerMoteSeeds = null;
  const innerMoteCount = 18;
  let innerTriCount = 0;

  if (isExtended) {
    const iPos = [];
    const iCol = [];
    const iUv = [];
    const cPortalCore = new THREE.Color('#FFF8E4');
    const cRayGold = new THREE.Color('#FFEDC6');
    const cRayJade = new THREE.Color('#DCECD0');
    const cMossSheen = new THREE.Color('#B8CEA2');

    // Align subtly with cave-passage inner S-curve lateral offset (~0.34 at portal -> ~0.60 inward)
    const portalZ = 0.34;
    const innerZ = 0.56;
    const haloX = emergenceAlong + 0.15;
    const haloY = 1.88;
    const rHalo = 2.65;
    const haloSegs = 28;
    // Soft radiant aperture aura (4-ring smooth Gaussian falloff -> zero outer ring outline, rich HDR bloom core)
    const cHaloCenter = cPortalCore.clone().multiplyScalar(1.12);
    const haloRings = [0.22, 0.46, 0.74, 1.0];
    const ringColors = haloRings.map((rf) =>
      rf >= 1.0 ? cZero : cHaloCenter.clone().multiplyScalar(Math.pow(1 - rf, 3.6))
    );
    for (let i = 0; i < haloSegs; i++) {
      const a0 = (i / haloSegs) * Math.PI * 2;
      const a1 = ((i + 1) / haloSegs) * Math.PI * 2;
      const y0 = Math.sin(a0) * rHalo;
      const z0 = Math.cos(a0) * rHalo * 0.90;
      const y1 = Math.sin(a1) * rHalo;
      const z1 = Math.cos(a1) * rHalo * 0.90;
      // Inner fan (0 -> ring 0)
      iPos.push(
        haloX, haloY, portalZ,
        haloX + 0.05, haloY + y0 * haloRings[0], portalZ + z0 * haloRings[0],
        haloX + 0.05, haloY + y1 * haloRings[0], portalZ + z1 * haloRings[0]
      );
      iCol.push(
        cHaloCenter.r, cHaloCenter.g, cHaloCenter.b,
        ringColors[0].r, ringColors[0].g, ringColors[0].b,
        ringColors[0].r, ringColors[0].g, ringColors[0].b
      );
      iUv.push(uvPeak[0], uvPeak[1], uvPeak[0], uvPeak[1], uvPeak[0], uvPeak[1]);
      // Outer feathered concentric bands (dI/dr -> 0 smoothly at r = 1, zero circular Mach band)
      for (let rk = 0; rk < haloRings.length - 1; rk++) {
        const ra = haloRings[rk];
        const rb = haloRings[rk + 1];
        const ca = ringColors[rk];
        const cb = ringColors[rk + 1];
        buildQuad(
          iPos,
          iCol,
          [haloX + 0.10 * ra, haloY + y0 * ra, portalZ + z0 * ra],
          [haloX + 0.10 * rb, haloY + y0 * rb, portalZ + z0 * rb],
          [haloX + 0.10 * rb, haloY + y1 * rb, portalZ + z1 * rb],
          [haloX + 0.10 * ra, haloY + y1 * ra, portalZ + z1 * ra],
          ca,
          cb,
          cb,
          ca,
          iUv,
          uvPeak, uvPeak, uvPeak, uvPeak
        );
      }
    }

    // 5 layered slanted volumetric Tyndall sunbeam ribbons tucked cleanly inside the arch with Gaussian edge & end feathering
    const rayStartX = emergenceAlong - 0.15;
    const rayEndX = emergenceAlong + 9.4;
    const rayDefs = [
      { z0: -0.78, z1: -1.18, yTop0: 2.38, yBot0: 1.48, yTop1: 0.72, yBot1: 0.10, tilt: 0.24, xShrink: 0.8, col: cRayJade },
      { z0: -0.36, z1: -0.58, yTop0: 2.52, yBot0: 1.42, yTop1: 0.82, yBot1: 0.12, tilt: -0.22, xShrink: 0.2, col: cRayGold },
      { z0:  0.00, z1:  0.02, yTop0: 2.60, yBot0: 1.32, yTop1: 0.88, yBot1: 0.12, tilt: 0.26, xShrink: 0.0, col: cPortalCore },
      { z0:  0.38, z1:  0.60, yTop0: 2.50, yBot0: 1.40, yTop1: 0.80, yBot1: 0.12, tilt: -0.24, xShrink: 0.3, col: cRayGold },
      { z0:  0.80, z1:  1.22, yTop0: 2.34, yBot0: 1.46, yTop1: 0.70, yBot1: 0.10, tilt: 0.22, xShrink: 0.9, col: cRayJade }
    ];
    for (let r = 0; r < rayDefs.length; r++) {
      const b = rayDefs[r];
      const x1 = rayEndX - b.xShrink;
      const pTop0 = [rayStartX, b.yTop0, portalZ + b.z0 - b.tilt * 0.55];
      const pBot0 = [rayStartX, b.yBot0, portalZ + b.z0 + b.tilt * 0.55];
      const pMid0 = [rayStartX, (b.yTop0 + b.yBot0) * 0.5, portalZ + b.z0];
      const pTop1 = [x1, b.yTop1, innerZ + b.z1 - b.tilt * 0.80];
      const pBot1 = [x1, b.yBot1, innerZ + b.z1 + b.tilt * 0.80];
      const pMid1 = [x1, (b.yTop1 + b.yBot1) * 0.5, innerZ + b.z1];
      const cCore0 = b.col.clone().multiplyScalar(0.95);
      // UV u goes 0 -> 0.5 -> 1 across beam width; v goes 0 -> 1 along shaft length (feathered smoothly to 0 at BOTH ends!)
      buildQuad(iPos, iCol, pTop0, pTop1, pMid1, pMid0, cCore0, cCore0, cCore0, cCore0, iUv, [0, 0], [0, 1], [0.5, 1], [0.5, 0]);
      buildQuad(iPos, iCol, pMid0, pMid1, pBot1, pBot0, cCore0, cCore0, cCore0, cCore0, iUv, [0.5, 0], [0.5, 1], [1, 1], [1, 0]);
    }

    // Damp mossy-jade floor bounce ribbon resting cleanly atop cave floor slabs.
    buildQuad(
      iPos,
      iCol,
      [emergenceAlong - 1.0, 0.07, portalZ - 0.92],
      [emergenceAlong + 8.6, 0.20, innerZ - 1.08],
      [emergenceAlong + 8.6, 0.20, innerZ + 1.08],
      [emergenceAlong - 1.0, 0.07, portalZ + 0.92],
      cMossSheen,
      cMossSheen,
      cMossSheen,
      cMossSheen,
      iUv,
      [0, 0], [0, 1], [1, 1], [1, 0]
    );

    innerGlowGeo = new THREE.BufferGeometry();
    innerGlowGeo.setAttribute('position', new THREE.Float32BufferAttribute(iPos, 3));
    innerGlowGeo.setAttribute('color', new THREE.Float32BufferAttribute(iCol, 3));
    innerGlowGeo.setAttribute('uv', new THREE.Float32BufferAttribute(iUv, 2));
    innerGlowMat = new THREE.MeshBasicMaterial({
      color: '#FFF5E0',
      map: shaftFeatherTex,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false
    });
    innerGlowMat.userData.skyIgnore = true;
    innerGlowMesh = new THREE.Mesh(innerGlowGeo, innerGlowMat);
    innerGlowMesh.name = 'cave-gleam-inner-shafts';
    innerGlowMesh.frustumCulled = false;
    innerGlowMesh.renderOrder = 3;
    group.add(innerGlowMesh);

    innerMoteMat = new THREE.MeshBasicMaterial({
      color: '#FFE2C6',
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false
    });
    innerMoteMat.userData.skyIgnore = true;
    innerMotes = new THREE.InstancedMesh(moteGeo, innerMoteMat, innerMoteCount);
    innerMotes.name = 'cave-gleam-inner-motes';
    innerMotes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    innerMotes.frustumCulled = false;
    innerMotes.renderOrder = 4;
    group.add(innerMotes);

    innerMoteSeeds = Array.from({ length: innerMoteCount }, (_, i) => ({
      x: (emergenceAlong - 1.5) + ((i * 41 + 13) % 100) / 100 * 9.0,
      y: 0.42 + ((i * 59 + 7) % 100) / 100 * 1.95,
      z: 0.44 - 0.78 + ((i * 73 + 19) % 100) / 100 * 1.56,
      phase: i * 1.21 + 0.6
    }));

    const moteTris = moteGeo.index ? moteGeo.index.count / 3 : moteGeo.attributes.position.count / 3;
    innerTriCount = (iPos.length / 9) + moteTris * innerMoteCount;
  }

  const dummy = new THREE.Matrix4();
  const vPos = new THREE.Vector3();
  const qRot = new THREE.Quaternion();
  const vScale = new THREE.Vector3();

  const moteTrisBase = moteGeo.index ? moteGeo.index.count / 3 : moteGeo.attributes.position.count / 3;
  const triangles = (pos.length / 9) + moteTrisBase * moteCount + innerTriCount;
  let intensity = 0;
  let outerIntensity = 0;
  let innerIntensity = 0;
  let sawExterior = false;
  let valleyOpened = false;
  let emergenceClock = -1;
  const EMERGENCE_DUR = 3.6;
  const emergenceEffect = { active: false, progress: 0, fovDelta: 0, warmth: 0, exposureBoost: 0, veil: 0 };
  let suppressed = false;
  let disposed = false;

  function applySuppressedZero() {
    intensity = 0;
    outerIntensity = 0;
    innerIntensity = 0;
    emergenceEffect.exposureBoost = 0;
    emergenceEffect.veil = 0;
    group.visible = false;
    glowMat.opacity = 0;
    moteMat.opacity = 0;
    if (innerGlowMat) innerGlowMat.opacity = 0;
    if (innerMoteMat) innerMoteMat.opacity = 0;
  }

  function setSuppressed(flag) {
    suppressed = Boolean(flag);
    if (suppressed) applySuppressedZero();
  }

  function reset() {
    suppressed = false;
    sawExterior = false;
    valleyOpened = false;
    emergenceClock = -1;
    emergenceEffect.active = false;
    emergenceEffect.progress = 0;
    emergenceEffect.fovDelta = 0;
    emergenceEffect.warmth = 0;
    emergenceEffect.exposureBoost = 0;
    emergenceEffect.veil = 0;
  }

  function updateOuterMotes(t) {
    for (let i = 0; i < moteCount; i++) {
      const m = moteSeeds[i];
      vPos.set(
        m.x + Math.sin(t * 0.45 + m.phase) * 0.24,
        m.y + Math.sin(t * 0.72 + m.phase * 1.3) * 0.16,
        m.z + Math.cos(t * 0.51 + m.phase * 0.9) * 0.18
      );
      const s = 0.75 + 0.35 * Math.sin(t * 1.4 + m.phase);
      vScale.set(s, s, s);
      dummy.compose(vPos, qRot, vScale);
      motes.setMatrixAt(i, dummy);
    }
    motes.instanceMatrix.needsUpdate = true;
  }

  function updateInnerMotes(t) {
    if (!innerMotes || !innerMoteSeeds) return;
    for (let i = 0; i < innerMoteCount; i++) {
      const m = innerMoteSeeds[i];
      vPos.set(
        m.x + Math.sin(t * 0.38 + m.phase) * 0.28,
        m.y + Math.sin(t * 0.64 + m.phase * 1.2) * 0.20,
        m.z + Math.cos(t * 0.46 + m.phase * 0.85) * 0.22
      );
      const s = 0.78 + 0.38 * Math.sin(t * 1.25 + m.phase);
      vScale.set(s, s, s);
      dummy.compose(vPos, qRot, vScale);
      innerMotes.setMatrixAt(i, dummy);
    }
    innerMotes.instanceMatrix.needsUpdate = true;
  }

  updateOuterMotes(0);
  if (isExtended) updateInnerMotes(0);
  group.visible = false;

  function update(dt, elapsed, camPos, sky, onValleyOpen) {
    if (disposed || !camPos) return;
    if (suppressed) {
      applySuppressedZero();
      return;
    }
    const dx = camPos.x - slit.x;
    const dz = camPos.z - slit.z;
    const sAlong = dx * outX + dz * outZ;
    const sLat = Math.abs(-dx * outZ + dz * outX);
    const slitDist = Math.hypot(dx, dz);

    if (sAlong > (isExtended ? outerMouthAlong - 3.5 : -2)) sawExterior = true;
    const openDistCap = Math.max(32, Math.abs(emergenceAlong) + 12);
    if (!valleyOpened && sawExterior && sAlong < emergenceAlong && slitDist < openDistCap) {
      valleyOpened = true;
      emergenceClock = 0;
      onValleyOpen?.();
    }

    const sv = sky?.getAppearanceState?.() || sky?.getAppearance?.() || sky;
    const timeId = sky?.timeId || sv?.timeId || 'day';
    const isNight = timeId === 'night' || (sv?.nightAmount ?? sv?.night ?? 0) > 0.65;

    if (emergenceClock >= 0) {
      if (Number.isFinite(dt) && dt > 0) {
        emergenceClock += Math.min(dt, 0.1);
      }
      if (emergenceClock >= EMERGENCE_DUR) {
        emergenceClock = -1;
        emergenceEffect.active = false;
        emergenceEffect.progress = 1;
        emergenceEffect.fovDelta = 0;
        emergenceEffect.warmth = 0;
        emergenceEffect.exposureBoost = 0;
        emergenceEffect.veil = 0;
      } else {
        const p = clamp01(emergenceClock / EMERGENCE_DUR);
        // 豁然开朗呼吸视野 + 暗适应瞳孔强光过渡：出洞瞬间明光涌入，随后 2.4 秒柔和收束至晴谷曝光
        const bell = Math.pow(Math.sin(p * Math.PI), 1.25);
        const surgeIn = smooth01(p / 0.055);
        const adaptDecay = Math.pow(1 - p, 2.35);
        emergenceEffect.active = true;
        emergenceEffect.progress = p;
        emergenceEffect.fovDelta = bell * 2.6;
        emergenceEffect.warmth = (1 - p) * (1 - p);
        emergenceEffect.exposureBoost = surgeIn * adaptDecay * (isNight ? 0.22 : 0.60);
        emergenceEffect.veil = surgeIn * Math.pow(1 - p, 2.6) * (isNight ? 0.16 : 0.78);
      }
    } else {
      // 洞内幽暗段轻微暗适应，临近洞口天光微提曝光，出洞外严格归零
      const inTunnel = isExtended && sAlong > emergenceAlong + 0.5 && sAlong < outerMouthAlong - 2.0 && sLat < 8.5;
      if (inTunnel) {
        const midDark = smooth01((sAlong - (emergenceAlong + 2.0)) / 5.5) * smooth01(((outerMouthAlong - 3.5) - sAlong) / 5.5);
        const nearExitGlow = smooth01(((emergenceAlong + 9.0) - sAlong) / 6.0) * (isNight ? 0.25 : 1.0);
        emergenceEffect.exposureBoost = -0.10 * midDark + 0.12 * nearExitGlow;
        emergenceEffect.veil = nearExitGlow * (isNight ? 0.04 : 0.14);
      } else {
        emergenceEffect.exposureBoost = 0;
        emergenceEffect.veil = 0;
      }
    }

    const fadeFloor = isExtended ? outerMouthAlong - 9.0 : -4.2;
    const fadeAnchor = isExtended ? outerMouthAlong + 6.5 : 12;
    if (sAlong <= fadeFloor || sLat >= 26) {
      outerIntensity = 0;
    } else {
      const frontFade = clamp01((sAlong - fadeFloor) / 6.2);
      const farFade = clamp01(1 - Math.max(0, sAlong - fadeAnchor) / 36);
      const latFade = clamp01(1 - sLat / 24);
      const nightBoost = 1 + (sv?.nightAmount ?? 0) * 0.45;
      outerIntensity = clamp01(frontFade * farFade * latFade * nightBoost);
    }

    if (isExtended && sAlong > emergenceAlong - 6.5 && sAlong < -5.5 && sLat < 20) {
      const enterFade = smooth01((-5.5 - sAlong) / 7.5);
      const exitFade = smooth01((sAlong - (emergenceAlong - 6.5)) / 5.0);
      const innerLatFade = clamp01(1 - sLat / 20);
      innerIntensity = clamp01(enterFade * exitFade * innerLatFade);
    } else {
      innerIntensity = 0;
    }

    intensity = Math.max(outerIntensity, innerIntensity);
    group.visible = intensity > 0.004;

    if (group.visible) {
      const shaftTint = isNight ? TINT_NIGHT : (timeId === 'dusk' ? TINT_DUSK : TINT_DAY);
      const shaftMaxOp = isNight ? 0.34 : 0.58;
      const moteMaxOp = isNight ? 0.48 : 0.72;

      glowMat.color.copy(shaftTint);
      moteMat.color.copy(isNight ? MOTE_NIGHT : (timeId === 'dusk' ? MOTE_DUSK : MOTE_DAY));
      glowMesh.visible = outerIntensity > 0.004;
      motes.visible = outerIntensity > 0.004;
      glowMat.opacity = outerIntensity * shaftMaxOp;
      moteMat.opacity = outerIntensity * moteMaxOp;

      if (innerGlowMesh && innerGlowMat && innerMotes && innerMoteMat) {
        // 昼暮洞口天光自带温和 HDR 增益，在「清雅」档选择性泛光下呈现柔润光晕而无硬边
        innerGlowMat.color.copy(shaftTint).multiplyScalar(isNight ? 1.10 : 1.48);
        innerMoteMat.color.copy(isNight ? MOTE_NIGHT : (timeId === 'dusk' ? MOTE_DUSK : MOTE_INNER_DAY)).multiplyScalar(isNight ? 1.15 : 1.35);
        const showInner = innerIntensity > 0.004;
        innerGlowMesh.visible = showInner;
        innerMotes.visible = showInner;
        const innerShaftMaxOp = isNight ? 0.28 : 0.62;
        innerGlowMat.opacity = innerIntensity * innerShaftMaxOp;
        innerMoteMat.opacity = innerIntensity * moteMaxOp;
      }

      if (Number.isFinite(dt) && dt > 0) {
        const t = Number.isFinite(elapsed) ? elapsed : 0;
        if (glowMesh.visible) updateOuterMotes(t);
        if (innerMotes?.visible) updateInnerMotes(t);
      }
    } else {
      glowMat.opacity = 0;
      moteMat.opacity = 0;
      if (innerGlowMat) innerGlowMat.opacity = 0;
      if (innerMoteMat) innerMoteMat.opacity = 0;
    }
  }

  return {
    group,
    update,
    setSuppressed,
    reset,
    getEmergenceEffect: () => emergenceEffect,
    getStats: () => ({
      intensity,
      outerIntensity,
      innerIntensity,
      valleyOpened,
      emergenceActive: emergenceEffect.active,
      emergenceFovDelta: +emergenceEffect.fovDelta.toFixed(3),
      suppressed,
      triangles,
      degraded: false,
      disposed
    }),
    dispose() {
      if (disposed) return;
      disposed = true;
      glowGeo.dispose();
      glowMat.dispose();
      shaftFeatherTex.dispose();
      moteGeo.dispose();
      moteMat.dispose();
      innerGlowGeo?.dispose();
      innerGlowMat?.dispose();
      innerMoteMat?.dispose();
      group.removeFromParent();
    }
  };
}
