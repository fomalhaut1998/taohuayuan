import * as THREE from 'three';
import inkFog from '../data/ink-fog.json' with { type: 'json' };

// 墨岚雾：改写 three 的全局雾片段，场景里所有受雾材质共用一份。
// 不新增材质钩子、uniform、draw call 或几何。
//   1. 空气透视：越远越褪色，并向雾色的色相靠拢（远山青灰阶梯）
//   2. 宣纸晕染：低频世界噪声调制中段雾浓，近处与雾尾两端不变
//   3. 谷底岚气：明显低于视点的远处地物再没入一层薄岚（高远、深远）
// 只改片段与雾 varying，不碰顶点位置，因此不影响 static-visibility 的逐实例剔除。
// 雾尾仍收束到 fogColor，与天穹 / scene.background 的地平线衔接不变。

const PATCH_FLAG = '__inkFogPatched';

function num(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function glslFloat(v) {
  const s = String(v);
  return /[.eE]/.test(s) ? s : s + '.0';
}

export function buildInkFogChunks(cfg = inkFog) {
  const f = function (key, fallback) { return glslFloat(num(cfg[key], fallback)); };
  const parsVertex = [
    '#ifdef USE_FOG',
    '\tvarying float vFogDepth;',
    '\tvarying vec3 vInkFogWorld;',
    '#endif'
  ].join('\n');
  const vertex = [
    '#ifdef USE_FOG',
    '\tvFogDepth = - mvPosition.z;',
    // viewMatrix 是刚体变换：逆变换 = 旋转转置 × (p - 平移)，不需要额外 uniform。
    '\tvInkFogWorld = transpose( mat3( viewMatrix ) ) * ( mvPosition.xyz - viewMatrix[ 3 ].xyz );',
    '#endif'
  ].join('\n');
  const parsFragment = [
    '#ifdef USE_FOG',
    '\tuniform vec3 fogColor;',
    '\tvarying float vFogDepth;',
    '\tvarying vec3 vInkFogWorld;',
    '\t#ifdef FOG_EXP2',
    '\t\tuniform float fogDensity;',
    '\t#else',
    '\t\tuniform float fogNear;',
    '\t\tuniform float fogFar;',
    '\t#endif',
    '\tfloat inkFogHash( vec2 p ) {',
    '\t\tp = fract( p * vec2( 127.31, 311.73 ) );',
    '\t\tp += dot( p, p + 19.19 );',
    '\t\treturn fract( p.x * p.y );',
    '\t}',
    '\tfloat inkFogNoise( vec2 p ) {',
    '\t\tvec2 i = floor( p );',
    '\t\tvec2 u = fract( p );',
    '\t\tu = u * u * ( 3.0 - 2.0 * u );',
    '\t\treturn mix( mix( inkFogHash( i ), inkFogHash( i + vec2( 1.0, 0.0 ) ), u.x ),',
    '\t\t\tmix( inkFogHash( i + vec2( 0.0, 1.0 ) ), inkFogHash( i + vec2( 1.0, 1.0 ) ), u.x ), u.y );',
    '\t}',
    '#endif'
  ].join('\n');
  const fragment = [
    '#ifdef USE_FOG',
    '\t#ifdef FOG_EXP2',
    '\t\tfloat fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );',
    '\t#else',
    '\t\tfloat fogFactor = smoothstep( fogNear, fogFar, vFogDepth );',
    '\t\t// 空气透视：远处褪色，并保持明度向雾的色相靠拢',
    `\t\tfloat inkFar = smoothstep( fogNear * ${f('aerialNear', 0.25)}, fogFar * ${f('aerialFar', 0.9)}, vFogDepth );`,
    '\t\tfloat inkLuma = dot( gl_FragColor.rgb, vec3( 0.299, 0.587, 0.114 ) );',
    '\t\tfloat inkFogLuma = max( dot( fogColor, vec3( 0.299, 0.587, 0.114 ) ), 0.04 );',
    `\t\tvec3 inkMuted = mix( vec3( inkLuma ), min( fogColor * ( inkLuma / inkFogLuma ), vec3( 1.0 ) ), ${f('aerialTint', 0.55)} );`,
    `\t\tgl_FragColor.rgb = mix( gl_FragColor.rgb, inkMuted, inkFar * ${f('aerialDesaturation', 0.4)} );`,
    '\t\t// 宣纸晕染：只调制中段，fogFactor 为 0 和 1 的两端保持不变',
    `\t\tvec2 inkP = vInkFogWorld.xz * ${f('mottleScale', 0.0145)};`,
    '\t\tfloat inkN = inkFogNoise( inkP ) * 0.62 + inkFogNoise( inkP * 2.37 + vec2( 5.2, 1.3 ) ) * 0.38;',
    '\t\tfloat inkMid = fogFactor * ( 1.0 - fogFactor ) * 4.0;',
    `\t\tfogFactor += ( inkN - 0.5 ) * ${f('mottleStrength', 0.3)} * inkMid;`,
    '\t\t// 谷底岚气：明显低于视点的远处地物再没入一层薄岚',
    `\t\tfloat inkBelow = clamp( ( cameraPosition.y - vInkFogWorld.y - ${f('valleyDrop', 6)} ) / ${f('valleyDepth', 40)}, 0.0, 1.0 );`,
    `\t\tfloat inkValley = inkBelow * smoothstep( fogNear * ${f('valleyNear', 0.25)}, fogFar * ${f('valleyFar', 0.7)}, vFogDepth );`,
    `\t\tfogFactor = clamp( fogFactor + inkValley * ${f('valleyStrength', 0.32)} * ( 1.0 - fogFactor ), 0.0, 1.0 );`,
    '\t#endif',
    '\tgl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );',
    '#endif'
  ].join('\n');
  return { fog_pars_vertex: parsVertex, fog_vertex: vertex, fog_pars_fragment: parsFragment, fog_fragment: fragment };
}

// 必须在首次编译着色器（renderer.compile / 首帧渲染）之前调用；重复调用无副作用。
export function installInkFog(cfg = inkFog) {
  if (!cfg || cfg.enabled === false) return false;
  if (THREE.ShaderChunk[PATCH_FLAG]) return true;
  const chunks = buildInkFogChunks(cfg);
  for (const key of Object.keys(chunks)) THREE.ShaderChunk[key] = chunks[key];
  Object.defineProperty(THREE.ShaderChunk, PATCH_FLAG, { value: true, enumerable: false });
  return true;
}
