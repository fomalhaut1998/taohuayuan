// 「行装」设置卷：集中管理视角、灵敏度、纵轴反转、视野广度、画质档位、
// 雅音与分轨混音、字幕字号、减少动态、情境轻引与帧率显示。
// 严格遵循全局单一模态冻结门控（modal-state.js）与无痕模式安全降级。
import { isModalBusy, isControlTarget } from './modal-state.js';

export const SETTINGS_STORAGE_KEY = 'taohua.settings.v1';

export const QUALITY_PRESETS = Object.freeze({
  low: { id: 'low', label: '省电', maxDpr: 1.0, distScale: 0.75 },
  balanced: { id: 'balanced', label: '均衡', maxDpr: 1.5, distScale: 1.0 },
  high: { id: 'high', label: '清雅', maxDpr: 2.0, distScale: 1.1 }
});

export const FONT_SCALES = Object.freeze({
  sm: { id: 'sm', label: '雅小', scale: 0.9 },
  md: { id: 'md', label: '适中', scale: 1.0 },
  lg: { id: 'lg', label: '舒大', scale: 1.18 }
});

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function detectSystemReducedMotion(win) {
  return Boolean(
    win && typeof win.matchMedia === 'function' &&
    win.matchMedia('(prefers-reduced-motion: reduce)')?.matches
  );
}

export function defaultSettings(win = typeof window !== 'undefined' ? window : null) {
  return {
    version: 1,
    defaultView: 'third',
    sensitivity: 1.0,
    invertY: false,
    fov: 62,
    quality: 'balanced',
    fontSize: 'md',
    reducedMotion: detectSystemReducedMotion(win),
    onboardingEnabled: true,
    seenHints: [],
    audioMix: {
      ambience: 1.0,
      music: 1.0,
      voices: 1.0
    }
  };
}

export function sanitizeSettings(raw, win = typeof window !== 'undefined' ? window : null) {
  const base = defaultSettings(win);
  if (!raw || typeof raw !== 'object') return base;
  const out = {
    version: 1,
    defaultView: raw.defaultView === 'first' ? 'first' : 'third',
    sensitivity: Number.isFinite(Number(raw.sensitivity)) ? Math.round(clamp(Number(raw.sensitivity), 0.5, 2.0) * 20) / 20 : base.sensitivity,
    invertY: typeof raw.invertY === 'boolean' ? raw.invertY : base.invertY,
    fov: Number.isFinite(Number(raw.fov)) ? Math.round(clamp(Number(raw.fov), 55, 75)) : base.fov,
    quality: QUALITY_PRESETS[raw.quality] ? raw.quality : base.quality,
    fontSize: FONT_SCALES[raw.fontSize] ? raw.fontSize : base.fontSize,
    reducedMotion: typeof raw.reducedMotion === 'boolean' ? raw.reducedMotion : base.reducedMotion,
    onboardingEnabled: typeof raw.onboardingEnabled === 'boolean' ? raw.onboardingEnabled : base.onboardingEnabled,
    seenHints: Array.isArray(raw.seenHints)
      ? [...new Set(raw.seenHints.filter(s => typeof s === 'string' && s.length > 0 && s.length <= 24))].slice(0, 24)
      : [],
    audioMix: {
      ambience: Number.isFinite(Number(raw.audioMix?.ambience)) ? Math.round(clamp(Number(raw.audioMix.ambience), 0, 1) * 20) / 20 : 1.0,
      music: Number.isFinite(Number(raw.audioMix?.music)) ? Math.round(clamp(Number(raw.audioMix.music), 0, 1) * 20) / 20 : 1.0,
      voices: Number.isFinite(Number(raw.audioMix?.voices)) ? Math.round(clamp(Number(raw.audioMix.voices), 0, 1) * 20) / 20 : 1.0
    }
  };
  return out;
}

