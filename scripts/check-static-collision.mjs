import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createHeightFunction, createRiverDistance } from '../src/world/terrain.js';
import { createRiverCurve, sampleRiverSpine, createStream } from '../src/world/stream.js';
import { Heightfield } from '../src/player/collision.js';
import { createVillage } from '../src/world/village.js';
import { createProps } from '../src/world/props.js';
import { createCliff } from '../src/world/cliff.js';
import { createHinterland } from '../src/world/hinterland.js';
import { createVillageScenes } from '../src/world/village-scenes.js';
import { createMysteries } from '../src/world/mysteries.js';
import { createVillageLife } from '../src/world/village-life.js';
import { createFlora } from '../src/world/flora.js';
import { createBoats } from '../src/world/boats.js';
import { createExteriorExploration } from '../src/world/exterior-exploration.js';
import { createHabitatDetails } from '../src/world/habitat-details.js';
import { createPondLife } from '../src/world/pond-life.js';
import { createWaterworks } from '../src/world/waterworks.js';
import { createLeisureGrove } from '../src/world/leisure-grove.js';
import { createHospitalityFeast } from '../src/world/hospitality-feast.js';
import { createQinHanHomestead } from '../src/world/qin-han-homestead.js';
import { createQinHanCompletion } from '../src/world/qin-han-village-completion.js';
import { createEasterEggs } from '../src/world/easter-eggs.js';
import { createValleyBorderlands } from '../src/world/valley-borderlands.js';
import { createQianmoPaths } from '../src/world/qianmo-paths.js';
import { createOuterWilds } from '../src/world/outer-wilds.js';
import { createDeepHollows } from '../src/world/deep-hollows.js';
import { createWildsEasterEggs } from '../src/world/wilds-easter-eggs.js';
import { createWulingOutskirts } from '../src/world/wuling-outskirts.js';
import { createHouseInteriors } from '../src/world/house-interiors.js';
import { createPeople } from '../src/world/people.js';
import { createBarrier } from '../src/systems/barrier.js';
import { createCommunityActorPool } from '../src/systems/community-actors.js';
import { registerExtraRegions } from '../src/bootstrap/world-registry.js';
import { attachGroundSurface } from '../src/world/ground-surface.js';
import { collectDiscoveryTargets, discoveryScore } from '../src/systems/discovery-targets.js';

const world = JSON.parse(readFileSync(new URL('../src/data/world.json', import.meta.url), 'utf8'));
const ctx = new Proxy({}, { get: () => () => ctx });
globalThis.document = { createElement: () => ({ getContext: () => ctx }) };

// Build full production world matching src/main.js
const riverCurve = createRiverCurve(world.stream.points);
const riverSpine = sampleRiverSpine(riverCurve, 160);
const distanceToRiver = createRiverDistance(riverSpine);
const heightFn = createHeightFunction(world.terrain, distanceToRiver);
const grid = new THREE.PlaneGeometry(world.terrain.size, world.terrain.size, world.terrain.segments, world.terrain.segments);
grid.rotateX(-Math.PI / 2);
const heights = new Float32Array(grid.attributes.position.count);
for (let i = 0; i < heights.length; i++) {
  heights[i] = heightFn(grid.attributes.position.getX(i), grid.attributes.position.getZ(i));
}
const field = new Heightfield(world.terrain.size, world.terrain.segments, heights);
const stream = createStream(world.stream, world.terrain, riverCurve);
const cliff = createCliff(world.cliff, field);
const village = createVillage(world.village, field, world.terrain.pond);
const basin = world.terrain.basin;
const floraField = {
  half: field.half,
  sample: (x, z) => field.sample(x, z),
  slope: (x, z) => {
    const dx = x - basin.x, dz = z - basin.z;
    if (dx * dx + dz * dz < (basin.inner * 1.05) * (basin.inner * 1.05)) return 9;
    return field.slope(x, z);
  }
};
const flora = createFlora(world.flora, floraField, distanceToRiver, riverCurve, world.player.spawn, () => true);
const props = createProps(world.props, field, village.houseInfo, village.plots, village.road);
const hinterland = createHinterland(world.hinterland, field, distanceToRiver, world, village, props, cliff);
const villageScenes = createVillageScenes(world, field, distanceToRiver, village, props, cliff, hinterland);
const mysteryWorld = createMysteries(world, field, distanceToRiver, village, props, cliff, hinterland, villageScenes, flora);
const villageLife = createVillageLife(world, field, distanceToRiver, village, props, cliff, hinterland, villageScenes, mysteryWorld);
const boats = createBoats(world.boats, stream, world.terrain, riverCurve, field);
const exterior = createExteriorExploration(world, field, distanceToRiver, riverCurve, flora, boats, cliff);
const habitatDetails = createHabitatDetails({
  world, field, distanceToRiver, riverCurve, flora, hinterland, village, villageScenes, villageLife, props, boats, cliff, exterior
});

