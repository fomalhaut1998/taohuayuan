import * as THREE from 'three';

/**
 * 晨暮林间丁达尔光束（仅晓/暮晴朗时激活；正午、月夜、暴雨、大雪严格隐藏 0 draw call）：
 * - 按内外两域（武陵桃林 exteriorGroup + 桃源谷村林 interiorGroup）各 1 个 InstancedMesh，
 *   配合 portalVisibility 绝不越界渲染。
 * - 每道光柱沿 live sky.sunDir 实时对齐斜射角度，并以「绕日光轴圆柱面朝相机」方式展宽，
 *   任意视角走动均无纸片侧切露馅；双端与两侧高阶高斯羽化，零生硬矩形边界。
 * - 严格遵循 dt = 0 冻结与零逐帧堆分配。
 */

const BEAM_VERT = /* glsl */`
attribute vec4 aBeamMeta; // x = width, y = length, z = phase, w = strength
uniform vec3 uSunDir;
uniform vec3 uCameraPos;
varying vec2 vUv;
varying float vPhase;
varying float vStrength;
varying float vDistFade;

void main() {
  vUv = uv;
  vPhase = aBeamMeta.z;
  vStrength = aBeamMeta.w;

  // 光柱底部锚点取自 instanceMatrix 平移项
  vec3 anchor = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
  vec3 axis = normalize(uSunDir);
  vec3 midPos = anchor + axis * (aBeamMeta.y * 0.5);
  vec3 toCam = uCameraPos - midPos;
  float camDist = length(toCam);
  vec3 viewDir = toCam / max(camDist, 0.001);

  // 圆柱轴向公告板：沿日光方向斜射，横向始终垂直视线，绝无扁平侧边露馅
  vec3 side = cross(axis, viewDir);
  float sideLen = length(side);
  side = sideLen > 0.001 ? side / sideLen : normalize(cross(axis, vec3(0.0, 1.0, 0.0)));
  // 正对光束轴线时柔和消隐，防窄角透视捏尖
  float angleFade = smoothstep(0.06, 0.26, sideLen);

  vec3 worldPos = anchor + axis * (uv.y * aBeamMeta.y) + side * ((uv.x - 0.5) * aBeamMeta.x);

  // 近身 4m 内柔隐防贴脸穿模，远处 150m 外平滑淡入山岚
  float nearFade = smoothstep(4.0, 10.5, camDist);
  float farFade = 1.0 - smoothstep(85.0, 152.0, camDist);
  vDistFade = nearFade * farFade * angleFade;

  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}
`;

