import * as THREE from 'three';
import inkEdge from '../data/ink-edge.json' with { type: 'json' };

// 墨线转折：在低模平涂面临近掠射角处收一道细侧锋；不是几何轮廓或三角形边线。
// 只改显式标记 INK_EDGE 的 Lambert 片元出射光，水平面留白，远处淡出交给墨岚雾。
// material.defines 已计入 Three 的程序缓存键；不改 shader 钩子、顶点路径、几何或批次。

const PATCH_FLAG = '__inkEdgePatched';

function glslFloat(v, fallback) {
  const n = Number(v);
  const s = String(Number.isFinite(n) ? n : fallback);
  return /[.eE]/.test(s) ? s : s + '.0';
}

export function buildInkEdgeChunk(cfg = inkEdge, base = THREE.ShaderChunk.opaque_fragment) {
  const f = key => glslFloat(cfg[key], inkEdge[key]);
  const edge = [
    '#if defined( INK_EDGE ) && defined( LAMBERT ) && defined( FLAT_SHADED ) && defined( OPAQUE )',
    'if ( !isOrthographic ) {',
    '\tfloat inkDistance = length( vViewPosition );',
    '\tfloat inkInvDistance = 1.0 / max( inkDistance, 0.0001 );',
    // 在同一平面上 |N·P| 恒定，所以只对 1/|P| 求导即可得到逐像素 facing 变化。
    // 不微分由 dFdx/dFdy 生成的平面法线，也不假定能读取相邻 primitive。
    '\tfloat inkPlaneOffset = abs( dot( nonPerturbedNormal, vViewPosition ) );',
    '\tfloat inkFacing = inkPlaneOffset * inkInvDistance;',
    `\tfloat inkFacingStep = min( inkPlaneOffset * fwidth( inkInvDistance ), ${f('facingStepMax')} );`,
    `\tfloat inkStrokeDistance = abs( inkFacing - ${f('facing')} ) / max( inkFacingStep, 0.000001 );`,
    `\tfloat inkHalfWidth = ${f('strokePixels')} * 0.5;`,
    '\tfloat inkStroke = 1.0 - smoothstep( inkHalfWidth - 0.5, inkHalfWidth + 0.5, inkStrokeDistance );',
    '\tinkStroke *= smoothstep( 0.000001, 0.000004, inkFacingStep );',
    `\tfloat inkLevel = smoothstep( ${f('flatLow')}, ${f('flatHigh')}, abs( dot( nonPerturbedNormal, normalize( viewMatrix[1].xyz ) ) ) );`,
    `\tfloat inkFade = 1.0 - smoothstep( ${f('fadeNear')}, ${f('fadeFar')}, inkDistance );`,
    `\toutgoingLight *= 1.0 - inkStroke * ( 1.0 - inkLevel ) * inkFade * ${f('strength')};`,
    '}',
    '#endif'
  ].join('\n');
  return edge + '\n' + base;
}

// 必须在首次编译着色器之前调用；重复调用无副作用。
export function installInkEdge(cfg = inkEdge) {
  if (!cfg || cfg.enabled === false) return false;
  if (THREE.ShaderChunk[PATCH_FLAG]) return true;
  THREE.ShaderChunk.opaque_fragment = buildInkEdgeChunk(cfg, THREE.ShaderChunk.opaque_fragment);
  Object.defineProperty(THREE.ShaderChunk, PATCH_FLAG, { value: true, enumerable: false });
  return true;
}

export function isInkEdgeCandidate(mesh, material, exclude) {
  if (!material || !material.isMeshLambertMaterial) return false;
  if (!material.flatShading || material.transparent || material.visible === false) return false;
  if (material.blending !== THREE.NormalBlending || material.opacity < 1 || material.alphaMap ||
      material.alphaTest > 0 || material.alphaHash || material.alphaToCoverage) return false;
  if (material.userData?.skyIgnore || material.userData?.inkEdge === false || mesh.userData?.inkEdge === false) return false;
  if (exclude && exclude.test(mesh.name || '')) return false;
  return true;
}

// define 作用于材质的所有使用者。任何排除对象（含暂时隐藏的季节批次）都否决共享材质，
// 不依赖遍历顺序，也不克隆材质改变已有批次。
export function markInkEdges(root, cfg = inkEdge) {
  if (!root || !cfg || cfg.enabled === false) return 0;
  const exclude = cfg.excludeNamePattern ? new RegExp(cfg.excludeNamePattern, 'i') : null;
  const candidates = new Map();
  root.traverse(function (obj) {
    if (!obj.isMesh) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (!m || candidates.get(m) === false) continue;
      candidates.set(m, isInkEdgeCandidate(obj, m, exclude));
    }
  });
  let marked = 0;
  for (const [m, eligible] of candidates) {
    if (!eligible || (m.defines && 'INK_EDGE' in m.defines)) continue;
    m.defines = Object.assign({}, m.defines, { INK_EDGE: '' });
    m.needsUpdate = true;
    marked++;
  }
  return marked;
}