const groundSurface = attachGroundSurface(field, { world, village, props, exterior });
const actorGroup = new THREE.Group();
const actorRig = createCommunityActorPool(actorGroup, 64);
const communityOptions = {
  world, field, distanceToRiver, riverCurve, stream, flora,
  village, props, hinterland, villageScenes, villageLife, mysteryWorld, boats, cliff, exterior, habitatDetails, actorRig
};

const pondLife = createPondLife({ ...communityOptions, reservations: [] });
const waterworks = createWaterworks({ ...communityOptions, reservations: [pondLife] });
const leisureGrove = createLeisureGrove({ ...communityOptions, reservations: [pondLife, waterworks] });
const hospitalityFeast = createHospitalityFeast({ ...communityOptions, reservations: [pondLife, waterworks, leisureGrove], targetBlockers: leisureGrove.blockers });
const qinHanHomestead = createQinHanHomestead({ ...communityOptions, pondLife, leisureGrove, reservations: [pondLife, waterworks, leisureGrove, hospitalityFeast] });
const qinHanCompletion = createQinHanCompletion({
  world, field, village, props, leisureGrove, qinHanHomestead, actorRig,
  blockers: cliff.blockers.concat(village.blockers, qinHanHomestead.blockers, leisureGrove.blockers)
});
registerExtraRegions(leisureGrove, [qinHanHomestead, { targets: qinHanCompletion.targets }]);
const easterEggs = createEasterEggs({ ...communityOptions, pondLife, waterworks, leisureGrove, qinHanHomestead, reservations: [pondLife, waterworks, leisureGrove, hospitalityFeast, qinHanHomestead] });
const valleyBorderlands = createValleyBorderlands({ ...communityOptions, pondLife, waterworks, leisureGrove, hospitalityFeast, qinHanHomestead, qinHanCompletion, easterEggs, reservations: [pondLife, waterworks, leisureGrove, hospitalityFeast, qinHanHomestead, easterEggs] });
const qianmoPaths = createQianmoPaths({ ...communityOptions, terrain: { field }, colorAt: () => {}, scatter: {}, pondLife, waterworks, leisureGrove, hospitalityFeast, qinHanHomestead, easterEggs, valleyBorderlands });
const outerWilds = createOuterWilds({ ...communityOptions, pondLife, waterworks, leisureGrove, hospitalityFeast, qinHanHomestead, qinHanCompletion, easterEggs, valleyBorderlands, qianmoPaths, reservations: [pondLife, waterworks, leisureGrove, hospitalityFeast, qinHanHomestead, easterEggs, valleyBorderlands] });
const deepHollows = createDeepHollows({ ...communityOptions, valleyBorderlands, outerWilds, reservations: [pondLife, waterworks, leisureGrove, hospitalityFeast, qinHanHomestead, easterEggs, valleyBorderlands, outerWilds] });
const wildsEasterEggs = createWildsEasterEggs({ ...communityOptions, valleyBorderlands, outerWilds, deepHollows });
const wulingOutskirts = createWulingOutskirts({ ...communityOptions, leisureGrove, hospitalityFeast, qinHanHomestead, qinHanCompletion, qianmoPaths, outerWilds });
const houseInteriors = createHouseInteriors({ world, field, village, valleyBorderlands, outerWilds });

