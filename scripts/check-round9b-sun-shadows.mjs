import assert from 'node:assert/strict';
import * as THREE from 'three';
import defaults from '../src/data/ink-grounding.json' with { type: 'json' };
import { Heightfield } from '../src/player/collision.js';
import { createContactShadows } from '../src/systems/contact-shadows.js';
import { setSunShadowState } from '../src/systems/sun-shadows.js';

const close = (a, b, message) => assert.ok(Math.abs(a - b) < 1e-5, message + ': ' + a + ' vs ' + b);
const light = { sunDir: new THREE.Vector3(0.55, 0.83, 0.12).normalize(), day: 1, dawn: 0, dusk: 0, night: 0, mist: 0 };
const sky = { timeId: 'day', weatherId: 'clear', rainIntensity: 0, snowIntensity: 0, getAppearanceState: () => light };
const ray = {};
assert.equal(setSunShadowState(ray, light.sunDir, 1, 0), ray, 'reuse caller-owned output');
close(ray.x * light.sunDir.z - ray.z * light.sunDir.x, 0, 'azimuth is aligned');
assert.ok(ray.x * light.sunDir.x + ray.z * light.sunDir.z < 0, 'shadow projects away from the sun');
const noonSlope = ray.slope;
setSunShadowState(ray, new THREE.Vector3(-0.9, 0.28, 0.24), 0.95, 0);
assert.ok(ray.x > 0 && ray.z < 0 && ray.slope > 3 * noonSlope, 'low rear sun reverses and lengthens projected reach');
assert.ok(ray.strength > 0.8);
assert.equal(setSunShadowState(ray, new THREE.Vector3(1, -0.15, 0), 1, 0).strength, 0);
assert.equal(setSunShadowState(ray, light.sunDir, 0, 0).strength, 0);
assert.ok(setSunShadowState(ray, light.sunDir, 1, 0.50).strength < 0.8);
assert.equal(setSunShadowState(ray, light.sunDir, 1, 1).strength, 0);

const field = new Heightfield(128, 32, Float32Array.from({ length: 33 * 33 }, (_, i) => {
  const x = i % 33, z = Math.floor(i / 33);
  return 1.5 + Math.sin(x * 1.5 + z * 0.42) * 0.24 + Math.cos(z * 0.74) * 0.11;
}));
const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 260);
function view(y = 5, backward = false) {
  camera.position.set(0, y, 11);
  camera.lookAt(0, 0, backward ? 34 : -15);
}
view();
const treeOwner = new THREE.Group();
const flora = { group: treeOwner, spots: [[-4, field.sampleMesh(-4, -6), -6]] };
const village = { group: new THREE.Group(), houseInfo: [{ x: 3, z: -9, w: 4.6, d: 5.1, h: 3.1, roofHeight: 1.5, overhang: 0.31, rot: 0.35 }] };
const world = { terrain: { waterLevel: -1, pond: { x: -2, z: -14, radius: 7, waterY: 0.85 } }, stream: { waveAmp: 0.11 } };
const ctx = { field, camera, sky, flora, village, world };
const old = createContactShadows(ctx);
assert.equal(old.group.children.length, 2, 'legacy contact-only clients stay two-batch');
old.dispose();

const system = createContactShadows({ ...ctx, projected: true });
const nearBatch = system.group.getObjectByName('ink-contact-static');
const marks = system.group.getObjectByName('ink-sun-projected');
assert.ok(marks.geometry.isInstancedBufferGeometry && marks.material.transparent && marks.material.depthTest);
assert.equal(marks.material.depthWrite, false);
assert.equal(marks.material.side, THREE.FrontSide, 'transparent decal is a single-pass draw');
assert.equal(marks.material.blending, THREE.CustomBlending);
assert.equal(marks.material.blendSrc, THREE.ZeroFactor, 'never add a brighter flat pigment to dark ground');
assert.equal(marks.material.blendDst, THREE.SrcColorFactor, 'multiply the ground by the tinted transmission');
assert.equal(marks.material.blendSrcAlpha, THREE.ZeroFactor);
assert.equal(marks.material.blendDstAlpha, THREE.OneFactor, 'leave the destination alpha unchanged');
const transmission = marks.material.uniforms.uInkTransmission.value.toArray();
assert.ok(transmission.every(v => v >= 0 && v <= 1) && transmission[0] < transmission[2]);
assert.match(marks.material.fragmentShader, /mix[(]vec3[(]1[.]0[)], uInkTransmission, alpha[)]/);
assert.match(marks.material.fragmentShader, /alpha [*]= 1[.]0 - smoothstep[(]fogNear, fogFar, vFogDepth[)]/);
assert.equal(marks.raycast(), undefined, 'no interaction with terrain picking');
assert.equal(marks.material.uniforms.uHeights, nearBatch.material.uniforms.uHeights, 'reuse terrain height texture');
assert.equal(marks.material.uniforms.uStreamCrest.value, -1 + 0.11 + 0.035);
assert.deepEqual(marks.material.uniforms.uPond.value.toArray(), [-2, -14, (7 + 0.08) ** 2, 0.875]);
assert.match(marks.material.fragmentShader, /dry = smoothstep[(]waterY, waterY [+] 0[.]17, vSunGround[.]y[)]/);
assert.match(marks.material.fragmentShader, /alpha = mask [*] dry [*] fade/);
assert.match(marks.material.fragmentShader, /fwidth[(]outside[)]/);
assert.ok(marks.renderOrder < nearBatch.renderOrder, 'wide shadow before the darker contact core');
const tick = (portal, scale) => system.update(1 / 60, 0, camera, sky, portal, scale);
tick();
const stats = () => system.getStats().projected;
assert.deepEqual([stats().houses, stats().trees, stats().drawCalls], [1, 1, 1]);
assert.ok(system.getStats().drawCalls <= 3);
const u = marks.material.uniforms;
const buffers = marks.geometry.attributes;
const a = buffers.aSunCaster, t = buffers.aSunTile, shape = buffers.aSunShape;
close(a.getX(0), village.houseInfo[0].x, 'house casts from its actual anchor');
close(a.getY(0), village.houseInfo[0].z, 'house casts from its actual anchor');
assert.ok(shape.getY(0) > 2 && shape.getY(1) === 0, 'swept roof footprint and canopy use distinct masks');
close(shape.getZ(0), Math.cos(village.houseInfo[0].rot), 'roof orientation');
const houseNoon = a.getZ(0), treeNoon = a.getZ(1);

