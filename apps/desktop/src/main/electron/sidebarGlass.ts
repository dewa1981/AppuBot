/**
 * macOS: the glass behind the main window's sidebar. The window always has the system's sidebar vibrancy behind its
 * page (window.ts); on macOS 26 and later our native module (native/appubot-helper/Sources/appubot-glass) puts Liquid
 * Glass (NSGlassEffectView) over that, under the rail and the sidebar, as wide as the page asks (`appubot:sidebarGlass`,
 * renderer lib/sidebarGlass.ts): the glass shows the vibrancy beneath it, so it never goes without. The page lets them
 * show through only while its translucent sidebar is on (renderer lib/appearance.ts); the system's Reduce transparency
 * turns it off, and is passed on to every window as it changes.
 */
import { join, resolve } from 'node:path';
import { BrowserWindow, app, ipcMain, nativeTheme } from 'electron';
import { mainWindow } from './window';

interface GlassModule {
  available(): boolean;
  place(handle: Buffer, x: number, y: number, width: number, height: number, radius: number): boolean;
  remove(handle: Buffer): void;
}

/**
 * The floating sidebar, in points: 8 in from the window's left, top and bottom edges, 5 short of the chat, and its
 * corners concentric with the window's (macOS 26 rounds it 24: 24 − 8).
 */
export const GLASS_INSET = 8;
export const GLASS_GAP = 5;
export const GLASS_RADIUS = 16;

let loaded: GlassModule | null | undefined;
function glassModule(): GlassModule | null {
  if (loaded !== undefined) return loaded;
  loaded = null;
  if (process.platform !== 'darwin') return null;
  const file = app.isPackaged
    ? join(process.resourcesPath, 'bin', 'appubot-glass.node')
    : resolve(app.getAppPath(), '../..', 'native', 'appubot-helper', '.build', 'release', 'libappubot-glass.dylib');
  try {
    const m = { exports: {} as GlassModule };
    process.dlopen(m, file);
    if (m.exports.available()) loaded = m.exports;
  } catch { /* a build without it (dev before `swift build`): the vibrancy alone */ }
  return loaded;
}

/** where the glass goes for a sidebar this many CSS px wide, in the window's points */
export function glassFrame(widthPx: number, zoom: number, windowHeight: number): { x: number; y: number; width: number; height: number } | null {
  const width = Math.round(widthPx * zoom) - GLASS_INSET - GLASS_GAP;
  const height = windowHeight - 2 * GLASS_INSET;
  if (!Number.isFinite(width) || width < 24 || height < 24) return null;
  return { x: GLASS_INSET, y: GLASS_INSET, width, height };
}

export function registerSidebarGlass(): void {
  ipcMain.handle('appubot:sidebarGlass', (e, width: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const glass = glassModule();
    if (!glass || !win || win !== mainWindow()) return false;
    const handle = win.getNativeWindowHandle();
    const frame = typeof width === 'number' ? glassFrame(width, e.sender.getZoomFactor(), win.getContentSize()[1] ?? 0) : null;
    if (!frame) { glass.remove(handle); return false; }
    return glass.place(handle, frame.x, frame.y, frame.width, frame.height, GLASS_RADIUS);
  });
  ipcMain.handle('appubot:reducedTransparency', () => nativeTheme.prefersReducedTransparency);
  let reduced = nativeTheme.prefersReducedTransparency;
  nativeTheme.on('updated', () => {
    if (nativeTheme.prefersReducedTransparency === reduced) return;
    reduced = nativeTheme.prefersReducedTransparency;
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('appubot:reducedTransparency', reduced);
  });
}
