import * as THREE from 'three';
import { roughRockGeometry } from './rock.js';
import { sampleBankPatch } from './riverbank.js';
import { chainProgramCacheKey } from '../systems/shader-cache-key.js';

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 弧叶柔草：每片叶由 3 段（入土窄根鞘 → 下段叶鞘 → 宽拱叶腰 → 垂弯叶尖，共 5 枚三角面）拼成喷泉弧线，
// 根部带温润腐殖暗影，向叶尖渐变为透亮新绿，告别僵硬双三角纸刺感。
function tuftGeometry(blades, seed, shape) {
  const rnd = mulberry32(seed);
  const pos = [];
  const col = [];
  const tips = [];
  const wR = shape.width;
  const hR = shape.height;
  const lR = shape.lean;
  const shR = shape.shade;
  const cRoot = (shape.base ?? 0.5) * 0.80;
  const cWaist = shape.waist ?? 0.85;
  const cSheath = cRoot + (cWaist - cRoot) * 0.50;
  const cTip = (shape.tip ?? 1.0) * 1.04;

  for (let b = 0; b < blades; b++) {
    const a = (b / blades) * Math.PI * 2 + (rnd() - 0.5) * 0.9;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const h = hR[0] + rnd() * (hR[1] - hR[0]);
    const wb = wR[0] + rnd() * (wR[1] - wR[0]);
    const lean = lR[0] + rnd() * (lR[1] - lR[0]);
    const bend = shape.bend * (0.6 + rnd() * 0.8);
    const ao = rnd() * Math.PI * 2;
    const ar = Math.sqrt(rnd()) * shape.rootRadius;
    const ox = Math.cos(ao) * ar;
    const oz = Math.sin(ao) * ar;
    const shade = shR[0] + rnd() * (shR[1] - shR[0]);

    // (s 侧向, f 前倾, y 高度, c 明度, u 根→尖渐变)
    const put = (s, f, y, c, u) => {
      pos.push(-sa * s + ca * f + ox, y, ca * s + sa * f + oz);
      const v = c * shade;
      const rTone = 1.02 - 0.02 * u;
      const gTone = 0.96 + 0.035 * u;
      const bTone = 0.82 + 0.10 * u;
      col.push(v * rTone, v * gTone, v * bTone);
      tips.push(u === 1 ? 1 : 0);
    };

    const rl = [-wb * 0.26, 0, -0.015];
    const rr = [wb * 0.26, 0, -0.015];
    const sl = [-wb * 0.78, lean * 0.23, h * 0.35];
    const sr = [wb * 0.78, lean * 0.25, h * 0.35];
    const wl = [-wb, lean * 0.60 + bend * 0.32, h * 0.69];
    const wr = [wb, lean * 0.64 + bend * 0.32, h * 0.69];
    const tip = [0, lean + bend, h * (0.94 - Math.min(0.14, bend * 0.22))];

    // 第 1 段（2 三角）：入土根鞘 → 下段叶鞘
    put(rl[0], rl[1], rl[2], cRoot, 0.0);
    put(rr[0], rr[1], rr[2], cRoot, 0.0);
    put(sr[0], sr[1], sr[2], cSheath, 0.34);
    put(rl[0], rl[1], rl[2], cRoot, 0.0);
    put(sr[0], sr[1], sr[2], cSheath, 0.34);
    put(sl[0], sl[1], sl[2], cSheath, 0.34);

    // 第 2 段（2 三角）：下段叶鞘 → 宽拱叶腰
    put(sl[0], sl[1], sl[2], cSheath, 0.34);
    put(sr[0], sr[1], sr[2], cSheath, 0.34);
    put(wr[0], wr[1], wr[2], cWaist, 0.68);
    put(sl[0], sl[1], sl[2], cSheath, 0.34);
    put(wr[0], wr[1], wr[2], cWaist, 0.68);
    put(wl[0], wl[1], wl[2], cWaist, 0.68);

    // 第 3 段（1 三角）：宽拱叶腰 → 垂弯收尖
    put(wl[0], wl[1], wl[2], cWaist, 0.68);
    put(wr[0], wr[1], wr[2], cWaist, 0.68);
    put(tip[0], tip[1], tip[2], cTip, 1.0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aTip', new THREE.Float32BufferAttribute(tips, 1));
  g.computeVertexNormals();
  return g;
}

// 花：细茎 + 两片交叉的小瓣
function flowerGeometry(kind, seed) {
  const rnd = mulberry32(seed);
  const pos = [];
  if (kind === 'stem') {
    const w = 0.016;
    const lean = (rnd() - 0.5) * 0.18;
    const h = 0.86 + rnd() * 0.2;
    const v = [[-w, 0], [w, 0], [w * 0.7 + lean, h], [-w * 0.7 + lean, h]];
    const idx = [0, 1, 2, 0, 2, 3];
    for (let k = 0; k < idx.length; k++) {
      const p = v[idx[k]];
      pos.push(p[0], p[1], 0);
    }
  } else {
    const w = 0.085;
    const y0 = 0.93;
    // 两片交叉的竖直花瓣
    const quads = [
      [[-w, y0 - w, 0], [w, y0 - w, 0], [w, y0 + w, 0], [-w, y0 + w, 0]],
      [[0, y0 - w, -w], [0, y0 - w, w], [0, y0 + w, w], [0, y0 + w, -w]]
    ];
    for (let q = 0; q < 2; q++) {
      const v = quads[q];
      const idx = [0, 1, 2, 0, 2, 3];
      for (let k = 0; k < idx.length; k++) {
        const p = v[idx[k]];
        pos.push(p[0], p[1], p[2]);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

const _pgTc = new THREE.Color();
const _pgTone = new THREE.Color();
/**
 * 重算 ground-patch 顶点色：边缘（权重 0）恒等于地形网格「当前」色，中心才按权重向当季色调晕染。
 * 物候换季重着色地形后调用，地贴边缘仍与地面逐像素同色，不留多边形硬边。
 * terrainLike: { field, meshColorAt(x, z, out) }；palette: { summer: [Color×3], autumn: [Color×4], snowShade: Color }
 */
export function refreshGroundPatchColors(geometry, terrainLike, seasonId = 'spring', palette = {}) {
  const pd = geometry?.userData?.groundPatch;
  const colAttr = geometry?.attributes?.color;
  const posAttr = geometry?.attributes?.position;
  if (!pd || !colAttr || !posAttr) return false;
  const dst = colAttr.array;
  const pos = posAttr.array;
  const n = dst.length / 3;
  const sampler = typeof terrainLike?.meshColorAt === 'function' ? terrainLike.meshColorAt : null;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  for (let i = 0; i < n; i++) {
    const o = i * 3;
    if (!sampler) {
      dst[o] = pd.fallback[o]; dst[o + 1] = pd.fallback[o + 1]; dst[o + 2] = pd.fallback[o + 2];
      continue;
    }
    const tc = sampler(pos[o], pos[o + 2], _pgTc);
    const w = pd.weights[i];
    if (w <= 0) { dst[o] = tc.r; dst[o + 1] = tc.g; dst[o + 2] = tc.b; continue; }
    let gain = 1;
    if (seasonId === 'winter') {
      if (!palette.snowShade) { dst[o] = tc.r; dst[o + 1] = tc.g; dst[o + 2] = tc.b; continue; }
      _pgTone.copy(palette.snowShade);
      gain = 0.3;
    } else if (seasonId === 'summer' || seasonId === 'autumn') {
      const pal = seasonId === 'summer' ? palette.summer : palette.autumn;
      const grass = pd.grass[i];
      if (!pal || grass <= 0.001) { dst[o] = tc.r; dst[o + 1] = tc.g; dst[o + 2] = tc.b; continue; }
      const w1 = 0.5 + 0.5 * Math.sin(pos[o] * 0.06 + pos[o + 2] * 0.05);
      const detail = clamp(pd.lum[i] / 0.34, 0.72, 1.32);
      if (seasonId === 'summer') {
        _pgTone.copy(pal[0]).lerp(pal[2], w1);
      } else {
        const idx = Math.min(pal.length - 1, Math.floor(pd.phase[i] * pal.length));
        _pgTone.copy(pal[idx]).lerp(pal[pal.length - 1], w1 * 0.55);
      }
      _pgTone.r = clamp(_pgTone.r * detail, 0, 1);
      _pgTone.g = clamp(_pgTone.g * detail, 0, 1);
      _pgTone.b = clamp(_pgTone.b * detail, 0, 1);
      gain = 0.9 * grass;
    } else {
      _pgTone.setRGB(pd.tones[o], pd.tones[o + 1], pd.tones[o + 2]);
    }
    const k = w * gain;
    dst[o] = tc.r + (_pgTone.r - tc.r) * k;
    dst[o + 1] = tc.g + (_pgTone.g - tc.g) * k;
    dst[o + 2] = tc.b + (_pgTone.b - tc.b) * k;
  }
  colAttr.needsUpdate = true;
  return true;
}

// 草簇、野花与碎石：填住脚下的空地，是「芳草鲜美」最省的一笔
export function createScatter(cfg, field, reject, road, approach, shore) {
  const rand = mulberry32(60123);
  const group = new THREE.Group();
  group.name = 'scatter';
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const hasColorAt = typeof field?.colorAt === 'function';
  const ok = function (x, z, kind) {
    return !(reject && reject(x, z, kind));
  };

  // ---- 沿路取样：近景草与野花贴着主路和屋前长 ----
  const segs = [];
  let roadLen = 0;
  if (road && road.points && road.points.length > 1) {
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const L = Math.hypot(dx, dz);
      segs.push({ ax: a[0], az: a[1], dx: dx / L, dz: dz / L, L: L, s0: roadLen });
      roadLen += L;
    }
  }
  function alongRoad(spread, sideBias) {
    if (!segs.length) return null;
    let s = rand() * roadLen;
    let sg = segs[0];
    for (let i = 0; i < segs.length; i++) {
      if (s >= segs[i].s0 && s <= segs[i].s0 + segs[i].L) {
        sg = segs[i];
        break;
      }
    }
    const t = s - sg.s0;
    const px = sg.ax + sg.dx * t;
    const pz = sg.az + sg.dz * t;
    const side = sideBias || (rand() < 0.5 ? -1 : 1);
    const off = 0.55 + Math.sqrt(rand()) * spread;
    return { x: px - sg.dz * off * side, z: pz + sg.dx * off * side };
  }

  const tuftCfg = cfg.tuft;

  // ---- 0. 坡脚水墨苔痕润泽带：顺等高线皴擦拉长；边缘取地形网格当前色/法线/纸纹，中心才向色调晕染 ----
  const patchCfg = cfg.patch;
  if (patchCfg && patchCfg.count > 0) {
    const patchBrushRand = mulberry32(60129);
    const pa = patchCfg.area || tuftCfg.area;
    const base = new THREE.Color(patchCfg.base || '#8FB055');
    const c0 = new THREE.Color(patchCfg.color);
    const c1 = new THREE.Color(patchCfg.color2);
    const n2 = 10;
    const PATCH_LIFT = 0.026;   // 地贴离地高度（米）
    const PATCH_CLEAR = 0.006;  // 贴合检验：每个扇形三角的采样点上，地贴须高出地面这么多
    const PATCH_WASH = 0.36;    // 中心晕染权重（边缘恒为 0）
    const sampleMeshY = typeof field?.sampleMesh === 'function'
      ? (x, z) => field.sampleMesh(x, z)
      : (x, z) => field.sample(x, z);
    const meshColorAt = typeof field?.meshColorAt === 'function' ? field.meshColorAt : null;
    const normalAt = typeof field?.normalAt === 'function' ? field.normalAt : null;
    const uvAt = typeof field?.uvAt === 'function' ? field.uvAt : null;
    const paperMap = field?.paperMap || null;
    const clamp01 = (v) => Math.min(1, Math.max(0, v));
    const pPos = [];
    const pNor = [];
    const pUv = [];
    const pW = [];
    const pTone = [];
    const pGrass = [];
    const pLum = [];
    const pPhase = [];
    const pFallback = [];
    const tc = new THREE.Color();
    const tn = new THREE.Vector3();
    const tuv = new THREE.Vector2();
    const ringPts = [];
    const ringY = [];
    let made = 0;
    let g0 = 0;
    let shrunk = 0;
    let dropped = 0;
    while (made < patchCfg.count && g0 < patchCfg.count * 25) {
      g0++;
      const x = pa[0] + rand() * (pa[2] - pa[0]);
      const z = pa[1] + rand() * (pa[3] - pa[1]);
      if (!ok(x, z, 'patch')) continue;
      made++;
      let r = patchCfg.scale[0] + rand() * (patchCfg.scale[1] - patchCfg.scale[0]);
      const rot = rand() * Math.PI * 2;
      const tone = c0.clone().lerp(c1, rand());
      const edge = tone.clone().lerp(base, 0.55);
      // 环半径系数：前 7 个仍走主随机序列（后续草/花/石的落点保持不变），其余走专用序列
      const rr = [];
      for (let k = 0; k < 7; k++) rr.push(0.6 + rand() * 0.55);
      while (rr.length < n2) rr.push(0.6 + patchBrushRand() * 0.55);

      // 顺应地形等高线切向或平畴微风流向拉长成披麻水墨带（不额外消耗主 rand 序列）
      const gx = field.sample(x + 1.6, z) - field.sample(x - 1.6);
      const gz = field.sample(x, z + 1.6) - field.sample(x, z - 1.6);
      const gLen = Math.hypot(gx, gz);
      const flowAng = gLen > 0.05
        ? Math.atan2(gx, -gz) + (patchBrushRand() - 0.5) * 0.42
        : Math.sin(x * 0.024 + z * 0.019) * 1.15 + (patchBrushRand() - 0.5) * 0.68;
      const stretchAlong = 2.15 + patchBrushRand() * 0.85;
      const stretchAcross = 0.46 + patchBrushRand() * 0.22;
      const curveArchBase = (patchBrushRand() - 0.5) * 0.34;
      const phase = patchBrushRand();
      const cf = Math.cos(flowAng);
      const sf = Math.sin(flowAng);
      const yC = sampleMeshY(x, z) + PATCH_LIFT;

      const buildRing = (rad) => {
        ringPts.length = 0;
        ringY.length = 0;
        for (let k = 0; k < n2; k++) {
          const a = rot + (k / n2) * Math.PI * 2;
          const u = Math.cos(a) * rr[k] * rad * stretchAlong;
          const uNorm = u / Math.max(0.1, rad * stretchAlong);
          const v = Math.sin(a) * rr[k] * rad * stretchAcross + curveArchBase * rad * (1 - uNorm * uNorm);
          const wx = x + u * cf - v * sf;
          const wz = z + u * sf + v * cf;
          ringPts.push([wx, wz]);
          ringY.push(sampleMeshY(wx, wz) + PATCH_LIFT);
        }
      };
      // 贴合检验：环上顶点都在可撒范围内，且每个扇形三角（重心 + 三边中点）地贴都不陷入地面
      const fits = () => {
        for (let k = 0; k < n2; k++) {
          const p0 = ringPts[k];
          const p1 = ringPts[(k + 1) % n2];
          if (!ok(p0[0], p0[1], 'patch')) return false;
          const y0 = ringY[k];
          const y1 = ringY[(k + 1) % n2];
          for (let q = 0; q < 4; q++) {
            const wC = q === 0 ? 1 / 3 : (q === 3 ? 0 : 0.5);
            const w0 = q === 0 ? 1 / 3 : (q === 2 ? 0 : 0.5);
            const w1 = 1 - wC - w0;
            const sx = x * wC + p0[0] * w0 + p1[0] * w1;
            const sz = z * wC + p0[1] * w0 + p1[1] * w1;
            const sy = yC * wC + y0 * w0 + y1 * w1;
            if (sy - sampleMeshY(sx, sz) < PATCH_CLEAR) return false;
          }
        }
        return true;
      };
      let fit = false;
      let attempt = 0;
      for (; attempt < 5; attempt++) {
        buildRing(r);
        if (fits()) { fit = true; break; }
        r *= 0.74;
      }
      if (!fit) { dropped++; continue; }
      if (attempt > 0) shrunk++;

      for (let k = 0; k < n2; k++) {
        const p0 = ringPts[k];
        const p1 = ringPts[(k + 1) % n2];
        const y0 = ringY[k];
        const y1 = ringY[(k + 1) % n2];
        // 顺时针（自上而下看）发面：正面朝上，配合真实法线走 FrontSide
        pPos.push(x, yC, z, p1[0], y1, p1[1], p0[0], y0, p0[1]);
        pW.push(PATCH_WASH, 0, 0);
        pFallback.push(tone.r, tone.g, tone.b, edge.r, edge.g, edge.b, edge.r, edge.g, edge.b);
        pPhase.push(phase, phase, phase);
        for (let q = 0; q < 3; q++) {
          const vx = q === 0 ? x : (q === 1 ? p1[0] : p0[0]);
          const vz = q === 0 ? z : (q === 1 ? p1[1] : p0[1]);
          pTone.push(tone.r, tone.g, tone.b);
          if (meshColorAt) {
            meshColorAt(vx, vz, tc);
            pLum.push(0.2126 * tc.r + 0.7152 * tc.g + 0.0722 * tc.b);
            pGrass.push(clamp01((tc.g - tc.r - 0.015) * 9));
          } else {
            pLum.push(0.34);
            pGrass.push(1);
          }
          if (normalAt) {
            normalAt(vx, vz, tn);
            pNor.push(tn.x, tn.y, tn.z);
          }
          if (uvAt) {
            uvAt(vx, vz, tuv);
            pUv.push(tuv.x, tuv.y);
          }
        }
      }
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
    pg.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pPos.length), 3));
    if (pNor.length) pg.setAttribute('normal', new THREE.Float32BufferAttribute(pNor, 3));
    else pg.computeVertexNormals();
    if (pUv.length) pg.setAttribute('uv', new THREE.Float32BufferAttribute(pUv, 2));
    pg.userData.groundPatch = {
      weights: new Float32Array(pW),
      tones: new Float32Array(pTone),
      grass: new Float32Array(pGrass),
      lum: new Float32Array(pLum),
      phase: new Float32Array(pPhase),
      fallback: new Float32Array(pFallback),
      stats: { candidates: made, shrunk, dropped, triangles: pPos.length / 9 }
    };
    refreshGroundPatchColors(pg, { field, meshColorAt }, 'spring');
    const pm = new THREE.Mesh(pg, new THREE.MeshLambertMaterial({
      vertexColors: true,
      map: paperMap,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    }));
    pm.name = 'ground-patch';
    group.add(pm);
  }

  // ---- 1. 远草：成簇撒，密处密、疏处疏，比均匀撒更像草地 ----
  const area = tuftCfg.area;
  const baseShape = tuftCfg.shape;
  const tuftGeo = tuftGeometry(tuftCfg.blades, 3311, baseShape);
  const tuftMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const cA = new THREE.Color(tuftCfg.color);
  const cB = new THREE.Color(tuftCfg.color2);
  const spots = [];
  const cl = tuftCfg.cluster || [4, 8];
  const clR = tuftCfg.clusterRadius || 1.5;
  let guard = 0;
  while (spots.length < tuftCfg.count && guard < tuftCfg.count * 40) {
    guard++;
    const cx = area[0] + rand() * (area[2] - area[0]);
    const cz = area[1] + rand() * (area[3] - area[1]);
    if (!ok(cx, cz, 'tuft')) continue;
    const n = cl[0] + Math.floor(rand() * (cl[1] - cl[0] + 1));
    for (let i = 0; i < n && spots.length < tuftCfg.count; i++) {
      const a = rand() * Math.PI * 2;
      const rr = Math.sqrt(rand()) * clR;
      const x = cx + Math.cos(a) * rr;
      const z = cz + Math.sin(a) * rr;
      if (!ok(x, z, 'tuft')) continue;
      spots.push({ x: x, z: z, s: tuftCfg.scale[0] + rand() * (tuftCfg.scale[1] - tuftCfg.scale[0]) });
    }
  }
  const tuftMesh = new THREE.InstancedMesh(tuftGeo, tuftMat, spots.length);
  tuftMesh.name = 'grass';
  for (let i = 0; i < spots.length; i++) {
    const s = spots[i];
    dummy.position.set(s.x, field.sample(s.x, s.z) - 0.04, s.z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(s.s, s.s * (0.78 + rand() * 0.5), s.s);
    dummy.updateMatrix();
    tuftMesh.setMatrixAt(i, dummy.matrix);
    col.copy(cA).lerp(cB, rand() * rand());
    if (hasColorAt) {
      const gc = field.colorAt(s.x, s.z);
      if (gc) col.lerp(gc, 0.26);
    }
    tuftMesh.setColorAt(i, col);
  }
  tuftMesh.instanceMatrix.needsUpdate = true;
  if (tuftMesh.instanceColor) tuftMesh.instanceColor.needsUpdate = true;
  tuftMesh.computeBoundingSphere();
  group.add(tuftMesh);

  // ---- 2. 近草：只长在路两侧和屋前，草叶更细更密，凑近才看得出蓬松 ----
  const nearCfg = cfg.near;
  if (nearCfg && segs.length) {
    const nGeo = tuftGeometry(nearCfg.blades, 7711, Object.assign({}, baseShape, nearCfg.shape));
    const nMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const flowerUniforms = {
      uFlowerA: { value: new THREE.Color('#F7F2E2') },
      uFlowerB: { value: new THREE.Color('#E9C46A') },
      uFlowerAmt: { value: 0.9 }
    };
    nMat.userData.flowerUniforms = flowerUniforms;
    // 草尖花点：约一成八草簇在尖上开白/黄小花，逐实例哈希决定，零新增实例与 draw
    nMat.onBeforeCompile = function (shader) {
      shader.uniforms.uFlowerA = flowerUniforms.uFlowerA;
      shader.uniforms.uFlowerB = flowerUniforms.uFlowerB;
      shader.uniforms.uFlowerAmt = flowerUniforms.uFlowerAmt;
      shader.vertexShader = 'attribute float aTip;\nuniform vec3 uFlowerA;\nuniform vec3 uFlowerB;\nvarying float vTip;\nvarying vec3 vFlower;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n' +
        'float fh = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);\n' +
        'vTip = aTip * step(0.82, fh);\n' +
        'vFlower = fh < 0.91 ? uFlowerA : uFlowerB;'
      );
      shader.fragmentShader = 'uniform float uFlowerAmt;\nvarying float vTip;\nvarying vec3 vFlower;\n' + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vFlower, vTip * uFlowerAmt);'
      );
    };
    chainProgramCacheKey(nMat, 'scatter-near-flower-v1');
    const nA = new THREE.Color(nearCfg.color);
    const nB = new THREE.Color(nearCfg.color2);
    const ns = [];
    guard = 0;
    while (ns.length < nearCfg.count && guard < nearCfg.count * 40) {
      guard++;
      const p = alongRoad(nearCfg.spread || 9);
      if (!p || !ok(p.x, p.z, 'near')) continue;
      const n = 3 + Math.floor(rand() * 4);
      for (let i = 0; i < n && ns.length < nearCfg.count; i++) {
        const x = p.x + (rand() - 0.5) * 1.1;
        const z = p.z + (rand() - 0.5) * 1.1;
        if (!ok(x, z, 'near')) continue;
        ns.push({ x: x, z: z, s: nearCfg.scale[0] + rand() * (nearCfg.scale[1] - nearCfg.scale[0]) });
      }
    }
    const nm = new THREE.InstancedMesh(nGeo, nMat, ns.length);
    nm.name = 'grass-near';
    for (let i = 0; i < ns.length; i++) {
      const s = ns[i];
      dummy.position.set(s.x, field.sample(s.x, s.z) - 0.02, s.z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(s.s, s.s * (0.8 + rand() * 0.5), s.s);
      dummy.updateMatrix();
      nm.setMatrixAt(i, dummy.matrix);
      col.copy(nA).lerp(nB, rand() * rand());
      if (hasColorAt) {
        const gc = field.colorAt(s.x, s.z);
        if (gc) col.lerp(gc, 0.26);
      }
      nm.setColorAt(i, col);
    }
    nm.instanceMatrix.needsUpdate = true;
    if (nm.instanceColor) nm.instanceColor.needsUpdate = true;
    nm.computeBoundingSphere();
    group.add(nm);
  }

  // ---- 2b. 洞口外那条走廊：出生点到洞口，是玩的第一段路，不能秃 ----
  const apCfg = cfg.approach;
  if (apCfg && apCfg.count > 0 && approach) {
    const aGeo = tuftGeometry(apCfg.blades, 5511, Object.assign({}, baseShape, apCfg.shape));
    const aMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const aA = new THREE.Color(apCfg.color || tuftCfg.color);
    const aB = new THREE.Color(apCfg.color2 || tuftCfg.color2);
    const as = [];
    let g3 = 0;
    while (as.length < apCfg.count && g3 < apCfg.count * 30) {
      g3++;
      const u = rand();
      const side = rand() < 0.5 ? -1 : 1;
      const off = 0.7 + Math.pow(rand(), 0.75) * apCfg.spread;
      const x = approach.x + approach.dx * (u * approach.len) - approach.dz * off * side;
      const z = approach.z + approach.dz * (u * approach.len) + approach.dx * off * side;
      if (!ok(x, z, 'near')) continue;
      as.push({ x: x, z: z, s: apCfg.scale[0] + rand() * (apCfg.scale[1] - apCfg.scale[0]) });
    }
    const am = new THREE.InstancedMesh(aGeo, aMat, as.length);
    am.name = 'grass-approach';
    for (let i = 0; i < as.length; i++) {
      const s = as[i];
      dummy.position.set(s.x, field.sample(s.x, s.z) - 0.02, s.z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(s.s, s.s * (0.8 + rand() * 0.5), s.s);
      dummy.updateMatrix();
      am.setMatrixAt(i, dummy.matrix);
      col.copy(aA).lerp(aB, rand() * rand());
      if (hasColorAt) {
        const gc = field.colorAt(s.x, s.z);
        if (gc) col.lerp(gc, 0.26);
      }
      am.setColorAt(i, col);
    }
    am.instanceMatrix.needsUpdate = true;
    if (am.instanceColor) am.instanceColor.needsUpdate = true;
    am.computeBoundingSphere();
    group.add(am);
  }

  // ---- 3. 野花：白色与淡黄的小点，成片开在路边 ----
  const fCfg = cfg.flower;
  if (fCfg && fCfg.count > 0 && segs.length) {
    const palette = fCfg.colors.map(function (c) { return new THREE.Color(c); });
    const stemGeo = flowerGeometry('stem', 991);
    const headGeo = flowerGeometry('head', 991);
    const stemMat = new THREE.MeshLambertMaterial({ color: fCfg.stem || '#6F8C46', side: THREE.DoubleSide });
    const headMat = new THREE.MeshLambertMaterial({ color: '#FFFFFF', side: THREE.DoubleSide });
    const fs = [];
    guard = 0;
    while (fs.length < fCfg.count && guard < fCfg.count * 40) {
      guard++;
      const p = alongRoad(fCfg.spread || 12);
      if (!p || !ok(p.x, p.z, 'flower')) continue;
      const n = 4 + Math.floor(rand() * 5);
      for (let i = 0; i < n && fs.length < fCfg.count; i++) {
        const x = p.x + (rand() - 0.5) * 1.8;
        const z = p.z + (rand() - 0.5) * 1.8;
        if (!ok(x, z, 'flower')) continue;
        fs.push({
          x: x, z: z,
          s: fCfg.scale[0] + rand() * (fCfg.scale[1] - fCfg.scale[0]),
          c: palette[Math.floor(rand() * palette.length)]
        });
      }
    }
    const stems = new THREE.InstancedMesh(stemGeo, stemMat, fs.length);
    stems.name = 'flower-stems';
    const heads = new THREE.InstancedMesh(headGeo, headMat, fs.length);
    heads.name = 'flower-heads';
    for (let i = 0; i < fs.length; i++) {
      const s = fs[i];
      const y = field.sample(s.x, s.z) - 0.02;
      dummy.position.set(s.x, y, s.z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(s.s, s.s, s.s);
      dummy.updateMatrix();
      stems.setMatrixAt(i, dummy.matrix);
      heads.setMatrixAt(i, dummy.matrix);
      heads.setColorAt(i, s.c);
    }
    stems.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = true;
    if (heads.instanceColor) heads.instanceColor.needsUpdate = true;
    stems.computeBoundingSphere();
    heads.computeBoundingSphere();
    group.add(stems);
    group.add(heads);
  }

  // ---- 4. 碎石 ----
  const stoneCfg = cfg.stone;
  if (stoneCfg && stoneCfg.count > 0) {
    const sgeo = roughRockGeometry(8123, 0, 0.34);
    const smat = new THREE.MeshLambertMaterial({ flatShading: true });
    const ss = [];
    guard = 0;
    const sa = stoneCfg.area;
    const shoreCount = shore?.curve && shore?.terrainCfg?.shoreline
      ? Math.min(stoneCfg.count, Math.max(0, stoneCfg.shoreCount || 0)) : 0;
    let placedShore = 0, shoreTries = 0;
    while (ss.length < stoneCfg.count && guard < stoneCfg.count * 20) {
      guard++;
      // A custom field may have no suitable shoal: fall back to ordinary stones, not an empty batch.
      const shingle = placedShore < shoreCount && shoreTries++ < shoreCount * 24;
      let x, z;
      if (shingle) {
        const patch = sampleBankPatch(shore.curve, rand, shore.terrainCfg.shoreline.patches);
        const off = 9 + rand() * 8;
        x = patch.x + patch.nx * off;
        z = patch.z + patch.nz * off;
        const h = field.sample(x, z), water = shore.terrainCfg.waterLevel;
        if (z <= shore.terrainCfg.shoreline.startZ || z >= shore.terrainCfg.shoreline.endZ || h < water - 0.12 || h > water + 1.15) continue;
      } else {
        x = sa[0] + rand() * (sa[2] - sa[0]);
        z = sa[1] + rand() * (sa[3] - sa[1]);
      }
      if (!ok(x, z, 'stone')) continue;
      ss.push({ x: x, z: z, r: 0.16 + rand() * 0.34, a: rand() * Math.PI, shingle });
      if (shingle) placedShore++;
    }
    const stones = new THREE.InstancedMesh(sgeo, smat, ss.length);
    stones.name = 'stones';
    const cS = new THREE.Color(stoneCfg.color);
    const cS2 = new THREE.Color(stoneCfg.color2);
    for (let i = 0; i < ss.length; i++) {
      const s = ss[i];
      dummy.position.set(s.x, field.sample(s.x, s.z) + s.r * 0.22, s.z);
      dummy.rotation.set(rand() * 0.6, s.a, rand() * 0.6);
      dummy.scale.set(s.r * (1.1 + rand() * 0.7), s.r * (s.shingle ? 0.28 + rand() * 0.16 : 0.5 + rand() * 0.4), s.r);
      dummy.updateMatrix();
      stones.setMatrixAt(i, dummy.matrix);
      stones.setColorAt(i, col.copy(cS).lerp(cS2, rand()));
    }
    stones.instanceMatrix.needsUpdate = true;
    if (stones.instanceColor) stones.instanceColor.needsUpdate = true;
    stones.computeBoundingSphere();
    group.add(stones);
  }

  return { group: group, count: spots.length };
}

const PRUNE_SCATTER_NAMES = new Set(['grass', 'grass-near', 'grass-approach', 'flower-stems', 'flower-heads', 'stones']);

/**
 * Push instanced grass/flowers/stones underground where later-built bridges or brooks
 * overlap pre-scattered turf, preserving instance counts and invertible matrices.
 */
export function pruneScatterAreas(scatter, areas = {}) {
  const grp = scatter?.group;
  if (!grp) return 0;
  const boxes = Array.isArray(areas.boxes) ? areas.boxes : [];
  const polylines = Array.isArray(areas.polylines) ? areas.polylines : [];
  if (!boxes.length && !polylines.length) return 0;

  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  let pruned = 0;

  function hitsAny(x, z) {
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      const dx = x - b.x;
      const dz = z - b.z;
      const along = dx * b.tx + dz * b.tz;
      const across = dx * b.ux + dz * b.uz;
      if (Math.abs(along) <= b.halfLen && Math.abs(across) <= b.halfWid) return true;
    }
    for (let i = 0; i < polylines.length; i++) {
      const pl = polylines[i];
      const pts = pl.points;
      const pad = pl.pad || 0;
      if (!pts || pts.length < 2) continue;
      for (let k = 0; k < pts.length - 1; k++) {
        const a = pts[k];
        const b = pts[k + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const l2 = dx * dx + dz * dz;
        let t = l2 > 1e-8 ? ((x - a.x) * dx + (z - a.z) * dz) / l2 : 0;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        const px = a.x + dx * t;
        const pz = a.z + dz * t;
        const w = (a.width != null && b.width != null ? a.width + (b.width - a.width) * t : (pl.width || 1.0)) * 0.5 + pad;
        const ex = x - px;
        const ez = z - pz;
        if (ex * ex + ez * ez <= w * w) return true;
      }
    }
    return false;
  }

  grp.traverse(obj => {
    if (!obj.isInstancedMesh || !obj.instanceMatrix || !PRUNE_SCATTER_NAMES.has(obj.name)) return;
    let dirty = false;
    for (let i = 0; i < obj.count; i++) {
      obj.getMatrixAt(i, m);
      p.setFromMatrixPosition(m);
      if (hitsAny(p.x, p.z)) {
        m.elements[13] -= 5.0;
        obj.setMatrixAt(i, m);
        dirty = true;
        pruned++;
      }
    }
    if (dirty) obj.instanceMatrix.needsUpdate = true;
  });

  return pruned;
}
