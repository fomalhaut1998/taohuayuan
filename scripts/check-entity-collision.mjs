import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PLAYER_ENTITY_RADIUS,
  personBodyRadius,
  animalCapsuleOf,
  isEntityActive,
  resolvePlayerLivingCollision
} from '../src/systems/entity-collision.js';
import { capsuleProfile, capsuleGap, pointClearOfBlockers } from '../src/systems/living-behavior.js';
import { createBarrier } from '../src/systems/barrier.js';
import { createFauna } from '../src/systems/fauna.js';
import { createPeople } from '../src/world/people.js';

const world = JSON.parse(readFileSync(new URL('../src/data/world.json', import.meta.url), 'utf8'));
const field = { sample: () => 2.0, walkSurface: () => 2.0, slope: () => 0 };
const checks = [];

function check(name, fn) {
  fn();
  checks.push(name);
}

function disposeActor(actor) {
  const mats = new Set();
  for (const m of actor.group.children) {
    m.geometry?.dispose?.();
    if (m.material) mats.add(m.material);
  }
  for (const m of mats) m.dispose?.();
}

function makeAnimal(kind, context = {}) {
  const cfg = structuredClone(world.fauna);
  cfg.species = cfg.species.filter(s => s.kind === kind);
  cfg.pauseRange = [15, 15];
  const grp = cfg[cfg.species[0].key];
  grp.count = 1;
  grp.homes = [[0, 0]];
  grp.radius = 4;
  const fauna = createFauna(cfg, field, {}, context);
  const a = fauna.animals[0];
  Object.assign(a, { x: 0, z: 0, homeX: 0, homeZ: 0, tx: 0, tz: 0, timer: 15, yaw: 0 });
  return fauna;
}

const houses = [
  { x: 27, z: 4, doorX: 27, doorZ: 1.2, rot: 0 },
  { x: 8, z: 9, doorX: 8, doorZ: 6, rot: 0 }
];
const road = { total: 60, at: at => ({ x: at, z: 0, nx: 0, nz: 1 }) };
const makePeople = (blockers = []) => createPeople(structuredClone(world.people), field, houses, road, [[12, 5], [15, 5]], blockers);

