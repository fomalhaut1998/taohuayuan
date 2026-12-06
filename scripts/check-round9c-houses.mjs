import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createVillage } from '../src/world/village.js';
import { createArchitecturalCraft } from '../src/systems/architectural-craft.js';
import { createPhenologySystem } from '../src/systems/phenology-mist.js';

const context = new Proxy({
  createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  createRadialGradient: () => ({ addColorStop() {} })
}, { get: (target, name) => target[name] ?? (() => {}) });
globalThis.document = { createElement: () => ({ getContext: () => context }) };
const world = JSON.parse(readFileSync(new URL('../src/data/world.json', import.meta.url), 'utf8'));
const field = { sample: () => 0 };
const village = createVillage(structuredClone(world.village), field, world.terrain.pond);
const getMesh = name => village.group.getObjectByName(name);
const tiles = getMesh('houses-tiles');
const { position, normal, color } = tiles.geometry.attributes;
const ranges = tiles.geometry.userData.houseTriangleRanges;
assert(Array.isArray(ranges) && ranges.length === village.houseInfo.length, 'actual per-house spans must exist');
assert.equal(village.group.children.filter(m => m.name === 'houses-tiles').length, 1);
assert.equal(tiles.geometry.index, null);
assert(!Array.isArray(tiles.material));

let next = 0, caps = 0, finials = 0;
const epsilon = 0.00004;
const near = (a, b) => Math.abs(a - b) < epsilon;
const point = i => new THREE.Vector3().fromBufferAttribute(position, i);

function assertClosedCap(firstTriangle, inward, label) {
  const allPoints = new Map(), edges = new Map(), faces = [];
  for (let t = firstTriangle; t < firstTriangle + 4; t++) {
    const face = [point(t * 3), point(t * 3 + 1), point(t * 3 + 2)];
    const keys = face.map(p => p.toArray().join(','));
    for (let j = 0; j < 3; j++) {
      allPoints.set(keys[j], face[j]);
      const k = [keys[j], keys[(j + 1) % 3]].sort().join('|');
      edges.set(k, (edges.get(k) ?? 0) + 1);
    }
    faces.push(face);
  }
  assert.equal(allPoints.size, 4, label + ' tetrahedron has four distinct corners');
  assert.equal(edges.size, 6, label + ' every edge belongs to the closed cap');
  assert([...edges.values()].every(n => n === 2), label + ' underside and return faces are sealed');
  const center = new THREE.Vector3();
  for (const p of allPoints.values()) center.add(p);
  center.multiplyScalar(0.25);
  for (let j = 0; j < faces.length; j++) {
    const [a, b, c] = faces[j];
    const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    assert(n.dot(a.clone().sub(center)) > 0, label + ' each face winds outward');
    assert(n.dot(new THREE.Vector3().fromBufferAttribute(normal, (firstTriangle + j) * 3)) > 0.999, label + ' authored normals match');
    if (j === 0) assert(n.dot(inward) < -0.999, label + ' end face looks away from the roof');
  }
  assert(faces.some((_, j) => normal.getY((firstTriangle + j) * 3) < -0.1), label + ' underside visible from low angles');
}

for (const [houseIndex, { start, count }] of ranges.entries()) {
  assert.equal(start, next, 'house spans are contiguous');
  assert(Number.isInteger(count) && count > 0 && count <= 640, 'actual roof triangles at house ' + houseIndex + ': ' + count);
  next += count;
  const h = village.houseInfo[houseIndex];
  if (h.roofMat === 'thatch') continue;
  const cs = Math.cos(h.rot), sn = Math.sin(h.rot);
  const baseY = h.gy + h.h - 0.16;
  const xRidge = h.roofStyle === 'xieshan' ? h.w * 0.29
    : (h.roofStyle === 'yingshan' ? h.w + 0.16 : h.w + h.overhang * 2) * 0.5;
  const lipZ = h.d * 0.5 + h.overhang + 0.037;
  const localX = i => (position.getX(i) - h.x) * cs - (position.getZ(i) - h.z) * sn;
  const localZ = i => (position.getX(i) - h.x) * sn + (position.getZ(i) - h.z) * cs;
  for (const side of [-1, 1]) {
    let eaveCount = 0, ridgeTip = false;
    for (let triangle = start; triangle < next; triangle++) {
      const a = triangle * 3;
      if (near(localZ(a), side * lipZ) && near(localZ(a + 1), side * lipZ) && near(localZ(a + 2), side * lipZ)
        && Math.abs(position.getY(a) - baseY) < 0.1) {
        assert(triangle + 4 <= next, 'closed cap stays in its own house span');
        assertClosedCap(triangle, new THREE.Vector3(-side * sn, 0, -side * cs), 'house ' + houseIndex + ' eave cap');
        eaveCount++;
        triangle += 3;
      }
      for (let i = a; i < a + 3; i++) {
        if (side * localX(i) > xRidge && Math.abs(localZ(i)) < 0.07 && position.getY(i) > baseY + h.roofHeight + 0.29) ridgeTip = true;
      }
    }
    assert(eaveCount >= 9, 'both tiled eaves retain a row of aligned visible ends');
    assert(ridgeTip, 'each tiled ridge end has a narrow lifted finial');
    caps += eaveCount;
    finials += 1;
  }
}
assert.equal(next * 3, position.count, 'spans cover the emitted roof batch exactly');

