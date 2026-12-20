import * as THREE from 'three';
import { makePeopleParts } from '../character-parts.js';
import { chainProgramCacheKey } from '../systems/shader-cache-key.js';
import {
  livingStep, sightClear, habitatAllows, safeSegment, createEncounter, encounterEvent,
  capsuleProfile, capsuleGap, pointClearOfBlockers
} from '../systems/living-behavior.js';
import {
  PLAYER_ENTITY_RADIUS, personBodyRadius, animalCapsuleOf, isEntityActive
} from '../systems/entity-collision.js';

function lcg(seed) {
  let s = seed >>> 0;
  return function () {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function angleLerp(a, b, k) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * Math.min(1, k);
}

// 略带滞回，避免雨量在阈值附近波动时反复出檐、回檐。
export function rainStateForIntensity(intensity, wasRaining) {
  return intensity >= (wasRaining ? 0.06 : 0.12);
}

function buildAlleySampler(points) {
  if (!Array.isArray(points) || points.length < 2) return null;
  const segs = [];
  let acc = 0;
  for (let i = 1; i < points.length; i++) {
    const ax = Array.isArray(points[i - 1]) ? points[i - 1][0] : points[i - 1].x;
    const az = Array.isArray(points[i - 1]) ? points[i - 1][1] : points[i - 1].z;
    const bx = Array.isArray(points[i]) ? points[i][0] : points[i].x;
    const bz = Array.isArray(points[i]) ? points[i][1] : points[i].z;
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-4) continue;
    segs.push({ ax, az, dx: bx - ax, dz: bz - az, len, s0: acc, s1: acc + len, nx: -(bz - az) / len, nz: (bx - ax) / len });
    acc += len;
  }
  if (!segs.length || acc < 2) return null;
  const slots = [{ x: 0, z: 0, nx: 0, nz: 1 }, { x: 0, z: 0, nx: 0, nz: 1 }];
  let slotIdx = 0;
  return {
    total: acc,
    at(dist) {
      const d = Math.max(0, Math.min(acc, Number.isFinite(dist) ? dist : 0));
      let seg = segs[segs.length - 1];
      for (let i = 0; i < segs.length; i++) {
        if (d <= segs[i].s1) { seg = segs[i]; break; }
      }
      const u = (d - seg.s0) / (seg.len || 1);
      const out = slots[slotIdx];
      slotIdx ^= 1;
      out.x = seg.ax + seg.dx * u;
      out.z = seg.az + seg.dz * u;
      out.nx = seg.nx;
      out.nz = seg.nz;
      return out;
    }
  };
}

