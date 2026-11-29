import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

import { createTerrain, createRiverDistance } from '../src/world/terrain.js';
import { createRiverCurve, sampleRiverSpine } from '../src/world/stream.js';
import { createCliff } from '../src/world/cliff.js';
import { createVillage } from '../src/world/village.js';
import { createProps } from '../src/world/props.js';
import { createHinterland } from '../src/world/hinterland.js';
import { createVillageScenes } from '../src/world/village-scenes.js';
import { createVillageLife } from '../src/world/village-life.js';
import { createExteriorExploration } from '../src/world/exterior-exploration.js';
import { createFlora } from '../src/world/flora.js';
import { createBoats } from '../src/world/boats.js';
import { createBarrier } from '../src/systems/barrier.js';
import { createPlayer } from '../src/player/controller.js';
import { createMap } from '../src/systems/map.js';
import { projectionFor } from '../src/systems/mapdraw.js';
import { createMapTeleport, resolveSafeTeleportSpot } from '../src/systems/map-teleport.js';

const world = JSON.parse(readFileSync(new URL('../src/data/world.json', import.meta.url), 'utf8'));
const mapExpansion = JSON.parse(readFileSync(new URL('../src/data/map-expansion.json', import.meta.url), 'utf8'));

// 1. Source hygiene checks
for (const rel of ['src/systems/map-teleport.js', 'src/systems/map.js']) {
  const src = readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
  assert.equal(/\bconsole\.log\s*\(/.test(src), false, `zero console.log in ${rel}`);
}
const themeCss = readFileSync(new URL('../src/map-time-theme.css', import.meta.url), 'utf8');
assert.equal(/brightness|filter\s*:/.test(themeCss), false, 'map-time-theme.css keeps zero filter rules');

// 2. Minimal mock DOM harness
class MockCtx {
  constructor() {
    this.globalAlpha = 1;
    this.fillStyle = '#000';
    this.strokeStyle = '#000';
    this.lineWidth = 1;
    this.font = '';
    this.textAlign = 'left';
    this.textBaseline = 'alphabetic';
    this.stack = [];
    this.texts = [];
  }
  save() { this.stack.push({ globalAlpha: this.globalAlpha, fillStyle: this.fillStyle, strokeStyle: this.strokeStyle }); }
  restore() { Object.assign(this, this.stack.pop() || {}); }
  clearRect() { this.texts = []; }
  fillRect() {}
  strokeRect() {}
  beginPath() {}
  closePath() {}
  moveTo() {}
  lineTo() {}
  arc() {}
  ellipse() {}
  rect() {}
  bezierCurveTo() {}
  quadraticCurveTo() {}
  fill() {}
  stroke() {}
  clip() {}
  setTransform() {}
  translate() {}
  rotate() {}
  scale() {}
  setLineDash() {}
  drawImage() {}
  putImageData() {}
  strokeText() {}
  fillText(val, x, y) { this.texts.push({ val: String(val), x, y, alpha: this.globalAlpha }); }
  measureText(s) { return { width: String(s || '').length * 10 }; }
  createImageData(w, h) { return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h }; }
  createRadialGradient() { return { addColorStop() {} }; }
  createLinearGradient() { return { addColorStop() {} }; }
}

