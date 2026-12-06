import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { Heightfield } from '../src/player/collision.js';
import { createPhenologySystem } from '../src/systems/phenology-mist.js';
import { createCliff } from '../src/world/cliff.js';
import { createFlora } from '../src/world/flora.js';
import { segmentDistance } from '../src/world/hinterland.js';
import { createFarPeachTreeGeometry, syncLodVertexColors } from '../src/world/lod-geometries.js';
import { createProps } from '../src/world/props.js';
import { optimizeStaticVisibility } from '../src/world/static-visibility.js';
import { createRiverCurve, sampleRiverSpine } from '../src/world/stream.js';
import { createHeightFunction, createRiverDistance } from '../src/world/terrain.js';
import { createVillage } from '../src/world/village.js';

const ctx = new Proxy({
  createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  createRadialGradient: () => ({ addColorStop() {} })
}, { get: (target, name) => target[name] ?? (() => {}) });
globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
const world = JSON.parse(readFileSync(new URL('../src/data/world.json', import.meta.url), 'utf8'));
const curve = createRiverCurve(world.stream.points);
const distanceToRiver = createRiverDistance(sampleRiverSpine(curve, 160));
const height = createHeightFunction(world.terrain, distanceToRiver);
const grid = new THREE.PlaneGeometry(world.terrain.size, world.terrain.size, world.terrain.segments, world.terrain.segments);
grid.rotateX(-Math.PI / 2);
const gp = grid.attributes.position;
const field = new Heightfield(world.terrain.size, world.terrain.segments,
  Float32Array.from({ length: gp.count }, (_, i) => height(gp.getX(i), gp.getZ(i))));
grid.dispose();
const cliff = createCliff(world.cliff, field);
const village = createVillage(world.village, field, world.terrain.pond);
const props = createProps(world.props, field, village.houseInfo, village.plots, village.road);
const basin = world.terrain.basin;
const spawn = world.player.spawn;
const nearTree = (x, z) => Math.hypot(x - spawn.x, z - spawn.z) < 34
  || Math.hypot(x - cliff.slit.x, z - cliff.slit.z) < 40
  || world.village.road.points.some((p, i, a) => i > 0 && segmentDistance(x, z, a[i - 1], p) < 20);
const flora = createFlora(world.flora, {
  half: field.half,
  sample: (x, z) => field.sample(x, z),
  slope: (x, z) => (Math.hypot(x - basin.x, z - basin.z) < basin.inner * 1.05 ? 9 : field.slope(x, z))
}, distanceToRiver, curve, spawn, nearTree);

const bytes = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
const exact = (a, b, label) => assert(bytes(a).equals(bytes(b)), label);
const lum = (attr, i) => 0.2126 * attr.getX(i) + 0.7152 * attr.getY(i) + 0.0722 * attr.getZ(i);
const meshes = flora.group.children.slice();
const propMesh = props.group.getObjectByName('village-props');
const propPos = propMesh.geometry.attributes.position;
const propCol = propMesh.geometry.attributes.color;
const treeMarks = props.marks.filter(m => m.kind === 'tree');
const tp = world.props.tree;
const propsPuffSize = 48 * 3;
const propsLimbSize = 6 * 24 * 3;
const puffCount = t => 1 + tp.satellitePuffs + (t.blossom ? tp.bloomPuffs : 0);
const propTreeStart = propPos.count - treeMarks.reduce((n, t) => n + propsLimbSize + puffCount(t) * propsPuffSize, 0);

// A+B fingerprint excludes crown colors but includes the full baked positions,
// normals, all instance matrices/colors, collision reservations and untouched props.
const hash = createHash('sha256');
for (const m of meshes) {
  hash.update(m.name).update(String(m.count));
  for (const a of [m.geometry.attributes.position, m.geometry.attributes.normal, m.instanceMatrix, m.instanceColor]) hash.update(bytes(a.array));
}
hash.update(JSON.stringify(flora.blockers)).update(JSON.stringify(props.marks)).update(JSON.stringify(props.blockers));
hash.update(bytes(propPos.array)).update(bytes(propMesh.geometry.attributes.normal.array));
hash.update(bytes(propCol.array.subarray(0, propTreeStart * 3)));
assert.equal(hash.digest('hex'), '0e886e1010f8495c953d83e15d37b339535205e84dc1da526227e982e935107f',
  'A+B layout, exact positions, matrices, normals, reservations and non-tree props are unchanged');

