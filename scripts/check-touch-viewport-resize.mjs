import assert from 'node:assert/strict';
import { createLazyTouchControls, detectTouchViewport } from '../src/player/touch-controls-lazy.js';

function makeClassList() {
  const set = new Set();
  return {
    add: (...names) => names.forEach(name => set.add(name)),
    remove: (...names) => names.forEach(name => set.delete(name)),
    contains: name => set.has(name)
  };
}

function makeNode(tag, id = '') {
  const listeners = new Map();
  const node = {
    tagName: String(tag).toUpperCase(),
    id,
    children: [],
    parentNode: null,
    classList: makeClassList(),
    style: { setProperty() {}, removeProperty() {} },
    attributes: new Map(),
    hidden: false,
    textContent: '',
    title: '',
    type: '',
    setAttribute(key, value) { this.attributes.set(key, String(value)); },
    appendChild(child) {
      if (child.parentNode) child.remove();
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    remove() {
      if (!this.parentNode) return;
      this.parentNode.children = this.parentNode.children.filter(child => child !== this);
      this.parentNode = null;
    },
    contains(other) {
      for (let cur = other; cur; cur = cur.parentNode) if (cur === this) return true;
      return false;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    querySelectorAll() { return []; }
  };
  return node;
}

function findById(root, id) {
  if (root.id === id) return root;
  for (const child of root.children) {
    const hit = findById(child, id);
    if (hit) return hit;
  }
  return null;
}

function createDynamicEnv({ width = 1366, height = 768, coarse = false, maxTouchPoints = 0 } = {}) {
  const head = makeNode('head');
  const body = makeNode('body');
  const docListeners = new Map();
  const winListeners = new Map();
  const mediaQueries = new Map();
  const doc = {
    head,
    body,
    hidden: false,
    createElement(tag) { return makeNode(tag); },
    getElementById(id) { return findById(head, id) || findById(body, id); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); }
  };
  const win = {
    innerWidth: width,
    innerHeight: height,
    devicePixelRatio: 1,
    navigator: { maxTouchPoints },
    matchMedia(query) {
      if (!mediaQueries.has(query)) {
        const listeners = new Set();
        const mql = {
          media: query,
          matches: query === '(pointer: coarse)' ? Boolean(coarse) : false,
          addEventListener(type, fn) { if (type === 'change') listeners.add(fn); },
          removeEventListener(type, fn) { if (type === 'change') listeners.delete(fn); },
          emit() { for (const fn of [...listeners]) fn({ matches: mql.matches, media: query }); }
        };
        mediaQueries.set(query, mql);
      }
      return mediaQueries.get(query);
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); }
  };

  function setViewport({ width: nextWidth = win.innerWidth, height: nextHeight = win.innerHeight, coarse: nextCoarse = coarse } = {}) {
    win.innerWidth = nextWidth;
    win.innerHeight = nextHeight;
    if (Boolean(nextCoarse) !== Boolean(coarse)) {
      coarse = Boolean(nextCoarse);
      const mql = mediaQueries.get('(pointer: coarse)');
      if (mql) {
        mql.matches = coarse;
        mql.emit();
      }
    }
    for (const fn of [...(winListeners.get('resize') || [])]) fn({ type: 'resize' });
  }

  return {
    doc,
    win,
    head,
    body,
    setViewport,
    makeNode,
    player: { state: {}, setTouchMove() {}, setTouchSprint() {}, addTouchLook() {}, triggerJump() {} }
  };
}

async function flushLoad() {
  for (let i = 0; i < 8; i++) await Promise.resolve();
}

