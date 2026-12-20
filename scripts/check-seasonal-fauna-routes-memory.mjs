import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createHeightFunction, createRiverDistance } from '../src/world/terrain.js';
import { createRiverCurve, sampleRiverSpine } from '../src/world/stream.js';
import { Heightfield } from '../src/player/collision.js';
import { createCliff } from '../src/world/cliff.js';
import { createVillage } from '../src/world/village.js';
import { createScatter } from '../src/world/scatter.js';
import { createProps } from '../src/world/props.js';
import { createHinterland } from '../src/world/hinterland.js';
import { createSeasonalFauna } from '../src/world/seasonal-fauna.js';
import { createMountainAndVillageFauna } from '../src/world/mountain-and-village-fauna.js';
import { createVillageRoutes } from '../src/world/village-routes.js';
import { createPeople } from '../src/world/people.js';
import { attachGroundSurface } from '../src/world/ground-surface.js';
import { optimizeStaticVisibility } from '../src/world/static-visibility.js';
import { createPhenologySystem } from '../src/systems/phenology-mist.js';
import { createKinMemory } from '../src/systems/kin-memory.js';
import { createVillagerDialogue } from '../src/systems/villager-dialogue.js';
import { createNpcPresence } from '../src/systems/npc-presence.js';
import { CATALOGUE, catalogueEntry } from '../src/systems/catalogue.js';
import { illustrationSVG } from '../src/systems/field-guide.js';
import { resolveDiscoveryTarget } from '../src/systems/discovery-targets.js';
import { paintBase, projectionFor } from '../src/systems/mapdraw.js';

const world = JSON.parse(readFileSync(new URL('../src/data/world.json', import.meta.url), 'utf8'));

