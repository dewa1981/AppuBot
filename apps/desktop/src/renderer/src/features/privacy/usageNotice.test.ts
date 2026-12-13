/**
 * The usage notice shows once per install: once shown it stays away after a relaunch, whether it was answered or not,
 * and a cloud computer coming on screen (its own settings, never told) doesn't bring it back.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsSchema, type Settings } from '@appubot/protocol';

/** this Mac's settings.json, as its core keeps it across launches */
let macFile = '';
const macSaved = (): Settings => SettingsSchema.parse(JSON.parse(macFile));

vi.mock('../../lib/thisMac', () => ({
  updateMacSettings: async (patch: Partial<Settings>) => {
    const next = SettingsSchema.parse({ ...macSaved(), ...patch });
    macFile = JSON.stringify(next);
    return next;
  },
}));
vi.mock('../../lib/choices', () => ({ updateSettings: async () => { throw new Error('the notice saves this Mac’s own settings'); } }));

import { setActiveComputer, setCloudGateway, type GatewayLike } from '../../lib/gateway';
import { getState, setState } from '../../lib/store';
import { watchUsageNotice } from './usageNotice';

const NOTICE = 'usage-notice';
const shown = () => getState().toasts.some((t) => t.id === NOTICE);
const notice = () => getState().toasts.find((t) => t.id === NOTICE)!;
const settle = () => new Promise((r) => setTimeout(r, 0));

let stop: (() => void) | null = null;
/** a launch: the window starts empty, then this Mac's hello and settings arrive and the notice is watched */
function launch(): void {
  stop?.();
  setActiveComputer('local');
  setCloudGateway(null);
  const mac = macSaved();
  setState({ toasts: [], settings: mac, macSettings: mac, hydrated: true });
  stop = watchUsageNotice();
}

beforeEach(() => {
  macFile = JSON.stringify(SettingsSchema.parse({ onboarded: true }));
});
afterEach(() => { stop?.(); stop = null; setCloudGateway(null); setActiveComputer('local'); });

describe('the usage notice', () => {
  it('shows on the first launch after setup', () => {
    launch();
    expect(shown()).toBe(true);
  });

  it('stays hidden after a relaunch once Got it is pressed', async () => {
    launch();
    notice().actions![0]!.onClick();
    await settle();
    expect(shown()).toBe(false);
    launch();
    expect(shown()).toBe(false);
  });

  it('stays hidden after a relaunch when the app was quit with it still showing', async () => {
    launch();
    expect(shown()).toBe(true);
    await settle();
    launch();
    expect(shown()).toBe(false);
  });

  it('stays hidden after a relaunch once Settings is pressed', async () => {
    launch();
    notice().actions![1]!.onClick();
    await settle();
    launch();
    expect(shown()).toBe(false);
  });

  it('leaves the sharing switch as it was', async () => {
    launch();
    notice().actions![0]!.onClick();
    await settle();
    expect(macSaved().usageSharing).toEqual({ on: true, noticed: true });
  });

  it('stays hidden when a cloud computer comes on screen at launch', async () => {
    macFile = JSON.stringify(SettingsSchema.parse({ onboarded: true, usageSharing: { on: true, noticed: true } }));
    launch();
    expect(shown()).toBe(false);
    // the cloud computer's saved copy is laid in before it is the computer on screen (cloudClient's swapPlace): its
    // own settings were never told about the notice
    const cloud = SettingsSchema.parse({ onboarded: true });
    setCloudGateway({} as GatewayLike);
    setState({ settings: cloud });
    setActiveComputer('cloud');
    await settle();
    expect(shown()).toBe(false);
    expect(macSaved().usageSharing).toEqual({ on: true, noticed: true });
  });
});