// 1. 触屏笔记本（精细指针 + 有触点）：缩到手机宽度才出现触屏控件，展回桌面即撤下并恢复桌面 HUD
{
  const env = createDynamicEnv({ width: 1366, height: 768, coarse: false, maxTouchPoints: 5 });
  const canvas = env.makeNode('canvas');
  const lazy = createLazyTouchControls({ canvas, player: env.player, doc: env.doc, win: env.win });
  assert.equal(detectTouchViewport(env.win), false);
  assert.equal(lazy.loaded, false, 'wide desktop touch-capable viewport starts without touch controls');

  env.setViewport({ width: 390, height: 844 });
  await lazy.ensureLoaded();
  await flushLoad();
  assert.equal(lazy.enabled, true, 'narrowing into a phone-width viewport loads enabled touch controls');
  assert.ok(env.doc.getElementById('touch-controls'), 'joystick DOM mounts after narrowing');
  assert.equal(env.doc.getElementById('touch-stick'), env.doc.getElementById('touch-controls')?.children[1], 'stick belongs to touch controls');
  assert.equal(env.body.classList.contains('touch-active'), true, 'body.touch-active is set in touch viewport');

  env.setViewport({ width: 1366, height: 768 });
  assert.equal(lazy.enabled, false, 'widening back to desktop disables touch controls');
  assert.equal(lazy.loaded, false, 'desktop switch tears down the real touch instance');
  assert.equal(env.doc.getElementById('touch-controls'), null, 'widening removes joystick and touch DOM');
  assert.equal(env.body.classList.contains('touch-active'), false, 'widening restores desktop HUD class state');

  env.setViewport({ width: 390, height: 844 });
  await lazy.ensureLoaded();
  await flushLoad();
  assert.equal(lazy.enabled, true, 'shrinking again reliably remounts touch controls');
  assert.ok(env.doc.getElementById('touch-controls'), 'joystick DOM returns with touch viewport');
  assert.equal(env.body.classList.contains('touch-active'), true);

  lazy.dispose();
  assert.equal(env.doc.getElementById('touch-controls'), null);
  assert.equal(env.doc.getElementById('touch-controls-styles'), null);
  assert.equal(env.body.classList.contains('touch-active'), false);
}

// 2. 模拟设备模式：粗指针 -> 精细指针切换时同样撤下摇杆，切回粗指针可重新挂载
{
  const env = createDynamicEnv({ width: 390, height: 844, coarse: true, maxTouchPoints: 5 });
  const canvas = env.makeNode('canvas');
  const lazy = createLazyTouchControls({ canvas, player: env.player, doc: env.doc, win: env.win });
  await lazy.ensureLoaded();
  await flushLoad();
  assert.equal(lazy.enabled, true, 'coarse pointer starts with touch controls');
  assert.ok(env.doc.getElementById('touch-controls'));

  env.setViewport({ width: 1366, height: 768, coarse: false });
  await flushLoad();
  assert.equal(lazy.enabled, false, 'switching back to fine pointer disables touch controls');
  assert.equal(env.doc.getElementById('touch-controls'), null, 'fine pointer removes touch DOM');
  assert.equal(env.body.classList.contains('touch-active'), false);

  env.setViewport({ width: 390, height: 844, coarse: true });
  await lazy.ensureLoaded();
  await flushLoad();
  assert.equal(lazy.enabled, true, 'coarse pointer again remounts touch controls');
  assert.ok(env.doc.getElementById('touch-controls'));
  lazy.dispose();
}

// 3. 无触点的普通电脑缩窄也不应凭空出现摇杆
{
  const env = createDynamicEnv({ width: 1366, height: 768, coarse: false, maxTouchPoints: 0 });
  const canvas = env.makeNode('canvas');
  const lazy = createLazyTouchControls({ canvas, player: env.player, doc: env.doc, win: env.win });
  env.setViewport({ width: 390, height: 844 });
  await flushLoad();
  assert.equal(detectTouchViewport(env.win), false);
  assert.equal(lazy.loaded, false, 'non-touch desktop narrowing never loads touch controls');
  assert.equal(env.doc.getElementById('touch-controls'), null);
  lazy.dispose();
}

// 4. 触屏笔记本在稍宽的桌面尺寸下预载只会得到关闭态实例；缩到手机宽度后按需重建为可用摇杆
{
  const env = createDynamicEnv({ width: 1100, height: 768, coarse: false, maxTouchPoints: 5 });
  const canvas = env.makeNode('canvas');
  const lazy = createLazyTouchControls({ canvas, player: env.player, doc: env.doc, win: env.win });
  assert.equal(detectTouchViewport(env.win), false, 'touch-capable laptop at 1100px remains desktop viewport');
  await lazy.ensureLoaded();
  await flushLoad();
  assert.equal(lazy.loaded, true, 'touchstart-style preload imports the module');
  assert.equal(lazy.enabled, false, 'touch controls stay disabled in the desktop viewport');
  assert.equal(env.doc.getElementById('touch-controls'), null);
  assert.equal(env.body.classList.contains('touch-active'), false);

  env.setViewport({ width: 390, height: 844 });
  await lazy.ensureLoaded();
  await flushLoad();
  assert.equal(lazy.enabled, true, 'narrowing past the threshold rebuilds the disabled instance as enabled');
  assert.ok(env.doc.getElementById('touch-controls'));
  assert.equal(env.body.classList.contains('touch-active'), true);
  lazy.dispose();
}

console.log('PASS check-touch-viewport-resize: touch controls follow phone/desktop viewport and coarse/fine pointer transitions');
