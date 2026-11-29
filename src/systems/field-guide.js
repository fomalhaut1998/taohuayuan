import { renderFieldGuideSVG } from './field-guide-icons.js';

// 桃源识物卡片与工笔淡彩矢量插画（含 qianmo: 阡陌田径等 74 组基础图谱与全词条专图，详见 field-guide-icons.js）。
const GROUP_LABELS = { plants: '草木', animals: '生灵', landforms: '山水', life: '器用' };
export function illustrationSVG(icon, entryId) {
  return renderFieldGuideSVG(icon, entryId);
}

export function createFieldGuide({ player, canvas } = {}) {
  const dialog = document.createElement('dialog'); dialog.className = 'field-guide'; dialog.id = 'field-guide';
  dialog.setAttribute('aria-labelledby', 'field-guide-title'); dialog.setAttribute('aria-describedby', 'field-guide-description');
  const sheet = document.createElement('article'); sheet.className = 'field-guide__sheet';
  const head = document.createElement('header'); head.className = 'field-guide__head';
  const eyebrow = document.createElement('p'); eyebrow.className = 'field-guide__eyebrow';
  const button = document.createElement('button'); button.type = 'button'; button.className = 'field-guide__close'; button.textContent = '合'; button.setAttribute('aria-label', '合上图鉴');
  head.append(eyebrow, button);
  const illustration = document.createElement('div'); illustration.className = 'field-guide__illustration';
  const title = document.createElement('h2'); title.id = 'field-guide-title';
  const description = document.createElement('p'); description.id = 'field-guide-description'; description.className = 'field-guide__description';
  const status = document.createElement('p'); status.className = 'field-guide__status'; status.setAttribute('role', 'status');
  const footer = document.createElement('p'); footer.className = 'field-guide__footnote'; footer.textContent = '所见入游记 · 不必寻遍山野';
  sheet.append(head, illustration, title, description, status, footer); dialog.append(sheet); document.body.append(dialog);
  let returnFocus = null, wasLocked = false, disposed = false;
  const clearInput = () => player?.clearInput?.();
  function restore() {
    document.body.classList.remove('field-guide-open'); clearInput();
    const relock = wasLocked; wasLocked = false;
    const el = returnFocus?.isConnected && returnFocus !== document.body ? returnFocus : canvas;
    el?.focus?.({ preventScroll: true }); returnFocus = null;
    if (relock) {
      canvas?.focus?.({ preventScroll: true });
      try { Promise.resolve(canvas?.requestPointerLock?.()).catch?.(() => {}); } catch {}
    }
  }
  function close() { if (dialog.open) { clearInput(); dialog.close(); if (document.body.classList.contains('field-guide-open')) restore(); } }
  function keydown(event) {
    if (!dialog.open) return;
    if (event.code === 'Escape') { event.preventDefault(); close(); }
    else if (event.code === 'Tab') { event.preventDefault(); button.focus(); }
    // Keep native button Enter/Space working; no gameplay shortcuts reach later listeners.
    else if (event.code !== 'Enter' && event.code !== 'Space') event.preventDefault();
    event.stopImmediatePropagation();
  }
  function cancel(event) { event.preventDefault(); close(); }
  function closed() { if (document.body.classList.contains('field-guide-open')) restore(); }
  function backdrop(event) { if (event.target === dialog) close(); }
  button.addEventListener('click', close); dialog.addEventListener('cancel', cancel); dialog.addEventListener('close', closed); dialog.addEventListener('click', backdrop);
  window.addEventListener('keydown', keydown, true);
  return {
    get isOpen() { return dialog.open; },
    open(entry, fresh, entryId) {
      if (disposed || dialog.open) return false;
      returnFocus = document.activeElement; clearInput();
      wasLocked = document.pointerLockElement === canvas;
      if (document.pointerLockElement) document.exitPointerLock();
      eyebrow.textContent = '桃源识物 / ' + GROUP_LABELS[entry.group];
      title.textContent = entry.name; description.textContent = entry.text;
      illustration.innerHTML = illustrationSVG(entry.icon, entryId || entry.id); // Authored static paths only.
      status.textContent = fresh ? '已记下这次所见' : '游记中已有此物，再看一眼';
      document.body.classList.add('field-guide-open'); dialog.showModal(); button.focus(); return true;
    },
    close,
    setRecorded(fresh) { status.textContent = fresh ? '已记下这次所见' : '游记中已有此物，再看一眼'; },
    dispose() { if (disposed) return; close(); disposed = true; window.removeEventListener('keydown', keydown, true); button.removeEventListener('click', close); dialog.removeEventListener('cancel', cancel); dialog.removeEventListener('close', closed); dialog.removeEventListener('click', backdrop); dialog.remove(); }
  };
}