// 1. Player vs fauna & extra animal capsules (head-on block + angled smooth slide)
check('player cannot clip fauna ox/dog/chicken/duck or extra animals and slides tangentially', () => {
  for (const kind of ['ox', 'dog', 'chicken', 'duck']) {
    const fauna = makeAnimal(kind);
    const a = fauna.animals[0];
    a.x = 0; a.y = 2.0; a.z = 0; a.yaw = Math.PI * 0.5; // nose facing +X
    const obstacles = { animals: fauna.animals, people: [], extraAnimals: [], extraActors: [] };
    const cp = animalCapsuleOf(a, {});

    // Walk head-on from +X into animal nose
    const p = { x: 2.2, y: 2.0, z: 0, vx: -3.2, vz: 0, grounded: true, airborne: false };
    let minGap = Infinity;
    for (let i = 0; i < 60; i++) {
      p.x += p.vx * 0.05;
      p.z += p.vz * 0.05;
      resolvePlayerLivingCollision(p, obstacles, { field });
      const g = capsuleGap(p.x, p.z, 0, 0, 0, PLAYER_ENTITY_RADIUS, a.x, a.z, a.yaw, cp.rear, cp.front, cp.radius);
      if (g.gap < minGap) minGap = g.gap;
      p.vx = -3.2;
    }
    assert(minGap >= -0.005, `player clipped ${kind} nose (minGap=${minGap.toFixed(4)})`);
    assert(p.x >= cp.front + cp.radius + PLAYER_ENTITY_RADIUS - 0.02, `player penetrated ${kind} front`);

    // Walk at an oblique angle into ox flank -> must slide tangentially past
    if (kind === 'ox') {
      const pSlide = { x: 1.8, y: 2.0, z: 0.35, vx: -3.0, vz: 1.4, grounded: true, airborne: false };
      const startZ = pSlide.z;
      for (let i = 0; i < 45; i++) {
        pSlide.x += -3.0 * 0.05;
        pSlide.z += 1.4 * 0.05;
        pSlide.vx = -3.0; pSlide.vz = 1.4;
        resolvePlayerLivingCollision(pSlide, obstacles, { field });
        const g = capsuleGap(pSlide.x, pSlide.z, 0, 0, 0, PLAYER_ENTITY_RADIUS, a.x, a.z, a.yaw, cp.rear, cp.front, cp.radius);
        assert(g.gap >= -0.005, `angled slide clipped ox (gap=${g.gap.toFixed(4)})`);
      }
      assert(pSlide.z > startZ + 1.0, 'angled push against ox must slide smoothly tangentially');
    }
    disposeActor(fauna);
  }

  // Extra sculpted animals: plowing ox (including head/horns), borderland goat, outer-wilds deer, homestead rooster
  const extraAnimals = [
    { id: 'plow-ox', kind: 'buffalo', x: 0, y: 2.0, z: 0, yaw: 0, rear: -0.58, front: 0.68, radius: 0.48 },
    { id: 'vb-goat-0', kind: 'goat', x: 5, y: 2.0, z: 0, yaw: 0.3, scale: 1, rear: -0.14, front: 0.28, radius: 0.24 },
    { id: 'ow-deer-0', kind: 'deer', x: 10, y: 2.0, z: 0, yaw: -0.4, scale: 1, rear: -0.20, front: 0.36, radius: 0.32 },
    { id: 'qh-rooster', kind: 'rooster', x: 15, y: 2.0, z: 0, yaw: 0, rear: -0.08, front: 0.12, radius: 0.26, active: true }
  ];
  const obs = { animals: [], people: [], extraAnimals, extraActors: [] };
  for (const ea of extraAnimals) {
    const p = { x: ea.x, y: 2.0, z: ea.z + 1.6, vx: 0, vz: -3.0, grounded: true, airborne: false };
    for (let i = 0; i < 40; i++) {
      p.z -= 3.0 * 0.05;
      p.vz = -3.0;
      resolvePlayerLivingCollision(p, obs, { field });
      const g = capsuleGap(p.x, p.z, 0, 0, 0, PLAYER_ENTITY_RADIUS, ea.x, ea.z, ea.yaw, ea.rear, ea.front, ea.radius);
      assert(g.gap >= -0.005, `player clipped ${ea.id} (gap=${g.gap.toFixed(4)})`);
    }
  }
});

