import * as THREE from 'three';

const TAU = Math.PI * 2;
const INK = '#23201E';

function skin(rings, sides = 8, bandColors = null, caps = true, bellyColor = null) {
  const pos = [];
  const vertShadeY = [];
  for (const ring of rings) {
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * TAU;
      const sy = Math.sin(a);
      const q = new THREE.Vector3(Math.cos(a) * ring.rx, sy * ring.ry, 0);
      if (ring.rotation) q.applyQuaternion(ring.rotation);
      q.add(ring.center);
      pos.push(q.x, q.y, q.z);
      vertShadeY.push(sy);
    }
  }
  const positions = [];
  const colors = (bandColors || bellyColor) ? [] : null;
  const bellyCol = bellyColor ? new THREE.Color(bellyColor) : null;
  const tmpCol = new THREE.Color();
  const pushTri = (i0, i1, i2, col) => {
    positions.push(
      pos[i0 * 3], pos[i0 * 3 + 1], pos[i0 * 3 + 2],
      pos[i1 * 3], pos[i1 * 3 + 1], pos[i1 * 3 + 2],
      pos[i2 * 3], pos[i2 * 3 + 1], pos[i2 * 3 + 2]
    );
    if (colors && col) {
      for (const idx of [i0, i1, i2]) {
        if (bellyCol) {
          const sy = vertShadeY[idx] ?? 0;
          const bellyBlend = Math.max(0, Math.min(1, (-sy + 0.15) * 0.85));
          tmpCol.copy(col).lerp(bellyCol, bellyBlend);
          colors.push(tmpCol.r, tmpCol.g, tmpCol.b);
        } else {
          colors.push(col.r, col.g, col.b);
        }
      }
    }
  };

  for (let i = 0; i < rings.length - 1; i++) {
    const col = bandColors ? new THREE.Color(bandColors[i % bandColors.length]) : new THREE.Color('#FFFFFF');
    for (let j = 0; j < sides; j++) {
      const a = i * sides + j;
      const b = i * sides + ((j + 1) % sides);
      const c = a + sides;
      const d = b + sides;
      pushTri(a, b, c, col);
      pushTri(b, d, c, col);
    }
  }
  if (caps) {
    for (const [r, end] of [[0, false], [rings.length - 1, true]]) {
      const cIdx = pos.length / 3;
      const p = rings[r].center;
      pos.push(p.x, p.y, p.z);
      vertShadeY.push(0);
      const col = bandColors
        ? new THREE.Color(bandColors[end ? Math.min(bandColors.length - 1, Math.max(0, r - 1)) : 0])
        : new THREE.Color('#FFFFFF');
      for (let j = 0; j < sides; j++) {
        const a = r * sides + j;
        const b = r * sides + ((j + 1) % sides);
        pushTri(cIdx, end ? a : b, end ? b : a, col);
      }
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  if (colors) g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return g;
}

export function loft(sections, sides = 8, bandColors = null, caps = true, bellyColor = null) {
  return skin(
    sections.map(([z, y, rx, ry, x = 0]) => ({
      center: new THREE.Vector3(x, y, z),
      rx,
      ry
    })),
    sides,
    bandColors,
    caps,
    bellyColor
  );
}

export function sweep(points, sides = 6, bandColors = null, caps = true) {
  const centers = points.map(p => new THREE.Vector3(p[0], p[1], p[2]));
  const zAxis = new THREE.Vector3(0, 0, 1);
  return skin(
    points.map((p, i) => {
      const prev = centers[Math.max(0, i - 1)];
      const next = centers[Math.min(centers.length - 1, i + 1)];
      const dir = next.clone().sub(prev);
      if (dir.lengthSq() < 1e-10) dir.set(0, 1, 0);
      else dir.normalize();
      return {
        center: centers[i],
        rx: p[3],
        ry: p[4] ?? p[3],
        rotation: new THREE.Quaternion().setFromUnitVectors(zAxis, dir)
      };
    }),
    sides,
    bandColors,
    caps
  );
}

export function ellipsoid(center, scale, detail = 0) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  g.scale(scale[0], scale[1], scale[2]);
  g.translate(center[0], center[1], center[2]);
  return g;
}

export function octa(center, scale) {
  const g = new THREE.OctahedronGeometry(1, 0);
  g.scale(scale[0], scale[1], scale[2]);
  g.translate(center[0], center[1], center[2]);
  return g;
}

