import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createWaterSurface, createTwilightWater } from '../src/systems/twilight-water.js';
import { SKY_RADIANCE_GLSL } from '../src/systems/sky-radiance.js';

const near = (actual, expected, detail) => assert.ok(Math.abs(actual - expected) < 2e-5, detail + ': ' + actual + ' vs ' + expected);
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const mix = (a, b, t) => a + (b - a) * t;
function smoothstep(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

// Evaluate the actual pure GLSL used by the material, not a duplicate
// implementation of the interpolation and masks under test.
function oracle(source, name, params) {
  const body = source.match(new RegExp('float ' + name + '\\([^\\n]+\\) \\{([\\s\\S]*?)\\n\\}'))?.[1];
  assert.ok(body, name + ' present in the compiled hook');
  const js = body.replace(/\bfloat\b/g, 'let').replace('vec4 bed = a / t;', 'let bed = divide(a, t);');
  const fn = new Function(...params, 'clamp', 'mix', 'smoothstep', 'divide', 'pow', js);
  const divide = (v, t) => new THREE.Vector4(v.x / t, v.y / t, v.z / t, v.w / t);
  return (...args) => fn(...args, clamp, mix, smoothstep, divide, Math.pow);
}
function compile(material) {
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
  material.onBeforeCompile(shader, null);
  return shader;
}
const coord = (geo, i) => new THREE.Vector3().fromBufferAttribute(geo.attributes.position, i);
const tuple = (geo, name, i) => new THREE.Vector4().fromBufferAttribute(geo.getAttribute(name), i);
const bedHeight = (x, z) => 0.030 * x * x + 0.18 * x + 0.062 * z + 0.019 * z * z - 1.7;
const field = {
  sampleMesh: bedHeight,
  sample() { throw new Error('bed profiles should choose the rendered heightfield triangles'); }
};
const geom = (p, index) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p.flat(), 3));
  if (index) g.setIndex(index);
  return g;
};
const material = () => new THREE.MeshLambertMaterial({ transparent: true, side: THREE.DoubleSide, opacity: 0.56, depthWrite: false });
const bedA = 'inkWaterDepth', bedB = 'inkWaterProfile';

// The same world-space cross-section must be recovered from either vertex;
// the two edge heights are unrelated and may even be on opposite sides of Y.
const parent = new THREE.Group();
parent.position.set(0.75, 0.24, 2);
parent.rotation.y = 0.17;
const creekGeo = geom([[-4, 0, -1], [7, 0, -1], [-3, 0.1, 4], [8, 0.1, 4]], [0, 1, 2, 2, 1, 3]);
const creek = new THREE.Mesh(creekGeo, material());
parent.add(creek);
const creekBefore = creekGeo.attributes.position.array.slice();
const creekIndex = creekGeo.index;
const stream = createWaterSurface(creek, {}, { field, kind: 'stream' });
const streamShader = compile(creek.material);
const riverBed = oracle(streamShader.fragmentShader, 'inkRiverBed', ['a', 'b']);
for (let i = 0; i < 4; i += 2) {
  const left = creek.localToWorld(coord(creekGeo, i)), right = creek.localToWorld(coord(creekGeo, i + 1));
  const a = tuple(creekGeo, bedA, i), b = tuple(creekGeo, bedB, i);
  assert.deepEqual(a.toArray(), tuple(creekGeo, bedA, i + 1).toArray());
  assert.deepEqual(b.toArray().slice(0, 3), tuple(creekGeo, bedB, i + 1).toArray().slice(0, 3));
  assert.equal(b.w, 0);
  assert.equal(tuple(creekGeo, bedB, i + 1).w, 1);
  const expected = t => bedHeight(mix(left.x, right.x, t), mix(left.z, right.z, t));
  for (let step = 0; step <= 6; step++) {
    b.w = step / 6;
    near(riverBed(a, b), expected(step / 6), 'each of seven world-space bed anchors');
  }
  b.w = 0.25;
  near(riverBed(a, b), (expected(1 / 6) + expected(2 / 6)) * 0.5, 'intermediate shoal interpolation');
  assert.ok(expected(0) < left.y && expected(1) > right.y, 'bed height preserved on both sides of the waterline');
}
assert.equal(creekGeo.index, creekIndex);
assert.deepEqual(creekGeo.attributes.position.array, creekBefore);
console.log('PASS creek: signed, asymmetric band sampled at both shores and across the channel');