// ============================================================================
// 1. Source Hygiene & Act-3 Spoiler Check
// ============================================================================
const filesToAudit = [
  'src/world/seasonal-fauna.js',
  'src/data/seasonal-fauna.json',
  'src/world/mountain-and-village-fauna.js',
  'src/data/mountain-and-village-fauna.json',
  'src/world/village-routes.js',
  'src/data/village-routes.json',
  'src/systems/kin-memory.js',
  'src/systems/npc-presence.js',
  'src/systems/villager-dialogue.js'
];
for (const rel of filesToAudit) {
  const txt = readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
  assert.equal(/\bconsole\.log\s*\(/.test(txt), false, `zero console.log in ${rel}`);
  for (const taboo of ['太守', '刘子骥', '遂迷']) {
    assert.equal(txt.includes(taboo), false, `no Act-3 spoiler '${taboo}' in ${rel}`);
  }
}

const NEW_CATALOGUE_IDS = [
  'spring-oriole', 'spring-mandarin-duck', 'spring-butterfly',
  'summer-kingfisher', 'summer-frog', 'summer-damselfly',
  'autumn-pheasant', 'autumn-squirrel', 'autumn-waxwing',
  'winter-hare', 'winter-fox', 'winter-magpie',
  'village-cat', 'mountain-sika-deer', 'mountain-macaque', 'mountain-hawk', 'mountain-partridge', 'mountain-crane',
  'village-alleys'
];
for (const id of NEW_CATALOGUE_IDS) {
  const entry = catalogueEntry(id);
  assert.ok(entry && entry.name && entry.text.length >= 16, `catalogue entry valid: ${id}`);
  const svg = illustrationSVG(entry.icon, id);
  assert.match(svg, /^<svg[\s\S]+<\/svg>$/, `custom SVG valid: ${id}`);
  assert.ok(svg.includes(`fg-e-${id}`), `bespoke entry SVG used for ${id}`);
}

// Minimal Canvas/DOM mock for terrain & mapdraw
const noopGrad = () => ({ addColorStop() {} });
const makeMockCtx = () => {
  const ops = { strokes: 0, fills: 0, lines: 0 };
  return new Proxy({
    createRadialGradient: noopGrad,
    createLinearGradient: noopGrad,
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    stroke() { ops.strokes++; },
    fill() { ops.fills++; },
    lineTo() { ops.lines++; },
    _ops: ops
  }, { get: (t, k) => t[k] ?? (() => {}) });
};
globalThis.Path2D = class Path2D { moveTo() {} lineTo() {} closePath() {} };
globalThis.document = {
  createElement: () => ({ width: 512, height: 256, getContext: () => makeMockCtx(), classList: { add() {}, remove() {}, contains: () => false }, style: {}, setAttribute() {}, appendChild() {}, remove() {} }),
  getElementById: () => null,
  body: { classList: { contains: () => false }, appendChild() {} }
};

// Build real terrain + village + hinterland
const curve = createRiverCurve(world.stream.points);
const spine = sampleRiverSpine(curve, 160);
const river = createRiverDistance(spine);
const height = createHeightFunction(world.terrain, river);
const grid = new THREE.PlaneGeometry(world.terrain.size, world.terrain.size, world.terrain.segments, world.terrain.segments);
grid.rotateX(-Math.PI / 2);
const heights = Float32Array.from({ length: grid.attributes.position.count }, (_, i) => height(grid.attributes.position.getX(i), grid.attributes.position.getZ(i)));
grid.dispose();
const field = new Heightfield(world.terrain.size, world.terrain.segments, heights);
const cliff = createCliff(world.cliff, field);
const village = createVillage(structuredClone(world.village), field, world.terrain.pond);
const props = createProps(world.props, field, village.houseInfo, village.plots, village.road);
const hinterland = createHinterland(world.hinterland, field, river, world, village, props, cliff);
const scatter = createScatter(world.scatter, field, () => false, world.village.road, null);
const blockers = [...cliff.blockers, ...village.blockers, ...hinterland.blockers];

// ============================================================================
// 2. Seasonal Fauna Rotation Verification
// ============================================================================
const soundCalls = [];
const mockSound = {
  chirp: (x, z) => soundCalls.push(['chirp', x, z]),
  quack: (x, z) => soundCalls.push(['quack', x, z]),
  frog: (x, z) => soundCalls.push(['frog', x, z]),
  cluck: (x, z) => soundCalls.push(['cluck', x, z]),
  catMeow: (x, z, opts) => soundCalls.push(['catMeow', x, z, opts?.mood || 'greet']),
  catPurr: (x, z) => soundCalls.push(['catPurr', x, z]),
  stagCall: (x, z) => soundCalls.push(['stagCall', x, z]),
  hawkCry: (x, z) => soundCalls.push(['hawkCry', x, z]),
  monkeyChatter: (x, z) => soundCalls.push(['monkeyChatter', x, z]),
  craneCall: (x, z) => soundCalls.push(['craneCall', x, z]),
  voice: () => {}
};

const sf = createSeasonalFauna({ world, field, sound: mockSound, blockers });
const sfStatsSpring = sf.getStats();
assert.equal(sfStatsSpring.season, 'spring');
assert.deepEqual(sfStatsSpring.activeSpecies.sort(), ['spring-butterfly', 'spring-mandarin-duck', 'spring-oriole']);
assert.ok(sfStatsSpring.activeDrawCalls <= 6, `compact active draw calls (${sfStatsSpring.activeDrawCalls})`);

// Verify non-PBR, vertexColors, non-black reflectance on all species meshes
sf.group.traverse((o) => {
  if (!o.isMesh) return;
  assert.equal(o.material.isMeshLambertMaterial, true, `MeshLambertMaterial on ${o.name}`);
  assert.equal(o.material.vertexColors, true, `vertexColors on ${o.name}`);
  const col = o.geometry.attributes.color.array;
  for (let i = 0; i < col.length; i += 3) {
    const lum = 0.2126 * col[i] + 0.7152 * col[i + 1] + 0.0722 * col[i + 2];
    assert.ok(lum >= 0.115, `non-black vertex color lum=${lum.toFixed(3)} in ${o.name}`);
  }
});

// Verify dt <= 0 strict freeze
const snapMatrixBefore = new Float32Array(sf.getActiveActors()[0].mesh.instanceMatrix.array);
for (const badDt of [0, -1, NaN, Infinity]) sf.update(badDt, 10, 30, -100, { timeId: 'day', rainIntensity: 0, snowIntensity: 0 });
assert.deepEqual(sf.getActiveActors()[0].mesh.instanceMatrix.array, snapMatrixBefore, 'seasonalFauna frozen at dt <= 0 / non-finite');

// Verify real motion on positive dt
for (let i = 0; i < 10; i++) sf.update(0.04, i * 0.04, 30, -100, { timeId: 'day', rainIntensity: 0, snowIntensity: 0 });
assert.notDeepEqual(sf.getActiveActors()[0].mesh.instanceMatrix.array, snapMatrixBefore, 'seasonalFauna animates on positive dt');

// Verify season swapping rotates active species & discovery targets cleanly
const expectedSeasons = {
  spring: ['spring-butterfly', 'spring-mandarin-duck', 'spring-oriole'],
  summer: ['summer-damselfly', 'summer-frog', 'summer-kingfisher'],
  autumn: ['autumn-pheasant', 'autumn-squirrel', 'autumn-waxwing'],
  winter: ['winter-fox', 'winter-hare', 'winter-magpie']
};
for (const [sid, exp] of Object.entries(expectedSeasons)) {
  sf.setPhenology(sid);
  sf.update(0.03, 1.0, 20, -120, { timeId: 'day', rainIntensity: 0, snowIntensity: 0 });
  const st = sf.getStats();
  assert.equal(st.season, sid);
  assert.deepEqual(st.activeSpecies.sort(), exp, `${sid} active species`);
  for (const t of sf.targets) {
    const resolved = resolveDiscoveryTarget(t);
    const shouldBeActive = exp.includes(t.id);
    assert.equal(Number.isFinite(resolved.x), shouldBeActive, `target ${t.id} active=${shouldBeActive} in ${sid}`);
  }
  const activeActor = sf.getActiveActors()[0];
  const reacted = sf.react(activeActor.key, activeActor.x + 1, activeActor.z + 1);
  assert.ok(reacted && reacted.speciesId === activeActor.speciesId && reacted.line.length > 10, `react works for ${activeActor.speciesId}`);
}
sf.setPhenology('spring');
assert.deepEqual(sf.getStats().activeSpecies.sort(), expectedSeasons.spring, 'returns cleanly to spring');

// ============================================================================
// 3. Complex Village Alleys & Mountain Routes Verification
// ============================================================================
const preScatterCounts = new Map();
scatter.group.traverse((o) => { if (o.isInstancedMesh) preScatterCounts.set(o.name, o.count); });

const vr = createVillageRoutes({ world, field, village, hinterland, scatter });
const vr2 = createVillageRoutes({ world, field, village, hinterland, scatter: null });
assert.deepEqual(vr2.layout, vr.layout, 'villageRoutes layout is deterministic');
vr2.dispose();

const vrStats = vr.getStats();
console.log('villageRoutes stats:', JSON.stringify(vrStats));
assert.equal(vrStats.enabled, true);
assert.ok(vrStats.routes >= 16, `expected >= 16 routes, got ${vrStats.routes}`);
assert.ok(vrStats.alleyRoutes >= 6, `expected >= 6 alley routes, got ${vrStats.alleyRoutes}`);
assert.ok(vrStats.mountainRoutes >= 10, `expected >= 10 mountain/orchard routes, got ${vrStats.mountainRoutes}`);
assert.ok(vrStats.totalLengthMeters >= 900, `expected >= 900m total routes, got ${vrStats.totalLengthMeters}m`);
assert.ok(vrStats.waystones >= 10, `expected >= 10 fork waystones, got ${vrStats.waystones}`);
assert.ok(vrStats.stepSlabs >= 50, `expected >= 50 flagstone steps, got ${vrStats.stepSlabs}`);
assert.ok(vrStats.totalTris > 400 && vrStats.totalTris < 28000, `route tri budget ok: ${vrStats.totalTris}`);

// Scatter instance counts preserved while treads trimmed
scatter.group.traverse((o) => {
  if (o.isInstancedMesh) assert.equal(o.count, preScatterCounts.get(o.name), `scatter count preserved: ${o.name}`);
});

// Exact 2 static meshes, Lambert, opaque, vertexColors, upward ground normals, staticVisibility acceptance
const vrMeshes = [];
vr.group.traverse((o) => { if (o.isMesh) vrMeshes.push(o); });
assert.equal(vrMeshes.length, 2, 'exactly 2 static meshes');
assert.deepEqual(vrMeshes.map((m) => m.name).sort(), ['village-routes-ground', 'village-routes-solid']);
for (const m of vrMeshes) {
  assert.equal(m.material.isMeshLambertMaterial, true);
  assert.equal(m.material.transparent, false);
  assert.equal(m.material.vertexColors, true);
  const pos = m.geometry.attributes.position.array;
  const nor = m.geometry.attributes.normal.array;
  const col = m.geometry.attributes.color.array;
  for (let i = 0; i < pos.length; i++) assert.ok(Number.isFinite(pos[i]) && Number.isFinite(nor[i]) && Number.isFinite(col[i]));
  for (let i = 0; i < col.length; i += 3) {
    assert.ok(col[i] + col[i + 1] + col[i + 2] > 0.15, `non-black vertex color in ${m.name}`);
  }
  if (m.name === 'village-routes-ground') {
    for (let i = 1; i < nor.length; i += 3) assert.ok(nor[i] > 0.5, 'ground normal upward');
  }
}

const visScene = new THREE.Scene();
visScene.add(vr.group);
const vis = optimizeStaticVisibility(visScene);
assert.equal(vis.entries.length, 2, 'optimizeStaticVisibility manages both village-routes meshes');
vis.dispose();
visScene.remove(vr.group);

// Spatial safety: never enter pond water, crop beds, or house footprints
const pond = world.terrain.pond;
const plotBoxes = [];
for (const blk of world.village.fields.blocks) {
  const [pw, ph] = blk.plot;
  for (let r = 0; r < blk.rows; r++) {
    for (let c = 0; c < blk.cols; c++) {
      const xMin = blk.x + c * (pw + blk.gap);
      const zMax = blk.z - r * (ph + blk.gap);
      plotBoxes.push({ xMin, xMax: xMin + pw, zMin: zMax - ph, zMax });
    }
  }
}
const houseBoxes = village.houseInfo.map((h) => ({ x: h.x, z: h.z, hw: (h.w || 6) * 0.5, hd: (h.d || 5) * 0.5, rot: h.rot || 0 }));
function boxSigned(x, z, b) {
  const ca = Math.cos(b.rot || 0), sa = Math.sin(b.rot || 0);
  const dx = x - b.x, dz = z - b.z;
  const qx = Math.abs(dx * ca - dz * sa) - b.hw;
  const qz = Math.abs(dx * sa + dz * ca) - b.hd;
  return Math.hypot(Math.max(0, qx), Math.max(0, qz)) + Math.min(Math.max(qx, qz), 0);
}
for (const r of vr.layout.routes) {
  for (let i = 1; i < r.points.length; i++) {
    const a = r.points[i - 1], b = r.points[i];
    const steps = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.6));
    for (let s = 0; s <= steps; s++) {
      const u = s / steps;
      const x = a[0] + (b[0] - a[0]) * u;
      const z = a[1] + (b[1] - a[1]) * u;
      assert.ok(Math.hypot(x - pond.x, z - pond.z) >= pond.waterRadius, `${r.id} avoids pond water`);
      for (const pb of plotBoxes) {
        assert.equal(x > pb.xMin + 0.08 && x < pb.xMax - 0.08 && z > pb.zMin + 0.08 && z < pb.zMax - 0.08, false, `${r.id} avoids crop plot at (${x.toFixed(1)},${z.toFixed(1)})`);
      }
      for (const hb of houseBoxes) {
        assert.ok(boxSigned(x, z, hb) >= -0.05, `${r.id} avoids house interior at (${x.toFixed(1)},${z.toFixed(1)})`);
      }
    }
  }
}

