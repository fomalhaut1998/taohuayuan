import * as THREE from 'three';

/**
 * 轻量选择性 HDR 泛光（仅「清雅 / high」画质开启，均衡/省电档零开销）：
 * - 原生 Three.js WebGLRenderTarget（HalfFloat + WebGL2 4x MSAA）+ 全屏单三角形着色器，
 *   不引入 EffectComposer / SSAOPass / SSRPass。
 * - 1/4 分辨率抗闪烁亮部提取（Karis 加权 4-tap + 软膝阈值）→ 1/4 紧晕 + 1/8 宽晕双层分离高斯模糊
 *   → 最终线性合成 + 洞口「豁然开朗」暖光雾纱 + 轻卷轴暗角 + 原生 ACESFilmic Tone Mapping & sRGB 转换。
 * - 零逐帧堆分配，零额外场景几何或材质改写。
 */

const FULLSCREEN_VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const EXTRACT_FRAG = /* glsl */`
uniform sampler2D uSceneTex;
uniform vec2 uTexel;
uniform float uThreshold;
uniform float uKnee;
varying vec2 vUv;

vec3 karisSample(vec2 uv) {
  vec3 c = max(texture2D(uSceneTex, uv).rgb, vec3(0.0));
  return c;
}

float lumaWeight(vec3 c) {
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return 1.0 / (1.0 + l * 0.45);
}

void main() {
  vec2 d = uTexel * 0.5;
  vec3 c0 = karisSample(vUv + vec2(-d.x, -d.y));
  vec3 c1 = karisSample(vUv + vec2( d.x, -d.y));
  vec3 c2 = karisSample(vUv + vec2(-d.x,  d.y));
  vec3 c3 = karisSample(vUv + vec2( d.x,  d.y));
  float w0 = lumaWeight(c0);
  float w1 = lumaWeight(c1);
  float w2 = lumaWeight(c2);
  float w3 = lumaWeight(c3);
  vec3 col = (c0 * w0 + c1 * w1 + c2 * w2 + c3 * w3) / max(w0 + w1 + w2 + w3, 0.0001);

  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float maxC = max(col.r, max(col.g, col.b));
  float br = mix(luma, maxC, 0.42);

  float soft = br - uThreshold + uKnee;
  soft = clamp(soft, 0.0, 2.0 * uKnee);
  soft = soft * soft / max(4.0 * uKnee, 0.0001);
  float contrib = max(soft, br - uThreshold) / max(br, 0.0001);

  vec3 extracted = col * contrib;
  // 温和压缩极端尖峰能量，防止细小水花或灯芯闪烁成块
  float peak = max(extracted.r, max(extracted.g, extracted.b));
  extracted /= (1.0 + peak * 0.22);
  gl_FragColor = vec4(extracted, 1.0);
}
`;

const BLUR_FRAG = /* glsl */`
uniform sampler2D uTex;
uniform vec2 uStep;
varying vec2 vUv;

void main() {
  vec3 sum = texture2D(uTex, vUv).rgb * 0.22702703;
  vec2 o1 = uStep * 1.38461538;
  vec2 o2 = uStep * 3.23076923;
  sum += (texture2D(uTex, vUv + o1).rgb + texture2D(uTex, vUv - o1).rgb) * 0.31621622;
  sum += (texture2D(uTex, vUv + o2).rgb + texture2D(uTex, vUv - o2).rgb) * 0.07027027;
  gl_FragColor = vec4(sum, 1.0);
}
`;

