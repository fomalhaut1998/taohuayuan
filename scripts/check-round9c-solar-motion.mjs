import assert from 'node:assert/strict';
import * as THREE from 'three';
import world from '../src/data/world.json' with { type: 'json' };
import { createSky } from '../src/systems/sky.js';
import { createWorldClock } from '../src/systems/world-clock.js';
import { createContactShadows } from '../src/systems/contact-shadows.js';
import { Heightfield } from '../src/player/collision.js';

const context = new Proxy({}, { get: () => () => context });
globalThis.document = {
  createElement: () => ({ getContext: () => context }), getElementById: () => null,
  body: { classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} } }
};
globalThis.window = new EventTarget();
window.location = { search: '?hour=day&weather=clear' };

const scene = new THREE.Scene();
scene.fog = new THREE.Fog('#aabccc', 65, 320);
const camera = new THREE.PerspectiveCamera(65, 16 / 9, 0.1, 260);
camera.position.set(0, 5, 11);
camera.lookAt(0, 1.5, -12);
const sun = new THREE.DirectionalLight();
scene.add(sun);
const sky = createSky(world.sky, scene, { getPixelRatio: () => 1 }, camera, { lights: { sun } });
const clock = createWorldClock({ sky, win: window });
clock.setAuto(false);
const field = new Heightfield(128, 32, new Float32Array(33 * 33).fill(1.5));
const caster = { x: 3, z: -9, w: 4.6, d: 5.1, h: 3.1, roofHeight: 1.5, rot: 0.35 };
const village = { group: new THREE.Group(), houseInfo: [caster] };
const flora = { group: new THREE.Group(), spots: [[-4, 1.5, -6]] };
const shadows = createContactShadows({ field, camera, sky, village, flora, projected: true });
const mesh = shadows.group.getObjectByName('ink-sun-projected');
const attr = mesh.geometry.attributes.aSunCaster;
const ray = mesh.material.uniforms.uSunCast.value;
const live = sky.getAppearanceState();
const solar = live.sunDir;
const sunSprite = scene.getObjectByName('sky-sun');
const align = (a, b, message) => assert.ok(a.distanceTo(b) < 1e-8, message);
const tick = (dt = 0.05, count = 1) => {
  for (let i = 0; i < count; i++) {
    clock.update(dt);
    sky.update(dt, camera);
    shadows.update(dt, 0, camera, sky);
  }
};
function sample() {
  const st = clock.getState();
  const stats = shadows.getStats().projected;
  const direction = solar.clone();
  let reach = 0;
  if (stats.houses) {
    const idx = attr.getX(0) === caster.x ? 0 : 1;
    assert.equal(attr.getX(idx), caster.x);
    reach = attr.getZ(idx);
    const sunXZLength = Math.hypot(direction.x, direction.z);
    assert.ok(Math.abs(ray.x + direction.x / sunXZLength) < 1e-8);
    assert.ok(Math.abs(ray.y + direction.z / sunXZLength) < 1e-8, 'projected direction uses the same live ray');
  }
  return { hour: st.hour, phase: st.phase, direction, reach, x: ray.x, z: ray.y, drawCalls: stats.drawCalls };
}
function jump(hour, settle = true) {
  clock.setHour(hour);
  tick(0.05, settle ? 120 : 1);
  return sample();
}