export function loadSavedSettings(storage = globalThis.localStorage, win = typeof window !== 'undefined' ? window : null) {
  try {
    const raw = storage?.getItem?.(SETTINGS_STORAGE_KEY);
    if (!raw) return defaultSettings(win);
    return sanitizeSettings(JSON.parse(raw), win);
  } catch (_) {
    return defaultSettings(win);
  }
}

export function createSettings(options = {}) {
  const {
    doc = typeof document !== 'undefined' ? document : null,
    win = typeof window !== 'undefined' ? window : null,
    storage = globalThis.localStorage,
    canvas = doc ? doc.getElementById('scene') : null,
    player = null,
    sound = null,
    onChange = null,
    getFpsMode = null,
    setFpsMode = null,
    onResetHints = null,
    onAudioChanged = null
  } = options;

  let data = loadSavedSettings(storage, win);
  let openState = false;
  let returnFocus = null;
  let returnToRoaming = false;
  let wasLocked = false;
  let disposed = false;

  let openBtn = null;
  let dialog = null;
  let closeBtn = null;
  let refs = {};

  function persist() {
    try {
      storage?.setItem?.(SETTINGS_STORAGE_KEY, JSON.stringify(data));
    } catch (_) { /* 隐私或受限模式静默降级至内存 */ }
  }

  function applyDocumentAppearance() {
    if (!doc) return;
    const scaleSpec = FONT_SCALES[data.fontSize] || FONT_SCALES.md;
    doc.documentElement?.style?.setProperty?.('--ui-font-scale', String(scaleSpec.scale));
    if (data.reducedMotion) doc.body?.classList?.add?.('reduced-motion');
    else doc.body?.classList?.remove?.('reduced-motion');
  }

  function applyAll() {
    applyDocumentAppearance();
    player?.setLookConfig?.({ sensitivityScale: data.sensitivity, invertY: data.invertY });
    player?.setMotionReduced?.(data.reducedMotion);
    sound?.setChannelMix?.(data.audioMix);
    if (typeof onChange === 'function') {
      try { onChange({ ...data, audioMix: { ...data.audioMix }, seenHints: data.seenHints.slice() }); } catch (_) {}
    }
  }

  function update(patch = {}, opts = {}) {
    const merged = {
      ...data,
      ...patch,
      audioMix: patch.audioMix ? { ...data.audioMix, ...patch.audioMix } : { ...data.audioMix }
    };
    data = sanitizeSettings(merged, win);
    persist();
    if (!opts.silent) applyAll();
    if (openState) syncControls();
    return get();
  }

  function get() {
    return {
      ...data,
      audioMix: { ...data.audioMix },
      seenHints: data.seenHints.slice()
    };
  }

  function setSegmented(group, value) {
    if (!group) return;
    const btns = group.querySelectorAll?.('button[data-val]') || [];
    for (const b of btns) {
      const active = b.dataset?.val === String(value);
      b.setAttribute?.('aria-pressed', String(active));
      if (active) b.classList?.add?.('is-active');
      else b.classList?.remove?.('is-active');
    }
  }

  function syncControls() {
    if (!dialog) return;
    setSegmented(refs.viewGroup, player?.state?.view || data.defaultView);
    setSegmented(refs.qualityGroup, data.quality);
    setSegmented(refs.fontGroup, data.fontSize);
    if (typeof getFpsMode === 'function') {
      setSegmented(refs.fpsGroup, String(getFpsMode()));
    }
    if (refs.sensInput) {
      refs.sensInput.value = String(data.sensitivity);
      if (refs.sensVal) refs.sensVal.textContent = data.sensitivity.toFixed(2) + '×';
    }
    if (refs.fovInput) {
      refs.fovInput.value = String(data.fov);
      if (refs.fovVal) refs.fovVal.textContent = data.fov + '°';
    }
    if (refs.invertChk) refs.invertChk.checked = Boolean(data.invertY);
    if (refs.motionChk) refs.motionChk.checked = Boolean(data.reducedMotion);
    if (refs.hintChk) refs.hintChk.checked = Boolean(data.onboardingEnabled);

    const ap = sound?.getAudioPrefs?.();
    if (ap) {
      setSegmented(refs.audioModeGroup, ap.mode);
      const pct = Math.round((ap.muted ? 0 : ap.volume) * 100);
      if (refs.volInput) refs.volInput.value = String(pct);
      if (refs.volVal) refs.volVal.textContent = pct + '%';
    }
    const mix = sound?.getChannelMix?.() || data.audioMix;
    for (const [k, inpKey, valKey] of [
      ['ambience', 'ambInput', 'ambVal'],
      ['music', 'musInput', 'musVal'],
      ['voices', 'vocInput', 'vocVal']
    ]) {
      const pct = Math.round((mix[k] ?? 1) * 100);
      if (refs[inpKey]) refs[inpKey].value = String(pct);
      if (refs[valKey]) refs[valKey].textContent = pct + '%';
    }
  }

  function makeSegGroup(items, onPick) {
    const wrap = doc.createElement('div');
    wrap.className = 'settings__seg';
    wrap.setAttribute?.('role', 'group');
    for (const item of items) {
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = 'settings__seg-btn';
      if (!b.dataset) b.dataset = {};
      b.dataset.val = String(item.val);
      b.setAttribute?.('data-val', String(item.val));
      b.textContent = item.label;
      b.setAttribute?.('aria-pressed', 'false');
      b.addEventListener?.('click', () => onPick(item.val));
      wrap.appendChild(b);
    }
    return wrap;
  }

  function makeRow(labelText, descText, controlEl) {
    const row = doc.createElement('div');
    row.className = 'settings__row';
    const meta = doc.createElement('div');
    meta.className = 'settings__meta';
    const lbl = doc.createElement('span');
    lbl.className = 'settings__label';
    lbl.textContent = labelText;
    meta.appendChild(lbl);
    if (descText) {
      const desc = doc.createElement('span');
      desc.className = 'settings__desc';
      desc.textContent = descText;
      meta.appendChild(desc);
    }
    row.appendChild(meta);
    row.appendChild(controlEl);
    return row;
  }

  function makeRange(min, max, step, onInput) {
    const wrap = doc.createElement('div');
    wrap.className = 'settings__range-wrap';
    const input = doc.createElement('input');
    input.type = 'range';
    input.className = 'settings__range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    const val = doc.createElement('span');
    val.className = 'settings__val';
    input.addEventListener?.('input', () => onInput(Number(input.value), val));
    wrap.appendChild(input);
    wrap.appendChild(val);
    return { wrap, input, val };
  }

  function makeToggle(ariaLabel, onToggle) {
    const label = doc.createElement('label');
    label.className = 'settings__switch';
    const input = doc.createElement('input');
    input.type = 'checkbox';
    input.setAttribute?.('aria-label', ariaLabel);
    const track = doc.createElement('span');
    track.className = 'settings__switch-track';
    input.addEventListener?.('change', () => onToggle(Boolean(input.checked)));
    label.appendChild(input);
    label.appendChild(track);
    return { label, input };
  }

  function buildUi() {
    if (!doc || typeof doc.createElement !== 'function') return;

    // 顶栏按钮「行装」
    openBtn = doc.getElementById?.('settings-open');
    if (!openBtn) {
      openBtn = doc.createElement('button');
      openBtn.id = 'settings-open';
      openBtn.className = 'settings-open';
      openBtn.type = 'button';
      openBtn.setAttribute?.('aria-keyshortcuts', ',');
      openBtn.setAttribute?.('title', '行装设置（按 , 打开）');
      openBtn.innerHTML = '行装 <span>,</span>';
      const dockHost = doc.getElementById?.('hud-top-dock') || doc.body;
      dockHost?.appendChild?.(openBtn);
    }
    openBtn.addEventListener?.('click', () => open(false));

    // 原生 dialog 模态卷
    dialog = doc.getElementById?.('settings-dialog');
    if (!dialog) {
      dialog = doc.createElement('dialog');
      dialog.id = 'settings-dialog';
      dialog.className = 'settings-dialog';
      dialog.setAttribute?.('aria-labelledby', 'settings-title');
      doc.body?.appendChild?.(dialog);
    }
    dialog.textContent = '';

    const head = doc.createElement('header');
    head.className = 'settings__head';
    const headLeft = doc.createElement('div');
    const eyebrow = doc.createElement('p');
    eyebrow.className = 'settings__eyebrow';
    eyebrow.textContent = '桃源 · 游具行装';
    const title = doc.createElement('h2');
    title.id = 'settings-title';
    title.textContent = '行装';
    headLeft.appendChild(eyebrow);
    headLeft.appendChild(title);
    closeBtn = doc.createElement('button');
    closeBtn.id = 'settings-close';
    closeBtn.className = 'settings__close';
    closeBtn.type = 'button';
    closeBtn.setAttribute?.('aria-label', '关闭行装');
    closeBtn.textContent = '合';
    closeBtn.addEventListener?.('click', close);
    head.appendChild(headLeft);
    head.appendChild(closeBtn);
    dialog.appendChild(head);

    const body = doc.createElement('div');
    body.className = 'settings__body';

    // 一、视角与操控
    const secLook = doc.createElement('section');
    secLook.className = 'settings__section';
    const hLook = doc.createElement('h3');
    hLook.textContent = '视角与步履';
    secLook.appendChild(hLook);

    refs.viewGroup = makeSegGroup(
      [{ val: 'third', label: '第三人称' }, { val: 'first', label: '第一人称' }],
      val => {
        player?.setView?.(val, false);
        update({ defaultView: val });
      }
    );
    secLook.appendChild(makeRow('默认视角', '与 V 键切换同步记忆', refs.viewGroup));

    const sens = makeRange(0.5, 2.0, 0.05, v => update({ sensitivity: v }));
    refs.sensInput = sens.input; refs.sensVal = sens.val;
    secLook.appendChild(makeRow('环顾灵敏度', '鼠标与触屏划屏转向速度', sens.wrap));

    const inv = makeToggle('纵轴反转', checked => update({ invertY: checked }));
    refs.invertChk = inv.input;
    secLook.appendChild(makeRow('纵轴反转', '上下环顾方向对调', inv.label));

    const motion = makeToggle('减少动态', checked => update({ reducedMotion: checked }));
    refs.motionChk = motion.input;
    secLook.appendChild(makeRow('减少动态', '缓和步履起伏、舟行摇摆与界面动效', motion.label));
    body.appendChild(secLook);

    // 二、画卷与视野
    const secVis = doc.createElement('section');
    secVis.className = 'settings__section';
    const hVis = doc.createElement('h3');
    hVis.textContent = '山水画幅';
    secVis.appendChild(hVis);

    const fov = makeRange(55, 75, 1, v => update({ fov: v }));
    refs.fovInput = fov.input; refs.fovVal = fov.val;
    secVis.appendChild(makeRow('视野广度', '调节远近取景张角（55°–75°）', fov.wrap));

    refs.qualityGroup = makeSegGroup(
      [
        { val: 'low', label: '省电' },
        { val: 'balanced', label: '均衡' },
        { val: 'high', label: '清雅' }
      ],
      val => update({ quality: val })
    );
    secVis.appendChild(makeRow('画质档位', '自动平衡清晰度与远景视距', refs.qualityGroup));

    refs.fpsGroup = makeSegGroup(
      [
        { val: '2', label: '隐去' },
        { val: '0', label: '角标' },
        { val: '1', label: '详览' }
      ],
      val => {
        setFpsMode?.(Number(val));
        syncControls();
      }
    );
    secVis.appendChild(makeRow('帧率显示', '默认隐去，亦可用 F 键随时切换', refs.fpsGroup));
    body.appendChild(secVis);

    // 三、雅音声景
    const secAudio = doc.createElement('section');
    secAudio.className = 'settings__section';
    const hAudio = doc.createElement('h3');
    hAudio.textContent = '雅音声景';
    secAudio.appendChild(hAudio);

    refs.audioModeGroup = makeSegGroup(
      [
        { val: 'full', label: '畅响' },
        { val: 'soft', label: '轻音' },
        { val: 'mute', label: '寂静' }
      ],
      val => {
        sound?.unlock?.();
        if (val === 'mute') sound?.setUserMuted?.(true);
        else if (val === 'soft') sound?.setUserVolume?.(0.42);
        else sound?.setUserVolume?.(1.0);
        onAudioChanged?.();
        syncControls();
      }
    );
    secAudio.appendChild(makeRow('雅音三档', '与 N 键、右上雅音栏联动', refs.audioModeGroup));

    const vol = makeRange(0, 100, 2, v => {
      sound?.unlock?.();
      sound?.setUserVolume?.(v / 100);
      onAudioChanged?.();
      syncControls();
    });
    refs.volInput = vol.input; refs.volVal = vol.val;
    secAudio.appendChild(makeRow('主音量', '连续调节总响度', vol.wrap));

    const amb = makeRange(0, 100, 5, v => update({ audioMix: { ambience: v / 100 } }));
    refs.ambInput = amb.input; refs.ambVal = amb.val;
    secAudio.appendChild(makeRow('山水环境', '风声、溪水、林雨与松涛', amb.wrap));

    const mus = makeRange(0, 100, 5, v => update({ audioMix: { music: v / 100 } }));
    refs.musInput = mus.input; refs.musVal = mus.val;
    secAudio.appendChild(makeRow('琴箫雅乐', '古琴、洞箫与远山清磬', mus.wrap));

    const voc = makeRange(0, 100, 5, v => update({ audioMix: { voices: v / 100 } }));
    refs.vocInput = voc.input; refs.vocVal = voc.val;
    secAudio.appendChild(makeRow('乡邻禽鸟', '村人应答、鸡犬鸣吠与鸟雀', voc.wrap));
    body.appendChild(secAudio);

    // 四、文字与轻引
    const secText = doc.createElement('section');
    secText.className = 'settings__section';
    const hText = doc.createElement('h3');
    hText.textContent = '文字与轻引';
    secText.appendChild(hText);

    refs.fontGroup = makeSegGroup(
      [
        { val: 'sm', label: '雅小' },
        { val: 'md', label: '适中' },
        { val: 'lg', label: '舒大' }
      ],
      val => update({ fontSize: val })
    );
    secText.appendChild(makeRow('字幕与对白字号', '缩放原文字幕、村人叙话与识物注记', refs.fontGroup));

    const hintTgl = makeToggle('情境轻引提示', checked => update({ onboardingEnabled: checked }));
    refs.hintChk = hintTgl.input;
    secText.appendChild(makeRow('情境轻引提示', '初遇新场景时轻声提示一次', hintTgl.label));
    body.appendChild(secText);

    dialog.appendChild(body);

    const foot = doc.createElement('footer');
    foot.className = 'settings__foot';
    const resetHintsBtn = doc.createElement('button');
    resetHintsBtn.type = 'button';
    resetHintsBtn.id = 'settings-reset-hints';
    resetHintsBtn.textContent = '重示新手轻引';
    resetHintsBtn.addEventListener?.('click', () => {
      update({ onboardingEnabled: true, seenHints: [] });
      onResetHints?.();
      if (refs.statusEl) refs.statusEl.textContent = '已重置轻引提示，合卷后随行再现。';
    });
    const resetAllBtn = doc.createElement('button');
    resetAllBtn.type = 'button';
    resetAllBtn.id = 'settings-reset-all';
    resetAllBtn.textContent = '恢复默认行装';
    resetAllBtn.addEventListener?.('click', () => {
      const fresh = defaultSettings(win);
      data = fresh;
      persist();
      player?.setView?.(fresh.defaultView, false);
      setFpsMode?.(2);
      sound?.setUserVolume?.(0.42);
      onAudioChanged?.();
      applyAll();
      syncControls();
      if (refs.statusEl) refs.statusEl.textContent = '已恢复默认行装，不影响游记与画卷。';
    });
    const statusEl = doc.createElement('span');
    statusEl.className = 'settings__status';
    statusEl.setAttribute?.('role', 'status');
    refs.statusEl = statusEl;
    foot.appendChild(resetHintsBtn);
    foot.appendChild(resetAllBtn);
    foot.appendChild(statusEl);
    dialog.appendChild(foot);

    dialog.addEventListener?.('click', ev => {
      if (ev.target === dialog) close();
    });
    dialog.addEventListener?.('close', () => {
      openState = false;
      doc.body?.classList?.remove?.('settings-open');
      player?.clearInput?.();
      const relock = wasLocked;
      wasLocked = false;
      if (returnToRoaming) {
        canvas?.focus?.({ preventScroll: true });
      } else if (returnFocus && returnFocus !== canvas && returnFocus.focus) {
        returnFocus.focus();
      } else {
        openBtn?.focus?.();
      }
      if (relock) {
        canvas?.focus?.({ preventScroll: true });
        try { Promise.resolve(canvas?.requestPointerLock?.()).catch?.(() => {}); } catch (_) {}
      }
    });
  }

  function open(fromKeyboard = false) {
    if (disposed || openState) return false;
    if (doc && isModalBusy(doc, { ignore: 'settings-open', includeVeil: true })) return false;
    returnFocus = doc?.activeElement || null;
    returnToRoaming = fromKeyboard === true && (returnFocus === doc?.body || returnFocus === canvas);
    wasLocked = Boolean(canvas && doc?.pointerLockElement === canvas);
    player?.clearInput?.();
    try { if (doc?.pointerLockElement) doc.exitPointerLock?.(); } catch (_) {}
    openState = true;
    doc?.body?.classList?.add?.('settings-open');
    if (refs.statusEl) refs.statusEl.textContent = '';
    syncControls();
    if (dialog) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute?.('open', '');
    }
    closeBtn?.focus?.();
    return true;
  }

  function close() {
    if (!openState) return false;
    openState = false;
    doc?.body?.classList?.remove?.('settings-open');
    player?.clearInput?.();
    if (dialog) {
      if (typeof dialog.close === 'function' && dialog.open) dialog.close();
      else dialog.removeAttribute?.('open');
    }
    return true;
  }

  function onKeyDown(e) {
    if (!e || disposed) return;
    if (openState) {
      if ((e.code === 'Comma' || e.code === 'Escape') && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault?.();
        close();
      }
      e.stopImmediatePropagation?.();
      return;
    }
    if (e.code === 'Comma' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !isControlTarget(e.target)) {
      if (doc && isModalBusy(doc, { ignore: 'settings-open', includeVeil: true })) return;
      e.preventDefault?.();
      open(true);
    }
  }

  buildUi();
  applyAll();
  win?.addEventListener?.('keydown', onKeyDown, true);

  function dispose() {
    if (disposed) return;
    disposed = true;
    win?.removeEventListener?.('keydown', onKeyDown, true);
    close();
    openBtn?.remove?.();
    dialog?.remove?.();
  }

  return {
    get,
    update,
    open,
    close,
    isOpen: () => openState,
    getQualityPreset: () => QUALITY_PRESETS[data.quality] || QUALITY_PRESETS.balanced,
    syncControls,
    dispose
  };
}