function assertPuff(pos, col, start, count, minDelta, label) {
  const shared = new Map();
  let low = Infinity, high = -Infinity;
  for (let i = start; i < start + count; i++) {
    low = Math.min(low, pos.getY(i));
    high = Math.max(high, pos.getY(i));
    const key = [pos.getX(i), pos.getY(i), pos.getZ(i)].join(',');
    const old = shared.get(key);
    if (old !== undefined) {
      assert(col.getX(i) === col.getX(old) && col.getY(i) === col.getY(old) && col.getZ(i) === col.getZ(old),
        label + ': coincident vertices must no longer jump in color across adjacent faces');
    } else shared.set(key, i);
  }
  let topSum = 0, topCount = 0, botSum = 0, botCount = 0;
  for (const i of shared.values()) {
    const h = (pos.getY(i) - low) / (high - low);
    if (h > 0.78) { topSum += lum(col, i); topCount++; }
    if (h < 0.22) { botSum += lum(col, i); botCount++; }
  }
  const top = topSum / topCount, bottom = botSum / botCount;
  const delta = top - bottom;
  assert(delta > minDelta && top > bottom * 1.14,
    label + ': crown top remains brighter than the underbelly (' + delta.toFixed(3) + ')');
  return delta;
}

const crownSize = 20 * 3;
let peachDelta = Infinity, propDelta = Infinity, sourceTris = 0;
assert.equal(meshes.filter(m => m.name.startsWith('tree-near-')).length, 4);
assert.equal(meshes.filter(m => m.name.startsWith('tree-far-')).length, 6);
for (const m of meshes) {
  const { position, color } = m.geometry.attributes;
  const near = m.name.startsWith('tree-near-');
  const nTris = position.count / 3;
  assert(near ? nTris === 232 : nTris === 124 || nTris === 138, m.name + ' keeps its original topology');
  assert(m.isInstancedMesh && m.material.isMeshLambertMaterial && m.material.vertexColors);
  assert.deepEqual(Object.keys(m.geometry.attributes).sort(), ['color', 'normal', 'position'], 'no extra GPU attribute');
  const budStart = position.count - 3 * (near || nTris === 138 ? 8 : 4);
  const blossomStart = budStart - crownSize * (near ? 7 : 4);
  for (let i = blossomStart; i < budStart; i += crownSize) {
    peachDelta = Math.min(peachDelta, assertPuff(position, color, i, crownSize, 0.09, m.name));
  }
  assert.deepEqual(m.geometry.userData.peachColorBands, { blossomStart, budStart }, m.name + ' records bloom and bud vertex ranges');
  sourceTris += nTris * m.count;
}
assert.equal(props.group.children.length, 1, 'street crowns still share the props batch');
assert(treeMarks.some(t => t.blossom), 'village fixture contains flowering trees');
let off = propTreeStart;
const villageBloomStarts = [];
for (const t of treeMarks) {
  off += propsLimbSize;
  for (let k = 0; k < puffCount(t); k++, off += propsPuffSize) {
    if (k > tp.satellitePuffs) villageBloomStarts.push(off);
    // Village leaves carry lower-albedo species colors; the relative contrast
    // assertion prevents a graduated but visually flat tone on dark foliage.
    propDelta = Math.min(propDelta, assertPuff(propPos, propCol, off, propsPuffSize, 0.02, 'village crown'));
  }
}
assert.equal(off, propPos.count, 'all original village crown slots covered');

const scene = new THREE.Scene();
scene.add(flora.group, props.group);
const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 800);
camera.position.set(18, 8.5, 196);
camera.lookAt(18, 5, 96);
const visibility = optimizeStaticVisibility(scene, {
  getLod: mesh => mesh.name.startsWith('tree-far-') ? {
    geometry: createFarPeachTreeGeometry(mesh), distance: 128, hysteresis: 14,
    syncGeometry: (source, lod) => syncLodVertexColors(source, lod, lod.userData.splitY)
  } : null
});
assert(visibility.update(camera));
const lodEntries = visibility.entries.filter(e => e.source.name.startsWith('tree-far-'));
assert.equal(lodEntries.length, 6, 'all far batches keep their existing LOD');
for (const { lod } of lodEntries) {
  const { position, color } = lod.geometry.attributes;
  assert.equal(position.count / 3, 44);
  assert(lum(color, 8 * 3) > lum(color, 9 * 3), 'simplified peach top remains brighter than its side');
}
const farCount = lodEntries.reduce((n, e) => n + e.lod.proxy.count, 0);
assert(farCount > 0, 'camera exercises the far LOD');
const counts = visibility.entries.map(e => [e.proxy.count, e.lod?.proxy.count]);

