/**
 * The analytics client the apps share (desktop main, the phone, the web app, cloud computers): typed `track`
 * over the catalog, one anonymous id per install linked to the account on sign-in, teams as the PostHog group
 * `workspace`, the `app_active` heartbeat, and errors. No SDK: batches go to PostHog's `/batch/` endpoint (or our
 * own proxy in front of it). Turning sharing off stops sending, forgets the id and drops what waits; nothing is sent
 * after. Platform code gives it storage, fetch and the super properties.
 */
import {
  type AnalyticsApp, type AnalyticsEvent, type EventProps, type PersonProps, type SuperProps, type WorkspaceProps,
  cleanEvent, cleanPersonProps, cleanSuperProps, cleanWorkspaceProps,
} from './catalog';
import { exceptionList } from './exceptions';

export type AnalyticsValue = string | number | boolean | null | AnalyticsValue[] | { [key: string]: AnalyticsValue };

export interface AnalyticsBatchItem { event: string; distinct_id: string; properties: Record<string, AnalyticsValue>; timestamp: string }

/** where the client keeps its id; `installed` outlives turning sharing off, so a switch back on isn't a new install */
export type AnalyticsKey = 'id' | 'account' | 'installed';
export interface AnalyticsStorage {
  get(key: AnalyticsKey): string | null | undefined;
  set(key: AnalyticsKey, value: string): void;
  remove(key: AnalyticsKey): void;
}

export interface AnalyticsClientOptions {
  /** PostHog's public project key; none: nothing is ever sent */
  key: string | undefined;
  /** PostHog's ingestion host or our proxy, without a trailing slash */
  host: string;
  app: AnalyticsApp;
  storage: AnalyticsStorage;
  /** the person's choice (Settings › Privacy › Share anonymous usage) */
  enabled: boolean;
  /** read for every event, so a plan or a language change shows at once */
  superProps: () => SuperProps;
  fetch?: (url: string, init: { method: 'POST'; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number }>;
  newId?: () => string;
  now?: () => number;
  /** the `platform` field of exception frames */
  stackPlatform?: string;
  flushEveryMs?: number;
  flushAt?: number;
  maxQueue?: number;
  log?: (message: string, detail?: unknown) => void;
}

/** how often `app_active` goes out while the app is used or a bot works */
export const ACTIVE_EVERY_MS = 5 * 60_000;
const TICK_MS = 60_000;

const uuid = (): string => {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
};

export class AnalyticsClient {
  private queue: AnalyticsBatchItem[] = [];
  private sending: Promise<void> | null = null;
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private beatTimer: ReturnType<typeof setInterval> | null = null;
  private enabled: boolean;
  private workspace: string | null = null;
  private lastActivity = 0;
  private lastBeat = 0;
  private working = false;
  private inFront = true;

  constructor(private readonly o: AnalyticsClientOptions) {
    this.enabled = o.enabled;
  }

  private now(): number { return this.o.now?.() ?? Date.now(); }

  /** sending is possible: a key and the person's yes */
  get on(): boolean { return !!this.o.key && this.enabled; }

  /** who events are about: the account once signed in, else this install's anonymous id */
  get distinctId(): string | null {
    if (!this.on) return null;
    return this.o.storage.get('account') || this.installId();
  }

  private installId(): string {
    let id = this.o.storage.get('id');
    if (!id) {
      id = (this.o.newId ?? uuid)();
      this.o.storage.set('id', id);
    }
    return id;
  }

  /**
   * Starts the timers. `installSource` on a first run sends `app_installed` (once per install: `installed` stays
   * when sharing is turned off and back on).
   */
  start(first?: { installSource?: EventProps<'app_installed'>['install_source'] }): void {
    if (!this.o.key) return;
    if (this.on && !this.o.storage.get('installed')) {
      this.o.storage.set('installed', '1');
      if (first) this.track('app_installed', { install_source: first.installSource ?? 'unknown' });
    }
    this.flushTimer ??= setInterval(() => { void this.flush(); }, this.o.flushEveryMs ?? 30_000);
    this.beatTimer ??= setInterval(() => this.beat(), TICK_MS);
    (this.flushTimer as { unref?: () => void }).unref?.();
    (this.beatTimer as { unref?: () => void }).unref?.();
  }

  /** one catalog event; anything outside the catalog never leaves */
  track<E extends AnalyticsEvent>(event: E, props?: EventProps<E>): void {
    const clean = cleanEvent(event, props as Record<string, unknown> | undefined);
    if (!clean) return;
    this.push(event, clean);
  }

  /** links this install to the account (and so every other device the person signed in on) */
  identify(accountId: string, person?: PersonProps): void {
    if (!this.on || !accountId) return;
    const anon = this.installId();
    const current = this.o.storage.get('account');
    this.o.storage.set('account', accountId);
    if (current === accountId) {
      if (person) this.setPerson(person);
      return;
    }
    this.push('$identify', { $anon_distinct_id: anon, $set: cleanPersonProps(person as Record<string, unknown>) });
  }

