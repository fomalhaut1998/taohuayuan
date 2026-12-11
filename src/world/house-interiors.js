import * as THREE from 'three';
import { sightBlocked } from '../systems/observation.js';
import { interactionAllowed, mysteryUiPaused, storyBusy } from '../systems/mysteries.js';
import { revolvedGeometry, openVesselGeometry } from './model-geometry.js';

const TAU = Math.PI * 2;

const _mat = new THREE.Matrix4();
const _nmat = new THREE.Matrix3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _pos = new THREE.Vector3();
const _scl = new THREE.Vector3();
const _v = new THREE.Vector3();
const _col = new THREE.Color();

function createSink() {
  return { pos: [], nor: [], col: [] };
}

function pushGeo(sk, geo, mat, hexOrColor) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pa = g.attributes.position.array;
  const na = g.attributes.normal.array;
  const ca = g.attributes.color ? g.attributes.color.array : null;
  _col.set(hexOrColor);
  _nmat.getNormalMatrix(mat);
  for (let i = 0; i < pa.length; i += 3) {
    _v.set(pa[i], pa[i + 1], pa[i + 2]).applyMatrix4(mat);
    sk.pos.push(_v.x, _v.y, _v.z);
    _v.set(na[i], na[i + 1], na[i + 2]).applyMatrix3(_nmat).normalize();
    sk.nor.push(_v.x, _v.y, _v.z);
    const shade = ca ? ca[i] : 1;
    sk.col.push(_col.r * shade, _col.g * shade, _col.b * shade);
  }
  if (g !== geo) g.dispose();
}

function pushTri(sk, a, b, c, color) {
  _col.set(color);
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  const nl = Math.hypot(nx, ny, nz) || 1;
  nx /= nl; ny /= nl; nz /= nl;
  sk.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  for (let i = 0; i < 3; i++) {
    sk.nor.push(nx, ny, nz);
    sk.col.push(_col.r, _col.g, _col.b);
  }
}

function pushQuad(sk, a, b, c, d, color) {
  pushTri(sk, a, b, c, color);
  pushTri(sk, a, c, d, color);
}