class MockEl {
  constructor(id = '', tag = 'div') {
    this.id = id;
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.listeners = new Map();
    this.attributes = new Map();
    this.style = { cursor: 'default', setProperty() {} };
    this.clientWidth = id === 'map-sheet' ? 1200 : 150;
    this.clientHeight = id === 'map-sheet' ? 500 : 150;
    this.width = 300;
    this.height = 150;
    this.textContent = '';
    this.innerHTML = '';
    this.hidden = false;
    this.disabled = false;
    this.open = false;
    const cls = new Set();
    this._cls = cls;
    this.classList = {
      add: k => cls.add(k),
      remove: k => cls.delete(k),
      contains: k => cls.has(k),
      toggle: (k, f) => (f === undefined ? (cls.has(k) ? (cls.delete(k), false) : (cls.add(k), true)) : (f ? (cls.add(k), true) : (cls.delete(k), false)))
    };
    if (this.tagName === 'CANVAS') this.ctx = new MockCtx();
  }
  get className() { return Array.from(this._cls).join(' '); }
  set className(v) {
    this._cls.clear();
    for (const p of String(v || '').trim().split(/\s+/)) if (p) this._cls.add(p);
  }
  appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
  remove() {
    if (this.parentNode) {
      this.parentNode.children = this.parentNode.children.filter(c => c !== this);
      this.parentNode = null;
    }
  }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.get(k) ?? null; }
  addEventListener(t, cb) {
    if (!this.listeners.has(t)) this.listeners.set(t, []);
    this.listeners.get(t).push(cb);
  }
  removeEventListener(t, cb) {
    if (!this.listeners.has(t)) return;
    if (!cb) { this.listeners.delete(t); return; }
    this.listeners.set(t, this.listeners.get(t).filter(fn => fn !== cb));
  }
  dispatch(t, ev = {}) {
    let prevented = false;
    const event = {
      target: this,
      currentTarget: this,
      preventDefault() { prevented = true; },
      stopPropagation() {},
      ...ev
    };
    for (const fn of (this.listeners.get(t) || []).slice()) fn(event);
    return { prevented };
  }
  getContext() { return this.ctx; }
  querySelector(sel) {
    if (!sel || !sel.startsWith('.')) return null;
    const cls = sel.slice(1);
    const walk = node => {
      for (const ch of node.children) {
        if (ch.classList.contains(cls)) return ch;
        const hit = walk(ch);
        if (hit) return hit;
      }
      return null;
    };
    return walk(this);
  }
  getBoundingClientRect() {
    if (this.id === 'minimap') return { left: 0, top: 0, width: 150, height: 150 };
    return { left: 0, top: 0, width: 1200, height: 500 };
  }
  focus() {}
}

const storageMap = new Map();
globalThis.localStorage = {
  getItem: k => (storageMap.has(k) ? storageMap.get(k) : null),
  setItem: (k, v) => { storageMap.set(k, String(v)); },
  removeItem: k => { storageMap.delete(k); }
};

const ids = new Map([
  'scene', 'hint', 'view', 'view-name',
  'map', 'map-sheet', 'map-canvas', 'map-close', 'map-list', 'map-region', 'map-dest', 'map-time', 'map-count',
  'map-note-name', 'map-note-poem', 'map-dist', 'minimap', 'minimap-canvas', 'minimap-region',
  'toast', 'toast-k', 'toast-name'
].map(id => [id, new MockEl(id, id.includes('canvas') || id === 'scene' ? 'canvas' : 'div')]));

const mapNoteEl = new MockEl('map-note');
mapNoteEl.className = 'map__note';
mapNoteEl.appendChild(ids.get('map-note-name'));
mapNoteEl.appendChild(ids.get('map-note-poem'));
mapNoteEl.appendChild(ids.get('map-dist'));
ids.get('map').appendChild(mapNoteEl);
const mapHintEl = new MockEl('map-hint', 'p');
mapHintEl.className = 'map__hint';
ids.get('map').appendChild(mapHintEl);

const bodyEl = new MockEl('body');
bodyEl.classList.add('curtain-open');
const timers = [];
globalThis.window = {
  innerWidth: 1280,
  innerHeight: 720,
  devicePixelRatio: 1,
  matchMedia: () => ({ matches: false }),
  addEventListener() {},
  removeEventListener() {},
  setTimeout: (fn) => { timers.push(fn); return timers.length; },
  clearTimeout() {}
};
globalThis.document = {
  body: bodyEl,
  pointerLockElement: null,
  getElementById: id => {
    if (ids.has(id)) return ids.get(id);
    for (const ch of bodyEl.children) if (ch.id === id) return ch;
    return null;
  },
  createElement: tag => new MockEl('', tag),
  addEventListener() {},
  removeEventListener() {}
};
globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = () => {};
globalThis.Path2D = class { moveTo() {} lineTo() {} };

// 3. Build real world terrain, cliff, village, colliders & barrier
const riverCurve = createRiverCurve(world.stream.points);
const riverSpine = sampleRiverSpine(riverCurve, 160);
const distanceToRiver = createRiverDistance(riverSpine);
const terrain = createTerrain(world.terrain, distanceToRiver, world.stream);
const field = terrain.field;
const cliff = createCliff(world.cliff, field);
const village = createVillage(world.village, field, world.terrain);
const props = createProps(world.props, field, village.houseInfo, village.plots, village.road);
const basin = world.terrain.basin;
const floraField = {
  half: field.half,
  sample: (x, z) => field.sample(x, z),
  slope: (x, z) => Math.hypot(x - basin.x, z - basin.z) < basin.inner * 1.05 ? 9 : field.slope(x, z)
};
const flora = createFlora(world.flora, floraField, distanceToRiver, riverCurve, world.player.spawn, () => false);
const boats = createBoats(world.boats, { surfaceY: () => world.terrain.waterLevel }, world.terrain, riverCurve, field);
const hinterland = createHinterland(world.hinterland, field, distanceToRiver, world, village, props, cliff);
const villageScenes = createVillageScenes(world, field, distanceToRiver, village, props, cliff, hinterland);
const villageLife = createVillageLife(world, field, distanceToRiver, village, props, cliff, hinterland, villageScenes, flora);
const exterior = createExteriorExploration(world, field, distanceToRiver, riverCurve, flora, boats, cliff);

