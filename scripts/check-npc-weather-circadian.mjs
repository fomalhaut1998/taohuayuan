import assert from 'node:assert/strict';
import * as THREE from 'three';
import world from '../src/data/world.json' with { type: 'json' };
import { Heightfield } from '../src/player/collision.js';
import { createRiverCurve } from '../src/world/stream.js';
import { createHeightFunction, createRiverDistance } from '../src/world/terrain.js';
import { createCliff } from '../src/world/cliff.js';

const ctx2d = new Proxy(
  {
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)) }),
    createRadialGradient: () => ({ addColorStop() {} })
  },
  { get: (t, k) => t[k] ?? (() => {}) }
);
if (typeof globalThis.document === 'undefined') {
  globalThis.document = {
    body: { classList: { contains: () => false, add() {}, remove() {}, toggle() {} } },
    createElement: () => ({ width: 128, height: 128, getContext: () => ctx2d }),
    getElementById: () => null
  };
}
import { createVillage } from '../src/world/village.js';
import { createProps } from '../src/world/props.js';
import { createHinterland } from '../src/world/hinterland.js';
import { createVillageScenes } from '../src/world/village-scenes.js';
import { createVillageLife } from '../src/world/village-life.js';
import { createBoats } from '../src/world/boats.js';
import { createExteriorExploration } from '../src/world/exterior-exploration.js';
import { createHabitatDetails } from '../src/world/habitat-details.js';
import { createPondLife } from '../src/world/pond-life.js';
import { createWaterworks } from '../src/world/waterworks.js';
import { createLeisureGrove } from '../src/world/leisure-grove.js';
import { createHospitalityFeast } from '../src/world/hospitality-feast.js';
import { createQinHanHomestead } from '../src/world/qin-han-homestead.js';
import { createQinHanCompletion } from '../src/world/qin-han-village-completion.js';
import { createOxPlowing } from '../src/world/ox-plowing.js';
import { createValleyBorderlands } from '../src/world/valley-borderlands.js';
import { createQianmoPaths } from '../src/world/qianmo-paths.js';
import { createOuterWilds } from '../src/world/outer-wilds.js';
import { createDeepHollows } from '../src/world/deep-hollows.js';
import { createWulingOutskirts } from '../src/world/wuling-outskirts.js';
import { createHouseInteriors } from '../src/world/house-interiors.js';
import { createPeople } from '../src/world/people.js';
import { createCommunityLife } from '../src/systems/community-life.js';
import { createNeighborTheaters } from '../src/systems/neighbor-theaters.js';

