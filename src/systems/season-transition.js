import * as THREE from 'three';

/**
 * 季节切换 GPU 实时画面水墨宣纸微晕渐融：
 * - 空闲时 0 额外渲染目标、0 额外 draw call、0 CPU 开销。
 * - 切季瞬间通过 renderer.copyFramebufferToTexture 从默认帧缓冲捕获 sRGB 旧季画面
 *   （复用现有已编译着色器与 MSAA，零重编译、零色空间漂移）。
 * - 过渡期间（默认 1.3s S 曲线）用 3×3 相机旋转重投影锁定旧季空间方位，
 *   转动视角不产生贴图式滑移重影，并以柔和宣纸水墨晕染边缘过渡到实时新季画面。
 */

const OVERLAY_VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const OVERLAY_FRAG = /* glsl */`
uniform sampler2D uPrevTex;
uniform float uProgress;
uniform float uSpread;
uniform float uSeed;
uniform float uAspect;
uniform mat3 uDeltaRot;
uniform vec2 uCurrTan;
uniform vec2 uPrevTan;
uniform vec4 uEdgeFeather;
uniform vec3 uVeilColor;
uniform float uVeilStrength;
varying vec2 vUv;

float stHash(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.53);
  return fract(p.x * p.y);
}

float stNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = stHash(i);
  float b = stHash(i + vec2(1.0, 0.0));
  float c = stHash(i + vec2(0.0, 1.0));
  float d = stHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float stFbm(vec2 p) {
  float v = 0.0;
  v += 0.56 * stNoise(p);
  v += 0.29 * stNoise(p * 2.07 + vec2(4.1, 1.9));
  v += 0.15 * stNoise(p * 4.21 + vec2(9.3, 6.7));
  return v;
}

void main() {
  if (uProgress >= 1.0) discard;

  // 相机旋转重投影：将当前屏幕像素视线旋回旧季捕获帧的视角，转头不产生拖影
  vec2 ndc = vUv * 2.0 - 1.0;
  vec3 rayCurr = vec3(ndc.x * uCurrTan.x, ndc.y * uCurrTan.y, -1.0);
  vec3 rayPrev = uDeltaRot * rayCurr;
  float validZ = step(0.05, -rayPrev.z);
  vec2 prevNdc = (rayPrev.xy / max(0.05, -rayPrev.z)) / max(uPrevTan, vec2(0.001));
  vec2 prevUv = prevNdc * 0.5 + 0.5;
  // 仅对因视角转动而真正越出旧帧边界的对应侧做柔化，静止或未越界侧严格保持 1.0，杜绝四周先变的画框感
  float inL = uEdgeFeather.x > 0.0001 ? smoothstep(0.0, uEdgeFeather.x, prevUv.x) : step(-0.001, prevUv.x);
  float inB = uEdgeFeather.y > 0.0001 ? smoothstep(0.0, uEdgeFeather.y, prevUv.y) : step(-0.001, prevUv.y);
  float inR = uEdgeFeather.z > 0.0001 ? smoothstep(0.0, uEdgeFeather.z, 1.0 - prevUv.x) : step(-0.001, 1.0 - prevUv.x);
  float inT = uEdgeFeather.w > 0.0001 ? smoothstep(0.0, uEdgeFeather.w, 1.0 - prevUv.y) : step(-0.001, 1.0 - prevUv.y);
  float inBounds = validZ * inL * inB * inR * inT;
  if (inBounds <= 0.001) discard;

  vec3 oldCol = texture2D(uPrevTex, clamp(prevUv, vec2(0.0005), vec2(0.9995))).rgb;

  // 宣纸微晕有机扩散场（均匀柔和晕开，严格落在 [0, 1]，确保 progress=0 全幅旧季、progress=1 全幅新季）
  vec2 paperP = vec2(vUv.x * uAspect, vUv.y) * 2.6 + vec2(uSeed * 1.73, uSeed * 0.91);
  vec2 warp = vec2(stNoise(paperP * 0.72 + 2.3), stNoise(paperP * 0.72 + 7.9)) - 0.5;
  float wash = stFbm(paperP + warp * 0.85);
  float paperGrain = stNoise(vec2(vUv.x * uAspect * 34.0, vUv.y * 42.0) + uSeed * 3.1);
  float field = clamp(wash * 0.90 + paperGrain * 0.10, 0.0, 1.0);

  float t = clamp(uProgress * (1.0 + uSpread) - field * uSpread, 0.0, 1.0);
  float reveal = t * t * (3.0 - 2.0 * t);

  // 晕染交界带一缕极轻的宣纸水色呼吸，起止两端严格归零
  float band = 4.0 * reveal * (1.0 - reveal);
  float wOld = (1.0 - reveal) * inBounds;
  float wVeil = band * uVeilStrength * inBounds;
  float alpha = clamp(wOld + wVeil, 0.0, 1.0);
  if (alpha < 0.002) discard;

  vec3 outRgb = (oldCol * wOld + uVeilColor * wVeil) / alpha;
  gl_FragColor = vec4(outRgb, alpha);
}
`;

