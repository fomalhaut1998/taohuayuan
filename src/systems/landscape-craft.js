import * as THREE from 'three';
import { chainProgramCacheKey } from './shader-cache-key.js';

/**
 * 画卷质地精修（0 额外 draw call、0 纹理、0 逐帧堆分配、严格保留源模块 CPU 契约与完整 dispose 还原）：
 * 1. 桃树云冠精修（flora.group + 村落花树）：
 *    - 治愈远景桃树外缘极值拉出的尖锐单点长刺，将悬空脱节的副花团收回锚定在分叉枝梢，
 *      略微丰盈叠瓣云团并重算柔顺球冠顶点法线，彻底告别尖刺与硬棱多面体；
 *    - 片元注入微尺度花簇点染与暖光花缘透光，四季换色（春粉/夏翠/秋金/冬雪）全程自动同步。
 * 2. 盆地环山绝壁宋元皴理（cliff.group）：
 *    - 柔化大块低模硬折角（68% 平滑法线 + 32% 斧劈棱骨），片元注入竖向披麻/斧劈皴纹、
 *      横向折带层理岩阶与淡赭矿脉、崖脚青苔自然上爬及崖腰石青薄岚。
 * 3. 土路与乡间小径自然羽化与夯土肌理（exterior-exploration-ground / village-road / qianmo-paths-ground / hinterland-paths-smooth）：
 *    - 以有符号横断面坐标 aRoadCross + 多尺度 fBM 侵蚀边缘羽化，彻底消除“棕色胶带贴在草地”的硬边，
 *      同时赋予路心细密夯土颗粒、微弱足迹车辙层次与零星小砾石质感。
 */

const BEGIN_VERTEX = '#include <begin_vertex>';
const OPAQUE_FRAGMENT = '#include <opaque_fragment>';
const COLOR_FRAGMENT = '#include <color_fragment>';

const NOISE_GLSL = /* glsl */`
float lcHash(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.53);
  return fract(p.x * p.y);
}
float lcNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(lcHash(i), lcHash(i + vec2(1.0, 0.0)), f.x),
    mix(lcHash(i + vec2(0.0, 1.0)), lcHash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}
float lcFbm(vec2 p) {
  return 0.56 * lcNoise(p) + 0.29 * lcNoise(p * 2.09 + vec2(4.1, -3.3)) + 0.15 * lcNoise(p * 4.21 + vec2(-6.7, 5.2));
}
`;

// ---- 1. 桃树云冠片元点染着色器（零额外属性，自动适配春夏秋冬四候色阶）----
const PEACH_VERT_HEADER = /* glsl */`
varying vec3 vLcPeachWorldPos;
varying vec3 vLcPeachWorldN;
varying float vLcPeachLocalY;
`;

const PEACH_VERT_BODY = /* glsl */`
#include <begin_vertex>
{
  #ifdef USE_INSTANCING
    vec4 pcW = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
    mat3 pcNM = mat3(modelMatrix) * mat3(instanceMatrix);
  #else
    vec4 pcW = modelMatrix * vec4(transformed, 1.0);
    mat3 pcNM = mat3(modelMatrix);
  #endif
  vLcPeachWorldPos = pcW.xyz;
  vec3 pcN = pcNM * objectNormal;
  vLcPeachWorldN = pcN * inversesqrt(max(dot(pcN, pcN), 0.00001));
  vLcPeachLocalY = transformed.y;
}
`;

const PEACH_FRAG_HEADER = /* glsl */`
uniform vec3 uLcSunDir;
uniform float uLcDayAmt;
varying vec3 vLcPeachWorldPos;
varying vec3 vLcPeachWorldN;
varying float vLcPeachLocalY;
${NOISE_GLSL}
`;