// Ground surface material & height integration
const gs = attachGroundSurface(field, { world, village, villageRoutes: vr });
const flagRoute = vr.layout.routes.find((r) => r.kind === 'flagstone');
const earthRoute = vr.layout.routes.find((r) => r.kind === 'earth');
const fp = flagRoute.points[Math.floor(flagRoute.points.length / 2)];
const ep = earthRoute.points[Math.floor(earthRoute.points.length / 2)];
assert.equal(field.surfaceMaterial(fp[0], fp[1]), 'stone', 'flagstone route reports stone footsteps');
assert.equal(field.surfaceMaterial(ep[0], ep[1]), 'dirt', 'earth route reports dirt footsteps');
assert.ok(field.walkSurface(fp[0], fp[1]) >= field.sample(fp[0], fp[1]), 'route walkSurface stays at or above terrain');

// Phenology four-season recolor & byte-exact spring restore for villageRoutes + seasonalFauna sync
const vrGroundSpring = new Float32Array(vr.groundMesh.geometry.attributes.color.array);
const vrSolidSpring = new Float32Array(vr.solidMesh.geometry.attributes.color.array);
const phen = createPhenologySystem({
  world,
  field,
  village,
  villageRoutes: vr,
  seasonalFauna: sf,
  doc: null,
  win: null
});
phen.setPhenology('winter', false);
assert.notDeepEqual(vr.groundMesh.geometry.attributes.color.array, vrGroundSpring, 'winter recolors villageRoutes ground');
assert.deepEqual(sf.getStats().activeSpecies.sort(), expectedSeasons.winter, 'phenology syncs seasonalFauna to winter');
phen.setPhenology('summer', false);
assert.deepEqual(sf.getStats().activeSpecies.sort(), expectedSeasons.summer, 'phenology syncs seasonalFauna to summer');
phen.setPhenology('autumn', false);
assert.deepEqual(sf.getStats().activeSpecies.sort(), expectedSeasons.autumn, 'phenology syncs seasonalFauna to autumn');
phen.setPhenology('spring', false);
assert.deepEqual(vr.groundMesh.geometry.attributes.color.array, vrGroundSpring, 'villageRoutes ground byte-exact spring restore');
assert.deepEqual(vr.solidMesh.geometry.attributes.color.array, vrSolidSpring, 'villageRoutes solid byte-exact spring restore');
assert.deepEqual(sf.getStats().activeSpecies.sort(), expectedSeasons.spring, 'phenology restores seasonalFauna to spring');
phen.dispose();

