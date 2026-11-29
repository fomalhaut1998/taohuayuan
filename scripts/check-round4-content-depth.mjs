import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

import dialogueTrees from '../src/data/dialogue-trees.json' with { type: 'json' };
import { createKinMemory, KIN_STORAGE_KEY } from '../src/systems/kin-memory.js';
import { createVillagerDialogue } from '../src/systems/villager-dialogue.js';
import { createSolarFestivals, FESTIVAL_ORDER, FESTIVAL_CALENDAR } from '../src/systems/solar-festivals.js';
import { createSeasonalActivities } from '../src/systems/seasonal-activities.js';
import { createMysterySystem } from '../src/systems/mysteries.js';
import { createWorldClock } from '../src/systems/world-clock.js';
import { CLASSICAL_COLOPHONS } from '../src/systems/scroll-colophons.js';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    _map: map
  };
}

function makeBrokenStorage() {
  return {
    getItem() { throw new Error('SecurityError'); },
    setItem() { throw new Error('QuotaExceededError'); },
    removeItem() { throw new Error('SecurityError'); }
  };
}

function makeMockSky(overrides = {}) {
  return {
    timeId: 'day',
    weatherId: 'clear',
    rainIntensity: 0,
    snowIntensity: 0,
    windX: 0.4,
    windZ: 0.2,
    getAppearance: () => ({ timeId: overrides.timeId || 'day', weatherId: overrides.weatherId || 'clear' }),
    ...overrides
  };
}

// 1. 静态代码卫生与红线检查
{
  const runtimeFiles = [
    'src/systems/kin-memory.js',
    'src/systems/solar-festivals.js',
    'src/systems/seasonal-activities.js',
    'src/systems/villager-dialogue.js',
    'src/systems/quest-system.js'
  ];
  for (const rel of runtimeFiles) {
    const src = readFileSync(rel, 'utf8');
    assert.equal(src.includes('console.log('), false, `${rel} must not contain console.log(`);
  }
  const questSrc = readFileSync('src/systems/quest-system.js', 'utf8');
  assert.equal(questSrc.includes('.getStats('), false, 'quest-system.js must not call .getStats(');

  const mainSrc = readFileSync('src/main.js', 'utf8');
  const loopIdx = mainSrc.indexOf('renderer.setAnimationLoop(');
  const debugIdx = mainSrc.indexOf('window.__APP__');
  assert.ok(loopIdx > 0 && debugIdx > loopIdx, 'main.js must contain animation loop before debug hook');
  const loopBody = mainSrc.slice(loopIdx, debugIdx);
  assert.equal(loopBody.includes('.getStats('), false, 'main.js animation loop must not call .getStats(');

  const SPOILERS = ['处处志', '太守', '刘子骥', '南阳', '寻向所志', '遂迷', '不复得路'];
  const jsonSrc = readFileSync('src/data/dialogue-trees.json', 'utf8');
  const vdSrc = readFileSync('src/systems/villager-dialogue.js', 'utf8');
  for (const word of SPOILERS) {
    assert.equal(jsonSrc.includes(word), false, `dialogue-trees.json must not leak Act-3 spoiler: ${word}`);
    assert.equal(vdSrc.includes(word), false, `villager-dialogue.js must not leak Act-3 spoiler: ${word}`);
  }

  const journalSrc = readFileSync('src/systems/journal.js', 'utf8');
  assert.ok(journalSrc.includes(KIN_STORAGE_KEY), 'journal.js BACKUP_KEYS must include taohua.kin.v1');
  const briefSrc = readFileSync('PROJECT_BRIEF.md', 'utf8');
  assert.ok(briefSrc.includes(KIN_STORAGE_KEY), 'PROJECT_BRIEF.md must document taohua.kin.v1');
  const viteSrc = readFileSync('vite.config.js', 'utf8');
  for (const mod of ['kin-memory.js', 'solar-festivals.js', 'seasonal-activities.js']) {
    assert.ok(viteSrc.includes(mod), `vite.config.js must assign ${mod} to a manual chunk`);
  }
}