// Reconstruct the actual vertex placement of the first roof stencil, then
// check the inside of both triangles in each non-collapsed terrain cell.
assert.match(marks.material.vertexShader, /min[(]floor[(]position[.]xz [+] 0[.]5[)], aSunTile[.]zw[)]/);
const position = buffers.position;
const size = field.segments + 1;
const worldPoint = i => {
  const ix = t.getX(0) + Math.min(Math.floor(position.getX(i) + 0.5), t.getZ(0));
  const iz = t.getY(0) + Math.min(Math.floor(position.getZ(i) + 0.5), t.getW(0));
  return [ix * field.step - field.half, iz * field.step - field.half, u.uHeights.value.image.data[iz * size + ix]];
};
const ix = marks.geometry.index;
let interiors = 0;
for (let i = 0; i < ix.count; i += 3) {
  const p = worldPoint(ix.getX(i)), q = worldPoint(ix.getX(i + 1)), r = worldPoint(ix.getX(i + 2));
  if ((q[0] - p[0]) * (r[1] - p[1]) === (r[0] - p[0]) * (q[1] - p[1])) continue;
  for (const [wp, wq] of [[0.21, 0.37], [0.57, 0.19]]) {
    const wr = 1 - wp - wq;
    const x = wp * p[0] + wq * q[0] + wr * r[0], z = wp * p[1] + wq * q[1] + wr * r[1];
    close(wp * p[2] + wq * q[2] + wr * r[2], field.sampleMesh(x, z), 'matches the rendered triangular terrain, not bilinear ground');
    interiors++;
  }
}
assert.ok(interiors >= 24);

light.day = 0; light.dusk = 1; light.sunDir.set(-0.9, 0.28, 0.24).normalize();
tick();
assert.deepEqual([stats().houses, stats().trees], [1, 1]);
assert.ok(a.getZ(0) > 2 * houseNoon && a.getZ(1) > 2 * treeNoon, 'both marks get longer at low altitude');
assert.ok(a.getZ(0) <= defaults.projected.maxReach && u.uSunCast.value.x > 0);
const keptBuffers = [a.array, t.array, shape.array];
const frozen = { stats: system.getStats(), state: u.uSunCast.value.toArray(), data: a.array.slice(), version: a.version };
light.dusk = 0; light.night = 1;
system.update(0, 99999, camera, sky, { tunnelWedge: { active: true } }, 0.5);
assert.deepEqual({ stats: system.getStats(), state: u.uSunCast.value.toArray(), data: a.array.slice(), version: a.version }, frozen);
tick(); assert.equal(stats().drawCalls, 0, 'no directional projection by night');
light.night = 0; light.day = 1; light.sunDir.set(0.55, 0.83, 0.12).normalize();
for (const key of ['rainIntensity', 'snowIntensity']) {
  sky[key] = 1; tick(); assert.equal(stats().drawCalls, 0, key);
  sky[key] = 0;
}
light.mist = 1; tick(); assert.equal(stats().drawCalls, 0, 'dense mist hides cast shadows');
light.mist = 0; tick({ tunnelWedge: { active: true } }); assert.equal(stats().drawCalls, 0, 'do not draw in the tunnel wedge');
view(48); tick(); assert.equal(stats().drawCalls, 0, 'aerial cameras use no directional decal draw');
view(5, true); tick(); assert.equal(stats().drawCalls, 0, 'off-frustum footprints are rejected');
view(); treeOwner.visible = false; tick(); assert.deepEqual([stats().houses, stats().trees], [1, 0]);
treeOwner.visible = true; tick(undefined, 0.8);
close(u.uFade.value.y, defaults.projected.distance * 0.8, 'quality distance used by actual receiving fade');
assert.equal(a.array, keptBuffers[0]); assert.equal(t.array, keptBuffers[1]); assert.equal(shape.array, keptBuffers[2]);

const grove = Array.from({ length: 100 }, (_, i) => ({ x: i % 10 - 4.5, z: -4 - Math.floor(i / 10), kind: 'tree' }));
const heavy = createContactShadows({ ...ctx, projected: true, staticTargets: grove });
heavy.update(1 / 60, 0);
const load = heavy.getStats().projected;
assert.equal(load.instances, defaults.projected.maxInstances);
assert.equal(load.drawCalls, 1);
assert.equal(load.triangles, load.maxTriangles);
assert.equal(load.maxTriangles, 28 * 8 * 8 * 2, 'geometry has a hard added budget');
heavy.dispose();
const disposed = new Map();
for (const resource of [marks.geometry, marks.material, u.uHeights.value]) {
  disposed.set(resource, 0);
  resource.addEventListener('dispose', () => disposed.set(resource, disposed.get(resource) + 1));
}
system.dispose(); system.dispose(); tick();
assert.deepEqual([...disposed.values()], [1, 1, 1], 'release the stencil and shared height texture exactly once');
assert.equal(stats().drawCalls, 0);
console.log('PASS projected shadows: shared height grid, true ground triangles, moving sun, weather, clipping, freeze, batch budget and disposal');
