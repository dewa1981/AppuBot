// @vitest-environment happy-dom
/**
 * The translucent sidebar (Settings › Appearance, macOS): on by default, off when turned off, and solid whatever the
 * switch says while the system's Reduce transparency is on. The old "Reduce transparency" switch's saved value is
 * forgotten.
 */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let reduced = false;
let tell: ((on: boolean) => void) | null = null;
localStorage.setItem('appubot:glass-off', '0');
vi.mock('./native', () => ({
  native: () => ({
    platform: 'darwin',
    windowChrome: {
      reducedTransparency: async () => reduced,
      onReducedTransparency: (cb: (on: boolean) => void) => { tell = cb; return () => { tell = null; }; },
    },
  }),
}));
const { appearance, appearanceNow, useAppearance } = await import('./appearance');

describe('translucent sidebar', () => {
  const html = document.documentElement;
  html.dataset.glass = 'on';
  const root = createRoot(document.createElement('div'));
  function Boot() { useAppearance(); return null; }

  it('is on by default on macOS, and the old switch’s value is gone', async () => {
    await act(async () => { root.render(createElement(Boot)); });
    expect(appearanceNow().translucentSidebar).toBe(true);
    expect(html.dataset.glass).toBe('on');
    expect(localStorage.getItem('appubot:glass-off')).toBeNull();
  });

  it('turned off, the sidebar is solid, and stays so', () => {
    act(() => appearance.setTranslucentSidebar(false));
    expect(html.dataset.glass).toBe('off');
    expect(localStorage.getItem('appubot:translucent-sidebar')).toBe('0');
    act(() => appearance.setTranslucentSidebar(true));
    expect(html.dataset.glass).toBe('on');
    expect(localStorage.getItem('appubot:translucent-sidebar')).toBeNull();
  });

  it('the system’s Reduce transparency makes it solid, and lifting it brings the glass back', () => {
    act(() => tell?.(true));
    expect(html.dataset.glass).toBe('off');
    act(() => tell?.(false));
    expect(html.dataset.glass).toBe('on');
  });
});