registerExtraRegions(leisureGrove, [
  easterEggs, valleyBorderlands, { targets: qianmoPaths.targets },
  outerWilds, deepHollows, wildsEasterEggs, wulingOutskirts, houseInteriors,
  { blockers: qinHanCompletion.blockers },
  { blockers: props.blockers },
  { blockers: villageScenes.detailBlockers },
  { blockers: village.floraBlockers },
  { blockers: flora.blockers },
  { blockers: boats.blockers }
]);
groundSurface.register({ leisureGrove, valleyBorderlands, qianmoPaths, outerWilds, deepHollows, wulingOutskirts });
if (village.wallBlockers && village.wallBlockers.length) {
  village.blockers.splice(0, village.blockers.length, ...village.wallBlockers);
}

const colliders = cliff.blockers.concat(
  village.blockers, hinterland.blockers, villageScenes.blockers, mysteryWorld.blockers,
  villageLife.blockers, exterior.blockers, pondLife.blockers, waterworks.blockers, leisureGrove.blockers
);
const barrier = createBarrier(colliders);
const PLAYER_R = 0.34;

function resolveHit(p, r = PLAYER_R) {
  const ox = p.x, oz = p.z;
  barrier.resolve(p, r);
  return Math.hypot(p.x - ox, p.z - oz) > 1e-6;
}

function hitDetails(x, y, z, r = PLAYER_R) {
  const hits = [];
  for (const b of colliders) {
    if (!b || b.disabled || !(b.hw > 0 && b.hd > 0)) continue;
    const dx = x - b.x, dz = z - b.z;
    const ca = Math.cos(b.rot || 0), sa = Math.sin(b.rot || 0);
    const lx = dx * ca - dz * sa, lz = dx * sa + dz * ca;
    if (Math.abs(lx) < b.hw + r && Math.abs(lz) < b.hd + r) {
      hits.push(`${b.source || b.tag || b.part || 'anon'}(${b.x.toFixed(1)},${b.z.toFixed(1)},hw=${b.hw.toFixed(2)},hd=${b.hd.toFixed(2)})`);
    }
  }
  return hits.join(', ');
}

function walkIntoBlocker(b, label) {
  const rot = b.rot || 0;
  // Approach along local +X axis from outside into blocker center
  const dirX = Math.cos(rot);
  const dirZ = -Math.sin(rot);
  const startDist = b.hw + PLAYER_R + 1.2;
  const p = {
    x: b.x + dirX * startDist,
    y: Number.isFinite(b.minY) ? b.minY + 0.15 : field.sample(b.x, b.z),
    z: b.z + dirZ * startDist,
    vx: -dirX * 3,
    vz: -dirZ * 3
  };
  let hit = false;
  for (let i = 0; i < 45; i++) {
    p.x -= dirX * 0.08;
    p.z -= dirZ * 0.08;
    if (resolveHit(p, PLAYER_R)) hit = true;
  }
  const dx = p.x - b.x;
  const dz = p.z - b.z;
  const c = Math.cos(rot), s = Math.sin(rot);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const inside = Math.abs(lx) < b.hw + PLAYER_R - 0.03 && Math.abs(lz) < b.hd + PLAYER_R - 0.03;
  assert(hit && !inside, `${label} failed to stop walking player (hit=${hit}, lx=${lx.toFixed(2)}, lz=${lz.toFixed(2)}, hw=${b.hw.toFixed(2)}, hd=${b.hd.toFixed(2)})`);
}

