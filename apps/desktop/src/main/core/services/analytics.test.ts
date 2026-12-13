import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ANALYTICS_EVENTS, SUPER_PROPS } from '@appubot/chat-core/analytics';
import { SettingsSchema, type Message, type Settings } from '@appubot/protocol';
import type { CoreCtx } from '../context';
import { deepMerge, silentLogger } from '../util';
import { AnalyticsService } from './analytics';
import type { TurnCompleted } from './chat';

interface Item { event: string; distinct_id: string; properties: Record<string, unknown> }
interface Sent { url: string; body: { api_key: string; batch: Item[] } }

let dir = '';
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); dir = ''; });

function setup(o: { version?: string; saved?: Record<string, unknown>; config?: boolean; before?: string; fail?: () => boolean } = {}) {
  dir ||= mkdtempSync(join(tmpdir(), 'appubot-analytics-'));
  if (o.before) writeFileSync(join(dir, 'analytics-version'), o.before);
  let settings = SettingsSchema.parse(o.saved ?? {});
  const listeners = new Set<(n: Settings, p: Settings) => void>();
  const turns = new Set<(e: TurnCompleted) => void>();
  const bus = new Set<(e: { event: string; payload: unknown }) => void>();
  const sent: Sent[] = [];
  const ctx = {
    deps: {
      version: o.version ?? '2026.1213.1',
      ...(o.config === false ? {} : { analytics: { key: 'phc_test', host: 'https://ph.example' } }),
      systemLanguage: () => 'en-IN',
      fetch: async (url: string, init: { body: string }) => {
        if (o.fail?.()) throw new Error('offline');
        sent.push({ url, body: JSON.parse(init.body) as Sent['body'] });
        return new Response('{}', { status: 200 });
      },
    },
    paths: { dataDir: dir },
    log: silentLogger,
    bus: { on: (fn: (e: { event: string; payload: unknown }) => void) => { bus.add(fn); return () => bus.delete(fn); } },
    s: {
      settings: {
        get: () => settings,
        update: (patch: Partial<Settings>) => {
          const prev = settings;
          settings = SettingsSchema.parse(deepMerge(prev, patch));
          for (const l of listeners) l(settings, prev);
          return settings;
        },
        onChange: (fn: (n: Settings, p: Settings) => void) => { listeners.add(fn); return () => listeners.delete(fn); },
      },
      chat: { onTurnCompleted: (fn: (e: TurnCompleted) => void) => { turns.add(fn); return () => turns.delete(fn); }, busyThreads: () => 0 },
      threads: { get: () => ({ providerId: 'claude-code@work' }) },
    },
  } as unknown as CoreCtx;
  const svc = new AnalyticsService(ctx);
  const all = () => sent.flatMap((s) => s.body.batch);
  return {
    svc, ctx, sent, all,
    events: () => all().map((b) => b.event),
    emit: (event: string, payload: unknown) => { for (const fn of bus) fn({ event, payload }); },
    turn: (e: TurnCompleted) => { for (const fn of turns) fn(e); },
  };
}

const reply = (parts: Message['parts'], o: Partial<Message> = {}): Message => ({
  id: 'msg_r', threadId: 't1', role: 'agent', parts, status: 'complete', via: 'desktop', createdAt: 1_000, updatedAt: 13_500, ...o,
} as Message);
const tool = (computer = false) => ({ type: 'tool_call', toolCallId: Math.random().toString(36), title: 'x', kind: 'other', status: 'completed', content: [], locations: [], ...(computer ? { computer: {} } : {}) }) as unknown as Message['parts'][number];

