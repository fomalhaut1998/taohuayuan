// 四季农事小景轻互动（春采桑喂蚕 · 夏汲泉湃瓜 · 秋挥枷打谷 · 冬添草暖牛）
// 复用 seasonal-cycle.js 既有的四季静态风物模型，闲时 0 draw call，仅交互时起微粒与声响，绝不计数或加数值。
import * as THREE from 'three';
import { interactionAllowed, mysteryUiPaused, storyBusy } from './mysteries.js';

const TAU = Math.PI * 2;

const ACTIVITIES = Object.freeze({
  spring: {
    id: 'silkworm',
    name: '春蚕青桑箔',
    prompt: '添桑喂蚕 · 春蚕青桑箔',
    sound: 'wood',
    colors: ['#5F9248', '#89B866'],
    notes: [
      '轻撒一把带露新桑，竹箔里春蚕沙沙食叶，细听如一阵春雨落檐。',
      '桑叶青润、白茧初成，竹架边飘着淡淡草木甜香，一派春忙安闲。',
      '匀手铺开桑叶莫压着蚕身，日光穿过桑荫，在竹匾上落下细碎绿影。'
    ]
  },
  summer: {
    id: 'melon',
    name: '竹荫浸瓜桶',
    prompt: '汲泉湃瓜 · 竹荫浸瓜桶',
    sound: 'waterCup',
    colors: ['#7EC2B8', '#DCECE8'],
    notes: [
      '一瓢深井冷泉浇过青皮甜瓜，木桶清波微晃，竹荫下顿觉暑气全消。',
      '伸手轻按浸在井水里的圆瓜，指尖透骨清凉，耳畔竹风与蝉声相和。',
      '蒲扇轻摇、泉气润面，夏昼虽长，有此一桶冷瓜便足够消受半日闲。'
    ]
  },
  autumn: {
    id: 'flail',
    name: '秋场连枷谷垛',
    prompt: '挥枷打谷 · 秋场连枷谷垛',
    sound: 'mortarThud',
    colors: ['#DFB448', '#F2D27A'],
    notes: [
      '木连枷起落轻叩金穗，谷粒簌簌滚落晒场，满院皆是新粟焦香。',
      '借着秋晴轻打两下稻垛，细糠随风扬起金尘，沉甸甸的金粟摊了一坪。',
      '晒匾红柿映着金黄禾垛，连枷声声不疾不徐，一岁辛劳终得满仓安稳。'
    ]
  },
  winter: {
    id: 'manger',
    name: '冬栏饲草槽',
    prompt: '添草暖牛 · 冬栏饲草槽',
    sound: 'low',
    colors: ['#D4B974', '#EFE4C4'],
    notes: [
      '往木槽添满晒透的干稻草，暖栏里的青牯低哞一声，鼻息化作两缕白霜。',
      '把新草抖松铺进槽角，老牛缓缓垂首嚼刍，冬雪檐下自有一派温厚暖意。',
      '春耕出力、冬闲享暖，厚垫一层金黄干草，好教这头老青牯安稳过寒冬。'
    ]
  }
});