// 2. Vertical jump clearance, flight/skiff/seated exemption, and portal-hidden / inactive guards
check('vertical clearance, flight/skiff/seated bypass, and portal-hidden / inactive guards', () => {
  const chicken = { kind: 'chicken', x: 0, y: 2.0, z: 0, yaw: 0, scale: 1 };
  const ox = { kind: 'ox', x: 4, y: 2.0, z: 0, yaw: 0, scale: 1.3 };
  const hiddenNpc = { id: 'hidden', x: 8, y: 2.0, z: 0, s: 1, owner: { visible: false } };
  const shelteredNpc = { id: 'sheltered', x: 12, y: 2.0, z: 0, s: 1, active: false };
  const perchedRooster = { id: 'rooster', kind: 'rooster', x: 16, y: 2.0, z: 0, active: false };
  const obs = {
    animals: [chicken, ox],
    extraAnimals: [perchedRooster],
    people: [],
    extraActors: [hiddenNpc, shelteredNpc]
  };

  // Jumping over chicken (height ~0.50m) at +0.62m clears cleanly
  const jumperOverChicken = { x: 0, y: 2.62, z: 0, vx: 0, vz: 0, airborne: true };
  assert.equal(resolvePlayerLivingCollision(jumperOverChicken, obs, { field }), false, 'jump clears low chicken');

  // Jumping at +0.62m still collides with tall ox (height ~1.48m)
  const jumperIntoOx = { x: 4, y: 2.62, z: 0.2, vx: 0, vz: 0, airborne: true };
  assert.equal(resolvePlayerLivingCollision(jumperIntoOx, obs, { field }), true, 'mid-jump still blocked by tall ox');

  // Flight, skiff, seated bypass all living collisions
  for (const flag of ['godFlight', 'aboardSkiff', 'seated']) {
    const p = { x: 4, y: 2.0, z: 0.1, vx: 0, vz: 0, [flag]: true };
    assert.equal(resolvePlayerLivingCollision(p, obs, { field }), false, `${flag} bypasses living collision`);
  }

  // Portal-hidden / inactive actors never cause ghost collisions
  for (const tx of [8, 12, 16]) {
    const p = { x: tx, y: 2.0, z: 0.05, vx: 0, vz: 0 };
    assert.equal(resolvePlayerLivingCollision(p, obs, { field }), false, `inactive entity at x=${tx} has no ghost collision`);
  }
  assert.equal(isEntityActive({ kind: 'bird', x: 0, z: 0, mode: 'flush', lift: 1.2 }, true), false, 'airborne bird inactive');
});

// 3. Player vs Humans (including Wuling radius:3.5 safeguard, E interaction reach, wall-squeeze safety)
check('player vs humans respects torso radius (not interaction radius 3.5), E range, and static walls', () => {
  const outskirtNpc = { id: 'wo-ferryman', x: 0, y: 2.0, z: 0, radius: 3.5, bodyRadius: 0.31, active: true };
  const rawInteractionNpc = { id: 'wo-raw', x: 5, y: 2.0, z: 0, radius: 3.5, active: true }; // even without bodyRadius!
  const childNpc = { id: 'child', mode: 'circle', x: 10, y: 2.0, z: 0, radius: 4.6, s: 0.65 }; // circle orbit radius!
  assert(personBodyRadius(outskirtNpc) < 0.4, 'bodyRadius used over interaction radius');
  assert(personBodyRadius(rawInteractionNpc) < 0.4, 'never reads interaction .radius as body size');
  assert(personBodyRadius(childNpc) < 0.25, 'never reads child circle orbit .radius as body size');

  const obs = { animals: [], extraAnimals: [], people: [childNpc], extraActors: [outskirtNpc, rawInteractionNpc] };
  for (const npc of [outskirtNpc, rawInteractionNpc, childNpc]) {
    const p = { x: npc.x + 1.8, y: 2.0, z: 0, vx: -2.5, vz: 0, grounded: true };
    for (let i = 0; i < 40; i++) {
      p.x -= 2.5 * 0.05;
      p.vx = -2.5;
      resolvePlayerLivingCollision(p, obs, { field });
    }
    const dist = Math.hypot(p.x - npc.x, p.z - npc.z);
    const minExpect = PLAYER_ENTITY_RADIUS + personBodyRadius(npc) - 0.005;
    assert(dist >= minExpect, `player clipped ${npc.id} (dist=${dist.toFixed(3)} < ${minExpect.toFixed(3)})`);
    assert(dist < 1.2, `player can comfortably approach ${npc.id} within E interaction range 2.0m (dist=${dist.toFixed(3)})`);
  }

  // Wall squeeze: NPC standing close to a wall must never push player through the wall
  const wall = { x: 0, z: -1.0, hw: 4.0, hd: 0.2, rot: 0 };
  const blockers = [wall];
  const barrier = createBarrier(blockers);
  const wallNpc = { id: 'wall-npc', x: 0, y: 2.0, z: -0.2, s: 1.0 };
  const p = { x: 0, y: 2.0, z: -0.45, vx: 0, vz: 0, grounded: true };
  for (let i = 0; i < 15; i++) {
    resolvePlayerLivingCollision(p, { animals: [], extraAnimals: [], people: [wallNpc], extraActors: [] }, { blockers, field });
    barrier.resolve(p, 0.42);
  }
  assert(pointClearOfBlockers(p.x, p.z, blockers, 0.34), `wall squeeze pushed player into wall (${p.x.toFixed(2)}, ${p.z.toFixed(2)})`);
});

