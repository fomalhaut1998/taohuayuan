// 玩家与活体（村人、劳作角色、家畜、山野走兽）的统一胶囊碰撞与平滑滑移推离。
// 全程复用预分配缓冲，热路径零堆分配；自动尊重飞行、乘舟、落座与纵轴跃越高度差。
import { capsuleProfile, capsuleGap, pointClearOfBlockers } from './living-behavior.js';

export const PLAYER_ENTITY_RADIUS = 0.36;
export const PLAYER_ENTITY_HEIGHT = 1.72;

const _cap = { rear: 0, front: 0, radius: 0.3, mass: 1 };
const _gap = { dist: 0, minDist: 0, gap: 0, overlap: 0, nx: 0, nz: 1, s: 0, t: 0 };

export function personBodyRadius(person) {
  if (!person) return 0.31;
  if (Number.isFinite(person.bodyRadius) && person.bodyRadius > 0) return person.bodyRadius;
  const s = Number.isFinite(person.s) ? person.s : (Number.isFinite(person.scale) ? person.scale : 1);
  return (person.basket ? 0.34 : 0.31) * s;
}

export function animalCapsuleOf(animal, out = _cap) {
  if (!animal) {
    out.rear = 0; out.front = 0; out.radius = 0.3; out.mass = 1;
    return out;
  }
  if (animal.capRadius !== undefined) {
    out.rear = animal.capRear || 0;
    out.front = animal.capFront || 0;
    out.radius = animal.capRadius;
    out.mass = animal.capMass || 1;
  } else if (animal.radius !== undefined && (animal.rear !== undefined || animal.front !== undefined)) {
    out.rear = animal.rear || 0;
    out.front = animal.front || 0;
    out.radius = animal.radius;
    out.mass = animal.mass || 1;
  } else {
    capsuleProfile(animal.kind || 'ox', animal.scale, out);
    if (animal.radius !== undefined && animal.rear === undefined && animal.front === undefined) {
      out.radius = Math.min(out.radius, animal.radius);
    }
  }
  return out;
}

export function entityHeight(entity, isAnimal) {
  if (!entity) return 1.6;
  if (Number.isFinite(entity.height) && entity.height > 0) return entity.height;
  if (!isAnimal) {
    const s = Number.isFinite(entity.s) ? entity.s : (Number.isFinite(entity.scale) ? entity.scale : 1);
    const seated = entity.mode === 'sit' || entity.nightRest === true;
    return (seated ? 1.25 : 1.72) * s;
  }
  const kind = entity.kind;
  const sc = Number.isFinite(entity.scale) ? entity.scale : 1;
  if (kind === 'ox') {
    const k = sc / 1.3;
    return (entity.mode === 'sleep' ? 0.96 : 1.48) * (k > 0 ? k : 1);
  }
  if (kind === 'buffalo') {
    return (entity.mode === 'night-rest' || entity.mode === 'rest' ? 0.96 : 1.46) * sc;
  }
  if (kind === 'deer') return 1.35 * sc;
  if (kind === 'goat') return 0.85 * sc;
  if (kind === 'dog') return (entity.mode === 'sleep' ? 0.42 : 0.74) * sc;
  if (kind === 'chicken' || kind === 'duck' || kind === 'henBrood' || kind === 'rooster') return 0.50 * sc;
  if (kind === 'bird') return 0.28 * sc;
  return 1.0 * sc;
}

export function isEntityActive(entity, isAnimal) {
  if (!entity || !Number.isFinite(entity.x) || !Number.isFinite(entity.z)) return false;
  if (entity.active === false || entity.visible === false || entity.hidden === true || entity.sheltered === true) return false;
  if (entity.owner && entity.owner.visible === false) return false;
  if (isAnimal && entity.kind === 'bird' && (entity.mode === 'flush' || (entity.lift || 0) > 0.28)) return false;
  return true;
}

export function isPlayerOnFoot(playerState) {
  return Boolean(
    playerState &&
    Number.isFinite(playerState.x) &&
    Number.isFinite(playerState.z) &&
    !playerState.godFlight &&
    !playerState.aboardSkiff
  );
}