const allBlockers = cliff.blockers.concat(
  village.blockers,
  hinterland.blockers,
  villageScenes.blockers,
  villageLife.blockers,
  exterior.blockers
);
const barrier = createBarrier(allBlockers);
const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 400);
const player = createPlayer(ids.get('scene'), world.player, field, world.terrain, ids.get('hint'), {
  viewEl: ids.get('view'),
  viewNameEl: ids.get('view-name'),
  blockers: allBlockers,
  cliff: world.cliff
});

let checks = 0;
function check(cond, msg) {
  assert.ok(cond, msg);
  checks++;
}

// 4. Safe landing verification across ALL 24 POIs + hazard coordinates
const allPois = world.map.pois.concat(mapExpansion.pois || []);
const pond = world.terrain.pond;
const waterLevel = world.terrain.waterLevel;

for (const poi of allPois) {
  const safe = resolveSafeTeleportSpot(poi.x, poi.z, { world, field, blockers: allBlockers, barrier });
  check(Number.isFinite(safe.x) && Number.isFinite(safe.y) && Number.isFinite(safe.z), `POI ${poi.id} resolves finite coords`);
  // Must stay dry and not submerged in pond
  const distPond = Math.hypot(safe.x - pond.x, safe.z - pond.z);
  const inPond = distPond < pond.waterRadius && safe.y < pond.waterY + 0.05;
  check(!inPond, `POI ${poi.id} does not land submerged in lotus pond`);
  check(safe.y >= waterLevel - 0.35, `POI ${poi.id} stays above deep river water (y=${safe.y.toFixed(2)})`);
  // Must survive 5 frames of controller + barrier without large displacement
  player.state.x = safe.x;
  player.state.y = safe.y;
  player.state.z = safe.z;
  player.state.vx = 0;
  player.state.vy = 0;
  player.state.vz = 0;
  for (let f = 0; f < 5; f++) {
    player.update(0.016, camera);
    barrier.resolve(player.state, 0.42);
  }
  const drift = Math.hypot(player.state.x - safe.x, player.state.z - safe.z);
  check(drift < 1.2, `POI ${poi.id} stays stable after 5 physics frames (drift=${drift.toFixed(2)}m)`);
}

// Lotus pond center (美池) explicitly shifts to dry shore & faces pond
const pondSafe = resolveSafeTeleportSpot(pond.x, pond.z, { world, field, blockers: allBlockers, barrier });
check(pondSafe.adjusted === true, 'lotus pond center shifts onto shore');
check(Math.hypot(pondSafe.x - pond.x, pondSafe.z - pond.z) >= pond.waterRadius, 'lotus pond landing clears waterRadius');
check(Number.isFinite(pondSafe.suggestedYaw), 'shifted landing computes facing yaw toward target');
const fwdX = -Math.sin(pondSafe.suggestedYaw);
const fwdZ = -Math.cos(pondSafe.suggestedYaw);
const toPondX = pond.x - pondSafe.x;
const toPondZ = pond.z - pondSafe.z;
const toPondDot = (fwdX * toPondX + fwdZ * toPondZ) / Math.hypot(toPondX, toPondZ);
check(toPondDot > 0.99, `lotus pond facing yaw aims straight at pond (dot=${toPondDot.toFixed(3)})`);

// Hazard 1: Middle of river stream snaps to dry bank
const midRiver = riverCurve.getPointAt(0.5);
const riverSafe = resolveSafeTeleportSpot(midRiver.x, midRiver.z, { world, field, blockers: allBlockers, barrier });
check(riverSafe.y >= waterLevel + 0.05, `mid-river click rescues onto dry bank (y=${riverSafe.y.toFixed(2)})`);