const PEACH_FRAG_BODY = /* glsl */`
{
  // 严格只对树冠花叶生效（按高度与亮度区分树皮深褐与花叶云团，四季通用）
  float pcMaxC = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
  float pcMask = smoothstep(0.16, 0.28, pcMaxC) * smoothstep(1.85, 2.35, vLcPeachLocalY);
  if (pcMask > 0.005) {
    vec3 pcN = vLcPeachWorldN * inversesqrt(max(dot(vLcPeachWorldN, vLcPeachWorldN), 0.00001));
    vec3 pcV = normalize(cameraPosition - vLcPeachWorldPos);
    // 多尺度花簇点染：柔化大块三角面，呈现出蓬松写意的层叠花瓣群落
    vec2 pcUV1 = vLcPeachWorldPos.xz * 2.45 + vec2(vLcPeachWorldPos.y * 1.55, -vLcPeachWorldPos.y * 0.95);
    vec2 pcUV2 = vLcPeachWorldPos.xy * 5.80 - vec2(vLcPeachWorldPos.z * 4.10, vLcPeachWorldPos.z * 2.20);
    float pcCluster = lcFbm(pcUV1);
    float pcPetal = lcNoise(pcUV2);
    float pcDapple = (pcCluster * 0.62 + pcPetal * 0.38 - 0.5) * 0.30;
    // 花冠底部/内凹柔和绯影 + 迎阳顶部轻盈透光，像丝绢点染出的蓬松桃花云
    float pcSunDot = dot(pcN, uLcSunDir) * 0.5 + 0.5;
    float pcPocket = smoothstep(0.58, 0.24, pcCluster) * (1.0 - pcSunDot * 0.45);
    float pcRim = pow(1.0 - clamp(dot(pcN, pcV), 0.0, 1.0), 2.3) * smoothstep(0.26, 0.84, pcSunDot);
    float pcShadeMod = 1.0 + pcDapple * (0.74 + 0.26 * pcSunDot) - pcPocket * 0.08;
    outgoingLight *= mix(1.0, pcShadeMod, pcMask);
    outgoingLight += diffuseColor.rgb * (pcRim * 0.16 * uLcDayAmt * pcMask);
  }
}
#include <opaque_fragment>
`;

// ---- 2. 盆地环山绝壁宋元皴理着色器 ----
const CLIFF_VERT_HEADER = /* glsl */`
varying vec3 vLcCliffWorldPos;
varying vec3 vLcCliffWorldN;
`;

const CLIFF_VERT_BODY = /* glsl */`
#include <begin_vertex>
{
  #ifdef USE_INSTANCING
    vec4 cfW = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
    mat3 cfNM = mat3(modelMatrix) * mat3(instanceMatrix);
  #else
    vec4 cfW = modelMatrix * vec4(transformed, 1.0);
    mat3 cfNM = mat3(modelMatrix);
  #endif
  vLcCliffWorldPos = cfW.xyz;
  vec3 cfN = cfNM * objectNormal;
  vLcCliffWorldN = cfN * inversesqrt(max(dot(cfN, cfN), 0.00001));
}
`;

const CLIFF_FRAG_HEADER = /* glsl */`
uniform vec3 uLcFogColor;
uniform vec3 uLcSunDir;
uniform float uLcSnow;
uniform float uLcDayAmt;
varying vec3 vLcCliffWorldPos;
varying vec3 vLcCliffWorldN;
${NOISE_GLSL}
`;

const CLIFF_FRAG_BODY = /* glsl */`
{
  vec3 cfN = vLcCliffWorldN * inversesqrt(max(dot(vLcCliffWorldN, vLcCliffWorldN), 0.00001));
  float cfCoord = vLcCliffWorldPos.x * 0.68 + vLcCliffWorldPos.z * 0.73;
  float cfCross = vLcCliffWorldPos.x * 0.73 - vLcCliffWorldPos.z * 0.68;
  // 1) 宋元披麻/斧劈竖向山骨皴纹（打破大块多面体单调塑料感）
  float cfCunA = lcFbm(vec2(cfCoord * 0.34, vLcCliffWorldPos.y * 0.11));
  float cfCunB = lcNoise(vec2(cfCoord * 1.12 + cfCross * 0.25, vLcCliffWorldPos.y * 0.32));
  float cfCrack = smoothstep(0.66, 0.88, lcNoise(vec2(cfCoord * 1.65 + cfCunA * 1.4, vLcCliffWorldPos.y * 0.22)));
  // 2) 折带横向层理岩阶与微暖赭石矿脉
  float cfStrataPhase = vLcCliffWorldPos.y * 0.78 + cfCunA * 2.9 + 0.55 * sin(cfCross * 0.14);
  float cfStrata = 0.5 + 0.5 * sin(cfStrataPhase);
  float cfLedgeShadow = smoothstep(0.72, 0.95, cfStrata);
  float cfOchreBand = smoothstep(0.30, 0.68, cfStrata) * smoothstep(0.26, 0.76, cfCunA);
  float cfSunFace = clamp(dot(cfN, uLcSunDir) * 0.5 + 0.5, 0.0, 1.0);
  float cfGrain = (cfCunA * 0.60 + cfCunB * 0.40 - 0.5) * 0.48 - cfCrack * 0.18 - cfLedgeShadow * 0.16;
  outgoingLight *= (1.0 + cfGrain);
  // 向阳岩面透出温润赭石矿色，背阴凹缝沉入石青墨灰
  float cfLuma = max(0.06, dot(outgoingLight, vec3(0.299, 0.587, 0.114)));
  vec3 cfOchre = vec3(0.78, 0.68, 0.53) * (cfLuma * 1.22);
  outgoingLight = mix(outgoingLight, cfOchre, cfOchreBand * cfSunFace * 0.30 * (1.0 - uLcSnow * 0.85));

  // 3) 崖脚青苔自然上爬：山脚与平缓岩台润染草苔绿，与草坡浑然一体
  float cfMossNoise = lcFbm(vLcCliffWorldPos.xz * 0.24 + vec2(2.3, -1.7));
  float cfBaseH = 1.0 - smoothstep(1.2, 8.8 + cfMossNoise * 4.2, vLcCliffWorldPos.y);
  float cfShelfMoss = smoothstep(0.42, 0.82, cfN.y) * smoothstep(0.36, 0.72, cfMossNoise) * 0.55;
  float cfMossMask = clamp((cfBaseH * (0.45 + 0.55 * cfMossNoise) + cfShelfMoss) * (1.0 - uLcSnow * 0.92), 0.0, 0.68);
  vec3 cfMossCol = vec3(0.36, 0.48, 0.29) * (cfLuma * 1.15 + 0.03 * uLcDayAmt);
  outgoingLight = mix(outgoingLight, cfMossCol, cfMossMask);

  // 4) 崖腰与高顶融入青岚：与后方宋元中景群山视觉笔法自然衔接
  float cfHighMist = smoothstep(13.0, 32.0, vLcCliffWorldPos.y) * 0.22;
  outgoingLight = mix(outgoingLight, uLcFogColor, cfHighMist);
}
#include <opaque_fragment>
`;

