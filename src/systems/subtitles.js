import { isModalBusy } from './modal-state.js';

// 只在字幕真正可见时计时；可从游记重新观看。
export function createSubtitles(cfg, onShow) {
  let shownNotified = false;
  const el = document.getElementById('subtitle');
  let elapsed = 0;
  let running = true;
  let last = performance.now();
  if (!el) return { replay: function () {}, dispose: function () {} };
  el.textContent = cfg.text;
  function visible() {
    const classes = document.body.classList;
    return !document.hidden && document.hasFocus?.() !== false && !classes.contains('talk-open') &&
      !classes.contains('hud-reading') && !isModalBusy(document, { includeCruise: true, includeUiHidden: true });
  }
  const hasCurtain = () => !!document.querySelector('.ink-curtain-half');
  let lastShown = false;
  let lastDuration = '';
  function setShown(on, durStr) {
    if (durStr && durStr !== lastDuration) {
      lastDuration = durStr;
      el.style.transitionDuration = durStr;
    }
    if (on === lastShown) return;
    lastShown = on;
    if (on) el.classList.add('show');
    else el.classList.remove('show');
  }
  let timer = 0;
  function stopTimer() {
    if (timer) { clearInterval(timer); timer = 0; }
  }
  function startTimer() {
    if (!timer) timer = setInterval(tick, 100);
  }
  function tick() {
    const now = performance.now();
    const dt = Math.min(now - last, 150);
    last = now;
    if (!running) { stopTimer(); return; }
    if (!visible()) return;
    if (hasCurtain() && !document.body.classList.contains('curtain-open')) {
      setShown(true, '1200ms');
      return;
    }
    elapsed += dt;
    if (elapsed >= cfg.delay && elapsed < cfg.delay + cfg.fadeIn + cfg.hold) {
      setShown(true, cfg.fadeIn + 'ms');
      if (!shownNotified) {
        shownNotified = true;
        onShow?.();
      }
    } else if (elapsed >= cfg.delay + cfg.fadeIn + cfg.hold) {
      setShown(false, cfg.fadeOut + 'ms');
      running = false;
      stopTimer();
    }
  }
  startTimer();
  return {
    replay: function () { elapsed = 0; last = performance.now(); running = true; shownNotified = false; setShown(false); startTimer(); },
    dispose: function () { stopTimer(); running = false; setShown(false); }
  };
}
