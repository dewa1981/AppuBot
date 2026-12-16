/**
 * The bot chat's header has no bar: the bot itself (its face, its name) is the side panel's button, marked as the
 * panel's toggle only while the panel is shut (the panel's own close button has the mark while open), with no chat tabs,
 * back or forward. A group room keeps its bar with the tabs, where the last open tab has no ×.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { BotSchema, GroupSchema } from '@appubot/protocol';

vi.mock('../../lib/store', async (orig) => {
  const real = await orig<typeof import('../../lib/store')>();
  const useStore = Object.assign(<T,>(sel: (s: ReturnType<typeof real.getState>) => T): T => sel(real.getState()), real.useStore);
  return { ...real, useStore };
});

describe('the chat\'s header', async () => {
  beforeAll(() => { (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) }; });
  const { setState, computerOnScreen } = await import('../../lib/store');
  const { useChatTabs } = await import('../../components/layout/chatTabState');
  const { ChatHeader } = await import('./ChatHeader');
  const { ChatTabs } = await import('../../components/layout/ChatTabs');
  const ada = BotSchema.parse({ id: 'ada', slug: 'ada', name: 'Ada', providerId: 'claude-code', workspace: '/w', createdAt: 0, updatedAt: 0 });
  const team = GroupSchema.parse({ id: 'team', name: 'Team', botIds: ['ada', 'ben'], createdAt: 0, updatedAt: 0 });
  const ben = BotSchema.parse({ id: 'ben', slug: 'ben', name: 'Ben', providerId: 'claude-code', workspace: '/w', createdAt: 0, updatedAt: 0 });
  const bar = (tabs: string[], rightOpen: boolean) => {
    setState({ bots: [ada, ben], groups: [], threads: [], pendingPermissions: [], unread: {}, selectedBotId: 'ada', selectedGroupId: null, mainPage: null, rightOpen } as never);
    useChatTabs.setState({ computer: computerOnScreen(), ids: tabs, on: 'b:ada' }, true);
    return renderToStaticMarkup(createElement(ChatHeader, { bot: ada, thread: undefined }));
  };

  const room = (tabs: string[]) => {
    setState({ bots: [ada, ben], groups: [team], threads: [], pendingPermissions: [], unread: {}, selectedBotId: null, selectedGroupId: 'team', mainPage: null, rightOpen: false } as never);
    useChatTabs.setState({ computer: computerOnScreen(), ids: tabs, on: 'g:team' }, true);
    return renderToStaticMarkup(createElement(ChatTabs, { here: 'g:team' }));
  };

  it('makes the bot the side panel\'s button, marked as its toggle while the panel is shut and left to the panel while open', () => {
    expect(bar(['b:ada'], false)).toMatch(/aria-label="Bot details" aria-expanded="false" data-panel-toggle/);
    const open = bar(['b:ada'], true);
    expect(open).toMatch(/aria-label="Bot details" aria-expanded="true"/);
    expect(open).not.toContain('data-panel-toggle');
  });

  it('shows the bot\'s name and no tabs, back or forward, however many chats are open', () => {
    const html = bar(['b:ada', 'b:ben'], false);
    expect(html).toContain('>Ada<');
    expect(html).not.toContain('Ben');
    expect(html).not.toContain('role="tablist"');
    expect(html).not.toContain('data-tab-close');
    expect(html).not.toContain('aria-label="Back"');
  });

  it('draws no × on a room\'s last open tab, and one on each of two', () => {
    expect(room(['g:team'])).not.toContain('data-tab-close');
    expect(room(['g:team', 'b:ben']).match(/data-tab-close/g)).toHaveLength(2);
  });
});