const BEAM_FRAG = /* glsl */`
uniform float uTime;
uniform float uGlobalAlpha;
uniform vec3 uBeamColor;
varying vec2 vUv;
varying float vPhase;
varying float vStrength;
varying float vDistFade;

void main() {
  if (uGlobalAlpha <= 0.002 || vDistFade <= 0.002) discard;

  // 两侧严格归零的高斯钟形轮廓 + 上下两端柔滑起止（彻底杜绝任何硬几何边角）
  float across = pow(sin(clamp(vUv.x, 0.0, 1.0) * 3.14159265), 2.35);
  float along = smoothstep(0.0, 0.22, vUv.y) * pow(clamp(1.0 - vUv.y, 0.0, 1.0), 1.18);

  // 林叶缝隙多谐波分束丝缕 + 缓慢飘游光尘微脉动
  float rayA = 0.5 + 0.5 * sin(vUv.x * 15.708 + vPhase * 3.1 + sin(vUv.y * 3.6 - uTime * 0.24) * 0.35);
  float rayB = 0.5 + 0.5 * sin(vUv.x * 28.274 - vPhase * 2.3 + uTime * 0.14);
  float rays = 0.42 + 0.38 * rayA + 0.20 * rayB;
  float shimmer = 0.90 + 0.10 * sin(uTime * 0.62 + vPhase * 5.7 + vUv.y * 2.4);

  float alpha = across * along * rays * shimmer * vStrength * vDistFade * uGlobalAlpha;
  if (alpha < 0.002) discard;

  // AdditiveBlending 已执行 srcRGB * srcAlpha，此处严禁二次乘 alpha，避免光柱平方衰减致隐形
  vec3 col = uBeamColor * (0.82 + 0.38 * vUv.y);
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const DAWN_COL = new THREE.Color('#FFE0B8');
const DUSK_COL = new THREE.Color('#FFB164');

function clamp01(v) {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function buildBeamBatch(name, anchors, material) {
  const count = Math.max(1, anchors.length);
  const geo = new THREE.PlaneGeometry(1, 1, 1, 1);
  // Shift plane uv.y in [0, 1] (PlaneGeometry already has uv in [0,1]x[0,1])
  const meta = new Float32Array(count * 4);
  const mesh = new THREE.InstancedMesh(geo, material, count);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  mesh.visible = false;
  mesh.userData.dynamic = true;
  mesh.userData.staticVisibility = false;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i];
    dummy.position.set(a.x, a.y, a.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    meta[i * 4] = a.w;
    meta[i * 4 + 1] = a.len;
    meta[i * 4 + 2] = a.phase;
    meta[i * 4 + 3] = a.str;
  }
  mesh.count = anchors.length;
  mesh.instanceMatrix.needsUpdate = true;
  geo.setAttribute('aBeamMeta', new THREE.InstancedBufferAttribute(meta, 4));
  return mesh;
}

export function createForestSunbeams({ field, flora, village, hinterland, leisureGrove } = {}) {
  const group = new THREE.Group();
  group.name = 'forest-sunbeams';
  group.userData.dynamic = true;

  const exteriorGroup = new THREE.Group();
  exteriorGroup.name = 'forest-sunbeams-exterior';
  const interiorGroup = new THREE.Group();
  interiorGroup.name = 'forest-sunbeams-interior';
  group.add(exteriorGroup, interiorGroup);

  const sharedUniforms = {
    uSunDir: { value: new THREE.Vector3(0.72, 0.26, -0.35).normalize() },
    uCameraPos: { value: new THREE.Vector3() },
    uTime: { value: 0 },
    uGlobalAlpha: { value: 0 },
    uBeamColor: { value: DAWN_COL.clone() }
  };

  const mat = new THREE.ShaderMaterial({
    uniforms: sharedUniforms,
    vertexShader: BEAM_VERT,
    fragmentShader: BEAM_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false
  });
  mat.userData.skyIgnore = true;

  // 1. 武陵桃林（外景）林间光束锚点：沿桃树分布精选 28 处疏密得宜的林隙
  const extAnchors = [];
  const spots = flora?.spots || [];
  const extStride = Math.max(1, Math.floor(spots.length / 28));
  for (let i = 0; i < spots.length && extAnchors.length < 28; i += extStride) {
    const sp = spots[i];
    if (!sp || !Number.isFinite(sp[0]) || !Number.isFinite(sp[2])) continue;
    const x = sp[0] + Math.sin(i * 2.1) * 1.4;
    const z = sp[2] + Math.cos(i * 1.7) * 1.4;
    const y = (field ? field.sample(x, z) : 0) - 0.4;
    extAnchors.push({
      x, y, z,
      w: 3.4 + (i % 5) * 0.65,
      len: 17.5 + (i % 4) * 3.2,
      phase: (i * 0.73) % 6.283,
      str: 0.72 + (i % 3) * 0.14
    });
  }
  // 额外保证桃林溪岸主视野区（z = 122..164）有错落斜射的晓光穿林
  const extHero = [
    [21, 139], [28, 134], [25, 146], [35, 132], [38, 141], [45, 128], [19, 132], [-4, 136], [-10, 154]
  ];
  for (let i = 0; i < extHero.length; i++) {
    const [x, z] = extHero[i];
    const y = (field ? field.sample(x, z) : 0) - 0.5;
    extAnchors.push({
      x, y, z,
      w: 3.6 + (i % 3) * 0.85,
      len: 23.0 + (i % 3) * 3.8,
      phase: 1.2 + i * 1.15,
      str: 0.92 + (i % 2) * 0.12
    });
  }

  // 2. 桃源谷村落竹林、桑林与果园（内景）光束锚点
  const intAnchors = [];
  const pushInt = (x, z, idx, str = 0.82) => {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    // 避开过高坡地，聚焦村巷、池畔、桑竹林间
    const y = (field ? field.sample(x, z) : 0) - 0.35;
    intAnchors.push({
      x, y, z,
      w: 3.6 + (idx % 4) * 0.75,
      len: 18.5 + (idx % 4) * 3.5,
      phase: (idx * 0.91) % 6.283,
      str
    });
  };
  const bamboo = village?.bamboo || [];
  for (let i = 0; i < bamboo.length && intAnchors.length < 10; i += Math.max(1, Math.floor(bamboo.length / 10))) {
    pushInt(bamboo[i][0], bamboo[i][1], i, 0.88);
  }
  const mulberry = village?.mulberry || [];
  for (let i = 0; i < mulberry.length && intAnchors.length < 20; i += Math.max(1, Math.floor(mulberry.length / 10))) {
    pushInt(mulberry[i][0], mulberry[i][1], i + 10, 0.84);
  }
  const hlTrees = hinterland?.trees || [];
  for (let i = 0; i < hlTrees.length && intAnchors.length < 28; i += Math.max(1, Math.floor(hlTrees.length / 8))) {
    pushInt(hlTrees[i].x, hlTrees[i].z, i + 20, 0.78);
  }
  for (const r of (leisureGrove?.layout?.regions || [])) {
    if (r.kind === 'bamboo' || r.kind === 'orchard' || r.kind === 'social') {
      pushInt(r.x, r.z, intAnchors.length, 0.92);
    }
  }
  // 村巷西侧竹影与桑林间精选英雄光柱（晨暮斜射穿林）
  const intHero = [
    [42, -120], [34, -126], [44, -132], [26, -128], [22, -136], [14, -134], [30, -142], [62, -158], [46, -98]
  ];
  for (let i = 0; i < intHero.length; i++) {
    const [x, z] = intHero[i];
    const y = (field ? field.sample(x, z) : 0) - 0.5;
    intAnchors.push({
      x, y, z,
      w: 3.8 + (i % 3) * 0.9,
      len: 23.5 + (i % 3) * 4.0,
      phase: 0.7 + i * 1.07,
      str: 0.96 + (i % 2) * 0.10
    });
  }

  const extMesh = buildBeamBatch('forest-sunbeams-ext', extAnchors, mat);
  const intMesh = buildBeamBatch('forest-sunbeams-int', intAnchors, mat);
  exteriorGroup.add(extMesh);
  interiorGroup.add(intMesh);

  let disposed = false;
  let activeAlpha = 0;

  function update(dt, camera, sky, portalState) {
    if (disposed || !camera?.position) return;
    if (Number.isFinite(dt) && dt > 0) {
      sharedUniforms.uTime.value = (sharedUniforms.uTime.value + Math.min(dt, 0.1)) % 4096;
    }

    let dawnW = 0;
    let duskW = 0;
    let rain = 0;
    let snow = 0;
    let mist = 0;

    if (sky) {
      const live = sky.getAppearanceState?.();
      if (live && Number.isFinite(live.dawn) && Number.isFinite(live.dusk)) {
        dawnW = clamp01(live.dawn);
        duskW = clamp01(live.dusk);
        mist = clamp01(live.mist || 0);
        if (live.sunDir?.isVector3 && live.sunDir.lengthSq() > 1e-6) {
          sharedUniforms.uSunDir.value.copy(live.sunDir).normalize();
        }
      } else {
        const tid = sky.timeId || 'day';
        dawnW = tid === 'dawn' ? 1 : 0;
        duskW = tid === 'dusk' ? 1 : 0;
        if (tid === 'dawn') sharedUniforms.uSunDir.value.set(0.72, 0.25, -0.35).normalize();
        else if (tid === 'dusk') sharedUniforms.uSunDir.value.set(-0.68, 0.22, -0.42).normalize();
      }
      rain = clamp01(Number.isFinite(sky.rainIntensity) ? sky.rainIntensity : 0);
      snow = clamp01(Number.isFinite(sky.snowIntensity) ? sky.snowIntensity : 0);
    }

    // 确保日光仰角不会平贴地面，始终形成自然斜射丁达尔倾角
    if (sharedUniforms.uSunDir.value.y < 0.22) {
      sharedUniforms.uSunDir.value.y = 0.22;
      sharedUniforms.uSunDir.value.normalize();
    }

    const twTotal = clamp01(dawnW + duskW);
    const weatherGate = (1 - rain * 0.88) * (1 - snow * 0.90) * (1 + mist * 0.22);
    const inTunnel = Boolean(portalState?.tunnelWedge?.active);
    activeAlpha = inTunnel ? 0 : clamp01(twTotal * weatherGate) * 0.20;

    const show = activeAlpha > 0.003;
    extMesh.visible = show && extAnchors.length > 0;
    intMesh.visible = show && intAnchors.length > 0;

    if (show) {
      const duskRatio = duskW / Math.max(0.001, dawnW + duskW);
      sharedUniforms.uBeamColor.value.copy(DAWN_COL).lerp(DUSK_COL, duskRatio);
      sharedUniforms.uGlobalAlpha.value = activeAlpha;
      sharedUniforms.uCameraPos.value.copy(camera.position);
    } else {
      sharedUniforms.uGlobalAlpha.value = 0;
    }
  }

  function getStats() {
    return {
      visible: extMesh.visible || intMesh.visible,
      alpha: +activeAlpha.toFixed(4),
      exteriorBeams: extAnchors.length,
      interiorBeams: intAnchors.length,
      drawCalls: (extMesh.visible && exteriorGroup.visible ? 1 : 0) + (intMesh.visible && interiorGroup.visible ? 1 : 0),
      time: +sharedUniforms.uTime.value.toFixed(3),
      disposed
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    extMesh.geometry.dispose();
    intMesh.geometry.dispose();
    mat.dispose();
    group.removeFromParent();
  }

  return { group, exteriorGroup, interiorGroup, update, getStats, dispose };
}
