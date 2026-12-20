// 分阶段情境轻引：首屏不再堆满快捷键，而是随旅人脚步在恰当情境下柔声提醒一次，
// 不打断操作、不弹模态窗、4.6 秒后自然隐去，玩家主动用过该键则直接静默习得。
import { isModalBusy } from './modal-state.js';

export const ONBOARDING_HINTS = Object.freeze([
  {
    id: 'walk',
    text: 'WASD 漫步溪岸 · 空格轻跃低障 · V 切换第一/三人称',
    touchText: '左推摇杆漫步 · 划屏环顾 · 点右上「跃」轻越低障'
  },
  {
    id: 'talk',
    text: '交谈时可按数字键选择答语',
    touchText: '交谈时可轻点答语，续听乡邻往事'
  },
  {
    id: 'discover',
    text: '凝望草木禽兽，按 G 近观识物并收入图鉴',
    touchText: '望见近处草木生灵，轻点「识」收入图鉴'
  },
  {
    id: 'valley',
    text: '初入桃源，可按 M 展舆图 · Q 阅简册 · J 翻游记',
    touchText: '点左上朱印阅游记、简册，点小图展舆图'
  },
  {
    id: 'music',
    text: '既已落座，可按 1–5 轻抚五声琴音相和',
    touchText: '既已落座，可轻触屏下五声琴音相和'
  },
  {
    id: 'quiet',
    text: '夜色或清幽处，按 C 驻足静听山水清音',
    touchText: '夜色或清幽处，轻点「静」驻足细听山水清音'
  },
  {
    id: 'scroll',
    text: '欲留此间山水，按 O 入丹青画卷 · ? 查全部小笺 · , 调行装',
    touchText: '点左上朱印，选「丹青」截画题跋，选「行装」调视角与雅音'
  }
]);

const HINT_BY_ID = Object.freeze(Object.fromEntries(ONBOARDING_HINTS.map(h => [h.id, h])));

const KEY_MARKS = Object.freeze({
  KeyV: 'walk',
  Space: 'walk',
  KeyE: 'talk',
  KeyG: 'discover',
  KeyM: 'valley',
  KeyQ: 'valley',
  KeyJ: 'valley',
  Digit1: 'music',
  Digit2: 'music',
  Digit3: 'music',
  Digit4: 'music',
  Digit5: 'music',
  KeyC: 'quiet',
  KeyO: 'scroll',
  Comma: 'scroll'
});