// Map drawing integration
const proj = projectionFor(world.map.extent, 1600, 720);
const ctxOff = makeMockCtx();
const ctxOn = makeMockCtx();
const mapBase = { field, spots: null, houseInfo: village.houseInfo, marks: props.marks, mulberry: village.mulberry, hinterland, pond: village.pond, chimneys: village.chimneys, spine };
paintBase(ctxOff, proj, world.map, world, { ...mapBase, leisureGrove: {} });
paintBase(ctxOn, proj, world.map, world, { ...mapBase, leisureGrove: {}, villageRoutes: vr.layout });
assert.ok(ctxOn._ops.strokes > ctxOff._ops.strokes, 'mapdraw paints villageRoutes onto handscroll map');

// ============================================================================
// 4. Deep Offline NPC Memory, Progressive Dialogue, Gossip & Presence
// ============================================================================
const memStore = new Map();
const mockStorage = {
  getItem: (k) => memStore.get(k) ?? null,
  setItem: (k, v) => memStore.set(k, String(v)),
  removeItem: (k) => memStore.delete(k)
};

// 4a. Legacy v1 migration compatibility
mockStorage.setItem('taohua.kin.v1', JSON.stringify({
  version: 1,
  kin: { p0: { visits: 2, firstTerm: '清明', lastTerm: '清明', lastSeason: 'spring', lastTopic: 'talk', topics: ['talk'], gifted: ['bamboo'], lastTalkMs: 1000 } },
  festivals: {},
  activities: {},
  commissions: {}
}));
const km1 = createKinMemory({ storage: mockStorage });
assert.equal(km1.getKin('p0').visits, 2);
assert.ok(km1.getBondTier('p0').id !== 'stranger', 'legacy visits+gift migrates to warmer bond tier');
assert.ok(km1.getRememberedSummary('p0').includes('曾于清明相见'), 'remembered summary preserves poetic first-meet phrase');