// 1. Validate every active collider has finite numeric fields and minY <= maxY
for (let i = 0; i < colliders.length; i++) {
  const b = colliders[i];
  if (b.disabled) continue;
  assert([b.x, b.z, b.hw, b.hd].every(Number.isFinite) && b.hw > 0 && b.hd > 0, `collider[${i}] invalid footprint (${b.source || b.tag || 'anon'})`);
  if (b.minY != null) assert(Number.isFinite(b.minY), `collider[${i}] non-finite minY`);
  if (b.maxY != null) assert(Number.isFinite(b.maxY), `collider[${i}] non-finite maxY`);
  if (b.minY != null && b.maxY != null) assert(b.minY <= b.maxY, `collider[${i}] minY > maxY (${b.source || b.tag})`);
}

// 2. Verify representative newly-added static colliders across ALL world regions
const mustExistSources = [
  // props.js
  'props-well', 'props-mill', 'props-thresh-hay', 'props-thresh-roller',
  'props-fence', 'props-fence-seg', 'props-vat', 'props-woodpile', 'props-woodstack',
  'props-jars', 'props-bench', 'props-coop', 'props-clothesline', 'props-basket',
  'props-haystack', 'props-stonepile', 'props-tree',
  // village flora & peach trees & boats
  'village-bamboo', 'village-mulberry', 'flora-peach', 'boat-mooring-pole-0', 'boat-0',
  // village-scenes & hospitality-feast
  'grain-drying-tray', 'tea-drying-tray', 'linen-table', 'potter-table', 'feast-jar',
  // outer-wilds
  'ow-lanke-rock', 'ow-kiln-chimney', 'ow-kiln-wood', 'ow-kiln-jar',
  'ow-dh-rail-f', 'ow-dh-fence', 'ow-dh-cairn',
  'ow-tea-col', 'ow-tea-stove', 'ow-tea-rack',
  'ow-woodhut-post', 'ow-woodhut-wood', 'ow-woodhut-stump',
  'ow-dip-tree', 'ow-ext-dip-tree',
  'ow-pine', 'ow-maple', 'ow-blossom', 'ow-bamboo', 'ow-crag',
  // deep-hollows
  'dh-altar-censer', 'dh-altar-pole', 'dh-study-col', 'dh-study-rail-n',
  'dh-spring-basin', 'dh-tea-wood', 'dh-crag',
  // wuling-outskirts
  'wuling-ferry-net-rack', 'wuling-willow', 'wuling-bamboo', 'wuling-boulder', 'wuling-raft-stake',
  // valley-borderlands
  'vb-cascade-stool', 'vb-cascade-rail', 'vb-pav-rail-0', 'vb-pav-crag',
  'vb-sun-basket', 'vb-hc-post', 'vb-hc-mortar', 'vb-bamboo', 'vb-crag'
];

for (const src of mustExistSources) {
  const b = colliders.find(item => item.source === src || item.part === src);
  assert(b, `missing expected collider source/part: ${src}`);
  walkIntoBlocker(b, src);
}

// Also verify qin-han-props tagged blockers
for (const tag of ['chopping-stump', 'weaving-post', 'indigo-vat', 'dye-rack', 'clay-kiln', 'pottery-table', 'field-hut-post', 'wooden-plow', 'hearth-ring', 'hearth-table']) {
  const b = colliders.find(item => item.tag === tag);
  assert(b, `missing expected qin-han-props collider tag: ${tag}`);
  walkIntoBlocker(b, tag);
}