const morning = jump(9.5);
const noon = jump(12);
const afternoon = jump(15);
assert.deepEqual([morning.phase, noon.phase, afternoon.phase], ['day', 'day', 'day']);
assert.ok(morning.x < -0.3 && afternoon.x > 0.3, 'roof shadow must migrate to the other side during the same day phase');
assert.ok(noon.reach > 0 && noon.reach < morning.reach * 0.72 && noon.reach < afternoon.reach * 0.72, 'highest sun gives the shortest midday shadow');
assert.ok(morning.drawCalls === 1 && noon.drawCalls === 1 && afternoon.drawCalls === 1, 'the old projection batch is reused');
align(morning.direction, new THREE.Vector3(...world.sky.times.day.sunDir).normalize(), 'existing day picture is unchanged at its anchor');
align(sun.position.clone().normalize(), afternoon.direction, 'Lambert illumination near day is in phase with the shadow');
align(sunSprite.position.clone().sub(camera.position).normalize(), afternoon.direction, 'the visible sun uses the same direction');
assert.equal(solar, live.sunDir, 'no replacement of the borrowed direction');
assert.equal(solar, sky.getTwilightState().direction, 'water and sky share the solar azimuth');
const dawn = jump(5.75), dusk = jump(17.75);
for (const [label, sample] of [['dawn', dawn], ['dusk', dusk]]) {
  align(sample.direction, new THREE.Vector3(...world.sky.times[label].sunDir).normalize(), 'existing twilight anchors');
  assert.ok(sample.reach > noon.reach * 2 && sample.drawCalls === 1, 'grazing sun gives a long shadow');
}

// Mechanical time advances each frame; both direction and reach change even
// while the single daylight preset remains selected, then freeze on pause.
jump(9.5);
clock.setAuto(true);
clock.setSpeed(12);
const sequence = [];
for (let i = 0; i < 5; i++) { tick(0.05, 15); sequence.push(sample()); }
for (let i = 1; i < sequence.length; i++) {
  const a = sequence[i - 1], b = sequence[i];
  assert.equal(a.phase, 'day');
  assert.equal(b.phase, 'day');
  assert.ok(b.x > a.x && b.reach < a.reach && b.hour > a.hour, 'each daylight interval moves and shortens the mark');
}
clock.setAuto(false);
const paused = sample();
tick(0.05, 20);
assert.deepEqual(sample(), paused, 'pausing the clock stops the sun and projected footprint');

for (const [boundary, before, after] of [[7, 'dawn', 'day'], [17, 'day', 'dusk']]) {
  const prev = jump(boundary - 0.005);
  assert.equal(prev.phase, before);
  clock.setAuto(true);
  tick(0.05);
  clock.setAuto(false);
  assert.equal(sky.timeId, after);
  assert.ok(sample().direction.angleTo(prev.direction) < 0.015, 'phase labels do not snap the solar arc');
}

jump(12);
sky.cycleTime(1);
const beforeManual = solar.clone();
tick(0);
align(solar, beforeManual, 'a global freeze does not step a manual transition');
tick(0.05, 8);
assert.ok(solar.angleTo(beforeManual) > 0.01 && solar.angleTo(dusk.direction) > 0.1, 'manual time switch still eases');
tick(0.05, 80);
align(solar, dusk.direction, 'manual time ends at the dusk anchor');
const beforeSeek = solar.clone();
clock.setHour(19.05);
tick(0);
align(solar, beforeSeek, 'a queued exact seek cannot change the rendered ray during a freeze');
tick();
assert.equal(sample().drawCalls, 0, 'no direct projection after sunset, even during a palette transition');
assert.equal(jump(22).drawCalls, 0);
align(sun.position.clone().normalize(), new THREE.Vector3(...world.sky.times.night.sunDir).normalize(), 'moonlit scene retains its legacy direction');
assert.equal(jump(4.95).drawCalls, 0);
assert.equal(jump(5.02).drawCalls, 0, 'shadows fade in after sunrise');
jump(9.5);
for (const weather of ['rain', 'mist', 'snow']) {
  sky.setWeather(weather);
  tick(0.08, 180);
  assert.equal(sample().drawCalls, 0, 'no strong sun projection in ' + weather);
}
sky.setWeather('clear');
tick(0.08, 180);
assert.equal(sample().drawCalls, 1);
assert.ok(shadows.getStats().projected.maxTriangles <= 3584);
clock.dispose();
shadows.dispose();
sky.dispose();
console.log('PASS same-phase solar motion, terrain projections, pause, time cuts and weather on the existing batch');
