import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';

import { createMidgroundEnclosure } from '../src/world/midground-enclosure.js';
import {
  SCROLL_COMMISSIONS,
  evaluateCommission,
  evaluateAllCommissions,
  getEarnedCommissionSeals
} from '../src/systems/scroll-commissions.js';
import { createKinMemory, KIN_STORAGE_KEY } from '../src/systems/kin-memory.js';
import { createAct3Finale } from '../src/world/act3-finale.js';
import { createOpeningCurtain } from '../src/systems/opening-curtain.js';

const world = JSON.parse(readFileSync('src/data/world.json', 'utf8'));

// 1. 静态代码卫生与分包登记检查
{
  const runtimeFiles = [
    'src/world/midground-enclosure.js',
    'src/systems/scroll-commissions.js',
    'src/world/act3-finale.js',
    'src/systems/opening-curtain.js',
    'src/systems/sound.js'
  ];
  for (const rel of runtimeFiles) {
    const src = readFileSync(rel, 'utf8');
    assert.equal(src.includes('console.log('), false, `${rel} must not contain console.log(`);
  }
  const mainSrc = readFileSync('src/main.js', 'utf8');
  const loopIdx = mainSrc.indexOf('renderer.setAnimationLoop(');
  const debugIdx = mainSrc.indexOf('window.__APP__');
  const loopBody = mainSrc.slice(loopIdx, debugIdx);
  assert.equal(loopBody.includes('.getStats('), false, 'main.js animation loop must not call .getStats(');

  const viteSrc = readFileSync('vite.config.js', 'utf8');
  assert.ok(viteSrc.includes('midground-enclosure.js'), 'vite.config.js must map midground-enclosure.js');
  assert.ok(viteSrc.includes('scroll-commissions.js'), 'vite.config.js must map scroll-commissions.js');
}

// 2. 中景群山合围：单批次合批、有限顶点、安全围合半径、南山口鞍部豁口、四季染调与 dt===0 冻结
{
  const enc = createMidgroundEnclosure({ world });
  const stats = enc.getStats();
  assert.equal(stats.meshCount, 1, 'midground enclosure must be a single merged mesh (+1 draw call)');
  assert.ok(stats.triangles >= 500 && stats.triangles <= 4000, `triangle budget check: ${stats.triangles}`);

  const pos = enc.mesh.geometry.attributes.position;
  const col = enc.mesh.geometry.attributes.color;
  assert.ok(pos && col && pos.count === col.count && pos.count > 100);
  const [cx, cz] = stats.center;
  let minR = Infinity;
  let minY = Infinity;
  let maxNorthY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z), 'vertex must be finite');
    const r = Math.hypot(x - cx, z - cz);
    if (r < minR) minR = r;
    if (y < minY) minY = y;
    if (z > maxZ) maxZ = z;
    const ang = Math.atan2(z - cz, x - cx);
    if (Math.abs(ang + Math.PI * 0.5) < 0.25 && y > maxNorthY) maxNorthY = y;
  }
  assert.ok(minR > 175, `inner skirt must stay well clear of playable hollows (minR=${minR.toFixed(1)})`);
  assert.ok(maxZ <= -20, `midground enclosure must stay strictly north of exterior river/peach grove (maxZ=${maxZ.toFixed(1)})`);
  assert.ok(minY <= -8, `both slopes must anchor cleanly below ground for god-flight view (minY=${minY.toFixed(1)})`);
  assert.ok(maxNorthY >= 45, `northern mid-ground ridge must rise clearly behind village (maxNorthY=${maxNorthY.toFixed(1)})`);

  // 四季染色与 dt === 0 冻结
  const beforeHex = enc.mesh.material.color.getHex();
  enc.setPhenology('winter');
  enc.update(0, null);
  assert.equal(enc.mesh.material.color.getHex(), beforeHex, 'dt === 0 must strictly freeze seasonal color blend');
  for (let i = 0; i < 40; i++) enc.update(0.05, null);
  assert.notEqual(enc.mesh.material.color.getHex(), beforeHex, 'winter tint must converge smoothly');
  assert.equal(enc.getStats().season, 'winter');

  enc.dispose();
  assert.equal(enc.getStats().disposed, true);
}

