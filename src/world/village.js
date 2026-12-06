import * as THREE from 'three';
import { foliageGeometry } from './model-geometry.js';
import { buildNaturalRoadRibbon } from './road-geometry.js';
import { chainProgramCacheKey } from '../systems/shader-cache-key.js';
import foliageLod from '../data/foliage-lod.json' with { type: 'json' };

// ---- 小工具：把一堆带色三角塞进一个 BufferGeometry（零外部资源、每类一次 draw call）----
function newBuf() {
  return { pos: [], nor: [], col: [] };
}
function pushTriY(b, ax, az, bx, bz, cx, cz, y, c) {
  b.pos.push(ax, y, az, bx, y, bz, cx, y, cz);
  for (let i = 0; i < 3; i++) {
    b.nor.push(0, 1, 0);
    b.col.push(c.r, c.g, c.b);
  }
}
// 四个角各自带高度的四边形（路面这种要跟着地形起伏的面用它，接缝才不会出台阶）
function pushQuadYv(b, p0, p1, p2, p3, c) {
  b.pos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
  b.pos.push(p0[0], p0[1], p0[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2]);
  for (let i = 0; i < 6; i++) {
    b.nor.push(0, 1, 0);
    b.col.push(c.r, c.g, c.b);
  }
}

// 俯视逆时针的四边形（x0<x1, z0<z1）
function pushQuadY(b, x0, z0, x1, z1, y, c) {
  pushTriY(b, x0, z0, x0, z1, x1, z1, y, c);
  pushTriY(b, x0, z0, x1, z1, x1, z0, y, c);
}
// 任意朝向的四边形（中心 cx,cz，半宽 hw，半长 hd，绕 y 旋转 rot）
function pushQuadRot(b, cx, cz, hw, hd, rot, y, c) {
  const ca = Math.cos(rot);
  const sa = Math.sin(rot);
  const p = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd]
  ];
  const w = [];
  for (let i = 0; i < 4; i++) {
    w.push([cx + p[i][0] * ca + p[i][1] * sa, cz - p[i][0] * sa + p[i][1] * ca]);
  }
  pushTriY(b, w[0][0], w[0][1], w[1][0], w[1][1], w[2][0], w[2][1], y, c);
  pushTriY(b, w[0][0], w[0][1], w[2][0], w[2][1], w[3][0], w[3][1], y, c);
}

function toGeo(b) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  return g;
}

function hash1(n) {
  let h = Math.imul(n | 0, 374761393);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

// 一维平滑噪声，用来给池岸一点不规则的呼吸
function valueNoise1(x) {
  const x0 = Math.floor(x);
  const f = x - x0;
  const u = f * f * (3 - 2 * f);
  const a = hash1(x0);
  const b = hash1(x0 + 1);
  return a + (b - a) * u;
}
function hash2(x, y) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function valueNoise2(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi);
  const b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1);
  const d = hash2(xi + 1, yi + 1);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}


function lcg(seed) {
  let s = seed >>> 0;
  return function () {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// 折线采样器：按弧长取点 + 法向
function polyline(points) {
  const segs = [];
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const ax = points[i][0];
    const az = points[i][1];
    const bx = points[i + 1][0];
    const bz = points[i + 1][1];
    const len = Math.hypot(bx - ax, bz - az) || 1e-6;
    segs.push({ ax, az, dx: (bx - ax) / len, dz: (bz - az) / len, len, start: total });
    total += len;
  }
  return {
    total: total,
    at: function (s) {
      const d = Math.max(0, Math.min(total - 1e-4, s));
      let seg = segs[segs.length - 1];
      for (let i = 0; i < segs.length; i++) {
        if (d < segs[i].start + segs[i].len) { seg = segs[i]; break; }
      }
      const t = d - seg.start;
      return {
        x: seg.ax + seg.dx * t,
        z: seg.az + seg.dz * t,
        nx: -seg.dz,
        nz: seg.dx
      };
    }
  };
}

// Shared organic leaf masses retain instancing; the palette is baked once.
function crownPuffGeometry(seed, shade, color) {
  const g = foliageGeometry(seed, 1, shade);
  const c = g.attributes.color;
  for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * color.r, c.getY(i) * color.g, c.getZ(i) * color.b);
  return g;
}

