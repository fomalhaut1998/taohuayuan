// 四大节气节令系统（清明 · 插柳放鸢、夏至 · 荷亭浮瓜、秋分 · 古社报谷、冬至 · 围炉暖灯）
// 严格遵循低多边形合批规范（当前节令仅 1-2 draw call，非节令 0 负担，dt === 0 严格冻结，无控制台输出）
import * as THREE from 'three';
import dialogueTrees from '../data/dialogue-trees.json' with { type: 'json' };
import { interactionAllowed, mysteryUiPaused, storyBusy } from './mysteries.js';

const TAU = Math.PI * 2;
const FESTIVALS = dialogueTrees.festivals || {};
export const FESTIVAL_ORDER = Object.freeze(['清明', '夏至', '秋分', '冬至']);

// 与 world-clock.js 的 SEASON_ANCHOR_DATE 精准对应的节令历日
export const FESTIVAL_CALENDAR = Object.freeze({
  清明: { season: 'spring', dayCount: 1 },
  夏至: { season: 'summer', dayCount: 10 },
  秋分: { season: 'autumn', dayCount: 6 },
  冬至: { season: 'winter', dayCount: 2 }
});

function createPropBaker() {
  const pos = [];
  const col = [];
  const cA = new THREE.Color();
  const cB = new THREE.Color();
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();

  function addGeo(geo, hexLo, hexHi, mat4) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.attributes.position;
    let minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const span = Math.max(0.001, maxY - minY);
    cA.set(hexLo);
    cB.set(hexHi || hexLo);
    for (let i = 0; i < p.count; i += 3) {
      v0.fromBufferAttribute(p, i);
      v1.fromBufferAttribute(p, i + 1);
      v2.fromBufferAttribute(p, i + 2);
      const t0 = (v0.y - minY) / span;
      const t1 = (v1.y - minY) / span;
      const t2 = (v2.y - minY) / span;
      if (mat4) {
        v0.applyMatrix4(mat4);
        v1.applyMatrix4(mat4);
        v2.applyMatrix4(mat4);
      }
      pos.push(v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z);
      for (const t of [t0, t1, t2]) {
        col.push(
          cA.r + (cB.r - cA.r) * t,
          cA.g + (cB.g - cA.g) * t,
          cA.b + (cB.b - cA.b) * t
        );
      }
    }
    if (g !== geo) g.dispose();
  }

  function addBeam(a, b, r0, r1, sides, hexLo, hexHi) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz) || 0.001;
    const cyl = new THREE.CylinderGeometry(r1, r0, len, sides, 1, false);
    const up = new THREE.Vector3(0, 1, 0);
    const dir = new THREE.Vector3(dx / len, dy / len, dz / len);
    const q = new THREE.Quaternion().setFromUnitVectors(up, dir);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3((a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5),
      q,
      new THREE.Vector3(1, 1, 1)
    );
    addGeo(cyl, hexLo, hexHi, m);
    cyl.dispose();
  }

  function addTri(a, b, c, hex) {
    cA.set(hex);
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    col.push(cA.r, cA.g, cA.b, cA.r, cA.g, cA.b, cA.r, cA.g, cA.b);
  }

  function addQuad(a, b, c, d, hex) {
    addTri(a, b, c, hex);
    addTri(a, c, d, hex);
  }

  function build() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  }

  return { addGeo, addBeam, addTri, addQuad, build };
}

function buildSwallowKiteGeometry() {
  const b = createPropBaker();
  // 朱墨燕形纸鸢（含宽翼、燕尾叉与两根飘带）
  b.addTri([0, 0.04, 0.52], [-0.88, -0.02, -0.08], [0, 0, -0.22], '#EFE6D2');
  b.addTri([0, 0.04, 0.52], [0, 0, -0.22], [0.88, -0.02, -0.08], '#EFE6D2');
  // 燕翼朱砂边饰与墨羽
  b.addTri([-0.14, 0.025, 0.34], [-0.88, -0.02, -0.08], [-0.42, 0, -0.18], '#B64737');
  b.addTri([0.14, 0.025, 0.34], [0.42, 0, -0.18], [0.88, -0.02, -0.08], '#B64737');
  // 燕尾剪叉
  b.addTri([0, 0, -0.18], [-0.36, -0.04, -0.68], [-0.06, -0.02, -0.44], '#39342F');
  b.addTri([0, 0, -0.18], [0.06, -0.02, -0.44], [0.36, -0.04, -0.68], '#39342F');
  // 双青红飘带
  b.addQuad([-0.14, -0.03, -0.50], [-0.08, -0.03, -0.50], [-0.18, -0.24, -1.25], [-0.24, -0.24, -1.25], '#6A9468');
  b.addQuad([0.08, -0.03, -0.50], [0.14, -0.03, -0.50], [0.24, -0.24, -1.25], [0.18, -0.24, -1.25], '#C85E48');
  // 竹骨纵横
  b.addBeam([0, 0.04, 0.50], [0, -0.02, -0.46], 0.014, 0.012, 4, '#7E643E', '#9C8054');
  b.addBeam([-0.82, -0.01, -0.06], [0.82, -0.01, -0.06], 0.014, 0.014, 4, '#7E643E', '#9C8054');
  return b.build();
}

