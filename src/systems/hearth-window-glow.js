import * as THREE from 'three';
import { chainProgramCacheKey } from './shader-cache-key.js';

/**
 * 篝火与窗棂暖光局部晕染（零新增 Three.js 光源、零额外 draw call、零逐帧堆分配，dt <= 0 严格冻结）：
 * - 在暮色与晴夜为晒谷场篝火坛（全向呼吸火光）及 8 户秦汉民居前窗棂/敞门灶口（定向前倾暖灯）建立紧凑点光源表；
 * - 通过 onBeforeCompile 注入真实世界法线感知的半兰伯特暖光晕染：
 *   * 围炉夜话村民与巷陌行人：面火一侧泛起跃动暖橘火光，背火一侧保留清冷月蓝，明暗冷暖层次自然立体；
 *   * 民居夯土墙脚、屋檐底面、门廊台基、草席矮凳与窗前草浪地坪：直接承接窗棂透出的柔暖灯影，不被台基裁切；
 * - 白昼晴天（uHwgActive <= 0.004）着色器严格早退零开销；雨夜篝火随实际火堆同步熄灭；dispose() 完整还原材质。
 */

const MAX_WARM_LIGHTS = 20;
const PROJECT_VERTEX = '#include <project_vertex>';
const OPAQUE_FRAGMENT = '#include <opaque_fragment>';

const installed = new WeakMap();

const VERT_HEADER_GLSL = /* glsl */`
varying vec3 vHwgWorldPos;
varying vec3 vHwgWorldNormal;
`;

const VERT_INJECT_GLSL = /* glsl */`
{
  #ifdef USE_INSTANCING
    vec4 hwgWPos = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
    mat3 hwgNMat = mat3(modelMatrix) * mat3(instanceMatrix);
  #else
    vec4 hwgWPos = modelMatrix * vec4(transformed, 1.0);
    mat3 hwgNMat = mat3(modelMatrix);
  #endif
  vHwgWorldPos = hwgWPos.xyz;
  vec3 hwgRawN = hwgNMat * objectNormal;
  vHwgWorldNormal = hwgRawN * inversesqrt(max(dot(hwgRawN, hwgRawN), 0.00001));
}
#include <project_vertex>
`;

const FRAG_HEADER_GLSL = /* glsl */`
#define MAX_WARM_LIGHTS ${MAX_WARM_LIGHTS}
uniform float uHwgActive;
uniform float uHwgBonfire;
uniform float uHwgWindow;
uniform float uHwgRoleActor;
uniform int uHwgCount;
uniform vec4 uHwgBounds;
uniform vec3 uHwgFireColor;
uniform vec3 uHwgWinColor;
uniform vec4 uHwgPosRad[MAX_WARM_LIGHTS];
uniform vec4 uHwgDirKind[MAX_WARM_LIGHTS];
varying vec3 vHwgWorldPos;
varying vec3 vHwgWorldNormal;
`;

