import * as THREE from 'three';
import { chainProgramCacheKey } from './shader-cache-key.js';

/**
 * 雨中与雨后瓦面/青石湿润反光（零额外 draw call、零纹理、零逐帧堆分配，dt = 0 严格冻结）：
 * - 独立物理湿润度状态（wetness ∈ [0, 1]）：降雨时快速浸润，雨停放晴后缓释保留约 50 秒，
 *   呈现「雨过天青、青瓦泛银、青石映天」的真实雨后水光质感；降雪时自动凝退。
 * - 瓦面（houses-tiles / houses-roof）：湿深黛瓦底色 + 沿瓦垄法线的天光菲涅尔镜面反光 + 锐利日光高光；
 * - 石径/院地/田埂（lane-stones / village-road / qianmo-paths-ground / terrain）：
 *   世界空间程序化积水斑块（仅作用于平缓朝上面），水洼处映出清透天光与暖阳微芒。
 * - 干燥晴天（uWetness <= 0.004）严格早退，零色差零开销。
 */

const installed = new WeakMap();
const BEGIN_VERTEX = '#include <begin_vertex>';
const OPAQUE_FRAGMENT = '#include <opaque_fragment>';

const TARGET_ROOF_RE = /^(houses-tiles|houses-roof)$/i;
const TARGET_STONE_RE = /^(lane-stones|village-road|village-spurs|qianmo-paths-ground|village-routes-ground|hinterland-paths|leisure-grove-solid|valley-borderlands-ground|qin-han-completion-static)$/i;
const TARGET_GROUND_RE = /^(terrain|ground-patch)$/i;

const VERT_HEADER_GLSL = /* glsl */`
varying vec3 vWetWorldPos;
varying vec3 vWetWorldNormal;
`;

const VERT_INJECT_GLSL = /* glsl */`
#include <begin_vertex>
{
  #ifdef USE_INSTANCING
    vec4 wsWorld = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
    mat3 wsNMat = mat3(modelMatrix) * mat3(instanceMatrix);
  #else
    vec4 wsWorld = modelMatrix * vec4(transformed, 1.0);
    mat3 wsNMat = mat3(modelMatrix);
  #endif
  vWetWorldPos = wsWorld.xyz;
  vec3 wsRawN = wsNMat * objectNormal;
  vWetWorldNormal = wsRawN * inversesqrt(max(dot(wsRawN, wsRawN), 0.00001));
}
`;

const FRAG_HEADER_GLSL = /* glsl */`
uniform float uWetness;
uniform float uWetRole; // 1.0 = roof tiles, 0.6 = stone/lanes/courtyards, 0.35 = terrain puddles
uniform float uWetTime;
uniform float uWetRain;
uniform vec3 uWetSunDir;
uniform vec3 uWetSunColor;
uniform vec3 uWetSkyTop;
uniform vec3 uWetSkyHorizon;
varying vec3 vWetWorldPos;
varying vec3 vWetWorldNormal;

float wsHash(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.53);
  return fract(p.x * p.y);
}
float wsNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(wsHash(i), wsHash(i + vec2(1.0, 0.0)), f.x),
    mix(wsHash(i + vec2(0.0, 1.0)), wsHash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}
float wsFbm(vec2 p) {
  return 0.56 * wsNoise(p) + 0.30 * wsNoise(p * 2.07 + vec2(3.1, -4.4)) + 0.14 * wsNoise(p * 4.17 + vec2(-6.2, 5.8));
}
`;