// ---- 3. 土路与田埂边缘自然羽化 + 夯土小砾石肌理着色器 ----
const ROAD_VERT_HEADER = /* glsl */`
attribute float aRoadCross;
varying vec3 vLcRoadWorldPos;
varying float vLcRoadCross;
`;

const ROAD_VERT_BODY = /* glsl */`
#include <begin_vertex>
{
  vLcRoadWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vLcRoadCross = aRoadCross;
}
`;

const ROAD_FRAG_HEADER = /* glsl */`
uniform float uLcRoadMode; // 1.0 = exterior narrow earth trail (strong alpha feather), 0.5 = interior 5-strip road
uniform float uLcSnow;
varying vec3 vLcRoadWorldPos;
varying float vLcRoadCross;
${NOISE_GLSL}
`;

const ROAD_COLOR_BODY = /* glsl */`
#include <color_fragment>
{
  vec2 rp = vLcRoadWorldPos.xz;
  float rGrain = lcFbm(rp * 2.15 + vec2(3.4, -1.8));
  float rFine = lcNoise(rp * 7.80 - vec2(2.1, 5.3));
  float rPebble = smoothstep(0.76, 0.91, lcNoise(rp * 14.5 + vec2(rGrain * 1.6, -rFine * 1.4)));
  float rAbs = abs(vLcRoadCross);
  // 双股自然足迹/车辙微暗 + 路心微亮尘土 + 细密夯土与零星小石子质感
  float rRut = exp(-pow((rAbs - 0.34) / 0.16, 2.0)) * 0.075;
  float rSoilTone = 1.0 + (rGrain - 0.5) * 0.15 + (rFine - 0.5) * 0.09 - rRut;
  diffuseColor.rgb *= mix(rSoilTone, 1.0 + (rFine - 0.5) * 0.06, uLcSnow * 0.78);
  vec3 rPebbleCol = mix(diffuseColor.rgb * 0.80, vec3(0.56, 0.57, 0.52), 0.45);
  diffuseColor.rgb = mix(diffuseColor.rgb, rPebbleCol, rPebble * (1.0 - uLcSnow * 0.88) * 0.42);

  // 两侧边缘多尺度噪声侵蚀羽化 + 路肩薄苔杂草过渡，彻底告别「棕色贴纸胶带」感
  float rEdgeWarp = (lcFbm(rp * 1.35 + vec2(-4.2, 2.7)) - 0.5) * 0.52 + (rFine - 0.5) * 0.22;
  float rEdgePos = rAbs + rEdgeWarp;
  float rVergeMoss = smoothstep(0.52, 0.96, rEdgePos) * (1.0 - uLcSnow * 0.90);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.84, 0.95, 0.78), rVergeMoss * (uLcRoadMode > 0.75 ? 0.52 : 0.32));

  float rFeatherStart = uLcRoadMode > 0.75 ? 0.46 : 0.64;
  float rFeatherEnd = uLcRoadMode > 0.75 ? 1.04 : 1.08;
  float rAlpha = 1.0 - smoothstep(rFeatherStart, rFeatherEnd, rEdgePos);
  diffuseColor.a *= clamp(rAlpha, 0.0, 1.0);
  if (diffuseColor.a < 0.015) discard;
}
`;

