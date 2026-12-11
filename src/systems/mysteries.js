import { sightBlocked } from './observation.js';
import { fireflyWeather } from '../world/mysteries.js';

const CONTROL = 'input, textarea, select, button, a[href], [contenteditable], [role="button"], [role="textbox"], [role="slider"]';
const STORY_IDS = ['subtitle', 'classic', 'plain', 'talk'];
const _storyCache = new WeakMap();
let _frameCacheActive = false;
let _frameCacheDoc = null;
let _frameCachePaused = false;
let _frameCacheHasPaused = false;

export function beginFrameUiCache(doc = typeof document !== 'undefined' ? document : null) {
  _frameCacheActive = Boolean(doc);
  _frameCacheDoc = doc;
  _frameCacheHasPaused = false;
}

export function endFrameUiCache() {
  _frameCacheActive = false;
  _frameCacheDoc = null;
  _frameCacheHasPaused = false;
}

function hasOpenDialogOrModal(doc) {
  if (typeof doc.getElementsByTagName === 'function') {
    const dialogs = doc.getElementsByTagName('dialog');
    for (let i = 0; i < dialogs.length; i++) {
      if (dialogs[i].open) return true;
    }
    return false;
  }
  return !!doc.querySelector?.('dialog[open], [aria-modal="true"]');
}

export function mysteryUiPaused(doc = document) {
  if (_frameCacheActive && doc === _frameCacheDoc && _frameCacheHasPaused) {
    return _frameCachePaused;
  }
  const paused = Boolean(
    doc.hidden || (doc.hasFocus && !doc.hasFocus()) || doc.body.classList.contains('map-open') ||
    doc.body.classList.contains('field-guide-open') ||
    doc.body.classList.contains('ui-hidden') || !!doc.getElementById('journal')?.open ||
    hasOpenDialogOrModal(doc)
  );
  if (_frameCacheActive && doc === _frameCacheDoc) {
    _frameCachePaused = paused;
    _frameCacheHasPaused = true;
  }
  return paused;
}
export function interactionAllowed(event, doc = document) {
  if (mysteryUiPaused(doc)) return false;
  if (doc?.body?.classList?.contains?.('god-flight')) return false;
  if (event && (event.repeat || event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)) return false;
  for (const target of [event?.target, doc.activeElement]) if (target && (target.isContentEditable || target.closest?.(CONTROL))) return false;
  return true;
}
export function storyBusy(doc = document) {
  if (!doc || typeof doc.getElementById !== 'function') return false;
  let cached = _storyCache.get(doc);
  if (!cached) {
    cached = new Array(STORY_IDS.length).fill(null);
    _storyCache.set(doc, cached);
  }
  for (let i = 0; i < STORY_IDS.length; i++) {
    let el = cached[i];
    if (!el || el.isConnected === false) {
      el = doc.getElementById(STORY_IDS[i]) || null;
      cached[i] = el;
    }
    if (el?.classList?.contains?.('show')) return true;
  }
  return false;
}

