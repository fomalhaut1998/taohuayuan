import * as THREE from 'three';
import { chainProgramCacheKey } from './shader-cache-key.js';

/**
 * 动态云影掠地（零额外 draw call、零纹理、零逐帧堆分配，dt = 0 严格冻结）：
 * - 在地形、田陌、村道、屋瓦、草丛与桃林材质上以 onBeforeCompile + chainProgramCacheKey
 *   叠加世界空间程序化流云暗影，漂移速度与云量严格同步 sky.getAppearanceState()（cloudClock / cloudCover）。
 * - 晴昼与晨暮呈现淡青黛色天光冷影（不发黑发灰），云隙微提暖阳呼吸感；
 *   入夜、暴雨、大雪、浓雾与远景雾尾自动柔淡归零，绝不干扰夜景与远山消雾。
 */

const installed = new WeakMap();
const BEGIN_VERTEX = '#include <begin_vertex>';
const OPAQUE_FRAGMENT = '#include <opaque_fragment>';

const TARGET_MESH_RE = /^(terrain|ground-patch|grass|grass-near|grass-approach|village-road|village-fields|village-spurs|houses-roof|houses-tiles|houses-body-\d+|hinterland-paths|hinterland-crown\d*|qianmo-paths-ground|village-routes-ground|leisure-grove-solid|leisure-grove-foliage|valley-borderlands-ground|valley-borderlands-blossoms|tree-near-\d+|tree-far-\d+|mulberry-core)$/i;

const VERT_HEADER_GLSL = /* glsl */`
varying vec2 vCloudShadowXZ;
`;

const VERT_INJECT_GLSL = /* glsl */`
#include <begin_vertex>
{
  #ifdef USE_INSTANCING
    vec4 csWorld = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
  #else
    vec4 csWorld = modelMatrix * vec4(transformed, 1.0);
  #endif
  vCloudShadowXZ = csWorld.xz;
}
`;

const FRAG_HEADER_GLSL = /* glsl */`
uniform vec2 uCloudShadowDrift;
uniform float uCloudShadowCover;
uniform float uCloudShadowStrength;
uniform float uCloudShadowWeight;
uniform vec3 uCloudShadowTint;
uniform vec3 uCloudShadowSunTint;
varying vec2 vCloudShadowXZ;

float csHash(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.53);
  return fract(p.x * p.y);
}
float csNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(csHash(i), csHash(i + vec2(1.0, 0.0)), f.x),
    mix(csHash(i + vec2(0.0, 1.0)), csHash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}
float csFbm(vec2 p) {
  float v = 0.0;
  v += 0.54 * csNoise(p);
  v += 0.30 * csNoise(p * 2.03 + vec2(4.7, -3.1));
  v += 0.16 * csNoise(p * 4.09 + vec2(-6.3, 8.2));
  return v;
}
`;

const FRAG_INJECT_GLSL = /* glsl */`
if (uCloudShadowStrength > 0.002) {
  // 大尺度流云投影（~78m 云团跨度）+ 有机域扭曲，模拟山谷上空舒卷浮云掠过田野与坡地
  vec2 csP = vCloudShadowXZ * 0.0128 + uCloudShadowDrift;
  vec2 csWarp = vec2(
    csNoise(csP * 0.64 + vec2(2.3, -1.7)),
    csNoise(csP * 0.64 + vec2(-5.4, 4.1))
  ) - 0.5;
  float csField = csFbm(csP + csWarp * 0.95);
  float csThr = clamp(0.55 - uCloudShadowCover * 0.24, 0.37, 0.51);
  float csCloud = smoothstep(csThr - 0.085, csThr + 0.115, csField);
  float csDist = length(vCloudShadowXZ - cameraPosition.xz);
  float csFade = 1.0 - smoothstep(155.0, 265.0, csDist);
  float csAmt = csCloud * csFade * uCloudShadowStrength * uCloudShadowWeight;
  // 云下染淡青黛天光冷影；云隙微透暖阳，拉出大画卷明暗呼吸层次
  float csSunBreak = (1.0 - smoothstep(0.0, 0.34, csCloud)) * csFade * uCloudShadowStrength * uCloudShadowWeight;
  vec3 csMod = mix(vec3(1.0), uCloudShadowTint, csAmt);
  csMod *= mix(vec3(1.0), uCloudShadowSunTint, csSunBreak * 0.32);
  outgoingLight *= csMod;
}
#include <opaque_fragment>
`;