// Deliberately misleading RGB: white flower and bud must recolor by generation
// role, a pink wooden vertex must remain wood. A legacy mesh still uses RGB.
const sample = meshes[0];
const tagged = sample.geometry.clone();
const { blossomStart, budStart } = tagged.userData.peachColorBands;
const taggedColor = tagged.attributes.color;
taggedColor.setXYZ(0, 0.85, 0.33, 0.48);
taggedColor.setXYZ(blossomStart, 0.92, 0.92, 0.92);
taggedColor.setXYZ(budStart, 0.93, 0.93, 0.93);
const legacy = new THREE.BufferGeometry();
legacy.setAttribute('color', new THREE.Float32BufferAttribute([0.85, 0.33, 0.48, 0.15, 0.45, 0.2, 0.14, 0.09, 0.06], 3));
flora.group.add(new THREE.Mesh(tagged), new THREE.Mesh(legacy));

const phenology = createPhenologySystem({ world, field, riverCurve: curve, flora, props, doc: null, win: null });
const sourceColors = meshes.map(m => m.geometry.attributes.color);
const lodColors = lodEntries.map(e => e.lod.geometry.attributes.color);
const targets = [...sourceColors, ...lodColors, propCol, taggedColor, legacy.attributes.color];
const spring = targets.map(attr => attr.array.slice());
const vertexBytes = (attr, i) => attr.array.subarray(i * 3, (i + 1) * 3);
let previous = spring;
for (const season of ['summer', 'autumn', 'winter', 'spring']) {
  const versions = lodColors.map(attr => attr.version);
  assert(phenology.setPhenology(season));
  assert(visibility.update(camera));
  assert.deepEqual(visibility.entries.map(e => [e.proxy.count, e.lod?.proxy.count]), counts, 'no crop or bucket churn across season changes');
  for (let i = 0; i < lodColors.length; i++) {
    assert(lodColors[i].version > versions[i], 'real LOD refresh signals color upload');
    assert(!bytes(lodColors[i].array).equals(bytes(previous[sourceColors.length + i])), 'far LOD color actually changes');
    // A simplified woody stem must not average a blossom's snow, green or autumn color.
    exact(lodColors[i].array.subarray(0, 8 * 3 * 3), spring[sourceColors.length + i].subarray(0, 8 * 3 * 3), 'LOD bark remains seasonal-neutral');
  }
  for (let i = 0; i < sourceColors.length; i++) {
    const { blossomStart } = meshes[i].geometry.userData.peachColorBands;
    exact(sourceColors[i].array.subarray(0, 3 * blossomStart), spring[i].subarray(0, 3 * blossomStart), 'source trunk colors remain byte-exact');
    if (season !== 'spring') for (let v = blossomStart; v < sourceColors[i].count; v++) {
      assert(!bytes(vertexBytes(sourceColors[i], v)).equals(bytes(spring[i].subarray(v * 3, (v + 1) * 3))), 'every marked crown/bud vertex recolors');
    }
  }
  if (season === 'summer') for (const start of villageBloomStarts) {
    for (let v = start; v < start + propsPuffSize; v++) {
      assert.equal(propCol.getY(v), Math.fround(0.25), 'village crown shading keeps flower vertices in their summer color band');
    }
  }
  if (season === 'spring') {
    for (let i = 0; i < targets.length; i++) exact(targets[i].array, spring[i], 'spring returns byte-for-byte at batch ' + i);
  } else {
    assert.equal(taggedColor.getX(0), Math.fround(0.85), 'tagged bark ignores misleading pink RGB');
    assert.notEqual(taggedColor.getX(blossomStart), Math.fround(0.92), 'white bloom follows its marker');
    assert.notEqual(taggedColor.getX(budStart), Math.fround(0.93), 'white bud follows its marker');
    assert.notEqual(legacy.attributes.color.getX(0), Math.fround(0.85), 'legacy pink material still follows color fallback');
  }
  previous = targets.map(attr => attr.array.slice());
}
phenology.dispose();
visibility.dispose();
console.log('C canopies OK: ' + sourceTris + ' total unculled peach tris across 10 source batches; 44 tris/LOD, ' + farCount + ' far instances in fixture.');
console.log('Minimum top–bottom luminance: peach ' + peachDelta.toFixed(3) + ', village ' + propDelta.toFixed(3) + '; four-season upload and exact spring round-trip.');
