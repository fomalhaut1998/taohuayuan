import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createVillage } from '../src/world/village.js';
import { createPhenologySystem } from '../src/systems/phenology-mist.js';

// Flat field + a no-op canvas let the real village and four-season pipeline run in Node.
const context = new Proxy({
  createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  createRadialGradient: () => ({ addColorStop() {} })
}, { get: (target, name) => target[name] ?? (() => {}) });
globalThis.document = { createElement: () => ({ getContext: () => context }) };
const world = JSON.parse(readFileSync(new URL('../src/data/world.json', import.meta.url), 'utf8'));
const field = { sample: () => 0 };
const village = createVillage(structuredClone(world.village), field, world.terrain.pond);
const lane = village.group.getObjectByName('lane-stones');
const roof = village.group.getObjectByName('houses-tiles');
const walls = village.group.children.filter(mesh => mesh.name.startsWith('houses-body-'));
const bytes = array => Buffer.from(array.buffer, array.byteOffset, array.byteLength);
const near = (actual, expected, label) => assert(Math.abs(actual - expected) < 1e-6,
  label + ': expected ' + expected + ', got ' + actual);

assert(lane.isInstancedMesh && lane.count > 0, 'existing lane stones remain instanced');
assert.equal(village.group.children.filter(mesh => mesh.name === lane.name).length, 1, 'one lane-stone batch');
assert(lane.material.isMeshLambertMaterial && lane.material.vertexColors, 'Lambert uses the shared contact ramp');
const { position: stonePos, normal: stoneNormal, color: stoneAO } = lane.geometry.attributes;
const unshaded = new THREE.IcosahedronGeometry(1, 0);
assert(bytes(stonePos.array).equals(bytes(unshaded.attributes.position.array)), 'stone positions stay low-poly and identical');
assert(bytes(stoneNormal.array).equals(bytes(unshaded.attributes.normal.array)), 'stone normals unchanged');
unshaded.dispose();
assert.equal(lane.geometry.index, null);
assert.equal(stoneAO.count, stonePos.count, 'exactly one RGB multiplier per existing vertex');
const contact = { low: 0, side: 0, cap: 0 };
for (let i = 0; i < stoneAO.count; i++) {
  const y = stonePos.getY(i), shade = stoneAO.getX(i);
  assert.equal(shade, stoneAO.getY(i), 'no contact tint in green');
  assert.equal(shade, stoneAO.getZ(i), 'no contact tint in blue');
  if (y < -0.48) {
    near(shade, 0.82, 'stone base contact');
    contact.low++;
  } else if (y === 0) {
    assert(shade > 0.89 && shade < 0.92, 'stone flank has a gentle intermediate tone');
    contact.side++;
  } else if (y >= 0.52) {
    assert.equal(shade, 1, 'stone cap keeps the full four-season color');
    contact.cap++;
  }
}
assert(Object.values(contact).every(count => count > 0), 'base, flank and cap samples found');

// Transform one real xieshan front fascia back to house coordinates; separate it from the slopes/finials.
const house = village.houseInfo.find(h => h.roofStyle === 'xieshan');
assert(house, 'fixture has a xieshan roof');
const { position: roofPos, normal: roofNormal, color: roofColor } = roof.geometry.attributes;
const halfW = house.w / 2 + house.overhang;
const edgeZ = house.d / 2 + house.overhang - 0.03;
const edgeY = house.gy + house.h - 0.175;
const fasciaRGB = new THREE.Color(house.roofColorDark || world.village.houses.roofDark)
  .lerp(new THREE.Color(house.roofColor || world.village.houses.roof), 0.3).toArray();
const c = Math.cos(house.rot), s = Math.sin(house.rot), halfTrim = 0.035, eps = 4e-5;
const fascia = { under: [], top: [], side: [] };
for (let i = 0; i < roofPos.count; i++) {
  const dx = roofPos.getX(i) - house.x, dz = roofPos.getZ(i) - house.z;
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  if (Math.abs(Math.abs(lx) - halfW) > eps || Math.abs(Math.abs(lz - edgeZ) - halfTrim) > eps
    || Math.abs(Math.abs(roofPos.getY(i) - edgeY) - halfTrim) > eps) continue;
  const ny = roofNormal.getY(i);
  const part = ny < -0.99 ? 'under' : ny > 0.99 ? 'top' : 'side';
  fascia[part].push(i);
  for (let k = 0; k < 3; k++) {
    near(roofColor.array[i * 3 + k], fasciaRGB[k] * (part === 'under' ? 0.91 : 1), 'fascia ' + part);
  }
}
assert.deepEqual(Object.values(fascia).map(indices => indices.length), [6, 6, 24], 'only the underside of the existing fascia box darkens');

const laneBase = lane.instanceColor.array.slice();
const laneMatrix = lane.instanceMatrix.array.slice();
const laneGray = stoneAO.array.slice();
const laneCount = lane.count;
const roofBase = roofColor.array.slice();
assert(walls.length >= 3, 'fixture covers all wall archetypes');
const wallBase = walls.map(wall => wall.geometry.attributes.color.array.slice());
const phenology = createPhenologySystem({ world, field, village, doc: null, win: null });
const activePalette = array => bytes(array.subarray(0, laneCount * 3)).toString('base64');
const palettes = new Set([activePalette(laneBase)]);
for (const season of ['summer', 'autumn', 'winter', 'spring']) {
  assert(phenology.setPhenology(season), 'real phenology accepted ' + season);
  assert(bytes(laneGray).equals(bytes(stoneAO.array)), 'baked lane contact is independent of season');
  assert(bytes(laneMatrix).equals(bytes(lane.instanceMatrix.array)) && lane.count === laneCount,
    'season changes no stone layout or instancing');
  for (let i = 0; i < walls.length; i++) {
    assert(bytes(wallBase[i]).equals(bytes(walls[i].geometry.attributes.color.array)), 'existing wall-foot pigment stays intact');
  }
  if (season === 'winter') {
    let roofSnow = 0;
    for (let i = 0; i < roofColor.count; i++) {
      const k = i * 3;
      if (roofColor.array[k] === roofBase[k] && roofColor.array[k + 1] === roofBase[k + 1]
        && roofColor.array[k + 2] === roofBase[k + 2]) continue;
      assert(roofNormal.getY(i) > 0.2, 'snow never paints the eave contact face');
      roofSnow++;
    }
    assert(roofSnow > 0 && fascia.top.some(i => roofColor.getX(i) > roofBase[i * 3]), 'the original upward snow color still reaches fascia tops');
  } else {
    assert(bytes(roofBase).equals(bytes(roofColor.array)), 'roof baseline including shaded eaves is restored outside winter');
  }
  const palette = activePalette(lane.instanceColor.array);
  if (season === 'spring') {
    assert(bytes(laneBase).equals(bytes(lane.instanceColor.array)), 'spring restores the exact stone instance colors');
  } else {
    assert(!palettes.has(palette), 'visible stone instance colors remain distinct in ' + season);
    palettes.add(palette);
  }
}
phenology.dispose();
console.log('Village baked contacts OK: ' + stonePos.count / 3 + ' stone triangles × ' + laneCount
  + ' instances in one batch, underside-only fascia shade, four stone palettes and exact spring return.');