// 3. 丹青画题雅集：6 题唯一性、意境判定、taohua.kin.v1 持久化与私印同步
{
  assert.equal(SCROLL_COMMISSIONS.length, 6, 'should define 6 curated commissions');
  const idSet = new Set(SCROLL_COMMISSIONS.map(c => c.id));
  const sealSet = new Set(SCROLL_COMMISSIONS.map(c => c.seal));
  assert.equal(idSet.size, 6, 'commission IDs must be unique');
  assert.equal(sealSet.size, 6, 'commission seals must be unique');
  for (const c of SCROLL_COMMISSIONS) {
    assert.ok(c.seal.length >= 2 && c.seal.length <= 4, `invalid seal length for ${c.id}`);
  }

  const springPeachMeta = {
    phenology: { id: 'spring' },
    skyInfo: { timeId: 'day', weatherId: 'clear' },
    region: '桃花林',
    sceneProfile: { detectedFeatures: ['桃花', '溪水'] }
  };
  const winterLankeMeta = {
    phenology: { id: 'winter' },
    skyInfo: { timeId: 'day', weatherId: 'snow' },
    region: '东皋观云亭',
    sceneProfile: { detectedFeatures: ['冬雪', '苍松'] }
  };
  const nightHearthMeta = {
    phenology: { id: 'autumn' },
    skyInfo: { timeId: 'night', weatherId: 'clear' },
    region: '桃源村',
    sceneProfile: { detectedFeatures: ['灯火', '村舍'] }
  };

  assert.equal(evaluateCommission(SCROLL_COMMISSIONS.find(c => c.id === 'paint-spring-peach'), springPeachMeta), true);
  assert.equal(evaluateCommission(SCROLL_COMMISSIONS.find(c => c.id === 'paint-winter-lanke'), springPeachMeta), false);
  assert.equal(evaluateCommission(SCROLL_COMMISSIONS.find(c => c.id === 'paint-winter-lanke'), winterLankeMeta), true);
  assert.equal(evaluateCommission(SCROLL_COMMISSIONS.find(c => c.id === 'paint-night-hearth'), nightHearthMeta), true);

  const memMap = new Map();
  const storage = {
    getItem: k => (memMap.has(k) ? memMap.get(k) : null),
    setItem: (k, v) => memMap.set(k, String(v)),
    removeItem: k => memMap.delete(k)
  };
  const km1 = createKinMemory({ storage });
  const r1 = km1.recordCommission('paint-spring-peach');
  assert.equal(r1.isFresh, true);
  assert.equal(km1.recordCommission('paint-spring-peach').isFresh, false);
  const km2 = createKinMemory({ storage });
  assert.equal(km2.hasCommission('paint-spring-peach'), true);
  assert.ok(storage.getItem(KIN_STORAGE_KEY)?.includes('paint-spring-peach'));

  const evaluated = evaluateAllCommissions(springPeachMeta, km2.getCompletedCommissions());
  assert.equal(evaluated.find(c => c.id === 'paint-spring-peach')?.completed, true);
  const earnedSeals = getEarnedCommissionSeals(km2.getCompletedCommissions());
  assert.equal(earnedSeals.length, 1);
  assert.equal(earnedSeals[0].seal, '桃溪清韵');
}