const COMPOSITE_FRAG = /* glsl */`
uniform sampler2D uSceneTex;
uniform sampler2D uBloomTight;
uniform sampler2D uBloomWide;
uniform float uStrength;
uniform float uVignette;
uniform float uEmergenceVeil;
uniform vec3 uEmergenceTint;
varying vec2 vUv;

void main() {
  vec3 sceneCol = max(texture2D(uSceneTex, vUv).rgb, vec3(0.0));
  vec3 tight = texture2D(uBloomTight, vUv).rgb;
  vec3 wide = texture2D(uBloomWide, vUv).rgb;
  vec3 bloom = (tight * 0.56 + wide * 0.68) * uStrength;

  vec3 col = sceneCol + bloom;

  // 出洞「豁然开朗」一瞬的暖金曦光纱：仅轻柔晕染上方天光与高光，绝不泛白暗部阴影
  if (uEmergenceVeil > 0.001) {
    float skyBias = 0.25 + 0.75 * smoothstep(0.18, 0.96, vUv.y);
    float rad = length((vUv - vec2(0.5, 0.56)) * vec2(1.05, 1.0));
    float wash = (1.0 - smoothstep(0.15, 1.05, rad) * 0.35) * skyBias;
    col += uEmergenceTint * (uEmergenceVeil * 0.075 * wash);
  }

  // 极淡的画卷四周呼吸压角（保持中心明朗，不发灰）
  vec2 vc = (vUv - 0.5) * vec2(1.10, 1.0);
  float vig = 1.0 - smoothstep(0.50, 1.08, length(vc)) * uVignette;
  col *= vig;

  gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function clamp01(v) {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function createFullscreenTriangleGeometry() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    -1, -1, 0,
     3, -1, 0,
    -1,  3, 0
  ]), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([
    0, 0,
    2, 0,
    0, 2
  ]), 2));
  return geo;
}

function checkFloatRtSupport(renderer) {
  if (!renderer || typeof renderer.setRenderTarget !== 'function' || typeof renderer.getDrawingBufferSize !== 'function') {
    return { supported: false, isWebGL2: false, samples: 0 };
  }
  const caps = renderer.capabilities;
  const isWebGL2 = Boolean(caps && caps.isWebGL2);
  const ext = renderer.extensions;
  const hasHalfFloatRt = isWebGL2
    ? Boolean(!ext || ext.has?.('EXT_color_buffer_float') || ext.has?.('EXT_color_buffer_half_float'))
    : Boolean(ext && ext.has?.('EXT_color_buffer_half_float'));
  // WebGL2 允许硬件 MSAA RenderTarget；取 min(2, maxSamples) 在 HalfFloat 上将 MSAA 带宽减半同时保持边缘柔顺
  const maxSamples = Number.isFinite(caps?.maxSamples) ? caps.maxSamples : (isWebGL2 ? 2 : 0);
  const samples = isWebGL2 ? Math.min(2, Math.max(0, maxSamples)) : 0;
  return { supported: hasHalfFloatRt, isWebGL2, samples };
}

export function createInkBloom(renderer, options = {}) {
  let enabled = Boolean(options.enabled);
  let disposed = false;
  let inFrame = false;
  let prevTarget = null;
  let prevAutoClear = true;
  let renderCount = 0;

  const capsInfo = checkFloatRtSupport(renderer);
  const supported = capsInfo.supported;

  let curW = 0;
  let curH = 0;
  let sceneRT = null;
  let brightRT = null;
  let blurHRT = null;
  let wideART = null;
  let wideBRT = null;

  let triGeo = null;
  let passCam = null;
  let extractScene = null;
  let blurScene = null;
  let compositeScene = null;
  let extractMat = null;
  let blurMat = null;
  let compositeMat = null;

  const bufSize = new THREE.Vector2();
  const mood = {
    threshold: 0.90,
    knee: 0.28,
    strength: 0.36,
    vignette: 0.08,
    emergenceVeil: 0,
    emergenceTint: new THREE.Color(1.06, 0.91, 0.72)
  };

  function ensurePipeline() {
    if (triGeo || !supported) return;
    triGeo = createFullscreenTriangleGeometry();
    passCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    extractMat = new THREE.ShaderMaterial({
      uniforms: {
        uSceneTex: { value: null },
        uTexel: { value: new THREE.Vector2(1 / 512, 1 / 512) },
        uThreshold: { value: mood.threshold },
        uKnee: { value: mood.knee }
      },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: EXTRACT_FRAG,
      depthTest: false,
      depthWrite: false,
      fog: false,
      toneMapped: false
    });
    const extractMesh = new THREE.Mesh(triGeo, extractMat);
    extractMesh.frustumCulled = false;
    extractScene = new THREE.Scene();
    extractScene.add(extractMesh);

    blurMat = new THREE.ShaderMaterial({
      uniforms: {
        uTex: { value: null },
        uStep: { value: new THREE.Vector2(1 / 256, 0) }
      },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLUR_FRAG,
      depthTest: false,
      depthWrite: false,
      fog: false,
      toneMapped: false
    });
    const blurMesh = new THREE.Mesh(triGeo, blurMat);
    blurMesh.frustumCulled = false;
    blurScene = new THREE.Scene();
    blurScene.add(blurMesh);

    compositeMat = new THREE.ShaderMaterial({
      uniforms: {
        uSceneTex: { value: null },
        uBloomTight: { value: null },
        uBloomWide: { value: null },
        uStrength: { value: mood.strength },
        uVignette: { value: mood.vignette },
        uEmergenceVeil: { value: mood.emergenceVeil },
        uEmergenceTint: { value: mood.emergenceTint }
      },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: COMPOSITE_FRAG,
      depthTest: false,
      depthWrite: false,
      fog: false,
      toneMapped: true
    });
    const compositeMesh = new THREE.Mesh(triGeo, compositeMat);
    compositeMesh.frustumCulled = false;
    compositeScene = new THREE.Scene();
    compositeScene.add(compositeMesh);
  }

  function makeRT(w, h, withDepth, samples) {
    const rt = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: withDepth,
      stencilBuffer: false,
      generateMipmaps: false,
      samples: samples || 0
    });
    rt.texture.colorSpace = THREE.LinearSRGBColorSpace;
    rt.texture.wrapS = THREE.ClampToEdgeWrapping;
    rt.texture.wrapT = THREE.ClampToEdgeWrapping;
    return rt;
  }

  function disposeTargets() {
    sceneRT?.dispose();
    brightRT?.dispose();
    blurHRT?.dispose();
    wideART?.dispose();
    wideBRT?.dispose();
    sceneRT = brightRT = blurHRT = wideART = wideBRT = null;
    curW = 0;
    curH = 0;
  }

  function syncSize(w, h) {
    if (w < 2 || h < 2) return false;
    if (sceneRT && curW === w && curH === h) return true;
    const qW = Math.max(2, w >> 2);
    const qH = Math.max(2, h >> 2);
    const eW = Math.max(2, w >> 3);
    const eH = Math.max(2, h >> 3);
    if (!sceneRT) {
      sceneRT = makeRT(w, h, true, capsInfo.samples);
      brightRT = makeRT(qW, qH, false, 0);
      blurHRT = makeRT(qW, qH, false, 0);
      wideART = makeRT(eW, eH, false, 0);
      wideBRT = makeRT(eW, eH, false, 0);
    } else {
      sceneRT.setSize(w, h);
      brightRT.setSize(qW, qH);
      blurHRT.setSize(qW, qH);
      wideART.setSize(eW, eH);
      wideBRT.setSize(eW, eH);
    }
    curW = w;
    curH = h;
    return true;
  }

  function setEnabled(flag) {
    const next = Boolean(flag);
    if (enabled === next) return;
    enabled = next;
    // 切回均衡 / 省电档时立刻释放显存目标，保持零常驻内存
    if (!enabled && !inFrame) {
      disposeTargets();
    }
  }

  function setMood(state = {}) {
    const dayW = Number.isFinite(state.day) ? clamp01(state.day) : 1;
    const dawnW = Number.isFinite(state.dawn) ? clamp01(state.dawn) : 0;
    const duskW = Number.isFinite(state.dusk) ? clamp01(state.dusk) : 0;
    const nightW = Number.isFinite(state.night) ? clamp01(state.night) : 0;
    const rainW = Number.isFinite(state.rain) ? clamp01(state.rain) : 0;
    const caveI = Number.isFinite(state.caveIntensity) ? clamp01(state.caveIntensity) : 0;
    const emergeV = Number.isFinite(state.emergenceVeil) ? clamp01(state.emergenceVeil) : 0;

    const twW = clamp01(dawnW + duskW);
    const sum = Math.max(0.001, dayW + twW + nightW);
    const nDay = dayW / sum;
    const nTw = twW / sum;
    const nNight = nightW / sum;

    // 选择性阈值：晴昼高阈值仅轻柔晕染日轮/水光/洞口；晨暮柔和留韵；月夜精准点亮灯火与窗棂
    let threshold = 0.96 * nDay + 0.72 * nTw + 0.36 * nNight;
    let knee = 0.24 * nDay + 0.22 * nTw + 0.18 * nNight;
    let strength = (0.24 * nDay + 0.40 * nTw + 0.72 * nNight) * (1 - rainW * 0.22);

    // 洞内望洞口或出洞「豁然开朗」时进一步降低阈值并加强柔光晕染
    const caveBoost = Math.max(caveI, emergeV);
    if (caveBoost > 0.001) {
      threshold = threshold + (0.50 - threshold) * (caveBoost * 0.68);
      strength += caveI * 0.34 + emergeV * 0.76;
    }

    mood.threshold = threshold;
    mood.knee = knee;
    mood.strength = strength;
    mood.vignette = 0.035 + 0.020 * nTw + 0.035 * nNight + 0.045 * caveI * (1 - emergeV);
    mood.emergenceVeil = emergeV;
    if (nNight > 0.55) {
      mood.emergenceTint.setRGB(0.68, 0.80, 1.02);
    } else if (duskW > 0.35) {
      mood.emergenceTint.setRGB(1.12, 0.78, 0.52);
    } else {
      mood.emergenceTint.setRGB(1.06, 0.92, 0.74);
    }

    if (extractMat) {
      extractMat.uniforms.uThreshold.value = mood.threshold;
      extractMat.uniforms.uKnee.value = mood.knee;
    }
    if (compositeMat) {
      compositeMat.uniforms.uStrength.value = mood.strength;
      compositeMat.uniforms.uVignette.value = mood.vignette;
      compositeMat.uniforms.uEmergenceVeil.value = mood.emergenceVeil;
    }
  }

  function prewarm(targetRenderer = renderer) {
    if (disposed || !supported || !targetRenderer || typeof targetRenderer.compile !== 'function') return false;
    ensurePipeline();
    try {
      targetRenderer.compile(extractScene, passCam);
      targetRenderer.compile(blurScene, passCam);
      targetRenderer.compile(compositeScene, passCam);
      return true;
    } catch (_) {
      return false;
    }
  }

  function beginFrame(targetRenderer = renderer) {
    if (disposed || !enabled || !supported || inFrame || !targetRenderer) return false;
    const currentRT = targetRenderer.getRenderTarget?.() ?? null;
    if (currentRT !== null) return false;

    targetRenderer.getDrawingBufferSize(bufSize);
    const w = Math.floor(bufSize.x);
    const h = Math.floor(bufSize.y);
    if (w < 2 || h < 2) return false;

    ensurePipeline();
    if (!syncSize(w, h)) return false;

    prevTarget = currentRT;
    prevAutoClear = targetRenderer.autoClear;
    inFrame = true;
    targetRenderer.setRenderTarget(sceneRT);
    return true;
  }

  function endFrame(targetRenderer = renderer, skipComposite = false) {
    if (!inFrame || !targetRenderer) return false;
    inFrame = false;

    try {
      if (skipComposite || disposed || !sceneRT) {
        targetRenderer.setRenderTarget(prevTarget);
        targetRenderer.autoClear = prevAutoClear;
        return false;
      }

      const infoRender = targetRenderer.info?.render;
      const sceneCalls = infoRender ? infoRender.calls : 0;
      const sceneTris = infoRender ? infoRender.triangles : 0;

      const qW = brightRT.width;
      const qH = brightRT.height;
      const eW = wideART.width;
      const eH = wideART.height;

      targetRenderer.autoClear = false;

      // 1. 1/4 分辨率选择性亮部提取
      extractMat.uniforms.uSceneTex.value = sceneRT.texture;
      extractMat.uniforms.uTexel.value.set(1 / curW, 1 / curH);
      extractMat.uniforms.uThreshold.value = mood.threshold;
      extractMat.uniforms.uKnee.value = mood.knee;
      targetRenderer.setRenderTarget(brightRT);
      targetRenderer.render(extractScene, passCam);

      // 2. 1/4 分辨率紧晕水平 + 垂直高斯模糊
      blurMat.uniforms.uTex.value = brightRT.texture;
      blurMat.uniforms.uStep.value.set(1.15 / qW, 0);
      targetRenderer.setRenderTarget(blurHRT);
      targetRenderer.render(blurScene, passCam);

      blurMat.uniforms.uTex.value = blurHRT.texture;
      blurMat.uniforms.uStep.value.set(0, 1.15 / qH);
      targetRenderer.setRenderTarget(brightRT);
      targetRenderer.render(blurScene, passCam);

      // 3. 1/8 分辨率宽晕水平 + 垂直高斯模糊（电影大气光晕）
      blurMat.uniforms.uTex.value = brightRT.texture;
      blurMat.uniforms.uStep.value.set(1.55 / eW, 0);
      targetRenderer.setRenderTarget(wideART);
      targetRenderer.render(blurScene, passCam);

      blurMat.uniforms.uTex.value = wideART.texture;
      blurMat.uniforms.uStep.value.set(0, 1.55 / eH);
      targetRenderer.setRenderTarget(wideBRT);
      targetRenderer.render(blurScene, passCam);

      // 4. 最终合成到默认帧缓冲（原生 ACESFilmic + Linear->sRGB）
      compositeMat.uniforms.uSceneTex.value = sceneRT.texture;
      compositeMat.uniforms.uBloomTight.value = brightRT.texture;
      compositeMat.uniforms.uBloomWide.value = wideBRT.texture;
      compositeMat.uniforms.uStrength.value = mood.strength;
      compositeMat.uniforms.uVignette.value = mood.vignette;
      compositeMat.uniforms.uEmergenceVeil.value = mood.emergenceVeil;
      targetRenderer.setRenderTarget(prevTarget);
      targetRenderer.render(compositeScene, passCam);

      if (infoRender) {
        infoRender.calls = sceneCalls + 6;
        infoRender.triangles = sceneTris + 6;
      }

      renderCount++;
      return true;
    } finally {
      targetRenderer.setRenderTarget(prevTarget);
      targetRenderer.autoClear = prevAutoClear;
      prevTarget = null;
    }
  }

  function getStats() {
    return {
      enabled,
      supported,
      active: Boolean(enabled && supported && !disposed),
      samples: capsInfo.samples,
      width: curW,
      height: curH,
      threshold: +mood.threshold.toFixed(3),
      strength: +mood.strength.toFixed(3),
      emergenceVeil: +mood.emergenceVeil.toFixed(3),
      renderCount,
      disposed
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    enabled = false;
    disposeTargets();
    triGeo?.dispose();
    extractMat?.dispose();
    blurMat?.dispose();
    compositeMat?.dispose();
    triGeo = extractMat = blurMat = compositeMat = null;
    extractScene = blurScene = compositeScene = passCam = null;
  }

  return {
    get enabled() { return enabled; },
    get supported() { return supported; },
    get active() { return Boolean(enabled && supported && !disposed); },
    setEnabled,
    setMood,
    prewarm,
    beginFrame,
    endFrame,
    getStats,
    dispose
  };
}