function verticalOverlaps(playerY, entity, isAnimal, field) {
  if (!Number.isFinite(playerY)) return true;
  let ey = Number.isFinite(entity.y) ? entity.y : NaN;
  if (!Number.isFinite(ey) && field) {
    ey = typeof field.walkSurface === 'function' ? field.walkSurface(entity.x, entity.z) : field.sample(entity.x, entity.z);
  }
  if (!Number.isFinite(ey)) return true;
  const eh = entityHeight(entity, isAnimal);
  if (playerY >= ey + eh - 0.08) return false;
  if (playerY + PLAYER_ENTITY_HEIGHT <= ey + 0.08) return false;
  return true;
}

export function playerCapsuleGapAt(x, z, yaw, rear, front, radius, playerState, out = _gap, entityY = NaN, entityH = 1.6) {
  if (!isPlayerOnFoot(playerState)) {
    out.dist = 99; out.minDist = radius + PLAYER_ENTITY_RADIUS; out.gap = 99; out.overlap = 0; out.nx = 0; out.nz = 1;
    return out;
  }
  if (Number.isFinite(playerState.y) && Number.isFinite(entityY)) {
    if (playerState.y >= entityY + entityH - 0.08 || playerState.y + PLAYER_ENTITY_HEIGHT <= entityY + 0.08) {
      out.dist = 99; out.minDist = radius + PLAYER_ENTITY_RADIUS; out.gap = 99; out.overlap = 0; out.nx = 0; out.nz = 1;
      return out;
    }
  }
  return capsuleGap(x, z, yaw || 0, rear || 0, front || 0, radius, playerState.x, playerState.z, 0, 0, 0, PLAYER_ENTITY_RADIUS, out);
}

const SLIDE_ANGLES = [0.68, -0.68, 1.15, -1.15];

function pushPlayerOut(playerState, nx, nz, overlap, blockers, wallPad) {
  let dx = nx * overlap;
  let dz = nz * overlap;
  let tx = playerState.x + dx;
  let tz = playerState.z + dz;
  let pnx = nx;
  let pnz = nz;

  if (blockers && blockers.length && !pointClearOfBlockers(tx, tz, blockers, wallPad)) {
    for (let k = 0; k < SLIDE_ANGLES.length; k++) {
      const a = SLIDE_ANGLES[k];
      const ca = Math.cos(a), sa = Math.sin(a);
      const rx = nx * ca - nz * sa;
      const rz = nx * sa + nz * ca;
      const cx = playerState.x + rx * overlap;
      const cz = playerState.z + rz * overlap;
      if (pointClearOfBlockers(cx, cz, blockers, wallPad)) {
        tx = cx;
        tz = cz;
        pnx = rx;
        pnz = rz;
        break;
      }
    }
  }

  playerState.x = tx;
  playerState.z = tz;
  if (Number.isFinite(playerState.vx) && Number.isFinite(playerState.vz)) {
    const vn = playerState.vx * pnx + playerState.vz * pnz;
    if (vn < 0) {
      playerState.vx -= vn * pnx;
      playerState.vz -= vn * pnz;
    }
    playerState.vx *= 0.90;
    playerState.vz *= 0.90;
  }
}

