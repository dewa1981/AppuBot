import { describe, expect, it, vi } from 'vitest';
import {
  ANALYTICS_EVENTS, AnalyticsClient, type AnalyticsKey, type AnalyticsStorage, PERSON_PROPS, SUPER_PROPS, analyticsAgent,
  cleanEvent, exceptionList, firstTouch, firstTouchFromMetadata, firstTouchMetadata, scrubFilename, scrubMessage,
} from './index';

const memory = (): AnalyticsStorage & { data: Map<AnalyticsKey, string> } => {
  const data = new Map<AnalyticsKey, string>();
  return { data, get: (k) => data.get(k), set: (k, v) => { data.set(k, v); }, remove: (k) => { data.delete(k); } };
};

function rig(opts: { enabled?: boolean; key?: string } = {}) {
  const storage = memory();
  const sent: { url: string; body: { api_key: string; batch: { event: string; distinct_id: string; properties: Record<string, unknown> }[] } }[] = [];
  let now = Date.parse('2026-12-13T10:00:00Z');
  let n = 0;
  const client = new AnalyticsClient({
    key: 'key' in opts ? opts.key : 'phc_test',
    host: 'https://ingest.test',
    app: 'desktop',
    storage,
    enabled: opts.enabled ?? true,
    superProps: () => ({ platform: 'mac', app_version: '2026.1213.1', os_version: '25.1.0', arch: 'arm64', locale: 'en', plan: 'free', is_team: false }),
    fetch: async (url, init) => { sent.push({ url, body: JSON.parse(init.body) }); return { ok: true, status: 200 }; },
    newId: () => `anon-${++n}`,
    now: () => now,
    flushAt: 1000,
  });
  const events = () => sent.flatMap((s) => s.body.batch);
  return { client, storage, sent, events, tick: (ms: number) => { now += ms; } };
}

/** what may appear in any sent event's properties: the catalog's, the super properties and PostHog's own */
const PH_OWN = new Set(['$lib', '$groups', '$anon_distinct_id', '$set', '$set_once', '$group_type', '$group_key', '$group_set', '$exception_list', '$exception_level']);
function assertOnlyCatalog(batch: { event: string; properties: Record<string, unknown> }[]) {
  for (const item of batch) {
    const allowed = new Set([
      ...Object.keys(SUPER_PROPS), ...PH_OWN,
      ...(item.event in ANALYTICS_EVENTS ? Object.keys(ANALYTICS_EVENTS[item.event as keyof typeof ANALYTICS_EVENTS]) : []),
    ]);
    for (const key of Object.keys(item.properties)) expect(allowed, `${item.event}.${key}`).toContain(key);
    const set = (item.properties.$set ?? item.properties.$set_once) as Record<string, unknown> | undefined;
    for (const key of Object.keys(set ?? {})) expect(Object.keys(PERSON_PROPS)).toContain(key);
  }
}

describe('the event catalog', () => {
  it('uses snake_case names and properties, and never a free-text property', () => {
    for (const [event, props] of Object.entries(ANALYTICS_EVENTS)) {
      expect(event).toMatch(/^\$?[a-z][a-z_]*$/);
      for (const [key, kind] of Object.entries(props)) {
        expect(key).toMatch(/^[a-z][a-z_]*$/);
        expect(['bool', 'count', 'seconds', 'usd', 'version', 'slug', 'domain', 'path', 'tag'].includes(kind as string) || Array.isArray(kind), `${event}.${key}`).toBe(true);
      }
    }
  });

  it('has the plan\'s events and none of the retired ones', () => {
    for (const e of ['app_installed', 'app_active', 'message_sent', 'bot_created', 'channel_added', 'signed_in', 'download_clicked', 'downloads_daily', 'checkout_started', 'bot_start_failed', 'star_prompt_answered', 'trial_started', 'plan_changed', 'cancel_requested', 'team_member_added', 'account_deleted']) {
      expect(ANALYTICS_EVENTS).toHaveProperty(e);
    }
    for (const e of ['app_opened', 'telegram_added', 'messenger_added', 'onboarding_completed', 'cloud_subscribed', 'cloud_cancelled']) expect(ANALYTICS_EVENTS).not.toHaveProperty(e);
  });

  it('drops events outside the catalog and properties an event does not name', () => {
    expect(cleanEvent('my_event', { a: 1 })).toBeNull();
    expect(cleanEvent('message_sent', { source: 'app', text: 'hello there', attachments: 2, in_group: true })).toEqual({ source: 'app', attachments: 2, in_group: true });
  });

  it('checks every value against its kind', () => {
    expect(cleanEvent('message_sent', { source: 'carrier pigeon' })).toEqual({});
    expect(cleanEvent('marketplace_added', { kind: 'app', slug: 'Gmail Inbox for sarthak@x.com' })).toEqual({ kind: 'app' });
    expect(cleanEvent('marketplace_added', { kind: 'skill', slug: 'pdf-tools' })).toEqual({ kind: 'skill', slug: 'pdf-tools' });
    expect(cleanEvent('update_installed', { from: '/Users/me/AppuBot', to: '2026.1213.1' })).toEqual({ to: '2026.1213.1' });
    expect(cleanEvent('turn_finished', { seconds: 12.3456, tool_steps: -1, ok: 'yes' })).toEqual({ seconds: 12.35 });
    expect(cleanEvent('download_clicked', { ref_domain: 'www.News.ycombinator.com', utm_campaign: 'me@mail.com', landing_path: '/compare?x=1' }))
      .toEqual({ ref_domain: 'news.ycombinator.com', landing_path: '/compare' });
  });

  it('names agents by their built-in, profiles included, else other', () => {
    expect(analyticsAgent('claude-code@work')).toBe('claude-code');
    expect(analyticsAgent('gemini-cli')).toBe('gemini');
    expect(analyticsAgent('my-own-agent')).toBe('other');
    expect(analyticsAgent(undefined)).toBe('other');
  });
});

