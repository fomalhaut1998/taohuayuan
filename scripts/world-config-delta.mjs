import assert from 'node:assert/strict';

// world.json 历史基线契约：把旧的"整文件字节相等"锁改成行为契约。
// 只有下面登记过的美术色值字段可以偏离 .visual-round*-baseline；布局、碰撞、玩法、
// 声景、存档与时序字段仍须与基线逐值一致。新增条目必须写明理由，并且值只能是纯色值。
export const ACCEPTED_WORLD_DELTAS = Object.freeze([
  { path: ['sky', 'times', 'day', 'skyTop'], reason: '墨韵第 1 轮：昼间天顶降饱和到石青，仍须通过 check-clear-day 的"晴昼分明是蓝"契约' },
  { path: ['sky', 'times', 'day', 'skyBottom'], reason: '墨韵第 1 轮：昼间地平线向宣纸暖白收敛' },
  { path: ['people', 'clothes'], reason: '墨韵第 1 轮：村民衣色与草地、土墙拉开明度（靛青 / 素白 / 褐 / 朱赭）' },
  { path: ['people', 'femaleClothes'], reason: '墨韵第 1 轮：妇人衣色从 people.js 硬编码迁入配置，并加点睛色' }
]);

const HEX = /^#[0-9A-Fa-f]{6}$/;

function parse(value) {
  return typeof value === 'string' ? JSON.parse(value) : value;
}

function getPath(obj, path) {
  let node = obj;
  for (const key of path) {
    if (node == null || typeof node !== 'object') return undefined;
    node = node[key];
  }
  return node;
}

export function stripAcceptedWorldDeltas(config) {
  const copy = structuredClone(parse(config));
  for (const { path } of ACCEPTED_WORLD_DELTAS) {
    const parent = getPath(copy, path.slice(0, -1));
    if (parent && typeof parent === 'object') delete parent[path[path.length - 1]];
  }
  return copy;
}

export function assertAcceptedDeltasArePalette(config) {
  const cfg = parse(config);
  for (const { path } of ACCEPTED_WORLD_DELTAS) {
    const value = getPath(cfg, path);
    if (value === undefined) continue;
    const list = Array.isArray(value) ? value : [value];
    assert.ok(list.length > 0, 'accepted world delta must not be empty: ' + path.join('.'));
    for (const v of list) assert.match(String(v), HEX, 'accepted world delta must stay a pure colour value: ' + path.join('.'));
  }
}

export function assertWorldConfigContract(current, baseline, message) {
  assertAcceptedDeltasArePalette(current);
  assert.deepEqual(stripAcceptedWorldDeltas(current), stripAcceptedWorldDeltas(baseline), message);
}