// Each fan ray reaches its own rim, including the short rim between two long
// ones. Barycentric interpolation should blend bed profiles, not radii.
const rays = [[7, 0, 0], [0, 0, 3], [-8, 0, 0], [0, 0, -5]];
const pondGeo = geom(rays.flatMap((v, i) => [[0, 0, 0], v, rays[(i + 1) % rays.length]]));
const pondMat = material(), filmMat = material();
const pond = new THREE.Mesh(pondGeo, pondMat);
const film = new THREE.Mesh(pondGeo, filmMat);
pond.position.set(-3, 0.73, -6);
pond.renderOrder = 1;
film.renderOrder = 4;
const previousAttr = new THREE.BufferAttribute(new Float32Array(pondGeo.attributes.position.count), 1);
pondGeo.setAttribute(bedA, previousAttr);
const previousHook = pondMat.onBeforeCompile = shader => {
  shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>', 'vec2 inkP = vec2(0.0);\n#include <fog_fragment>');
};
const previousKey = pondMat.customProgramCacheKey = () => 'existing-paper-fog';
const live = {
  day: 1, dawn: 0, night: 0,
  skyTop: new THREE.Color('#91B2D6'), skyBottom: new THREE.Color('#DBE2CB'), cloudColor: new THREE.Color('#E9E3D2'),
  cloudClock: 8.7, cloudCover: 0.58, cloudSoft: 0.09, cloudLow: 0.34, cloudOpacity: 0.72
};
let reads = 0;
const sky = {
  timeId: 'day', rainIntensity: 0, snowIntensity: 0,
  getAppearanceState() { reads++; return live; },
  getAppearance() { throw new Error('do not allocate a debug sky snapshot on the frame path'); }
};
const adapter = createWaterSurface(pond, sky, { field, kind: 'pond' });
const shader = compile(pondMat), frag = shader.fragmentShader, u = shader.uniforms;
const pondBed = oracle(frag, 'inkPondBed', ['a', 'b']);
for (let i = 0; i < 12; i += 3) {
  const center = coord(pondGeo, i).add(pond.position);
  const p1 = coord(pondGeo, i + 1).add(pond.position), p2 = coord(pondGeo, i + 2).add(pond.position);
  const w = 0.38;
  const a0 = tuple(pondGeo, bedA, i), a = tuple(pondGeo, bedA, i + 1).lerp(tuple(pondGeo, bedA, i + 2), w);
  const b0 = tuple(pondGeo, bedB, i), b = tuple(pondGeo, bedB, i + 1).lerp(tuple(pondGeo, bedB, i + 2), w);
  for (const t of [0, 0.4, 0.68, 0.86, 1]) {
    const r1 = center.clone().lerp(p1, t), r2 = center.clone().lerp(p2, t);
    const expected = mix(bedHeight(r1.x, r1.z), bedHeight(r2.x, r2.z), w);
    near(pondBed(a0.clone().lerp(a, t), b0.clone().lerp(b, t)), expected, 'unequal fan radii, interpolated rendered heights');
  }
}
console.log('PASS pond: independent rim samples and center-safe radial interpolation');