// No keyboard handler here: interaction owns the only E transaction.
export function createMysterySystem(world, { player, sky, sound, field, blockers, doc = document }) {
  const note = doc.getElementById('mystery-note');
  const cooldowns = new Map();
  let _curMysterySiteId = null;
  const ignoreMysteryBlocker = b => _curMysterySiteId !== null && b.mysteryId === _curMysterySiteId;
  const _siteTarget = { x: 0, y: 0, z: 0 };
  const providers = [];
  let disposed = false, timer = 0, last = null, noteId = null, noteShown = Boolean(note?.classList?.contains?.('show'));
  const available = site => site.id !== 'fireflies' || (fireflyWeather(sky) && (world.states.get(site.id)?.glow || 0) > 0.15);
  function hide() {
    for (let i = 0; i < providers.length; i++) {
      try { providers[i].hide?.(); } catch (_) {}
    }
    if (!noteShown) return;
    noteShown = false;
    note?.classList.remove('show');
  }
  function showNote() { if (noteShown) return; noteShown = true; note?.classList.add('show'); }
  function registerProvider(provider) {
    if (!provider || typeof provider !== 'object') return () => {};
    if (provider.id) {
      const idx = providers.findIndex(p => p.id === provider.id);
      if (idx >= 0) providers.splice(idx, 1);
    }
    providers.push(provider);
    return () => {
      const idx = providers.indexOf(provider);
      if (idx >= 0) providers.splice(idx, 1);
    };
  }
  function pickTarget(camera, cfg) {
    if (disposed || !interactionAllowed(null, doc) || storyBusy(doc)) return null;
    const st = player.state, third = st.view === 'third';
    const eye = { x: third ? st.x : camera.position.x, y: third ? st.y + st.eyeHeight : camera.position.y, z: third ? st.z : camera.position.z };
    const cp = Math.cos(st.pitch), forward = { x: -Math.sin(st.yaw) * cp, y: Math.sin(st.pitch), z: -Math.cos(st.yaw) * cp };
    let best = null;
    for (const site of world.sites) {
      if (!available(site) || (cooldowns.get(site.id) || 0) > 0) continue;
      const y = site.y + site.height, dx = site.x - eye.x, dy = y - eye.y, dz = site.z - eye.z;
      const dist = Math.hypot(dx, dy, dz), dot = (dx * forward.x + dy * forward.y + dz * forward.z) / (dist || 1);
      if (Math.hypot(site.x - st.x, site.z - st.z) > 3.5 || dist > 4 || dot < 0.78) continue;
      _curMysterySiteId = site.id;
      _siteTarget.x = site.x;
      _siteTarget.y = y;
      _siteTarget.z = site.z;
      if (sightBlocked(eye, _siteTarget, blockers, field, ignoreMysteryBlocker)) continue;
      const score = dist + (1 - dot) * cfg.alignBias;
      if (!best || score < best.score) best = { kind: 'mystery', key: 'm:' + site.id, ref: site, name: site.name, label: site.name,
        prompt: site.action + ' · ' + site.name, x: site.x, y, z: site.z, dist, dot, score };
    }
    for (let i = 0; i < providers.length; i++) {
      const cand = providers[i].pickTarget?.(camera, cfg);
      if (cand && (!best || cand.score < best.score)) best = cand;
    }
    return best;
  }
  function interact(target) {
    if (disposed || !target || target.kind !== 'mystery' || !interactionAllowed(null, doc) || storyBusy(doc)) return null;
    if (target.providerId) {
      for (let i = 0; i < providers.length; i++) {
        if (providers[i].id === target.providerId) {
          return providers[i].interact?.(target) || null;
        }
      }
    }
    const site = world.sites.find(s => s === target.ref);
    if (!site || !available(site) || (cooldowns.get(site.id) || 0) > 0 || timer > 0) return null;
    if (!world.activate(site.id)) return null;
    cooldowns.set(site.id, site.cooldown); timer = 4.5; noteId = site.id;
    if (note) { note.textContent = site.line; showNote(); }
    // Genuine E gesture only. Never await/reschedule playback after the UI has been paused.
    try {
      const unlocked = sound?.unlock?.();
      if (unlocked?.catch) unlocked.catch(() => {});
      if (site.id === 'bell') sound?.bell?.(site.x, site.z);
    } catch (_) { /* A silent browser still gives the complete visual response. */ }
    last = { id: site.id, line: site.line };
    return last;
  }
  function update(dt, elapsed) {
    if (disposed) return;
    if (mysteryUiPaused(doc)) { hide(); return; }
    const step = Math.max(0, Math.min(dt, 0.05));
    world.update(step, elapsed, sky);
    for (const [key, left] of cooldowns) { if (left <= step) cooldowns.delete(key); else cooldowns.set(key, left - step); }
    if (noteId === 'fireflies' && !fireflyWeather(sky)) { timer = 0; noteId = null; }
    if (storyBusy(doc)) { hide(); return; }
    if (timer > 0) { timer = Math.max(0, timer - step); if (timer > 0) showNote(); else hide(); }
    else hide();
  }
  function dispose() {
    if (disposed) return; disposed = true; hide(); if (note) note.textContent = '';
    providers.length = 0;
    cooldowns.clear(); world.dispose();
  }
  return { pickTarget, interact, update, hide, dispose, registerProvider,
    get busy() { return timer > 0; },
    getState: () => ({ disposed, timer, last, cooldowns: Object.fromEntries(cooldowns), sites: world.sites.map(s => ({ id: s.id, x: s.x, y: s.y, z: s.z, approach: s.approach })) }) };
}
