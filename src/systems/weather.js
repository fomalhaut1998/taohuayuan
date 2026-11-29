import * as THREE from 'three';
import phenologySeasons from '../data/phenology-seasons.json' with { type: 'json' };

// 雨、雪与雾：雨是一束参数化斜线（单次 draw call），雪是近/中/远三层世界锚定飘雪（单次 Points draw call），
// 雾是几张程序化软片。强弱每帧由 sky.js 合成后喂进来，这里不持有时刻与天气状态。

const RAIN_VERT = `
uniform float uTime;
uniform vec3 uCenter;
uniform float uWidth;
uniform float uHeight;
uniform float uFall;
uniform float uLength;
uniform vec2 uSlant;
uniform vec4 uIndoorRects[4];
uniform vec4 uIndoorAxes[4];
uniform int uIndoorCount;
attribute vec3 aSeed;
attribute float aTail;
attribute float aSpeed;
varying float vFade;
void main() {
  float y = fract(aSeed.y - uTime * uFall * aSpeed / uHeight);
  vec3 p;
  p.x = uCenter.x + (aSeed.x - 0.5) * uWidth + y * uHeight * uSlant.x;
  p.z = uCenter.z + (aSeed.z - 0.5) * uWidth + y * uHeight * uSlant.y;
  p.y = uCenter.y - uHeight * 0.22 + y * uHeight;
  p += aTail * vec3(uSlant.x, 1.0, uSlant.y) * uLength;
  float d = length(p.xz - uCenter.xz);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  // 贴着镜头的那几滴会拉成白道子，近处淡出；外圈也淡出，雨幕才是个圆
  float nearFade = smoothstep(0.9, 3.6, -mv.z);
  float roofKeep = 1.0;
  for (int i = 0; i < 4; i++) {
    if (i >= uIndoorCount) break;
    vec4 r = uIndoorRects[i];
    vec4 ax = uIndoorAxes[i];
    if (p.y < ax.z && p.y > ax.w) {
      vec2 rel = p.xz - r.xy;
      float lx = abs(rel.x * ax.x - rel.y * ax.y);
      float lz = abs(rel.x * ax.y + rel.y * ax.x);
      if (lx < r.z && lz < r.w) {
        roofKeep = 0.0;
        break;
      }
    }
  }
  vFade = (1.0 - smoothstep(uWidth * 0.26, uWidth * 0.5, d)) * nearFade * roofKeep;
  gl_Position = projectionMatrix * mv;
}
`;

const RAIN_FRAG = `
uniform vec3 uColor;
uniform float uOpacity;
varying float vFade;
void main() {
  if (vFade < 0.002) discard;
  gl_FragColor = vec4(uColor, uOpacity * vFade);
  #include <colorspace_fragment>
}
`;

