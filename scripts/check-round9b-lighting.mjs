import assert from 'node:assert/strict';
import * as THREE from 'three';
import world from '../src/data/world.json' with { type: 'json' };
import seasons from '../src/data/phenology-seasons.json' with { type: 'json' };
import inkLighting from '../src/data/ink-lighting.json' with { type: 'json' };
import { createSky } from '../src/systems/sky.js';
import { createWaterSurface } from '../src/systems/twilight-water.js';
import { twilightWeatherGate } from '../src/systems/twilight.js';

const context = new Proxy({}, { get: () => () => context });
globalThis.document = {
  createElement: () => ({ getContext: () => context }), getElementById: () => null,
  body: { classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} } }
};
globalThis.window = new EventTarget();
window.location = { search: '' };

const scene = new THREE.Scene();
scene.background = new THREE.Color(world.render.background);
scene.fog = new THREE.Fog(world.render.fogColor, world.render.fogNear, world.render.fogFar);
const camera = new THREE.PerspectiveCamera();
const sun = new THREE.DirectionalLight(), hemi = new THREE.HemisphereLight();
scene.add(sun, hemi);
const sky = createSky(world.sky, scene, { getPixelRatio: () => 1 }, camera, { lights: { sun, hemi } });
sky.setAuto(false);
const waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshLambertMaterial());
const water = createWaterSurface(waterMesh, sky, { kind: 'pond' });
const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader,
  fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
waterMesh.material.onBeforeCompile(shader, null);
const uniform = name => shader.uniforms[name].value;
const live = sky.getAppearanceState(), twilight = sky.getTwilightState();
const lightColors = [sun.color, hemi.color, hemi.groundColor];
const luma = c => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
const warmth = c => (c.r - c.b) / luma(c);
const rgb = c => [c.r, c.g, c.b];
const near = (a, b, label) => assert.ok(Math.abs(a - b) < 1e-10, label + ': ' + a + ' vs ' + b);
const colorNear = (a, b, label) => rgb(a).forEach((n, i) => near(n, rgb(b)[i], label));

// Independent pre-wash illumination reference, with the existing twilight overrides.
const twilightColors = { dawn: ['#FFD9A4', '#E6D2C5', '#8B986E'], dusk: ['#FFB37B', '#CFA9A2', '#747C62'] };
function originalColors(time, season) {
  const t = world.sky.times[time];
  const colors = (twilightColors[time] || [t.sunColor, t.hemiSky, t.hemiGround]).map(s => new THREE.Color(s));
  const p = seasons.sky[season];
  if (!p) return colors;
  const groundWeight = time === 'night' ? 0.25 : 1;
  for (const [i, key] of ['sun', 'hemiSky', 'hemiGround'].entries()) {
    if (p[key + 'Mix']) colors[i].lerp(new THREE.Color(p[key + 'Tint']), p[key + 'Mix'] * groundWeight);
  }
  if (twilightColors[time] && season === 'winter') {
    colors[0].lerp(new THREE.Color(p.twilightSunTint), p.twilightSunMix);
    colors[1].lerp(new THREE.Color(p.twilightHemiSkyTint), p.twilightHemiSkyMix);
  }
  if (time === 'night' && season === 'winter') {
    colors[1].lerp(new THREE.Color(p.nightHemiSkyTint), p.nightHemiSkyMix);
  }
  return colors;
}
function settle(time, weather = 'clear', season = 'spring') {
  sky.setPhenology(season); sky.setTime(time); sky.setWeather(weather);
  for (let i = 0; i < 150; i++) sky.update(0.1, camera);
  return checkSettled(time, weather, season);
}
function expectedScale(time, weather, season) {
  const scaleCfg = inkLighting.intensityScale?.[time];
  if (!scaleCfg) return { sun: 1, hemi: 1 };
  const t = world.sky.times[time];
  const w = world.sky.weathers[weather] || seasons.snowWeather;
  const p = seasons.sky[season];
  let cover = Math.max(0, Math.min(1, (t.cloudCover ?? 0.42) + (w.cloudCover ?? 0)));
  if (p && Number.isFinite(p.cloudCoverDelta)) {
    const dayW = (1 - (time === 'night' ? 0.85 : 0)) * (1 - ((time === 'dawn' || time === 'dusk') ? 0.45 : 0));
    cover = Math.max(0.05, Math.min(1, cover + p.cloudCoverDelta * dayW));
  }
  const low = Math.max(0, Math.min(1, (t.cloudLow ?? 0) + (w.cloudLow ?? 0)));
  const ext = (w.rain || 0) * 0.88 + (w.snow || 0) * 0.78 + (w.mist || 0) * 0.55;
  const gate = Math.min(1, (inkLighting.seasonStrength?.[season] ?? 0) * twilightWeatherGate(cover, low, ext));
  return {
    sun: 1 + ((scaleCfg.sun ?? 1) - 1) * gate,
    hemi: 1 + ((scaleCfg.hemi ?? 1) - 1) * gate
  };
}
function checkSettled(time, weather, season) {
  const label = [time, weather, season].join('/');
  const base = originalColors(time, season);
  const t = world.sky.times[time];
  const w = world.sky.weathers[weather] || seasons.snowWeather;
  const sc = expectedScale(time, weather, season);
  near(sun.intensity, t.sunIntensity * w.light * sc.sun, label + ' expected directional intensity');
  near(hemi.intensity, t.hemiIntensity * w.light * sc.hemi, label + ' expected fill intensity');
  if (time === 'night' || weather === 'rain' || season === 'winter') {
    near(sun.intensity, t.sunIntensity * w.light, label + ' keeps baseline directional intensity');
    near(hemi.intensity, t.hemiIntensity * w.light, label + ' keeps baseline fill intensity');
  }
  near(sun.position.clone().normalize().distanceTo(new THREE.Vector3(...t.sunDir).normalize()), 0, label + ' keeps solar direction');
  colorNear(twilight.color, base[0], label + ' keeps atmospheric sun color');
  colorNear(scene.getObjectByName('sky-sun').material.color, base[0], label + ' keeps sun sprite color');
  for (let i = 0; i < lightColors.length; i++) {
    assert.ok(rgb(lightColors[i]).every(v => Number.isFinite(v) && v >= 0), label + ' valid linear colors');
    near(luma(lightColors[i]), luma(base[i]), label + ' keeps neutral irradiance');
    if (time === 'night' || weather === 'rain' || season === 'winter') {
      colorNear(lightColors[i], base[i], label + ' keeps original lamp colors');
    }
  }
  return base;
}

