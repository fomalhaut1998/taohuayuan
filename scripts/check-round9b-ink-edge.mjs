import assert from 'node:assert/strict';
import * as THREE from 'three';
import cfg from '../src/data/ink-edge.json' with { type: 'json' };
import { buildInkEdgeChunk, markInkEdges } from '../src/systems/ink-edge.js';
import { optimizeStaticVisibility } from '../src/world/static-visibility.js';

const opaque = THREE.ShaderChunk.opaque_fragment;
const chunk = buildInkEdgeChunk(cfg, opaque);
const stroke = chunk.slice(0, -opaque.length);
assert.ok(chunk.endsWith(opaque), 'composes with the current opaque chunk verbatim');
assert.match(stroke, /^#if defined\( INK_EDGE \) && defined\( LAMBERT \) && defined\( FLAT_SHADED \) && defined\( OPAQUE \)/);
assert.match(stroke, /if \( !isOrthographic \)/);
assert.deepEqual(stroke.match(/\b(?:fwidth|dFdx|dFdy)\([^)]*\)/g), ['fwidth( inkInvDistance )'], 'only sample the smoothly interpolated view-position expression');
assert.match(stroke, /outgoingLight \*= 1\.0 - /);
assert.doesNotMatch(stroke, /\b(?:uniform|varying|texture\w*|discard|gl_FragColor|diffuseColor)\b/, 'no additional shader interface, texture, alpha, or pass');