const SNOW_VERT = `
uniform float uTime;
uniform vec3 uCenter;
uniform float uWidth;
uniform float uHeight;
uniform float uFall;
uniform float uSway;
uniform float uPixel;
uniform float uViewportH;
uniform float uNight;
uniform vec2 uWind;
uniform vec2 uWindOffset;
uniform vec3 uColor;
uniform vec3 uFogColor;
uniform vec4 uIndoorRects[4];
uniform vec4 uIndoorAxes[4];
uniform int uIndoorCount;
attribute vec3 aSeed;
attribute vec4 aTrait;
attribute vec4 aLayer;
varying float vFade;
varying vec4 vMeta;
varying vec3 vColor;
varying vec2 vShape;
void main() {
  float speedMul = aTrait.x;
  float flakeDiameter = aTrait.y;
  float ph = aTrait.z;
  float style = aTrait.w;

  float tierWScale = aLayer.x;
  float tierHScale = aLayer.y;
  float tierAlpha = aLayer.z;
  float windDrag = aLayer.w;

  float boxW = uWidth * tierWScale;
  float boxH = uHeight * tierHScale;
  float halfW = boxW * 0.5;
  float belowH = boxH * 0.30;

  // 世界空间锚定回卷：玩家行走/疾跑/飞览时真正穿过飘雪，绝不随镜头平移粘连
  float worldX = aSeed.x * boxW + uWindOffset.x * windDrag;
  float worldZ = aSeed.z * boxW + uWindOffset.y * windDrag;
  float worldY = aSeed.y * boxH - uTime * uFall * speedMul;

  vec3 rel;
  rel.x = mod(worldX - uCenter.x + halfW, boxW) - halfW;
  rel.z = mod(worldZ - uCenter.z + halfW, boxW) - halfW;
  rel.y = mod(worldY - uCenter.y + belowH, boxH) - belowH;

  vec3 baseP = uCenter + rel;

  // 空间相干阵风涡流 + 个体空气动力轻飏（大而轻的絮雪更易摇曳，细密雪粒轨迹更收敛）
  float windMag = length(uWind);
  float eddyA = dot(baseP.xz, vec2(0.18, 0.12)) + baseP.y * 0.22 - uTime * (0.72 + windMag * 0.65);
  float eddyB = dot(baseP.xz, vec2(-0.13, 0.20)) - baseP.y * 0.16 - uTime * (0.48 + windMag * 0.42);
  float eddyGain = uSway * (0.42 + 0.58 * min(windMag * 2.2, 1.0)) * (0.72 + 0.42 * windDrag);
  vec3 gustCurl = vec3(
    sin(eddyA) * 0.44 + cos(eddyB) * 0.24,
    sin(eddyA * 0.68 + eddyB) * 0.12,
    cos(eddyA * 0.86) * 0.40 + sin(eddyB) * 0.22
  ) * eddyGain;

  float lightFactor = mix(0.48, 1.15, style);
  float flutRate = 1.05 + (1.0 - speedMul * 0.32) * 0.85;
  float tFlut = uTime * flutRate + ph;
  float flutX = (sin(tFlut) * 0.56 + cos(tFlut * 0.57 + ph * 1.41) * 0.32) * uSway * lightFactor;
  float flutZ = (cos(tFlut * 0.92 + ph * 0.77) * 0.56 + sin(tFlut * 0.49 - ph * 1.13) * 0.32) * uSway * lightFactor;

  vec3 p = baseP + gustCurl + vec3(flutX, 0.0, flutZ);

  // 分层径向淡入淡出：近/中/远三层无缝衔接，绝不在盒边突现
  float dXZ = length(rel.xz);
  float outerFade = 1.0 - smoothstep(halfW * 0.68, halfW * 0.99, dXZ);
  float innerFade = tierWScale < 0.6
    ? 1.0
    : (tierWScale < 1.4
      ? smoothstep(uWidth * 0.06, uWidth * 0.145, dXZ)
      : smoothstep(uWidth * 0.28, uWidth * 0.46, dXZ));
  float yNorm = (rel.y + belowH) / boxH;
  float yFade = smoothstep(0.0, 0.12, yNorm) * (1.0 - smoothstep(0.85, 1.0, yNorm));

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float depth = max(-mv.z, 0.35);

  // 贴近镜头自然虚化淡出，避免硬片撞脸
  float nearFade = smoothstep(0.85, 2.05, -mv.z);
  float nearDof = smoothstep(3.3, 1.10, depth);
  float farSoft = smoothstep(18.0, 40.0, depth) * 0.30;

  float roofKeep = 1.0;
  for (int i = 0; i < 4; i++) {
    if (i >= uIndoorCount) break;
    vec4 r = uIndoorRects[i];
    vec4 ax = uIndoorAxes[i];
    if (p.y < ax.z && p.y > ax.w) {
      vec2 relIn = p.xz - r.xy;
      float lx = abs(relIn.x * ax.x - relIn.y * ax.y);
      float lz = abs(relIn.x * ax.y + relIn.y * ax.x);
      if (lx < r.z && lz < r.w) {
        roofKeep = 0.0;
        break;
      }
    }
  }

  // 真实透视投影尺寸：与视口高度、FOV、DPR 精确匹配，告别全距离顶满大圆点
  float projPixels = 0.5 * uViewportH * uPixel * projectionMatrix[1][1];
  float rawSize = flakeDiameter * projPixels / depth;
  float dofBoost = 1.0 + nearDof * 0.32;
  float minPx = 1.65 * uPixel;
  float maxPx = 13.5 * uPixel;
  float ptSize = clamp(rawSize * dofBoost, minPx, maxPx);
  float cssPx = ptSize / max(uPixel, 1.0);

  // 亚像素能量守恒：远处细雪清晰可见但不因钳位刺眼闪烁
  float subpixel = clamp(rawSize / (1.40 * uPixel), 0.44, 1.0);
  float indivAlpha = 0.76 + 0.24 * fract(ph * 3.713);
  // 近景虚焦雪片略减不透明度，呈现薄透景深质感
  float dofAlpha = 1.0 - nearDof * 0.26;
  vFade = outerFade * innerFade * yFade * nearFade * roofKeep * tierAlpha * subpixel * indivAlpha * dofAlpha;

  // 3D 翻滚自转与微闪晶芒
  float spinRate = (0.55 + style * 0.95) * (fract(ph * 1.93) > 0.5 ? 1.0 : -1.0);
  float tumbleRate = 1.25 + fract(ph * 2.41) * 1.45;
  float rotAngle = ph + uTime * spinRate;
  float tumble = 0.44 + 0.56 * abs(sin(uTime * tumbleRate + ph * 1.63));
  float softness = clamp(0.08 + nearDof * 0.48 + farSoft, 0.08, 0.68);
  vMeta = vec4(rotAngle, tumble, style, softness);
  vShape = vec2(fract(ph * 0.6180339), smoothstep(2.4, 5.2, cssPx));

  // 仅真正远景轻度混入冬雾，保证近中景雪片在屋舍与浅灰冬空前都清雅可读
  float glint = 1.0 + (0.08 * (1.0 - uNight * 0.75)) * pow(smoothstep(0.76, 1.0, tumble), 2.0);
  float toneVar = 0.96 + 0.06 * fract(ph * 5.137);
  float fogMix = smoothstep(18.0, 50.0, depth) * 0.34;
  vec3 baseCol = min(uColor * toneVar * glint, vec3(1.0));
  vColor = mix(baseCol, uFogColor, fogMix);

  gl_PointSize = ptSize;
  gl_Position = projectionMatrix * mv;
}
`;