// ---- 辅助：桃树单花团中位数中心与稳健半径 ----
function computeMedian(values) {
  const sorted = Float32Array.from(values).sort();
  return sorted[sorted.length >> 1];
}

function refinePeachGeometry(mesh, geometryRecords) {
  const geo = mesh?.geometry;
  const posAttr = geo?.attributes?.position;
  const norAttr = geo?.attributes?.normal;
  const bands = geo?.userData?.peachColorBands;
  if (!posAttr || !norAttr || !bands) return 0;

  const { blossomStart, budStart } = bands;
  const cloudCount = Math.floor((budStart - blossomStart) / 60);
  if (cloudCount <= 0) return 0;

  const origPos = posAttr.array.slice();
  const origNor = norAttr.array.slice();
  const pos = posAttr.array;
  const nor = norAttr.array;

  const clouds = [];
  const xs = new Float32Array(60);
  const ys = new Float32Array(60);
  const zs = new Float32Array(60);
  const ds = new Float32Array(60);

  // 1) 计算每团的稳健中位数中心与中位数半径（不受单点极值尖刺污染）
  for (let c = 0; c < cloudCount; c++) {
    const start = blossomStart + c * 60;
    for (let i = 0; i < 60; i++) {
      const o = (start + i) * 3;
      xs[i] = pos[o];
      ys[i] = pos[o + 1];
      zs[i] = pos[o + 2];
    }
    const cx = computeMedian(xs);
    const cy = computeMedian(ys);
    const cz = computeMedian(zs);
    for (let i = 0; i < 60; i++) {
      ds[i] = Math.hypot(xs[i] - cx, ys[i] - cy, zs[i] - cz);
    }
    const medR = Math.max(0.18, computeMedian(ds));
    clouds.push({ start, cx, cy, cz, medR });
  }

  // 主冠核心（cloud 0）：全部副花团以此为基准收回咬合枝干
  const core = clouds[0];
  let healedSpikes = 0;

  for (let c = 0; c < clouds.length; c++) {
    const cl = clouds[c];
    let targetCx = cl.cx;
    let targetCy = cl.cy;
    let targetCz = cl.cz;

    if (c >= 1) {
      const dx = cl.cx - core.cx;
      const dy = cl.cy - core.cy;
      const dz = cl.cz - core.cz;
      const horiz = Math.hypot(dx, dz);
      // 把飘在枝外的副花团拉回与主冠自然叠合（彻底杜绝悬空花球）
      const maxHoriz = core.medR * 0.74 + cl.medR * 0.56;
      const pull = horiz > maxHoriz ? maxHoriz / horiz : 1.0;
      const clampedDy = Math.max(-core.medR * 0.38, Math.min(core.medR * 0.42, dy * 0.78));
      targetCx = core.cx + dx * pull;
      targetCy = Math.max(2.02, core.cy + clampedDy);
      targetCz = core.cz + dz * pull;
    }

    // 丰盈叠瓣云团比例（水平略舒展，彼此衔接成完整蓬松桃花云）
    const swellXZ = c === 0 ? 1.14 : 1.24;
    const swellY = c === 0 ? 1.02 : 1.04;

    for (let i = 0; i < 60; i++) {
      const vi = cl.start + i;
      const o = vi * 3;
      let rx = pos[o] - cl.cx;
      let ry = pos[o + 1] - cl.cy;
      let rz = pos[o + 2] - cl.cz;
      const d = Math.hypot(rx, ry, rz);

      // 2) 治愈 matchHorizontalExtent 拉出的超长三角尖刺（将其自然贴回有机云团表壳）
      const maxShell = cl.medR * 1.22;
      if (d > maxShell && d > 1e-4) {
        const ang = Math.atan2(rz, rx);
        const lobe = 1.0 + 0.05 * Math.sin(ang * 3.0 + c * 1.7);
        const s = (cl.medR * 1.04 * lobe) / d;
        rx *= s;
        ry *= s;
        rz *= s;
        healedSpikes++;
      }

      const nxPos = targetCx + rx * swellXZ;
      const nyPos = Math.max(1.85, targetCy + ry * swellY);
      const nzPos = targetCz + rz * swellXZ;
      pos[o] = nxPos;
      pos[o + 1] = nyPos;
      pos[o + 2] = nzPos;

      // 3) 重算柔顺球冠顶点法线（75% 球心放射 + 25% 朝上穹顶），彻底消除二十面体尖锐晶体切面
      let smx = rx * 0.88;
      let smy = ry * 0.96 + cl.medR * 0.36;
      let smz = rz * 0.88;
      const sml = Math.hypot(smx, smy, smz) || 1;
      nor[o] = smx / sml;
      nor[o + 1] = smy / sml;
      nor[o + 2] = smz / sml;
    }
  }

  posAttr.needsUpdate = true;
  norAttr.needsUpdate = true;
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  geometryRecords.push({ geo, posAttr, norAttr, origPos, origNor });
  return healedSpikes;
}