// 3. Verify night-feast dynamic colliders toggle cleanly between day (disabled) and clear night (active)
assert(qinHanCompletion.blockers.length >= 2, 'night-feast blockers exist');
const nfBlocker = qinHanCompletion.blockers[0];
// Default daytime state: disabled -> isolated barrier with only night-feast blockers passes freely!
assert.equal(nfBlocker.disabled, true, 'night-feast blocker disabled during daytime');
{
  const nfOnlyBarrier = createBarrier(qinHanCompletion.blockers);
  const pDay = { x: nfBlocker.x, y: nfBlocker.minY + 0.15, z: nfBlocker.z, vx: 0, vz: 0 };
  const ox = pDay.x, oz = pDay.z;
  nfOnlyBarrier.resolve(pDay, PLAYER_R);
  assert.equal(Math.hypot(pDay.x - ox, pDay.z - oz) > 1e-6, false, 'daytime player passes through disabled night-feast blocker');
}
// Activate clear night -> blocks player cleanly!
qinHanCompletion.update(0.1, 1.0, { timeId: 'night', isNight: true, rain: 0, windX: 0, windZ: 0 }, { x: 0, z: 0 });
assert.equal(nfBlocker.disabled, false, 'night-feast blocker enabled on clear night');
walkIntoBlocker(nfBlocker, 'qh-night-feast-active');
// Return to daytime -> disabled again!
qinHanCompletion.update(0.1, 2.0, { timeId: 'day', isNight: false, rain: 0, windX: 0, windZ: 0 }, { x: 0, z: 0 });
assert.equal(nfBlocker.disabled, true, 'night-feast blocker re-disabled in daytime');

// 4. Verify yard fence gateways (gap=0.85) & house doorways remain 100% walkable
const yardFences = props.marks.filter(m => m.kind === 'fence' && m.gap > 0);
assert(yardFences.length > 0, 'yard fences exist');
for (let i = 0; i < yardFences.length; i++) {
  const f = yardFences[i];
  const c = Math.cos(f.rot), s = Math.sin(f.rot);
  // Walk right through local x = 0 from outside (lz = front + 0.8) to inside yard (lz = front - 0.8)
  for (let t = 0; t <= 16; t++) {
    const lz = (f.front + 0.8) - (1.6 * t / 16);
    const wx = f.x + lz * s;
    const wz = f.z + lz * c;
    const p = { x: wx, y: field.sample(wx, wz), z: wz, vx: 0, vz: 0 };
    const hit = resolveHit(p, PLAYER_R);
    assert(!hit, `yard fence #${i} gateway blocked at lz=${lz.toFixed(2)} (${wx.toFixed(2)}, ${wz.toFixed(2)}) by: ${hitDetails(wx, p.y, wz)}`);
  }
}

for (let i = 0; i < village.houseInfo.length; i++) {
  const hi = village.houseInfo[i];
  const p = { x: hi.doorX, y: hi.gy + 0.16, z: hi.doorZ, vx: 0, vz: 0 };
  const hit = resolveHit(p, PLAYER_R);
  assert(!hit, `house #${i} doorway (${hi.doorX.toFixed(2)}, ${hi.doorZ.toFixed(2)}) blocked by: ${hitDetails(hi.doorX, p.y, hi.doorZ)}`);
}

// 5. Verify village main road centerline stays clear
for (let i = 0; i <= 80; i++) {
  const rp = village.road.at(village.road.total * (i / 80));
  const p = { x: rp.x, y: field.sample(rp.x, rp.z), z: rp.z, vx: 0, vz: 0 };
  const hit = resolveHit(p, PLAYER_R);
  assert(!hit, `main village road blocked at s=${(i / 80).toFixed(2)} (${rp.x.toFixed(2)}, ${rp.z.toFixed(2)}) by: ${hitDetails(rp.x, p.y, rp.z)}`);
}

// 6. Verify low passable drying mats remain unblocked, and jump clearance works on fences/benches vs roofed well
const matMark = props.marks.find(m => m.kind === 'drying-mat');
assert(matMark, 'drying mat exists');
assert.equal(resolveHit({ x: matMark.x, y: field.sample(matMark.x, matMark.z), z: matMark.z, vx: 0, vz: 0 }, PLAYER_R), false, 'drying mat stays walkable');

const wellB = colliders.find(b => b.source === 'props-well');
const benchB = colliders.find(b => b.source === 'props-bench');
assert.equal(resolveHit({ x: benchB.x, y: benchB.maxY + 0.12, z: benchB.z, vx: 0, vz: 0, airborne: true }, PLAYER_R), false, 'jumping over stone bench succeeds');
assert.equal(resolveHit({ x: wellB.x, y: wellB.minY + 1.2, z: wellB.z, vx: 0, vz: 0, airborne: true }, PLAYER_R), true, 'roofed well blocks mid-height jump');