const FRAG_INJECT_GLSL = /* glsl */`
if (uHwgActive > 0.004 &&
    vHwgWorldPos.x >= uHwgBounds.x && vHwgWorldPos.x <= uHwgBounds.z &&
    vHwgWorldPos.z >= uHwgBounds.y && vHwgWorldPos.z <= uHwgBounds.w) {
  vec3 hwgN = vHwgWorldNormal * inversesqrt(max(dot(vHwgWorldNormal, vHwgWorldNormal), 0.00001));
  if (!gl_FrontFacing) hwgN = -hwgN;
  vec3 hwgFireSum = vec3(0.0);
  vec3 hwgWinSum = vec3(0.0);
  for (int i = 0; i < MAX_WARM_LIGHTS; i++) {
    if (i >= uHwgCount) break;
    vec4 hwgLp = uHwgPosRad[i];
    vec3 hwgToL = hwgLp.xyz - vHwgWorldPos;
    float hwgD2 = dot(hwgToL, hwgToL);
    float hwgR = hwgLp.w;
    if (hwgD2 >= hwgR * hwgR) continue;
    float hwgD = sqrt(max(hwgD2, 0.0009));
    vec3 hwgLDir = hwgToL / hwgD;
    float hwgU = hwgD / hwgR;
    // 平滑物理感衰减：近处丰润柔和、边界自然消隐无硬圈
    float hwgAtten = pow(max(0.0, 1.0 - hwgU), 2.10) / (1.0 + 0.52 * hwgD2);
    vec4 hwgLd = uHwgDirKind[i];
    if (dot(hwgLd.xyz, hwgLd.xyz) > 0.01) {
      // 窗棂与门廊暖光朝屋外与门前地面前倾投射，绝不穿透实心后墙
      float hwgFwdDot = dot(-hwgLDir, hwgLd.xyz);
      float hwgCone = smoothstep(-0.18, 0.42, hwgFwdDot);
      hwgAtten *= hwgCone;
    }
    if (hwgAtten <= 0.0004) continue;
    float hwgNdl = dot(hwgN, hwgLDir);
    float hwgWrap = mix(0.30, 0.44, uHwgRoleActor);
    float hwgDiff = clamp((hwgNdl + hwgWrap) / (1.0 + hwgWrap), 0.0, 1.0);
    // 人物衣袍与脸庞面火受光分明、背火留冷月影；地面与草坡受光平顺柔润
    float hwgFacing = mix(0.34 + 0.66 * hwgDiff, 0.12 + 0.88 * hwgDiff, uHwgRoleActor);
    float hwgContrib = hwgAtten * hwgFacing * hwgLd.w;
    if (i == 0) {
      hwgFireSum += uHwgFireColor * (hwgContrib * uHwgBonfire);
    } else {
      hwgWinSum += uHwgWinColor * (hwgContrib * uHwgWindow);
    }
  }
  vec3 hwgTotal = hwgFireSum + hwgWinSum;
  if (dot(hwgTotal, hwgTotal) > 0.00001) {
    // 柔膝压缩，防止紧挨火堆的浅色草席或双窗交汇处过曝发白
    vec3 hwgSoft = hwgTotal / (vec3(1.0) + hwgTotal * 0.64);
    outgoingLight += diffuseColor.rgb * hwgSoft * mix(1.02, 1.68, uHwgRoleActor)
                   + hwgSoft * mix(0.040, 0.092, uHwgRoleActor);
  }
}
#include <opaque_fragment>
`;

const VERT_GLOW_HEADER_GLSL = /* glsl */`
#define MAX_WARM_LIGHTS ${MAX_WARM_LIGHTS}
uniform float uHwgActive;
uniform float uHwgBonfire;
uniform float uHwgWindow;
uniform int uHwgCount;
uniform vec4 uHwgBounds;
uniform vec3 uHwgFireColor;
uniform vec3 uHwgWinColor;
uniform vec4 uHwgPosRad[MAX_WARM_LIGHTS];
uniform vec4 uHwgDirKind[MAX_WARM_LIGHTS];
varying vec3 vHwgVertLight;
`;

const VERT_GLOW_INJECT_GLSL = /* glsl */`
{
  vHwgVertLight = vec3(0.0);
  if (uHwgActive > 0.004) {
    #ifdef USE_INSTANCING
      vec4 hwgWPos = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
    #else
      vec4 hwgWPos = modelMatrix * vec4(transformed, 1.0);
    #endif
    if (hwgWPos.x >= uHwgBounds.x && hwgWPos.x <= uHwgBounds.z &&
        hwgWPos.z >= uHwgBounds.y && hwgWPos.z <= uHwgBounds.w) {
      vec3 hwgFireSum = vec3(0.0);
      vec3 hwgWinSum = vec3(0.0);
      for (int i = 0; i < MAX_WARM_LIGHTS; i++) {
        if (i >= uHwgCount) break;
        vec4 hwgLp = uHwgPosRad[i];
        vec3 hwgToL = hwgLp.xyz - hwgWPos.xyz;
        float hwgD2 = dot(hwgToL, hwgToL);
        float hwgR = hwgLp.w;
        if (hwgD2 >= hwgR * hwgR) continue;
        float hwgD = sqrt(max(hwgD2, 0.0009));
        vec3 hwgLDir = hwgToL / hwgD;
        float hwgU = hwgD / hwgR;
        float hwgAtten = pow(max(0.0, 1.0 - hwgU), 2.10) / (1.0 + 0.52 * hwgD2);
        vec4 hwgLd = uHwgDirKind[i];
        if (dot(hwgLd.xyz, hwgLd.xyz) > 0.01) {
          float hwgFwdDot = dot(-hwgLDir, hwgLd.xyz);
          hwgAtten *= smoothstep(-0.18, 0.42, hwgFwdDot);
        }
        if (hwgAtten <= 0.0004) continue;
        float hwgContrib = hwgAtten * 0.72 * hwgLd.w;
        if (i == 0) hwgFireSum += uHwgFireColor * (hwgContrib * uHwgBonfire);
        else hwgWinSum += uHwgWinColor * (hwgContrib * uHwgWindow);
      }
      vec3 hwgTotal = hwgFireSum + hwgWinSum;
      if (dot(hwgTotal, hwgTotal) > 0.00001) {
        vHwgVertLight = hwgTotal / (vec3(1.0) + hwgTotal * 0.64);
      }
    }
  }
}
#include <project_vertex>
`;

