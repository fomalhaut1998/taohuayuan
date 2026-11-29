import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createHeightFunction, createRiverDistance } from '../src/world/terrain.js';
import { createRiverCurve, sampleRiverSpine } from '../src/world/stream.js';
import { Heightfield } from '../src/player/collision.js';
import { createFlora } from '../src/world/flora.js';
import { createBoats } from '../src/world/boats.js';
import { createCliff } from '../src/world/cliff.js';
import { createVillage } from '../src/world/village.js';
import { createProps } from '../src/world/props.js';
import { createHinterland, segmentDistance } from '../src/world/hinterland.js';
import { createVillageScenes } from '../src/world/village-scenes.js';
import { createVillageLife } from '../src/world/village-life.js';
import { createExteriorExploration } from '../src/world/exterior-exploration.js';
import { createHabitatDetails } from '../src/world/habitat-details.js';
import { createPondLife } from '../src/world/pond-life.js';
import { createWaterworks } from '../src/world/waterworks.js';
import { createLeisureGrove } from '../src/world/leisure-grove.js';
import { createHospitalityFeast } from '../src/world/hospitality-feast.js';
import { createQinHanHomestead } from '../src/world/qin-han-homestead.js';
import { createQinHanCompletion } from '../src/world/qin-han-village-completion.js';
import { createValleyBorderlands } from '../src/world/valley-borderlands.js';
import { createQianmoPaths } from '../src/world/qianmo-paths.js';
import { createOuterWilds } from '../src/world/outer-wilds.js';
import { createHouseInteriors } from '../src/world/house-interiors.js';
import { createPeople } from '../src/world/people.js';
import { createVillagerDialogue } from '../src/systems/villager-dialogue.js';
import { createSituationalRest } from '../src/systems/situational-rest.js';
import { createMysterySystem } from '../src/systems/mysteries.js';
import { attachGroundSurface } from '../src/world/ground-surface.js';
import { createBarrier } from '../src/systems/barrier.js';
import { createWeather } from '../src/systems/weather.js';
import { optimizeStaticVisibility } from '../src/world/static-visibility.js';
import { catalogueEntry } from '../src/systems/catalogue.js';
import { illustrationSVG } from '../src/systems/field-guide.js';
import { collectDiscoveryTargets } from '../src/systems/discovery-targets.js';
import { analyzeScrollScene } from '../src/systems/scroll-colophons.js';

const world = JSON.parse(readFileSync(new URL('../src/data/world.json', import.meta.url), 'utf8'));

// Clean DOM/Canvas stub for headless node verification
const ctx2d = new Proxy(
  {
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)) }),
    createRadialGradient: () => ({ addColorStop() {} })
  },
  { get: (t, k) => t[k] ?? (() => {}) }
);
globalThis.document = {
  body: { classList: { contains: () => false, add() {}, remove() {}, toggle() {} } },
  createElement: () => ({ width: 128, height: 128, getContext: () => ctx2d }),
  getElementById: () => null
};

