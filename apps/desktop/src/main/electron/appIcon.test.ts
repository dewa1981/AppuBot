import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { AppIcon } from '@appubot/protocol';

vi.mock('electron', () => ({ app: {}, BrowserWindow: {}, nativeTheme: {}, systemPreferences: {} }));
const { appIconFiles, darkIconStyle, followAppIcon } = await import('./appIcon');

const RES = '/res';

describe('appIconFiles', () => {
  it('macOS: a pick is its Dock picture, the default the bundle’s own icon (null)', () => {
    expect(appIconFiles('christmas', 'darwin', true, RES)).toEqual({ dock: join(RES, 'app-icons', 'christmas-mac.png') });
    expect(appIconFiles('default', 'darwin', true, RES)).toEqual({ dock: null });
    expect(appIconFiles(undefined, 'darwin', true, RES)).toEqual({ dock: null });
  });

  it('macOS dev run: the default is our icon on the Dock, not Electron’s', () => {
    expect(appIconFiles('default', 'darwin', false, RES)).toEqual({ dock: join(RES, 'dock-icon.png') });
  });

  it('macOS dev run under the Dark style: the default is the Dark rendition; a packaged app leaves it to the bundle', () => {
    expect(appIconFiles('default', 'darwin', false, RES, true)).toEqual({ dock: join(RES, 'app-icons', 'dark-mac.png') });
    expect(appIconFiles('default', 'darwin', true, RES, true)).toEqual({ dock: null });
    expect(appIconFiles('christmas', 'darwin', false, RES, true)).toEqual({ dock: join(RES, 'app-icons', 'christmas-mac.png') });
  });

  it('Windows: every pick, the default too, is an .ico for the window and taskbar', () => {
    expect(appIconFiles('dark', 'win32', true, RES)).toEqual({ window: join(RES, 'app-icons', 'dark.ico') });
    expect(appIconFiles('default', 'win32', true, RES)).toEqual({ window: join(RES, 'app-icons', 'default.ico') });
  });

  it('Linux: a pick is its PNG, the default the app’s icon.png', () => {
    expect(appIconFiles('newYear', 'linux', true, RES)).toEqual({ window: join(RES, 'app-icons', 'newYear.png') });
    expect(appIconFiles(undefined, 'linux', true, RES)).toEqual({ window: join(RES, 'icon.png') });
  });
});

describe('darkIconStyle', () => {
  it('reads the icon style: Default (no value) and the light sides are light, Auto follows dark mode', () => {
    expect(darkIconStyle(undefined, true)).toBe(false);
    expect(darkIconStyle('RegularDark', false)).toBe(true);
    expect(darkIconStyle('RegularAutomatic', true)).toBe(true);
    expect(darkIconStyle('RegularAutomatic', false)).toBe(false);
    expect(darkIconStyle('ClearDark', false)).toBe(true);
    expect(darkIconStyle('ClearLight', true)).toBe(false);
    expect(darkIconStyle('TintedAutomatic', true)).toBe(true);
    expect(darkIconStyle('TintedLight', true)).toBe(false);
  });
});

function harness(platform: NodeJS.Platform, packaged: boolean, start?: AppIcon, dark?: { on: boolean }) {
  let current: AppIcon | undefined = start;
  let changed: (() => void) | null = null;
  const dock: (string | null)[] = [];
  const windows: string[] = [];
  const stop = followAppIcon(() => current, (fn) => { changed = fn; return () => { changed = null; }; }, {
    platform, packaged, resources: RES,
    setDock: (f) => { dock.push(f); },
    setWindows: (f) => { windows.push(f); },
    darkIcons: dark ? () => dark.on : undefined,
  });
  const pick = (id: AppIcon | undefined) => { current = id; changed?.(); };
  return { dock, windows, pick, stop, listening: () => changed !== null, recheck: () => changed?.() };
}

describe('followAppIcon', () => {
  it('leaves the default to the system at launch', () => {
    for (const platform of ['darwin', 'win32', 'linux'] as const) {
      const h = harness(platform, true);
      expect(h.dock).toEqual([]);
      expect(h.windows).toEqual([]);
    }
  });

  it('gives a dev run’s Dock our icon at launch', () => {
    expect(harness('darwin', false).dock).toEqual([join(RES, 'dock-icon.png')]);
  });

  it('follows the icon style in a dev run’s Dock, and only when it changes', () => {
    const style = { on: true };
    const h = harness('darwin', false, undefined, style);
    h.recheck();
    style.on = false;
    h.recheck();
    h.recheck();
    expect(h.dock).toEqual([join(RES, 'app-icons', 'dark-mac.png'), join(RES, 'dock-icon.png')]);
    const packaged = harness('darwin', true, undefined, { on: true });
    packaged.recheck();
    expect(packaged.dock).toEqual([]);
  });

  it('draws a saved pick at launch', () => {
    expect(harness('darwin', true, 'dark').dock).toEqual([join(RES, 'app-icons', 'dark-mac.png')]);
    expect(harness('win32', true, 'christmas').windows).toEqual([join(RES, 'app-icons', 'christmas.ico')]);
    expect(harness('linux', true, 'newYear').windows).toEqual([join(RES, 'app-icons', 'newYear.png')]);
  });

  it('redraws at once on a change, and puts the default back', () => {
    const mac = harness('darwin', true);
    mac.pick('christmas');
    mac.pick('default');
    expect(mac.dock).toEqual([join(RES, 'app-icons', 'christmas-mac.png'), null]);
    const win = harness('win32', true);
    win.pick('newYear');
    win.pick(undefined);
    expect(win.windows).toEqual([join(RES, 'app-icons', 'newYear.ico'), join(RES, 'app-icons', 'default.ico')]);
  });

  it('does nothing when other settings change', () => {
    const h = harness('linux', true, 'dark');
    h.pick('dark');
    h.pick('dark');
    expect(h.windows).toEqual([join(RES, 'app-icons', 'dark.png')]);
  });

  it('stops listening when stopped', () => {
    const h = harness('linux', true);
    h.stop();
    expect(h.listening()).toBe(false);
  });
});

describe('the shipped files', () => {
  it('has every platform’s picture for every pick', async () => {
    const { existsSync } = await import('node:fs');
    const { APP_ICONS } = await import('@appubot/protocol');
    const res = join(__dirname, '..', '..', '..', 'resources');
    for (const id of APP_ICONS) {
      for (const platform of ['darwin', 'win32', 'linux'] as const) {
        const f = appIconFiles(id, platform, false, res);
        const file = f.dock ?? f.window;
        if (file) expect(existsSync(file), file).toBe(true);
      }
    }
  });
});
