/**
 * The one list of usage analytics every AppuBot app sends (desktop, phone, the site, the web app, the backend and
 * cloud computers), so the same name means the same thing everywhere and no app can send anything else. Each event
 * names the properties it may carry and what kind of value each is; `cleanEvent` drops anything outside that, so a
 * message, a name, an email, a file path or a URL a bot visits can never ride along.
 *
 * Kinds: a fixed list of words, `bool`, `count` (a whole number from 0), `seconds`, `usd`, `version` (1.2.3 or a
 * date version), `slug` (a short lower-case id from our own catalogues: an app, a Marketplace item, a plan),
 * `domain` (a referrer's site, host only), `path` (a public page path on the site) and `tag` (a short UTM value).
 */

export type PropKind = 'bool' | 'count' | 'seconds' | 'usd' | 'version' | 'slug' | 'domain' | 'path' | 'tag' | readonly string[];

/** where an event comes from */
export const ANALYTICS_APPS = ['desktop', 'phone', 'site', 'web', 'backend', 'cloud'] as const;
export type AnalyticsApp = (typeof ANALYTICS_APPS)[number];

export const ANALYTICS_PLATFORMS = ['mac', 'windows', 'linux', 'ios', 'android', 'web', 'server'] as const;
export type AnalyticsPlatform = (typeof ANALYTICS_PLATFORMS)[number];

/** the AIs a bot can run on, as analytics names them (anything else is `other`) */
export const ANALYTICS_AGENTS = [
  'claude-code', 'codex', 'gemini', 'cursor', 'grok', 'copilot', 'opencode', 'qwen', 'kimi', 'goose', 'amp', 'antigravity',
  'included-claude', 'other',
] as const;
export type AnalyticsAgent = (typeof ANALYTICS_AGENTS)[number];

/** the screens `feature_opened` counts, once a session each */
export const ANALYTICS_FEATURES = [
  'workflows', 'routines', 'planning', 'library', 'usage', 'dashboard', 'marketplace', 'apps', 'search', 'find', 'tabs',
  'computer_view', 'browser_view', 'teach', 'groups', 'memory', 'whats_new', 'settings', 'voice', 'files', 'team',
] as const;
export type AnalyticsFeature = (typeof ANALYTICS_FEATURES)[number];

export const MESSAGE_SOURCES = ['app', 'phone', 'voice', 'web', 'telegram', 'slack', 'discord', 'whatsapp', 'imessage', 'other'] as const;
export const CHANNELS = ['telegram', 'slack', 'discord', 'whatsapp', 'imessage', 'other'] as const;
export const BOT_SOURCES = ['new', 'duplicate', 'import', 'marketplace', 'template', 'onboarding', 'site'] as const;
export const TURN_FAILURES = ['none', 'stopped', 'sign_in', 'quota', 'network', 'not_installed', 'crashed', 'timeout', 'other'] as const;
export const START_FAILURES = ['not_installed', 'sign_in_expired', 'quota', 'network', 'crashed', 'other'] as const;
export const HEARD_FROM = ['x', 'youtube', 'github', 'friend', 'search', 'reddit', 'product_hunt', 'ai_chat', 'other'] as const;
export const INSTALL_SOURCES = ['direct', 'store', 'testflight', 'winget', 'brew', 'deb', 'appimage', 'cloud', 'unknown'] as const;
export const PLAN_INTERVALS = ['month', 'year'] as const;
export const DOWNLOAD_BUILDS = [
  'mac-arm64', 'mac-x64', 'windows-x64', 'windows-arm64', 'linux-x64', 'linux-arm64', 'deb-x64', 'deb-arm64',
  'ios', 'android', 'other',
] as const;

/** where the site's visit came from: its first page of the visit, kept for that visit only */
const REFERRER = { ref_domain: 'domain', utm_source: 'tag', utm_medium: 'tag', utm_campaign: 'tag', landing_path: 'path' } as const;

/**
 * Every event, its properties and their kinds. A property is always optional: an app sends what it knows.
 * Kept in the plan's order: getting people in, first use, active, features, money, health.
 */
