import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PerspectiveCamera, Scene, Group } from 'three';
import { installDOM } from './helpers/field-guide-dom.mjs';
import { createPointerLookFilter } from '../src/player/pointer-look-filter.js';
import { createPlayer } from '../src/player/controller.js';
import { createGodFlight } from '../src/systems/god-flight.js';

const world = JSON.parse(readFileSync(new URL('../src/data/world.json', import.meta.url), 'utf8'));
const baseSens = world.player.lookSensitivity;

let checks = 0;
const check = (cond, msg) => {
  assert(cond, msg);
  checks++;
};

// ---------------------------------------------------------------------------
// 1. Unit tests for createPointerLookFilter
// ---------------------------------------------------------------------------
{
  let clockMs = 1000;
  const f = createPointerLookFilter({ now: () => clockMs });

  // Non-finite deltas rejected cleanly
  check(f.filter(undefined, 0, { sensitivity: baseSens }) === null, 'rejects undefined movementX');
  check(f.filter(NaN, 5, { sensitivity: baseSens }) === null, 'rejects NaN movementX');
  check(f.filter(3, Infinity, { sensitivity: baseSens }) === null, 'rejects Infinity movementY');

  // Normal smooth panning (60Hz) passes unchanged
  let sumX = 0;
  for (let i = 0; i < 10; i++) {
    clockMs += 16;
    const res = f.filter(6, -1, { sensitivity: baseSens, viewportW: 1920, viewportH: 1080 });
    check(res !== null && res.dx === 6 && res.dy === -1, `smooth 60Hz pan frame ${i} preserved`);
    sumX += res.dx;
  }
  check(sumX === 60, 'cumulative smooth pan equals exact input');

  // Chromium SetCursorPos opposite-direction warp-back spike during smooth pan is rejected
  clockMs += 16;
  check(
    f.filter(-110, 4, { sensitivity: baseSens, viewportW: 1920, viewportH: 1080 }) === null,
    'rejects mid-pan opposite-direction cursor-recenter warp (-110px)'
  );
  // Immediately following normal movement resumes smoothly
  clockMs += 16;
  const afterWarp = f.filter(6, 0, { sensitivity: baseSens, viewportW: 1920, viewportH: 1080 });
  check(afterWarp !== null && afterWarp.dx === 6, 'smooth pan resumes cleanly after rejected warp');

  // Medium same-direction isolated polling spike during slow panning is rejected
  clockMs += 16;
  check(
    f.filter(115, 0, { sensitivity: baseSens, viewportW: 1920, viewportH: 1080 }) === null,
    'rejects isolated same-direction polling spike (+115px) during slow pan'
  );

  // Same-millisecond split spike (dt < 6ms) is ALSO rejected
  clockMs += 1;
  check(
    f.filter(115, 0, { sensitivity: baseSens, viewportW: 1920, viewportH: 1080 }) === null,
    'rejects same-millisecond split spike (+115px at dt=1ms)'
  );

  // Medium warp-back across an 80ms frame hitch is still rejected
  clockMs += 80;
  check(
    f.filter(-120, 0, { sensitivity: baseSens, viewportW: 1920, viewportH: 1080 }) === null,
    'rejects opposite-direction warp-back across an 80ms frame hitch'
  );

  // Giant Chromium warps are unconditionally rejected even back-to-back
  for (const [sx, sy] of [[640, 0], [-960, 120], [1280, -480], [0, 500], [-360, 0]]) {
    clockMs += 16;
    check(
      f.filter(sx, sy, { sensitivity: baseSens, viewportW: 1920, viewportH: 1080 }) === null,
      `unconditionally rejects giant warp (${sx}, ${sy})`
    );
  }

  // Genuine fast accelerating human swipe passes every single frame
  f.reset();
  const swipe = [8, 22, 54, 96, 128, 138, 102, 58, 24, 8];
  let swipeTotal = 0;
  for (const dx of swipe) {
    clockMs += 16;
    const res = f.filter(dx, 2, { sensitivity: baseSens, viewportW: 1920, viewportH: 1080 });
    check(res !== null && res.dx === dx, `fast human swipe step ${dx}px accepted`);
    swipeTotal += res.dx;
  }
  check(swipeTotal === swipe.reduce((a, b) => a + b, 0), 'fast human swipe loses zero delta');

  // 1000Hz high-polling-rate smooth motion + sudden spike
  f.reset();
  for (let i = 0; i < 20; i++) {
    clockMs += 1;
    const res = f.filter(3, 0, { sensitivity: baseSens, viewportW: 1920, viewportH: 1080 });
    check(res !== null && res.dx === 3, `1000Hz smooth packet ${i} accepted`);
  }
  clockMs += 1;
  check(
    f.filter(-95, 20, { sensitivity: baseSens, viewportW: 1920, viewportH: 1080 }) === null,
    '1000Hz mid-stream spike (-95px) rejected'
  );

  // Post-pointer-lock acquisition transient guard
  clockMs += 500;
  f.onLockAcquired(clockMs);
  clockMs += 12;
  check(
    f.filter(-110, 40, { sensitivity: baseSens, viewportW: 1920, viewportH: 1080 }) === null,
    'rejects first post-lock cursor-to-center warp (-110px)'
  );
  clockMs += 16;
  const smallInit = f.filter(12, -3, { sensitivity: baseSens, viewportW: 1920, viewportH: 1080 });
  check(smallInit !== null && smallInit.dx === 12, 'accepts gentle initial movement right after lock');

  // Genuine abrupt sustained flick recovers on second frame (16ms later)
  f.reset();
  clockMs += 300;
  f.filter(5, 0, { sensitivity: baseSens, viewportW: 1920, viewportH: 1080 });
  clockMs += 16;
  f.filter(5, 0, { sensitivity: baseSens, viewportW: 1920, viewportH: 1080 });
  clockMs += 16;
  check(
    f.filter(110, 0, { sensitivity: baseSens, viewportW: 1920, viewportH: 1080 }) === null,
    'first abrupt jump frame held as suspected spike'
  );
  clockMs += 16;
  const confirmed = f.filter(110, 0, { sensitivity: baseSens, viewportW: 1920, viewportH: 1080 });
  check(confirmed !== null && confirmed.dx === 110, 'sustained second frame in same direction accepted');

  // High sensitivity (2.4x) scales angular ceiling properly
  f.reset();
  clockMs += 300;
  const hiSens = baseSens * 2.4;
  check(
    f.filter(120, 0, { sensitivity: hiSens, viewportW: 1920, viewportH: 1080 }) === null,
    'high-sensitivity (2.4x) rejects 120px spike (~34.6 deg)'
  );
  clockMs += 16;
  const hiNormal = f.filter(18, -4, { sensitivity: hiSens, viewportW: 1920, viewportH: 1080 });
  check(hiNormal !== null && hiNormal.dx === 18, 'high-sensitivity (2.4x) accepts normal 18px pan');
}

