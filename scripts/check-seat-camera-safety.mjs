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


// ---------------------------------------------------------------------------
// Regression: 西南古社避秦坛 木凳按 E 落座后画面变成空白天空且无法恢复。
// Root cause: deep-hollows rest seats lacked seatY / lookY, so situational-rest
// computed NaN pitch & NaN eye height -> NaN camera matrix -> empty sky.
// This check validates every scenic seat's data contract AND simulates sitting
// on each one in first/third person, asserting camera + player pose stay finite.
// ---------------------------------------------------------------------------
const { createSituationalRest } = await import('../src/systems/situational-rest.js');

const isNum = Number.isFinite;
const fakeClassList = { contains: () => false, add() {}, remove() {}, toggle() {} };
const fakeDoc = { hidden: false, hasFocus: () => true, body: { classList: fakeClassList, dataset: {} }, documentElement: { classList: fakeClassList, dataset: {} }, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] };
const problems = [];

// 1. Raw data contract for every module-provided rest seat
const SEAT_KEYS = ['x', 'y', 'z', 'seatY', 'lookX', 'lookY', 'lookZ'];
const seatMods = { valleyBorderlands, outerWilds, deepHollows, houseInteriors };
let rawSeatCount = 0;
for (const [modName, mod] of Object.entries(seatMods)) {
  for (const seat of mod?.restSeats || []) {
    rawSeatCount++;
    for (const k of SEAT_KEYS) {
      if (!isNum(seat[k])) problems.push(`${modName}:${seat.id} missing/non-finite ${k}=${seat[k]}`);
    }
    if (isNum(seat.seatY) && (seat.seatY < 0 || seat.seatY > 1.0)) {
      problems.push(`${modName}:${seat.id} seatY out of range (${seat.seatY}); y must be floor level, seatY the sitting height`);
    }
    if (typeof seat.prompt !== 'string' || !seat.prompt) problems.push(`${modName}:${seat.id} missing prompt`);
  }
}
assert.ok(rawSeatCount >= 8, `expected scenic seats, got ${rawSeatCount}`);

// 2. Every interactable / focus target exposed by world modules has a finite position
const interactMods = { valleyBorderlands, outerWilds, deepHollows, wildsEasterEggs, wulingOutskirts, houseInteriors, qinHanCompletion, easterEggs, leisureGrove, hospitalityFeast, qinHanHomestead };
for (const [modName, mod] of Object.entries(interactMods)) {
  let list = [];
  try { list = mod?.getInteractables?.() || []; } catch (err) { problems.push(`${modName}.getInteractables threw: ${err.message}`); }
  for (const it of list) {
    for (const k of ['x', 'y', 'z']) {
      if (it && it[k] !== undefined && !isNum(it[k])) problems.push(`${modName} interactable ${it.id || it.key || '?'} non-finite ${k}`);
    }
  }
  for (const t of mod?.targets || []) {
    for (const k of ['x', 'z']) {
      if (!isNum(t?.[k])) problems.push(`${modName} target ${t?.id || '?'} non-finite ${k}`);
    }
    if (t && t.y !== undefined && !isNum(t.y)) problems.push(`${modName} target ${t.id || '?'} non-finite y`);
  }
}

// 3. Simulate sitting on every seat in both views
function makeRig(view) {
  const state = { x: 0, y: 0, z: 0, yaw: 0.3, pitch: 0, targetYaw: 0.3, targetPitch: 0, eyeHeight: 1.65, view, vx: 0, vz: 0 };
  const player = {
    state,
    syncCamera(cam) {
      const d = 3.2;
      cam.position.set(state.x + Math.sin(state.yaw) * d, state.y + state.eyeHeight + 0.6 - Math.sin(state.pitch) * d, state.z + Math.cos(state.yaw) * d);
      cam.rotation.set(state.pitch, state.yaw, 0, 'YXZ');
    }
  };
  return { state, player, camera: new THREE.PerspectiveCamera(60, 1.6, 0.1, 1000) };
}

