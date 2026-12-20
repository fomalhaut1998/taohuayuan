// 乡邻活态存在感与行踪见证系统（纯离线、零分配热路径、严格遵守 dt=0 冻结与无打扰红线）：
// 1. 熟人擦肩主动招呼：记住过你的村人会在路过时提前转头颔首，并在轻量宣纸微语条中随天气/时辰/旧谊/风声寒暄；
// 2. 邻里闲话旁听：行经聚谈村人附近时偶可听见两句当下物候、生灵或村中关于客人的闲话；
// 3. 自动行踪入记忆：漫游抵达山野地标、泛舟、推门避雨围炉、近观时令生灵时自动写入村落记忆总线，令邻里自然口耳相传。
import mapExpansion from '../data/map-expansion.json' with { type: 'json' };
import villageRoutesCfg from '../data/village-routes.json' with { type: 'json' };
import { isModalBusy } from './modal-state.js';

const SEASON_LABELS = {
  spring: '春深',
  summer: '夏初',
  autumn: '秋熟',
  winter: '冬寂'
};

const SEASON_ANIMAL_CHAT = {
  spring: ['桃枝上黄鹂叫得清亮', '美池里一对鸳鸯正并肩戏水', '巷口花丛粉蝶纷飞'],
  summer: ['池塘那边翠鸟一掠而过', '荷畔青蛙傍晚叫得热闹', '水岸上碧翼豆娘点水真好看'],
  autumn: ['金粟田埂上常有长尾山雉踱步', '西畴栗树下松鼠抱果直窜', '霜枫枝头落了好些羽冠秋雀'],
  winter: ['竹畔雪地里有长耳白兔踏雪', '西岭松坡上有人撞见雪岭赤狐', '寒枝喜鹊一早便在檐头报晴']
};

const SURNAMES = ['田', '周', '苏', '柳', '沈', '陆', '季', '辛', '陶', '徐', '范', '程', '蔡', '贺'];
const APPEL_ELDER = ['老丈', '阿翁', '长者', '阿伯'];
const APPEL_WOMAN = ['阿婶', '大嫂', '阿婆', '阿姑'];
const APPEL_MAN = ['三哥', '大叔', '阿兄', '老哥'];
const APPEL_CHILD = ['小哥儿', '阿毛', '丫头', '小娃'];