// 4b. Cross-season reunion, gossip propagation (non-repeating), progressive deep stories & player sharing
let activeSeason = 'spring';
const mockSky = { timeId: 'day', weatherId: 'clear', rainIntensity: 0, snowIntensity: 0 };
const km = createKinMemory({ storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });
const vd = createVillagerDialogue({
  sky: mockSky,
  getWorldClock: () => ({ getState: () => ({ solarTerm: activeSeason === 'winter' ? '大雪' : '清明', shichenName: '巳正' }) }),
  getPhenology: () => ({ currentId: activeSeason }),
  kinMemory: km
});

const villagerA = { kind: 'person', key: 'p1', name: '村人', ref: { role: 'walker', mode: 'road' } };
const villagerB = { kind: 'person', key: 'p2', name: '村人', ref: { role: 'elder', mode: 'sit' } };

// First talk with villager A in Spring
const a0 = vd.beginOrAdvance(villagerA);
assert.ok(a0.replies.length >= 2 && a0.replies.length <= 3);
const a1 = vd.chooseReply(0);
assert.ok(a1 && a1.turn === 1);
const a2 = vd.chooseReply(0);
assert.ok(a2 && a2.turn === 2 && !a2.hasMore);

// Switch season to Winter -> villager A genuinely remembers meeting in Spring!
activeSeason = 'winter';
const aWin = vd.beginOrAdvance(villagerA);
assert.ok(aWin.line.includes('春深') && aWin.line.includes('冬寂'), `expected cross-season reunion line, got: ${aWin.line}`);
assert.ok(aWin.meta.includes('曾于清明相见'), `meta retains poetic memory: ${aWin.meta}`);
assert.ok(aWin.replies.some((r) => r.topic === '__deep__' || r.topic === '__share__'), 'revisit unlocks deep/share progressive options');
// Pick __deep__ if available to verify stage progression
const deepIdx = aWin.replies.findIndex((r) => r.topic === '__deep__');
if (deepIdx >= 0) {
  vd.chooseReply(deepIdx);
  vd.chooseReply(0);
  assert.ok(km.getKin('p1').deepStage >= 1, 'deepStage advances after deep talk');
} else {
  vd.chooseReply(0);
  vd.chooseReply(0);
}

