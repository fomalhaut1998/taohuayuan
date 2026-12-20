// 乡邻旧谊与深度记忆持久化（taohua.kin.v1，完全向后兼容）：
// 记录与每位乡民的初见节气、交情层次、具体往事（episodes）、聊过话题、赠物、对客人的印象，
// 以及全村口耳相传的近闻（villageEvents）与游人行迹画像（playerProfile）；支持无痕模式静默降级。

export const KIN_STORAGE_KEY = 'taohua.kin.v1';
const MAX_KIN_ENTRIES = 120;
const MAX_TOPICS_PER_KIN = 16;
const MAX_EPISODES_PER_KIN = 8;
const MAX_SHARED_GOSSIP_PER_KIN = 24;
const MAX_IMPRESSIONS_PER_KIN = 6;
const MAX_VILLAGE_EVENTS = 28;
const MAX_VISITED_REGIONS = 24;
const MAX_SPOTTED_ANIMALS = 16;

export const BOND_TIERS = Object.freeze([
  { id: 'stranger', min: 0, label: '初逢', honorific: '远客' },
  { id: 'acquaintance', min: 8, label: '面熟', honorific: '客人' },
  { id: 'familiar', min: 22, label: '熟客', honorific: '常客' },
  { id: 'old_friend', min: 42, label: '旧友', honorific: '故人' },
  { id: 'confidant', min: 68, label: '知音', honorific: '知己' }
]);

const TRAIT_PROFILES = Object.freeze({
  history: { label: '好问古事的雅客', phrase: '爱寻先世避秦旧事' },
  craft: { label: '通晓农桑巧艺的行家', phrase: '极赏村中耕织木竹手艺' },
  nature: { label: '喜游山水的清客', phrase: '最爱观花听泉、识草木生灵' },
  warmth: { label: '热心敦厚的邻家常客', phrase: '常与乡邻叙旧解忧' },
  wander: { label: '足迹遍及四山的游人', phrase: '惯走曲巷山径、探遍深坳' }
});

function safeTrim(str, maxLen = 24) {
  return typeof str === 'string' ? str.trim().slice(0, maxLen) : '';
}

function sanitizeArray(arr, maxItems = 12, maxLen = 24) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  const seen = new Set();
  for (let i = 0; i < arr.length && out.length < maxItems; i++) {
    const s = safeTrim(arr[i], maxLen);
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  return out;
}

function sanitizeEpisodes(arr) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (let i = 0; i < arr.length && out.length < MAX_EPISODES_PER_KIN; i++) {
    const e = arr[i];
    if (!e || typeof e !== 'object') continue;
    const kind = safeTrim(e.kind, 24);
    if (!kind) continue;
    out.push({
      kind,
      term: safeTrim(e.term, 8),
      season: safeTrim(e.season, 12),
      timeId: safeTrim(e.timeId, 10),
      weatherId: safeTrim(e.weatherId, 10),
      detail: safeTrim(e.detail, 42),
      at: Number.isFinite(e.at) ? e.at : 0
    });
  }
  return out;
}

function sanitizeVillageEvents(arr) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  const seen = new Set();
  for (let i = 0; i < arr.length && out.length < MAX_VILLAGE_EVENTS; i++) {
    const e = arr[i];
    if (!e || typeof e !== 'object') continue;
    const id = safeTrim(e.id, 48);
    const kind = safeTrim(e.kind, 24);
    if (!id || !kind || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      kind,
      actorKey: safeTrim(e.actorKey, 48),
      actorName: safeTrim(e.actorName, 24),
      region: safeTrim(e.region, 28),
      detail: safeTrim(e.detail, 48),
      season: safeTrim(e.season, 12),
      term: safeTrim(e.term, 8),
      timeId: safeTrim(e.timeId, 10),
      at: Number.isFinite(e.at) ? e.at : 0
    });
  }
  return out;
}