const TINT_DAY = new THREE.Color(0.56, 0.67, 0.83);
const TINT_TWILIGHT = new THREE.Color(0.56, 0.60, 0.78);
const SUN_BREAK_DAY = new THREE.Color(1.11, 1.08, 1.01);
const SUN_BREAK_TWILIGHT = new THREE.Color(1.14, 1.04, 0.94);

function clamp01(v) {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function unwrapRoot(target) {
  if (!target) return null;
  if (target.isObject3D) return target;
  if (target.mesh?.isObject3D) return target.mesh;
  if (target.group?.isObject3D) return target.group;
  return null;
}

function weightForMesh(name) {
  if (/^(terrain|ground-patch|village-road|village-fields|village-spurs|hinterland-paths|qianmo-paths-ground|village-routes-ground|valley-borderlands-ground)$/i.test(name)) {
    return 1.0;
  }
  if (/^(houses-roof|houses-tiles|houses-body-|leisure-grove-solid)/i.test(name)) {
    return 0.78;
  }
  return 0.66;
}

export function createCloudShadows({ terrain, village, scatter, flora, hinterland, leisureGrove, qianmoPaths, villageRoutes, valleyBorderlands, sky } = {}) {
  let disposed = false;
  let compileCount = 0;

  const sharedDrift = { value: new THREE.Vector2(1.42, 0.88) };
  const sharedCover = { value: 0.44 };
  const sharedStrength = { value: 0.82 };
  const sharedTint = { value: TINT_DAY.clone() };
  const sharedSunTint = { value: SUN_BREAK_DAY.clone() };

  const entries = [];
  let matchedMeshes = 0;
  let fallbackClock = 0;

  function wrapMaterial(material, weight) {
    if (!material || material.transparent || material.isShaderMaterial || material.isRawShaderMaterial) return;
    if (typeof material.onBeforeCompile !== 'function') return;
    if (installed.has(material)) return;
    const existingKey = typeof material.customProgramCacheKey === 'function' ? material.customProgramCacheKey() : '';
    if (existingKey && existingKey.includes('paddy-water')) return;

    const previousHook = material.onBeforeCompile;
    const restoreKey = chainProgramCacheKey(material, 'cloud-shadow-v1');
    const weightUniform = { value: weight };

    const hook = function (shader, renderer) {
      previousHook.call(this, shader, renderer);
      if (disposed) return;
      if (!shader?.vertexShader?.includes(BEGIN_VERTEX) || !shader?.fragmentShader?.includes(OPAQUE_FRAGMENT)) return;
      shader.uniforms.uCloudShadowDrift = sharedDrift;
      shader.uniforms.uCloudShadowCover = sharedCover;
      shader.uniforms.uCloudShadowStrength = sharedStrength;
      shader.uniforms.uCloudShadowWeight = weightUniform;
      shader.uniforms.uCloudShadowTint = sharedTint;
      shader.uniforms.uCloudShadowSunTint = sharedSunTint;

      if (!shader.vertexShader.includes('varying vec2 vCloudShadowXZ;')) {
        shader.vertexShader = VERT_HEADER_GLSL + '\n' + shader.vertexShader.replace(BEGIN_VERTEX, VERT_INJECT_GLSL);
      }
      if (!shader.fragmentShader.includes('uniform float uCloudShadowStrength;')) {
        shader.fragmentShader = FRAG_HEADER_GLSL + '\n' + shader.fragmentShader.replace(OPAQUE_FRAGMENT, FRAG_INJECT_GLSL);
      }
      compileCount++;
    };

    const record = { material, previousHook, hook, restoreKey, weightUniform };
    installed.set(material, record);
    entries.push(record);
    material.onBeforeCompile = hook;
    material.needsUpdate = true;
  }

  const roots = [
    unwrapRoot(terrain),
    unwrapRoot(village),
    unwrapRoot(scatter),
    unwrapRoot(flora),
    unwrapRoot(hinterland),
    unwrapRoot(leisureGrove),
    unwrapRoot(qianmoPaths),
    unwrapRoot(villageRoutes),
    unwrapRoot(valleyBorderlands || leisureGrove?.valleyBorderlands)
  ];

  for (let i = 0; i < roots.length; i++) {
    const root = roots[i];
    if (!root) continue;
    root.traverse((obj) => {
      if (!obj?.isMesh || !obj.material) return;
      const name = String(obj.name || '');
      if (!TARGET_MESH_RE.test(name)) return;
      matchedMeshes++;
      const w = weightForMesh(name);
      if (Array.isArray(obj.material)) {
        for (let k = 0; k < obj.material.length; k++) wrapMaterial(obj.material[k], w);
      } else {
        wrapMaterial(obj.material, w);
      }
    });
  }

  const liveAppearance = typeof sky?.getAppearanceState === 'function' ? sky.getAppearanceState() : null;

  function syncFromSky(dt) {
    let dayW = 1;
    let dawnW = 0;
    let duskW = 0;
    let nightW = 0;
    let cover = 0.44;
    let rain = 0;
    let snow = 0;
    let mist = 0;
    let cClock = fallbackClock;
    let sunX = 0.44;
    let sunZ = 0.39;

    if (sky && sky.enabled !== false && sky.disabled !== true) {
      if (liveAppearance && Number.isFinite(liveAppearance.day)) {
        dayW = clamp01(liveAppearance.day);
        dawnW = clamp01(liveAppearance.dawn || 0);
        duskW = clamp01(liveAppearance.dusk || 0);
        nightW = clamp01(liveAppearance.night || 0);
        mist = clamp01(liveAppearance.mist || 0);
        if (Number.isFinite(liveAppearance.cloudCover)) cover = clamp01(liveAppearance.cloudCover);
        if (Number.isFinite(liveAppearance.cloudClock)) cClock = liveAppearance.cloudClock;
        if (liveAppearance.sunDir?.isVector3) {
          sunX = liveAppearance.sunDir.x;
          sunZ = liveAppearance.sunDir.z;
        }
      } else {
        const tid = sky.timeId || 'day';
        dayW = tid === 'day' ? 1 : 0;
        dawnW = tid === 'dawn' ? 1 : 0;
        duskW = tid === 'dusk' ? 1 : 0;
        nightW = tid === 'night' ? 1 : 0;
        if (Number.isFinite(dt) && dt > 0) fallbackClock += Math.min(dt, 0.1) * 0.06;
        cClock = fallbackClock;
      }
      rain = clamp01(Number.isFinite(sky.rainIntensity) ? sky.rainIntensity : 0);
      snow = clamp01(Number.isFinite(sky.snowIntensity) ? sky.snowIntensity : 0);
    } else if (Number.isFinite(dt) && dt > 0) {
      fallbackClock += Math.min(dt, 0.1) * 0.06;
      cClock = fallbackClock;
    }

    const twW = clamp01(dawnW + duskW);
    const sunlit = clamp01(dayW + twW * 0.68) * (1 - nightW);
    const overcast = Math.max(rain, snow, mist * 0.85);
    // 云量过低（万里无云）或过满（阴雨满天）时云影自然减弱，多云晴昼最具明暗对比
    const coverCurve = Math.sin(clamp01((cover - 0.12) / 0.72) * Math.PI);
    const coverGate = 0.42 + 0.58 * Math.max(0, coverCurve);
    sharedCover.value = Math.max(0.28, Math.min(0.72, cover));
    sharedStrength.value = sunlit * (1 - overcast * 0.88) * coverGate * 0.90;

    // 与天空云层漂移同步，并随太阳水平方位微移云影落点
    const driftSpeed = 0.62;
    sharedDrift.value.set(
      1.35 + cClock * driftSpeed - sunX * 0.35,
      0.78 + cClock * (driftSpeed * 0.42) - sunZ * 0.35
    );

    const twMix = twW / Math.max(0.001, dayW + twW);
    sharedTint.value.copy(TINT_DAY).lerp(TINT_TWILIGHT, twMix);
    sharedSunTint.value.copy(SUN_BREAK_DAY).lerp(SUN_BREAK_TWILIGHT, twMix);
  }

  function update(dt) {
    if (disposed) return;
    syncFromSky(dt);
  }

  function getStats() {
    return {
      enabled: entries.length > 0 && !disposed,
      disposed,
      materials: entries.length,
      meshes: matchedMeshes,
      strength: +sharedStrength.value.toFixed(3),
      cover: +sharedCover.value.toFixed(3),
      drift: [+sharedDrift.value.x.toFixed(3), +sharedDrift.value.y.toFixed(3)],
      compileCount
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    sharedStrength.value = 0;
    for (let i = 0; i < entries.length; i++) {
      const rec = entries[i];
      if (installed.get(rec.material) !== rec) continue;
      installed.delete(rec.material);
      if (rec.material.onBeforeCompile === rec.hook) {
        rec.material.onBeforeCompile = rec.previousHook;
      }
      rec.restoreKey();
      rec.material.needsUpdate = true;
    }
  }

  syncFromSky(0);
  return { update, getStats, dispose };
}
