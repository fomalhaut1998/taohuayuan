// 中景群山合围（三远山水：近岭 · 远峰 · 天际）
// 独立于天际跟随的 3 层 mountains，以开放马蹄形双坡立体山脉环抱桃源盆地西、北、东三面，
// 全部顶点严格位于山口山崖以北（z <= -24），两端顺势沉入坡麓，绝不横穿武陵溪与桃花林（上帝飞览亦无缝衔接）。
// 近岭之后再叠一道更高更淡的远峰（主客错位，峰尖从近岭鞍部探出），形成「层峦叠嶂」的前后两层明度。
// 设色依青绿山水：峰顶石青、腰间石绿、山脚赭石并融入谷岚（远山无脚），阳面暖、阴面冷；
// 片段内以竖向斧劈/披麻皴纹、脊线压墨与山腰断续横云点染，全程仍为 1 个合批 Mesh（+1 draw call，< 4,000 三角面），
// 接入 sky 雾效与四季物候染色，dt <= 0 严格冻结。
import * as THREE from 'three';
import { chainProgramCacheKey } from '../systems/shader-cache-key.js';

const TAU = Math.PI * 2;

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0 || 1)));
  return t * t * (3 - 2 * t);
}

function circleHash(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function valueNoise2(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = circleHash(ix, iz);
  const b = circleHash(ix + 1, iz);
  const c = circleHash(ix, iz + 1);
  const d = circleHash(ix + 1, iz + 1);
  return (a + (b - a) * ux) + ((c + (d - c) * ux) - (a + (b - a) * ux)) * uz;
}

function circleNoise(theta, freq, ox, oz) {
  return valueNoise2(Math.cos(theta) * freq + ox, Math.sin(theta) * freq + oz);
}

function circleRidged(theta, freq, ox, oz, power = 1.65) {
  const n = circleNoise(theta, freq, ox, oz);
  const r = 1 - Math.abs(n * 2 - 1);
  return Math.pow(Math.max(0, r), power);
}

function azSigned(a, b) {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

const SEASON_TINTS = Object.freeze({
  spring: new THREE.Color('#5B806D'),
  summer: new THREE.Color('#45705A'),
  autumn: new THREE.Color('#9A7448'),
  winter: new THREE.Color('#8A9AA6')
});

function sculptedLobe(sd, w, h, skew, flatCrown = 0.22) {
  const effW = w * (sd * skew >= 0 ? 0.56 : 1.38);
  const q = Math.abs(sd) / effW;
  if (q >= 1.28) return 0;
  const t = Math.max(0, 1 - q / 1.28);
  // 宋元青绿山水峰型：峭崖与缓脊非对称、峰顶微平/圆浑而非等腰尖锥，带岩肩折角
  const dome = Math.pow(t, 1.28 - flatCrown * 0.42) * (1 + flatCrown * 0.32 * (1 - t));
  const shelf = 0.14 * Math.exp(-Math.pow((q - 0.58) / 0.18, 2));
  return Math.min(1.08, dome + shelf) * h;
}

// 两道山脊的形制：近岭以「主峰耸峙、客峰护卫、石肩叠落、深鞍藏岚」的宋元群峰重塑，
// 远峰错位探出于近岭鞍部之后，保持单合批（< 4,000 三角面）与安全围合半径。
const RIDGES = Object.freeze([
  {
    layer: 0,
    thetaStart: -Math.PI * 1.10,
    thetaEnd: Math.PI * 0.10,
    segV: 10,
    baseRadius: 228,
    innerSkirt: 26,
    outerSkirt: 34,
    baseY: -12.0,
    heightBase: 19.0,
    heightAmp: 53.0,
    detailAmp: 7.5,
    maxH: 72.0,
    spurAmp: 12.0,
    noise: [12.4, -7.2, 29.3, 14.1, -18.2, 23.6, 41.7, -9.5, 7.1, 31.8, 15.8, -21.4],
    peaks: [
      { az: -Math.PI * 0.96, w: 0.26, h: 0.84, skew: -1, flat: 0.28, subOff:  0.10, subH: 0.58, shOff: -0.14, shH: 0.44 }, // 正西竹坞外峰
      { az: -Math.PI * 0.77, w: 0.29, h: 0.94, skew:  1, flat: 0.24, subOff: -0.11, subH: 0.66, shOff:  0.16, shH: 0.48 }, // 西北奇岩层峦
      { az: -Math.PI * 0.60, w: 0.22, h: 0.74, skew: -1, flat: 0.16, subOff:  0.08, subH: 0.52, shOff: -0.12, shH: 0.36 }, // 北偏西辅峰
      { az: -Math.PI * 0.47, w: 0.31, h: 1.00, skew:  1, flat: 0.32, subOff: -0.11, subH: 0.74, shOff:  0.17, shH: 0.52 }, // 正北苍岚主峰（峭壁+平冠+子峰）
      { az: -Math.PI * 0.25, w: 0.28, h: 0.88, skew: -1, flat: 0.26, subOff:  0.10, subH: 0.64, shOff: -0.15, shH: 0.46 }, // 东北叠嶂
      { az: -Math.PI * 0.04, w: 0.25, h: 0.82, skew:  1, flat: 0.22, subOff: -0.09, subH: 0.56, shOff:  0.13, shH: 0.40 }  // 正东观云外岭
    ]
  },
  {
    layer: 1,
    thetaStart: -Math.PI * 1.04,
    thetaEnd: Math.PI * 0.04,
    segV: 6,
    baseRadius: 296,
    innerSkirt: 36,
    outerSkirt: 22,
    baseY: -12.0,
    heightBase: 28.0,
    heightAmp: 100.0,
    detailAmp: 10.5,
    maxH: 132.0,
    spurAmp: 16.0,
    noise: [-33.1, 18.7, 52.6, -27.4, 9.3, -44.8, -15.6, 37.2, 61.4, -6.6, -28.9, 47.3],
    peaks: [
      { az: -Math.PI * 0.88, w: 0.22, h: 0.86, skew:  1, flat: 0.22, subOff: -0.09, subH: 0.64, shOff:  0.13, shH: 0.44 }, // 西北远岫（从近岭鞍部探出）
      { az: -Math.PI * 0.68, w: 0.19, h: 0.78, skew: -1, flat: 0.18, subOff:  0.07, subH: 0.58, shOff: -0.11, shH: 0.40 }, // 北偏西莲花远尖
      { az: -Math.PI * 0.36, w: 0.25, h: 1.00, skew: -1, flat: 0.30, subOff:  0.09, subH: 0.76, shOff: -0.15, shH: 0.50 }, // 北偏东云台主峰（群峰冠冕）
      { az: -Math.PI * 0.14, w: 0.21, h: 0.82, skew:  1, flat: 0.20, subOff: -0.08, subH: 0.60, shOff:  0.12, shH: 0.42 }  // 东北远岫
    ]
  }
]);

function buildRidge(spec, segU, cx, cz, out) {
  const { thetaStart, thetaEnd, segV, baseRadius, innerSkirt, outerSkirt, baseY, layer } = spec;
  const nz = spec.noise;
  const sunWarmX = 0.78;
  const sunWarmZ = -0.62;

  const thetas = new Float32Array(segU + 1);
  const radii = new Float32Array(segU + 1);
  const crests = new Float32Array(segU + 1);
  const leans = new Float32Array(segU + 1);

  for (let iu = 0; iu <= segU; iu++) {
    const u = iu / segU;
    const theta = thetaStart + u * (thetaEnd - thetaStart);
    thetas[iu] = theta;

    const radialWobble =
      Math.sin(theta * 3 + 0.7 + layer * 1.9) * 9.5 +
      Math.cos(theta * 5 - 1.1 + layer * 0.8) * 5.5 +
      (circleNoise(theta, 3.8, nz[0], nz[1]) - 0.5) * 12.0;
    radii[iu] = baseRadius + radialWobble;

    const asym = circleNoise(theta, 2.6, nz[2], nz[3]) - 0.5;
    leans[iu] = asym >= 0 ? 1 : -1;
    const thW = theta + asym * 0.16;

    let peakEnv = 0;
    for (let k = 0; k < spec.peaks.length; k++) {
      const pk = spec.peaks[k];
      const mainH = sculptedLobe(azSigned(theta, pk.az), pk.w, pk.h, pk.skew, pk.flat);
      const subH = sculptedLobe(azSigned(theta, pk.az + pk.subOff), pk.w * 0.56, pk.subH, -pk.skew, 0.14);
      const shH = sculptedLobe(azSigned(theta, pk.az + pk.shOff), pk.w * 0.72, pk.shH, pk.skew, 0.38);
      const clusterH = Math.max(mainH, subH, shH);
      if (clusterH > peakEnv) peakEnv = clusterH;
    }

    const rPrimary = circleRidged(thW, 6.2, nz[4], nz[5], 1.72);
    const rDetail = circleRidged(thW, 13.8, nz[6], nz[7], 2.05);
    const massif = circleNoise(thW, 2.4, nz[8], nz[9]);
    // 岩脊叠台与微凹峰缺：打破单调斜坡，呈现出黄山/桂林式的顿挫奇峰天际线
    const terraceRipple = Math.sin(peakEnv * 9.2 + massif * 2.4) * 0.028 * peakEnv;
    const crestNotch = Math.pow(Math.max(0, 1 - Math.abs(Math.sin(theta * 14.0 + nz[0] * 0.2))), 6.0) * 0.075 * peakEnv;
    const rawH = spec.heightBase + (peakEnv * 0.70 + massif * 0.14 + rPrimary * 0.16 + terraceRipple - crestNotch) * spec.heightAmp + rDetail * spec.detailAmp;

    // 东西两翼尾端平滑收势沉入山麓地下，飞览视角无断崖与悬空边缘
    const endTaper = smoothstep(0, 0.15, u) * smoothstep(0, 0.15, 1 - u);
    crests[iu] = baseY + (Math.min(spec.maxH, rawH) - baseY) * endTaper;
  }

  const vertBase = out.positions.length / 3;
  for (let iu = 0; iu <= segU; iu++) {
    const u = iu / segU;
    const theta = thetas[iu];
    const radius = radii[iu];
    const crestY = crests[iu];
    const lean = leans[iu];
    const endTaper = smoothstep(0, 0.15, u) * smoothstep(0, 0.15, 1 - u);

    const iuPrev = Math.max(0, iu - 1);
    const iuNext = Math.min(segU, iu + 1);
    const dCrest = crests[iuNext] - crests[iuPrev];
    const tanX = -Math.sin(theta);
    const tanZ = Math.cos(theta);
    const inX = -Math.cos(theta);
    const inZ = -Math.sin(theta);
    const slopeSign = Math.max(-1, Math.min(1, -dCrest * 0.22));
    const baseAspect = (inX * 0.5 + tanX * slopeSign * 0.8) * sunWarmX + (inZ * 0.5 + tanZ * slopeSign * 0.8) * sunWarmZ;

    // 剖面 v ∈ [0, 1]：0→0.5 为谷内迎面山坡，0.5 为岭脊，0.5→1 为外侧背坡（飞览俯瞰呈厚实立体山体）
    for (let iv = 0; iv <= segV; iv++) {
      const vp = iv / segV;
      const isOuter = vp > 0.5;
      const hT = isOuter ? (1 - vp) * 2 : vp * 2; // 0 在两麓脚，1 在岭脊

      const thDiag = theta + (1 - hT) * lean * 0.062;
      const spurRidge = circleRidged(thDiag, 9.6, nz[10], nz[11], 1.48);
      const spurRaw = spurRidge * 2 - 1;
      const spurEnv = Math.sin(Math.pow(hT, 0.74) * Math.PI) * endTaper;
      const spurProj = spurRaw * spurEnv * spec.spurAmp;

      const hCurve = Math.pow(hT, 0.84) + Math.sin(hT * Math.PI * 3.0) * 0.026 * endTaper * (1 - layer * 0.45);
      const y = baseY + (crestY - baseY) * hCurve + spurRaw * spurEnv * 1.85;
      const radialOffset = isOuter
        ? Math.pow(1 - hT, 1.18) * outerSkirt + spurProj * 0.6
        : -(Math.pow(1 - hT, 1.22) * innerSkirt + spurProj);
      const r = radius + radialOffset;
      const wx = cx + Math.cos(theta) * r;
      const wz = Math.min(-24, cz + Math.sin(theta) * r);
      out.positions.push(wx, y, wz);
      // 离地高度：山体与地形相交处为 0，用来把山脚按地面同一条雾曲线融进远地
      const groundY = out.sampleGround ? out.sampleGround(wx, wz) : 0;
      out.aboveGround.push(Number.isFinite(groundY) ? y - groundY : y);

      // 青绿山水设色（顶点色为相对色相，乘以季节底色）：
      // 山脚赭石暖黄 → 山腰石绿 → 峰顶石青；阳面偏暖、阴面偏冷，支脉凸处提亮、幽谷压暗；远峰整体再偏石青。
      const faceFlip = isOuter ? -0.65 : 1.0;
      const sunFacing = Math.max(-1, Math.min(1, baseAspect * faceFlip + spurRaw * 0.28));
      const warm = Math.max(0, sunFacing);
      const cool = Math.max(0, -sunFacing);
      const footT = 1 - smoothstep(0.0, 0.42, hT);
      const crestT = smoothstep(0.55, 1.0, hT);
      let cr = 0.94 + footT * 0.20 - crestT * 0.20;
      let cg = 1.00 + footT * 0.04 - crestT * 0.06;
      let cb = 0.90 - footT * 0.12 + crestT * 0.14;
      cr += warm * 0.10 - cool * 0.10;
      cg += warm * 0.05 - cool * 0.06;
      cb += -warm * 0.05 + cool * 0.06;
      const spurLift = 1 + spurRaw * spurEnv * 0.10;
      const layerCool = layer === 1 ? 1 : 0;
      cr = (cr * (1 - layerCool * 0.14)) * spurLift;
      cg = (cg * (1 - layerCool * 0.04)) * spurLift;
      cb = (cb * (1 + layerCool * 0.10)) * spurLift;
      const k = 0.80;
      out.colors.push(
        Math.max(0.38, Math.min(1.1, cr * k)),
        Math.max(0.42, Math.min(1.1, cg * k)),
        Math.max(0.42, Math.min(1.1, cb * k))
      );
      out.info.push(hT, spurRaw * spurEnv, layer);
    }
  }

  const stride = segV + 1;
  for (let iu = 0; iu < segU; iu++) {
    for (let iv = 0; iv < segV; iv++) {
      const a = vertBase + iu * stride + iv;
      const b = vertBase + (iu + 1) * stride + iv;
      const c = vertBase + (iu + 1) * stride + iv + 1;
      const d = vertBase + iu * stride + iv + 1;
      out.indices.push(a, b, c, a, c, d);
    }
  }
}

export function createMidgroundEnclosure(options = {}) {
  const {
    world = null,
    field = null,
    segU = 136,
    backSegU = 102
  } = options;

  const group = new THREE.Group();
  group.name = 'midground-enclosure';

  const basin = world?.terrain?.basin || { x: 30, z: -140 };
  const cx = Number.isFinite(basin.x) ? basin.x : 30;
  const cz = Number.isFinite(basin.z) ? basin.z : -140;
  const baseRadius = RIDGES[0].baseRadius;

  const out = {
    positions: [], colors: [], info: [], indices: [], aboveGround: [],
    sampleGround: field && typeof field.sample === 'function' ? (x, z) => field.sample(x, z) : null
  };
  // 先绘远峰再绘近岭：同一合批内近岭后写入，深度相等处以近岭为准
  buildRidge(RIDGES[1], backSegU, cx, cz, out);
  buildRidge(RIDGES[0], segU, cx, cz, out);
  const { positions, colors, info, indices } = out;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('aMidInfo', new THREE.Float32BufferAttribute(info, 3));
  geo.setAttribute('aMidGround', new THREE.Float32BufferAttribute(out.aboveGround, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  const mat = new THREE.MeshLambertMaterial({
    color: SEASON_TINTS.spring.clone(),
    vertexColors: true,
    flatShading: true,
    fog: false,
    side: THREE.DoubleSide
  });

  // 中景山峦专属空气透视、山脚岚气与山腰横云：
  // 相比全局线性雾（暮/夜/雪天 fogFar<=168 时会把 210m 处中景山彻底压成单色剪影），
  // 此处令雾随高度递减——山脚融入谷底薄岚（远山无脚）、峰顶保留石青墨色，远峰因距离自然更淡，前后两层明度拉开；
  // 片段内叠加竖向皴纹、脊线压墨与断续横云，并联动冬雪覆脊与晨昏淡金暖晖，保持单 draw call 与 dt<=0 严格冻结。
  const hazeUniforms = {
    uMidFogColor: { value: new THREE.Color('#BAD8E7') },
    uMidFogRange: { value: new THREE.Vector2(65, 340) },
    uMidCenter: { value: new THREE.Vector2(cx, cz) },
    uMidSnow: { value: 0 },
    uMidWinter: { value: 0 },
    uMidSunRim: { value: 0 },
    uMidSunGold: { value: new THREE.Color('#FFD9A8') },
    uMidCloudColor: { value: new THREE.Color('#F4F1E8') },
    uMidCloud: { value: 1 },
    // 场景全局雾 near/far（onBeforeRender 逐帧拷贝，零分配）：山脚与雾化远地按同一条雾曲线衔接
    uMidSceneFog: { value: new THREE.Vector2(65, 320) },
    // 夜色权重：月华勾勒峰脊
    uMidNight: { value: 0 },
    uMidMoon: { value: new THREE.Color('#9FB4CF') }
  };
  const _dawnGold = new THREE.Color('#FFE0B2');
  const _duskGold = new THREE.Color('#FFC68E');
  const prevOnBeforeCompile = mat.onBeforeCompile;
  const restoreCacheKey = chainProgramCacheKey(mat, 'midground-enclosure-haze-v3');
  mat.onBeforeCompile = function (shader, renderer) {
    prevOnBeforeCompile.call(this, shader, renderer);
    Object.assign(shader.uniforms, hazeUniforms);
    shader.vertexShader =
      'attribute vec3 aMidInfo;\nattribute float aMidGround;\nvarying vec3 vMidWorldPos;\nvarying vec3 vMidInfo;\nvarying float vMidViewDepth;\nvarying float vMidAboveGround;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvMidWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;\nvMidInfo = aMidInfo;\nvMidAboveGround = aMidGround;\nvMidViewDepth = - ( modelViewMatrix * vec4( transformed, 1.0 ) ).z;'
      );
    shader.fragmentShader =
      'varying vec3 vMidWorldPos;\n' +
      'varying vec3 vMidInfo;\n' +
      'varying float vMidViewDepth;\n' +
      'varying float vMidAboveGround;\n' +
      'uniform vec2 uMidSceneFog;\n' +
      'uniform float uMidNight;\n' +
      'uniform vec3 uMidMoon;\n' +
      'uniform vec3 uMidFogColor;\n' +
      'uniform vec2 uMidFogRange;\n' +
      'uniform vec2 uMidCenter;\n' +
      'uniform float uMidSnow;\n' +
      'uniform float uMidWinter;\n' +
      'uniform float uMidSunRim;\n' +
      'uniform vec3 uMidSunGold;\n' +
      'uniform vec3 uMidCloudColor;\n' +
      'uniform float uMidCloud;\n' +
      'float midHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453123 ); }\n' +
      'float midNoise( vec2 p ) {\n' +
      '  vec2 i = floor( p ); vec2 f = fract( p ); vec2 u = f * f * ( 3.0 - 2.0 * f );\n' +
      '  return mix( mix( midHash( i ), midHash( i + vec2( 1.0, 0.0 ) ), u.x ), mix( midHash( i + vec2( 0.0, 1.0 ) ), midHash( i + vec2( 1.0, 1.0 ) ), u.x ), u.y );\n' +
      '}\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        'vec2 midRel = vMidWorldPos.xz - uMidCenter;\n' +
        'float midTheta = atan( midRel.y, midRel.x );\n' +
        'float midDist = length( vMidWorldPos - cameraPosition );\n' +
        'float midFogDay = smoothstep( 0.05, 0.34, dot( uMidFogColor, vec3( 0.2126, 0.7152, 0.0722 ) ) );\n' +
        'float midHT = clamp( vMidInfo.x, 0.0, 1.0 );\n' +
        'float midLayer = vMidInfo.z;\n' +
        'float midFoot = 1.0 - smoothstep( -6.0, 24.0, vMidWorldPos.y );\n' +
        // 竖向披麻/斧劈皴纹 + 宋元层岩横理：山腰以上呈石青石绿峭岩质感
        'float midCunA = midNoise( vec2( midTheta * 68.0, vMidWorldPos.y * 0.055 ) );\n' +
        'float midCunB = midNoise( vec2( midTheta * 176.0 + 11.0, vMidWorldPos.y * 0.14 ) );\n' +
        'float midStrata = sin( vMidWorldPos.y * 0.34 + midCunA * 3.2 + midTheta * 5.0 ) * 0.5 + 0.5;\n' +
        'float midLedge = smoothstep( 0.72, 0.94, midStrata ) * smoothstep( 0.30, 0.85, midHT ) * ( 1.0 - midLayer * 0.45 );\n' +
        'float midCunMask = smoothstep( 0.20, 0.76, midHT ) * ( 1.0 - midLayer * 0.52 ) * ( 0.55 + 0.45 * midFogDay ) * ( 1.0 - clamp( max( uMidWinter * 0.85, uMidSnow ), 0.0, 1.0 ) * 0.7 );\n' +
        'float midCun = ( midCunA * 0.62 + midCunB * 0.38 - 0.5 ) * midCunMask;\n' +
        'outgoingLight *= 1.0 + midCun * 0.40 - midLedge * 0.11;\n' +
        // 脊线压墨与石青眉黛：峰脊沉墨勾勒，支脉凸处受光提亮
        'float midCrestInk = smoothstep( 0.78, 0.99, midHT ) * ( 1.0 - midLayer * 0.45 );\n' +
        'outgoingLight *= 1.0 - midCrestInk * 0.17 + clamp( vMidInfo.y, -1.0, 1.0 ) * 0.07;\n' +
        'float midWin = clamp( max( uMidWinter * 0.85, uMidSnow ), 0.0, 1.0 );\n' +
        'if ( midWin > 0.01 ) {\n' +
        '  float snowBand = smoothstep( 0.42, 0.86, midHT ) * midWin * ( 1.0 - midFoot * 0.75 ) * ( 0.92 + 0.16 * midCunA );\n' +
        '  vec3 daySnow = mix( uMidFogColor, vec3( 0.94, 0.96, 0.95 ), 0.62 );\n' +
        '  vec3 nightSnow = uMidFogColor * 1.24 + vec3( 0.02, 0.03, 0.045 );\n' +
        '  outgoingLight = mix( outgoingLight, mix( nightSnow, daySnow, midFogDay ), clamp( snowBand * 0.66, 0.0, 0.66 ) );\n' +
        '}\n' +
        'if ( uMidSunRim > 0.005 ) {\n' +
        '  float rimBand = smoothstep( 0.62, 0.98, midHT ) * uMidSunRim * midFogDay;\n' +
        '  outgoingLight = mix( outgoingLight, uMidSunGold, clamp( rimBand * 0.24, 0.0, 0.24 ) );\n' +
        '}\n' +
        // 月华：夜里峰脊与支脉凸处泛一线冷银蓝，山影不再是一整块死灰
        'if ( uMidNight > 0.01 ) {\n' +
        '  float moonRim = smoothstep( 0.70, 0.99, midHT ) * ( 0.65 + 0.35 * clamp( vMidInfo.y + 0.5, 0.0, 1.0 ) ) * ( 1.0 - midLayer * 0.35 );\n' +
        '  outgoingLight = mix( outgoingLight, uMidMoon, clamp( moonRim * uMidNight * 0.30, 0.0, 0.30 ) );\n' +
        '}\n' +
        // 远山无脚：雾随高度递减，峰顶清、山脚融岚；远峰因距离更远自然更淡
        'float airT = smoothstep( uMidFogRange.x, max( uMidFogRange.x + 40.0, uMidFogRange.y ), midDist );\n' +
        // 近岭峰顶清、远峰峰顶淡：以层级而非仅以距离拉开前后两层明度
        'float crestHaze = mix( 0.14 + airT * 0.24, 0.50 + airT * 0.16, midLayer ) + ( 1.0 - midFogDay ) * 0.12 + uMidSnow * 0.08;\n' +
        'float footHaze = mix( 0.50, 0.64, airT ) + 0.14 * uMidSnow + 0.10 * ( 1.0 - midFogDay );\n' +
        'float hazeLift = smoothstep( 0.02, 0.55, midHT );\n' +
        'float totalHaze = clamp( mix( max( footHaze, crestHaze ), crestHaze, hazeLift ), 0.0, 0.93 );\n' +
        'totalHaze = max( totalHaze, midFoot * 0.6 );\n' +
        // 山脚与雾化远地按同一条场景雾曲线衔接：山体下半截至少达到地面在同一视深处的雾浓，
        // 俯瞰时不再在山脚处切出一条生硬的亮带边线；往上渐次退回画意化的高度雾，山体从岚气里"长"出来
        'float midSceneFogT = smoothstep( uMidSceneFog.x, uMidSceneFog.y, vMidViewDepth );\n' +
        'float midFootMatch = 1.0 - smoothstep( 0.0, 26.0, vMidAboveGround );\n' +
        'totalHaze = max( totalHaze, midSceneFogT * midFootMatch * mix( 0.6, 1.0, midFogDay ) );\n' +
        "float midMistSea = 1.0 - smoothstep( 4.0, 30.0 + midLayer * 10.0, vMidWorldPos.y );\n" +
        'totalHaze = max( totalHaze, midMistSea * midMistSea * ( 3.0 - 2.0 * midMistSea ) * mix( 0.45, 0.8, midFogDay ) );\n' +
        'float midLuma = dot( outgoingLight, vec3( 0.299, 0.587, 0.114 ) );\n' +
        'outgoingLight = mix( outgoingLight, vec3( midLuma ), airT * 0.12 + midLayer * 0.10 );\n' +
        'outgoingLight = mix( outgoingLight, uMidFogColor, totalHaze );\n' +
        // 山腰断续横云：细长一缕缕、高度随方位起伏，边缘柔化；昼间偏宣纸白、夜间退为雾色
        'float midBandY = mix( 26.0, 56.0, midLayer ) + 6.0 * sin( midTheta * 3.0 + 1.3 + midLayer * 2.1 ) + 3.0 * sin( midTheta * 8.0 - 0.4 ) + ( midNoise( vec2( midTheta * 18.0, midLayer * 7.0 ) ) - 0.5 ) * 5.0;\n' +
        'float midBandW = mix( 3.4, 5.2, midLayer );\n' +
        'float midBandD = ( vMidWorldPos.y - midBandY ) / midBandW;\n' +
        'float midBand = exp( -midBandD * midBandD );\n' +
        'float midWispA = midNoise( vec2( midTheta * 5.0 + 3.1 + midLayer * 5.0, 0.5 + midLayer * 3.0 ) );\n' +
        'float midWispB = midNoise( vec2( midTheta * 26.0 + 1.7, vMidWorldPos.y * 0.22 ) );\n' +
        'float midBreak = smoothstep( 0.40, 0.82, midWispA ) * ( 0.45 + 0.55 * midWispB );\n' +
        'float midCloudAmt = clamp( midBand * midBreak * uMidCloud * ( 1.0 - midFoot ), 0.0, 1.0 );\n' +
        'vec3 midCloudCol = mix( uMidFogColor, uMidCloudColor, midFogDay * 0.5 );\n' +
        'outgoingLight = mix( outgoingLight, midCloudCol, midCloudAmt * 0.6 );\n' +
        '#include <opaque_fragment>'
      );
  };
  mat.needsUpdate = true;

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'midground-enclosure-ring';
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  mesh.onBeforeRender = function (renderer, scene) {
    const f = scene && scene.fog;
    if (f && f.isFog) {
      hazeUniforms.uMidSceneFog.value.set(f.near, f.far);
      hazeUniforms.uMidFogColor.value.copy(f.color);
    }
  };
  group.add(mesh);

  let disposed = false;
  let currentSeason = 'spring';
  let seasonBlend = 1;
  let winterAmt = 0;
  let sunRimAmt = 0;
  const fromColor = SEASON_TINTS.spring.clone();
  const targetColor = SEASON_TINTS.spring.clone();
  const workingColor = SEASON_TINTS.spring.clone();

  function setPhenology(id) {
    const next = SEASON_TINTS[id] ? id : 'spring';
    if (next === currentSeason) return;
    currentSeason = next;
    fromColor.copy(workingColor);
    targetColor.copy(SEASON_TINTS[next]);
    seasonBlend = 0;
  }

  function update(dt, sky = null) {
    if (disposed || !Number.isFinite(dt) || dt <= 0) return;
    const step = Math.min(0.05, dt);
    if (seasonBlend < 1) {
      seasonBlend = Math.min(1, seasonBlend + step * 1.4);
      workingColor.copy(fromColor).lerp(targetColor, seasonBlend);
      if (!(sky && typeof sky.setMaterialBaseColor === 'function' && sky.setMaterialBaseColor(mat, workingColor))) {
        mat.color.copy(workingColor);
      }
    }
    const targetWin = currentSeason === 'winter' ? 1 : 0;
    winterAmt += (targetWin - winterAmt) * Math.min(1, step * 2.2);
    hazeUniforms.uMidWinter.value = winterAmt;

    if (sky) {
      const liveState = sky.getAppearanceState?.();
      const liveFog = liveState?.fogColor;
      if (liveFog && liveFog.isColor) {
        hazeUniforms.uMidFogColor.value.copy(liveFog);
      } else {
        const fogHex = sky.getAppearance?.()?.fogColor;
        if (typeof fogHex === 'string' && /^#?[0-9a-f]{6}$/i.test(fogHex)) {
          hazeUniforms.uMidFogColor.value.set(fogHex.startsWith('#') ? fogHex : '#' + fogHex);
        }
      }
      if (liveState?.cloudColor && liveState.cloudColor.isColor) {
        hazeUniforms.uMidCloudColor.value.copy(liveState.cloudColor).lerp(hazeUniforms.uMidFogColor.value, 0.28);
      } else {
        hazeUniforms.uMidCloudColor.value.set('#F4F1E8').lerp(hazeUniforms.uMidFogColor.value, 0.35);
      }
      const snowVal = Number.isFinite(sky.snowIntensity) ? Math.max(0, Math.min(1, sky.snowIntensity)) : 0;
      hazeUniforms.uMidSnow.value = snowVal;
      // 雨雪天横云并入满山雾气，不再单独成缕
      const rainVal = Number.isFinite(sky.rainIntensity) ? Math.max(0, Math.min(1, sky.rainIntensity)) : 0;
      hazeUniforms.uMidCloud.value = 1 - Math.min(1, rainVal + snowVal) * 0.7;
      if (liveState && Number.isFinite(liveState.dawn) && Number.isFinite(liveState.dusk)) {
        const twSum = Math.min(1, liveState.dawn + liveState.dusk);
        hazeUniforms.uMidNight.value = Number.isFinite(liveState.day)
          ? Math.max(0, Math.min(1, 1 - liveState.day - twSum))
          : 0;
        sunRimAmt = twSum;
        hazeUniforms.uMidSunRim.value = sunRimAmt;
        if (twSum > 1e-4) {
          hazeUniforms.uMidSunGold.value.copy(_dawnGold).lerp(_duskGold, liveState.dusk / twSum);
        }
      } else {
        const tid = typeof sky.timeId === 'string' ? sky.timeId : '';
        hazeUniforms.uMidNight.value = tid === 'night' ? 1 : 0;
        const targetRim = (tid === 'dawn' || tid === 'dusk') ? 1 : 0;
        sunRimAmt += (targetRim - sunRimAmt) * Math.min(1, step * 2.5);
        hazeUniforms.uMidSunRim.value = sunRimAmt;
        if (tid === 'dawn') hazeUniforms.uMidSunGold.value.copy(_dawnGold);
        else if (tid === 'dusk') hazeUniforms.uMidSunGold.value.copy(_duskGold);
      }
    }
  }

  function getStats() {
    return {
      meshCount: 1,
      ridges: RIDGES.length,
      triangles: indices.length / 3,
      vertices: positions.length / 3,
      center: [cx, cz],
      baseRadius,
      season: currentSeason,
      disposed
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    mat.onBeforeCompile = prevOnBeforeCompile;
    restoreCacheKey();
    geo.dispose();
    mat.dispose();
    group.removeFromParent();
  }

  return {
    group,
    mesh,
    setPhenology,
    update,
    getStats,
    dispose
  };
}
