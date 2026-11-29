import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

// 墨岚雾与墨线转折：全局着色片段契约 + 材质标记契约（不新增钩子 / uniform / 几何）
const originalFog = THREE.ShaderChunk.fog_fragment;
const originalOpaque = THREE.ShaderChunk.opaque_fragment;
const fogCfg = JSON.parse(readFileSync(new URL('../src/data/ink-fog.json', import.meta.url), 'utf8'));
const edgeCfg = JSON.parse(readFileSync(new URL('../src/data/ink-edge.json', import.meta.url), 'utf8'));
const { buildInkFogChunks, installInkFog } = await import('../src/systems/ink-fog.js');
const { buildInkEdgeChunk, installInkEdge, markInkEdges } = await import('../src/systems/ink-edge.js');

// 1. 雾片段：保留 three 原有雾尾收束，并且只读世界坐标 varying
const fog = buildInkFogChunks(fogCfg);
for (const key of ['fog_pars_vertex', 'fog_vertex', 'fog_pars_fragment', 'fog_fragment']) {
  assert.equal(typeof fog[key], 'string', key + ' built');
  assert.ok(fog[key].includes('#ifdef USE_FOG'), key + ' stays behind USE_FOG');
}
assert.ok(fog.fog_vertex.includes('vFogDepth = - mvPosition.z;'), 'fog depth unchanged');
assert.ok(fog.fog_vertex.includes('vInkFogWorld'), 'world position varying written in vertex');
assert.ok(fog.fog_pars_fragment.includes('varying vec3 vInkFogWorld;'), 'varying declared in fragment');
assert.ok(fog.fog_fragment.includes('gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );'), 'fog tail still converges to fogColor');
assert.ok(fog.fog_fragment.includes('FOG_EXP2'), 'exp2 fog path preserved');
assert.ok(!/uniform\s+float\s+uInk/.test(fog.fog_pars_fragment), 'no new uniforms');
assert.ok(!fog.fog_fragment.includes('NaN') && !fog.fog_fragment.includes('undefined'), 'config numbers resolved');
// 宣纸晕染只调制中段：inkMid = f(1-f)*4 两端为 0
assert.ok(fog.fog_fragment.includes('fogFactor * ( 1.0 - fogFactor ) * 4.0'), 'mottle keeps both fog ends fixed');

// 2. 转折压墨片段：只在 INK_EDGE + LAMBERT 下生效，并保留原 opaque 片段
const edge = buildInkEdgeChunk(edgeCfg, originalOpaque);
assert.ok(edge.startsWith('#if defined( INK_EDGE ) && defined( LAMBERT )'), 'edge gated by define');
assert.ok(edge.endsWith(originalOpaque), 'original opaque_fragment preserved verbatim');
assert.ok(!edge.includes('undefined') && !edge.includes('NaN'), 'edge numbers resolved');

// 3. 安装幂等
assert.equal(installInkFog(fogCfg), true);
const fogAfter = THREE.ShaderChunk.fog_fragment;
assert.notEqual(fogAfter, originalFog, 'fog chunk replaced');
assert.equal(installInkFog(fogCfg), true);
assert.equal(THREE.ShaderChunk.fog_fragment, fogAfter, 'second install is a no-op');
assert.equal(installInkEdge(edgeCfg), true);
const opaqueAfter = THREE.ShaderChunk.opaque_fragment;
assert.equal(installInkEdge(edgeCfg), true);
assert.equal(THREE.ShaderChunk.opaque_fragment, opaqueAfter, 'edge install is a no-op the second time');
assert.equal(opaqueAfter.split('INK_EDGE').length - 1, 1, 'edge block injected exactly once');

// 4. 材质标记：只给不透明 Lambert 平涂材质加 define，不挂钩子，共享材质只处理一次
const scene = new THREE.Scene();
const box = new THREE.BoxGeometry();
const flat = new THREE.MeshLambertMaterial({ flatShading: true });
const shared = new THREE.MeshLambertMaterial({ flatShading: true });
const smooth = new THREE.MeshLambertMaterial();
const glass = new THREE.MeshLambertMaterial({ flatShading: true, transparent: true });
const basic = new THREE.MeshBasicMaterial();
const water = new THREE.MeshLambertMaterial({ flatShading: true });
const optOut = new THREE.MeshLambertMaterial({ flatShading: true });
optOut.userData.inkEdge = false;
const add = (name, mat) => { const m = new THREE.Mesh(box, mat); m.name = name; scene.add(m); return m; };
add('houses-body-0', flat);
add('people-torso', shared);
add('people-torso-copy', shared);
add('terrain', smooth);
add('lantern', glass);
add('sky', basic);
add('pond-water', water);
add('custom', optOut);
const hookBefore = flat.onBeforeCompile;
const keyBefore = flat.customProgramCacheKey;
assert.equal(markInkEdges(scene, edgeCfg), 2, 'two eligible materials marked');
assert.ok('INK_EDGE' in flat.defines && 'INK_EDGE' in shared.defines);
for (const m of [smooth, glass, basic, water, optOut]) assert.ok(!(m.defines && 'INK_EDGE' in m.defines), 'ineligible material untouched');
assert.equal(flat.onBeforeCompile, hookBefore, 'no onBeforeCompile hook added');
assert.equal(flat.customProgramCacheKey, keyBefore, 'cache key function untouched (defines feed the program key)');
assert.equal(markInkEdges(scene, edgeCfg), 0, 'marking is idempotent');
assert.equal(markInkEdges(scene, { ...edgeCfg, enabled: false }), 0, 'disabled config marks nothing');

// 5. 接线：入口在首帧前安装，并在静态可见性优化前标记
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const at = s => { const i = main.indexOf(s); assert.ok(i >= 0, 'main.js missing ' + s); return i; };
assert.ok(at('installInkFog();') < at('const renderer = new THREE.WebGLRenderer('), 'fog installed before renderer');
assert.ok(at('installInkEdge();') < at('const renderer = new THREE.WebGLRenderer('), 'edge installed before renderer');
assert.ok(at('markInkEdges(scene);') < at('const staticVisibility = optimizeStaticVisibility(scene'), 'materials marked before static visibility');

THREE.ShaderChunk.fog_fragment = originalFog;
THREE.ShaderChunk.opaque_fragment = originalOpaque;
console.log('PASS check-ink-fog-edge: fog chunks, edge chunk, idempotent install, define-only material marking, main wiring');