// 4. 分层四季声景底床：零新增振荡器、夏蝉/秋风/冬雪三床独立渐变、dt===0 严格冻结
{
  class Param {
    constructor(v = 0) { this.value = v; }
    setValueAtTime(v) { this.value = v; }
    setTargetAtTime(v) { this.value = v; }
    linearRampToValueAtTime(v) { this.value = v; }
    exponentialRampToValueAtTime(v) { this.value = v; }
  }
  class Node {
    constructor(kind) {
      this.kind = kind;
      this.gain = new Param(1);
      this.frequency = new Param(440);
      this.Q = new Param(1);
      this.pan = new Param(0);
      this.playbackRate = new Param(1);
    }
    connect(n) { return n; }
    disconnect() {}
    start() {}
    stop() {}
  }
  class Context {
    constructor() {
      this.currentTime = 0;
      this.state = 'running';
      this.sampleRate = 1000;
      this.nodes = [];
      this.destination = new Node('out');
    }
    node(k) { const n = new Node(k); this.nodes.push(n); return n; }
    createBufferSource() { return this.node('source'); }
    createGain() { return this.node('gain'); }
    createBiquadFilter() { return this.node('filter'); }
    createStereoPanner() { return this.node('pan'); }
    createConvolver() { return this.node('convolver'); }
    createOscillator() { return this.node('oscillator'); }
    createDynamicsCompressor() {
      const n = this.node('compressor');
      for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) n[k] = new Param();
      return n;
    }
    createAnalyser() {
      const n = this.node('analyser');
      n.getByteTimeDomainData = a => a.fill(128);
      n.getByteFrequencyData = a => a.fill(0);
      n.frequencyBinCount = 1024;
      return n;
    }
    createBuffer(c, l, r) { return { duration: l / r, length: l, numberOfChannels: c, getChannelData: () => new Float32Array(l) }; }
    resume() { return Promise.resolve(); }
    close() { return Promise.resolve(); }
  }

  const original = await readFile(new URL('../src/systems/sound.js', import.meta.url), 'utf8');
  const moduleSource = original
    .replace("import world from '../data/world.json';", 'const world={sound:{},terrain:{}};')
    .replace("import catalogue from '../data/audio-samples.json';", 'const catalogue={version:1,clips:[]};')
    .replace("'./sample-audio.js'", JSON.stringify(new URL('../src/systems/sample-audio.js', import.meta.url).href));
  const { createSound } = await import('data:text/javascript;base64,' + Buffer.from(moduleSource).toString('base64'));

  const oldWin = globalThis.window;
  globalThis.window = { AudioContext: Context };
  try {
    const sound = createSound({ audioCatalogue: { version: 1, clips: [] }, audioFetch: async () => ({ ok: false }) });
    assert.equal(sound.unlock(), true);
    assert.equal(sound.context.nodes.filter(n => n.kind === 'oscillator').length, 0, 'seasonal beds must not create oscillators');
    sound.setAmbience({ rain: 0, wind: 0.55, night: 0 });

    const drive = (season, snow = 0) => {
      for (let i = 0; i < 45; i++) {
        sound.context.currentTime += 0.05;
        sound.syncWorld(0.05, { phenology: season, rain: 0, snow, isNight: false, timeId: 'day' });
        sound.update(0.05, i * 0.05, null, { x: 30, y: 2, z: -120 }, false);
      }
      return sound.getStats().beds;
    };

    const bSummer = drive('summer', 0);
    assert.ok(bSummer.summerCicadaGain > 0.002, 'summer cicada bed must breathe in clear summer day');
    assert.ok(bSummer.autumnGrainGain < 0.0005 && bSummer.winterSnowWindGain < 0.0005, 'non-summer seasonal beds stay hushed in summer');

    const bAutumn = drive('autumn', 0);
    assert.ok(bAutumn.autumnGrainGain > 0.003, 'autumn grain breeze bed must breathe in autumn');
    assert.ok(bAutumn.summerCicadaGain < 0.0005, 'summer cicada bed fades out in autumn');

    const bWinter = drive('winter', 0.8);
    assert.ok(bWinter.winterSnowWindGain > 0.005, 'winter snow wind bed must breathe in winter');
    assert.ok(bWinter.autumnGrainGain < 0.0005, 'autumn bed fades out in winter');

    const countBeforeFreeze = sound.context.nodes.length;
    sound.update(0, 10, null, { x: 30, y: 2, z: -120 }, true);
    assert.equal(sound.context.nodes.length, countBeforeFreeze, 'frozen dt===0 schedules no nodes');
    sound.disposeSamples();

    // 4b. CC0 四季实录长循环底床：延迟挂载、无振荡器、无缝循环裁剪、程序底床自动避让、暂停静音、dispose 彻底释放
    const recClips = [
      { id: 'ambience-spring-01', category: 'ambience-spring', src: '/audio/round5/ambience-spring-01.mp3' },
      { id: 'ambience-summer-01', category: 'ambience-summer', src: '/audio/round5/ambience-summer-01.mp3' },
      { id: 'ambience-autumn-01', category: 'ambience-autumn', src: '/audio/round5/ambience-autumn-01.mp3' },
      { id: 'ambience-winter-01', category: 'ambience-winter', src: '/audio/round5/ambience-winter-01.mp3' }
    ];
    Context.prototype.decodeAudioData = async function () {
      return { duration: 16.0, length: 16000, numberOfChannels: 1 };
    };
    const recSound = createSound({
      audioCatalogue: { version: 1, clips: recClips },
      audioFetch: async () => ({ ok: true, arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer })
    });
    assert.equal(recSound.unlock(), true);
    for (let i = 0; i < 40; i++) await Promise.resolve();
    recSound.setAmbience({ rain: 0, wind: 0.55, night: 0 });
    const driveRec = (season, snow = 0) => {
      for (let i = 0; i < 65; i++) {
        recSound.context.currentTime += 0.05;
        recSound.syncWorld(0.05, { phenology: season, rain: 0, snow, isNight: false, timeId: 'day' });
        recSound.update(0.05, i * 0.05, null, { x: 30, y: 2, z: -120 }, false);
      }
      return recSound.getStats().beds;
    };
    const rSpring = driveRec('spring', 0);
    assert.deepEqual(rSpring.recordedSeasonalActive, { spring: true, summer: true, autumn: true, winter: true });
    assert.equal(recSound.context.nodes.filter(n => n.kind === 'oscillator').length, 0, 'recorded seasonal beds must create zero oscillators');
    const recLoops = recSound.context.nodes.filter(n => n.kind === 'source' && n.loop && n.loopEnd > 10);
    assert.equal(recLoops.length, 4, 'exactly 4 recorded seasonal loop sources attached');
    for (const loopSrc of recLoops) {
      assert.equal(loopSrc.loopStart, 0.06, 'MP3 encoder padding trimmed at loopStart');
      assert.ok(Math.abs(loopSrc.loopEnd - 15.94) < 1e-6, 'MP3 encoder padding trimmed at loopEnd');
    }
    assert.ok(rSpring.recordedSpringGain > 0.05, 'spring recorded birdsong bed active in spring');
    assert.ok(rSpring.recordedSummerGain < 0.0005 && rSpring.recordedAutumnGain < 0.0005 && rSpring.recordedWinterGain < 0.0005);

    const rSummer = driveRec('summer', 0);
    assert.ok(rSummer.recordedSummerGain > 0.04, 'summer recorded cicada bed active in summer');
    assert.ok(rSummer.recordedSpringGain < 0.0005, 'spring recorded bed fades out in summer');
    assert.ok(rSummer.summerCicadaGain < bSummer.summerCicadaGain * 0.35, 'procedural summer cicada ducks when recorded loop is active');

    const rAutumn = driveRec('autumn', 0);
    assert.ok(rAutumn.recordedAutumnGain > 0.04, 'autumn recorded foliage-wind bed active in autumn');
    assert.ok(rAutumn.autumnGrainGain < bAutumn.autumnGrainGain * 0.35, 'procedural autumn grain ducks when recorded loop is active');

    const rWinter = driveRec('winter', 0.8);
    assert.ok(rWinter.recordedWinterGain > 0.04, 'winter recorded cold-wind bed active in winter');
    assert.ok(rWinter.winterSnowWindGain < bWinter.winterSnowWindGain * 0.4, 'procedural winter bed ducks when recorded loop is active');

    const recNodesBeforeFreeze = recSound.context.nodes.length;
    recSound.update(0, 20, null, { x: 30, y: 2, z: -120 }, true);
    assert.equal(recSound.context.nodes.length, recNodesBeforeFreeze, 'frozen frame allocates zero nodes with recorded beds');
    assert.equal(recSound.getStats().beds.recordedWinterGain, 0, 'paused/frozen frame silences recorded seasonal beds');
    recSound.disposeSamples();
    assert.deepEqual(recSound.getStats().beds.recordedSeasonalActive, { spring: false, summer: false, autumn: false, winter: false });
  } finally {
    globalThis.window = oldWin;
  }
}

