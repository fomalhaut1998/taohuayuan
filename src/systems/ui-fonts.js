// 界面字体以 src/style.css 的 --font-serif / --font-kai 为唯一来源。
// Canvas 的 ctx.font 不识别 var(...)，这里延迟读取同一份 CSS 令牌；
// 在没有计算样式的测试环境里回退到与 CSS 完全一致的字体栈。
export const SERIF_FALLBACK = '"Source Han Serif SC", "Noto Serif SC", "Songti SC", "STSong", "FangSong", Georgia, serif';

const resolved = new Map();

export function fontStack(token = '--font-serif', fallback = SERIF_FALLBACK) {
  if (resolved.has(token)) return resolved.get(token);
  try {
    const root = globalThis.document?.documentElement;
    const style = root && typeof globalThis.getComputedStyle === 'function'
      ? globalThis.getComputedStyle(root)
      : null;
    const value = style?.getPropertyValue?.(token)?.trim?.();
    if (value) {
      resolved.set(token, value);
      return value;
    }
  } catch {
    // 伪 DOM / 测试环境没有计算样式时使用回退栈
  }
  return fallback;
}
