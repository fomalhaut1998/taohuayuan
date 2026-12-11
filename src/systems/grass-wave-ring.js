import * as THREE from 'three';
import { sampleGroundMaterial } from '../world/ground-surface.js';
import { chainProgramCacheKey } from './shader-cache-key.js';

/**
 * 世界固定风吹草甸（零「走到哪长到哪」视效、零行走期 CPU 重建、远景 76–128m 随机雾化柔溶 + 地表连续草浪联动）：
 * - 启动时一次性将武陵桃林与桃源盆地全部可通行干爽草坡，按自然野草群落噪声（密草甸与静谧林间空地交错）
 *   烘焙为世界坐标永久固定的空间分块 InstancedMesh（每块 54m×54m，带精确包围球与视锥裁剪）。
 * - 0–76m 视野内全部草丛始终保持 100% 真实高度，漫步百米绝不出现「前方凭空长草」或「环形草圈随身移动」；
 *   仅在 76–128m 远岚处按逐丛随机距离羽化入雾，彻底消除任何可见边界圆环。
 * - 同时以零额外 draw call 在地形着色器注入同相顺风行进草浪光泽，令近景立体草海与百米外青绿坡地浑然连片。
 * - 严格遵守 dt <= 0 冻结、四季 GPU 实时染调（零重建）、洞道自动隐藏与零逐帧堆分配。
 */

const TILE_SIZE = 54;
const SAMPLE_STEP = 1.44;
const FADE_START_MIN = 76.0;
const FADE_START_SPAN = 16.0;
const FADE_WIDTH = 36.0;
const MAX_VISIBLE_DIST = FADE_START_MIN + FADE_START_SPAN + FADE_WIDTH + 6.0; // 134m
const LOD_FAR_ENTER = 36.0;   // 距地块近沿 > 36m 切远景双叶几何（6 三角/丛，降面 60%）
const LOD_NEAR_RETURN = 30.0; // 6m 迟滞回切，漫步边界绝不闪烁抖动
const NEAR_TRIS_PER_CLUMP = 15;
const FAR_TRIS_PER_CLUMP = 6;

const SEASON_TIP_TINTS = {
  spring: new THREE.Color('#9ECE6E'),
  summer: new THREE.Color('#6BB45A'),
  autumn: new THREE.Color('#CFAF60'),
  winter: new THREE.Color('#B8BEB2')
};

// 四季 GPU 实时乘色与高度倍率（换季零 CPU 重建）
const SEASON_MULTIPLIERS = {
  spring: { tint: new THREE.Color(1.00, 1.00, 1.00), height: 1.00, terrainWave: 1.00 },
  summer: { tint: new THREE.Color(0.86, 1.04, 0.87), height: 1.12, terrainWave: 1.05 },
  autumn: { tint: new THREE.Color(1.24, 1.04, 0.72), height: 0.90, terrainWave: 0.85 },
  winter: { tint: new THREE.Color(1.00, 1.04, 1.06), height: 0.58, terrainWave: 0.00 }
};

const SUN_SHEEN_DAY = new THREE.Color(0.46, 0.48, 0.20);
const SUN_SHEEN_TWILIGHT = new THREE.Color(0.64, 0.38, 0.16);
const SUN_SHEEN_NIGHT = new THREE.Color(0.04, 0.07, 0.11);

function cellHash(ix, iz, salt) {
  let h = Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263) + Math.imul(salt | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise2(x, z, salt) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = cellHash(ix, iz, salt);
  const b = cellHash(ix + 1, iz, salt);
  const c = cellHash(ix, iz + 1, salt);
  const d = cellHash(ix + 1, iz + 1, salt);
  return (a + (b - a) * ux) + ((c + (d - c) * ux) - (a + (b - a) * ux)) * uz;
}

// 世界固定自然草甸密度场：多尺度有机分布（丰茂草坪与舒朗缓坡交错，毫无机械网格感）
function sampleMeadowDensity(wx, wz) {
  const macro = valueNoise2(wx * 0.048, wz * 0.048, 17);
  const mid = valueNoise2(wx * 0.13 + 7.3, wz * 0.13 - 4.1, 31);
  const micro = valueNoise2(wx * 0.31 - 11.4, wz * 0.31 + 9.2, 53);
  return macro * 0.56 + mid * 0.30 + micro * 0.14;
}