// Player spots Winter Red Fox & visits East Lanke -> villager B hears village gossip and mentions it ONCE
km.recordAnimalSighting('winter-fox', '雪岭赤狐', { season: 'winter', solarTerm: '大雪', timeId: 'day' });
vd.beginOrAdvance(villagerB); // first meet with B
vd.chooseReply(0);
vd.chooseReply(0);
const bRevisit = vd.beginOrAdvance(villagerB);
assert.ok(bRevisit.line.includes('雪岭赤狐'), `villager B mentions unshared gossip about 雪岭赤狐, got: ${bRevisit.line}`);
const shareIdx = bRevisit.replies.findIndex((r) => r.topic === '__share__');
assert.ok(shareIdx >= 0, 'revisit offers player sharing option about recent animal/region');
const shareRes = vd.chooseReply(shareIdx);
assert.ok(shareRes.line.includes('雪岭赤狐'), 'villager responds specifically to shared sighting');
vd.chooseReply(0);

// Revisit B again: the same animal gossip must NOT repeat robotically
const bRevisit2 = vd.beginOrAdvance(villagerB);
assert.equal(bRevisit2.line.includes('刚听') && bRevisit2.line.includes('雪岭赤狐'), false, 'already-shared gossip does not repeat');
vd.close();

// 4c. NPC Living Presence: proactive passing greeting, region witnessing & dt=0 freeze
const greeted = [];
const mockPeople = {
  group: { visible: true },
  list: [
    { x: 25, z: -100, role: 'walker', mode: 'road' },
    { x: 40, z: -120, role: 'talker', mode: 'talk' }
  ],
  greet: (idx, px, pz) => greeted.push([idx, px, pz])
};
const presence = createNpcPresence({
  kinMemory: km,
  people: mockPeople,
  sky: mockSky,
  getPhenology: () => ({ currentId: 'winter' }),
  getWorldClock: () => ({ getState: () => ({ solarTerm: '大雪' }) }),
  sound: mockSound,
  doc: globalThis.document
});
// Freeze check at dt = 0
presence.update(0, { x: 26, z: -100 });
assert.equal(presence.getStats().simTime, 0, 'npcPresence freezes at dt = 0');