// ---------------------------------------------------------------------------
// 2. Integration tests: First-Person, Third-Person, and God-Flight
// ---------------------------------------------------------------------------
{
  const dom = installDOM();
  dom.journalMarkup();
  const field = { sample: () => 1.0, slope: () => 0.05 };
  const camera = new PerspectiveCamera(60, 1000 / 700, 0.1, 400);
  const player = createPlayer(dom.canvas, world.player, field, world.terrain, null, {});
  const avatar = { group: new Group(), update() {} };
  const scene = new Scene();
  const godFlight = createGodFlight({
    scene,
    camera,
    player,
    avatar,
    canvas: dom.canvas,
    world,
    field,
    doc: dom.doc,
    win: dom.win
  });

  function dispatchDocMouse(movementX, movementY) {
    const ev = new Event('mousemove');
    Object.assign(ev, { movementX, movementY });
    dom.doc.dispatchEvent(ev);
  }
  function dispatchWinMouse(props) {
    const ev = new Event('mousemove');
    Object.assign(ev, props);
    dom.win.dispatchEvent(ev);
  }

  // Acquire pointer lock
  dom.doc.pointerLockElement = dom.canvas;
  dom.doc.dispatchEvent(new Event('pointerlockchange'));
  check(player.state.locked === true, 'player tracks pointer lock state');

  // Post-lock acquisition warp jump rejected in third-person
  const yaw0 = player.state.targetYaw;
  const pitch0 = player.state.targetPitch;
  dispatchDocMouse(-380, 140);
  dispatchDocMouse(90, -70);
  check(player.state.targetYaw === yaw0 && player.state.targetPitch === pitch0, 'third-person ignores post-lock warp spikes');

  // Normal smooth panning works in third-person, mid-pan warp spike rejected
  for (let i = 0; i < 6; i++) dispatchDocMouse(8, -2);
  const yawThirdAfterPan = player.state.targetYaw;
  const pitchThirdAfterPan = player.state.targetPitch;
  check(yawThirdAfterPan < yaw0 - 0.05, 'third-person responds to smooth horizontal mouse pan');
  check(pitchThirdAfterPan > pitch0 + 0.01, 'third-person responds to smooth vertical mouse pan');

  dispatchDocMouse(-620, 310);
  dispatchDocMouse(-110, 0);
  check(player.state.targetYaw === yawThirdAfterPan, 'third-person rejects giant & reversal warp spikes');
  check(player.state.targetPitch === pitchThirdAfterPan, 'third-person pitch stays steady during warp spikes');

  // Switch to first-person: normal panning works, warp spikes rejected
  player.setView('first', false);
  player.update(0.016, camera);
  const yawFirstStart = player.state.targetYaw;
  for (let i = 0; i < 6; i++) dispatchDocMouse(-7, 1);
  const yawFirstAfterPan = player.state.targetYaw;
  check(yawFirstAfterPan > yawFirstStart + 0.05, 'first-person responds to smooth mouse pan');

  dispatchDocMouse(840, -400);
  dispatchDocMouse(115, 0);
  check(player.state.targetYaw === yawFirstAfterPan, 'first-person rejects giant & reversal warp spikes');

  // Overlay modal blocks background mouse accumulation
  dom.doc.body.classList.add('map-open');
  dispatchDocMouse(20, -10);
  check(player.state.targetYaw === yawFirstAfterPan, 'overlay modal prevents background camera drift');
  dom.doc.body.classList.remove('map-open');

  // Stale mousemove after pointerLockElement already cleared (before pointerlockchange) is ignored
  dom.doc.pointerLockElement = null;
  dispatchDocMouse(25, -10);
  check(player.state.targetYaw === yawFirstAfterPan, 'stale pre-unlock mousemove ignored');
  check(player.state.locked === false, 'stale mousemove syncs state.locked to false');

  // God-Flight pointer-lock stability
  assert.equal(godFlight.enter({ x: 0, y: 40, z: 0, yaw: 0.5, pitch: -0.2 }), true);
  dom.doc.pointerLockElement = dom.canvas;
  dom.doc.dispatchEvent(new Event('pointerlockchange'));
  const gfStart = godFlight.getState();

  // Undefined delta must never corrupt god-flight yaw/pitch to NaN
  dom.win.dispatchEvent(new Event('mousemove'));
  check(Number.isFinite(godFlight.getState().yaw) && Number.isFinite(godFlight.getState().pitch), 'god-flight ignores non-finite mousemove without NaN');

  // Post-lock warp rejected in god-flight
  dispatchWinMouse({ movementX: 480, movementY: -220 });
  dispatchWinMouse({ movementX: -95, movementY: 60 });
  check(godFlight.getState().yaw === gfStart.yaw && godFlight.getState().pitch === gfStart.pitch, 'god-flight rejects post-lock warp spikes');

  // Smooth panning in god-flight works, giant & reversal spikes rejected
  for (let i = 0; i < 6; i++) dispatchWinMouse({ movementX: 10, movementY: -2 });
  const gfAfterPan = godFlight.getState();
  check(gfAfterPan.yaw < gfStart.yaw - 0.05, 'god-flight responds smoothly to locked mouse pan');
  dispatchWinMouse({ movementX: -920, movementY: 360 });
  dispatchWinMouse({ movementX: -120, movementY: 0 });
  check(godFlight.getState().yaw === gfAfterPan.yaw, 'god-flight rejects giant & reversal warp spikes');

  // God-Flight drag mode stability: unlock clears dragging, released button (buttons=0) never jumps
  dom.doc.pointerLockElement = null;
  dom.doc.dispatchEvent(new Event('pointerlockchange'));
  const downEv = new Event('mousedown');
  Object.assign(downEv, { button: 0, clientX: 400, clientY: 300 });
  dom.canvas.dispatchEvent(downEv);
  dispatchWinMouse({ buttons: 1, clientX: 412, clientY: 296 });
  const gfAfterDrag = godFlight.getState();
  check(gfAfterDrag.yaw < gfAfterPan.yaw, 'god-flight drag rotates camera smoothly');

  // Mouse button released outside window (buttons === 0) with far cursor jump must NOT snap camera
  dispatchWinMouse({ buttons: 0, clientX: 980, clientY: 640 });
  check(godFlight.getState().yaw === gfAfterDrag.yaw && godFlight.getState().pitch === gfAfterDrag.pitch, 'god-flight stops drag cleanly when mouse button released outside window');

  // Clicking while already pointer-locked must NOT arm stale drag coordinates
  dom.doc.pointerLockElement = dom.canvas;
  dom.doc.dispatchEvent(new Event('pointerlockchange'));
  const lockedDown = new Event('mousedown');
  Object.assign(lockedDown, { button: 0, clientX: 10, clientY: 10 });
  dom.canvas.dispatchEvent(lockedDown);
  dom.doc.pointerLockElement = null;
  dom.doc.dispatchEvent(new Event('pointerlockchange'));
  dispatchWinMouse({ buttons: 1, clientX: 900, clientY: 500 });
  check(godFlight.getState().yaw === gfAfterDrag.yaw, 'god-flight never carries stale drag state across pointerlock transitions');

  // Respects player sensitivity & invertY
  player.setLookConfig({ sensitivityScale: 1.5, invertY: true });
  dom.doc.pointerLockElement = dom.canvas;
  const beforeInv = godFlight.getState();
  dispatchWinMouse({ movementX: 0, movementY: 10 });
  check(godFlight.getState().pitch > beforeInv.pitch, 'god-flight honors player invertY setting');

  godFlight.dispose();
  player.dispose();
}

// ---------------------------------------------------------------------------
// 3. Static hygiene checks
// ---------------------------------------------------------------------------
for (const rel of ['src/player/pointer-look-filter.js', 'src/player/controller.js', 'src/systems/god-flight.js']) {
  const src = readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
  check(!/\bconsole\.log\s*\(/.test(src), `zero console.log in ${rel}`);
}

console.log(`PASS check-pointer-look-stability (${checks} checks)`);
