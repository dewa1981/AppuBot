import { useEffect, useState } from 'react';
import { FAST_COMPUTER_KEY_ENV, FAST_COMPUTER_KEY_URL, type Settings } from '@appubot/protocol';
import { Badge, Button, Input, Switch } from '../../../components/ui';
import { errorMessage, rpc } from '../../../lib/gateway';
import { native } from '../../../lib/native';
import { IS_MAC, PLATFORM } from '../../../lib/platform';
import { machineParams, t, useT } from '../../../lib/i18n';
import { pushToast, ui, useStore } from '../../../lib/store';
import { refreshComputerStatus } from '../../computer/PermissionRows';
import { PERMISSIONS_TITLE, WORK_IN_BACKGROUND_TITLE, settingAnchorId } from '../nav';
import { useCloudLacks } from '../../cloud/useCloudLacks';
import { InfoRow, SectionLoading, SettingRow, SettingsGroup, updateSettings } from './shared';

type ComputerSettings = Settings['computer'];
const BACKEND_LABEL = { 'cua-driver': 'prefs.computer.backend.cua', native: 'prefs.computer.backend.native', none: 'prefs.computer.backend.none' } as const;
/** Linux draws the cursor only on X11 desktops that composite, and can't keep it out of screenshots */
const cursorDescription = (): string => (PLATFORM === 'linux' ? t('prefs.computer.cursor.desc.linux') : t('prefs.computer.cursor.desc'));

function updateComputer(current: ComputerSettings, patch: Partial<ComputerSettings>): void {
  void updateSettings({ computer: { ...current, ...patch } });
}

export function ComputerUseSection() {
  const t = useT();
  const settings = useStore((s) => s.settings);
  const status = useStore((s) => s.computer);
  // the cloud computer draws no cursor and has no system permissions to give (SystemInfo.cloud)
  const lacks = useCloudLacks();

  useEffect(() => { void refreshComputerStatus(); }, []);

  if (!settings) return <SectionLoading />;
  // Input Monitoring is only for Teach mode, so it counts once it's known to be missing
  const p = status?.permissions;
  const allGranted = !!p && p.accessibility && p.screenRecording && p.inputMonitoring !== false;
  const c = settings.computer;

  return (
    <div className="space-y-6">
      <SettingsGroup title={t('prefs.computer.control')}>
        <SettingRow title={t('prefs.computer.allow')} description={t('prefs.computer.allow.desc')}>
          <Switch label={t('prefs.computer.allow')} checked={c.enabled} onChange={(enabled) => updateComputer(c, { enabled })} />
        </SettingRow>
        <SettingRow title={t('prefs.computer.liveView')} description={t('prefs.computer.liveView.desc')}>
          <Switch label={t('prefs.computer.liveView')} checked={c.liveView} disabled={!c.enabled} onChange={(liveView) => updateComputer(c, { liveView })} />
        </SettingRow>
        {/* your AppuBot computer: the bots always work on its real screen (it is theirs); people step in with live view's Take control */}
        {lacks.background ? null : (
          <SettingRow title={WORK_IN_BACKGROUND_TITLE} description={t('prefs.computer.background.desc', machineParams())}>
            <Switch label={WORK_IN_BACKGROUND_TITLE} checked={c.background} disabled={!c.enabled} onChange={(background) => updateComputer(c, { background })} />
          </SettingRow>
        )}
        {lacks.agentCursor ? null : (
          <SettingRow title={t('prefs.computer.cursor')} description={cursorDescription()}>
            <Switch label={t('prefs.computer.cursor')} checked={c.agentCursor} disabled={!c.enabled} onChange={(agentCursor) => updateComputer(c, { agentCursor })} />
          </SettingRow>
        )}
        <SettingRow title={t('prefs.computer.fast')} badge={<Badge>{t('prefs.computer.experimental')}</Badge>} description={t('prefs.computer.fast.desc')}>
          <Switch label={t('prefs.computer.fast')} checked={c.fast} disabled={!c.enabled} onChange={(fast) => updateComputer(c, { fast })} />
        </SettingRow>
        {c.enabled && c.fast ? <FastKeyRow /> : null}
        {c.enabled && c.fast ? (
          <SettingRow title={t('prefs.computer.quick')} description={t('prefs.computer.quick.desc')}>
            <Switch label={t('prefs.computer.quick')} checked={c.quick} onChange={(quick) => updateComputer(c, { quick })} />
          </SettingRow>
        ) : null}
      </SettingsGroup>

      {/* both only show while something needs fixing: a missing permission (granted in About), or no backend */}
      {!allGranted && !lacks.permissions ? (
        <SettingsGroup>
          <SettingRow
            title={IS_MAC ? t('prefs.computer.permissionsNeeded') : t('prefs.computer.appAccess')}
            description={IS_MAC ? t('prefs.computer.permissionsNeeded.desc') : t('prefs.computer.appAccess.desc')}
          >
            <Button size="sm" variant="secondary" onClick={() => ui.openSettings('permissions', settingAnchorId(PERMISSIONS_TITLE))}>{t('prefs.computer.openPermissions')}</Button>
          </SettingRow>
        </SettingsGroup>
      ) : null}

      {status && !status.available ? <SettingsGroup title={t('prefs.computer.status')}>
        <InfoRow label={t('prefs.computer.backend')}>
          {status ? t(BACKEND_LABEL[status.backend]) : '-'}
        </InfoRow>
        <InfoRow label={t('prefs.computer.available')}>
          {status ? (status.available ? <Badge tone="success">{t('prefs.computer.ready')}</Badge> : <Badge tone="warning">{t('prefs.computer.unavailable')}</Badge>) : '-'}
        </InfoRow>
        {status?.screen ? (
          <InfoRow label={t('prefs.computer.screen')} mono>
            {status.screen.width} × {status.screen.height} @{status.screen.scale}x
          </InfoRow>
        ) : null}
        {status ? (
          <InfoRow label={t('prefs.computer.activity')}>
            {status.paused ? <Badge tone="warning">{t('prefs.computer.paused')}</Badge> : status.busy ? <Badge tone="accent">{t('prefs.computer.inUse')}</Badge> : <Badge tone="neutral">{t('prefs.computer.idle')}</Badge>}
          </InfoRow>
        ) : null}
      </SettingsGroup> : null}
    </div>
  );
}