// 2. kin-memory 持久化、清洗与无痕降级检查
{
  const storage = makeMemoryStorage();
  const km1 = createKinMemory({ storage });
  const rec = km1.recordTalk('person:elder-1', { solarTerm: '清明', season: 'spring', topic: 'elderLore' });
  km1.recordGift('person:elder-1', 'bamboo');
  assert.equal(rec.visits, 1);
  assert.equal(rec.firstTerm, '清明');
  assert.equal(rec.lastTerm, '清明');
  assert.deepEqual(rec.topics, ['elderLore']);
  assert.deepEqual(km1.getKin('person:elder-1')?.gifted, ['bamboo']);

  const f1 = km1.recordFestival('清明', { natural: true });
  assert.equal(f1.isFresh, true);
  assert.equal(f1.natural, true);
  const f2 = km1.recordFestival('清明', { natural: false });
  assert.equal(f2.isFresh, false);
  assert.equal(f2.natural, true, 'natural flag must remain true once naturally earned');

  const actCount = km1.recordActivity('silkworm');
  assert.equal(actCount, 1);

  // 刷新重载后记忆留存
  const km2 = createKinMemory({ storage });
  assert.equal(km2.getKin('person:elder-1')?.firstTerm, '清明');
  assert.equal(km2.getKin('person:elder-1')?.visits, 1);
  assert.equal(km2.getFestival('清明')?.celebrated, true);
  assert.equal(km2.getFestival('清明')?.natural, true);
  assert.equal(km2.hasActivity('silkworm'), true);

  km2.clear();
  assert.equal(km2.getStats().kinCount, 0);
  assert.equal(storage.getItem(KIN_STORAGE_KEY), null);

  // 隐私/配额异常存储安全降级
  const kmBroken = createKinMemory({ storage: makeBrokenStorage() });
  assert.doesNotThrow(() => {
    kmBroken.recordTalk('person:x', { solarTerm: '立春', season: 'spring' });
    kmBroken.recordGift('person:x', 'firefly');
    kmBroken.recordFestival('夏至', { natural: false });
    kmBroken.recordActivity('melon');
    kmBroken.clear();
  });
}

