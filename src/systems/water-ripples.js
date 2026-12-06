import * as THREE from 'three';

/**
 * 水鸭 / 小舟 / 浣衣入水口动态同心涟漪（单 InstancedMesh 1 draw call、零逐帧堆分配、dt <= 0 严格冻结）：
 * - 以解析双调水墨涟漪着色器（清亮天光波脊 + 柔和青碧波谷微影 + 有机角向微扰）绘制 3 重渐展同心细波，
 *   晴昼明澈青绿水面上清晰通透而不生硬发白，暮夜自动随天时柔和转暖金或月银；
 * - 实时追踪：
 *   1) 莲塘游鸭（fauna.animals duck）：随每只活体鸭位置与游速生成动态圆形/微曳尾涟漪；
 *   2) 莲塘浣衣青石水际、浮木采菱盆、山涧入塘口与浅水涉水处：细腻微澜；
 *   3) 武陵溪手撑小舟（riverSkiff）与岸畔系泊乌篷船（boats）：贴合船体朝向的椭圆水线环波（内圈避让干舱底板），
 *      即使轻泊溪心随流微漾亦见柔波外展。
 */

const MAX_RIPPLE_EMITTERS = 36;
const TAU = Math.PI * 2;

const CREST_DAY = new THREE.Color('#EDF7F4');
const CREST_DAWN = new THREE.Color('#F5E6DC');
const CREST_DUSK = new THREE.Color('#F6CFA8');
const CREST_NIGHT = new THREE.Color('#90ACC4');

const TROUGH_DAY = new THREE.Color('#2E6662');
const TROUGH_DAWN = new THREE.Color('#3B6668');
const TROUGH_DUSK = new THREE.Color('#4B4E56');
const TROUGH_NIGHT = new THREE.Color('#142536');

const RIPPLE_VERT = /* glsl */`
attribute vec4 aRippleMeta; // x = speed, y = phase, z = strength, w = innerClear (0..0.45)
varying vec2 vRipUv;
varying vec4 vRipMeta;

void main() {
  vRipUv = uv * 2.0 - 1.0;
  vRipMeta = aRippleMeta;
  vec4 mvPos = vec4(position, 1.0);
  #ifdef USE_INSTANCING
    mvPos = instanceMatrix * mvPos;
  #endif
  mvPos = modelViewMatrix * mvPos;
  gl_Position = projectionMatrix * mvPos;
}
`;

const RIPPLE_FRAG = /* glsl */`
uniform float uRipTime;
uniform float uRipGlobalAlpha;
uniform vec3 uRipCrestColor;
uniform vec3 uRipTroughColor;
varying vec2 vRipUv;
varying vec4 vRipMeta;

void main() {
  float r = length(vRipUv);
  if (r > 1.0) discard;

  float speed = vRipMeta.x;
  float phase = vRipMeta.y;
  float strength = vRipMeta.z;
  float innerClear = vRipMeta.w;

  // 有机水纹微扰，避免机械圆规感
  float ang = atan(vRipUv.y, vRipUv.x);
  float wobble = 0.017 * sin(ang * 4.0 + phase * 6.28318 + uRipTime * 0.85)
               + 0.010 * cos(ang * 7.0 - phase * 9.42478 - uRipTime * 0.60);
  float rw = r + wobble;

  // 船体内舱静水避让遮罩（内圈柔退，涟漪仅沿船舷水线向外扩散）
  float innerMask = innerClear > 0.01
    ? smoothstep(innerClear * 0.82, innerClear + 0.09, r)
    : smoothstep(0.02, 0.11, r);
  float outerMask = smoothstep(1.0, 0.80, r);
  float radialGate = innerMask * outerMask;
  if (radialGate <= 0.002) discard;

  float rStart = max(0.07, innerClear + 0.03);
  float crestAcc = 0.0;
  float troughAcc = 0.0;

  // 3 重错相外展同心细波，随半径渐宽渐柔
  for (int k = 0; k < 3; k++) {
    float p = fract(uRipTime * speed + phase + float(k) * 0.3333333);
    float ease = pow(p, 0.84);
    float rRing = mix(rStart, 0.94, ease);
    float env = smoothstep(0.0, 0.14, p) * pow(max(0.0, 1.0 - p), 1.48);
    float dr = rw - rRing;
    float halfW = mix(0.026, 0.044, p);
    float crest = exp(-(dr * dr) / (halfW * halfW));
    float drTrough = dr + halfW * 1.45;
    float trough = exp(-(drTrough * drTrough) / (halfW * halfW * 1.75));
    crestAcc += crest * env;
    troughAcc += trough * env;
  }

  // 紧贴船舷/鸭身的一道细微贴水微光圈，锚定涉水实体感
  float hugDist = rw - (rStart + 0.02);
  float hugCrest = exp(-(hugDist * hugDist) / (0.030 * 0.030)) * 0.42 * (0.85 + 0.15 * sin(uRipTime * 2.4 + phase * 6.28318));
  crestAcc += hugCrest;

  float total = crestAcc * 0.78 + troughAcc * 0.36;
  float alpha = clamp(total * strength * radialGate * uRipGlobalAlpha, 0.0, 0.66);
  if (alpha <= 0.005) discard;

  float crestMix = clamp(crestAcc / max(crestAcc + troughAcc * 0.72, 0.0001), 0.0, 1.0);
  vec3 col = mix(uRipTroughColor, uRipCrestColor, crestMix);
  gl_FragColor = vec4(col, alpha);
}
`;