const riverCurve = createRiverCurve(world.stream.points);
const distanceToRiver = createRiverDistance(riverCurve);
const heightFn = createHeightFunction(world.terrain, distanceToRiver, { road: world.village.road, pond: world.terrain.pond });
const grid = new THREE.PlaneGeometry(world.terrain.size, world.terrain.size, world.terrain.segments, world.terrain.segments);
grid.rotateX(-Math.PI / 2);
const posArr = grid.attributes.position.array;
const heights = new Float32Array(posArr.length / 3);
for (let i = 0; i < heights.length; i++) heights[i] = heightFn(posArr[i * 3], posArr[i * 3 + 2]);
const field = new Heightfield(world.terrain.size, world.terrain.segments, heights);
const cliff = createCliff(world.cliff, field);
const village = createVillage(structuredClone(world.village), field, world.terrain.pond);
const flora = { trees: [], bushes: [], blockers: [], group: new THREE.Group() };
const props = createProps(world.props, field, village.houseInfo, village.plots, village.road);
const hinterland = createHinterland(world.hinterland, field, distanceToRiver, world, village, props, cliff);
const villageScenes = createVillageScenes(world, field, distanceToRiver, village, props, cliff, hinterland);
const villageLife = createVillageLife(world, field, distanceToRiver, village, props, cliff, hinterland, villageScenes, { anchors: [] });
const boats = createBoats(world.boats, { curve: riverCurve }, world.terrain, riverCurve, field);
const exterior = createExteriorExploration(world, field, distanceToRiver, riverCurve, flora, boats, cliff);
const habitatDetails = createHabitatDetails({
  world, field, distanceToRiver, riverCurve, flora, hinterland, village, villageScenes, villageLife, props, boats, cliff, exterior
});
const baseOpts = {
  world, field, distanceToRiver, riverCurve, stream: world.stream, flora,
  village, props, hinterland, villageScenes, villageLife, mysteryWorld: { blockers: [] },
  boats, cliff, exterior, habitatDetails
};
const pondLife = createPondLife({ ...baseOpts, reservations: [] });
const waterworks = createWaterworks({ ...baseOpts, reservations: [pondLife] });
const leisureGrove = createLeisureGrove({ ...baseOpts, reservations: [pondLife, waterworks] });
const hospitalityFeast = createHospitalityFeast({ ...baseOpts, reservations: [pondLife, waterworks, leisureGrove] });
const qinHanHomestead = createQinHanHomestead({ ...baseOpts, pondLife, leisureGrove, reservations: [pondLife, waterworks, leisureGrove, hospitalityFeast] });
const qinHanCompletion = createQinHanCompletion({ world, field, village, villageScenes, props, leisureGrove, qinHanHomestead, blockers: [] });
const oxPlowing = createOxPlowing({ world, field, homestead: qinHanHomestead });
const valleyBorderlands = createValleyBorderlands({ ...baseOpts, pondLife, waterworks, leisureGrove, hospitalityFeast, qinHanHomestead, qinHanCompletion, reservations: [pondLife, waterworks, leisureGrove, hospitalityFeast, qinHanHomestead] });
const qianmoPaths = createQianmoPaths({ ...baseOpts, pondLife, waterworks, leisureGrove, hospitalityFeast, qinHanHomestead, valleyBorderlands });
const outerWilds = createOuterWilds({ ...baseOpts, pondLife, waterworks, leisureGrove, hospitalityFeast, qinHanHomestead, qinHanCompletion, valleyBorderlands, qianmoPaths, reservations: [pondLife, waterworks, leisureGrove, hospitalityFeast, qinHanHomestead, valleyBorderlands] });
const deepHollows = createDeepHollows({ ...baseOpts, valleyBorderlands, outerWilds, reservations: [pondLife, waterworks, leisureGrove, hospitalityFeast, qinHanHomestead, valleyBorderlands, outerWilds] });
const wulingOutskirts = createWulingOutskirts({ ...baseOpts, leisureGrove, hospitalityFeast, qinHanHomestead, qinHanCompletion, valleyBorderlands, outerWilds, deepHollows });
const houseInteriors = createHouseInteriors({ world, field, village, valleyBorderlands, outerWilds });
if (village.wallBlockers && village.wallBlockers.length) {
  village.blockers.splice(0, village.blockers.length, ...village.wallBlockers);
}
const colliders = [
  ...cliff.blockers, ...village.blockers, ...props.blockers, ...hinterland.blockers,
  ...villageScenes.blockers, ...villageLife.blockers, ...pondLife.blockers, ...waterworks.blockers,
  ...leisureGrove.blockers, ...hospitalityFeast.blockers, ...qinHanHomestead.blockers,
  ...qinHanCompletion.blockers, ...houseInteriors.blockers
];
const people = createPeople(world.people, field, village.houseInfo, village.road, village.plots, colliders);
const communityLife = createCommunityLife({
  world, field, blockers: colliders,
  stations: [...pondLife.stations, ...waterworks.stations, ...leisureGrove.stations]
});
const neighborTheaters = createNeighborTheaters({
  world, field, village, props, qinHanHomestead, blockers: cliff.blockers.concat(village.blockers)
});

