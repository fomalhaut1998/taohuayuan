import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSettings, SETTINGS_STORAGE_KEY, defaultSettings } from '../src/systems/settings.js';
import { createSessionResume, SESSION_STORAGE_KEY, formatResumeLabel, sanitizeSession } from '../src/systems/session-resume.js';
import { createOnboardingHints } from '../src/systems/onboarding-hints.js';
import { isModalBusy, isWorldFrozen, MODAL_BODY_CLASSES } from '../src/systems/modal-state.js';
import { createOpeningCurtain } from '../src/systems/opening-curtain.js';
import { createJournal } from '../src/systems/journal.js';
import { installDOM } from './helpers/field-guide-dom.mjs';

const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const styleCss = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
const mainSrc = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const briefMd = readFileSync(new URL('../PROJECT_BRIEF.md', import.meta.url), 'utf8');

// 1. HTML / CSS / Brief 契约：默认第三人称、FPS 默认隐去、去掉箭头、设计变量、楷体栈、持久化清单登记
assert.ok(indexHtml.includes('id="view-name">第三人称<'), 'index.html defaults #view-name to 第三人称');
assert.ok(indexHtml.includes('class="view view--third"'), 'index.html carries default view--third class');
assert.match(indexHtml, /<div id="fps"[^>]*\bhidden\b/, 'index.html hides #fps by default');
assert.ok(!indexHtml.includes('→</span>'), 'cover enter CTA drops raw arrow');
assert.ok(!indexHtml.includes('GitHub 仓库 ↗'), 'epilogue repo link drops raw arrow');
assert.ok(indexHtml.includes('id="cover-resume-btn"'), 'index.html provides resume CTA on cover');
assert.ok(indexHtml.includes('id="onboarding-toast"'), 'index.html provides contextual onboarding toast');
assert.ok(indexHtml.includes('id="journal-export"') && indexHtml.includes('id="journal-import"'), 'index.html provides journal backup actions');
assert.ok(indexHtml.includes('id="journal-clear-confirm"'), 'index.html provides paper-styled inline clear confirm');
assert.ok(styleCss.includes(':root {') && styleCss.includes('--font-kai:') && styleCss.includes('--ui-font-scale:'), 'style.css defines design tokens and font variables');
assert.ok(styleCss.includes('.hint__group--detail { display: none; }'), 'style.css collapses detail shortcuts by default');
assert.ok(styleCss.includes('#hud-top-dock > #settings-open { order: 5; }'), 'style.css orders #settings-open in #hud-top-dock');
assert.ok(briefMd.includes(SETTINGS_STORAGE_KEY) && briefMd.includes(SESSION_STORAGE_KEY), 'PROJECT_BRIEF registers new persistence keys');
assert.ok(mainSrc.includes('let fpsMode = 2;'), 'main.js defaults fpsMode to hidden (2)');
assert.ok(mainSrc.includes('settings?.isOpen?.()'), 'main.js includes settings in unified dt=0 freeze gate');
assert.ok(MODAL_BODY_CLASSES.includes('settings-open'), 'modal-state registers settings-open');

