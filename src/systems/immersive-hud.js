import { isModalBusy } from './modal-state.js';

// 单线图记以 24 方格起稿。图只作陪衬，原按钮名称、键位和监听器不替换。
const strokes = {
  'journal-open': 'M5 3h14v18H5a2 2 0 0 1-2-2V5q0-2 2-2ZM7 3v18M2 7h3m-3 5h3m-3 5h3M11 6h5v7h-5z',
  'scroll-open': 'M5 3h11l3 3v7M5 3a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h8M4 21h8M8 7h5M8 10h3M12 19l3-6 6-6 1 1-5 8-5 3Z',
  'guide-open': 'M2 14 8 4l8 1 6 6-9 8-11-5ZM8 4l4 9 10-2M3 17l10 5 8-7',
  'quest-open': 'M3 5h3v14H3zM8 3h3v18H8zM13 4h3v16h-3zM18 6h3v13h-3zM2 8h20M2 16h20',
  'settings-open': 'M8 8 6 3l6 2 6-2-2 5M7 9h10M9 9C1 15 2 21 12 21s11-6 3-12M13 9l4 7m-4-7-1 5M17 8l5-2-2 3-3-1Z',
  'sky-time-row': 'M2 15h20M5 19h10m2 0h2M6 13a6 6 0 0 1 12 0M12 2v2M3 6l2 2m14 0 2-2',
  'sky-weather-row': 'M2 12h6a4 4 0 0 1 6-4 3 3 0 0 1 5 2 3 3 0 1 1 0 6H4m3 3h6',
  'sky-phenology-row': 'M3 21Q8 10 19 6M6 16Q2 5 21 3q-1 15-12 13M12 10l1-4m-3 6 6-1',
  'sky-audio-row': 'M4 6h15v4H4a2 2 0 0 1 0-4ZM7 6v4m9-4v4M3 14h9q5 0 4 3t-4 0M6 18h2M19 5v6',
  'view-switch': 'M2 9V4h5m10 0h5v5M2 15v5h5m10 0h5v-5M5 16l5-7 4 5 2-3 3 5M17 7h.5',
  'view-fly': 'M2 5q7 2 10 7 4-6 10-8-4 4-6 10l-6 3 2-3Q6 12 2 5ZM4 20l7-3',
  'ui-toggle': 'M2 12Q12-1 22 12 12 25 2 12ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Z',
  'atlas-fold': 'M2 6l7-3 6 3 7-3v15l-7 3-6-3-7 3V6ZM9 3v15m6-12v15M5 13l2-3 4 4 6-5 2 2',
  'season-sign': 'M2 19q6-2 11-8t9-5M6 17q-4-5-3-8 4 1 5 6M10 14q3 4 9 3-1-4-7-5M15 9q-5-4-3-7 4 2 4 6'
};

function adorn(element) {
  const path = strokes[element.id];
  if (!path || element.querySelector('.ink-symbol')) return;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'ink-symbol');
  svg.setAttribute('aria-hidden', 'true');
  const line = document.createElementNS(ns, 'path');
  line.setAttribute('d', path);
  svg.append(line);
  element.prepend(svg);
}

