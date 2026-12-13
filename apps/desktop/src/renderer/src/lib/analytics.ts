/**
 * Usage analytics from the window (chat-core `analytics`, the catalog every AppuBot app shares): what the person does
 * here (bots made, messages sent, screens opened, checkouts, onboarding). In the desktop app main sends them
 * (`native().analytics`, this app's own whichever computer is on screen); in the web build its own client does. Only
 * catalog events and properties leave, never message text, names, files or paths. Settings › General › Privacy turns
 * it off.
 */
import type { AnalyticsEvent, AnalyticsFeature, EventProps, PersonProps } from '@appubot/chat-core/analytics';
import { native } from './native';

/** one catalog event */
export function track<E extends AnalyticsEvent>(event: E, props?: EventProps<E>): void {
  try { native().analytics?.track(event, props as Record<string, unknown> | undefined); } catch { /* never in the way */ }
}

const opened = new Set<AnalyticsFeature>();
/** a screen used: counted once a session */
export function featureOpened(feature: AnalyticsFeature): void {
  if (opened.has(feature)) return;
  opened.add(feature);
  track('feature_opened', { feature });
}

/** a person property (the onboarding's "Where did you hear about AppuBot?") */
export function setPerson(props: PersonProps): void {
  try { native().analytics?.person(props as Record<string, unknown>); } catch { /* never in the way */ }
}

/** a routine made here, and where it reports */
export function trackRoutineMade(deliverTo: string | undefined): void {
  track('routine_created', { deliver_to: deliverTo === 'thread' ? 'chat' : deliverTo === 'notify' ? 'notify' : 'other' });
}

/** an error the window caught; scrubbed before it leaves */
export function reportError(e: unknown): void {
  const err = e instanceof Error ? e : new Error(typeof e === 'string' ? e : 'Non-error thrown');
  try { native().analytics?.error({ name: err.name, message: err.message, stack: err.stack ?? '' }); } catch { /* never in the way */ }
}

/** the window's uncaught errors and rejections, from now on */
export function watchErrors(): () => void {
  const onError = (e: ErrorEvent) => reportError(e.error ?? e.message);
  const onRejection = (e: PromiseRejectionEvent) => reportError(e.reason);
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  return () => { window.removeEventListener('error', onError); window.removeEventListener('unhandledrejection', onRejection); };
}