describe('the client', () => {
  it('sends catalog events with the super properties and the install id', async () => {
    const { client, events, storage } = rig();
    client.start({ installSource: 'direct' });
    client.track('bot_created', { source: 'duplicate', agent: 'codex', computer_use: true });
    await client.flush();
    const [installed, created] = events();
    expect(installed).toMatchObject({ event: 'app_installed', distinct_id: 'anon-1', properties: { install_source: 'direct', app: 'desktop', platform: 'mac' } });
    expect(created).toMatchObject({ event: 'bot_created', properties: { source: 'duplicate', agent: 'codex', computer_use: true, app_version: '2026.1213.1', plan: 'free', is_team: false } });
    expect(storage.data.get('id')).toBe('anon-1');
    await client.stop(0);
  });

  it('sends nothing without a key', async () => {
    const { client, sent, storage } = rig({ key: undefined });
    client.start({ installSource: 'direct' });
    client.track('feature_opened', { feature: 'workflows' });
    await client.flush();
    expect(sent).toEqual([]);
    expect(storage.data.size).toBe(0);
  });

  it('links the install to the account on sign-in, once', async () => {
    const { client, events } = rig();
    client.track('feature_opened', { feature: 'library' });
    client.identify('acct_1', { heard_from: 'youtube' });
    client.identify('acct_1');
    client.track('message_sent', { source: 'app' });
    await client.flush();
    const all = events();
    expect(all.map((e) => e.event)).toEqual(['feature_opened', '$identify', 'message_sent']);
    expect(all[0]!.distinct_id).toBe('anon-1');
    expect(all[1]).toMatchObject({ distinct_id: 'acct_1', properties: { $anon_distinct_id: 'anon-1', $set: { heard_from: 'youtube' } } });
    expect(all[2]!.distinct_id).toBe('acct_1');
    client.signOut();
    client.track('feature_opened', { feature: 'tabs' });
    await client.flush();
    expect(events().at(-1)!.distinct_id).toBe('anon-1');
  });

  it('puts a team\'s events in the workspace group', async () => {
    const { client, events } = rig();
    client.identify('acct_1');
    client.setWorkspace('ws_9', { plan: 'team', seats: 4 });
    client.track('group_created', { members: 3 });
    client.setWorkspace(null);
    client.track('group_created', { members: 2 });
    await client.flush();
    const [, group, inTeam, solo] = events();
    expect(group).toMatchObject({ event: '$groupidentify', properties: { $group_type: 'workspace', $group_key: 'ws_9', $group_set: { plan: 'team', seats: 4 } } });
    expect(inTeam!.properties.$groups).toEqual({ workspace: 'ws_9' });
    expect(solo!.properties.$groups).toBeUndefined();
  });

  it('turned off: sends nothing, forgets the id and the account and drops what waited', async () => {
    const { client, sent, storage, events } = rig();
    client.start({ installSource: 'direct' });
    client.identify('acct_1');
    client.track('feature_opened', { feature: 'workflows' });
    client.setEnabled(false);
    expect(storage.data.get('id')).toBeUndefined();
    expect(storage.data.get('account')).toBeUndefined();
    client.track('feature_opened', { feature: 'planning' });
    client.identify('acct_1');
    client.captureException(new Error('boom'));
    client.noteActivity();
    await client.flush();
    expect(sent).toEqual([]);
    expect(client.distinctId).toBeNull();
    // back on: a fresh id, and not a new install
    client.setEnabled(true);
    client.start({ installSource: 'direct' });
    client.track('feature_opened', { feature: 'usage' });
    await client.flush();
    expect(events().map((e) => [e.event, e.distinct_id])).toEqual([['feature_opened', 'anon-2']]);
    await client.stop(0);
  });

  it('starting turned off sends nothing and makes no id', async () => {
    const { client, sent, storage } = rig({ enabled: false });
    client.start({ installSource: 'store' });
    client.track('app_active', {});
    await client.flush();
    expect(sent).toEqual([]);
    expect(storage.data.size).toBe(0);
    await client.stop(0);
  });

  it('beats app_active at most every five minutes while used or working', async () => {
    const { client, events, tick } = rig();
    client.noteActivity();
    tick(60_000); client.beat();
    tick(4 * 60_000); client.beat();
    tick(60_000); client.noteActivity(); client.beat();
    tick(10 * 60_000); client.beat(); // idle and nothing working: no beat
    client.setWorking(true);
    tick(5 * 60_000); client.beat();
    await client.flush();
    const beats = events().filter((e) => e.event === 'app_active');
    expect(beats.map((b) => b.properties.working)).toEqual([false, false, true, true]);
    expect(beats[2]!.properties.in_front).toBe(false);
  });

  it('keeps events through a failed send', async () => {
    const storage = memory();
    let fail = true;
    const sent: unknown[] = [];
    const client = new AnalyticsClient({
      key: 'k', host: 'h', app: 'phone', storage, enabled: true, superProps: () => ({}), flushAt: 1000,
      fetch: async (_u, init) => { if (fail) return { ok: false, status: 503 }; sent.push(JSON.parse(init.body)); return { ok: true, status: 200 }; },
    });
    client.track('voice_used', { mode: 'push_to_talk' });
    await client.flush();
    expect(client.pending()).toHaveLength(1);
    fail = false;
    await client.flush();
    expect(sent).toHaveLength(1);
  });
});