const FRAG_INJECT_GLSL = /* glsl */`
if (uWetness > 0.004) {
  vec3 wsN = vWetWorldNormal * inversesqrt(max(dot(vWetWorldNormal, vWetWorldNormal), 0.00001));
  vec3 wsV = cameraPosition - vWetWorldPos;
  float wsDist = length(wsV);
  wsV /= max(wsDist, 0.0001);
  float wsFade = 1.0 - smoothstep(125.0, 215.0, wsDist);
  float wsUp = smoothstep(0.18, 0.72, wsN.y);
  float wsMask = 0.0;
  float wsGloss = 0.0;

  if (uWetRole > 0.85) {
    // 瓦面湿润：雨润深黛瓦水膜 + 沿瓦垄自然水流光泽差异，绝不发白泛铬
    float tileStreak = 0.56 + 0.44 * wsNoise(vWetWorldPos.xz * 3.8 + vec2(vWetWorldPos.y * 2.2, -vWetWorldPos.y * 1.4));
    wsMask = uWetness * wsUp * (0.76 + 0.24 * tileStreak) * wsFade;
    wsGloss = uWetness * wsUp * tileStreak * wsFade;
  } else if (uWetRole > 0.45) {
    // 青石板/村巷/庭院：湿深石色 + 清晰映天积水斑块
    float flatMask = smoothstep(0.66, 0.90, wsN.y);
    float puddleNoise = wsFbm(vWetWorldPos.xz * 0.24 + vec2(1.7, -2.3));
    float puddle = smoothstep(0.43, 0.68, puddleNoise) * flatMask;
    float damp = 0.42 * wsUp;
    wsMask = uWetness * clamp(damp + puddle * 0.88, 0.0, 1.0) * wsFade;
    wsGloss = uWetness * clamp(damp * 0.48 + puddle * 0.98, 0.0, 1.0) * wsFade;
  } else {
    // 草坡与土径：仅极平缓低洼处形成疏朗雨洼反光，坡地微润不发油
    float flatSoil = smoothstep(0.87, 0.97, wsN.y);
    float puddleNoise = wsFbm(vWetWorldPos.xz * 0.17 - vec2(4.2, 1.9));
    float puddle = smoothstep(0.56, 0.77, puddleNoise) * flatSoil;
    wsMask = uWetness * (0.18 * flatSoil + puddle * 0.68) * wsFade;
    wsGloss = uWetness * puddle * 0.72 * wsFade;
  }

  if (wsMask > 0.002) {
    // 湿润加深多孔瓦片与青石底色（雨润黛瓦更沉静温润，对比出银白水光）
    float darken = uWetRole > 0.85 ? 0.44 : (uWetRole > 0.45 ? 0.30 : 0.20);
    outgoingLight *= (1.0 - darken * wsMask);

    // 降雨时在积水与瓦面叠加细微雨丝扰动法线
    vec3 wsMicroN = wsN;
    if (uWetRain > 0.04) {
      float rip = sin(length(fract(vWetWorldPos.xz * 1.35) - 0.5) * 28.0 - uWetTime * 11.0);
      wsMicroN = normalize(wsN + vec3(rip * 0.055 * uWetRain, 0.0, -rip * 0.048 * uWetRain));
    }

    float wsNdotV = clamp(dot(wsMicroN, wsV), 0.0, 1.0);
    float wsFresnel = 0.04 + 0.96 * pow(1.0 - wsNdotV, uWetRole > 0.85 ? 3.15 : 2.75);
    vec3 wsRefl = reflect(-wsV, wsMicroN);
    vec3 wsSkyRefl = mix(uWetSkyHorizon, uWetSkyTop, clamp(wsRefl.y * 0.88 + 0.12, 0.0, 1.0));

    // 瓦面与水洼反射天光 + 锐利雨后阳光高光（弱化宽泛白雾，凸显锐利瓦垄银光）
    vec3 wsSunN = uWetSunDir * inversesqrt(max(dot(uWetSunDir, uWetSunDir), 0.00001));
    vec3 wsHalf = normalize(wsSunN + wsV);
    float wsSpecSharp = pow(max(dot(wsMicroN, wsHalf), 0.0), uWetRole > 0.85 ? 64.0 : 58.0);
    float wsSpecBroad = pow(max(dot(wsMicroN, wsHalf), 0.0), 15.0);
    float sunVisibility = clamp(1.0 - uWetRain * 0.62, 0.25, 1.0);

    float reflCap = uWetRole > 0.85 ? 0.48 : (uWetRole > 0.45 ? 0.64 : 0.56);
    float reflGain = uWetRole > 0.85 ? 0.44 : (uWetRole > 0.45 ? 0.66 : 0.56);
    float reflBlend = clamp(wsGloss * wsFresnel * reflGain, 0.0, reflCap);
    outgoingLight = mix(outgoingLight, wsSkyRefl * (uWetRole > 0.85 ? 0.94 : 1.02), reflBlend);
    outgoingLight += uWetSunColor * (wsSpecSharp * 0.95 + wsSpecBroad * 0.08) * wsGloss * sunVisibility * (uWetRole > 0.85 ? 1.08 : 0.86);
  }
}
#include <opaque_fragment>
`;