// 2. 模拟存储工具（含无痕模式抛错兜底）
function makeStorage(fail = false) {
  const map = new Map();
  return {
    getItem(k) { if (fail) throw new Error('denied'); return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { if (fail) throw new Error('quota'); map.set(k, String(v)); },
    removeItem(k) { if (fail) throw new Error('denied'); map.delete(k); },
    _map: map
  };
}

// 3. 「行装」设置卷：持久读写、实时同步、模态冻结与无痕降级
const dom = installDOM();
dom.journalMarkup();
const dock = dom.doc.createElement('nav');
dock.id = 'hud-top-dock';
dom.doc.body.append(dock);
dom.doc.documentElement = { style: { props: {}, setProperty(k, v) { this.props[k] = v; } } };
dom.doc.hasFocus = () => true;
dom.doc.hidden = false;

const store = makeStorage();
let appliedCfg = null;
let fpsVal = 2;
let lookCfg = null;
let reducedFlag = false;
let audioVol = 0.42;
let audioMuted = false;
let audioMix = { ambience: 1, music: 1, voices: 1 };
const mockPlayer = {
  state: { view: 'third' },
  clearInput() {},
  setView(v) { this.state.view = v; },
  setLookConfig(c) { lookCfg = c; },
  setMotionReduced(on) { reducedFlag = Boolean(on); }
};
const mockSound = {
  unlock() {},
  getAudioPrefs() { return { mode: audioMuted ? 'mute' : (audioVol < 0.72 ? 'soft' : 'full'), volume: audioVol, muted: audioMuted }; },
  setUserVolume(v) { audioVol = v; audioMuted = v <= 0.001; },
  setUserMuted(m) { audioMuted = Boolean(m); },
  setChannelMix(m) { audioMix = { ...audioMix, ...m }; },
  getChannelMix() { return { ...audioMix }; }
};

const settings = createSettings({
  doc: dom.doc,
  win: dom.win,
  storage: store,
  canvas: dom.canvas,
  player: mockPlayer,
  sound: mockSound,
  getFpsMode: () => fpsVal,
  setFpsMode: v => { fpsVal = v; },
  onChange: c => { appliedCfg = c; }
});
assert.equal(dom.doc.getElementById('settings-open')?.parentNode, dock, '#settings-open mounts into #hud-top-dock');
assert.equal(settings.get().defaultView, 'third', 'settings default view is third');
assert.equal(settings.open(true), true, 'settings opens cleanly');
assert.equal(isModalBusy(dom.doc, { runtime: { settings } }), true, 'modal-state detects settings-open');
assert.equal(isWorldFrozen(dom.doc, { settings }), true, 'world freezes (dt=0) while settings is open');

settings.update({
  sensitivity: 1.5,
  invertY: true,
  fov: 70,
  quality: 'high',
  fontSize: 'lg',
  reducedMotion: true,
  audioMix: { ambience: 0.7, music: 0.85, voices: 0.6 }
});
assert.deepEqual(lookCfg, { sensitivityScale: 1.5, invertY: true }, 'look config propagates to player');
assert.equal(reducedFlag, true, 'reducedMotion propagates to player');
assert.equal(appliedCfg.fov, 70, 'FOV propagates via onChange');
assert.equal(dom.doc.documentElement.style.props['--ui-font-scale'], '1.18', 'font scale CSS variable updates');
assert.equal(dom.doc.body.classList.contains('reduced-motion'), true, 'reduced-motion class toggles on body');
assert.deepEqual(audioMix, { ambience: 0.7, music: 0.85, voices: 0.6 }, 'channel mix propagates to sound');
assert.ok(store.getItem(SETTINGS_STORAGE_KEY), 'settings persisted to taohua.settings.v1');
assert.equal(settings.close(), true);
assert.equal(isWorldFrozen(dom.doc, { settings }), false, 'closing settings unfreezes world');
settings.dispose();

// 无痕模式降级不抛错
const privSettings = createSettings({ doc: dom.doc, win: dom.win, storage: makeStorage(true), player: mockPlayer, sound: mockSound });
assert.equal(privSettings.update({ fov: 66 }).fov, 66, 'settings works in-memory when storage fails');
privSettings.dispose();

// 4. 续游旧迹：安全校验、节流保存、开屏文案与降级
const sessStore = makeStorage();
let curSnap = { x: 42.345, z: -128.678, yaw: 1.2345, pitch: -0.05, view: 'third', aboardSkiff: false, timeId: 'dusk', weatherId: 'clear', phenologyId: 'autumn', clockMinute: 1080, regionName: '桃源村' };
const sr = createSessionResume({ storage: sessStore, saveIntervalSec: 2, canSave: () => true, getSnapshot: () => curSnap, win: dom.win, doc: dom.doc });
assert.equal(sr.hasSaved(), false, 'no saved session initially');
sr.update(1.0);
assert.equal(sr.hasSaved(), false, 'throttled before interval');
sr.update(1.2);
assert.equal(sr.hasSaved(), true, 'saved after interval');
assert.equal(formatResumeLabel(sr.getSaved()), '续游旧迹 · 桃源村 · 秋熟暮');
assert.equal(sr.getSaved().clockMinute, 18 * 60, 'preserve an actual daylight time');
assert.equal(sanitizeSession({ x: 2, z: 3, timeId: 'day', clockMinute: null }).clockMinute, null);
assert.equal(sanitizeSession({ x: 2, z: 3, timeId: 'day', clockMinute: 0 }).clockMinute, null, 'legacy empty daylight save is not midnight');
assert.equal(sanitizeSession({ x: 2, z: 3, timeId: 'night', clockMinute: 0 }).clockMinute, 0, 'a true midnight save still restores');
assert.equal(sanitizeSession({ x: 9999, z: 0 }), null, 'out-of-bounds coordinates rejected');
const act3Sess = sanitizeSession({ x: 16, z: 120, act3Stage: 'transitioning', act3Placed: ['mark-cave', 'bad-id', 'mark-bend'] });
assert.equal(act3Sess?.act3Stage, 'returning', 'transitioning Act 3 session normalizes to returning');
assert.deepEqual(act3Sess?.act3Placed, ['mark-cave', 'mark-bend'], 'Act 3 placed markers sanitized to valid IDs');
sr.dispose();

// 开屏接续按钮触发 resume=true
const resumeBtn = dom.doc.createElement('button');
resumeBtn.id = 'cover-resume-btn';
resumeBtn.hidden = true;
const enterBtn = dom.doc.createElement('button');
enterBtn.id = 'cover-enter-btn';
const veil = dom.doc.createElement('div');
veil.id = 'veil';
veil.append(enterBtn, resumeBtn);
dom.doc.body.append(veil);
let warmupResumed = null;
const curtain = createOpeningCurtain({
  veilEl: veil,
  prepareEntry: {
    getResumeInfo: () => ({ available: true, label: '续游旧迹 · 桃源村 · 秋熟暮', season: 'autumn' }),
    triggerWarmup: (_season, opts) => { warmupResumed = Boolean(opts?.resume); }
  }
});
assert.equal(resumeBtn.hidden, false, 'cover reveals resume button when saved session exists');
assert.equal(curtain.getSeason(), 'autumn', 'cover adopts saved session season');
curtain.startEntry({ resume: true });
assert.equal(curtain.isResumeRequested(), true, 'curtain records resume entry');
curtain.dispose();

// 5. 情境渐进引导：一次性展示、按键自动习得、重置恢复
const toastEl = dom.doc.createElement('div');
toastEl.id = 'onboarding-toast';
toastEl.hidden = true;
const toastText = dom.doc.createElement('span');
toastText.id = 'onboarding-toast-text';
toastEl.append(toastText);
dom.doc.body.append(toastEl);
dom.doc.body.classList.add('curtain-open');
let seenSnapshots = [];
const hints = createOnboardingHints({
  doc: dom.doc,
  win: dom.win,
  el: toastEl,
  textEl: toastText,
  cooldownSec: 0,
  displayMs: 1000,
  onSeenChange: s => { seenSnapshots = s; }
});
hints.update(5, { curtainOpen: true, aboardSkiff: true });
hints.update(0.6, { curtainOpen: true, aboardSkiff: false });
assert.ok(seenSnapshots.includes('walk'), 'disembarking triggers walk hint once');
assert.ok(toastText.textContent.includes('WASD'), 'walk hint shows desktop copy');
assert.equal(hints.trigger('walk'), false, 'same hint never repeats');
hints.markSeen('discover');
assert.equal(hints.trigger('discover'), false, 'manually learned hint never interrupts');
hints.reset();
assert.deepEqual(hints.getSeen(), [], 'reset clears seen hints');
hints.dispose();

// 6. 游记行囊导出/导入 + 宣纸内联确认条
const prevLS = globalThis.localStorage;
const jStore = makeStorage();
globalThis.localStorage = jStore;
const clearConfirm = dom.doc.createElement('div');
clearConfirm.id = 'journal-clear-confirm';
clearConfirm.hidden = true;
const clearYes = dom.doc.createElement('button');
clearYes.id = 'journal-clear-yes';
const clearNo = dom.doc.createElement('button');
clearNo.id = 'journal-clear-no';
clearConfirm.append(clearYes, clearNo);
dom.doc.body.append(clearConfirm);
let confirmCalled = 0;
dom.win.confirm = () => { confirmCalled++; return true; };

const journal = createJournal([{ id: 'wuling', name: '武陵溪' }], [{ id: 'opening', classic: '原文', plain: '白话' }], dom.canvas, { clearInput() {} });
journal.visit({ id: 'wuling' });
const exported = journal.exportPack();
assert.equal(exported.app, 'taohuayuan');
assert.ok(exported.channels['taohua.journal.v1'], 'export includes journal data');

// 点击清除只展开宣纸内联确认条，不弹原生 window.confirm
dom.doc.getElementById('journal-clear').dispatchEvent(new Event('click'));
assert.equal(confirmCalled, 0, 'paper inline confirm replaces browser window.confirm');
assert.equal(clearConfirm.hidden, false, 'inline confirm opens');
assert.deepEqual(journal.visited(), ['wuling'], 'data intact before clicking confirm');
clearYes.dispatchEvent(new Event('click'));
assert.equal(clearConfirm.hidden, true);
assert.deepEqual(journal.visited(), [], 'confirming clears journal');

// 导入恢复行囊，且拒绝非法键与非本应用文件
const badRes = journal.importPack('{"app":"other","channels":{}}');
assert.equal(badRes.ok, false, 'rejects non-taohuayuan backup');
exported.channels['evil.key'] = 'x';
const okRes = journal.importPack(JSON.stringify(exported));
assert.equal(okRes.ok, true, 'imports valid backup');
assert.equal(jStore.getItem('evil.key'), null, 'whitelist blocks unknown keys');
assert.deepEqual(journal.visited(), ['wuling'], 'imported places restored');
globalThis.localStorage = prevLS;

console.log('PASS check-round3-onboarding-settings: default third-person, settings scroll + freeze + audio mix, session resume, contextual onboarding, journal pack backup & paper confirm');