function hashKey(str = '') {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function quickCalled(key, role = 'villager') {
  const h = hashKey(String(key || 'villager'));
  const surname = SURNAMES[h % SURNAMES.length];
  const r = String(role || 'villager');
  if (r.startsWith('child')) return surname + '家' + APPEL_CHILD[(h >>> 3) % APPEL_CHILD.length];
  if (r === 'washer' || r === 'weaver' || r === 'basket' || r === 'well_drawer' || r === 'tea_picker') {
    return surname + APPEL_WOMAN[(h >>> 3) % APPEL_WOMAN.length];
  }
  if (r.includes('elder') || r === 'beekeeper' || r === 'bamboo_artisan' || r === 'carpenter' || r === 'herbalist') {
    return surname + APPEL_ELDER[(h >>> 3) % APPEL_ELDER.length];
  }
  return surname + APPEL_MAN[(h >>> 3) % APPEL_MAN.length];
}

export function createNpcPresence(options = {}) {
  const {
    kinMemory,
    people = null,
    communityLife = null,
    houseInteriors = null,
    sky = null,
    getPhenology = null,
    getWorldClock = null,
    sound = null,
    doc = typeof document !== 'undefined' ? document : null
  } = options;

  const regions = (mapExpansion.regions || []).map((r) => ({
    name: r.name,
    x: r.x,
    z: r.z,
    rSq: (r.r || 18) * (r.r || 18)
  }));
  // Include new complex routes as named places villagers notice
  const alleyCheckpoints = (villageRoutesCfg.routes || []).slice(0, 6).map((r) => {
    const mid = r.points[Math.floor(r.points.length * 0.5)] || [12, -116];
    return { name: r.name, x: mid[0], z: mid[1], rSq: 100 };
  });

  let whisperEl = null;
  let whisperWhoEl = null;
  let whisperTextEl = null;
  let whisperTimer = 0;
  let whisperVisible = false;
  let globalCooldown = 7.5;
  let witnessAccum = 0;
  let presenceAccum = 0;
  let simTime = 0;
  let lastSeasonSeen = 'spring';
  let recordedBoating = false;
  let lastIndoorHouse = '';
  let ambientCount = 0;
  let gossipOverheardCount = 0;
  let lastWhisper = null;
  let disposed = false;

  const localCool = new Map();

  function ensureDom() {
    if (whisperEl || !doc?.body?.appendChild || !doc.createElement) return;
    const box = doc.createElement('div');
    box.id = 'ambient-whisper';
    box.className = 'ambient-whisper';
    box.setAttribute?.('aria-live', 'polite');
    box.setAttribute?.('aria-atomic', 'true');
    const who = doc.createElement('span');
    who.className = 'ambient-whisper__who';
    const text = doc.createElement('span');
    text.className = 'ambient-whisper__text';
    box.appendChild(who);
    box.appendChild(text);
    (doc.getElementById?.('hud-captions') || doc.body).appendChild(box);
    whisperEl = box;
    whisperWhoEl = who;
    whisperTextEl = text;
  }

  function hideWhisper() {
    whisperTimer = 0;
    if (whisperVisible && whisperEl) {
      whisperEl.classList?.remove?.('show');
    }
    whisperVisible = false;
  }

  function showWhisper(who, line, duration = 4.6) {
    ensureDom();
    lastWhisper = { who, line, at: simTime };
    ambientCount += 1;
    whisperTimer = duration;
    if (whisperWhoEl) whisperWhoEl.textContent = who;
    if (whisperTextEl) whisperTextEl.textContent = line;
    if (whisperEl) whisperEl.classList?.add?.('show');
    whisperVisible = true;
  }

  function currentContext() {
    const ph = typeof getPhenology === 'function' ? getPhenology() : null;
    const season = ph?.currentId || 'spring';
    const clk = typeof getWorldClock === 'function' ? getWorldClock()?.getState?.() : null;
    const solarTerm = clk?.solarTerm || '';
    const timeId = sky?.timeId || 'day';
    const rain = Number(sky?.rainIntensity ?? 0);
    const snow = Number(sky?.snowIntensity ?? 0);
    const weatherId = snow > 0.25 ? 'snow' : (rain > 0.28 ? 'rain' : (sky?.weatherId || 'clear'));
    return { season, solarTerm, timeId, rain, snow, weatherId };
  }

  function witnessWorld(playerState, ctx) {
    if (!kinMemory || !playerState) return;
    const px = playerState.x;
    const pz = playerState.z;
    if (!Number.isFinite(px) || !Number.isFinite(pz)) return;

    if (ctx.season !== lastSeasonSeen) {
      lastSeasonSeen = ctx.season;
    }

    // 1. Boating milestone
    if (playerState.aboardSkiff && !recordedBoating) {
      recordedBoating = true;
      kinMemory.recordWorldEvent({
        id: 'act:boating',
        kind: 'boating',
        detail: '武陵溪上撑篙泛舟',
        season: ctx.season,
        term: ctx.solarTerm,
        timeId: ctx.timeId
      });
    }

    // 2. Indoor hearth shelter visit with villagers
    const indoor = houseInteriors?.getIndoorState?.(playerState);
    if (indoor?.inside && indoor.houseName && indoor.houseName !== lastIndoorHouse) {
      lastIndoorHouse = indoor.houseName;
      if (ctx.rain > 0.25 || ctx.snow > 0.22 || ctx.timeId === 'night') {
        kinMemory.recordWorldEvent({
          id: `shelter:${indoor.houseName}`,
          kind: 'shelter',
          region: indoor.houseName,
          detail: `在${indoor.houseName}炉畔避${ctx.snow > 0.22 ? '雪' : (ctx.rain > 0.25 ? '雨' : '夜')}`,
          season: ctx.season,
          term: ctx.solarTerm,
          timeId: ctx.timeId
        });
      }
    } else if (!indoor?.inside) {
      lastIndoorHouse = '';
    }

    // 3. Scenic regions & new village alleys
    for (let i = 0; i < regions.length; i++) {
      const r = regions[i];
      const dx = px - r.x;
      const dz = pz - r.z;
      if (dx * dx + dz * dz <= r.rSq) {
        kinMemory.recordRegionVisit(r.name, ctx);
        return;
      }
    }
    for (let i = 0; i < alleyCheckpoints.length; i++) {
      const a = alleyCheckpoints[i];
      const dx = px - a.x;
      const dz = pz - a.z;
      if (dx * dx + dz * dz <= a.rSq) {
        kinMemory.recordRegionVisit(a.name, ctx);
        return;
      }
    }
  }

  function composePassingLine(key, called, role, ctx, isTalkPair = false) {
    const rec = kinMemory?.getKin?.(key) || null;
    const bond = kinMemory?.getBondTier?.(key) || { id: 'stranger', label: '初逢' };
    const gossip = kinMemory?.getUnsharedGossipFor?.(key, { season: ctx.season }) || null;
    const animalHints = SEASON_ANIMAL_CHAT[ctx.season] || SEASON_ANIMAL_CHAT.spring;
    const h = hashKey(`${key}:${ctx.season}:${Math.floor(simTime / 45)}`);
    const animalHint = animalHints[h % animalHints.length];

    if (isTalkPair) {
      gossipOverheardCount += 1;
      if (gossip && gossip.kind === 'visit' && gossip.region) {
        return {
          who: `${called}与邻人闲话`,
          line: `「方才听说武陵来的那位客人去过${gossip.region}哩，难得有这份闲情……」`
        };
      }
      if (gossip && gossip.kind === 'animal' && gossip.detail) {
        return {
          who: `${called}与邻人闲话`,
          line: `「听人说客人竟在近处瞧见了${gossip.detail}，这${SEASON_LABELS[ctx.season]}里生灵最是灵动！」`
        };
      }
      if (ctx.snow > 0.22) {
        return {
          who: `${called}与邻人闲话`,
          line: `「雪下得真密，咱们趁早添些松柴，听说${animalHint}呢。」`
        };
      }
      return {
        who: `${called}与邻人闲话`,
        line: `「眼下正是${SEASON_LABELS[ctx.season]}光景，${animalHint}，晚些顺着西厢曲巷去看看。」`
      };
    }

    // 1. Cross-season warm recognition for someone you already know
    if (rec && rec.visits > 0 && rec.lastSeason && rec.lastSeason !== ctx.season) {
      return {
        who: `${called}含笑招呼`,
        line: `「咦，打从${SEASON_LABELS[rec.lastSeason]}别过，如今已是${SEASON_LABELS[ctx.season]}啦！快过来叙叙旧。」`
      };
    }

    // 2. Village word-of-mouth gossip for familiar neighbors
    if (rec && rec.visits > 0 && gossip) {
      if (gossip.kind === 'animal' && gossip.detail) {
        if (/猫|狸/.test(gossip.detail)) {
          return {
            who: `${called}眉眼弯笑`,
            line: `「听说檐下那只${gossip.detail}冲你直呼噜？那家伙平日最挑人了，偏偏跟你投缘！」`
          };
        }
        return {
          who: `${called}抬眼笑道`,
          line: `「听说你方才瞧见了${gossip.detail}？${SEASON_LABELS[ctx.season]}里见着可真是有缘！」`
        };
      }
      if (gossip.kind === 'visit' && gossip.region) {
        return {
          who: `${called}微笑颔首`,
          line: `「刚听邻家说起你去过${gossip.region}，那一带山风清净得很罢？」`
        };
      }
      if (gossip.kind === 'guqin') {
        return {
          who: `${called}侧耳含笑`,
          line: `「方才林间那阵七弦琴韵，果然是客人雅兴所弹！」`
        };
      }
    }

    // 3. Familiar / Old friend warm daily greeting
    if (bond.id === 'old_friend' || bond.id === 'confidant') {
      if (ctx.rain > 0.28 || ctx.snow > 0.22) {
        return {
          who: `${called}招手相迎`,
          line: `「故人又来啦！外头${ctx.snow > 0.22 ? '风雪' : '细雨'}正紧，快进檐下歇歇脚。」`
        };
      }
      if (ctx.timeId === 'night') {
        return {
          who: `${called}轻声寒暄`,
          line: `「夜静露深，见你走过才放心——若乏了只管推门进来烤烤火。」`
        };
      }
      return {
        who: `${called}熟络笑道`,
        line: `「又来村里慢逛啦？今日${animalHint}，正好顺路一观！」`
      };
    }

    if (bond.id === 'familiar' || bond.id === 'acquaintance') {
      if (rec?.gifted?.length) {
        const gWord = rec.gifted[rec.gifted.length - 1] === 'bamboo' ? '春笋' : '流萤';
        return {
          who: `${called}含笑致意`,
          line: `「客人安好！上回你赠的${gWord}，家里大伙至今还念着哩。」`
        };
      }
      return {
        who: `${called}停步点头`,
        line: `「又逢着客人了！${ctx.timeId === 'dusk' ? '暮色将合，各家炊烟都起了。' : `如今${animalHint}，很值得细看。`}`
      };
    }

    // 4. First-time passing remark (subtle, sparse)
    if (role && role.startsWith('child')) {
      return {
        who: `${called}好奇张望`,
        line: `「咦，山外来的客人！村里西边还有新通的曲巷呢！」`
      };
    }
    return {
      who: `${called}微微笑意`,
      line: `「远客一路辛苦，村里巷陌相通，且随意慢慢逛着。」`
    };
  }

  function checkNearbyVillagers(playerState, ctx) {
    if (globalCooldown > 0 || !playerState) return;
    if (playerState.godFlight || playerState.aboardSkiff) return;
    if (doc?.body?.classList?.contains?.('talk-open') || doc?.body?.classList?.contains?.('ui-hidden')) return;
    if (isModalBusy(doc)) return;

    const px = playerState.x;
    const pz = playerState.z;
    if (!Number.isFinite(px) || !Number.isFinite(pz)) return;

    let best = null;
    let bestScore = Infinity;

    if (people?.group?.visible !== false && Array.isArray(people?.list)) {
      for (let i = 0; i < people.list.length; i++) {
        const p = people.list[i];
        if (!p || p.indoorStage === 'inside') continue;
        const d = Math.hypot(p.x - px, p.z - pz);
        const key = 'p' + i;
        const rec = kinMemory?.getKin?.(key);
        const isKnown = Boolean(rec && rec.visits > 0);
        const radius = p.mode === 'talk' ? 7.2 : (isKnown ? 6.2 : 4.2);
        if (d > radius || d < 1.1) continue;
        const lastAt = localCool.get(key) ?? -999;
        if (simTime - lastAt < 75) continue;
        // Prefer known villagers & talking pairs over strangers
        const score = d - (isKnown ? 2.4 : 0) - (p.mode === 'talk' ? 1.2 : 0);
        if (score < bestScore) {
          bestScore = score;
          best = { source: 'person', index: i, ref: p, key, role: p.role || 'villager', isTalkPair: p.mode === 'talk' && !isKnown };
        }
      }
    }

    const commList = communityLife?.getInteractables?.() || [];
    for (let i = 0; i < commList.length; i++) {
      const c = commList[i];
      if (!c || c.active === false) continue;
      const d = Math.hypot(c.x - px, c.z - pz);
      const rec = kinMemory?.getKin?.(c.key);
      const isKnown = Boolean(rec && rec.visits > 0);
      if (d > (isKnown ? 6.0 : 4.0) || d < 1.1) continue;
      const lastAt = localCool.get(c.key) ?? -999;
      if (simTime - lastAt < 75) continue;
      const score = d - (isKnown ? 2.2 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = { source: 'community', index: i, ref: c, key: c.key, role: c.role || 'villager', isTalkPair: false };
      }
    }

    if (!best) return;

    const called = kinMemory?.getKin?.(best.key)?.called || quickCalled(best.key, best.role);
    const { who, line } = composePassingLine(best.key, called, best.role, ctx, best.isTalkPair);

    localCool.set(best.key, simTime);
    kinMemory?.markAmbientGreet?.(best.key, Date.now());
    globalCooldown = 20.0;

    // Gentle physical turn/nod toward the visitor (only if not busy sheltering or sleeping)
    if (!best.isTalkPair) {
      if (best.source === 'person') {
        people?.greet?.(best.index, px, pz, 2.2);
      } else {
        communityLife?.greet?.(best.ref.id, px, pz, 2.2);
      }
      try { sound?.voice?.(best.role, best.ref.x, best.ref.z); } catch (_) {}
    }

    showWhisper(who, line, 4.8);
  }

  function update(dt, playerState) {
    if (disposed || !Number.isFinite(dt) || dt <= 0) return;
    if (doc?.body?.classList?.contains?.('talk-open') || doc?.body?.classList?.contains?.('ui-hidden') || isModalBusy(doc)) {
      if (whisperVisible) hideWhisper();
      return;
    }

    const step = Math.min(dt, 0.05);
    simTime += step;

    if (whisperVisible) {
      whisperTimer -= step;
      if (whisperTimer <= 0) hideWhisper();
    }
    if (globalCooldown > 0) {
      globalCooldown = Math.max(0, globalCooldown - step);
    }

    witnessAccum += step;
    presenceAccum += step;

    if (witnessAccum >= 1.1) {
      witnessAccum = 0;
      witnessWorld(playerState, currentContext());
    }
    if (presenceAccum >= 0.65) {
      presenceAccum = 0;
      // 有人读文或看卷时先不招呼，等空档重新核对距离，再记入乡邻记忆。
      if (doc?.body?.classList?.contains?.('hud-reading') || doc?.body?.classList?.contains?.('cruise-active') ||
          doc?.querySelector?.('#verse .show, #mystery-note.show, #entry-welcome-guide.show, #onboarding-toast.show')) return;
      checkNearbyVillagers(playerState, currentContext());
    }
  }

  function recordGuqinPlayed() {
    if (!kinMemory) return;
    const ctx = currentContext();
    kinMemory.recordPlayerTrait('nature', 2);
    kinMemory.recordWorldEvent({
      id: 'act:guqin',
      kind: 'guqin',
      detail: '抚七弦素琴',
      season: ctx.season,
      term: ctx.solarTerm,
      timeId: ctx.timeId
    });
  }

  function recordAnimalObserved(info) {
    if (!kinMemory || !info?.name) return;
    const ctx = currentContext();
    kinMemory.recordAnimalSighting(info.speciesId || info.id || info.name, info.name, ctx);
  }

  function getStats() {
    return {
      simTime,
      ambientCount,
      gossipOverheardCount,
      whisperVisible,
      lastWhisper,
      globalCooldown
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    hideWhisper();
    whisperEl?.remove?.();
    whisperEl = null;
    whisperWhoEl = null;
    whisperTextEl = null;
    localCool.clear();
  }

  return {
    update,
    hideWhisper,
    recordGuqinPlayed,
    recordAnimalObserved,
    getStats,
    dispose
  };
}