// 1. Code hygiene & aesthetic rules check (no PBR, no PointLight, no console.log)
const hiSrc = readFileSync(new URL('../src/world/house-interiors.js', import.meta.url), 'utf8');
assert.ok(!/\bconsole\.log\s*\(/.test(hiSrc), 'no console.log in house-interiors.js');
assert.ok(!/new\s+THREE\.(MeshStandardMaterial|MeshPhysicalMaterial|PointLight|SpotLight)/.test(hiSrc), 'strictly ink-wash low-poly materials without PointLight');

// 2. Catalogue & custom SVG checks for indoor artifacts
const fallbackSvg = illustrationSVG('__missing__');
for (const id of ['indoor-hearth', 'bamboo-slips-desk', 'apothecary-cabinet', 'lacquer-ear-cup']) {
  const entry = catalogueEntry(id);
  assert.ok(entry && entry.text.length > 16, `catalogue entry exists: ${id}`);
  assert.notEqual(illustrationSVG(entry.icon), fallbackSvg, `custom SVG exists for ${id}`);
}

// 3. Build full world chain
const riverCurve = createRiverCurve(world.stream.points);
const riverSpine = sampleRiverSpine(riverCurve, 160);
const distanceToRiver = createRiverDistance(riverSpine);
const heightFn = createHeightFunction(world.terrain, distanceToRiver);
const grid = new THREE.PlaneGeometry(world.terrain.size, world.terrain.size, world.terrain.segments, world.terrain.segments);
grid.rotateX(-Math.PI / 2);
const heights = Float32Array.from({ length: grid.attributes.position.count }, (_, i) => heightFn(grid.attributes.position.getX(i), grid.attributes.position.getZ(i)));
grid.dispose();
const field = new Heightfield(world.terrain.size, world.terrain.segments, heights);
const cliff = createCliff(world.cliff, field);
const basin = world.terrain.basin;
const floraField = {
  half: field.half,
  sample: (x, z) => field.sample(x, z),
  slope: (x, z) => (Math.hypot(x - basin.x, z - basin.z) < basin.inner * 1.05 ? 9 : field.slope(x, z))
};
const nearTree = (x, z) =>
  Math.hypot(x - world.player.spawn.x, z - world.player.spawn.z) < 34 ||
  Math.hypot(x - cliff.slit.x, z - cliff.slit.z) < 40 ||
  world.village.road.points.some((p, i, a) => i && segmentDistance(x, z, a[i - 1], p) < 20);
const flora = createFlora(world.flora, floraField, distanceToRiver, riverCurve, world.player.spawn, nearTree);
const village = createVillage(structuredClone(world.village), field, world.terrain.pond);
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
const qinHanCompletion = createQinHanCompletion({ world, field, village, props, leisureGrove, qinHanHomestead, blockers: [] });
const valleyBorderlands = createValleyBorderlands({ ...baseOpts, pondLife, waterworks, leisureGrove, hospitalityFeast, qinHanHomestead, qinHanCompletion, reservations: [pondLife, waterworks, leisureGrove, hospitalityFeast, qinHanHomestead] });
const qianmoPaths = createQianmoPaths({ ...baseOpts, pondLife, waterworks, leisureGrove, hospitalityFeast, qinHanHomestead, valleyBorderlands });
const outerWilds = createOuterWilds({ ...baseOpts, pondLife, waterworks, leisureGrove, hospitalityFeast, qinHanHomestead, qinHanCompletion, valleyBorderlands, qianmoPaths, reservations: [pondLife, waterworks, leisureGrove, hospitalityFeast, qinHanHomestead, valleyBorderlands] });

const houseInteriors = createHouseInteriors({ world, field, village, valleyBorderlands, outerWilds });
const stats = houseInteriors.getStats();
assert.equal(stats.houses, 13, 'all 13 enclosed houses (11 village + herb cottage + woodcutter hut) built');
assert.equal(stats.drawCalls, 4, 'all 13 interiors batched into 4 draw calls');
assert.equal(stats.restSeats, 16, '13 indoor seats + 3 covered front-veranda rain-watching seats (#0, #1, #6)');
assert.ok(
  houseInteriors.restSeats.some(s => s.id === 'veranda-seat:village-house-0' && s.veranda === true && s.prompt.includes('前廊听雨小坐')),
  '#0 grand hall exposes interactive covered front-veranda rain-watching bench'
);
assert.ok(
  houseInteriors.restSeats.some(s => s.id === 'veranda-seat:village-house-1' && s.veranda === true && s.prompt.includes('廊凳避雨听檐')),
  '#1 hearth cottage exposes interactive covered front-veranda rain-watching bench'
);
assert.ok(
  houseInteriors.restSeats.some(s => s.id === 'veranda-seat:village-house-6' && s.veranda === true && s.prompt.includes('前廊听雨品茶')),
  '#6 potter teahouse exposes interactive outdoor veranda rain-watching tea seat'
);
assert.ok(
  qinHanCompletion.blockers.filter(b => b.source === 'qh-study-courtyard').length === 4,
  '#5 scholar study bamboo courtyard enclosure registers 4 wall colliders with open gateway'
);
assert.equal(stats.hearths, 6, '6 houses equipped with interactive clay hearths');
assert.equal(stats.lamps, 13, 'all 13 houses equipped with interactive oil lamps');
assert.ok(stats.staticTriangles <= 22000, `interior static geometry stays lean (${stats.staticTriangles} tris)`);

// Verify every mesh in house-interiors uses valid finite normals and ink-compatible materials
houseInteriors.group.traverse(obj => {
  if (!obj.isMesh) return;
  assert.ok(obj.material.isMeshLambertMaterial || obj.material.isMeshBasicMaterial, `${obj.name} ink-compatible material`);
  const p = obj.geometry.attributes.position;
  for (let i = 0; i < p.array.length; i++) assert.ok(Number.isFinite(p.array[i]), `${obj.name} finite positions`);
});

// 4. Architectural diversity, terrain clearance & zero exterior-prop clipping across all 13 houses
const vAreas = village.houseInfo.map(h => h.w * h.d);
assert.ok(Math.min(...vAreas) >= 38 && Math.max(...vAreas) >= 68, 'village houses span cozy cottages (~40m²) to grand halls/workshops (~72m²)');
assert.equal(new Set(village.houseInfo.map(h => h.roofStyle)).size, 4, 'all 4 Qin-Han roof styles represented');
assert.equal(new Set(village.houseInfo.map(h => h.bodyVariant)).size, 3, 'all 3 exterior wall archetypes represented');
assert.ok(village.houseInfo.filter(h => (h.porchDepth || 0) > 0.8).length >= 3, 'veranda houses built');
assert.ok(village.houseInfo.filter(h => Boolean(h.sideShed)).length >= 2, 'side-shed houses built');

// Verify zero terrain poke-through across every corner/center of all 11 expanded village house floors
// and verify zero bamboo/mulberry/prop trunks clip inside any expanded village house interior
for (const hi of village.houseInfo) {
  const c = Math.cos(hi.rot), s = Math.sin(hi.rot);
  const floorY = hi.gy + (hi.plinthH ?? 0.16) + 0.005;
  for (const fx of [-0.42, 0, 0.42]) {
    for (const fz of [-0.42, 0, 0.42]) {
      const wx = hi.x + (fx * hi.w) * c + (fz * hi.d) * s;
      const wz = hi.z - (fx * hi.w) * s + (fz * hi.d) * c;
      const ty = field.sample(wx, wz);
      assert.ok(floorY >= ty - 0.06, `house (${hi.x.toFixed(1)},${hi.z.toFixed(1)}) floor (${floorY.toFixed(2)}) clears terrain (${ty.toFixed(2)}) at (${fx},${fz})`);
    }
  }
  for (const fb of [...(village.floraBlockers || []), ...(props.blockers || [])]) {
    const dx = fb.x - hi.x, dz = fb.z - hi.z;
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    const insideRoom = Math.abs(lx) < hi.w * 0.5 - 0.25 && Math.abs(lz) < hi.d * 0.5 - 0.25;
    assert.equal(insideRoom, false, `exterior blocker ${fb.source || fb.part} must not clip inside house (${hi.x.toFixed(1)},${hi.z.toFixed(1)})`);
  }
}

// 4b. Ground surface registration: flat walkable indoor floors >= raw terrain across all 13 houses
attachGroundSurface(field, { world, village, props, valleyBorderlands, outerWilds });
for (const h of houseInteriors.houses) {
  const c = Math.cos(h.rot), s = Math.sin(h.rot);
  const cx = h.x + (h.cabCenterZ || 0) * s;
  const cz = h.z + (h.cabCenterZ || 0) * c;
  const wy = field.walkSurface(cx, cz);
  const ty = field.sample(cx, cz);
  assert.ok(wy >= ty - 0.01, `${h.id} indoor walkSurface (${wy.toFixed(3)}) >= raw terrain (${ty.toFixed(3)})`);
  assert.ok(Math.abs(wy - h.floorY) < 0.04, `${h.id} walkSurface (${wy.toFixed(3)}) aligns with indoor floor (${h.floorY.toFixed(3)})`);
}

// 5. Collision walkthrough: EVERY ONE of the 13 houses can be entered cleanly through its doorway,
//    closed doors block entry until opened via E, and perimeter walls still stop wall-clipping!
const colliders = [
  ...cliff.blockers,
  ...village.wallBlockers,
  ...valleyBorderlands.blockers,
  ...outerWilds.blockers,
  ...houseInteriors.blockers
];
const barrier = createBarrier(colliders);
let creakCount = 0;
const mockSound = {
  unlock: () => true,
  gateCreak: () => { creakCount++; },
  wood: () => {},
  teaSimmer: () => {}
};

function walkSegment(ax, az, bx, bz, floorY) {
  const st = { x: ax, z: az, y: floorY, vx: 0, vz: 0, airborne: false, onObstacle: false };
  const steps = 36;
  const stepX = (bx - ax) / steps;
  const stepZ = (bz - az) / steps;
  for (let k = 1; k <= steps; k++) {
    st.vx = stepX * 20;
    st.vz = stepZ * 20;
    st.x += stepX;
    st.z += stepZ;
    barrier.resolve(st, 0.28);
  }
  return st;
}

for (const h of houseInteriors.houses) {
  const c = Math.cos(h.rot), s = Math.sin(h.rot);
  const toW = (lx, lz) => [h.x + lx * c + lz * s, h.z - lx * s + lz * c];
  const [outX, outZ] = toW(h.doorLocalX || 0, h.doorLocalZ + 1.05);
  const [inX, inZ] = toW(h.doorLocalX || 0, (h.cabCenterZ || 0) + 0.15);

  if (!h.door.isOpen) {
    // Closed door must block walking inside
    const blockedRes = walkSegment(outX, outZ, inX, inZ, h.floorY);
    const distFromInside = Math.hypot(blockedRes.x - inX, blockedRes.z - inZ);
    assert.ok(distFromInside > 0.45, `${h.id} closed door blocks walking through portal (dist=${distFromInside.toFixed(2)})`);

    // Open via interactive toggleDoor -> swings open, plays creak, disables door blocker
    const res = houseInteriors.toggleDoor(h.id, mockSound);
    assert.equal(res?.isOpen, true, `${h.id} toggleDoor opens door`);
    for (let f = 0; f < 40; f++) houseInteriors.update(0.05, f * 0.05, { timeId: 'day' });
    assert.equal(h.door.blocker.disabled, true, `${h.id} open door disables doorway blocker`);
  }

  // Now walk straight through open doorway into room center!
  const enterRes = walkSegment(outX, outZ, inX, inZ, h.floorY);
  const err = Math.hypot(enterRes.x - inX, enterRes.z - inZ);
  assert.ok(err < 0.30, `${h.id} walks smoothly through open doorway into interior (err=${err.toFixed(3)})`);

  // Verify getIndoorState detects player inside
  const stIn = houseInteriors.getIndoorState(inX, inZ, h.floorY + 1.0);
  assert.equal(stIn.inside, true, `${h.id} getIndoorState detects interior`);
  assert.equal(stIn.houseId, h.id, `${h.id} getIndoorState returns exact houseId`);
  assert.ok(stIn.ceilingY > h.floorY + 1.75, `${h.id} ceiling headroom comfortable (${(stIn.ceilingY - h.floorY).toFixed(2)}m)`);

  // Verify back wall still solidly prevents walking out the back wall
  const [backTargetX, backTargetZ] = toW(0, (h.cabCenterZ || 0) - h.d * 0.5 - 0.8);
  const wallRes = walkSegment(inX, inZ, backTargetX, backTargetZ, h.floorY);
  const wallDist = Math.hypot(wallRes.x - backTargetX, wallRes.z - backTargetZ);
  assert.ok(wallDist > 0.65, `${h.id} back wall solidly blocks exit through wall (dist=${wallDist.toFixed(2)})`);
}
assert.ok(creakCount >= 7, `closed doors played wood hinge creak on opening (${creakCount})`);

// 6. Hearth stoking, oil lamp toggle & discovery targets
const hearthRes = houseInteriors.interactById('hearth:village-house-1', mockSound);
assert.equal(hearthRes?.stoked, true, 'hearth stoking succeeds');
const lampRes1 = houseInteriors.interactById('lamp:village-house-5', mockSound);
assert.equal(lampRes1?.lit, true, 'daytime oil lamp can be lit');
const lampRes2 = houseInteriors.interactById('lamp:village-house-5', mockSound);
assert.equal(lampRes2?.lit, false, 'oil lamp can be extinguished');
houseInteriors.update(0.05, 5.0, { timeId: 'night' });

const dTargets = collectDiscoveryTargets({ leisureGrove: { targets: houseInteriors.targets } });
for (const id of ['indoor-hearth', 'bamboo-slips-desk', 'apothecary-cabinet', 'lacquer-ear-cup']) {
  assert.ok(dTargets.some(t => t.id === id), `discovery target registered: ${id}`);
}

// 7. Weather indoor occlusion + static visibility + scroll colophon context
const tmpScene = new THREE.Scene();
tmpScene.add(houseInteriors.group);
const weather = createWeather(world.sky, tmpScene);
weather.setOccluderProvider(houseInteriors.getWeatherOccluders);
const cam = new THREE.PerspectiveCamera(62, 1.6, 0.1, 400);
const h0 = houseInteriors.houses[0];
cam.position.set(h0.x, h0.floorY + 1.6, h0.z);
weather.update(0.05, cam, {
  rain: 0.8, snow: 0.8, mist: 0, wind: 0.3, windX: 0.2, windZ: 0.1,
  rainColor: new THREE.Color('#d8e2e8'), snowColor: new THREE.Color('#f7f6f0'), mistColor: new THREE.Color('#eee')
});
const rainMesh = tmpScene.getObjectByName('rain');
const snowMesh = tmpScene.getObjectByName('weather-snow');
assert.ok(rainMesh.material.uniforms.uIndoorCount.value >= 1, 'rain shader receives active indoor house occluders');
assert.ok(snowMesh.material.uniforms.uIndoorCount.value >= 1, 'snow shader receives active indoor house occluders');

const vis = optimizeStaticVisibility(tmpScene, {
  getMaxDistance: (_c, mesh) => (mesh?.name === 'house-interiors-static' ? 56 : 250)
});
assert.ok(vis.getStats().staticMeshes >= 1, 'house-interiors-static managed by static-visibility');

const scrollProfile = analyzeScrollScene({
  pose: { x: h0.x, y: h0.floorY + 1.6, z: h0.z, yaw: h0.rot, pitch: 0 },
  camera: cam,
  field,
  world,
  phenology: { id: 'winter' },
  skyInfo: { timeId: 'night', weatherId: 'snow' },
  sceneContext: { houseInteriors, village }
});
assert.ok(scrollProfile.tags.cottage > 0 && scrollProfile.tags['warm-lights'] > 0, 'scroll colophon recognizes warm indoor cottage context');
assert.ok(!scrollProfile.tags.stars && !scrollProfile.tags['milky-way'], 'indoor roof suppresses open-sky star tags in scroll colophons');

// 8. Bespoke indoor micro-narratives (all 13 houses + guqin pluck in 幽篁琴室)
assert.equal(stats.details, 13, 'all 13 houses register bespoke indoor close-up detail');
assert.equal(stats.villagerPlans, 11, 'all 11 village houses precompute villager doorway plans');
let guqinPlucks = 0;
let woodTaps = 0;
const detailSound = {
  unlock() {},
  guqinPluck() { guqinPlucks++; },
  wood() { woodTaps++; }
};
for (const h of houseInteriors.houses) {
  const res = houseInteriors.interactById('detail:' + h.id, detailSound);
  assert.ok(res && res.line && res.line.length > 10, `detail micro-narrative triggers for ${h.id}`);
}
assert.equal(guqinPlucks, 1, '幽篁琴室七弦素琴 triggers silk-string guqinPluck');
assert.equal(woodTaps, 12, 'remaining 12 bespoke indoor details trigger quiet tactile wood sound');

// 8b. Verify #mystery-note survives mysteries.update() frames after E interaction on house-interiors provider!
{
  const cls = new Set();
  const noteEl = { textContent: '', classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c) } };
  const fakeDoc = {
    body: { classList: { contains: () => false } },
    getElementById: id => (id === 'mystery-note' ? noteEl : null)
  };
  const h5 = houseInteriors.houses[5]; // 桃源简室书斋
  const d5 = h5.detail;
  const fakePlayer = { state: { x: d5.x + 0.8, y: h5.floorY, z: d5.z + 0.8, eyeHeight: 1.55, yaw: Math.atan2(-(d5.x - (d5.x + 0.8)), -(d5.z - (d5.z + 0.8))), pitch: -0.45, view: 'first' } };
  const fakeCam = new THREE.PerspectiveCamera(62, 1.6, 0.1, 400);
  fakeCam.position.set(fakePlayer.state.x, h5.floorY + 1.55, fakePlayer.state.z);
  const fakeMysteries = createMysterySystem(
    { sites: [], states: new Map(), update() {}, activate: () => false, dispose() {} },
    { player: fakePlayer, sky: { timeId: 'day' }, sound: detailSound, field, blockers: [], doc: fakeDoc }
  );
  const unbind = houseInteriors.bind({ mysteries: fakeMysteries, player: fakePlayer, sound: detailSound, field, blockers: [], doc: fakeDoc });
  const picked = fakeMysteries.pickTarget(fakeCam, { alignBias: 2.2 });
  assert.ok(picked && picked.providerId === 'house-interiors', 'mysteries.pickTarget finds indoor detail target');
  const triggered = fakeMysteries.interact(picked);
  assert.ok(triggered && triggered.line && noteEl.textContent === triggered.line && cls.has('show'), 'E interaction shows #mystery-note immediately');
  for (let f = 0; f < 12; f++) {
    fakeMysteries.update(0.05, f * 0.05);
    houseInteriors.update(0.05, f * 0.05, { timeId: 'day', rainIntensity: 0 });
  }
  assert.equal(cls.has('show'), true, '#mystery-note MUST remain visible across subsequent mysteries.update() frames');
  assert.equal(noteEl.textContent, triggered.line, '#mystery-note retains detail poetic line');

  // 8c. Direction-aware door prompt: standing INSIDE closed door #8 shows "推门而出", OUTSIDE shows "推门而入"!
  const h8 = houseInteriors.houses[8]; // 后巷漆木工坊
  if (h8.door.isOpen) houseInteriors.toggleDoor(h8.id, detailSound, fakeDoc);
  const c8 = Math.cos(h8.rot), s8 = Math.sin(h8.rot);
  const inX = h8.x + (h8.doorLocalZ - 0.95) * s8;
  const inZ = h8.z + (h8.doorLocalZ - 0.95) * c8;
  const outX = h8.x + (h8.doorLocalZ + 1.05) * s8;
  const outZ = h8.z + (h8.doorLocalZ + 1.05) * c8;
  assert.equal(houseInteriors.getDoorPrompt(h8.id, outX, outZ), '推门而入 · 后巷漆木工坊', 'outside closed door shows 推门而入');
  assert.equal(houseInteriors.getDoorPrompt(h8.id, inX, inZ), '推门而出 · 后巷漆木工坊', 'inside closed door shows 推门而出');

  // Also test real mysteries.pickTarget() + interact() while standing inside #8 facing the closed door
  fakePlayer.state = {
    x: inX, y: h8.floorY, z: inZ, eyeHeight: 1.55,
    yaw: Math.atan2(-(h8.door.x - inX), -(h8.door.z - inZ)),
    pitch: -0.22, view: 'first'
  };
  fakeCam.position.set(inX, h8.floorY + 1.55, inZ);
  const pickedDoor = fakeMysteries.pickTarget(fakeCam, { alignBias: 2.2 });
  assert.ok(pickedDoor && pickedDoor.prompt === '推门而出 · 后巷漆木工坊', `pickTarget inside closed door shows 推门而出 (got ${pickedDoor?.prompt})`);
  const exitRes = fakeMysteries.interact(pickedDoor);
  assert.ok(exitRes?.isOpen && exitRes.fromInside && exitRes.line.includes('走出后巷漆木工坊'), 'opening door from inside shows exit toast');
  assert.equal(houseInteriors.getDoorPrompt(h8.id, inX, inZ), '掩门 · 后巷漆木工坊', 'open door shows 掩门');

  // Verify cabCenterZ-offset cabin (#13 woodcutter-hut) also reports 推门而出 from inside vs 推门而入 from outside
  const h13 = houseInteriors.houses[12];
  if (h13.door.isOpen) houseInteriors.toggleDoor(h13.id, detailSound, fakeDoc);
  const c13 = Math.cos(h13.rot), s13 = Math.sin(h13.rot);
  assert.equal(
    houseInteriors.getDoorPrompt(h13.id, h13.x + (h13.doorLocalZ - 0.65) * s13, h13.z + (h13.doorLocalZ - 0.65) * c13),
    '推门而出 · 西岭云樵茅舍',
    'woodcutter hut inside door prompt shows 推门而出'
  );
  assert.equal(
    houseInteriors.getDoorPrompt(h13.id, h13.x + (h13.doorLocalZ + 0.85) * s13, h13.z + (h13.doorLocalZ + 0.85) * c13),
    '推门而入 · 西岭云樵茅舍',
    'woodcutter hut outside door prompt shows 推门而入'
  );
  houseInteriors.toggleDoor(h13.id, detailSound, fakeDoc);

  unbind();
  fakeMysteries.dispose();
}

