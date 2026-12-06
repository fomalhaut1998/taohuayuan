import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import world from '../src/data/world.json' with { type: 'json' };
import rules from '../src/data/foliage-lod.json' with { type: 'json' };
import { createFloraWind } from '../src/systems/flora-wind.js';
import { getFoliageLod } from '../src/world/foliage-lod.js';
import { createQinHanCompletion } from '../src/world/qin-han-village-completion.js';
import { createScatter } from '../src/world/scatter.js';
import { optimizeStaticVisibility } from '../src/world/static-visibility.js';
import { buildCliffPineGeometry, buildTeaOrHerbShrubGeometry } from '../src/world/valley-borderlands-geometry.js';
import { createVillage } from '../src/world/village.js';

const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
assert.match(main, /getLod:\s*getFoliageLod\b/, 'production uses the tested policy');
assert.match(main, /'mulberry-leaves'[^\n]+foliageLod\.mulberryLeaves\.fadeEnd/, 'CPU stops at the same distance as the shader');
for (const protectedName of ['tree-near-0', 'grass-approach', 'mulberry-core', 'mulberry-leaves', 'village-scenes-botanical', 'houses-tiles']) {
  assert.equal(getFoliageLod({ name: protectedName }), null, protectedName + ' is not replaced');
}

// Real local meshes/materials; flat ground is sufficient for the renderer contract.
const field = { half: world.terrain.size / 2, sample: () => 2, slope: () => 0 };
const village = createVillage(world.village, field, world.terrain.pond);
const scatter = createScatter(world.scatter, field, null, world.village.road);
const crops = createQinHanCompletion({ world, field });
const real = (group, name) => group.getObjectByName(name);
const mesh = (name, geometry) => {
  const out = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }));
  out.name = name;
  return out;
};
const scene = new THREE.Scene();
const root = new THREE.Group(); root.name = 'scatter'; scene.add(root);
const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 400);
const place = (x, z) => {
  camera.position.set(x, 0.60, z);
  camera.rotation.set(0, 0, 0);
  camera.updateMatrixWorld();
};
const tris = geometry => (geometry.index?.count ?? geometry.attributes.position.count) / 3;
const move = (source, i, x, y, z) => source.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, y, z));
const cloneAt = (model, n) => {
  const child = new THREE.InstancedMesh(model.geometry.clone(), model.material, n);
  child.name = model.name;
  child.frustumCulled = false;
  for (let i = 0; i < n; i++) child.setColorAt(i, new THREE.Color(0.42 + i * 0.09, 0.59, 0.34));
  root.add(child);
  return child;
};
const wind = createFloraWind({ village, scatter });
const list = [
  [real(scatter.group, 'grass-near'), rules.grassNear, 6],
  [real(scatter.group, 'grass'), rules.grass, 4],
  [real(crops.group, 'qin-han-millet-crops'), rules.millet, 8],
  [real(village.group, 'bamboo'), rules.villageBamboo, 90],
  [mesh('outer-wilds-pines', buildCliffPineGeometry()), rules.hillPines, 32],
  [mesh('valley-borderlands-shrubs', buildTeaOrHerbShrubGeometry()), rules.valleyShrubs, 24]
];
const stamped = [];
for (const [model, rule, expected] of list) {
  const source = cloneAt(model, 2);
  move(source, 0, 0, 0, -10);
  move(source, 1, 0, 0, -(rule.distance + rule.hysteresis + 15));
  source.instanceMatrix.needsUpdate = true;
  stamped.push({ source, rule, expected, matrices: source.instanceMatrix.array.slice(), colors: source.instanceColor.array.slice() });
}
const leafModel = real(village.group, 'mulberry-leaves');
const leaf = cloneAt(leafModel, 3);
const { fadeStart, fadeEnd } = rules.mulberryLeaves;
move(leaf, 0, 0, 0, -40);
move(leaf, 1, 0, 0, -fadeEnd + 0.25);
move(leaf, 2, 0, 0, -fadeEnd - 15);
leaf.instanceMatrix.needsUpdate = true;
const query = new THREE.Raycaster(new THREE.Vector3(0, 15, -10), new THREE.Vector3(0, -1, 0));
scene.updateMatrixWorld(true);
const bamboo = stamped.find(({ source }) => source.name === 'bamboo').source;
const rayIds = query.intersectObject(bamboo).map(hit => hit.instanceId);
assert(rayIds.length && rayIds.every(i => i === 0), 'fixture hits an actual detailed culm');

