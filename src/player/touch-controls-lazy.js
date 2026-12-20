export function detectTouchViewport(win) {
  if (!win) return false;
  try {
    if (win.matchMedia?.('(pointer: coarse)')?.matches) return true;
  } catch {}
  const maxTouch = win.navigator?.maxTouchPoints ?? 0;
  const width = win.innerWidth ?? 1280;
  return Boolean(maxTouch > 0 && width <= 1024);
}

export function createLazyTouchControls(options = {}) {
  const doc = options.doc ?? globalThis.document;
  const win = options.win ?? globalThis.window;

  let real = null;
  let loadPromise = null;
  let loadToken = 0;
  let disposed = false;
  let coarseQuery = null;
  let environmentBound = false;

  function onFirstTouch() {
    void ensureLoaded();
  }

  function onEnvironmentChange() {
    syncEnvironment();
  }

  function bindEnvironment() {
    if (environmentBound) return;
    environmentBound = true;
    doc?.addEventListener?.('touchstart', onFirstTouch, { passive: true });
    win?.addEventListener?.('resize', onEnvironmentChange);
    win?.addEventListener?.('orientationchange', onEnvironmentChange);
    win?.visualViewport?.addEventListener?.('resize', onEnvironmentChange);
    try {
      coarseQuery = win?.matchMedia?.('(pointer: coarse)') || null;
    } catch {
      coarseQuery = null;
    }
    coarseQuery?.addEventListener?.('change', onEnvironmentChange);
    if (typeof coarseQuery?.addEventListener !== 'function') {
      coarseQuery?.addListener?.(onEnvironmentChange);
    }
  }

  function unbindEnvironment() {
    if (!environmentBound) return;
    environmentBound = false;
    doc?.removeEventListener?.('touchstart', onFirstTouch);
    win?.removeEventListener?.('resize', onEnvironmentChange);
    win?.removeEventListener?.('orientationchange', onEnvironmentChange);
    win?.visualViewport?.removeEventListener?.('resize', onEnvironmentChange);
    coarseQuery?.removeEventListener?.('change', onEnvironmentChange);
    if (typeof coarseQuery?.removeEventListener !== 'function') {
      coarseQuery?.removeListener?.(onEnvironmentChange);
    }
    coarseQuery = null;
  }

  function invalidateLoad() {
    loadToken++;
    loadPromise = null;
  }

  function disposeReal() {
    const stale = real;
    real = null;
    try {
      stale?.dispose?.();
    } catch {}
  }

  function ensureLoaded() {
    if (disposed) return Promise.resolve(null);
    if (real) {
      if (real.enabled || !detectTouchViewport(win)) return Promise.resolve(real);
      // 先前在桌面尺寸下由 touchstart 预载的实例处于关闭态；进入触屏视口时重建为可用布局
      disposeReal();
    }
    if (loadPromise) return loadPromise;

    const token = ++loadToken;
    let pending;
    pending = import('./touch-controls.js')
      .then(mod => {
        if (disposed || token !== loadToken) return null;
        const instance = mod.createTouchControls(options);
        if (disposed || token !== loadToken) {
          try { instance?.dispose?.(); } catch {}
          return null;
        }
        real = instance;
        return real;
      })
      .catch(() => null)
      .finally(() => {
        if (loadPromise === pending) loadPromise = null;
      });
    loadPromise = pending;
    return pending;
  }

  function syncEnvironment() {
    if (disposed) return;
    if (!detectTouchViewport(win)) {
      // 回到桌面视口/精细指针：撤下摇杆与移动布局，恢复桌面 HUD
      if (real?.enabled || loadPromise) {
        invalidateLoad();
        disposeReal();
      }
      return;
    }
    if (real?.enabled) return;
    if (real) disposeReal();
    void ensureLoaded();
  }

  bindEnvironment();
  if (detectTouchViewport(win)) void ensureLoaded();

  return {
    get enabled() { return Boolean(real?.enabled); },
    get loaded() { return Boolean(real); },
    ensureLoaded,
    syncEnvironment,
    update(dt) {
      real?.update?.(dt);
    },
    getStats() {
      if (real) return { loaded: true, ...real.getStats() };
      return { loaded: false, enabled: false, disposed };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      unbindEnvironment();
      invalidateLoad();
      disposeReal();
    }
  };
}