const shoal = oracle(frag, 'inkShoalAlpha', ['depth', 'viewCos', 'shallowDepth', 'floorAlpha']);
const wash = oracle(frag, 'inkShoreWash', ['depth', 'washDepth', 'grain']);
const { x: shallow, y: floor, z: reach } = u.uInkShore.value;
near(shoal(0, 1, shallow, floor), floor, 'overhead view reveals the shallow bed');
assert.ok(shoal(0.04, 0.05, shallow, floor) > shoal(0.04, 1, shallow, floor), 'grazing view reveals less bed');
assert.ok(shoal(0.05, 1, shallow, floor) < shoal(shallow * 0.5, 1, shallow, floor), 'depth increases opacity');
assert.equal(shoal(shallow + 0.01, 1, shallow, floor), 1, 'deep water preserves original material opacity');
assert.equal(wash(-0.08, reach, 0.98), 0, 'no dry-land ink');
assert.equal(wash(reach * 1.23, reach, 0.98), 0, 'no mid-pond ink');
assert.ok(wash(0.12, reach, 0.88) > wash(0.12, reach, 0.16), 'wash feathers with grain');
assert.ok(frag.indexOf('diffuseColor.a *= inkWaterShoal;') > frag.indexOf('#include <alphamap_fragment>'));
assert.ok(frag.indexOf('diffuseColor.a *= inkWaterShoal;') < frag.indexOf('#include <alphatest_fragment>'));
assert.ok(frag.includes('fwidth(phase)'), 'subpixel crests filtered in fragment space');
assert.ok(frag.includes(SKY_RADIANCE_GLSL) && frag.includes('vec3 ray = reflect(-inkV, mirrorN);'));
const skyMix = frag.indexOf('outgoingLight = mix(outgoingLight, inkWaterSkyMirror, inkWaterSkyWeight);');
assert.ok(skyMix > frag.indexOf('vec3 outgoingLight =') && skyMix < frag.indexOf('outgoingLight += uTwilightWaterColor'));
assert.ok(frag.includes('vec2 inkP = vec2(0.0);'), 'prior fog hook retained');
assert.ok(shader.vertexShader.indexOf('vInkBedA = inkWaterDepth;') > shader.vertexShader.indexOf('#include <project_vertex>'));
const vis = oracle(frag, 'skyCloudVisibility', ['elevation', 'low', 'opacity']);
assert.equal(vis(0.6, 1, 0), 0);
assert.equal(vis(0.01, 0.5, 1), 0);
assert.ok(vis(0.15, 1, 0.7) > vis(0.15, 0, 0.7), 'low deck reflects nearer the horizon');

assert.ok(u.uInkSkyTop.value.equals(live.skyTop) && u.uInkSkyTop.value !== live.skyTop);
assert.ok(u.uInkSkyHorizon.value.equals(live.skyBottom));
assert.ok(u.uInkSkyCloud.value.equals(live.cloudColor));
assert.deepEqual(u.uInkCloudDeck.value.toArray(), [0.58, 0.09, 0.34, 0.72]);
assert.equal(u.uInkCloudClock.value, live.cloudClock);
const dayStroke = u.uInkStrokeGain.value;
const key = pondMat.customProgramCacheKey(), version = pondMat.version;
assert.ok(key.startsWith('existing-paper-fog|twilight-water-v1|ink-surface-'));
adapter.update(0.05);
const waveTime = u.uInkWaterClock.value;
assert.ok(waveTime > 0);
const readsBefore = reads;
live.skyTop.set('#59446E'); live.cloudColor.set('#B19CAA'); live.cloudCover = 0.94; live.cloudClock = 12;
sky.rainIntensity = 0.72; sky.snowIntensity = 0.35;
adapter.update(0);
assert.equal(reads, readsBefore + 1);
assert.equal(u.uInkWaterClock.value, waveTime);
assert.equal(u.uInkCloudClock.value, 12);
assert.equal(u.uInkCloudDeck.value.x, 0.94);
assert.ok(u.uInkSkyTop.value.equals(live.skyTop) && u.uInkSkyCloud.value.equals(live.cloudColor));
assert.ok(u.uInkStrokeGain.value < dayStroke, 'weather softens the fine strokes');
assert.equal(pondMat.version, version);
assert.equal(pondMat.customProgramCacheKey(), key);
assert.equal(pond.renderOrder, 1); assert.equal(film.renderOrder, 4);
assert.equal(pondMat.depthWrite, false); assert.equal(pondMat.opacity, 0.56);
assert.equal(film.geometry, pond.geometry);
assert.ok(!('uInkShore' in compile(filmMat).uniforms), 'fish-cover film is unchanged');
for (const name of ['addedDraws', 'addedTextures', 'addedRenderTargets']) assert.equal(adapter.getStats()[name], 0);
adapter.dispose(); adapter.dispose();
assert.equal(pondMat.onBeforeCompile, previousHook);
assert.equal(pondMat.customProgramCacheKey, previousKey);
assert.equal(pondGeo.getAttribute(bedA), previousAttr);
assert.equal(pondGeo.getAttribute(bedB), undefined);
stream.dispose();
assert.equal(creekGeo.getAttribute(bedA), undefined);
assert.equal(creekGeo.getAttribute(bedB), undefined);
const legacy = createTwilightWater(pond, sky);
assert.ok(!('uInkShore' in compile(pondMat).uniforms));
assert.equal(pondMat.customProgramCacheKey(), 'existing-paper-fog|twilight-water-v1');
legacy.dispose();
console.log('PASS shoreline/shoal/sky/clock, fish layering, composability and cleanup (CPU and shader-source checks)');