function clamp01(v) {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

// 按叶片规格构建草簇几何（近景 5 叶 15 三角 / 远景交叉双叶 6 三角，共享完全相同的着色器属性与风浪动画）
function buildClumpGeometryFromBlades(blades) {
  const pos = [];
  const col = [];
  const lifts = [];

  for (let b = 0; b < blades.length; b++) {
    const bl = blades[b];
    const ca = Math.cos(bl.ang);
    const sa = Math.sin(bl.ang);
    const put = (s, f, y, tone, lift) => {
      pos.push(-sa * s + ca * f + bl.ox, y, ca * s + sa * f + bl.oz);
      col.push(tone * (0.95 + 0.06 * lift), tone * (0.98 + 0.05 * lift), tone * (0.90 + 0.06 * lift));
      lifts.push(lift);
    };
    const w = bl.w;
    const h = bl.h;
    const l = bl.lean;
    const bn = bl.bend;

    const rl = [-w * 0.40, 0, -0.025];
    const rr = [ w * 0.40, 0, -0.025];
    const ml = [-w * 0.78, l * 0.42, h * 0.46];
    const mr = [ w * 0.78, l * 0.42, h * 0.46];
    const tip = [0, l + bn, h * 0.94];

    // Lower quad (2 tris)
    put(rl[0], rl[1], rl[2], 0.62, 0.0);
    put(rr[0], rr[1], rr[2], 0.62, 0.0);
    put(mr[0], mr[1], mr[2], 0.88, 0.48);
    put(rl[0], rl[1], rl[2], 0.62, 0.0);
    put(mr[0], mr[1], mr[2], 0.88, 0.48);
    put(ml[0], ml[1], ml[2], 0.88, 0.48);
    // Upper tip (1 tri)
    put(ml[0], ml[1], ml[2], 0.88, 0.48);
    put(mr[0], mr[1], mr[2], 0.88, 0.48);
    put(tip[0], tip[1], tip[2], 1.04, 1.0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('aWaveLift', new THREE.Float32BufferAttribute(lifts, 1));
  geo.computeVertexNormals();
  return geo;
}

// 近景 5 叶聚根自然草簇（每丛 15 三角）
function buildWaveClumpGeometry() {
  return buildClumpGeometryFromBlades([
    { ang: 0.25, ox: -0.09, oz: -0.05, h: 0.42, w: 0.032, lean: 0.20, bend: 0.14 },
    { ang: 1.50, ox:  0.08, oz: -0.07, h: 0.36, w: 0.029, lean: 0.17, bend: 0.12 },
    { ang: 2.75, ox:  0.10, oz:  0.06, h: 0.47, w: 0.034, lean: 0.22, bend: 0.15 },
    { ang: 4.02, ox: -0.04, oz:  0.09, h: 0.38, w: 0.030, lean: 0.18, bend: 0.12 },
    { ang: 5.26, ox: -0.07, oz:  0.02, h: 0.45, w: 0.033, lean: 0.21, bend: 0.14 }
  ]);
}

// 远景交叉双叶草簇（略加宽正交拱弯，每丛仅 6 三角、减面 60%，36m 外视觉丰茂度完全一致）
function buildFarWaveClumpGeometry() {
  return buildClumpGeometryFromBlades([
    { ang: 0.58, ox: -0.04, oz: -0.03, h: 0.44, w: 0.050, lean: 0.21, bend: 0.14 },
    { ang: 2.24, ox:  0.04, oz:  0.03, h: 0.41, w: 0.048, lean: 0.19, bend: 0.13 }
  ]);
}

const WAVE_VERT_HEADER = /* glsl */`
attribute float aWaveLift;
uniform float uGrassWaveTime;
uniform vec2 uGrassWindVec;
uniform float uGrassWindMag;
uniform vec3 uGrassFocusPos;
uniform float uGrassSeasonHeight;
uniform float uGrassAltScale;
varying float vGrassGust;
varying float vGrassLift;
`;

const WAVE_VERT_BODY = /* glsl */`
#include <begin_vertex>
{
  #ifdef USE_INSTANCING
    vec3 gwBaseW = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    mat3 gwBasis = mat3(modelMatrix) * mat3(instanceMatrix);
  #else
    vec3 gwBaseW = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    mat3 gwBasis = mat3(modelMatrix);
  #endif

  // 0–76m 始终保持 100% 完整自然高度，仅在 76–128m 远岚处按逐丛世界哈希柔溶入雾，彻底消除「走到哪长到哪」的圆圈感
  float gwCamDist = length(gwBaseW.xz - uGrassFocusPos.xz);
  float gwHash = fract(sin(dot(gwBaseW.xz, vec2(12.9898, 78.233))) * 43758.5453);
  float gwFadeStart = ${FADE_START_MIN.toFixed(1)} + gwHash * ${FADE_START_SPAN.toFixed(1)};
  float gwFarScale = 1.0 - smoothstep(gwFadeStart, gwFadeStart + ${FADE_WIDTH.toFixed(1)}, gwCamDist);
  float gwScale = gwFarScale * uGrassAltScale;
  transformed.xz *= max(0.001, gwScale);
  transformed.y *= max(0.001, gwScale * uGrassSeasonHeight);

  float gwLift = aWaveLift * gwScale;
  vGrassLift = gwLift;
  float gwBend = gwLift * (0.28 + 0.72 * gwLift);

  vec2 gwDir = uGrassWindVec * inversesqrt(max(dot(uGrassWindVec, uGrassWindVec), 0.0001));
  vec2 gwPerp = vec2(-gwDir.y, gwDir.x);
  float gwAlong = dot(gwBaseW.xz, gwDir);
  float gwAcross = dot(gwBaseW.xz, gwPerp);
  // 大尺度顺风行进草浪（约 12m 主浪 + 6.5m 细浪）+ 横向有机弧纹，拂过草海如碧浪翻涌
  float gwWarp = sin(gwAcross * 0.22 + uGrassWaveTime * 0.58) * 2.8 + cos(gwAlong * 0.11 - gwAcross * 0.16) * 1.9;
  float gwWaveA = 0.5 + 0.5 * sin(gwAlong * 0.52 - uGrassWaveTime * 2.65 + gwWarp * 0.42);
  float gwWaveB = 0.5 + 0.5 * sin(gwAlong * 0.94 - uGrassWaveTime * 3.95 + gwAcross * 0.30);
  float gwGust = pow(gwWaveA, 1.55) * 0.76 + gwWaveB * 0.24;
  float gwMicro = sin(uGrassWaveTime * 4.5 + gwBaseW.x * 1.9 + gwBaseW.z * 1.5) * 0.085;
  vGrassGust = gwGust * gwLift;

  // 行人足畔轻柔拨草（1.9m 内优雅拂开）；水平摆幅做弧长保真限幅，大风下绝不拉长变扁
  vec2 gwFromFoot = gwBaseW.xz - uGrassFocusPos.xz;
  float gwFootLen = max(0.001, length(gwFromFoot));
  float gwPart = (1.0 - smoothstep(0.40, 1.95, gwFootLen)) * 0.26;
  float gwWindCap = min(uGrassWindMag, 1.35);
  vec2 gwRawDisp = gwDir * ((0.14 + 0.34 * gwGust) * gwWindCap + gwMicro * 0.72) + gwPerp * (gwMicro * 0.55) + (gwFromFoot / gwFootLen) * gwPart;
  float gwDispLen = length(gwRawDisp);
  vec2 gwWorldDisp = gwRawDisp * (0.44 / (0.44 + gwDispLen)) * gwBend;

  vec3 gwUnitX = gwBasis[0] * inversesqrt(max(dot(gwBasis[0], gwBasis[0]), 0.0001));
  vec3 gwUnitZ = gwBasis[2] * inversesqrt(max(dot(gwBasis[2], gwBasis[2]), 0.0001));
  transformed.x += gwWorldDisp.x * gwUnitX.x + gwWorldDisp.y * gwUnitX.z;
  transformed.z += gwWorldDisp.x * gwUnitZ.x + gwWorldDisp.y * gwUnitZ.z;
  transformed.y -= min(0.18, dot(gwWorldDisp, gwWorldDisp) * 0.92);
}
`;

const WAVE_FRAG_HEADER = /* glsl */`
uniform vec3 uGrassSheenColor;
uniform vec3 uGrassSeasonTint;
uniform float uGrassSheenAmt;
varying float vGrassGust;
varying float vGrassLift;
`;

const WAVE_FRAG_BODY = /* glsl */`
{
  outgoingLight *= uGrassSeasonTint;
  // 草浪波谷沉翠、波峰受光泛起暖金翠泽，静态截图亦呈分明翻涌草浪带
  float gwWaveContrast = mix(0.86, 1.07, clamp(vGrassGust * 1.30, 0.0, 1.0));
  outgoingLight *= gwWaveContrast;
  float gwSheen = (vGrassGust * 0.86 + vGrassLift * 0.14) * uGrassSheenAmt;
  outgoingLight += diffuseColor.rgb * uGrassSeasonTint * uGrassSheenColor * gwSheen;
}
#include <opaque_fragment>
`;

// 地形连续风吹草浪注入（0 额外 draw call）：令 3D 草丛与远坡地表的顺风行进浪光完全同频无缝衔接
const TERR_VERT_HEADER = /* glsl */`
varying vec3 vTerrWaveWorldPos;
varying vec3 vTerrWaveWorldNormal;
`;

const TERR_VERT_BODY = /* glsl */`
#include <begin_vertex>
{
  vTerrWaveWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vec3 twRawN = mat3(modelMatrix) * objectNormal;
  vTerrWaveWorldNormal = twRawN * inversesqrt(max(dot(twRawN, twRawN), 0.00001));
}
`;

const TERR_FRAG_HEADER = /* glsl */`
uniform float uTerrWaveTime;
uniform vec2 uTerrWaveWindVec;
uniform vec3 uTerrWaveSheenCol;
uniform float uTerrWaveAmt;
uniform float uTerrWaveWaterY;
varying vec3 vTerrWaveWorldPos;
varying vec3 vTerrWaveWorldNormal;
`;

const TERR_FRAG_BODY = /* glsl */`
if (uTerrWaveAmt > 0.005) {
  float twDist = length(vTerrWaveWorldPos - cameraPosition);
  float twDistMask = smoothstep(8.0, 26.0, twDist) * (1.0 - smoothstep(115.0, 175.0, twDist));
  // 严格限定在干爽缓坡草地像素（自动避开土路、青石、崖壁、水面与冬雪）
  float twSlopeMask = smoothstep(0.70, 0.88, vTerrWaveWorldNormal.y);
  float twDryMask = smoothstep(uTerrWaveWaterY + 0.35, uTerrWaveWaterY + 1.05, vTerrWaveWorldPos.y);
  float twGreenMask = smoothstep(0.012, 0.095, diffuseColor.g - diffuseColor.r * 0.90);
  float twMask = twDistMask * twSlopeMask * twDryMask * twGreenMask * uTerrWaveAmt;
  if (twMask > 0.002) {
    vec2 twDir = uTerrWaveWindVec * inversesqrt(max(dot(uTerrWaveWindVec, uTerrWaveWindVec), 0.0001));
    vec2 twPerp = vec2(-twDir.y, twDir.x);
    float twAlong = dot(vTerrWaveWorldPos.xz, twDir);
    float twAcross = dot(vTerrWaveWorldPos.xz, twPerp);
    float twWarp = sin(twAcross * 0.22 + uTerrWaveTime * 0.58) * 2.8 + cos(twAlong * 0.11 - twAcross * 0.16) * 1.9;
    float twWaveA = 0.5 + 0.5 * sin(twAlong * 0.52 - uTerrWaveTime * 2.65 + twWarp * 0.42);
    float twWaveB = 0.5 + 0.5 * sin(twAlong * 0.94 - uTerrWaveTime * 3.95 + twAcross * 0.30);
    float twGust = pow(twWaveA, 1.55) * 0.76 + twWaveB * 0.24;
    outgoingLight *= mix(0.96, 1.03, twGust * twMask);
    outgoingLight += diffuseColor.rgb * uTerrWaveSheenCol * (twGust * 0.16 * twMask);
  }
}
#include <opaque_fragment>
`;

export function createGrassWaveRing({ world, terrain, field, distanceToRiver, village, cliff, leisureGrove } = {}) {
  const f = field || terrain?.field;
  const geo = buildWaveClumpGeometry();
  const farGeo = buildFarWaveClumpGeometry();
  const waterLevel = world?.terrain?.waterLevel ?? -0.5;

  const uniforms = {
    uGrassWaveTime: { value: 0 },
    uGrassWindVec: { value: new THREE.Vector2(0.84, 0.54) },
    uGrassWindMag: { value: 0.92 },
    uGrassFocusPos: { value: new THREE.Vector3(0, 0, 0) },
    uGrassSheenColor: { value: SUN_SHEEN_DAY.clone() },
    uGrassSeasonTint: { value: SEASON_MULTIPLIERS.spring.tint.clone() },
    uGrassSeasonHeight: { value: 1.0 },
    uGrassAltScale: { value: 1.0 },
    uGrassSheenAmt: { value: 1.0 }
  };

  const terrUniforms = {
    uTerrWaveTime: uniforms.uGrassWaveTime,
    uTerrWaveWindVec: uniforms.uGrassWindVec,
    uTerrWaveSheenCol: uniforms.uGrassSheenColor,
    uTerrWaveAmt: { value: 1.0 },
    uTerrWaveWaterY: { value: waterLevel }
  };

  const mat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.DoubleSide
  });

  const previousHook = mat.onBeforeCompile;
  const restoreMatKey = chainProgramCacheKey(mat, 'grass-wave-meadow-v2');
  mat.onBeforeCompile = function (shader, renderer) {
    previousHook.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    if (!shader.vertexShader.includes('uniform float uGrassWaveTime;')) {
      shader.vertexShader = WAVE_VERT_HEADER + '\n' + shader.vertexShader.replace('#include <begin_vertex>', WAVE_VERT_BODY);
    }
    if (!shader.fragmentShader.includes('uniform float uGrassSheenAmt;')) {
      shader.fragmentShader = WAVE_FRAG_HEADER + '\n' + shader.fragmentShader.replace('#include <opaque_fragment>', WAVE_FRAG_BODY);
    }
  };

  // 为地形材质串联同相顺风草浪光泽（0 额外 draw call；销毁时完整还原）
  let terrainMatRecord = null;
  const terrainMat = terrain?.mesh?.material;
  if (terrainMat && !terrainMat.transparent && !terrainMat.isShaderMaterial && typeof terrainMat.onBeforeCompile === 'function') {
    const prevTerrHook = terrainMat.onBeforeCompile;
    const restoreTerrKey = chainProgramCacheKey(terrainMat, 'terrain-grass-wave-v1');
    const terrHook = function (shader, renderer) {
      prevTerrHook.call(this, shader, renderer);
      if (disposed) return;
      if (!shader?.vertexShader?.includes('#include <begin_vertex>') || !shader?.fragmentShader?.includes('#include <opaque_fragment>')) return;
      Object.assign(shader.uniforms, terrUniforms);
      if (!shader.vertexShader.includes('varying vec3 vTerrWaveWorldNormal;')) {
        shader.vertexShader = TERR_VERT_HEADER + '\n' + shader.vertexShader.replace('#include <begin_vertex>', TERR_VERT_BODY);
      }
      if (!shader.fragmentShader.includes('uniform float uTerrWaveAmt;')) {
        shader.fragmentShader = TERR_FRAG_HEADER + '\n' + shader.fragmentShader.replace('#include <opaque_fragment>', TERR_FRAG_BODY);
      }
    };
    terrainMat.onBeforeCompile = terrHook;
    terrainMat.needsUpdate = true;
    terrainMatRecord = { material: terrainMat, prevHook: prevTerrHook, hook: terrHook, restoreKey: restoreTerrKey };
  }

  // 注意 world.stream.halfWidth=22 是整片河谷缓坡宽度而非水面半宽；实际水体严格低于 waterLevel，
  // 仅保留核心水道安全半径，其余以实测高程 y >= waterLevel + 0.46 自动贴近岸坡而不入水
  const riverCoreW = Math.min(7.5, (world?.stream?.halfWidth ?? 5.5) * 0.34);
  const pond = world?.terrain?.pond || null;
  const pondR = pond ? (pond.radius || 9) + 1.25 : 0;
  const slit = cliff?.slit || null;
  const houses = village?.houseInfo || [];
  const fieldBlocks = world?.village?.fields?.blocks || [];
  const fieldBoxes = fieldBlocks.map((blk) => {
    const w = blk.cols * blk.plot[0] + Math.max(0, blk.cols - 1) * blk.gap;
    const h = blk.rows * blk.plot[1] + Math.max(0, blk.rows - 1) * blk.gap;
    return { minX: blk.x - 1.1, maxX: blk.x + w + 1.1, minZ: blk.z - h - 1.1, maxZ: blk.z + 1.1 };
  });
  const bridge = leisureGrove?.layout?.bridge || null;

  function isDryMeadow(wx, wz, y) {
    if (!Number.isFinite(y) || y < waterLevel + 0.46) return false;
    if (f?.slope && f.slope(wx, wz) > 0.56) return false;
    if (typeof distanceToRiver === 'function' && distanceToRiver(wx, wz) < riverCoreW) return false;
    if (pond && Math.hypot(wx - pond.x, wz - pond.z) < pondR) return false;
    if (slit && Math.hypot(wx - slit.x, wz - slit.z) < 28 && y > slit.ground - 1.2) return false;
    if (sampleGroundMaterial(f, wx, wz) !== 'grass') return false;
    if (bridge && Number.isFinite(bridge.x) && Number.isFinite(bridge.z)) {
      const dx = wx - bridge.x;
      const dz = wz - bridge.z;
      const along = Math.abs(dx * bridge.tx + dz * bridge.tz);
      const across = Math.abs(dx * bridge.ux + dz * bridge.uz);
      if (along <= bridge.length * 0.58 && across <= bridge.width * 0.72) return false;
    }
    for (let i = 0; i < fieldBoxes.length; i++) {
      const b = fieldBoxes[i];
      if (wx >= b.minX && wx <= b.maxX && wz >= b.minZ && wz <= b.maxZ) return false;
    }
    for (let i = 0; i < houses.length; i++) {
      const h = houses[i];
      const dx = wx - h.x;
      const dz = wz - h.z;
      const c = Math.cos(h.rot || 0);
      const s = Math.sin(h.rot || 0);
      const lx = Math.abs(dx * c - dz * s);
      const lz = Math.abs(dx * s + dz * c);
      if (lx < h.w * 0.5 + 2.0 && lz < h.d * 0.5 + 2.0) return false;
    }
    return true;
  }

  // 启动时一次性烘焙整个可游览世界的永久草甸分块（武陵桃林 + 桃源盆地）
  const group = new THREE.Group();
  group.name = 'world-meadow-grass-waves';
  group.userData.dynamic = true;
  group.userData.staticVisibility = false;

  const regions = [];
  if (world?.terrain?.basin) {
    const bx = world.terrain.basin.x ?? 30;
    const bz = world.terrain.basin.z ?? -140;
    const outerR = (world.terrain.basin.outer ?? 168) * 0.88;
    // 外景武陵溪与桃花林（含泊舟起点至山口全段两岸）
    regions.push({ minX: -102, maxX: 114, minZ: 16, maxZ: 286, circle: null });
    // 内景桃源盆地与四境丘坡
    regions.push({
      minX: bx - outerR,
      maxX: bx + outerR,
      minZ: bz - outerR,
      maxZ: Math.min(-16, bz + outerR),
      circle: { x: bx, z: bz, rSq: outerR * outerR }
    });
  } else {
    // 独立单元测试回退区域
    regions.push({ minX: -54, maxX: 72, minZ: -54, maxZ: 72, circle: null });
  }

  const buckets = new Map();
  const seenCells = new Set();
  const hasMeshColor = typeof terrain?.meshColorAt === 'function';
  const baseCol = new THREE.Color();
  const springTip = SEASON_TIP_TINTS.spring;

  for (let r = 0; r < regions.length; r++) {
    const reg = regions[r];
    const gxMin = Math.floor(reg.minX / SAMPLE_STEP);
    const gxMax = Math.ceil(reg.maxX / SAMPLE_STEP);
    const gzMin = Math.floor(reg.minZ / SAMPLE_STEP);
    const gzMax = Math.ceil(reg.maxZ / SAMPLE_STEP);

    for (let gz = gzMin; gz <= gzMax; gz++) {
      for (let gx = gxMin; gx <= gxMax; gx++) {
        const cellKey = gx * 131071 + gz;
        if (seenCells.has(cellKey)) continue;
        seenCells.add(cellKey);

        const jx = (cellHash(gx, gz, 1) - 0.5) * SAMPLE_STEP * 1.18;
        const jz = (cellHash(gx, gz, 2) - 0.5) * SAMPLE_STEP * 1.18;
        const wx = (gx + 0.5) * SAMPLE_STEP + jx;
        const wz = (gz + 0.5) * SAMPLE_STEP + jz;

        if (reg.circle) {
          const dx = wx - reg.circle.x;
          const dz = wz - reg.circle.z;
          if (dx * dx + dz * dz > reg.circle.rSq) continue;
        }

        const y = f ? f.sample(wx, wz) : 0;
        if (!isDryMeadow(wx, wz, y)) continue;

        // 按世界固定自然草甸密度场疏密分布：草坪处成片丰茂，静谧空地清爽留白
        const density = sampleMeadowDensity(wx, wz);
        const keepRoll = cellHash(gx, gz, 9);
        let prob;
        let lushness;
        if (density > 0.40) {
          prob = 0.88;
          lushness = 0.94 + (density - 0.40) * 0.70;
        } else if (density > 0.26) {
          prob = 0.44;
          lushness = 0.68 + (density - 0.26) * 1.45;
        } else {
          prob = 0.08;
          lushness = 0.52 + density * 0.48;
        }
        if (keepRoll > prob) continue;

        const yaw = cellHash(gx, gz, 3) * Math.PI * 2;
        const scXZ = (0.92 + cellHash(gx, gz, 4) * 0.48) * Math.min(1.22, 0.86 + lushness * 0.24);
        const scY = (0.72 + cellHash(gx, gz, 5) * 0.46) * Math.min(1.26, lushness);

        if (hasMeshColor) {
          terrain.meshColorAt(wx, wz, baseCol);
          baseCol.lerp(springTip, 0.16 + cellHash(gx, gz, 6) * 0.12);
        } else {
          baseCol.copy(springTip);
        }
        const toneJitter = 0.90 + cellHash(gx, gz, 7) * 0.20;
        baseCol.multiplyScalar(toneJitter);

        const tx = Math.floor(wx / TILE_SIZE);
        const tz = Math.floor(wz / TILE_SIZE);
        const tKey = `${tx},${tz}`;
        let list = buckets.get(tKey);
        if (!list) {
          list = [];
          buckets.set(tKey, list);
        }
        list.push(wx, y - 0.02, wz, yaw, scXZ, scY, baseCol.r, baseCol.g, baseCol.b);
      }
    }
  }

  const dummy = new THREE.Object3D();
  const tiles = [];
  let totalBaked = 0;

  function createSharedTileGeometry(baseGeo) {
    const g = new THREE.BufferGeometry();
    for (const name of Object.keys(baseGeo.attributes)) {
      g.setAttribute(name, baseGeo.attributes[name]);
    }
    if (baseGeo.index) g.setIndex(baseGeo.index);
    return g;
  }

  for (const [tKey, data] of buckets.entries()) {
    const count = data.length / 9;
    if (count <= 0) continue;
    totalBaked += count;

    // 独立几何壳共享底层 BufferAttribute，给每块 InstancedMesh 独立 geometry.id，
    // 消除 Three.js WebGLBindingStates 每帧 30+ 次共享 VAO 属性重绑开销（零额外显存占用）。
    const nearTileGeo = createSharedTileGeometry(geo);
    const farTileGeo = createSharedTileGeometry(farGeo);
    const tileMesh = new THREE.InstancedMesh(nearTileGeo, mat, count);
    tileMesh.name = `meadow-grass-tile-${tKey}`;
    tileMesh.frustumCulled = true;
    tileMesh.userData.dynamic = true;
    tileMesh.userData.staticVisibility = false;

    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;

    for (let i = 0; i < count; i++) {
      const o = i * 9;
      const wx = data[o];
      const wy = data[o + 1];
      const wz = data[o + 2];
      const yaw = data[o + 3];
      const scXZ = data[o + 4];
      const scY = data[o + 5];

      dummy.position.set(wx, wy, wz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(scXZ, scY, scXZ);
      dummy.updateMatrix();
      tileMesh.setMatrixAt(i, dummy.matrix);

      baseCol.setRGB(data[o + 6], data[o + 7], data[o + 8]);
      tileMesh.setColorAt(i, baseCol);

      if (wx < minX) minX = wx;
      if (wx > maxX) maxX = wx;
      if (wy < minY) minY = wy;
      if (wy + 0.9 > maxY) maxY = wy + 0.9;
      if (wz < minZ) minZ = wz;
      if (wz > maxZ) maxZ = wz;
    }

    tileMesh.instanceMatrix.needsUpdate = true;
    if (tileMesh.instanceColor) tileMesh.instanceColor.needsUpdate = true;

    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const rad = Math.hypot((maxX - minX) * 0.5 + 1.2, (maxY - minY) * 0.5 + 1.0, (maxZ - minZ) * 0.5 + 1.2);
    tileMesh.boundingBox = new THREE.Box3(
      new THREE.Vector3(minX - 1.0, minY - 0.5, minZ - 1.0),
      new THREE.Vector3(maxX + 1.0, maxY + 1.0, maxZ + 1.0)
    );
    tileMesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), rad);

    group.add(tileMesh);
    tiles.push({ mesh: tileMesh, nearGeo: nearTileGeo, farGeo: farTileGeo, cx, cz, radius: rad, count, isFar: false, isInterior: cz < -12 });
  }

  let phenologyId = 'spring';
  let enabled = true;
  let disposed = false;
  let visibleTileCount = 0;
  let nearTileCount = 0;
  let farTileCount = 0;
  let activeCount = 0;
  let renderedTris = 0;

  function setEnabled(flag) {
    enabled = Boolean(flag);
    if (!enabled) {
      group.visible = false;
      terrUniforms.uTerrWaveAmt.value = 0;
    }
  }

  function setPhenology(id) {
    const next = SEASON_MULTIPLIERS[id] ? id : 'spring';
    if (next === phenologyId) return;
    phenologyId = next;
    const preset = SEASON_MULTIPLIERS[next];
    uniforms.uGrassSeasonTint.value.copy(preset.tint);
    uniforms.uGrassSeasonHeight.value = preset.height;
  }

  function update(dt, camera, sky, portalState) {
    if (disposed || !enabled || !camera?.position) {
      group.visible = false;
      terrUniforms.uTerrWaveAmt.value = 0;
      return;
    }
    const camPos = camera.position;
    if (portalState?.tunnelWedge?.active) {
      group.visible = false;
      terrUniforms.uTerrWaveAmt.value = 0;
      return;
    }

    // 高空上帝飞览（46–85m）柔滑渐隐，普通漫步与高坡俯瞰全程保持自然显示
    const groundAtCam = f ? f.sample(camPos.x, camPos.z) : 0;
    const heightAbove = camPos.y - groundAtCam;
    const altScale = heightAbove <= 46.0 ? 1.0 : Math.max(0, 1.0 - (heightAbove - 46.0) / 38.0);
    uniforms.uGrassAltScale.value = altScale;

    if (Number.isFinite(dt) && dt > 0) {
      uniforms.uGrassWaveTime.value = (uniforms.uGrassWaveTime.value + Math.min(dt, 0.1)) % 4096;
    }

    // 同步天时风向、风力与草浪受光色
    let wx = 0.84;
    let wz = 0.54;
    let windMag = 0.92;
    let rain = 0;
    let snow = 0;
    let nightW = 0;
    if (sky) {
      if (Number.isFinite(sky.windX) && Number.isFinite(sky.windZ)) {
        const l = Math.hypot(sky.windX, sky.windZ);
        if (l > 1e-4) { wx = sky.windX / l; wz = sky.windZ / l; }
      }
      if (Number.isFinite(sky.wind)) {
        windMag = Math.max(0.45, Math.min(2.1, sky.wind * 1.12));
      }
      const live = sky.getAppearanceState?.();
      const dayW = live && Number.isFinite(live.day) ? clamp01(live.day) : (sky.timeId === 'day' ? 1 : 0);
      const twW = live ? clamp01((live.dawn || 0) + (live.dusk || 0)) : (sky.timeId === 'dawn' || sky.timeId === 'dusk' ? 1 : 0);
      nightW = live && Number.isFinite(live.night) ? clamp01(live.night) : (sky.timeId === 'night' ? 1 : 0);
      rain = clamp01(Number.isFinite(sky.rainIntensity) ? sky.rainIntensity : 0);
      snow = clamp01(Number.isFinite(sky.snowIntensity) ? sky.snowIntensity : 0);
      uniforms.uGrassSheenColor.value.setRGB(
        SUN_SHEEN_DAY.r * dayW + SUN_SHEEN_TWILIGHT.r * twW + SUN_SHEEN_NIGHT.r * nightW,
        SUN_SHEEN_DAY.g * dayW + SUN_SHEEN_TWILIGHT.g * twW + SUN_SHEEN_NIGHT.g * nightW,
        SUN_SHEEN_DAY.b * dayW + SUN_SHEEN_TWILIGHT.b * twW + SUN_SHEEN_NIGHT.b * nightW
      );
      uniforms.uGrassSheenAmt.value = (1 - rain * 0.68) * (1 - snow * 0.85) * (1 - nightW * 0.72) * (0.75 + 0.35 * Math.min(1.5, windMag));
    }
    uniforms.uGrassWindVec.value.set(wx, wz);
    uniforms.uGrassWindMag.value = windMag;
    uniforms.uGrassFocusPos.value.copy(camPos);

    const seasonWave = SEASON_MULTIPLIERS[phenologyId]?.terrainWave ?? 1.0;
    terrUniforms.uTerrWaveAmt.value = seasonWave * (1 - rain * 0.75) * (1 - snow * 0.95) * (1 - nightW * 0.85) * Math.min(1.25, 0.7 + windMag * 0.35);

    if (altScale <= 0.005) {
      group.visible = false;
      visibleTileCount = 0;
      nearTileCount = 0;
      farTileCount = 0;
      activeCount = 0;
      renderedTris = 0;
      return;
    }

    const hideInteriorZone = Boolean(portalState?.hideExterior);
    const hideExteriorZone = Boolean(portalState?.hideInterior);
    let visTiles = 0;
    let visNear = 0;
    let visFar = 0;
    let visClumps = 0;
    let visTris = 0;
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      if ((t.isInterior && hideInteriorZone) || (!t.isInterior && hideExteriorZone)) {
        t.mesh.visible = false;
        continue;
      }
      const maxD = MAX_VISIBLE_DIST + t.radius;
      const dx = t.cx - camPos.x;
      const dz = t.cz - camPos.z;
      const distSq = dx * dx + dz * dz;
      const inRange = distSq <= maxD * maxD;
      t.mesh.visible = inRange;
      if (inRange) {
        const edgeDist = Math.sqrt(distSq) - TILE_SIZE * 0.5;
        if (!t.isFar && edgeDist > LOD_FAR_ENTER) {
          t.mesh.geometry = t.farGeo;
          t.isFar = true;
        } else if (t.isFar && edgeDist < LOD_NEAR_RETURN) {
          t.mesh.geometry = t.nearGeo;
          t.isFar = false;
        }
        visTiles++;
        if (t.isFar) {
          visFar++;
          visTris += t.count * FAR_TRIS_PER_CLUMP;
        } else {
          visNear++;
          visTris += t.count * NEAR_TRIS_PER_CLUMP;
        }
        visClumps += t.count;
      }
    }
    visibleTileCount = visTiles;
    nearTileCount = visNear;
    farTileCount = visFar;
    activeCount = visClumps;
    renderedTris = visTris;
    group.visible = visClumps > 0;
  }

  function getStats() {
    return {
      enabled,
      visible: group.visible,
      activeCount,
      totalBaked,
      tiles: tiles.length,
      visibleTiles: visibleTileCount,
      nearTiles: nearTileCount,
      farTiles: farTileCount,
      renderedTris,
      phenologyId,
      time: +uniforms.uGrassWaveTime.value.toFixed(3),
      disposed
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    enabled = false;
    group.visible = false;
    terrUniforms.uTerrWaveAmt.value = 0;
    if (terrainMatRecord) {
      const rec = terrainMatRecord;
      if (rec.material.onBeforeCompile === rec.hook) {
        rec.material.onBeforeCompile = rec.prevHook;
      }
      rec.restoreKey();
      rec.material.needsUpdate = true;
      terrainMatRecord = null;
    }
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      t.mesh.removeFromParent();
      for (const wg of [t.nearGeo, t.farGeo]) {
        if (!wg) continue;
        for (const name of Object.keys(wg.attributes)) wg.deleteAttribute(name);
        wg.setIndex(null);
        wg.dispose();
      }
    }
    tiles.length = 0;
    geo.dispose();
    farGeo.dispose();
    restoreMatKey();
    mat.dispose();
    group.removeFromParent();
  }

  return { mesh: group, group, setEnabled, setPhenology, update, getStats, dispose };
}