function makeEmptyKinRecord(term = '', sea = '') {
  return {
    visits: 0,
    firstTerm: term,
    lastTerm: term,
    lastSeason: sea,
    lastTimeId: '',
    lastWeatherId: '',
    lastLocation: '',
    called: '',
    lastTopic: null,
    topics: [],
    gifted: [],
    affinity: 0,
    deepStage: 0,
    episodes: [],
    sharedGossip: [],
    impressions: [],
    lastTalkMs: 0,
    lastAmbientMs: 0
  };
}

function makeEmptyProfile() {
  return {
    traits: { history: 0, craft: 0, nature: 0, warmth: 0, wander: 0 },
    visitedRegions: [],
    spottedAnimals: [],
    lastRegion: '',
    lastAnimal: ''
  };
}

export function bondTierForAffinity(affinity = 0) {
  const val = Number.isFinite(affinity) ? affinity : 0;
  let picked = BOND_TIERS[0];
  for (let i = 0; i < BOND_TIERS.length; i++) {
    if (val >= BOND_TIERS[i].min) picked = BOND_TIERS[i];
  }
  return picked;
}

export function createKinMemory(options = {}) {
  const {
    storage = null,
    storageKey = KIN_STORAGE_KEY
  } = options;

  let data = {
    version: 1,
    kin: Object.create(null),
    festivals: Object.create(null),
    activities: Object.create(null),
    commissions: Object.create(null),
    villageEvents: [],
    playerProfile: makeEmptyProfile()
  };
  let storageOK = true;

  function load() {
    if (!storage?.getItem) return;
    try {
      const raw = JSON.parse(storage.getItem(storageKey) || 'null');
      if (!raw || typeof raw !== 'object') return;
      if (raw.kin && typeof raw.kin === 'object') {
        const keys = Object.keys(raw.kin).slice(0, MAX_KIN_ENTRIES);
        for (let i = 0; i < keys.length; i++) {
          const k = safeTrim(keys[i], 48);
          const v = raw.kin[keys[i]];
          if (!k || !v || typeof v !== 'object') continue;
          const visits = Number.isFinite(v.visits) ? Math.max(0, Math.min(999, Math.floor(v.visits))) : 0;
          const gifted = sanitizeArray(v.gifted, 8, 16);
          const inferredAffinity = Math.min(100, visits * 7 + gifted.length * 14);
          const affinity = Number.isFinite(v.affinity)
            ? Math.max(0, Math.min(100, Math.floor(v.affinity)))
            : inferredAffinity;
          data.kin[k] = {
            visits,
            firstTerm: safeTrim(v.firstTerm, 8),
            lastTerm: safeTrim(v.lastTerm, 8),
            lastSeason: safeTrim(v.lastSeason, 12),
            lastTimeId: safeTrim(v.lastTimeId, 10),
            lastWeatherId: safeTrim(v.lastWeatherId, 10),
            lastLocation: safeTrim(v.lastLocation, 24),
            called: safeTrim(v.called, 24),
            lastTopic: safeTrim(v.lastTopic, 24) || null,
            topics: sanitizeArray(v.topics, MAX_TOPICS_PER_KIN, 24),
            gifted,
            affinity,
            deepStage: Number.isFinite(v.deepStage) ? Math.max(0, Math.min(4, Math.floor(v.deepStage))) : 0,
            episodes: sanitizeEpisodes(v.episodes),
            sharedGossip: sanitizeArray(v.sharedGossip, MAX_SHARED_GOSSIP_PER_KIN, 48),
            impressions: sanitizeArray(v.impressions, MAX_IMPRESSIONS_PER_KIN, 24),
            lastTalkMs: Number.isFinite(v.lastTalkMs) ? v.lastTalkMs : 0,
            lastAmbientMs: Number.isFinite(v.lastAmbientMs) ? v.lastAmbientMs : 0
          };
        }
      }
      if (raw.festivals && typeof raw.festivals === 'object') {
        for (const term of ['清明', '夏至', '秋分', '冬至']) {
          const f = raw.festivals[term];
          if (!f || typeof f !== 'object' || !f.celebrated) continue;
          data.festivals[term] = {
            celebrated: true,
            natural: Boolean(f.natural),
            at: Number.isFinite(f.at) ? f.at : 0
          };
        }
      }
      if (raw.activities && typeof raw.activities === 'object') {
        for (const act of ['silkworm', 'melon', 'flail', 'manger']) {
          const cnt = Number(raw.activities[act]);
          if (Number.isFinite(cnt) && cnt > 0) {
            data.activities[act] = Math.min(999, Math.floor(cnt));
          }
        }
      }
      if (raw.commissions && typeof raw.commissions === 'object') {
        const cKeys = Object.keys(raw.commissions).slice(0, 24);
        for (let i = 0; i < cKeys.length; i++) {
          const id = safeTrim(cKeys[i], 32);
          const v = raw.commissions[cKeys[i]];
          if (!id || !v) continue;
          data.commissions[id] = {
            done: true,
            at: Number.isFinite(v.at) ? v.at : 0
          };
        }
      }
      if (Array.isArray(raw.villageEvents)) {
        data.villageEvents = sanitizeVillageEvents(raw.villageEvents);
      }
      if (raw.playerProfile && typeof raw.playerProfile === 'object') {
        const rp = raw.playerProfile;
        const prof = makeEmptyProfile();
        if (rp.traits && typeof rp.traits === 'object') {
          for (const tk of Object.keys(prof.traits)) {
            const val = Number(rp.traits[tk]);
            if (Number.isFinite(val) && val > 0) prof.traits[tk] = Math.min(999, Math.floor(val));
          }
        }
        prof.visitedRegions = sanitizeArray(rp.visitedRegions, MAX_VISITED_REGIONS, 28);
        prof.spottedAnimals = sanitizeArray(rp.spottedAnimals, MAX_SPOTTED_ANIMALS, 24);
        prof.lastRegion = safeTrim(rp.lastRegion, 28);
        prof.lastAnimal = safeTrim(rp.lastAnimal, 24);
        data.playerProfile = prof;
      }
    } catch (_) {
      storageOK = false;
    }
  }

  function save() {
    if (!storage?.setItem) return false;
    try {
      const kinOut = {};
      const keys = Object.keys(data.kin);
      const ordered = keys.length > MAX_KIN_ENTRIES
        ? keys.sort((a, b) => (data.kin[b].lastTalkMs || 0) - (data.kin[a].lastTalkMs || 0)).slice(0, MAX_KIN_ENTRIES)
        : keys;
      for (let i = 0; i < ordered.length; i++) {
        kinOut[ordered[i]] = data.kin[ordered[i]];
      }
      const festOut = {};
      for (const k of Object.keys(data.festivals)) festOut[k] = data.festivals[k];
      const actOut = {};
      for (const k of Object.keys(data.activities)) actOut[k] = data.activities[k];
      const commOut = {};
      for (const k of Object.keys(data.commissions)) commOut[k] = data.commissions[k];
      storage.setItem(storageKey, JSON.stringify({
        version: 1,
        kin: kinOut,
        festivals: festOut,
        activities: actOut,
        commissions: commOut,
        villageEvents: data.villageEvents.slice(-MAX_VILLAGE_EVENTS),
        playerProfile: data.playerProfile
      }));
      storageOK = true;
      return true;
    } catch (_) {
      storageOK = false;
      return false;
    }
  }

  load();

  function ensureKinRecord(key) {
    const k = safeTrim(key, 48);
    if (!k) return null;
    if (!data.kin[k]) data.kin[k] = makeEmptyKinRecord();
    return data.kin[k];
  }

  function getKin(key) {
    const k = safeTrim(key, 48);
    if (!k) return null;
    return data.kin[k] || null;
  }

  function getBondTier(key) {
    const rec = getKin(key);
    return bondTierForAffinity(rec?.affinity ?? 0);
  }

  function bumpAffinity(key, delta = 4) {
    const rec = ensureKinRecord(key);
    if (!rec || !Number.isFinite(delta)) return 0;
    rec.affinity = Math.max(0, Math.min(100, Math.round((rec.affinity || 0) + delta)));
    save();
    return rec.affinity;
  }

  function recordEpisode(key, episode = {}) {
    const rec = ensureKinRecord(key);
    const kind = safeTrim(episode.kind, 24);
    if (!rec || !kind) return null;
    const entry = {
      kind,
      term: safeTrim(episode.term, 8),
      season: safeTrim(episode.season, 12),
      timeId: safeTrim(episode.timeId, 10),
      weatherId: safeTrim(episode.weatherId, 10),
      detail: safeTrim(episode.detail, 42),
      at: Number.isFinite(episode.at) ? episode.at : Date.now()
    };
    const existIdx = rec.episodes.findIndex((e) => e.kind === entry.kind && e.detail === entry.detail);
    if (existIdx >= 0) {
      rec.episodes.splice(existIdx, 1);
    }
    rec.episodes.push(entry);
    if (rec.episodes.length > MAX_EPISODES_PER_KIN) {
      rec.episodes.splice(0, rec.episodes.length - MAX_EPISODES_PER_KIN);
    }
    save();
    return entry;
  }

  function recordImpression(key, tag) {
    const rec = ensureKinRecord(key);
    const t = safeTrim(tag, 24);
    if (!rec || !t) return;
    if (!rec.impressions.includes(t)) {
      rec.impressions.push(t);
      if (rec.impressions.length > MAX_IMPRESSIONS_PER_KIN) rec.impressions.shift();
      save();
    }
  }

  function advanceDeepStage(key) {
    const rec = ensureKinRecord(key);
    if (!rec) return 0;
    rec.deepStage = Math.min(4, (rec.deepStage || 0) + 1);
    rec.affinity = Math.min(100, (rec.affinity || 0) + 8);
    save();
    return rec.deepStage;
  }

  function recordTalk(key, {
    solarTerm = '',
    season = '',
    timeId = '',
    weatherId = '',
    location = '',
    called = '',
    topic = null,
    affinityGain = null
  } = {}) {
    const k = safeTrim(key, 48);
    if (!k) return null;
    const term = safeTrim(solarTerm, 8);
    const sea = safeTrim(season, 12);
    let rec = data.kin[k];
    const isFirst = !rec || rec.visits === 0;
    if (!rec) {
      rec = makeEmptyKinRecord(term, sea);
      data.kin[k] = rec;
    }
    const prevSeason = rec.lastSeason;
    const prevTalkMs = rec.lastTalkMs || 0;
    const now = Date.now();
    rec.visits += 1;
    if (!rec.firstTerm && term) rec.firstTerm = term;
    if (term) rec.lastTerm = term;
    if (sea) rec.lastSeason = sea;
    if (timeId) rec.lastTimeId = safeTrim(timeId, 10);
    if (weatherId) rec.lastWeatherId = safeTrim(weatherId, 10);
    if (location) rec.lastLocation = safeTrim(location, 24);
    if (called) rec.called = safeTrim(called, 24);
    if (topic) {
      const t = safeTrim(topic, 24);
      rec.lastTopic = t;
      if (t && !rec.topics.includes(t) && rec.topics.length < MAX_TOPICS_PER_KIN) {
        rec.topics.push(t);
      }
    }
    // Warmth grows smoothly — bonus on cross-season reunions or sheltering together, damped on rapid back-to-back spam
    let gain = Number.isFinite(affinityGain) ? affinityGain : (isFirst ? 8 : (now - prevTalkMs > 20000 ? 6 : 2));
    if (!isFirst && prevSeason && sea && prevSeason !== sea) {
      gain += 5;
      recordEpisode(k, {
        kind: 'season_reunion',
        term,
        season: sea,
        timeId: rec.lastTimeId,
        weatherId: rec.lastWeatherId,
        detail: `${prevSeason}->${sea}`,
        at: now
      });
    } else if (isFirst) {
      recordEpisode(k, {
        kind: 'first_meet',
        term,
        season: sea,
        timeId: rec.lastTimeId,
        weatherId: rec.lastWeatherId,
        detail: rec.lastLocation || '村中',
        at: now
      });
    }
    rec.affinity = Math.max(0, Math.min(100, (rec.affinity || 0) + gain));
    rec.lastTalkMs = now;
    save();
    return rec;
  }

  function recordTopic(key, topic) {
    const k = safeTrim(key, 48);
    const t = safeTrim(topic, 24);
    if (!k || !t) return;
    const rec = data.kin[k];
    if (!rec) return;
    rec.lastTopic = t;
    if (!rec.topics.includes(t) && rec.topics.length < MAX_TOPICS_PER_KIN) {
      rec.topics.push(t);
    }
    rec.affinity = Math.min(100, (rec.affinity || 0) + 3);
    save();
  }

  function recordGift(key, giftKind) {
    const k = safeTrim(key, 48);
    const g = safeTrim(giftKind, 16);
    if (!k || !g) return;
    const rec = ensureKinRecord(k);
    if (!rec.visits) rec.visits = 1;
    if (!rec.gifted.includes(g)) rec.gifted.push(g);
    rec.affinity = Math.min(100, (rec.affinity || 0) + 16);
    rec.lastTalkMs = Date.now();
    recordEpisode(k, {
      kind: 'gift',
      term: rec.lastTerm,
      season: rec.lastSeason,
      detail: g,
      at: rec.lastTalkMs
    });
    save();
  }

  function recordWorldEvent(event = {}) {
    const id = safeTrim(event.id, 48);
    const kind = safeTrim(event.kind, 24);
    if (!id || !kind) return null;
    const now = Number.isFinite(event.at) ? event.at : Date.now();
    const item = {
      id,
      kind,
      actorKey: safeTrim(event.actorKey, 48),
      actorName: safeTrim(event.actorName, 24),
      region: safeTrim(event.region, 28),
      detail: safeTrim(event.detail, 48),
      season: safeTrim(event.season, 12),
      term: safeTrim(event.term, 8),
      timeId: safeTrim(event.timeId, 10),
      at: now
    };
    const idx = data.villageEvents.findIndex((e) => e.id === id);
    if (idx >= 0) data.villageEvents.splice(idx, 1);
    data.villageEvents.push(item);
    if (data.villageEvents.length > MAX_VILLAGE_EVENTS) {
      data.villageEvents.splice(0, data.villageEvents.length - MAX_VILLAGE_EVENTS);
    }
    save();
    return item;
  }

  function getVillageEvents() {
    return data.villageEvents.slice();
  }

  function getUnsharedGossipFor(villagerKey, { season = '' } = {}) {
    const rec = getKin(villagerKey);
    const shared = new Set(rec?.sharedGossip || []);
    for (let i = data.villageEvents.length - 1; i >= 0; i--) {
      const ev = data.villageEvents[i];
      if (!ev || shared.has(ev.id)) continue;
      if (ev.actorKey && ev.actorKey === villagerKey) continue;
      if (ev.kind === 'animal' && season && ev.season && ev.season !== season) continue;
      return ev;
    }
    return null;
  }

  function markGossipShared(villagerKey, eventId) {
    const rec = ensureKinRecord(villagerKey);
    const id = safeTrim(eventId, 48);
    if (!rec || !id) return;
    if (!rec.sharedGossip.includes(id)) {
      rec.sharedGossip.push(id);
      if (rec.sharedGossip.length > MAX_SHARED_GOSSIP_PER_KIN) {
        rec.sharedGossip.shift();
      }
      save();
    }
  }

  function recordPlayerTrait(trait, delta = 1) {
    const t = safeTrim(trait, 16);
    if (!t || !Object.prototype.hasOwnProperty.call(data.playerProfile.traits, t)) return;
    data.playerProfile.traits[t] = Math.min(999, (data.playerProfile.traits[t] || 0) + Math.max(1, delta | 0));
    save();
  }

  function recordRegionVisit(regionName, meta = {}) {
    const name = safeTrim(regionName, 28);
    if (!name) return false;
    const isNew = !data.playerProfile.visitedRegions.includes(name);
    if (isNew) {
      data.playerProfile.visitedRegions.push(name);
      if (data.playerProfile.visitedRegions.length > MAX_VISITED_REGIONS) {
        data.playerProfile.visitedRegions.shift();
      }
      data.playerProfile.traits.wander = Math.min(999, (data.playerProfile.traits.wander || 0) + 1);
    }
    data.playerProfile.lastRegion = name;
    recordWorldEvent({
      id: `visit:${name}`,
      kind: 'visit',
      region: name,
      detail: name,
      season: meta.season || '',
      term: meta.solarTerm || '',
      timeId: meta.timeId || ''
    });
    return isNew;
  }

  function recordAnimalSighting(speciesId, animalName, meta = {}) {
    const nm = safeTrim(animalName, 24);
    const sid = safeTrim(speciesId, 28);
    if (!nm) return false;
    const isNew = !data.playerProfile.spottedAnimals.includes(nm);
    if (isNew) {
      data.playerProfile.spottedAnimals.push(nm);
      if (data.playerProfile.spottedAnimals.length > MAX_SPOTTED_ANIMALS) {
        data.playerProfile.spottedAnimals.shift();
      }
      data.playerProfile.traits.nature = Math.min(999, (data.playerProfile.traits.nature || 0) + 2);
    }
    data.playerProfile.lastAnimal = nm;
    recordWorldEvent({
      id: `animal:${sid || nm}`,
      kind: 'animal',
      detail: nm,
      season: meta.season || '',
      term: meta.solarTerm || '',
      timeId: meta.timeId || ''
    });
    return isNew;
  }

  function getPlayerProfile() {
    return {
      traits: { ...data.playerProfile.traits },
      visitedRegions: data.playerProfile.visitedRegions.slice(),
      spottedAnimals: data.playerProfile.spottedAnimals.slice(),
      lastRegion: data.playerProfile.lastRegion,
      lastAnimal: data.playerProfile.lastAnimal
    };
  }

  function getPlayerImpression() {
    let bestKey = null;
    let bestVal = 0;
    for (const [k, v] of Object.entries(data.playerProfile.traits)) {
      if (v > bestVal) {
        bestVal = v;
        bestKey = k;
      }
    }
    if (!bestKey || bestVal < 2) return null;
    const spec = TRAIT_PROFILES[bestKey];
    return spec ? { style: bestKey, label: spec.label, phrase: spec.phrase } : null;
  }

  function markAmbientGreet(key, nowMs = Date.now()) {
    const rec = ensureKinRecord(key);
    if (!rec) return;
    rec.lastAmbientMs = nowMs;
  }

  function getRememberedSummary(key) {
    const rec = getKin(key);
    if (!rec || rec.visits <= 0) return '';
    const tier = bondTierForAffinity(rec.affinity);
    const bits = [tier.label];
    if (rec.firstTerm) bits.push(`曾于${rec.firstTerm}相见`);
    if (rec.gifted.length) {
      const gLabel = rec.gifted[rec.gifted.length - 1] === 'bamboo' ? '赠笋' : '赠萤';
      bits.push(`犹记${gLabel}之谊`);
    } else if (rec.episodes.length) {
      const ep = rec.episodes[rec.episodes.length - 1];
      if (ep.kind === 'rain_shelter') bits.push('曾共檐避雨');
      else if (ep.kind === 'snow_shelter') bits.push('曾围炉避雪');
      else if (ep.kind === 'season_reunion') bits.push('跨季重逢');
      else if (ep.kind === 'shared_story') bits.push('曾叙山野见闻');
      else if (ep.kind === 'deep_talk') bits.push('曾深谈往事');
    }
    return bits.join(' · ');
  }

  function recordFestival(term, { natural = false } = {}) {
    const t = safeTrim(term, 8);
    if (!t) return null;
    const prev = data.festivals[t];
    const next = {
      celebrated: true,
      natural: Boolean(prev?.natural || natural),
      at: prev?.at || Date.now()
    };
    const isFresh = !prev?.celebrated;
    data.festivals[t] = next;
    if (isFresh) {
      recordWorldEvent({ id: `festival:${t}`, kind: 'festival', detail: `${t}节令同庆`, term: t });
    }
    save();
    return { ...next, isFresh };
  }

  function getFestival(term) {
    const t = safeTrim(term, 8);
    return data.festivals[t] ? { ...data.festivals[t] } : null;
  }

  function getCelebratedFestivals() {
    const out = [];
    for (const term of ['清明', '夏至', '秋分', '冬至']) {
      if (data.festivals[term]?.celebrated) {
        out.push({ term, ...data.festivals[term] });
      }
    }
    return out;
  }

  function recordActivity(activityId) {
    const id = safeTrim(activityId, 16);
    if (!id) return 0;
    const next = (data.activities[id] || 0) + 1;
    data.activities[id] = Math.min(999, next);
    recordPlayerTrait('craft', 2);
    const labelMap = { silkworm: '春蚕桑箔', melon: '竹荫冰瓜', flail: '秋场打谷', manger: '冬棚饲牛' };
    recordWorldEvent({ id: `activity:${id}`, kind: 'activity', detail: labelMap[id] || id });
    save();
    return data.activities[id];
  }

  function hasActivity(activityId) {
    return (data.activities[activityId] || 0) > 0;
  }

  function getActivities() {
    return { ...data.activities };
  }

  function recordCommission(id) {
    const k = safeTrim(id, 32);
    if (!k) return { done: false, isFresh: false };
    const isFresh = !data.commissions[k]?.done;
    data.commissions[k] = {
      done: true,
      at: data.commissions[k]?.at || Date.now()
    };
    if (isFresh) recordPlayerTrait('warmth', 2);
    save();
    return { done: true, isFresh };
  }

  function hasCommission(id) {
    const k = safeTrim(id, 32);
    return Boolean(k && data.commissions[k]?.done);
  }

  function getCompletedCommissions() {
    return Object.keys(data.commissions).filter(k => data.commissions[k]?.done);
  }

  function clear() {
    data = {
      version: 1,
      kin: Object.create(null),
      festivals: Object.create(null),
      activities: Object.create(null),
      commissions: Object.create(null),
      villageEvents: [],
      playerProfile: makeEmptyProfile()
    };
    try { storage?.removeItem?.(storageKey); } catch (_) {}
  }

  function getStats() {
    return {
      kinCount: Object.keys(data.kin).length,
      celebratedFestivals: getCelebratedFestivals().map(f => f.term),
      activities: { ...data.activities },
      completedCommissions: getCompletedCommissions(),
      villageEventsCount: data.villageEvents.length,
      visitedRegionsCount: data.playerProfile.visitedRegions.length,
      spottedAnimalsCount: data.playerProfile.spottedAnimals.length,
      impression: getPlayerImpression()?.label || null,
      storageOK
    };
  }

  return {
    getKin,
    getBondTier,
    bumpAffinity,
    recordTalk,
    recordTopic,
    recordGift,
    recordEpisode,
    recordImpression,
    advanceDeepStage,
    recordWorldEvent,
    getVillageEvents,
    getUnsharedGossipFor,
    markGossipShared,
    recordPlayerTrait,
    recordRegionVisit,
    recordAnimalSighting,
    getPlayerProfile,
    getPlayerImpression,
    markAmbientGreet,
    getRememberedSummary,
    recordFestival,
    getFestival,
    getCelebratedFestivals,
    recordActivity,
    hasActivity,
    getActivities,
    recordCommission,
    hasCommission,
    getCompletedCommissions,
    clear,
    getStats
  };
}
