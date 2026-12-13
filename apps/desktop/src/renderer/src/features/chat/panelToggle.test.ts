/**
 * The chat's top bar: the side panel's button sits at its end only while the panel is shut (the panel's own bar has it
 * while open), and the last open tab has no ×.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { BotSchema } from '@appubot/protocol';

vi.mock('../../lib/store', async (orig) => {
  const real = await orig<typeof import('../../lib/store')>();
  const useStore = Object.assign(<T,>(sel: (s: ReturnType<typeof real.getState>) => T): T => sel(real.getState()), real.useStore);
  return { ...real, useStore };
});

describe('the chat bar', async () => {
  beforeAll(() => { (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) }; });
  const { setState, computerOnScreen } = await import('../../lib/store');
  const { useChatTabs } = await import('../../components/layout/chatTabState');
  const { ChatHeader } = await import('./ChatHeader');
  const ada = BotSchema.parse({ id: 'ada', slug: 'ada', name: 'Ada', providerId: 'claude-code', workspace: '/w', createdAt: 0, updatedAt: 0 });
  const ben = BotSchema.parse({ id: 'ben', slug: 'ben', name: 'Ben', providerId: 'claude-code', workspace: '/w', createdAt: 0, updatedAt: 0 });
  const bar = (tabs: string[], rightOpen: boolean) => {
    setState({ bots: [ada, ben], groups: [], threads: [], pendingPermissions: [], unread: {}, selectedBotId: 'ada', selectedGroupId: null, mainPage: null, rightOpen } as never);
    useChatTabs.setState({ computer: computerOnScreen(), ids: tabs, on: 'b:ada' }, true);
    return renderToStaticMarkup(createElement(ChatHeader, { bot: ada, thread: undefined }));
  };

  it('ends with the side panel\'s button while the panel is shut, and leaves it to the panel while open', () => {
    expect(bar(['b:ada'], false)).toMatch(/aria-label="Bot details" aria-expanded="false" data-panel-toggle/);
    expect(bar(['b:ada'], true)).not.toContain('data-panel-toggle');
  });

  it('draws no × on the last open tab, and one on each of two', () => {
    expect(bar(['b:ada'], false)).not.toContain('data-tab-close');
    expect(bar(['b:ada', 'b:ben'], false).match(/data-tab-close/g)).toHaveLength(2);
  });
});