// ---- 竹丛：若干根带弯的竹竿 + 竿顶几把下垂的竹叶，整丛烘成一块几何 ----
function bambooClumpGeometry(cfg) {
  // 一丛竹子：若干根带弯的竹竿 + 竿上墨绿竹叶。整丛烘成一块几何，一个 draw call 撒进竹林
  const pos = [];
  const nor = [];
  const col = [];
  const cStem = new THREE.Color(cfg.stemColor || '#7C9A54');
  const cLeaf = new THREE.Color(cfg.leafColor || '#5E7C3E');
  const cLeaf2 = cLeaf.clone().offsetHSL(-0.01, 0.06, 0.085);
  const cStemDark = cStem.clone().offsetHSL(0, 0.03, -0.08);
  const rnd = lcg(90210);
  // 保留配置中的竿/叶数量；把宽折片的面数预算让给五棱竿与细竹节。
  const culms = cfg.culms ?? 9;
  const segs = cfg.segs ?? 5;
  const sides = Math.max(5, cfg.sides ?? 3);
  const H = cfg.height ?? 5.2;
  const tmpC = new THREE.Color();
  const cLeafBase = new THREE.Color();
  const cLeafEdge = new THREE.Color();
  const cLeafRidge = new THREE.Color();
  const cLeafTip = new THREE.Color();

  const tri = (ax, ay, az, bx, by, bz, cx, cy, cz, c) => {
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    // 插入阶段暂存，组装后统一计算真实法线，便于阴影及几何回归。
    nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    col.push(c.r, c.g, c.b, c.r, c.g, c.b, c.r, c.g, c.b);
  };

  // 逐顶点上色：叶基暗、叶缘中、叶尖亮，竹叶才有厚度
  const tri3 = (ax, ay, az, bx, by, bz, cx, cy, cz, ca, cb2, cc) => {
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    col.push(ca.r, ca.g, ca.b, cb2.r, cb2.g, cb2.b, cc.r, cc.g, cc.b);
  };

  for (let k = 0; k < culms; k++) {
    const ang = (k / culms) * Math.PI * 2 + rnd() * 0.7;
    const rad = 0.1 + rnd() * 0.85;
    const bx = Math.cos(ang) * rad;
    const bz = Math.sin(ang) * rad;
    const h = H * (0.72 + rnd() * 0.5);
    const lean = (0.08 + rnd() * 0.2) * (rnd() < 0.5 ? -1 : 1);
    const leanAng = ang + (rnd() - 0.5) * 1.2;
    const dx = Math.cos(leanAng) * lean;
    const dz = Math.sin(leanAng) * lean;
    const r0 = 0.062 + rnd() * 0.03;
    const rings = [];
    for (let t = 0; t <= segs; t++) {
      const u = t / segs;
      const y = h * u;
      const cx = bx + dx * u * u * h * 0.45;
      const cz = bz + dz * u * u * h * 0.45;
      const r = r0 * (1 - u * 0.34);
      const ring = [];
      for (let j = 0; j < sides; j++) {
        const a = (j / sides) * Math.PI * 2 + k;
        ring.push([cx + Math.cos(a) * r, y, cz + Math.sin(a) * r]);
      }
      rings.push(ring);
    }
    for (let t = 0; t < segs; t++) {
      // 节间只作轻微明暗变化；节点由后面的窄凸圈表现。
      tmpC.copy(cStem).multiplyScalar(t % 2 === 0 ? 1 : 0.96);
      for (let j = 0; j < sides; j++) {
        const j2 = (j + 1) % sides;
        const a = rings[t][j];
        const b = rings[t][j2];
        const c = rings[t + 1][j2];
        const d = rings[t + 1][j];
        tri(a[0], a[1], a[2], c[0], c[1], c[2], b[0], b[1], b[2], tmpC);
        tri(a[0], a[1], a[2], d[0], d[1], d[2], c[0], c[1], c[2], tmpC);
      }
    }
    // Narrow raised collars read as nodes, not alternating metre-long dark bars.
    for (let t = 1; t < segs; t++) for (let j = 0; j < sides; j++) {
      const j2 = (j + 1) % sides, u = t / segs;
      const cx = bx + dx * u * u * h * 0.45, cz = bz + dz * u * u * h * 0.45;
      const a = rings[t][j], b = rings[t][j2];
      const ax = cx + (a[0] - cx) * 1.12, az = cz + (a[2] - cz) * 1.12;
      const bx2 = cx + (b[0] - cx) * 1.12, bz2 = cz + (b[2] - cz) * 1.12;
      tri(ax, a[1] - 0.012, az, ax, a[1] + 0.014, az, bx2, b[1] + 0.014, bz2, cStemDark);
      tri(ax, a[1] - 0.012, az, bx2, b[1] + 0.014, bz2, bx2, b[1] - 0.012, bz2, cStemDark);
    }
    // 竹叶：只在竿上部几簇，每簇是一把朝外的下垂扇面；
    // 一片叶用两枚细三角，短小披针形，轻折而非宽长折片；
    // 不再从竿中段起均匀放射成「试管刷」。
    const clusters = cfg.clusters ?? 4;
    const blades = cfg.blades ?? 6;
    const leafStart = cfg.leafStart ?? 0.66;
    const leafSpan = cfg.leafSpan ?? 0.3;
    const leafLen = cfg.leafLen ?? [0.42, 0.78];
    const leafWidth = cfg.leafWidth ?? 0.075;
    const leafArch = cfg.leafArch ?? 0.22;
    const leafDroop = cfg.leafDroop ?? 0.85;
    const leafFan = cfg.leafFan ?? 1.5;
    const leafShade = cfg.leafShade ?? [0.86, 1.12];
    for (let q = 0; q < clusters; q++) {
      const cu = leafStart + (clusters === 1 ? 0 : (q / (clusters - 1)) * leafSpan) + (rnd() - 0.5) * 0.03;
      const cy = h * cu;
      const ccx = bx + dx * cu * cu * h * 0.45;
      const ccz = bz + dz * cu * cu * h * 0.45;
      const fanDir = leanAng + (q % 2 ? 0.85 : -0.65) + rnd() * 0.7;
      for (let b2 = 0; b2 < blades; b2++) {
        const a2 = fanDir + (b2 / Math.max(1, blades - 1) - 0.5) * leafFan + (rnd() - 0.5) * 0.2;
        const sx = Math.cos(a2);
        const sz = Math.sin(a2);
        const len = (leafLen[0] + rnd() * (leafLen[1] - leafLen[0])) * 0.62;
        const w = leafWidth * (0.78 + rnd() * 0.45) * 0.58;
        const twig = 0.035 + Math.sin((b2 + 1) / (blades + 1) * Math.PI) * 0.20;
        const ox = ccx + Math.cos(fanDir) * twig;
        const oy = cy + (rnd() - 0.5) * 0.12;
        const oz = ccz + Math.sin(fanDir) * twig;
        // 叶轴：根 → 腰（前伸且上弓） → 尖（继续前伸、明显下垂）
        const mx = ox + sx * len * 0.55;
        const my = oy + len * leafArch;
        const mz = oz + sz * len * 0.55;
        const tx = ox + sx * len;
        // 个字叶簇：同簇叶片分层下垂（确定性，不消耗随机序列，保护实例布局）
        const droop = leafDroop * (0.86 + 0.14 * ((b2 % 3) / 2));
        const ty = oy - len * droop + len * leafArch * 0.3;
        const tz = oz + sz * len;
        const px = -sz * w;
        const pz = sx * w;
        const ridge = w * 0.18;
        // 逐叶明暗：叶基暗、叶缘中、中脉亮、叶尖最亮
        tmpC.copy(rnd() < 0.4 ? cLeaf2 : cLeaf);
        const sh = leafShade[0] + rnd() * (leafShade[1] - leafShade[0]);
        cLeafBase.copy(tmpC).offsetHSL(0, 0, -0.09).multiplyScalar(sh);
        cLeafEdge.copy(tmpC).offsetHSL(0, 0, 0.02).multiplyScalar(sh);
        cLeafRidge.copy(cLeafEdge).offsetHSL(0, 0, 0.06).multiplyScalar(sh);
        cLeafTip.copy(tmpC).offsetHSL(0.006, -0.02, 0.055).multiplyScalar(sh);
        // Two small, gently folded facets instead of four broad folded ribbons.
        tri3(ox, oy, oz, mx + px, my + ridge, mz + pz, tx, ty, tz,
          cLeafBase, cLeafEdge, cLeafTip);
        tri3(ox, oy, oz, tx, ty, tz, mx - px, my - ridge, mz - pz,
          cLeafBase, cLeafTip, cLeafRidge);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

// Hollow, thick-walled Qin-Han rammed-earth & timber cottage shell with genuine
// walk-through front doorway and open see-through window apertures on all 4 walls.
// Three joinery variants share the same footprint and stay strictly inside the
// legacy triangle and outer-bound budgets.
// 11 座主村秦汉屋舍差异化建筑形制：涵盖三间大堂、悬山大作坊、白墙黛瓦书院、
// 歇山茶寮、高脊粮仓、四坡庑殿茅舍与幽篁素轩，兼顾大中小体量节奏与屋顶/墙面辨识度。
const HOUSE_PROFILES = [
  // #0 村口迎客农舍（三间大堂 · 歇山青瓦 · 全宽前廊）
  {
    w: 10.2, h: 3.45, d: 6.4, plinthH: 0.24,
    bodyVariant: 0, wallTint: '#ECE6DA',
    roofStyle: 'xieshan', roofMat: 'slate', ridgeAxis: 'x',
    roofHeight: 2.38, overhang: 0.72,
    roofColor: '#5B646C', roofColorDark: '#424950',
    porchDepth: 1.35, porchRail: true, sideShed: null,
    tileRibLimits: { upper: 4, hip: 4, porch: 6 },
    chimneySide: 1, chimneyScale: 1.05
  },
  // #1 柴门火塘人家（夯土草堂 · 厚茅悬山 · 柴门挑廊）
  {
    w: 8.8, h: 3.20, d: 6.2, plinthH: 0.20,
    bodyVariant: 1, wallTint: '#D2B996',
    roofStyle: 'xuanshan', roofMat: 'thatch', ridgeAxis: 'x',
    roofHeight: 2.22, overhang: 0.65,
    roofColor: '#B19667', roofColorDark: '#8E754C',
    porchDepth: 1.05, porchRail: false, sideShed: null,
    chimneySide: 1, chimneyScale: 1.0
  },
  // #2 渔家网屋（临溪低茅屋 · 四坡庑殿厚茅顶）
  {
    w: 7.2, h: 2.85, d: 5.5, plinthH: 0.18,
    bodyVariant: 1, wallTint: '#BFA98B',
    roofStyle: 'wudian', roofMat: 'thatch', ridgeAxis: 'x',
    roofHeight: 1.80, overhang: 0.68,
    roofColor: '#9C865E', roofColorDark: '#7C6847',
    porchDepth: 0, porchRail: false, sideShed: null,
    chimneySide: -1, chimneyScale: 0.85
  },
  // #3 桑蚕织室（宽窗织坊 · 陶瓦悬山 · 下木上灰）
  {
    w: 9.2, h: 3.28, d: 5.8, plinthH: 0.20,
    bodyVariant: 2, wallTint: '#DFD2BC',
    roofStyle: 'xuanshan', roofMat: 'clay', ridgeAxis: 'x',
    roofHeight: 2.18, overhang: 0.58,
    roofColor: '#8F6A50', roofColorDark: '#70513C',
    porchDepth: 0, porchRail: false, sideShed: null,
    chimneySide: -1, chimneyScale: 0.92
  },
  // #4 桃花酿酒坊（悬山大作坊 · 高脊陶瓦 · 左侧酒棚附檐）
  {
    w: 10.6, h: 3.48, d: 6.8, plinthH: 0.24,
    bodyVariant: 1, wallTint: '#C8A582',
    roofStyle: 'xuanshan', roofMat: 'clay', ridgeAxis: 'x',
    roofHeight: 2.34, overhang: 0.72,
    roofColor: '#865E46', roofColorDark: '#664533',
    porchDepth: 0, porchRail: false,
    sideShed: { side: -1, w: 1.9, d: 4.4, h: 2.32 },
    tileRibLimits: { main: 12 },
    chimneySide: 1, chimneyScale: 1.18
  },
  // #5 桃源简室书斋（白墙黛瓦硬山书院）
  {
    w: 9.4, h: 3.38, d: 6.2, plinthH: 0.24,
    bodyVariant: 0, wallTint: '#F0ECE2',
    roofStyle: 'yingshan', roofMat: 'slate', ridgeAxis: 'x',
    roofHeight: 2.28, overhang: 0.50,
    roofColor: '#4E565E', roofColorDark: '#393F46',
    porchDepth: 0, porchRail: false, sideShed: null,
    chimneySide: -1, chimneyScale: 0.88
  },
  // #6 陶匠茶舍（歇山褐瓦 · 半敞木栏茶廊）
  {
    w: 8.6, h: 3.25, d: 6.0, plinthH: 0.20,
    bodyVariant: 0, wallTint: '#DFCBB2',
    roofStyle: 'xieshan', roofMat: 'clay', ridgeAxis: 'x',
    roofHeight: 2.18, overhang: 0.68,
    roofColor: '#8A6751', roofColorDark: '#6B4E3C',
    porchDepth: 1.20, porchRail: true, sideShed: null,
    tileRibLimits: { hip: 4 },
    chimneySide: 1, chimneyScale: 1.08
  },
  // #7 农具谷室（高脊大粮仓 · 纵脊高坡厚茅 · 右侧农具披檐）
  {
    w: 9.8, h: 3.58, d: 6.6, plinthH: 0.24,
    bodyVariant: 1, wallTint: '#BCA17E',
    roofStyle: 'xuanshan', roofMat: 'thatch', ridgeAxis: 'z',
    roofHeight: 2.36, overhang: 0.66,
    roofColor: '#A1875B', roofColorDark: '#806843',
    porchDepth: 0, porchRail: false,
    sideShed: { side: 1, w: 1.75, d: 4.2, h: 2.36 },
    chimneySide: 1, chimneyScale: 0.95
  },
  // #8 后巷漆木工坊（硬山青瓦 · 下木上灰明间工坊）
  {
    w: 8.9, h: 3.30, d: 5.9, plinthH: 0.20,
    bodyVariant: 2, wallTint: '#D8CFC0',
    roofStyle: 'yingshan', roofMat: 'slate', ridgeAxis: 'x',
    roofHeight: 2.20, overhang: 0.52,
    roofColor: '#565F67', roofColorDark: '#3E454C',
    porchDepth: 0, porchRail: false, sideShed: null,
    chimneySide: 1, chimneyScale: 1.02
  },
  // #9 花香蜜筑（暖金四坡庑殿茅舍 · 浅木护裙）
  {
    w: 7.4, h: 2.95, d: 5.6, plinthH: 0.18,
    bodyVariant: 2, wallTint: '#E4D4AE',
    roofStyle: 'wudian', roofMat: 'thatch', ridgeAxis: 'x',
    roofHeight: 1.90, overhang: 0.62,
    roofColor: '#B89B62', roofColorDark: '#957B48',
    porchDepth: 0, porchRail: false, sideShed: null,
    chimneySide: -1, chimneyScale: 0.86
  },
  // #10 幽篁琴室（歇山黛瓦小轩 · 竹青素白粉墙）
  {
    w: 7.6, h: 3.12, d: 5.4, plinthH: 0.18,
    bodyVariant: 0, wallTint: '#E5EAE0',
    roofStyle: 'xieshan', roofMat: 'slate', ridgeAxis: 'x',
    roofHeight: 2.04, overhang: 0.64,
    roofColor: '#4D575E', roofColorDark: '#374046',
    porchDepth: 0, porchRail: false, sideShed: null,
    chimneySide: 1, chimneyScale: 0.82
  }
];

function wallVariantMetrics(variant = 0) {
  if (variant === 0) {
    // 素灰黛木轩堂：高门宽窗、石青墙裙
    return { doorHalf: 0.088, doorTop: 0.755, fwMin: 0.195, fwMax: 0.385, winY0: 0.415, winY1: 0.705, swHalf: 0.125, bwHalf: 0.082, bwY0: 0.435, bwY1: 0.695 };
  }
  if (variant === 2) {
    // 下木上灰工坊：杉木护裙、超宽四棂采光窗
    return { doorHalf: 0.090, doorTop: 0.740, fwMin: 0.180, fwMax: 0.400, winY0: 0.435, winY1: 0.705, swHalf: 0.145, bwHalf: 0.072, bwY0: 0.450, bwY1: 0.685 };
  }
  // 夯土厚墙农舍：古朴层理土墙、双棂暖窗
  return { doorHalf: 0.094, doorTop: 0.735, fwMin: 0.205, fwMax: 0.375, winY0: 0.435, winY1: 0.695, swHalf: 0.115, bwHalf: 0.062, bwY0: 0.455, bwY1: 0.675 };
}

function wallGeometry(variant = 0) {
  const pos = [], col = [];
  const box = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
  const bp = box.attributes.position;
  const bn = box.attributes.normal;
  const m = wallVariantMetrics(variant);

  const SKIP_PX = 1, SKIP_NX = 2, SKIP_PZ = 4, SKIP_NZ = 8;
  function earthSeg(x0, x1, y0, y1, z0, z1, skip = 0) {
    if (x1 <= x0 || y1 <= y0 || z1 <= z0) return;
    const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5, cz = (z0 + z1) * 0.5;
    const sx = x1 - x0, sy = y1 - y0, sz = z1 - z0;
    for (let f = 0; f < bp.count; f += 6) {
      const nx = bn.getX(f), ny = bn.getY(f), nz = bn.getZ(f);
      // Skip buried bottom/top wall caps and coplanar internal pier butt-joints.
      if (ny < -0.5 && y0 === 0) continue;
      if (ny > 0.5 && y1 === 1) continue;
      if (nx > 0.5 && (skip & SKIP_PX)) continue;
      if (nx < -0.5 && (skip & SKIP_NX)) continue;
      if (nz > 0.5 && (skip & SKIP_PZ)) continue;
      if (nz < -0.5 && (skip & SKIP_NZ)) continue;
      for (let i = f; i < f + 6; i++) {
        const px = cx + bp.getX(i) * sx;
        const py = cy + bp.getY(i) * sy;
        const pz = cz + bp.getZ(i) * sz;
        pos.push(px, py, pz);
        const isInner = Math.abs(px) < 0.472 && Math.abs(pz) < 0.468;
        if (isInner) {
          const strata = Math.sin(py * 20 + variant * 0.6) * 0.012
            + (valueNoise2(px * 3 + pz * 2, py * 6) - 0.5) * 0.024;
          const foot = Math.max(0, 0.18 - py) * 0.34;
          const eave = Math.max(0, py - 0.86) * 0.22;
          const baseTone = 0.94 - foot - eave + strata;
          col.push(baseTone * 1.02, baseTone * 0.985, baseTone * 0.935);
        } else if (variant === 0) {
          // 素灰黛木轩堂：底部石青墙裙（y <= 0.22），上部温润白灰抹墙
          if (py < 0.22) {
            const st = 0.60 + (valueNoise2(px * 6 + pz * 5, py * 12) - 0.5) * 0.04;
            col.push(st * 0.95, st * 0.98, st * 1.01);
          } else {
            const eave = Math.max(0, py - 0.85) * 0.28;
            const grain = (valueNoise2(px * 4 + pz * 3, py * 8) - 0.5) * 0.022;
            const t = 1.00 - eave + grain;
            col.push(t, t * 0.996, t * 0.988);
          }
        } else if (variant === 2) {
          // 下木上灰工坊：下半截竖拼深杉木护墙板（y <= 0.42），上半截清淡粉灰墙
          if (py < 0.42) {
            const plank = Math.sin((px + pz) * 52) * 0.035;
            const t = 0.56 + plank - Math.max(0, 0.14 - py) * 0.32;
            col.push(t * 1.05, t * 0.88, t * 0.68);
          } else {
            const eave = Math.max(0, py - 0.86) * 0.30;
            const grain = (valueNoise2(px * 4 + pz * 3, py * 7) - 0.5) * 0.026;
            const t = 0.97 - eave + grain;
            col.push(t, t * 0.992, t * 0.976);
          }
        } else {
          // 夯土厚墙农舍：明显层理土纹 + 厚实墙脚潮印
          const strata = Math.sin(py * 28 + variant * 0.6) * 0.022
            + (valueNoise2(px * 3.5 + pz * 2.5, py * 8) - 0.5) * 0.04;
          const foot = Math.max(0, 0.22 - py) * 0.72;
          const eave = Math.max(0, py - 0.86) * 0.36;
          const baseTone = 0.96 - foot - eave + strata;
          col.push(baseTone, baseTone * 0.988, baseTone * 0.965);
        }
      }
    }
  }

  function timber(x, y, z, w, h, d, tone, turn = false) {
    const rScale = variant === 0 ? 0.92 : 1.0;
    const gScale = variant === 0 ? 0.90 : 0.94;
    const bScale = variant === 0 ? 0.86 : 0.82;
    for (let i = 0; i < bp.count; i++) {
      const px = bp.getX(i) * w, py = bp.getY(i) * h, pz = bp.getZ(i) * d;
      pos.push(x + (turn ? pz : px), y + py, z + (turn ? -px : pz));
      col.push(tone * rScale, tone * gScale, tone * bScale);
    }
  }

  // Real Qin-Han thick walls (split cleanly around open doorway, twin front windows, side & back windows)
  const tx = 0.036;
  const tz = 0.044;
  const { doorHalf, doorTop, fwMin, fwMax, winY0, winY1, swHalf, bwHalf, bwY0, bwY1 } = m;
  const splitY = variant === 0 ? 0.22 : variant === 2 ? 0.42 : 0;

  function wallPiece(x0, x1, y0, y1, z0, z1, skip = 0) {
    if (splitY > y0 + 0.01 && splitY < y1 - 0.01) {
      earthSeg(x0, x1, y0, splitY, z0, z1, skip);
      earthSeg(x0, x1, splitY, y1, z0, z1, skip);
    } else {
      earthSeg(x0, x1, y0, y1, z0, z1, skip);
    }
  }

  // Front wall (+z)
  const fz0 = 0.5 - tz, fz1 = 0.5;
  wallPiece(-0.5, -fwMax, 0, 1, fz0, fz1);
  wallPiece(-fwMax, -fwMin, 0, winY0, fz0, fz1, SKIP_NX | SKIP_PX);
  wallPiece(-fwMax, -fwMin, winY1, 1, fz0, fz1, SKIP_NX | SKIP_PX);
  wallPiece(-fwMin, -doorHalf, 0, 1, fz0, fz1);
  wallPiece(-doorHalf, doorHalf, doorTop, 1, fz0, fz1, SKIP_NX | SKIP_PX);
  wallPiece(doorHalf, fwMin, 0, 1, fz0, fz1);
  wallPiece(fwMin, fwMax, 0, winY0, fz0, fz1, SKIP_NX | SKIP_PX);
  wallPiece(fwMin, fwMax, winY1, 1, fz0, fz1, SKIP_NX | SKIP_PX);
  wallPiece(fwMax, 0.5, 0, 1, fz0, fz1);

  // Back wall (-z)
  const bz0 = -0.5, bz1 = -0.5 + tz;
  wallPiece(-0.5, -bwHalf, 0, 1, bz0, bz1);
  wallPiece(-bwHalf, bwHalf, 0, bwY0, bz0, bz1, SKIP_NX | SKIP_PX);
  wallPiece(-bwHalf, bwHalf, bwY1, 1, bz0, bz1, SKIP_NX | SKIP_PX);
  wallPiece(bwHalf, 0.5, 0, 1, bz0, bz1);

  // Left & right side walls (±x)
  for (const side of [-1, 1]) {
    const sx0 = side > 0 ? 0.5 - tx : -0.5;
    const sx1 = side > 0 ? 0.5 : -0.5 + tx;
    wallPiece(sx0, sx1, 0, 1, -0.5 + tz, -swHalf, SKIP_NZ);
    wallPiece(sx0, sx1, 0, winY0, -swHalf, swHalf, SKIP_NZ | SKIP_PZ);
    wallPiece(sx0, sx1, winY1, 1, -swHalf, swHalf, SKIP_NZ | SKIP_PZ);
    wallPiece(sx0, sx1, 0, 1, swHalf, 0.5 - tz, SKIP_PZ);
  }

  // Timber frame: corner posts, eave ties, wainscot/dado horizontal rail & split front base sill
  const tDark = variant === 0 ? 0.32 : 0.44;
  const tMid = variant === 0 ? 0.38 : 0.52;
  for (const x of [-0.488, 0.488]) for (const z of [-0.488, 0.488]) timber(x, 0.48, z, 0.024, 0.96, 0.024, tDark);
  timber(0, 0.945, 0.493, 0.99, 0.035, 0.028, tDark);
  timber(0, 0.945, -0.493, 0.99, 0.035, 0.028, tDark);
  timber(0, 0.065, -0.493, 0.99, 0.035, 0.028, tMid);
  for (const side of [-1, 1]) {
    const segW = 0.495 - doorHalf;
    timber(side * (doorHalf + segW * 0.5), 0.065, 0.493, segW, 0.035, 0.028, tMid);
    if (variant === 2) {
      // Horizontal cedar wainscot cap rail separating lower plank siding from upper plaster
      timber(side * (doorHalf + segW * 0.5), 0.422, 0.496, segW, 0.022, 0.024, tDark);
    } else if (variant === 0) {
      // Crisp stone-dado cap trim + central courtyard structural tie posts
      timber(side * (doorHalf + segW * 0.5), 0.222, 0.496, segW, 0.018, 0.020, 0.46);
    }
  }
  if (variant === 2) {
    timber(0, 0.422, -0.496, 0.99, 0.022, 0.024, tDark);
  }

  // Open see-through window frames & vertical Qin-Han mullions (zero opaque backing!)
  const frontW = fwMax - fwMin;
  const frontMidY = (winY0 + winY1) * 0.5;
  const frontH = winY1 - winY0;
  function openWindow(x, z, turn = false) {
    const w = turn ? swHalf * 2 : frontW, y = frontMidY, h = frontH;
    const at = (dx, dy, depth, ww, hh, dd, tone) => timber(x + (turn ? depth * 0.74 : dx), y + dy,
      z + (turn ? -dx : depth), ww, hh, turn ? dd * 0.74 : dd, tone, turn);
    for (const dx of [-w / 2, w / 2]) at(dx, 0, 0.003, 0.012, h + 0.030, 0.024, tDark);
    at(0, h / 2, 0.003, w + 0.024, 0.020, 0.026, tDark);
    at(0, -h / 2, 0.004, w + 0.034, 0.026, 0.026, tMid);
    const bars = variant === 2 ? 4 : variant === 0 ? 3 : 2;
    for (let j = 1; j <= bars; j++) at(-w / 2 + w * j / (bars + 1), 0, -0.004, 0.008, h, 0.012, tMid);
    if (variant === 1) at(0, 0.02, -0.004, w, 0.010, 0.010, tMid);
    if (variant === 0) at(0, h * 0.24, -0.004, w, 0.009, 0.010, tDark);
  }
  const fwCenter = (fwMin + fwMax) * 0.5;
  for (const x of [-fwCenter, fwCenter]) openWindow(x, 0.5);
  for (const side of [-1, 1]) {
    if (side > 0) openWindow(0.5, 0, true);
    else {
      const start = pos.length; openWindow(0.5, 0, true);
      for (let i = start; i < pos.length; i += 3) { pos[i] = -pos[i]; pos[i + 2] = -pos[i + 2]; }
    }
  }
  // Recessed timber doorway frame lining the open portal
  for (const side of [-1, 1]) timber(side * (doorHalf + 0.008), doorTop * 0.5, 0.5 - tz * 0.5 + 0.005, 0.016, doorTop, tz + 0.016, tDark);
  timber(0, doorTop + 0.014, 0.5 - tz * 0.5 + 0.005, doorHalf * 2 + 0.04, 0.032, tz + 0.018, tMid);

  box.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals(); g.computeBoundingBox();
  return g;
}

function roofGeometry() {
  const pos = [];
  function tri(a, b, c) { pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); }
  const A = [-0.5, 0, 0.5], B = [0.5, 0, 0.5], C = [0.5, 0, -0.5], D = [-0.5, 0, -0.5];
  const E = [0, 1, 0.5], F = [0, 1, -0.5];
  // 只留两坡；两端的山墙单独做一个面，用墙色（不然整座屋顶是一块大三角）
  tri(A, E, F); tri(A, F, D);
  tri(B, C, F); tri(B, F, E);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

// ---- 山墙：屋顶两端的三角面（室内山墙由 house-interiors 严丝合缝承接）----
function gableGeometry() {
  const pos = [];
  function tri(a, b, c) { pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); }
  const A = [-0.5, 0, 0.5], B = [0.5, 0, 0.5], C = [0.5, 0, -0.5], D = [-0.5, 0, -0.5];
  const E = [0, 1, 0.5], F = [0, 1, -0.5];
  tri(A, B, E);
  tri(C, D, F);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

// ---- 秦汉农舍砖砌烟囱（阶梯屋面泛水座 + 收分烟道 + 透风烟孔 + 双坡小瓦烟帽，52 面）----
function chimneyGeometry() {
  const pos = [];
  const col = [];
  function quad(a, b, c, d, s) {
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let i = 0; i < 6; i++) col.push(s, s, s);
  }
  function tri(a, b, c, s) {
    pos.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) col.push(s, s, s);
  }
  function frustum(y0, y1, rx0, rz0, rx1, rz1, shadeSide) {
    const b0 = [-rx0, y0, rz0], b1 = [rx0, y0, rz0], b2 = [rx0, y0, -rz0], b3 = [-rx0, y0, -rz0];
    const t0 = [-rx1, y1, rz1], t1 = [rx1, y1, rz1], t2 = [rx1, y1, -rz1], t3 = [-rx1, y1, -rz1];
    quad(b0, b1, t1, t0, shadeSide);
    quad(b1, b2, t2, t1, shadeSide * 0.90);
    quad(b2, b3, t3, t2, shadeSide * 0.86);
    quad(b3, b0, t0, t3, shadeSide * 0.94);
  }
  // 1. 屋面泛水灰泥护座 (y = 0..0.68)
  frustum(0.0, 0.68, 0.62, 0.62, 0.56, 0.56, 0.92);
  // 护座顶阶沿 (接烟身底)
  quad([-0.56, 0.68, 0.56], [0.56, 0.68, 0.56], [0.46, 0.68, 0.46], [-0.46, 0.68, 0.46], 1.04);
  quad([0.56, 0.68, 0.56], [0.56, 0.68, -0.56], [0.46, 0.68, -0.46], [0.46, 0.68, 0.46], 0.98);
  quad([0.56, 0.68, -0.56], [-0.56, 0.68, -0.56], [-0.46, 0.68, -0.46], [0.46, 0.68, -0.46], 0.94);
  quad([-0.56, 0.68, -0.56], [-0.56, 0.68, 0.56], [-0.46, 0.68, 0.46], [-0.46, 0.68, -0.46], 1.00);
  // 2. 微收分灰砖烟道 (y = 0.68..0.92) + 焦黑烟膛底面
  frustum(0.68, 0.92, 0.46, 0.46, 0.42, 0.42, 1.04);
  quad([-0.42, 0.92, 0.42], [0.42, 0.92, 0.42], [0.42, 0.92, -0.42], [-0.42, 0.92, -0.42], 0.34);
  // 3. 烟顶两侧出烟砖柱 (y = 0.92..1.00，前后通透出烟口)
  for (const sx of [-0.33, 0.33]) {
    const x0 = sx - 0.08, x1 = sx + 0.08;
    const z0 = -0.34, z1 = 0.34;
    quad([x0, 0.92, z1], [x1, 0.92, z1], [x1, 1.00, z1], [x0, 1.00, z1], 0.88);
    quad([x1, 0.92, z1], [x1, 0.92, z0], [x1, 1.00, z0], [x1, 1.00, z1], 0.82);
    quad([x1, 0.92, z0], [x0, 0.92, z0], [x0, 1.00, z0], [x1, 1.00, z0], 0.80);
    quad([x0, 0.92, z0], [x0, 0.92, z1], [x0, 1.00, z1], [x0, 1.00, z0], 0.86);
  }
  // 4. 双坡出檐小瓦烟帽 (y = 0.98..1.10)
  const hw = 0.68, hd = 0.62, ey = 0.98, ry = 1.10;
  quad([-hw, ey, hd], [0, ry, hd], [0, ry, -hd], [-hw, ey, -hd], 0.86);
  quad([0, ry, hd], [hw, ey, hd], [hw, ey, -hd], [0, ry, -hd], 0.78);
  quad([-hw, ey, -hd], [0, ry, -hd], [0, ry, hd], [-hw, ey, hd], 0.56);
  quad([0, ry, -hd], [hw, ey, -hd], [hw, ey, hd], [0, ry, hd], 0.54);
  tri([-hw, ey, hd], [hw, ey, hd], [0, ry, hd], 0.74);
  tri([hw, ey, -hd], [-hw, ey, -hd], [0, ry, -hd], 0.70);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  g.computeBoundingBox();
  return g;
}

export function createVillage(cfg, field, pondCfg) {
  const rand = lcg(77213);
  const group = new THREE.Group();
  group.name = 'village';
  const blockers = [];
  const wallBlockers = [];
  const floraBlockers = [];

  // ---------- 阡陌主路 ----------
  const road = polyline(cfg.road.points);
  const rb = newBuf();
  const hw = cfg.road.width * 0.5;
  // 保持与旧路网一致的 rand() 步进次数，确保村舍/竹林/田畴随机数序列零偏移
  for (let i = 0; i < cfg.road.points.length - 1; i++) {
    const a = cfg.road.points[i];
    const b = cfg.road.points[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const cuts = Math.max(1, Math.ceil(len / 0.9));
    for (let s = 0; s < cuts; s++) rand();
  }
  const roadRand = lcg(77214);
  buildNaturalRoadRibbon(cfg.road.points, {
    field,
    halfWidth: hw,
    lift: cfg.road.lift + 0.014,
    sampleStep: 1.10,
    smoothPasses: 2,
    roadColor: cfg.road.color,
    vergeColor: cfg.fields.ridge,
    camber: 0.022,
    vergeWidth: 0.30,
    rutDepth: 0.007,
    scatterPebbles: true,
    pebbleStep: 6,
    rand: roadRand,
    sink: rb
  });
  const roadMesh = new THREE.Mesh(toGeo(rb), new THREE.MeshLambertMaterial({ vertexColors: true }));
  roadMesh.name = 'village-road';
  group.add(roadMesh);

  // 阡陌支路与屋脚暗影的缓冲区（都塞进 road 那条几何里，不额外加 draw call）
  const cPath = new THREE.Color(cfg.road.color).offsetHSL(0, 0.04, -0.06);
  const cPathEdge = cPath.clone().offsetHSL(0, 0.02, -0.07);
  const cLaneStone = new THREE.Color((cfg.spur && cfg.spur.stone) || '#9C968A');
  const cShade = new THREE.Color(cfg.houses.groundShade || '#7E9152');
  const cCurb = new THREE.Color((cfg.spur && cfg.spur.curb) || '#948F81');
  const laneStones = [];
  const xb = newBuf();

  // ---------- 良田 ----------
  const fb = newBuf();
  const cCropA = new THREE.Color(cfg.fields.cropA);
  const cCropB = new THREE.Color(cfg.fields.cropB);
  const cRidge = new THREE.Color(cfg.fields.ridge);
  const paddyRand = lcg(88321);
  const cPaddySoil = new THREE.Color('#5A523F');
  const cMilletSoil = new THREE.Color('#776342');
  const plots = [];
  for (let bi = 0; bi < cfg.fields.blocks.length; bi++) {
    const blk = cfg.fields.blocks[bi];
    const pw = blk.plot[0];
    const ph = blk.plot[1];
    for (let r = 0; r < blk.rows; r++) {
      for (let c = 0; c < blk.cols; c++) {
        const x0 = blk.x + c * (pw + blk.gap);
        const z0 = blk.z - r * (ph + blk.gap);
        const y = field.sample(x0 + pw * 0.5, z0 - ph * 0.5) + cfg.fields.lift;
        const isRicePaddy = (bi + r + c) % 3 !== 0;
        const inset = 0.34;
        // Raised field bund rim (田埂边框) enclosing the submerged soil bed
        const cBund = cRidge.clone().offsetHSL(0, 0, (paddyRand() - 0.5) * 0.04);
        pushQuadY(fb, x0, z0 - ph, x0 + pw, z0, y + 0.014, cBund);
        const bedSoil = isRicePaddy ? cPaddySoil : cMilletSoil;
        const cBed = bedSoil.clone().offsetHSL(0, 0, (paddyRand() - 0.5) * 0.04);
        pushQuadY(fb, x0 + inset, z0 - ph + inset, x0 + pw - inset, z0 - inset, y + 0.022, cBed);
        const crop = (c + r) % 2 === 0 ? cCropA : cCropB;
        const rows = 4;
        const rh = (ph - inset * 2) / rows;
        for (let k = 0; k < rows; k++) {
          const zt = (z0 - inset) - k * rh;
          const cc = crop.clone().offsetHSL(0, 0, (rand() - 0.5) * 0.05);
          const furrowCol = isRicePaddy
            ? cPaddySoil.clone().lerp(cc, 0.42)
            : cc.clone().multiplyScalar(0.88);
          pushQuadY(fb, x0 + inset + 0.14, zt - rh * 0.84, x0 + pw - inset - 0.14, zt - rh * 0.16, y + 0.028, furrowCol);
        }
        plots.push([x0 + pw * 0.5, z0 - ph * 0.5]);
      }
    }
  }
  const fieldMesh = new THREE.Mesh(toGeo(fb), new THREE.MeshLambertMaterial({ vertexColors: true }));
  fieldMesh.name = 'village-fields';
  group.add(fieldMesh);
  // 田块外框（后面撒竹丛时要避开）
  const fieldBlocks = cfg.fields.blocks.map(function (blk) {
    const bw = blk.cols * (blk.plot[0] + blk.gap);
    const bd = blk.rows * (blk.plot[1] + blk.gap);
    return { x: blk.x + bw * 0.5, z: blk.z - bd * 0.5, w: bw, d: bd };
  });

  // ---------- 屋舍 ----------
  const hc = cfg.houses;
  const nMain = hc.count;
  const nb = hc.back ? hc.back.count : 0;
  const n = nMain + nb;
  // Same three instanced draw slots, now three joinery silhouettes and no textures.
  const bodyMeshes = [0, 1, 2].map(variant => new THREE.InstancedMesh(
    wallGeometry(variant), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), n));
  const bodySlots = [0, 0, 0];
  const roofMesh = new THREE.InstancedMesh(
    roofGeometry(),
    new THREE.MeshLambertMaterial({ flatShading: true }),
    n
  );
  roofMesh.name = 'houses-roof';
  const gableMesh = new THREE.InstancedMesh(
    gableGeometry(),
    new THREE.MeshLambertMaterial({ flatShading: true }),
    n
  );
  gableMesh.name = 'houses-gable';
  const doorGeo = new THREE.PlaneGeometry(1, 1);
  doorGeo.translate(0, 0.5, 0);
  const doorMesh = new THREE.InstancedMesh(
    doorGeo,
    new THREE.MeshLambertMaterial({ color: hc.door, side: THREE.DoubleSide }),
    n
  );
  doorMesh.name = 'houses-door';

  const dummy = new THREE.Object3D();
  const cWall = new THREE.Color(hc.wall);
  const cWallDark = new THREE.Color(hc.wallDark);
  const cRoof = new THREE.Color(hc.roof);
  const cRoofDark = new THREE.Color(hc.roofDark);
  const tmp = new THREE.Color();
  const houses = [];
  const houseInfo = [];
  const chimneys = [];
  const chimMat = [];
  // 给舆图留的落点：竹林与桑林按 3D 里的真实位置画，图和景才对得上
  const bambooSpots = [];
  const mulberrySpots = [];

  for (let i = 0; i < n; i++) {
    // 主街一排 + 屋后第二排：第二排退进 24~32 米，长巷连回主路，俯瞰才不是一条线
    let t;
    let side;
    let off;
    if (i < nMain) {
      t = 0.09 + (i / Math.max(1, nMain - 1)) * 0.82;
      side = i % 2 === 0 ? 1 : -1;
      off = hc.offsetRange[0] + rand() * (hc.offsetRange[1] - hc.offsetRange[0]);
    } else {
      const bi = i - nMain;
      const bkc = hc.back;
      t = (bkc.ts && bkc.ts[bi] !== undefined) ? bkc.ts[bi] : 0.2 + (bi / Math.max(1, nb - 1)) * 0.6;
      side = bkc.side !== undefined ? bkc.side : -1;
      off = bkc.offset[0] + rand() * (bkc.offset[1] - bkc.offset[0]);
    }
    const p = road.at(road.total * t);
    const hx = p.x + p.nx * off * side;
    const hz = p.z + p.nz * off * side;
    const gy = field.sample(hx, hz);
    const rot = Math.atan2(-p.nx * side, -p.nz * side);
    // Preserve legacy rand() draw counts so bamboo/mulberry/spurs stay deterministic
    void rand(); void rand(); void rand();
    const rWall = rand();
    const rRoof = rand();
    const rGable = rand();
    const prof = HOUSE_PROFILES[i % HOUSE_PROFILES.length];
    const w = prof.w;
    const bh = prof.h;
    const d = prof.d;
    const roofH = prof.roofHeight;
    const ovh = prof.overhang;
    const isRidgeX = prof.ridgeAxis === 'x';
    const roofRot = isRidgeX ? rot + Math.PI * 0.5 : rot;
    const wm = wallVariantMetrics(prof.bodyVariant);

    dummy.position.set(hx, gy - 0.15, hz);
    dummy.rotation.set(0, rot, 0);
    dummy.scale.set(w, bh, d);
    dummy.updateMatrix();
    const bm = bodyMeshes[prof.bodyVariant % bodyMeshes.length];
    const bs = bodySlots[prof.bodyVariant % bodyMeshes.length]++;
    bm.setMatrixAt(bs, dummy.matrix);
    bm.setColorAt(bs, tmp.set(prof.wallTint).offsetHSL(0, 0, (rWall - 0.5) * 0.025));

    // Keep houses-roof & houses-gable active for craft shader & winter snow, recessed cleanly below curved houses-tiles slopes
    const W = w + ovh * 2;
    const D = d + ovh * 2;
    const baseRoofY = gy + bh - 0.16;
    if (prof.roofStyle === 'wudian') {
      dummy.position.set(hx, baseRoofY + roofH * 0.12, hz);
      dummy.rotation.set(0, roofRot, 0);
      dummy.scale.set(d * 0.48, roofH * 0.62, w * 0.42);
      dummy.updateMatrix();
      roofMesh.setMatrixAt(i, dummy.matrix);
      dummy.position.set(hx, gy - 20, hz);
      dummy.scale.set(0.0001, 0.0001, 0.0001);
      dummy.updateMatrix();
      gableMesh.setMatrixAt(i, dummy.matrix);
    } else if (prof.roofStyle === 'xieshan') {
      dummy.position.set(hx, baseRoofY + roofH * 0.34, hz);
      dummy.rotation.set(0, roofRot, 0);
      dummy.scale.set(d * 0.48, roofH * 0.48, w * 0.52);
      dummy.updateMatrix();
      roofMesh.setMatrixAt(i, dummy.matrix);
      // Iconic xieshan upper triangular plaster gable (山花) recessed neatly under the upper curved slope
      dummy.position.set(hx, baseRoofY + roofH * 0.43, hz);
      dummy.rotation.set(0, roofRot, 0);
      dummy.scale.set(d * 0.56, roofH * 0.50, w * 0.57);
      dummy.updateMatrix();
      gableMesh.setMatrixAt(i, dummy.matrix);
    } else {
      dummy.position.set(hx, baseRoofY - 0.04, hz);
      dummy.rotation.set(0, roofRot, 0);
      dummy.scale.set(isRidgeX ? d - 0.24 : w - 0.24, roofH - 0.28, isRidgeX ? w - 0.24 : d - 0.24);
      dummy.updateMatrix();
      roofMesh.setMatrixAt(i, dummy.matrix);
      dummy.position.set(hx, baseRoofY - 0.02, hz);
      dummy.rotation.set(0, roofRot, 0);
      dummy.scale.set(isRidgeX ? d - 0.04 : w - 0.04, roofH - 0.14, isRidgeX ? w - 0.02 : d - 0.02);
      dummy.updateMatrix();
      gableMesh.setMatrixAt(i, dummy.matrix);
    }
    roofMesh.setColorAt(i, tmp.set(prof.roofColor).lerp(new THREE.Color(prof.roofColorDark), rRoof * 0.25));
    gableMesh.setColorAt(i, tmp.set(prof.wallTint).offsetHSL(0, -0.01, (rGable - 0.5) * 0.02));

    const front = d * 0.5 + 0.05;
    dummy.position.set(hx + Math.sin(rot) * front, gy - 0.1, hz + Math.cos(rot) * front);
    dummy.rotation.set(0, rot, 0);
    dummy.scale.set(1.15, 2.0, 1);
    dummy.updateMatrix();
    doorMesh.setMatrixAt(i, dummy.matrix);

    blockers.push({ x: hx, z: hz, hw: w * 0.5 + 0.1, hd: d * 0.5 + 0.1, rot: rot, minY: gy - 0.15, maxY: baseRoofY + roofH });
    // Five perimeter wall OBBs leave the front doorway open for walking inside.
    {
      const cRot = Math.cos(rot), sRot = Math.sin(rot);
      const minY = gy - 0.15;
      const maxY = baseRoofY + roofH;
      const wallT = Math.max(0.24, Math.min(w * 0.036, d * 0.044));
      const ht = wallT * 0.5;
      const doorHalf = Math.max(0.56, w * wm.doorHalf - 0.01);
      const addWall = (lx, lz, hwW, hdW, part) => {
        wallBlockers.push({
          x: hx + lx * cRot + lz * sRot,
          z: hz - lx * sRot + lz * cRot,
          hw: hwW,
          hd: hdW,
          rot,
          minY,
          maxY,
          source: 'house-wall',
          houseIndex: i,
          part
        });
      };
      // Back, left, right continuous walls
      addWall(0, -(d * 0.5 - ht), w * 0.5 + 0.06, ht + 0.04, 'back');
      addWall(-(w * 0.5 - ht), 0, ht + 0.04, d * 0.5 + 0.06, 'left');
      addWall(+(w * 0.5 - ht), 0, ht + 0.04, d * 0.5 + 0.06, 'right');
      // Front-left & front-right piers flanking the open doorway
      const pierW = Math.max(0.2, w * 0.5 + 0.06 - doorHalf);
      addWall(-(doorHalf + pierW * 0.5), +(d * 0.5 - ht), pierW * 0.5, ht + 0.04, 'front-left');
      addWall(+(doorHalf + pierW * 0.5), +(d * 0.5 - ht), pierW * 0.5, ht + 0.04, 'front-right');
    }
    houses.push([hx, hz]);
    houseInfo.push({
      x: hx, z: hz, rot: rot, w: w, h: bh, d: d, gy: gy, side: side,
      doorX: hx + Math.sin(rot) * (d * 0.5 + (prof.porchDepth || 0) + 0.45),
      doorZ: hz + Math.cos(rot) * (d * 0.5 + (prof.porchDepth || 0) + 0.45),
      roadX: p.x, roadZ: p.z, nx: p.nx, nz: p.nz,
      plinthH: prof.plinthH,
      bodyVariant: prof.bodyVariant,
      wallTint: prof.wallTint,
      roofStyle: prof.roofStyle,
      roofMat: prof.roofMat,
      ridgeAxis: prof.ridgeAxis,
      roofHeight: roofH,
      overhang: ovh,
      roofColor: prof.roofColor,
      roofColorDark: prof.roofColorDark,
      porchDepth: prof.porchDepth,
      porchRail: prof.porchRail,
      sideShed: prof.sideShed,
      doorHalfFrac: wm.doorHalf,
      doorTopFrac: wm.doorTop,
      winWFrac: wm.fwMax - wm.fwMin,
      winCenterFrac: (wm.fwMin + wm.fwMax) * 0.5,
      winMidYFrac: (wm.winY0 + wm.winY1) * 0.5,
      winHFrac: wm.winY1 - wm.winY0,
      sideWinFrac: wm.swHalf * 2,
      backWinFrac: wm.bwHalf * 2
    });

    // 烟囱：按各自屋顶脊向与坡高精准落位在后坡面上
    {
      const cSide = prof.chimneySide || 1;
      const cScale = prof.chimneyScale || 1;
      const lx = isRidgeX ? cSide * w * 0.24 : cSide * w * 0.24;
      const lz = isRidgeX ? -d * 0.22 : -d * 0.20;
      const slopeFrac = isRidgeX
        ? Math.min(0.85, Math.abs(lz) / Math.max(0.5, D * 0.5))
        : Math.min(0.85, Math.abs(lx) / Math.max(0.5, W * 0.5));
      const roofY = baseRoofY + roofH * (1 - slopeFrac);
      const c = new THREE.Object3D();
      c.position.set(hx + lx * Math.cos(rot) + lz * Math.sin(rot), roofY - 0.65, hz - lx * Math.sin(rot) + lz * Math.cos(rot));
      c.rotation.set(0, rot, 0);
      c.scale.set(0.36 * cScale, 1.18 * cScale, 0.36 * cScale);
      c.updateMatrix();
      chimMat.push(c.matrix.clone());
      chimneys.push({ x: c.position.x, y: roofY - 0.65 + 1.18 * cScale, z: c.position.z });
    }

    // 屋脚暗影：一块略大的深色地贴，压住「屋子飘在草地上」
    pushQuadRot(xb, hx, hz, w * 0.5 + 0.55, d * 0.5 + 0.55, rot, gy + 0.02,
      cShade.clone().offsetHSL(0, 0, (rand() - 0.5) * 0.03));

    // 阡陌支路：从主路边斜插到门口。
    // 临街的屋是踩出来的小径；后排那几间走进来的长巷是真正的岔路——
    // 更宽、不收口、两边留两条深色路肩，路心垫几块踏脚石。
    const ax = p.x + p.nx * side * hw * 0.96;
    const az = p.z + p.nz * side * hw * 0.96;
    const sp = cfg.spur;
    const isBack = i >= nMain;
    const laneW = sp.laneWidth || 1.55;
    const bx = hx - p.nx * side * (d * 0.5 + sp.inset);
    const bz = hz - p.nz * side * (d * 0.5 + sp.inset);
    const bow = (rand() - 0.5) * (isBack ? 3.4 : 1.5);
    const mx = (ax + bx) * 0.5 + p.nx * (isBack ? 2.0 : 1.1) + -p.nz * bow;
    const mz = (az + bz) * 0.5 + p.nz * (isBack ? 2.0 : 1.1) + p.nx * bow;
    const steps = isBack ? 10 : 5;
    const baseW = isBack ? laneW : sp.width;
    const tap = isBack ? 0 : sp.taper;
    const spurPts = [[ax, az]];
    let px0 = ax;
    let pz0 = az;
    for (let t = 1; t <= steps; t++) {
      const u = t / steps;
      const iu = 1 - u;
      const qx = iu * iu * ax + 2 * iu * u * mx + u * u * bx;
      const qz = iu * iu * az + 2 * iu * u * mz + u * u * bz;
      spurPts.push([qx, qz]);
      const vx = qx - px0;
      const vz = qz - pz0;
      const vl = Math.hypot(vx, vz) || 1;
      const qw = baseW * (1 - u * tap);
      const nx2 = -vz / vl;
      const nz2 = vx / vl;
      const sy = Math.max(
        field.sample(px0, pz0),
        field.sample(qx, qz),
        field.sample((px0 + qx) * 0.5, (pz0 + qz) * 0.5)
      ) + cfg.road.lift - 0.012;

      if (isBack) {
        // 压边石：沿路缘每段埋几块半露的石头，把岔路从草地里"咬"出来。
        for (let k = -1; k <= 1; k += 2) {
          for (let f = 0.18; f < 1; f += 0.27) {
            const sx3 = px0 + (qx - px0) * f;
            const sz3 = pz0 + (qz - pz0) * f;
            const off = qw + 0.08 + rand() * 0.1;
            laneStones.push({
              x: sx3 + nx2 * k * off,
              y: sy - 0.03 + 0.028 + rand() * 0.012,
              z: sz3 + nz2 * k * off,
              rot: rand() * 6.28,
              sx: 0.22 + rand() * 0.18,
              sy: 0.11 + rand() * 0.07,
              sz: 0.20 + rand() * 0.14
            });
          }
        }

        // 踏脚石：每两段在两肋各摆一枚半埋的扁石，错开半块
        if (t % 2 === 0) {
          const rotS = Math.atan2(vx, vz) + (rand() - 0.5) * 0.35;
          for (let k = -1; k <= 1; k += 2) {
            const off = (t % 4 === 0 ? 1 : -1) * k * qw * 0.52;
            pushQuadRot(xb,
              (px0 + qx) * 0.5 + nx2 * off, (pz0 + qz) * 0.5 + nz2 * off,
              0.22 + rand() * 0.14, 0.17 + rand() * 0.1, rotS, sy + 0.020,
              cLaneStone.clone().offsetHSL(0, (rand() - 0.5) * 0.02, (rand() - 0.5) * 0.07));
          }
        }
      }
      px0 = qx;
      pz0 = qz;
    }
    buildNaturalRoadRibbon(spurPts, {
      field,
      halfWidth: baseW,
      lift: cfg.road.lift + (isBack ? 0.002 : -0.004),
      sampleStep: isBack ? 1.05 : 0.95,
      smoothPasses: 2,
      roadColor: isBack ? cPath : cPath.clone().lerp(cShade, 0.14),
      vergeColor: isBack ? cPathEdge : cShade,
      camber: isBack ? 0.028 : 0.012,
      vergeWidth: isBack ? 0.28 : 0.22,
      rutDepth: isBack ? 0.005 : 0.002,
      startFlare: baseW * 0.45,
      flareDist: 1.5,
      taper: tap,
      scatterPebbles: false,
      sink: xb
    });
    // 支路的折线一并交给舆图——省得图上再按另一套噪声猜一遍，屋和路对不上
    houseInfo[i].spur = { pts: spurPts, half: baseW, taper: tap, back: isBack };
  }
  bodyMeshes.forEach(function (m, k) {
    m.count = bodySlots[k];
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
    m.name = 'houses-body-' + k;
  });
  roofMesh.instanceMatrix.needsUpdate = true;
  doorMesh.instanceMatrix.needsUpdate = true;
  // Static solid door planes are superseded by interactive pivot doors in house-interiors.js;
  // matrices remain populated for legacy layout checks while keeping the portal unobstructed.
  doorMesh.visible = false;
  gableMesh.instanceMatrix.needsUpdate = true;
  if (gableMesh.instanceColor) gableMesh.instanceColor.needsUpdate = true;
  gableMesh.computeBoundingSphere();
  if (roofMesh.instanceColor) roofMesh.instanceColor.needsUpdate = true;
  roofMesh.computeBoundingSphere();
  doorMesh.computeBoundingSphere();
  // ---- 差异化秦汉屋面（悬山 / 歇山 / 庑殿四坡 / 硬山黛瓦 + 前廊披檐 + 侧棚附檐，合并入单一 houses-tiles 批次）----
  {
    const detail = newBuf();
    const houseTriangleRanges = [];
    const c = new THREE.Color();
    const cBase = new THREE.Color();
    const cDark = new THREE.Color();
    const cCap = new THREE.Color();
    const p = new THREE.Vector3(), normal = new THREE.Vector3();
    const normalMatrix = new THREE.Matrix3(), matrix = new THREE.Matrix4();
    const box = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
    const quat = new THREE.Quaternion(), euler = new THREE.Euler();

    function pushRoofTri(a, b, dPt, col, faceUp = false) {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = dPt[0] - a[0], vy = dPt[1] - a[1], vz = dPt[2] - a[2];
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      let p1 = b, p2 = dPt;
      if (faceUp && ny < 0) {
        p1 = dPt; p2 = b;
        nx = -nx; ny = -ny; nz = -nz;
      }
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      detail.pos.push(a[0], a[1], a[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
      for (let k = 0; k < 3; k++) {
        detail.nor.push(nx, ny, nz);
        detail.col.push(col.r, col.g, col.b);
      }
    }
    const pushUpTri = (a, b, dPt, col) => pushRoofTri(a, b, dPt, col, true);
    function pushUpQuad(a, b, cPt, dPt, col) {
      pushUpTri(a, b, cPt, col);
      pushUpTri(a, cPt, dPt, col);
    }
    const bake = (hi, lx, y, lz, sx, sy, sz, rx, ry, rz, color, shadeUnderside = false) => {
      quat.setFromEuler(euler.set(rx, hi.rot + ry, rz, 'YXZ'));
      matrix.compose(new THREE.Vector3(
        hi.x + lx * Math.cos(hi.rot) + lz * Math.sin(hi.rot),
        y,
        hi.z - lx * Math.sin(hi.rot) + lz * Math.cos(hi.rot)
      ), quat, new THREE.Vector3(sx, sy, sz));
      normalMatrix.getNormalMatrix(matrix);
      for (let k = 0; k < box.attributes.position.count; k++) {
        p.fromBufferAttribute(box.attributes.position, k).applyMatrix4(matrix);
        normal.fromBufferAttribute(box.attributes.normal, k).applyMatrix3(normalMatrix).normalize();
        detail.pos.push(p.x, p.y, p.z);
        detail.nor.push(normal.x, normal.y, normal.z);
        const contact = shadeUnderside && normal.y < -0.99 ? 0.91 : 1;
        detail.col.push(color.r * contact, color.g * contact, color.b * contact);
      }
    };
    // 接触暗部只烘在原有檐板的底面；不叠加墙脚、外侧面或屋面雪色。
    const bakeEaveFascia = (hi, lx, y, lz, sx, sy, sz, color) =>
      bake(hi, lx, y, lz, sx, sy, sz, 0, 0, 0, color, true);

    for (const [houseIndex, hi] of houseInfo.entries()) {
      const start = detail.pos.length / 9;
      const ribLimits = HOUSE_PROFILES[houseIndex % HOUSE_PROFILES.length].tileRibLimits;
      const ribsFor = (section, wanted) => Math.min(wanted, ribLimits?.[section] ?? wanted);
      const ovh = hi.overhang ?? hc.overhang;
      const rH = hi.roofHeight ?? hc.roofHeight;
      const W = hi.w + ovh * 2;
      const D = hi.d + ovh * 2;
      const baseY = hi.gy + hi.h - 0.16;
      const cRot = Math.cos(hi.rot), sRot = Math.sin(hi.rot);
      const wp = (lx, y, lz) => [hi.x + lx * cRot + lz * sRot, y, hi.z - lx * sRot + lz * cRot];
      cBase.set(hi.roofColor || hc.roof);
      cDark.set(hi.roofColorDark || hc.roofDark);
      const isTile = hi.roofMat === 'slate' || hi.roofMat === 'clay';
      const isX = hi.ridgeAxis === 'x';

      // Helper to emit a gentle curved Qin-Han slope panel + layered tile ribs / thatch courses
      const emitSlopePanel = (pTL, pTR, pBR, pBL, ribs, courses, seedBase) => {
        // Subtle traditional Chinese roof sag curve (举折) at mid-span
        const lerp3 = (u, v, t) => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t, u[2] + (v[2] - u[2]) * t];
        const sag = isTile ? 0.08 : 0.05;
        const mL = lerp3(pTL, pBL, 0.52); mL[1] -= sag;
        const mR = lerp3(pTR, pBR, 0.52); mR[1] -= sag;
        // Watertight base skin (upper steeper half + lower gently flared half)
        pushUpQuad(pTL, pTR, mR, mL, cBase);
        pushUpQuad(mL, mR, pBR, pBL, c.copy(cBase).lerp(cDark, 0.12));

        // Layered shingle / tile rib relief strips floating 2.2cm above slope
        const sample = (u, v) => {
          const top = lerp3(pTL, pTR, u);
          const mid = lerp3(mL, mR, u);
          const bot = lerp3(pBL, pBR, u);
          const pt = v <= 0.52 ? lerp3(top, mid, v / 0.52) : lerp3(mid, bot, (v - 0.52) / 0.48);
          pt[1] += 0.022 + (isTile ? 0 : 0.012);
          return pt;
        };
        for (let r = 0; r < ribs; r++) {
          const u0 = (r + (isTile ? 0.18 : 0.08)) / ribs;
          const u1 = (r + (isTile ? 0.82 : 0.92)) / ribs;
          for (let cs = 0; cs < courses; cs++) {
            const v0 = (cs + 0.06) / courses;
            const v1 = (cs + 0.94) / courses;
            c.copy(cBase).lerp(cDark, 0.14 + hash2(r + houseIndex * 19 + seedBase, cs * 5 + seedBase) * 0.28);
            const q0 = sample(u0, v0), q1 = sample(u1, v0), q2 = sample(u1, v1), q3 = sample(u0, v1);
            if (!isTile) { q2[1] += 0.018; q3[1] += 0.018; } // stepped thatch bundle edge
            if (isTile) {
              // 瓦垄：每条筒瓦起一道真实的人字脊，阳面提亮、阴面压暗，平视与斜照下都能读出一垄一垄的瓦楞
              // （每条瓦带由 2 个三角面变为 4 个，计入 check-scenery-refinement 的 +5% 村落预算）
              const um = (u0 + u1) * 0.5;
              const m0 = sample(um, v0), m1 = sample(um, v1);
              m0[1] += 0.055; m1[1] += 0.055;
              const lr = c.r, lg = c.g, lb = c.b;
              c.setRGB(lr * 1.1, lg * 1.08, lb * 1.06);
              pushUpQuad(q0, m0, m1, q3, c);
              c.setRGB(lr * 0.8, lg * 0.8, lb * 0.84);
              pushUpQuad(m0, q1, q2, m1, c);
            } else {
              pushUpQuad(q0, q1, q2, q3, c);
            }
          }
        }
      };

      // 瓦当与人字瓦垄同心：保留前脸，檐下收成封闭的四面楔；后尖嵌入坡面，非单面贴片。
      const emitTileEnds = (spanW, count, zEdge) => {
        if (!isTile) return;
        cCap.copy(cDark).lerp(cBase, 0.18);
        for (let r = 0; r < count; r++) {
          const lx = -spanW * 0.5 + ((r + 0.5) / count) * spanW;
          for (const s of [-1, 1]) {
            const z = s * (zEdge + 0.037);
            const a = wp(lx - s * 0.065, baseY - 0.025, z);
            const b = wp(lx + s * 0.065, baseY - 0.025, z);
            const tip = wp(lx, baseY + 0.085, z);
            const heel = wp(lx, baseY + 0.026, s * (zEdge - 0.11));
            pushRoofTri(a, b, tip, cCap);
            pushRoofTri(b, a, heel, cCap); // 檐下也有真正的底面
            pushRoofTri(tip, b, heel, cCap);
            pushRoofTri(a, tip, heel, cCap);
          }
        }
      };

      // 换掉各端原有的 12 面斜方块：根脚咬住正脊，外端提翘收尖，保持背面与底面封闭。
      const emitRidgeFinial = (ridgeHalf, side) => {
        const y = baseY + rH;
        const profile = [
          [-0.08, 0.012, 0.084], [0.225, 0.115, 0.049],
          [0.185, 0.31, 0.027], [0.02, 0.178, 0.068]
        ];
        const front = profile.map(([x, dy, w]) => wp(side * (ridgeHalf + x), y + dy, side * w));
        const back = profile.map(([x, dy, w]) => wp(side * (ridgeHalf + x), y + dy, -side * w));
        const facet = (a, b, d, e) => {
          pushRoofTri(a, b, d, cDark);
          pushRoofTri(a, d, e, cDark);
        };
        facet(front[0], front[1], front[2], front[3]);
        facet(back[3], back[2], back[1], back[0]);
        for (let i = 0; i < 4; i++) {
          const j = (i + 1) % 4;
          facet(front[j], front[i], back[i], back[j]);
        }
      };

      if (hi.roofStyle === 'wudian') {
        // 四坡庑殿茅顶：主脊居中，四坡垂檐一体顺滑
        const rx = Math.max(0.55, (W - D) * 0.52);
        const rL = wp(-rx, baseY + rH, 0), rR = wp(rx, baseY + rH, 0);
        const eFL = wp(-W * 0.5, baseY, D * 0.5), eFR = wp(W * 0.5, baseY, D * 0.5);
        const eBL = wp(-W * 0.5, baseY, -D * 0.5), eBR = wp(W * 0.5, baseY, -D * 0.5);
        emitSlopePanel(rL, rR, eFR, eFL, Math.max(7, Math.round(W / 0.95)), 3, 1);
        emitSlopePanel(rR, rL, eBL, eBR, Math.max(7, Math.round(W / 0.95)), 3, 2);
        // Side triangular hipped slopes
        const midL = wp(-W * 0.5, baseY + 0.04, 0), midR = wp(W * 0.5, baseY + 0.04, 0);
        pushUpTri(rL, eFL, eBL, c.copy(cBase).lerp(cDark, 0.10));
        pushUpTri(rR, eBR, eFR, c.copy(cBase).lerp(cDark, 0.14));
        // Stepped thatch bands on side hips
        for (let cs = 1; cs <= 2; cs++) {
          const f = cs / 3;
          const aL = [rL[0] + (eFL[0] - rL[0]) * f, rL[1] + (eFL[1] - rL[1]) * f + 0.028, rL[2] + (eFL[2] - rL[2]) * f];
          const bL = [rL[0] + (eBL[0] - rL[0]) * f, rL[1] + (eBL[1] - rL[1]) * f + 0.028, rL[2] + (eBL[2] - rL[2]) * f];
          const cL = [rL[0] + (midL[0] - rL[0]) * (f + 0.24), rL[1] + (midL[1] - rL[1]) * (f + 0.24) + 0.025, rL[2]];
          pushUpTri(aL, cL, bL, c.copy(cBase).lerp(cDark, 0.22));
          const aR = [rR[0] + (eFR[0] - rR[0]) * f, rR[1] + (eFR[1] - rR[1]) * f + 0.028, rR[2] + (eFR[2] - rR[2]) * f];
          const bR = [rR[0] + (eBR[0] - rR[0]) * f, rR[1] + (eBR[1] - rR[1]) * f + 0.028, rR[2] + (eBR[2] - rR[2]) * f];
          const cR = [rR[0] + (midR[0] - rR[0]) * (f + 0.24), rR[1] + (midR[1] - rR[1]) * (f + 0.24) + 0.025, rR[2]];
          pushUpTri(bR, cR, aR, c.copy(cBase).lerp(cDark, 0.22));
        }
        // Ridge beam
        bake(hi, 0, baseY + rH + 0.04, 0, rx * 2 + 0.26, 0.12, 0.20, 0, 0, 0, c.copy(cDark));
      } else if (hi.roofStyle === 'xieshan') {
        // 秦汉/东晋经典歇山顶：上部悬山双坡 + 下部四面飞展庑殿裙檐
        const rx = hi.w * 0.29;
        const midZ = hi.d * 0.29;
        const midY = baseY + rH * 0.44;
        const rL = wp(-rx, baseY + rH, 0), rR = wp(rx, baseY + rH, 0);
        const mFL = wp(-rx, midY, midZ), mFR = wp(rx, midY, midZ);
        const mBL = wp(-rx, midY, -midZ), mBR = wp(rx, midY, -midZ);
        const eFL = wp(-W * 0.5, baseY, D * 0.5), eFR = wp(W * 0.5, baseY, D * 0.5);
        const eBL = wp(-W * 0.5, baseY, -D * 0.5), eBR = wp(W * 0.5, baseY, -D * 0.5);
        const ribsMain = Math.max(8, Math.round(W / 0.85));
        const upperRibs = ribsFor('upper', Math.max(6, Math.round(rx * 2 / 0.78)));
        const hipRibs = ribsFor('hip', Math.max(5, Math.round(D / 0.95)));
        // Upper twin gable slopes
        emitSlopePanel(rL, rR, mFR, mFL, upperRibs, 2, 3);
        emitSlopePanel(rR, rL, mBL, mBR, upperRibs, 2, 4);
        // Lower flared hipped skirts wrapping all 4 sides
        emitSlopePanel(mFL, mFR, eFR, eFL, ribsMain, 2, 5);
        emitSlopePanel(mBR, mBL, eBL, eBR, ribsMain, 2, 6);
        emitSlopePanel(mBL, mFL, eFL, eBL, hipRibs, 2, 7);
        emitSlopePanel(mFR, mBR, eBR, eFR, hipRibs, 2, 8);
        emitTileEnds(W, ribsMain, D * 0.5);
        // Main ridge + subtle upturned ridge finials (起翘脊吻) + eave fascia
        bake(hi, 0, baseY + rH + 0.05, 0, rx * 2 + 0.30, 0.14, 0.18, 0, 0, 0, c.copy(cDark));
        for (const s of [-1, 1]) {
          if (isTile) emitRidgeFinial(rx, s);
          bakeEaveFascia(hi, 0, baseY - 0.015, s * (D * 0.5 - 0.03), W, 0.07, 0.07, c.copy(cDark).lerp(cBase, 0.3));
          bakeEaveFascia(hi, s * (W * 0.5 - 0.03), baseY - 0.015, 0, 0.07, 0.07, D, c.copy(cDark).lerp(cBase, 0.3));
        }
      } else if (isX) {
        // 悬山 / 硬山（横脊朝街宽坡出檐）
        const ridgeW = hi.roofStyle === 'yingshan' ? hi.w + 0.16 : W;
        const rL = wp(-ridgeW * 0.5, baseY + rH, 0), rR = wp(ridgeW * 0.5, baseY + rH, 0);
        const eFL = wp(-ridgeW * 0.5, baseY, D * 0.5), eFR = wp(ridgeW * 0.5, baseY, D * 0.5);
        const eBL = wp(-ridgeW * 0.5, baseY, -D * 0.5), eBR = wp(ridgeW * 0.5, baseY, -D * 0.5);
        const ribs = ribsFor('main', Math.max(9, Math.round(ridgeW / (isTile ? 0.78 : 0.95))));
        const courses = Math.max(3, Math.round(Math.hypot(D * 0.5, rH) / 1.15));
        emitSlopePanel(rL, rR, eFR, eFL, ribs, courses, 9);
        emitSlopePanel(rR, rL, eBL, eBR, ribs, courses, 10);
        emitTileEnds(ridgeW, ribs, D * 0.5);
        // Main ridge + eave trim + upturned finials on tiled roofs
        bake(hi, 0, baseY + rH + 0.045, 0, ridgeW + 0.18, 0.14, 0.18, 0, 0, 0, c.copy(cDark));
        for (const s of [-1, 1]) {
          bakeEaveFascia(hi, 0, baseY - 0.015, s * (D * 0.5 - 0.03), ridgeW, 0.07, 0.07, c.copy(cDark).lerp(cBase, 0.3));
          if (isTile) emitRidgeFinial(ridgeW * 0.5, s);
        }
      } else {
        // 纵脊高坡悬山（#7 高脊粮仓）
        const rF = wp(0, baseY + rH, D * 0.5), rB = wp(0, baseY + rH, -D * 0.5);
        const eLF = wp(-W * 0.5, baseY, D * 0.5), eLB = wp(-W * 0.5, baseY, -D * 0.5);
        const eRF = wp(W * 0.5, baseY, D * 0.5), eRB = wp(W * 0.5, baseY, -D * 0.5);
        const ribs = Math.max(8, Math.round(D / 0.85));
        const courses = Math.max(3, Math.round(Math.hypot(W * 0.5, rH) / 1.25));
        emitSlopePanel(rB, rF, eLF, eLB, ribs, courses, 11);
        emitSlopePanel(rF, rB, eRB, eRF, ribs, courses, 12);
        bake(hi, 0, baseY + rH + 0.05, 0, 0.20, 0.14, D + 0.18, 0, 0, 0, c.copy(cDark));
        for (const s of [-1, 1]) {
          bakeEaveFascia(hi, s * (W * 0.5 - 0.03), baseY - 0.015, 0, 0.07, 0.07, D, c.copy(cDark).lerp(cBase, 0.3));
        }
      }

      // Front veranda sloping canopy roof (inherits winter snow seamlessly inside houses-tiles!)
      if (hi.porchDepth > 0) {
        const pw = hi.w * 0.5 + 0.34;
        const pz0 = hi.d * 0.5 - 0.04;
        const pz1 = hi.d * 0.5 + hi.porchDepth + 0.34;
        const py0 = baseY + 0.04;
        const py1 = baseY - 0.44;
        const porchRibs = ribsFor('porch', Math.max(7, Math.round(hi.w / 1.05)));
        emitSlopePanel(wp(-pw, py0, pz0), wp(pw, py0, pz0), wp(pw, py1, pz1), wp(-pw, py1, pz1), porchRibs, 2, 21);
        bakeEaveFascia(hi, 0, py1 - 0.02, pz1 - 0.03, pw * 2 + 0.08, 0.07, 0.07, c.copy(cDark));
      }

      // Side lean-to workshop/granary shed roof (also snow-covered in winter!)
      if (hi.sideShed) {
        const sh = hi.sideShed;
        const s = sh.side;
        const sx0 = s * (hi.w * 0.5 - 0.05);
        const sx1 = s * (hi.w * 0.5 + sh.w + 0.30);
        const szH = sh.d * 0.5 + 0.22;
        const sy0 = hi.gy + sh.h + 0.48;
        const sy1 = hi.gy + sh.h - 0.04;
        if (s > 0) {
          emitSlopePanel(wp(sx0, sy0, szH), wp(sx0, sy0, -szH), wp(sx1, sy1, -szH), wp(sx1, sy1, szH), 5, 2, 25);
        } else {
          emitSlopePanel(wp(sx0, sy0, -szH), wp(sx0, sy0, szH), wp(sx1, sy1, szH), wp(sx1, sy1, -szH), 5, 2, 25);
        }
        bakeEaveFascia(hi, sx1 - s * 0.03, sy1 - 0.02, 0, 0.07, 0.07, szH * 2 + 0.06, c.copy(cDark));
      }
      houseTriangleRanges.push({ start, count: detail.pos.length / 9 - start });
    }
    box.dispose();
    const geometry = toGeo(detail);
    geometry.userData.houseTriangleRanges = houseTriangleRanges;
    geometry.computeBoundingBox(); geometry.computeBoundingSphere();
    const tiles = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    tiles.name = 'houses-tiles';
    group.add(tiles);
  }

  const chimGeo = chimneyGeometry();
  const chimMesh = new THREE.InstancedMesh(chimGeo, new THREE.MeshLambertMaterial({ color: hc.chimney || '#7A6A55', vertexColors: true, flatShading: true }), chimMat.length);
  chimMesh.name = 'houses-chimney';
  for (let i = 0; i < chimMat.length; i++) chimMesh.setMatrixAt(i, chimMat[i]);
  chimMesh.instanceMatrix.needsUpdate = true;
  chimMesh.computeBoundingSphere();
  group.add(chimMesh);
  // 压边石：保持原有 rand() 序列稳定，同时过滤掉落入扩大后屋舍与前廊地基内的碎石
  if (laneStones.length) {
    const stoneGeo = new THREE.IcosahedronGeometry(1, 0);
    const stonePos = stoneGeo.attributes.position;
    const contactRGB = new Float32Array(stonePos.count * 3);
    // 一份中性接触灰阶供所有压边石共享；顶端乘 1，物候仍只改 instanceColor。
    for (let i = 0; i < stonePos.count; i++) {
      const shade = 0.82 + 0.18 * THREE.MathUtils.smoothstep(stonePos.getY(i), -0.48, 0.52);
      contactRGB[i * 3] = contactRGB[i * 3 + 1] = contactRGB[i * 3 + 2] = shade;
    }
    stoneGeo.setAttribute('color', new THREE.BufferAttribute(contactRGB, 3));
    const stMesh = new THREE.InstancedMesh(
      stoneGeo,
      new THREE.MeshLambertMaterial({ flatShading: true, vertexColors: true }),
      laneStones.length
    );
    stMesh.name = 'lane-stones';
    const so = new THREE.Object3D();
    let kept = 0;
    for (let i = 0; i < laneStones.length; i++) {
      const s = laneStones[i];
      const rx = (rand() - 0.5) * 0.4;
      const rz = (rand() - 0.5) * 0.4;
      const dh = (rand() - 0.5) * 0.02;
      const dl = (rand() - 0.5) * 0.1;
      let insideHouse = false;
      for (let hi = 0; hi < houseInfo.length; hi++) {
        const hs = houseInfo[hi];
        const dx = s.x - hs.x, dz = s.z - hs.z;
        const c = Math.cos(hs.rot), sn = Math.sin(hs.rot);
        const lx = dx * c - dz * sn, lz = dx * sn + dz * c;
        if (Math.abs(lx) < hs.w * 0.5 + 0.38 && Math.abs(lz) < hs.d * 0.5 + (hs.porchDepth || 0) + 0.38) {
          insideHouse = true;
          break;
        }
      }
      if (insideHouse) continue;
      so.position.set(s.x, s.y, s.z);
      so.rotation.set(rx, s.rot, rz);
      so.scale.set(s.sx, s.sy, s.sz);
      so.updateMatrix();
      stMesh.setMatrixAt(kept, so.matrix);
      stMesh.setColorAt(kept, tmp.copy(cCurb).offsetHSL(0, dh, dl));
      kept++;
    }
    stMesh.count = kept;
    stMesh.instanceMatrix.needsUpdate = true;
    if (stMesh.instanceColor) stMesh.instanceColor.needsUpdate = true;
    stMesh.computeBoundingSphere();
    group.add(stMesh);
  }
  const spurMesh = new THREE.Mesh(toGeo(xb), new THREE.MeshLambertMaterial({ vertexColors: true }));
  spurMesh.name = 'village-spurs';
  group.add.apply(group, bodyMeshes.concat([roofMesh, gableMesh, doorMesh, spurMesh]));

  // ---------- 竹林 ----------
  const bb = cfg.bamboo;
  const clumpGeo = bambooClumpGeometry(bb);
  const clumps = new THREE.InstancedMesh(
    clumpGeo,
    new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }),
    bb.count
  );
  clumps.name = 'bamboo';
  {
    const areas = bb.areas || [bb.area];
    const roadW = cfg.road.width * 0.5 + 1.1;
    let placed = 0;
    let guard = 0;
    while (placed < bb.count && guard++ < bb.count * 120) {
      const ar = areas[Math.floor(rand() * areas.length)];
      const bx = ar[0] + rand() * (ar[2] - ar[0]);
      const bz = ar[1] + rand() * (ar[3] - ar[1]);
      let bad = false;
      for (let s2 = 0; s2 <= 40 && !bad; s2++) {
        const q = road.at(road.total * (s2 / 40));
        if (Math.hypot(q.x - bx, q.z - bz) < roadW) bad = true;
      }
      if (!bad) {
        for (let h = 0; h < houses.length; h++) {
          if (Math.hypot(houses[h][0] - bx, houses[h][1] - bz) < 4.6) { bad = true; break; }
        }
      }
      if (!bad) {
        for (let f = 0; f < fieldBlocks.length && !bad; f++) {
          const fb = fieldBlocks[f];
          if (Math.abs(bx - fb.x) < fb.w * 0.5 + 1.5 && Math.abs(bz - fb.z) < fb.d * 0.5 + 1.5) bad = true;
        }
      }
      if (bad) continue;
      const yaw = rand() * 6.28;
      const sy = 0.78 + rand() * 0.4;
      const sx = 0.9 + rand() * 0.25;
      const sz = 0.9 + rand() * 0.25;
      bambooSpots.push([bx, bz, sy]);
      // Keep rendered bamboo clumps cleanly outside expanded house/veranda/side-shed footprints
      let tx = bx;
      let tz = bz;
      for (let hi = 0; hi < houseInfo.length; hi++) {
        const hs = houseInfo[hi];
        const dx = tx - hs.x;
        const dz = tz - hs.z;
        const c = Math.cos(hs.rot);
        const sn = Math.sin(hs.rot);
        const lx = dx * c - dz * sn;
        const lz = dx * sn + dz * c;
        const padX = hs.w * 0.5 + (hs.sideShed ? hs.sideShed.w : 0) + 1.15;
        const padZ = hs.d * 0.5 + (hs.porchDepth || 0) + 1.15;
        if (Math.abs(lx) < padX && Math.abs(lz) < padZ) {
          const penX = padX - Math.abs(lx);
          const penZ = padZ - Math.abs(lz);
          let nlx = lx;
          let nlz = lz;
          if (penZ <= penX) nlz = lz >= 0 ? padZ : -padZ;
          else nlx = lx >= 0 ? padX : -padX;
          tx = hs.x + nlx * c + nlz * sn;
          tz = hs.z - nlx * sn + nlz * c;
        }
      }
      const gy = field.sample(tx, tz);
      dummy.position.set(tx, gy - 0.05, tz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      clumps.setMatrixAt(placed, dummy.matrix);
      floraBlockers.push({ x: tx, z: tz, hw: 0.52, hd: 0.52, rot: 0, minY: gy - 0.1, maxY: gy + 4.0 * sy, source: 'village-bamboo' });
      placed++;
    }
    bb.count = placed;
    clumps.count = placed;
  }
  clumps.instanceMatrix.needsUpdate = true;
  clumps.computeBoundingSphere();
  group.add(clumps);

  // ---------- 桑树 ----------
  const mb = cfg.mulberry;
  const trunkGeo = new THREE.CylinderGeometry(0.09, 0.14, 1, 5);
  trunkGeo.translate(0, 0.5, 0);
  const trunks = new THREE.InstancedMesh(
    trunkGeo,
    new THREE.MeshLambertMaterial({ color: mb.trunkColor, flatShading: true }),
    mb.count
  );
  trunks.name = 'mulberry-trunks';
  const branchGeo = new THREE.CylinderGeometry(0.04, 0.07, 1, 4);
  branchGeo.translate(0, 0.5, 0);
  const branches = new THREE.InstancedMesh(
    branchGeo,
    new THREE.MeshLambertMaterial({ color: mb.trunkColor, flatShading: true }),
    mb.count * 3
  );
  branches.name = 'mulberry-branches';
  // 桑叶：一片叶子两枚三角（沿中脉折一下，正反都有面），比"七团多面体"经得起近看
  const leafGeo = (function () {
    const b = [0, 0, 0];
    const tip = [0, 1, 0];
    const lf = [-0.34, 0.44, 0.11];
    const rt = [0.34, 0.44, 0.11];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(
      [].concat(b, lf, tip, b, tip, rt), 3
    ));
    // 叶基压暗、叶尖提亮：一片叶子自己就有明暗，叠起来才不像一层纸
    const cb = 0.80, cm = 0.97, ct = 1.10;
    g.setAttribute('color', new THREE.Float32BufferAttribute(
      [cb, cb, cb, cm, cm, cm, ct, ct, ct, cb, cb, cb, ct, ct, ct, cm, cm, cm], 3
    ));
    g.computeVertexNormals();
    return g;
  })();
  const leavesPer = mb.leavesPer || 240;
  const cans = new THREE.InstancedMesh(
    leafGeo,
    new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    mb.count * leavesPer
  );
  cans.name = 'mulberry-leaves';
  // 从 fadeStart 开始收去会闪成噪点的细叶，fadeEnd 后只留冠心。
  // 与 CPU 距离上限共用止点；路边近叶原样保留。
  const { fadeStart, fadeEnd } = foliageLod.mulberryLeaves;
  cans.material.onBeforeCompile = function (shader) {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      [
        '#include <begin_vertex>',
        '#ifdef USE_INSTANCING',
        '  vec4 leafOrigin = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);',
        '  float leafDist = distance(leafOrigin.xyz, cameraPosition);',
        `  transformed *= 1.0 - smoothstep(${fadeStart.toFixed(1)}, ${fadeEnd.toFixed(1)}, leafDist);`,
        '#endif'
      ].join(String.fromCharCode(10))
    );
  };
  chainProgramCacheKey(cans.material, 'mulberry-leaf-far');
  // 冠心：几团抖动过的暗绿叶团打底。以前是两颗规整的二十面体，
  // 近看像打磨过的宝石压在树中央，和四周飘散的叶片完全脱节。
  const corePuffs = mb.corePuffs ?? 3;
  const coreGeo = crownPuffGeometry(
    mb.coreSeed ?? 4477,
    mb.coreShade ?? [0.78, 1.06],
    new THREE.Color(mb.color).offsetHSL(0, 0.02, mb.coreTint ?? -0.04)
  );
  const cores = new THREE.InstancedMesh(
    coreGeo,
    new THREE.MeshLambertMaterial({ flatShading: true, vertexColors: true }),
    mb.count * corePuffs
  );
  cores.name = 'mulberry-core';
  let coreCount = 0;
  const cCan = new THREE.Color(mb.color);
  const upVec = new THREE.Vector3(0, 1, 0);
  const qRoll = new THREE.Quaternion();
  const qTilt = new THREE.Quaternion();
  const eTmp = new THREE.Euler();
  const leafDir = new THREE.Vector3();
  let placed = 0;
  let brCount = 0;
  let canCount = 0;
  const spots = [];
  if (mb.parcels) {
    // 桑园：成垄成行，比乱撒更像人种的
    for (let pi = 0; pi < mb.parcels.length; pi++) {
      const pc = mb.parcels[pi];
      const gap = pc.gap || 4.6;
      const cols = Math.max(1, Math.round(pc.w / gap));
      const rows = Math.max(1, Math.round(pc.d / gap));
      for (let r = 0; r < rows; r++) {
        for (let c2 = 0; c2 < cols; c2++) {
          if (spots.length >= mb.count) break;
          const sx = pc.x - pc.w * 0.5 + ((c2 + 0.5) / cols) * pc.w + (rand() - 0.5) * 0.8;
          const sz = pc.z - pc.d * 0.5 + ((r + 0.5) / rows) * pc.d + (rand() - 0.5) * 0.8;
          spots.push([sx, sz]);
        }
      }
    }
  } else {
    let guard = 0;
    while (spots.length < mb.count && guard++ < mb.count * 60) {
      const mx = mb.area[0] + rand() * (mb.area[2] - mb.area[0]);
      const mz = mb.area[1] + rand() * (mb.area[3] - mb.area[1]);
      let near = Infinity;
      for (let s2 = 0; s2 < 40; s2++) {
        const q = road.at(road.total * (s2 / 40));
        const dd = Math.hypot(q.x - mx, q.z - mz);
        if (dd < near) near = dd;
      }
      if (near < 7) continue;
      let blocked = false;
      for (let h = 0; h < houses.length; h++) {
        if (Math.hypot(houses[h][0] - mx, houses[h][1] - mz) < 6) { blocked = true; break; }
      }
      if (blocked) continue;
      spots.push([mx, mz]);
    }
  }
  for (let i = 0; i < spots.length; i++) {
    const mx = spots[i][0];
    const mz = spots[i][1];
    const h = 2.0 + rand() * 1.0;
    const r = mb.radiusRange[0] + rand() * (mb.radiusRange[1] - mb.radiusRange[0]);
    mulberrySpots.push([mx, mz, r, h]);
    // Keep rendered mulberry trunks and crowns cleanly outside enterable house interiors.
    let tx = mx;
    let tz = mz;
    for (let hi = 0; hi < houseInfo.length; hi++) {
      const hs = houseInfo[hi];
      const dx = tx - hs.x;
      const dz = tz - hs.z;
      const c = Math.cos(hs.rot);
      const s = Math.sin(hs.rot);
      const lx = dx * c - dz * s;
      const lz = dx * s + dz * c;
      const padX = hs.w * 0.5 + (hs.sideShed ? hs.sideShed.w : 0) + r + 0.55;
      const padZ = hs.d * 0.5 + (hs.porchDepth || 0) + r + 0.55;
      if (Math.abs(lx) < padX && Math.abs(lz) < padZ) {
        const penX = padX - Math.abs(lx);
        const penZ = padZ - Math.abs(lz);
        let nlx = lx;
        let nlz = lz;
        if (penZ <= penX) nlz = lz >= 0 ? padZ : -padZ;
        else nlx = lx >= 0 ? padX : -padX;
        tx = hs.x + nlx * c + nlz * s;
        tz = hs.z - nlx * s + nlz * c;
      }
    }
    const gy = field.sample(tx, tz);
    dummy.position.set(tx, gy, tz);
    dummy.rotation.set((rand() - 0.5) * 0.05, rand() * 6.28, (rand() - 0.5) * 0.05);
    dummy.scale.set(1, h, 1);
    dummy.updateMatrix();
    trunks.setMatrixAt(placed, dummy.matrix);
    floraBlockers.push({ x: tx, z: tz, hw: 0.22, hd: 0.22, rot: 0, minY: gy - 0.1, maxY: gy + h, source: 'village-mulberry', mx: mx, mz: mz });
    // 主枝：从树干 2/3 高处斜着分开
    for (let b = 0; b < 3; b++) {
      const a = b * 2.39996 + rand() * 0.48;
      const tilt = 0.42 + rand() * 0.42;
      const len = h * (0.38 + rand() * 0.2);
      const dir = new THREE.Vector3(Math.cos(a) * Math.sin(tilt), Math.cos(tilt), Math.sin(a) * Math.sin(tilt)).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(upVec, dir);
      dummy.position.set(tx, gy + h * (0.53 + b * 0.065), tz);
      dummy.quaternion.copy(q);
      dummy.scale.set(1, len, 1);
      dummy.updateMatrix();
      branches.setMatrixAt(brCount++, dummy.matrix);
    }
    // 冠心：主团居中、副团绕一圈错落堆开，尺寸收小，让叶片来撑外轮廓
    const cy0 = h * 0.94;
    const coreR = mb.coreRadius ?? [0.52, 0.4, 0.34];
    const coreSpread = mb.coreSpread ?? 0.5;
    const blobs = [];
    for (let c2 = 0; c2 < corePuffs; c2++) {
      const ca = (c2 / corePuffs) * Math.PI * 2 + rand() * 0.8;
      const off = c2 === 0 ? 0 : coreSpread * r * (0.62 + rand() * 0.35);
      const rr = r * (coreR[c2 % coreR.length] ?? coreR[coreR.length - 1]) * (0.9 + rand() * 0.2);
      dummy.position.set(
        tx + Math.cos(ca) * off,
        gy + cy0 + (c2 === 0 ? 0 : (rand() - 0.65) * r * 0.46),
        tz + Math.sin(ca) * off
      );
      dummy.quaternion.setFromEuler(new THREE.Euler(rand() * 0.8, rand() * 6.28, rand() * 0.8));
      dummy.scale.set(rr, rr * (0.63 + rand() * 0.16), rr);
      dummy.updateMatrix();
      cores.setMatrixAt(coreCount++, dummy.matrix);
      blobs.push({ x: dummy.position.x, y: dummy.position.y, z: dummy.position.z, r: rr });
    }
    // 叶片：贴在每个冠心叶团的表面长出来，而不是撒在一个比冠还大的球壳上。
    // 以前叶子飘在实心团外面一大圈，近看就是「爆炸碎片」；现在每片叶随机
    // 挑一团，沿团表面法线朝外，整体读作「几团长着鳞叶的叶簇」。
    const leafShell = mb.leafShell ?? [0.9, 1.06];
    const leafSc = mb.leafScale ?? [0.19, 0.32];
    for (let c2 = 0; c2 < leavesPer; c2++) {
      const bl = blobs[c2 % blobs.length];
      const a = rand() * Math.PI * 2;
      const el = Math.acos(1 - 2 * rand());          // 球面均匀
      const sh = leafShell[0] + rand() * (leafShell[1] - leafShell[0]);
      const nx = Math.sin(el) * Math.cos(a);
      const ny = Math.cos(el);
      const nz = Math.sin(el) * Math.sin(a);
      dummy.position.set(bl.x + nx * bl.r * sh, bl.y + ny * bl.r * sh * 0.8, bl.z + nz * bl.r * sh);
      // 叶轴沿团表面法线朝外（略上扬），再绕自身轴随机滚转，避免整片侧对镜头
      leafDir.set(nx, ny * 0.7 + 0.25, nz).normalize();
      dummy.quaternion.setFromUnitVectors(upVec, leafDir);
      dummy.quaternion.multiply(qRoll.setFromAxisAngle(upVec, rand() * 6.283));
      dummy.quaternion.multiply(qTilt.setFromEuler(
        eTmp.set((rand() - 0.5) * 0.55, 0, (rand() - 0.5) * 0.55)));
      const ls = leafSc[0] + rand() * (leafSc[1] - leafSc[0]);
      dummy.scale.set(ls * (0.85 + rand() * 0.3), ls, ls * (0.85 + rand() * 0.3));
      dummy.updateMatrix();
      cans.setMatrixAt(canCount, dummy.matrix);
      cans.setColorAt(canCount, tmp.copy(cCan).offsetHSL((rand() - 0.5) * 0.03, 0, (rand() - 0.5) * 0.13));
      canCount++;
    }
    placed++;
  }
  trunks.count = placed;
  branches.count = brCount;
  cans.count = canCount;
  cores.count = coreCount;
  trunks.instanceMatrix.needsUpdate = true;
  branches.instanceMatrix.needsUpdate = true;
  cans.instanceMatrix.needsUpdate = true;
  if (cans.instanceColor) cans.instanceColor.needsUpdate = true;
  trunks.computeBoundingSphere();
  branches.computeBoundingSphere();
  cans.computeBoundingSphere();
  cores.instanceMatrix.needsUpdate = true;
  cores.computeBoundingSphere();
  group.add(trunks, branches, cores, cans);

  // ---------- 美池 ----------
  // 池岸不画成圆规圆：半径按角度做低频起伏，水心略深、岸边略亮
  // 岸线不能靠猜：沿每个方向二分出「地面正好等于水面」的那个半径，
  // 否则水片边缘会悬在坡上（之前就是一整块浮着的浅盘子）
  const segs = 44;
  const shoreR = function (ang) {
    const cx = Math.cos(ang);
    const cz = Math.sin(ang);
    let lo = 1.5;
    let hi = pondCfg.radius * 1.2;
    for (let k = 0; k < 22; k++) {
      const mid = (lo + hi) * 0.5;
      if (field.sample(pondCfg.x + cx * mid, pondCfg.z + cz * mid) < pondCfg.waterY) lo = mid;
      else hi = mid;
    }
    return lo;
  };
  const rim = [];
  for (let i = 0; i < segs; i++) {
    const ang = (i / segs) * Math.PI * 2;
    const base = shoreR(ang);
    rim.push(base * (1 + (valueNoise1(ang * 2.3 + 2.1) - 0.5) * 0.03) + 0.04);
  }
  const pPos = [];
  const pNor = [];
  const pCol = [];
  const cMid = new THREE.Color(pondCfg.color).offsetHSL(0.01, 0.1, -0.15);
  const cRimC = new THREE.Color(pondCfg.color).offsetHSL(0, -0.02, 0.02);
  const pushWater = function (ax, az, bx, bz, cx, cz, ca, cb, cc2) {
    pPos.push(ax, 0, az, bx, 0, bz, cx, 0, cz);
    pNor.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    pCol.push(ca.r, ca.g, ca.b, cb.r, cb.g, cb.b, cc2.r, cc2.g, cc2.b);
  };
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const r0 = rim[i];
    const r1 = rim[(i + 1) % segs];
    // 注意绕向：从上看是逆时针，法线才朝上，否则整个水面会被背面剔除掉
    pushWater(0, 0, Math.cos(a1) * r1, Math.sin(a1) * r1, Math.cos(a0) * r0, Math.sin(a0) * r0,
      cMid, cRimC, cRimC);
  }
  const pondGeo = new THREE.BufferGeometry();
  pondGeo.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
  pondGeo.setAttribute('normal', new THREE.Float32BufferAttribute(pNor, 3));
  pondGeo.setAttribute('color', new THREE.Float32BufferAttribute(pCol, 3));
  // 池水半透明：池底与水下鱼群要能透出来。做法与河道水面一致 —— 不写深度，
  // 并排在透明队列前部（renderOrder 1），鱼（renderOrder 3）才能画在水面之上
  const pond = new THREE.Mesh(pondGeo, new THREE.MeshLambertMaterial({
    vertexColors: true,
    transparent: true,
    opacity: Math.min(0.56, pondCfg.opacity),
    depthWrite: false,
    side: THREE.DoubleSide
  }));
  pond.name = 'pond';
  pond.renderOrder = 1;
  pond.position.set(pondCfg.x, pondCfg.waterY, pondCfg.z);
  group.add(pond);

  // 冬候薄冰一线：池缘淡冰环，仅冬季可见
  const iceRim = new THREE.Mesh(
    new THREE.RingGeometry(pondCfg.radius * 0.90, pondCfg.radius * 1.02, 48),
    new THREE.MeshBasicMaterial({ color: '#E9F1F2', transparent: true, opacity: 0.5, side: THREE.DoubleSide })
  );
  iceRim.geometry.rotateX(-Math.PI / 2);
  iceRim.name = 'pond-ice-rim';
  iceRim.position.set(pondCfg.x, pondCfg.waterY + 0.02, pondCfg.z);
  iceRim.visible = false;
  group.add(iceRim);

  // 水膜：鱼（renderOrder 3）画完之后再罩一层极淡的池水色，鱼才像沉在水面之下，
  // 夜里也顺带被压暗，不会在月光下发白
  const pondFilm = new THREE.Mesh(pondGeo, new THREE.MeshLambertMaterial({
    vertexColors: true,
    transparent: true,
    opacity: Math.min(0.22, pondCfg.filmOpacity),
    depthWrite: false,
    side: THREE.DoubleSide
  }));
  pondFilm.name = 'pond-film';
  pondFilm.renderOrder = 4;
  pondFilm.position.set(pondCfg.x, pondCfg.waterY, pondCfg.z);
  group.add(pondFilm);

  // 池边芦苇：两片交叉的窄叶，绕池一圈，压住水陆交界
  const reedGeo = newBuf();
  const cReedLo = new THREE.Color(cfg.reeds.color);
  const cReedHi = new THREE.Color(cfg.reeds.color2);
  for (let i = 0; i < cfg.reeds.count; i++) {
    const ang = rand() * Math.PI * 2;
    const rr = shoreR(ang) * (0.95 + rand() * 0.22);
    const rx = pondCfg.x + Math.cos(ang) * rr;
    const rz = pondCfg.z + Math.sin(ang) * rr;
    const ry = Math.max(field.sample(rx, rz), pondCfg.waterY - 0.35);
    const h = cfg.reeds.height[0] + rand() * (cfg.reeds.height[1] - cfg.reeds.height[0]);
    const w = 0.035 + rand() * 0.03;
    const lean = (rand() - 0.5) * 0.5;
    const dir = rand() * Math.PI;
    const ux2 = Math.cos(dir) * w;
    const uz2 = Math.sin(dir) * w;
    const vx2 = -Math.sin(dir) * w * 0.6;
    const vz2 = Math.cos(dir) * w * 0.6;
    const cLo = cReedLo.clone().offsetHSL(0, 0, (rand() - 0.5) * 0.06);
    const cHi = cReedHi.clone().offsetHSL(0, 0, (rand() - 0.5) * 0.06);
    // 一片叶：窄底边 → 外倾垂尖（单三角，面数与基线持平；垂尖+外倾+收窄取代直刺）
    const tri = function (sx, sz, ax2, az2) {
      const tY = ry + h * 0.86;
      const tX = rx + lean * 1.7, tZ = rz + lean * 0.68;
      reedGeo.pos.push(
        rx + sx, ry, rz + sz,
        rx + ax2, ry, rz + az2,
        tX, tY, tZ);
      for (let k = 0; k < 3; k++) reedGeo.nor.push(0, 1, 0);
      reedGeo.col.push(
        cLo.r, cLo.g, cLo.b, cLo.r, cLo.g, cLo.b, cHi.r, cHi.g, cHi.b);
    };
    tri(-ux2, -uz2, ux2, uz2);
    tri(-vx2, -vz2, vx2, vz2);
  }
  const reedMesh = new THREE.Mesh(toGeo(reedGeo), new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.DoubleSide
  }));
  reedMesh.name = 'reeds';
  group.add(reedMesh);

  return {
    group: group,
    blockers: blockers,
    wallBlockers: wallBlockers,
    floraBlockers: floraBlockers,
    houses: houses,
    houseInfo: houseInfo,
    chimneys: chimneys,
    plots: plots,
    road: road,
    bamboo: bambooSpots,
    mulberry: mulberrySpots,
    pond: { x: pondCfg.x, z: pondCfg.z, rim: rim, waterY: pondCfg.waterY },
    count: n
  };
}

function trapColor(cfg) {
  return cfg.pondColor || '#A8C8BC';
}