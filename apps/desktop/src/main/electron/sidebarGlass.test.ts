import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';

const handlers = new Map<string, (e: unknown, ...args: unknown[]) => unknown>();
const theme = Object.assign(new EventEmitter(), { prefersReducedTransparency: false });
const sent: unknown[][] = [];
const win = { isDestroyed: () => false, webContents: { send: (...a: unknown[]) => sent.push(a) } };
vi.mock('electron', () => ({
  app: { isPackaged: false, getAppPath: () => '/repo/apps/desktop' },
  ipcMain: { handle: (ch: string, fn: (e: unknown, ...args: unknown[]) => unknown) => handlers.set(ch, fn) },
  nativeTheme: theme,
  BrowserWindow: { getAllWindows: () => [win], fromWebContents: () => win },
}));
vi.mock('./window', () => ({ mainWindow: () => win }));
const { GLASS_GAP, GLASS_INSET, glassFrame, registerSidebarGlass } = await import('./sidebarGlass');

describe('glassFrame', () => {
  it('floats 8pt in from the left, top and bottom and stops short of the chat', () => {
    expect(glassFrame(360, 1, 640)).toEqual({ x: GLASS_INSET, y: GLASS_INSET, width: 360 - GLASS_INSET - GLASS_GAP, height: 640 - 2 * GLASS_INSET });
  });

  it('turns the page’s px into points at its zoom', () => {
    expect(glassFrame(300, 1.25, 800)?.width).toBe(375 - GLASS_INSET - GLASS_GAP);
  });

  it('nothing for a sliver or a window too small to hold it', () => {
    expect(glassFrame(20, 1, 640)).toBeNull();
    expect(glassFrame(360, 1, 30)).toBeNull();
    expect(glassFrame(Number.NaN, 1, 640)).toBeNull();
  });
});

describe('registerSidebarGlass', () => {
  registerSidebarGlass();

  it('off this Mac (no module, as on Linux here): no glass, the vibrancy alone', async () => {
    const e = { sender: { getZoomFactor: () => 1 } };
    expect(await handlers.get('appubot:sidebarGlass')!(e, 300)).toBe(false);
  });

  it('answers the system’s Reduce transparency and tells every window when it changes', () => {
    expect(handlers.get('appubot:reducedTransparency')!({})).toBe(false);
    theme.prefersReducedTransparency = true;
    theme.emit('updated');
    theme.emit('updated');
    expect(sent).toEqual([['appubot:reducedTransparency', true]]);
  });
});