function clamp01(v) {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

export function createWaterRipples({
  world,
  field,
  stream,
  fauna,
  pondLife,
  leisureGrove,
  qinHanHomestead,
  riverSkiff,
  boats
} = {}) {
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI / 2);

  const metaArray = new Float32Array(MAX_RIPPLE_EMITTERS * 4);
  const metaAttr = new THREE.InstancedBufferAttribute(metaArray, 4);
  metaAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aRippleMeta', metaAttr);

  const uniforms = {
    uRipTime: { value: 0 },
    uRipGlobalAlpha: { value: 0.74 },
    uRipCrestColor: { value: CREST_DAY.clone() },
    uRipTroughColor: { value: TROUGH_DAY.clone() }
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: RIPPLE_VERT,
    fragmentShader: RIPPLE_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    fog: false
  });
  mat.userData.skyIgnore = true;

  const mesh = new THREE.InstancedMesh(geo, mat, MAX_RIPPLE_EMITTERS);
  mesh.name = 'dynamic-water-ripples';
  mesh.userData.skyIgnore = true;
  mesh.userData.dynamic = true;
  mesh.userData.staticVisibility = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.count = 0;
  mesh.visible = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  // 预提取静态/半静态水畔锚点（零逐帧查找分配）
  const pond = world?.terrain?.pond || null;
  const pondX = pond?.x ?? 68;
  const pondZ = pond?.z ?? -152;
  const pondWaterY = Number.isFinite(pond?.waterY) ? pond.waterY : 0.85;
  const pondR = pond?.waterRadius || pond?.radius || 9.2;
  const waterLevel = world?.terrain?.waterLevel ?? -0.5;

  // 1) 莲塘采菱盆
  const pondTub = pondLife?.layout?.placements?.find((p) => p?.target === 'harvest-tub') || null;

  // 2) 莲塘浣衣石近水入水点（沿浣衣石朝向塘心的水际前移至水面）
  let laundryDip = null;
  const washPlacement = pondLife?.layout?.placements?.find((p) => p?.target === 'laundry-stone') || null;
  if (pond && washPlacement && Number.isFinite(washPlacement.x) && Number.isFinite(washPlacement.z)) {
    const dx = pondX - washPlacement.x;
    const dz = pondZ - washPlacement.z;
    const dist = Math.hypot(dx, dz) || 1;
    const ux = dx / dist;
    const uz = dz / dist;
    // 从洗衣石向塘心探找恰好没入水中的水际处
    let dipX = washPlacement.x + ux * 1.45;
    let dipZ = washPlacement.z + uz * 1.45;
    if (field && typeof field.sample === 'function') {
      for (let d = 0.7; d <= 3.6; d += 0.25) {
        const tx = washPlacement.x + ux * d;
        const tz = washPlacement.z + uz * d;
        if (field.sample(tx, tz) < pondWaterY - 0.04) {
          dipX = tx + ux * 0.45;
          dipZ = tz + uz * 0.45;
          break;
        }
      }
    }
    laundryDip = { x: dipX, z: dipZ };
  }

  // 3) 山涧入莲塘水口
  const brookMouth = leisureGrove?.layout?.brook?.mouth || null;

  // 4) 系泊乌篷船船体列表（直接缓存 Mesh 引用）
  const mooredBoats = [];
  if (boats?.group?.children) {
    for (let i = 0; i < boats.group.children.length; i++) {
      const ch = boats.group.children[i];
      if (ch && ch.isMesh && typeof ch.name === 'string' && ch.name.startsWith('boat-') && ch.name !== 'boat-moorings') {
        mooredBoats.push({ mesh: ch, phase: (i * 0.29 + 0.13) % 1 });
      }
    }
  }

  // 5) 武陵手撑小舟根节缓存
  const skiffRig = riverSkiff?.group?.getObjectByName?.('river-skiff') || riverSkiff?.group?.children?.[0] || null;

  // 6) 鸭群缓存列表（直接复用 fauna.animals 中 kind === 'duck' 引用）
  const ducks = [];
  if (Array.isArray(fauna?.animals)) {
    for (let i = 0; i < fauna.animals.length; i++) {
      const a = fauna.animals[i];
      if (a && a.kind === 'duck') {
        ducks.push({ animal: a, phase: (i * 0.37 + 0.11) % 1 });
      }
    }
  }

  // 预分配临时变换对象（零逐帧 GC）
  const _mat = new THREE.Matrix4();
  const _pos = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const _scl = new THREE.Vector3();

  let enabled = true;
  let disposed = false;
  let simTime = 0;
  let activeCount = 0;
  let pondActive = 0;
  let boatActive = 0;
  let lastSkiffX = NaN;
  let lastSkiffZ = NaN;
  let skiffSpeedSmoothed = 0;

  function pushEmitter(idx, x, y, z, yaw, scaleX, scaleZ, speed, phase, strength, innerClear) {
    if (idx >= MAX_RIPPLE_EMITTERS) return idx;
    _pos.set(x, y, z);
    _euler.set(0, yaw, 0);
    _quat.setFromEuler(_euler);
    _scl.set(scaleX, 1, scaleZ);
    _mat.compose(_pos, _quat, _scl);
    mesh.setMatrixAt(idx, _mat);
    const o = idx * 4;
    metaArray[o] = speed;
    metaArray[o + 1] = phase;
    metaArray[o + 2] = strength;
    metaArray[o + 3] = innerClear;
    return idx + 1;
  }

  function syncSkyPalette(sky) {
    if (!sky) return;
    const live = typeof sky.getAppearanceState === 'function' ? sky.getAppearanceState() : null;
    const app = live || sky.getAppearance?.();
    const timeId = sky.timeId ?? app?.timeId ?? 'day';
    const rain = clamp01(Number.isFinite(sky.rainIntensity) ? sky.rainIntensity : 0);
    const snow = clamp01(Number.isFinite(sky.snowIntensity) ? sky.snowIntensity : 0);

    const hasSmooth = Boolean(
      live &&
      Number.isFinite(live.day) &&
      Number.isFinite(live.dawn) &&
      Number.isFinite(live.dusk) &&
      Number.isFinite(live.night)
    );
    const wDay = hasSmooth ? clamp01(live.day) : (timeId === 'day' ? 1 : 0);
    const wDawn = hasSmooth ? clamp01(live.dawn) : (timeId === 'dawn' ? 1 : 0);
    const wDusk = hasSmooth ? clamp01(live.dusk) : (timeId === 'dusk' ? 1 : 0);
    const wNight = hasSmooth ? clamp01(live.night) : (timeId === 'night' ? 1 : 0);

    uniforms.uRipCrestColor.value.setRGB(
      CREST_DAY.r * wDay + CREST_DAWN.r * wDawn + CREST_DUSK.r * wDusk + CREST_NIGHT.r * wNight,
      CREST_DAY.g * wDay + CREST_DAWN.g * wDawn + CREST_DUSK.g * wDusk + CREST_NIGHT.g * wNight,
      CREST_DAY.b * wDay + CREST_DAWN.b * wDawn + CREST_DUSK.b * wDusk + CREST_NIGHT.b * wNight
    );
    uniforms.uRipTroughColor.value.setRGB(
      TROUGH_DAY.r * wDay + TROUGH_DAWN.r * wDawn + TROUGH_DUSK.r * wDusk + TROUGH_NIGHT.r * wNight,
      TROUGH_DAY.g * wDay + TROUGH_DAWN.g * wDawn + TROUGH_DUSK.g * wDusk + TROUGH_NIGHT.g * wNight,
      TROUGH_DAY.b * wDay + TROUGH_DAWN.b * wDawn + TROUGH_DUSK.b * wDusk + TROUGH_NIGHT.b * wNight
    );

    const timeAlpha = wDay * 0.78 + wDawn * 0.74 + wDusk * 0.76 + wNight * 0.56;
    uniforms.uRipGlobalAlpha.value = timeAlpha * (1 - rain * 0.35) * (1 - snow * 0.65);
  }

  function update(dt, elapsed, sky, portalState) {
    if (disposed || !enabled) {
      mesh.visible = false;
      mesh.count = 0;
      activeCount = 0;
      return;
    }
    if (portalState?.tunnelWedge?.active) {
      mesh.visible = false;
      mesh.count = 0;
      activeCount = 0;
      return;
    }

    const step = (Number.isFinite(dt) && dt > 0) ? Math.min(dt, 0.1) : 0;
    if (step > 0) {
      simTime = (simTime + step) % 4096;
      uniforms.uRipTime.value = simTime;
    }
    syncSkyPalette(sky);

    const interiorVis = pondLife?.group ? pondLife.group.visible !== false : true;
    const exteriorVis = boats?.group ? boats.group.visible !== false : true;
    const timeId = sky?.timeId ?? 'day';
    const rain = clamp01(Number.isFinite(sky?.rainIntensity) ? sky.rainIntensity : 0);

    let writeIdx = 0;
    let pCount = 0;
    let bCount = 0;

    // ---- 内景：莲塘游鸭、采菱盆、浣衣石水际、山涧入塘口、戏水老牛 ----
    if (interiorVis && pond) {
      const ripY = pondWaterY + 0.024;
      for (let i = 0; i < ducks.length; i++) {
        const d = ducks[i];
        const a = d.animal;
        if (!a || !Number.isFinite(a.x) || !Number.isFinite(a.z)) continue;
        const distPond = Math.hypot(a.x - pondX, a.z - pondZ);
        const onPond = Boolean(a.inWater) || distPond < pondR - 0.35;
        if (!onPond) continue;
        const moving = a.mode === 'paddle' || (Number.isFinite(a.gait) && a.gait > 0.18);
        const yaw = Number.isFinite(a.yaw) ? a.yaw : 0;
        // 游动时环心微向身后偏移、呈轻柔曳尾椭圆；静浮时呈细腻同心圆波
        const aft = moving ? 0.16 : 0.04;
        const rx = a.x - Math.sin(yaw) * aft;
        const rz = a.z - Math.cos(yaw) * aft;
        const sx = moving ? 2.25 : 1.95;
        const sz = moving ? 2.65 : 2.05;
        const spd = a.mode === 'paddle' ? 0.72 : (moving ? 0.56 : 0.42);
        const str = a.mode === 'paddle' ? 0.96 : (moving ? 0.84 : 0.74);
        writeIdx = pushEmitter(writeIdx, rx, ripY, rz, yaw, sx, sz, spd, d.phase, str, 0.10);
        pCount++;
      }

      if (pondTub && Number.isFinite(pondTub.x) && Number.isFinite(pondTub.z)) {
        writeIdx = pushEmitter(writeIdx, pondTub.x, ripY, pondTub.z, 0, 2.60, 2.60, 0.30, 0.42, 0.62, 0.30);
        pCount++;
      }

      if (laundryDip) {
        writeIdx = pushEmitter(writeIdx, laundryDip.x, ripY, laundryDip.z, 0, 2.35, 2.35, 0.48, 0.19, 0.78, 0.06);
        pCount++;
      }

      if (brookMouth && Number.isFinite(brookMouth.x) && Number.isFinite(brookMouth.z)) {
        writeIdx = pushEmitter(writeIdx, brookMouth.x, ripY, brookMouth.z, 0, 2.65, 2.65, 0.58, 0.67, 0.74, 0.05);
        pCount++;
      }

      const buf = qinHanHomestead?.layout?.buffalo;
      if (buf && (timeId === 'day' || timeId === 'dawn') && rain < 0.45 &&
          Number.isFinite(buf.x) && Number.isFinite(buf.z) &&
          Math.hypot(buf.x - pondX, buf.z - pondZ) < pondR) {
        writeIdx = pushEmitter(writeIdx, buf.x, ripY, buf.z, 0, 3.85, 3.85, 0.25, 0.83, 0.66, 0.24);
        pCount++;
      }
    }

    // ---- 外景：武陵溪手撑小舟与岸畔系泊乌篷船 ----
    if (exteriorVis) {
      // 1) 武陵溪手撑小舟（局部 +Z 为船首，长 4.6m × 宽 1.24m）
      if (skiffRig && skiffRig.visible !== false && riverSkiff?.group?.visible !== false) {
        const sx = skiffRig.position.x;
        const sz = skiffRig.position.z;
        const yaw = skiffRig.rotation.y || 0;
        if (Number.isFinite(sx) && Number.isFinite(sz)) {
          if (step > 1e-4 && Number.isFinite(lastSkiffX)) {
            const instSpd = Math.hypot(sx - lastSkiffX, sz - lastSkiffZ) / step;
            skiffSpeedSmoothed += (instSpd - skiffSpeedSmoothed) * Math.min(1, step * 5);
          }
          lastSkiffX = sx;
          lastSkiffZ = sz;

          const baseWy = Number.isFinite(skiffRig.position.y)
            ? Math.max(waterLevel, skiffRig.position.y - 0.03)
            : (stream?.surfaceY ? stream.surfaceY(0.45, Number.isFinite(elapsed) ? elapsed : simTime) : waterLevel);
          const ripY = baseWy + 0.032;
          const moveBoost = clamp01(skiffSpeedSmoothed / 3.5);
          const hullW = 3.65 + moveBoost * 0.95;
          const hullL = 7.35 + moveBoost * 1.45;
          const spd = 0.36 + moveBoost * 0.34;
          const str = 0.86 + moveBoost * 0.14;
          // 船身环绕椭圆水线涟漪（内圈 0.35 避让干船舱，沿船舷向外轻展 3 重水波）
          writeIdx = pushEmitter(writeIdx, sx, ripY, sz, yaw, hullW, hullL, spd, 0.08, str, 0.35);
          bCount++;

          // 行舟滑水时在船尾偏后 2.15m 水面叠生细柔尾波；静泊时仅留纯粹完整的环船同心波
          if (skiffSpeedSmoothed > 0.30) {
            const sternX = sx - Math.sin(yaw) * 2.15;
            const sternZ = sz - Math.cos(yaw) * 2.15;
            const wakeStr = clamp01((skiffSpeedSmoothed - 0.30) / 1.2) * (0.72 + moveBoost * 0.20);
            writeIdx = pushEmitter(writeIdx, sternX, ripY, sternZ, yaw, 2.35 + moveBoost * 0.75, 2.75 + moveBoost * 0.95, 0.50 + moveBoost * 0.25, 0.54, wakeStr, 0.08);
            bCount++;
          }
        }
      }

      // 2) 岸畔系泊乌篷船（boats.js 中局部 X 为船长，Z 为船宽）
      for (let i = 0; i < mooredBoats.length; i++) {
        const mb = mooredBoats[i];
        const bMesh = mb.mesh;
        if (!bMesh || !bMesh.visible) continue;
        const bx = bMesh.position.x;
        const bz = bMesh.position.z;
        const by = Math.max(waterLevel, bMesh.position.y) + 0.028;
        const yaw = bMesh.rotation.y || 0;
        writeIdx = pushEmitter(writeIdx, bx, by, bz, yaw, 6.80, 3.45, 0.31, mb.phase, 0.78, 0.35);
        bCount++;
      }
    }

    activeCount = writeIdx;
    pondActive = pCount;
    boatActive = bCount;
    mesh.count = writeIdx;
    mesh.visible = writeIdx > 0;
    if (writeIdx > 0) {
      mesh.instanceMatrix.needsUpdate = true;
      metaAttr.needsUpdate = true;
    }
  }

  function setEnabled(flag) {
    enabled = Boolean(flag);
    if (!enabled) {
      mesh.visible = false;
      mesh.count = 0;
    }
  }

  function getStats() {
    return {
      enabled,
      visible: mesh.visible,
      activeCount,
      pondActive,
      boatActive,
      drawCalls: mesh.visible && activeCount > 0 ? 1 : 0,
      triangles: mesh.visible ? activeCount * 2 : 0,
      simTime: +simTime.toFixed(3),
      disposed
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    enabled = false;
    mesh.visible = false;
    mesh.count = 0;
    geo.dispose();
    mat.dispose();
    mesh.removeFromParent();
  }

  return { mesh, setEnabled, update, getStats, dispose };
}