// Hazard 2: Solid south cliff wall escapes cliff boulders cleanly
const cliffAng = 1.1;
const cliffWallX = world.cliff.center[0] + Math.cos(cliffAng) * world.cliff.radius;
const cliffWallZ = world.cliff.center[1] + Math.sin(cliffAng) * world.cliff.radius;
const cliffSafe = resolveSafeTeleportSpot(cliffWallX, cliffWallZ, { world, field, blockers: allBlockers, barrier });
const cliffR = Math.hypot(cliffSafe.x - world.cliff.center[0], cliffSafe.z - world.cliff.center[1]);
check(Math.abs(cliffR - world.cliff.radius) >= 9.0, `cliff rock wall click escapes cliff ring (|r-R|=${Math.abs(cliffR - world.cliff.radius).toFixed(1)}m)`);

// Hazard 3: Extreme out-of-bounds map corner clamps inside playable radius
const oobSafe = resolveSafeTeleportSpot(205, 290, { world, field, blockers: allBlockers, barrier });
check(Math.hypot(oobSafe.x, oobSafe.z) <= world.player.boundsRadius, `out-of-bounds exterior click clamps inside boundsRadius (r=${Math.hypot(oobSafe.x, oobSafe.z).toFixed(1)})`);

// Hazard 4: Inside village house collider snaps cleanly outside
const firstHouse = village.houseInfo[0];
const houseSafe = resolveSafeTeleportSpot(firstHouse.x, firstHouse.z, { world, field, blockers: allBlockers, barrier });
check(houseSafe.adjusted === true, 'house interior click shifts safely outside building');
player.state.x = houseSafe.x;
player.state.y = houseSafe.y;
player.state.z = houseSafe.z;
barrier.resolve(player.state, 0.42);
check(Math.hypot(player.state.x - houseSafe.x, player.state.z - houseSafe.z) < 0.1, 'house rescue spot is completely blocker-free');

// Hazard 5: Teleporting to 山有小口 (kou: 23, -10) while Act 3 cave seal is active lands on EXTERIOR side facing sealed boulders
const sealedSlitBlocker = {
  x: 22.83,
  z: -7.09,
  hw: 4.6,
  hd: 3.2,
  rot: Math.atan2(-0.0538, 0.9985),
  minY: -5,
  maxY: 12,
  source: 'act3-cave-seal'
};
const sealedKouSafe = resolveSafeTeleportSpot(23, -10, {
  world,
  field,
  blockers: allBlockers.concat(sealedSlitBlocker),
  barrier
});
check(sealedKouSafe.z > -3.5, `sealed kou teleport lands outside seal on exterior side (z=${sealedKouSafe.z.toFixed(2)})`);
const sealedKouR = Math.hypot(sealedKouSafe.x - world.cliff.center[0], sealedKouSafe.z - world.cliff.center[1]);
check(sealedKouR >= world.cliff.radius, `sealed kou landing stays outside valley cliff ring (r=${sealedKouR.toFixed(1)})`);
if (Number.isFinite(sealedKouSafe.suggestedYaw)) {
  const sFwdZ = -Math.cos(sealedKouSafe.suggestedYaw);
  check(sFwdZ < -0.4, `sealed kou landing faces north toward sealed cliff (fwdZ=${sFwdZ.toFixed(2)})`);
}

// 5. Full map UI + runtime mode exits + Act 3 unseal integration tests
let gfActive = false;
let gfExits = 0;
let skiffAboard = false;
let skiffDisembarks = 0;
let restActive = false;
let restStands = 0;
let quietActive = false;
let quietExits = 0;
let cruiseActive = false;
let cruiseStops = 0;
let portalUpdates = 0;
let sessionSaves = 0;
let soundPlucks = 0;
let act3Sealed = false;
let act3Resets = 0;

const mockGodFlight = {
  get active() { return gfActive; },
  exit() { gfActive = false; gfExits++; },
  getState: () => ({ active: gfActive, x: 26, z: 204, yaw: 0 })
};
const mockRiverSkiff = {
  isAboard: () => skiffAboard,
  disembark() { skiffAboard = false; skiffDisembarks++; player.state.aboardSkiff = false; },
  getStats: () => ({ aboard: skiffAboard })
};
const mockRest = {
  get active() { return restActive; },
  standUp() { restActive = false; restStands++; player.state.seated = false; player.state.still = false; }
};
const mockQuiet = {
  get active() { return quietActive; },
  exit() { quietActive = false; quietExits++; player.state.still = false; }
};
const mockGuide = {
  get cruiseActive() { return cruiseActive; },
  stopCruise() { cruiseActive = false; cruiseStops++; }
};
const mockAct3 = {
  getState: () => ({ stage: act3Sealed ? 'returning' : 'idle', caveSealed: act3Sealed }),
  getStats: () => ({ stage: act3Sealed ? 'returning' : 'idle', caveSealed: act3Sealed }),
  reset() { act3Sealed = false; act3Resets++; }
};