function toGeometry(sk) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(sk.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(sk.nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(sk.col, 3));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

function localToWorld(hx, hz, rot, lx, lz) {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return [hx + lx * c + lz * s, hz - lx * s + lz * c];
}

// Beveled Qin-Han plank door leaf with hinge at x = 0, extending along +x in [0, 1], y in [0, 1]
function buildDoorLeafGeometry() {
  const sk = createSink();
  const box = new THREE.BoxGeometry(1, 1, 1);
  const put = (x, y, z, sx, sy, sz, color) => {
    _quat.identity();
    _mat.compose(_pos.set(x, y, z), _quat, _scl.set(sx, sy, sz));
    pushGeo(sk, box, _mat, color);
  };
  // Main plank leaf (3 vertical planks with subtle warmth variation)
  put(0.17, 0.50, 0, 0.32, 0.98, 0.052, '#7D6041');
  put(0.50, 0.50, 0, 0.32, 0.98, 0.052, '#74583B');
  put(0.83, 0.50, 0, 0.32, 0.98, 0.052, '#7B5E3F');
  // Outer stile & top/middle/bottom horizontal wooden battens (both sides)
  put(0.03, 0.50, 0, 0.06, 1.00, 0.072, '#57412B');
  put(0.97, 0.50, 0, 0.05, 1.00, 0.066, '#5A442E');
  for (const by of [0.14, 0.50, 0.86]) {
    put(0.50, by, 0, 0.98, 0.075, 0.078, '#5C452E');
  }
  // Bronze/aged-wood pull ring near the inner meeting edge (both faces)
  put(0.84, 0.49, 0.046, 0.08, 0.055, 0.018, '#B89555');
  put(0.84, 0.49, -0.046, 0.08, 0.055, 0.018, '#B89555');
  box.dispose();
  return toGeometry(sk);
}

// Soft radial glow disc texture (Canvas 2D, no external asset, zero PointLight!)
function buildWarmGlowTexture() {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 128;
  const ctx = cv.getContext?.('2d');
  if (!ctx || typeof ctx.createRadialGradient !== 'function') return null;
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 0.90)');
  g.addColorStop(0.35, 'rgba(255, 255, 255, 0.44)');
  g.addColorStop(0.72, 'rgba(255, 255, 255, 0.14)');
  g.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const VILLAGE_THEMES = [
  {
    id: 'village-house-0',
    role: 'welcome',
    name: '村口迎客农舍',
    defaultOpen: true,
    hasHearth: true,
    doorProfile: 'heavy',
    seatPrompt: '围炉品醪 · 村口农舍',
    seatNotes: {
      snow: '檐外飞雪压青石，堂中火塘松炭通红，一盏温热新酿粟酒驱尽满身霜寒。',
      rain: '檐外雨丝连绵，屋内土灶暖气融融，矮案一盏新酿粟酒温润如春。',
      night: '夜风穿巷，室内油灯与灶火相映，瓦釜热气轻袅，浑忘身在何年。',
      day: '推门小坐蒲席，透过直棂木窗可见村口桑竹与往来乡邻。'
    }
  },
  {
    id: 'village-house-1',
    role: 'hearth-home',
    name: '柴门火塘人家',
    defaultOpen: true,
    hasHearth: true,
    doorProfile: 'standard',
    seatPrompt: '围火小憩 · 火塘人家',
    seatNotes: {
      snow: '窗外瑞雪纷扬，柴门内松柴火塘哔剥生暖，围炉烤火听檐冰微响，暖彻肺腑。',
      rain: '骤雨拍打茅檐，柴门半掩挡去寒湿，火塘松炭哔剥暖彻衣襟。',
      night: '火塘余烬明灭，矮榻草席温软，窗外隐约闻鸡犬与远蛙相和。',
      day: '门户半敞迎风，屋中火塘慢煨着瓦釜山泉，朴素安闲。'
    }
  },
  {
    id: 'village-house-2',
    role: 'fisher',
    name: '渔家网屋',
    defaultOpen: false,
    hasHearth: false,
    doorProfile: 'light',
    seatPrompt: '渔家歇脚 · 渔家网屋',
    seatNotes: {
      rain: '湿蓑挂在梁柱旁，细雨落檐，屋里飘着淡淡干鱼与青竹清气。',
      night: '青陶油灯照见满架鱼篓与麻网，静坐片刻，似闻武陵溪水声。',
      day: '老竹篙与木桨倚在土墙边，小坐席间，窗外桃影婆娑。'
    }
  },
  {
    id: 'village-house-3',
    role: 'weaver',
    name: '桑蚕织室',
    defaultOpen: false,
    hasHearth: false,
    doorProfile: 'standard',
    seatPrompt: '机畔静坐 · 桑蚕织室',
    seatNotes: {
      rain: '雨天不便采桑，织机上素麻经纬整整齐齐，满室麻香清雅。',
      night: '灯影映在斜织机与纺车木轮上，叠好的素麻与靛布安稳如画。',
      day: '日光穿过直棂窗洒在蚕匾与素麻布匹上，静谧安宁。'
    }
  },
  {
    id: 'village-house-4',
    role: 'brewery',
    name: '桃花酿酒坊',
    defaultOpen: true,
    hasHearth: true,
    doorProfile: 'heavy',
    seatPrompt: '炉边温酒 · 桃花酿酒坊',
    seatNotes: {
      snow: '大雪覆院，酿坊内火塘暖融融烘着酒瓮，温一盏新醪桃酒，浑身暖意生春。',
      rain: '风雨欲来时最宜炉边温酒，排排泥封酒瓮散发淡淡桃醪甜香。',
      night: '火塘微红，朱漆耳杯映着暖光，正合「设酒杀鸡作食」的村家古意。',
      day: '半敞柴门飘出醇厚谷酿香气，席前羽觞静待远客小酌。'
    }
  },
  {
    id: 'village-house-5',
    role: 'study',
    name: '桃源简室书斋',
    defaultOpen: false,
    hasHearth: false,
    doorProfile: 'light',
    seatPrompt: '展简静读 · 桃源书斋',
    seatNotes: {
      snow: '寒雪映窗纸倍明，案头竹简墨迹清润，静室无喧，正是冬日展卷好时节。',
      rain: '檐雨滴阶，案头韦编竹简墨迹古拙，青石砚旁墨香微浮。',
      night: '挑灯展卷，素漆古琴横卧窗前，不知有汉，无论魏晋。',
      day: '穿堂清风拂过竹简木架，静坐书案前，窗外良田一览无余。'
    }
  },
  {
    id: 'village-house-6',
    role: 'potter-tea',
    name: '陶匠茶舍',
    defaultOpen: true,
    hasHearth: true,
    doorProfile: 'standard',
    seatPrompt: '火塘煎茶 · 陶匠茶舍',
    seatNotes: {
      snow: '雪落满村无声，茶舍火塘上瓦铫轻沸，捧盏温润灰陶热茶，窗外素景如墨。',
      rain: '雨打茅顶声沉厚，火塘上瓦铫山泉轻沸，满屋陶土与茶香。',
      night: '木架上灰陶鬲与黑陶豆在火光下温润朴拙，一盏清茶最解乏。',
      day: '新烧的灰陶素坯陈列木架，围坐火塘试一盏谷中云雾新茶。'
    }
  },
  {
    id: 'village-house-7',
    role: 'granary',
    name: '农具谷室',
    defaultOpen: false,
    hasHearth: false,
    doorProfile: 'heavy',
    seatPrompt: '仓间暂歇 · 农具谷室',
    seatNotes: {
      rain: '农具收进屋檐避雨，竹篓金粟满盈，尽显山中丰稔岁月。',
      night: '油灯微黄照见曲木犁轭与木臼，农事暂歇，一室稻麦清香。',
      day: '曲木犁与竹簸箕整洁靠墙，谷篓满囤，踏实安稳。'
    }
  },
  {
    id: 'village-house-8',
    role: 'carpenter',
    name: '后巷漆木工坊',
    defaultOpen: false,
    hasHearth: false,
    doorProfile: 'heavy',
    seatPrompt: '工坊听风 · 漆木工坊',
    seatNotes: {
      rain: '雨歇后巷，长案上松木刨花清香扑鼻，架上朱黑漆器犹润。',
      night: '灯火下杉木长案纹理温润，新髹的耳杯与木碗静置阴干。',
      day: '后巷幽静，长案摆着木刨墨斗，几缕天光从侧窗斜落。'
    }
  },
  {
    id: 'village-house-9',
    role: 'apiary',
    name: '花香蜜筑',
    defaultOpen: false,
    hasHearth: false,
    doorProfile: 'light',
    seatPrompt: '花香品茗 · 花香蜜筑',
    seatNotes: {
      rain: '檐雨渐密，屋梁悬着干艾与秋菊，几只封口蜜陶罐甜香淡淡。',
      night: '黄蜡灯影摇曳，蜜罐与竹茶具静置圆案，暖香盈室。',
      day: '后巷清幽，室内干花草药与山蜜清甜交织，宜静坐品茶。'
    }
  },
  {
    id: 'village-house-10',
    role: 'hermit-qin',
    name: '幽篁琴室',
    defaultOpen: false,
    hasHearth: false,
    doorProfile: 'light',
    seatPrompt: '临窗听竹 · 幽篁琴室',
    seatNotes: {
      rain: '后窗外翠竹摇雨，三足陶炉青烟细细，素琴横案，万籁俱静。',
      night: '油灯一豆映素榻，竹影婆娑落窗棂，清雅如画。',
      day: '素木矮榻净无纤尘，坐对后窗修竹与七弦古琴，尘心尽涤。'
    }
  }
];

const PAL = {
  floorEarth: '#9B876A',
  floorPlank: '#8D7250',
  floorPlankAlt: '#826848',
  mat: '#C9B582',
  matTrim: '#836A44',
  gablePlaster: '#C2B49A',
  ceilingDark: '#4D3C2B',
  beam: '#5C452F',
  beamLight: '#7A5E40',
  wood: '#866644',
  woodDark: '#5B432C',
  woodPale: '#A78A62',
  stone: '#83877B',
  stoneDark: '#64685E',
  clay: '#7E766E',
  clayWarm: '#9A6C50',
  clayDark: '#544D47',
  lacquerRed: '#943B2B',
  lacquerBlack: '#2E2824',
  linen: '#DDD3BC',
  indigo: '#4E6775',
  bamboo: '#A9965E',
  millet: '#D7BC6E',
  herbGreen: '#637C4D',
  herbPurple: '#7E5E7C',
  herbGold: '#D1B35C',
  bronze: '#8A764A',
  ash: '#3B322A',
  emberCore: '#E96A26',
  flameTip: '#FFC556'
};

export function createHouseInteriors(options = {}) {
  const { world, village, valleyBorderlands, outerWilds } = options;
  const group = new THREE.Group();
  group.name = 'house-interiors';

  const blockers = [];
  const shelters = [];
  const restSeats = [];
  const targets = [];
  const houses = [];

  const staticSk = createSink();
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const cyl6 = new THREE.CylinderGeometry(0.5, 0.5, 1, 6);
  const cyl8 = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);
  const jarGeo = revolvedGeometry([[0.26, 0], [0.48, 0.34], [0.42, 0.72], [0.24, 1.0]], 7, 0.08);
  const vesselGeo = openVesselGeometry('basket');
  const bowlGeo = revolvedGeometry([[0.22, 0], [0.48, 0.45], [0.50, 1.0], [0.40, 1.0], [0.36, 0.48], [0, 0.25]], 8, 0.06);
  const rockGeo = new THREE.DodecahedronGeometry(0.5, 0);

  const doorLeaves = []; // instances for house-interiors-doors
  const glowSlots = [];  // instances for house-interiors-glow
  const poolSlots = [];  // instances for house-interiors-pools
  const interactables = []; // doors, hearths, lamps, bespoke indoor details
  const detailItems = [];
  const villagerPlansByIndex = [];

  // Shared helpers scoped per house
  function makeBuilder(h) {
    const cx = h.x, cz = h.z, rot = h.rot || 0, fy = h.floorY;
    const cR = Math.cos(rot), sR = Math.sin(rot);
    const toWorld = (lx, ly, lz) => [
      cx + lx * cR + lz * sR,
      fy + ly,
      cz - lx * sR + lz * cR
    ];
    const put = (geo, lx, ly, lz, sx, sy, sz, color, rx = 0, ry = 0, rz = 0) => {
      const [wx, wy, wz] = toWorld(lx, ly, lz);
      _euler.set(rx, rot + ry, rz, 'YXZ');
      _quat.setFromEuler(_euler);
      _mat.compose(_pos.set(wx, wy, wz), _quat, _scl.set(sx, sy, sz));
      pushGeo(staticSk, geo, _mat, color);
    };
    const box = (lx, ly, lz, sx, sy, sz, color, ry = 0, rx = 0, rz = 0) =>
      put(boxGeo, lx, ly, lz, sx, sy, sz, color, rx, ry, rz);
    const cyl = (lx, ly, lz, sx, sy, sz, color, seg8 = false, rx = 0, ry = 0, rz = 0) =>
      put(seg8 ? cyl8 : cyl6, lx, ly, lz, sx, sy, sz, color, rx, ry, rz);
    const jar = (lx, ly, lz, s, hScale, color) =>
      put(jarGeo, lx, ly, lz, s, hScale, s, color);
    const addFurnitureBlocker = (lx, lz, hw, hd, maxH, part) => {
      const [wx, wz] = localToWorld(cx, cz, rot, lx, lz);
      blockers.push({
        x: wx,
        z: wz,
        hw,
        hd,
        rot,
        minY: fy,
        maxY: fy + maxH,
        source: 'house-interior',
        houseId: h.id,
        part
      });
    };
    return { toWorld, put, box, cyl, jar, addFurnitureBlocker };
  }

  // Reusable Qin-Han interior furniture pieces (strictly low-poly, flatShading, vertex-colored)
  function buildFloorAndCeiling(h, b, isVillageHouse) {
    const hw = h.w * 0.5 - 0.12;
    const hd = h.d * 0.5 - 0.12;
    const czOff = h.cabCenterZ || 0;
    // Flat indoor compacted-earth / plank floor slab
    b.box(0, -0.025, czOff, hw * 2, 0.06, hd * 2, PAL.floorEarth);
    // Warm aged timber floor planks scaled proportionally to house width
    const plankCount = isVillageHouse ? Math.max(6, Math.round(h.w / 1.15)) : 3;
    const plankW = (hw * 1.90) / plankCount;
    for (let k = 0; k < plankCount; k++) {
      const px = -hw * 0.95 + (k + 0.5) * plankW;
      b.box(px, 0.008, czOff, plankW - 0.02, 0.012, hd * 1.88, k % 2 === 0 ? PAL.floorPlank : PAL.floorPlankAlt);
    }

    // Exposed interior timber tie-beams & vaulted underside ceiling tailored to each house's exact roofStyle & ridgeAxis
    if (isVillageHouse) {
      const eaveLocalY = (h.wallTopY - h.floorY) - 0.06;
      const ridgeLocalY = (h.ridgeY - h.floorY) - 0.12;
      const rw = h.w * 0.5 - 0.02;
      const rd = h.d * 0.5 - 0.02;
      const isX = h.ridgeAxis === 'x';
      const isHipped = h.roofStyle === 'wudian' || h.roofStyle === 'xieshan';

      if (isX && isHipped) {
        // Watertight 4-slope vaulted hipped interior ceiling (never pokes through exterior hipped roofs!)
        const irx = h.roofStyle === 'wudian' ? Math.max(0.45, (h.w - h.d) * 0.44) : h.w * 0.25;
        const rL = b.toWorld(-irx, ridgeLocalY, 0);
        const rR = b.toWorld(irx, ridgeLocalY, 0);
        const fL = b.toWorld(-rw, eaveLocalY - 0.04, rd);
        const fR = b.toWorld(rw, eaveLocalY - 0.04, rd);
        const bL = b.toWorld(-rw, eaveLocalY - 0.04, -rd);
        const bR = b.toWorld(rw, eaveLocalY - 0.04, -rd);
        pushQuad(staticSk, rL, rR, fR, fL, PAL.ceilingDark);
        pushQuad(staticSk, rR, rL, bL, bR, PAL.ceilingDark);
        pushTri(staticSk, rL, fL, bL, PAL.ceilingDark);
        pushTri(staticSk, rR, bR, fR, PAL.ceilingDark);
        // Authentic Chinese 抬梁式 interior cross-beams spanning front-to-back under the vaulted hip roof
        const trussXs = irx > 1.2 ? [-irx * 0.85, 0, irx * 0.85] : [-0.75, 0.75];
        const kingH = Math.max(0.45, ridgeLocalY - eaveLocalY - 0.08);
        for (const bx of trussXs) {
          b.box(bx, eaveLocalY - 0.08, 0, 0.14, 0.14, h.d - 0.24, PAL.beam);
          b.box(bx, eaveLocalY + kingH * 0.5, 0, 0.11, kingH, 0.11, PAL.beam);
        }
        b.box(0, ridgeLocalY - 0.08, 0, irx * 2 + 0.18, 0.13, 0.13, PAL.beam);
        for (const sz of [-1, 1]) {
          b.box(0, (eaveLocalY + ridgeLocalY) * 0.5 - 0.06, sz * (h.d * 0.24), irx * 2 + h.w * 0.25, 0.09, 0.10, PAL.beamLight);
        }
      } else if (isX) {
        // Transverse-ridge (悬山 / 硬山) vaulted underside ceiling + welded left/right interior plaster gables
        const rL = b.toWorld(-rw, ridgeLocalY, 0);
        const rR = b.toWorld(rw, ridgeLocalY, 0);
        const fL = b.toWorld(-rw, eaveLocalY, rd);
        const fR = b.toWorld(rw, eaveLocalY, rd);
        const bL = b.toWorld(-rw, eaveLocalY, -rd);
        const bR = b.toWorld(rw, eaveLocalY, -rd);
        pushQuad(staticSk, rL, rR, fR, fL, PAL.ceilingDark);
        pushQuad(staticSk, rR, rL, bL, bR, PAL.ceilingDark);
        const gx = rw - 0.10;
        const gEaveY = eaveLocalY - 0.16;
        const gRidgeY = ridgeLocalY + 0.08;
        const gD = rd + 0.04;
        pushTri(staticSk, b.toWorld(-gx, gEaveY, gD), b.toWorld(-gx, gEaveY, -gD), b.toWorld(-gx, gRidgeY, 0), PAL.gablePlaster);
        pushTri(staticSk, b.toWorld(gx, gEaveY, -gD), b.toWorld(gx, gEaveY, gD), b.toWorld(gx, gRidgeY, 0), PAL.gablePlaster);
        // 3–4 authentic Chinese cross-beams spanning front-to-back (Z) + longitudinal ridge purlin (X)
        const trussSpan = h.w > 9.5 ? [-rw * 0.64, -rw * 0.22, rw * 0.22, rw * 0.64] : [-rw * 0.58, 0, rw * 0.58];
        const kingH = Math.max(0.5, ridgeLocalY - eaveLocalY - 0.06);
        for (const bx of trussSpan) {
          b.box(bx, eaveLocalY - 0.08, 0, 0.13, 0.14, h.d - 0.24, PAL.beam);
          b.box(bx, eaveLocalY + kingH * 0.5, 0, 0.11, kingH, 0.11, PAL.beam);
        }
        b.box(0, ridgeLocalY - 0.06, 0, h.w - 0.18, 0.14, 0.13, PAL.beam);
        for (const sz of [-1, 1]) {
          b.box(0, (eaveLocalY + ridgeLocalY) * 0.5 - 0.04, sz * (h.d * 0.25), h.w - 0.18, 0.09, 0.10, PAL.beamLight);
        }
      } else {
        // Longitudinal-ridge (纵脊高坡粮仓 #7) ceiling + front/back welded plaster gables
        const pFL = b.toWorld(-(h.w * 0.5 + 0.04), eaveLocalY, rd);
        const pBL = b.toWorld(-(h.w * 0.5 + 0.04), eaveLocalY, -rd);
        const pFR = b.toWorld(h.w * 0.5 + 0.04, eaveLocalY, rd);
        const pBR = b.toWorld(h.w * 0.5 + 0.04, eaveLocalY, -rd);
        const pRF = b.toWorld(0, ridgeLocalY, rd);
        const pRB = b.toWorld(0, ridgeLocalY, -rd);
        pushQuad(staticSk, pFL, pBL, pRB, pRF, PAL.ceilingDark);
        pushQuad(staticSk, pBR, pFR, pRF, pRB, PAL.ceilingDark);
        const gz = rd - 0.10;
        const gEaveY = eaveLocalY - 0.16;
        const gRidgeY = ridgeLocalY + 0.08;
        const gW = h.w * 0.5 + 0.06;
        pushTri(staticSk, b.toWorld(gW, gEaveY, gz), b.toWorld(-gW, gEaveY, gz), b.toWorld(0, gRidgeY, gz), PAL.gablePlaster);
        pushTri(staticSk, b.toWorld(-gW, gEaveY, -gz), b.toWorld(gW, gEaveY, -gz), b.toWorld(0, gRidgeY, -gz), PAL.gablePlaster);
        for (const bz of [-rd * 0.62, 0, rd * 0.62]) {
          b.box(0, eaveLocalY - 0.08, bz, h.w - 0.24, 0.14, 0.14, PAL.beam);
          const kingH = Math.max(0.5, ridgeLocalY - eaveLocalY - 0.06);
          b.box(0, eaveLocalY + kingH * 0.5, bz, 0.12, kingH, 0.12, PAL.beam);
        }
        b.box(0, ridgeLocalY - 0.06, 0, 0.14, 0.14, h.d - 0.18, PAL.beam);
        for (const sx of [-1, 1]) {
          b.box(sx * (h.w * 0.25), (eaveLocalY + ridgeLocalY) * 0.5 - 0.04, 0, 0.09, 0.10, h.d - 0.18, PAL.beamLight);
        }
      }
    } else if (h.role === 'herb-cottage') {
      // Herb cottage interior collar beams + hanging dried herb bundles
      const beamY = h.wallTopY - h.floorY - 0.08;
      for (const bx of [-1.25, 0, 1.25]) {
        b.box(bx, beamY, 0, 0.11, 0.12, h.d - 0.34, PAL.beam);
      }
      b.box(0, h.ridgeY - h.floorY - 0.14, 0, h.w - 0.36, 0.12, 0.12, PAL.beam);
    } else if (h.role === 'woodcutter') {
      // Cozy mountain cabin collar beam
      const beamY = h.wallTopY - h.floorY - 0.06;
      b.box(0, beamY, h.cabCenterZ, h.w - 0.32, 0.10, 0.10, PAL.beam);
    }
  }

  function buildReedMat(b, lx, lz, w, d) {
    b.box(lx, 0.022, lz, w, 0.024, d, PAL.mat);
    b.box(lx, 0.026, lz - d * 0.5 + 0.04, w, 0.020, 0.07, PAL.matTrim);
    b.box(lx, 0.026, lz + d * 0.5 - 0.04, w, 0.020, 0.07, PAL.matTrim);
  }

  function buildLowTable(b, lx, lz, w, d, hTable = 0.38, addCollider = true) {
    b.box(lx, hTable, lz, w, 0.055, d, PAL.wood);
    for (const sx of [-w * 0.38, w * 0.38]) {
      for (const sz of [-d * 0.34, d * 0.34]) {
        b.box(lx + sx, hTable * 0.5 - 0.01, lz + sz, 0.065, hTable - 0.03, 0.065, PAL.woodDark);
      }
    }
    if (addCollider) b.addFurnitureBlocker(lx, lz, w * 0.5 + 0.04, d * 0.5 + 0.04, hTable + 0.12, 'table');
  }

  function buildDaybed(b, lx, lz, w, d, ry = 0) {
    // Low Qin-Han timber couch (矮榻) with woven mat & folded hemp pillow/quilt
    const frameH = 0.34;
    b.box(lx, frameH, lz, w, 0.07, d, PAL.wood, ry);
    b.box(lx, frameH + 0.045, lz, w - 0.10, 0.028, d - 0.10, PAL.mat, ry);
    const c = Math.cos(ry), s = Math.sin(ry);
    for (const sx of [-w * 0.42, w * 0.42]) {
      for (const sz of [-d * 0.38, d * 0.38]) {
        b.box(lx + sx * c + sz * s, frameH * 0.5, lz - sx * s + sz * c, 0.08, frameH, 0.08, PAL.woodDark, ry);
      }
    }
    // Folded linen quilt & cylindrical bolster pillow
    const qx = lx - (w * 0.30) * c, qz = lz + (w * 0.30) * s;
    b.box(qx, frameH + 0.12, qz, w * 0.32, 0.12, d * 0.72, PAL.linen, ry);
    const px = lx + (w * 0.34) * c, pz = lz - (w * 0.34) * s;
    b.cyl(px, frameH + 0.11, pz, 0.14, d * 0.52, 0.14, PAL.indigo, false, Math.PI * 0.5, ry, 0);
    const hw = Math.abs(Math.cos(ry)) * w * 0.5 + Math.abs(Math.sin(ry)) * d * 0.5;
    const hd = Math.abs(Math.sin(ry)) * w * 0.5 + Math.abs(Math.cos(ry)) * d * 0.5;
    b.addFurnitureBlocker(lx, lz, hw + 0.04, hd + 0.04, frameH + 0.24, 'daybed');
  }

  function buildLacquerSet(b, lx, lz, topY) {
    // Red-black Qin-Han lacquer ear-cups (朱漆耳杯) & clay pitcher
    b.jar(lx - 0.18, topY, lz - 0.04, 0.16, 0.22, PAL.clayWarm);
    for (const [ox, oz] of [[0.14, 0.08], [0.28, -0.06]]) {
      b.put(bowlGeo, lx + ox, topY, lz + oz, 0.13, 0.055, 0.09, PAL.lacquerRed);
      b.box(lx + ox, topY + 0.042, lz + oz, 0.16, 0.015, 0.04, PAL.lacquerBlack);
    }
  }

  function buildHearth(h, b, lx, lz, compact = false) {
    const r = compact ? 0.36 : 0.48;
    // Stone-rimmed sunken clay hearth ring + ash bed + tripod wood hanger + suspended clay pot
    b.cyl(lx, 0.08, lz, r * 2.15, 0.16, r * 2.15, PAL.stone, true);
    b.cyl(lx, 0.11, lz, r * 1.68, 0.13, r * 1.68, PAL.ash, true);
    // Split firewood sticks resting on ash bed
    b.box(lx - 0.04, 0.18, lz, r * 1.05, 0.055, 0.065, PAL.woodDark, 0.4);
    b.box(lx + 0.04, 0.19, lz, r * 0.95, 0.055, 0.065, PAL.wood, -0.7);
    // Clay cooking pot / tea kettle resting over coals
    b.jar(lx, 0.20, lz, compact ? 0.24 : 0.30, compact ? 0.22 : 0.26, PAL.clayDark);
    if (!compact) {
      // Three rustic timber tripod poles leaning over the hearth
      for (let k = 0; k < 3; k++) {
        const a = k * (TAU / 3) + 0.35;
        const bx = lx + Math.cos(a) * (r + 0.10);
        const bz = lz + Math.sin(a) * (r + 0.10);
        b.cyl((bx + lx) * 0.5, 0.56, (bz + lz) * 0.5, 0.04, 1.15, 0.04, PAL.woodDark, false, Math.sin(a) * 0.38, 0, -Math.cos(a) * 0.38);
      }
    }
    b.addFurnitureBlocker(lx, lz, r + 0.06, r + 0.06, 0.55, 'hearth');

    const [wx, wy, wz] = b.toWorld(lx, 0.26, lz);
    const glowIndex = glowSlots.length;
    glowSlots.push({
      kind: 'hearth',
      x: wx,
      y: wy,
      z: wz,
      baseScale: compact ? 0.20 : 0.27,
      phase: h.index * 1.37 + 0.4,
      boost: 0,
      lit: true,
      alwaysOn: true
    });
    const poolIndex = poolSlots.length;
    poolSlots.push({
      kind: 'hearth',
      x: wx,
      y: h.floorY + 0.032,
      z: wz,
      radius: compact ? 1.55 : 2.35,
      glowIndex
    });
    const hearthInfo = {
      id: 'hearth:' + h.id,
      houseId: h.id,
      houseName: h.name,
      x: wx,
      y: wy + 0.12,
      z: wz,
      glowIndex,
      poolIndex,
      stokedUntil: 0
    };
    h.hearth = hearthInfo;
    interactables.push({
      kind: 'hearth',
      id: hearthInfo.id,
      ref: hearthInfo,
      x: wx,
      y: wy + 0.18,
      z: wz,
      range: 2.8,
      house: h
    });
    return hearthInfo;
  }

  function buildOilLamp(h, b, lx, ly, lz, defaultLit = false) {
    // Qin-Han bronze/clay stem oil lamp (豆形青陶油灯)
    b.cyl(lx, ly + 0.03, lz, 0.14, 0.06, 0.14, PAL.clayDark);
    b.cyl(lx, ly + 0.14, lz, 0.045, 0.20, 0.045, PAL.bronze);
    b.put(bowlGeo, lx, ly + 0.21, lz, 0.15, 0.075, 0.15, PAL.clay);
    const [wx, wy, wz] = b.toWorld(lx, ly + 0.30, lz);
    const glowIndex = glowSlots.length;
    glowSlots.push({
      kind: 'lamp',
      x: wx,
      y: wy,
      z: wz,
      baseScale: 0.095,
      phase: h.index * 2.13 + 1.1,
      boost: 0,
      lit: defaultLit,
      manualOverride: null
    });
    const poolIndex = poolSlots.length;
    poolSlots.push({
      kind: 'lamp',
      x: wx,
      y: h.floorY + 0.034,
      z: wz,
      radius: 1.75,
      glowIndex
    });
    const lampInfo = {
      id: 'lamp:' + h.id,
      houseId: h.id,
      houseName: h.name,
      x: wx,
      y: wy,
      z: wz,
      glowIndex,
      poolIndex
    };
    h.lamp = lampInfo;
    interactables.push({
      kind: 'lamp',
      id: lampInfo.id,
      ref: lampInfo,
      x: wx,
      y: wy + 0.05,
      z: wz,
      range: 2.6,
      house: h
    });
    return lampInfo;
  }

  function buildShelf(b, lx, lz, w, d, tiers, ry = 0) {
    const hShelf = 0.42 * tiers + 0.24;
    const c = Math.cos(ry), s = Math.sin(ry);
    for (const sx of [-w * 0.46, w * 0.46]) {
      for (const sz of [-d * 0.42, d * 0.42]) {
        b.box(lx + sx * c + sz * s, hShelf * 0.5, lz - sx * s + sz * c, 0.06, hShelf, 0.06, PAL.woodDark, ry);
      }
    }
    for (let t = 0; t < tiers; t++) {
      b.box(lx, 0.26 + t * 0.42, lz, w, 0.04, d, PAL.wood, ry);
    }
    const hw = Math.abs(c) * w * 0.5 + Math.abs(s) * d * 0.5;
    const hd = Math.abs(s) * w * 0.5 + Math.abs(c) * d * 0.5;
    b.addFurnitureBlocker(lx, lz, hw + 0.04, hd + 0.04, hShelf, 'shelf');
  }

  function registerSeat(h, b, lx, lz, lookLx, lookLz, seatY = 0.06) {
    const [sx, , sz] = b.toWorld(lx, 0, lz);
    const [tx, , tz] = b.toWorld(lookLx, 0, lookLz);
    // Exit vector gently toward the room center / doorway so standing up stays cleanly indoors
    const [cxW, , czW] = b.toWorld(h.doorLocalX || 0, 0, (h.cabCenterZ || 0) + 0.25);
    restSeats.push({
      id: 'indoor-seat:' + h.id,
      name: h.name,
      prompt: h.seatPrompt,
      x: sx,
      y: h.floorY,
      z: sz,
      seatY,
      lookX: tx,
      lookY: h.floorY + 0.65,
      lookZ: tz,
      exitAngle: Math.atan2(czW - sz, cxW - sx),
      notes: h.seatNotes,
      indoor: true,
      houseId: h.id
    });
  }

  // Register a zero-draw-call bespoke Qin-Han indoor detail anchored to existing furniture
  function registerDetail(h, b, lx, ly, lz, spec) {
    const [wx, wy, wz] = b.toWorld(lx, ly, lz);
    const detail = {
      id: 'detail:' + h.id,
      houseId: h.id,
      houseName: h.name,
      prompt: spec.prompt,
      notes: spec.notes,
      soundKind: spec.soundKind || 'wood',
      visitCount: 0,
      x: wx,
      y: wy,
      z: wz
    };
    h.detail = detail;
    detailItems.push(detail);
    interactables.push({
      kind: 'detail',
      id: detail.id,
      ref: detail,
      x: wx,
      y: wy,
      z: wz,
      range: spec.range || 2.55,
      house: h
    });
    return detail;
  }

  // Precompute zero-alloc villager doorway & interior spots (clear of walls, verandas & furniture)
  function registerVillagerPlan(h) {
    const doorLx = h.doorLocalX || 0;
    const doorLz = h.doorLocalZ;
    const porchD = h.porchDepth || 0;
    const [ox, oz] = localToWorld(h.x, h.z, h.rot, doorLx, doorLz + porchD + 1.15);
    const [px, pz] = localToWorld(h.x, h.z, h.rot, doorLx, doorLz - 0.25);
    const midZ = Math.min(h.d * 0.5 - 1.75, 0.55);
    const frontZ = Math.min(h.d * 0.5 - 1.15, 1.15);
    const spreadX = Math.min(0.75, h.w * 0.085);
    const lookX = h.hearth ? h.hearth.x : localToWorld(h.x, h.z, h.rot, -0.35, -0.45)[0];
    const lookZ = h.hearth ? h.hearth.z : localToWorld(h.x, h.z, h.rot, -0.35, -0.45)[1];
    const slotDefs = [
      { lx: 0.0, lz: midZ, seated: true },
      { lx: -spreadX, lz: frontZ, seated: false },
      { lx: spreadX, lz: frontZ, seated: false }
    ];
    const indoorSpots = slotDefs.map((s) => {
      const [sx, sz] = localToWorld(h.x, h.z, h.rot, s.lx, s.lz);
      return {
        x: sx,
        z: sz,
        yaw: Math.atan2(lookX - sx, lookZ - sz),
        seated: s.seated
      };
    });
    // Covered front-veranda rain-watching spots for houses with full verandas (#0, #1, #6)
    // Keep left veranda bay clear for player's interactive rain-watching bench / tea corner; villagers shelter on the right bay!
    const outYaw = Math.atan2(ox - h.x, oz - h.z);
    const verandaSpots = [];
    if (porchD > 0.8) {
      const vz = h.d * 0.5 + porchD * 0.46;
      const rightInner = h.role === 'welcome' ? 1.95 : 1.72;
      const rightOuter = h.role === 'welcome' ? 3.35 : Math.min(2.85, h.w * 0.34);
      const vDefs = [
        { lx: rightInner, lz: vz, yawOff: 0.22 },
        { lx: rightOuter, lz: vz, yawOff: -0.24 }
      ];
      for (const vd of vDefs) {
        const [vx, vzW] = localToWorld(h.x, h.z, h.rot, vd.lx, vd.lz);
        verandaSpots.push({
          x: vx,
          z: vzW,
          yaw: outYaw + vd.yawOff,
          veranda: true
        });
      }
    }
    const plan = {
      houseIndex: h.houseIndex,
      houseId: h.id,
      houseName: h.name,
      floorY: h.floorY,
      hasHearth: Boolean(h.hearth),
      outer: { x: ox, z: oz },
      portal: { x: px, z: pz },
      indoorSpots,
      verandaSpots,
      outYaw
    };
    villagerPlansByIndex[h.houseIndex] = plan;
    h.villagerPlan = plan;
    return plan;
  }

  // Register animated swinging pivot doors (1 or 2 leaves) + dynamic doorway blocker
  function registerDoor(h) {
    const doorW = h.doorW;
    const doorH = h.doorH;
    const doorLx = h.doorLocalX || 0;
    const doorLz = h.doorLocalZ;
    const singleLeaf = h.singleLeaf === true;
    const openAngle = singleLeaf ? 1.72 : 1.78; // ~100 deg inward swing
    const initialOpen = h.defaultOpen ? 1 : 0;

    // Dynamic doorway blocker: disabled when open, solid when closed
    const [dxW, dzW] = localToWorld(h.x, h.z, h.rot, doorLx, doorLz);
    const baseHw = doorW * 0.5;
    const baseHd = 0.11;
    const doorBlocker = {
      x: dxW,
      z: dzW,
      hw: initialOpen ? 0 : baseHw,
      hd: initialOpen ? 0 : baseHd,
      _baseHw: baseHw,
      _baseHd: baseHd,
      rot: h.rot,
      minY: h.floorY - 0.1,
      maxY: h.floorY + doorH + 0.1,
      dynamic: true,
      disabled: Boolean(initialOpen),
      source: 'house-door',
      houseId: h.id
    };
    blockers.push(doorBlocker);

    const leaves = [];
    if (singleLeaf) {
      const hingeLx = doorLx - doorW * 0.5 + 0.015;
      const [hx, hz] = localToWorld(h.x, h.z, h.rot, hingeLx, doorLz - 0.03);
      const leafIdx = doorLeaves.length;
      const leaf = {
        index: leafIdx,
        hx,
        hy: h.floorY,
        hz,
        baseRot: h.rot,
        side: 1, // swings +angle inward
        leafW: doorW - 0.03,
        leafH: doorH,
        openAngle,
        tint: h.doorTint || '#8B6D4B'
      };
      doorLeaves.push(leaf);
      leaves.push(leaf);
    } else {
      const halfW = doorW * 0.5 - 0.015;
      for (const side of [-1, 1]) {
        const hingeLx = doorLx + side * (doorW * 0.5 - 0.015);
        const [hx, hz] = localToWorld(h.x, h.z, h.rot, hingeLx, doorLz - 0.04);
        const leafIdx = doorLeaves.length;
        const leaf = {
          index: leafIdx,
          hx,
          hy: h.floorY,
          hz,
          baseRot: h.rot,
          side: -side, // left (-1) swings +angle from 0; right (+1) starts at PI and swings -angle
          isRight: side > 0,
          leafW: halfW,
          leafH: doorH,
          openAngle,
          tint: h.doorTint || '#846544'
        };
        doorLeaves.push(leaf);
        leaves.push(leaf);
      }
    }

    const doorCtrl = {
      id: 'door:' + h.id,
      houseId: h.id,
      houseName: h.name,
      profile: h.doorProfile || 'standard',
      x: dxW,
      y: h.floorY + 1.05,
      z: dzW,
      isOpen: Boolean(initialOpen),
      progress: initialOpen,
      target: initialOpen,
      blocker: doorBlocker,
      leaves
    };
    h.door = doorCtrl;
    interactables.push({
      kind: 'door',
      id: doorCtrl.id,
      ref: doorCtrl,
      x: dxW,
      y: h.floorY + 1.08,
      z: dzW,
      range: 3.1,
      ownBlocker: doorBlocker,
      house: h
    });
  }

  // Qin-Han mortise-and-tenon wooden veranda rain-watching bench (廊下避雨木条凳, batched into static mesh = 0 draw calls)
  function buildPorchBench(b, cx, cz, w, d, seatH = 0.42) {
    // Chamfered plank seat + dark timber underside apron rails
    b.box(cx, seatH, cz, w, 0.055, d, PAL.wood);
    b.box(cx, seatH - 0.055, cz, w - 0.14, 0.05, d - 0.10, PAL.woodDark);
    // Four sturdy legs + lower stretcher rail
    const lxOff = w * 0.5 - 0.14;
    const lzOff = d * 0.5 - 0.06;
    for (const sx of [-lxOff, lxOff]) {
      for (const sz of [-lzOff, lzOff]) {
        b.box(cx + sx, (seatH - 0.03) * 0.5, cz + sz, 0.065, seatH - 0.03, 0.065, PAL.woodDark);
      }
      b.box(cx + sx, 0.12, cz, 0.045, 0.045, d - 0.10, PAL.woodDark);
    }
    b.box(cx, 0.12, cz, w - 0.28, 0.045, 0.045, PAL.woodDark);
  }

  // ---- Build all 11 Main Village Houses ----
  const vHouses = Array.isArray(village?.houseInfo) ? village.houseInfo : [];
  const defaultRoofHeight = world?.village?.houses?.roofHeight ?? 2.3;

  for (let i = 0; i < vHouses.length; i++) {
    const hi = vHouses[i];
    const theme = VILLAGE_THEMES[i % VILLAGE_THEMES.length];
    const plinthH = hi.plinthH ?? 0.16;
    const floorY = hi.gy + plinthH + 0.005;
    const doorW = Math.max(1.16, hi.w * (hi.doorHalfFrac ?? 0.094) * 2);
    const doorH = Math.max(1.94, (hi.h * (hi.doorTopFrac ?? 0.735) - 0.15) - plinthH);
    const houseRoofH = hi.roofHeight ?? defaultRoofHeight;
    const wallTopY = hi.gy + hi.h - 0.16;
    const ridgeY = wallTopY + houseRoofH;
    const porchDepth = hi.porchDepth || 0;

    const h = {
      index: houses.length,
      id: theme.id,
      name: theme.name,
      role: theme.role,
      kind: 'village',
      houseIndex: i,
      x: hi.x,
      z: hi.z,
      rot: hi.rot || 0,
      w: hi.w,
      h: hi.h,
      d: hi.d,
      roofStyle: hi.roofStyle || 'xuanshan',
      ridgeAxis: hi.ridgeAxis || 'z',
      porchDepth,
      cabCenterZ: 0,
      floorY,
      wallTopY,
      ridgeY,
      doorLocalX: 0,
      doorLocalZ: hi.d * 0.5 - hi.d * 0.036,
      doorW,
      doorH,
      defaultOpen: theme.defaultOpen,
      doorProfile: theme.doorProfile || 'standard',
      doorTint: theme.hasHearth ? '#8B6E47' : '#7C5D3D',
      seatPrompt: theme.seatPrompt,
      seatNotes: theme.seatNotes,
      hearth: null,
      lamp: null,
      door: null
    };
    houses.push(h);

    const b = makeBuilder(h);
    buildFloorAndCeiling(h, b, true);
    registerDoor(h);

    // Indoor full acoustic & weather shelter
    shelters.push({
      id: 'indoor:' + h.id,
      kind: 'indoor',
      x: hi.x,
      z: hi.z,
      rx: hi.w * 0.5 - 0.02,
      rz: hi.d * 0.5 - 0.02,
      rot: hi.rot || 0,
      eaveY: wallTopY,
      roofY: ridgeY
    });

    const hw = hi.w * 0.5;
    const hd = hi.d * 0.5;
    const lxLeft = -(hw - 0.88);
    const lxRight = +(hw - 0.88);
    const lzBack = -(hd - 0.82);
    const hearthX = Math.min(1.45, hi.w * 0.16);

    // Populate unique Qin-Han household furnishings scaled to each house's real dimensions (central doorway aisle stays wide open!)
    if (h.role === 'welcome') {
      // Grand village-gate guest hall (10.2 × 6.4m): hearth + carved lacquer host screen + spacious banquet mat & ear-cups + guest side table
      buildHearth(h, b, hearthX, -0.35, false);
      // Carved Qin-Han wooden standing screen framing the north wall (clear of rear window sightlines on sides)
      b.box(0, 0.92, lzBack + 0.16, 2.35, 1.72, 0.07, PAL.woodDark);
      b.box(0, 0.94, lzBack + 0.18, 2.08, 1.42, 0.04, PAL.woodPale);
      for (const sx of [-1.14, 0, 1.14]) {
        b.box(sx, 0.88, lzBack + 0.16, 0.09, 1.78, 0.14, PAL.woodDark);
      }
      b.addFurnitureBlocker(0, lzBack + 0.16, 1.22, 0.16, 1.80, 'host-screen');
      buildReedMat(b, -1.75, -0.35, 2.55, 2.10);
      buildLowTable(b, -1.75, -0.45, 1.56, 0.82, 0.36);
      buildLacquerSet(b, -1.95, -0.45, 0.39);
      buildLacquerSet(b, -1.42, -0.45, 0.39);
      buildOilLamp(h, b, -2.32, 0.39, -0.68, false);
      // East-front guest tea table & woven cushions
      buildReedMat(b, lxRight - 0.65, 0.95, 1.45, 1.25);
      buildLowTable(b, lxRight - 0.65, 0.95, 0.88, 0.56, 0.36);
      b.put(bowlGeo, lxRight - 0.78, 0.39, 0.95, 0.13, 0.06, 0.13, PAL.lacquerRed);
      b.put(bowlGeo, lxRight - 0.52, 0.39, 0.92, 0.13, 0.06, 0.13, PAL.lacquerRed);
      // Wooden grain bin & terracotta jars along back corners
      b.box(lxLeft + 0.15, 0.38, lzBack + 0.08, 0.96, 0.76, 0.62, PAL.wood);
      b.addFurnitureBlocker(lxLeft + 0.15, lzBack + 0.08, 0.52, 0.36, 0.82, 'grain-bin');
      b.jar(lxRight - 0.08, 0.02, lzBack + 0.12, 0.50, 0.72, PAL.clay);
      b.jar(lxRight - 0.64, 0.02, lzBack + 0.15, 0.42, 0.58, PAL.clayWarm);
      b.jar(lxRight - 1.14, 0.02, lzBack + 0.18, 0.36, 0.48, PAL.clayDark);
      registerSeat(h, b, -1.75, 0.38, hearthX, -0.35, 0.05);
      // Covered front-veranda rain-watching timber bench for #0 grand hall (村口大堂前廊听雨木条凳)
      if (porchDepth > 0.8) {
        const vx = -2.85;
        const vz = hd + 0.44;
        buildPorchBench(b, vx, vz, 1.56, 0.42, 0.42);
        // Small resting woven cushion & terracotta tea pot on left end of bench
        b.box(vx + 0.08, 0.455, vz, 0.52, 0.032, 0.34, PAL.mat);
        b.jar(vx - 0.56, 0.45, vz - 0.02, 0.16, 0.21, PAL.clayWarm);
        const [vsx, , vsz] = b.toWorld(vx + 0.08, 0, vz + 0.06);
        const [vlx, , vlz] = b.toWorld(vx + 0.08, 0, vz + 5.2);
        const [vex, , vez] = b.toWorld(0, 0, hd + porchDepth * 0.56);
        restSeats.push({
          id: 'veranda-seat:' + h.id,
          name: h.name + '前廊',
          prompt: '前廊听雨小坐 · 村口大堂',
          x: vsx,
          y: h.floorY,
          z: vsz,
          seatY: 0.44,
          lookX: vlx,
          lookY: h.floorY + 1.25,
          lookZ: vlz,
          exitAngle: Math.atan2(vez - vsz, vex - vsx),
          notes: {
            snow: '倚坐村口黛瓦宽廊木条凳，鹅毛碎雪轻落青石院墙与古桃枝头，廊下却自清静无风。',
            rain: '稳坐村口黛瓦宽廊木条凳，看雨幕漫过青石院墙与古桃夹道，檐溜潺潺如弦。',
            night: '前廊纸灯微明，村口夜静风清，偶闻远处犬吠与溪声轻递。',
            day: '歇山宽廊荫凉通透，坐看村口桑竹摇风、乡邻往来揖让，一派太平气象。'
          },
          indoor: false,
          veranda: true,
          houseId: h.id
        });
      }
      registerDetail(h, b, -1.68, 0.44, -0.45, {
        prompt: '细观朱漆耳杯 · 村口迎客农舍',
        notes: {
          day: '宽敞堂屋漆案上朱黑双耳羽觞拭得温润如玉，杯底尚留淡淡山桃酒气，原是村中迎远客的古礼。',
          rain: '雨打深檐前廊，案头两只朱漆耳杯已盛妥温热的桑叶茶，只待湿衣来客一暖心肺。',
          night: '灯火映在朱漆羽觞的内壁上泛出柔润微光，似将「便要还家，设酒杀鸡作食」写在了案前。'
        }
      });
      const [tx, ty, tz] = b.toWorld(-1.68, 0.46, -0.45);
      targets.push({ id: 'lacquer-ear-cup', x: tx, y: ty, z: tz, range: 5.5 });
    } else if (h.role === 'hearth-home') {
      // Warm rammed-earth hearth cottage (8.8 × 6.2m) — hearth aligns with qin-han-completion ember anchor at (hearthX, -0.35)!
      buildHearth(h, b, hearthX, -0.35, false);
      buildDaybed(b, lxLeft + 0.24, -0.45, 2.02, 0.92, Math.PI * 0.5);
      buildReedMat(b, -0.55, -0.35, 1.85, 1.65);
      buildLowTable(b, -0.35, -1.55, 1.18, 0.60, 0.36);
      buildOilLamp(h, b, -0.10, 0.39, -1.55, true);
      b.jar(lxRight - 0.05, 0.02, lzBack + 0.14, 0.54, 0.76, PAL.clay);
      b.jar(lxRight - 0.66, 0.02, lzBack + 0.18, 0.44, 0.60, PAL.clayDark);
      b.jar(lxRight - 1.18, 0.02, lzBack + 0.20, 0.36, 0.50, PAL.clayWarm);
      b.put(vesselGeo, lxRight - 0.35, 0.02, 0.98, 0.58, 0.42, 0.58, PAL.bamboo);
      registerSeat(h, b, -0.55, -0.25, hearthX, -0.35, 0.05);
      // Covered thatched-eave wooden rain-bench for #1 hearth cottage (柴门火塘人家前廊避雨木凳)
      if (porchDepth > 0.8) {
        const vx = -2.45;
        const vz = hd + 0.36;
        buildPorchBench(b, vx, vz, 1.38, 0.38, 0.40);
        // Rustic reed seat pad + small celadon bowl resting at bench end
        b.box(vx - 0.06, 0.435, vz, 0.48, 0.028, 0.30, PAL.mat);
        b.put(bowlGeo, vx + 0.48, 0.43, vz, 0.13, 0.06, 0.13, '#A5C2B6');
        const [vsx, , vsz] = b.toWorld(vx - 0.06, 0, vz + 0.06);
        const [vlx, , vlz] = b.toWorld(vx - 0.06, 0, vz + 5.0);
        const [vex, , vez] = b.toWorld(0, 0, hd + porchDepth * 0.58);
        restSeats.push({
          id: 'veranda-seat:' + h.id,
          name: h.name + '前廊',
          prompt: '廊凳避雨听檐 · 柴门火塘人家',
          x: vsx,
          y: h.floorY,
          z: vsz,
          seatY: 0.42,
          lookX: vlx,
          lookY: h.floorY + 1.22,
          lookZ: vlz,
          exitAngle: Math.atan2(vez - vsz, vex - vsx),
          notes: {
            snow: '厚茅挑檐挂着晶莹微凌，坐定旧松木凳捧碗暖茶，身侧柴门透出火塘松脂香气，赏雪不知寒。',
            rain: '落座夯土草堂茅檐木凳，身侧柴门透出松柴火塘暖香，眼前细雨织就村巷烟岚。',
            night: '茅檐下夜风微凉，门内炉火暖意融融，静坐木凳听虫鸣与村中细语。',
            day: '挑檐清荫拂面，坐在这条磨润的旧松木长凳上，看鸡犬循巷、炊烟初起。'
          },
          indoor: false,
          veranda: true,
          houseId: h.id
        });
      }
      registerDetail(h, b, lxLeft + 0.32, 0.45, -0.45, {
        prompt: '轻拂素席床榻 · 柴门火塘人家',
        notes: {
          day: '松木矮榻上铺着细编蒲草席，靛青麻被叠得方正，带着日光与干草的暖香。',
          rain: '榻边火塘余温不散，湿冷山雨全被厚实的夯土墙与前廊挡在窗棂之外。',
          night: '夜深人静，暖榻近炉，瓦釜里山泉慢煨，确是避秦数百年安稳度日的农家烟火。'
        }
      });
      const [hx, hy, hz] = b.toWorld(hearthX, 0.35, -0.35);
      targets.push({ id: 'indoor-hearth', x: hx, y: hy, z: hz, range: 6.0 });
    } else if (h.role === 'fisher') {
      // Compact hip-roofed riverside fishing cottage (7.2 × 5.5m)
      buildReedMat(b, -1.25, -0.35, 1.78, 1.50);
      buildLowTable(b, -1.25, -0.45, 1.06, 0.62, 0.36);
      b.put(bowlGeo, -1.42, 0.39, -0.45, 0.18, 0.08, 0.18, PAL.clay);
      b.jar(-1.02, 0.39, -0.50, 0.16, 0.24, PAL.clayWarm);
      buildOilLamp(h, b, -0.88, 0.39, -0.32, false);
      for (let k = 0; k < 3; k++) {
        b.put(vesselGeo, lxRight - 0.15, 0.02, -0.95 + k * 0.72, 0.48, 0.46, 0.48, PAL.bamboo);
      }
      b.addFurnitureBlocker(lxRight - 0.15, -0.23, 0.34, 1.05, 0.55, 'fish-creels');
      b.box(0.55, 0.85, lzBack + 0.12, 1.85, 0.07, 0.07, PAL.wood);
      b.box(-0.32, 0.45, lzBack + 0.12, 0.07, 0.90, 0.07, PAL.woodDark);
      b.box(1.42, 0.45, lzBack + 0.12, 0.07, 0.90, 0.07, PAL.woodDark);
      b.box(0.55, 0.50, lzBack + 0.16, 1.66, 0.68, 0.03, PAL.indigo);
      b.addFurnitureBlocker(0.55, lzBack + 0.12, 0.96, 0.22, 1.0, 'net-rack');
      b.cyl(lxLeft + 0.05, 1.05, 0.95, 0.045, 2.15, 0.045, PAL.bamboo, false, 0, 0, -0.14);
      b.box(lxLeft + 0.24, 0.82, 0.92, 0.11, 1.65, 0.035, PAL.woodPale, 0, 0, -0.12);
      registerSeat(h, b, -1.25, 0.25, 0.35, -0.65, 0.05);
      registerDetail(h, b, 0.55, 0.72, lzBack + 0.20, {
        prompt: '细看竹篓麻网 · 渔家网屋',
        notes: {
          day: '麻线细结的渔网刚补好网眼，墙边老竹篙与鱼篓带着清冽的溪水气息。',
          rain: '雨天不出美池撒网，木架上晾着的靛染麻网微微发潮，隐约飘来干鱼与青竹香。',
          night: '灯影把网眼细影投在土墙上，恍若武陵溪水波纹在屋中静静漾开。'
        }
      });
    } else if (h.role === 'weaver') {
      // Sunlit wide-window mulberry & silk weaving room (9.2 × 5.8m)
      const loomX = 1.95, loomZ = -0.55;
      b.box(loomX, 0.08, loomZ, 1.42, 0.10, 1.52, PAL.woodDark);
      for (const sx of [-0.62, 0.62]) {
        b.box(loomX + sx, 0.70, loomZ - 0.60, 0.08, 1.26, 0.08, PAL.wood);
        b.box(loomX + sx, 0.50, loomZ + 0.60, 0.08, 0.86, 0.08, PAL.wood);
        b.box(loomX + sx, 0.88, loomZ, 0.06, 0.06, 1.38, PAL.woodPale, 0, 0.28, 0);
      }
      b.box(loomX, 1.26, loomZ - 0.60, 1.36, 0.08, 0.08, PAL.woodDark);
      b.box(loomX, 0.74, loomZ, 1.14, 0.025, 1.22, PAL.linen, 0, 0.28, 0);
      b.addFurnitureBlocker(loomX, loomZ, 0.78, 0.82, 1.32, 'loom');
      // Wooden hand-crank spinning wheel (纺车) near east-front sunlight window
      const spX = lxRight - 0.45, spZ = 1.05;
      b.box(spX, 0.14, spZ, 0.92, 0.08, 0.34, PAL.woodDark);
      b.cyl(spX + 0.22, 0.52, spZ, 0.54, 0.07, 0.54, PAL.wood, true, Math.PI * 0.5, 0, 0);
      b.box(spX - 0.30, 0.34, spZ, 0.08, 0.40, 0.08, PAL.wood);
      b.addFurnitureBlocker(spX, spZ, 0.52, 0.28, 0.82, 'spinning-wheel');
      // Wide folded linen & indigo cloth shelf along back-left
      buildShelf(b, -1.95, lzBack + 0.14, 2.05, 0.48, 3, 0);
      for (let t = 0; t < 3; t++) {
        for (let k = -1; k <= 1; k++) {
          b.box(-1.95 + k * 0.62, 0.35 + t * 0.42, lzBack + 0.14, 0.52, 0.13, 0.36, (t + k) % 2 === 0 ? PAL.linen : PAL.indigo);
        }
      }
      // Stacked round bamboo silkworm trays (蚕匾) near west-front wall
      for (let k = 0; k < 3; k++) {
        b.cyl(lxLeft + 0.35, 0.14 + k * 0.22, 0.95, 0.86, 0.07, 0.86, PAL.bamboo, true);
      }
      b.addFurnitureBlocker(lxLeft + 0.35, 0.95, 0.48, 0.48, 0.72, 'silkworm-trays');
      buildReedMat(b, -1.65, 0.05, 1.75, 1.45);
      buildLowTable(b, -1.65, -0.55, 0.96, 0.54, 0.36);
      buildOilLamp(h, b, -1.65, 0.39, -0.55, false);
      registerSeat(h, b, -1.65, 0.24, loomX, loomZ, 0.05);
      registerDetail(h, b, loomX, 0.82, loomZ, {
        prompt: '细观斜织机素麻 · 桑蚕织室',
        notes: {
          day: '阔窗日光斜照，秦汉式斜织机上素白麻经细密齐整，木梭磨得光滑发亮，一旁叠着蚕匾与靛蓝新布。',
          rain: '雨润空气正宜理丝，素麻经线柔韧不易断，仿佛仍能听见檐雨间轻轻的机杼与纺车声。',
          night: '油灯照亮斜织机上的半幅新帛，针脚织纹细密温厚，尽是「男女衣着，悉如外人」的古朴气象。'
        }
      });
    } else if (h.role === 'brewery') {
      // Grand Peach-Wine Brewhouse (10.6 × 6.8m) — hearth aligns with qin-han-completion ember anchor!
      buildHearth(h, b, hearthX, -0.35, false);
      // Long timber cradle along north wall holding 7 mud-sealed peach-wine amphorae
      b.box(0, 0.09, lzBack + 0.16, h.w - 1.65, 0.12, 0.46, PAL.woodDark);
      for (let k = -3; k <= 3; k++) {
        const jx = k * 0.88;
        b.jar(jx, 0.15, lzBack + 0.16, 0.46, 0.68, k % 2 === 0 ? PAL.clayWarm : PAL.clay);
        b.cyl(jx, 0.85, lzBack + 0.16, 0.25, 0.06, 0.25, PAL.lacquerRed);
      }
      b.addFurnitureBlocker(0, lzBack + 0.16, (h.w - 1.55) * 0.5, 0.34, 0.92, 'wine-rack');
      // Large cedar mash fermentation vat (酿酒木桶) near east-front wall
      const vatX = lxRight - 0.55, vatZ = 1.05;
      b.cyl(vatX, 0.46, vatZ, 1.12, 0.90, 1.12, PAL.wood, true);
      b.cyl(vatX, 0.24, vatZ, 1.16, 0.05, 1.16, PAL.woodDark, true);
      b.cyl(vatX, 0.70, vatZ, 1.16, 0.05, 1.16, PAL.woodDark, true);
      b.cyl(vatX, 0.92, vatZ, 1.04, 0.05, 1.04, PAL.woodPale, true);
      b.addFurnitureBlocker(vatX, vatZ, 0.62, 0.62, 0.96, 'fermentation-vat');
      buildReedMat(b, -1.95, -0.15, 2.35, 1.85);
      buildLowTable(b, -1.95, -0.35, 1.45, 0.78, 0.36);
      buildLacquerSet(b, -2.18, -0.35, 0.39);
      buildLacquerSet(b, -1.62, -0.35, 0.39);
      buildOilLamp(h, b, -2.52, 0.39, -0.52, true);
      registerSeat(h, b, -1.95, 0.45, hearthX, -0.35, 0.05);
      registerDetail(h, b, 0, 0.70, lzBack + 0.24, {
        prompt: '轻叩桃醪酒瓮 · 桃花酿酒坊',
        notes: {
          day: '轻叩红泥封口的七口陶瓮，瓮腹浑厚作响，缝隙间隐约透出新稻与春桃发酵的清甜醪香。',
          rain: '阴雨最宜温醪，七口泥封酒瓮齐齐卧在木架上，大木桶曲香悠远，火塘边已温好待客谷酿。',
          night: '夜寒灯暖，陈年桃醪在红泥封口下沉睡，只等岁时乡宴或远客登门启封共酌。'
        }
      });
    } else if (h.role === 'study') {
      // Serene whitewash & dark-slate Scholar's Study (9.4 × 6.2m)
      // Twin tall 4-tier bamboo-slip bookcases flanking the central north mulberry window
      for (const bx of [-2.15, 2.15]) {
        buildShelf(b, bx, lzBack + 0.14, 1.78, 0.44, 4, 0);
        for (let t = 0; t < 4; t++) {
          for (let s = -2; s <= 2; s++) {
            b.cyl(bx + s * 0.31, 0.34 + t * 0.42, lzBack + 0.14, 0.095, 0.32, 0.095, (t + s) % 2 === 0 ? PAL.bamboo : PAL.woodPale, false, Math.PI * 0.5, 0, 0);
          }
        }
      }
      // Scholar's wide reading desk + unrolled bamboo slips + inkstone + oil lamp
      buildReedMat(b, -1.35, 0.08, 2.15, 1.75);
      buildLowTable(b, -1.35, -0.62, 1.68, 0.78, 0.38);
      b.box(-1.48, 0.42, -0.62, 0.62, 0.022, 0.36, PAL.bamboo);
      b.box(-0.96, 0.425, -0.60, 0.18, 0.032, 0.22, PAL.stoneDark); // inkstone
      b.cyl(-0.74, 0.47, -0.78, 0.09, 0.14, 0.09, PAL.bamboo); // brush pot
      buildOilLamp(h, b, -0.68, 0.41, -0.44, false);
      // Scroll chest near west-front wall
      b.box(lxLeft + 0.18, 0.28, 0.98, 0.58, 0.54, 0.96, PAL.woodDark);
      b.addFurnitureBlocker(lxLeft + 0.18, 0.98, 0.34, 0.52, 0.60, 'scroll-chest');
      // Dedicated guqin alcove on east side
      buildReedMat(b, lxRight - 0.55, -0.15, 1.35, 1.75);
      buildLowTable(b, lxRight - 0.24, -0.15, 0.50, 1.38, 0.42);
      b.box(lxRight - 0.24, 0.475, -0.15, 0.22, 0.05, 1.18, PAL.lacquerBlack);
      b.box(lxRight - 0.24, 0.505, -0.15, 0.10, 0.012, 1.00, PAL.linen);
      registerSeat(h, b, -1.35, 0.22, -1.35, -0.72, 0.05);
      registerDetail(h, b, -1.35, 0.46, -0.62, {
        prompt: '翻阅韦编竹简 · 桃源简室书斋',
        notes: {
          day: '粉墙黛瓦静室之中，两列书架满置韦编竹简，古隶笔意朴拙，记着山中廿四节气桑麻农候，绝无秦后年号。',
          rain: '雨落窗外桑林，展开一卷韦编旧简，青石砚台墨痕犹润，满室书香清寂。',
          night: '青灯如豆，简牍字行在暖光中舒展，不知有汉，无论魏晋，唯有山中日月长明。'
        }
      });
      const [sx, sy, sz] = b.toWorld(-1.35, 0.46, -0.62);
      targets.push({ id: 'bamboo-slips-desk', x: sx, y: sy, z: sz, range: 5.5 });
    } else if (h.role === 'potter-tea') {
      // Potter's Tea Pavilion (8.6 × 6.0m) — hearth aligns with qin-han-completion ember anchor!
      buildHearth(h, b, hearthX, -0.35, false);
      buildShelf(b, -1.85, lzBack + 0.14, 2.15, 0.46, 3, 0);
      for (let t = 0; t < 3; t++) {
        for (let k = -2; k <= 2; k++) {
          b.jar(-1.85 + k * 0.40, 0.29 + t * 0.42, lzBack + 0.14, 0.22, 0.28, (t + k) % 2 === 0 ? PAL.clay : PAL.clayWarm);
        }
      }
      // Primary tea tasting table + celadon cups
      buildReedMat(b, -1.35, -0.05, 1.85, 1.50);
      buildLowTable(b, -1.35, -0.45, 1.12, 0.66, 0.36);
      b.put(bowlGeo, -1.55, 0.39, -0.42, 0.13, 0.06, 0.13, '#A5C2B6');
      b.put(bowlGeo, -1.24, 0.39, -0.48, 0.13, 0.06, 0.13, '#A5C2B6');
      buildOilLamp(h, b, -0.96, 0.39, -0.58, true);
      // Secondary guest tea table near front-west window
      buildReedMat(b, -2.35, 1.05, 1.38, 1.18);
      buildLowTable(b, -2.35, 1.05, 0.88, 0.54, 0.36);
      b.put(bowlGeo, -2.48, 0.39, 1.05, 0.12, 0.06, 0.12, '#A5C2B6');
      b.put(bowlGeo, -2.22, 0.39, 1.02, 0.12, 0.06, 0.12, '#A5C2B6');
      // Timber potter's wheel (陶轮) near east-front wall
      b.cyl(lxRight - 0.35, 0.18, 0.98, 0.72, 0.10, 0.72, PAL.woodDark, true);
      b.cyl(lxRight - 0.35, 0.38, 0.98, 0.12, 0.36, 0.12, PAL.wood);
      b.cyl(lxRight - 0.35, 0.56, 0.98, 0.54, 0.07, 0.54, PAL.woodPale, true);
      b.jar(lxRight - 0.35, 0.60, 0.98, 0.22, 0.24, PAL.clay);
      b.addFurnitureBlocker(lxRight - 0.35, 0.98, 0.42, 0.42, 0.82, 'potter-wheel');
      registerSeat(h, b, -1.35, 0.28, hearthX, -0.35, 0.05);
      // Covered outdoor front-veranda rain-watching tea corner (廊下听雨茶座, interactive E seat!)
      if (porchDepth > 0.8) {
        const vx = -2.55;
        const vz = hd + porchDepth * 0.46;
        buildReedMat(b, vx, vz - 0.04, 1.32, 0.84);
        buildLowTable(b, vx, vz + 0.24, 0.84, 0.36, 0.34, false);
        b.jar(vx - 0.18, 0.37, vz + 0.24, 0.16, 0.20, PAL.clay);
        b.put(bowlGeo, vx + 0.08, 0.37, vz + 0.22, 0.11, 0.055, 0.11, '#A5C2B6');
        b.put(bowlGeo, vx + 0.24, 0.37, vz + 0.26, 0.11, 0.055, 0.11, '#A5C2B6');
        const [vsx, , vsz] = b.toWorld(vx, 0, vz - 0.14);
        const [vlx, , vlz] = b.toWorld(vx, 0, vz + 4.8);
        const [vex, , vez] = b.toWorld(0, 0, vz);
        restSeats.push({
          id: 'veranda-seat:' + h.id,
          name: h.name + '前廊',
          prompt: '前廊听雨品茶 · 陶匠茶舍',
          x: vsx,
          y: h.floorY,
          z: vsz,
          seatY: 0.06,
          lookX: vlx,
          lookY: h.floorY + 1.05,
          lookZ: vlz,
          exitAngle: Math.atan2(vez - vsz, vex - vsx),
          notes: {
            snow: '歇山木廊挡去纷扬飞雪，案头青瓷热茶白汽轻袅，坐看满村茅舍素瓦渐成水墨雪卷。',
            rain: '倚坐歇山木廊低栏之畔，檐水珠帘滴落青阶，手捧青瓷热茶看村巷烟雨，惬意忘机。',
            night: '廊下晚风微凉，案头素瓷茶盏余温犹存，静望村舍灯火渐次明灭。',
            day: '半敞前廊荫凉清风穿拂，临栏试一盏谷中新茶，街畔鸡犬往来尽收眼底。'
          },
          indoor: false,
          veranda: true,
          houseId: h.id
        });
      }
      registerDetail(h, b, -1.85, 0.88, lzBack + 0.20, {
        prompt: '细察灰陶素坯 · 陶匠茶舍',
        notes: {
          day: '木架上列着刚出龙窑的灰陶罐与素胎茶碗，指腹触去温润粗朴，一旁陶轮尚留湿泥微润。',
          rain: '雨天湿润不宜拉坯，陶匠便在歇山前廊内炉边煎起山泉云雾茶，满架灰陶静待晴日再烧。',
          night: '火塘橘红光晕拂过层层素坯陶罐，简朴器形里藏着山民世代相传的手艺温度。'
        }
      });
    } else if (h.role === 'granary') {
      // High-ridge Granary & Farm-Tool Barn (9.8 × 6.6m)
      for (let k = -2; k <= 2; k++) {
        const bx = k * 0.94;
        b.put(vesselGeo, bx, 0.02, lzBack + 0.24, 0.74, 0.58, 0.74, PAL.bamboo);
        b.cyl(bx, 0.58, lzBack + 0.24, 0.62, 0.10, 0.62, PAL.millet, true);
      }
      b.addFurnitureBlocker(0, lzBack + 0.24, 2.35, 0.44, 0.70, 'grain-baskets');
      // Heavy timber grain chest near west-front wall
      b.box(lxLeft + 0.25, 0.42, 1.05, 1.15, 0.82, 0.68, PAL.wood);
      b.box(lxLeft + 0.25, 0.85, 1.05, 1.22, 0.07, 0.74, PAL.woodDark);
      b.addFurnitureBlocker(lxLeft + 0.25, 1.05, 0.64, 0.40, 0.90, 'grain-chest');
      // Leaning wooden plow, heavy grain mortar & winnowing basket along east wall
      b.box(lxRight - 0.10, 0.75, -0.35, 0.11, 1.55, 0.11, PAL.woodDark, 0, 0, 0.24);
      b.box(lxRight - 0.28, 0.24, -0.35, 0.60, 0.12, 0.16, PAL.wood);
      b.cyl(lxRight - 0.22, 0.28, 0.85, 0.52, 0.56, 0.52, PAL.wood, true);
      b.addFurnitureBlocker(lxRight - 0.20, 0.25, 0.40, 0.98, 0.90, 'farm-tools');
      buildReedMat(b, -1.85, -0.15, 1.78, 1.48);
      buildLowTable(b, -1.85, -0.35, 1.04, 0.58, 0.36);
      buildOilLamp(h, b, -1.85, 0.39, -0.35, false);
      registerSeat(h, b, -1.85, 0.32, 0.25, -0.55, 0.05);
      registerDetail(h, b, 0, 0.60, lzBack + 0.28, {
        prompt: '查看金粟谷囤 · 农具谷室',
        notes: {
          day: '高脊大仓内五只大竹囤盛满粒粒饱满的金黄粟谷，墙边曲木犁头尚沾着春泥，丰衣足食不假外求。',
          rain: '雨季高脊谷室干燥通风，竹囤里的金粟清香扑鼻，曲木犁与木臼安稳歇在墙角。',
          night: '昏黄油灯下满囤谷粟泛着温和金光，安稳丰稔，正是桃源人家最踏实的底气。'
        }
      });
    } else if (h.role === 'carpenter') {
      // Back-lane Lacquer & Carpentry Workshop (8.9 × 5.9m)
      const bx = lxRight - 0.25;
      b.box(bx, 0.72, -0.15, 0.82, 0.11, 2.85, PAL.woodPale);
      for (const sz of [-1.32, 0, 1.02]) {
        for (const sx of [-0.30, 0.30]) {
          b.box(bx + sx, 0.36, sz, 0.09, 0.70, 0.09, PAL.woodDark);
        }
      }
      b.box(bx - 0.06, 0.81, -0.55, 0.16, 0.08, 0.40, PAL.woodDark); // hand plane
      b.box(bx + 0.08, 0.80, 0.35, 0.22, 0.09, 0.10, PAL.wood); // wooden mallet
      b.addFurnitureBlocker(bx, -0.15, 0.48, 1.48, 0.88, 'workbench');
      // Seasoned cedar lumber stack along west-front wall
      for (let k = 0; k < 3; k++) {
        b.box(lxLeft + 0.22, 0.10 + k * 0.13, 0.98, 0.56, 0.10, 1.42, k % 2 === 0 ? PAL.woodPale : PAL.wood);
      }
      b.addFurnitureBlocker(lxLeft + 0.22, 0.98, 0.34, 0.76, 0.46, 'lumber-stack');
      // Wide lacquerware curing shelf along back-left
      buildShelf(b, -1.65, lzBack + 0.14, 1.98, 0.46, 3, 0);
      for (let t = 0; t < 3; t++) {
        for (let k = -2; k <= 2; k++) {
          b.put(bowlGeo, -1.65 + k * 0.38, 0.29 + t * 0.42, lzBack + 0.14, 0.20, 0.10, 0.15, (t + k) % 2 === 0 ? PAL.lacquerRed : PAL.lacquerBlack);
        }
      }
      buildReedMat(b, -1.65, 0.15, 1.75, 1.40);
      buildLowTable(b, -1.65, -0.38, 0.98, 0.56, 0.36);
      buildOilLamp(h, b, -1.65, 0.39, -0.38, false);
      registerSeat(h, b, -1.65, 0.32, 0.85, -0.25, 0.05);
      registerDetail(h, b, -1.65, 0.82, lzBack + 0.20, {
        prompt: '细抚朱黑漆器 · 后巷漆木工坊',
        notes: {
          day: '硬山青瓦木坊里，架上新髹的朱黑漆碗正在阴干，生漆微香与杉木刨花气息交织。',
          rain: '阴雨湿气反倒最合生漆阴干成膜，架上一排漆杯越发黑亮润泽，如凝松烟。',
          night: '油灯轻映长木案上的木刨与漆盏，白日斧凿声歇，唯余满室松香。'
        }
      });
    } else if (h.role === 'apiary') {
      // Cozy hip-roofed Honey & Flower Cottage (7.4 × 5.6m)
      b.box(0, 0.30, lzBack + 0.14, 2.45, 0.07, 0.48, PAL.wood);
      for (const sx of [-1.08, 1.08]) b.box(sx, 0.15, lzBack + 0.14, 0.08, 0.30, 0.42, PAL.woodDark);
      for (let k = -2; k <= 2; k++) {
        b.jar(k * 0.48, 0.34, lzBack + 0.14, 0.32, 0.42, k % 2 === 0 ? '#B88844' : PAL.clayWarm);
      }
      b.addFurnitureBlocker(0, lzBack + 0.14, 1.28, 0.30, 0.80, 'honey-stand');
      buildDaybed(b, lxRight - 0.24, -0.25, 1.78, 0.86, Math.PI * 0.5);
      buildReedMat(b, -1.25, -0.15, 1.75, 1.50);
      b.cyl(-1.25, 0.34, -0.30, 0.96, 0.06, 0.96, PAL.wood, true);
      b.cyl(-1.25, 0.17, -0.30, 0.32, 0.32, 0.32, PAL.woodDark);
      b.addFurnitureBlocker(-1.25, -0.30, 0.50, 0.50, 0.42, 'round-table');
      buildOilLamp(h, b, -1.25, 0.37, -0.30, false);
      registerSeat(h, b, -1.25, 0.40, -1.25, -0.40, 0.05);
      registerDetail(h, b, 0, 0.62, lzBack + 0.20, {
        prompt: '轻嗅山花蜜罐 · 花香蜜筑',
        notes: {
          day: '木架上五口蜜罐以蜡布扎紧，细闻能辨出春桃与野桂的清甜花香，澄澈如琥珀。',
          rain: '雨歇蜜蜂归桶，屋里几坛山花蜜甜气氤氲，配上一盏清茶便忘了窗外阴湿。',
          night: '黄蜡灯影映着圆案与蜜罐，满屋暖香柔和，令远行旅人眉目舒展。'
        }
      });
    } else {
      // role === 'hermit-qin': serene minimalist bamboo-view guqin pavilion (7.6 × 5.4m)
      buildDaybed(b, lxLeft + 0.22, -0.35, 1.88, 0.88, Math.PI * 0.5);
      buildReedMat(b, 0.55, -0.45, 2.05, 1.65);
      buildLowTable(b, 0.55, lzBack + 0.56, 1.48, 0.58, 0.40);
      b.box(0.55, 0.455, lzBack + 0.56, 1.16, 0.048, 0.22, PAL.lacquerBlack);
      b.box(0.55, 0.485, lzBack + 0.56, 0.98, 0.010, 0.10, PAL.linen);
      b.cyl(1.16, 0.47, lzBack + 0.56, 0.14, 0.12, 0.14, PAL.bronze);
      buildOilLamp(h, b, -0.06, 0.43, lzBack + 0.56, false);
      b.box(lxRight - 0.18, 0.26, 0.65, 0.54, 0.52, 0.92, PAL.woodDark);
      b.addFurnitureBlocker(lxRight - 0.18, 0.65, 0.32, 0.50, 0.58, 'chest');
      registerSeat(h, b, 0.55, lzBack + 1.22, 0.55, lzBack - 0.4, 0.05);
      registerDetail(h, b, 0.55, 0.52, lzBack + 0.56, {
        prompt: '轻抚七弦素琴 · 幽篁琴室',
        soundKind: 'guqin',
        notes: {
          day: '指尖轻挑丝弦，一声清越羽音在青瓦歇山素室梁间悠悠散开，窗外修竹沙沙似与琴声相和。',
          rain: '丝弦泛音伴着雨打竹叶与青瓦细滴，静室清泠，令人顿忘尘嚣。',
          night: '孤灯照素琴，一缕清音穿窗入竹林深处，松风竹韵尽归指下。'
        }
      });
    }
    registerVillagerPlan(h);
  }

  // ---- Build #12: 西坞山阴药庐 (Valley Borderlands Herb Cottage) ----
  const hc = valleyBorderlands?.layout?.herbCottage;
  if (hc && Number.isFinite(hc.x) && Number.isFinite(hc.z)) {
    const floorY = Number.isFinite(hc.floorY) ? hc.floorY : (hc.y + 0.26);
    const h = {
      index: houses.length,
      id: 'herb-cottage',
      name: '西坞山阴药庐',
      role: 'herb-cottage',
      kind: 'borderlands',
      x: hc.x,
      z: hc.z,
      rot: hc.rot || 0.24,
      w: hc.w || 5.0,
      h: 2.28,
      d: hc.d || 3.9,
      cabCenterZ: 0,
      floorY: floorY + 0.005,
      wallTopY: Number.isFinite(hc.wallTopY) ? hc.wallTopY : (floorY + 2.28),
      ridgeY: Number.isFinite(hc.ridgeY) ? hc.ridgeY : (floorY + 3.52),
      doorLocalX: Number.isFinite(hc.doorLocalX) ? hc.doorLocalX : -0.62,
      doorLocalZ: (Number.isFinite(hc.doorLocalZ) ? hc.doorLocalZ : (hc.d || 3.9) * 0.5) - 0.10,
      doorW: hc.doorW || 1.04,
      doorH: hc.doorH || 1.88,
      defaultOpen: true,
      doorProfile: 'light',
      doorTint: '#7C6142',
      seatPrompt: '药庐品药茶 · 山阴药庐',
      seatNotes: {
        snow: '大雪压竹坞，药庐小灶文火煎着温中姜桂茶，满室草木暖香隔绝山寒。',
        rain: '山阴细雨拂竹，百草木柜药香清苦，小灶瓦罐文火煎药咕嘟作响。',
        night: '药庐油灯温黄，梁间悬着干艾紫苏，一碗热甘菊茶驱尽山夜寒气。',
        day: '支摘窗高高支起，山泉清风穿过满室药香，静坐席间心神俱安。'
      },
      hearth: null,
      lamp: null,
      door: null
    };
    houses.push(h);
    const b = makeBuilder(h);
    buildFloorAndCeiling(h, b, false);
    registerDoor(h);

    // Tall multi-drawer apothecary cabinet (百草药柜) along north-west wall (clear of rear window)
    const cabX = -1.35, cabZ = -1.45;
    b.box(cabX, 0.82, cabZ, 1.48, 1.62, 0.44, PAL.woodDark);
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 4; c++) {
        const dx = cabX - 0.52 + c * 0.345;
        const dy = 0.22 + r * 0.30;
        b.box(dx, dy, cabZ + 0.225, 0.29, 0.24, 0.03, (r + c) % 2 === 0 ? PAL.wood : PAL.woodPale);
        b.box(dx, dy, cabZ + 0.25, 0.06, 0.03, 0.025, PAL.bronze);
      }
    }
    b.addFurnitureBlocker(cabX, cabZ, 0.78, 0.28, 1.68, 'apothecary-cabinet');
    const [ax, ay, az] = b.toWorld(cabX, 0.95, cabZ + 0.22);
    targets.push({ id: 'apothecary-cabinet', x: ax, y: ay, z: az, range: 5.5 });

    // Hanging dried herb bundles from interior collar beam
    const beamY = h.wallTopY - h.floorY - 0.14;
    for (const [hxOff, col] of [[-0.55, PAL.herbGreen], [0.05, PAL.herbPurple], [0.65, PAL.herbGold], [1.18, PAL.herbGreen]]) {
      b.cyl(hxOff, beamY - 0.24, -0.15, 0.14, 0.38, 0.14, col);
    }

    // Long apothecary sorting table + herb mortar + bamboo tally slips + oil lamp (east side)
    buildReedMat(b, 0.95, 0.20, 1.55, 1.35);
    buildLowTable(b, 1.05, -0.12, 1.18, 0.64, 0.40);
    b.cyl(0.80, 0.49, -0.10, 0.20, 0.14, 0.20, PAL.stone); // mortar
    b.box(1.18, 0.44, -0.14, 0.34, 0.022, 0.24, PAL.bamboo); // herb tallies
    buildOilLamp(h, b, 1.44, 0.43, -0.28, true);

    // Simmering decoction stove in NE corner
    buildHearth(h, b, 1.48, -1.25, true);
    registerSeat(h, b, 0.95, 0.56, 1.05, -0.45, 0.05);
    registerDetail(h, b, cabX, 0.96, cabZ + 0.25, {
      prompt: '轻嗅百草药屉 · 西坞山阴药庐',
      notes: {
        day: '二十格樟木药屉刻着艾叶、紫苏、甘菊、白芷古名，微开一隙便有清苦干草香气漫出。',
        rain: '雨湿竹坞，药屉里的陈艾与茯苓仍干爽清冽，灶上瓦罐正慢火煎着驱寒姜茶。',
        night: '灯影映在斑驳铜环与药屉木纹上，采药老丈的手记竹筹整齐码在案头。'
      }
    });
  }

  // ---- Build #13: 西岭云樵茅舍 (Outer Wilds Woodcutter Hut) ----
  const wh = outerWilds?.layout?.woodcutterHut;
  if (wh && Number.isFinite(wh.x) && Number.isFinite(wh.z)) {
    const floorY = Number.isFinite(wh.floorY) ? wh.floorY : (surfaceSafe(wh.x, wh.z) + 0.34);
    const h = {
      index: houses.length,
      id: 'woodcutter-hut',
      name: '西岭云樵茅舍',
      role: 'woodcutter',
      kind: 'outer-wilds',
      x: wh.x,
      z: wh.z,
      rot: wh.rot || 0.72,
      w: wh.w || 3.1,
      h: 2.04,
      d: wh.d || 2.2,
      cabCenterZ: Number.isFinite(wh.cabCenterZ) ? wh.cabCenterZ : -0.25,
      floorY: floorY + 0.005,
      wallTopY: Number.isFinite(wh.wallTopY) ? wh.wallTopY : (floorY + 2.04),
      ridgeY: Number.isFinite(wh.ridgeY) ? wh.ridgeY : (floorY + 3.12),
      doorLocalX: Number.isFinite(wh.doorLocalX) ? wh.doorLocalX : 0,
      doorLocalZ: (Number.isFinite(wh.doorLocalZ) ? wh.doorLocalZ : 0.85) - 0.08,
      doorW: wh.doorW || 0.96,
      doorH: wh.doorH || 1.88,
      singleLeaf: true,
      defaultOpen: true,
      doorProfile: 'light',
      doorTint: '#7B5F3E',
      seatPrompt: '云岭烤火 · 云樵茅舍',
      seatNotes: {
        snow: '西岭大雪封松，茅舍虽小却炉火通红，围炉炙松柴遥望谷中素雪如银。',
        rain: '西岭松涛伴骤雨，樵舍虽小却遮风避雨，松柴火塘红彤彤满室暖意。',
        night: '空山夜冷，火塘松脂微香，倚窗遥望山下村火点点如星。',
        day: '推开山居木门暂歇，满室干松清气，案头粗陶茶碗尚有余温。'
      },
      hearth: null,
      lamp: null,
      door: null
    };
    houses.push(h);
    const b = makeBuilder(h);
    buildFloorAndCeiling(h, b, false);
    registerDoor(h);

    // Compact rustic interior: NW hearth, NE narrow timber bunk, SE low tea stool & lamp
    buildHearth(h, b, -0.82, -0.72, true);
    buildDaybed(b, 0.78, -0.78, 1.18, 0.68, 0);
    buildReedMat(b, 0.02, -0.02, 1.05, 0.88);
    // Small window ledge table on east front corner + oil lamp
    buildLowTable(b, 0.92, 0.25, 0.56, 0.44, 0.38);
    b.put(bowlGeo, 0.82, 0.41, 0.26, 0.13, 0.065, 0.13, PAL.clay);
    buildOilLamp(h, b, 1.04, 0.41, 0.22, true);
    // Dry pine kindling stack by west front wall
    for (let k = 0; k < 3; k++) {
      b.cyl(-1.08, 0.07 + k * 0.09, 0.25, 0.09, 0.54, 0.09, PAL.wood, false, Math.PI * 0.5, 0, 0);
    }
    registerSeat(h, b, 0.05, -0.08, -0.82, -0.72, 0.05);
    registerDetail(h, b, -1.02, 0.34, 0.25, {
      prompt: '拂看松脂干薪 · 西岭云樵茅舍',
      notes: {
        day: '西墙脚码着刚劈好的红松干柴，断口犹见晶亮松脂，推门便可俯瞰山下整片桃源。',
        rain: '山雨阵阵敲打茅檐，备好的干松柴正好添进火塘，烧得一室暖烘烘的松脂甜香。',
        night: '空山夜深，松柴余烬映红半壁土墙，伴着松涛与远村灯火守望长夜。'
      }
    });
  }

  function surfaceSafe(x, z) {
    return typeof options.field?.sample === 'function' ? options.field.sample(x, z) : 0;
  }

  // ---- Build 4 Batched Meshes ----
  // 1. Static furniture, floors, ceiling linings & timber roof trusses
  const staticGeo = toGeometry(staticSk);
  const staticMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const staticMesh = new THREE.Mesh(staticGeo, staticMat);
  staticMesh.name = 'house-interiors-static';
  staticMesh.frustumCulled = true;
  group.add(staticMesh);

  // 2. Animated pivoting wooden door leaves (1 InstancedMesh)
  const doorGeo = buildDoorLeafGeometry();
  const doorMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const doorMesh = new THREE.InstancedMesh(doorGeo, doorMat, Math.max(1, doorLeaves.length));
  doorMesh.name = 'house-interiors-doors';
  doorMesh.count = doorLeaves.length;
  doorMesh.userData.dynamic = true;
  doorMesh.frustumCulled = false; // animated leaves spanning village + borderlands + outer wilds
  const _doorCol = new THREE.Color();
  for (let i = 0; i < doorLeaves.length; i++) {
    doorMesh.setColorAt(i, _doorCol.set(doorLeaves[i].tint).offsetHSL(0, 0, (i % 2) * 0.03 - 0.015));
  }
  if (doorMesh.instanceColor) doorMesh.instanceColor.needsUpdate = true;
  group.add(doorMesh);

  // 3. Emissive hearth embers & oil-lamp flames (1 InstancedMesh, skyIgnore: true)
  const rawGlowGeo = new THREE.OctahedronGeometry(0.5, 0);
  const glowGeo = rawGlowGeo.index ? rawGlowGeo.toNonIndexed() : rawGlowGeo;
  if (glowGeo !== rawGlowGeo) rawGlowGeo.dispose();
  {
    const gp = glowGeo.attributes.position;
    const gc = new Float32Array(gp.count * 3);
    for (let i = 0; i < gp.count; i++) {
      const y = gp.getY(i);
      const t = Math.max(0, Math.min(1, y + 0.5));
      _col.set(PAL.emberCore).lerp(_v.set ? new THREE.Color(PAL.flameTip) : _col, t);
      gc[i * 3] = _col.r;
      gc[i * 3 + 1] = _col.g;
      gc[i * 3 + 2] = _col.b;
    }
    glowGeo.setAttribute('color', new THREE.BufferAttribute(gc, 3));
  }
  const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  glowMat.userData.skyIgnore = true;
  const glowMesh = new THREE.InstancedMesh(glowGeo, glowMat, Math.max(1, glowSlots.length));
  glowMesh.name = 'house-interiors-glow';
  glowMesh.count = glowSlots.length;
  glowMesh.userData.dynamic = true;
  glowMesh.frustumCulled = false;
  group.add(glowMesh);

  // 4. Soft warm hearth & lamp floor glow pools + 6 rising veranda tea-steam puff slots (1 InstancedMesh, 0 extra draw calls!)
  const STEAM_SLOTS = 6;
  const steamPuffs = Array.from({ length: STEAM_SLOTS }, () => ({
    age: 0,
    life: 0,
    x: 0,
    y: -10,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    baseScale: 0.12,
    endScale: 0.28
  }));
  let steamWriteCursor = 0;

  const poolTex = buildWarmGlowTexture();
  const poolGeo = new THREE.PlaneGeometry(1, 1);
  poolGeo.rotateX(-Math.PI * 2 / 4); // -PI/2 flat on floor
  const poolMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    map: poolTex,
    transparent: true,
    opacity: 0.32,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  poolMat.userData.skyIgnore = true;
  const totalPoolInstances = Math.max(1, poolSlots.length + STEAM_SLOTS);
  const poolMesh = new THREE.InstancedMesh(poolGeo, poolMat, totalPoolInstances);
  poolMesh.name = 'house-interiors-pools';
  poolMesh.count = totalPoolInstances;
  poolMesh.renderOrder = 2;
  poolMesh.userData.dynamic = true;
  poolMesh.frustumCulled = false;
  const _poolCol = new THREE.Color();
  for (let i = 0; i < poolSlots.length; i++) {
    poolMesh.setColorAt(i, _poolCol.set('#ffbe66'));
  }
  for (let i = 0; i < STEAM_SLOTS; i++) {
    poolMesh.setColorAt(poolSlots.length + i, _poolCol.set('#eef3f7'));
  }
  if (poolMesh.instanceColor) poolMesh.instanceColor.needsUpdate = true;
  group.add(poolMesh);

  // Dispose temporary primitives
  boxGeo.dispose();
  cyl6.dispose();
  cyl8.dispose();
  jarGeo.dispose();
  vesselGeo.dispose();
  bowlGeo.dispose();
  rockGeo.dispose();

  // ---- Transform synchronization (zero per-frame allocations) ----
  function syncDoorMatrices() {
    for (let i = 0; i < houses.length; i++) {
      const door = houses[i].door;
      if (!door) continue;
      const p = door.progress;
      const eased = p * p * (3 - 2 * p);
      // Toggle collision cleanly once past half-open so player glides right through
      const passable = p > 0.42;
      door.blocker.disabled = passable;
      door.blocker.hw = passable ? 0 : door.blocker._baseHw;
      door.blocker.hd = passable ? 0 : door.blocker._baseHd;

      for (let j = 0; j < door.leaves.length; j++) {
        const leaf = door.leaves[j];
        let yaw;
        if (leaf.isRight) {
          yaw = leaf.baseRot + Math.PI - eased * leaf.openAngle;
        } else {
          yaw = leaf.baseRot + eased * leaf.openAngle;
        }
        _euler.set(0, yaw, 0, 'YXZ');
        _quat.setFromEuler(_euler);
        _mat.compose(_pos.set(leaf.hx, leaf.hy, leaf.hz), _quat, _scl.set(leaf.leafW, leaf.leafH, 1));
        doorMesh.setMatrixAt(leaf.index, _mat);
      }
    }
    doorMesh.instanceMatrix.needsUpdate = true;
  }

  let simTime = 0;
  let lastNightMix = 0;
  let lastRainMix = 0;
  let lastSnowMix = 0;
  let steamTriggerCount = 0;

  function triggerVerandaSteam(x, y, z, yaw = 0, isCold = false) {
    if (disposed || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return 0;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    const puffCount = isCold ? 5 : 4;
    for (let k = 0; k < puffCount; k++) {
      const slot = steamPuffs[steamWriteCursor % STEAM_SLOTS];
      steamWriteCursor = (steamWriteCursor + 1) % STEAM_SLOTS;
      const spread = (k - (puffCount - 1) * 0.5) * 0.065;
      const forwardDist = 0.44 + k * 0.055;
      slot.age = -k * 0.085; // Staggered gentle wisp release
      slot.life = (isCold ? 2.15 : 1.55) + (k % 2) * 0.25;
      slot.x = x + fx * forwardDist + rx * spread;
      slot.y = y - 0.14 - (k % 2) * 0.03;
      slot.z = z + fz * forwardDist + rz * spread;
      slot.vx = fx * (0.14 + k * 0.018) + rx * spread * 0.45;
      slot.vy = 0.26 + (k % 3) * 0.055;
      slot.vz = fz * (0.14 + k * 0.018) + rz * spread * 0.45;
      slot.yaw = yaw;
      slot.baseScale = isCold ? 0.14 : 0.11;
      slot.endScale = isCold ? 0.42 : 0.30;
    }
    steamTriggerCount++;
    return puffCount;
  }

  function syncGlowAndPools(t, nightMix, rainMix = 0, snowMix = 0, step = 0) {
    const coldAuto = Math.max(rainMix, snowMix * 0.95);
    for (let i = 0; i < glowSlots.length; i++) {
      const g = glowSlots[i];
      const isWarmAuto = nightMix > 0.25 || coldAuto > 0.38;
      const active = g.alwaysOn
        ? true
        : (g.manualOverride !== null ? g.manualOverride : (g.lit || isWarmAuto));
      if (!active) {
        _scl.set(0.0001, 0.0001, 0.0001);
        _quat.identity();
        _mat.compose(_pos.set(g.x, g.y - 10, g.z), _quat, _scl);
        glowMesh.setMatrixAt(i, _mat);
        g._intensity = 0;
        continue;
      }
      const flick = 0.88 + 0.14 * Math.sin(t * 6.4 + g.phase) + 0.08 * Math.cos(t * 11.2 + g.phase * 1.7);
      const boost = g.boost > 0 ? 1 + Math.min(0.65, g.boost * 0.22) : 1;
      const s = g.baseScale * flick * boost;
      _euler.set(0, t * 1.6 + g.phase, 0, 'YXZ');
      _quat.setFromEuler(_euler);
      _mat.compose(_pos.set(g.x, g.y + s * 0.22, g.z), _quat, _scl.set(s * 0.85, s * 1.38, s * 0.85));
      glowMesh.setMatrixAt(i, _mat);
      const warmMix = Math.max(nightMix, coldAuto * 0.62);
      g._intensity = (0.45 + 0.55 * warmMix) * boost * flick;
    }
    glowMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < poolSlots.length; i++) {
      const p = poolSlots[i];
      const g = glowSlots[p.glowIndex];
      const intensity = g?._intensity || 0;
      if (intensity <= 0.01) {
        _quat.identity();
        _mat.compose(_pos.set(p.x, p.y - 10, p.z), _quat, _scl.set(0.0001, 0.0001, 0.0001));
      } else {
        const r = p.radius * (0.72 + 0.28 * Math.min(1.4, intensity));
        _quat.identity();
        _mat.compose(_pos.set(p.x, p.y, p.z), _quat, _scl.set(r * 2, 1, r * 2));
      }
      poolMesh.setMatrixAt(i, _mat);
    }

    let anySteamActive = false;
    for (let k = 0; k < STEAM_SLOTS; k++) {
      const s = steamPuffs[k];
      if (s.life > 0) {
        if (step > 0) s.age += step;
        if (s.age >= s.life) {
          s.life = 0;
          s.age = 0;
        }
      }
      if (s.life > 0 && s.age >= 0) {
        anySteamActive = true;
        const u = Math.min(1, s.age / s.life);
        const env = Math.sin(u * Math.PI);
        const sc = (s.baseScale + (s.endScale - s.baseScale) * u) * (0.42 + 0.58 * env);
        const px = s.x + s.vx * s.age + Math.sin(t * 2.4 + k * 1.3) * 0.025 * u;
        const py = s.y + s.vy * s.age;
        const pz = s.z + s.vz * s.age + Math.cos(t * 2.1 + k * 1.1) * 0.025 * u;
        // Tilt XZ PlaneGeometry by +PI/2 around X so translucent radial disc rises vertically facing the seated viewer
        _euler.set(Math.PI * 0.5, s.yaw, 0, 'YXZ');
        _quat.setFromEuler(_euler);
        _mat.compose(_pos.set(px, py, pz), _quat, _scl.set(sc, 1, sc));
      } else {
        _quat.identity();
        _mat.compose(_pos.set(0, -10, 0), _quat, _scl.set(0.0001, 0.0001, 0.0001));
      }
      poolMesh.setMatrixAt(poolSlots.length + k, _mat);
    }
    poolMesh.instanceMatrix.needsUpdate = true;
    const baseOp = 0.14 + 0.28 * Math.max(nightMix, coldAuto * 0.62);
    poolMat.opacity = anySteamActive ? Math.max(baseOp, 0.34) : baseOp;
  }

  // Initial pose
  syncDoorMatrices();
  syncGlowAndPools(0, 0);

  // ---- Zero-allocation indoor query & weather occlusion helpers ----
  const indoorResult = {
    inside: false,
    factor: 0,
    houseId: null,
    houseName: '',
    floorY: 0,
    ceilingY: Infinity,
    hasHearth: false,
    hearthLit: false,
    lampLit: false
  };

  function getIndoorState(x, z, y) {
    indoorResult.inside = false;
    indoorResult.factor = 0;
    indoorResult.houseId = null;
    indoorResult.houseName = '';
    indoorResult.floorY = 0;
    indoorResult.ceilingY = Infinity;
    indoorResult.hasHearth = false;
    indoorResult.hearthLit = false;
    indoorResult.lampLit = false;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return indoorResult;

    for (let i = 0; i < houses.length; i++) {
      const h = houses[i];
      const dx = x - h.x;
      const dz = z - h.z;
      const reach = h.w + h.d;
      if (dx * dx + dz * dz > reach * reach) continue;
      const c = Math.cos(h.rot), s = Math.sin(h.rot);
      const lx = dx * c - dz * s;
      const lz = (dx * s + dz * c) - h.cabCenterZ;
      const hw = h.w * 0.5;
      const hd = h.d * 0.5;
      const margin = 0.45;
      if (Math.abs(lx) > hw + margin || Math.abs(lz) > hd + margin) continue;
      if (Number.isFinite(y) && (y > h.ridgeY + 0.4 || y < h.floorY - 1.2)) continue;

      const fx = Math.max(0, Math.min(1, (hw + margin - Math.abs(lx)) / (margin + 0.35)));
      const fz = Math.max(0, Math.min(1, (hd + margin - Math.abs(lz)) / (margin + 0.35)));
      const factor = fx * fz;
      const inside = Math.abs(lx) <= hw - 0.06 && Math.abs(lz) <= hd - 0.06;
      if (factor > indoorResult.factor) {
        indoorResult.inside = inside;
        indoorResult.factor = factor;
        indoorResult.houseId = h.id;
        indoorResult.houseName = h.name;
        indoorResult.floorY = h.floorY;
        // Exact vaulted ceiling height respecting transverse ('x') vs longitudinal ('z') ridge & hipped roofs
        let slopeFrac;
        if (h.ridgeAxis === 'x') {
          slopeFrac = Math.min(1, Math.abs(lz) / Math.max(0.5, hd));
          if (h.roofStyle === 'wudian' || h.roofStyle === 'xieshan') {
            const hipFrac = Math.min(1, Math.abs(lx) / Math.max(0.5, hw));
            slopeFrac = Math.max(slopeFrac, hipFrac * 0.82);
          }
        } else {
          slopeFrac = Math.min(1, Math.abs(lx) / Math.max(0.5, hw));
        }
        indoorResult.ceilingY = h.ridgeY - (h.ridgeY - h.wallTopY) * slopeFrac - 0.14;
        indoorResult.hasHearth = Boolean(h.hearth);
        indoorResult.hearthLit = Boolean(h.hearth);
        const lg = h.lamp ? glowSlots[h.lamp.glowIndex] : null;
        indoorResult.lampLit = Boolean(lg && (lg._intensity || 0) > 0.05);
      }
    }
    return indoorResult;
  }

  // Select up to 4 nearest houses around the camera for GPU rain/snow indoor culling (zero-alloc)
  const _nearestIdx = [-1, -1, -1, -1];
  const _nearestD2 = [Infinity, Infinity, Infinity, Infinity];
  function getWeatherOccluders(camX, camZ, outRects, outAxes) {
    for (let k = 0; k < 4; k++) {
      _nearestIdx[k] = -1;
      _nearestD2[k] = Infinity;
    }
    for (let i = 0; i < houses.length; i++) {
      const h = houses[i];
      const dx = h.x - camX;
      const dz = h.z - camZ;
      const d2 = dx * dx + dz * dz;
      if (d2 > 1400) continue; // > ~37m away, outside rain/snow volume
      for (let k = 0; k < 4; k++) {
        if (d2 < _nearestD2[k]) {
          for (let m = 3; m > k; m--) {
            _nearestD2[m] = _nearestD2[m - 1];
            _nearestIdx[m] = _nearestIdx[m - 1];
          }
          _nearestD2[k] = d2;
          _nearestIdx[k] = i;
          break;
        }
      }
    }
    let count = 0;
    for (let k = 0; k < 4; k++) {
      const idx = _nearestIdx[k];
      if (idx < 0) {
        outRects[k].set(0, -1000, 0, 0);
        outAxes[k].set(1, 0, 0, 0);
        continue;
      }
      const h = houses[idx];
      const c = Math.cos(h.rot), s = Math.sin(h.rot);
      const porchD = h.porchDepth || 0;
      const localCz = (h.cabCenterZ || 0) + porchD * 0.5;
      const cx = h.x + localCz * s;
      const cz = h.z + localCz * c;
      // outRects[k]: (centerX, centerZ, halfW, halfD) — includes covered front veranda when present
      // outAxes[k]:  (cosRot, sinRot, roofTopY, floorMinY)
      outRects[k].set(cx, cz, h.w * 0.5 + 0.35, h.d * 0.5 + porchD * 0.5 + 0.35);
      outAxes[k].set(c, s, h.ridgeY + 0.15, h.floorY - 0.5);
      count++;
    }
    return count;
  }

  // ---- Interactive Provider (E key for doors, hearths, oil lamps) ----
  let noteTimer = 0;
  let lastNoteText = '';
  let boundCtx = null;
  let _sightIgnoreBlocker = null;
  let _sightIgnoreHouseId = null;
  const _sightTarget = { x: 0, y: 0, z: 0 };
  const ignoreHouseBlocker = b =>
    (_sightIgnoreBlocker !== null && b === _sightIgnoreBlocker) ||
    (_sightIgnoreHouseId !== null && b.source === 'house-interior' && b.houseId === _sightIgnoreHouseId);

  function showNote(text, doc, duration = 3.8) {
    if (!text) return;
    const d = doc || boundCtx?.doc || (typeof document !== 'undefined' ? document : null);
    const noteEl = d?.getElementById?.('mystery-note');
    lastNoteText = text;
    noteTimer = duration;
    if (noteEl) {
      noteEl.textContent = text;
      noteEl.classList?.add?.('show');
    }
  }

  function isPointInsideHouse(h, x, z) {
    if (!h || !Number.isFinite(x) || !Number.isFinite(z)) return false;
    const dx = x - h.x;
    const dz = z - h.z;
    const c = Math.cos(h.rot || 0), s = Math.sin(h.rot || 0);
    const lx = dx * c - dz * s;
    const lzRaw = dx * s + dz * c;
    const lzCab = lzRaw - (h.cabCenterZ || 0);
    return Math.abs(lx) <= h.w * 0.5 + 0.14 && lzRaw <= h.doorLocalZ - 0.04 && lzCab >= -(h.d * 0.5 + 0.14);
  }

  function computeDoorPrompt(h, x, z) {
    if (!h?.door) return '';
    if (h.door.isOpen) return '掩门 · ' + h.name;
    const inside = isPointInsideHouse(h, x, z);
    return (inside ? '推门而出 · ' : '推门而入 · ') + h.name;
  }

  function getDoorPrompt(houseId, x, z) {
    const h = houses.find(item => item.id === houseId);
    return h ? computeDoorPrompt(h, x, z) : '';
  }

  function playDoorSound(sound, x, z, isOpen, volScale = 1, profile = 'standard') {
    if (!sound) return;
    const fire = () => {
      if (typeof sound.doorSwing === 'function') return sound.doorSwing(x, z, isOpen, volScale, profile);
      if (typeof sound.gateCreak === 'function') return sound.gateCreak(x, z);
      if (typeof sound.wood === 'function') return sound.wood(x, z);
      return false;
    };
    try {
      const unlocked = sound.unlock?.();
      const played = fire();
      if (!played && unlocked && typeof unlocked.then === 'function') {
        unlocked.then(() => { try { fire(); } catch (_) {} }).catch(() => {});
      } else if (unlocked?.catch) {
        unlocked.catch(() => {});
      }
    } catch (_) {}
  }

  function toggleDoorByCtrl(door, sound, doc, fromInside = false) {
    if (!door) return null;
    door.isOpen = !door.isOpen;
    door.target = door.isOpen ? 1 : 0;
    // Immediately unblock doorway on opening so player never waits for full swing
    if (door.isOpen) {
      door.blocker.disabled = true;
      door.blocker.hw = 0;
      door.blocker.hd = 0;
    }
    playDoorSound(sound, door.x, door.z, door.isOpen, 1.0, door.profile || 'standard');
    const line = door.isOpen
      ? (fromInside
        ? `轻推木门走出${door.houseName}，檐外天光草色扑面而来。`
        : `轻推木门，${door.houseName}内室豁然在目。`)
      : (fromInside
        ? `随手轻掩${door.houseName}木门，隔去檐外风声。`
        : `轻掩${door.houseName}木门，回望静谧村巷。`);
    showNote(line, doc, 3.0);
    return { id: door.id, isOpen: door.isOpen, fromInside: Boolean(fromInside), profile: door.profile || 'standard', line };
  }

  function triggerHearth(hearth, sound, doc) {
    if (!hearth) return null;
    const g = glowSlots[hearth.glowIndex];
    if (g) g.boost = 3.5;
    hearth.stokedUntil = simTime + 12;
    try {
      const unlocked = sound?.unlock?.();
      if (unlocked?.catch) unlocked.catch(() => {});
      if (typeof sound?.teaSimmer === 'function') sound.teaSimmer(hearth.x, hearth.z);
      else sound?.wood?.(hearth.x, hearth.z);
    } catch (_) {}
    const line = `拨旺${hearth.houseName}的松柴火塘，炭火哔剥生暖，瓦釜热气蒸腾。`;
    showNote(line, doc, 4.0);
    return { id: hearth.id, stoked: true, line };
  }

  function toggleLamp(lamp, sound, doc) {
    if (!lamp) return null;
    const g = glowSlots[lamp.glowIndex];
    if (!g) return null;
    const currentlyLit = g.manualOverride !== null ? g.manualOverride : (g.lit || lastNightMix > 0.25 || lastRainMix > 0.42);
    g.manualOverride = !currentlyLit;
    g.lit = g.manualOverride;
    try {
      const unlocked = sound?.unlock?.();
      if (unlocked?.catch) unlocked.catch(() => {});
      sound?.wood?.(lamp.x, lamp.z);
    } catch (_) {}
    const line = g.lit
      ? `捻亮${lamp.houseName}案头青陶油灯，满室映出温润灯影。`
      : `轻吹熄灭${lamp.houseName}油灯，窗外天光静静洒入室内。`;
    showNote(line, doc, 3.4);
    return { id: lamp.id, lit: g.lit, line };
  }

  function triggerDetail(detail, sound, doc) {
    if (!detail) return null;
    const notes = detail.notes || {};
    const primary = lastRainMix > 0.25
      ? (notes.rain || notes.day)
      : lastNightMix > 0.35
        ? (notes.night || notes.day)
        : (notes.day || notes.night || notes.rain);
    const pool = [primary, notes.day, notes.rain, notes.night].filter((v, idx, arr) => v && arr.indexOf(v) === idx);
    const line = pool[detail.visitCount % Math.max(1, pool.length)] || '';
    const noteStep = detail.visitCount++;
    try {
      const unlocked = sound?.unlock?.();
      if (unlocked?.catch) unlocked.catch(() => {});
      if (detail.soundKind === 'guqin' && typeof sound?.guqinPluck === 'function') {
        sound.guqinPluck(detail.x, detail.z, noteStep % 5);
      } else {
        sound?.wood?.(detail.x, detail.z);
      }
    } catch (_) {}
    showNote(line, doc, 4.4);
    return { id: detail.id, houseId: detail.houseId, soundKind: detail.soundKind, line };
  }

  function getVillagerHousePlan(houseIndex) {
    return villagerPlansByIndex[houseIndex] || null;
  }

  function ensureDoorOpenForVillager(houseIndex, listenerX, listenerZ) {
    const plan = villagerPlansByIndex[houseIndex];
    if (!plan) return false;
    const h = houses[houseIndex];
    const door = h?.door;
    if (!door) return false;
    if (door.isOpen) return true;
    door.isOpen = true;
    door.target = 1;
    door.blocker.disabled = true;
    door.blocker.hw = 0;
    door.blocker.hd = 0;
    if (simTime >= (door._villagerCreakUntil || 0)) {
      door._villagerCreakUntil = simTime + 5.0;
      const nearListener = !Number.isFinite(listenerX) || !Number.isFinite(listenerZ) ||
        Math.hypot(door.x - listenerX, door.z - listenerZ) < 18;
      if (nearListener && boundCtx?.sound) {
        playDoorSound(boundCtx.sound, door.x, door.z, true, 0.58, door.profile || 'standard');
      }
    }
    return true;
  }

  const activeHearthResult = { active: false, x: 0, z: 0, intensity: 0, houseId: null };
  function getActiveIndoorHearth(pos) {
    activeHearthResult.active = false;
    activeHearthResult.intensity = 0;
    activeHearthResult.houseId = null;
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return activeHearthResult;
    const st = getIndoorState(pos.x, pos.z, pos.y);
    if (!st.inside || !st.hasHearth || !st.houseId) return activeHearthResult;
    for (let i = 0; i < houses.length; i++) {
      const h = houses[i];
      if (h.id === st.houseId && h.hearth) {
        const g = glowSlots[h.hearth.glowIndex];
        activeHearthResult.active = true;
        activeHearthResult.x = h.hearth.x;
        activeHearthResult.z = h.hearth.z;
        activeHearthResult.intensity = g && g.boost > 0 ? 1 + Math.min(0.8, g.boost * 0.25) : 0.68;
        activeHearthResult.houseId = h.id;
        break;
      }
    }
    return activeHearthResult;
  }

  function toggleDoor(houseId, sound, doc, fromInside = false) {
    const h = houses.find(item => item.id === houseId);
    return h ? toggleDoorByCtrl(h.door, sound || boundCtx?.sound, doc || boundCtx?.doc, fromInside) : null;
  }

  function interactById(id, sound, doc, fromInside = false) {
    const it = interactables.find(item => item.id === id);
    if (!it) return null;
    const s = sound || boundCtx?.sound;
    const d = doc || boundCtx?.doc;
    if (it.kind === 'door') return toggleDoorByCtrl(it.ref, s, d, fromInside);
    if (it.kind === 'hearth') return triggerHearth(it.ref, s, d);
    if (it.kind === 'lamp') return toggleLamp(it.ref, s, d);
    if (it.kind === 'detail') return triggerDetail(it.ref, s, d);
    return null;
  }

  function bind(ctx = {}) {
    boundCtx = ctx;
    const { mysteries, player, sound, field, doc } = ctx;
    const allBlockers = ctx.blockers || [];
    if (!mysteries || typeof mysteries.registerProvider !== 'function') return () => {};

    return mysteries.registerProvider({
      id: 'house-interiors',
      pickTarget(camera, cfg) {
        if (!player?.state || !interactionAllowed(null, doc) || storyBusy(doc)) return null;
        const st = player.state;
        const third = st.view === 'third';
        const eye = {
          x: third ? st.x : camera.position.x,
          y: third ? st.y + st.eyeHeight : camera.position.y,
          z: third ? st.z : camera.position.z
        };
        const cp = Math.cos(st.pitch);
        const forward = { x: -Math.sin(st.yaw) * cp, y: Math.sin(st.pitch), z: -Math.cos(st.yaw) * cp };
        const alignBias = cfg?.alignBias ?? 2.2;
        let best = null;

        for (let i = 0; i < interactables.length; i++) {
          const it = interactables[i];
          const horiz = Math.hypot(it.x - st.x, it.z - st.z);
          if (horiz > it.range) continue;
          const dx = it.x - eye.x;
          const dy = it.y - eye.y;
          const dz = it.z - eye.z;
          const dist = Math.hypot(dx, dy, dz) || 1;
          if (dist > it.range + 0.9) continue;
          const dot = (dx * forward.x + dy * forward.y + dz * forward.z) / dist;
          if (dot < 0.72) continue;

          // Exclude the door's own blocker (and indoor furniture for hearths/lamps/details)
          // via predicate so sightBlocked reuses the cached spatial grid for allBlockers without per-frame rebuilds.
          _sightIgnoreBlocker = it.ownBlocker || null;
          _sightIgnoreHouseId = it.kind !== 'door' ? it.house.id : null;
          _sightTarget.x = it.x;
          _sightTarget.y = it.y;
          _sightTarget.z = it.z;
          if (field && sightBlocked(eye, _sightTarget, allBlockers, field, ignoreHouseBlocker)) continue;

          let prompt;
          if (it.kind === 'door') {
            prompt = computeDoorPrompt(it.house, st.x, st.z);
          } else if (it.kind === 'hearth') {
            prompt = '拨旺火塘 · ' + it.house.name;
          } else if (it.kind === 'detail') {
            prompt = it.ref.prompt;
          } else {
            const g = glowSlots[it.ref.glowIndex];
            const isLit = g && (g.manualOverride !== null ? g.manualOverride : (g.lit || lastNightMix > 0.25 || lastRainMix > 0.42));
            prompt = (isLit ? '熄灭油灯 · ' : '点亮油灯 · ') + it.house.name;
          }

          const score = dist + (1 - dot) * alignBias - (it.kind === 'door' ? 0.15 : 0);
          if (!best || score < best.score) {
            best = {
              kind: 'mystery',
              providerId: 'house-interiors',
              key: 'hi:' + it.id,
              ref: it,
              name: it.house.name,
              label: it.house.name,
              prompt,
              x: it.x,
              y: it.y,
              z: it.z,
              dist,
              dot,
              score
            };
          }
        }
        return best;
      },
      interact(target) {
        const it = target?.ref;
        if (!it) return null;
        if (it.kind === 'door') {
          const fromInside = isPointInsideHouse(it.house, player?.state?.x, player?.state?.z);
          return toggleDoorByCtrl(it.ref, sound, doc, fromInside);
        }
        if (it.kind === 'hearth') return triggerHearth(it.ref, sound, doc);
        if (it.kind === 'lamp') return toggleLamp(it.ref, sound, doc);
        if (it.kind === 'detail') return triggerDetail(it.ref, sound, doc);
        return null;
      }
    });
  }

  let disposed = false;

  function update(dt, elapsed, sky) {
    if (disposed) return;
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.05) : 0;
    if (step > 0) simTime += step;

    const timeId = sky?.timeId ?? sky?.getAppearance?.()?.timeId ?? 'day';
    const targetNight = timeId === 'night' ? 1 : timeId === 'dusk' ? 0.65 : timeId === 'dawn' ? 0.22 : 0;
    const targetRain = Math.max(0, Math.min(1, Number(sky?.rainIntensity ?? 0)));
    const targetSnow = Math.max(0, Math.min(1, Number(sky?.snowIntensity ?? 0)));
    const mixK = step > 0 ? (1 - Math.exp(-step * 2.5)) : 1;
    lastNightMix += (targetNight - lastNightMix) * mixK;
    lastRainMix += (targetRain - lastRainMix) * mixK;
    lastSnowMix += (targetSnow - lastSnowMix) * mixK;

    let doorsDirty = false;
    const swingK = step > 0 ? 1 - Math.exp(-step * 7.5) : 1;
    for (let i = 0; i < houses.length; i++) {
      const door = houses[i].door;
      if (!door) continue;
      const diff = door.target - door.progress;
      if (Math.abs(diff) > 0.0005) {
        door.progress += diff * swingK;
        if (Math.abs(door.target - door.progress) <= 0.001) door.progress = door.target;
        doorsDirty = true;
      }
    }
    if (doorsDirty) syncDoorMatrices();

    for (let i = 0; i < glowSlots.length; i++) {
      const g = glowSlots[i];
      if (g.boost > 0 && step > 0) {
        g.boost = Math.max(0, g.boost - step * 0.35);
      }
    }
    syncGlowAndPools(Number.isFinite(elapsed) ? elapsed : simTime, lastNightMix, lastRainMix, lastSnowMix, step);

    if (noteTimer > 0) {
      const d = boundCtx?.doc || (typeof document !== 'undefined' ? document : null);
      const shouldSuspend = Boolean(d && (!interactionAllowed(null, d) || storyBusy(d)));
      if (shouldSuspend) {
        noteTimer = 0;
      } else if (step > 0) {
        noteTimer = Math.max(0, noteTimer - step);
      }
      if (noteTimer <= 0) {
        const noteEl = d?.getElementById?.('mystery-note');
        if (noteEl && noteEl.textContent === lastNoteText) {
          noteEl.classList?.remove?.('show');
        }
      }
    }
  }

  function getStats() {
    let openDoors = 0;
    for (let i = 0; i < houses.length; i++) {
      if (houses[i].door?.isOpen) openDoors++;
    }
    const staticTris = staticGeo.attributes.position.count / 3;
    const doorTris = (doorGeo.attributes.position.count / 3) * doorLeaves.length;
    const glowTris = (glowGeo.attributes.position.count / 3) * glowSlots.length;
    const poolTris = (poolGeo.index ? poolGeo.index.count / 3 : poolGeo.attributes.position.count / 3) * poolSlots.length;
    return {
      houses: houses.length,
      openDoors,
      doorLeaves: doorLeaves.length,
      hearths: houses.filter(h => Boolean(h.hearth)).length,
      lamps: houses.filter(h => Boolean(h.lamp)).length,
      details: detailItems.length,
      villagerPlans: villagerPlansByIndex.filter(Boolean).length,
      restSeats: restSeats.length,
      shelters: shelters.length,
      targets: targets.length,
      blockers: blockers.length,
      drawCalls: 4,
      triangles: Math.round(staticTris + doorTris + glowTris + poolTris),
      staticTriangles: Math.round(staticTris),
      steamTriggers: steamTriggerCount,
      disposed
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    staticGeo.dispose();
    staticMat.dispose();
    doorGeo.dispose();
    doorMat.dispose();
    glowGeo.dispose();
    glowMat.dispose();
    poolGeo.dispose();
    poolMat.dispose();
    poolTex?.dispose?.();
    group.removeFromParent();
  }

  return {
    group,
    blockers,
    shelters,
    restSeats,
    targets,
    houses,
    details: detailItems,
    getIndoorState,
    getDoorPrompt,
    getWeatherOccluders,
    getVillagerHousePlan,
    ensureDoorOpenForVillager,
    getActiveIndoorHearth,
    triggerVerandaSteam,
    toggleDoor,
    interactById,
    bind,
    update,
    getStats,
    dispose
  };
}
