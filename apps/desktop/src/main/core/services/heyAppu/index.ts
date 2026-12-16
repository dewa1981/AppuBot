/**
 * Hey Appu put together: the session over the real parts. The helper (macOS: the Swift helper over its pipe; Windows:
 * `desktop/helper.ts` over Electron, the global hooks, Cua and the UI Automation reader), frames and element tables
 * from its stream, the gate, the grammar and instant commands, the agent cursor, the draw layer (the `heyAppu.draw`
 * event), the one-actor lease shared with the bots, Private mode's app, and the person's models. Element tables are
 * read from the helper when a turn asks for the frame's table; held frames come from its events.
 */
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnCommand } from '@appubot/agent-runtime';
import { HEY_APPU_SETTINGS_DEFAULTS, type HeyAppuPlatform, type HeyAppuSettings } from '@appubot/protocol';
import type { CoreCtx } from '../../context';
import type { Clock, ElementStore, HeyAppuHelper, ModelResolver } from './contracts';
import { HeyAppuCursor } from './cursor';
import { DesktopHeyAppuHelper } from './desktop/helper';
import { UIA_READER_PS, UiaReader } from './desktop/uia';
import { HeyAppuElements } from './elements';
import { HeyAppuFrames, type FrameImages } from './frames';
import { createGate } from './gate';
import { createLineParser } from './grammar';
import { MacHeyAppuHelper } from './helper';
import { matchInstant } from './instant';
import { resolvePrivateApp, type RunningApps } from './private';
import { HeyAppuSession } from './session';
import { HeyAppuLive } from './live/call';

export interface HeyAppuParts {
  /** this computer's helper (`runHeyAppu` picks it per system); with `runningApps`, Private mode can find its app */
  helper: HeyAppuHelper & Partial<RunningApps>;
  platform: HeyAppuPlatform;
  models: ModelResolver;
  /** crops for `inspect` and `copy` (Electron's nativeImage in the app) */
  images?: FrameImages;
  clock?: Clock;
}

/** how long a turn waits for the helper to read the frame's element table (ms) */
const TABLE_WAIT_MS = 1_500;

/** The agent cursor's look while Hey Appu works: AppuBot's own orange circle. */
const LOOK = { figure: 'circle' as const, color: '#F58056', seed: 0.5 };

export function createHeyAppu(ctx: CoreCtx, parts: HeyAppuParts): HeyAppuSession {
  const clock = parts.clock ?? { now: () => Date.now() };
  const settings = (): HeyAppuSettings => ctx.s.settings.get().heyAppu ?? HEY_APPU_SETTINGS_DEFAULTS;
  const { helper } = parts;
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
  const apps = helper.runningApps ? (helper as RunningApps) : undefined;
  return new HeyAppuSession({
    clock,
    platform: parts.platform,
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
    ...(apps ? { resolvePrivate: (setting: string) => resolvePrivateApp(apps, setting) } : {}),
    agree: (company) => {
      const h = settings();
      ctx.s.settings.update({ heyAppu: { ...h, consent: [...h.consent.filter((c) => c.company !== company), { company, at: Date.now() }] } });
    },
  });
}

/** Windows' UI Automation reader, its script written to the temp folder once. */
function uiaReader(): UiaReader {
  const scriptPath = join(tmpdir(), `appubot-heyappu-uia-${process.pid}.ps1`);
  writeFileSync(scriptPath, UIA_READER_PS, 'utf8');
  const exe = join(process.env.SystemRoot || process.env.windir || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return new UiaReader((cmd, args) => spawnCommand(cmd, args, { stdio: ['pipe', 'pipe', 'ignore'] }), { exe, scriptPath });
}

/** This computer's helper, or undefined where Hey Appu can't run (yet). */
function helperFor(ctx: CoreCtx, clock: Clock): { helper: HeyAppuHelper & Partial<RunningApps>; platform: HeyAppuPlatform; close?: () => void } | undefined {
  if (process.platform === 'darwin') {
    const transport = ctx.s.computer.helper();
    return transport ? { helper: new MacHeyAppuHelper(transport, { clock }), platform: 'mac' } : undefined;
  }
  const host = ctx.deps.heyAppuDesktop;
  if (process.platform === 'win32' && host) {
    const uia = uiaReader();
    const helper = new DesktopHeyAppuHelper({ platform: 'windows', host, cua: () => ctx.s.computer.cuaCall(), uia, clock });
    return { helper, platform: 'windows', close: () => { helper.close(); uia.stop(); } };
  }
  return undefined;
}

/**
 * Runs Hey Appu while it's on in Settings, where this computer has a helper for it (macOS: the Swift helper;
 * Windows: the desktop helper): the session starts when the switch turns on and is put away when it turns off.
 * Returns the stop for shutdown.
 */
export function runHeyAppu(ctx: CoreCtx, models: () => ModelResolver): () => void {
  let close: (() => void) | undefined;
  const put = (): void => {
    ctx.s.heyAppuLive?.dispose();
    ctx.s.heyAppuLive = undefined;
    ctx.s.heyAppu?.dispose();
    ctx.s.heyAppu = undefined;
    close?.();
    close = undefined;
  };
  const sync = (): void => {
    const on = !!ctx.s.settings.get().heyAppu?.enabled;
    if (on && !ctx.s.heyAppu) {
      const clock = { now: () => Date.now() };
      const got = helperFor(ctx, clock);
      if (!got) return;
      close = got.close;
      ctx.s.heyAppu = createHeyAppu(ctx, { helper: got.helper, platform: got.platform, clock, models: models(), ...(ctx.deps.heyAppuImages ? { images: ctx.deps.heyAppuImages } : {}) });
      ctx.s.heyAppuLive = new HeyAppuLive({ session: ctx.s.heyAppu, calls: ctx.s.liveCall, platform: got.platform, ...(ctx.deps.heyAppuImages ? { images: ctx.deps.heyAppuImages } : {}), log: ctx.log });
    } else if (!on && ctx.s.heyAppu) {
      put();
    }
  };
  sync();
  const off = ctx.s.settings.onChange(sync);
  return () => {
    off();
    put();
  };
}