// 5. 第三幕四季终章变体 + 墨幕朱印展示检查
{
  const nodes = new Map();
  function makeMockEl(id) {
    const k = String(id).replace(/^#/, '');
    if (!nodes.has(k)) {
      const classes = new Set();
      const children = [];
      nodes.set(k, {
        id: k,
        textContent: '',
        hidden: false,
        title: '',
        className: '',
        style: {},
        dataset: {},
        children,
        classList: {
          add: (...c) => c.forEach(x => classes.add(x)),
          remove: (...c) => c.forEach(x => classes.delete(x)),
          contains: c => classes.has(c)
        },
        appendChild(ch) { children.push(ch); return ch; },
        replaceChildren(...args) { children.length = 0; children.push(...args); },
        setAttribute() {},
        addEventListener() {},
        removeEventListener() {},
        querySelector: sel => makeMockEl(sel),
        querySelectorAll: () => []
      });
    }
    return nodes.get(k);
  }
  const oldDoc = globalThis.document;
  const oldWin = globalThis.window;
  globalThis.document = {
    getElementById: makeMockEl,
    createElement: tag => {
      const el = { tagName: tag.toUpperCase(), className: '', textContent: '', title: '', children: [], appendChild(c) { this.children.push(c); } };
      return el;
    },
    addEventListener() {},
    removeEventListener() {},
    body: { classList: { add() {}, remove() {}, contains: () => false } }
  };
  globalThis.window = {
    location: { search: '' },
    addEventListener() {},
    removeEventListener() {},
    setTimeout: fn => { fn(); return 1; },
    clearTimeout() {}
  };
  try {
    const veil = makeMockEl('veil');
    const curtain = createOpeningCurtain({ veilEl: veil });
    let curSeason = 'winter';
    const act3 = createAct3Finale({ world });
    act3.bind({
      doc: globalThis.document,
      openingCurtain: curtain,
      getPhenology: () => ({ currentId: curSeason }),
      getEarnedSeals: () => [
        { questId: 'fest-qingming', seal: '清明插柳', title: '清明节令印' },
        { questId: 'paint-winter-lanke', seal: '雪岭烂柯', title: '冬雪幽岭画题' }
      ]
    });
    act3.advanceToStage('epilogue', { reposition: false });
    assert.equal(act3.getState().season, 'winter');
    assert.equal(veil.dataset.season, 'winter');
    assert.ok(makeMockEl('#epilogue-season-tag').textContent.includes('冬雪封津'));
    assert.ok(makeMockEl('.ink-epilogue-plain').textContent.includes('大雪锁口'));
    assert.equal(makeMockEl('#epilogue-seals').hidden, false);
    assert.equal(makeMockEl('#epilogue-seals').children.length, 3, 'label + 2 earned seal chips');

    // 空印记时自动隐藏朱印栏
    curtain.showEpilogue({ season: 'spring', seals: [] });
    assert.equal(makeMockEl('#epilogue-seals').hidden, true);
    assert.ok(makeMockEl('.ink-epilogue-plain').textContent.includes('桃花深谷'));

    act3.dispose();
    curtain.dispose();
  } finally {
    globalThis.document = oldDoc;
    globalThis.window = oldWin;
  }
}

console.log('check-round5-finale-polish: OK');