const SNOW_FRAG = `
uniform float uOpacity;
varying float vFade;
varying vec4 vMeta;
varying vec3 vColor;
varying vec2 vShape;
void main() {
  if (vFade < 0.003) discard;
  vec2 p = gl_PointCoord - 0.5;
  float detail = vShape.y;

  // 随雪片翻滚旋转与透视压扁；极远小雪粒自动收柔细节防闪烁
  float c = cos(vMeta.x);
  float s = sin(vMeta.x);
  vec2 q = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  float tilt = mix(0.90, vMeta.y, detail * smoothstep(0.20, 0.74, vMeta.z));
  q.y /= max(tilt, 0.42);

  float r = length(q);
  if (r > 0.52) discard;

  float style = vMeta.z;
  float seed = vShape.x;
  float radius = 0.44;

  if (detail > 0.02) {
    float ang = atan(q.y, q.x);
    // 自然不规则团絮边缘：告别机械正圆与贴纸六角星
    float irreg = 1.0
      + 0.10 * sin(ang * 2.0 + seed * 6.28318)
      + 0.08 * cos(ang * 3.0 - seed * 4.71239)
      + 0.05 * sin(ang * 5.0 + seed * 9.42478);
    float feather = 1.0 + smoothstep(0.76, 0.98, style) * (0.07 * cos(ang * 6.0 + seed * 3.14159));
    radius = mix(0.44, 0.40 * irreg * feather, detail * (0.50 + 0.50 * style));
  }

  // 合焦区边缘清晰轻灵；仅贴镜虚焦或远雾雪片柔和扩散
  float edgeW = mix(0.08, 0.28, vMeta.w) + smoothstep(0.78, 1.0, style) * 0.05 * detail;
  float body = 1.0 - smoothstep(max(0.02, radius - edgeW), radius + edgeW * 0.50, r);
  float halo = (1.0 - smoothstep(radius * 0.46, radius + edgeW * 1.25, r)) * (0.09 + 0.14 * vMeta.w);
  float mask = clamp(body * 0.94 + halo, 0.0, 1.0);

  // 轻微天光顶亮底阴，立体感更自然
  float shade = 0.95 + 0.07 * clamp(-p.y * 2.0, -1.0, 1.0);
  float alpha = mask * uOpacity * vFade;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(vColor * shade, alpha);
  #include <colorspace_fragment>
}
`;