export const ANALYTICS_EVENTS = {
  // getting people in
  $pageview: { ...REFERRER },
  download_clicked: { build: DOWNLOAD_BUILDS, place: 'slug', ...REFERRER },
  downloads_daily: { build: DOWNLOAD_BUILDS, version: 'version', total: 'count', new_downloads: 'count' },
  checkout_started: { plan: 'slug', interval: PLAN_INTERVALS, seats: 'count', place: 'slug', ...REFERRER },

  // first use
  app_installed: { install_source: INSTALL_SOURCES },
  onboarding_step: { step: 'slug', action: ['done', 'skipped'], heard_from: HEARD_FROM },
  agent_connected: { agent: ANALYTICS_AGENTS, sign_in: ['subscription', 'api_key', 'included', 'existing', 'other'], ok: 'bool' },
  account_signed_up: { method: ['email', 'google', 'apple', 'github', 'other'] },
  signed_in: { method: ['email', 'google', 'apple', 'github', 'link', 'other'], ...REFERRER },
  bot_created: { source: BOT_SOURCES, agent: ANALYTICS_AGENTS, computer_use: 'bool' },
  message_sent: { source: MESSAGE_SOURCES, in_group: 'bool', attachments: 'count', agent: ANALYTICS_AGENTS },
  turn_finished: { agent: ANALYTICS_AGENTS, seconds: 'seconds', tool_steps: 'count', ok: 'bool', reason: TURN_FAILURES },

  // online and active
  app_active: { in_front: 'bool', working: 'bool' },

  // features
  feature_opened: { feature: ANALYTICS_FEATURES },
  workflow_created: { trigger: ['manual', 'schedule', 'message', 'telegram', 'slack', 'discord', 'other'], steps: 'count' },
  workflow_run: { trigger: ['manual', 'schedule', 'message', 'telegram', 'slack', 'discord', 'other'], ok: 'bool', seconds: 'seconds' },
  routine_created: { deliver_to: ['chat', 'telegram', 'slack', 'discord', 'whatsapp', 'imessage', 'phone', 'other'] },
  routine_run: { ok: 'bool' },
  marketplace_added: { kind: ['bot', 'skill', 'app'], slug: 'slug' },
  app_connected: { slug: 'slug' },
  channel_added: { channel: CHANNELS },
  group_created: { members: 'count' },
  computer_use_used: { steps: 'count', ok: 'bool' },
  voice_used: { mode: ['voice', 'push_to_talk', 'dictation'] },
  phone_paired: {},
  team_member_added: { seats_used: 'count', seat_limit: 'count' },
  team_member_removed: { seats_used: 'count', seat_limit: 'count' },
  seat_limit_reached: { seats_used: 'count', seat_limit: 'count' },
  star_prompt_answered: { answer: ['yes', 'not_now', 'never'] },

  // money (only what the payment provider's own events can't know)
  trial_started: { plan: 'slug', interval: PLAN_INTERVALS, seats: 'count' },
  plan_changed: { from: 'slug', to: 'slug', interval: PLAN_INTERVALS, seats: 'count', seats_before: 'count' },
  cancel_requested: { plan: 'slug', reason: ['too_expensive', 'missing_features', 'switched_service', 'unused', 'customer_service', 'too_complex', 'low_quality', 'other', 'none'] },
  addon_purchased: { kind: ['computer', 'hours', 'seats', 'other'], quantity: 'count', plan: 'slug' },
  cloud_computer_ready: { region: 'slug', type: 'slug', plan: 'slug' },
  cloud_resized: { plan: 'slug', cpu: 'count', memory: 'count', disk: 'count' },
  server_added: {},
  server_removed: {},
  cloud_repair: { stage: ['started', 'done', 'failed'], kind: 'slug', minutes: 'count', code: 'slug' },
  ai_credit_used_up: { plan: 'slug' },
  promo_started: { promo: 'slug', plan: 'slug' },

  // health
  bot_start_failed: { agent: ANALYTICS_AGENTS, reason: START_FAILURES },
  update_installed: { from: 'version', to: 'version', via: ['auto', 'store', 'ota', 'manual'] },
  version_stopped: {},
  account_deleted: {},
} as const satisfies Record<string, Record<string, PropKind>>;

export type AnalyticsEvent = keyof typeof ANALYTICS_EVENTS;

type ValueOf<K> = K extends 'bool' ? boolean
  : K extends 'count' | 'seconds' | 'usd' ? number
  : K extends readonly (infer W)[] ? W
  : string;

/** the properties `event` may carry, every one optional */
export type EventProps<E extends AnalyticsEvent> = { -readonly [P in keyof (typeof ANALYTICS_EVENTS)[E]]?: ValueOf<(typeof ANALYTICS_EVENTS)[E][P]> };

/** sent with every event; the client fills them in */
export const SUPER_PROPS = {
  app: ANALYTICS_APPS,
  platform: ANALYTICS_PLATFORMS,
  app_version: 'version',
  os_version: 'tag',
  arch: ['arm64', 'x64', 'ia32', 'other'],
  locale: 'tag',
  plan: 'slug',
  is_team: 'bool',
  signed_in: 'bool',
  env: ['production', 'staging', 'development'],
} as const satisfies Record<string, PropKind>;
export type SuperProps = { -readonly [P in keyof typeof SUPER_PROPS]?: ValueOf<(typeof SUPER_PROPS)[P]> };