const allShelters = [
  ...(qinHanCompletion.shelters || []),
  ...(houseInteriors.shelters || []),
  ...(valleyBorderlands.shelters || []),
  ...(outerWilds.shelters || []),
  ...(deepHollows.shelters || [])
];
function isUnderRoof(x, z) {
  if (houseInteriors.getIndoorState(x, z)?.inside) return true;
  for (const s of allShelters) {
    const dx = x - s.x, dz = z - s.z;
    if (Number.isFinite(s.rx) && Number.isFinite(s.rz)) {
      const c = Math.cos(s.rot || 0), si = Math.sin(s.rot || 0);
      const lx = dx * c - dz * si, lz = dx * si + dz * c;
      if (Math.abs(lx) <= s.rx + 0.15 && Math.abs(lz) <= s.rz + 0.15) return true;
    } else if (Number.isFinite(s.r) && Math.hypot(dx, dz) <= s.r + 0.15) {
      return true;
    }
  }
  return false;
}

const teaScene = villageScenes.scenes.find(s => s.id === 'wayside-tea');
assert.ok(teaScene, 'wayside-tea scene exists');
assert.ok(qinHanCompletion.shelters.some(s => Math.hypot(s.x - teaScene.x, s.z - teaScene.z) < 0.5),
  'wayside-tea registered as acoustic roof shelter in qinHanCompletion');

let simT = 0;
function stepAll(skySpec, ticks, playerPos = { x: 500, z: 500 }) {
  const sky = { ...skySpec, getAppearance: () => skySpec };
  const rainOn = (sky.rainIntensity || 0) > 0.2;
  people.setRain(rainOn);
  for (let i = 0; i < ticks; i++) {
    simT += 0.05;
    people.update(0.05, simT, playerPos.x, playerPos.z, {
      timeId: sky.timeId,
      rainIntensity: sky.rainIntensity || 0,
      snowIntensity: sky.snowIntensity || 0,
      houseInteriors
    });
    houseInteriors.update(0.05, simT, sky);
    communityLife.update(0.05, simT, sky, playerPos);
    hospitalityFeast.update(0.05, simT, sky, playerPos);
    qinHanHomestead.update(0.05, simT, sky, playerPos);
    qinHanCompletion.update(0.05, simT, sky, playerPos);
    oxPlowing.update(0.05, simT, sky, playerPos);
    neighborTheaters.update(0.05, simT, sky, playerPos);
    valleyBorderlands.update(0.05, simT, sky, playerPos);
    outerWilds.update(0.05, simT, sky, playerPos);
    deepHollows.update(0.05, simT, sky, playerPos);
    wulingOutskirts.update(0.05, simT, sky, playerPos);
  }
}

