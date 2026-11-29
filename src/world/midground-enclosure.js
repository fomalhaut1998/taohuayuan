// 中景群山合围（三远山水：近坡 · 中岭 · 远峰）
// 独立于天际跟随的 3 层 mountains，以开放马蹄形双坡立体山脉环抱桃源盆地西、北、东三面，
// 全部顶点严格位于山口山崖以北（z <= -25），两端顺势沉入坡麓，绝不横穿武陵溪与桃花林（上帝飞览亦无缝衔接）。
// 全程仅 1 个合批 Mesh（+1 draw call，约 1,152 三角面），接入 sky 雾效与四季物候染色，dt <= 0 严格冻结。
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
  autumn: new THREE.Color('#8A6C4F'),
  winter: new THREE.Color('#8A9AA6')
});

export function createMidgroundEnclosure(options = {}) {
  const {
    world = null,
    segU = 96,
    segV = 12
  } = options;

  const group = new THREE.Group();
  group.name = 'midground-enclosure';

  const basin = world?.terrain?.basin || { x: 30, z: -140 };
  const cx = Number.isFinite(basin.x) ? basin.x : 30;
  const cz = Number.isFinite(basin.z) ? basin.z : -140;

  // 马蹄形环抱西→北→东三面（theta ∈ [-1.10π, +0.10π]），严格位于南侧悬崖与武陵溪/桃花林以北
  const thetaStart = -Math.PI * 1.10;
  const thetaEnd = Math.PI * 0.10;
  const baseRadius = 228;
  const innerSkirt = 26;
  const outerSkirt = 34;
  const baseY = -12.0;

  // 6 座主客中景峰（分布于西、西北、正北、东北、正东）
  const hostPeaks = [
    { az: -Math.PI * 0.96, w: 0.34, h: 0.86, skew: -1 },  // 正西竹坞外峰
    { az: -Math.PI * 0.76, w: 0.38, h: 0.95, skew: 1 },   // 西北层峦
    { az: -Math.PI * 0.58, w: 0.30, h: 0.82, skew: -1 },  // 北偏西辅峰
    { az: -Math.PI * 0.48, w: 0.42, h: 1.00, skew: 1 },   // 正北苍岚主峰
    { az: -Math.PI * 0.24, w: 0.36, h: 0.90, skew: -1 },  // 东北叠嶂
    { az: -Math.PI * 0.03, w: 0.34, h: 0.88, skew: 1 }    // 正东观云外岭
  ];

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
      Math.sin(theta * 3 + 0.7) * 9.5 +
      Math.cos(theta * 5 - 1.1) * 5.5 +
      (circleNoise(theta, 3.8, 12.4, -7.2) - 0.5) * 12.0;
    radii[iu] = baseRadius + radialWobble;

    const asym = circleNoise(theta, 2.6, 29.3, 14.1) - 0.5;
    leans[iu] = asym >= 0 ? 1 : -1;
    const thW = theta + asym * 0.16;

    let peakEnv = 0;
    for (let k = 0; k < hostPeaks.length; k++) {
      const pk = hostPeaks[k];
      const sd = azSigned(theta, pk.az);
      const effW = pk.w * (sd * pk.skew >= 0 ? 0.68 : 1.32);
      const q = Math.abs(sd) / effW;
      if (q < 1.3) {
        const spire = Math.pow(Math.max(0, 1 - q / 1.3), 1.48) * pk.h;
        if (spire > peakEnv) peakEnv = spire;
      }
    }

    const rPrimary = circleRidged(thW, 5.4, -18.2, 23.6, 1.55);
    const rDetail = circleRidged(thW, 11.2, 41.7, -9.5, 1.85);
    const massif = circleNoise(thW, 2.2, 7.1, 31.8);
    const rawH = 30.0 + (peakEnv * 0.62 + massif * 0.22 + rPrimary * 0.16) * 40.0 + rDetail * 6.5;

    // 东西两翼尾端平滑收势沉入山麓地下，飞览视角无断崖与悬空边缘
    const endTaper = smoothstep(0, 0.15, u) * smoothstep(0, 0.15, 1 - u);
    crests[iu] = baseY + (Math.min(72.0, rawH) - baseY) * endTaper;
  }

  const positions = [];
  const colors = [];
  const indices = [];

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
      const spurRidge = circleRidged(thDiag, 9.6, 15.8, -21.4, 1.48);
      const spurRaw = spurRidge * 2 - 1;
      const spurEnv = Math.sin(Math.pow(hT, 0.74) * Math.PI) * endTaper;
      const spurProj = spurRaw * spurEnv * 12.0;

      const hCurve = Math.pow(hT, 0.86);
      const y = baseY + (crestY - baseY) * hCurve + spurRaw * spurEnv * 1.6;
      const radialOffset = isOuter
        ? Math.pow(1 - hT, 1.18) * outerSkirt + spurProj * 0.6
        : -(Math.pow(1 - hT, 1.22) * innerSkirt + spurProj);
      const r = radius + radialOffset;
      const wx = cx + Math.cos(theta) * r;
      const wz = Math.min(-24, cz + Math.sin(theta) * r);
      positions.push(wx, y, wz);

      // 青绿山水设色：内坡阳面石绿赭石、阴面螺青黛色，外坡略深显厚重立体感
      const faceFlip = isOuter ? -0.65 : 1.0;
      const sunFacing = Math.max(-1, Math.min(1, baseAspect * faceFlip + spurRaw * 0.28));
      const warm = Math.max(0, sunFacing);
      const cool = Math.max(0, -sunFacing);
      const vTone = Math.pow(hT, 0.78);
      const footBlend = 1 - Math.min(1, hT * 2.2);

      const cr = 0.71 + warm * 0.10 - cool * 0.08 + vTone * 0.08 + footBlend * 0.12;
      const cg = 0.78 + warm * 0.06 - cool * 0.04 + vTone * 0.06 + footBlend * 0.11;
      const cb = 0.76 - warm * 0.04 + cool * 0.06 + vTone * 0.07 + footBlend * 0.13;
      colors.push(
        Math.max(0.42, Math.min(1, cr)),
        Math.max(0.48, Math.min(1, cg)),
        Math.max(0.48, Math.min(1, cb))
      );
    }
  }

  const stride = segV + 1;
  for (let iu = 0; iu < segU; iu++) {
    for (let iv = 0; iv < segV; iv++) {
      const a = iu * stride + iv;
      const b = (iu + 1) * stride + iv;
      const c = (iu + 1) * stride + iv + 1;
      const d = iu * stride + iv + 1;
      indices.push(a, b, c, a, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  const mat = new THREE.MeshLambertMaterial({
    color: SEASON_TINTS.spring.clone(),
    vertexColors: true,
    flatShading: false,
    fog: false,
    side: THREE.DoubleSide
  });

  // 中景山峦专属空气透视与山脚岚气：
  // 相比全局线性雾（暮/夜/雪天 fogFar<=168 时会把 210m 处中景山彻底压成单色剪影），
  // 此处对山脊上限做柔和封顶（昼约 0.72、暮夜雪约 0.80），同时令山脚顺势融入谷底薄岚（远山无脚），
  // 并联动冬雪覆脊与晨昏淡金暖晖，保持单 draw call 与 dt<=0 严格冻结。
  const hazeUniforms = {
    uMidFogColor: { value: new THREE.Color('#BAD8E7') },
    uMidFogRange: { value: new THREE.Vector2(65, 320) },
    uMidSnow: { value: 0 },
    uMidWinter: { value: 0 },
    uMidSunRim: { value: 0 },
    uMidSunGold: { value: new THREE.Color('#FFD9A8') }
  };
  const _dawnGold = new THREE.Color('#FFE0B2');
  const _duskGold = new THREE.Color('#FFC68E');
  const prevOnBeforeCompile = mat.onBeforeCompile;
  const restoreCacheKey = chainProgramCacheKey(mat, 'midground-enclosure-haze-v1');
  mat.onBeforeCompile = function (shader, renderer) {
    prevOnBeforeCompile.call(this, shader, renderer);
    Object.assign(shader.uniforms, hazeUniforms);
    shader.vertexShader =
      'varying vec3 vMidWorldPos;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvMidWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;'
      );
    shader.fragmentShader =
      'varying vec3 vMidWorldPos;\n' +
      'uniform vec3 uMidFogColor;\n' +
      'uniform vec2 uMidFogRange;\n' +
      'uniform float uMidSnow;\n' +
      'uniform float uMidWinter;\n' +
      'uniform float uMidSunRim;\n' +
      'uniform vec3 uMidSunGold;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        'float midDist = length( vMidWorldPos - cameraPosition );\n' +
        'float midFogDay = smoothstep( 0.05, 0.34, dot( uMidFogColor, vec3( 0.2126, 0.7152, 0.0722 ) ) );\n' +
        'float midH = smoothstep( -4.0, 56.0, vMidWorldPos.y );\n' +
        'float midFoot = 1.0 - smoothstep( -6.0, 24.0, vMidWorldPos.y );\n' +
        'float midWin = clamp( max( uMidWinter * 0.85, uMidSnow ), 0.0, 1.0 );\n' +
        'if ( midWin > 0.01 ) {\n' +
        '  float snowBand = smoothstep( 0.22, 0.72, midH ) * midWin * ( 1.0 - midFoot * 0.75 );\n' +
        '  vec3 daySnow = mix( uMidFogColor, vec3( 0.94, 0.96, 0.95 ), 0.62 );\n' +
        '  vec3 nightSnow = uMidFogColor * 1.24 + vec3( 0.02, 0.03, 0.045 );\n' +
        '  outgoingLight = mix( outgoingLight, mix( nightSnow, daySnow, midFogDay ), clamp( snowBand * 0.62, 0.0, 0.62 ) );\n' +
        '}\n' +
        'if ( uMidSunRim > 0.005 ) {\n' +
        '  float rimBand = smoothstep( 0.45, 0.98, midH ) * uMidSunRim * midFogDay;\n' +
        '  outgoingLight = mix( outgoingLight, uMidSunGold, clamp( rimBand * 0.24, 0.0, 0.24 ) );\n' +
        '}\n' +
        'float airT = smoothstep( uMidFogRange.x, max( uMidFogRange.x + 40.0, uMidFogRange.y ), midDist );\n' +
        'float crestCap = mix( 0.78, 0.68, midFogDay ) + uMidSnow * 0.08;\n' +
        'float airHaze = min( airT * 0.82, crestCap );\n' +
        'float footVeil = midFoot * ( 0.56 + 0.24 * uMidSnow + 0.14 * ( 1.0 - midFogDay ) );\n' +
        'float totalHaze = clamp( max( airHaze, footVeil ) + midFoot * airHaze * 0.22, 0.0, 0.93 );\n' +
        'float midLuma = dot( outgoingLight, vec3( 0.299, 0.587, 0.114 ) );\n' +
        'outgoingLight = mix( outgoingLight, vec3( midLuma ), airT * 0.26 );\n' +
        'outgoingLight = mix( outgoingLight, uMidFogColor, totalHaze );\n' +
        '#include <opaque_fragment>'
      );
  };
  mat.needsUpdate = true;

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'midground-enclosure-ring';
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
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
      const snowVal = Number.isFinite(sky.snowIntensity) ? Math.max(0, Math.min(1, sky.snowIntensity)) : 0;
      hazeUniforms.uMidSnow.value = snowVal;
      if (liveState && Number.isFinite(liveState.dawn) && Number.isFinite(liveState.dusk)) {
        const twSum = Math.min(1, liveState.dawn + liveState.dusk);
        sunRimAmt = twSum;
        hazeUniforms.uMidSunRim.value = sunRimAmt;
        if (twSum > 1e-4) {
          hazeUniforms.uMidSunGold.value.copy(_dawnGold).lerp(_duskGold, liveState.dusk / twSum);
        }
      } else {
        const tid = typeof sky.timeId === 'string' ? sky.timeId : '';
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