// Advance past initial global cooldown near villager p0 (already greeted/or stranger) and also near landmark
for (let i = 0; i < 200; i++) {
  presence.update(0.05, { x: 26.5, z: -100, godFlight: false, aboardSkiff: false });
}
assert.ok(presence.getStats().ambientCount >= 1, 'nearby villager proactively greets passing visitor');
assert.ok(greeted.length >= 1, 'proactive passing greeting turns villager physically toward visitor');

// Walk to East Cloud Pavilion -> witnessed into village memory
presence.update(0.05, { x: 124.5, z: -170, godFlight: false, aboardSkiff: false });
for (let i = 0; i < 25; i++) presence.update(0.05, { x: 124.5, z: -170, godFlight: false, aboardSkiff: false });
assert.ok(km.getPlayerProfile().visitedRegions.includes('东皋观云亭'), 'presence witnesses scenic region visit into kinMemory');

// ============================================================================
// 5. Village Cats + Proximity Audio + Mountain Wildlife + Alley Walkers + HUD
// ============================================================================
soundCalls.length = 0;
const mv = createMountainAndVillageFauna({ world, field, sound: mockSound, blockers });
const mvStats = mv.getStats();
assert.equal(mvStats.enabled, true);
assert.equal(mvStats.catCount, 7, '7 village cats placed');
assert.ok(mvStats.mountainCount >= 25, `mountain wildlife count >= 25 (got ${mvStats.mountainCount})`);
assert.equal(mvStats.speciesCount, 6, 'cat + 5 mountain wildlife species');

// Non-PBR, vertexColors, non-black reflectance, chainProgramCacheKey
mv.group.traverse((o) => {
  if (!o.isMesh) return;
  assert.equal(o.material.isMeshLambertMaterial, true, `MeshLambertMaterial on ${o.name}`);
  assert.equal(o.material.vertexColors, true, `vertexColors on ${o.name}`);
  assert.ok(String(o.material.customProgramCacheKey?.() || '').includes('mv-fauna-v1'), `chained cache key on ${o.name}`);
  const col = o.geometry.attributes.color.array;
  for (let i = 0; i < col.length; i += 3) {
    const lum = 0.2126 * col[i] + 0.7152 * col[i + 1] + 0.0722 * col[i + 2];
    assert.ok(lum >= 0.12, `non-black vertex color lum=${lum.toFixed(3)} in ${o.name}`);
  }
});

// Strict dt <= 0 freeze
const catMesh = mv.group.getObjectByName('mv-fauna-village-cat');
assert.ok(catMesh && catMesh.isInstancedMesh, 'village-cat InstancedMesh present');
const catSnap = new Float32Array(catMesh.instanceMatrix.array);
for (const badDt of [0, -0.5, NaN, Infinity]) {
  mv.update(badDt, 5.0, { x: 33, z: -55 }, { rain: 0, isNight: false });
}
assert.deepEqual(catMesh.instanceMatrix.array, catSnap, 'mountainVillageFauna frozen at dt <= 0');

// Approach first village cat -> emits proximity catMeow and close-range catPurr!
const firstCat = mv.getActiveActors().find((a) => a.mode === 'cat');
assert.ok(firstCat, 'active village cat actor exposed');
firstCat.soundCooldown = 0;
firstCat.purrCooldown = 0;
for (let i = 0; i < 40; i++) {
  mv.update(0.05, i * 0.05, { x: firstCat.x + 2.5, z: firstCat.z + 1.0 }, { rain: 0, isNight: false });
}
assert.notDeepEqual(catMesh.instanceMatrix.array, catSnap, 'village cats animate on positive dt');
assert.ok(soundCalls.some((c) => c[0] === 'catMeow'), 'approaching village cat triggers proximity catMeow');
assert.ok(soundCalls.some((c) => c[0] === 'catPurr'), 'lingering close to village cat triggers close-range catPurr');