const visibility = optimizeStaticVisibility(scene, {
  allowShader: () => true,
  extraMargin: source => source === leaf ? 0.35 : 0,
  getLod: getFoliageLod,
  getMaxDistance: (_, source) => source === leaf ? fadeEnd : 380
});
const entry = source => visibility.entries.find(e => e.source === source);
function compile(material) {
  const shader = { vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader, uniforms: {} };
  material.onBeforeCompile(shader, null);
  return shader;
}
try {
  place(0, 0);
  visibility.update(camera);
  for (const { source, expected, matrices, colors } of stamped) {
    const e = entry(source), lod = e.lod;
    const label = source.name;
    assert.equal(e.proxy.geometry, source.geometry, label + ': full detail source retained');
    assert.equal(lod.proxy.material, source.material, label + ': same material and hook chain');
    assert.equal(tris(lod.geometry), expected, label + ': far budget');
    assert(tris(source.geometry) > expected);
    assert.deepEqual([e.proxy.count, lod.proxy.count, e.indices[0], lod.indices[0]], [1, 1, 0, 1], label + ': exact near/far IDs');
    assert.deepEqual(lod.proxy.instanceMatrix.array.slice(0, 16), matrices.slice(16));
    assert.deepEqual(lod.proxy.instanceColor.array.slice(0, 3), colors.slice(3));
    assert.deepEqual(source.instanceMatrix.array, matrices);
    assert.deepEqual(source.instanceColor.array, colors);
    const pos = lod.geometry.attributes.position;
    assert(pos.array.every(Number.isFinite) && lod.geometry.attributes.normal.array.every(Number.isFinite));
    if (label === 'grass-near') {
      const tips = lod.geometry.attributes.aTip;
      assert.equal(tips.count, pos.count);
      assert.equal(tips.array.reduce((total, tip) => total + tip, 0), expected / 2);
      const shader = compile(lod.proxy.material);
      assert.match(shader.vertexShader, /vTip = aTip/);
      assert.match(shader.vertexShader, /uFloraWindTime/);
    }
    if (label === 'grass') {
      const n = lod.geometry.attributes.normal;
      const a = new THREE.Vector2(n.getX(0), n.getZ(0)).normalize();
      const b = new THREE.Vector2(n.getX(6), n.getZ(6)).normalize();
      assert(Math.abs(a.dot(b)) < 0.01, 'two blade wedges cross instead of disappearing from one heading');
    }
    if (label === 'qin-han-millet-crops') {
      assert.match(compile(lod.proxy.material).vertexShader, /uCropWind/);
      const box = lod.geometry.boundingBox;
      const sourceBox = source.geometry.boundingBox;
      assert(box.max.y > sourceBox.max.y * 0.93 && box.max.y <= sourceBox.max.y, 'millet panicle height reads from afar');
    }
  }
  const leaves = entry(leaf);
  const leafShader = compile(leaf.material).vertexShader;
  const fade = 'smoothstep(' + fadeStart.toFixed(1) + ', ' + fadeEnd.toFixed(1) + ', leafDist)';
  const bendAt = leafShader.indexOf('transformed.z += fwDisp');
  assert(bendAt >= 0 && leafShader.indexOf('transformed *= 1.0 - ' + fade) > bendAt, 'leaf zeroing remains after wind bend');
  assert.match(leafShader, /modelMatrix \* instanceMatrix/);
  assert.deepEqual(Array.from(leaves.indices.slice(0, leaves.proxy.count)), [0, 1], 'only the already-zero-area leaf stops submitting');
  place(0, -20); visibility.update(camera);
  assert.deepEqual(Array.from(leaves.indices.slice(0, leaves.proxy.count)), [0, 1, 2], 'culled leaf resumes within its visible range');
  assert.equal(leaf.count, 3);
  assert.equal(leaves.lod, undefined);
  place(0, 0); visibility.update(camera);

  const e = entry(bamboo), saved = bamboo.material;
  const sourcePositions = bamboo.geometry.attributes.position.array.slice();
  const testRay = () => query.intersectObject(bamboo, true).map(hit => hit.instanceId);
  visibility.render({ render() {
    assert.notEqual(bamboo.material, saved, 'source temporarily excluded from submissions');
    assert.deepEqual(testRay(), rayIds, 'original meshes and ID semantics are kept during submission');
  } }, camera);
  assert.equal(bamboo.material, saved);
  assert.deepEqual(bamboo.geometry.attributes.position.array, sourcePositions);
  assert.deepEqual(testRay(), rayIds);

  // Move the camera through both sides of the hysteresis band without rebuilding.
  const first = e.bounds.subarray(0, 6);
  const nearFaceZ = first[5], rule = rules.villageBamboo;
  const step = (d, far) => {
    place(0, nearFaceZ + d); visibility.update(camera);
    const bucket = far ? e.lod : e;
    assert(bucket.indices.subarray(0, bucket.proxy.count).includes(0), 'culm uses ' + (far ? 'far' : 'near') + ' at ' + d + 'm');
  };
  step(rule.distance, false);
  step(rule.distance + rule.hysteresis + 2, true);
  step(rule.distance, true);
  step(rule.distance - rule.hysteresis - 2, false);

  // Same camera, no new culling: color attribute versions alone drive refresh.
  const srcColor = bamboo.geometry.attributes.color;
  const spring = srcColor.array.slice();
  const proxyColor = e.lod.geometry.attributes.color;
  const springProxy = proxyColor.array.slice();
  srcColor.array.fill(0.30);
  srcColor.needsUpdate = true;
  visibility.update(camera);
  assert.notDeepEqual(proxyColor.array, springProxy);
  srcColor.array.set(spring);
  srcColor.needsUpdate = true;
  visibility.update(camera);
  assert.deepEqual(proxyColor.array, springProxy, 'return to original season restores exact far colors');
} finally {
  visibility.dispose();
  wind.dispose();
  crops.dispose();
}
console.log('PASS round10 foliage: actual sources, orthogonal grass, shared shader, conservative leaves, stable LOD, raycast identity and color restoration');