// 3. villager-dialogue：诗意旧识、9 类独立角色树、任务/农事回调、赠礼、节令问候
{
  const storage = makeMemoryStorage();
  const sky = makeMockSky();
  let currentSeason = 'spring';
  let currentTerm = '清明';
  const completedQuests = new Set();
  let attendedFeast = false;
  const inv = { bamboo: 1, firefly: 1 };
  const mockGathering = {
    getInventory: () => ({ ...inv }),
    giveItem: (k) => {
      if ((inv[k] || 0) <= 0) return false;
      inv[k] -= 1;
      return true;
    }
  };

  const makeDirector = () => {
    const dir = createVillagerDialogue({
      sky,
      storage,
      getWorldClock: () => ({ getState: () => ({ solarTerm: currentTerm, shichenName: '巳初' }) }),
      getPhenology: () => ({ currentId: currentSeason }),
      getSeasonalGathering: () => mockGathering
    });
    dir.setQuestBridge({
      getCompletedQuests: () => Array.from(completedQuests),
      hasAttendedFeast: () => attendedFeast
    });
    return dir;
  };

  const dir1 = makeDirector();

  // 首次与老翁对话（清明节令）：保持精确 2 选项且首选项含「清明」
  const elderTarget = { kind: 'person', key: 'person:elder-test', label: '老翁', ref: { role: 'elder' } };
  const e0 = dir1.beginOrAdvance(elderTarget);
  assert.equal(e0.replies.length, 2, 'elder must keep exact 2 replies even on festival solar term');
  assert.ok(e0.replies[0].label.includes('清明'), 'elder reply[0] must remain solarTerm inquiry');
  assert.ok(e0.meta.includes('【清明节令】'), 'festival badge must appear in meta');
  assert.ok(!e0.meta.includes('曾叙'), 'must never use mechanical 曾叙N次');
  const e1 = dir1.chooseReply(1);
  assert.ok(e1.line.includes('插柳') || e1.line.includes('清明'), 'festival reply branch must discuss Qingming');
  dir1.chooseReply(0);

  // 重载新实例后，再次拜访老翁应展现诗意记忆「曾于清明相见」
  const dir2 = makeDirector();
  currentSeason = 'autumn';
  currentTerm = '寒露';
  const eRepeat = dir2.beginOrAdvance(elderTarget);
  assert.ok(eRepeat.meta.includes('曾于清明相见'), `expected poetic memory tag, got: ${eRepeat.meta}`);
  assert.ok(!eRepeat.meta.includes('曾叙'), 'repeat meta must not contain mechanical counter');
  dir2.close();

  // 9 类角色树验证
  const expandedRoles = [
    'elder', 'shrine_elder', 'liubo_player', 'liubo_watcher',
    'fou_singer', 'night_feaster', 'beekeeper', 'washer', 'trapper'
  ];
  const seenOpeners = new Set();
  for (const role of expandedRoles) {
    assert.ok(dialogueTrees.roleTrees[role], `dialogue-trees.json missing roleTree: ${role}`);
    const t = { kind: 'community', key: `comm:${role}`, label: role, ref: { role } };
    const r0 = dir2.beginOrAdvance(t);
    assert.ok(r0 && r0.line.length > 15, `${role} turn0 line too short`);
    assert.ok(r0.replies.length >= 2, `${role} should offer >= 2 replies`);
    seenOpeners.add(r0.line);
    const r1 = dir2.chooseReply(0);
    assert.ok(r1 && r1.line.length > 12, `${role} turn1 line too short`);
    assert.ok(r1.replies.length >= 2, `${role} turn1 should offer >= 2 replies`);
    const r2 = dir2.chooseReply(0);
    assert.equal(r2.hasMore, false, `${role} turn2 should close cleanly`);
  }
  assert.ok(seenOpeners.size >= 8, 'expanded roles should produce distinct dialogue openings');

  // 赠礼系统：向家宴主人赠春笋，消耗背包并记入 kinMemory
  currentSeason = 'spring';
  currentTerm = '谷雨';
  const hostTarget = { kind: 'community', key: 'comm:feast-host', label: '设宴主人', ref: { role: 'feast_host' } };
  const h0 = dir2.beginOrAdvance(hostTarget);
  const giftIdx = h0.replies.findIndex(r => r.label.includes('春笋'));
  assert.ok(giftIdx >= 0, 'feast_host should accept gathered bamboo shoots gift');
  const h1 = dir2.chooseReply(giftIdx);
  assert.ok(h1.line.includes('春笋') || h1.line.includes('鲜笋'), 'feast_host should thank player for bamboo');
  assert.equal(inv.bamboo, 0, 'bamboo gift must consume 1 gathered bamboo shoot');
  assert.ok(dir2.getKinMemory().getKin('comm:feast-host')?.gifted.includes('bamboo'), 'gift must be persisted in kinMemory');
  dir2.close();

  // 向垂髫赠流萤
  const childTarget = { kind: 'person', key: 'person:child-test', label: '垂髫', ref: { role: 'child' } };
  const c0 = dir2.beginOrAdvance(childTarget);
  const ffIdx = c0.replies.findIndex(r => r.label.includes('流萤'));
  assert.ok(ffIdx >= 0, 'child should accept gathered firefly lantern gift');
  const c1 = dir2.chooseReply(ffIdx);
  assert.ok(c1.line.includes('萤'), 'child should react to firefly lantern');
  assert.equal(inv.firefly, 0, 'firefly gift must consume 1 gathered firefly');
  dir2.close();

  // 任务完成与农事活动回调验证
  completedQuests.add('side-silk-loom');
  dir2.getKinMemory().recordActivity('silkworm');
  const weaverTarget = { kind: 'community', key: 'comm:weaver-cb', label: '织妇', ref: { role: 'weaver' } };
  dir2.beginOrAdvance(weaverTarget);
  dir2.close();
  const wRepeat = dir2.beginOrAdvance(weaverTarget);
  assert.ok(
    wRepeat.line.includes('新桑') || wRepeat.line.includes('尺素') || wRepeat.line.includes('桑叶'),
    `expected quest/activity callback on weaver repeat, got: ${wRepeat.line}`
  );
  assert.ok(!wRepeat.line.includes('又逛回这儿了？又见故客'), 'callback opening must not stutter greetings');
  dir2.close();
}