const SNOW_DEFAULTS = {
  count: 9200,
  width: 36,
  height: 22,
  fallSpeed: 1.78,
  swayAmp: 0.65,
  sizeRange: [0.025, 0.060],
  opacity: 0.90,
  color: '#FAFCFE'
};

function makeSeeded(seed) {
  let s = seed >>> 0;
  return function () {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// 一张不规则的雾片：几团错开的软圆严格收在画布内圈，四边像素 alpha 恒为 0，杜绝矩形硬边
function mistTexture(size) {
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d');
  const blobs = [
    [0.50, 0.50, 0.43],
    [0.35, 0.48, 0.25],
    [0.65, 0.52, 0.25],
    [0.46, 0.36, 0.21],
    [0.56, 0.64, 0.21]
  ];
  for (let i = 0; i < blobs.length; i++) {
    const b = blobs[i];
    const g = ctx.createRadialGradient(b[0] * size, b[1] * size, 0, b[0] * size, b[1] * size, b[2] * size);
    g.addColorStop(0, 'rgba(255,255,255,0.30)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.11)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRain(cfg) {
  const count = cfg.count;
  const pos = new Float32Array(count * 2 * 3);
  const seed = new Float32Array(count * 2 * 3);
  const tail = new Float32Array(count * 2);
  const speed = new Float32Array(count * 2);

  for (let i = 0; i < count; i++) {
    const sx = Math.random();
    const sy = Math.random();
    const sz = Math.random();
    const sp = 0.78 + Math.random() * 0.44;
    for (let v = 0; v < 2; v++) {
      const at = i * 2 + v;
      seed[at * 3] = sx;
      seed[at * 3 + 1] = sy;
      seed[at * 3 + 2] = sz;
      tail[at] = v;
      speed[at] = sp;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 3));
  geo.setAttribute('aTail', new THREE.Float32BufferAttribute(tail, 1));
  geo.setAttribute('aSpeed', new THREE.Float32BufferAttribute(speed, 1));

  const indoorRects = Array.from({ length: 4 }, () => new THREE.Vector4(0, -1000, 0, 0));
  const indoorAxes = Array.from({ length: 4 }, () => new THREE.Vector4(1, 0, 0, 0));
  const indoorCountU = { value: 0 };

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCenter: { value: new THREE.Vector3() },
      uWidth: { value: cfg.width },
      uHeight: { value: cfg.height },
      uFall: { value: cfg.fallSpeed },
      uLength: { value: cfg.length },
      uSlant: { value: new THREE.Vector2(0, 0) },
      uColor: { value: new THREE.Color(cfg.color) },
      uOpacity: { value: 0 },
      uIndoorRects: { value: indoorRects },
      uIndoorAxes: { value: indoorAxes },
      uIndoorCount: indoorCountU
    },
    vertexShader: RAIN_VERT,
    fragmentShader: RAIN_FRAG,
    transparent: true,
    depthWrite: false,
    fog: false
  });

  const mesh = new THREE.LineSegments(geo, mat);
  mesh.name = 'rain';
  mesh.frustumCulled = false;
  mesh.visible = false;
  return mesh;
}

function createSnow(cfg) {
  const count = cfg.count;
  const rnd = makeSeeded(20261207);
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count * 3);
  const trait = new Float32Array(count * 4);
  const layer = new Float32Array(count * 4);

  const rawMin = cfg.sizeRange?.[0] ?? 0.025;
  const rawMax = cfg.sizeRange?.[1] ?? 0.060;
  const sMin = rawMin > 0.5 ? rawMin * 0.0095 : rawMin;
  const sMax = rawMax > 0.5 ? rawMax * 0.0095 : rawMax;

  // 三层纵深分配：近景清雅翻飞 / 中景村舍满空 / 远景山岚素雪幕（同批单次 draw call）
  const nearEnd = Math.floor(count * 0.24);
  const midEnd = Math.floor(count * 0.72);
  const dragSteps = [0.75, 1.0, 1.25];

  for (let i = 0; i < count; i++) {
    seed[i * 3] = rnd();
    seed[i * 3 + 1] = rnd();
    seed[i * 3 + 2] = rnd();

    const style = Math.pow(rnd(), 1.35);
    const sizeCurve = Math.pow(rnd(), 1.65);
    let tierWScale;
    let tierHScale;
    let tierAlpha;
    let diameter;
    let speedMul;

    if (i < nearEnd) {
      // 近景：~14.4m x 11m，细雪为主间夹轻絮，近身翻飞层次清晰
      tierWScale = 0.4;
      tierHScale = 0.5;
      tierAlpha = 0.98;
      diameter = sMin + sizeCurve * (sMax * 0.84 - sMin);
      speedMul = (0.72 + rnd() * 0.56) * (1.12 - sizeCurve * 0.30);
    } else if (i < midEnd) {
      // 中景：~36m x 22m，屋舍竹林与田陌间的自然中层雪帘
      tierWScale = 1.0;
      tierHScale = 1.0;
      tierAlpha = 0.92;
      diameter = (sMin * 1.30) + sizeCurve * (sMax * 1.12 - sMin * 1.30);
      speedMul = (0.68 + rnd() * 0.58) * (1.10 - sizeCurve * 0.28);
    } else {
      // 远景：~72m x 33m，融于冬岚山色的柔和漫天雪雾
      tierWScale = 2.0;
      tierHScale = 1.5;
      tierAlpha = 0.72;
      diameter = (sMax * 1.10) + sizeCurve * (sMax * 0.82);
      speedMul = (0.62 + rnd() * 0.52) * (1.06 - sizeCurve * 0.24);
    }

    // 与 8 * uWidth 风移周期严格整除的三档受风系数，长时运行无缝回卷
    const dragIdx = style < 0.34 ? 0 : (style < 0.76 ? 1 : 2);
    const windDrag = dragSteps[dragIdx];

    trait[i * 4] = speedMul;
    trait[i * 4 + 1] = diameter;
    trait[i * 4 + 2] = rnd() * Math.PI * 2;
    trait[i * 4 + 3] = style;

    layer[i * 4] = tierWScale;
    layer[i * 4 + 1] = tierHScale;
    layer[i * 4 + 2] = tierAlpha;
    layer[i * 4 + 3] = windDrag;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 3));
  geo.setAttribute('aTrait', new THREE.Float32BufferAttribute(trait, 4));
  geo.setAttribute('aLayer', new THREE.Float32BufferAttribute(layer, 4));

  const snowIndoorRects = Array.from({ length: 4 }, () => new THREE.Vector4(0, -1000, 0, 0));
  const snowIndoorAxes = Array.from({ length: 4 }, () => new THREE.Vector4(1, 0, 0, 0));
  const snowIndoorCountU = { value: 0 };

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCenter: { value: new THREE.Vector3() },
      uWidth: { value: cfg.width },
      uHeight: { value: cfg.height },
      uFall: { value: cfg.fallSpeed },
      uSway: { value: cfg.swayAmp ?? 0.68 },
      uPixel: { value: 1 },
      uViewportH: { value: 900 },
      uNight: { value: 0 },
      uWind: { value: new THREE.Vector2(0, 0) },
      uWindOffset: { value: new THREE.Vector2(0, 0) },
      uColor: { value: new THREE.Color(cfg.color || '#F7F8FA') },
      uFogColor: { value: new THREE.Color('#DCE3E7') },
      uOpacity: { value: 0 },
      uIndoorRects: { value: snowIndoorRects },
      uIndoorAxes: { value: snowIndoorAxes },
      uIndoorCount: snowIndoorCountU
    },
    vertexShader: SNOW_VERT,
    fragmentShader: SNOW_FRAG,
    transparent: true,
    depthWrite: false,
    fog: false
  });
  mat.userData.skyIgnore = true;

  const points = new THREE.Points(geo, mat);
  points.name = 'weather-snow';
  points.frustumCulled = false;
  points.visible = false;
  points.renderOrder = 4;
  return points;
}