assert.ok(cfg.facing > 0 && cfg.facing < 0.5, 'band is on a grazing-facing side');
assert.ok(cfg.strokePixels >= 1 && cfg.strokePixels <= 2, 'width at half coverage is in the fine-stroke range');
assert.ok(cfg.fadeNear > 0 && cfg.fadeNear < cfg.fadeFar && cfg.fadeFar <= 50);
assert.ok(cfg.flatLow >= 0 && cfg.flatLow < cfg.flatHigh && cfg.flatHigh < 1);
assert.ok(cfg.strength > 0 && cfg.strength < 1);
const smoothstep = (lo, hi, x) => {
  const t = Math.max(0, Math.min(1, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};
const opacity = (facing, facingStep, distance, upDot = 0) => {
  const halfWidth = cfg.strokePixels / 2;
  const deltaPx = Math.abs(facing - cfg.facing) / Math.max(facingStep, 1e-6);
  return cfg.strength * (1 - smoothstep(halfWidth - 0.5, halfWidth + 0.5, deltaPx))
    * smoothstep(1e-6, 4e-6, facingStep)
    * (1 - smoothstep(cfg.flatLow, cfg.flatHigh, Math.abs(upDot)))
    * (1 - smoothstep(cfg.fadeNear, cfg.fadeFar, distance));
};

// Perspective projection of a vertical flat face x = planeOffset. For a fixed plane,
// abs(N dot P) * fwidth(1/|P|) equals fwidth(facing) without taking a derivative of N.
for (const height of [360, 720, 1440]) {
  const planeOffset = 2;
  const focusX = height / 2 * cfg.facing / Math.sqrt(1 - cfg.facing ** 2);
  const invDistance = (x, y) => {
    const rx = x * 2 / height;
    const ry = y * 2 / height;
    return rx / (planeOffset * Math.hypot(rx, ry, 1));
  };
  const sample = x => {
    const inv = invDistance(x, 0);
    const width = planeOffset * (Math.abs(invDistance(x + 1, 0) - inv) + Math.abs(invDistance(x, 1) - inv));
    return opacity(planeOffset * inv, Math.min(width, cfg.facingStepMax), 1 / inv);
  };
  assert.ok(sample(focusX) > 0.99 * cfg.strength);
  for (const sign of [-1, 1]) {
    assert.ok(Math.abs(sample(focusX + sign * cfg.strokePixels / 2) / cfg.strength - 0.5) < 0.03, 'fine band at every tested raster height');
    assert.equal(sample(focusX + sign * 2), 0, 'does not darken a broad face');
  }
}
assert.equal(opacity(cfg.facing, 0, 5), 0, 'zero facing variation never fills a whole facet');
assert.equal(opacity(cfg.facing, 0.001, 5, 1), 0, 'horizontal ground suppression');
assert.equal(opacity(cfg.facing, 0.001, 5, -1), 0, 'same suppression for reversed horizontal normals');
assert.ok(opacity(cfg.facing, 0.001, (cfg.fadeNear + cfg.fadeFar) * 0.5) < cfg.strength);
assert.equal(opacity(cfg.facing, 0.001, cfg.fadeFar), 0, 'fully faded at and beyond the configured cutoff');

const flat = options => new THREE.MeshLambertMaterial({ flatShading: true, ...options });
const tagged = material => Object.hasOwn(material.defines || {}, 'INK_EDGE');
const geometry = new THREE.BoxGeometry();
for (const reverse of [false, true]) {
  const scene = new THREE.Scene();
  const eligible = flat();
  eligible.defines = { EXISTING_PATCH: 1 };
  const existingHook = eligible.onBeforeCompile = () => {};
  const existingKey = eligible.customProgramCacheKey = () => 'sky-albedo-v1|prior-patch';
  const mixed = flat();
  const explicitOptOut = flat();
  explicitOptOut.userData.inkEdge = false;
  const skyIgnored = flat();
  skyIgnored.userData.skyIgnore = true;
  const meshOptOut = flat();
  const nonMeshes = flat();
  const exclusions = [
    ['wall-mixed', mixed], ['seasonal-road-ext-winter', mixed],
    ...['terrain', 'ground-patch', 'qianmo-paths-ground', 'village-fields', 'stream', 'pond', 'qin-han-paddy-water', 'outer-wilds-rill'].map(name => [name, flat()]),
    ['transparent', flat({ transparent: true })], ['cutout', flat({ alphaTest: 0.5 })],
    ['alpha-hash', flat({ alphaHash: true })], ['alpha-to-coverage', flat({ alphaToCoverage: true })],
    ['custom-ink-disabled', explicitOptOut], ['custom-sky-ignored', skyIgnored],
    ['object-opt-out', meshOptOut], ['smooth', new THREE.MeshLambertMaterial()], ['unlit', new THREE.MeshBasicMaterial()]
  ];
  const entries = [['houses-body', eligible], ['roof-ridge', [eligible]], ...exclusions];
  if (reverse) entries.reverse();
  for (const [name, material] of entries) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.visible = name !== 'seasonal-road-ext-winter';
    if (name === 'object-opt-out') mesh.userData.inkEdge = false;
    scene.add(mesh);
  }
  scene.add(new THREE.LineSegments(geometry, nonMeshes));
  const version = eligible.version;
  assert.equal(markInkEdges(scene, cfg), 1, 'shared eligible material once; a shared excluded use vetoes the define in either order');
  assert.equal(eligible.version, version + 1);
  assert.deepEqual(eligible.defines, { EXISTING_PATCH: 1, INK_EDGE: '' });
  assert.equal(eligible.onBeforeCompile, existingHook);
  assert.equal(eligible.customProgramCacheKey, existingKey);
  assert.equal(eligible.customProgramCacheKey(), 'sky-albedo-v1|prior-patch');
  for (const [name, material] of exclusions) assert.equal(tagged(material), false, name);
  assert.equal(tagged(nonMeshes), false);
  assert.equal(markInkEdges(scene, cfg), 0);
  assert.equal(eligible.version, version + 1, 're-marking does not invalidate the program again');
  for (const [i, [, material]] of entries.entries()) {
    assert.equal(scene.children[i].geometry, geometry);
    assert.equal(scene.children[i].material, material);
  }
  assert.equal(scene.children.length, entries.length + 1);
}
// Exercise the real startup order: the marked instance batch must still compact
// without a custom-vertex-shader exception and its proxy must reuse the material.
{
  const scene = new THREE.Scene();
  const cliff = new THREE.Group();
  cliff.name = 'cliff';
  const material = flat();
  const instance = new THREE.InstancedMesh(geometry, material, 1);
  instance.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 0, -5));
  cliff.add(instance);
  scene.add(cliff);
  assert.equal(markInkEdges(scene, cfg), 1);
  const culling = optimizeStaticVisibility(scene);
  assert.equal(culling.entries.length, 1, 'no static shader whitelist required');
  const [{ source, proxy }] = culling.entries;
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  culling.render({ render() {
    assert.equal(source.material.visible, false);
    assert.equal(proxy.material, material);
    assert.equal(proxy.count, 1);
  } }, camera);
  assert.equal(source.material, material);
  culling.dispose();
}
geometry.dispose();
console.log('PASS check-round9b-ink-edge: Lambert-only facing band, raster-scale width, distance/ground fade, exclusions, shared definitions, preserved hooks and static compaction');
