/**
 * Hey Appu put together: the session over the real parts. The helper (macOS: the Swift helper over its pipe), frames
 * and element tables from its stream, the gate, the grammar and instant commands, the agent cursor, the draw layer
 * (the `heyAppu.draw` event), the one-actor lease shared with the bots, Private mode's app, and the person's models.
 * Element tables are read from the helper when a turn asks for the frame's table; held frames come from its events.
 * Requests are routed (route.ts): long jobs go to a bot through `chat.send`, and the bot's turn leaves AppuBot behind.
 */
import { HEY_APPU_SETTINGS_DEFAULTS, isCloudHearer, type HeyAppuSettings } from '@appubot/protocol';
import type { CoreCtx } from '../../context';
import type { HelperTransport } from '../nativeHelper';
import type { Clock, ElementStore, ModelResolver } from './contracts';
import { HeyAppuCursor } from './cursor';
import { HeyAppuElements } from './elements';
import { HeyAppuFrames, type FrameImages } from './frames';
import { createGate } from './gate';
import { createLineParser } from './grammar';
import { MacHeyAppuHelper } from './helper';
import { matchInstant } from './instant';
import { coreModelDeps } from './models/fromCore';
import { HeyAppuModels, plannerFor, THIS_COMPUTER } from './models';
import { resolvePrivateApp } from './private';
import { heyAppuOutsideFor, type HeyAppuRecords } from './records';
import { HeyAppuRouter } from './route';
import { HeyAppuSession } from './session';
import { HeyAppuLive } from './live/call';

export interface HeyAppuParts {
  transport: HelperTransport;
  models: ModelResolver;
  /** crops for `inspect` and `copy` (Electron's nativeImage in the app) */
  images?: FrameImages;
  clock?: Clock;
  /** memory, notes, routines and the history, and the outside agents' side (records.ts); absent: none kept */
  records?: HeyAppuRecords;
}

/** how long a turn waits for the helper to read the frame's element table (ms) */
const TABLE_WAIT_MS = 1_500;

/** The agent cursor's look while Hey Appu works: AppuBot's own orange circle. */
const LOOK = { figure: 'circle' as const, color: '#F58056', seed: 0.5 };

