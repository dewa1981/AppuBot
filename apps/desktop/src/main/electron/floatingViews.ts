/**
 * What AppuBot puts on the screen outside its window, as Settings › General › On your screen says (`settings.floating›):
 * push to talk (`talkPanel.ts›), the bots at the top of the screen (`glance.ts›) and the dock (`dock.ts›), all on
 * `floating.ts›'s windows, and Hey Appu's drawings while it is on (`drawLayer.ts›, `settings.heyAppu.enabled›).
 * Settings are applied at start and whenever they change. Their pages open a bot in the main window
 * (`appubot:openInApp›) and Settings asks which push-to-talk shortcut is in use (`appubot:talkStatus›).
 */
import { ipcMain } from 'electron';
import type { Settings } from '@appubot/protocol';
import type { Core } from '../core/app';
import type { Logger } from '../core/util';
import { applyDock } from './dock';
import { applyDrawLayer } from './drawLayer';
import { registerFloatingIpc } from './floating';
import { applyGlance } from './glance';
import { applyTalk, registerTalkIpc, stopTalk, talkStatus } from './talkPanel';
import { isHeadless, mainWindow, showMainWindow } from './window';

function apply(f: Settings['floating'], h: Settings['heyAppu'] | undefined, log: Logger): void {
  applyTalk(f, log);
  applyGlance(f.glance, f.glanceScreens, { enabled: !!h?.enabled, seeAppu: !!h?.seeAppu });
  applyDock(f.dock, f.dockSide);
}

/** Opens a bot or a group's room in the main window, in front of the app in use. */
function openInApp(to: { to: 'bot'; id: string } | { to: 'group'; groupId: string; id?: string } | { to: 'newBot' }): void {
  const w = showMainWindow();
  const send = () => mainWindow()?.webContents.send('appubot:navigate', to);
  if (w.webContents.isLoading()) w.webContents.once('did-finish-load', send); else send();
}

export function startFloating(core: Core, log: Logger): () => void {
  registerFloatingIpc();
  registerTalkIpc();
  ipcMain.on('appubot:openInApp', (_e, to: { botId?: unknown; groupId?: unknown; chatId?: unknown; newBot?: unknown }) => {
    if (typeof to?.botId === 'string' && to.botId) openInApp({ to: 'bot', id: to.botId });
    else if (typeof to?.groupId === 'string' && to.groupId) openInApp({ to: 'group', groupId: to.groupId, ...(typeof to.chatId === 'string' && to.chatId ? { id: to.chatId } : {}) });
    else if (to?.newBot === true) openInApp({ to: 'newBot' });
  });
  ipcMain.handle('appubot:talkStatus', () => talkStatus());
  // the dev harness's invisible app puts nothing on the screen
  if (isHeadless()) return () => undefined;
  let last = '';
  const check = (): void => {
    const all = core.services.settings.get();
    applyDrawLayer(all.heyAppu.enabled);
    const f = all.floating;
    const key = JSON.stringify([f, all.heyAppu?.enabled, all.heyAppu?.seeAppu]);
    if (key === last) return;
    last = key;
    apply(f, all.heyAppu, log);
  };
  check();
  const off = core.ctx.bus.on(({ event }) => { if (event === 'settings.updated') check(); });
  return () => { off(); stopTalk(); applyDrawLayer(false); };
}