export function wedge(points) {
  const center = new THREE.Vector3();
  const pts = points.map(v => new THREE.Vector3(v[0], v[1], v[2]));
  for (const v of pts) center.add(v);
  center.multiplyScalar(0.25);
  const positions = [];
  for (const ids of [[0, 1, 2], [0, 3, 1], [0, 2, 3], [1, 3, 2]]) {
    let [a, b, c] = ids.map(i => pts[i]);
    if (b.clone().sub(a).cross(c.clone().sub(a)).dot(a.clone().sub(center)) < 0) {
      [b, c] = [c, b];
    }
    for (const v of [a, b, c]) positions.push(v.x, v.y, v.z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return g;
}

export function createPartBuilder(origin = [0, 0, 0]) {
  const parts = [];
  const ox = origin[0], oy = origin[1], oz = origin[2];

  const add = (geo, color = null) => parts.push({ geo, color });

  function finish(name) {
    const positions = [];
    const normals = [];
    const colors = [];
    const fallbackColor = new THREE.Color('#FFFFFF');
    for (const { geo, color } of parts) {
      const g = geo.index ? geo.toNonIndexed() : geo;
      g.computeVertexNormals();
      const p = g.attributes.position;
      const n = g.attributes.normal;
      const vc = g.attributes.color;
      const fixedCol = color ? new THREE.Color(color) : fallbackColor;
      for (let i = 0; i < p.count; i++) {
        positions.push(p.getX(i) - ox, p.getY(i) - oy, p.getZ(i) - oz);
        const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
        normals.push(nx, ny, nz);
        const shade = 0.94 + 0.06 * Math.max(0, ny);
        if (vc) {
          colors.push(vc.getX(i) * shade, vc.getY(i) * shade, vc.getZ(i) * shade);
        } else {
          colors.push(fixedCol.r * shade, fixedCol.g * shade, fixedCol.b * shade);
        }
      }
      if (g !== geo) g.dispose();
      geo.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    out.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    out.computeBoundingBox();
    out.computeBoundingSphere();
    out.userData = { name, triangles: positions.length / 9 };
    return out;
  }

  return { add, finish };
}

/**
 * 芦花母鸡：丰满椭圆纵截面横斑躯干 + 叠层双翼 + 舒展尾羽 + 细腿四趾鸡爪，
 * 头部采用颈根枢轴独立几何以支持真实低头啄食与顾盼雏鸡动作。
 */
export function createBarredHenParts() {
  const BARRED = ['#524C44', '#DCD5C4', '#635B50', '#E4DEC9', '#5A5248', '#CFC7B5'];
  const LEG = '#D5A046';
  const COMB = '#B83A30';
  const BEAK = '#DF9E3C';

  // 1. Body (grounded at y = 0)
  const body = createPartBuilder([0, 0, 0]);
  body.add(loft([
    [-0.29, 0.34, 0.04, 0.06],
    [-0.17, 0.29, 0.18, 0.16],
    [0.01, 0.28, 0.21, 0.18],
    [0.16, 0.32, 0.15, 0.15],
    [0.25, 0.37, 0.08, 0.09]
  ], 5, BARRED));

  // Folded barred wing shields, shanks & claws
  for (const s of [-1, 1]) {
    body.add(loft([
      [-0.17, 0.31, 0.03, 0.05, s * 0.17],
      [0.0, 0.30, 0.065, 0.11, s * 0.195],
      [0.15, 0.34, 0.03, 0.055, s * 0.145]
    ], 4, ['#6A6258', '#DFD9C9'], false));

    body.add(sweep([
      [s * 0.078, 0.20, -0.01, 0.022],
      [s * 0.080, 0.024, -0.008, 0.013]
    ], 3, null, false), LEG);
    body.add(wedge([
      [s * 0.080 - 0.032, 0.014, 0.065],
      [s * 0.080 + 0.032, 0.014, 0.065],
      [s * 0.080, 0.024, -0.008],
      [s * 0.080, 0.014, -0.045]
    ]), LEG);
  }

  // Fanned barred tail feathers
  for (const [tx, ty, tz, col] of [
    [0, 0.50, -0.37, '#4B453E'],
    [-0.085, 0.46, -0.35, '#DFD8C6'],
    [0.085, 0.46, -0.35, '#DFD8C6']
  ]) {
    body.add(wedge([
      [tx * 0.35, 0.33, -0.22],
      [tx, ty, tz],
      [tx * 1.15, ty - 0.06, tz - 0.04],
      [0, 0.38, -0.25]
    ]), col);
  }
  const bodyGeo = body.finish('qh-hen-body');

  // 2. Neck & Head (local origin = neck root [0, 0.34, 0.14])
  const neckPivot = [0, 0.34, 0.14];
  const head = createPartBuilder(neckPivot);
  head.add(sweep([
    [0, 0.33, 0.14, 0.085],
    [0, 0.42, 0.18, 0.072],
    [0, 0.49, 0.21, 0.062]
  ], 5, ['#DCD4C2', '#645C52'], false));
  head.add(octa([0, 0.515, 0.22], [0.084, 0.086, 0.090]), '#B8AFA0');
  // Tapered beak
  head.add(wedge([
    [-0.024, 0.512, 0.285],
    [0.024, 0.512, 0.285],
    [0, 0.490, 0.388],
    [0, 0.486, 0.285]
  ]), BEAK);
  // Scalloped red comb (3 lobes)
  for (let i = 0; i < 3; i++) {
    const h = i === 1 ? 0.036 : 0.026;
    head.add(wedge([
      [-0.012, 0.575, 0.175 + i * 0.042],
      [0.012, 0.575, 0.175 + i * 0.042],
      [0, 0.585 + h, 0.195 + i * 0.042],
      [0, 0.575, 0.215 + i * 0.042]
    ]), COMB);
  }
  // Wattles & bright eyes
  for (const s of [-1, 1]) {
    head.add(wedge([
      [s * 0.012, 0.468, 0.265],
      [s * 0.035, 0.468, 0.285],
      [s * 0.024, 0.415, 0.275],
      [s * 0.018, 0.455, 0.295]
    ]), COMB);
    head.add(wedge([
      [s * 0.072, 0.535, 0.242],
      [s * 0.086, 0.535, 0.256],
      [s * 0.072, 0.548, 0.260],
      [s * 0.068, 0.522, 0.260]
    ]), INK);
  }
  const headGeo = head.finish('qh-hen-head');

  return { bodyGeo, headGeo, neckPivot };
}

/**
 * 毛茸茸小鸡仔（单批实例化几何）：圆润鹅黄绒球身、微仰小脑袋、橘黄小喙与细脚爪
 */
export function createFluffyChickGeometry() {
  const DOWN = ['#E8C55B', '#F4DF89'];
  const FOOT = '#DC8E34';
  const chick = createPartBuilder([0, 0, 0]);

  chick.add(loft([
    [-0.078, 0.105, 0.026, 0.028],
    [0.0, 0.098, 0.070, 0.066],
    [0.062, 0.115, 0.046, 0.048]
  ], 4, DOWN, false));

  chick.add(octa([0, 0.175, 0.055], [0.056, 0.054, 0.056]), '#F3DC80');
  chick.add(wedge([
    [-0.014, 0.176, 0.095],
    [0.014, 0.176, 0.095],
    [0, 0.168, 0.140],
    [0, 0.162, 0.095]
  ]), FOOT);
  chick.add(wedge([
    [-0.018, 0.12, -0.065],
    [0, 0.155, -0.115],
    [0.018, 0.12, -0.065],
    [0, 0.105, -0.05]
  ]), '#DFB84C');

  for (const s of [-1, 1]) {
    chick.add(wedge([
      [s * 0.052, 0.115, 0.025],
      [s * 0.078, 0.108, -0.032],
      [s * 0.052, 0.085, -0.025],
      [s * 0.042, 0.10, 0.0]
    ]), '#DFBA52');
    chick.add(wedge([
      [s * 0.028 - 0.008, 0.056, 0.0],
      [s * 0.028 + 0.008, 0.056, 0.0],
      [s * 0.028, 0.008, 0.036],
      [s * 0.028, 0.008, -0.008]
    ]), FOOT);
  }
  return chick.finish('qh-fluffy-chick');
}

/**
 * 柴垛大公鸡：昂首阔胸赤褐羽衣 + 金红蓑羽领 + 五道拱弯墨绿尾羽 + 高耸红冠
 */
export function createRoosterParts() {
  const PLUME = ['#582F22', '#9D462B', '#B85A34', '#D18236'];
  const HACKLE = '#D68937';
  const TAIL_DARK = '#1C312B';
  const TAIL_SHEEN = '#29493E';
  const COMB = '#C62F26';
  const LEG = '#C9953B';

  const body = createPartBuilder([0, 0, 0]);
  body.add(loft([
    [-0.28, 0.36, 0.04, 0.07],
    [-0.14, 0.32, 0.17, 0.16],
    [0.04, 0.33, 0.19, 0.19],
    [0.18, 0.39, 0.13, 0.15],
    [0.24, 0.44, 0.08, 0.10]
  ], 5, PLUME));

  // Sturdy legs & claws on torso; copper-bronze wings are articulated separately for pre-crow wing-flap
  for (const s of [-1, 1]) {
    body.add(sweep([
      [s * 0.078, 0.22, 0.01, 0.023],
      [s * 0.080, 0.024, 0.005, 0.014]
    ], 3, null, false), LEG);
    body.add(wedge([
      [s * 0.080 - 0.034, 0.014, 0.078],
      [s * 0.080 + 0.034, 0.014, 0.078],
      [s * 0.080, 0.024, 0.005],
      [s * 0.080, 0.014, -0.050]
    ]), LEG);
  }

  // Three sweeping arched sickle tail plumes + two dark side plumes
  const sickleSpecs = [
    [0, 0.40, -0.22, 0.030, -0.34, 0.64, -0.45, 0.42, TAIL_SHEEN],
    [-0.045, 0.39, -0.23, 0.024, -0.38, 0.58, -0.48, 0.38, TAIL_DARK],
    [0.045, 0.39, -0.23, 0.024, -0.38, 0.58, -0.48, 0.38, TAIL_DARK]
  ];
  for (const [sx, sy, sz, w, mz, py, ez, ey, col] of sickleSpecs) {
    body.add(sweep([
      [sx, sy, sz, w, w * 1.4],
      [sx * 1.3, py, mz, w * 0.9, w * 1.6],
      [sx * 1.6, ey, ez, 0.004, 0.010]
    ], 3, null, false), col);
  }
  for (const s of [-1, 1]) {
    body.add(wedge([
      [s * 0.06, 0.37, -0.22],
      [s * 0.14, 0.48, -0.40],
      [s * 0.15, 0.36, -0.43],
      [0, 0.40, -0.25]
    ]), TAIL_SHEEN);
  }
  const bodyGeo = body.finish('qh-rooster-body');

  // Rooster Neck & Head (pivot at chest shoulder)
  const neckPivot = [0, 0.41, 0.13];
  const head = createPartBuilder(neckPivot);
  head.add(sweep([
    [0, 0.40, 0.13, 0.10],
    [0, 0.52, 0.18, 0.082],
    [0, 0.61, 0.21, 0.065]
  ], 5, [PLUME[2], HACKLE], false));
  head.add(octa([0, 0.635, 0.22], [0.082, 0.086, 0.090]), HACKLE);
  head.add(wedge([
    [-0.026, 0.632, 0.285],
    [0.026, 0.632, 0.285],
    [0, 0.610, 0.395],
    [0, 0.602, 0.285]
  ]), LEG);

  // Tall 4-point crimson crown comb
  for (let i = 0; i < 4; i++) {
    const h = i === 1 || i === 2 ? 0.056 : 0.038;
    head.add(wedge([
      [-0.014, 0.70, 0.155 + i * 0.036],
      [0.014, 0.70, 0.155 + i * 0.036],
      [0, 0.70 + h, 0.172 + i * 0.036],
      [0, 0.70, 0.190 + i * 0.036]
    ]), COMB);
  }
  for (const s of [-1, 1]) {
    head.add(wedge([
      [s * 0.014, 0.58, 0.265],
      [s * 0.038, 0.58, 0.285],
      [s * 0.026, 0.52, 0.275],
      [s * 0.020, 0.56, 0.295]
    ]), COMB);
    head.add(wedge([
      [s * 0.070, 0.655, 0.242],
      [s * 0.084, 0.655, 0.256],
      [s * 0.070, 0.668, 0.260],
      [s * 0.066, 0.642, 0.260]
    ]), INK);
  }
  const headGeo = head.finish('qh-rooster-head');

  const buildWing = (s, name) => {
    const pivot = [s * 0.145, 0.40, 0.08];
    const w = createPartBuilder(pivot);
    w.add(loft([
      [-0.16, 0.35, 0.03, 0.05, s * 0.16],
      [-0.01, 0.35, 0.06, 0.10, s * 0.185],
      [0.12, 0.38, 0.045, 0.08, s * 0.16]
    ], 4, ['#6A2E1E', '#B85B33'], false));
    w.add(wedge([
      [s * 0.155, 0.375, -0.11],
      [s * 0.182, 0.335, -0.12],
      [s * 0.148, 0.305, -0.24],
      [s * 0.138, 0.355, -0.13]
    ]), '#4B2015');
    return { geo: w.finish(name), pivot };
  };
  const wingL = buildWing(-1, 'qh-rooster-wing-l');
  const wingR = buildWing(1, 'qh-rooster-wing-r');

  return {
    bodyGeo,
    headGeo,
    wingLGeo: wingL.geo,
    wingRGeo: wingR.geo,
    neckPivot,
    wingLPivot: wingL.pivot,
    wingRPivot: wingR.pivot
  };
}

/**
 * 池畔水牛（与扶犁耕牛同脉的江南青苍水牛：圆浑肋桶 + 高耸鬐甲肩峰 + 浅苍下腹与月牙白颈纹 +
 * 粗壮前颈 + 横棱弯月双大角 + 亮睑双眸 + 独立甩耳摆尾 + 双节屈膝四肢配浅灰白下袜与分趾偶蹄）
 */
export function createWaterBuffaloParts() {
  // 避纯黑死灰（线性反射率 >= 0.12），阴雨昏暮下仍见清晰的平涂块面与青苍层次
  const HIDE_BANDS = ['#5E574E', '#686056', '#72695E', '#675F55', '#766D61', '#6E665B'];
  const HIDE_HUMP = ['#70675B', '#7C7265'];
  const BELLY = '#887E70';
  const DEWLAP = ['#7E7567', '#8F8576'];
  const CHEVRON = '#DCD3C4';
  const CHEVRON_LO = '#CEC4B3';
  const HIDE_NECK = ['#6B6358', '#70685D'];
  const HIDE_HEAD = ['#6F665B', '#665E54', '#5E574E', '#544E47', '#4B4547'];
  const MUZZLE_BEL = '#5D5652';
  const HORN = ['#887D6C', '#6A6257', '#504A42', '#38342F'];
  const HORN_BOSS = '#857A69';
  const EYE_INK = '#262320';
  const EYE_RIM = '#C6BDB0';
  const NOSTRIL = '#2B2627';
  const EAR_OUT = '#60584E';
  const EAR_IN = '#987F72';
  const HIDE_UPPER_LEG = ['#686056', '#5F584F'];
  const HIDE_STOCKING = ['#948B7D', '#837B6E'];
  const HOOF = '#36312C';
  const TAIL_COL = ['#635B51', '#514A42'];
  const TAIL_SWITCH = '#342F2A';

  // 1. 雕塑级七段八棱躯干（坐骨圆臀 → 宽胯 → 肋桶 → 深胸）+ 鬐甲肩峰 + 胸垂浅苍纹
  const body = createPartBuilder([0, 0, 0]);
  body.add(loft([
    [-0.68, 0.05, 0.14, 0.15],
    [-0.46, 0.05, 0.31, 0.27],
    [-0.18, 0.03, 0.31, 0.28],
    [0.08, 0.02, 0.36, 0.31],
    [0.32, 0.04, 0.34, 0.32],
    [0.50, 0.05, 0.25, 0.25],
    [0.62, 0.04, 0.15, 0.16]
  ], 8, HIDE_BANDS, true, BELLY));
  // 高耸鬐甲肩峰（水牛标志性背廓，起落顺滑嵌入脊背）
  body.add(loft([
    [0.10, 0.25, 0.13, 0.08],
    [0.32, 0.33, 0.16, 0.11],
    [0.50, 0.24, 0.11, 0.08]
  ], 6, HIDE_HUMP, false));
  // 胸垂与前胸浅苍过渡
  body.add(loft([
    [0.18, -0.17, 0.050, 0.11],
    [0.38, -0.20, 0.058, 0.11],
    [0.58, -0.11, 0.044, 0.08]
  ], 5, DEWLAP, false, CHEVRON_LO));
  const bodyGeo = body.finish('qh-buffalo-body');

  // 2. 粗壮前颈（带水牛月牙白颈纹）+ 宽额阔吻牛首 + 横棱弯月双大角 + 有神双目
  const head = createPartBuilder([0, 0, 0]);
  head.add(loft([
    [-0.08, -0.01, 0.20, 0.21],
    [0.08, 0.02, 0.18, 0.19],
    [0.22, 0.05, 0.15, 0.16]
  ], 6, HIDE_NECK, false, CHEVRON));
  head.add(loft([
    [0.17, 0.08, 0.145, 0.125],
    [0.27, 0.10, 0.175, 0.145],
    [0.38, 0.05, 0.145, 0.125],
    [0.49, -0.01, 0.122, 0.095],
    [0.57, -0.04, 0.135, 0.088],
    [0.63, -0.045, 0.105, 0.068]
  ], 6, HIDE_HEAD, true, MUZZLE_BEL));
  for (const s of [-1, 1]) {
    // 角座横棱与标志性广展弯月双大角
    head.add(octa([s * 0.135, 0.132, 0.255], [0.064, 0.048, 0.056]), HORN_BOSS);
    head.add(sweep([
      [s * 0.135, 0.132, 0.255, 0.060, 0.044],
      [s * 0.305, 0.142, 0.175, 0.048, 0.036],
      [s * 0.445, 0.178, 0.030, 0.036, 0.028],
      [s * 0.465, 0.245, -0.115, 0.024, 0.020],
      [s * 0.345, 0.345, -0.185, 0.006, 0.006]
    ], 5, HORN, false));
    // 温润墨眸 + 浅色下睑点睛 + 阔鼻孔
    head.add(octa([s * 0.150, 0.068, 0.352], [0.024, 0.025, 0.026]), EYE_INK);
    head.add(wedge([
      [s * 0.140, 0.046, 0.336],
      [s * 0.168, 0.052, 0.352],
      [s * 0.146, 0.058, 0.376],
      [s * 0.138, 0.044, 0.362]
    ]), EYE_RIM);
    head.add(wedge([
      [s * 0.058, -0.018, 0.592],
      [s * 0.094, -0.022, 0.606],
      [s * 0.072, -0.006, 0.618],
      [s * 0.068, -0.036, 0.612]
    ]), NOSTRIL);
  }
  const headGeo = head.finish('qh-buffalo-head');

  // 3. 竹叶形双耳（局部原点在耳根，附暖粉耳廓内面）
  const buildEar = (s, name) => {
    const ear = createPartBuilder([0, 0, 0]);
    ear.add(sweep([
      [0, 0, 0, 0.032, 0.024],
      [s * 0.10, -0.010, -0.014, 0.044, 0.022],
      [s * 0.20, -0.028, -0.018, 0.008, 0.006]
    ], 3, [EAR_OUT, '#524B43'], false));
    ear.add(wedge([
      [s * 0.03, -0.004, 0.012],
      [s * 0.15, -0.020, 0.004],
      [s * 0.10, -0.032, -0.010],
      [s * 0.05, -0.022, 0.014]
    ]), EAR_IN);
    return ear.finish(name);
  };
  const earLGeo = buildEar(-1, 'qh-buffalo-ear-l');
  const earRGeo = buildEar(1, 'qh-buffalo-ear-r');

  // 4. 独立垂弧牛尾与深色尾帚（枢轴在臀端尾根）
  const tail = createPartBuilder([0, 0, 0]);
  tail.add(sweep([
    [0, 0, 0, 0.032],
    [0.010, -0.20, -0.10, 0.022],
    [0.020, -0.44, -0.11, 0.014]
  ], 3, TAIL_COL, false));
  tail.add(octa([0.020, -0.50, -0.11], [0.038, 0.072, 0.036]), TAIL_SWITCH);
  const tailGeo = tail.finish('qh-buffalo-tail');

  // 5. 双节解剖四肢（前腕节 / 后飞节，下段浅灰白水牛袜管骨 + 分趾偶蹄，站立总高 0.70m，卧歇曲膝贴地不陷土）
  const addClovenHoof = (builder, cy, cz) => {
    for (const toe of [-1, 1]) {
      builder.add(wedge([
        [toe * 0.025, cy + 0.012, cz - 0.036],
        [toe * 0.046, cy - 0.070, cz + 0.046],
        [toe * 0.006, cy - 0.070, cz + 0.048],
        [toe * 0.024, cy - 0.070, cz - 0.040]
      ]), HOOF);
    }
  };

  // 前肢上段：肩至腕节 [0, -0.32, +0.015]
  const foreUpper = createPartBuilder([0, 0, 0]);
  foreUpper.add(sweep([
    [0, 0.04, 0, 0.105, 0.120],
    [0, -0.15, 0.008, 0.076, 0.084],
    [0, -0.32, 0.015, 0.054, 0.056]
  ], 4, HIDE_UPPER_LEG, false));
  foreUpper.add(octa([0, -0.32, 0.020], [0.056, 0.052, 0.058]), '#726A5F');
  const foreUpperGeo = foreUpper.finish('qh-buffalo-fore-upper');

  // 前肢下段：腕节至偶蹄底 y = -0.32（管骨下端顺滑衔入偶蹄冠，无隙缝）
  const foreLower = createPartBuilder([0, 0, 0]);
  foreLower.add(sweep([
    [0, 0.015, 0, 0.050, 0.052],
    [0, -0.135, 0.005, 0.043, 0.045],
    [0, -0.275, 0.012, 0.047, 0.049]
  ], 4, HIDE_STOCKING, false));
  addClovenHoof(foreLower, -0.25, 0.012);
  const foreLowerGeo = foreLower.finish('qh-buffalo-fore-lower');

  // 后肢上段：髋至飞节 [0, -0.34, -0.075]
  const hindUpper = createPartBuilder([0, 0, 0]);
  hindUpper.add(sweep([
    [0, 0.04, 0.01, 0.115, 0.142],
    [0, -0.16, -0.034, 0.082, 0.100],
    [0, -0.34, -0.075, 0.052, 0.060]
  ], 4, HIDE_UPPER_LEG, false));
  hindUpper.add(octa([0, -0.33, -0.095], [0.048, 0.052, 0.062]), '#726A5F');
  const hindUpperGeo = hindUpper.finish('qh-buffalo-hind-upper');

  // 后肢下段：飞节至偶蹄底 y = -0.32（管骨下端顺滑衔入偶蹄冠，无隙缝）
  const hindLower = createPartBuilder([0, 0, 0]);
  hindLower.add(sweep([
    [0, 0.015, 0, 0.050, 0.054],
    [0, -0.135, 0.030, 0.043, 0.046],
    [0, -0.275, 0.060, 0.047, 0.049]
  ], 4, HIDE_STOCKING, false));
  addClovenHoof(hindLower, -0.25, 0.062);
  const hindLowerGeo = hindLower.finish('qh-buffalo-hind-lower');

  return {
    bodyGeo,
    headGeo,
    earLGeo,
    earRGeo,
    tailGeo,
    foreUpperGeo,
    foreLowerGeo,
    hindUpperGeo,
    hindLowerGeo,
    legGeo: foreLowerGeo
  };
}

/**
 * 牛背白鹭（修长 S 形曲颈 + 垂羽水滴身 + 敛翼雪羽 + 尖黄长喙）
 */
export function createWhiteEgretParts() {
  const SNOW = ['#F7F5EE', '#ECE9DF', '#F4F2EA'];
  const LEG = '#C9963B';
  const BILL = '#DF952C';

  const body = createPartBuilder([0, 0, 0]);
  for (const s of [-1, 1]) {
    body.add(sweep([
      [s * 0.028, 0.16, -0.01, 0.011],
      [s * 0.026, 0.012, 0.005, 0.008]
    ], 3, null, false), LEG);
    body.add(wedge([
      [s * 0.026 - 0.022, 0.006, 0.045],
      [s * 0.026 + 0.022, 0.006, 0.045],
      [s * 0.026, 0.014, 0.002],
      [s * 0.026, 0.006, -0.025]
    ]), LEG);
  }
  // Teardrop plumed body + folded wings
  body.add(loft([
    [-0.17, 0.16, 0.018, 0.020],
    [-0.06, 0.19, 0.064, 0.058],
    [0.05, 0.21, 0.068, 0.064],
    [0.13, 0.22, 0.038, 0.042]
  ], 5, SNOW, false, '#E0DDD2'));
  for (const s of [-1, 1]) {
    body.add(wedge([
      [s * 0.058, 0.22, 0.08],
      [s * 0.075, 0.195, -0.05],
      [s * 0.022, 0.165, -0.15],
      [s * 0.040, 0.21, -0.02]
    ]), '#FAF9F4');
  }
  const bodyGeo = body.finish('qh-egret-body');

  // S-curved slender neck + plumed head + pointed yellow bill (pivot at [0, 0.22, 0.10])
  const neckHead = createPartBuilder([0, 0, 0]);
  neckHead.add(sweep([
    [0, -0.01, 0, 0.028],
    [0, 0.065, -0.026, 0.019],
    [0, 0.145, 0.012, 0.017],
    [0, 0.205, 0.042, 0.022]
  ], 4, SNOW, false));
  neckHead.add(octa([0, 0.215, 0.052], [0.028, 0.028, 0.036]), '#FAF8F2');
  // Delicate nape breeding plume
  neckHead.add(wedge([
    [-0.008, 0.225, 0.025],
    [0.008, 0.225, 0.025],
    [0, 0.205, -0.065],
    [0, 0.212, 0.020]
  ]), '#EFECE2');
  // Pointed yellow bill
  neckHead.add(wedge([
    [-0.011, 0.218, 0.080],
    [0.011, 0.218, 0.080],
    [0, 0.204, 0.205],
    [0, 0.202, 0.080]
  ]), BILL);
  const headGeo = neckHead.finish('qh-egret-head');

  return { bodyGeo, headGeo };
}

/**
 * 柴门大黄狗（中华田园黄犬：深胸收腰赭黄躯干 + 浅白胸腹 + 警觉立/折耳 + 上卷摇尾 + 四肢）
 */
export function createYellowDogParts() {
  const COAT = ['#BC8440', '#C9924C', '#C28A45'];
  const PALE_CHEST = '#E7D1A8';
  const EAR_COL = '#885A2C';
  const NOSE_COL = '#2A221D';

  const body = createPartBuilder([0, 0, 0]);
  body.add(loft([
    [-0.25, 0.02, 0.085, 0.088],
    [-0.08, 0.01, 0.095, 0.095],
    [0.10, 0.02, 0.118, 0.122],
    [0.24, 0.04, 0.092, 0.105]
  ], 5, COAT, true, PALE_CHEST));
  const bodyGeo = body.finish('qh-dog-body');

  const head = createPartBuilder([0, 0, 0]);
  head.add(octa([0, 0.03, 0.04], [0.088, 0.084, 0.092]), '#C68F4A');
  head.add(octa([0, -0.02, 0.02], [0.072, 0.056, 0.068]), PALE_CHEST);
  // Tapered snout & dark wet nose
  head.add(wedge([
    [-0.046, 0.028, 0.10],
    [0.046, 0.028, 0.10],
    [0, 0.008, 0.215],
    [0, -0.026, 0.105]
  ]), '#B47D3C');
  head.add(wedge([
    [-0.020, 0.020, 0.185],
    [0.020, 0.020, 0.185],
    [0, 0.016, 0.228],
    [0, -0.004, 0.192]
  ]), NOSE_COL);
  for (const s of [-1, 1]) {
    head.add(wedge([
      [s * 0.058, 0.048, 0.088],
      [s * 0.072, 0.048, 0.102],
      [s * 0.060, 0.060, 0.105],
      [s * 0.056, 0.036, 0.105]
    ]), INK);
  }
  const headGeo = head.finish('qh-dog-head');

  const ear = createPartBuilder([0, 0, 0]);
  ear.add(wedge([
    [-0.024, 0, 0.018],
    [0.024, 0, 0.018],
    [0, 0.105, -0.012],
    [0, 0.015, -0.024]
  ]), EAR_COL);
  const earGeo = ear.finish('qh-dog-ear');

  // Upward-curling sickle tail (金钱镰刀尾)
  const tail = createPartBuilder([0, 0, 0]);
  tail.add(sweep([
    [0, 0, 0, 0.030],
    [0, 0.10, -0.085, 0.025],
    [0, 0.20, -0.045, 0.015]
  ], 3, ['#BA8340', '#D9BE92'], false));
  tail.add(wedge([
    [-0.014, 0.19, -0.050],
    [0.014, 0.19, -0.050],
    [0, 0.235, -0.015],
    [0, 0.205, -0.062]
  ]), PALE_CHEST);
  const tailGeo = tail.finish('qh-dog-tail');

  // Articulated tapered leg + cream-tipped paw (hip/shoulder at [0,0,0], paw sole at y = -0.214)
  const leg = createPartBuilder([0, 0, 0]);
  leg.add(sweep([
    [0, 0.01, 0, 0.036],
    [0, -0.195, 0.006, 0.017]
  ], 4, ['#BE8744'], false));
  leg.add(octa([0, -0.198, 0.020], [0.024, 0.016, 0.034]), PALE_CHEST);
  const legGeo = leg.finish('qh-dog-leg');

  return { bodyGeo, headGeo, earGeo, tailGeo, legGeo };
}

/**
 * 堂前屋檐双燕（玄青羽背 + 赭红颔喉 + 雪白胸腹 + 深叉剪尾 + 掠掠尖翼）
 */
export function createSwallowParts() {
  const BACK = '#1E293B';
  const WING = '#28374E';
  const THROAT = '#B84A32';
  const BELLY = '#F0EDE5';

  const body = createPartBuilder([0, 0, 0]);
  body.add(loft([
    [-0.055, 0.004, 0.016, 0.014],
    [0.0, 0.0, 0.032, 0.026],
    [0.052, 0.006, 0.024, 0.022]
  ], 3, [BACK, BACK], false, BELLY));
  // Rust-chestnut chin/throat & sleek head + tiny beak
  body.add(wedge([
    [-0.020, 0.014, 0.046],
    [0.020, 0.014, 0.046],
    [0, 0.008, 0.088],
    [0, -0.014, 0.054]
  ]), THROAT);
  body.add(wedge([
    [-0.020, 0.022, 0.044],
    [0.020, 0.022, 0.044],
    [0, 0.010, 0.094],
    [0, 0.008, 0.048]
  ]), BACK);
  // Iconic forked scissor tail (深叉剪尾)
  for (const s of [-1, 1]) {
    body.add(wedge([
      [s * 0.006, 0.006, -0.048],
      [s * 0.022, 0.004, -0.052],
      [s * 0.046, 0.012, -0.155],
      [s * 0.014, -0.002, -0.072]
    ]), '#182232');
  }
  const bodyGeo = body.finish('qh-swallow-body');

  // Swept-back pointed sickle wings (pivot at shoulder)
  const wingL = createPartBuilder([0, 0, 0]);
  wingL.add(wedge([
    [0, 0.005, 0.032],
    [0, -0.004, -0.028],
    [-0.175, 0.008, -0.068],
    [-0.078, 0.002, 0.016]
  ]), WING);
  const wingLGeo = wingL.finish('qh-swallow-wing-l');

  const wingR = createPartBuilder([0, 0, 0]);
  wingR.add(wedge([
    [0, 0.005, 0.032],
    [0, -0.004, -0.028],
    [0.175, 0.008, -0.068],
    [0.078, 0.002, 0.016]
  ]), WING);
  const wingRGeo = wingR.finish('qh-swallow-wing-r');

  return { bodyGeo, wingLGeo, wingRGeo };
}

/**
 * 池面滑行水黾（修长梭形躯干 + 四支斜张点水长足）
 */
export function createWaterStriderGeometry() {
  const BODY_COL = '#484333';
  const LEG_COL = '#343024';
  const st = createPartBuilder([0, 0, 0]);
  st.add(wedge([
    [0, 0.018, 0.008],
    [-0.015, 0.004, 0],
    [0.015, 0.004, 0],
    [0, 0.006, 0.066]
  ]), BODY_COL);
  st.add(wedge([
    [0, 0.018, 0.008],
    [0.015, 0.004, 0],
    [-0.015, 0.004, 0],
    [0, 0.006, -0.066]
  ]), BODY_COL);
  for (const s of [-1, 1]) {
    // Swept mid skimming leg
    st.add(wedge([
      [s * 0.010, 0.008, 0.014],
      [s * 0.010, 0.004, 0.002],
      [s * 0.095, -0.008, 0.048],
      [s * 0.052, 0.009, 0.028]
    ]), LEG_COL);
    // Swept hind skimming leg
    st.add(wedge([
      [s * 0.010, 0.008, -0.010],
      [s * 0.010, 0.004, -0.022],
      [s * 0.088, -0.008, -0.068],
      [s * 0.048, 0.009, -0.038]
    ]), LEG_COL);
  }
  return st.finish('qh-water-strider');
}

/**
 * 零堆分配单网格刚体关节合批器：将多件雕刻动物部件写入单一 BufferGeometry（1 draw call），
 * 保持法线有限、顶点色丰富、暂停时零更新。
 */
export function createRigidBatchMesh(slotGeos, material, name) {
  let totalVerts = 0;
  const slots = slotGeos.map(srcGeo => {
    const posAttr = srcGeo.getAttribute('position');
    const norAttr = srcGeo.getAttribute('normal');
    const colAttr = srcGeo.getAttribute('color');
    const count = posAttr.count;
    const slot = {
      offset: totalVerts * 3,
      count,
      srcPos: new Float32Array(posAttr.array),
      srcNor: new Float32Array(norAttr.array),
      srcCol: new Float32Array(colAttr.array)
    };
    totalVerts += count;
    return slot;
  });

  const posBuf = new Float32Array(totalVerts * 3);
  const norBuf = new Float32Array(totalVerts * 3);
  const colBuf = new Float32Array(totalVerts * 3);
  for (let s = 0; s < slots.length; s++) {
    const sl = slots[s];
    colBuf.set(sl.srcCol, sl.offset);
    for (let i = 0; i < sl.count; i++) {
      norBuf[sl.offset + i * 3 + 1] = 1;
    }
  }

  const geo = new THREE.BufferGeometry();
  // BufferAttribute 直接共享缓冲引用；Float32BufferAttribute 会拷贝数组，
  // 会使 writePart 对 posBuf/norBuf 的逐帧修改到不了 geometry（牛身塌在原点）。
  const posAttr = new THREE.BufferAttribute(posBuf, 3);
  const norAttr = new THREE.BufferAttribute(norBuf, 3);
  const colAttr = new THREE.BufferAttribute(colBuf, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  norAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('normal', norAttr);
  geo.setAttribute('color', colAttr);

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = name;
  mesh.userData.dynamic = true;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = true;

  const lastTx = new Float64Array(slots.length * 9).fill(NaN);
  let batchDirty = false;

  // Euler 'YXZ': R = Ry(ry) * Rx(rx) * Rz(rz)
  function writePart(slotIdx, tx, ty, tz, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    const tb = slotIdx * 9;
    if (
      Math.abs(lastTx[tb] - tx) < 1e-5 &&
      Math.abs(lastTx[tb + 1] - ty) < 1e-5 &&
      Math.abs(lastTx[tb + 2] - tz) < 1e-5 &&
      Math.abs(lastTx[tb + 3] - rx) < 1e-5 &&
      Math.abs(lastTx[tb + 4] - ry) < 1e-5 &&
      Math.abs(lastTx[tb + 5] - rz) < 1e-5 &&
      Math.abs(lastTx[tb + 6] - sx) < 1e-5 &&
      Math.abs(lastTx[tb + 7] - sy) < 1e-5 &&
      Math.abs(lastTx[tb + 8] - sz) < 1e-5
    ) {
      return;
    }
    lastTx[tb] = tx; lastTx[tb + 1] = ty; lastTx[tb + 2] = tz;
    lastTx[tb + 3] = rx; lastTx[tb + 4] = ry; lastTx[tb + 5] = rz;
    lastTx[tb + 6] = sx; lastTx[tb + 7] = sy; lastTx[tb + 8] = sz;
    batchDirty = true;

    const sl = slots[slotIdx];
    const cx = Math.cos(rx), sxr = Math.sin(rx);
    const cy = Math.cos(ry), syr = Math.sin(ry);
    const cz = Math.cos(rz), szr = Math.sin(rz);
    const r00 = cy * cz + syr * sxr * szr;
    const r01 = cz * syr * sxr - cy * szr;
    const r02 = cx * syr;
    const r10 = cx * szr;
    const r11 = cx * cz;
    const r12 = -sxr;
    const r20 = cy * sxr * szr - cz * syr;
    const r21 = syr * szr + cy * cz * sxr;
    const r22 = cy * cx;
    const sp = sl.srcPos, sn = sl.srcNor;
    let o = sl.offset;
    for (let i = 0, n = sl.count * 3; i < n; i += 3, o += 3) {
      const lx = sp[i] * sx, ly = sp[i + 1] * sy, lz = sp[i + 2] * sz;
      posBuf[o] = r00 * lx + r01 * ly + r02 * lz + tx;
      posBuf[o + 1] = r10 * lx + r11 * ly + r12 * lz + ty;
      posBuf[o + 2] = r20 * lx + r21 * ly + r22 * lz + tz;
      const nx = sn[i], ny = sn[i + 1], nz = sn[i + 2];
      norBuf[o] = r00 * nx + r01 * ny + r02 * nz;
      norBuf[o + 1] = r10 * nx + r11 * ny + r12 * nz;
      norBuf[o + 2] = r20 * nx + r21 * ny + r22 * nz;
    }
  }

  function hidePart(slotIdx) {
    writePart(slotIdx, 0, -50, 0, 0, 0, 0, 0, 0, 0);
  }

  function commit() {
    if (!batchDirty) return;
    batchDirty = false;
    posAttr.needsUpdate = true;
    norAttr.needsUpdate = true;
  }

  return { mesh, geo, writePart, hidePart, commit, triangles: totalVerts / 3 };
}