export function createPeople(cfg, field, houses, road, plots, blockers = [], extraOptions = null) {
  const rand = lcg(90117);
  const parts = makePeopleParts(cfg);
  const clothes = cfg.clothes.map(c => new THREE.Color(c));
  const pants = cfg.pants.map(c => new THREE.Color(c));
  const cSkin = new THREE.Color(cfg.skin);
  const cCuff = new THREE.Color(cfg.cuff);
  const list = [];
  const total = road.total;

  function add(o) {
    o.s = o.s || 1;
    o.phase = rand() * Math.PI * 2;
    o.gait = o.phase;
    o.motion = 0;
    o.role = o.role || 'villager';
    o.baseYaw = o.yaw || 0;
    o.noticeK = 0;
    o.rainRest = 0;
    o.greetT = 0;
    o.greetMax = 0;
    o.greetYaw = 0;
    o.nextPause = 12 + rand() * 24;
    o.pauseT = 0;
    o.encounterReady = 0;
    o.body = clothes[(rand() * clothes.length) | 0];
    o.legs = pants[(rand() * pants.length) | 0];
    o.hat = rand() < 0.55;
    list.push(o);
  }

  const walkers = cfg.walkers === undefined ? 3 : cfg.walkers;
  for (let i = 0; i < walkers; i++) {
    add({
      mode: 'road', at: total * (0.12 + rand() * 0.18), dir: i % 2 === 0 ? 1 : -1,
      speed: 0.85 + rand() * 0.45, lo: total * 0.1, hi: total * 0.9,
      s: 0.96 + rand() * 0.1, role: 'walker'
    });
  }
  const talks = cfg.talkPairs === undefined ? 2 : cfg.talkPairs;
  for (let i = 0; i < talks; i++) {
    const hi = houses[(i * 2 + 1) % houses.length];
    const ang = rand() * Math.PI * 2;
    const cx = hi.doorX + Math.cos(ang) * (1.5 + rand() * 0.6);
    const cz = hi.doorZ + Math.sin(ang) * (1.5 + rand() * 0.6);
    const n = 2 + (rand() < 0.45 ? 1 : 0);
    for (let k = 0; k < n; k++) {
      const a2 = (k / n) * Math.PI * 2 + ang;
      const x = cx + Math.cos(a2) * 0.62;
      const z = cz + Math.sin(a2) * 0.62;
      add({ socialGroup: i, mode: 'talk', x, z, yaw: Math.atan2(cx - x, cz - z), s: 0.94 + rand() * 0.1, role: 'talker' });
    }
  }
  for (let i = 0; i < houses.length; i += 3) {
    const hi = houses[i];
    const ox = Math.cos(hi.rot) * 1.35;
    const oz = -Math.sin(hi.rot) * 1.35;
    add({ mode: 'sit', x: hi.doorX + ox, z: hi.doorZ + oz, yaw: Math.atan2(hi.doorX - hi.x, hi.doorZ - hi.z), s: 0.92, role: 'elder' });
  }
  for (let i = 0; i < Math.min(2, plots.length); i++) {
    const p = plots[i];
    add({ mode: 'work', x: p[0] + (rand() - 0.5) * 2, z: p[1] + (rand() - 0.5) * 2, yaw: rand() * Math.PI * 2, role: 'worker' });
  }
  add({ mode: 'road', at: total * 0.45, dir: 1, speed: 0.42, lo: total * 0.3, hi: total * 0.7, s: 0.86, basket: true, role: 'basket' });
  const childHouse = houses[1 % houses.length];
  const kidN = cfg.children === undefined ? 2 : cfg.children;
  for (let i = 0; i < kidN; i++) {
    add({ mode: 'circle', cx: childHouse.doorX, cz: childHouse.doorZ, radius: 3.2 + i * 1.4, ang: rand() * Math.PI * 2, speed: 0.55 + rand() * 0.2, s: 0.62 + rand() * 0.05, role: 'child', hat: false });
  }
  const alleyRoutes = Array.isArray(extraOptions?.alleyRoutes)
    ? extraOptions.alleyRoutes
    : (Array.isArray(road?.alleyRoutes) ? road.alleyRoutes : []);
  if (alleyRoutes.length) {
    const alleyRand = lcg(91427);
    const maxAlleyWalkers = Math.min(2, alleyRoutes.length);
    for (let i = 0; i < maxAlleyWalkers; i++) {
      const route = alleyRoutes[i];
      const sampler = buildAlleySampler(route?.points);
      if (!sampler) continue;
      const o = {
        mode: 'road',
        customRoad: sampler,
        laneOffset: 0,
        alleyId: route.id || `alley-${i}`,
        alleyName: route.name || '曲巷',
        at: sampler.total * (0.28 + i * 0.22),
        dir: i % 2 === 0 ? 1 : -1,
        speed: 0.78 + alleyRand() * 0.22,
        lo: sampler.total * 0.08,
        hi: sampler.total * 0.92,
        s: 0.95 + alleyRand() * 0.09,
        role: 'walker',
        phase: alleyRand() * Math.PI * 2,
        motion: 0,
        baseYaw: 0,
        noticeK: 0,
        rainRest: 0,
        greetT: 0,
        greetMax: 0,
        greetYaw: 0,
        nextPause: 14 + alleyRand() * 20,
        pauseT: 0,
        encounterReady: 0,
        body: clothes[(alleyRand() * clothes.length) | 0],
        legs: pants[(alleyRand() * pants.length) | 0],
        hat: alleyRand() < 0.45
      };
      o.gait = o.phase;
      list.push(o);
    }
  }

  const n = list.length;
  const living = cfg.living || {};
  const lifeRand = lcg(73391);
  let lifeClock = 0;
  const socialGroups = Array.from({ length: talks }, (_, id) => list.filter(p => p.socialGroup === id));
  const homeSlotCounts = new Int32Array(Math.max(1, houses.length));
  const houseNightAssigned = houses.map(() => []);
  const slotOrder = [0, -1, 1, -2, 2, -3, 3];
  const nightRows = [0, 0.80, 1.60];
  const nightSides = [0, -0.78, 0.78, -1.56, 1.56];
  for (let i = 0; i < n; i++) {
    const p = list[i];
    p.activity = p.mode === 'work' ? 'work' : p.mode === 'circle' ? 'play' : p.mode === 'sit' ? 'rest' : 'travel';
    p.speaking = false; p.attention = 'none'; p.socialTurn = -1;
    p.encounter = createEncounter(); p.ackCount = 0; p.ackUntil = 0;
    p.nextThink = i / n * (living.thinkInterval ?? 0.2); p.lastThink = 0;
    p.activityUntil = 8 + lifeRand() * 14; p.restUntil = 0;
    p.nextDelivery = 12 + lifeRand() * 16; p.delivery = null;
    p.headYaw = 0; p.headPitch = 0; p.headRoll = 0; p.yieldOffset = 0; p.avoidX = 0; p.avoidZ = 0; p.gazeYaw = 0; p.speakerDir = 0;
    p.curPitch = 0; p.curArmL = 0; p.curArmR = 0; p.curRollL = 0; p.curRollR = 0; p.curBob = 0;
    p.curTorsoTwist = 0; p.curTorsoRoll = 0; p.curKneeL = 0; p.curKneeR = 0; p.curElbowL = 0.04; p.curElbowR = 0.04;
    p.homeSpotX = p.x; p.homeSpotZ = p.z;
    p.nightReturning = false;
    p.shelterSlot = (i % 3) - 1;
    p.rainChatting = false;
    p.taskKind = 'hoe';
    p.taskUntil = 4.5 + lifeRand() * 4.5;
    p.spotIdx = 0;
    if (p.mode === 'work' && p.x !== undefined) {
      const bx = p.x, bz = p.z;
      p.workSpots = [
        { x: bx, z: bz },
        { x: bx + 2.2, z: bz - 1.3 },
        { x: bx - 1.8, z: bz - 1.6 },
        { x: bx - 2.0, z: bz + 1.4 }
      ];
    } else {
      p.workSpots = null;
    }
    if (!houses.length) {
      p.homeHouseIdx = -1;
      p.indoorStage = null;
      p.indoorHouseIdx = -1;
      p.indoorHouseId = null;
      p.indoorHouseName = '';
      p.indoorMode = null;
      p.indoorDoorTransit = false;
      p.assignedIndoorSpot = null;
      p.assignedHouseIdx = -1;
      p.assignedWantVeranda = false;
      p.nightHome = null;
    }
  }
  // 3-pass home house assignment:
  // Pass 0 assigns porch talkers, seated elders, and field workers to their exact nearest house (never evicted).
  // Pass 1 assigns circling children to the nearest adjacent houses (<3 occupants) so they reach shelter swiftly.
  // Pass 2 distributes village-road walkers across remaining houses with free capacity.
  if (houses.length) {
    for (let assignPass = 0; assignPass < 3; assignPass++) {
      for (let i = 0; i < n; i++) {
        const p = list[i];
        const bucket = p.mode === 'road' ? 2 : (p.mode === 'circle' ? 1 : 0);
        if (bucket !== assignPass) continue;
        const pRoadInit = p.customRoad || road;
        const initPt = (p.x === undefined && p.cx === undefined) ? pRoadInit.at(p.at || 0) : null;
        const rx = p.x !== undefined ? p.x : (p.cx !== undefined ? p.cx : initPt.x);
        const rz = p.z !== undefined ? p.z : (p.cz !== undefined ? p.cz : initPt.z);
        let nearestIdx = i % houses.length;
        let nearestH = houses[nearestIdx];
        let bestD = Infinity;
        if (bucket === 0) {
          for (let hi = 0; hi < houses.length; hi++) {
            const h = houses[hi];
            const d = Math.hypot(h.doorX - rx, h.doorZ - rz);
            if (d < bestD) { bestD = d; nearestH = h; nearestIdx = hi; }
          }
        } else {
          const limits = bucket === 2 ? [3, 4, 99] : [3, 99];
          for (let li = 0; li < limits.length; li++) {
            const cap = limits[li];
            for (let hi = 0; hi < houses.length; hi++) {
              if (homeSlotCounts[hi] >= cap) continue;
              const h = houses[hi];
              const d = Math.hypot(h.doorX - rx, h.doorZ - rz);
              if (d < bestD) { bestD = d; nearestH = h; nearestIdx = hi; }
            }
            if (bestD < Infinity) break;
          }
        }
        p.homeHouseIdx = nearestIdx;
        p.homeSlotIdx = homeSlotCounts[nearestIdx]++;
        p.shelterSlot = slotOrder[p.homeSlotIdx % slotOrder.length];
        p.indoorStage = null;
        p.indoorHouseIdx = -1;
        p.indoorHouseId = null;
        p.indoorHouseName = '';
        p.indoorMode = null;
        p.indoorDoorTransit = false;
        p.assignedIndoorSpot = null;
        p.assignedHouseIdx = -1;
        p.assignedWantVeranda = false;
        const outYaw = Math.atan2(nearestH.doorX - nearestH.x, nearestH.doorZ - nearestH.z);
        const tx = Math.cos(nearestH.rot), tz = -Math.sin(nearestH.rot);
        const ox = Math.sin(outYaw), oz = Math.cos(outYaw);
        const taken = houseNightAssigned[nearestIdx];
        let nhX = nearestH.doorX, nhZ = nearestH.doorZ;
        let picked = false;
        for (let ri = 0; ri < nightRows.length && !picked; ri++) {
          const rowOff = nightRows[ri];
          for (let si = 0; si < nightSides.length; si++) {
            const sideOff = nightSides[si];
            const cx = nearestH.doorX + tx * sideOff + ox * rowOff;
            const cz = nearestH.doorZ + tz * sideOff + oz * rowOff;
            let clash = false;
            for (let ti = 0; ti < taken.length; ti++) {
              if (Math.hypot(cx - taken[ti].x, cz - taken[ti].z) < 0.74) { clash = true; break; }
            }
            if (clash) continue;
            if ((sideOff !== 0 || rowOff !== 0) && !sightClear(nearestH.doorX, nearestH.doorZ, cx, cz, blockers, 0.12)) continue;
            nhX = cx; nhZ = cz; picked = true;
            break;
          }
        }
        if (!picked) {
          const fallbackSide = ((p.homeSlotIdx % 5) - 2) * 0.78;
          const fallbackRow = Math.floor(p.homeSlotIdx / 5) * 0.80;
          nhX = nearestH.doorX + tx * fallbackSide + ox * fallbackRow;
          nhZ = nearestH.doorZ + tz * fallbackSide + oz * fallbackRow;
        }
        taken.push({ x: nhX, z: nhZ });
        p.nightHome = { x: nhX, z: nhZ, yaw: outYaw };
        if (p.mode === 'talk' && p.x !== undefined) {
          const rx2 = p.x + (nearestH.doorX - p.x) * 0.42;
          const rz2 = p.z + (nearestH.doorZ - p.z) * 0.42;
          const canStepEave = Math.hypot(nearestH.doorX - p.x, nearestH.doorZ - p.z) < 4.8 &&
            sightClear(p.x, p.z, rx2, rz2, blockers);
          p.rainSpotX = canStepEave ? rx2 : p.x;
          p.rainSpotZ = canStepEave ? rz2 : p.z;
        }
      }
    }
  }
  // 静态站位与雨檐退避点防叠站：不消耗 rand()，不移动坐凳老者，确保任意两位静态村人保底净距。
  for (let i = 0; i < n; i++) {
    const a = list[i];
    if (a.mode !== 'talk' || a.rainSpotX === undefined) continue;
    for (let j = i + 1; j < n; j++) {
      const b = list[j];
      if (b.mode !== 'talk' || b.rainSpotX === undefined) continue;
      const dx = b.rainSpotX - a.rainSpotX, dz = b.rainSpotZ - a.rainSpotZ;
      const d = Math.hypot(dx, dz);
      if (d < 0.74) {
        const nx = d > 1e-4 ? dx / d : Math.cos(i * 1.3);
        const nz = d > 1e-4 ? dz / d : Math.sin(i * 1.3);
        const push = (0.76 - d) * 0.5;
        const ax = a.rainSpotX - nx * push, az = a.rainSpotZ - nz * push;
        const bx = b.rainSpotX + nx * push, bz = b.rainSpotZ + nz * push;
        if (sightClear(a.x, a.z, ax, az, blockers)) { a.rainSpotX = ax; a.rainSpotZ = az; }
        else { a.rainSpotX = a.homeSpotX; a.rainSpotZ = a.homeSpotZ; }
        if (sightClear(b.x, b.z, bx, bz, blockers)) { b.rainSpotX = bx; b.rainSpotZ = bz; }
        else { b.rainSpotX = b.homeSpotX; b.rainSpotZ = b.homeSpotZ; }
      }
    }
  }
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      const a = list[i];
      if (a.x === undefined || a.z === undefined || (a.mode !== 'sit' && a.mode !== 'talk' && a.mode !== 'work')) continue;
      for (let j = i + 1; j < n; j++) {
        const b = list[j];
        if (b.x === undefined || b.z === undefined || (b.mode !== 'sit' && b.mode !== 'talk' && b.mode !== 'work')) continue;
        const minD = personBodyRadius(a) + personBodyRadius(b) + 0.08;
        const dx = b.x - a.x, dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        if (d >= minD) continue;
        const nx = d > 1e-4 ? dx / d : Math.cos((i + j) * 1.1);
        const nz = d > 1e-4 ? dz / d : Math.sin((i + j) * 1.1);
        const need = minD - d;
        const aFixed = a.mode === 'sit';
        const bFixed = b.mode === 'sit';
        if (aFixed && bFixed) continue;
        const shareA = aFixed ? 0 : (bFixed ? 1 : 0.5);
        const shareB = bFixed ? 0 : (aFixed ? 1 : 0.5);
        if (shareA > 0) {
          const ax = a.x - nx * need * shareA, az = a.z - nz * need * shareA;
          if (sightClear(a.x, a.z, ax, az, blockers, 0.08)) { a.x = ax; a.z = az; a.homeSpotX = ax; a.homeSpotZ = az; }
        }
        if (shareB > 0) {
          const bx = b.x + nx * need * shareB, bz = b.z + nz * need * shareB;
          if (sightClear(b.x, b.z, bx, bz, blockers, 0.08)) { b.x = bx; b.z = bz; b.homeSpotX = bx; b.homeSpotZ = bz; }
        }
      }
    }
  }
  // 静态村人（闲谈、坐歇老者、田间劳作）避让实体器物碰撞体（水缸、石凳、酒坛等），零 RNG 消耗。
  if (blockers && blockers.length) {
    const nudgeRadii = [0.30, 0.58, 0.88, 1.20, 1.55, 1.95];
    for (let i = 0; i < n; i++) {
      const p = list[i];
      if (p.x === undefined || p.z === undefined || (p.mode !== 'sit' && p.mode !== 'talk' && p.mode !== 'work')) continue;
      if (pointClearOfBlockers(p.x, p.z, blockers, 0.28)) continue;
      const baseAng = Number.isFinite(p.yaw) ? p.yaw : 0;
      let found = false;
      for (let ri = 0; ri < nudgeRadii.length && !found; ri++) {
        const rad = nudgeRadii[ri];
        for (let ai = 0; ai < 16; ai++) {
          const ang = baseAng + (ai / 16) * Math.PI * 2;
          const cx = p.x + Math.sin(ang) * rad;
          const cz = p.z + Math.cos(ang) * rad;
          if (!pointClearOfBlockers(cx, cz, blockers, 0.28)) continue;
          let clash = false;
          for (let j = 0; j < n; j++) {
            if (j === i) continue;
            const q = list[j];
            if (q.x === undefined || q.z === undefined || (q.mode !== 'sit' && q.mode !== 'talk' && q.mode !== 'work')) continue;
            if (Math.hypot(cx - q.x, cz - q.z) < personBodyRadius(p) + personBodyRadius(q) + 0.08) { clash = true; break; }
          }
          if (clash) continue;
          p.x = cx; p.z = cz; p.homeSpotX = cx; p.homeSpotZ = cz;
          if (p.mode === 'talk' && p.rainSpotX !== undefined && !pointClearOfBlockers(p.rainSpotX, p.rainSpotZ, blockers, 0.28)) {
            p.rainSpotX = cx; p.rainSpotZ = cz;
          }
          found = true;
          break;
        }
      }
    }
    for (const grp of socialGroups) {
      if (grp.length < 2) continue;
      let gx = 0, gz = 0;
      for (const m of grp) { gx += m.x; gz += m.z; }
      gx /= grp.length; gz /= grp.length;
      for (const m of grp) { m.yaw = Math.atan2(gx - m.x, gz - m.z); m.baseYaw = m.yaw; }
    }
  }
  // 秦汉男女发式与衣色分流：不消耗 rand()，保持既有路径与站位确定性一致。
  // 衣色与草地、土墙拉开明度：靛青、素白、褐、茜红等风物点睛色（world.json people.femaleClothes）。
  const femaleClothes = (cfg.femaleClothes || ['#D4B6AA', '#B8C4AE', '#CAB896', '#9FB0B8', '#D1A999', '#B7A58E']).map(c => new THREE.Color(c));
  let adultSocialIdx = 0;
  for (let i = 0; i < n; i++) {
    const p = list[i];
    if (p.role === 'basket') {
      p.female = true;
    } else if (p.role === 'walker' || p.role === 'talker') {
      p.female = (adultSocialIdx++ % 2 === 1);
    } else {
      p.female = false;
    }
    if (p.female) {
      p.body = femaleClothes[i % femaleClothes.length];
      if (p.role === 'talker' || p.role === 'basket') p.hat = false;
    }
  }
  // 仍保留命名批次；每人只提交一种头型（男髻 / 妇人垂鬟椎髻 / 老者 / 总角），不靠零缩放矩阵隐藏多余头。
  const headCounts = { adult: 0, female: 0, elder: 0, child: 0, hat: 0 };
  for (const p of list) {
    const role = p.role === 'elder' ? 'elder' : p.role === 'child' ? 'child' : p.female ? 'female' : 'adult';
    p.headRole = role;
    p.headIndex = headCounts[role]++;
    p.hatIndex = p.hat && role !== 'child' ? headCounts.hat++ : -1;
  }
  function instanced(geo, count, name, material) {
    const mesh = new THREE.InstancedMesh(geo, material || new THREE.MeshLambertMaterial({ flatShading: true }), Math.max(1, count));
    mesh.name = name;
    mesh.count = count;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = true;
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 5);
    return mesh;
  }
  // 逐实例关节弯曲与衣裾微摆着色器（保持 16 批绘制，0 新增 draw call；端点严格锁合，零关节错位）
  function attachLimbFlex(geo, mat, count, mode) {
    const flexArr = new Float32Array(Math.max(1, count) * 2);
    const flexAttr = new THREE.InstancedBufferAttribute(flexArr, 2);
    flexAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aLimbFlex', flexAttr);
    const prevCompile = mat.onBeforeCompile;
    chainProgramCacheKey(mat, 'people-flex-' + mode + '-v1');
    mat.onBeforeCompile = function (shader, renderer) {
      prevCompile.call(this, shader, renderer);
      if (mode === 'leg') {
        shader.vertexShader =
          'attribute vec2 aLimbFlex;\n' +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\n' +
            'float legT = clamp(-transformed.y, 0.0, 1.0);\n' +
            'float kneeS = clamp(sin(legT * 3.14159265), 0.0, 1.0);\n' +
            'float kneeCurve = kneeS * kneeS;\n' +
            'transformed.z += kneeCurve * aLimbFlex.x;\n' +
            'transformed.x += kneeCurve * aLimbFlex.y;'
          );
      } else if (mode === 'arm') {
        shader.vertexShader =
          'attribute vec2 aLimbFlex;\n' +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\n' +
            'float armT = clamp(-transformed.y / 0.488, 0.0, 1.0);\n' +
            'float elbowCurve = sin(armT * 3.14159265);\n' +
            'transformed.z -= elbowCurve * aLimbFlex.x;\n' +
            'transformed.x += elbowCurve * aLimbFlex.y;'
          );
      } else {
        shader.vertexShader =
          'attribute vec2 aLimbFlex;\n' +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\n' +
            'float hemW = 1.0 - smoothstep(-0.438, -0.060, transformed.y);\n' +
            'if (hemW > 0.001) {\n' +
            '  float sideW = clamp(transformed.x * 4.2, -1.0, 1.0);\n' +
            '  transformed.z += hemW * aLimbFlex.x * sideW * 0.052;\n' +
            '  transformed.x += hemW * aLimbFlex.y * 0.024;\n' +
            '}'
          );
      }
    };
    mat.needsUpdate = true;
    return flexAttr;
  }
  const detailMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const trimMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  const torsoMat = new THREE.MeshLambertMaterial({ flatShading: true });
  const armLMat = new THREE.MeshLambertMaterial({ flatShading: true });
  const armRMat = new THREE.MeshLambertMaterial({ flatShading: true });
  const cuffMat = new THREE.MeshLambertMaterial({ flatShading: true });
  const legLMat = new THREE.MeshLambertMaterial({ flatShading: true });
  const legRMat = new THREE.MeshLambertMaterial({ flatShading: true });
  const armRGeo = parts.sleeve.clone();
  const legRGeo = parts.leg.clone();
  const torsoFlex = attachLimbFlex(parts.robe, torsoMat, n, 'robe');
  const trimFlex = attachLimbFlex(parts.trim, trimMat, n, 'robe');
  const armLFlex = attachLimbFlex(parts.sleeve, armLMat, n, 'arm');
  const armRFlex = attachLimbFlex(armRGeo, armRMat, n, 'arm');
  const cuffFlex = attachLimbFlex(parts.cuff, cuffMat, n * 2, 'arm');
  const legLFlex = attachLimbFlex(parts.leg, legLMat, n, 'leg');
  const legRFlex = attachLimbFlex(legRGeo, legRMat, n, 'leg');
  const flexAttrs = [torsoFlex, trimFlex, armLFlex, armRFlex, cuffFlex, legLFlex, legRFlex];

  const torsoMesh = instanced(parts.robe, n, 'people-torso', torsoMat);
  const trimMesh = instanced(parts.trim, n, 'people-trim', trimMat);
  const headMesh = instanced(parts.head, headCounts.adult, 'people-head', detailMat);
  const femaleMesh = instanced(parts.femaleHead, headCounts.female, 'people-female-head', detailMat);
  const elderMesh = instanced(parts.elderHead, headCounts.elder, 'people-elder-head', detailMat);
  const childMesh = instanced(parts.childHead, headCounts.child, 'people-child-head', detailMat);
  const hatMesh = instanced(parts.hat, headCounts.hat, 'people-hat', detailMat);
  const armLMesh = instanced(parts.sleeve, n, 'people-arm-l', armLMat);
  const armRMesh = instanced(armRGeo, n, 'people-arm-r', armRMat);
  const cuffMesh = instanced(parts.cuff, n * 2, 'people-cuff', cuffMat);
  const handMesh = instanced(parts.hand, n * 2, 'people-hand', new THREE.MeshLambertMaterial({ color: cfg.skin, flatShading: true }));
  const legLMesh = instanced(parts.leg, n, 'people-leg-l', legLMat);
  const legRMesh = instanced(legRGeo, n, 'people-leg-r', legRMat);
  const shoeMesh = instanced(parts.shoe, n * 2, 'people-shoe', detailMat);
  const basketList = list.filter(p => p.basket);
  for (let i = 0; i < basketList.length; i++) basketList[i].bi = i;
  const basketMesh = instanced(parts.basket, basketList.length, 'people-basket', detailMat);
  const sitList = list.filter(p => p.mode === 'sit');
  for (let i = 0; i < sitList.length; i++) sitList[i].si = i;
  const stoolMesh = instanced(parts.stool, sitList.length, 'people-stool', detailMat);
  for (let i = 0; i < n; i++) {
    const p = list[i];
    torsoMesh.setColorAt(i, p.body);
    armLMesh.setColorAt(i, p.body);
    armRMesh.setColorAt(i, p.body);
    cuffMesh.setColorAt(i * 2, cCuff);
    cuffMesh.setColorAt(i * 2 + 1, cCuff);
    legLMesh.setColorAt(i, p.legs);
    legRMesh.setColorAt(i, p.legs);
  }
  const group = new THREE.Group();
  group.name = 'people';
  group.add(torsoMesh, trimMesh, headMesh, femaleMesh, elderMesh, childMesh, hatMesh, armLMesh, armRMesh, cuffMesh, handMesh, legLMesh, legRMesh, shoeMesh, basketMesh, stoolMesh);
  const _dummy = new THREE.Object3D();
  const _torsoMat = new THREE.Matrix4();
  const _shL = new THREE.Vector3();
  const _shR = new THREE.Vector3();
  const _hdP = new THREE.Vector3();
  function setPart(mesh, idx, x, y, z, yaw, pitch, sx, sy, sz, roll = 0) {
    _dummy.position.set(x, y, z);
    _dummy.rotation.set(pitch, yaw, roll, 'YXZ');
    _dummy.scale.set(sx, sy, sz);
    _dummy.updateMatrix();
    mesh.setMatrixAt(idx, _dummy.matrix);
  }
  function handAt(idx, x, y, z, yaw, pitch, roll, len, s) {
    const cp = Math.cos(pitch), sp = Math.sin(pitch), sr = Math.sin(roll), cr = Math.cos(roll);
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const dx = sr * cy - cr * sp * sy, dy = -cr * cp, dz = -sr * sy - cr * sp * cy;
    const d = len * s;
    setPart(handMesh, idx, x + dx * d, y + dy * d, z + dz * d, yaw, pitch, s, s, s, roll);
  }

  function greet(index, px, pz, duration) {
    const p = list[index];
    if (!p) return null;
    p.greetT = duration;
    p.ackUntil = 0; p.attention = 'player'; p.speaking = false;
    p.encounter.armed = false; p.encounter.dwell = 0;
    p.greetMax = duration;
    p.greetYaw = Math.atan2(px - p.x, pz - p.z);
    return { index, role: p.role };
  }
  let raining = false;
  const _cap = { rear: 0, front: 0, radius: 0.3, mass: 1 };
  const _gap = { dist: 0, minDist: 0, gap: 0, overlap: 0, nx: 0, nz: 1, s: 0, t: 0 };
  const _habCtx = {};

  function personClearMove(ax, az, nx, nz, context) {
    if (!Number.isFinite(nx) || !Number.isFinite(nz)) return false;
    if (!clearPath(ax, az, nx, nz)) return false;
    if (!habitatAllows('person', nx, nz, context, field)) return false;
    return !(field.slope && field.slope(nx, nz) > 0.55);
  }

  function readAnimalCapsule(b) {
    return animalCapsuleOf(b, _cap);
  }

  function hasPlayerObstacle(px, pz, py, context) {
    if (context.playerActive === false || !Number.isFinite(px) || !Number.isFinite(pz)) return false;
    if (Number.isFinite(context.playerY) && Number.isFinite(py)) {
      if (context.playerY >= py + 1.65 || context.playerY + 1.72 <= py + 0.08) return false;
    }
    return true;
  }

  function isAnimalExtra(q) {
    return q.kind === 'buffalo' || q.kind === 'ox' || q.kind === 'deer' || q.kind === 'goat';
  }

  function minEntityClearanceAt(p, idx, tx, tz, rP, px, pz, context) {
    let minGap = 99;
    for (let src = 0; src < 2; src++) {
      const arr = src === 0 ? context.animals : context.extraAnimals;
      if (!arr) continue;
      for (let j = 0; j < arr.length; j++) {
        const b = arr[j];
        if (!b || !(Math.abs(b.x - tx) <= 3.6 && Math.abs(b.z - tz) <= 3.6)) continue;
        if (!isEntityActive(b, true) || b.kind === 'bird') continue;
        const cp = readAnimalCapsule(b);
        capsuleGap(tx, tz, 0, 0, 0, rP, b.x, b.z, b.yaw || 0, cp.rear, cp.front, cp.radius, _gap);
        if (_gap.gap < minGap) minGap = _gap.gap;
      }
    }
    if (hasPlayerObstacle(px, pz, p.y, context) && Math.abs(px - tx) <= 2.4 && Math.abs(pz - tz) <= 2.4) {
      capsuleGap(tx, tz, 0, 0, 0, rP, px, pz, 0, 0, 0, PLAYER_ENTITY_RADIUS, _gap);
      if (_gap.gap < minGap) minGap = _gap.gap;
    }
    for (let j = 0; j < n; j++) {
      if (j === idx) continue;
      const q = list[j];
      if (!q || !(Math.abs(q.x - tx) <= 2.0 && Math.abs(q.z - tz) <= 2.0)) continue;
      if (!isEntityActive(q, false)) continue;
      if (p.socialGroup !== undefined && p.socialGroup === q.socialGroup) continue;
      const rQ = personBodyRadius(q);
      capsuleGap(tx, tz, 0, 0, 0, rP, q.x, q.z, 0, 0, 0, rQ, _gap);
      if (_gap.gap < minGap) minGap = _gap.gap;
    }
    const extraActors = context.extraActors;
    if (extraActors) {
      for (let j = 0; j < extraActors.length; j++) {
        const q = extraActors[j];
        if (!q || !(Math.abs(q.x - tx) <= 2.0 && Math.abs(q.z - tz) <= 2.0)) continue;
        if (!isEntityActive(q, false) || isAnimalExtra(q)) continue;
        const rQ = personBodyRadius(q);
        capsuleGap(tx, tz, 0, 0, 0, rP, q.x, q.z, 0, 0, 0, rQ, _gap);
        if (_gap.gap < minGap) minGap = _gap.gap;
      }
    }
    return minGap;
  }

  function computeRoadLaneYield(p, idx, px, pz, context) {
    let goal = p.pauseT > 0 ? (p.yieldGoal || 0) : 0;
    const pRoad = p.customRoad || road;
    const pLaneOff = p.customRoad ? (p.laneOffset ?? 0) : 0.9;
    const ra = pRoad.at(p.at);
    const lx = ra.x - ra.nx * pLaneOff, lz = ra.z - ra.nz * pLaneOff;
    let hasOncoming = false, oncomingEnv = 0;
    let samePeer = null, sameIdx = -1, sameEnv = 0;
    for (let j = 0; j < n; j++) {
      if (j === idx) continue;
      const q = list[j];
      if (q.mode === 'road' && !q.shelter && !q.delivery && (q.customRoad || road) === pRoad) {
        const dAt = Math.abs((q.at || 0) - p.at);
        if (dAt < 3.6) {
          const env = Math.min(1, (3.6 - dAt) / 1.5);
          if (q.dir !== p.dir) {
            hasOncoming = true;
            if (env > oncomingEnv) oncomingEnv = env;
            if (dAt < 2.2 && p.greetT <= 0 && context?.timeId !== 'night') {
              p.peerNodEnv = Math.max(p.peerNodEnv || 0, env);
            }
          } else if (env > sameEnv) {
            sameEnv = env;
            samePeer = q;
            sameIdx = j;
          }
        }
      } else if (q.x !== undefined && q.z !== undefined) {
        const dq = Math.hypot(q.x - lx, q.z - lz);
        if (dq < 1.8) {
          const env = Math.min(1, (1.8 - dq) / 0.9);
          const qLat = -((q.x - lx) * ra.nx + (q.z - lz) * ra.nz);
          const want = (qLat >= 0 ? -0.46 : 0.46) * env;
          if (Math.abs(want) > Math.abs(goal)) goal = want;
        }
      }
    }
    if (hasOncoming && samePeer) {
      const faster = Math.abs(p.speed - samePeer.speed) > 1e-3 ? p.speed > samePeer.speed : idx < sameIdx;
      const env = Math.max(oncomingEnv, sameEnv);
      const want = p.dir * (faster ? 0.04 : 0.62) * env;
      if (Math.abs(want) > Math.abs(goal) || p.pauseT <= 0) goal = want;
    } else if (hasOncoming) {
      const want = p.dir * 0.52 * oncomingEnv;
      if (Math.abs(want) > Math.abs(goal)) goal = want;
    } else if (samePeer) {
      const faster = Math.abs(p.speed - samePeer.speed) > 1e-3 ? p.speed > samePeer.speed : idx < sameIdx;
      const want = p.dir * (faster ? -0.38 : 0.38) * sameEnv;
      if (Math.abs(want) > Math.abs(goal)) goal = want;
    }
    const extraActors = context.extraActors;
    if (extraActors) {
      for (let j = 0; j < extraActors.length; j++) {
        const q = extraActors[j];
        if (!q || !(Math.abs(q.x - lx) <= 1.8 && Math.abs(q.z - lz) <= 1.8)) continue;
        if (!isEntityActive(q, false) || isAnimalExtra(q)) continue;
        const dq = Math.hypot(q.x - lx, q.z - lz);
        if (dq < 1.8) {
          const env = Math.min(1, (1.8 - dq) / 0.9);
          const qLat = -((q.x - lx) * ra.nx + (q.z - lz) * ra.nz);
          const want = (qLat >= 0 ? -0.46 : 0.46) * env;
          if (Math.abs(want) > Math.abs(goal)) goal = want;
        }
      }
    }
    if (hasPlayerObstacle(px, pz, p.y, context)) {
      const dp = Math.hypot(px - lx, pz - lz);
      if (dp < 2.3) {
        const env = Math.min(1, (2.3 - dp) / 1.0);
        const pLat = -((px - lx) * ra.nx + (pz - lz) * ra.nz);
        const want = (pLat >= 0 ? -0.56 : 0.56) * env;
        if (Math.abs(want) > Math.abs(goal)) goal = want;
      }
    }
    return goal;
  }

  function updateParametricAvoidance(p, idx, baseX, baseZ, fwdX, fwdZ, speed, dt, px, pz, context) {
    const rP = personBodyRadius(p);
    const curX = baseX + p.avoidX, curZ = baseZ + p.avoidZ;
    const avLen = Math.hypot(p.avoidX, p.avoidZ);
    const prefX = avLen > 0.08 ? fwdX * 0.55 + (p.avoidX / avLen) * 0.65 : fwdX;
    const prefZ = avLen > 0.08 ? fwdZ * 0.55 + (p.avoidZ / avLen) * 0.65 : fwdZ;

    let pushX = 0, pushZ = 0, speedScale = 1;
    let activeThreat = false;

    function accumulateThreat(gapInfo, margin, slowDist, wakeDist) {
      activeThreat = true;
      if (wakeDist > 0 && p.pauseT > 0 && p.greetT <= 0 && lifeClock >= p.ackUntil && gapInfo.gap < wakeDist) {
        p.pauseT = 0;
        p.pauseYaw = undefined;
      }
      const nx = gapInfo.nx, nz = gapInfo.nz;
      const tLx = -nz, tLz = nx;
      const tRx = nz, tRz = -nx;
      const dL = prefX * tLx + prefZ * tLz;
      const dR = prefX * tRx + prefZ * tRz;
      const pickL = Math.abs(dL - dR) > 0.04 ? dL > dR : (idx % 2 === 0);
      let tx = pickL ? tLx : tRx, tz = pickL ? tLz : tRz;
      const probeX = curX + (tx * 0.78 + nx * 0.42) * 0.42;
      const probeZ = curZ + (tz * 0.78 + nz * 0.42) * 0.42;
      if (!personClearMove(curX, curZ, probeX, probeZ, context)) {
        const altTx = pickL ? tRx : tLx, altTz = pickL ? tRz : tLz;
        const altPx = curX + (altTx * 0.78 + nx * 0.42) * 0.42;
        const altPz = curZ + (altTz * 0.78 + nz * 0.42) * 0.42;
        if (personClearMove(curX, curZ, altPx, altPz, context)) {
          tx = altTx; tz = altTz;
        }
      }
      const u = Math.min(1, (margin - gapInfo.gap) / margin);
      const outW = gapInfo.gap < 0.14 ? 0.88 : 0.46 * u;
      const tanW = 0.76 * u;
      pushX += nx * outW + tx * tanW;
      pushZ += nz * outW + tz * tanW;

      if (gapInfo.gap < slowDist && (fwdX * nx + fwdZ * nz) < -0.10) {
        const s = Math.max(0, (gapInfo.gap + 0.02) / (slowDist + 0.02));
        if (s < speedScale) speedScale = s;
      }
    }

    // 1. Living animals (fauna + homestead / plowing / wilds / borderland animals)
    for (let src = 0; src < 2; src++) {
      const arr = src === 0 ? context.animals : context.extraAnimals;
      if (!arr) continue;
      for (let j = 0; j < arr.length; j++) {
        const b = arr[j];
        if (!b || !(Math.abs(b.x - curX) <= 4.2 && Math.abs(b.z - curZ) <= 4.2)) continue;
        if (!isEntityActive(b, true) || b.kind === 'bird') continue;
        const cp = readAnimalCapsule(b);
        capsuleGap(curX, curZ, 0, 0, 0, rP, b.x, b.z, b.yaw || 0, cp.rear, cp.front, cp.radius, _gap);
        const isCattle = b.kind === 'ox' || b.kind === 'buffalo';
        const margin = isCattle ? 0.64 : 0.28;
        if (_gap.gap < margin) {
          accumulateThreat(_gap, margin, 0.26, isCattle ? 0.34 : 0);
        }
      }
    }

    // 2. On-foot player
    if (hasPlayerObstacle(px, pz, p.y, context) && Math.abs(px - curX) <= 3.2 && Math.abs(pz - curZ) <= 3.2) {
      capsuleGap(curX, curZ, 0, 0, 0, rP, px, pz, 0, 0, 0, PLAYER_ENTITY_RADIUS, _gap);
      if (_gap.gap < 0.50) {
        accumulateThreat(_gap, 0.50, 0.22, 0.24);
      }
    }

    // 3. Peer villagers (stationed, seated, chatting, paused walkers, circling children)
    for (let j = 0; j < n; j++) {
      if (j === idx) continue;
      const q = list[j];
      if (!q || !(Math.abs(q.x - curX) <= 2.2 && Math.abs(q.z - curZ) <= 2.2)) continue;
      if (!isEntityActive(q, false)) continue;
      if (p.socialGroup !== undefined && p.socialGroup === q.socialGroup) continue;
      const bothLaneWalkers = p.mode === 'road' && q.mode === 'road' && !q.shelter && !q.delivery && q.pauseT <= 0;
      const margin = bothLaneWalkers ? 0.14 : 0.34;
      const rQ = personBodyRadius(q);
      capsuleGap(curX, curZ, 0, 0, 0, rP, q.x, q.z, 0, 0, 0, rQ, _gap);
      if (_gap.gap < margin) {
        accumulateThreat(_gap, margin, bothLaneWalkers ? 0.08 : 0.20, 0);
      }
    }

    // 4. Community / homestead / feast / theater / wilds / outskirts actors
    const extraActors = context.extraActors;
    if (extraActors) {
      for (let j = 0; j < extraActors.length; j++) {
        const q = extraActors[j];
        if (!q || !(Math.abs(q.x - curX) <= 2.2 && Math.abs(q.z - curZ) <= 2.2)) continue;
        if (!isEntityActive(q, false) || isAnimalExtra(q)) continue;
        const rQ = personBodyRadius(q);
        capsuleGap(curX, curZ, 0, 0, 0, rP, q.x, q.z, 0, 0, 0, rQ, _gap);
        if (_gap.gap < 0.36) {
          accumulateThreat(_gap, 0.36, 0.20, 0);
        }
      }
    }

    if (activeThreat) {
      const pl = Math.hypot(pushX, pushZ);
      if (pl > 1e-6) {
        const step = Math.max(0.95, speed * 1.32) * dt;
        let nax = p.avoidX + (pushX / pl) * step;
        let naz = p.avoidZ + (pushZ / pl) * step;
        const nl = Math.hypot(nax, naz);
        if (nl > 2.4) { nax = (nax / nl) * 2.4; naz = (naz / nl) * 2.4; }
        if (personClearMove(curX, curZ, baseX + nax, baseZ + naz, context)) {
          p.avoidX = nax;
          p.avoidZ = naz;
        }
      }
    } else if (avLen > 1e-4) {
      const decay = Math.exp(-2.1 * dt);
      const dax = avLen * decay < 1e-4 ? 0 : p.avoidX * decay;
      const daz = avLen * decay < 1e-4 ? 0 : p.avoidZ * decay;
      const candX = baseX + dax, candZ = baseZ + daz;
      if (personClearMove(curX, curZ, candX, candZ, context) && minEntityClearanceAt(p, idx, candX, candZ, rP, px, pz, context) >= 0.22) {
        p.avoidX = dax;
        p.avoidZ = daz;
      }
    }
    return speedScale;
  }

  function tryDisplacePerson(ax, az, dx, dz, context, outPos) {
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) return false;
    const nx = ax + dx, nz = az + dz;
    if (personClearMove(ax, az, nx, nz, context)) {
      outPos.x = nx; outPos.z = nz;
      return true;
    }
    const ux = dx / len, uz = dz / len;
    for (let s = -1; s <= 1; s += 2) {
      const rx = ux * 0.62 - uz * s * 0.78;
      const rz = ux * s * 0.78 + uz * 0.62;
      const sx = ax + rx * len, sz = az + rz * len;
      if (personClearMove(ax, az, sx, sz, context)) {
        outPos.x = sx; outPos.z = sz;
        return true;
      }
    }
    return false;
  }
  const _sepPos = { x: 0, z: 0 };
  function clearPath(ax, az, bx, bz) {
    return sightClear(ax, az, bx, bz, blockers, 0.08);
  }
  function shelterSpotFree(self, sx, sz) {
    for (let k = 0; k < n; k++) {
      const o = list[k];
      if (o === self) continue;
      if (o.shelter && o.shelter.target && Math.hypot(o.shelter.target.x - sx, o.shelter.target.z - sz) < 0.70) return false;
      if (o.assignedIndoorSpot && Math.hypot(o.assignedIndoorSpot.x - sx, o.assignedIndoorSpot.z - sz) < 0.64) return false;
      if ((o.indoorHouseId || o.verandaHouseId) && o.x !== undefined && Math.hypot(o.x - sx, o.z - sz) < 0.64) return false;
      if ((o.mode === 'sit' || o.mode === 'talk') && o.x !== undefined && Math.hypot(o.x - sx, o.z - sz) < 0.68) return false;
      if (o.mode === 'talk' && o.rainSpotX !== undefined && !o.assignedIndoorSpot && Math.hypot(o.rainSpotX - sx, o.rainSpotZ - sz) < 0.68) return false;
    }
    return true;
  }
  const OVERFLOW_OFFS = [
    [0.68, 0], [-0.68, 0], [0, 0.68], [0, -0.68],
    [0.52, 0.52], [-0.52, 0.52], [0.52, -0.52], [-0.52, -0.52],
    [1.15, 0], [-1.15, 0], [0, 1.15], [0, -1.15]
  ];
  function pickHomeSpot(p, homePlan, wantVeranda, hi) {
    if (p.assignedIndoorSpot && p.assignedHouseIdx === homePlan.houseIndex &&
      p.assignedWantVeranda === Boolean(wantVeranda)) {
      return p.assignedIndoorSpot;
    }
    const vSpots = homePlan.verandaSpots;
    if (wantVeranda && Array.isArray(vSpots) && vSpots.length > 0) {
      const vStart = Math.abs(p.homeSlotIdx || 0) % vSpots.length;
      for (let vi = 0; vi < vSpots.length; vi++) {
        const cand = vSpots[(vStart + vi) % vSpots.length];
        if (shelterSpotFree(p, cand.x, cand.z)) {
          p.assignedIndoorSpot = cand;
          p.assignedHouseIdx = homePlan.houseIndex;
          p.assignedWantVeranda = Boolean(wantVeranda);
          return cand;
        }
      }
    }
    const iSpots = homePlan.indoorSpots;
    const iStart = Math.abs(p.homeSlotIdx ?? ((p.shelterSlot || 0) + 1)) % iSpots.length;
    for (let si = 0; si < iSpots.length; si++) {
      const cand = iSpots[(iStart + si) % iSpots.length];
      if (shelterSpotFree(p, cand.x, cand.z)) {
        p.assignedIndoorSpot = cand;
        p.assignedHouseIdx = homePlan.houseIndex;
        p.assignedWantVeranda = Boolean(wantVeranda);
        return cand;
      }
    }
    for (let si = 0; si < iSpots.length; si++) {
      const base = iSpots[(iStart + si) % iSpots.length];
      for (let oi = 0; oi < OVERFLOW_OFFS.length; oi++) {
        const cx = base.x + OVERFLOW_OFFS[oi][0];
        const cz = base.z + OVERFLOW_OFFS[oi][1];
        if (!shelterSpotFree(p, cx, cz)) continue;
        if (hi?.getIndoorState && !hi.getIndoorState(cx, cz)?.inside) continue;
        if (clearPath(base.x, base.z, cx, cz)) {
          const spot = { x: cx, z: cz, yaw: base.yaw, seated: false, veranda: false };
          p.assignedIndoorSpot = spot;
          p.assignedHouseIdx = homePlan.houseIndex;
          p.assignedWantVeranda = Boolean(wantVeranda);
          return spot;
        }
      }
    }
    const fallback = iSpots[iStart];
    p.assignedIndoorSpot = fallback;
    p.assignedHouseIdx = homePlan.houseIndex;
    p.assignedWantVeranda = Boolean(wantVeranda);
    return fallback;
  }
  const SHELTER_SIDE_OFFS = [0, -0.78, 0.78, -1.56, 1.56];
  const SHELTER_ROW_OFFS = [0, 0.76];
  function findShelter(p, context) {
    let best = null;
    let fallbackBest = null;
    const prefSide = (p.shelterSlot || 0) * 0.78;
    const hi = context?.houseInteriors || null;
    for (let idx = 0; idx < houses.length; idx++) {
      const h = houses[idx];
      const plan = hi?.getVillagerHousePlan?.(idx) || null;
      const aimX = plan ? plan.outer.x : h.doorX;
      const aimZ = plan ? plan.outer.z : h.doorZ;
      const d = Math.hypot(aimX - p.x, aimZ - p.z);
      if (d >= 34) continue;
      if (plan) {
        if (best && d >= best.d) continue;
        if (d < 22 || !fallbackBest) {
        if (clearPath(p.x, p.z, plan.outer.x, plan.outer.z)) {
          // During daytime rain/snow, some villagers at veranda houses (#0, #1, #6) watch weather under the covered front veranda
          const vSpots = plan.verandaSpots;
          const tryVeranda = !context?.isNight && Array.isArray(vSpots) && vSpots.length > 0 &&
            (Math.abs((p.shelterSlot || 0) + (p.homeSlotIdx || 0)) % 2 === 0);
          let vPicked = null;
          if (tryVeranda) {
            const vStart = Math.abs(p.homeSlotIdx || 0) % vSpots.length;
            for (let vi = 0; vi < vSpots.length; vi++) {
              const cand = vSpots[(vStart + vi) % vSpots.length];
              if (shelterSpotFree(p, cand.x, cand.z)) { vPicked = cand; break; }
            }
          }
          if (vPicked) {
            best = {
              x: vPicked.x,
              z: vPicked.z,
              d,
              outYaw: plan.outYaw,
              houseIdx: idx,
              houseId: plan.houseId,
              houseName: plan.houseName,
              outer: plan.outer,
              portal: plan.portal,
              spot: vPicked,
              veranda: true,
              seated: false
            };
          } else {
            const spots = plan.indoorSpots;
            const startIdx = Math.abs((p.shelterSlot || 0) + 1) % spots.length;
            let freeSpot = null;
            for (let si = 0; si < spots.length; si++) {
              const cand = spots[(startIdx + si) % spots.length];
              if (shelterSpotFree(p, cand.x, cand.z)) { freeSpot = cand; break; }
            }
            if (!freeSpot) {
              for (let si = 0; si < spots.length && !freeSpot; si++) {
                const base = spots[(startIdx + si) % spots.length];
                for (let oi = 0; oi < OVERFLOW_OFFS.length; oi++) {
                  const cx = base.x + OVERFLOW_OFFS[oi][0];
                  const cz = base.z + OVERFLOW_OFFS[oi][1];
                  if (!shelterSpotFree(p, cx, cz)) continue;
                  if (hi?.getIndoorState && !hi.getIndoorState(cx, cz)?.inside) continue;
                  if (clearPath(base.x, base.z, cx, cz)) {
                    freeSpot = { x: cx, z: cz, yaw: base.yaw, seated: false };
                    break;
                  }
                }
              }
            }
            if (freeSpot) {
              best = {
                x: freeSpot.x,
                z: freeSpot.z,
                d,
                outYaw: plan.outYaw,
                houseIdx: idx,
                houseId: plan.houseId,
                houseName: plan.houseName,
                outer: plan.outer,
                portal: plan.portal,
                spot: freeSpot,
                veranda: false,
                seated: freeSpot.seated
              };
            } else if (!fallbackBest || d < fallbackBest.d) {
              const spot = spots[startIdx];
              fallbackBest = {
                x: spot.x,
                z: spot.z,
                d,
                outYaw: plan.outYaw,
                houseIdx: idx,
                houseId: plan.houseId,
                houseName: plan.houseName,
                outer: plan.outer,
                portal: plan.portal,
                spot,
                veranda: false,
                seated: spot.seated
              };
            }
          }
        }
        }
        continue;
      }
      if (d >= 18 || (best && d >= best.d)) continue;
      const tx = Math.cos(h.rot), tz = -Math.sin(h.rot);
      const outYaw = Math.atan2(h.doorX - h.x, h.doorZ - h.z);
      const ox = Math.sin(outYaw), oz = Math.cos(outYaw);
      let picked = null;
      const trySpot = (sx, sz) => {
        if (!shelterSpotFree(p, sx, sz)) return false;
        if (clearPath(p.x, p.z, sx, sz)) { picked = { x: sx, z: sz, d, outYaw }; return true; }
        return false;
      };
      if (!trySpot(h.doorX + tx * prefSide, h.doorZ + tz * prefSide)) {
        for (let ri = 0; ri < SHELTER_ROW_OFFS.length && !picked; ri++) {
          const rOff = SHELTER_ROW_OFFS[ri];
          for (let si = 0; si < SHELTER_SIDE_OFFS.length; si++) {
            const sOff = SHELTER_SIDE_OFFS[si];
            if (trySpot(h.doorX + tx * sOff + ox * rOff, h.doorZ + tz * sOff + oz * rOff)) break;
          }
        }
      }
      if (picked) best = picked;
      else if (clearPath(p.x, p.z, h.doorX, h.doorZ)) best = { x: h.doorX, z: h.doorZ, d, outYaw };
    }
    return best || fallbackBest;
  }
  const hasWalkSurface = typeof field.walkSurface === 'function';
  const groundAt = (gx, gz) => (hasWalkSurface ? field.walkSurface(gx, gz) : field.sample(gx, gz));
  let visualTick = 0;
  let needsVisualSync = true;
  let initializedPoses = false;
  let peopleHiddenAcc = 0;

  function update(dt, elapsed, px, pz, context = {}) {
    dt = livingStep(dt);
    if (!dt) return;
    const groupHidden = group.visible === false && initializedPoses;
    if (groupHidden) {
      needsVisualSync = true;
      peopleHiddenAcc += dt;
      if (peopleHiddenAcc < 0.25) return;
      dt = Math.min(0.05, peopleHiddenAcc);
      peopleHiddenAcc = 0;
    } else {
      if (peopleHiddenAcc > 0) {
        dt = Math.min(0.05, dt + peopleHiddenAcc);
        peopleHiddenAcc = 0;
      }
      visualTick++;
    }
    lifeClock += dt;
    elapsed = lifeClock; // deadlines/poses freeze with simulation, not wall time
    const hasPlayerPos = Number.isFinite(px) && Number.isFinite(pz);
    const enabled = living.enabled !== false;
    const precip = raining || (context.snowIntensity || 0) > 0.16;
    const interval = Math.max(0.1, living.thinkInterval ?? 0.2);
    for (const p of list) {
      if (enabled && lifeClock >= p.nextThink && p.poseReady) {
        const step = Math.min(0.3, lifeClock - p.lastThink);
        p.lastThink = lifeClock; p.nextThink = lifeClock + interval;
        const distance = Math.hypot(px - p.x, pz - p.z);
        if (p.greetT <= 0 && !p.shelter && encounterEvent(p.encounter, distance,
          distance < (living.noticeRange ?? 4.2) && sightClear(p.x, p.z, px, pz, blockers), step,
          { range: living.noticeRange ?? 4.2, exitRange: living.exitRange ?? 6, dwell: living.noticeDwell ?? 0.4 })) {
          p.ackUntil = lifeClock + (living.ackDuration ?? 1.6); p.ackCount++;
          p.attentionYaw = Math.atan2(px - p.x, pz - p.z);
        }
        if (p.mode === 'work' && lifeClock >= p.activityUntil) {
          p.restUntil = lifeClock + (living.workRest ?? 3.5);
          p.activityUntil = p.restUntil + 18 + lifeRand() * 14;
        }
        if (p.mode === 'work' && context.timeId !== 'night' && !precip && lifeClock >= p.taskUntil) {
          const cycleOrder = ['hoe', 'weed', 'wipe', 'stroll'];
          const curIdx = cycleOrder.indexOf(p.taskKind);
          const nextTask = cycleOrder[(curIdx + 1) % cycleOrder.length];
          p.taskKind = nextTask;
          if (nextTask === 'hoe') p.taskUntil = lifeClock + 5.5 + lifeRand() * 4.5;
          else if (nextTask === 'weed') p.taskUntil = lifeClock + 4.5 + lifeRand() * 3.5;
          else if (nextTask === 'wipe') p.taskUntil = lifeClock + 2.0 + lifeRand() * 1.2;
          else {
            p.taskUntil = lifeClock + 3.2 + lifeRand() * 2.0;
            if (p.workSpots && p.workSpots.length > 1) {
              for (let tries = 0; tries < p.workSpots.length; tries++) {
                p.spotIdx = (p.spotIdx + 1) % p.workSpots.length;
                const cand = p.workSpots[p.spotIdx];
                const slopeOk = !(field.slope && field.slope(cand.x, cand.z) > 0.48);
                if (slopeOk && clearPath(p.x, p.z, cand.x, cand.z)) {
                  p.workTarget = cand;
                  break;
                }
              }
            }
          }
        }
        if (p.mode === 'circle' && lifeClock >= p.activityUntil && p.greetT <= 0 && !precip) {
          p.restUntil = lifeClock + 2 + lifeRand();
          p.activityUntil = p.restUntil + 12 + lifeRand() * 14;
          p.animalLook = false;
          let nearest = 4;
          for (const a of context.animals || []) {
            const d = Math.hypot(a.x - p.x, a.z - p.z);
            if (d < nearest && sightClear(p.x, p.z, a.x, a.z, blockers)) {
              nearest = d; p.animalLook = true; p.attentionYaw = Math.atan2(a.x - p.x, a.z - p.z);
            }
          }
        }
        // A single short, reversible doorstep errand; no route graph or teleport.
        if (p.basket && !p.delivery && !p.shelter && !precip && p.greetT <= 0 && lifeClock >= p.nextDelivery) {
          p.nextDelivery = lifeClock + 28 + lifeRand() * 18;
          let best = null, nearest = living.deliveryRange ?? 3;
          for (const k in _habCtx) delete _habCtx[k];
          Object.assign(_habCtx, context);
          _habCtx.blockers = blockers;
          for (const h of houses) {
            const d = Math.hypot(h.doorX - p.x, h.doorZ - p.z);
            if (d > 0.45 && d < nearest && safeSegment('person', p.x, p.z, h.doorX, h.doorZ, _habCtx, field)) {
              best = h; nearest = d;
            }
          }
          if (best) p.delivery = { x: p.x, z: p.z, tx: best.doorX, tz: best.doorZ, phase: 'out', waitUntil: 0 };
        }
      }
      p.speaking = false; p.socialTurn = -1;
      p.attention = p.greetT > 0 || lifeClock < p.ackUntil ? 'player' : lifeClock < p.restUntil && p.animalLook ? 'animal' : 'none';
      p.activity = p.mode === 'work' ? (precip || lifeClock < p.restUntil || context.timeId === 'night' ? 'rest' : 'work')
        : p.mode === 'circle' ? (precip || context.timeId === 'night' ? (p.indoorHouseId || p.verandaHouseId ? 'rest' : 'travel') : (lifeClock < p.restUntil ? 'look' : 'play')) : p.mode === 'sit' ? 'rest' : 'travel';
      if (p.attention === 'player') p.activity = 'look';
    }
    // One speaker per actual porch group; listeners visually track the speaker and nod lightly.
    for (let g = 0; g < socialGroups.length; g++) {
      const members = socialGroups[g];
      const beat = (lifeClock + g * 1.17) / (living.talkTurn ?? 3.6);
      const turn = Math.floor(beat) % members.length;
      const speaker = members[turn];
      for (let j = 0; j < members.length; j++) {
        const p = members[j];
        p.socialTurn = turn;
        p.speaking = p.greetT <= 0 && p.attention !== 'player' && (!enabled || (j === turn && beat % 1 < 0.73 && context.timeId !== 'night'));
        if (p.attention !== 'player') { p.activity = p.speaking ? 'talk' : 'listen'; p.attention = 'social'; }
        if (speaker && speaker !== p && speaker.x !== undefined && p.x !== undefined) {
          let rel = Math.atan2(speaker.x - p.x, speaker.z - p.z) - (p.yaw || 0);
          while (rel > Math.PI) rel -= Math.PI * 2;
          while (rel < -Math.PI) rel += Math.PI * 2;
          p.speakerDir = Math.max(-0.68, Math.min(0.68, rel));
        } else {
          p.speakerDir = 0;
        }
      }
    }
    if (!precip) for (let i = 0; i < n; i++) {
      const a = list[i];
      if (a.mode !== 'road' || a.shelter || a.greetT > 0 || a.pauseT > 0 || elapsed < a.encounterReady || a.x === undefined) continue;
      for (let j = i + 1; j < n; j++) {
        const b = list[j];
        if (b.mode !== 'road' || b.dir === a.dir || b.shelter || b.greetT > 0 || b.pauseT > 0 || elapsed < b.encounterReady || b.x === undefined) continue;
        const dx = b.x - a.x, dz = b.z - a.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 2.2) {
          a.pauseT = b.pauseT = 1.1 + rand() * 0.9;
          a.pauseYaw = Math.atan2(dx, dz);
          b.pauseYaw = Math.atan2(-dx, -dz);
          a.yieldGoal = a.dir * 0.34;
          b.yieldGoal = b.dir * 0.34;
          a.encounterReady = b.encounterReady = elapsed + 16;
          break;
        }
      }
    }
    let allMinX = Infinity, allMinY = Infinity, allMinZ = Infinity, allMaxX = -Infinity, allMaxY = -Infinity, allMaxZ = -Infinity;
    let adMinX = Infinity, adMinY = Infinity, adMinZ = Infinity, adMaxX = -Infinity, adMaxY = -Infinity, adMaxZ = -Infinity;
    let feMinX = Infinity, feMinY = Infinity, feMinZ = Infinity, feMaxX = -Infinity, feMaxY = -Infinity, feMaxZ = -Infinity;
    let elMinX = Infinity, elMinY = Infinity, elMinZ = Infinity, elMaxX = -Infinity, elMaxY = -Infinity, elMaxZ = -Infinity;
    let chMinX = Infinity, chMinY = Infinity, chMinZ = Infinity, chMaxX = -Infinity, chMaxY = -Infinity, chMaxZ = -Infinity;
    let haMinX = Infinity, haMinY = Infinity, haMinZ = Infinity, haMaxX = -Infinity, haMaxY = -Infinity, haMaxZ = -Infinity;
    let baMinX = Infinity, baMinY = Infinity, baMinZ = Infinity, baMaxX = -Infinity, baMaxY = -Infinity, baMaxZ = -Infinity;
    let stMinX = Infinity, stMinY = Infinity, stMinZ = Infinity, stMaxX = -Infinity, stMaxY = -Infinity, stMaxZ = -Infinity;
    const isNight = context.timeId === 'night';
    for (let i = 0; i < n; i++) {
      const p = list[i];
      let yaw = p.yaw || 0;
      let x = p.x || 0, z = p.z || 0;
      let bob = 0, pitch = 0, armL = 0, armR = 0, rollL = 0, rollR = 0;
      let torsoTwist = 0, torsoRoll = 0, headTargetRoll = 0;
      let kneeFlexL = 0, kneeFlexR = 0, elbowFlexL = 0.042, elbowFlexR = 0.042;
      let legL = 0, legR = 0;
      let footLiftL = 0, footLiftR = 0;
      let nightSeated = false;
      let walkingMove = false;
      const sitBase = p.mode === 'sit';
      let greetK = 0;
      if (p.greetT > 0) {
        p.greetT = Math.max(0, p.greetT - dt);
        const enter = Math.min(1, (p.greetMax - p.greetT) / 0.22);
        const leave = Math.min(1, p.greetT / 0.35);
        greetK = Math.min(enter, leave);
        greetK = greetK * greetK * (3 - 2 * greetK);
        if (px !== undefined) p.greetYaw = Math.atan2(px - p.x, pz - p.z);
      }
      if (precip || isNight) { p.pauseT = 0; p.pauseYaw = undefined; if (p.delivery) p.delivery.phase = 'back'; }
      if (enabled && p.mode === 'circle' && lifeClock < p.restUntil && p.greetT <= 0 && !precip && !isNight) p.pauseT = Math.max(p.pauseT, dt * 2);
      if (!precip && !isNight && !p.shelter && p.greetT <= 0 && (p.mode === 'road' || p.mode === 'circle')) {
        if (p.pauseT > 0) {
          p.pauseT = Math.max(0, p.pauseT - dt);
          if (!p.pauseT) p.pauseYaw = undefined;
        } else if (elapsed >= p.nextPause) {
          p.pauseT = p.mode === 'circle' ? 1 + rand() * 1.2 : 2 + rand() * 2;
          p.nextPause = elapsed + 22 + rand() * 28;
        }
      }
      let paused = !precip && !isNight && !p.shelter && p.pauseT > 0 && p.greetT <= 0;
      const twilightView = (context.timeId === 'dawn' || context.timeId === 'dusk') && !precip;
      let headTargetYaw = Math.sin(elapsed * 0.42 + p.phase * 1.7) * 0.10;
      let headTargetPitch = twilightView ? -0.09 + Math.sin(elapsed * 0.55 + p.phase) * 0.04 : 0;
      let paramAnchorX = 0, paramAnchorZ = 0, hasParamAnchor = false;
      let errandArrived = false;

      if (p.mode === 'work') {
        p.rainRest += ((precip ? 1 : 0) - p.rainRest) * Math.min(1, dt * 1.5);
      }

      // 夜间归宅入室 / 雨雪避雨入室（含廊下/童戏/田夫）/ 晨起雨歇出门（仅在传入 houseInteriors 时启用真实穿门入室路径，旧单测行为完全兼容）
      const hi = context.houseInteriors || null;
      const homePlan = hi && p.homeHouseIdx >= 0 ? hi.getVillagerHousePlan?.(p.homeHouseIdx) : null;
      const porchRainIndoors = !isNight && precip && Boolean(homePlan) && (p.mode === 'talk' || sitBase) &&
        p.homeSpotX !== undefined && Math.hypot(homePlan.outer.x - p.homeSpotX, homePlan.outer.z - p.homeSpotZ) < 8.5;
      const childRainIndoors = !isNight && precip && Boolean(homePlan) && p.mode === 'circle';
      const workRainIndoors = !isNight && precip && Boolean(homePlan) && p.mode === 'work';
      const roadStayIndoors = !isNight && precip && Boolean(homePlan) && p.mode === 'road' &&
        (p.indoorStage === 'in-room' || p.indoorStage === 'on-veranda' || p.indoorStage === 'to-spot' || p.indoorStage === 'to-portal');
      const rainIndoors = porchRainIndoors || childRainIndoors || workRainIndoors || roadStayIndoors;
      let houseHasVerandaClaim = false;
      if (porchRainIndoors && Array.isArray(homePlan?.verandaSpots) && homePlan.verandaSpots.length > 0) {
        for (let k = 0; k < n; k++) {
          const o = list[k];
          if (o === p) continue;
          if (o.assignedHouseIdx === homePlan.houseIndex && o.assignedIndoorSpot?.veranda) {
            houseHasVerandaClaim = true;
            break;
          }
        }
      }
      const wantVerandaHome = porchRainIndoors && Array.isArray(homePlan?.verandaSpots) &&
        homePlan.verandaSpots.length > 0 && ((Math.abs(p.homeSlotIdx || 0) % 2 === 0) || !houseHasVerandaClaim);
      const homeStayForGreet = p.greetT > 0 && (p.indoorStage === 'in-room' || p.indoorStage === 'on-veranda');
      const wantIndoorsHome = Boolean(homePlan) && (p.greetT <= 0 || homeStayForGreet) && (isNight || rainIndoors);
      const nh = !homePlan && isNight && p.nightHome && p.greetT <= 0 ? p.nightHome : null;
      p.indoorDoorTransit = false;
      if (wantIndoorsHome && p.shelter) {
        const sh = p.shelter;
        if (sh.target && sh.target.houseIdx !== undefined &&
          (sh.phase === 'in-room' || sh.phase === 'to-spot' || sh.phase === 'to-portal' || sh.phase === 'exit-portal')) {
          p.indoorHouseIdx = sh.target.houseIdx;
          p.indoorStage = (sh.phase === 'in-room' && sh.target.veranda) ? 'on-veranda' : sh.phase;
        }
        p.shelter = null;
      }
      if (!wantIndoorsHome && !p.shelter) {
        p.indoorMode = null;
        p.verandaHouseId = null;
        p.verandaHouseName = '';
        p.verandaMode = null;
        if (!p.indoorStage) {
          p.assignedIndoorSpot = null;
          p.assignedHouseIdx = -1;
          p.assignedWantVeranda = false;
        }
      }
      const needDoorExit = !wantIndoorsHome && Boolean(p.indoorStage) && p.greetT <= 0 &&
        Boolean(hi && p.indoorHouseIdx >= 0 && hi.getVillagerHousePlan?.(p.indoorHouseIdx));

      if (wantIndoorsHome) {
        p.nightReturning = true;
        const slot = pickHomeSpot(p, homePlan, wantVerandaHome, hi);
        const effWantVeranda = Boolean(slot?.veranda);
        const moveSpd = precip
          ? Math.max(1.55, (p.speed || 0.85) * 1.65)
          : (isNight ? Math.max(1.25, (p.speed || 0.85) * 1.35) : Math.max(0.78, p.speed || 0.85));
        const switchingOutHouse = p.indoorHouseIdx >= 0 && p.indoorHouseIdx !== p.homeHouseIdx &&
          (p.indoorStage === 'in-room' || p.indoorStage === 'to-spot' || p.indoorStage === 'exit-portal' || p.indoorStage === 'exit-outer') &&
          Boolean(hi.getVillagerHousePlan?.(p.indoorHouseIdx));
        if (switchingOutHouse) {
          const oldPlan = hi.getVillagerHousePlan(p.indoorHouseIdx);
          p.indoorDoorTransit = true;
          if (p.indoorStage === 'in-room' || p.indoorStage === 'to-spot') p.indoorStage = 'exit-portal';
          if (p.indoorStage === 'exit-portal') {
            hi.ensureDoorOpenForVillager?.(p.indoorHouseIdx, px, pz);
            const dx = oldPlan.portal.x - x, dz = oldPlan.portal.z - z;
            const dist = Math.hypot(dx, dz);
            if (dist > 0.24) {
              const step = Math.min(dist, moveSpd * dt);
              x += (dx / dist) * step;
              z += (dz / dist) * step;
              yaw = Math.atan2(dx, dz);
              walkingMove = true;
              pitch = 0.04;
            } else {
              p.indoorStage = 'exit-outer';
            }
          }
          if (p.indoorStage === 'exit-outer') {
            hi.ensureDoorOpenForVillager?.(p.indoorHouseIdx, px, pz);
            const dx = oldPlan.outer.x - x, dz = oldPlan.outer.z - z;
            const dist = Math.hypot(dx, dz);
            if (dist > 0.30) {
              const step = Math.min(dist, moveSpd * dt);
              x += (dx / dist) * step;
              z += (dz / dist) * step;
              yaw = Math.atan2(dx, dz);
              walkingMove = true;
              pitch = 0.05;
            } else {
              p.indoorHouseIdx = p.homeHouseIdx;
              p.indoorStage = 'to-outer';
              p.indoorHouseId = null;
              p.indoorHouseName = '';
              p.indoorMode = null;
            }
          }
        } else {
        if (!p.indoorStage || p.indoorHouseIdx !== p.homeHouseIdx || p.indoorStage === 'exit-outer') {
          p.indoorStage = 'to-outer';
          p.indoorHouseIdx = p.homeHouseIdx;
        } else if (effWantVeranda && (p.indoorStage === 'in-room' || p.indoorStage === 'to-portal')) {
          p.indoorStage = 'to-veranda';
        } else if (!effWantVeranda && (p.indoorStage === 'on-veranda' || p.indoorStage === 'to-veranda')) {
          p.indoorStage = 'to-portal';
        } else if (p.indoorStage === 'exit-portal') {
          p.indoorStage = effWantVeranda ? 'to-veranda' : 'to-spot';
        }
        if (p.indoorStage === 'to-outer') {
          const dx = homePlan.outer.x - x, dz = homePlan.outer.z - z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.34) {
            const step = Math.min(dist, moveSpd * dt);
            x += (dx / dist) * step;
            z += (dz / dist) * step;
            yaw = Math.atan2(dx, dz);
            walkingMove = true;
            pitch = 0.05;
          } else if (effWantVeranda) {
            p.indoorStage = 'to-veranda';
          } else {
            hi.ensureDoorOpenForVillager?.(p.homeHouseIdx, px, pz);
            p.indoorStage = 'to-portal';
          }
        }
        if (p.indoorStage === 'to-veranda') {
          p.indoorDoorTransit = true;
          const dx = slot.x - x, dz = slot.z - z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.20) {
            const step = Math.min(dist, moveSpd * dt);
            x += (dx / dist) * step;
            z += (dz / dist) * step;
            yaw = Math.atan2(dx, dz);
            walkingMove = true;
            pitch = 0.04;
          } else {
            p.indoorStage = 'on-veranda';
          }
        }
        if (p.indoorStage === 'on-veranda') {
          x = slot.x; z = slot.z;
          yaw = slot.yaw;
          p.indoorHouseId = null;
          p.indoorHouseName = '';
          p.indoorMode = null;
          p.verandaHouseId = homePlan.houseId;
          p.verandaHouseName = homePlan.houseName;
          p.verandaMode = (context.snowIntensity || 0) > 0.25 ? 'snow' : 'rain';
          const rw = elapsed * 1.15 + p.phase;
          pitch = 0.03 + Math.sin(rw * 0.7) * 0.012;
          armL = -0.10;
          armR = -0.22 - Math.max(0, Math.sin(rw * 0.9)) * 0.12;
          headTargetYaw = Math.sin(rw * 0.55) * 0.24;
          headTargetPitch = -0.05 + Math.sin(rw * 0.7) * 0.04;
          bob = Math.sin(rw * 0.75) * 0.006;
          p.rainChatting = true;
          p.speaking = Math.sin(elapsed * 0.85 + i * 1.7) > 0.05;
          p.activity = p.speaking ? 'talk' : 'listen';
        }
        if (p.indoorStage === 'to-portal') {
          p.indoorDoorTransit = true;
          p.verandaHouseId = null;
          p.verandaHouseName = '';
          p.verandaMode = null;
          hi.ensureDoorOpenForVillager?.(p.homeHouseIdx, px, pz);
          const dx = homePlan.portal.x - x, dz = homePlan.portal.z - z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.24) {
            const step = Math.min(dist, moveSpd * dt);
            x += (dx / dist) * step;
            z += (dz / dist) * step;
            yaw = Math.atan2(dx, dz);
            walkingMove = true;
            pitch = 0.04;
          } else {
            p.indoorStage = 'to-spot';
          }
        }
        if (p.indoorStage === 'to-spot') {
          p.indoorDoorTransit = true;
          const dx = slot.x - x, dz = slot.z - z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.20) {
            const step = Math.min(dist, moveSpd * dt);
            x += (dx / dist) * step;
            z += (dz / dist) * step;
            yaw = Math.atan2(dx, dz);
            walkingMove = true;
            pitch = 0.04;
          } else {
            p.indoorStage = 'in-room';
          }
        }
        if (p.indoorStage === 'in-room') {
          x = slot.x; z = slot.z;
          yaw = slot.yaw;
          p.verandaHouseId = null;
          p.verandaHouseName = '';
          p.verandaMode = null;
          p.indoorHouseId = homePlan.houseId;
          p.indoorHouseName = homePlan.houseName;
          p.indoorMode = isNight ? 'night' : ((context.snowIntensity || 0) > 0.25 ? 'snow' : 'rain');
          nightSeated = Boolean(slot.seated || isNight);
          const restBreath = Math.sin(elapsed * 0.78 + p.phase);
          pitch = (nightSeated ? 0.10 : 0.03) + restBreath * 0.015;
          armL = nightSeated ? -0.18 : -0.10;
          armR = nightSeated ? -0.18 : -0.14;
          headTargetYaw = Math.sin(elapsed * 0.38 + p.phase) * 0.12;
          headTargetPitch = (nightSeated ? 0.14 : -0.02) + Math.max(0, restBreath) * 0.05;
          bob = restBreath * 0.006;
          p.rainChatting = rainIndoors;
          p.speaking = false;
          p.activity = 'rest';
        }
        }
      } else if (needDoorExit) {
        const exitPlan = hi.getVillagerHousePlan(p.indoorHouseIdx);
        p.indoorDoorTransit = true;
        if (p.indoorStage === 'in-room' || p.indoorStage === 'to-spot') {
          p.indoorStage = 'exit-portal';
        } else if (p.indoorStage === 'on-veranda' || p.indoorStage === 'to-veranda' || p.indoorStage === 'to-portal') {
          p.indoorStage = 'exit-outer';
        } else if (p.indoorStage === 'to-outer') {
          p.indoorStage = null;
          p.indoorHouseIdx = -1;
          p.indoorHouseId = null;
          p.indoorHouseName = '';
          p.indoorMode = null;
          p.verandaHouseId = null;
          p.verandaHouseName = '';
          p.verandaMode = null;
          p.indoorDoorTransit = false;
        }
        const moveSpd = Math.max(0.78, p.speed || 0.85);
        if (p.indoorStage === 'exit-portal') {
          hi.ensureDoorOpenForVillager?.(p.indoorHouseIdx, px, pz);
          const dx = exitPlan.portal.x - x, dz = exitPlan.portal.z - z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.24) {
            const step = Math.min(dist, moveSpd * dt);
            x += (dx / dist) * step;
            z += (dz / dist) * step;
            yaw = Math.atan2(dx, dz);
            walkingMove = true;
            pitch = 0.04;
          } else {
            p.indoorStage = 'exit-outer';
          }
        }
        if (p.indoorStage === 'exit-outer') {
          if (p.indoorHouseId) hi.ensureDoorOpenForVillager?.(p.indoorHouseIdx, px, pz);
          const dx = exitPlan.outer.x - x, dz = exitPlan.outer.z - z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.30) {
            const step = Math.min(dist, moveSpd * dt);
            x += (dx / dist) * step;
            z += (dz / dist) * step;
            yaw = Math.atan2(dx, dz);
            walkingMove = true;
            pitch = 0.05;
          } else {
            p.indoorStage = null;
            p.indoorHouseIdx = -1;
            p.indoorHouseId = null;
            p.indoorHouseName = '';
            p.indoorMode = null;
            p.verandaHouseId = null;
            p.verandaHouseName = '';
            p.verandaMode = null;
            p.indoorDoorTransit = false;
            p.assignedIndoorSpot = null;
            p.assignedHouseIdx = -1;
            p.assignedWantVeranda = false;
            p.nightReturning = true;
          }
        }
      } else if (nh) {
        p.nightReturning = true;
        const dx = nh.x - x, dz = nh.z - z;
        const dHome = Math.hypot(dx, dz);
        if (dHome > 0.22) {
          const step = Math.min(dHome, Math.max(0.75, p.speed || 0.85) * dt);
          x += (dx / dHome) * step;
          z += (dz / dHome) * step;
          yaw = Math.atan2(dx, dz);
          walkingMove = true;
          pitch = 0.05;
        } else {
          x = nh.x; z = nh.z;
          yaw = nh.yaw;
          nightSeated = true;
          const restBreath = Math.sin(elapsed * 0.75 + p.phase);
          pitch = 0.11 + restBreath * 0.015;
          armL = -0.18; armR = -0.18;
          headTargetYaw = Math.sin(elapsed * 0.35 + p.phase) * 0.08;
          headTargetPitch = 0.18 + Math.max(0, restBreath) * 0.06;
          bob = restBreath * 0.006;
          p.speaking = false;
          p.activity = 'rest';
        }
      } else if (p.mode === 'road') {
        const pRoad = p.customRoad || road;
        const pTotal = pRoad.total;
        const pLaneOff = p.customRoad ? (p.laneOffset ?? 0) : 0.9;
        if (precip && !p.shelter && !p.delivery && p.x !== undefined && greetK < 0.01 && elapsed >= (p.shelterRetry || 0)) {
          p.shelterRetry = elapsed + 1;
          const target = findShelter(p, context);
          if (target) p.shelter = { x: p.x, z: p.z, target, phase: target.houseIdx !== undefined ? 'to-outer' : 'out' };
        }
        if (p.greetT > 0 && p.poseReady) {
          const a = pRoad.at(p.at);
          const b = pRoad.at(Math.min(pTotal, Math.max(0, p.at + p.dir * 0.6)));
          x = p.x; z = p.z;
          yaw = Math.atan2(b.x - a.x, b.z - a.z);
        } else {
          if (!p.shelter && !p.delivery) {
            const yieldTarget = computeRoadLaneYield(p, i, px, pz, context);
            const nextYield = p.yieldOffset + (yieldTarget - p.yieldOffset) * Math.min(1, dt * 4.2);
            const ra0 = pRoad.at(p.at);
            const candLx = ra0.x - ra0.nx * (pLaneOff + nextYield);
            const candLz = ra0.z - ra0.nz * (pLaneOff + nextYield);
            if (!p.poseReady || personClearMove(p.x, p.z, candLx + p.avoidX, candLz + p.avoidZ, context)) {
              p.yieldOffset = nextYield;
            }
          }
          const a0 = pRoad.at(p.at);
          const b0 = pRoad.at(Math.min(pTotal, Math.max(0, p.at + p.dir * 0.6)));
          const fdx = b0.x - a0.x, fdz = b0.z - a0.z, fdl = Math.hypot(fdx, fdz) || 1;
          const base0X = a0.x - a0.nx * (pLaneOff + p.yieldOffset);
          const base0Z = a0.z - a0.nz * (pLaneOff + p.yieldOffset);
          let speedScale = 1;
          if (!p.shelter && !p.delivery && !p.nightReturning) {
            speedScale = updateParametricAvoidance(p, i, base0X, base0Z, fdx / fdl, fdz / fdl, p.speed, dt, px, pz, context);
            paused = !precip && !isNight && !p.shelter && p.pauseT > 0 && p.greetT <= 0;
          }
          if (p.greetT <= 0 && !paused && !p.shelter && !p.delivery && lifeClock >= p.ackUntil) {
            p.at += p.dir * p.speed * speedScale * dt;
            if (p.at > p.hi) { p.at = p.hi; p.dir = -1; }
            if (p.at < p.lo) { p.at = p.lo; p.dir = 1; }
          }
          const a = pRoad.at(p.at);
          const b = pRoad.at(Math.min(pTotal, Math.max(0, p.at + p.dir * 0.6)));
          const laneX = a.x - a.nx * (pLaneOff + p.yieldOffset);
          const laneZ = a.z - a.nz * (pLaneOff + p.yieldOffset);
          const dLane = Math.hypot(laneX - x, laneZ - z);
          if (p.nightReturning && p.greetT <= 0 && dLane > 0.25 && !p.shelter && !p.delivery) {
            const step = Math.min(dLane, (p.speed || 0.9) * dt);
            x += ((laneX - x) / dLane) * step;
            z += ((laneZ - z) / dLane) * step;
            yaw = Math.atan2(laneX - x, laneZ - z);
            walkingMove = true;
          } else {
            if (p.nightReturning && dLane <= 0.25) p.nightReturning = false;
            paramAnchorX = laneX; paramAnchorZ = laneZ; hasParamAnchor = !p.shelter && !p.delivery;
            x = laneX + (hasParamAnchor ? p.avoidX : 0);
            z = laneZ + (hasParamAnchor ? p.avoidZ : 0);
            yaw = Math.atan2(b.x - a.x, b.z - a.z);
          }
        }
        if (paused) headTargetYaw = Math.sin(elapsed * 1.5 + p.phase) * 0.38;
        else headTargetYaw = Math.sin(elapsed * 0.65 + p.phase) * 0.16;
        pitch = 0.05;
        if ((p.peerNodEnv || 0) > 0.02) {
          // 陌上相逢微揖颔首：村邻迎面错身让路时，自然点头抬手致意
          headTargetPitch += 0.12 * p.peerNodEnv;
          if (!p.basket) armR -= 0.24 * p.peerNodEnv;
          p.peerNodEnv = Math.max(0, p.peerNodEnv - dt * 2.4);
        }
      } else if (p.mode === 'circle') {
        if (p.greetT > 0 && p.poseReady) {
          x = p.x; z = p.z;
          yaw = Math.atan2(-Math.sin(p.ang), Math.cos(p.ang));
        } else {
          const base0X = p.cx + Math.cos(p.ang) * p.radius;
          const base0Z = p.cz + Math.sin(p.ang) * p.radius;
          const fdx = -Math.sin(p.ang), fdz = Math.cos(p.ang);
          let speedScale = 1;
          if (!p.nightReturning) {
            speedScale = updateParametricAvoidance(p, i, base0X, base0Z, fdx, fdz, p.speed, dt, px, pz, context);
            paused = !precip && !isNight && !p.shelter && p.pauseT > 0 && p.greetT <= 0;
          }
          if (p.greetT <= 0 && !paused && lifeClock >= p.ackUntil) p.ang += (p.speed * speedScale / p.radius) * dt;
          const cxT = p.cx + Math.cos(p.ang) * p.radius;
          const czT = p.cz + Math.sin(p.ang) * p.radius;
          const dCirc = Math.hypot(cxT - x, czT - z);
          if (p.nightReturning && p.greetT <= 0 && dCirc > 0.25) {
            const step = Math.min(dCirc, (p.speed || 0.7) * dt);
            x += ((cxT - x) / dCirc) * step;
            z += ((czT - z) / dCirc) * step;
            yaw = Math.atan2(cxT - x, czT - z);
            walkingMove = true;
          } else {
            if (p.nightReturning && dCirc <= 0.25) p.nightReturning = false;
            paramAnchorX = cxT; paramAnchorZ = czT; hasParamAnchor = true;
            x = cxT + p.avoidX; z = czT + p.avoidZ;
            yaw = Math.atan2(-Math.sin(p.ang), Math.cos(p.ang));
          }
        }
        headTargetYaw = Math.sin(elapsed * 1.6 + p.phase) * 0.28;
        headTargetPitch = Math.sin(elapsed * 2.2 + p.phase) * 0.06;
        pitch = 0.10 + Math.max(0, Math.sin(elapsed * 2.8 + p.phase)) * 0.04;
      } else if (p.mode === 'talk') {
        const goalX = (precip && p.rainSpotX !== undefined) ? p.rainSpotX : p.homeSpotX;
        const goalZ = (precip && p.rainSpotZ !== undefined) ? p.rainSpotZ : p.homeSpotZ;
        const dBack = goalX !== undefined ? Math.hypot(goalX - x, goalZ - z) : 0;
        if ((p.nightReturning || precip || dBack > 0.22) && p.greetT <= 0 && dBack > 0.20) {
          const step = Math.min(dBack, (precip ? 1.35 : 0.85) * dt);
          x += ((goalX - x) / dBack) * step;
          z += ((goalZ - z) / dBack) * step;
          yaw = Math.atan2(goalX - x, goalZ - z);
          walkingMove = true;
        } else {
          if (p.nightReturning && dBack <= 0.20) p.nightReturning = false;
          p.rainChatting = precip;
          const w = elapsed * 1.3 + p.phase;
          yaw = p.baseYaw + Math.sin(w * 0.45) * 0.07;
          const express = 0.72 + 0.28 * Math.sin(w * 0.55);
          armR = p.speaking ? -0.34 - Math.sin(w * 1.7) * 0.21 * express : (precip ? -0.16 - Math.max(0, Math.sin(w * 0.8)) * 0.10 : -0.09);
          armL = p.speaking ? -0.14 - Math.cos(w * 1.4) * 0.10 * express : -0.08 + Math.sin(w * 1.1 + 1.7) * 0.06;
          rollR = p.speaking ? 0.06 + Math.max(0, Math.sin(w * 1.7)) * 0.14 * express : 0;
          rollL = p.speaking ? -0.04 - Math.max(0, Math.cos(w * 1.4)) * 0.08 * express : 0;
          torsoTwist = p.speaking ? Math.sin(w * 0.85) * 0.09 * express : Math.sin(w * 0.35) * 0.03;
          torsoRoll = Math.sin(w * 0.42 + 0.8) * 0.028;
          elbowFlexR = p.speaking ? 0.072 + Math.max(0, Math.sin(w * 1.7)) * 0.025 : 0.048;
          elbowFlexL = p.speaking ? 0.056 : 0.044;
          headTargetYaw = p.speaking ? Math.sin(w * 0.9) * 0.22 : (p.speakerDir || 0);
          headTargetPitch = p.speaking ? Math.sin(w * 1.7) * 0.04 : (precip ? -0.06 + Math.sin(w * 1.3 + p.phase) * 0.06 : Math.max(0, Math.sin(w * 2.1 + p.phase)) * 0.075);
          headTargetRoll = p.speaking ? Math.sin(w * 0.9 + 0.6) * 0.06 : Math.sin(w * 0.55) * 0.045;
          pitch = p.speaking ? 0.045 : 0.025;
          bob = Math.sin(w * 0.9) * 0.012;
        }
      } else if (sitBase) {
        const dBack = p.homeSpotX !== undefined ? Math.hypot(p.homeSpotX - x, p.homeSpotZ - z) : 0;
        if (p.nightReturning && p.greetT <= 0 && dBack > 0.20) {
          const step = Math.min(dBack, 0.75 * dt);
          x += ((p.homeSpotX - x) / dBack) * step;
          z += ((p.homeSpotZ - z) / dBack) * step;
          yaw = Math.atan2(p.homeSpotX - x, p.homeSpotZ - z);
          walkingMove = true;
        } else {
          if (p.nightReturning && dBack <= 0.20) p.nightReturning = false;
          const w = elapsed * 0.8 + p.phase;
          armR = -0.22 + Math.sin(w * 0.5) * 0.04; armL = -0.18 - Math.cos(w * 0.4) * 0.03;
          elbowFlexL = 0.074; elbowFlexR = 0.078;
          torsoRoll = Math.sin(w * 0.32) * 0.018;
          headTargetYaw = Math.sin(w * 0.45 + 0.7) * 0.36;
          headTargetPitch = (twilightView ? -0.13 : -0.02) + Math.sin(w * 0.7) * 0.05;
          headTargetRoll = Math.sin(w * 0.45) * 0.035;
          pitch = 0.09 + Math.sin(w * 0.65) * 0.014;
          bob = Math.sin(w) * 0.01;
        }
      } else if (p.mode === 'work') {
        const dHome = p.homeSpotX !== undefined ? Math.hypot(p.homeSpotX - x, p.homeSpotZ - z) : 0;
        if (p.nightReturning && p.greetT <= 0 && dHome > 0.25) {
          const step = Math.min(dHome, Math.max(1.15, p.speed || 0.95) * dt);
          x += ((p.homeSpotX - x) / dHome) * step;
          z += ((p.homeSpotZ - z) / dHome) * step;
          yaw = Math.atan2(p.homeSpotX - x, p.homeSpotZ - z);
          walkingMove = true;
          pitch = 0.05;
        } else {
        if (p.nightReturning && dHome <= 0.25) p.nightReturning = false;
        const w = elapsed * (2.05 + 0.22 * Math.sin(elapsed * 0.35 + p.phase)) + p.phase;
        // 田夫就地暂歇（无室内系统时）或雨歇后步行回田恢复，并加入多点巡田、除草、直腰擦汗等动作变化
        const working = (1 - p.rainRest) * (enabled && p.activity !== 'work' ? 0 : 1);
        const wt = p.workTarget || { x: p.homeSpotX ?? x, z: p.homeSpotZ ?? z };
        const dSpot = Math.hypot(wt.x - x, wt.z - z);
        if (working > 0.5 && p.taskKind === 'stroll' && dSpot > 0.20) {
          const step = Math.min(dSpot, 0.68 * dt);
          x += ((wt.x - x) / dSpot) * step;
          z += ((wt.z - z) / dSpot) * step;
          yaw = Math.atan2(wt.x - x, wt.z - z);
          walkingMove = true;
          pitch = 0.08;
        } else if (working > 0.3 && p.taskKind === 'weed') {
          pitch = (0.58 + Math.sin(w * 0.8) * 0.07) * working;
          armR = (-0.75 - Math.sin(w * 1.9) * 0.16) * working;
          armL = (-0.65 - Math.cos(w * 1.7) * 0.14) * working;
          torsoTwist = Math.sin(w * 0.95) * 0.11 * working;
          torsoRoll = Math.cos(w * 0.8) * 0.035 * working;
          kneeFlexL = 0.058 * working; kneeFlexR = 0.046 * working;
          elbowFlexL = 0.068 * working + 0.036 * (1 - working);
          elbowFlexR = 0.074 * working + 0.036 * (1 - working);
          bob = -0.04 * working + Math.abs(Math.sin(w * 0.9)) * 0.015 * working;
          headTargetYaw = Math.sin(w * 0.45) * 0.18;
          headTargetPitch = 0.16 * working;
        } else if (working > 0.3 && p.taskKind === 'wipe') {
          pitch = -0.04 * working;
          armR = (-1.12 - Math.sin(w * 1.3) * 0.08) * working;
          rollR = 0.52 * working;
          armL = -0.14 * working;
          torsoTwist = -0.09 * working;
          torsoRoll = -0.04 * working;
          elbowFlexR = 0.105 * working + 0.04 * (1 - working);
          elbowFlexL = 0.052;
          headTargetYaw = Math.sin(elapsed * 0.95 + p.phase) * 0.45;
          headTargetPitch = twilightView ? -0.12 : -0.04;
          headTargetRoll = -0.06 * working;
        } else {
          pitch = (0.42 + Math.sin(w) * 0.12) * working + 0.03 * p.rainRest;
          armR = (-0.62 - Math.sin(w) * 0.20) * working - 0.08 * p.rainRest;
          armL = (-0.48 - Math.sin(w + 0.6) * 0.15) * working - 0.08 * p.rainRest;
          torsoTwist = Math.sin(w - 0.25) * 0.14 * working;
          torsoRoll = Math.cos(w) * 0.04 * working;
          kneeFlexL = (0.032 + Math.max(0, Math.sin(w)) * 0.028) * working;
          kneeFlexR = (0.024 + Math.max(0, Math.sin(w)) * 0.022) * working;
          elbowFlexL = 0.062 * working + 0.04 * (1 - working);
          elbowFlexR = (0.072 + Math.max(0, -Math.sin(w)) * 0.025) * working + 0.04 * (1 - working);
          bob = Math.abs(Math.sin(w)) * 0.02 * working;
          headTargetYaw = working < 0.3 ? Math.sin(elapsed * 0.8 + p.phase) * 0.42 : Math.sin(w * 0.5) * 0.10;
          headTargetPitch = working > 0.5 ? 0.08 * working : (twilightView ? -0.12 : 0.02);
        }
        }
      }
      const sit = (sitBase && !walkingMove && !nh && !p.verandaHouseId && !p.indoorHouseId) || nightSeated;
      if (paused) {
        legL = legR = bob = 0;
        pitch = 0.02;
        if (p.pauseYaw !== undefined) yaw = angleLerp(p.yaw || 0, p.pauseYaw, Math.min(1, dt * 4));
        if (p.mode === 'circle') {
          armL = 0.18 + Math.sin(elapsed * 3 + p.phase) * 0.12;
          armR = 0.28 - Math.sin(elapsed * 3 + p.phase) * 0.12;
        } else {
          const fidget = Math.sin(elapsed * 1.8 + p.phase);
          armL = 0.09 + fidget * 0.05;
          armR = 0.14 - fidget * 0.07;
        }
      }
      if (p.delivery && !p.shelter) {
        const trip = p.delivery;
        const returning = trip.phase === 'back';
        const tx = returning ? trip.x : trip.tx, tz = returning ? trip.z : trip.tz;
        const dx = tx - p.x, dz = tz - p.z, distance = Math.hypot(dx, dz);
        const step = p.greetT > 0 || lifeClock < p.ackUntil || trip.phase === 'wait' ? 0 : Math.min(distance, p.speed * dt);
        x = p.x + (distance ? dx / distance * step : 0); z = p.z + (distance ? dz / distance * step : 0);
        if (step) yaw = Math.atan2(dx, dz);
        p.activity = trip.phase === 'wait' ? 'rest' : 'travel';
        if (distance <= step + 0.001) {
          if (returning) { p.delivery = null; errandArrived = true; }
          else if (trip.phase === 'out') { trip.phase = 'wait'; trip.waitUntil = lifeClock + 2.4; }
        }
        if (trip.phase === 'wait' && lifeClock >= trip.waitUntil) trip.phase = 'back';
      }
      let shelteredIdle = false;
      if (p.mode !== 'talk') p.rainChatting = false;
      if (p.shelter) {
        const sh = p.shelter;
        const isIndoorShelter = sh.target && sh.target.houseIdx !== undefined && Boolean(hi);
        if (isIndoorShelter) {
          const isVerandaShelter = Boolean(sh.target.veranda);
          if (!precip) {
            if (sh.phase === 'in-room' || sh.phase === 'to-spot') sh.phase = isVerandaShelter ? 'exit-outer' : 'exit-portal';
            else if (sh.phase === 'to-portal') sh.phase = 'exit-outer';
            else if (sh.phase === 'to-outer') sh.phase = 'back';
          } else {
            if (sh.phase === 'back') sh.phase = 'to-outer';
            else if (sh.phase === 'exit-outer') sh.phase = isVerandaShelter ? 'to-spot' : 'to-portal';
            else if (sh.phase === 'exit-portal') sh.phase = 'to-spot';
          }
          const spd = (sh.phase === 'back' || !precip)
            ? Math.max(0.85, p.speed || 0.88)
            : Math.max(1.45, (p.speed || 0.88) * 1.55);
          let dest = sh;
          if (sh.phase === 'to-outer' || sh.phase === 'exit-outer') dest = sh.target.outer;
          else if (sh.phase === 'to-portal' || sh.phase === 'exit-portal') dest = sh.target.portal;
          else if (sh.phase === 'to-spot' || sh.phase === 'in-room') dest = sh.target;
          if (sh.phase === 'to-portal' || sh.phase === 'to-spot' || sh.phase === 'exit-portal' || sh.phase === 'exit-outer') {
            p.indoorDoorTransit = true;
            if (!isVerandaShelter) hi.ensureDoorOpenForVillager?.(sh.target.houseIdx, px, pz);
          }
          const dx = dest.x - p.x, dz = dest.z - p.z, distance = Math.hypot(dx, dz);
          const step = p.greetT <= 0 ? Math.min(distance, dt * spd) : 0;
          x = p.x + (distance ? dx / distance * step : 0);
          z = p.z + (distance ? dz / distance * step : 0);
          if (sh.phase === 'to-outer' && distance <= 0.34) {
            if (isVerandaShelter) {
              sh.phase = 'to-spot';
            } else {
              hi.ensureDoorOpenForVillager?.(sh.target.houseIdx, px, pz);
              sh.phase = 'to-portal';
            }
          } else if (sh.phase === 'to-portal' && distance <= 0.24) {
            sh.phase = 'to-spot';
          } else if (sh.phase === 'to-spot' && distance <= 0.20) {
            sh.phase = 'in-room';
          } else if (sh.phase === 'exit-portal' && distance <= 0.24) {
            sh.phase = 'exit-outer';
          } else if (sh.phase === 'exit-outer' && distance <= 0.32) {
            p.indoorHouseId = null;
            p.indoorHouseName = '';
            p.indoorMode = null;
            p.verandaHouseId = null;
            p.verandaHouseName = '';
            p.verandaMode = null;
            sh.phase = 'back';
          }
          if (sh.phase === 'in-room' && distance <= 0.22) {
            shelteredIdle = true;
            legL = legR = 0;
            const weatherMode = (context.snowIntensity || 0) > 0.25 ? 'snow' : 'rain';
            if (isVerandaShelter) {
              p.indoorHouseId = null;
              p.indoorHouseName = '';
              p.indoorMode = null;
              p.verandaHouseId = sh.target.houseId;
              p.verandaHouseName = sh.target.houseName;
              p.verandaMode = weatherMode;
            } else {
              p.verandaHouseId = null;
              p.verandaHouseName = '';
              p.verandaMode = null;
              p.indoorHouseId = sh.target.houseId;
              p.indoorHouseName = sh.target.houseName;
              p.indoorMode = weatherMode;
            }
            let peer = null, peerD = isVerandaShelter ? 4.2 : 3.2;
            for (let k = 0; k < n; k++) {
              if (k === i) continue;
              const o = list[k];
              const sameSpot = isVerandaShelter
                ? (o && o.verandaHouseId === p.verandaHouseId)
                : (o && o.indoorHouseId === p.indoorHouseId);
              if (!sameSpot || o.x === undefined || o.z === undefined) continue;
              const od = Math.hypot(o.x - x, o.z - z);
              if (od > 0.12 && od < peerD) { peer = o; peerD = od; }
            }
            const rw = elapsed * 1.35 + p.phase;
            if (peer && !isNight) {
              p.rainChatting = true;
              const toPeer = Math.atan2(peer.x - x, peer.z - z);
              yaw = angleLerp(sh.target.spot?.yaw ?? toPeer, toPeer, isVerandaShelter ? 0.45 : 0.72);
              const turnTalk = Math.sin(elapsed * 0.85 + i * 1.7) > -0.15;
              p.speaking = p.greetT <= 0 && turnTalk;
              p.activity = turnTalk ? 'talk' : 'listen';
              armR = turnTalk ? -0.34 - Math.sin(rw * 1.5) * 0.15 : -0.14;
              armL = p.basket ? -0.08 : -0.14;
              pitch = 0.03 + Math.sin(rw * 0.8) * 0.014;
              bob = Math.sin(rw * 0.9) * 0.008;
              headTargetYaw = Math.sin(rw * 0.7) * 0.15;
              headTargetPitch = turnTalk ? Math.sin(rw * 1.4) * 0.04 : 0.02;
            } else {
              yaw = sh.target.spot?.yaw ?? sh.target.outYaw ?? yaw;
              armR = -0.20 - Math.max(0, Math.sin(rw * 0.85)) * 0.10;
              armL = p.basket ? -0.06 : -0.14;
              pitch = 0.04;
              bob = Math.sin(rw * 0.7) * 0.006;
              headTargetYaw = Math.sin(rw * 0.5) * 0.22;
              headTargetPitch = -0.04 + Math.sin(rw * 0.75) * 0.04;
            }
          } else if (distance > 0.02 && step > 0) {
            yaw = Math.atan2(dx, dz);
          } else {
            legL = legR = armL = armR = bob = pitch = 0;
          }
          if (sh.phase === 'back' && distance <= step + 0.001) {
            p.shelter = null;
            p.indoorHouseId = null;
            p.indoorHouseName = '';
            p.indoorMode = null;
            p.verandaHouseId = null;
            p.verandaHouseName = '';
            p.verandaMode = null;
            errandArrived = true;
          }
        } else {
          if (!precip) sh.phase = 'back';
          else if (sh.phase === 'back') sh.phase = 'out';
          const dest = sh.phase === 'back' ? sh : sh.target;
          const dx = dest.x - p.x, dz = dest.z - p.z, distance = Math.hypot(dx, dz);
          const shSpd = (sh.phase === 'back' || !precip) ? p.speed : Math.max(1.4, p.speed * 1.45);
          const step = p.greetT <= 0 ? Math.min(distance, dt * shSpd) : 0;
          x = p.x + (distance ? dx / distance * step : 0);
          z = p.z + (distance ? dz / distance * step : 0);
          if (distance > 0.02 && step > 0) {
            yaw = Math.atan2(dx, dz);
          } else if (sh.phase === 'out') {
            shelteredIdle = true;
            legL = legR = 0;
            // 檐下避雨交谈与望雨：邻人同避一檐时侧身闲话，独处时抬眼望檐溜轻拂衣袖
            let peer = null, peerD = 3.8;
            for (let k = 0; k < n; k++) {
              if (k === i) continue;
              const o = list[k];
              if (o.x === undefined || o.z === undefined) continue;
              const od = Math.hypot(o.x - x, o.z - z);
              if (od > 0.12 && od < peerD) { peer = o; peerD = od; }
            }
            const rw = elapsed * 1.45 + p.phase;
            if (peer && !isNight) {
              p.rainChatting = true;
              const toPeer = Math.atan2(peer.x - x, peer.z - z);
              const outYaw = sh.target.outYaw ?? toPeer;
              yaw = angleLerp(outYaw, toPeer, 0.72);
              const turnTalk = Math.sin(elapsed * 0.85 + i * 1.7) > -0.15;
              p.speaking = p.greetT <= 0 && turnTalk;
              p.activity = turnTalk ? 'talk' : 'listen';
              armR = turnTalk ? -0.38 - Math.sin(rw * 1.6) * 0.18 : -0.14 + Math.sin(rw * 0.9) * 0.05;
              armL = p.basket ? -0.08 : (turnTalk ? -0.18 - Math.cos(rw * 1.3) * 0.10 : -0.10);
              pitch = 0.035 + Math.sin(rw * 0.8) * 0.015;
              bob = Math.sin(rw * 0.95) * 0.010;
              headTargetYaw = Math.sin(rw * 0.75) * 0.16;
              headTargetPitch = turnTalk ? Math.sin(rw * 1.5) * 0.04 : (-0.06 + Math.max(0, Math.sin(rw * 1.9)) * 0.07);
            } else {
              yaw = sh.target.outYaw ?? yaw;
              armR = -0.24 - Math.max(0, Math.sin(rw * 0.9)) * 0.16;
              armL = p.basket ? -0.06 : -0.10 + Math.cos(rw * 0.7) * 0.05;
              pitch = 0.02;
              bob = Math.sin(rw * 0.7) * 0.006;
              headTargetYaw = Math.sin(rw * 0.55) * 0.24;
              headTargetPitch = -0.11 + Math.sin(rw * 0.8) * 0.05;
            }
          } else {
            legL = legR = armL = armR = bob = pitch = 0;
          }
          if (sh.phase === 'back' && distance <= step + 0.001) { p.shelter = null; errandArrived = true; }
        }
      }
      // 胶囊防穿模兜底：移动中的行人与牛畜、动物、玩家及其他行人保持平滑净距，两轮松弛避免二次挤压穿模。
      const canSeparate = p.greetT <= 0 && !sit && !shelteredIdle && !errandArrived && !p.indoorDoorTransit &&
        (p.mode === 'road' || p.mode === 'circle' || walkingMove || Boolean(p.delivery && p.delivery.phase !== 'wait') || Boolean(p.shelter && !shelteredIdle));
      if (canSeparate) {
        const rP = personBodyRadius(p);
        const rTightP = Math.max(0.29 * p.s, rP - 0.01);
        for (let sepPass = 0; sepPass < 2; sepPass++) {
          let sepMoved = false;
          for (let src = 0; src < 2; src++) {
            const arr = src === 0 ? context.animals : context.extraAnimals;
            if (!arr) continue;
            for (let j = 0; j < arr.length; j++) {
              const b = arr[j];
              if (!b || !(Math.abs(b.x - x) <= 3.2 && Math.abs(b.z - z) <= 3.2)) continue;
              if (!isEntityActive(b, true) || b.kind === 'bird') continue;
              const cp = readAnimalCapsule(b);
              capsuleGap(x, z, 0, 0, 0, rP + 0.015, b.x, b.z, b.yaw || 0, cp.rear, cp.front, cp.radius, _gap);
              if (_gap.overlap <= 1e-4) continue;
              if (tryDisplacePerson(x, z, _gap.nx * _gap.overlap, _gap.nz * _gap.overlap, context, _sepPos)) {
                x = _sepPos.x; z = _sepPos.z;
                sepMoved = true;
              }
            }
          }
          if (hasPlayerObstacle(px, pz, p.y, context) && Math.abs(px - x) <= 1.5 && Math.abs(pz - z) <= 1.5) {
            capsuleGap(x, z, 0, 0, 0, rP, px, pz, 0, 0, 0, PLAYER_ENTITY_RADIUS, _gap);
            if (_gap.overlap > 1e-4) {
              if (tryDisplacePerson(x, z, _gap.nx * _gap.overlap, _gap.nz * _gap.overlap, context, _sepPos)) {
                x = _sepPos.x; z = _sepPos.z;
                sepMoved = true;
              }
            }
          }
          for (let j = 0; j < n; j++) {
            if (j === i) continue;
            const q = list[j];
            if (!q || !(Math.abs(q.x - x) <= 1.3 && Math.abs(q.z - z) <= 1.3)) continue;
            if (!isEntityActive(q, false)) continue;
            if (p.socialGroup !== undefined && p.socialGroup === q.socialGroup) continue;
            const rTightQ = Math.max(0.29 * (q.s || 1), personBodyRadius(q) - 0.01);
            capsuleGap(x, z, 0, 0, 0, rTightP, q.x, q.z, 0, 0, 0, rTightQ, _gap);
            if (_gap.overlap <= 1e-4) continue;
            const qAnchored = q.greetT > 0 || q.pauseT > 0 || lifeClock < q.ackUntil || q.mode === 'sit' || q.mode === 'talk' || q.mode === 'work' || Boolean(q.shelter && q.shelter.phase === 'out');
            const share = (qAnchored || j < i) ? 1.0 : 0.65;
            if (tryDisplacePerson(x, z, _gap.nx * (_gap.overlap * share), _gap.nz * (_gap.overlap * share), context, _sepPos)) {
              x = _sepPos.x; z = _sepPos.z;
              sepMoved = true;
            }
          }
          const extraActors = context.extraActors;
          if (extraActors) {
            for (let j = 0; j < extraActors.length; j++) {
              const q = extraActors[j];
              if (!q || !(Math.abs(q.x - x) <= 1.3 && Math.abs(q.z - z) <= 1.3)) continue;
              if (!isEntityActive(q, false) || isAnimalExtra(q)) continue;
              const rTightQ = Math.max(0.27 * (q.s || q.scale || 1), personBodyRadius(q) - 0.01);
              capsuleGap(x, z, 0, 0, 0, rTightP, q.x, q.z, 0, 0, 0, rTightQ, _gap);
              if (_gap.overlap <= 1e-4) continue;
              if (tryDisplacePerson(x, z, _gap.nx * _gap.overlap, _gap.nz * _gap.overlap, context, _sepPos)) {
                x = _sepPos.x; z = _sepPos.z;
                sepMoved = true;
              }
            }
          }
          if (!sepMoved) break;
        }
        if (hasParamAnchor) {
          p.avoidX = x - paramAnchorX;
          p.avoidZ = z - paramAnchorZ;
        }
        if (p.poseReady && !paused && lifeClock >= p.ackUntil && Math.hypot(p.avoidX, p.avoidZ) > 0.06) {
          const mdx = x - p.x, mdz = z - p.z;
          if (Math.hypot(mdx, mdz) > 0.002) {
            yaw = angleLerp(yaw, Math.atan2(mdx, mdz), 0.72);
          }
        }
      }
      // 以实际位移推进步态：停下、问候和檐下等待不再原地踏步。
      let gaitWave = 0;
      if ((p.mode === 'road' || p.mode === 'circle' || walkingMove) && !nightSeated) {
        const distance = p.poseReady ? Math.hypot(x - p.x, z - p.z) : 0;
        const speed = dt > 0 ? distance / dt : 0;
        const nomSpeed = p.speed || 0.75;
        const moving = p.greetT > 0 || paused || lifeClock < p.ackUntil ? 0 : Math.min(1, speed / Math.max(0.1, nomSpeed));
        p.motion += (moving - p.motion) * (1 - Math.exp(-8 * dt));
        if (moving === 0 && p.motion < 1e-7) p.motion = 0;
        p.gait += Math.min(distance, Math.max(0, dt) * nomSpeed * 2) * (p.role === 'child' ? 6.5 : 5.4) / p.s;
        const wave = Math.sin(p.gait);
        gaitWave = wave;
        const reach = (p.role === 'child' ? 0.28 : p.basket ? 0.19 : 0.25) * p.motion;
        legL = wave * reach; legR = -legL;
        const swingL = Math.max(0, Math.cos(p.gait));
        const swingR = Math.max(0, -Math.cos(p.gait));
        footLiftL = swingL * 0.066 * p.motion;
        footLiftR = swingR * 0.066 * p.motion;
        kneeFlexL = (swingL * 0.145 + Math.max(0, -wave) * 0.032) * p.motion;
        kneeFlexR = (swingR * 0.145 + Math.max(0, wave) * 0.032) * p.motion;
        // 手臂自然滞后于步频 ~0.22 rad，前摆微屈肘、肩胯反向扭转与重心轻移
        const armWave = Math.sin(p.gait - 0.22);
        const gaitArmL = -armWave * (p.role === 'child' ? 0.42 : 0.26) * p.motion;
        const gaitArmR = -gaitArmL;
        const gaitBob = (0.5 - 0.5 * Math.cos(p.gait * 2 - 0.35)) * (p.role === 'child' ? 0.018 : 0.013) * p.motion;
        const gaitTwist = -wave * (p.role === 'child' ? 0.13 : 0.105) * p.motion;
        const gaitRoll = Math.cos(p.gait) * (p.role === 'child' ? 0.044 : 0.032) * p.motion;
        const gaitElbowL = 0.038 + Math.max(0, -armWave) * 0.042 * p.motion;
        const gaitElbowR = 0.038 + Math.max(0, armWave) * 0.042 * p.motion;
        const idleBreath = Math.sin(elapsed * 1.45 + p.phase) * 0.006 * (1 - p.motion);
        if (shelteredIdle) {
          armL = armL * (1 - p.motion) + (p.basket ? gaitArmL * 0.25 : gaitArmL);
          armR = armR * (1 - p.motion) + gaitArmR;
          bob = bob * (1 - p.motion) + gaitBob;
          pitch = pitch * (1 - p.motion) + pitch * p.motion;
          torsoTwist = torsoTwist * (1 - p.motion) + gaitTwist;
          torsoRoll = torsoRoll * (1 - p.motion) + gaitRoll;
          elbowFlexL = elbowFlexL * (1 - p.motion) + (p.basket ? 0.068 : gaitElbowL);
          elbowFlexR = elbowFlexR * (1 - p.motion) + gaitElbowR;
        } else {
          armL = p.basket ? gaitArmL * 0.25 : gaitArmL;
          armR = gaitArmR - ((p.peerNodEnv || 0) > 0.02 ? 0.26 * p.peerNodEnv : 0);
          bob = gaitBob + idleBreath;
          pitch = pitch * p.motion + 0.015 * (1 - p.motion);
          torsoTwist = gaitTwist;
          torsoRoll = gaitRoll + Math.sin(elapsed * 0.7 + p.phase) * 0.016 * (1 - p.motion);
          elbowFlexL = p.basket ? 0.068 : gaitElbowL;
          elbowFlexR = gaitElbowR + ((p.peerNodEnv || 0) > 0.02 ? 0.038 * p.peerNodEnv : 0);
        }
      }
      if (p.basket) rollL = -0.24; // 提篮手略向外张，让篮沿离开衣摆。
      const noticeCfg = cfg.notice;
      let noticeTarget = 0;
      if (noticeCfg && px !== undefined && (p.mode === 'talk' || sit) && (!enabled || p.attention === 'player')) {
        const nd = Math.hypot(px - x, pz - z);
        if (nd < noticeCfg.range) {
          const w = (noticeCfg.range - nd) / (noticeCfg.range - noticeCfg.inner);
          noticeTarget = Math.min(1, Math.max(0, w)) * noticeCfg.weight;
        }
      }
      p.noticeK += (noticeTarget - p.noticeK) * Math.min(1, dt * (noticeCfg ? noticeCfg.speed : 3));
      if (p.noticeK > 0.001 && noticeCfg && px !== undefined) {
        let dyaw = Math.atan2(px - x, pz - z) - yaw;
        while (dyaw > Math.PI) dyaw -= Math.PI * 2;
        while (dyaw < -Math.PI) dyaw += Math.PI * 2;
        dyaw = Math.max(-noticeCfg.maxYaw, Math.min(noticeCfg.maxYaw, dyaw));
        yaw = angleLerp(yaw, yaw + dyaw, p.noticeK);
      }
      if (enabled && p.greetT <= 0 && p.attention === 'animal') {
        yaw = angleLerp(yaw, p.attentionYaw, Math.min(1, dt * 3));
        armR = -0.25; rollR = 0.45;
      }
      if (enabled && p.greetT <= 0 && lifeClock < p.ackUntil) {
        yaw = angleLerp(yaw, p.attentionYaw, Math.min(1, dt * 4));
        pitch = 0.10;
        armR = -0.68;
        rollR = -0.34;
        if (!p.basket) { armL = -0.64; rollL = 0.34; }
      }
      if (sit) {
        kneeFlexL = 0.165;
        kneeFlexR = 0.165;
      }
      if (greetK > 0.001) {
        // 秦汉拱手揖礼：双手拢于胸前相抱，微躬颔首致意；童子作欢快小揖。
        yaw = angleLerp(yaw, p.greetYaw, greetK);
        legL *= 1 - greetK;
        legR *= 1 - greetK;
        bob *= 1 - greetK;
        torsoTwist *= 1 - greetK;
        torsoRoll *= 1 - greetK;
        elbowFlexL = elbowFlexL * (1 - greetK) + (p.basket ? 0.068 : 0.088) * greetK;
        elbowFlexR = elbowFlexR * (1 - greetK) + 0.090 * greetK;
        if (p.role === 'elder') {
          const bow = sit ? 0.22 : 0.28;
          pitch = pitch * (1 - greetK) + bow * greetK;
          armL = armL * (1 - greetK) - 0.88 * greetK;
          armR = armR * (1 - greetK) - 0.90 * greetK;
          rollL = rollL * (1 - greetK) + 0.42 * greetK;
          rollR = rollR * (1 - greetK) - 0.42 * greetK;
        } else if (p.role === 'child') {
          const joy = Math.sin(elapsed * 5.2 + p.phase) * 0.08;
          pitch = pitch * (1 - greetK) + (0.22 + Math.max(0, joy) * 0.6) * greetK;
          armL = armL * (1 - greetK) + (-0.92 + joy) * greetK;
          armR = armR * (1 - greetK) + (-0.95 + joy) * greetK;
          rollL = rollL * (1 - greetK) + 0.44 * greetK;
          rollR = rollR * (1 - greetK) - 0.44 * greetK;
        } else {
          const bow = p.female ? 0.20 : 0.24;
          pitch = pitch * (1 - greetK) + bow * greetK;
          armL = armL * (1 - greetK) + (p.basket ? -0.12 : -0.92) * greetK;
          armR = armR * (1 - greetK) - 0.95 * greetK;
          rollL = rollL * (1 - greetK) + (p.basket ? -0.24 : 0.43) * greetK;
          rollR = rollR * (1 - greetK) - 0.43 * greetK;
        }
      }
      // 只有朝向做阻尼，不改路线、交互坐标与碰撞；穿过 ±PI 也走最短转角。
      if (p.poseReady) {
        const turn = Math.atan2(Math.sin(yaw - p.yaw), Math.cos(yaw - p.yaw));
        const limit = 4.5 * Math.max(0, dt);
        yaw = p.yaw + Math.max(-limit, Math.min(limit, turn * (1 - Math.exp(-(sit ? 3.5 : 5.5) * dt))));
      }
      if (px !== undefined && !p.shelter && p.greetT <= 0 && !raining) {
        const pDist = Math.hypot(px - x, pz - z);
        if (pDist < 4.8 && pDist > 0.1) {
          let relP = Math.atan2(px - x, pz - z) - yaw;
          while (relP > Math.PI) relP -= Math.PI * 2;
          while (relP < -Math.PI) relP += Math.PI * 2;
          const glanceW = Math.max(0, Math.min(1, (4.8 - pDist) / 2.2));
          if (Math.abs(relP) < 1.35) {
            headTargetYaw = headTargetYaw * (1 - glanceW) + Math.max(-0.55, Math.min(0.55, relP)) * glanceW;
          }
        }
      } else if (p.greetT > 0) {
        headTargetYaw = 0;
        headTargetPitch = p.role === 'elder' ? 0.14 : p.role === 'child' ? 0.10 + Math.sin(elapsed * 5.2 + p.phase) * 0.04 : 0.12;
        headTargetRoll = 0;
      }
      // 姿态平滑阻尼：行/停/揖礼/劳作/闲话切换丝滑自然，膝屈跟进干脆零滞后
      const poseLerp = p.poseReady ? (1 - Math.exp(-9.5 * Math.max(0, dt))) : 1;
      const limbFlexLerp = p.poseReady ? (1 - Math.exp(-18.0 * Math.max(0, dt))) : 1;
      const headLerp = p.poseReady ? (1 - Math.exp(-5.5 * Math.max(0, dt))) : 1;
      p.headYaw += (headTargetYaw - p.headYaw) * headLerp;
      p.headPitch += (headTargetPitch - p.headPitch) * headLerp;
      p.headRoll += (headTargetRoll - p.headRoll) * headLerp;
      p.curPitch += (pitch - p.curPitch) * poseLerp;
      p.curArmL += (armL - p.curArmL) * poseLerp;
      p.curArmR += (armR - p.curArmR) * poseLerp;
      p.curRollL += (rollL - p.curRollL) * poseLerp;
      p.curRollR += (rollR - p.curRollR) * poseLerp;
      p.curBob += (bob - p.curBob) * poseLerp;
      p.curTorsoTwist += (torsoTwist - p.curTorsoTwist) * poseLerp;
      p.curTorsoRoll += (torsoRoll - p.curTorsoRoll) * poseLerp;
      p.curKneeL += (kneeFlexL - p.curKneeL) * limbFlexLerp;
      p.curKneeR += (kneeFlexR - p.curKneeR) * limbFlexLerp;
      p.curElbowL += (elbowFlexL - p.curElbowL) * limbFlexLerp;
      p.curElbowR += (elbowFlexR - p.curElbowR) * limbFlexLerp;

      const sPitch = p.curPitch;
      const sArmL = p.curArmL;
      const sArmR = p.curArmR;
      const sRollL = p.curRollL;
      const sRollR = p.curRollR;
      const sBob = p.curBob;
      const torsoYaw = yaw + p.curTorsoTwist;
      const sTorsoRoll = p.curTorsoRoll;
      const headYawAbs = yaw + p.curTorsoTwist * 0.45 + p.headYaw;
      const headPitchAbs = sPitch * 0.45 + p.headPitch;
      const headRollAbs = -sTorsoRoll * 0.40 + p.headRoll;
      const s = p.s, isElder = p.role === 'elder', isChild = p.role === 'child', isFemale = !!p.female;
      let gy;
      if (p._gx === x && p._gz === z && Number.isFinite(p._gy)) {
        gy = p._gy;
      } else {
        gy = groundAt(x, z);
        p._gx = x; p._gz = z; p._gy = gy;
      }
      const distPlayerSq = hasPlayerPos ? (px - x) * (px - x) + (pz - z) * (pz - z) : 0;
      const skipVisual = groupHidden || (
        !needsVisualSync && p.poseReady && hasPlayerPos &&
        distPlayerSq > 62 * 62 && p.greetT <= 0 && ((visualTick + i) & 1) === 1
      );
      let headY = gy + 1.45 * s;
      if (!skipVisual) {
        const bodyWidth = isChild ? 1.10 : isElder ? 1.06 : p.role === 'worker' ? 1.08 : p.basket ? 0.95 : isFemale ? 0.94 : 1;
        const bodyHeight = isChild ? 0.90 : isElder ? 0.95 : 1;
        const armScale = s * (isChild ? 0.90 : isElder ? 0.94 : 1);
        const headScale = s * (isChild ? 1.15 : isElder ? 1.03 : isFemale ? 0.98 : 1);
        const hipY = gy + (sit ? 0.46 : isChild ? 0.68 : 0.748) * s + sBob;
        const centerY = hipY + 0.285 * s * bodyHeight;
        const hipOff = 0.092 * s * bodyWidth;
        const cy = Math.cos(yaw), sy = Math.sin(yaw);
        const axX = cy, axZ = -sy;
        // 精确复用衣身变换矩阵提取双肩与颈项锚点，在扭转/侧倾/前俯叠加下肩窝仍严丝合缝零误差。
        _dummy.position.set(x, centerY, z);
        _dummy.rotation.set(sPitch, torsoYaw, sTorsoRoll, 'YXZ');
        _dummy.scale.set(s * bodyWidth, s * bodyHeight, s);
        _dummy.updateMatrix();
        _torsoMat.copy(_dummy.matrix);
        torsoMesh.setMatrixAt(i, _torsoMat);
        trimMesh.setMatrixAt(i, _torsoMat);
        _shL.set(-0.188, 0.150, 0).applyMatrix4(_torsoMat);
        _shR.set(0.188, 0.150, 0).applyMatrix4(_torsoMat);
        _hdP.set(0, 0.420, 0).applyMatrix4(_torsoMat);
        headY = _hdP.y;
        const head = isElder ? elderMesh : isChild ? childMesh : isFemale ? femaleMesh : headMesh;
        setPart(head, p.headIndex, _hdP.x, _hdP.y, _hdP.z, headYawAbs, headPitchAbs, headScale, headScale, headScale, headRollAbs);
        if (p.hatIndex >= 0) setPart(hatMesh, p.hatIndex, _hdP.x, _hdP.y, _hdP.z, headYawAbs, headPitchAbs, headScale, headScale, headScale, headRollAbs);
        const armPitchL = sArmL + sPitch * 0.3, armPitchR = sArmR + sPitch * 0.3;
        const armRollL = sRollL - 0.08 + sTorsoRoll * 0.35;
        const armRollR = sRollR + 0.08 + sTorsoRoll * 0.35;
        setPart(armLMesh, i, _shL.x, _shL.y, _shL.z, torsoYaw, armPitchL, s, armScale, s, armRollL);
        setPart(armRMesh, i, _shR.x, _shR.y, _shR.z, torsoYaw, armPitchR, s, armScale, s, armRollR);
        setPart(cuffMesh, i * 2, _shL.x, _shL.y, _shL.z, torsoYaw, armPitchL, s, armScale, s, armRollL);
        setPart(cuffMesh, i * 2 + 1, _shR.x, _shR.y, _shR.z, torsoYaw, armPitchR, s, armScale, s, armRollR);
        handAt(i * 2, _shL.x, _shL.y, _shL.z, torsoYaw, armPitchL, armRollL, 0.525 * armScale / s, s);
        handAt(i * 2 + 1, _shR.x, _shR.y, _shR.z, torsoYaw, armPitchR, armRollR, 0.525 * armScale / s, s);

        // 写入逐实例柔性关节与衣摆风动属性（零新增 draw call）
        const hemStride = gaitWave * p.motion * (sit ? 0 : 1);
        const hemSway = Math.sin(elapsed * 1.6 + p.phase) * (0.28 + 0.72 * p.motion);
        torsoFlex.setXY(i, hemStride, hemSway);
        trimFlex.setXY(i, hemStride, hemSway);
        armLFlex.setXY(i, p.curElbowL, -p.curElbowL * 0.28);
        armRFlex.setXY(i, p.curElbowR, p.curElbowR * 0.28);
        cuffFlex.setXY(i * 2, p.curElbowL, -p.curElbowL * 0.28);
        cuffFlex.setXY(i * 2 + 1, p.curElbowR, p.curElbowR * 0.28);
        legLFlex.setXY(i, p.curKneeL, -p.curKneeL * 0.08);
        legRFlex.setXY(i, p.curKneeR, p.curKneeR * 0.08);

        const detailedFoot = !hasPlayerPos || distPlayerSq <= 32 * 32;
        for (let side = 0; side < 2; side++) {
          const sign = side ? 1 : -1;
          const forward = (sit ? 0.31 : side ? legR : legL) * s;
          const hx = x + axX * hipOff * sign, hz = z + axZ * hipOff * sign;
          const fx = hx + sy * forward, fz = hz + cy * forward;
          const lift = (side ? footLiftR : footLiftL) * s;
          let gMid = gy, gToe = gy, gHeel = gy;
          if (detailedFoot) {
            gMid = groundAt(fx, fz);
            gToe = groundAt(fx + sy * 0.11 * s, fz + cy * 0.11 * s);
            gHeel = groundAt(fx - sy * 0.07 * s, fz - cy * 0.07 * s);
          }
          const slopePitch = detailedFoot ? Math.max(-0.18, Math.min(0.18, -Math.atan2(gToe - gHeel, 0.18 * s))) : 0;
          const swingFootPitch = lift > 0.002 * s ? (side ? -gaitWave : gaitWave) * 0.12 * p.motion : 0;
          const shoePitch = Math.max(-0.22, Math.min(0.22, slopePitch - lift * 0.85 + swingFootPitch));
          const sinSP = Math.sin(shoePitch), cosSP = Math.cos(shoePitch);
          const reqToe = gToe + 0.11 * s * sinSP;
          const reqHeel = gHeel - 0.07 * s * sinSP;
          // 鞋底局部最低点 -0.012，踝口 +0.052；鞋随坡度贴地微仰，腿的末端准确锁合旋转后踝口。
          const baseG = hasWalkSurface ? Math.max(gMid, reqToe, reqHeel) : gMid;
          const footY = baseG + (hasWalkSurface ? 0.014 : 0.0135) * s + lift;
          const ankleFwd = forward + 0.052 * s * sinSP;
          const ankleY = footY + 0.052 * s * cosSP;
          const drop = Math.max(0.08 * s, hipY - ankleY);
          const legPitch = -Math.atan2(ankleFwd, drop);
          const legLength = Math.hypot(ankleFwd, drop);
          setPart(side ? legRMesh : legLMesh, i, hx, hipY, hz, yaw, legPitch, s, legLength, s);
          setPart(shoeMesh, i * 2 + side, fx, footY, fz, yaw, shoePitch, s, s, s);
        }
        if (p.basket) {
          // 提梁最高点在篮局部 -0.067，直接跟随左手，不再悬在肩旁。
          handMesh.getMatrixAt(i * 2, _dummy.matrix);
          const e = _dummy.matrix.elements;
          setPart(basketMesh, p.bi, e[12], e[13] + 0.067 * s, e[14], yaw, 0, s, s, s);
        }
        if (sitBase && p.si !== undefined) {
          const sitOutside = sit && !p.indoorHouseId && !p.verandaHouseId;
          const seatX = sitOutside ? x : (p.homeSpotX ?? x);
          const seatZ = sitOutside ? z : (p.homeSpotZ ?? z);
          const seatYaw = sitOutside ? yaw : (p.baseYaw || 0);
          const stX = seatX - Math.sin(seatYaw) * 0.04 * s;
          const stZ = seatZ - Math.cos(seatYaw) * 0.04 * s;
          let stY;
          if (p._stX === stX && p._stZ === stZ && Number.isFinite(p._stY)) {
            stY = p._stY;
          } else {
            stY = groundAt(stX, stZ);
            p._stX = stX; p._stZ = stZ; p._stY = stY;
          }
          setPart(stoolMesh, p.si, stX, stY, stZ, seatYaw, 0, s, s, s);
          if (stX < stMinX) stMinX = stX; if (stX > stMaxX) stMaxX = stX;
          if (stY < stMinY) stMinY = stY; if (stY > stMaxY) stMaxY = stY;
          if (stZ < stMinZ) stMinZ = stZ; if (stZ > stMaxZ) stMaxZ = stZ;
        }
      }
      p.poseReady = true;
      p.x = x; p.y = gy; p.z = z; p.yaw = yaw;
      if (x < allMinX) allMinX = x; if (x > allMaxX) allMaxX = x;
      if (gy < allMinY) allMinY = gy; if (gy > allMaxY) allMaxY = gy;
      if (z < allMinZ) allMinZ = z; if (z > allMaxZ) allMaxZ = z;
      if (isElder) {
        if (x < elMinX) elMinX = x; if (x > elMaxX) elMaxX = x;
        if (gy < elMinY) elMinY = gy; if (gy > elMaxY) elMaxY = gy;
        if (z < elMinZ) elMinZ = z; if (z > elMaxZ) elMaxZ = z;
      } else if (isChild) {
        if (x < chMinX) chMinX = x; if (x > chMaxX) chMaxX = x;
        if (gy < chMinY) chMinY = gy; if (gy > chMaxY) chMaxY = gy;
        if (z < chMinZ) chMinZ = z; if (z > chMaxZ) chMaxZ = z;
      } else if (isFemale) {
        if (x < feMinX) feMinX = x; if (x > feMaxX) feMaxX = x;
        if (gy < feMinY) feMinY = gy; if (gy > feMaxY) feMaxY = gy;
        if (z < feMinZ) feMinZ = z; if (z > feMaxZ) feMaxZ = z;
      } else {
        if (x < adMinX) adMinX = x; if (x > adMaxX) adMaxX = x;
        if (gy < adMinY) adMinY = gy; if (gy > adMaxY) adMaxY = gy;
        if (z < adMinZ) adMinZ = z; if (z > adMaxZ) adMaxZ = z;
      }
      if (p.hatIndex >= 0) {
        if (x < haMinX) haMinX = x; if (x > haMaxX) haMaxX = x;
        if (headY < haMinY) haMinY = headY; if (headY > haMaxY) haMaxY = headY;
        if (z < haMinZ) haMinZ = z; if (z > haMaxZ) haMaxZ = z;
      }
      if (p.basket) {
        if (x < baMinX) baMinX = x; if (x > baMaxX) baMaxX = x;
        if (gy < baMinY) baMinY = gy; if (gy > baMaxY) baMaxY = gy;
        if (z < baMinZ) baMinZ = z; if (z > baMaxZ) baMaxZ = z;
      }
    }
    if (allMinX <= allMaxX) {
      const acx = (allMinX + allMaxX) * 0.5, acy = (allMinY + allMaxY) * 0.5 + 0.9, acz = (allMinZ + allMaxZ) * 0.5;
      const arad = Math.hypot(allMaxX - allMinX, allMaxY - allMinY, allMaxZ - allMinZ) * 0.5 + 2.4;
      for (const m of [torsoMesh, trimMesh, armLMesh, armRMesh, cuffMesh, handMesh, legLMesh, legRMesh, shoeMesh]) {
        m.boundingSphere.center.set(acx, acy, acz);
        m.boundingSphere.radius = arad;
      }
    }
    if (adMinX <= adMaxX) {
      headMesh.boundingSphere.center.set((adMinX + adMaxX) * 0.5, (adMinY + adMaxY) * 0.5 + 1.1, (adMinZ + adMaxZ) * 0.5);
      headMesh.boundingSphere.radius = Math.hypot(adMaxX - adMinX, adMaxY - adMinY, adMaxZ - adMinZ) * 0.5 + 1.8;
    }
    if (feMinX <= feMaxX) {
      femaleMesh.boundingSphere.center.set((feMinX + feMaxX) * 0.5, (feMinY + feMaxY) * 0.5 + 1.1, (feMinZ + feMaxZ) * 0.5);
      femaleMesh.boundingSphere.radius = Math.hypot(feMaxX - feMinX, feMaxY - feMinY, feMaxZ - feMinZ) * 0.5 + 1.8;
    }
    if (elMinX <= elMaxX) {
      elderMesh.boundingSphere.center.set((elMinX + elMaxX) * 0.5, (elMinY + elMaxY) * 0.5 + 1.1, (elMinZ + elMaxZ) * 0.5);
      elderMesh.boundingSphere.radius = Math.hypot(elMaxX - elMinX, elMaxY - elMinY, elMaxZ - elMinZ) * 0.5 + 1.8;
    }
    if (chMinX <= chMaxX) {
      childMesh.boundingSphere.center.set((chMinX + chMaxX) * 0.5, (chMinY + chMaxY) * 0.5 + 0.9, (chMinZ + chMaxZ) * 0.5);
      childMesh.boundingSphere.radius = Math.hypot(chMaxX - chMinX, chMaxY - chMinY, chMaxZ - chMinZ) * 0.5 + 1.6;
    }
    if (haMinX <= haMaxX) {
      hatMesh.boundingSphere.center.set((haMinX + haMaxX) * 0.5, (haMinY + haMaxY) * 0.5, (haMinZ + haMaxZ) * 0.5);
      hatMesh.boundingSphere.radius = Math.hypot(haMaxX - haMinX, haMaxY - haMinY, haMaxZ - haMinZ) * 0.5 + 1.5;
    }
    if (baMinX <= baMaxX) {
      basketMesh.boundingSphere.center.set((baMinX + baMaxX) * 0.5, (baMinY + baMaxY) * 0.5 + 0.9, (baMinZ + baMaxZ) * 0.5);
      basketMesh.boundingSphere.radius = Math.hypot(baMaxX - baMinX, baMaxY - baMinY, baMaxZ - baMinZ) * 0.5 + 1.6;
    }
    if (stMinX <= stMaxX) {
      stoolMesh.boundingSphere.center.set((stMinX + stMaxX) * 0.5, (stMinY + stMaxY) * 0.5 + 0.3, (stMinZ + stMaxZ) * 0.5);
      stoolMesh.boundingSphere.radius = Math.hypot(stMaxX - stMinX, stMaxY - stMinY, stMaxZ - stMinZ) * 0.5 + 1.2;
    }
    initializedPoses = true;
    if (groupHidden) return;
    needsVisualSync = false;
    for (const mesh of group.children) {
      if (mesh.count > 0) {
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
    for (let k = 0; k < flexAttrs.length; k++) flexAttrs[k].needsUpdate = true;
  }
  update(0.016, 0);
  return { group, update, greet, count: n, list, setRain(on) { raining = !!on; } };
}
