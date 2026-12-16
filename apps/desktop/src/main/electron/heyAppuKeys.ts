/**
 * Hey Appu's shortcuts (Settings › Hey Appu, resolved by floatingGeometry.ts `heyAppuKeys`). While Hey Appu is on, the
 * open shortcut opens the island on the pointer's screen with the keyboard in its ask box (glance.ts
 * `openHeyAppuBox`). The talk key is held down, which Electron can't see, so the helper's tap listens for it
 * (`heyAppuKeys(...).talk`). Settings asks which shortcuts apply and whether the system gave us the open one.
 */
import { globalShortcut } from 'electron';
import type { Settings } from '@appubot/protocol';
import type { Logger } from '../core/util';
import { heyAppuKeys, type HeyAppuKeys } from './floatingGeometry';
import { openHeyAppuBox } from './glance';

let keys: HeyAppuKeys | null = null;
let open: string | null = null;
let registered = false;

/** Lets the open shortcut go (before push to talk takes another, which may be this one). */
export function releaseHeyAppuKeys(): void {
  if (open && registered) globalShortcut.unregister(open);
  open = null;
  registered = false;
}

/** Registers the open shortcut as Settings say, while Hey Appu is on. */
export function applyHeyAppuKeys(f: Settings['floating'], h: Settings['heyAppu'] | undefined, log: Logger): void {
  keys = h ? heyAppuKeys(f, h, process.platform) : null;
  const want = h?.enabled ? keys?.open ?? null : null;
  if (want === open && (!want || registered)) return;
  releaseHeyAppuKeys();
  open = want;
  if (!want) return;
  try { registered = globalShortcut.register(want, () => { openHeyAppuBox(); }); } catch (e) { log.warn('hey appu: the open shortcut was refused', { shortcut: want, error: String(e) }); }
  // another app holds it: Settings says so, and another can be picked
  if (!registered) log.warn('hey appu: the open shortcut is taken by another app', { shortcut: want });
}

/** What Settings shows: the shortcuts as they apply, the choices, push to talk's, and whether the system gave us the open one. */
export function heyAppuKeysStatus(): (HeyAppuKeys & { openRegistered: boolean }) | null {
  return keys ? { ...keys, openRegistered: !!open && registered } : null;
}