const walls = [0, 1, 2].map(i => getMesh('houses-body-' + i));
const mat0 = walls[0].material;
mat0.onBeforeCompile = s => { s.fragmentShader = '// prior hook preserved\n' + s.fragmentShader; };
mat0.customProgramCacheKey = () => 'prior-wall';
const craft = createArchitecturalCraft({ world, field, village });
assert.equal(craft.hookMaterials().wallMaterials, 5);
const shaders = walls.map(wall => {
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
  wall.material.onBeforeCompile(shader, null);
  return shader;
});
assert.match(shaders[0].fragmentShader, /prior hook preserved/);
assert.match(walls[0].material.customProgramCacheKey(), /^prior-wall\|/);
assert.equal(new Set(walls.map(w => w.material.customProgramCacheKey())).size, 3, 'stone and rammed-earth variants do not alias programs');
assert(shaders.every(s => s.vertexShader === shaders[2].vertexShader), 'C does not change wall vertices or position bounds');
assert.match(shaders[0].fragmentShader, /craftStoneJoint/);
assert.match(shaders[1].fragmentShader, /craftRammedFibre/);
assert.doesNotMatch(shaders[2].fragmentShader, /craftStoneJoint|craftRammedFibre/);
for (const shader of shaders.slice(0, 2)) {
  assert.match(shader.fragmentShader, /fwidth\(/, 'thin marks are filtered by screen-space footprint');
  assert.match(shader.fragmentShader, /craftOuterWall/, 'detail is restricted to the actual exterior wall faces');
  assert.match(shader.fragmentShader, /dampFoot.*uCraftRain/, 'weather and existing damp marks kept');
}

const phenology = createPhenologySystem({ world, field, village, doc: null, win: null });
const houseBatches = [tiles, getMesh('houses-roof'), getMesh('houses-gable'), ...walls];
const bytes = a => a && Buffer.from(a.buffer, a.byteOffset, a.byteLength);
const spring = houseBatches.map(m => ({
  visible: m.visible,
  color: bytes(m.geometry.attributes.color?.array)?.slice().toString('base64'),
  instanceColor: bytes(m.instanceColor?.array)?.slice().toString('base64')
}));
let snowy = 0;
for (const season of ['summer', 'autumn', 'winter', 'spring']) {
  assert(phenology.setPhenology(season));
  if (season === 'winter') {
    const base = new Float32Array(color.array.length);
    Buffer.from(spring[0].color, 'base64').copy(bytes(base));
    for (let v = 0; v < color.count; v++) {
      const k = v * 3;
      if (base[k] === color.array[k] && base[k + 1] === color.array[k + 1] && base[k + 2] === color.array[k + 2]) continue;
      assert(normal.getY(v) > 0.2, 'snow only hits upward roof surfaces');
      snowy++;
    }
  }
}
assert(snowy > 0);
assert.deepEqual(houseBatches.map(m => ({
  visible: m.visible,
  color: bytes(m.geometry.attributes.color?.array)?.toString('base64'),
  instanceColor: bytes(m.instanceColor?.array)?.toString('base64')
})), spring, 'spring restores all house color/instanceColor/visible bytes');
phenology.dispose();
craft.dispose();
console.log(JSON.stringify({ status: 'passed', roofTriangles: next, trianglesPerHouse: ranges.map(r => r.count), sealedTileEnds: caps, finials, snowy }));