// Three Lambert: the +/- vertical wall pair gets the same half-ground/half-sky
// irradiance, but only the sun-facing normal gets DirectionalLight (N dot L).
// Neutral albedo / pi is a common factor, so skip it for the chroma comparison.
function wallPair([key, skyColor, groundColor], sunI = sun.intensity, hemiI = hemi.intensity) {
  const shade = skyColor.clone().lerp(groundColor, 0.5).multiplyScalar(hemiI);
  const { x, z } = sun.position;
  const facing = Math.hypot(x, z) / sun.position.length();
  const lit = shade.clone().add(key.clone().multiplyScalar(sunI * facing));
  return { shade, lit, split: warmth(lit) - warmth(shade), contrast: luma(lit) / Math.max(1e-6, luma(shade)) };
}
const rgbShift = base => Math.hypot(...lightColors.flatMap((c, i) => rgb(c).map((x, j) => x - rgb(base[i])[j])));
const metrics = {};
for (const time of ['day', 'dawn', 'dusk']) {
  const base = settle(time);
  const t = world.sky.times[time];
  const { shade, lit, split, contrast } = wallPair(lightColors);
  const original = wallPair(base, t.sunIntensity, t.hemiIntensity);
  assert.ok(lit.r > lit.g && lit.g > lit.b && warmth(lit) > 0.08, time + ' sun-facing wall is ochre');
  assert.ok(shade.b > shade.g && shade.g > shade.r && warmth(shade) < -0.06, time + ' shaded wall is blue-gray');
  assert.ok(split > original.split + 0.14, time + ' chroma separation rises');
  assert.ok(contrast > original.contrast * 1.08, time + ' sun-to-shade contrast rises gently without crushing shadows');
  metrics[time] = { before: +original.split.toFixed(3), after: +split.toFixed(3), contrastBefore: +original.contrast.toFixed(2), contrastAfter: +contrast.toFixed(2) };
}