export function createHeyAppu(ctx: CoreCtx, parts: HeyAppuParts): HeyAppuSession {
  const clock = parts.clock ?? { now: () => Date.now() };
  const settings = (): HeyAppuSettings => ctx.s.settings.get().heyAppu ?? HEY_APPU_SETTINGS_DEFAULTS;
  const helper = new MacHeyAppuHelper(parts.transport, { clock, genBase: Date.now() });
  const frames = new HeyAppuFrames({ clock, ...(parts.images ? { images: parts.images } : {}) });
  const tables = new HeyAppuElements();
  helper.on((e) => {
    if (e.kind === 'held') frames.hold(e.reason, e.since);
    else if (e.kind === 'released') frames.release(e.at);
  });
  /* a turn's table is read from the helper the first time it's asked for; the session's own look-ups only read what's there */
  const elements: ElementStore = {
    push: (t) => tables.push(t),
    row: (id, n) => tables.row(id, n),
    render: (t) => tables.render(t),
    async forFrame(seq, timeoutMs, signal) {
      const have = await tables.forFrame(seq, 0, signal);
      if (have || timeoutMs <= 0) return have;
      const read = await helper.elements(undefined, seq, tables.latest()).catch(() => undefined);
      if (read) tables.push(read);
      return tables.forFrame(seq, Math.min(timeoutMs, TABLE_WAIT_MS), signal);
    },
  };
  const host = ctx.deps.agentCursor;
  const router = new HeyAppuRouter({
    bots: () => ctx.s.bots.list(),
    defaultBot: () => settings().defaultBot,
    recentBot: () => recentBot(ctx),
    decider: async () => (await parts.models.resolve()).decider,
    send: (botId, text, o) => {
      const sent = ctx.s.chat.send({ botId, text, attachments: [], images: [] }, 'desktop', { preface: o.preface, waits: true, heyAppu: { origin: o.origin } });
      return { threadId: sent.userMessage.threadId, agentMessageId: sent.agentMessageId };
    },
    warm: (botId) => { try { ctx.s.chat.warm(botId, undefined, { session: true }); } catch (e) { ctx.log.warn('hey appu: the bot did not warm', String(e)); } },
    stayBehind: (id) => ctx.s.computer.stayBehind(id),
  });
  if (parts.records) parts.records.runningApps = () => helper.runningApps();
  if (parts.records) heyAppuOutsideFor(ctx, parts.records, {
    createParser: createLineParser,
    elements,
    models: (planner) => (planner ? new HeyAppuModels({ ...coreModelDeps(ctx), settings: () => ({ ...settings(), planner }) }) : parts.models),
    local: async (pick) => {
      const got = await plannerFor(pick, coreModelDeps(ctx));
      if (!('model' in got)) return false;
      got.model.close();
      return got.model.company === THIS_COMPUTER;
    },
  });
  const session: HeyAppuSession = new HeyAppuSession({
    ...parts.records?.hooks(),
    clock,
    platform: 'mac',
    settings,
    emit: (event: 'heyAppu.state' | 'heyAppu.safety', payload: unknown) => ctx.bus.emit(event, payload as never),
    helper,
    frames,
    elements,
    gate: createGate(),
    models: parts.models,
    createParser: createLineParser,
    matchInstant,
    lease: ctx.s.computer.actors,
    ...(host ? { cursor: new HeyAppuCursor({ host, look: () => LOOK, reduced: () => false }) } : {}),
    draw: { show: (e) => ctx.bus.emit('heyAppu.draw', e) },
    resolvePrivate: (setting) => resolvePrivateApp(helper, setting),
    agree: (company) => {
      const h = settings();
      ctx.s.settings.update({ heyAppu: { ...h, consent: [...h.consent.filter((c) => c.company !== company), { company, at: Date.now() }] } });
    },
    route: router,
    handoff: async (text, to) => router.handoff(text, to, session.get().request?.origin === 'voice' ? 'voice' : 'typed'),
    voiceLocal: () => !isCloudHearer(ctx.s.settings.get().voice?.hearWith),
  });
  return session;
}

/** The bot the person talked to last: the one whose chat was active most recently, leaving out groups and Telegram chats. */
function recentBot(ctx: CoreCtx): string | undefined {
  let best: { botId: string; at: number } | undefined;
  for (const t of ctx.s.threads.list({ limit: 100 })) {
    if (t.source === 'group' || t.source === 'channel') continue;
    const at = t.lastActiveAt ?? t.createdAt;
    if (!best || at > best.at) best = { botId: t.botId, at };
  }
  return best?.botId;
}

/**
 * Runs Hey Appu while it's on in Settings, on a Mac with the Swift helper: the session starts when the switch turns
 * on and is put away when it turns off. Returns the stop for shutdown.
 */
export function runHeyAppu(ctx: CoreCtx, models: () => ModelResolver, records?: () => HeyAppuRecords): () => void {
  const sync = (): void => {
    const on = !!ctx.s.settings.get().heyAppu?.enabled;
    if (on && !ctx.s.heyAppu) {
      if (process.platform !== 'darwin') return;
      const transport = ctx.s.computer.helper();
      if (!transport) return;
      ctx.s.heyAppu = createHeyAppu(ctx, { transport, models: models(), ...(records ? { records: records() } : {}), ...(ctx.deps.heyAppuImages ? { images: ctx.deps.heyAppuImages } : {}) });
      ctx.s.heyAppuLive = new HeyAppuLive({ session: ctx.s.heyAppu, calls: ctx.s.liveCall, platform: 'mac', ...(ctx.deps.heyAppuImages ? { images: ctx.deps.heyAppuImages } : {}), log: ctx.log });
    } else if (!on && ctx.s.heyAppu) {
      ctx.s.heyAppuLive?.dispose();
      ctx.s.heyAppuLive = undefined;
      ctx.s.heyAppu.dispose();
      ctx.s.heyAppu = undefined;
    }
  };
  sync();
  const off = ctx.s.settings.onChange(sync);
  return () => {
    off();
    ctx.s.heyAppuLive?.dispose();
    ctx.s.heyAppuLive = undefined;
    ctx.s.heyAppu?.dispose();
    ctx.s.heyAppu = undefined;
  };
}
