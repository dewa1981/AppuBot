import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { arch, release } from 'node:os';
import { join } from 'node:path';
import {
  AnalyticsClient, type AnalyticsEvent, type AnalyticsKey, type EventProps, type PersonProps, analyticsAgent, analyticsArch,
  cleanEvent, nodePlatform,
} from '@appubot/chat-core/analytics';
import { failureKind } from '@appubot/chat-core';
import type { CloudAccountView, Message, Provider, Settings } from '@appubot/protocol';
import type { CoreCtx } from '../context';
import { errMsg } from '../util';
import type { TurnCompleted } from './chat';

/** Where usage analytics go (PostHog's project key is a public, write-only one); `app`: `cloud` on a cloud computer. */
export interface AnalyticsConfig { key: string; host: string; app?: 'desktop' | 'cloud' }

const FILES: Record<AnalyticsKey, string> = { id: 'analytics-id', account: 'analytics-account', installed: 'analytics-installed' };

type StartFailure = NonNullable<EventProps<'bot_start_failed'>['reason']>;
type TurnFailure = NonNullable<EventProps<'turn_finished'>['reason']>;

const startReason = (error: string): StartFailure => {
  switch (failureKind(error)) {
    case 'not-installed': return 'not_installed';
    case 'sign-in': return 'sign_in_expired';
    case 'limit': return 'quota';
    case 'network': return 'network';
    case 'stopped': return 'crashed';
    default: return 'other';
  }
};
const turnReason = (status: TurnCompleted['status'], error: string | undefined): TurnFailure => {
  if (status === 'complete') return 'none';
  if (status === 'cancelled') return 'stopped';
  switch (failureKind(error)) {
    case 'not-installed': return 'not_installed';
    case 'sign-in': return 'sign_in';
    case 'limit': return 'quota';
    case 'network': return 'network';
    case 'stopped': return 'crashed';
    default: return 'other';
  }
};

/** what a bot's reply did: its tool steps, and the ones that used the computer */
function stepsOf(msg: Message): { tools: number; computer: number; spoke: boolean } {
  let tools = 0;
  let computer = 0;
  let spoke = false;
  for (const p of msg.parts) {
    if (p.type === 'tool_call') { tools++; if (p.computer) computer++; } else if (p.type === 'text' && p.text.trim()) spoke = true;
  }
  return { tools, computer, spoke };
}

/**
 * Anonymous usage analytics from this computer (chat-core `analytics`: only catalog events, never messages, files,
 * names, paths or this computer's name). Only the packaged real app and cloud computers given a key have a config
 * (`deps.analytics`). Settings › Privacy's "Share anonymous usage" (`settings.usageSharing.on`) turns it off: nothing
 * is sent after, and the install id is forgotten.
 *
 * The computer counts what runs here on its own (turns, workflow and routine runs, chat-channel messages, agents that
 * won't start); the window counts what the person does in it (`track` from the renderer, through main's bridge).
 * Signed in to AppuBot Cloud, events are the account's, so phone, web and computer join on one person.
 */
export class AnalyticsService {
  private client: AnalyticsClient | null = null;
  private offs: (() => void)[] = [];
  private routineReplies = new Set<string>();
  private plan: string | undefined;
  private team: string | undefined;
  /** the account the last view said ('' none; undefined: no view yet) */
  private seenAccount: string | undefined;

  constructor(private ctx: CoreCtx) {}

  private get cfg(): AnalyticsConfig | undefined { return this.ctx.deps.analytics; }
  private get app(): 'desktop' | 'cloud' { return this.cfg?.app ?? (this.ctx.deps.cloud ? 'cloud' : 'desktop'); }

  private file(key: AnalyticsKey): string { return join(this.ctx.paths.dataDir, FILES[key]); }

  private readonly storage = {
    get: (key: AnalyticsKey): string | undefined => {
      try { return existsSync(this.file(key)) ? readFileSync(this.file(key), 'utf8').trim() || undefined : undefined; } catch { return undefined; }
    },
    set: (key: AnalyticsKey, value: string): void => {
      try { writeFileSync(this.file(key), value); } catch (e) { this.ctx.log.warn(`saving ${FILES[key]} failed`, errMsg(e)); }
    },
    remove: (key: AnalyticsKey): void => {
      try { rmSync(this.file(key), { force: true }); } catch (e) { this.ctx.log.warn(`removing ${FILES[key]} failed`, errMsg(e)); }
    },
  };

  private sharing(settings: Settings = this.ctx.s.settings.get()): boolean { return settings.usageSharing?.on !== false; }