export function resolvePlayerLivingCollision(playerState, livingObstacles, options = {}) {
  if (!isPlayerOnFoot(playerState) || !livingObstacles || playerState.seated) return false;
  const playerRadius = Number.isFinite(options.playerRadius) ? options.playerRadius : PLAYER_ENTITY_RADIUS;
  const blockers = options.blockers || null;
  const field = options.field || null;
  const passes = options.passes || 3;
  const wallPad = Math.max(0.32, playerRadius - 0.02);
  const skipGroundedBirds = options.skipBirds !== false;

  const animals = livingObstacles.animals;
  const extraAnimals = livingObstacles.extraAnimals;
  const people = livingObstacles.people;
  const extraActors = livingObstacles.extraActors;

  let anyMoved = false;
  for (let pass = 0; pass < passes; pass++) {
    let passMoved = false;

    // 1. Fauna animals
    if (animals) {
      for (let i = 0; i < animals.length; i++) {
        const a = animals[i];
        if (!a || !(Math.abs(a.x - playerState.x) <= 3.6 && Math.abs(a.z - playerState.z) <= 3.6)) continue;
        if (!isEntityActive(a, true)) continue;
        if (skipGroundedBirds && a.kind === 'bird') continue;
        if (!verticalOverlaps(playerState.y, a, true, field)) continue;
        const cp = animalCapsuleOf(a, _cap);
        capsuleGap(playerState.x, playerState.z, 0, 0, 0, playerRadius, a.x, a.z, a.yaw || 0, cp.rear, cp.front, cp.radius, _gap);
        if (_gap.overlap <= 1e-4) continue;
        pushPlayerOut(playerState, _gap.nx, _gap.nz, _gap.overlap, blockers, wallPad);
        passMoved = true;
      }
    }

    // 2. Sculpted homestead / plowing / wilds / borderland animals
    if (extraAnimals) {
      for (let i = 0; i < extraAnimals.length; i++) {
        const a = extraAnimals[i];
        if (!a || !(Math.abs(a.x - playerState.x) <= 3.6 && Math.abs(a.z - playerState.z) <= 3.6)) continue;
        if (!isEntityActive(a, true)) continue;
        if (!verticalOverlaps(playerState.y, a, true, field)) continue;
        const cp = animalCapsuleOf(a, _cap);
        capsuleGap(playerState.x, playerState.z, 0, 0, 0, playerRadius, a.x, a.z, a.yaw || 0, cp.rear, cp.front, cp.radius, _gap);
        if (_gap.overlap <= 1e-4) continue;
        pushPlayerOut(playerState, _gap.nx, _gap.nz, _gap.overlap, blockers, wallPad);
        passMoved = true;
      }
    }

    // 3. Village people (walkers, talkers, elders, workers, children)
    if (people) {
      for (let i = 0; i < people.length; i++) {
        const p = people[i];
        if (!p || !(Math.abs(p.x - playerState.x) <= 2.0 && Math.abs(p.z - playerState.z) <= 2.0)) continue;
        if (!isEntityActive(p, false)) continue;
        if (!verticalOverlaps(playerState.y, p, false, field)) continue;
        const rP = personBodyRadius(p);
        capsuleGap(playerState.x, playerState.z, 0, 0, 0, playerRadius, p.x, p.z, 0, 0, 0, rP, _gap);
        if (_gap.overlap <= 1e-4) continue;
        pushPlayerOut(playerState, _gap.nx, _gap.nz, _gap.overlap, blockers, wallPad);
        passMoved = true;
      }
    }

    // 4. Community / homestead / feast / theater / borderland / wilds / outskirts actors
    if (extraActors) {
      for (let i = 0; i < extraActors.length; i++) {
        const p = extraActors[i];
        if (!p || !(Math.abs(p.x - playerState.x) <= 2.0 && Math.abs(p.z - playerState.z) <= 2.0)) continue;
        if (!isEntityActive(p, false)) continue;
        // Skip animal objects if a caller accidentally includes one in extraActors.
        if (p.kind === 'buffalo' || p.kind === 'ox' || p.kind === 'deer' || p.kind === 'goat') continue;
        if (!verticalOverlaps(playerState.y, p, false, field)) continue;
        const rP = personBodyRadius(p);
        capsuleGap(playerState.x, playerState.z, 0, 0, 0, playerRadius, p.x, p.z, 0, 0, 0, rP, _gap);
        if (_gap.overlap <= 1e-4) continue;
        pushPlayerOut(playerState, _gap.nx, _gap.nz, _gap.overlap, blockers, wallPad);
        passMoved = true;
      }
    }

    if (!passMoved) break;
    anyMoved = true;
  }

  if (anyMoved && field && !playerState.airborne && !playerState.onObstacle) {
    const g = typeof field.walkSurface === 'function'
      ? field.walkSurface(playerState.x, playerState.z)
      : field.sample(playerState.x, playerState.z);
    if (Number.isFinite(g) && g > playerState.y) {
      playerState.y = g;
    }
  }
  return anyMoved;
}