// 1. Daytime Rain: carpenter & bamboo artisan shelter under wayside-tea, all other outdoor NPCs shelter or retire
stepAll({ timeId: 'day', weatherId: 'rain', rainIntensity: 0.85, snowIntensity: 0, wind: 0.5, sunElevation: 0.5 }, 500);
{
  const qh = qinHanHomestead.getInteractables();
  const carp = qh.find(v => v.id === 'qh-carpenter');
  const bam = qh.find(v => v.id === 'qh-bamboo');
  assert.ok(carp && bam, 'carpenter & bamboo artisan remain interactive under tea shelter in daytime rain');
  assert.ok(Math.abs(carp.x - teaScene.x) <= 3.1 && Math.abs(carp.z - teaScene.z) <= 2.32,
    `carpenter shelters under wayside-tea canopy (${carp.x.toFixed(2)}, ${carp.z.toFixed(2)})`);
  assert.ok(Math.abs(bam.x - teaScene.x) <= 3.1 && Math.abs(bam.z - teaScene.z) <= 2.32,
    `bamboo artisan shelters under wayside-tea canopy (${bam.x.toFixed(2)}, ${bam.z.toFixed(2)})`);
  assert.ok(Math.hypot(carp.x - bam.x, carp.z - bam.z) >= 1.0, 'carpenter and bamboo artisan stand apart cleanly under canopy');

  assert.equal(hospitalityFeast.getInteractables().length, 0, 'outdoor courtyard feast hides in rain');
  const plowman = oxPlowing.getVillagers()[0];
  assert.ok(isUnderRoof(plowman.x, plowman.z), `plowman shelters in fieldHut during non-winter rain (${plowman.x.toFixed(1)}, ${plowman.z.toFixed(1)})`);

  for (const v of valleyBorderlands.getInteractables()) {
    assert.ok(isUnderRoof(v.x, v.z), `${v.id} shelters under roof in rain`);
  }
  const owRain = outerWilds.getInteractables();
  assert.ok(!owRain.some(v => v.id.startsWith('ow-lanke-elder')), 'Lanke cliff Go elders retire in rain');
  for (const v of owRain) {
    assert.ok(isUnderRoof(v.x, v.z), `${v.id} shelters under roof in rain`);
  }
  const dhRain = deepHollows.getInteractables();
  assert.ok(!dhRain.some(v => v.id === 'dh-altar-keeper'), 'open-air altar keeper retires in rain');
  for (const v of dhRain) {
    assert.ok(isUnderRoof(v.x, v.z), `${v.id} stays under roof in rain`);
  }

  for (const p of people.list) {
    if (p.mode === 'circle' || p.mode === 'work') {
      assert.ok(isUnderRoof(p.x, p.z), `${p.role}(${p.mode}) enters shelter in rain`);
    }
  }
  let minDist = Infinity;
  for (let i = 0; i < people.list.length; i++) {
    for (let j = i + 1; j < people.list.length; j++) {
      minDist = Math.min(minDist, Math.hypot(people.list[i].x - people.list[j].x, people.list[i].z - people.list[j].z));
    }
  }
  assert.ok(minDist >= 0.55, `no overlapping villagers in rain shelter (minDist=${minDist.toFixed(2)}m)`);
}

// 2. Winter Snow (note: rainIntensity=0, people.setRain(false)!)
oxPlowing.setPhenology('winter');
stepAll({ timeId: 'day', weatherId: 'snow', rainIntensity: 0, snowIntensity: 0.85, wind: 0.4, sunElevation: 0.35 }, 450);
{
  const carp = qinHanHomestead.getInteractables().find(v => v.id === 'qh-carpenter');
  const bam = qinHanHomestead.getInteractables().find(v => v.id === 'qh-bamboo');
  assert.ok(isUnderRoof(carp.x, carp.z) && isUnderRoof(bam.x, bam.z), 'carpenter & bamboo artisan shelter in snow');
  assert.equal(hospitalityFeast.getInteractables().length, 0, 'outdoor courtyard feast hides in snow');
  const clActive = communityLife.getInteractables();
  assert.ok(clActive.every(a => a.id.includes('liubo')), 'community-life shelters all outdoor actors in snow (keeping pavilion liubo)');
  for (const nt of neighborTheaters.getInteractables()) {
    assert.equal(nt.theaterState, 'rain-eave-chat', `${nt.id} shelters under porch eave in snow`);
  }
  for (const p of people.list) {
    if (p.mode === 'circle' || p.mode === 'work') {
      assert.ok(isUnderRoof(p.x, p.z), `${p.role} shelters in winter snow even when rainIntensity=0`);
    }
  }
  const oxPos = oxPlowing.getInteractables()[0];
  const plowman = oxPlowing.getVillagers()[0];
  assert.ok(Math.hypot(plowman.x - oxPos.x, plowman.z - oxPos.z) < 2.2, 'winter plowman stays beside ox under winter ox shed');
}
oxPlowing.setPhenology('spring');

// 3. Snowy Night & Clear Night
stepAll({ timeId: 'night', weatherId: 'snow', rainIntensity: 0, snowIntensity: 0.85, wind: 0.4, sunElevation: -0.4 }, 10);
assert.equal(qinHanCompletion.getStats().nightFeastActive, false, 'snowy night extinguishes outdoor bonfire feast');

