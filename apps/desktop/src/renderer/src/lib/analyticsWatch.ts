/**
 * What the window's analytics follow as they change: the person's choice (Settings › General › Privacy, the setting of
 * the computer on screen in the web build) and who is signed in. Only the web build's client needs them; main reads
 * this Mac's own. Also the window's uncaught errors, in both.
 */
import { useCloud } from '../features/cloud/cloudAccount';
import { featureOpened, watchErrors } from './analytics';
import { native } from './native';
import { useStore } from './store';

export function watchAnalytics(): () => void {
  const offErrors = watchErrors();
  // the screens used, once a session each
  const offFeatures = useStore.subscribe((s, prev) => {
    if (s.mainPage && s.mainPage !== prev.mainPage) featureOpened(s.mainPage);
    if (s.settingsSection && !prev.settingsSection) featureOpened('settings');
    if (s.selectedGroupId && !prev.selectedGroupId) featureOpened('groups');
  });
  const bridge = native().analytics;
  if (!bridge?.consent && !bridge?.account) return () => { offErrors(); offFeatures(); };
  let consent: boolean | undefined;
  let account = '';
  const sync = () => {
    const settings = useStore.getState().settings;
    if (settings) {
      const on = settings.usageSharing?.on !== false;
      if (on !== consent) { consent = on; bridge.consent?.(on); }
    }
    const view = useCloud.getState().view;
    const acct = view?.signedIn ? view.account : undefined;
    const team = view?.teams?.[0]?.team.id;
    const key = acct ? `${acct.id}|${acct.plan ?? ''}|${team ?? ''}` : '';
    if (key !== account && (acct || account)) {
      account = key;
      bridge.account?.(acct ? { id: acct.id, ...(acct.plan ? { plan: acct.plan } : {}), ...(team ? { team } : {}) } : null);
    }
  };
  sync();
  const offStore = useStore.subscribe(sync);
  const offCloud = useCloud.subscribe(sync);
  return () => { offErrors(); offFeatures(); offStore(); offCloud(); };
}