// 4. Moving fauna & people smoothly avoid a stationary player
check('moving ox, sparrow, road walker, and child smoothly avoid stationary player', () => {
  // 4a. Walking ox directed straight into a stationary player -> steers around cleanly
  const oxFauna = makeAnimal('ox');
  const ox = oxFauna.animals[0];
  Object.assign(ox, { x: -4.2, z: 0, homeX: 0, homeZ: 0, tx: 4.2, tz: 0, mode: 'walk', timer: 25, yaw: Math.PI / 2 });
  const playerX = 0, playerZ = 0.05;
  let minOxPlayerGap = Infinity;
  for (let i = 0; i < 240; i++) {
    oxFauna.update(0.05, i * 0.05, playerX, playerZ, { playerActive: true, playerY: 2.0 });
    const g = capsuleGap(ox.x, ox.z, ox.yaw, ox.capRear, ox.capFront, ox.capRadius, playerX, playerZ, 0, 0, 0, PLAYER_ENTITY_RADIUS);
    if (g.gap < minOxPlayerGap) minOxPlayerGap = g.gap;
  }
  assert(minOxPlayerGap >= -0.02, `walking ox clipped stationary player (minGap=${minOxPlayerGap.toFixed(3)})`);
  disposeActor(oxFauna);

  // 4b. Ox react glance when player is close does not step into player
  const oxGlance = makeAnimal('ox');
  const oxG = oxGlance.animals[0];
  Object.assign(oxG, { x: 0, z: 0, homeX: 0, homeZ: 0, tx: 0, tz: 0, yaw: 0 });
  oxGlance.react(0, 0, 1.35);
  for (let i = 0; i < 60; i++) {
    oxGlance.update(0.05, i * 0.05, 0, 1.35, { playerActive: true, playerY: 2.0 });
    const g = capsuleGap(oxG.x, oxG.z, oxG.yaw, oxG.capRear, oxG.capFront, oxG.capRadius, 0, 1.35, 0, 0, 0, PLAYER_ENTITY_RADIUS);
    assert(g.gap >= -0.02, `glancing ox clipped close player (gap=${g.gap.toFixed(3)})`);
  }
  disposeActor(oxGlance);

  // 4c. Grounded sparrow hops aside when player stands right next to it
  const birdFauna = makeAnimal('bird');
  const bird = birdFauna.animals[0];
  Object.assign(bird, { x: 0, z: 0, mode: 'idle', timer: 15, lift: 0, recoverUntil: 99 });
  birdFauna.update(0.05, 0.05, 0.08, 0.02, { playerActive: true, playerY: 2.0 });
  assert(Math.hypot(bird.x - 0.08, bird.z - 0.02) > 0.14, 'grounded sparrow hopped aside from player');
  disposeActor(birdFauna);

  // 4d. Village road walker avoids stationary player standing dead-center on its lane
  const actors = makePeople();
  const walkers = actors.list.filter(p => p.mode === 'road');
  walkers.forEach((p, idx) => {
    if (idx === 0) {
      Object.assign(p, { at: 15, dir: 1, yieldOffset: 0, avoidX: 0, avoidZ: 0, speed: 0.95, pauseT: 0, nextPause: 99, delivery: null, nextDelivery: 99 });
    } else {
      Object.assign(p, { at: 50 + idx * 2, dir: 1, pauseT: 30, delivery: null, nextDelivery: 99 });
    }
  });
  const w = walkers[0];
  // Place player directly on walker's road lane (z = -0.9 because road lane is ra.z - ra.nz * 0.9)
  const px = 21.0, pz = -0.9;
  let minWalkerPlayerGap = Infinity;
  for (let i = 0; i < 240; i++) {
    actors.update(0.05, i * 0.05, px, pz, { playerActive: true, playerY: 2.0 });
    const g = capsuleGap(w.x, w.z, 0, 0, 0, personBodyRadius(w), px, pz, 0, 0, 0, PLAYER_ENTITY_RADIUS);
    if (g.gap < minWalkerPlayerGap) minWalkerPlayerGap = g.gap;
  }
  assert(minWalkerPlayerGap >= -0.02, `road walker clipped stationary player (minGap=${minWalkerPlayerGap.toFixed(3)})`);
  assert(w.at > 23.0, `road walker passed stationary player cleanly (at=${w.at.toFixed(2)})`);
  disposeActor(actors);
});