let mapTeleport = null;
player.state.x = 26;
player.state.z = 204;
const map = createMap(world.map, world, {
  field,
  spots: flora.spots,
  houseInfo: village.houseInfo,
  marks: props.marks,
  bamboo: village.bamboo,
  mulberry: village.mulberry,
  hinterland,
  villageScenes: villageScenes.mapData,
  villageLife: villageLife.mapData,
  pond: village.pond,
  chimneys: village.chimneys,
  spine: riverSpine,
  canvas: ids.get('scene'),
  player,
  exterior: exterior.mapData,
  visited: ['wuling'],
  onTeleport: tgt => mapTeleport.teleportTo(tgt)
});

mapTeleport = createMapTeleport({
  world,
  field,
  blockers: allBlockers,
  barrier,
  player,
  camera,
  sound: { unlock() {}, guqinPluck() { soundPlucks++; } },
  mountains: { position: new THREE.Vector3() },
  petals: { fill() {} },
  getMap: () => map,
  getTravelerGuide: () => mockGuide,
  getGodFlight: () => mockGodFlight,
  getRiverSkiff: () => mockRiverSkiff,
  getSituationalRest: () => mockRest,
  getQuiet: () => mockQuiet,
  getAct3Finale: () => mockAct3,
  getPortalVisibility: () => ({ update() { portalUpdates++; } }),
  getSessionResume: () => ({ saveNow() { sessionSaves++; } }),
  doc: globalThis.document,
  win: globalThis.window
});
map.bindRuntime({ godFlight: mockGodFlight, riverSkiff: mockRiverSkiff, act3Finale: mockAct3 });

const sheetEl = ids.get('map-sheet');
const mapCanvas = ids.get('map-canvas');
const tpModeBtn = sheetEl.querySelector('.map__tool-tp');
const tpPopEl = sheetEl.querySelector('.map__tp-pop');
const sideTpBtn = mapNoteEl.querySelector('.map__tp-btn');

check(Boolean(tpModeBtn && tpPopEl && sideTpBtn), 'mounts toolbar 传 toggle, floating canvas popover, and sidebar teleport button');
check(tpModeBtn.hidden === false, '传 toggle button is visible when teleport is wired');
check(tpPopEl.hidden === true && sideTpBtn.hidden === true, 'teleport buttons stay hidden until a target is selected');
check(map.getStats().teleportEnabled === true && map.getStats().teleportMode === false, 'teleportEnabled=true, teleportMode defaults false');

// Path 1: Before valley unveiled, click inside veiled valley clouds -> drops pin + shows floating & sidebar buttons -> click floating button teleports & unveils valley
map.update(1 / 60);
check(map.getStats().valleyUnveiled === false, 'valley starts veiled at Wuling');
map.open();
const proj = projectionFor(mapExpansion.extent, 1200, 500);
const veiledPt = { x: 30, z: -96 }; // 桃源村 inside clouds
mapCanvas.dispatch('click', { clientX: proj.px(veiledPt.x, veiledPt.z), clientY: proj.py(veiledPt.x, veiledPt.z) });
check(Boolean(map.getDestination()), 'clicking veiled valley sets pin when teleport is enabled');
check(tpPopEl.hidden === false, 'floating 传送至此 button appears at selected point');
check(sideTpBtn.hidden === false && sideTpBtn.textContent.includes('传送至此'), 'sidebar teleport button appears with target name');
check(mapCanvas.ctx.texts.every(t => t.alpha === 1), 'all map text retains globalAlpha === 1');

// Activate conflicting modes to verify teleport cleans ALL of them up
gfActive = true;
skiffAboard = true;
player.state.aboardSkiff = true;
restActive = true;
player.state.seated = true;
quietActive = true;
player.state.still = true;
cruiseActive = true;

