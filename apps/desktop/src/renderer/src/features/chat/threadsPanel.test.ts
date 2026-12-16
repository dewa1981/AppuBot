/**
 * The side panel's Threads tab: with a main thread, the bot's other chats in three groups, In progress (open), Done and
 * Archived (closed), never the main thread itself; with no Show more and no New thread. On a computer from before main
 * threads, every chat. A chat that was once a side thread reads as one of the bot's chats. The palette's latest chats.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { BotSchema, ThreadSchema, type Thread } from '@appubot/protocol';

vi.mock('../../lib/store', async (orig) => {
  const real = await orig<typeof import('../../lib/store')>();
  const useStore = Object.assign(<T,>(sel: (s: ReturnType<typeof real.getState>) => T): T => sel(real.getState()), real.useStore);
  return { ...real, useStore };
});

const T0 = 1_760_000_000_000;
let n = 0;
const chat = (id: string, o: Partial<Thread> = {}): Thread => { n++; return ThreadSchema.parse({ id, botId: 'b1', title: id, providerId: 'claude-code', cwd: '/w', createdAt: T0 + n, updatedAt: T0 + n, lastActiveAt: T0 + n, ...o }); };
/** a side thread saved before they were removed: its task is dropped as it is read */
const former = (id: string): Thread => { n++; return ThreadSchema.parse({ id, botId: 'b1', title: id, providerId: 'codex', cwd: '/w', createdAt: T0 + n, updatedAt: T0 + n, lastActiveAt: 0, task: { parentId: 'main', rootId: 'main', depth: 1, state: 'done', startedAt: T0 + n } }); };

describe('the Threads tab and the palette', async () => {
  beforeAll(() => { (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), location: { search: '' } }; });
  const { setState } = await import('../../lib/store');
  const { ThreadsPanel, panelList } = await import('./ThreadsPanel');
  const { ThreadRow } = await import('./ThreadSwitcher');
  const { recentChats } = await import('../../components/layout/QuickSwitcher');
  const bot = BotSchema.parse({ id: 'b1', slug: 'appu', name: 'Appu', providerId: 'claude-code', workspace: '/w', createdAt: T0, updatedAt: T0 });
  const all = [chat('c2'), chat('c1'), former('k-done'), chat('c-run', { status: 'running' }), chat('c-wait', { status: 'waiting' }), chat('main')];
  const render = (b = bot, selectedThreadId: string | null = null, threads = all) => {
    setState({ bots: [b], selectedBotId: 'b1', selectedGroupId: null, threads, selectedThreadId, unread: {}, pendingPermissions: [] } as never);
    return renderToStaticMarkup(createElement(ThreadsPanel));
  };
  const withMain = { ...bot, mainThreadId: 'main' };
  const rows = (html: string) => [...html.matchAll(/data-thread-row="([^"]+)"/g)].map((m) => m[1]);
  /** each group's row: its name, count and whether it is open */
  const groupsOf = (html: string) => [...html.matchAll(/aria-expanded="(\w+)"[^>]*data-thread-group[^>]*><span[^>]*>([^<]+)<\/span><span[^>]*>(\d+)</g)].map((m) => [m[2], m[3], m[1]]);
  const row = (html: string, id: string) => html.split(`data-thread-row="${id}"`)[1]!.split('data-thread-row=')[0]!;

  it('never lists the main thread: what is going in In progress, the rest in Done and Archived, closed, with no Show more or New thread', () => {
    const html = render(withMain);
    expect(rows(html)).toEqual(['c-wait', 'c-run']);
    expect(groupsOf(html)).toEqual([['In progress', '2', 'true'], ['Done', '3', 'false']]);
    expect(html).not.toMatch(/Show \d+ more/);
    expect(html).not.toContain('New thread');
    expect(panelList(all, 'b1', 'main').map((r) => r.thread.id)).toEqual(['c-wait', 'c-run', 'k-done', 'c1', 'c2']);
    const shelved = render(withMain, null, all.map((x) => (x.id === 'k-done' || x.id === 'c2' ? { ...x, archivedAt: T0 } : x)));
    expect(groupsOf(shelved)).toEqual([['In progress', '2', 'true'], ['Done', '1', 'false'], ['Archived', '2', 'false']]);
  });

  it('renames, archives one that is done and takes it back out, on hover; no Stop or Try again', () => {
    const rowOf = (id: string, o: object) => renderToStaticMarkup(createElement(ThreadRow, { t: all.find((t) => t.id === id)!, active: false, onScreen: false, unread: false, waiting: false, now: T0, renaming: false, onHover() {}, onOpen() {}, onRename() {}, onRenamed() {}, ...o }));
    expect(rowOf('k-done', { archive: 'archive' })).toMatch(/aria-label="Rename thread"[\s\S]*aria-label="Archive"[\s\S]*aria-label="Delete thread"/);
    expect(rowOf('k-done', { archive: 'unarchive' })).toContain('aria-label="Unarchive"');
    expect(rowOf('c-run', {})).not.toMatch(/aria-label="(Stop|Try again|Archive)"/);
  });

  it('is every chat on a computer from before main threads', () => {
    expect(rows(render())).toEqual(['main', 'c-wait', 'c-run', 'k-done', 'c1', 'c2']);
  });

  it('is one stop for Tab, on the chat on screen, its actions after it; the arrows reach the rest', () => {
    const stops = (html: string) => [...html.matchAll(/data-thread-open="([^"]+)" tabindex="0"/g)].map((m) => m[1]);
    expect(stops(render(bot, 'c1'))).toEqual(['c1']);
    expect(row(render(bot, 'c1'), 'c1')).toMatch(/aria-label="Rename thread" tabindex="0"|tabindex="0"[^>]*aria-label="Rename thread"/);
    expect(row(render(bot, 'c1'), 'c2')).not.toContain('tabindex="0"');
    // nothing on screen: the first row
    expect(stops(render())).toEqual(['main']);
  });

  it('with only the main thread: nothing to list', () => {
    const only = { ...bot, mainThreadId: 'main2' };
    expect(panelList([chat('main2')], 'b1', 'main2')).toEqual([]);
    const none = render(only, 'main2', [chat('main2')]);
    expect(none).toContain('No threads yet');
    expect(none).not.toContain('first message');
  });

  it('names each row\'s model', () => {
    const models = [{ id: 'gpt-6.2', name: 'GPT-6.2' }];
    const html = render(withMain, 'main', all.map((x) => (x.id === 'c-run' ? { ...x, models, modelId: 'gpt-6.2' } : x)));
    expect(row(html, 'c-run')).toMatch(/data-thread-model[^>]*>(<[^>]*>)*[^<]*GPT-6\.2/);
  });

  it("lists the bot's latest chats in the palette, a former side thread among them", () => {
    expect(recentChats(all, 'b1').map((t) => t.id)).toEqual(['main', 'c-wait', 'c-run', 'k-done', 'c1']);
  });
});