  /** after signing out events are this install's again (it stays linked to the person it was) */
  signOut(): void {
    this.o.storage.remove('account');
    this.setWorkspace(null);
  }

  setPerson(person: PersonProps, once = false): void {
    const clean = cleanPersonProps(person as Record<string, unknown>);
    if (!Object.keys(clean).length) return;
    this.push('$set', once ? { $set_once: clean } : { $set: clean });
  }

  /** the team every following event belongs to (PostHog group `workspace`); null: none */
  setWorkspace(id: string | null, props?: WorkspaceProps): void {
    const changed = id !== this.workspace;
    this.workspace = id;
    if (id && changed) {
      this.push('$groupidentify', { $group_type: 'workspace', $group_key: id, $group_set: cleanWorkspaceProps(props as Record<string, unknown>) });
    }
  }

  /** an error, scrubbed of anything personal */
  captureException(error: unknown, handled = false): void {
    if (!this.on) return;
    const list = exceptionList(error, handled, this.o.stackPlatform);
    if (!list.length) return;
    this.push('$exception', { $exception_list: list as unknown as AnalyticsValue, $exception_level: 'error' });
  }

  /** the person's choice: off stops at once, forgets the id and the account link and drops what waits */
  setEnabled(on: boolean): void {
    if (on === this.enabled) return;
    this.enabled = on;
    if (!on) {
      this.queue = [];
      this.o.storage.remove('id');
      this.o.storage.remove('account');
      this.lastBeat = 0;
    }
  }

  /** the person did something (a key, a click, the window shown) */
  noteActivity(): void {
    this.lastActivity = this.now();
    if (!this.lastBeat) this.beat();
  }

  /** a bot is working (counts as active even with the window away) */
  setWorking(working: boolean): void {
    this.working = working;
    if (working) this.beat();
  }

  setInFront(inFront: boolean): void {
    this.inFront = inFront;
    if (inFront) this.noteActivity();
  }

  /** `app_active` at most every five minutes while the app is used or a bot works */
  beat(): void {
    const now = this.now();
    const used = this.lastActivity > 0 && now - this.lastActivity < ACTIVE_EVERY_MS;
    if (!used && !this.working) return;
    if (this.lastBeat && now - this.lastBeat < ACTIVE_EVERY_MS) return;
    this.lastBeat = now;
    this.track('app_active', { in_front: this.inFront && used, working: this.working });
  }

  private push(event: string, props: Record<string, AnalyticsValue>): void {
    const distinct = this.distinctId;
    if (!distinct) return;
    const properties: Record<string, AnalyticsValue> = {
      ...cleanSuperProps({ ...this.o.superProps(), app: this.o.app } as Record<string, unknown>),
      ...props,
      $lib: `appubot-${this.o.app}`,
    };
    if (this.workspace) properties.$groups = { workspace: this.workspace };
    this.queue.push({ event, distinct_id: distinct, properties, timestamp: new Date(this.now()).toISOString() });
    const max = this.o.maxQueue ?? 500;
    if (this.queue.length > max) this.queue.splice(0, this.queue.length - max);
    if (this.queue.length >= (this.o.flushAt ?? 20)) void this.flush();
  }

  /** what waits right now (tests and the quit path read it) */
  pending(): readonly AnalyticsBatchItem[] { return this.queue; }

  /** sends what waits; on failure it is kept for the next try */
  flush(): Promise<void> {
    if (!this.on || !this.queue.length) return this.sending ?? Promise.resolve();
    const send = this.o.fetch ?? (globalThis.fetch as unknown as NonNullable<AnalyticsClientOptions['fetch']>);
    if (!send) return Promise.resolve();
    this.sending ??= (async () => {
      const batch = this.queue.splice(0);
      try {
        const timeout = (AbortSignal as { timeout?: (ms: number) => AbortSignal }).timeout?.(10_000);
        const res = await send(`${this.o.host}/batch/`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ api_key: this.o.key, batch }),
          ...(timeout ? { signal: timeout } : {}),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      } catch (e) {
        if (this.on) {
          const room = (this.o.maxQueue ?? 500) - this.queue.length;
          if (room > 0) this.queue.unshift(...batch.slice(-room));
        }
        this.o.log?.('sending analytics failed', e);
      }
    })().finally(() => { this.sending = null; });
    return this.sending;
  }

  /** on quit: the last events, never holding the quit up for more than `waitMs` */
  async stop(waitMs = 2000): Promise<void> {
    if (this.flushTimer) clearInterval(this.flushTimer);
    if (this.beatTimer) clearInterval(this.beatTimer);
    this.flushTimer = this.beatTimer = null;
    await Promise.race([this.flush(), new Promise((r) => setTimeout(r, waitMs))]);
  }
}