water.update(1 / 60); // actual dusk sky -> existing A water uniforms, not mocked sky state.
assert.ok(uniform('uTwilightWaterAmount') > 0.65);
colorNear(uniform('uTwilightWaterColor'), originalColors('dusk', 'spring')[0], 'water glint stayed atmospheric');
assert.ok(!uniform('uTwilightWaterColor').equals(sun.color), 'water glint did not inherit the physical lamp hue');
colorNear(uniform('uInkSkyTop'), live.skyTop, 'water top reflection follows A');
colorNear(uniform('uInkSkyHorizon'), live.skyBottom, 'water horizon reflection follows A');
colorNear(uniform('uInkSkyCloud'), live.cloudColor, 'water cloud color follows A');
assert.equal(uniform('uInkCloudClock'), live.cloudClock);
assert.deepEqual(uniform('uInkCloudDeck').toArray(), [live.cloudCover, live.cloudSoft, live.cloudLow, live.cloudOpacity]);

const clear = rgbShift(settle('day'));
const wind = rgbShift(settle('day', 'wind'));
const mist = rgbShift(settle('day', 'mist'));
const rain = rgbShift(settle('day', 'rain'));
const snow = rgbShift(settle('day', 'snow'));
assert.ok(clear > wind && wind > clear * 0.85, 'wind gently softens, not removes, color separation');
assert.ok(mist > clear * 0.12 && mist < clear * 0.28, 'mist attenuates most of the tint');
assert.ok(snow < mist && rain < 1e-10, 'snow and rain defer to the existing palette');
for (const weather of ['clear', 'snow']) {
  for (const time of ['day', 'dawn', 'dusk', 'night']) settle(time, weather, 'winter');
}
settle('night');

const snapshot = () => [...lightColors.flatMap(rgb), sun.intensity, hemi.intensity];
function smoothChange(change, frames, label) {
  let prev = snapshot();
  const before = prev;
  change();
  sky.update(0, camera);
  assert.deepEqual(snapshot(), prev, label + ' paused update keeps RGB and intensities');
  for (let i = 0; i < frames; i++) {
    sky.update(1 / 60, camera);
    const next = snapshot();
    assert.ok(next.every((v, j) => Math.abs(v - prev[j]) < 0.027), label + ' changes continuously');
    prev = next;
  }
  assert.notDeepEqual(prev, before, label + ' completes a visible change');
}
smoothChange(() => sky.setTime('day'), 150, 'time');
const spring = snapshot();
smoothChange(() => sky.setPhenology('summer'), 95, 'spring to summer');
const summer = rgbShift(checkSettled('day', 'clear', 'summer'));
smoothChange(() => sky.setPhenology('autumn'), 95, 'summer to autumn');
const autumn = rgbShift(checkSettled('day', 'clear', 'autumn'));
assert.ok(clear > summer && summer > autumn && autumn > clear * 0.5, 'succeeding seasons ease the added palette');
smoothChange(() => sky.setPhenology('winter'), 95, 'autumn to winter');
checkSettled('day', 'clear', 'winter');
smoothChange(() => sky.setPhenology('spring'), 95, 'winter to spring');
assert.deepEqual(snapshot(), spring, 'cycle restores spring RGB and intensities exactly');
sky.setWeather('mist');
sky.update(0, camera);
near(live.mist, 0, 'borrowed mist remains clear on a paused frame');
for (let i = 0; i < 24; i++) sky.update(1 / 60, camera);
assert.ok(live.mist > 0 && live.mist < 1, 'borrowed mist follows the eased weather weights');
settle('day');
smoothChange(() => sky.setWeather('mist'), 450, 'weather');
checkSettled('day', 'mist', 'spring');
near(live.mist, 1, 'borrowed mist reaches the target');
assert.equal(sky.getAppearanceState(), live);
assert.equal(sky.getTwilightState(), twilight);
assert.strictEqual(sun.color, lightColors[0]);
assert.strictEqual(hemi.color, lightColors[1]);
assert.strictEqual(hemi.groundColor, lightColors[2]);
assert.deepEqual(scene.children.filter(o => o.isLight), [sun, hemi]);

water.dispose(); waterMesh.geometry.dispose(); waterMesh.material.dispose(); sky.dispose();
console.log(JSON.stringify({ round9bLighting: true, neutralLambertChroma: metrics,
  weatherTintRatio: { wind: +(wind / clear).toFixed(3), mist: +(mist / clear).toFixed(3), rain, snow: +(snow / clear).toFixed(3) },
  exactNightWinter: true, smoothTimeSeasonWeather: true, waterAtmosphere: true, gpuPixels: false }));