describe('no personal data', () => {
  it('nothing outside the catalog leaves, whatever the caller passes', async () => {
    const { client, events } = rig();
    const sneaky = { text: 'my secret message', email: 'a@b.co', path: '/Users/sarthak/x', url: 'https://bank.example', name: 'Sarthak' };
    for (const event of Object.keys(ANALYTICS_EVENTS)) client.track(event as never, sneaky as never);
    client.identify('acct_1', sneaky as never);
    client.setPerson({ heard_from: 'friend', ...sneaky } as never);
    client.setWorkspace('ws', sneaky as never);
    client.captureException(new Error('failed to read /Users/sarthak/Documents/taxes.pdf for sarthak@appubot.com: "please send the invoice to my boss"'));
    await client.flush();
    const batch = events();
    assertOnlyCatalog(batch);
    const json = JSON.stringify(batch);
    for (const leak of ['secret message', 'a@b.co', 'sarthak@', '/Users/sarthak', 'bank.example', 'Sarthak', 'taxes.pdf', 'invoice']) expect(json).not.toContain(leak);
  });

  it('scrubs error messages and stacks', () => {
    expect(scrubMessage('ENOENT: open \'/home/ann/notes/plan.md\' failed')).toBe("ENOENT: open '<path>' failed");
    expect(scrubMessage('fetch https://x.com/a?b=c failed for ann@x.io')).toBe('fetch <url> failed for <email>');
    expect(scrubMessage('Cannot read properties of undefined (reading \'id\')')).toBe("Cannot read properties of undefined (reading 'id')");
    expect(scrubMessage('bad token sk-ant-abcdefghijklmnopqrstuvwxyz0123456789')).toBe('bad token <token>');
    expect(scrubFilename('/Users/ann/Applications/AppuBot.app/Contents/Resources/app.asar/out/main/index.js')).toBe('app.asar/out/main/index.js');
    expect(scrubFilename('C:\\Users\\Ann\\AppData\\Local\\Programs\\AppuBot\\resources\\app.asar\\out\\renderer\\x.js')).toBe('app.asar/out/renderer/x.js');
    expect(scrubFilename('https://appu.bot/_next/static/chunks/12.js?v=1')).toBe('_next/static/chunks/12.js');
    expect(scrubFilename('/home/ann/secret/thing.js')).toBe('thing.js');
    const err = new TypeError('x is not a function');
    err.stack = 'TypeError: x is not a function\n    at send (/Users/ann/app.asar/out/main/index.js:10:5)\n    at async run (node:internal/process:1:1)';
    const [entry] = exceptionList(err, false);
    expect(entry).toMatchObject({ type: 'TypeError', value: 'x is not a function', mechanism: { handled: false } });
    expect(entry!.stacktrace!.frames.map((f) => f.filename)).toEqual(['node:internal/process', 'app.asar/out/main/index.js']);
  });
});

describe('first touch', () => {
  it('reads the referrer site, UTM tags and landing page, never our own site', () => {
    expect(firstTouch('https://appu.bot/compare?utm_source=x&utm_medium=social&utm_campaign=launch&email=a@b.c', 'https://www.google.com/search?q=private'))
      .toEqual({ landing_path: '/compare', utm_source: 'x', utm_medium: 'social', utm_campaign: 'launch', ref_domain: 'google.com' });
    expect(firstTouch('https://appu.bot/', 'https://appu.bot/pricing')).toEqual({ landing_path: '/' });
  });

  it('goes through checkout metadata and back', () => {
    const touch = { ref_domain: 'youtube.com', utm_campaign: 'dec', landing_path: '/download' };
    const meta = firstTouchMetadata(touch);
    expect(meta).toEqual({ ref_domain: 'youtube.com', ref_utm_campaign: 'dec', ref_landing_path: '/download' });
    expect(firstTouchFromMetadata({ ...meta, account_id: 'acct' })).toEqual(touch);
  });
});

vi.useRealTimers();