// 四季宣纸微晕色（直接为显示 sRGB 通道值，与帧缓冲像素同空间混合，零色差）
const SEASON_VEIL_SRGB = Object.freeze({
  spring: [0.965, 0.902, 0.886],
  summer: [0.875, 0.925, 0.906],
  autumn: [0.945, 0.890, 0.796],
  winter: [0.914, 0.937, 0.949]
});
const NIGHT_VEIL_SRGB = Object.freeze([0.169, 0.231, 0.294]);

function clamp01(v) {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function easeInOut(t) {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

function computeCameraTan(camera, out) {
  const fovRad = THREE.MathUtils.degToRad(Number.isFinite(camera?.fov) ? camera.fov : 62);
  const aspect = Number.isFinite(camera?.aspect) && camera.aspect > 0.05 ? camera.aspect : 16 / 9;
  const tanY = Math.tan(fovRad * 0.5);
  out.set(tanY * aspect, tanY);
  return aspect;
}

export function createSeasonTransition(options = {}) {
  const durationSec = Number.isFinite(options.durationSec) && options.durationSec > 0.1
    ? options.durationSec
    : 1.3;
  const spread = Number.isFinite(options.spread) ? Math.max(0.05, Math.min(0.6, options.spread)) : 0.26;
  const veilStrength = Number.isFinite(options.veilStrength) ? Math.max(0, Math.min(0.18, options.veilStrength)) : 0.05;
  const win = options.win !== undefined ? options.win : (typeof window !== 'undefined' ? window : null);
  const isReducedMotion = typeof options.isReducedMotion === 'function' ? options.isReducedMotion : null;

  let overlayScene = null;
  let overlayCamera = null;
  let overlayGeo = null;
  let overlayMat = null;
  let snapshotTex = null;
  let texW = 0;
  let texH = 0;

  let active = false;
  let disposed = false;
  let elapsed = 0;
  let progress = 1;
  let captureCount = 0;
  let seed = 0.37;

  const capturedQuat = new THREE.Quaternion();
  const capturedInvQuat = new THREE.Quaternion();
  const capturedPos = new THREE.Vector3();
  const deltaQuat = new THREE.Quaternion();
  const deltaMat4 = new THREE.Matrix4();
  const deltaMat3 = new THREE.Matrix3();
  const prevTan = new THREE.Vector2(1, 0.6);
  const currTan = new THREE.Vector2(1, 0.6);
  const bufSize = new THREE.Vector2();
  const _cornerRay = new THREE.Vector3();
  const _corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];

  function prefersReducedMotion() {
    if (isReducedMotion) {
      try { if (isReducedMotion()) return true; } catch (_) {}
    }
    try {
      return Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    } catch (_) {
      return false;
    }
  }

  function ensureOverlay() {
    if (overlayScene) return;
    overlayScene = new THREE.Scene();
    overlayCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    overlayGeo = new THREE.PlaneGeometry(2, 2);
    overlayMat = new THREE.ShaderMaterial({
      uniforms: {
        uPrevTex: { value: null },
        uProgress: { value: 1 },
        uSpread: { value: spread },
        uSeed: { value: seed },
        uAspect: { value: 16 / 9 },
        uDeltaRot: { value: new THREE.Matrix3() },
        uCurrTan: { value: new THREE.Vector2(1, 0.6) },
        uPrevTan: { value: new THREE.Vector2(1, 0.6) },
        uEdgeFeather: { value: new THREE.Vector4(0, 0, 0, 0) },
        uVeilColor: { value: new THREE.Color().setRGB(0.945, 0.890, 0.796) },
        uVeilStrength: { value: veilStrength }
      },
      vertexShader: OVERLAY_VERT,
      fragmentShader: OVERLAY_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      fog: false,
      toneMapped: false
    });
    const quad = new THREE.Mesh(overlayGeo, overlayMat);
    quad.name = 'season-transition-quad';
    quad.frustumCulled = false;
    overlayScene.add(quad);
  }

  function ensureTexture(w, h) {
    if (snapshotTex && texW === w && texH === h) return snapshotTex;
    if (snapshotTex) {
      snapshotTex.dispose();
      snapshotTex = null;
    }
    snapshotTex = new THREE.FramebufferTexture(w, h);
    snapshotTex.minFilter = THREE.LinearFilter;
    snapshotTex.magFilter = THREE.LinearFilter;
    snapshotTex.wrapS = THREE.ClampToEdgeWrapping;
    snapshotTex.wrapT = THREE.ClampToEdgeWrapping;
    snapshotTex.generateMipmaps = false;
    texW = w;
    texH = h;
    if (overlayMat) overlayMat.uniforms.uPrevTex.value = snapshotTex;
    return snapshotTex;
  }

  function setVeilColor(seasonId, nightAmt) {
    if (!overlayMat) return;
    const base = SEASON_VEIL_SRGB[seasonId] || SEASON_VEIL_SRGB.spring;
    const n = clamp01(Number.isFinite(nightAmt) ? nightAmt : 0) * 0.85;
    overlayMat.uniforms.uVeilColor.value.setRGB(
      base[0] + (NIGHT_VEIL_SRGB[0] - base[0]) * n,
      base[1] + (NIGHT_VEIL_SRGB[1] - base[1]) * n,
      base[2] + (NIGHT_VEIL_SRGB[2] - base[2]) * n
    );
  }

  function syncReprojection(camera) {
    if (!overlayMat) return;
    const aspect = computeCameraTan(camera, currTan);
    overlayMat.uniforms.uCurrTan.value.copy(currTan);
    overlayMat.uniforms.uPrevTan.value.copy(prevTan);
    overlayMat.uniforms.uAspect.value = aspect;
    if (camera?.quaternion) {
      deltaQuat.copy(capturedInvQuat).multiply(camera.quaternion);
      deltaMat4.makeRotationFromQuaternion(deltaQuat);
      deltaMat3.setFromMatrix4(deltaMat4);
      overlayMat.uniforms.uDeltaRot.value.copy(deltaMat3);
    } else {
      deltaMat3.identity();
      overlayMat.uniforms.uDeltaRot.value.identity();
    }

    // 检查当前屏幕四角重投影回旧帧的 UV 越界量，仅对真正越界的边缘施加柔化
    let minU = 1, maxU = 0, minV = 1, maxV = 0;
    const invPrevX = 1 / Math.max(0.001, prevTan.x);
    const invPrevY = 1 / Math.max(0.001, prevTan.y);
    for (let i = 0; i < 4; i++) {
      _cornerRay.set(_corners[i][0] * currTan.x, _corners[i][1] * currTan.y, -1).applyMatrix3(deltaMat3);
      const nz = Math.max(0.05, -_cornerRay.z);
      const u = (_cornerRay.x / nz) * invPrevX * 0.5 + 0.5;
      const v = (_cornerRay.y / nz) * invPrevY * 0.5 + 0.5;
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    const fL = minU < -0.002 ? Math.min(0.045, -minU * 0.85) : 0;
    const fB = minV < -0.002 ? Math.min(0.045, -minV * 0.85) : 0;
    const fR = maxU > 1.002 ? Math.min(0.045, (maxU - 1) * 0.85) : 0;
    const fT = maxV > 1.002 ? Math.min(0.045, (maxV - 1) * 0.85) : 0;
    overlayMat.uniforms.uEdgeFeather.value.set(fL, fB, fR, fT);
  }

  function drawOverlayPass(renderer, camera) {
    if (!overlayScene || !overlayMat || !snapshotTex) return false;
    syncReprojection(camera);
    overlayMat.uniforms.uProgress.value = progress;
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    try {
      renderer.render(overlayScene, overlayCamera);
    } finally {
      renderer.autoClear = prevAutoClear;
    }
    return true;
  }

  function prewarm(renderer) {
    if (disposed || !renderer || typeof renderer.compile !== 'function') return false;
    ensureOverlay();
    try {
      renderer.compile(overlayScene, overlayCamera);
      return true;
    } catch (_) {
      return false;
    }
  }

  function capture(renderer, camera, renderScene, meta = {}) {
    if (disposed || prefersReducedMotion()) return false;
    if (
      !renderer ||
      typeof renderer.copyFramebufferToTexture !== 'function' ||
      typeof renderer.getDrawingBufferSize !== 'function' ||
      typeof renderScene !== 'function'
    ) {
      return false;
    }
    renderer.getDrawingBufferSize(bufSize);
    const w = Math.floor(bufSize.x);
    const h = Math.floor(bufSize.y);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w < 2 || h < 2) return false;

    ensureOverlay();
    const wasActive = active && snapshotTex !== null;
    try {
      // 渲染当前旧季实时画面；若上一段切季尚未结束，先叠合当前过渡帧以保证连按 K 无跳变
      renderScene();
      if (wasActive) {
        drawOverlayPass(renderer, camera);
      }
      const tex = ensureTexture(w, h);
      renderer.copyFramebufferToTexture(tex);
    } catch (_) {
      active = false;
      return false;
    }

    if (camera?.quaternion) {
      capturedQuat.copy(camera.quaternion);
      capturedInvQuat.copy(capturedQuat).invert();
    } else {
      capturedQuat.identity();
      capturedInvQuat.identity();
    }
    if (camera?.position) capturedPos.copy(camera.position);
    else capturedPos.set(0, 0, 0);
    computeCameraTan(camera, prevTan);

    seed = (seed + 1.6180339) % 23.0;
    overlayMat.uniforms.uSeed.value = seed;
    overlayMat.uniforms.uPrevTex.value = snapshotTex;
    setVeilColor(meta.nextSeason, meta.night);

    active = true;
    elapsed = 0;
    progress = 0;
    overlayMat.uniforms.uProgress.value = 0;
    captureCount++;
    return true;
  }

  function releaseSnapshotTexture() {
    if (snapshotTex) {
      snapshotTex.dispose();
      snapshotTex = null;
      texW = 0;
      texH = 0;
      if (overlayMat) overlayMat.uniforms.uPrevTex.value = null;
    }
  }

  function update(dt, camera) {
    if (!active || disposed || !Number.isFinite(dt) || dt <= 0) return active;
    const step = Math.min(0.1, dt);
    let speedMul = 1;
    if (camera?.position) {
      const moved = camera.position.distanceTo(capturedPos);
      if (moved > 1.2) {
        speedMul = 1 + Math.min(0.38, (moved - 1.2) * 0.14);
      }
    }
    elapsed += step * speedMul;
    const rawT = clamp01(elapsed / durationSec);
    progress = easeInOut(rawT);
    if (overlayMat) overlayMat.uniforms.uProgress.value = progress;
    if (rawT >= 1) {
      active = false;
      progress = 1;
      releaseSnapshotTexture();
    }
    return active;
  }

  function renderOverlay(renderer, camera) {
    if (!active || disposed || !renderer || !snapshotTex) return false;
    return drawOverlayPass(renderer, camera);
  }

  function cancel() {
    active = false;
    progress = 1;
    if (overlayMat) overlayMat.uniforms.uProgress.value = 1;
    releaseSnapshotTexture();
  }

  function getStats() {
    return {
      active,
      progress: +progress.toFixed(4),
      durationSec,
      captureCount,
      width: texW,
      height: texH,
      disposed
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    active = false;
    if (snapshotTex) {
      snapshotTex.dispose();
      snapshotTex = null;
    }
    if (overlayGeo) {
      overlayGeo.dispose();
      overlayGeo = null;
    }
    if (overlayMat) {
      overlayMat.dispose();
      overlayMat = null;
    }
    overlayScene = null;
    overlayCamera = null;
    texW = 0;
    texH = 0;
  }

  return {
    get active() { return active; },
    prewarm,
    capture,
    update,
    renderOverlay,
    cancel,
    getStats,
    dispose
  };
}