/** Fast computer use's key: typed in and kept in this computer's Vault, or, once there, hidden with Remove. */
function FastKeyRow() {
  const t = useT();
  // the Vault item holding it (null: none yet; undefined: still asking)
  const [item, setItem] = useState<string | null | undefined>(undefined);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const look = () => rpc('vault.list').then(
    (r) => setItem(r.items.find((i) => i.kind === 'apiKey' && i.envName === FAST_COMPUTER_KEY_ENV)?.id ?? null),
    () => setItem(null),
  );
  useEffect(() => { void look(); }, []);
  if (item === undefined) return null;
  const label = t('prefs.voice.key', { name: 'Jev' });
  const run = (work: Promise<unknown>, failed: string) => {
    setBusy(true);
    void work.then(() => { setKey(''); return look(); }, (e) => pushToast({ title: failed, body: errorMessage(e), level: 'error' })).finally(() => setBusy(false));
  };
  const save = () => {
    if (!key.trim() || busy) return;
    run(rpc('vault.save', { ...(item ? { id: item } : {}), kind: 'apiKey', name: 'Jev', envName: FAST_COMPUTER_KEY_ENV, secrets: { key: key.trim() } }), t('prefs.voice.key.saveFailed'));
  };
  return (
    <SettingRow
      title={label}
      description={item ? undefined : <button type="button" className="text-link hover:underline" onClick={() => void native().openExternal(FAST_COMPUTER_KEY_URL)}>{t('prefs.computer.fast.getKey')}</button>}
    >
      {item ? (
        <>
          <span aria-hidden className="text-copy tracking-[0.2em] text-muted">••••••••</span>
          <Button size="sm" variant="ghost" className="text-muted" disabled={busy} onClick={() => run(rpc('vault.delete', { id: item }), t('prefs.voice.removeFailed'))}>{t('prefs.voice.remove')}</Button>
        </>
      ) : (
        <>
          <Input
            type="password" autoComplete="off" spellCheck={false} value={key} aria-label={label} className="w-56"
            onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); }}
          />
          <Button size="sm" variant="secondary" disabled={!key.trim() || busy} onClick={save}>{t('prefs.voice.key.save')}</Button>
        </>
      )}
    </SettingRow>
  );
}