// Petting interaction (E) triggers affectionate pet meow + purr + poetic caption
soundCalls.length = 0;
const petRes = mv.interactAt(firstCat.x + 1.0, firstCat.z + 1.0, 'village-cat');
assert.ok(petRes && petRes.mode === 'cat' && petRes.caption.length >= 12, 'petting cat returns poetic caption');
assert.ok(soundCalls.some((c) => c[0] === 'catMeow' && c[3] === 'pet'), 'petting cat triggers pet meow');
assert.ok(soundCalls.some((c) => c[0] === 'catPurr'), 'petting cat triggers purr');

// Rain/night sheltering for village cats
for (let i = 0; i < 160; i++) {
  mv.update(0.05, 10 + i * 0.05, { x: 500, z: 500 }, { rain: 0.85, isNight: false });
}
assert.equal(firstCat.state, 'shelter', 'village cat shelters under eaves in rain');
assert.ok(Math.hypot(firstCat.x - firstCat.shelterX, firstCat.z - firstCat.shelterZ) < 1.0, 'village cat reaches eave shelter');

// Mountain wildlife discovery targets + interaction
for (const t of mv.targets) {
  const res = resolveDiscoveryTarget(t);
  assert.ok(Number.isFinite(res.x) && Number.isFinite(res.y) && Number.isFinite(res.z), `mv target resolves: ${t.id}`);
}
const deer = mv.getActiveActors().find((a) => a.mode === 'deer');
const deerObs = mv.interactAt(deer.x + 2, deer.z + 2, 'mountain-sika-deer');
assert.ok(deerObs && deerObs.caption.length >= 12, 'mountain sika deer observation works');

// Alley walkers in people.js: preserves exact API keys, walks smoothly on 西厢曲巷 & 桑荫横巷, shelters cleanly
const basePeople = createPeople(world.people, field, village.houseInfo, village.road, village.plots, blockers);
const alleySpecs = vr.layout.routes.filter((r) => r.id === 'alley-west-spine' || r.id === 'lane-mid-south-cross');
const alleyPeople = createPeople(world.people, field, village.houseInfo, village.road, village.plots, blockers, { alleyRoutes: alleySpecs });
assert.deepEqual(Object.keys(alleyPeople).sort(), ['count', 'greet', 'group', 'list', 'setRain', 'update'], 'people API keys strictly preserved');
assert.equal(alleyPeople.count, basePeople.count + 2, 'adds 2 alley walkers when alleyRoutes provided');
const alleyWalkers = alleyPeople.list.filter((p) => p.alleyId);
assert.equal(alleyWalkers.length, 2, 'both alley walkers tagged with alleyId');
alleyPeople.update(0.05, 0.05, 500, 500, { timeId: 'day', rainIntensity: 0, snowIntensity: 0 });
const awStart = alleyWalkers.map((p) => [p.x, p.z]);
for (let i = 1; i <= 40; i++) {
  alleyPeople.update(0.05, i * 0.05, 500, 500, { timeId: 'day', rainIntensity: 0, snowIntensity: 0 });
}
alleyWalkers.forEach((p, i) => {
  assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z), `alley walker ${p.alleyId} finite`);
  assert.ok(Math.hypot(p.x - awStart[i][0], p.z - awStart[i][1]) > 0.4, `alley walker ${p.alleyId} patrols smoothly`);
});

// Narrow-screen mobile CSS fix verification
const cssTxt = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
assert.ok(cssTxt.includes('bottom: max(124px, calc(env(safe-area-inset-bottom, 0px) + 116px))'), 'mobile quiet-notice lifted above hud-footer');
assert.ok(cssTxt.includes('bottom: max(128px, calc(env(safe-area-inset-bottom, 0px) + 120px))'), 'narrow-portrait quiet-notice lifted cleanly');

// Dispose idempotence
sf.dispose();
sf.dispose();
mv.dispose();
mv.dispose();
vr.dispose();
vr.dispose();
presence.dispose();
presence.dispose();

console.log('PASS check-seasonal-fauna-routes-memory (seasonal fauna + village cats & audio + mountain wildlife + obstacle-free routes + alley walkers + deep NPC memory)');
