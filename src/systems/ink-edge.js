import * as THREE from 'three';
import inkEdge from '../data/ink-edge.json' with { type: 'json' };

// 墨线转折：在低模平涂面上做"侧锋转折处墨色加深"。
// 屋墙、人物、树冠、山石转向视线的侧面压一层淡墨，读出轮廓，又不像描边那样生硬。
//  - 只在显式标记 INK_EDGE 的 Lambert 平涂材质上生效。标记走 material.defines，
//    three 会自动把 defines 算进程序缓存键，所以不新增 onBeforeCompile 钩子，
//    也不改动 static-visibility 对 sky 外观钩子的审计。
//  - 水平朝上或朝下的面（路面、田埂、屋脊顶面）不压墨，避免远处地面在掠射角下整片发黑。
//  - 随距离淡出，远景交给墨岚雾处理。
//  - 不新增几何、draw call 或 uniform。

const PATCH_FLAG = '__inkEdgePatched';

function glslFloat(v, fallback) {
  const n = Number(v);
  const s = String(Number.isFinite(n) ? n : fallback);
  return /[.eE]/.test(s) ? s : s + '.0';
}

export function buildInkEdgeChunk(cfg = inkEdge, base = THREE.ShaderChunk.opaque_fragment) {
  const f = function (key, fallback) { return glslFloat(cfg[key], fallback); };
  const edge = [
    '#if defined( INK_EDGE ) && defined( LAMBERT )',
    '{',
    '\tvec3 inkView = normalize( vViewPosition );',
    '\tfloat inkNV = abs( dot( normal, inkView ) );',
    '\tvec3 inkUp = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );',
    `\tfloat inkLevel = smoothstep( ${f('flatLow', 0.62)}, ${f('flatHigh', 0.9)}, abs( dot( normal, inkUp ) ) );`,
    `\tfloat inkFade = 1.0 - smoothstep( ${f('fadeNear', 55)}, ${f('fadeFar', 135)}, length( vViewPosition ) );`,
    `\tfloat inkTurn = 1.0 - smoothstep( ${f('edgeLow', 0.06)}, ${f('edgeHigh', 0.46)}, inkNV );`,
    `\toutgoingLight *= 1.0 - inkTurn * ( 1.0 - inkLevel ) * inkFade * ${f('strength', 0.42)};`,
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
  if (material.userData && (material.userData.skyIgnore || material.userData.inkEdge === false)) return false;
  if (exclude && exclude.test(mesh.name || '')) return false;
  return true;
}

// 启动时遍历一次，给候选材质加 INK_EDGE define；共享材质只处理一次。
export function markInkEdges(root, cfg = inkEdge) {
  if (!root || !cfg || cfg.enabled === false) return 0;
  const exclude = cfg.excludeNamePattern ? new RegExp(cfg.excludeNamePattern, 'i') : null;
  const seen = new Set();
  let marked = 0;
  root.traverse(function (obj) {
    if (!obj.isMesh) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (!m || seen.has(m)) continue;
      seen.add(m);
      if (!isInkEdgeCandidate(obj, m, exclude)) continue;
      if (m.defines && 'INK_EDGE' in m.defines) continue;
      m.defines = Object.assign({}, m.defines, { INK_EDGE: '' });
      m.needsUpdate = true;
      marked++;
    }
  });
  return marked;
}