// 9. Villager indoor plans clearance, night homing -> morning exit, rain shelter -> clear exit, indoor dialogue
const houseWallAndFurn = [...village.wallBlockers, ...houseInteriors.blockers.filter(b => b.source === 'house-interior')];
const slotBarrier = createBarrier(houseWallAndFurn);
for (let i = 0; i < 11; i++) {
  const plan = houseInteriors.getVillagerHousePlan(i);
  assert.ok(plan && plan.indoorSpots.length === 3, `village house #${i} has 3 indoor villager spots`);
  for (const spot of plan.indoorSpots) {
    const insideSt = houseInteriors.getIndoorState(spot.x, spot.z, plan.floorY + 0.8);
    assert.equal(insideSt.inside, true, `villager indoor spot for #${i} is inside room`);
    const st = { x: spot.x, z: spot.z, y: plan.floorY, vx: 0, vz: 0 };
    slotBarrier.resolve(st, 0.24);
    assert.ok(Math.hypot(st.x - spot.x, st.z - spot.z) < 0.05, `villager indoor spot for #${i} clear of walls & furniture`);
  }
}

const people = createPeople(world.people, field, village.houseInfo, village.road, village.plots, colliders);
// Drive night homing with houseInteriors
for (let step = 0; step < 650; step++) {
  people.update(0.05, step * 0.05, 500, 500, { timeId: 'night', rainIntensity: 0, snowIntensity: 0, houseInteriors });
  houseInteriors.update(0.05, step * 0.05, { timeId: 'night', rainIntensity: 0 });
}
const indoorNightVillagers = people.list.filter(p => p.indoorHouseId && houseInteriors.getIndoorState(p.x, p.z).inside);
assert.ok(indoorNightVillagers.length >= 6, `villagers genuinely enter house interiors at night (${indoorNightVillagers.length})`);