  private installSource(): EventProps<'app_installed'>['install_source'] {
    if (this.app === 'cloud') return 'cloud';
    const exe = process.execPath.replace(/\\/g, '/');
    if (process.env.APPIMAGE) return 'appimage';
    if (/\/Caskroom\//.test(exe)) return 'brew';
    if (/\/WinGet\//i.test(exe)) return 'winget';
    if (process.platform === 'linux' && /^\/opt\//.test(exe)) return 'deb';
    return 'direct';
  }

  start(): void {
    const cfg = this.cfg;
    if (!cfg) return;
    // an install from before this version (it kept `analytics-version`) isn't a new one
    const versionFile = join(this.ctx.paths.dataDir, 'analytics-version');
    let last: string | undefined;
    try { if (existsSync(versionFile)) last = readFileSync(versionFile, 'utf8').trim() || undefined; } catch { /* first run */ }
    if (last && !this.storage.get('installed')) this.storage.set('installed', '1');
    const version = this.ctx.deps.version;
    this.client = new AnalyticsClient({
      key: cfg.key,
      host: cfg.host,
      app: this.app,
      storage: this.storage,
      enabled: this.sharing(),
      superProps: () => ({
        platform: this.app === 'cloud' ? 'server' : nodePlatform(process.platform),
        app_version: version,
        os_version: release(),
        arch: analyticsArch(arch()),
        locale: this.ctx.deps.systemLanguage?.() ?? Intl.DateTimeFormat().resolvedOptions().locale,
        plan: this.plan ?? 'free',
        is_team: !!this.team,
        signed_in: !!this.storage.get('account'),
      }),
      fetch: (url, init) => (this.ctx.deps.fetch ?? fetch)(url, init),
      stackPlatform: 'node:javascript',
      log: (m, e) => this.ctx.log.debug(m, errMsg(e)),
    });
    this.client.start({ installSource: this.installSource() });
    // a person's own server is theirs from the claim
    const owner = this.ctx.deps.cloud?.server?.ownerId;
    if (owner) this.client.identify(owner);
    if (last && last !== version) this.track('update_installed', { from: last, to: version, via: 'auto' });
    try { writeFileSync(versionFile, version); } catch (e) { this.ctx.log.warn('saving the analytics version failed', errMsg(e)); }

    this.offs.push(this.ctx.s.settings.onChange((next, prev) => {
      if (this.sharing(next) !== this.sharing(prev)) {
        this.client?.setEnabled(this.sharing(next));
        if (this.sharing(next)) this.client?.start();
      }
    }));
    this.offs.push(this.ctx.s.chat.onTurnCompleted((e) => this.turnEnded(e)));
    this.offs.push(this.ctx.bus.on((e) => {
      if (e.event === 'cloudAccount.updated') this.account(e.payload as CloudAccountView);
      else if (e.event === 'workflow.run') this.workflowRun(e.payload as { id: string; trigger: string; status: string; dryRun?: boolean; startedAt?: number; endedAt?: number });
      else if (e.event === 'providers.updated') for (const p of e.payload as Provider[]) this.provider(p);
      else if (e.event === 'provider.updated') this.provider(e.payload as Provider);
    }));
    const onError = (e: unknown) => this.client?.captureException(e, false);
    const onRejection = (e: unknown) => { this.ctx.log.warn('unhandled rejection', errMsg(e)); this.client?.captureException(e, false); };
    process.on('uncaughtExceptionMonitor', onError);
    process.on('unhandledRejection', onRejection);
    this.offs.push(() => { process.off('uncaughtExceptionMonitor', onError); process.off('unhandledRejection', onRejection); });
    // a bot working keeps the computer counted as active (a cloud computer has no window to say so)
    const working = setInterval(() => { this.client?.setWorking((this.ctx.s.chat.busyThreads?.() ?? 0) > 0); }, 60_000);
    working.unref?.();
    this.offs.push(() => clearInterval(working));
  }

  /** one catalog event (anything else is dropped) */
  track<E extends AnalyticsEvent>(event: E, props?: EventProps<E>): void {
    this.client?.track(event, props);
  }

  /** an event the window sends (the renderer's `track`), checked against the catalog like any other */
  trackFromWindow(event: string, props: Record<string, unknown> | undefined): void {
    if (!cleanEvent(event, props)) return;
    this.client?.track(event as AnalyticsEvent, props as never);
  }

  /** a person property (the onboarding's "Where did you hear about AppuBot?") */
  setPerson(props: PersonProps | Record<string, unknown>): void { this.client?.setPerson(props as PersonProps); }

  /** the person used the window (a key, a click, the window shown) */
  activity(inFront = true): void {
    if (!inFront) { this.client?.setInFront(false); return; }
    this.client?.setInFront(true);
    this.client?.noteActivity();
  }

  /** an error the window caught (name, message, stack), scrubbed like main's own */
  windowError(e: { name?: string; message?: string; stack?: string }): void {
    const err = new Error(String(e.message ?? ''));
    if (e.name) err.name = String(e.name);
    err.stack = typeof e.stack === 'string' ? e.stack : '';
    this.client?.captureException(err, false);
  }

  captureException(e: unknown, handled = true): void { this.client?.captureException(e, handled); }

  /** a message that came in on a chat channel (Telegram, Slack, Discord, WhatsApp, iMessage) */
  channelMessage(channel: EventProps<'channel_added'>['channel'], o: { attachments?: number; agent?: string; inGroup?: boolean } = {}): void {
    this.track('message_sent', { source: channel === 'other' ? 'other' : channel, attachments: o.attachments ?? 0, in_group: !!o.inGroup, agent: analyticsAgent(o.agent) });
  }

  /** a routine's run whose reply is this message: its turn says how it went (`routine_run`) */
  noteRoutineReply(agentMessageId: string): void {
    this.routineReplies.add(agentMessageId);
    if (this.routineReplies.size > 200) this.routineReplies.delete(this.routineReplies.values().next().value!);
  }

  /** a bot's agent couldn't start (signed out, not installed, out of quota…) */
  startFailed(providerId: string | undefined, error: string): void {
    this.track('bot_start_failed', { agent: analyticsAgent(providerId), reason: startReason(error) });
  }

  private turnEnded(e: TurnCompleted): void {
    if (!this.client) return;
    const thread = this.ctx.s.threads.get(e.threadId);
    const providerId = thread?.providerId;
    const msg = e.message;
    const steps = stepsOf(msg);
    const seconds = Math.max(0, ((msg.updatedAt ?? Date.now()) - (msg.createdAt ?? Date.now())) / 1000);
    const ok = e.status === 'complete';
    const reason = turnReason(e.status, msg.error);
    this.track('turn_finished', { agent: analyticsAgent(providerId), seconds, tool_steps: steps.tools, ok, reason });
    if (steps.computer) this.track('computer_use_used', { steps: steps.computer, ok });
    // an agent that failed before it did anything didn't start
    if (e.status === 'error' && !steps.tools && !steps.spoke && msg.error && ['not_installed', 'sign_in', 'quota', 'crashed'].includes(reason)) {
      this.startFailed(providerId, msg.error);
    }
    if (this.routineReplies.delete(msg.id)) this.track('routine_run', { ok });
  }

  /** each agent's readiness as last seen: one becoming ready (installed and signed in) is `agent_connected` */
  private readonly agentsReady = new Map<string, boolean>();
  private provider(p: Provider): void {
    const ready = p.installed && (p.auth?.state === 'logged_in' || p.authStatus === 'authenticated');
    const was = this.agentsReady.get(p.id);
    this.agentsReady.set(p.id, ready);
    if (was === false && ready) {
      const plan = p.auth?.plan?.toLowerCase() ?? '';
      this.track('agent_connected', { agent: analyticsAgent(p.id), sign_in: plan.includes('api') ? 'api_key' : plan ? 'subscription' : 'other', ok: true });
    }
  }

  private readonly runsSeen = new Set<string>();
  private workflowRun(r: { id: string; trigger: string; status: string; dryRun?: boolean; startedAt?: number; endedAt?: number }): void {
    if (r.dryRun || !['done', 'failed', 'stopped', 'declined'].includes(r.status) || this.runsSeen.has(r.id)) return;
    this.runsSeen.add(r.id);
    if (this.runsSeen.size > 500) this.runsSeen.delete(this.runsSeen.values().next().value!);
    const trigger = (['manual', 'schedule', 'message'] as const).find((t) => t === r.trigger) ?? 'other';
    const seconds = r.startedAt && r.endedAt ? (r.endedAt - r.startedAt) / 1000 : undefined;
    this.track('workflow_run', { trigger, ok: r.status === 'done', ...(seconds !== undefined ? { seconds } : {}) });
  }

  /** the signed-in AppuBot Cloud account: this install becomes theirs, and their plan rides on every event */
  private account(view: CloudAccountView): void {
    if (!this.client) return;
    const acct = view.signedIn ? view.account : undefined;
    this.plan = acct?.plan;
    const team = view.teams?.[0]?.team;
    this.team = team?.id;
    // a sign-in while the app runs (the first view read at launch only says who was signed in already)
    const seen = this.seenAccount;
    this.seenAccount = acct?.id ?? '';
    if (acct?.id) {
      this.client.identify(acct.id, { plan: acct.plan ?? 'free', is_team: !!team });
      if (seen !== undefined && seen !== acct.id) this.track('signed_in', { method: 'link' });
      this.client.setWorkspace(team?.id ?? null);
    } else if (!view.signedIn && this.storage.get('account')) {
      this.client.signOut();
    }
  }

  flush(): Promise<void> { return this.client?.flush() ?? Promise.resolve(); }

  /** On quit: the last events, but never holding the quit up for more than 2s. */
  async stop(): Promise<void> {
    for (const off of this.offs.splice(0)) off();
    await this.client?.stop(2000);
  }
}