const FRAG_VERT_GLOW_HEADER_GLSL = /* glsl */`
varying vec3 vHwgVertLight;
`;

const FRAG_VERT_GLOW_INJECT_GLSL = /* glsl */`
if (dot(vHwgVertLight, vHwgVertLight) > 0.00001) {
  outgoingLight += diffuseColor.rgb * vHwgVertLight * 1.02 + vHwgVertLight * 0.040;
}
#include <opaque_fragment>
`;

const FIRE_BASE_COLOR = new THREE.Color(1.00, 0.54, 0.20);
const WIN_BASE_COLOR = new THREE.Color(1.00, 0.70, 0.32);

function clamp01(v) {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

export function createHearthWindowGlow({
  village,
  terrain,
  field,
  qinHanHomestead,
  qinHanCompletion,
  people,
  fauna,
  props,
  scatter,
  qianmoPaths,
  leisureGrove,
  hospitalityFeast,
  communityLife,
  interiorCommunityActorsGroup,
  grassWaveRing,
  sky
} = {}) {
  const f = field || terrain?.field;
  const posRadArr = [];
  const dirKindArr = [];
  for (let i = 0; i < MAX_WARM_LIGHTS; i++) {
    posRadArr.push(new THREE.Vector4(0, -500, 0, 1));
    dirKindArr.push(new THREE.Vector4(0, 0, 0, 0));
  }

  let lightCount = 0;

  // Slot 0: 晒谷场篝火坛（始终占位 index 0，便于着色器区分火堆呼吸闪烁与窗棂稳光）
  const feast = qinHanCompletion?.getNightFeastState?.();
  const hearth = qinHanHomestead?.layout?.hearth || feast || { x: 44, y: 0, z: -128 };
  const hx = Number.isFinite(hearth.x) ? hearth.x : 44;
  const hz = Number.isFinite(hearth.z) ? hearth.z : -128;
  const hy = Number.isFinite(hearth.y) ? hearth.y : (f ? f.sample(hx, hz) : 0);
  posRadArr[0].set(hx, hy + 0.62, hz, 9.8);
  dirKindArr[0].set(0, 0, 0, 2.55);
  lightCount = 1;

  // Slots 1..16: 秦汉民居双前窗暖灯
  const houses = Array.isArray(village?.houseInfo) ? village.houseInfo : [];
  for (let i = 0; i < houses.length && lightCount < MAX_WARM_LIGHTS; i++) {
    const h = houses[i];
    if (!h || !Number.isFinite(h.x) || !Number.isFinite(h.z)) continue;
    const rot = Number.isFinite(h.rot) ? h.rot : 0;
    const ca = Math.cos(rot);
    const sa = Math.sin(rot);
    const w = Number.isFinite(h.w) ? h.w : 5.2;
    const d = Number.isFinite(h.d) ? h.d : 4.2;
    const bh = Number.isFinite(h.h) ? h.h : 3.2;
    const gy = Number.isFinite(h.gy) ? h.gy : (f ? f.sample(h.x, h.z) : 0);
    const winCenter = w * (h.winCenterFrac ?? 0.29);
    const winY = (gy - 0.12) + (h.winMidYFrac ?? 0.565) * bh;
    const front = d * 0.5 + 0.16;

    // 屋外前倾投影方向（兼顾门廊地面、窗框周围夯土与檐口下沿）
    const dLen = Math.hypot(sa, -0.34, ca) || 1;
    const fdx = sa / dLen;
    const fdy = -0.34 / dLen;
    const fdz = ca / dLen;

    for (let side = 0; side < 2 && lightCount < MAX_WARM_LIGHTS; side++) {
      const lx = (side ? 1 : -1) * winCenter;
      const wx = h.x + ca * lx + sa * front;
      const wz = h.z - sa * lx + ca * front;
      posRadArr[lightCount].set(wx, winY, wz, 7.4);
      dirKindArr[lightCount].set(fdx, fdy, fdz, 2.40);
      lightCount++;
    }
  }

  // Remaining slots (up to 3): 敞门灶间门廊暖光
  const openHearthIndices = [1, 4, 6];
  for (let k = 0; k < openHearthIndices.length && lightCount < MAX_WARM_LIGHTS; k++) {
    const h = houses[openHearthIndices[k]];
    if (!h || !Number.isFinite(h.x) || !Number.isFinite(h.z)) continue;
    const rot = Number.isFinite(h.rot) ? h.rot : 0;
    const ca = Math.cos(rot);
    const sa = Math.sin(rot);
    const d = Number.isFinite(h.d) ? h.d : 4.2;
    const gy = Number.isFinite(h.gy) ? h.gy : (f ? f.sample(h.x, h.z) : 0);
    const front = d * 0.5 + 0.34;
    const dLen = Math.hypot(sa, -0.28, ca) || 1;
    posRadArr[lightCount].set(h.x + sa * front, gy + 1.05, h.z + ca * front, 7.6);
    dirKindArr[lightCount].set(sa / dLen, -0.28 / dLen, ca / dLen, 2.45);
    lightCount++;
  }

  const boundsVec = new THREE.Vector4(Infinity, Infinity, -Infinity, -Infinity);
  function recomputeLightBounds() {
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < lightCount; i++) {
      const p = posRadArr[i];
      if (!Number.isFinite(p.x) || !Number.isFinite(p.z) || !(p.w > 0)) continue;
      if (p.x - p.w < minX) minX = p.x - p.w;
      if (p.z - p.w < minZ) minZ = p.z - p.w;
      if (p.x + p.w > maxX) maxX = p.x + p.w;
      if (p.z + p.w > maxZ) maxZ = p.z + p.w;
    }
    if (minX <= maxX && minZ <= maxZ) boundsVec.set(minX, minZ, maxX, maxZ);
    else boundsVec.set(1, 1, -1, -1);
  }
  recomputeLightBounds();

  const sharedUniforms = {
    uHwgActive: { value: 0 },
    uHwgBonfire: { value: 0 },
    uHwgWindow: { value: 0 },
    uHwgCount: { value: lightCount },
    uHwgBounds: { value: boundsVec },
    uHwgFireColor: { value: FIRE_BASE_COLOR.clone() },
    uHwgWinColor: { value: WIN_BASE_COLOR.clone() },
    uHwgPosRad: { value: posRadArr },
    uHwgDirKind: { value: dirKindArr }
  };

  const hookedRecords = [];
  let disposed = false;
  let simTime = 0;

  function patchMaterial(mat, isActor, vertexOnly = false) {
    if (!mat || mat.isShaderMaterial || mat.transparent || mat.userData?.skyIgnore) return;
    if (installed.has(mat)) return;
    if (typeof mat.onBeforeCompile !== 'function') return;
    if (mat.isMeshBasicMaterial || mat.isPointsMaterial || mat.isLineBasicMaterial || mat.isSpriteMaterial) return;

    const prevHook = mat.onBeforeCompile;
    const roleUniform = { value: isActor ? 1.0 : 0.0 };
    const keyTag = vertexOnly
      ? 'hearth-window-glow-vtx-v1'
      : (isActor ? 'hearth-window-glow-actor-v1' : 'hearth-window-glow-env-v1');
    const restoreKey = chainProgramCacheKey(mat, keyTag);

    const hook = function (shader, renderer) {
      prevHook.call(this, shader, renderer);
      if (disposed) return;
      if (!shader?.vertexShader?.includes(PROJECT_VERTEX) || !shader?.fragmentShader?.includes(OPAQUE_FRAGMENT)) return;
      Object.assign(shader.uniforms, sharedUniforms);
      if (vertexOnly) {
        if (!shader.vertexShader.includes('varying vec3 vHwgVertLight;')) {
          shader.vertexShader = VERT_GLOW_HEADER_GLSL + '\n' + shader.vertexShader.replace(PROJECT_VERTEX, VERT_GLOW_INJECT_GLSL);
        }
        if (!shader.fragmentShader.includes('varying vec3 vHwgVertLight;')) {
          shader.fragmentShader = FRAG_VERT_GLOW_HEADER_GLSL + '\n' + shader.fragmentShader.replace(OPAQUE_FRAGMENT, FRAG_VERT_GLOW_INJECT_GLSL);
        }
      } else {
        shader.uniforms.uHwgRoleActor = roleUniform;
        if (!shader.vertexShader.includes('varying vec3 vHwgWorldNormal;')) {
          shader.vertexShader = VERT_HEADER_GLSL + '\n' + shader.vertexShader.replace(PROJECT_VERTEX, VERT_INJECT_GLSL);
        }
        if (!shader.fragmentShader.includes('uniform float uHwgActive;')) {
          shader.fragmentShader = FRAG_HEADER_GLSL + '\n' + shader.fragmentShader.replace(OPAQUE_FRAGMENT, FRAG_INJECT_GLSL);
        }
      }
    };

    mat.onBeforeCompile = hook;
    mat.needsUpdate = true;
    const rec = { material: mat, prevHook, hook, restoreKey };
    installed.set(mat, rec);
    hookedRecords.push(rec);
  }

  function registerRoot(root, isActor = false, vertexOnly = false) {
    if (!root || typeof root.traverse !== 'function') return;
    root.traverse((obj) => {
      if (!obj || !obj.isMesh || !obj.material) return;
      const nm = obj.name || '';
      if (nm === 'house-windows' || nm === 'qin-han-night-bonfire' || nm === 'qin-han-hearth-embers') return;
      const actorHint = isActor || nm.startsWith('community-life-') || nm.startsWith('people-') || nm.startsWith('fauna-');
      if (Array.isArray(obj.material)) {
        for (let i = 0; i < obj.material.length; i++) patchMaterial(obj.material[i], actorHint, vertexOnly);
      } else {
        patchMaterial(obj.material, actorHint, vertexOnly);
      }
    });
  }

  // 注册人物与动物材质（优先标记 actor 角色，面火侧呈更立体温暖光影）
  registerRoot(interiorCommunityActorsGroup, true);
  registerRoot(people?.group, true);
  registerRoot(fauna?.group, true);
  registerRoot(communityLife?.group, true);

  // 注册夜话篝火群体、民居墙檐台基、地面草径与风吹草甸（草甸与散落草簇用逐顶点暖光避免暮夜重度像素过绘）
  registerRoot(qinHanCompletion?.group, false);
  registerRoot(qinHanHomestead?.group, false);
  registerRoot(village?.group, false);
  registerRoot(hospitalityFeast?.group, false);
  registerRoot(leisureGrove?.group, false);
  registerRoot(props?.group, false);
  registerRoot(scatter?.group, false, true);
  registerRoot(qianmoPaths?.group, false);
  if (terrain?.mesh) registerRoot(terrain.mesh, false);
  if (grassWaveRing?.mesh) registerRoot(grassWaveRing.mesh, false, true);

  function syncLighting(skyInstance) {
    const s = skyInstance || sky;
    if (!s) {
      sharedUniforms.uHwgActive.value = 0;
      sharedUniforms.uHwgBonfire.value = 0;
      sharedUniforms.uHwgWindow.value = 0;
      return;
    }

    const live = typeof s.getAppearanceState === 'function' ? s.getAppearanceState() : null;
    const app = live || s.getAppearance?.();
    const timeId = s.timeId ?? app?.timeId ?? 'day';
    const rain = clamp01(Number.isFinite(s.rainIntensity) ? s.rainIntensity : (Number(app?.rainIntensity) || 0));

    const hasSmoothPhase = Boolean(
      live &&
      Number.isFinite(live.day) &&
      Number.isFinite(live.dawn) &&
      Number.isFinite(live.dusk) &&
      Number.isFinite(live.night)
    );

    let winTarget = 0;
    let fireTarget = 0;
    if (hasSmoothPhase) {
      const wDawn = clamp01(live.dawn);
      const wDusk = clamp01(live.dusk);
      const wNight = clamp01(live.night);
      winTarget = wNight * 1.00 + wDusk * 0.78 + wDawn * 0.16;
      fireTarget = (wNight * 1.00 + wDusk * 0.86) * (1.0 - clamp01((rain - 0.18) / 0.14));
    } else {
      winTarget = timeId === 'night' ? 1.00 : timeId === 'dusk' ? 0.78 : timeId === 'dawn' ? 0.16 : 0;
      fireTarget = (timeId === 'night' ? 1.00 : timeId === 'dusk' ? 0.86 : 0) * (rain < 0.28 ? 1 : 0);
    }

    // 与晴夜篝火实际状态联动（雨夜火熄时柔和退净）
    const feastState = qinHanCompletion?.getNightFeastState?.();
    if (feastState && Number.isFinite(feastState.x) && Number.isFinite(feastState.z)) {
      const fy = Number.isFinite(feastState.y) ? feastState.y : hy;
      const p0 = posRadArr[0];
      if (Math.abs(p0.x - feastState.x) > 1e-3 || Math.abs(p0.y - (fy + 0.62)) > 1e-3 || Math.abs(p0.z - feastState.z) > 1e-3) {
        p0.set(feastState.x, fy + 0.62, feastState.z, 9.8);
        recomputeLightBounds();
      }
      if (feastState.active === false && timeId !== 'dusk') {
        fireTarget = 0;
      }
    }

    // 有机呼吸火光闪烁（dt <= 0 冻结 simTime，画面完全静止无抖动）
    const fireFlicker = 1.0 + 0.085 * Math.sin(simTime * 5.8) + 0.045 * Math.cos(simTime * 11.3 + 0.9);
    const winBreath = 1.0 + 0.032 * Math.sin(simTime * 2.4 + 0.5);

    const fVal = fireTarget * fireFlicker;
    const wVal = winTarget * winBreath;
    sharedUniforms.uHwgBonfire.value = fVal;
    sharedUniforms.uHwgWindow.value = wVal;
    sharedUniforms.uHwgActive.value = Math.max(fVal, wVal);

    // 火焰色温微脉动（跃动时稍偏暖金，回落时沉为炭橘）
    const tempShift = 0.04 * Math.sin(simTime * 7.4 + 1.2);
    sharedUniforms.uHwgFireColor.value.setRGB(
      FIRE_BASE_COLOR.r,
      clamp01(FIRE_BASE_COLOR.g + tempShift),
      clamp01(FIRE_BASE_COLOR.b + tempShift * 0.5)
    );
    sharedUniforms.uHwgWinColor.value.copy(WIN_BASE_COLOR);
  }

  syncLighting(sky);

  function update(dt, skyInstance) {
    if (disposed) return;
    if (Number.isFinite(dt) && dt > 0) {
      simTime = (simTime + Math.min(dt, 0.1)) % 4096;
    }
    syncLighting(skyInstance);
  }

  function getStats() {
    return {
      lightCount,
      patchedMaterials: hookedRecords.length,
      active: sharedUniforms.uHwgActive.value > 0.004,
      bonfire: +sharedUniforms.uHwgBonfire.value.toFixed(3),
      window: +sharedUniforms.uHwgWindow.value.toFixed(3),
      simTime: +simTime.toFixed(3),
      drawCalls: 0,
      disposed
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    sharedUniforms.uHwgActive.value = 0;
    sharedUniforms.uHwgBonfire.value = 0;
    sharedUniforms.uHwgWindow.value = 0;
    for (let i = 0; i < hookedRecords.length; i++) {
      const rec = hookedRecords[i];
      if (rec.material.onBeforeCompile === rec.hook) {
        rec.material.onBeforeCompile = rec.prevHook;
      }
      rec.restoreKey();
      rec.material.needsUpdate = true;
      installed.delete(rec.material);
    }
    hookedRecords.length = 0;
  }

  return { registerRoot, update, getStats, dispose };
}