// Check indoor villager dialogue reflects indoor hosting
const sampleIndoor = indoorNightVillagers[0];
const dlg = createVillagerDialogue({
  sky: { timeId: 'night', weatherId: 'clear', rainIntensity: 0, snowIntensity: 0 }
});
const opening = dlg.beginOrAdvance({ kind: 'person', key: 'test-indoor-v', name: '村人', ref: sampleIndoor });
assert.ok(
  opening && typeof opening.action === 'string' && opening.action.includes(sampleIndoor.indoorHouseName),
  `indoor villager greeting references their house (${sampleIndoor.indoorHouseName}, action=${opening?.action})`
);

// Morning clear sky -> villagers walk cleanly back out through the doorway!
for (let step = 0; step < 500; step++) {
  people.update(0.05, 40 + step * 0.05, 500, 500, { timeId: 'day', rainIntensity: 0, snowIntensity: 0, houseInteriors });
  houseInteriors.update(0.05, 40 + step * 0.05, { timeId: 'day', rainIntensity: 0 });
}
const stillIndoorsDay = people.list.filter(p => p.indoorHouseId);
assert.equal(stillIndoorsDay.length, 0, 'morning clear sky sends villagers back outdoors through doorway');

// Daytime rain -> road walkers & porch villagers step indoors out of rain!
people.setRain(true);
for (let step = 0; step < 650; step++) {
  people.update(0.05, 80 + step * 0.05, 500, 500, { timeId: 'day', rainIntensity: 0.85, snowIntensity: 0, houseInteriors });
  houseInteriors.update(0.05, 80 + step * 0.05, { timeId: 'day', rainIntensity: 0.85 });
}
const indoorRainVillagers = people.list.filter(p => p.indoorHouseId && p.indoorMode === 'rain' && houseInteriors.getIndoorState(p.x, p.z).inside);
const verandaRainVillagers = people.list.filter(p => p.verandaHouseId && p.verandaMode === 'rain');
assert.ok(indoorRainVillagers.length >= 2, `villagers shelter inside houses during rain (${indoorRainVillagers.length})`);
assert.ok(verandaRainVillagers.length >= 1, `villagers also gather on covered front verandas to watch rain (${verandaRainVillagers.length})`);
const vDlg = createVillagerDialogue({
  sky: { timeId: 'day', weatherId: 'rain', rainIntensity: 0.85, snowIntensity: 0 }
});
const vSample = verandaRainVillagers[0];
const vOpen = vDlg.beginOrAdvance({ kind: 'person', key: 'test-veranda-v', name: '桃源邻人', ref: vSample });
assert.ok(vOpen && typeof vOpen.action === 'string' && vOpen.action.includes('前廊'), `veranda rain-watching villager dialogue mentions front veranda (action=${vOpen?.action})`);