// 5. Village people night-home & rain-shelter non-overlap
check('village people nightHome and rain shelter spots never overlap across villagers', () => {
  const actors = makePeople();
  // Verify distinct nightHome slots
  for (let i = 0; i < actors.list.length; i++) {
    const a = actors.list[i];
    if (!a.nightHome) continue;
    for (let j = i + 1; j < actors.list.length; j++) {
      const b = actors.list[j];
      if (!b.nightHome) continue;
      const d = Math.hypot(a.nightHome.x - b.nightHome.x, a.nightHome.z - b.nightHome.z);
      assert(d >= 0.62, `nightHome overlap between villager ${i} and ${j} (dist=${d.toFixed(3)})`);
    }
  }
  // Simulate rain shelter arrival and verify no settled sheltered villagers stack
  actors.setRain(true);
  for (let i = 0; i < 320; i++) {
    actors.update(0.05, i * 0.05, 1000, 1000, { timeId: 'day', rainIntensity: 0.7 });
  }
  const settled = actors.list.filter(p => (p.shelter && p.shelter.phase === 'out') || p.mode === 'talk' || p.mode === 'sit');
  for (let i = 0; i < settled.length; i++) {
    for (let j = i + 1; j < settled.length; j++) {
      const a = settled[i], b = settled[j];
      if (a.socialGroup !== undefined && a.socialGroup === b.socialGroup) continue;
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      assert(d >= 0.50, `rain shelter overlap between ${a.role} and ${b.role} (dist=${d.toFixed(3)})`);
    }
  }
  disposeActor(actors);
});

// 6. Main wiring contract check
check('main.js wires player living collision, complete obstacle sync, and playerActive/playerY', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert(main.includes("from './systems/entity-collision.js'"), 'imports entity-collision.js');
  const barrierIdx = main.indexOf('barrier.resolve(player.state, 0.42);');
  const livingColIdx = main.indexOf('resolvePlayerLivingCollision(player.state, round6LivingObstacles', barrierIdx);
  const camIdx = main.indexOf('player.syncCamera(camera);', barrierIdx);
  assert(barrierIdx > 0 && livingColIdx > barrierIdx && livingColIdx < camIdx, 'resolves player living collision between barrier.resolve and syncCamera');
  assert(main.includes('valleyBorderlands.getAnimalObstacles?.()'), 'syncs valleyBorderlands goats');
  assert(main.includes('qinHanCompletion.getInteractables?.()'), 'syncs qinHanCompletion night feasters');
  assert(main.includes('oxPlowing.getVillagers?.()'), 'syncs oxPlowing plowman without duplicating ox as human');
  assert(!main.includes('const oxActors = oxPlowing.getInteractables?.()'), 'removed old oxPlowing.getInteractables duplication');
  assert(main.includes('livingContext.playerActive ='), 'updates livingContext.playerActive');
  assert(main.includes('livingContext.playerY ='), 'updates livingContext.playerY');
});

console.log(JSON.stringify({ status: 'passed', count: checks.length, checks }));
