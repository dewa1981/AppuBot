import { describe, expect, it } from 'vitest';
import { Methods, SettingsSchema, heyAppuIdle, type MethodName } from '@appubot/protocol';
import type { CoreCtx } from '../../context';
import { buildHandlers, checkRole } from '../../handlers';

const METHODS = Object.keys(Methods).filter((m) => m.startsWith('heyAppu.')) as MethodName[];

function handlersWith(heyAppu: object) {
  const settings = SettingsSchema.parse({ heyAppu });
  return buildHandlers({ s: { settings: { get: () => settings } } } as unknown as CoreCtx);
}

describe('Hey Appu on the gateway', () => {
  it('is for this computer\'s own windows: a paired device or a bot is refused', () => {
    expect(METHODS.length).toBeGreaterThan(5);
    for (const method of METHODS) {
      expect(() => checkRole(method, {}, { role: 'owner', deviceId: 'desktop' })).not.toThrow();
      expect(() => checkRole(method, {}, { role: 'full', deviceId: 'phone' })).toThrow();
      expect(() => checkRole(method, {}, { role: 'limited', deviceId: 'phone' })).toThrow();
      expect(() => checkRole(method, {}, { role: 'agent', deviceId: 'a', agent: { threadId: 't', botId: 'b' } })).toThrow();
    }
  });

  it('rests, and refuses to act, until its session runs', async () => {
    const off = handlersWith({});
    expect(await off['heyAppu.get']({}, { role: 'owner', deviceId: 'desktop' })).toEqual(heyAppuIdle(false));
    expect(() => off['heyAppu.start']({ text: 'scroll down', origin: 'typed' }, { role: 'owner', deviceId: 'desktop' })).toThrow(/off/);
    const on = handlersWith({ enabled: true, mode: 'guide' });
    expect(await on['heyAppu.get']({}, { role: 'owner', deviceId: 'desktop' })).toMatchObject({ enabled: true, mode: 'guide', status: 'idle' });
  });
});