// Sitting on #6 teahouse veranda rain-watching seat during rain triggers nearby veranda neighbor greeting!
{
  const h6Veranda = people.list.find(p => p.verandaHouseId === 'village-house-6');
  assert.ok(h6Veranda, 'elder villager shelters on #6 teahouse front veranda during daytime rain');
  let noteShown = '';
  const mockNote = {
    textContent: '',
    classList: {
      add() { noteShown = mockNote.textContent; },
      remove() {}
    }
  };
  const mockDoc = {
    body: { classList: { contains: () => false } },
    getElementById: (id) => (id === 'mystery-note' ? mockNote : null)
  };
  const rainSky = { timeId: 'day', weatherId: 'rain', rainIntensity: 0.85 };
  const playerState = { x: 34.4, y: 2.0, z: -179.4, vx: 0, vz: 0, yaw: 0, pitch: 0, eyeHeight: 1.65, view: 'first' };
  const rest = createSituationalRest({
    world,
    field,
    player: { state: playerState },
    sky: rainSky,
    blockers: colliders,
    houseInteriors,
    people,
    doc: mockDoc
  });
  const sat = rest.sitAt('veranda-seat:village-house-6');
  assert.ok(sat && rest.active && rest.currentSeatId === 'veranda-seat:village-house-6', 'player sits on #6 front-veranda rain-watching seat');
  for (let s = 0; s < 85; s++) {
    const t = 115 + s * 0.05;
    rest.update(0.05, t, rainSky, playerState, null);
    people.update(0.05, t, playerState.x, playerState.z, { timeId: 'day', rainIntensity: 0.85, snowIntensity: 0, houseInteriors });
  }
  const rst = rest.getStats();
  assert.ok(rst.verandaGreetings >= 1, `rainy veranda seat triggers neighbor greeting (${rst.verandaGreetings})`);
  assert.ok(/茶芽|云雾茶|檐雨|热茶/.test(noteShown), `veranda neighbor greeting displays warm rain tea line (${noteShown})`);
  assert.equal(h6Veranda.verandaHouseId, 'village-house-6', 'veranda neighbor remains on #6 veranda while greeting');
  assert.ok(h6Veranda.greetT > 0, 'veranda neighbor visibly turns and bows toward seated player');
  rest.standUp(true);

  // Also verify #0 grand hall & #1 hearth cottage rain-watching veranda benches trigger bespoke neighbor greetings!
  for (const [seatId, houseId, pat] of [
    ['veranda-seat:village-house-0', 'village-house-0', /宽廊|粟酒|风雨/],
    ['veranda-seat:village-house-1', 'village-house-1', /火塘|茅檐|松木凳/]
  ]) {
    const vSeat = houseInteriors.restSeats.find(s => s.id === seatId);
    assert.ok(vSeat, `${seatId} exists`);
    playerState.x = vSeat.x;
    playerState.y = vSeat.y;
    playerState.z = vSeat.z;
    noteShown = '';
    const beforeG = rest.getStats().verandaGreetings;
    const satV = rest.sitAt(seatId);
    assert.ok(satV && rest.currentSeatId === seatId, `player sits cleanly on ${seatId}`);
    for (let s = 0; s < 85; s++) {
      const t = 120 + s * 0.05;
      rest.update(0.05, t, rainSky, playerState, null);
      people.update(0.05, t, playerState.x, playerState.z, { timeId: 'day', rainIntensity: 0.85, snowIntensity: 0, houseInteriors });
    }
    assert.ok(rest.getStats().verandaGreetings > beforeG, `${seatId} triggers nearby veranda neighbor greeting in rain`);
    assert.ok(pat.test(noteShown), `${seatId} displays house-tailored rain greeting (${noteShown})`);
    const vPeer = people.list.find(p => p.verandaHouseId === houseId);
    if (vPeer) {
      assert.ok(Math.hypot(vPeer.x - vSeat.x, vPeer.z - vSeat.z) > 2.2, `${houseId} veranda villager stands clear of left-bay bench`);
    }
    rest.standUp(true);
  }

  // Winter snow veranda notes, snow neighbor greetings & seated veranda E tea-sip micro-interaction!
  const snowSky = { timeId: 'day', weatherId: 'snow', rainIntensity: 0, snowIntensity: 0.88 };
  const mockCam = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 400);
  mockCam.position.set(34.3, 3.1, -179.4);
  for (const [seatId, sitPat, greetPat] of [
    ['veranda-seat:village-house-0', /碎雪|青石/, /大雪|瑞雪|朔风/],
    ['veranda-seat:village-house-1', /微凌|赏雪/, /雪天|冰凌|赏雪/],
    ['veranda-seat:village-house-6', /飞雪|雪卷/, /冬雪|飞雪|素白/]
  ]) {
    const vSeat = houseInteriors.restSeats.find(s => s.id === seatId);
    playerState.x = vSeat.x;
    playerState.y = vSeat.y;
    playerState.z = vSeat.z;
    noteShown = '';
    const satSnow = rest.sitAt(seatId);
    rest.update(0.05, 126, snowSky, playerState, mockCam);
    // Re-sit once sky is snow so sitAt reads snowSky directly
    rest.standUp(true);
    noteShown = '';
    const satSnow2 = rest.sitAt(seatId);
    assert.ok(satSnow && satSnow2 && sitPat.test(satSnow2.line), `${seatId} shows winter snow note (${satSnow2?.line})`);

    // Advance past sipCooldown (0.55s) and verify E-key tea sip prompt + steam puff trigger!
    for (let s = 0; s < 14; s++) {
      rest.update(0.05, 127 + s * 0.05, snowSky, playerState, mockCam);
    }
    const sipTarget = rest.pickTarget(mockCam);
    assert.ok(sipTarget && sipTarget.restAction === 'veranda-sip' && sipTarget.prompt.includes('轻啜热茶赏雪'),
      `${seatId} exposes snow veranda tea-sip E prompt (${sipTarget?.prompt})`);
    const steamBefore = houseInteriors.getStats().steamTriggers;
    const sipsBefore = rest.getStats().teaSips;
    const sipRes = rest.interact(sipTarget);
    assert.ok(sipRes && sipRes.action === 'veranda-sip' && /白汽|热气|暖境/.test(sipRes.line),
      `${seatId} tea sip shows winter steam note (${sipRes?.line})`);
    assert.equal(rest.getStats().teaSips, sipsBefore + 1, `${seatId} increments teaSips`);
    assert.equal(houseInteriors.getStats().steamTriggers, steamBefore + 1, `${seatId} triggers 0-draw-call rising steam puffs`);

    // Continue seated in snow so nearby veranda villager greets with winter snow line
    const gBefore = rest.getStats().verandaGreetings;
    for (let s = 0; s < 75; s++) {
      const t = 128 + s * 0.05;
      rest.update(0.05, t, snowSky, playerState, mockCam);
      people.update(0.05, t, playerState.x, playerState.z, { timeId: 'day', rainIntensity: 0, snowIntensity: 0.88, houseInteriors });
      houseInteriors.update(0.05, t, snowSky);
    }
    assert.ok(rest.getStats().verandaGreetings > gBefore, `${seatId} triggers winter snow veranda neighbor greeting`);
    assert.ok(greetPat.test(noteShown), `${seatId} displays snow-tailored neighbor greeting (${noteShown})`);
    rest.standUp(true);
  }
  // Indoor hearth seat also shows warm winter hearth-side snow note
  const satHearthSnow = rest.sitAt('indoor-seat:village-house-1');
  assert.ok(satHearthSnow && /瑞雪|围炉/.test(satHearthSnow.line), `indoor hearth seat shows winter snow hearth note (${satHearthSnow?.line})`);
  rest.standUp(true);
  rest.dispose();
}