export function setupImmersiveHud() {
  const byId = id => document.getElementById(id);
  const { body } = document;
  const books = byId('books-toggle');
  const clock = byId('almanac-toggle');
  const fold = byId('atlas-fold');
  const mini = byId('minimap');
  const sky = byId('sky');
  const dock = byId('hud-top-dock');
  const panel = button => byId(button.getAttribute('aria-controls'));
  let opened = null;
  let hoverTimer;
  let preview = false;

  // 开屏预热后才挂载的卷册、飞览也沿用同一套图记。
  for (const id of Object.keys(strokes)) if (byId(id)) adorn(byId(id));
  const mount = new MutationObserver(records => {
    for (const record of records) for (const el of record.addedNodes) {
      if (el.nodeType === 1) adorn(el);
    }
  });
  mount.observe(dock, { childList: true });
  mount.observe(byId('view'), { childList: true });

  // 只观察系统实际写入的文案，时钟分钟跳动不触发布局测量。
  function syncClock() {
    const [phase, hour] = byId('sky-time').textContent.split('·');
    const weather = byId('sky-weather').textContent;
    const season = byId('sky-phenology').textContent;
    byId('season-sign').lastChild.textContent = season + ' · ' + weather;
    byId('hour-sign').textContent = hour || phase;
    clock.classList.toggle('is-moon', phase === '夜');
    clock.classList.toggle('is-cloudy', weather !== '晴');
    clock.setAttribute('aria-label', `时令与雅音，${season}，${weather}，${phase}${hour || ''}`);
  }
  byId('season-sign').append(document.createTextNode(''));
  const clockObserver = new MutationObserver(syncClock);
  for (const id of ['sky-time', 'sky-weather', 'sky-phenology']) {
    clockObserver.observe(byId(id), { childList: true });
  }
  syncClock();

  let lastInput = 0;
  let idleTimer = 0;
  const heldKeys = new Set();
  const activePointers = new Set();
  const IDLE_MS = 5200;
  function inputHeld() {
    return heldKeys.size > 0 || activePointers.size > 0;
  }
  function settle() {
    idleTimer = 0;
    const remaining = IDLE_MS - (performance.now() - lastInput);
    if (inputHeld() || opened || isModalBusy(document, { includeCruise: true, includeVeil: true })) {
      idleTimer = setTimeout(settle, 400);
    } else if (remaining > 0) idleTimer = setTimeout(settle, remaining);
      else if (!body.classList.contains('hud-idle')) body.classList.add('hud-idle');
  }
  function wake() {
    lastInput = performance.now();
    if (body.classList.contains('hud-idle')) body.classList.remove('hud-idle');
    if (idleTimer) return;
    idleTimer = setTimeout(settle, IDLE_MS);
  }
  for (const event of ['pointermove', 'pointerdown', 'keydown', 'focusin', 'wheel']) {
    document.addEventListener(event, wake, { passive: true, capture: true });
  }
  document.addEventListener('keydown', e => {
    heldKeys.add(e.code || e.key);
  }, true);
  document.addEventListener('keyup', e => {
    heldKeys.delete(e.code || e.key);
    wake();
  }, true);
  document.addEventListener('pointerdown', e => {
    activePointers.add(e.pointerId ?? 1);
  }, true);
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    document.addEventListener(event, e => {
      activePointers.delete(e.pointerId ?? 1);
      wake();
    }, true);
  }
  const proximity = new MutationObserver(wake);
  proximity.observe(byId('prompt'), { attributes: true, attributeFilter: ['class'], childList: true, subtree: true });
  proximity.observe(byId('discovery-label'), { attributes: true, attributeFilter: ['hidden'] });
  wake();

  function disclose(next, hover = false) {
    clearTimeout(hoverTimer);
    if (opened) {
      panel(opened).hidden = true;
      opened.setAttribute('aria-expanded', 'false');
    }
    opened = next;
    preview = hover;
    if (next) {
      panel(next).hidden = false;
      next.setAttribute('aria-expanded', 'true');
    }
    const reading = Boolean(next);
    if (body.classList.contains('hud-reading') !== reading) body.classList.toggle('hud-reading', reading);
    wake();
  }
  for (const button of [books, clock]) {
    button.addEventListener('click', () => disclose(opened === button && !preview ? null : button));
  }
  clock.addEventListener('pointerenter', e => {
    if (e.pointerType !== 'mouse' || opened || document.pointerLockElement || body.classList.contains('talk-open')) return;
    hoverTimer = setTimeout(() => disclose(clock, true), 240);
  });
  clock.parentElement.addEventListener('pointerleave', () => {
    clearTimeout(hoverTimer);
    if (preview) hoverTimer = setTimeout(() => disclose(null), 200);
  });
  sky.addEventListener('pointerenter', () => clearTimeout(hoverTimer));
  sky.addEventListener('focusin', () => { preview = false; });
  document.addEventListener('keydown', e => {
    if (!opened) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      const owner = opened;
      const previousFocus = document.activeElement;
      const focusInside = previousFocus && (previousFocus === owner || owner.parentElement?.contains(previousFocus) || owner.contains(previousFocus));
      disclose(null);
      if (focusInside) previousFocus.blur?.();
    } else if (/^(Key[WASD]|Arrow)/.test(e.code)) disclose(null);
  }, true);
  function closeOutside(e) {
    if (opened && !opened.parentElement.contains(e.target)) disclose(null);
  }
  document.addEventListener('pointerdown', closeOutside, true);
  document.addEventListener('focusin', closeOutside);
  window.addEventListener('blur', () => { heldKeys.clear(); activePointers.clear(); disclose(null); });
  document.addEventListener('click', e => {
    // 鼠标点完把方向键交还漫游；Tab 激活则保留键盘焦点。
    if (e.detail && e.target.closest('.hud-edge, #view, #ui-toggle, #prompt')) e.target.closest('button')?.blur();
  }, true);
  const modes = new MutationObserver(() => {
    if (opened && isModalBusy(document, { includeUiHidden: true, includeCruise: true, includeVeil: true })) disclose(null);
  });
  modes.observe(body, { attributes: true, attributeFilter: ['class'] });
  modes.observe(byId('journal'), { attributes: true, attributeFilter: ['open'] });

  fold.addEventListener('click', () => {
    mini.hidden = !mini.hidden;
    fold.setAttribute('aria-expanded', String(!mini.hidden));
    fold.title = mini.hidden ? '展开小图' : '收起小图';
  });
}
