import { useEffect } from 'react';
import { native } from './native';
import { MAC_WINDOW } from './platform';

/**
 * macOS: while the translucent sidebar is on (html[data-glass="on"], lib/appearance.ts), main puts Liquid Glass under
 * the window's chrome, the rail and the sidebar, as wide as they are (electron/sidebarGlass.ts; macOS 26 and later),
 * over the window's vibrancy and under the page's coat (tokens.css), which tints both alike.
 */
export function useSidebarGlass(): void {
  useEffect(() => {
    const place = native().windowChrome.sidebarGlass;
    if (!MAC_WINDOW || !place) return;
    const html = document.documentElement;
    // what was last sent, with the page's zoom (in devicePixelRatio): the same width in px is another in points
    let sent: string | undefined;
    let frame = 0;
    const send = (): void => {
      frame = 0;
      const main = document.querySelector('.app-main');
      const width = html.dataset.glass === 'on' && main ? Math.round(main.getBoundingClientRect().left) : null;
      const key = width === null ? 'none' : `${width}@${window.devicePixelRatio}`;
      if (key === sent) return;
      sent = key;
      void place(width).catch(() => undefined);
    };
    const soon = (): void => { if (!frame) frame = requestAnimationFrame(send); };
    send();
    // the sidebar's width (dragged, folded, a rail page) and the window's: what is left of the chat changes with them
    const sizes = new ResizeObserver(soon);
    const watch = (): void => { sizes.disconnect(); const shell = document.querySelector('.app-shell'); if (shell) for (const el of shell.children) sizes.observe(el); };
    watch();
    const attrs = new MutationObserver(soon);
    attrs.observe(html, { attributes: true, attributeFilter: ['data-glass'] });
    const shell = document.querySelector('.app-shell');
    const parts = new MutationObserver(() => { watch(); soon(); });
    if (shell) parts.observe(shell, { childList: true });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      sizes.disconnect(); attrs.disconnect(); parts.disconnect();
      void place(null).catch(() => undefined);
    };
  }, []);
}