tpPopEl.dispatch('click');
check(map.isOpen() === false, 'teleporting closes the map');
check(gfExits === 1 && skiffDisembarks === 1 && restStands === 1 && quietExits === 1 && cruiseStops === 1, 'teleport cleanly exits flight, skiff, seated rest, quiet, and cruise');
check(Math.hypot(player.state.x - veiledPt.x, player.state.z - veiledPt.z) < 8, 'player landed at selected valley spot');
check(map.getStats().valleyUnveiled === true, 'teleporting into veiled valley unveils interior clouds');
check(map.getDestination() === null, 'arrived destination clears automatically after teleport');
check(portalUpdates >= 1 && sessionSaves >= 1 && soundPlucks >= 1, 'teleport syncs portalVisibility, saves session, and plays guqin harmonic');
check(ids.get('toast-k').textContent === '移步至', 'toast shows 移步至 kicker');

// Path 2: Select sidebar POI -> click sidebar .map__tp-btn
map.open();
const feipuRowBtn = ids.get('map-list').children.find(li => li.children[0]?.getAttribute('aria-label') === '飞瀑三叠')?.children[0];
check(Boolean(feipuRowBtn), 'found 飞瀑三叠 sidebar button');
feipuRowBtn.dispatch('click');
check(map.isOpen() === true, 'normal sidebar click selects without teleporting');
check(sideTpBtn.hidden === false && sideTpBtn.textContent.includes('飞瀑三叠'), 'sidebar button updates to 传送至此 · 飞瀑三叠');
sideTpBtn.dispatch('click');
check(map.isOpen() === false, 'clicking sidebar teleport button teleports and closes map');
check(Math.hypot(player.state.x - 26, player.state.z + 246.5) < 12, 'player teleported near 飞瀑三叠');

// Path 3: Toolbar '传' one-click instant teleport mode
map.open();
tpModeBtn.dispatch('click');
check(map.getStats().teleportMode === true && tpModeBtn.classList.contains('is-active'), 'clicking 传 enters instant teleport mode');
check(mapCanvas.style.cursor === 'crosshair', 'instant teleport mode switches canvas cursor to crosshair');
const wulingPx = proj.px(26, 204);
const wulingPy = proj.py(26, 204);
mapCanvas.dispatch('click', { clientX: wulingPx, clientY: wulingPy });
check(map.isOpen() === false, 'single click in instant teleport mode teleports immediately');
check(Math.hypot(player.state.x - 26, player.state.z - 204) < 6, 'single click landed at 武陵溪');

// Sidebar click while teleportMode=true also teleports in 1 click
map.open();
feipuRowBtn.dispatch('click');
check(map.isOpen() === false && Math.hypot(player.state.x - 26, player.state.z + 246.5) < 12, 'sidebar click in 传 mode teleports in 1 click');

// Turn teleportMode off again
map.open();
tpModeBtn.dispatch('click');
check(map.getStats().teleportMode === false, 'second click on 传 exits instant teleport mode');

// Path 4: Desktop right-click (contextmenu) instant teleport on canvas & sidebar
const ctxRes = mapCanvas.dispatch('contextmenu', { clientX: wulingPx, clientY: wulingPy });
check(ctxRes.prevented === true && map.isOpen() === false, 'right-click on canvas prevents menu and teleports immediately');
check(Math.hypot(player.state.x - 26, player.state.z - 204) < 6, 'right-click landed at 武陵溪');

map.open();
const sbCtx = feipuRowBtn.dispatch('contextmenu');
check(sbCtx.prevented === true && map.isOpen() === false, 'right-click on sidebar POI teleports immediately');

// Path 5: Act 3 caveSealed preserves wayfinder block (getDestination === null) while STILL allowing teleport & unsealing
act3Sealed = true;
player.state.x = 26;
player.state.z = 204;
map.update(1 / 60);
map.open();
map.setDestination('cun');
check(map.getDestination() === null, 'caveSealed still blocks wayfinder getDestination()');
check(sideTpBtn.hidden === false && tpPopEl.hidden === false, 'caveSealed still exposes teleport buttons for chosen interior POI');
sideTpBtn.dispatch('click');
check(act3Resets === 1 && act3Sealed === false, 'teleporting into sealed valley unseals Act 3 cleanly');
check(Math.hypot(player.state.x - 30, player.state.z + 96) < 8, 'player landed inside unsealed 桃源村');

mapTeleport.dispose();
map.dispose();
player.dispose();

console.log(JSON.stringify({
  result: 'PASS',
  checks,
  poisVerified: allPois.length,
  teleportsExecuted: mapTeleport.getStats().count
}));