export function createOnboardingHints(options = {}) {
  const {
    doc = typeof document !== 'undefined' ? document : null,
    win = typeof window !== 'undefined' ? window : null,
    el = doc ? doc.getElementById('onboarding-toast') : null,
    textEl = doc ? doc.getElementById('onboarding-toast-text') : null,
    isTouch = () => Boolean(doc?.body?.classList?.contains?.('touch-active')),
    initialSeen = [],
    initialEnabled = true,
    onSeenChange = null,
    cooldownSec = 9.0,
    displayMs = 4600
  } = options;

  const seen = new Set(Array.isArray(initialSeen) ? initialSeen.filter(id => Boolean(HINT_BY_ID[id])) : []);
  let enabled = initialEnabled !== false;
  let active = false;
  let activeId = null;
  let cooldown = 4.0;
  let hideTimer = 0;
  let cleanTimer = 0;
  let disposed = false;

  // 触发状态记忆（热路径零分配）
  let wasAboard = null;
  let roamSeconds = 0;
  let pollAccum = 0;

  function notifySeen() {
    if (typeof onSeenChange === 'function') {
      try { onSeenChange([...seen]); } catch (_) {}
    }
  }

  function hideNow() {
    if (hideTimer && win?.clearTimeout) { win.clearTimeout(hideTimer); hideTimer = 0; }
    if (cleanTimer && win?.clearTimeout) { win.clearTimeout(cleanTimer); cleanTimer = 0; }
    active = false;
    activeId = null;
    if (el) {
      el.classList?.remove?.('show');
      if (win?.setTimeout) {
        cleanTimer = win.setTimeout(() => {
          cleanTimer = 0;
          if (!active && el) el.hidden = true;
        }, 520);
      } else {
        el.hidden = true;
      }
    }
  }

  function markSeen(id) {
    if (!HINT_BY_ID[id]) return false;
    if (seen.has(id)) return false;
    seen.add(id);
    if (activeId === id) hideNow();
    notifySeen();
    return true;
  }

  function canDisplay() {
    if (disposed || !enabled || active || cooldown > 0) return false;
    if (!doc) return true;
    if (doc.body?.classList?.contains?.('ui-hidden')) return false;
    if (doc.body?.classList?.contains?.('god-flight')) return false;
    if (doc.body?.classList?.contains?.('cruise-active')) return false;
    const welcome = doc.getElementById?.('entry-welcome-guide');
    if (welcome && !welcome.hidden && welcome.classList?.contains?.('show')) return false;
    if (doc.body?.classList?.contains?.('hud-reading')) return false;
    for (const busyId of ['talk', 'plain', 'subtitle', 'mystery-note', 'ambient-whisper']) {
      if (doc.getElementById?.(busyId)?.classList?.contains?.('show')) return false;
    }
    if (isModalBusy(doc, { includeVeil: true, includeCruise: true })) return false;
    return true;
  }

  function trigger(id) {
    const spec = HINT_BY_ID[id];
    if (!spec || seen.has(id) || !canDisplay()) return false;
    seen.add(id);
    notifySeen();
    active = true;
    activeId = id;
    cooldown = cooldownSec;
    const msg = isTouch() ? spec.touchText : spec.text;
    if (textEl) textEl.textContent = msg;
    if (el) {
      if (cleanTimer && win?.clearTimeout) { win.clearTimeout(cleanTimer); cleanTimer = 0; }
      el.hidden = false;
      if (win?.setTimeout) {
        win.setTimeout(() => { if (!disposed && active && el) el.classList?.add?.('show'); }, 24);
        hideTimer = win.setTimeout(() => { hideTimer = 0; hideNow(); }, displayMs);
      } else {
        el.classList?.add?.('show');
      }
    }
    return true;
  }

  function setEnabled(on) {
    enabled = Boolean(on);
    if (!enabled && active) hideNow();
  }

  function reset() {
    seen.clear();
    cooldown = 2.0;
    roamSeconds = 0;
    wasAboard = null;
    if (active) hideNow();
    notifySeen();
  }

  function update(dt, ctx = {}) {
    if (disposed || !enabled || !Number.isFinite(dt) || dt <= 0) return;
    if (cooldown > 0) cooldown = Math.max(0, cooldown - dt);
    if (!ctx.curtainOpen) return;
    roamSeconds += dt;
    pollAccum += dt;
    if (pollAccum < 0.45) return;
    pollAccum = 0;

    const aboard = Boolean(ctx.aboardSkiff);
    if (wasAboard === true && !aboard) {
      if (trigger('walk')) { wasAboard = aboard; return; }
    }
    wasAboard = aboard;

    if (!canDisplay()) return;

    // 按自然情境优先级依次检查
    if (!seen.has('music') && ctx.seated) {
      if (trigger('music')) return;
    }
    if (!seen.has('discover') && ctx.hasDiscoveryLabel) {
      if (trigger('discover')) return;
    }
    if (!seen.has('talk') && ctx.nearTalker) {
      if (trigger('talk')) return;
    }
    if (!seen.has('valley') && ctx.inValley) {
      if (trigger('valley')) return;
    }
    if (!seen.has('quiet') && (ctx.isNight || ctx.nearQuietSpot)) {
      if (trigger('quiet')) return;
    }
    if (!seen.has('walk') && !aboard && roamSeconds > 8) {
      if (trigger('walk')) return;
    }
    if (!seen.has('scroll') && roamSeconds > 55) {
      trigger('scroll');
    }
  }

  function onKeyDown(e) {
    if (!e || disposed || e.ctrlKey || e.metaKey || e.altKey) return;
    const id = KEY_MARKS[e.code];
    if (id && !seen.has(id)) {
      // 玩家主动按过快捷键即视为已熟悉
      if (doc?.body?.classList?.contains?.('curtain-open')) {
        markSeen(id);
      }
    }
  }

  win?.addEventListener?.('keydown', onKeyDown, true);

  function dispose() {
    if (disposed) return;
    disposed = true;
    win?.removeEventListener?.('keydown', onKeyDown, true);
    hideNow();
  }

  return {
    trigger,
    markSeen,
    setEnabled,
    isEnabled: () => enabled,
    getSeen: () => [...seen],
    reset,
    update,
    isActive: () => active,
    dispose
  };
}