// 7. Verify stationary villagers in people.js are NOT trapped inside static colliders
const people = createPeople(world.people, field, village.houseInfo, village.road, village.plots, colliders);
people.update(0.05, 1.0, 0, 0);
for (const v of people.list) {
  if (v.mode === 'sit' || v.mode === 'talk' || v.mode === 'work') {
    const p = { x: v.x, y: field.sample(v.x, v.z), z: v.z, vx: 0, vz: 0 };
    const hit = resolveHit(p, 0.22);
    assert(!hit, `stationary villager mode=${v.mode} at (${v.x.toFixed(2)}, ${v.z.toFixed(2)}) overlaps: ${hitDetails(v.x, p.y, v.z, 0.22)}`);
  }
}

// 8. Verify G discovery LOS works for newly-blocked props, flora, bamboo, mulberry, boats, homestead & wilds targets
const targets = collectDiscoveryTargets({
  world, field, riverSpine, village, props, cliff, hinterland, villageScenes, villageLife,
  flora, boats, habitatDetails, pondLife, waterworks, leisureGrove, qinHanHomestead
});
const checkDiscoverable = (label, filterFn) => {
  const candidates = targets.filter(filterFn);
  assert(candidates.length > 0, `no discovery targets found for ${label}`);
  let ok = false;
  for (const t of candidates.slice(0, 6)) {
    for (let k = 0; k < 8; k++) {
      const ang = (k / 8) * Math.PI * 2;
      const dist = Math.min(3.0, t.range * 0.65);
      const ex = t.x + Math.cos(ang) * dist;
      const ez = t.z + Math.sin(ang) * dist;
      const ey = field.sample(ex, ez) + 1.6;
      const dx = t.x - ex, dy = t.y - ey, dz = t.z - ez;
      const len = Math.hypot(dx, dy, dz) || 1;
      const score = discoveryScore({ x: ex, y: ey, z: ez }, { x: dx / len, y: dy / len, z: dz / len }, t, colliders, field);
      if (Number.isFinite(score)) { ok = true; break; }
    }
    if (ok) break;
  }
  assert(ok, `discovery LOS blocked for ${label}`);
};

for (const [label, fn] of [
  ['props-well', t => t.source === 'props-well'],
  ['props-mill', t => t.source === 'props-mill'],
  ['props-vat', t => t.source === 'props-vat'],
  ['props-bench', t => t.source === 'props-bench'],
  ['props-woodpile', t => t.source === 'props-woodpile'],
  ['props-jars', t => t.source === 'props-jars'],
  ['props-basket', t => t.source === 'props-basket'],
  ['props-coop', t => t.source === 'props-coop'],
  ['props-clothesline', t => t.source === 'props-clothesline'],
  ['props-tree', t => t.source === 'props-tree'],
  ['village-bamboo', t => t.source === 'village-bamboo'],
  ['village-mulberry', t => t.source === 'village-mulberry'],
  ['flora-peach', t => t.source === 'flora'],
  ['boat', t => t.id === 'boat'],
  ['qh-chopping-axe', t => t.id === 'chopping-axe'],
  ['qh-indigo-vat', t => t.id === 'indigo-vat'],
  ['qh-clay-li-dou', t => t.id === 'clay-li-dou'],
  ['qh-wooden-plow', t => t.id === 'wooden-plow'],
  ['qh-clay-fou', t => t.id === 'clay-fou'],
  ['vb-cloud-pavilion', t => t.id === 'cloud-pavilion']
]) {
  checkDiscoverable(label, fn);
}

console.log(JSON.stringify({
  status: 'passed',
  totalColliders: colliders.length,
  propsBlockers: props.blockers.length,
  propsTris: props.tris,
  villageFloraBlockers: village.floraBlockers.length,
  floraBlockers: flora.blockers.length,
  boatBlockers: boats.blockers.length,
  verifiedSources: mustExistSources.length + 10
}));