// ---- 辅助：绝壁平滑折角法线（保留 32% 斧劈棱脊，消除大块低模硬三角拼缝）----
function softenCliffNormals(geo, normalRecords) {
  const posAttr = geo?.attributes?.position;
  const norAttr = geo?.attributes?.normal;
  if (!posAttr || !norAttr) return false;

  const origNor = norAttr.array.slice();
  const pos = posAttr.array;
  const nor = norAttr.array;
  const count = posAttr.count;

  const accum = new Map();
  for (let i = 0; i < count; i++) {
    const o = i * 3;
    const key = `${Math.round(pos[o] * 512)},${Math.round(pos[o + 1] * 512)},${Math.round(pos[o + 2] * 512)}`;
    let entry = accum.get(key);
    if (!entry) {
      entry = [0, 0, 0];
      accum.set(key, entry);
    }
    entry[0] += nor[o];
    entry[1] += nor[o + 1];
    entry[2] += nor[o + 2];
  }

  for (let i = 0; i < count; i++) {
    const o = i * 3;
    const key = `${Math.round(pos[o] * 512)},${Math.round(pos[o + 1] * 512)},${Math.round(pos[o + 2] * 512)}`;
    const avg = accum.get(key);
    const al = Math.hypot(avg[0], avg[1], avg[2]) || 1;
    const sx = avg[0] / al;
    const sy = avg[1] / al;
    const sz = avg[2] / al;
    const bx = sx * 0.68 + nor[o] * 0.32;
    const by = sy * 0.68 + nor[o + 1] * 0.32;
    const bz = sz * 0.68 + nor[o + 2] * 0.32;
    const bl = Math.hypot(bx, by, bz) || 1;
    nor[o] = bx / bl;
    nor[o + 1] = by / bl;
    nor[o + 2] = bz / bl;
  }

  norAttr.needsUpdate = true;
  normalRecords.push({ norAttr, origNor });
  return true;
}

// ---- 辅助：为外景小路与村内土路生成精确有符号横断面坐标 aRoadCross ∈ [-1, +1] ----
function buildExteriorRoadCrossAttribute(mesh, layout) {
  const geo = mesh?.geometry;
  const posAttr = geo?.attributes?.position;
  if (!posAttr) return null;

  const count = posAttr.count;
  const cross = new Float32Array(count);

  // exterior-geometry.js 固定先写入全部路径 quad（每段 6 顶点：L, R, NR, L, NR, NL），再写入各驻足圆盘（每圆 12 三角：center, rimB, rimA）
  let pathVerts = 0;
  for (const route of layout?.paths || []) {
    let stationCount = 0;
    for (let i = 1; i < route.points.length; i++) {
      const a = route.points[i - 1];
      const b = route.points[i];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1e-8) continue;
      if (!stationCount) stationCount = 1;
      stationCount += Math.ceil(len / 0.5);
    }
    if (stationCount >= 2) pathVerts += (stationCount - 1) * 6;
  }

  const limit = Math.min(count, pathVerts);
  for (let i = 0; i + 5 < limit; i += 6) {
    // quad(left, right, nextRight, nextLeft) -> tri(L, R, NR) + tri(L, NR, NL)
    cross[i] = -1.0;
    cross[i + 1] = 1.0;
    cross[i + 2] = 1.0;
    cross[i + 3] = -1.0;
    cross[i + 4] = 1.0;
    cross[i + 5] = -1.0;
  }
  for (let i = limit; i + 2 < count; i += 3) {
    // stop disc: tri(center, rimB, rimA)
    cross[i] = 0.0;
    cross[i + 1] = 1.0;
    cross[i + 2] = 1.0;
  }

  const attr = new THREE.BufferAttribute(cross, 1);
  geo.setAttribute('aRoadCross', attr);
  return { geo, name: 'aRoadCross' };
}

