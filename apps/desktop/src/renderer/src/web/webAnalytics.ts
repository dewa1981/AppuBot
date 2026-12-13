/**
 * The web app's own analytics client (appu.bot/app; the desktop app's goes through main): chat-core's
 * `AnalyticsClient` with its id in this browser's localStorage, app `web`. Sends nothing until the computer on screen
 * says sharing is on (`consent`), nothing at all without a key (`VITE_POSTHOG_KEY`, given to the release build only),
 * and turning it off forgets the id. Signed in, events are the account's.
 */
import { AnalyticsClient, type AnalyticsEvent, type AnalyticsKey } from '@appubot/chat-core/analytics';
import { POSTHOG } from '@appubot/protocol';
import type { AnalyticsBridge } from '../../../preload/api';

const KEY = (k: AnalyticsKey) => `appubot:analytics:${k}`;
const storage = {
  get: (k: AnalyticsKey) => { try { return localStorage.getItem(KEY(k)); } catch { return null; } },
  set: (k: AnalyticsKey, v: string) => { try { localStorage.setItem(KEY(k), v); } catch { /* no storage */ } },
  remove: (k: AnalyticsKey) => { try { localStorage.removeItem(KEY(k)); } catch { /* no storage */ } },
};

export function webAnalytics(version: string, key: string | undefined = import.meta.env.VITE_POSTHOG_KEY): AnalyticsBridge & { activity(): void } {
  let plan: string | undefined;
  let team: string | undefined;
  let signedIn: { id: string; plan?: string; team?: string } | null = null;
  const identify = () => {
    if (!signedIn) return;
    client.identify(signedIn.id, { plan: signedIn.plan ?? 'free', is_team: !!signedIn.team });
    client.setWorkspace(signedIn.team ?? null);
  };
  const client = new AnalyticsClient({
    key: key || undefined,
    host: POSTHOG.host,
    app: 'web',
    storage,
    // nothing before the computer's own setting is known
    enabled: false,
    superProps: () => ({
      platform: 'web', app_version: version, locale: navigator.language, plan: plan ?? 'free', is_team: !!team,
      signed_in: !!storage.get('account'),
    }),
    // the last batch may go as the page closes
    fetch: (url, init) => fetch(url, { ...init, keepalive: true }),
    stackPlatform: 'web:javascript',
  });
  client.start();
  document.addEventListener('visibilitychange', () => {
    client.setInFront(document.visibilityState === 'visible');
    if (document.visibilityState === 'hidden') void client.flush();
  });
  return {
    track: (event, props) => client.track(event as AnalyticsEvent, props as never),
    person: (props) => client.setPerson(props as never),
    error: (e) => {
      const err = new Error(String(e.message ?? ''));
      if (e.name) err.name = e.name;
      err.stack = e.stack ?? '';
      client.captureException(err);
    },
    consent: (on) => {
      client.setEnabled(on);
      if (!on) { storage.remove('id'); storage.remove('account'); } else identify();
    },
    account: (a) => {
      plan = a?.plan;
      team = a?.team;
      signedIn = a;
      if (a) identify(); else client.signOut();
    },
    activity: () => client.noteActivity(),
  };
}
