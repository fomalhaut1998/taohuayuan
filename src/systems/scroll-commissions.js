// 丹青「画题」雅集判定器（纯函数 + 诗意构图轻引，不计时、不扣分）
// 复用 scroll-studio 既有的 snapshotMeta（region、phenology、skyInfo、sceneProfile.detectedFeatures）判定成画条件。
import commissionsData from '../data/scroll-commissions.json' with { type: 'json' };

export const SCROLL_COMMISSIONS = Object.freeze(
  (commissionsData.commissions || []).map(c => Object.freeze({
    ...c,
    match: Object.freeze({ ...(c.match || {}) })
  }))
);

function includesAny(haystack, needles) {
  if (!Array.isArray(needles) || !needles.length) return true;
  const text = String(haystack || '');
  for (let i = 0; i < needles.length; i++) {
    if (text.includes(needles[i])) return true;
  }
  return false;
}

function arrayMatchesAny(items, needles) {
  if (!Array.isArray(needles) || !needles.length) return true;
  if (!Array.isArray(items) || !items.length) return false;
  for (let i = 0; i < items.length; i++) {
    const it = String(items[i] || '');
    for (let j = 0; j < needles.length; j++) {
      if (it.includes(needles[j])) return true;
    }
  }
  return false;
}

export function evaluateCommission(commission, snapshotMeta) {
  if (!commission || !snapshotMeta) return false;
  const rule = commission.match || {};
  const seasonId = snapshotMeta.phenology?.id || snapshotMeta.phenology || 'spring';
  const timeId = snapshotMeta.skyInfo?.timeId || snapshotMeta.timeId || 'day';
  const weatherId = snapshotMeta.skyInfo?.weatherId || snapshotMeta.weatherId || 'clear';
  const region = snapshotMeta.region || '';
  const features = snapshotMeta.sceneProfile?.detectedFeatures || [];

  if (Array.isArray(rule.seasons) && rule.seasons.length && !rule.seasons.includes(seasonId)) {
    return false;
  }
  if (Array.isArray(rule.times) && rule.times.length && !rule.times.includes(timeId)) {
    return false;
  }
  if (Array.isArray(rule.weathers) && rule.weathers.length && !rule.weathers.includes(weatherId)) {
    return false;
  }

  const hasRegionRule = Array.isArray(rule.regions) && rule.regions.length > 0;
  const hasFeatureRule = Array.isArray(rule.features) && rule.features.length > 0;
  if (!hasRegionRule && !hasFeatureRule) return true;

  const regionHit = hasRegionRule ? includesAny(region, rule.regions) : false;
  const featureHit = hasFeatureRule ? arrayMatchesAny(features, rule.features) : false;
  // 地域与景物取象任一命中即可成画，重意境不刁难
  return regionHit || featureHit;
}

export function evaluateAllCommissions(snapshotMeta, completedIds = []) {
  const doneSet = new Set(Array.isArray(completedIds) ? completedIds : []);
  return SCROLL_COMMISSIONS.map(c => ({
    ...c,
    completed: doneSet.has(c.id),
    matchedNow: evaluateCommission(c, snapshotMeta)
  }));
}

export function getEarnedCommissionSeals(completedIds = []) {
  const doneSet = new Set(Array.isArray(completedIds) ? completedIds : []);
  const out = [];
  for (let i = 0; i < SCROLL_COMMISSIONS.length; i++) {
    const c = SCROLL_COMMISSIONS[i];
    if (!doneSet.has(c.id)) continue;
    out.push({
      questId: c.id,
      seal: c.seal,
      title: `画题雅集 · ${c.title}`,
      categoryLabel: '丹青画题',
      colophon: c.verse
    });
  }
  return out;
}
