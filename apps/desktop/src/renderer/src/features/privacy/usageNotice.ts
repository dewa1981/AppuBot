/**
 * The one-time notice that this app shares anonymous usage (chat-core `analytics`), with Settings › General ›
 * Privacy one click away. Shown once setup is done, on this Mac's setting (in a browser, the computer's). It is marked
 * seen as soon as it shows, so quitting with it up, or it leaving the deck under newer notices, never brings it back;
 * OK, Settings or closing it mark it again if that save didn't go through.
 */
import type { Settings } from '@appubot/protocol';
import { t } from '../../lib/i18n';
import { IS_WEB } from '../../lib/platform';
import { activeComputer } from '../../lib/gateway';
import { dismissToast, getState, pushToast, ui, useStore } from '../../lib/store';
import { updateMacSettings } from '../../lib/thisMac';
import { updateSettings } from '../../lib/choices';

const TOAST = 'usage-notice';

/**
 * This Mac's own settings, never a cloud computer's: its saved copy is laid in the store before it is the computer on
 * screen, and its settings were never told about the notice (in a browser, the computer on screen's).
 */
function ownSettings(): Settings | null {
  const s = getState();
  if (IS_WEB) return s.settings;
  return s.macSettings ?? (activeComputer() === 'local' ? s.settings : null);
}

/** the notice is due: setup done, sharing on and not yet seen */
export function usageNoticeDue(s: Pick<Settings, 'onboarded' | 'usageSharing'> | null | undefined): boolean {
  return !!s && s.onboarded && s.usageSharing?.on !== false && s.usageSharing?.noticed !== true;
}

export function watchUsageNotice(): () => void {
  let shown = false;
  const markSeen = () => {
    const s = ownSettings();
    if (!s || s.usageSharing?.noticed === true) return;
    const next = { ...s.usageSharing, noticed: true };
    void (IS_WEB ? updateSettings({ usageSharing: next }) : updateMacSettings({ usageSharing: next }));
  };
  const seen = () => { dismissToast(TOAST); markSeen(); };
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
    markSeen();
  };
  check();
  return useStore.subscribe(check);
}
