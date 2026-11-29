import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createSky } from '../src/systems/sky.js';
import { createWaterSurface } from '../src/systems/twilight-water.js';
import { createFloraWind } from '../src/systems/flora-wind.js';
import { createContactShadows } from '../src/systems/contact-shadows.js';
import { createArchitecturalCraft } from '../src/systems/architectural-craft.js';
import { createInkAtmosphere } from '../src/systems/ink-atmosphere.js';
import { createPhenologySystem } from '../src/systems/phenology-mist.js';
import { createSeasonTransition } from '../src/systems/season-transition.js';

const world = JSON.parse(readFileSync(new URL('../src/data/world.json', import.meta.url), 'utf8'));
const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');

const context = new Proxy({}, { get: () => () => context });
const classes = new Set();
globalThis.document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => context }),
  getElementById: () => null,
  body: {
    classList: {
      add: x => classes.add(x),
      remove: x => classes.delete(x),
      contains: x => classes.has(x),
      toggle: (x, on) => (on ? classes.add(x) : classes.delete(x))
    }
  }
};
globalThis.window = new EventTarget();
window.location = { search: '' };

const near = (a, b, msg, eps = 1e-6) =>
  assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} vs ${b}`);

// 1. Sky S-curve day/night transition (2.0s) + smooth phenology sky tint (1.3s) + live phase weights
{
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(world.render.background);
  scene.fog = new THREE.Fog(world.render.fogColor, world.render.fogNear, world.render.fogFar);
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 800);
  const lights = {
    sun: new THREE.DirectionalLight(),
    hemi: new THREE.HemisphereLight(),
    fill: new THREE.DirectionalLight()
  };
  scene.add(lights.sun, lights.hemi, lights.fill);

  const sky = createSky(world.sky, scene, { getPixelRatio: () => 1 }, camera, { lights });
  sky.setAuto(false);
  const view = sky.getAppearanceState();
  assert.equal(view.day, 1, 'starts settled at day = 1');
  assert.equal(view.dawn, 0);
  assert.equal(view.dusk, 0);
  assert.equal(view.night, 0);
  assert.ok(view.sunDir?.isVector3, 'appearanceState exposes live sunDir');

  // Switch day -> night: no instant snap, S-curve ease-in-out over 2.0s
  sky.setTime('night');
  assert.equal(view.night, 0, 'setTime never snaps before update(dt > 0)');
  sky.update(0, camera);
  assert.equal(view.night, 0, 'dt=0 freezes day/night transition');

  // First 0.1s (5% of 2.0s): S-curve starts gently (smoothstep(0.05) = 0.00725)
  sky.update(0.1, camera);
  assert.ok(view.night > 0.005 && view.night < 0.015, `S-curve starts gently (got ${view.night})`);
  near(view.day + view.dawn + view.dusk + view.night, 1, 'phase weights sum to 1');

  // At 1.0s total (50%): smoothstep(0.5) = 0.5
  for (let i = 0; i < 18; i++) sky.update(0.05, camera);
  near(view.night, 0.5, 'midpoint of 2.0s S-curve hits 0.5', 1e-4);
  near(view.day, 0.5, 'midpoint day weight hits 0.5', 1e-4);
  near(view.sunDir.length(), 1, 'slerped sunDir stays unit length');

  // Mid-transition reversal back to dawn: continuous without jump
  const midNight = view.night;
  const midDay = view.day;
  sky.setTime('dawn');
  assert.equal(view.night, midNight, 'mid-transition switch does not snap');
  sky.update(0.05, camera);
  assert.ok(Math.abs(view.night - midNight) < 0.02, 'smooth reversal from mid-transition');
  assert.ok(view.dawn > 0 && view.dawn < 0.02, 'new dawn weight eases in gently');
  assert.ok(view.day < midDay, 'residual day weight eases out smoothly');
  near(view.day + view.dawn + view.dusk + view.night, 1, 'reversed phase weights sum to 1');

  // Converge completely to dawn (2.0s)
  for (let i = 0; i < 45; i++) sky.update(0.05, camera);
  near(view.dawn, 1, 'dawn settles to exact 1');
  near(view.night, 0, 'night settles to exact 0');

  // Smooth phenology sky tint transition (1.3s)
  sky.setTime('day');
  for (let i = 0; i < 45; i++) sky.update(0.05, camera);
  const springTop = view.skyTop.clone();
  sky.setPhenology('autumn');
  assert.ok(view.skyTop.equals(springTop), 'setPhenology does not snap sky before update');
  sky.update(0, camera);
  assert.ok(view.skyTop.equals(springTop), 'dt=0 freezes phenology sky transition');
  sky.update(0.65, camera);
  const midTop = view.skyTop.clone();
  for (let i = 0; i < 20; i++) sky.update(0.05, camera);
  const autumnTop = view.skyTop.clone();
  assert.ok(midTop.r !== springTop.r && midTop.r !== autumnTop.r, 'phenology sky transitions through real intermediate tint');
  assert.ok(
    Math.abs(midTop.b - (springTop.b + autumnTop.b) * 0.5) < 0.02,
    'phenology sky hits ~midpoint at 0.65s of 1.3s S-curve'
  );

  // 2. All consumers smoothly follow sky.getAppearanceState() without frame-1 snap
  const waterMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(10, 10, 2, 2),
    new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.8 })
  );
  const water = createWaterSurface(waterMesh, sky, { kind: 'pond' });
  const waterShader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.lambert.vertexShader,
    fragmentShader: THREE.ShaderLib.lambert.fragmentShader
  };
  waterMesh.material.onBeforeCompile(waterShader, null);

  const treeGroup = new THREE.Group();
  const tree = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial());
  tree.name = 'tree-near-smooth';
  treeGroup.add(tree);
  const wind = createFloraWind({ flora: treeGroup, sky });

  const shadows = createContactShadows({
    field: { half: 100, sample: () => 2 },
    camera,
    sky,
    staticTargets: [{ x: 0, z: 0, kind: 'tree' }]
  });

  const craft = createArchitecturalCraft({
    world: { terrain: { waterLevel: -1, basin: { x: 30, z: -140, inner: 96 }, pond: { x: 68, z: -152, radius: 13, waterRadius: 9.2, waterY: 0.85 } } },
    field: { sample: () => 2 },
    village: { houseInfo: [{ x: 30, z: -130, gy: 2, w: 6, d: 5, h: 3, rot: 0 }] },
    sky,
    phenology: { currentId: 'spring' }
  });

  const inkAtmos = createInkAtmosphere({
    field: { sample: () => 2 },
    sky
  });

  // Settle at day first
  sky.setPhenology('spring');
  for (let i = 0; i < 30; i++) sky.update(0.05, camera);
  water.update(0.016);
  wind.update(0.016, 0.1);
  shadows.update(0.016, 0.1, camera, sky);
  craft.update(0.016, 0.1, sky, { currentId: 'spring' }, camera);
  inkAtmos.update(0.016, 0.1, sky, { x: 30, z: -130, vx: 0, vz: 0 }, camera);

  const dayWaterWeight = waterShader.uniforms.uInkDayWeight.value;
  const dayShadowStrength = shadows.getStats().strength;
  const dayTrans = wind.getStats().translucency;
  assert.equal(dayWaterWeight, 1, 'water day weight settled at 1');
  assert.equal(craft.getStats().lanternGlowVisible, false, 'lanterns off during settled day');
  assert.equal(inkAtmos.getStats().warmLightPools.visible, false, 'warm light pools off during settled day');

  // Begin day -> night transition: verify intermediate frame (t = 1.0s) is genuinely intermediate
  sky.setTime('night');
  for (let i = 0; i < 20; i++) {
    sky.update(0.05, camera);
    water.update(0.05);
    wind.update(0.05, i * 0.05);
    shadows.update(0.05, i * 0.05, camera, sky);
    craft.update(0.05, i * 0.05, sky, { currentId: 'spring' }, camera);
    inkAtmos.update(0.05, i * 0.05, sky, { x: 30, z: -130, vx: 0, vz: 0 }, camera);
  }
  const midWaterWeight = waterShader.uniforms.uInkDayWeight.value;
  const midShadowStrength = shadows.getStats().strength;
  const midTrans = wind.getStats().translucency;
  const midWarmRim = craft.getStats().warmRimStrength;
  const midCloudOp = inkAtmos.getStats().waistClouds.opacity;
  assert.ok(midWaterWeight > 0.35 && midWaterWeight < 0.65, `water transitions smoothly (got ${midWaterWeight})`);
  assert.ok(midShadowStrength < dayShadowStrength && midShadowStrength > 0.25, `contact shadow softens smoothly (got ${midShadowStrength})`);
  assert.ok(midTrans < dayTrans && midTrans > 0.1, `foliage translucency fades smoothly (got ${midTrans})`);
  assert.ok(midWarmRim > 0.2 && midWarmRim < 0.55, `lantern/warm rim glows in smoothly (got ${midWarmRim})`);
  assert.ok(midCloudOp > 0.15 && midCloudOp < 0.27, `mountain-waist cloud opacity transitions smoothly (got ${midCloudOp})`);

  // Finish settling at night
  for (let i = 0; i < 25; i++) {
    sky.update(0.05, camera);
    water.update(0.05);
    wind.update(0.05, 1 + i * 0.05);
    shadows.update(0.05, 1 + i * 0.05, camera, sky);
    craft.update(0.05, 1 + i * 0.05, sky, { currentId: 'spring' }, camera);
    inkAtmos.update(0.05, 1 + i * 0.05, sky, { x: 30, z: -130, vx: 0, vz: 0 }, camera);
  }
  near(waterShader.uniforms.uInkDayWeight.value, 0, 'water day weight settles to 0 at night');
  assert.ok(craft.getStats().warmRimStrength > 0.7, 'warm rim settles at night');
  assert.ok(inkAtmos.getStats().waistClouds.maxColorChannel <= 0.17, 'night waist clouds stay strictly dark');

  water.dispose();
  wind.dispose();
  shadows.dispose();
  craft.dispose();
  inkAtmos.dispose();
  waterMesh.geometry.dispose();
  waterMesh.material.dispose();
  tree.geometry.dispose();
  tree.material.dispose();
  sky.dispose();
}

// 3. GPU Season Transition Crossfade contract (capture, S-curve, reprojection, double-tap, reduced motion, dispose)
{
  let copiedTex = null;
  let overlayRenders = 0;
  let sceneRenders = 0;
  let lastOverlayScene = null;
  const mockRenderer = {
    autoClear: true,
    getDrawingBufferSize(out) { out.set(1280, 720); return out; },
    copyFramebufferToTexture(tex) { copiedTex = tex; },
    compile() {},
    render(sc) {
      overlayRenders++;
      lastOverlayScene = sc;
    }
  };
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 800);
  camera.position.set(10, 4, 20);
  camera.quaternion.setFromEuler(new THREE.Euler(0, 0, 0));

  let reduced = false;
  const st = createSeasonTransition({
    durationSec: 1.3,
    isReducedMotion: () => reduced
  });

  // Idle: zero allocations
  assert.equal(st.active, false);
  assert.equal(st.getStats().captureCount, 0);
  assert.equal(st.getStats().width, 0);
  assert.equal(st.renderOverlay(mockRenderer, camera), false);

  // Reduced motion skips capture cleanly
  reduced = true;
  assert.equal(st.capture(mockRenderer, camera, () => { sceneRenders++; }, { nextSeason: 'summer', night: 0 }), false);
  assert.equal(sceneRenders, 0);
  reduced = false;

  // Normal capture
  const ok = st.capture(mockRenderer, camera, () => { sceneRenders++; }, { nextSeason: 'summer', night: 0 });
  assert.equal(ok, true, 'capture succeeds');
  assert.equal(sceneRenders, 1, 'capture renders current old season once before copying framebuffer');
  assert.ok(copiedTex && copiedTex.isFramebufferTexture, 'copies framebuffer into FramebufferTexture');
  assert.equal(copiedTex.minFilter, THREE.LinearFilter, 'linear filtering for smooth reprojection');
  assert.equal(st.active, true);
  assert.equal(st.getStats().progress, 0);
  assert.equal(st.getStats().width, 1280);
  assert.equal(st.getStats().height, 720);

  // dt = 0 freezes progress
  st.update(0, camera);
  assert.equal(st.getStats().progress, 0, 'dt=0 freezes season transition');

  // Advance to midpoint (0.65s of 1.3s): stationary camera keeps all 4 edge feathers at 0 (no border frame leak!)
  for (let i = 0; i < 13; i++) st.update(0.05, camera);
  near(st.getStats().progress, 0.5, 'season transition reaches 0.5 at 0.65s', 1e-3);
  assert.equal(st.renderOverlay(mockRenderer, camera), true, 'renderOverlay draws during transition');
  assert.equal(mockRenderer.autoClear, true, 'autoClear restored after overlay render');
  const quad = lastOverlayScene.children[0];
  const stationaryFeather = quad.material.uniforms.uEdgeFeather.value;
  assert.equal(stationaryFeather.x + stationaryFeather.y + stationaryFeather.z + stationaryFeather.w, 0, 'stationary camera never feathers screen borders');

  // Rotate camera and verify reprojection matrix & directional-only edge feather
  camera.quaternion.setFromEuler(new THREE.Euler(0.08, -0.35, 0, 'YXZ'));
  assert.equal(st.renderOverlay(mockRenderer, camera), true, 'renderOverlay draws after camera turn');
  const rotMat = quad.material.uniforms.uDeltaRot.value;
  near(rotMat.determinant(), 1, 'reprojection matrix is a pure 3D rotation (det = 1)', 1e-5);
  assert.ok(Math.abs(rotMat.elements[2]) > 0.15, 'camera yaw updates uDeltaRot non-trivially');
  const turnedFeather = quad.material.uniforms.uEdgeFeather.value;
  assert.ok(turnedFeather.z > 0 && turnedFeather.x === 0, 'turning right feathers only the newly exposed edge, not the opposite edge');

  // Rapid re-trigger mid-transition chains cleanly (draws existing overlay before copying!)
  const overlaysBeforeChain = overlayRenders;
  const ok2 = st.capture(mockRenderer, camera, () => { sceneRenders++; }, { nextSeason: 'autumn', night: 0.9 });
  assert.equal(ok2, true);
  assert.equal(overlayRenders, overlaysBeforeChain + 1, 'mid-transition capture composites current blend before copying');
  assert.equal(st.getStats().progress, 0, 'chained transition restarts smoothly at 0');
  const nightVeil = quad.material.uniforms.uVeilColor.value;
  assert.ok(Math.max(nightVeil.r, nightVeil.g, nightVeil.b) < 0.42, 'night season transition dims veil so night never flashes bright');

  // Finish full 1.3s
  for (let i = 0; i < 28; i++) st.update(0.05, camera);
  assert.equal(st.active, false, 'transition finishes cleanly after 1.3s');
  assert.equal(st.getStats().progress, 1);
  assert.equal(st.renderOverlay(mockRenderer, camera), false, 'idle renderOverlay is a zero-cost no-op');

  st.dispose();
  assert.equal(st.getStats().disposed, true);
  assert.equal(st.capture(mockRenderer, camera, () => {}, { nextSeason: 'winter' }), false);
}

// 4. Phenology onBeforeChange callback fires on real switches and skips initial / no-op switches
{
  const events = [];
  const winStub = new EventTarget();
  winStub.location = { search: '?season=autumn' };
  const phen = createPhenologySystem({
    world,
    field: { sample: () => 2 },
    onBeforeChange(nextId, prevId, meta) {
      events.push({ nextId, prevId, meta });
    },
    doc: null,
    win: winStub
  });
  assert.equal(events.length, 0, 'URL initial season skips onBeforeChange transition capture');
  assert.equal(phen.currentId, 'autumn');
  phen.setPhenology('autumn', false);
  assert.equal(events.length, 0, 'no-op same-season setPhenology skips onBeforeChange');
  phen.cyclePhenology(1, true);
  assert.equal(events.length, 1, 'interactive cyclePhenology fires onBeforeChange');
  assert.deepEqual(events[0], { nextId: 'winter', prevId: 'autumn', meta: { showToast: true, interactive: true } });
  phen.dispose();
}

// 5. CSS HUD night-mode transition rules present
assert.ok(
  css.includes('transition: background-color 0.85s ease, border-color 0.85s ease, color 0.85s ease'),
  'HUD night-mode panels declare smooth color/background CSS transitions'
);

console.log('PASS season & day/night smooth transitions verified (sky S-curve, consumers, GPU reprojected crossfade, callbacks, HUD CSS)');