export function createSolarFestivals(options = {}) {
  const {
    world = null,
    field = null,
    village = null,
    props = null,
    leisureGrove = null,
    qinHanHomestead = null,
    getWorldClock = null,
    getPhenology = null,
    kinMemory = null,
    player = null,
    camera = null,
    sky = null,
    sound = null,
    mysteries = null,
    onCelebrate = null,
    doc = globalThis.document
  } = options;

  const group = new THREE.Group();
  group.name = 'solar-festivals';
  const sampleY = (x, z) => (field?.sample ? field.sample(x, z) : 0);

  const ownedGeos = [];
  const ownedMats = [];
  const festMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    flatShading: true,
    side: THREE.DoubleSide
  });
  ownedMats.push(festMat);

  // 解析村中自然地标锚点（避开房门与道路）
  const regions = leisureGrove?.layout?.regions || [];
  const socialReg = regions.find(r => r && (r.kind === 'social' || r.kind === 'social-tree')) || null;
  const pavilionReg = regions.find(r => r && r.kind === 'pavilion') || null;
  const threshMark = props?.marks?.find(m => m && m.kind === 'thresh') || null;
  const hearthSite = qinHanHomestead?.layout?.hearth || null;
  const pond = world?.terrain?.pond || { x: 68, z: -152, radius: 13, waterY: 0.85 };

  const spotAnchors = {
    清明: (() => {
      const x = socialReg ? socialReg.x + 2.6 : 33.5;
      const z = socialReg ? socialReg.z + 2.2 : -117.5;
      return { x, y: sampleY(x, z), z };
    })(),
    夏至: (() => {
      const x = pavilionReg ? pavilionReg.x + 2.35 : 60.5;
      const z = pavilionReg ? pavilionReg.z - 2.15 : -133.5;
      return { x, y: sampleY(x, z), z };
    })(),
    秋分: (() => {
      const x = socialReg ? socialReg.x - 2.55 : 29.0;
      const z = socialReg ? socialReg.z + 1.85 : -118.2;
      return { x, y: sampleY(x, z), z };
    })(),
    冬至: (() => {
      const x = hearthSite ? hearthSite.x + 2.5 : (threshMark ? threshMark.x + 2.4 : 40.5);
      const z = hearthSite ? hearthSite.z + 2.2 : (threshMark ? threshMark.z + 2.2 : -110.5);
      return { x, y: sampleY(x, z), z };
    })()
  };

  function makeStaticMesh(geo, name) {
    ownedGeos.push(geo);
    const m = new THREE.Mesh(geo, festMat);
    m.name = name;
    m.visible = false;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    group.add(m);
    return m;
  }

  // ---- 1. 清明：门檐插柳 + 清明插柳祈岁席 + 南陌燕形纸鸢 ----
  const qingmingMesh = (() => {
    const b = createPropBaker();
    const m = new THREE.Matrix4();
    const houses = village?.houseInfo || [];
    for (let hi = 0; hi < Math.min(6, houses.length); hi++) {
      const h = houses[hi];
      if (!h || !Number.isFinite(h.x) || !Number.isFinite(h.z)) continue;
      const rot = Number.isFinite(h.rot) ? h.rot : (Number.isFinite(h.yaw) ? h.yaw : 0);
      const hd = Number.isFinite(h.d) ? h.d : 5.0;
      const hh = Number.isFinite(h.h) ? h.h : 2.9;
      const gy = Number.isFinite(h.gy) ? h.gy : sampleY(h.x, h.z);
      const cr = Math.cos(rot), sr = Math.sin(rot);
      const front = hd * 0.5 + 0.14;
      const lxBase = h.x + sr * front;
      const lzBase = h.z + cr * front;
      const ly = gy + hh * 0.78;
      // 门楣两侧各插一束垂柳嫩枝
      for (const side of [-0.62, 0.62]) {
        const bx = lxBase + cr * side;
        const bz = lzBase - sr * side;
        b.addBeam([bx, ly, bz], [bx + cr * side * 0.18 + sr * 0.18, ly + 0.24, bz - sr * side * 0.18 + cr * 0.18], 0.014, 0.008, 4, '#5A7B3D', '#80A854');
        b.addBeam([bx + cr * side * 0.12 + sr * 0.14, ly + 0.18, bz - sr * side * 0.12 + cr * 0.14], [bx + cr * side * 0.24 + sr * 0.26, ly - 0.18, bz - sr * side * 0.24 + cr * 0.26], 0.012, 0.005, 4, '#6E9B4B', '#98C46A');
        b.addBeam([bx + cr * side * 0.08 + sr * 0.12, ly + 0.14, bz - sr * side * 0.08 + cr * 0.12], [bx + cr * side * 0.12 + sr * 0.22, ly - 0.24, bz - sr * side * 0.12 + cr * 0.22], 0.010, 0.004, 4, '#79A654', '#A2CC72');
      }
    }
    // 社树旁「清明插柳席」：青石矮案 + 满插垂柳的竹筒 + 素陶爵
    const a = spotAnchors.清明;
    const plinth = new THREE.BoxGeometry(0.92, 0.44, 0.64);
    m.identity().setPosition(a.x, a.y + 0.22, a.z);
    b.addGeo(plinth, '#7D8278', '#A6ACA0', m);
    plinth.dispose();
    const tube = new THREE.CylinderGeometry(0.11, 0.12, 0.34, 7);
    m.identity().setPosition(a.x - 0.16, a.y + 0.60, a.z);
    b.addGeo(tube, '#6D854A', '#98AE6B', m);
    tube.dispose();
    for (let k = 0; k < 5; k++) {
      const ang = (k / 5) * TAU + 0.3;
      const tipX = a.x - 0.16 + Math.cos(ang) * 0.26;
      const tipZ = a.z + Math.sin(ang) * 0.26;
      b.addBeam([a.x - 0.16, a.y + 0.72, a.z], [tipX, a.y + 1.06 + (k % 2) * 0.08, tipZ], 0.013, 0.006, 4, '#5C8240', '#8FB960');
      b.addBeam([tipX, a.y + 1.04, tipZ], [tipX + Math.cos(ang) * 0.14, a.y + 0.76, tipZ + Math.sin(ang) * 0.14], 0.011, 0.004, 4, '#7AA852', '#A4CE74');
    }
    const cup = new THREE.CylinderGeometry(0.068, 0.048, 0.09, 6);
    m.identity().setPosition(a.x + 0.22, a.y + 0.485, a.z + 0.06);
    b.addGeo(cup, '#A8674A', '#CC8966', m);
    cup.dispose();
    return makeStaticMesh(b.build(), 'festival-qingming');
  })();

  const kiteGeo = buildSwallowKiteGeometry();
  ownedGeos.push(kiteGeo);
  const kiteMesh = new THREE.Mesh(kiteGeo, festMat);
  kiteMesh.name = 'festival-qingming-kite';
  const kiteBaseX = 46;
  const kiteBaseZ = -84;
  const kiteBaseY = sampleY(kiteBaseX, kiteBaseZ) + 16.5;
  kiteMesh.position.set(kiteBaseX, kiteBaseY, kiteBaseZ);
  kiteMesh.visible = false;
  group.add(kiteMesh);

  // ---- 2. 夏至：六博亭畔「夏至浮瓜席」 + 美池浮水纸荷灯 ----
  const xiazhiMesh = (() => {
    const b = createPropBaker();
    const m = new THREE.Matrix4();
    const a = spotAnchors.夏至;
    // 矮木纳凉食案 + 四足
    const topGeo = new THREE.BoxGeometry(1.06, 0.07, 0.68);
    m.identity().setPosition(a.x, a.y + 0.42, a.z);
    b.addGeo(topGeo, '#7C5D3F', '#9D7B57', m);
    topGeo.dispose();
    for (const [lx, lz] of [[-0.44, -0.26], [0.44, -0.26], [-0.44, 0.26], [0.44, 0.26]]) {
      b.addBeam([a.x + lx, a.y, a.z + lz], [a.x + lx, a.y + 0.41, a.z + lz], 0.032, 0.028, 4, '#5E4630', '#795B3E');
    }
    // 剖开的朱瓤青皮冷瓜 + 青瓷酸梅茶壶 + 漆耳杯
    const melon = new THREE.SphereGeometry(0.14, 7, 5);
    m.identity().scale(new THREE.Vector3(1.15, 0.82, 1.0)).setPosition(a.x - 0.22, a.y + 0.54, a.z - 0.04);
    b.addGeo(melon, '#3E7442', '#649D5C', m);
    melon.dispose();
    const slice = new THREE.BoxGeometry(0.22, 0.09, 0.09);
    m.identity().makeRotationY(0.4).setPosition(a.x + 0.04, a.y + 0.50, a.z + 0.12);
    b.addGeo(slice, '#C94E44', '#DF6B5E', m);
    slice.dispose();
    const jug = new THREE.CylinderGeometry(0.06, 0.10, 0.22, 7);
    m.identity().setPosition(a.x + 0.30, a.y + 0.56, a.z - 0.08);
    b.addGeo(jug, '#6C8F84', '#92B5A8', m);
    jug.dispose();
    // 池岸浅水 6 盏纸荷灯
    const waterY = (pond.waterY ?? 0.85) + 0.035;
    const pr = (pond.waterRadius || pond.radius * 0.72) - 1.3;
    const petalCone = new THREE.ConeGeometry(0.14, 0.13, 6);
    const coreBall = new THREE.OctahedronGeometry(0.052, 0);
    for (let i = 0; i < 6; i++) {
      const ang = -2.2 + i * 0.52;
      const lx = pond.x + Math.cos(ang) * pr;
      const lz = pond.z + Math.sin(ang) * pr;
      m.identity().makeRotationX(Math.PI).setPosition(lx, waterY + 0.06, lz);
      b.addGeo(petalCone, '#E698AC', '#FCE4EB', m);
      m.identity().setPosition(lx, waterY + 0.10, lz);
      b.addGeo(coreBall, '#F5C96A', '#FFF2B8', m);
    }
    petalCone.dispose();
    coreBall.dispose();
    return makeStaticMesh(b.build(), 'festival-xiazhi');
  })();

  // ---- 3. 秋分：古樟社树「秋分报社席」（红帛祈愿、新穗金粟与报社醪坛） ----
  const qiufenMesh = (() => {
    const b = createPropBaker();
    const m = new THREE.Matrix4();
    const a = spotAnchors.秋分;
    const table = new THREE.BoxGeometry(1.16, 0.48, 0.72);
    m.identity().setPosition(a.x, a.y + 0.24, a.z);
    b.addGeo(table, '#787D72', '#9EA497', m);
    table.dispose();
    // 朱红报社桌布与两侧垂落红帛
    const cloth = new THREE.BoxGeometry(1.20, 0.04, 0.76);
    m.identity().setPosition(a.x, a.y + 0.49, a.z);
    b.addGeo(cloth, '#9D382B', '#BF4E3D', m);
    cloth.dispose();
    b.addQuad([a.x - 0.58, a.y + 0.48, a.z + 0.37], [a.x - 0.34, a.y + 0.48, a.z + 0.37], [a.x - 0.38, a.y + 0.12, a.z + 0.40], [a.x - 0.60, a.y + 0.12, a.z + 0.40], '#B54434');
    b.addQuad([a.x + 0.34, a.y + 0.48, a.z + 0.37], [a.x + 0.58, a.y + 0.48, a.z + 0.37], [a.x + 0.60, a.y + 0.12, a.z + 0.40], [a.x + 0.38, a.y + 0.12, a.z + 0.40], '#B54434');
    // 三束饱满金粟新穗
    for (let i = -1; i <= 1; i++) {
      b.addBeam([a.x - 0.28 + i * 0.10, a.y + 0.51, a.z - 0.08], [a.x - 0.28 + i * 0.14, a.y + 0.96, a.z - 0.12], 0.065, 0.032, 6, '#C59230', '#ECC454');
    }
    // 红泥封口报社新醪大陶坛 + 双耳杯
    const jar = new THREE.CylinderGeometry(0.11, 0.16, 0.30, 8);
    m.identity().setPosition(a.x + 0.24, a.y + 0.65, a.z - 0.04);
    b.addGeo(jar, '#84503B', '#A8694E', m);
    jar.dispose();
    const lid = new THREE.CylinderGeometry(0.115, 0.115, 0.05, 8);
    m.identity().setPosition(a.x + 0.24, a.y + 0.81, a.z - 0.04);
    b.addGeo(lid, '#B24333', '#CF5846', m);
    lid.dispose();
    const cup = new THREE.BoxGeometry(0.12, 0.06, 0.08);
    m.identity().setPosition(a.x + 0.04, a.y + 0.54, a.z + 0.16);
    b.addGeo(cup, '#332824', '#B44737', m);
    cup.dispose();
    return makeStaticMesh(b.build(), 'festival-qiufen');
  })();

  // ---- 4. 冬至：晒场「冬至围炉席」（松炭铜陶火盆 + 红纱木灯柱 + 暖醪栗糕案） ----
  const dongzhiMesh = (() => {
    const b = createPropBaker();
    const m = new THREE.Matrix4();
    const a = spotAnchors.冬至;
    // 三足暖炭火盆
    const bowl = new THREE.CylinderGeometry(0.36, 0.24, 0.24, 8);
    m.identity().setPosition(a.x, a.y + 0.28, a.z);
    b.addGeo(bowl, '#49423D', '#6A5F56', m);
    bowl.dispose();
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * TAU;
      b.addBeam([a.x + Math.cos(ang) * 0.22, a.y, a.z + Math.sin(ang) * 0.22], [a.x + Math.cos(ang) * 0.18, a.y + 0.22, a.z + Math.sin(ang) * 0.18], 0.036, 0.030, 5, '#3E3834', '#58504A');
    }
    // 炭火余烬丘
    const ember = new THREE.DodecahedronGeometry(0.22, 0);
    m.identity().scale(new THREE.Vector3(1.1, 0.45, 1.1)).setPosition(a.x, a.y + 0.40, a.z);
    b.addGeo(ember, '#B83D24', '#F29B44', m);
    ember.dispose();
    // 两侧冬至红灯柱
    const lanternGeo = new THREE.BoxGeometry(0.22, 0.30, 0.22);
    for (const side of [-1.05, 1.05]) {
      const px = a.x + side;
      const pz = a.z - 0.55;
      const py = sampleY(px, pz);
      b.addBeam([px, py, pz], [px, py + 1.85, pz], 0.045, 0.036, 5, '#594230', '#745942');
      b.addBeam([px, py + 1.80, pz], [px - side * 0.24, py + 1.80, pz], 0.025, 0.022, 4, '#594230', '#745942');
      m.identity().setPosition(px - side * 0.22, py + 1.56, pz);
      b.addGeo(lanternGeo, '#C24130', '#F0A458', m);
    }
    lanternGeo.dispose();
    // 温醪与米糕矮案
    const tbl = new THREE.BoxGeometry(0.84, 0.38, 0.54);
    m.identity().setPosition(a.x + 0.85, a.y + 0.19, a.z + 0.36);
    b.addGeo(tbl, '#6E5238', '#8D6C4C', m);
    tbl.dispose();
    const cake = new THREE.CylinderGeometry(0.14, 0.15, 0.08, 7);
    m.identity().setPosition(a.x + 0.72, a.y + 0.42, a.z + 0.36);
    b.addGeo(cake, '#D8C59A', '#F3E5BE', m);
    cake.dispose();
    const pot = new THREE.CylinderGeometry(0.065, 0.095, 0.18, 7);
    m.identity().setPosition(a.x + 1.00, a.y + 0.47, a.z + 0.34);
    b.addGeo(pot, '#7B4D3A', '#A1684E', m);
    pot.dispose();
    return makeStaticMesh(b.build(), 'festival-dongzhi');
  })();

  const festMeshes = {
    清明: qingmingMesh,
    夏至: xiazhiMesh,
    秋分: qiufenMesh,
    冬至: dongzhiMesh
  };

  // ---- 5. 庆节微粒池（闲时隐藏，0 draw call） ----
  const MOTE_COUNT = 16;
  const moteGeo = new THREE.OctahedronGeometry(0.055, 0);
  const moteMat = new THREE.MeshBasicMaterial({
    color: '#FFFFFF',
    transparent: true,
    opacity: 0.85,
    depthWrite: false
  });
  moteMat.userData.skyIgnore = true;
  ownedGeos.push(moteGeo);
  ownedMats.push(moteMat);
  const moteMesh = new THREE.InstancedMesh(moteGeo, moteMat, MOTE_COUNT);
  moteMesh.name = 'festival-celebration-motes';
  moteMesh.frustumCulled = false;
  moteMesh.visible = false;
  moteMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(moteMesh);

  const motes = Array.from({ length: MOTE_COUNT }, () => ({
    active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 2.0
  }));
  const _dummy = new THREE.Object3D();
  const _tmpCol = new THREE.Color();

  function spawnCelebrationBurst(term, anchor) {
    const palette = term === '清明'
      ? ['#94C46A', '#F2B8C6']
      : term === '夏至'
        ? ['#8ED2C2', '#F2B6C4']
        : term === '秋分'
          ? ['#ECC252', '#D4573D']
          : ['#F5A852', '#F7D898'];
    for (let i = 0; i < MOTE_COUNT; i++) {
      const ang = (i / MOTE_COUNT) * TAU;
      const r = 0.25 + (i % 3) * 0.22;
      const m = motes[i];
      m.active = true;
      m.x = anchor.x + Math.cos(ang) * r;
      m.y = anchor.y + 0.55 + (i % 4) * 0.12;
      m.z = anchor.z + Math.sin(ang) * r;
      m.vx = Math.cos(ang) * 0.16;
      m.vy = 0.42 + (i % 3) * 0.14;
      m.vz = Math.sin(ang) * 0.16;
      m.age = 0;
      m.life = 1.8 + (i % 4) * 0.35;
      moteMesh.setColorAt(i, _tmpCol.set(palette[i % palette.length]));
    }
    if (moteMesh.instanceColor) moteMesh.instanceColor.needsUpdate = true;
    moteMesh.visible = true;
  }

  let disposed = false;
  let simTime = 0;
  let activeTerm = null;
  let noteTimer = 0;
  let noteActive = false;
  let lastNoteText = '';
  let cooldown = 0;
  let lastCelebration = null;
  let unregProvider = null;

  function resolveCurrentTerm() {
    const wc = typeof getWorldClock === 'function' ? getWorldClock() : null;
    const term = (typeof wc?.getSolarTerm === 'function' ? wc.getSolarTerm() : wc?.getState?.()?.solarTerm) || '';
    if (FESTIVALS[term]) return term;
    const ph = typeof getPhenology === 'function' ? getPhenology() : null;
    const phId = ph?.currentId || ph?.getStats?.()?.phenologyId || '';
    if (!wc && phId === 'spring') return '清明';
    return null;
  }

  function syncFestivalVisibility() {
    const next = resolveCurrentTerm();
    if (next === activeTerm) return;
    activeTerm = next;
    for (const term of FESTIVAL_ORDER) {
      if (festMeshes[term]) festMeshes[term].visible = term === activeTerm;
    }
    kiteMesh.visible = activeTerm === '清明';
  }

  function showNote(text, sec = 5.2) {
    lastNoteText = text;
    noteTimer = sec;
    noteActive = true;
    const el = doc?.getElementById?.('mystery-note');
    if (el) {
      el.textContent = text;
      el.classList?.add?.('show');
      el.setAttribute?.('aria-hidden', 'false');
    }
  }

  function hideNote() {
    if (!noteActive) return;
    noteActive = false;
    noteTimer = 0;
    const el = doc?.getElementById?.('mystery-note');
    if (el && el.textContent === lastNoteText) {
      el.classList?.remove?.('show');
      el.setAttribute?.('aria-hidden', 'true');
    }
  }

  function celebrateActive(opts = {}) {
    syncFestivalVisibility();
    const term = opts.term && FESTIVALS[opts.term] ? opts.term : activeTerm;
    if (!term || !FESTIVALS[term]) return null;
    const spec = FESTIVALS[term];
    const anchor = spotAnchors[term];
    const wc = typeof getWorldClock === 'function' ? getWorldClock() : null;
    const natural = opts.natural !== undefined
      ? Boolean(opts.natural)
      : Boolean(wc?.isNaturalSolarTerm?.(term));

    cooldown = 2.0;
    if (anchor) spawnCelebrationBurst(term, anchor);

    try {
      sound?.unlock?.();
      if (term === '夏至') sound?.waterCup?.(anchor.x, anchor.z);
      else if (term === '秋分' || term === '冬至') sound?.toastCup?.(anchor.x, anchor.z);
      else sound?.guqinPluck?.(anchor.x, anchor.z, 2);
    } catch (_) {}

    const rec = kinMemory?.recordFestival?.(term, { natural }) || { celebrated: true, natural, isFresh: true };
    const suffix = rec.isFresh
      ? `（得节令朱印「${spec.seal}」${natural ? ' · 岁序自至' : ''}）`
      : '';
    showNote(`${spec.celebrateNote}${suffix}`, 5.6);
    lastCelebration = { term, seal: spec.seal, natural, isFresh: Boolean(rec.isFresh) };
    onCelebrate?.(lastCelebration);
    return lastCelebration;
  }

  function jumpToFestival(term) {
    const cal = FESTIVAL_CALENDAR[term];
    if (!cal) return false;
    const ph = typeof getPhenology === 'function' ? getPhenology() : null;
    const wc = typeof getWorldClock === 'function' ? getWorldClock() : null;
    ph?.setPhenology?.(cal.season, false);
    wc?.setDayCount?.(cal.dayCount);
    syncFestivalVisibility();
    const spec = FESTIVALS[term];
    if (spec) {
      showNote(`${spec.banner} —— 可往「${spec.spotName}」共赴节令。`, 4.8);
    }
    return true;
  }

  function pickTarget(camArg, cfg) {
    if (disposed || cooldown > 0 || !activeTerm) return null;
    if (doc && (!interactionAllowed(null, doc) || storyBusy(doc))) return null;
    const ps = player?.state;
    const cam = camArg || camera;
    if (!ps || !cam || ps.aboardSkiff || ps.godFlight) return null;

    const anchor = spotAnchors[activeTerm];
    const spec = FESTIVALS[activeTerm];
    if (!anchor || !spec) return null;

    const planar = Math.hypot(anchor.x - ps.x, anchor.z - ps.z);
    if (planar > 3.6) return null;

    const third = ps.view === 'third';
    const eyeX = third ? ps.x : cam.position.x;
    const eyeY = third ? ps.y + (ps.eyeHeight || 1.65) : cam.position.y;
    const eyeZ = third ? ps.z : cam.position.z;
    const cp = Math.cos(ps.pitch || 0);
    const fx = -Math.sin(ps.yaw || 0) * cp;
    const fy = Math.sin(ps.pitch || 0);
    const fz = -Math.cos(ps.yaw || 0) * cp;

    const ty = anchor.y + 0.65;
    const dx = anchor.x - eyeX;
    const dy = ty - eyeY;
    const dz = anchor.z - eyeZ;
    const dist = Math.hypot(dx, dy, dz) || 1;
    const dot = (dx * fx + dy * fy + dz * fz) / dist;
    if (dot < 0.62) return null;

    return {
      kind: 'mystery',
      providerId: 'solar-festivals',
      key: 'fest:' + spec.id,
      id: spec.id,
      term: activeTerm,
      name: spec.spotName,
      label: spec.spotName,
      prompt: spec.prompt,
      x: anchor.x,
      y: ty,
      z: anchor.z,
      dist,
      dot,
      score: dist * 0.88 + (1 - dot) * ((cfg?.alignBias ?? 1.2) * 2.0)
    };
  }

  function interact(target) {
    if (disposed || !target || target.providerId !== 'solar-festivals') return null;
    return celebrateActive({ term: target.term });
  }

  function bind(nextMysteries = mysteries) {
    if (!nextMysteries) return;
    if (typeof nextMysteries.registerProvider === 'function') {
      unregProvider?.();
      unregProvider = nextMysteries.registerProvider({
        id: 'solar-festivals',
        pickTarget,
        interact,
        hide: hideNote
      });
    }
  }
  if (mysteries) bind(mysteries);

  function getActiveFestival() {
    syncFestivalVisibility();
    if (!activeTerm || !FESTIVALS[activeTerm]) return null;
    const spec = FESTIVALS[activeTerm];
    const saved = kinMemory?.getFestival?.(activeTerm) || null;
    return {
      ...spec,
      anchor: spotAnchors[activeTerm] ? { ...spotAnchors[activeTerm] } : null,
      celebrated: Boolean(saved?.celebrated),
      natural: Boolean(saved?.natural)
    };
  }

  function getAllFestivals() {
    syncFestivalVisibility();
    return FESTIVAL_ORDER.map(term => {
      const spec = FESTIVALS[term];
      const saved = kinMemory?.getFestival?.(term) || null;
      return {
        ...spec,
        active: term === activeTerm,
        anchor: spotAnchors[term] ? { ...spotAnchors[term] } : null,
        celebrated: Boolean(saved?.celebrated),
        natural: Boolean(saved?.natural)
      };
    });
  }

  function getCelebratedSeals() {
    const out = [];
    for (const term of FESTIVAL_ORDER) {
      const saved = kinMemory?.getFestival?.(term);
      const spec = FESTIVALS[term];
      if (!saved?.celebrated || !spec) continue;
      out.push({
        questId: spec.id,
        seal: spec.seal,
        title: `${spec.title} · 节令印${saved.natural ? '（岁序自至）' : ''}`,
        categoryLabel: '四时节令',
        colophon: saved.natural ? `${spec.colophon} ${spec.naturalColophon}` : spec.colophon,
        natural: Boolean(saved.natural)
      });
    }
    return out;
  }

  function update(dt, elapsed = 0, liveSky = sky) {
    if (disposed) return;
    syncFestivalVisibility();
    if (doc && mysteryUiPaused(doc)) {
      hideNote();
      return;
    }
    if (!Number.isFinite(dt) || dt <= 0) return;
    const step = Math.min(0.05, dt);
    simTime += step;
    if (cooldown > 0) cooldown = Math.max(0, cooldown - step);
    if (noteActive) {
      if (doc && storyBusy(doc)) hideNote();
      else {
        noteTimer -= step;
        if (noteTimer <= 0) hideNote();
      }
    }

    // 清明燕形纸鸢随风轻荡
    if (kiteMesh.visible) {
      const wind = Number(liveSky?.wind ?? 0.35);
      const sway = 0.8 + wind * 0.9;
      kiteMesh.position.set(
        kiteBaseX + Math.sin(simTime * 0.52) * 3.4 * sway,
        kiteBaseY + Math.sin(simTime * 0.95 + 0.6) * 0.85,
        kiteBaseZ + Math.cos(simTime * 0.44) * 2.2 * sway
      );
      kiteMesh.rotation.set(
        0.24 + Math.sin(simTime * 1.1) * 0.08,
        Math.sin(simTime * 0.48) * 0.32,
        Math.cos(simTime * 0.85) * 0.16,
        'YXZ'
      );
    }

    // 庆节微粒动画
    if (moteMesh.visible) {
      let any = false;
      for (let i = 0; i < MOTE_COUNT; i++) {
        const m = motes[i];
        if (!m.active) {
          _dummy.position.set(0, -999, 0);
          _dummy.scale.setScalar(0.0001);
          _dummy.updateMatrix();
          moteMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        m.age += step;
        if (m.age >= m.life) {
          m.active = false;
          _dummy.position.set(0, -999, 0);
          _dummy.scale.setScalar(0.0001);
          _dummy.updateMatrix();
          moteMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        any = true;
        m.x += m.vx * step + Math.sin(simTime * 2.5 + i) * 0.08 * step;
        m.y += m.vy * step;
        m.z += m.vz * step + Math.cos(simTime * 2.1 + i) * 0.08 * step;
        const sc = Math.sin((m.age / m.life) * Math.PI) * 1.15;
        _dummy.position.set(m.x, m.y, m.z);
        _dummy.rotation.set(simTime + i, simTime * 0.7, 0);
        _dummy.scale.setScalar(Math.max(0.01, sc));
        _dummy.updateMatrix();
        moteMesh.setMatrixAt(i, _dummy.matrix);
      }
      moteMesh.visible = any;
      if (any) moteMesh.instanceMatrix.needsUpdate = true;
    }
  }

  function getStats() {
    let drawCalls = 0;
    for (const m of [qingmingMesh, xiazhiMesh, qiufenMesh, dongzhiMesh, kiteMesh, moteMesh]) {
      if (m && m.visible) drawCalls++;
    }
    return {
      activeTerm,
      drawCalls,
      simTime: +simTime.toFixed(3),
      celebrated: getCelebratedSeals().map(s => s.seal),
      lastCelebration,
      disposed
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    hideNote();
    unregProvider?.();
    unregProvider = null;
    for (const g of ownedGeos) g.dispose();
    for (const m of ownedMats) m.dispose();
    group.removeFromParent();
  }

  syncFestivalVisibility();

  return {
    group,
    bind,
    getActiveFestival,
    getAllFestivals,
    getCelebratedSeals,
    jumpToFestival,
    celebrateActive,
    pickTarget,
    interact,
    update,
    getStats,
    dispose
  };
}
