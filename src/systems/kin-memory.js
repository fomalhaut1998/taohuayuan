// 乡邻旧谊与节令记忆持久化（taohua.kin.v1）：
// 记录与每位乡民相识的节气、聊过的话题、赠物、参与过的四大节令与四季农事小景，支持无痕模式静默降级。

export const KIN_STORAGE_KEY = 'taohua.kin.v1';
const MAX_KIN_ENTRIES = 120;
const MAX_TOPICS_PER_KIN = 12;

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
    commissions: Object.create(null)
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
          data.kin[k] = {
            visits,
            firstTerm: safeTrim(v.firstTerm, 8),
            lastTerm: safeTrim(v.lastTerm, 8),
            lastSeason: safeTrim(v.lastSeason, 12),
            lastTopic: safeTrim(v.lastTopic, 24) || null,
            topics: sanitizeArray(v.topics, MAX_TOPICS_PER_KIN, 24),
            gifted: sanitizeArray(v.gifted, 8, 16),
            lastTalkMs: Number.isFinite(v.lastTalkMs) ? v.lastTalkMs : 0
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
    } catch (_) {
      storageOK = false;
    }
  }

  function save() {
    if (!storage?.setItem) return false;
    try {
      const kinOut = {};
      const keys = Object.keys(data.kin);
      // 超过上限时保留最近交谈过的乡邻记录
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
        commissions: commOut
      }));
      storageOK = true;
      return true;
    } catch (_) {
      storageOK = false;
      return false;
    }
  }

  load();

  function getKin(key) {
    const k = safeTrim(key, 48);
    if (!k) return null;
    return data.kin[k] || null;
  }

  function recordTalk(key, { solarTerm = '', season = '', topic = null } = {}) {
    const k = safeTrim(key, 48);
    if (!k) return null;
    const term = safeTrim(solarTerm, 8);
    const sea = safeTrim(season, 12);
    let rec = data.kin[k];
    if (!rec) {
      rec = {
        visits: 0,
        firstTerm: term,
        lastTerm: term,
        lastSeason: sea,
        lastTopic: null,
        topics: [],
        gifted: [],
        lastTalkMs: 0
      };
      data.kin[k] = rec;
    }
    rec.visits += 1;
    if (!rec.firstTerm && term) rec.firstTerm = term;
    if (term) rec.lastTerm = term;
    if (sea) rec.lastSeason = sea;
    if (topic) {
      const t = safeTrim(topic, 24);
      rec.lastTopic = t;
      if (t && !rec.topics.includes(t) && rec.topics.length < MAX_TOPICS_PER_KIN) {
        rec.topics.push(t);
      }
    }
    rec.lastTalkMs = Date.now();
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
    save();
  }

  function recordGift(key, giftKind) {
    const k = safeTrim(key, 48);
    const g = safeTrim(giftKind, 16);
    if (!k || !g) return;
    let rec = data.kin[k];
    if (!rec) {
      rec = {
        visits: 1,
        firstTerm: '',
        lastTerm: '',
        lastSeason: '',
        lastTopic: null,
        topics: [],
        gifted: [],
        lastTalkMs: Date.now()
      };
      data.kin[k] = rec;
    }
    if (!rec.gifted.includes(g)) rec.gifted.push(g);
    save();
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
      commissions: Object.create(null)
    };
    try { storage?.removeItem?.(storageKey); } catch (_) {}
  }

  function getStats() {
    return {
      kinCount: Object.keys(data.kin).length,
      celebratedFestivals: getCelebratedFestivals().map(f => f.term),
      activities: { ...data.activities },
      completedCommissions: getCompletedCommissions(),
      storageOK
    };
  }

  return {
    getKin,
    recordTalk,
    recordTopic,
    recordGift,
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
