// 续游旧迹：记录上次行旅的足迹、朝向、视角、时辰、天气、四候与节气，
// 再次入画时可选择「续游旧迹」从旧处接续，而不必每次都从武陵溪口重来。
export const SESSION_STORAGE_KEY = 'taohua.session.v1';

const VALID_TIMES = new Set(['dawn', 'day', 'dusk', 'night']);
const VALID_WEATHERS = new Set(['clear', 'mist', 'rain', 'wind', 'snow']);
const VALID_PHENOLOGIES = new Set(['spring', 'summer', 'autumn', 'winter']);
const VALID_ACT3_STAGES = new Set(['idle', 'marking', 'transitioning', 'returning', 'lost', 'epilogue', 'linger']);
const VALID_ACT3_MARKERS = new Set(['mark-cave', 'mark-bend', 'mark-peach', 'mark-wuling']);
const PHENOLOGY_SHORT = Object.freeze({
  spring: '春深',
  summer: '夏初',
  autumn: '秋熟',
  winter: '冬寂'
});
const TIME_SHORT = Object.freeze({
  dawn: '晨',
  day: '昼',
  dusk: '暮',
  night: '夜'
});

function finiteOr(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function sanitizeSession(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const x = Number(raw.x);
  const z = Number(raw.z);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  if (Math.abs(x) > 395 || Math.abs(z) > 395) return null;
  const yaw = finiteOr(raw.yaw, 0);
  const pitch = Math.max(-1.35, Math.min(1.35, finiteOr(raw.pitch, 0)));
  const view = raw.view === 'first' ? 'first' : 'third';
  const timeId = VALID_TIMES.has(raw.timeId) ? raw.timeId : 'day';
  const weatherId = VALID_WEATHERS.has(raw.weatherId) ? raw.weatherId : 'clear';
  const phenologyId = VALID_PHENOLOGIES.has(raw.phenologyId) ? raw.phenologyId : 'spring';
  const regionName = typeof raw.regionName === 'string' && raw.regionName.trim()
    ? raw.regionName.trim().slice(0, 24)
    : '武陵溪';
  const aboardSkiff = Boolean(raw.aboardSkiff);
  // Older saves normalized a missing minute to 0; don't send a daylight
  // resume to midnight. A real midnight save still has timeId: 'night'.
  const minute = raw.clockMinute == null || raw.clockMinute === '' ? NaN : Number(raw.clockMinute);
  const wrappedMinute = ((minute % 1440) + 1440) % 1440;
  const clockMinute = Number.isFinite(wrappedMinute) && (wrappedMinute !== 0 || timeId === 'night') ? wrappedMinute : null;
  const clockDay = Number.isFinite(Number(raw.clockDay))
    ? Math.max(0, Math.min(365, Math.floor(Number(raw.clockDay))))
    : null;
  const savedAt = finiteOr(raw.savedAt, Date.now());
  const rawAct3Stage = VALID_ACT3_STAGES.has(raw.act3Stage) ? raw.act3Stage : 'idle';
  const act3Stage = rawAct3Stage === 'transitioning' ? 'returning' : rawAct3Stage;
  const act3Placed = Array.isArray(raw.act3Placed)
    ? [...new Set(raw.act3Placed.filter(id => VALID_ACT3_MARKERS.has(id)))]
    : [];
  return {
    version: 1,
    x: Math.round(x * 100) / 100,
    z: Math.round(z * 100) / 100,
    yaw: Math.round(yaw * 1000) / 1000,
    pitch: Math.round(pitch * 1000) / 1000,
    view,
    aboardSkiff,
    timeId,
    weatherId,
    phenologyId,
    clockMinute,
    clockDay,
    regionName,
    act3Stage,
    act3Placed,
    savedAt
  };
}

export function loadSavedSession(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem?.(SESSION_STORAGE_KEY);
    if (!raw) return null;
    return sanitizeSession(JSON.parse(raw));
  } catch (_) {
    return null;
  }
}

export function formatResumeLabel(session) {
  if (!session) return '续游旧迹';
  const seasonTxt = PHENOLOGY_SHORT[session.phenologyId] || '春深';
  const timeTxt = TIME_SHORT[session.timeId] || '';
  const where = session.regionName || '武陵溪';
  return `续游旧迹 · ${where} · ${seasonTxt}${timeTxt}`;
}

export function createSessionResume(options = {}) {
  const {
    storage = globalThis.localStorage,
    saveIntervalSec = 4.0,
    getSnapshot = null,
    canSave = null,
    win = typeof window !== 'undefined' ? window : null,
    doc = typeof document !== 'undefined' ? document : null
  } = options;

  let cached = loadSavedSession(storage);
  let accum = 0;
  let storageOK = true;
  let lastSerialized = '';
  let disposed = false;

  function persist(snap) {
    const clean = sanitizeSession(snap);
    if (!clean) return false;
    cached = clean;
    const dedupKey = `${clean.x}|${clean.z}|${clean.yaw}|${clean.pitch}|${clean.view}|${clean.aboardSkiff}|${clean.timeId}|${clean.weatherId}|${clean.phenologyId}|${clean.clockMinute}|${clean.clockDay}|${clean.regionName}|${clean.act3Stage}|${clean.act3Placed.join(',')}`;
    if (dedupKey === lastSerialized) return true;
    lastSerialized = dedupKey;
    const json = JSON.stringify(clean);
    try {
      storage?.setItem?.(SESSION_STORAGE_KEY, json);
      storageOK = true;
      return true;
    } catch (_) {
      storageOK = false;
      return false;
    }
  }

  function saveNow(force = false) {
    if (disposed || typeof getSnapshot !== 'function') return false;
    if (!force && typeof canSave === 'function' && !canSave()) return false;
    try {
      const raw = getSnapshot();
      if (!raw) return false;
      return persist(raw);
    } catch (_) {
      return false;
    }
  }

  function clear() {
    cached = null;
    lastSerialized = '';
    try { storage?.removeItem?.(SESSION_STORAGE_KEY); } catch (_) {}
  }

  function update(dt) {
    if (disposed || !Number.isFinite(dt) || dt <= 0) return;
    accum += dt;
    if (accum < saveIntervalSec) return;
    accum = 0;
    saveNow(false);
  }

  function onPageHide() {
    saveNow(false);
  }
  function onVisibilityChange() {
    if (doc?.hidden) saveNow(false);
  }

  win?.addEventListener?.('pagehide', onPageHide);
  doc?.addEventListener?.('visibilitychange', onVisibilityChange);

  function dispose() {
    if (disposed) return;
    disposed = true;
    win?.removeEventListener?.('pagehide', onPageHide);
    doc?.removeEventListener?.('visibilitychange', onVisibilityChange);
  }

  return {
    getSaved: () => cached,
    hasSaved: () => Boolean(cached),
    getResumeLabel: () => formatResumeLabel(cached),
    saveNow,
    clear,
    update,
    isStorageOK: () => storageOK,
    dispose
  };
}