// 4. world-clock + solar-festivals 几何、节气切换、dt===0 冻结与朱印校验
{
  const sky = makeMockSky();
  let curSeason = 'spring';
  let lastSeasonToastArg = null;
  const mockPhenology = {
    get currentId() { return curSeason; },
    setPhenology(id, showToast) { curSeason = id; lastSeasonToastArg = showToast; }
  };
  const wc = createWorldClock({ sky, getPhenology: () => mockPhenology, doc: null, win: null });

  // 校验自然跨日节气标记
  wc.setDayCount(0); // 4/6 清明前一阶段，非自然
  assert.equal(wc.isNaturalSolarTerm('清明'), false);

  const storage = makeMemoryStorage();
  const km = createKinMemory({ storage });
  const mockDoc = { getElementById: () => null, body: { classList: { contains: () => false } }, querySelector: () => null };
  const mysteries = createMysterySystem({ items: [] }, { player: { state: { x: 0, z: 0 } }, doc: mockDoc });
  const celebratedEvents = [];
  const player = { state: { x: 34, y: 1.5, z: -120, yaw: 0, pitch: 0, eyeHeight: 1.65, view: 'first' } };
  const camera = new THREE.PerspectiveCamera(60, 1.5, 0.1, 300);

  const sf = createSolarFestivals({
    field: { sample: () => 1.5 },
    village: { houseInfo: [{ x: 34, z: -120, yaw: 0, w: 7, d: 5 }], pond: { x: 24, z: -128, r: 9 } },
    props: { marks: [{ kind: 'camphor', x: 42, z: -135 }] },
    leisureGrove: { layout: { regions: [{ kind: 'pavilion', x: 26, z: -122 }] } },
    qinHanHomestead: { layout: { hearth: { x: 38, z: -114 } } },
    getWorldClock: () => wc,
    getPhenology: () => mockPhenology,
    kinMemory: km,
    player,
    camera,
    sky,
    mysteries,
    onCelebrate: (info) => celebratedEvents.push(info),
    doc: null
  });

  // 所有 4 座节令模型几何体必须有限且接地
  let meshCount = 0;
  sf.group.traverse((obj) => {
    if (obj.isMesh && !obj.isInstancedMesh) {
      meshCount += 1;
      const pos = obj.geometry.attributes.position;
      assert.ok(pos && pos.count > 0, `${obj.name} must have vertices`);
      for (let i = 0; i < pos.count; i++) {
        assert.ok(Number.isFinite(pos.getX(i)) && Number.isFinite(pos.getY(i)) && Number.isFinite(pos.getZ(i)), `${obj.name} vertex must be finite`);
      }
    }
  });
  assert.equal(meshCount, 5, 'solar-festivals must contain 4 static festival meshes + 1 swallow kite');

  // 非节令日应 0 draw call
  curSeason = 'spring';
  wc.setDayCount(6); // 4/12 仍属清明(4/5~4/19)，跳到 4/21 谷雨
  wc.setDayCount(15);
  sf.update(0.016, 1, sky);
  assert.equal(sf.getActiveFestival(), null, 'non-festival solar term should have no active festival');
  assert.equal(sf.getStats().drawCalls, 0, 'non-festival day must have 0 festival draw calls');

  // 逐一跳转 4 大节令并验证可见性与庆节印章
  const expectedSeals = { 清明: '清明插柳', 夏至: '夏至荷风', 秋分: '秋分报社', 冬至: '冬至围炉' };
  for (const term of FESTIVAL_ORDER) {
    assert.ok(FESTIVAL_CALENDAR[term], `missing calendar entry for ${term}`);
    assert.equal(sf.jumpToFestival(term), true);
    assert.equal(lastSeasonToastArg, false, `jumpToFestival(${term}) must pass boolean false for silent season switch`);
    assert.equal(wc.getState().solarTerm, term, `jumpToFestival(${term}) must land on exact solar term`);
    sf.update(0.016, 2, sky);
    const active = sf.getActiveFestival();
    assert.equal(active?.term, term);
    const expectedDraws = term === '清明' ? 2 : 1;
    assert.equal(sf.getStats().drawCalls, expectedDraws, `${term} should have exact ${expectedDraws} draw call(s)`);

    // 模拟庆节并验证 dt === 0 严格冻结
    const cel = sf.celebrateActive({ term, natural: term === '清明' });
    assert.equal(cel.seal, expectedSeals[term]);
    assert.equal(cel.isFresh, true);
    const simBefore = sf.getStats().simTime;
    sf.update(0, 99, sky);
    assert.equal(sf.getStats().simTime, simBefore, 'solar-festivals must strictly freeze on dt === 0');

    // 衰减后微粒隐藏，恢复基础 draw calls（update 限幅 0.05s/帧，3.5s 足以完全消散）
    for (let i = 0; i < 70; i++) sf.update(0.05, 2 + i * 0.05, sky);
    assert.equal(sf.getStats().drawCalls, expectedDraws, 'festival motes must return to 0 draw call after decay');
  }
  assert.equal(sf.getCelebratedSeals().length, 4, 'all 4 festival seals should be earned');
  assert.equal(celebratedEvents.length, 4, 'onCelebrate callback must fire for all 4 festivals');

  // 4 枚节令题跋皆已纳入 CLASSICAL_COLOPHONS
  for (const id of ['fest-qingming', 'fest-xiazhi', 'fest-qiufen', 'fest-dongzhi']) {
    assert.ok(CLASSICAL_COLOPHONS.some(c => c.id === id), `CLASSICAL_COLOPHONS missing ${id}`);
  }

  sf.dispose();
  assert.equal(sf.getStats().disposed, true);
}