describe('analytics on the computer', () => {
  it('counts a new install once, tagged as the desktop app with the super properties', async () => {
    const { svc, all } = setup();
    svc.start();
    await svc.flush();
    const [installed] = all();
    expect(installed).toMatchObject({ event: 'app_installed', properties: { app: 'desktop', app_version: '2026.1213.1', locale: 'en-IN', plan: 'free', is_team: false } });
    expect(['mac', 'windows', 'linux']).toContain(installed!.properties.platform);
    expect(['direct', 'deb', 'appimage', 'brew', 'winget']).toContain(installed!.properties.install_source);
    await svc.stop();
  });

  it('an install from before this version is an update, not a new install', async () => {
    const { svc, events, all } = setup({ before: '2026.1201.1' });
    svc.start();
    await svc.flush();
    expect(events()).toEqual(['update_installed']);
    expect(all()[0]!.properties).toMatchObject({ from: '2026.1201.1', to: '2026.1213.1', via: 'auto' });
    await svc.stop();
  });

  it('turned off in Settings: nothing sent after, the id forgotten; back on is not a new install', async () => {
    const { svc, ctx, events, all } = setup();
    svc.start();
    await svc.flush();
    expect(existsSync(join(dir, 'analytics-id'))).toBe(true);
    ctx.s.settings.update({ usageSharing: { on: false, noticed: true } });
    expect(existsSync(join(dir, 'analytics-id'))).toBe(false);
    svc.trackFromWindow('feature_opened', { feature: 'workflows' });
    await svc.flush();
    expect(events()).toEqual(['app_installed']);
    ctx.s.settings.update({ usageSharing: { on: true, noticed: true } });
    svc.trackFromWindow('feature_opened', { feature: 'library' });
    await svc.flush();
    expect(events()).toEqual(['app_installed', 'feature_opened']);
    expect(all()[1]!.distinct_id).not.toBe(all()[0]!.distinct_id);
    await svc.stop();
  });

  it('starts off when the saved setting says so, and makes no id', async () => {
    const { svc, sent } = setup({ saved: { usageSharing: { on: false, noticed: true } } });
    svc.start();
    svc.track('version_stopped');
    await svc.flush();
    expect(sent).toEqual([]);
    expect(existsSync(join(dir, 'analytics-id'))).toBe(false);
    await svc.stop();
  });

  it('does nothing without a config (builds from source, dev runs, tests)', async () => {
    const { svc, sent } = setup({ config: false });
    svc.start();
    svc.track('version_stopped');
    await svc.flush();
    expect(sent).toEqual([]);
    expect(existsSync(join(dir, 'analytics-id'))).toBe(false);
  });

  it('counts finished turns, computer use and routine runs from the turn itself', async () => {
    const { svc, turn, all } = setup({ before: '2026.1213.1' });
    svc.start();
    svc.noteRoutineReply('msg_r');
    turn({ threadId: 't1', via: 'routine', status: 'complete', message: reply([tool(), tool(true), tool(true), { type: 'text', text: 'done' }]) });
    turn({ threadId: 't1', via: 'desktop', status: 'error', message: reply([], { id: 'msg_2', error: 'claude: command not found' }) });
    await svc.flush();
    const props = (e: string) => all().filter((b) => b.event === e).map((b) => b.properties);
    expect(props('turn_finished')).toMatchObject([
      { agent: 'claude-code', seconds: 12.5, tool_steps: 3, ok: true, reason: 'none' },
      { agent: 'claude-code', ok: false, reason: 'not_installed' },
    ]);
    expect(props('computer_use_used')).toMatchObject([{ steps: 2, ok: true }]);
    expect(props('routine_run')).toMatchObject([{ ok: true }]);
    expect(props('bot_start_failed')).toMatchObject([{ agent: 'claude-code', reason: 'not_installed' }]);
    await svc.stop();
  });

  it('links the install to the signed-in account and counts a sign-in made while running', async () => {
    const { svc, emit, all } = setup({ before: '2026.1213.1' });
    svc.start();
    emit('cloudAccount.updated', { signedIn: false, paired: false });
    emit('cloudAccount.updated', { signedIn: true, paired: false, account: { id: 'acct_1', plan: 'pro' }, teams: [{ team: { id: 'team_1' }, paired: false }] });
    svc.trackFromWindow('feature_opened', { feature: 'planning' });
    await svc.flush();
    const items = all();
    const identify = items.find((b) => b.event === '$identify')!;
    const anon = identify.properties.$anon_distinct_id as string;
    expect(identify).toMatchObject({ distinct_id: 'acct_1', properties: { $set: { plan: 'pro', is_team: true } } });
    expect(anon).toMatch(/[0-9a-f-]{36}/);
    expect(items.find((b) => b.event === 'signed_in')).toMatchObject({ distinct_id: 'acct_1', properties: { method: 'link' } });
    expect(items.find((b) => b.event === 'feature_opened')).toMatchObject({ distinct_id: 'acct_1', properties: { plan: 'pro', is_team: true, $groups: { workspace: 'team_1' } } });
    await svc.stop();
  });

  it('the window can send only catalog events and properties', async () => {
    const { svc, all } = setup({ before: '2026.1213.1' });
    svc.start();
    svc.trackFromWindow('anything_i_like', { text: 'hello' });
    svc.trackFromWindow('message_sent', { source: 'app', text: 'my secret', path: '/Users/ann/x' });
    svc.windowError({ name: 'TypeError', message: 'failed for ann@x.io at /Users/ann/notes.md', stack: 'TypeError: x\n    at f (/Users/ann/AppuBot.app/Contents/Resources/app.asar/out/renderer/index.js:1:2)' });
    await svc.flush();
    const items = all();
    expect(items.map((b) => b.event)).toEqual(['message_sent', '$exception']);
    const allowed = new Set([...Object.keys(ANALYTICS_EVENTS.message_sent), ...Object.keys(SUPER_PROPS), '$lib']);
    for (const k of Object.keys(items[0]!.properties)) expect(allowed).toContain(k);
    const json = JSON.stringify(items);
    for (const leak of ['my secret', 'ann@x.io', '/Users/ann']) expect(json).not.toContain(leak);
    expect(json).toContain('app.asar/out/renderer/index.js');
    await svc.stop();
  });

  it('an agent becoming ready is agent_connected (not one ready at launch)', async () => {
    const { svc, emit, all } = setup({ before: '2026.1213.1' });
    svc.start();
    const p = (ready: boolean) => ({ id: 'codex', installed: true, authStatus: ready ? 'authenticated' : 'needs_auth', auth: { state: ready ? 'logged_in' : 'logged_out', plan: 'ChatGPT Plus', checkedAt: 1 } });
    emit('providers.updated', [{ ...p(true), id: 'claude-code' }, p(false)]);
    emit('provider.updated', p(true));
    await svc.flush();
    expect(all().filter((b) => b.event === 'agent_connected').map((b) => b.properties)).toMatchObject([{ agent: 'codex', sign_in: 'subscription', ok: true }]);
    await svc.stop();
  });
});