/** what we keep on the person (PostHog's `$set`), never a name or an email */
export const PERSON_PROPS = {
  heard_from: HEARD_FROM,
  plan: 'slug',
  is_team: 'bool',
  first_app: ANALYTICS_APPS,
  first_platform: ANALYTICS_PLATFORMS,
  first_ref_domain: 'domain',
  first_utm_source: 'tag',
  first_utm_medium: 'tag',
  first_utm_campaign: 'tag',
  first_landing_path: 'path',
} as const satisfies Record<string, PropKind>;
export type PersonProps = { -readonly [P in keyof typeof PERSON_PROPS]?: ValueOf<(typeof PERSON_PROPS)[P]> };

/** what a team (PostHog group `workspace`) carries */
export const WORKSPACE_PROPS = { plan: 'slug', seats: 'count', seat_limit: 'count' } as const satisfies Record<string, PropKind>;
export type WorkspaceProps = { -readonly [P in keyof typeof WORKSPACE_PROPS]?: ValueOf<(typeof WORKSPACE_PROPS)[P]> };

export const isAnalyticsEvent = (name: string): name is AnalyticsEvent => Object.prototype.hasOwnProperty.call(ANALYTICS_EVENTS, name);

const SLUG = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const VERSION = /^\d{1,4}(\.\d{1,4}){1,3}([-+][0-9a-z.]{1,20})?$/i;
const DOMAIN = /^(?=.{1,100}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const PATH = /^\/[a-z0-9/_.-]{0,100}$/;
const TAG = /^[\w .:+-]{1,60}$/;
const EMAIL = /@/;

/** `value` as `kind` allows it, else undefined */
export function cleanValue(kind: PropKind, value: unknown): string | number | boolean | undefined {
  if (value === undefined || value === null) return undefined;
  if (Array.isArray(kind)) return typeof value === 'string' && kind.includes(value) ? value : undefined;
  switch (kind) {
    case 'bool': return typeof value === 'boolean' ? value : undefined;
    case 'count': return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : undefined;
    case 'seconds':
    case 'usd': return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value * 100) / 100 : undefined;
    case 'version': return typeof value === 'string' && VERSION.test(value) ? value : undefined;
    case 'slug': return typeof value === 'string' && SLUG.test(value) ? value : undefined;
    case 'domain': {
      if (typeof value !== 'string') return undefined;
      const host = value.toLowerCase().replace(/^www\./, '');
      return DOMAIN.test(host) ? host : undefined;
    }
    case 'path': {
      if (typeof value !== 'string') return undefined;
      const path = value.split(/[?#]/)[0]!.toLowerCase();
      return PATH.test(path) ? path : undefined;
    }
    case 'tag': return typeof value === 'string' && TAG.test(value) && !EMAIL.test(value) ? value : undefined;
  }
  return undefined;
}

function cleanWith(shape: Record<string, PropKind>, props: Record<string, unknown> | undefined): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!props) return out;
  for (const [key, value] of Object.entries(props)) {
    const kind = shape[key];
    if (!kind) continue;
    const clean = cleanValue(kind, value);
    if (clean !== undefined) out[key] = clean;
  }
  return out;
}

/** `props` with only what `event` allows, each value checked; null for an event outside the catalog */
export function cleanEvent(event: string, props?: Record<string, unknown>): Record<string, string | number | boolean> | null {
  if (!isAnalyticsEvent(event)) return null;
  return cleanWith(ANALYTICS_EVENTS[event], props);
}

export const cleanSuperProps = (props?: Record<string, unknown>) => cleanWith(SUPER_PROPS, props);
export const cleanPersonProps = (props?: Record<string, unknown>) => cleanWith(PERSON_PROPS, props);
export const cleanWorkspaceProps = (props?: Record<string, unknown>) => cleanWith(WORKSPACE_PROPS, props);

/** an agent's provider id (a profile like `claude-code@work` counts as its built-in) as analytics names it */
export function analyticsAgent(providerId: string | undefined): AnalyticsAgent {
  if (!providerId) return 'other';
  const base = providerId.split('@')[0]!.replace(/-acp$/, '');
  if (base === 'gemini-cli') return 'gemini';
  return (ANALYTICS_AGENTS as readonly string[]).includes(base) ? (base as AnalyticsAgent) : 'other';
}

/** the platform of a Node `process.platform` */
export function nodePlatform(platform: string): AnalyticsPlatform {
  return platform === 'darwin' ? 'mac' : platform === 'win32' ? 'windows' : 'linux';
}

export function analyticsArch(arch: string): SuperProps['arch'] {
  return arch === 'arm64' || arch === 'x64' || arch === 'ia32' ? arch : 'other';
}