function buildRibbonRoadCrossAttribute(mesh) {
  const geo = mesh?.geometry;
  const posAttr = geo?.attributes?.position;
  const colAttr = geo?.attributes?.color;
  if (!posAttr || !colAttr) return null;

  const count = posAttr.count;
  const cross = new Float32Array(count);

  // buildNaturalRoadRibbon 的外缘顶点混入了 78% 草色（r-g 显著低于土路芯），可精准恢复横断面边缘权重
  for (let i = 0; i < count; i++) {
    const r = colAttr.getX(i);
    const g = colAttr.getY(i);
    const b = colAttr.getZ(i);
    const warmEarth = (r - g) + (r - b) * 0.25;
    // 土路芯 warmEarth ≈ 0.14..0.24 -> 0；草缘 verge ≈ -0.02..0.06 -> 1
    const t = 1.0 - Math.max(0, Math.min(1, (warmEarth - 0.03) / 0.11));
    cross[i] = t;
  }

  const attr = new THREE.BufferAttribute(cross, 1);
  geo.setAttribute('aRoadCross', attr);
  return { geo, name: 'aRoadCross' };
}

export function createLandscapeCraft({ flora, cliff, props, village, qianmoPaths, exterior, smoothHinterlandPaths, sky } = {}) {
  let disposed = false;

  const sharedUniforms = {
    uLcSunDir: { value: new THREE.Vector3(0.44, 0.72, 0.39).normalize() },
    uLcFogColor: { value: new THREE.Color('#BAD8E7') },
    uLcSnow: { value: 0 },
    uLcDayAmt: { value: 1.0 }
  };

  const materialRecords = [];
  const geometryRecords = [];
  const normalRecords = [];
  const attrRecords = [];
  const meshRecords = [];
  const wrappedMats = new Set();

  let healedPeachSpikes = 0;
  let refinedPeachBatches = 0;
  let refinedCliffMeshes = 0;
  let refinedRoadMeshes = 0;

  function hookMaterial(mat, cacheTag, hookBuilder, options = {}) {
    if (!mat || mat.isShaderMaterial || mat.isRawShaderMaterial || typeof mat.onBeforeCompile !== 'function') return false;
    if (wrappedMats.has(mat)) return false;
    wrappedMats.add(mat);

    const prevHook = mat.onBeforeCompile;
    const prevFlat = mat.flatShading;
    const prevTransparent = mat.transparent;
    const prevDepthWrite = mat.depthWrite;
    const prevPolygonOffset = mat.polygonOffset;
    const restoreKey = chainProgramCacheKey(mat, cacheTag);

    if (options.smoothNormals) mat.flatShading = false;
    if (options.makeTransparent) {
      mat.transparent = true;
      mat.depthWrite = false;
      mat.polygonOffset = false;
    }

    const hook = function (shader, renderer) {
      prevHook.call(this, shader, renderer);
      if (disposed) return;
      hookBuilder(shader);
    };

    mat.onBeforeCompile = hook;
    mat.needsUpdate = true;
    materialRecords.push({
      mat,
      prevHook,
      hook,
      restoreKey,
      prevFlat,
      prevTransparent,
      prevDepthWrite,
      prevPolygonOffset
    });
    return true;
  }

  // ---- 1. 桃树云冠精修 ----
  if (flora?.group) {
    flora.group.traverse((obj) => {
      if (!obj?.isInstancedMesh || !obj.geometry || !obj.material) return;
      if (!obj.name.startsWith('tree-near-') && !obj.name.startsWith('tree-far-')) return;
      healedPeachSpikes += refinePeachGeometry(obj, geometryRecords);
      refinedPeachBatches++;
      hookMaterial(obj.material, 'peach-canopy-v1', (shader) => {
        if (!shader?.vertexShader?.includes(BEGIN_VERTEX) || !shader?.fragmentShader?.includes(OPAQUE_FRAGMENT)) return;
        shader.uniforms.uLcSunDir = sharedUniforms.uLcSunDir;
        shader.uniforms.uLcDayAmt = sharedUniforms.uLcDayAmt;
        if (!shader.vertexShader.includes('varying vec3 vLcPeachWorldN;')) {
          shader.vertexShader = PEACH_VERT_HEADER + '\n' + shader.vertexShader.replace(BEGIN_VERTEX, PEACH_VERT_BODY);
        }
        if (!shader.fragmentShader.includes('varying float vLcPeachLocalY;')) {
          shader.fragmentShader = PEACH_FRAG_HEADER + '\n' + shader.fragmentShader.replace(OPAQUE_FRAGMENT, PEACH_FRAG_BODY);
        }
      }, { smoothNormals: true });
    });
  }

  // 村落庭院桃花树（village-props）：仅对花冠高处柔粉区域叠加细腻花簇点染，不触碰木器家具
  const villagePropsMesh = props?.group?.getObjectByName?.('village-props');
  if (villagePropsMesh?.material) {
    hookMaterial(villagePropsMesh.material, 'village-blossom-dapple-v1', (shader) => {
      if (!shader?.vertexShader?.includes(BEGIN_VERTEX) || !shader?.fragmentShader?.includes(OPAQUE_FRAGMENT)) return;
      shader.uniforms.uLcSunDir = sharedUniforms.uLcSunDir;
      shader.uniforms.uLcDayAmt = sharedUniforms.uLcDayAmt;
      if (!shader.vertexShader.includes('varying vec3 vLcPeachWorldN;')) {
        shader.vertexShader = PEACH_VERT_HEADER + '\n' + shader.vertexShader.replace(BEGIN_VERTEX, PEACH_VERT_BODY);
      }
      if (!shader.fragmentShader.includes('varying float vLcPeachLocalY;')) {
        shader.fragmentShader = PEACH_FRAG_HEADER + '\n' + shader.fragmentShader.replace(
          OPAQUE_FRAGMENT,
          `{
            float vpPink = smoothstep(0.06, 0.18, diffuseColor.r - diffuseColor.g) * smoothstep(2.1, 2.8, vLcPeachWorldPos.y);
            if (vpPink > 0.005) {
              vec3 vpN = vLcPeachWorldN * inversesqrt(max(dot(vLcPeachWorldN, vLcPeachWorldN), 0.00001));
              float vpCl = lcFbm(vLcPeachWorldPos.xz * 2.4 + vec2(vLcPeachWorldPos.y * 1.5, -vLcPeachWorldPos.y));
              float vpPt = lcNoise(vLcPeachWorldPos.xy * 5.6 + vLcPeachWorldPos.z * 3.1);
              float vpDapple = (vpCl * 0.65 + vpPt * 0.35 - 0.5) * 0.18;
              outgoingLight *= 1.0 + vpDapple * vpPink;
            }
          }\n${OPAQUE_FRAGMENT}`
        );
      }
    });
  }

  // ---- 2. 盆地环山绝壁宋元皴理 ----
  if (cliff?.group) {
    cliff.group.traverse((obj) => {
      if (!obj?.isMesh || !obj.material) return;
      if (obj.name === 'gate-liner') return; // 洞壁保持原有深幽潮湿岩缝层次
      if (obj.name === 'cliff-rocks' && obj.geometry) {
        softenCliffNormals(obj.geometry, normalRecords);
      }
      refinedCliffMeshes++;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (let i = 0; i < mats.length; i++) {
        hookMaterial(mats[i], 'cliff-ink-strata-v1', (shader) => {
          if (!shader?.vertexShader?.includes(BEGIN_VERTEX) || !shader?.fragmentShader?.includes(OPAQUE_FRAGMENT)) return;
          shader.uniforms.uLcFogColor = sharedUniforms.uLcFogColor;
          shader.uniforms.uLcSunDir = sharedUniforms.uLcSunDir;
          shader.uniforms.uLcSnow = sharedUniforms.uLcSnow;
          shader.uniforms.uLcDayAmt = sharedUniforms.uLcDayAmt;
          if (!shader.vertexShader.includes('varying vec3 vLcCliffWorldN;')) {
            shader.vertexShader = CLIFF_VERT_HEADER + '\n' + shader.vertexShader.replace(BEGIN_VERTEX, CLIFF_VERT_BODY);
          }
          if (!shader.fragmentShader.includes('varying vec3 vLcCliffWorldPos;')) {
            shader.fragmentShader = CLIFF_FRAG_HEADER + '\n' + shader.fragmentShader.replace(OPAQUE_FRAGMENT, CLIFF_FRAG_BODY);
          }
        }, { smoothNormals: obj.name === 'cliff-rocks' });
      }
    });
  }

  // ---- 3. 土路与田埂自然羽化 + 夯土肌理 ----
  function installRoadCraft(mesh, mode, attrRec) {
    if (!mesh?.material || !attrRec) return;
    attrRecords.push(attrRec);
    // 若 staticVisibility 已先为该路面网格生成了分页代理，同步把 aRoadCross 属性挂到代理几何上，避免代理读取全 0 产生生硬三角切边
    const attr = attrRec.geo?.attributes?.[attrRec.name];
    if (attr && Array.isArray(mesh.children)) {
      for (let c = 0; c < mesh.children.length; c++) {
        const child = mesh.children[c];
        if (child?.isMesh && typeof child.name === 'string' && child.name.startsWith('static-visibility:') && child.geometry && child.geometry !== attrRec.geo) {
          child.geometry.setAttribute(attrRec.name, attr);
          attrRecords.push({ geo: child.geometry, name: attrRec.name });
        }
      }
    }
    const prevOrder = mesh.renderOrder;
    mesh.renderOrder = -3;
    meshRecords.push({ mesh, prevOrder });
    refinedRoadMeshes++;
    const modeUniform = { value: mode };
    hookMaterial(mesh.material, mode > 0.75 ? 'road-earth-feather-ext-v1' : 'road-earth-feather-int-v1', (shader) => {
      if (!shader?.vertexShader?.includes(BEGIN_VERTEX) || !shader?.fragmentShader?.includes(COLOR_FRAGMENT)) return;
      shader.uniforms.uLcRoadMode = modeUniform;
      shader.uniforms.uLcSnow = sharedUniforms.uLcSnow;
      if (!shader.vertexShader.includes('attribute float aRoadCross;')) {
        shader.vertexShader = ROAD_VERT_HEADER + '\n' + shader.vertexShader.replace(BEGIN_VERTEX, ROAD_VERT_BODY);
      }
      if (!shader.fragmentShader.includes('uniform float uLcRoadMode;')) {
        shader.fragmentShader = ROAD_FRAG_HEADER + '\n' + shader.fragmentShader.replace(COLOR_FRAGMENT, ROAD_COLOR_BODY);
      }
    }, { makeTransparent: true });
  }

  const extGround = exterior?.group?.getObjectByName?.('exterior-exploration-ground');
  if (extGround) {
    installRoadCraft(extGround, 1.0, buildExteriorRoadCrossAttribute(extGround, exterior.layout));
  }
  const interiorRoads = [
    village?.group?.getObjectByName?.('village-road'),
    village?.group?.getObjectByName?.('village-spurs'),
    qianmoPaths?.group?.getObjectByName?.('qianmo-paths-ground'),
    smoothHinterlandPaths
  ];
  for (let i = 0; i < interiorRoads.length; i++) {
    const rm = interiorRoads[i];
    if (!rm?.isMesh) continue;
    installRoadCraft(rm, 0.5, buildRibbonRoadCrossAttribute(rm));
  }

  function update(dt, skyArg = sky) {
    if (disposed) return;
    const s = skyArg || sky;
    if (!s) return;
    const live = s.getAppearanceState?.();
    if (live) {
      if (live.sunDir?.isVector3 && live.sunDir.lengthSq() > 1e-6) {
        sharedUniforms.uLcSunDir.value.copy(live.sunDir).normalize();
      }
      if (live.fogColor?.isColor) {
        sharedUniforms.uLcFogColor.value.copy(live.fogColor);
      }
      const dayW = Number.isFinite(live.day) ? live.day : 1;
      const twW = Number.isFinite(live.dawn) && Number.isFinite(live.dusk) ? Math.min(1, live.dawn + live.dusk) : 0;
      sharedUniforms.uLcDayAmt.value = Math.max(0.15, Math.min(1, dayW + twW * 0.72));
    }
    sharedUniforms.uLcSnow.value = Number.isFinite(s.snowIntensity) ? Math.max(0, Math.min(1, s.snowIntensity)) : 0;
  }

  function getStats() {
    return {
      disposed,
      healedPeachSpikes,
      refinedPeachBatches,
      refinedCliffMeshes,
      refinedRoadMeshes,
      hookedMaterials: materialRecords.length
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (let i = 0; i < materialRecords.length; i++) {
      const rec = materialRecords[i];
      if (rec.mat.onBeforeCompile === rec.hook) rec.mat.onBeforeCompile = rec.prevHook;
      rec.mat.flatShading = rec.prevFlat;
      rec.mat.transparent = rec.prevTransparent;
      rec.mat.depthWrite = rec.prevDepthWrite;
      rec.mat.polygonOffset = rec.prevPolygonOffset;
      rec.restoreKey();
      rec.mat.needsUpdate = true;
    }
    for (let i = 0; i < geometryRecords.length; i++) {
      const g = geometryRecords[i];
      g.posAttr.array.set(g.origPos);
      g.norAttr.array.set(g.origNor);
      g.posAttr.needsUpdate = true;
      g.norAttr.needsUpdate = true;
      g.geo.computeBoundingBox();
      g.geo.computeBoundingSphere();
    }
    for (let i = 0; i < normalRecords.length; i++) {
      const n = normalRecords[i];
      n.norAttr.array.set(n.origNor);
      n.norAttr.needsUpdate = true;
    }
    for (let i = 0; i < attrRecords.length; i++) {
      attrRecords[i].geo.deleteAttribute(attrRecords[i].name);
    }
    for (let i = 0; i < meshRecords.length; i++) {
      meshRecords[i].mesh.renderOrder = meshRecords[i].prevOrder;
    }
  }

  return { update, getStats, dispose };
}