// 5. seasonal-activities 四季小景轻互动与冻结检查
{
  const km = createKinMemory({ storage: makeMemoryStorage() });
  const mockDoc = { getElementById: () => null, body: { classList: { contains: () => false } }, querySelector: () => null };
  const mysteries = createMysterySystem({ items: [] }, { player: { state: { x: 0, z: 0 } }, doc: mockDoc });
  let curSeason = 'spring';
  const anchors = {
    spring: { x: 40, y: 1.5, z: -120 },
    summer: { x: 30, y: 1.5, z: -125 },
    autumn: { x: 45, y: 1.5, z: -130 },
    winter: { x: 50, y: 1.5, z: -115 }
  };
  const soundCalls = [];
  const sa = createSeasonalActivities({
    seasonalCycle: { getVignetteAnchors: () => anchors },
    getPhenology: () => ({ currentId: curSeason }),
    kinMemory: km,
    player: { state: { x: 40, y: 1.5, z: -120, yaw: 0, pitch: 0, eyeHeight: 1.65, view: 'first' } },
    camera: new THREE.PerspectiveCamera(60, 1.5, 0.1, 300),
    sound: {
      unlock() {},
      wood: () => soundCalls.push('wood'),
      waterCup: () => soundCalls.push('waterCup'),
      mortarThud: () => soundCalls.push('mortarThud'),
      low: () => soundCalls.push('low')
    },
    mysteries,
    doc: null
  });

  assert.equal(sa.getStats().drawCalls, 0, 'seasonal-activities must use 0 draw calls when idle');
  for (const [season, actId] of [['spring', 'silkworm'], ['summer', 'melon'], ['autumn', 'flail'], ['winter', 'manger']]) {
    curSeason = season;
    const res = sa.trigger();
    assert.equal(res?.id, actId);
    assert.equal(km.hasActivity(actId), true);
    assert.equal(sa.getStats().drawCalls, 1, 'active mote burst uses 1 instanced draw call');

    const t0 = sa.getStats().simTime;
    sa.update(0);
    assert.equal(sa.getStats().simTime, t0, 'seasonal-activities must strictly freeze at dt === 0');

    for (let i = 0; i < 70; i++) sa.update(0.05);
    assert.equal(sa.getStats().drawCalls, 0, 'seasonal-activities motes must hide cleanly after decay');
  }
  assert.deepEqual(soundCalls, ['wood', 'waterCup', 'mortarThud', 'low']);
  sa.dispose();
  assert.equal(sa.getStats().disposed, true);
}

console.log('check-round4-content-depth: OK');