function poseFinite(rig) {
  const p = rig.camera.position;
  const r = rig.camera.rotation;
  return [p.x, p.y, p.z, r.x, r.y, rig.state.x, rig.state.y, rig.state.z, rig.state.yaw, rig.state.pitch].every(isNum);
}

const probe = createSituationalRest({ world, field, deepHollows, outerWilds, valleyBorderlands, houseInteriors, leisureGrove, hospitalityFeast, qinHanCompletion, doc: fakeDoc, win: {} });
const allSeats = probe.getSeats();
probe.dispose();
assert.ok(allSeats.some(s => s.id === 'dh-altar-bench'), 'altar bench seat registered');

let simulated = 0;
for (const seat of allSeats) {
  for (const view of ['third', 'first']) {
    const rig = makeRig(view);
    const rest = createSituationalRest({
      world, field, player: rig.player, camera: rig.camera,
      deepHollows, outerWilds, valleyBorderlands, houseInteriors, leisureGrove, hospitalityFeast, qinHanCompletion,
      doc: fakeDoc, win: {}
    });
    rig.state.x = seat.x + Math.cos(seat.exitAngle || 0) * 1.0;
    rig.state.z = seat.z + Math.sin(seat.exitAngle || 0) * 1.0;
    rig.state.y = seat.y;
    const res = rest.sitAt(seat.id);
    if (!res) { problems.push(`sitAt(${seat.id}) returned null`); rest.dispose(); continue; }
    let ok = true;
    for (let i = 0; i < 40; i++) {
      rest.update(1 / 60, i / 60, null, rig.state, rig.camera);
      if (!poseFinite(rig)) { ok = false; break; }
    }
    if (ok) {
      // seated eye height should be close to seat.y + seatY + 0.78 in first person
      if (view === 'first') {
        const expect = seat.y + seat.seatY + 0.78;
        if (Math.abs(rig.camera.position.y - expect) > 0.05) problems.push(`${seat.id} seated eye ${rig.camera.position.y.toFixed(2)} != ${expect.toFixed(2)}`);
      }
      rest.standUp(false);
      for (let i = 0; i < 30; i++) {
        rest.update(1 / 60, 1 + i / 60, null, rig.state, rig.camera);
        if (!poseFinite(rig)) { ok = false; break; }
      }
    }
    if (!ok) problems.push(`${seat.id} (${view}) produced non-finite camera/player pose`);
    simulated++;
    rest.dispose();
  }
}

// 4. A deliberately malformed seat (only x/z) must still be safe
{
  const rig = makeRig('first');
  const rest = createSituationalRest({ world, field, player: rig.player, camera: rig.camera, doc: fakeDoc, win: {} });
  const bx = deepHollows.anchors?.ancientAltar?.x ?? allSeats[0].x;
  const bz = deepHollows.anchors?.ancientAltar?.z ?? allSeats[0].z;
  rig.state.x = bx + 1; rig.state.z = bz; rig.state.y = field.sample(bx + 1, bz);
  if (!rest.sitAt({ id: 'malformed-seat', x: bx, z: bz })) problems.push('malformed seat could not be sat on');
  for (let i = 0; i < 30; i++) rest.update(1 / 60, i / 60, null, rig.state, rig.camera);
  if (!poseFinite(rig)) problems.push('malformed seat (x/z only) produced non-finite camera pose');
  rest.dispose();
}

// 5. Player controller self-heals from any non-finite pose written by other systems
const controllerSrc = readFileSync(new URL('../src/player/controller.js', import.meta.url), 'utf8');
assert.match(controllerSrc, /function recoverNonFinitePose\(\)/, 'controller has non-finite pose recovery');
assert.match(controllerSrc, /function update\(dt, camera\) \{\s*recoverNonFinitePose\(\);/, 'controller.update recovers pose before use');

if (problems.length) {
  console.error(problems.join('\n'));
  assert.fail(`${problems.length} seat/camera safety problem(s)`);
}
console.log(`seat camera safety ok: ${rawSeatCount} module seats, ${allSeats.length} total seats, ${simulated} sit simulations`);