export function createSeasonalActivities(options = {}) {
  const {
    seasonalCycle = null,
    getPhenology = null,
    kinMemory = null,
    player = null,
    camera = null,
    sound = null,
    mysteries = null,
    doc = globalThis.document
  } = options;

  const group = new THREE.Group();
  group.name = 'seasonal-activities';

  const MOTE_COUNT = 14;
  const moteGeo = new THREE.OctahedronGeometry(0.052, 0);
  const moteMat = new THREE.MeshBasicMaterial({
    color: '#FFFFFF',
    transparent: true,
    opacity: 0.84,
    depthWrite: false
  });
  moteMat.userData.skyIgnore = true;
  const moteMesh = new THREE.InstancedMesh(moteGeo, moteMat, MOTE_COUNT);
  moteMesh.name = 'seasonal-activity-motes';
  moteMesh.frustumCulled = false;
  moteMesh.visible = false;
  moteMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(moteMesh);

  const motes = Array.from({ length: MOTE_COUNT }, () => ({
    active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 1.5
  }));
  const _dummy = new THREE.Object3D();
  const _tmpCol = new THREE.Color();

  let disposed = false;
  let simTime = 0;
  let cooldown = 0;
  let noteTimer = 0;
  let noteActive = false;
  let lastNoteText = '';
  let noteCursor = 0;
  let lastAction = null;
  let unregProvider = null;

  function currentSeason() {
    const ph = typeof getPhenology === 'function' ? getPhenology() : null;
    const id = ph?.currentId || ph?.getStats?.()?.phenologyId || seasonalCycle?.getStats?.()?.phenology || 'spring';
    return ACTIVITIES[id] ? id : 'spring';
  }

  function getActiveSite() {
    const season = currentSeason();
    const spec = ACTIVITIES[season];
    const anchors = seasonalCycle?.getVignetteAnchors?.();
    const pos = anchors?.[season] || null;
    if (!spec || !pos) return null;
    return { season, spec, pos };
  }

  function showNote(text, sec = 4.8) {
    lastNoteText = text;
    noteTimer = sec;
    noteActive = true;
    const el = doc?.getElementById?.('mystery-note');
    if (el) {
      el.textContent = text;
      el.classList?.add?.('show');
      el.setAttribute?.('aria-hidden', 'false');
    }
  }

  function hideNote() {
    if (!noteActive) return;
    noteActive = false;
    noteTimer = 0;
    const el = doc?.getElementById?.('mystery-note');
    if (el && el.textContent === lastNoteText) {
      el.classList?.remove?.('show');
      el.setAttribute?.('aria-hidden', 'true');
    }
  }

  function spawnMotes(pos, colors) {
    for (let i = 0; i < MOTE_COUNT; i++) {
      const ang = (i / MOTE_COUNT) * TAU;
      const m = motes[i];
      m.active = true;
      m.x = pos.x + Math.cos(ang) * (0.16 + (i % 3) * 0.14);
      m.y = pos.y + 0.55 + (i % 3) * 0.12;
      m.z = pos.z + Math.sin(ang) * (0.16 + (i % 3) * 0.14);
      m.vx = Math.cos(ang) * 0.22;
      m.vy = 0.36 + (i % 4) * 0.12;
      m.vz = Math.sin(ang) * 0.22;
      m.age = 0;
      m.life = 1.2 + (i % 3) * 0.35;
      moteMesh.setColorAt(i, _tmpCol.set(colors[i % colors.length]));
    }
    if (moteMesh.instanceColor) moteMesh.instanceColor.needsUpdate = true;
    moteMesh.visible = true;
  }

  function trigger(forceSeason = null) {
    if (disposed) return null;
    const season = forceSeason && ACTIVITIES[forceSeason] ? forceSeason : currentSeason();
    const spec = ACTIVITIES[season];
    const anchors = seasonalCycle?.getVignetteAnchors?.();
    const pos = anchors?.[season] || { x: 40, y: 1.5, z: -120 };
    cooldown = 2.2;
    spawnMotes(pos, spec.colors);
    try {
      sound?.unlock?.();
      if (typeof sound?.[spec.sound] === 'function') sound[spec.sound](pos.x, pos.z);
    } catch (_) {}
    const line = spec.notes[noteCursor % spec.notes.length];
    noteCursor += 1;
    kinMemory?.recordActivity?.(spec.id);
    showNote(line, 4.9);
    lastAction = { id: spec.id, season, name: spec.name, line };
    return lastAction;
  }

  function pickTarget(camArg, cfg) {
    if (disposed || cooldown > 0) return null;
    if (doc && (!interactionAllowed(null, doc) || storyBusy(doc))) return null;
    const ps = player?.state;
    const cam = camArg || camera;
    if (!ps || !cam || ps.aboardSkiff || ps.godFlight) return null;

    const site = getActiveSite();
    if (!site) return null;
    const { spec, pos, season } = site;
    const planar = Math.hypot(pos.x - ps.x, pos.z - ps.z);
    if (planar > 3.5) return null;

    const third = ps.view === 'third';
    const eyeX = third ? ps.x : cam.position.x;
    const eyeY = third ? ps.y + (ps.eyeHeight || 1.65) : cam.position.y;
    const eyeZ = third ? ps.z : cam.position.z;
    const cp = Math.cos(ps.pitch || 0);
    const fx = -Math.sin(ps.yaw || 0) * cp;
    const fy = Math.sin(ps.pitch || 0);
    const fz = -Math.cos(ps.yaw || 0) * cp;

    const ty = pos.y + 0.65;
    const dx = pos.x - eyeX;
    const dy = ty - eyeY;
    const dz = pos.z - eyeZ;
    const dist = Math.hypot(dx, dy, dz) || 1;
    const dot = (dx * fx + dy * fy + dz * fz) / dist;
    if (dot < 0.62) return null;

    return {
      kind: 'mystery',
      providerId: 'seasonal-activities',
      key: 'sa:' + spec.id,
      id: spec.id,
      season,
      name: spec.name,
      label: spec.name,
      prompt: spec.prompt,
      x: pos.x,
      y: ty,
      z: pos.z,
      dist,
      dot,
      score: dist * 0.9 + (1 - dot) * ((cfg?.alignBias ?? 1.2) * 2.1)
    };
  }

  function interact(target) {
    if (disposed || !target || target.providerId !== 'seasonal-activities') return null;
    return trigger(target.season);
  }

  function bind(nextMysteries = mysteries) {
    if (!nextMysteries) return;
    if (typeof nextMysteries.registerProvider === 'function') {
      unregProvider?.();
      unregProvider = nextMysteries.registerProvider({
        id: 'seasonal-activities',
        pickTarget,
        interact,
        hide: hideNote
      });
    }
  }
  if (mysteries) bind(mysteries);

  function update(dt) {
    if (disposed) return;
    if (doc && mysteryUiPaused(doc)) {
      hideNote();
      return;
    }
    if (!Number.isFinite(dt) || dt <= 0) return;
    const step = Math.min(0.05, dt);
    simTime += step;
    if (cooldown > 0) cooldown = Math.max(0, cooldown - step);
    if (noteActive) {
      if (doc && storyBusy(doc)) hideNote();
      else {
        noteTimer -= step;
        if (noteTimer <= 0) hideNote();
      }
    }
    if (moteMesh.visible) {
      let any = false;
      for (let i = 0; i < MOTE_COUNT; i++) {
        const m = motes[i];
        if (!m.active) {
          _dummy.position.set(0, -999, 0);
          _dummy.scale.setScalar(0.0001);
          _dummy.updateMatrix();
          moteMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        m.age += step;
        if (m.age >= m.life) {
          m.active = false;
          _dummy.position.set(0, -999, 0);
          _dummy.scale.setScalar(0.0001);
          _dummy.updateMatrix();
          moteMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        any = true;
        m.x += m.vx * step;
        m.y += m.vy * step;
        m.vy -= 0.28 * step;
        m.z += m.vz * step;
        const sc = Math.sin((m.age / m.life) * Math.PI);
        _dummy.position.set(m.x, m.y, m.z);
        _dummy.rotation.set(simTime * 2 + i, simTime + i, 0);
        _dummy.scale.setScalar(Math.max(0.01, sc));
        _dummy.updateMatrix();
        moteMesh.setMatrixAt(i, _dummy.matrix);
      }
      moteMesh.visible = any;
      if (any) moteMesh.instanceMatrix.needsUpdate = true;
    }
  }

  function getStats() {
    return {
      season: currentSeason(),
      drawCalls: moteMesh.visible ? 1 : 0,
      simTime: +simTime.toFixed(3),
      lastAction,
      disposed
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    hideNote();
    unregProvider?.();
    unregProvider = null;
    moteGeo.dispose();
    moteMat.dispose();
    group.removeFromParent();
  }

  return {
    group,
    bind,
    getActiveSite,
    trigger,
    pickTarget,
    interact,
    update,
    getStats,
    dispose
  };
}