stepAll({ timeId: 'night', weatherId: 'clear', rainIntensity: 0, snowIntensity: 0, wind: 0.1, sunElevation: -0.4 }, 500);
{
  assert.equal(qinHanHomestead.getInteractables().length, 0, 'all 4 homestead artisans retire at deep night');
  assert.equal(valleyBorderlands.getInteractables().length, 0, 'borderland villagers return empty interactables at night');
  assert.equal(outerWilds.getInteractables().length, 0, 'mountain villagers retire at night');
  assert.equal(deepHollows.getInteractables().length, 0, 'deep hollows villagers retire at night');
  assert.equal(hospitalityFeast.getInteractables().length, 3, 'clear night courtyard feast remains active with warm lantern');
  assert.equal(qinHanCompletion.getStats().nightFeastActive, true, 'clear night bonfire feast active');
}

// 4. Clear Day Return (everyone returns cleanly to work posts, including field workers & artisans)
stepAll({ timeId: 'day', weatherId: 'clear', rainIntensity: 0, snowIntensity: 0, wind: 0.15, sunElevation: 0.7 }, 650);
{
  assert.equal(people.list.filter(p => p.indoorHouseId || p.verandaHouseId).length, 0, 'clear day sends all villagers back outdoors');
  for (const p of people.list.filter(p => p.mode === 'work')) {
    assert.ok(Math.hypot(p.x - p.homeSpotX, p.z - p.homeSpotZ) < 3.5, `field worker returned to field (${Math.hypot(p.x - p.homeSpotX, p.z - p.homeSpotZ).toFixed(2)}m)`);
  }
  const qhBack = qinHanHomestead.getInteractables();
  assert.equal(qhBack.length, 4, 'all 4 homestead artisans return on clear day');
  for (const v of qhBack) {
    assert.ok(Math.hypot(v.x - v.homeX, v.z - v.homeZ) < 0.05, `${v.id} returned to clear-day station`);
  }
  assert.equal(hospitalityFeast.getInteractables().length, 3, 'feast resumes on clear day');
  assert.equal(oxPlowing.getStats().mode, 'work', 'ox plowing resumes on clear day');
  assert.equal(valleyBorderlands.getInteractables().length, 2, 'borderland villagers active on clear day');
  assert.equal(outerWilds.getInteractables().length, 7, 'all 7 mountain villagers active on clear day');
  assert.equal(deepHollows.getInteractables().length, 3, 'all 3 deep hollows villagers active on clear day');
}

// 5. Wuling Outskirts: nearby player transition smoothly walks home instead of teleporting in 1 frame
{
  const patroller = wulingOutskirts.actors.find(a => Math.hypot(a.wpB[0] - a.wpA[0], a.wpB[1] - a.wpA[1]) > 1.0);
  assert.ok(patroller, 'found patrolling wuling actor');
  // Advance daytime until patroller is clearly away from homeX/homeZ
  for (let i = 0; i < 120; i++) {
    simT += 0.05;
    wulingOutskirts.update(0.05, simT, { timeId: 'day', rainIntensity: 0, snowIntensity: 0 }, { x: patroller.x + 5, z: patroller.z + 5 });
    if (Math.hypot(patroller.x - patroller.homeX, patroller.z - patroller.homeZ) > 0.6) break;
  }
  const dBefore = Math.hypot(patroller.x - patroller.homeX, patroller.z - patroller.homeZ);
  assert.ok(dBefore > 0.5, `patroller moved away from home (${dBefore.toFixed(2)}m)`);
  wulingOutskirts.update(0.05, simT + 0.05, { timeId: 'day', weatherId: 'rain', rainIntensity: 0.8, snowIntensity: 0 }, { x: patroller.x + 5, z: patroller.z + 5 });
  const dAfterOneTick = Math.hypot(patroller.x - patroller.homeX, patroller.z - patroller.homeZ);
  assert.ok(dAfterOneTick < dBefore && dAfterOneTick > 0.2, `nearby rain return walks smoothly without single-frame pop (${dBefore.toFixed(2)} -> ${dAfterOneTick.toFixed(2)})`);
}

console.log('PASS check-npc-weather-circadian: all 11 NPC modules shelter cleanly in rain/snow/night, keep >=0.55m indoor spacing, and resume cleanly on clear day');