function createMist(cfg, scene) {
  const tex = mistTexture(128);
  const puffs = [];
  for (let i = 0; i < cfg.count; i++) {
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      opacity: 0,
      fog: true
    });
    const sprite = new THREE.Sprite(mat);
    sprite.frustumCulled = false;
    sprite.renderOrder = 4;
    sprite.visible = false;
    scene.add(sprite);
    const size = cfg.sizeRange[0] + Math.random() * (cfg.sizeRange[1] - cfg.sizeRange[0]);
    sprite.scale.set(size, size * 0.28, 1);
    puffs.push({
      sprite: sprite,
      mat: mat,
      angle: Math.random() * Math.PI * 2,
      dist: cfg.distRange[0] + Math.random() * (cfg.distRange[1] - cfg.distRange[0]),
      height: cfg.heightRange[0] + Math.random() * (cfg.heightRange[1] - cfg.heightRange[0]),
      phase: Math.random() * Math.PI * 2,
      spin: 0.6 + Math.random() * 0.8,
      size: size
    });
  }
  return { puffs: puffs, tex: tex };
}

export function createWeather(cfg, scene) {
  const snowCfg = { ...SNOW_DEFAULTS, ...(phenologySeasons.snowParticles || {}), ...(cfg.snow || {}) };
  const rain = createRain(cfg.rain);
  scene.add(rain);
  const snow = createSnow(snowCfg);
  scene.add(snow);
  const mist = createMist(cfg.mist, scene);
  const puffs = mist.puffs;
  const fallbackSnowColor = new THREE.Color(snowCfg.color || '#F7F8FA');
  const fallbackFogColor = new THREE.Color('#DCE3E7');
  const windWrapSpan = snowCfg.width * 8;
  let occluderProvider = null;
  let elapsed = 0;
  let windOffsetX = 0;
  let windOffsetZ = 0;

  function setOccluderProvider(fn) {
    occluderProvider = typeof fn === 'function' ? fn : null;
  }

  function update(dt, camera, grade) {
    const stepDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    if (stepDt > 0) {
      elapsed += stepDt;
    }

    const raining = grade.rain > 0.015;
    const snowAmt = Number(grade.snow) || 0;
    const snowing = snowAmt > 0.012;

    if ((raining || snowing) && occluderProvider && camera?.position) {
      const ru = rain.material.uniforms;
      const count = occluderProvider(camera.position.x, camera.position.z, ru.uIndoorRects.value, ru.uIndoorAxes.value) || 0;
      ru.uIndoorCount.value = count;
      const su = snow.material.uniforms;
      for (let i = 0; i < 4; i++) {
        su.uIndoorRects.value[i].copy(ru.uIndoorRects.value[i]);
        su.uIndoorAxes.value[i].copy(ru.uIndoorAxes.value[i]);
      }
      su.uIndoorCount.value = count;
    }

    rain.visible = raining;
    if (raining) {
      const u = rain.material.uniforms;
      u.uTime.value = elapsed;
      u.uCenter.value.copy(camera.position);
      u.uSlant.value.set(grade.windX * 0.35, grade.windZ * 0.35);
      u.uColor.value.copy(grade.rainColor);
      u.uOpacity.value = cfg.rain.opacity * grade.rain;
    }

    snow.visible = snowing;
    if (snowing) {
      const u = snow.material.uniforms;
      const wx = Number(grade.windX) || 0;
      const wz = Number(grade.windZ) || 0;
      if (stepDt > 0) {
        // 阵风起伏与轻缓切风，累积至世界空间风移偏移量，避免风向变化时倒流或跳变
        const gust = 1.0 + 0.34 * Math.sin(elapsed * 0.41) + 0.22 * Math.sin(elapsed * 0.17 + 1.9);
        const cross = 0.24 * Math.sin(elapsed * 0.29 + 0.7);
        const driftX = (wx * 3.6 - wz * cross * 1.4) * gust;
        const driftZ = (wz * 3.6 + wx * cross * 1.4) * gust;
        windOffsetX = ((windOffsetX + driftX * stepDt) % windWrapSpan + windWrapSpan) % windWrapSpan;
        windOffsetZ = ((windOffsetZ + driftZ * stepDt) % windWrapSpan + windWrapSpan) % windWrapSpan;
      }
      u.uTime.value = elapsed;
      u.uCenter.value.copy(camera.position);
      u.uWind.value.set(wx, wz);
      u.uWindOffset.value.set(windOffsetX, windOffsetZ);
      u.uColor.value.copy(grade.snowColor || fallbackSnowColor);
      u.uFogColor.value.copy(grade.fogColor || scene?.fog?.color || fallbackFogColor);
      u.uNight.value = Number.isFinite(grade.night) ? grade.night : 0;
      u.uOpacity.value = snowCfg.opacity * snowAmt;
      if (Number.isFinite(grade.pixelRatio) && grade.pixelRatio > 0) {
        u.uPixel.value = grade.pixelRatio;
      }
      const vh = Number.isFinite(grade.viewportHeight) && grade.viewportHeight > 0
        ? grade.viewportHeight
        : (typeof window !== 'undefined' && Number.isFinite(window.innerHeight) && window.innerHeight > 0 ? window.innerHeight : 900);
      u.uViewportH.value = Math.max(480, Math.min(2400, vh));
    }

    const misting = grade.mist > 0.01;
    const drift = 0.02 + grade.wind * 0.16;
    for (let i = 0; i < puffs.length; i++) {
      const p = puffs[i];
      p.sprite.visible = misting;
      if (!misting) continue;
      p.angle += stepDt * drift * p.spin;
      // 推向中远景高空林冠之上，避免近景大尺寸 Sprite 斜切地面草坡形成亮白多边形
      const d = Math.max(36, p.dist + 20) + Math.sin(elapsed * 0.13 + p.phase) * 4.5;
      const halfH = p.size * 0.14;
      const y = camera.position.y + Math.max(4.5, p.height + 4.5) + halfH + Math.sin(elapsed * 0.21 + p.phase) * 0.45;
      p.sprite.position.set(
        camera.position.x + Math.cos(p.angle) * d,
        y,
        camera.position.z + Math.sin(p.angle) * d
      );
      const pulse = 0.4 + 0.6 * Math.sin(elapsed * 0.17 + p.phase) * Math.sin(elapsed * 0.17 + p.phase);
      p.mat.opacity = cfg.mist.opacity * 0.52 * grade.mist * (0.35 + 0.65 * pulse);
      if (scene?.fog?.color) {
        p.mat.color.copy(scene.fog.color).lerp(grade.mistColor, 0.25);
      } else {
        p.mat.color.copy(grade.mistColor);
      }
      p.mat.rotation = Math.sin(elapsed * 0.05 + p.phase) * 0.06;
    }
  }

  return {
    update: update,
    setOccluderProvider: setOccluderProvider,
    rainCount: cfg.rain.count,
    snowCount: snowCfg.count,
    mistCount: cfg.mist.count,
    getStats: function () {
      return {
        rainVisible: rain.visible,
        snowVisible: snow.visible,
        snowOpacity: +snow.material.uniforms.uOpacity.value.toFixed(3),
        snowCount: snowCfg.count,
        elapsed: +elapsed.toFixed(3)
      };
    },
    // 雨、雪与雾的几何、着色器与程序化雾图一并释放
    dispose: function () {
      scene.remove(rain);
      rain.geometry.dispose();
      rain.material.dispose();
      scene.remove(snow);
      snow.geometry.dispose();
      snow.material.dispose();
      for (let i = 0; i < puffs.length; i++) {
        scene.remove(puffs[i].sprite);
        puffs[i].mat.dispose();
      }
      mist.tex.dispose();
      puffs.length = 0;
    }
  };
}