// Rain clears -> villagers step cleanly back outdoors
people.setRain(false);
for (let step = 0; step < 650; step++) {
  people.update(0.05, 130 + step * 0.05, 500, 500, { timeId: 'day', rainIntensity: 0, snowIntensity: 0, houseInteriors });
  houseInteriors.update(0.05, 130 + step * 0.05, { timeId: 'day', rainIntensity: 0 });
}
assert.equal(people.list.filter(p => p.indoorHouseId || p.verandaHouseId).length, 0, 'rain clearing sends indoor & veranda villagers back outside');

// 10. Rain-on-thatch & hearth crackle indoor acoustics (zero oscillators!)
{
  class MockParam {
    constructor(v = 0) { this.value = v; }
    setValueAtTime(v) { this.value = v; }
    linearRampToValueAtTime(v) { this.value = v; }
    exponentialRampToValueAtTime(v) { this.value = v; }
    setTargetAtTime(v) { this.value = v; }
    cancelScheduledValues() {}
  }
  class MockAudioContext {
    constructor() { this.currentTime = 0; this.sampleRate = 1000; this.state = 'running'; this.nodes = []; this.destination = { connect() {} }; }
    _mk(kind) { const n = { kind, connect(x) { return x || n; }, disconnect() {}, start() {}, stop() {} }; this.nodes.push(n); return n; }
    createGain() { const n = this._mk('gain'); n.gain = new MockParam(1); return n; }
    createBiquadFilter() { const n = this._mk('filter'); n.frequency = new MockParam(1000); n.Q = new MockParam(1); n.gain = new MockParam(0); return n; }
    createStereoPanner() { const n = this._mk('panner'); n.pan = new MockParam(0); return n; }
    createConvolver() { return this._mk('convolver'); }
    createBufferSource() { const n = this._mk('source'); n.playbackRate = new MockParam(1); return n; }
    createOscillator() { const n = this._mk('oscillator'); n.frequency = new MockParam(440); return n; }
    createDynamicsCompressor() { const n = this._mk('comp'); for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) n[k] = new MockParam(); return n; }
    createAnalyser() { const n = this._mk('analyser'); n.frequencyBinCount = 1024; n.getByteTimeDomainData = a => a.fill(128); n.getByteFrequencyData = a => a.fill(0); return n; }
    createBuffer(c, l, r) { return { duration: l / r, length: l, numberOfChannels: c, getChannelData: () => new Float32Array(l) }; }
    resume() { return Promise.resolve(); }
    close() { return Promise.resolve(); }
  }
  const soundSrc = readFileSync(new URL('../src/systems/sound.js', import.meta.url), 'utf8')
    .replace("import world from '../data/world.json';", 'const world={sound:{},terrain:{}};')
    .replace("import catalogue from '../data/audio-samples.json';", 'const catalogue={version:1,clips:[]};')
    .replace("'./sample-audio.js'", JSON.stringify(new URL('../src/systems/sample-audio.js', import.meta.url).href));
  const { createSound } = await import('data:text/javascript;base64,' + Buffer.from(soundSrc).toString('base64'));
  const oldWin = globalThis.window;
  globalThis.window = { AudioContext: MockAudioContext };
  try {
    const snd = createSound({ audioCatalogue: { version: 1, clips: [] }, audioFetch: async () => ({ ok: false }) });
    assert.equal(snd.unlock(), true);
    assert.equal(snd.context.nodes.filter(n => n.kind === 'oscillator').length, 0, 'sound beds allocate zero oscillators');
    snd.setAmbience({ rain: 0.9, wind: 0.5, night: 0 });
    const h1 = houseInteriors.houses[1]; // 柴门火塘人家 (has hearth + indoor shelter)
    const testShelters = [
      ...houseInteriors.shelters,
      { id: 'test-eave', kind: 'eave', x: 80, z: -80, rx: 3, rz: 3, rot: 0 }
    ];
    const driveAt = (px, py, pz, hearthObj, rainAmt = 0.9) => {
      for (let k = 0; k < 45; k++) {
        snd.context.currentTime += 0.05;
        snd.update(0.05, k * 0.05, null, { x: px, y: py, z: pz }, false);
        snd.syncWorld(0.05, { rain: rainAmt, snow: 0, isNight: false, timeId: 'day', phenology: 'spring', shelters: testShelters, indoorHearth: hearthObj });
      }
      return snd.getStats();
    };
    const stOut = driveAt(0, 2, -20, { active: false });
    const stEave = driveAt(80, 2, -80, { active: false });
    const activeH = houseInteriors.getActiveIndoorHearth({ x: h1.x, y: h1.floorY + 1, z: h1.z });
    assert.equal(activeH.active, true, 'getActiveIndoorHearth detects lit hearth inside 柴门火塘人家');
    const stIn = driveAt(h1.x, h1.floorY + 1, h1.z, activeH);

    assert.ok(stIn.completionSync.indoor > 0.85, `sound indoor scalar ramps up inside cottage (${stIn.completionSync.indoor})`);
    assert.ok(stIn.beds.rainCutoffHz < stEave.beds.rainCutoffHz && stEave.beds.rainCutoffHz < stOut.beds.rainCutoffHz,
      `rain cutoff deepens indoors (${stIn.beds.rainCutoffHz} < ${stEave.beds.rainCutoffHz} < ${stOut.beds.rainCutoffHz})`);
    assert.ok(stIn.beds.rainLowGain > stEave.beds.rainLowGain, 'indoor rainLowGain warms into thatch thrum');
    assert.ok(stIn.completionSync.thatchPatters > 0, `indoor rain triggers thatch patter (${stIn.completionSync.thatchPatters})`);
    assert.ok(stIn.completionSync.hearthCrackles > 0, `indoor hearth triggers ember crackles (${stIn.completionSync.hearthCrackles})`);
    // Dry indoor hearth crackles must use filtered noise only (zero oscillators!)
    const oscBeforeDryHearth = snd.context.nodes.filter(n => n.kind === 'oscillator').length;
    const cracklesBefore = stIn.completionSync.hearthCrackles;
    snd.setAmbience({ rain: 0, wind: 0.2, night: 0 });
    const stDryHearth = driveAt(h1.x, h1.floorY + 1, h1.z, activeH, 0);
    assert.ok(stDryHearth.completionSync.hearthCrackles > cracklesBefore, 'dry indoor hearth continues crackling softly');
    assert.equal(snd.context.nodes.filter(n => n.kind === 'oscillator').length, oscBeforeDryHearth, 'hearth crackles allocate zero oscillators');

    // Wooden house door push-open & close audio (distinct acoustics, clear gain, exact worldSync keys preserved)
    assert.deepEqual(
      Object.keys(snd.getStats().worldSync),
      ['laundryPounds', 'wheelCreaks', 'gateCreaks', 'roosterCrows', 'gathers'],
      'worldSync preserves exact 5 enumerable keys'
    );
    const door8 = houseInteriors.houses[8].door;
    snd.update(0.05, 5.0, null, { x: door8.x, y: door8.y, z: door8.z + 1.2 }, false);
    const nodesBeforeOpen = snd.context.nodes.length;
    const openRes = houseInteriors.toggleDoor('village-house-8', snd);
    const nodesAfterOpen = snd.context.nodes.length;
    const closeRes = houseInteriors.toggleDoor('village-house-8', snd);
    const nodesAfterClose = snd.context.nodes.length;
    assert.ok(openRes && closeRes && openRes.isOpen !== closeRes.isOpen, 'toggleDoor alternates open & close states');
    assert.equal(snd.getStats().completionSync.doorSwings, 2, 'toggleDoor triggers dedicated doorSwing audio on both open and close');
    assert.ok(nodesAfterOpen - nodesBeforeOpen >= 10, `door push-open synthesizes rich hinge & latch nodes (${nodesAfterOpen - nodesBeforeOpen})`);
    assert.ok(nodesAfterClose - nodesAfterOpen >= 8, `door close synthesizes timber thud & latch drop nodes (${nodesAfterClose - nodesAfterOpen})`);
    assert.notEqual(nodesAfterOpen - nodesBeforeOpen, nodesAfterClose - nodesAfterOpen, 'push-open and close synthesize distinct acoustic signatures');

    // Differentiated timber door acoustic profiles across house scales ('heavy' #0 vs 'standard' #1 vs 'light' #5 & woodcutter)
    assert.equal(houseInteriors.houses[0].door.profile, 'heavy', '#0 grand hall uses heavy timber double-door profile');
    assert.equal(houseInteriors.houses[1].door.profile, 'standard', '#1 hearth cottage uses standard timber door profile');
    assert.equal(houseInteriors.houses[5].door.profile, 'light', '#5 scholar study uses light timber door profile');
    const woodHut = houseInteriors.houses.find(item => item.id === 'woodcutter-hut');
    assert.equal(woodHut?.door?.profile, 'light', 'woodcutter hut single leaf uses light timber door profile');

    const measureOpen = (profile) => {
      const startIdx = snd.context.nodes.length;
      assert.equal(snd.doorSwing(door8.x, door8.z, true, 1.0, profile), true);
      const added = snd.context.nodes.slice(startIdx);
      const oscs = added.filter(n => n.kind === 'oscillator');
      const avgFreq = oscs.reduce((acc, o) => acc + o.frequency.value, 0) / Math.max(1, oscs.length);
      return { profile: snd.getStats().completionSync.lastDoorProfile, oscCount: oscs.length, avgFreq };
    };
    const mHeavy = measureOpen('heavy');
    const mStd = measureOpen('standard');
    const mLight = measureOpen('light');
    assert.equal(mHeavy.profile, 'heavy');
    assert.equal(mStd.profile, 'standard');
    assert.equal(mLight.profile, 'light');
    assert.ok(mHeavy.oscCount > mStd.oscCount && mStd.oscCount > mLight.oscCount,
      `heavy door synthesizes slower multi-tick creak than standard/light (${mHeavy.oscCount} > ${mStd.oscCount} > ${mLight.oscCount})`);
    assert.ok(mHeavy.avgFreq < mStd.avgFreq && mStd.avgFreq < mLight.avgFreq,
      `timber resonance pitch scales cleanly heavy < standard < light (${mHeavy.avgFreq.toFixed(1)} < ${mStd.avgFreq.toFixed(1)} < ${mLight.avgFreq.toFixed(1)} Hz)`);

    // Veranda ceramic clink & warm tea-sip exhale audio (preserves exact 5 worldSync enumerable keys)
    const nodesBeforeSip = snd.context.nodes.length;
    assert.equal(snd.teaSip(door8.x, door8.z), true, 'sound.teaSip plays ceramic clink & warm exhale');
    assert.equal(snd.getStats().completionSync.teaSips, 1, 'completionSync.teaSips increments cleanly');
    assert.ok(snd.context.nodes.length - nodesBeforeSip >= 8, `teaSip synthesizes porcelain clink, sip & exhale (${snd.context.nodes.length - nodesBeforeSip} nodes)`);
    assert.deepEqual(
      Object.keys(snd.getStats().worldSync),
      ['laundryPounds', 'wheelCreaks', 'gateCreaks', 'roosterCrows', 'gathers'],
      'worldSync still preserves exact 5 enumerable keys after teaSip'
    );
    snd.disposeSamples();
  } finally {
    globalThis.window = oldWin;
  }
}

vis.dispose();
weather.dispose();
houseInteriors.dispose();
assert.equal(houseInteriors.getStats().disposed, true, 'houseInteriors disposes cleanly');
console.log(JSON.stringify({ status: 'passed', ...stats }));