const DAY_SUN_SPEC = new THREE.Color('#FFF4DF');
const TW_SUN_SPEC = new THREE.Color('#FFC68A');
const NIGHT_SUN_SPEC = new THREE.Color('#8EB0D8');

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

function roleForMesh(name) {
  if (TARGET_ROOF_RE.test(name)) return 1.0;
  if (TARGET_STONE_RE.test(name)) return 0.6;
  if (TARGET_GROUND_RE.test(name)) return 0.35;
  return 0;
}

export function createWetSurfaces({ terrain, village, scatter, hinterland, qianmoPaths, villageRoutes, leisureGrove, valleyBorderlands, qinHanCompletion, sky } = {}) {
  let disposed = false;
  let compileCount = 0;
  let wetness = 0;

  const sharedWetness = { value: 0 };
  const sharedTime = { value: 0 };
  const sharedRain = { value: 0 };
  const sharedSunDir = { value: new THREE.Vector3(0.44, 0.72, 0.39).normalize() };
  const sharedSunColor = { value: DAY_SUN_SPEC.clone() };
  const sharedSkyTop = { value: new THREE.Color('#3B7BC2') };
  const sharedSkyHorizon = { value: new THREE.Color('#9FCBE6') };

  const entries = [];
  let matchedMeshes = 0;

  function wrapMaterial(material, role) {
    if (!material || material.transparent || material.isShaderMaterial || material.isRawShaderMaterial) return;
    if (typeof material.onBeforeCompile !== 'function') return;
    if (installed.has(material)) return;
    const existingKey = typeof material.customProgramCacheKey === 'function' ? material.customProgramCacheKey() : '';
    if (existingKey && existingKey.includes('paddy-water')) return;

    const previousHook = material.onBeforeCompile;
    const restoreKey = chainProgramCacheKey(material, 'wet-sheen-v1');
    const roleUniform = { value: role };

    const hook = function (shader, renderer) {
      previousHook.call(this, shader, renderer);
      if (disposed) return;
      if (!shader?.vertexShader?.includes(BEGIN_VERTEX) || !shader?.fragmentShader?.includes(OPAQUE_FRAGMENT)) return;
      shader.uniforms.uWetness = sharedWetness;
      shader.uniforms.uWetRole = roleUniform;
      shader.uniforms.uWetTime = sharedTime;
      shader.uniforms.uWetRain = sharedRain;
      shader.uniforms.uWetSunDir = sharedSunDir;
      shader.uniforms.uWetSunColor = sharedSunColor;
      shader.uniforms.uWetSkyTop = sharedSkyTop;
      shader.uniforms.uWetSkyHorizon = sharedSkyHorizon;

      if (!shader.vertexShader.includes('varying vec3 vWetWorldNormal;')) {
        shader.vertexShader = VERT_HEADER_GLSL + '\n' + shader.vertexShader.replace(BEGIN_VERTEX, VERT_INJECT_GLSL);
      }
      if (!shader.fragmentShader.includes('uniform float uWetness;')) {
        shader.fragmentShader = FRAG_HEADER_GLSL + '\n' + shader.fragmentShader.replace(OPAQUE_FRAGMENT, FRAG_INJECT_GLSL);
      }
      compileCount++;
    };

    const record = { material, previousHook, hook, restoreKey, roleUniform };
    installed.set(material, record);
    entries.push(record);
    material.onBeforeCompile = hook;
    material.needsUpdate = true;
  }

  const roots = [
    unwrapRoot(village),
    unwrapRoot(terrain),
    unwrapRoot(scatter),
    unwrapRoot(hinterland),
    unwrapRoot(qianmoPaths),
    unwrapRoot(villageRoutes),
    unwrapRoot(leisureGrove),
    unwrapRoot(valleyBorderlands || leisureGrove?.valleyBorderlands),
    unwrapRoot(qinHanCompletion)
  ];

  for (let i = 0; i < roots.length; i++) {
    const root = roots[i];
    if (!root) continue;
    root.traverse((obj) => {
      if (!obj?.isMesh || !obj.material) return;
      const role = roleForMesh(String(obj.name || ''));
      if (role <= 0) return;
      matchedMeshes++;
      if (Array.isArray(obj.material)) {
        for (let k = 0; k < obj.material.length; k++) wrapMaterial(obj.material[k], role);
      } else {
        wrapMaterial(obj.material, role);
      }
    });
  }

  function setWetness(val) {
    if (disposed || !Number.isFinite(val)) return;
    wetness = clamp01(val);
    sharedWetness.value = wetness;
  }

  function update(dt, skyArg = sky) {
    if (disposed) return;
    const s = skyArg || sky;
    const advancing = Number.isFinite(dt) && dt > 0;
    const step = advancing ? Math.min(dt, 0.1) : 0;

    let rain = 0;
    let snow = 0;
    if (s) {
      rain = clamp01(Number.isFinite(s.rainIntensity) ? s.rainIntensity : 0);
      snow = clamp01(Number.isFinite(s.snowIntensity) ? s.snowIntensity : 0);
      const live = s.getAppearanceState?.();
      if (live) {
        if (live.sunDir?.isVector3 && live.sunDir.lengthSq() > 1e-6) {
          sharedSunDir.value.copy(live.sunDir).normalize();
        }
        if (live.skyTop?.isColor) sharedSkyTop.value.copy(live.skyTop);
        if (live.skyBottom?.isColor) sharedSkyHorizon.value.copy(live.skyBottom);
        const dayW = clamp01(live.day || 0);
        const twW = clamp01((live.dawn || 0) + (live.dusk || 0));
        const nightW = clamp01(live.night || 0);
        const sum = Math.max(0.001, dayW + twW + nightW);
        sharedSunColor.value.setRGB(
          (DAY_SUN_SPEC.r * dayW + TW_SUN_SPEC.r * twW + NIGHT_SUN_SPEC.r * nightW) / sum,
          (DAY_SUN_SPEC.g * dayW + TW_SUN_SPEC.g * twW + NIGHT_SUN_SPEC.g * nightW) / sum,
          (DAY_SUN_SPEC.b * dayW + TW_SUN_SPEC.b * twW + NIGHT_SUN_SPEC.b * nightW) / sum
        );
      }
    }

    if (advancing) {
      sharedTime.value = (sharedTime.value + step) % 4096;
      if (snow > 0.25) {
        // 降雪凝霜，湿滑水膜渐收
        wetness = Math.max(0, wetness - step * 0.28);
      } else if (rain > 0.05) {
        // 降雨快速浸润瓦面与青石
        const target = Math.min(1, 0.35 + rain * 0.65);
        wetness += (target - wetness) * (1 - Math.exp(-step * 0.65));
      } else if (wetness > 0) {
        // 雨停后保留湿润反光并约 50 秒自然风干（「雨过天青」）
        wetness = Math.max(0, wetness - step / 50.0);
      }
      sharedWetness.value = wetness;
    }
    sharedRain.value = rain;
  }

  function getStats() {
    return {
      enabled: entries.length > 0 && !disposed,
      disposed,
      materials: entries.length,
      meshes: matchedMeshes,
      wetness: +wetness.toFixed(3),
      rain: +sharedRain.value.toFixed(3),
      compileCount
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    wetness = 0;
    sharedWetness.value = 0;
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

  return { setWetness, update, getStats, dispose };
}
