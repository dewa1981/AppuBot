/**
 * The one-time notice that this app shares anonymous usage (chat-core `analytics`), with Settings › General ›
 * Privacy one click away. Shown once setup is done, on this Mac's setting (in a browser, the computer's); OK, Settings
 * or closing it marks it seen.
 */
import type { Settings } from '@appubot/protocol';
import { t } from '../../lib/i18n';
import { IS_WEB } from '../../lib/platform';
import { dismissToast, getState, macSettingsOf, pushToast, ui, useStore } from '../../lib/store';
import { updateMacSettings } from '../../lib/thisMac';
import { updateSettings } from '../../lib/choices';

const TOAST = 'usage-notice';

const ownSettings = (): Settings | null => (IS_WEB ? getState().settings : macSettingsOf(getState()));

/** the notice is due: setup done, sharing on and not yet seen */
export function usageNoticeDue(s: Pick<Settings, 'onboarded' | 'usageSharing'> | null | undefined): boolean {
  return !!s && s.onboarded && s.usageSharing?.on !== false && s.usageSharing?.noticed !== true;
}

export function watchUsageNotice(): () => void {
  let shown = false;
  const seen = () => {
    dismissToast(TOAST);
    const s = ownSettings();
    if (!s) return;
    const next = { ...s.usageSharing, noticed: true };
    void (IS_WEB ? updateSettings({ usageSharing: next }) : updateMacSettings({ usageSharing: next }));
  };
  const check = () => {
    if (shown || !usageNoticeDue(ownSettings())) return;
    shown = true;
    pushToast({
      id: TOAST,
      title: t('usage.notice.title'),
      body: t('usage.notice.body'),
      level: 'info',
      sticky: true,
      actions: [
        { label: t('usage.notice.ok'), primary: true, onClick: seen },
        { label: t('common.settings'), onClick: () => { seen(); ui.openSettings('general'); } },
      ],
      onClose: seen,
    });
  };
  check();
  return useStore.subscribe(check);
}
