import * as THREE from 'three';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const finite = Number.isFinite;
const number = (v, fallback, lo, hi) => finite(v) ? clamp(v, lo, hi) : fallback;
function smooth(lo, hi, value) {
  const t = clamp((value - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}

// The direction points toward the sun. Project in the opposite horizontal direction.
export function setSunShadowState(out, dir, sunlit, overcast) {
  const horizontal = dir ? Math.hypot(dir.x, dir.z) : 0;
  const length = dir ? Math.hypot(horizontal, dir.y) : 0;
  const elevation = length > 1e-5 ? dir.y / length : 0;
  out.x = horizontal > 1e-5 ? -dir.x / horizontal : 1;
  out.z = horizontal > 1e-5 ? -dir.z / horizontal : 0;
  out.slope = length > 1e-5 ? Math.min(3.4, horizontal / length / Math.max(0.18, elevation)) : 0;
  out.strength = clamp(sunlit, 0, 1) * smooth(0.04, 0.23, elevation) * (1 - smooth(0.08, 0.94, overcast));
  return out;
}

const VERTEX = /* glsl */
`
attribute vec4 aSunTile;
attribute vec4 aSunCaster;
attribute vec4 aSunShape;
uniform sampler2D uHeights;
uniform vec4 uField;
uniform float uLift;
varying vec3 vSunGround;
varying vec4 vSunCaster;
varying vec4 vSunShape;
#include <common>
#include <fog_pars_vertex>
void main() {
  // Snap every vertex to the source grid; retain PlaneGeometry's exact diagonal.
  // Excess cells collapse at the upper side of the bounded support, never re-triangulate the bed.
  vec2 cell = aSunTile.xy + min(floor(position.xz + 0.5), aSunTile.zw);
  float bed = texture2D(uHeights, (cell + 0.5) / uField.w).r;
  vec2 xz = cell * uField.y - uField.x;
  vSunGround = vec3(xz.x, bed, xz.y);
  vSunCaster = aSunCaster;
  vSunShape = aSunShape;
  vec4 mvPosition = viewMatrix * vec4(xz.x, bed + uLift, xz.y, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const FRAGMENT = /* glsl */
`
uniform vec3 uInkTransmission;
uniform vec4 uSunCast;
uniform vec2 uEyeXZ;
uniform vec2 uFade;
uniform vec4 uPond;
uniform float uStreamCrest;
varying vec3 vSunGround;
varying vec4 vSunCaster; // xz, cast reach, alpha
varying vec4 vSunShape; // half width, half depth (0 = canopy), cos yaw, sin yaw
#include <common>
#include <fog_pars_fragment>
void main() {
  vec2 p = vSunGround.xz;
  vec2 axis = uSunCast.xy;
  vec2 side = vec2(-axis.y, axis.x);
  vec2 d = p - vSunCaster.xy;
  float reach = vSunCaster.z;
  float outside;
  float feather;
  if (vSunShape.y > 0.0) {
    // Convex union of the roof rectangle swept along the sun ray. Its three pairs
    // of supporting slabs produce an attached roof silhouette with a soft edge.
    vec2 xx = vec2(vSunShape.z, -vSunShape.w);
    vec2 zz = vec2(vSunShape.w, vSunShape.z);
    vec2 q = d - axis * (0.5 * reach);
    vec2 limits = vSunShape.xy + abs(vec2(dot(axis, xx), dot(axis, zz))) * (0.5 * reach);
    vec2 local = abs(vec2(dot(q, xx), dot(q, zz))) - limits;
    float bevel = abs(dot(q, side)) - dot(abs(vec2(dot(side, xx), dot(side, zz))), vSunShape.xy);
    outside = max(max(local.x, local.y), bevel);
    feather = 0.35 + 0.041 * reach;
  } else {
    // A loose canopy brush, not a second solid trunk or a circular contact mark.
    float r = vSunShape.x;
    float along = (dot(d, axis) - reach * 0.80) / (r * 0.92 + reach * 0.22);
    float across = dot(d, side) / r;
    outside = (length(vec2(along, across)) - 0.84) * r + 0.095 * sin(dot(d, vec2(2.7, -2.1)));
    feather = 0.36 + 0.029 * reach;
  }
  float aa = min(fwidth(outside) * 0.55, 0.24);
  float mask = 1.0 - smoothstep(-feather * 0.60 - aa, feather + aa, outside);
  if (mask < 0.004) discard;
  float waterY = uStreamCrest;
  if (dot(p - uPond.xy, p - uPond.xy) < uPond.z) waterY = max(waterY, uPond.w);
  float dry = smoothstep(waterY, waterY + 0.17, vSunGround.y);
  float fade = 1.0 - smoothstep(uFade.x, uFade.y, length(p - uEyeXZ));
  float alpha = mask * dry * fade * uSunCast.z * vSunCaster.w;
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      alpha *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      alpha *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
    #endif
  #endif
  if (alpha < 0.002) discard;
  // Output a transmission multiplier, not a source pigment. A flat blue-grey
  // alpha blend could brighten dark ground at dusk instead of putting it in shade.
  gl_FragColor = vec4(mix(vec3(1.0), uInkTransmission, alpha), 1.0);
}
`;

/** Dynamic decal batch. The owner lends terrain data/texture and its visible static candidates. */
export function createSunShadows(field, terrainUniforms, sampleGround, world, config) {
  const capacity = Math.floor(number(config?.maxInstances, 28, 1, 32));
  const cells = Math.min(field.segments, Math.floor(number(config?.maxCells, 8, 1, 8)));
  const distance = number(config?.distance, 49, 12, 68);
  const reachMax = number(config?.maxReach, 13, 3, 16);
  const treeOpacity = number(config?.treeOpacity, 0.26, 0, 0.38);
  const roofOpacity = number(config?.roofOpacity, 0.27, 0, 0.38);
  const groundFade = number(config?.groundFade, 22, 12, 30);
  const groundCutoff = number(config?.groundCutoff, 38, groundFade + 1, 54);
  const ink = /^#[0-9a-f]{6}$/i.test(config?.color || '') ? config.color : '#293745';
  const terrain = world?.terrain, pond = terrain?.pond;
  const r = pond && finite(pond.radius ?? pond.waterRadius) ? Math.max(0, pond.radius ?? pond.waterRadius) : 0;
  const streamCrest = finite(terrain?.waterLevel) ? terrain.waterLevel + Math.abs(world.stream?.waveAmp || 0) + 0.035 : -10000;
  const geometry = new THREE.InstancedBufferGeometry();
  const plane = new THREE.PlaneGeometry(cells, cells, cells, cells).rotateX(-Math.PI / 2).translate(cells * 0.5, 0, cells * 0.5);
  geometry.setAttribute('position', plane.getAttribute('position'));
  geometry.setIndex(plane.index);
  plane.dispose();
  const attributes = ['aSunTile', 'aSunCaster', 'aSunShape'].map(name => {
    const attr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, attr);
    return attr;
  });
  geometry.instanceCount = 0;
  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true,
    depthTest: true, depthWrite: false, fog: true, toneMapped: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uField: terrainUniforms.uField, uHeights: terrainUniforms.uHeights,
      uLift: { value: number(config?.groundOffset, 0.043, 0.025, 0.05) },
      // Transmission lives in the framebuffer's component domain (not lighting RGB).
      uInkTransmission: { value: new THREE.Color(ink).convertLinearToSRGB() },
      uSunCast: { value: new THREE.Vector4() },
      uEyeXZ: { value: new THREE.Vector2() }, uFade: { value: new THREE.Vector2() },
      uPond: { value: new THREE.Vector4(pond?.x || 0, pond?.z || 0, (r + 0.08) ** 2 * Number(r > 0), finite(pond?.waterY) ? pond.waterY + 0.025 : -10000) },
      uStreamCrest: { value: streamCrest }
    }
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'ink-sun-projected';
  // These tiles move in world coordinates in the vertex shader. CPU frustum checks
  // the exact illuminated receiver bounds below; the opaque static compactor must not pick them up.
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.renderOrder = 0.75; // Before water, pond film and the darker contact cores.

  const ray = { x: 1, z: 0, slope: 0, strength: 0 };
  const frustum = new THREE.Frustum();
  const projection = new THREE.Matrix4();
  const receiverBox = new THREE.Box3();
  const eye = new THREE.Vector3();
  const size = field.segments + 1;
  const trianglesPerMark = geometry.index.count / 3;
  let disposed = false, houses = 0, trees = 0;
  let hasCache = false;
  let cacheEyeX = 0, cacheEyeY = 0, cacheEyeZ = 0;
  let cacheFx = 0, cacheFy = 0, cacheFz = -1;
  let cacheRayX = 0, cacheRayZ = 0, cacheSlope = 0, cacheStop = 0;
  let cacheCandLen = -1, cacheCandFirst = null, cacheCandLast = null;

  function update(camera, live, sky, candidates, portalState, distanceScale = 1) {
    if (disposed) return;
    if (!camera?.isCamera || portalState?.tunnelWedge?.active || !candidates.length) {
      geometry.instanceCount = 0;
      mesh.visible = false;
      houses = trees = 0;
      hasCache = false;
      return;
    }
    const sunlit = finite(live?.day) ? live.day + (live.dawn || 0) * 0.92 + (live.dusk || 0) * 0.97 : (sky?.timeId === 'night' ? 0 : 1);
    const mist = finite(live?.mist) ? live.mist : sky?.weatherId === 'mist' ? 1 : 0;
    const overcast = Math.max(sky?.rainIntensity || 0, sky?.snowIntensity || 0, mist);
    setSunShadowState(ray, live?.sunDir || sky?.getTwilightState?.()?.direction, sunlit, overcast);
    if (ray.strength <= 0.002) {
      geometry.instanceCount = 0;
      mesh.visible = false;
      houses = trees = 0;
      hasCache = false;
      return;
    }
    camera.updateWorldMatrix(true, false);
    eye.setFromMatrixPosition(camera.matrixWorld);
    const underEye = sampleGround(eye.x, eye.z);
    const heightGain = 1 - smooth(groundFade, groundCutoff, finite(underEye) ? eye.y - underEye : eye.y);
    const strength = heightGain * ray.strength;
    if (strength <= 0.002) {
      geometry.instanceCount = 0;
      mesh.visible = false;
      houses = trees = 0;
      hasCache = false;
      return;
    }
    const stop = distance * number(distanceScale, 1, 0.5, 1);
    material.uniforms.uSunCast.value.set(ray.x, ray.z, strength, 0);
    material.uniforms.uEyeXZ.value.set(eye.x, eye.z);
    material.uniforms.uFade.value.set(stop * 0.67, stop);
    const ce = camera.matrixWorld.elements;
    const fx = -ce[8], fy = -ce[9], fz = -ce[10];
    const candLen = candidates.length;
    const candFirst = candidates[0];
    const candLast = candidates[candLen - 1];
    if (
      hasCache &&
      candLen === cacheCandLen &&
      candFirst === cacheCandFirst &&
      candLast === cacheCandLast &&
      Math.abs(stop - cacheStop) < 0.05 &&
      (eye.x - cacheEyeX) * (eye.x - cacheEyeX) + (eye.y - cacheEyeY) * (eye.y - cacheEyeY) + (eye.z - cacheEyeZ) * (eye.z - cacheEyeZ) < 0.0225 &&
      fx * cacheFx + fy * cacheFy + fz * cacheFz > 0.9998 &&
      Math.abs(ray.x - cacheRayX) < 0.003 &&
      Math.abs(ray.z - cacheRayZ) < 0.003 &&
      Math.abs(ray.slope - cacheSlope) < 0.015
    ) {
      return;
    }
    hasCache = true;
    cacheEyeX = eye.x; cacheEyeY = eye.y; cacheEyeZ = eye.z;
    cacheFx = fx; cacheFy = fy; cacheFz = fz;
    cacheRayX = ray.x; cacheRayZ = ray.z; cacheSlope = ray.slope; cacheStop = stop;
    cacheCandLen = candLen; cacheCandFirst = candFirst; cacheCandLast = candLast;

    geometry.instanceCount = 0;
    mesh.visible = false;
    houses = trees = 0;
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);

    for (let i = 0; i < candidates.length && geometry.instanceCount < capacity; i++) {
      const { data, kind } = candidates[i];
      if (kind !== 'house' && kind !== 'tree') continue;
      const x = data.x, z = data.z;
      if (Math.hypot(x - eye.x, z - eye.z) > stop + reachMax + 10) continue;
      const house = kind === 'house';
      if (house && !(finite(data.w) && finite(data.d) && data.w > 0 && data.d > 0)) continue;
      const base = sampleGround(x, z);
      if (!finite(base)) continue;
      const scale = number(data.s ?? data.scale, 1, 0.5, 2.2);
      const height = house
        ? number(data.h, 2.8, 1.3, 9.5) + number(data.roofHeight, 1.35, 0, 5) * 0.54
        : number(data.crownHeight, 2.65, 1.3, 7) * scale;
      const roofEdge = number(data.overhang, 0.26, 0, 1.12);
      const hw = house ? data.w * 0.5 + roofEdge : number(data.crownRadius, 1.55, 0.65, 3.4) * scale;
      const hd = house ? data.d * 0.5 + roofEdge : 0;
      const yaw = number(data.rot ?? data.yaw, 0, -1e6, 1e6);
      const co = Math.cos(yaw), si = Math.sin(yaw);
      let reach = Math.min(reachMax, height * ray.slope);
      // A rise shortens the projection; a descent lets it run out. Two damped
      // reads keep the footprint stable over slopes without tracing rays per cell.
      for (let j = 0; j < 2; j++) {
        const bed = sampleGround(x + ray.x * reach, z + ray.z * reach);
        if (!finite(bed)) break;
        reach = 0.5 * (reach + clamp((base + height - bed) * ray.slope, 0, reachMax));
      }
      const centerX = x + ray.x * reach * (house ? 0.5 : 0.8);
      const centerZ = z + ray.z * reach * (house ? 0.5 : 0.8);
      // Conservative support includes both penumbra and the derivative AA band.
      const brushEdge = 0.61 + 0.044 * reach;
      const along = hw * 0.92 + reach * 0.22 + brushEdge;
      const across = hw + brushEdge;
      const hx = house ? Math.abs(co) * hw + Math.abs(si) * hd + Math.abs(ray.x) * reach * 0.5 + brushEdge : Math.abs(ray.x) * along + Math.abs(ray.z) * across;
      const hz = house ? Math.abs(si) * hw + Math.abs(co) * hd + Math.abs(ray.z) * reach * 0.5 + brushEdge : Math.abs(ray.z) * along + Math.abs(ray.x) * across;
      if (Math.hypot(Math.max(0, Math.abs(centerX - eye.x) - hx), Math.max(0, Math.abs(centerZ - eye.z) - hz)) >= stop) continue;
      const gx = clamp(Math.floor((centerX - hx + field.half) / field.step), 0, field.segments);
      const gz = clamp(Math.floor((centerZ - hz + field.half) / field.step), 0, field.segments);
      const right = clamp(Math.ceil((centerX + hx + field.half) / field.step), 0, field.segments);
      const far = clamp(Math.ceil((centerZ + hz + field.half) / field.step), 0, field.segments);
      // On an unsupported micro-grid or huge caster prefer no mark over a visible chopped shadow.
      if (right <= gx || far <= gz || right - gx > cells || far - gz > cells) continue;
      let minY = Infinity, maxY = -Infinity;
      for (let iz = gz; iz <= far; iz++) {
        for (let ix = gx; ix <= right; ix++) {
          const h = field.heights[iz * size + ix];
          if (h < minY) minY = h;
          if (h > maxY) maxY = h;
        }
      }
      const offset = material.uniforms.uLift.value;
      receiverBox.min.set(gx * field.step - field.half, minY + offset, gz * field.step - field.half);
      receiverBox.max.set(right * field.step - field.half, maxY + offset, far * field.step - field.half);
      if (!frustum.intersectsBox(receiverBox)) continue;
      const at = geometry.instanceCount++;
      attributes[0].setXYZW(at, gx, gz, right - gx, far - gz);
      attributes[1].setXYZW(at, x, z, reach, house ? roofOpacity : treeOpacity);
      attributes[2].setXYZW(at, hw, hd, co, si);
      if (house) houses++; else trees++;
    }
    mesh.visible = geometry.instanceCount > 0;
    if (mesh.visible) for (let i = 0; i < attributes.length; i++) attributes[i].needsUpdate = true;
  }

  function stats() {
    const instances = geometry.instanceCount;
    return { instances, houses, trees, maxInstances: capacity, drawCalls: Number(mesh.visible), triangles: instances * trianglesPerMark, maxTriangles: capacity * trianglesPerMark };
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    geometry.instanceCount = houses = trees = 0;
    mesh.visible = false;
    mesh.removeFromParent();
    geometry.dispose(); material.dispose(); // The terrain texture remains contact-system-owned.
  }
  return { mesh, update, stats, dispose, searchDistance: distance + reachMax + 10 };
}
