import React, { useCallback, useEffect, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { AppSwitch } from '@/src/ui/appSwitch';
import { useFinance } from '@/src/context/FinanceContext';
import {
  AutoBackupConfig,
  AutoBackupFile,
  autoBackupSupported,
  BackupFrequency,
  clearAutoBackupFolder,
  getAutoBackupConfig,
  hasAutoBackupPassword,
  KEEP_BACKUPS,
  listAutoBackups,
  pickAutoBackupFolder,
  restoreAutoBackup,
  runAutoBackup,
  setAutoBackupEnabled,
  setAutoBackupFrequency,
  setAutoBackupPassword,
  shareAutoBackup,
} from '@/src/services/autoBackup';
import { Button, Card, Field, KindTile, Row, Segmented } from '@/src/ui/kit';
import { Sheet } from '@/src/ui/controls';
import { confirmAction, notify } from '@/src/ui/dialog';
import { useToast } from '@/src/ui/toast';
import { Palette, space, type, usePalette, useThemedStyles } from '@/src/ui/theme';
import { formatDayLabel } from '@/src/utils/format';
import { t } from '@/src/i18n';

function whenLabel(iso: string): string {
  const d = new Date(iso);
  const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return `${formatDayLabel(ymd)} · ${hm}`;
}

function sizeLabel(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

const PHONE_BACKUP_NOTE =
  Platform.OS === 'ios'
    ? t('They are kept in the app and included in your iPhone’s iCloud backup.')
    : t('They are kept in the app and included in your phone’s Google backup.');

/** Settings row for automatic backups, with its sheet. */
export function AutoBackupRow({ spaceName: _spaceName }: { spaceName: string }) {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const toast = useToast();
  const { refreshAll } = useFinance();
  const [open, setOpen] = useState(false);
  const [config, setConfig] = useState<AutoBackupConfig | null>(null);
  const [hasPassword, setHasPassword] = useState(false);
  const [files, setFiles] = useState<AutoBackupFile[]>([]);
  const [password, setPassword] = useState('');
  const [editingPassword, setEditingPassword] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!autoBackupSupported) return;
    const [cfg, pw, list] = await Promise.all([getAutoBackupConfig(), hasAutoBackupPassword(), listAutoBackups()]);
    setConfig(cfg);
    setHasPassword(pw);
    setFiles(list);
  }, []);

  // First read for the row's subtitle; the sheet reads again each time it opens.
  useEffect(() => {
    if (!autoBackupSupported) return;
    let alive = true;
    Promise.all([getAutoBackupConfig(), hasAutoBackupPassword(), listAutoBackups()])
      .then(([cfg, pw, list]) => {
        if (!alive) return;
        setConfig(cfg);
        setHasPassword(pw);
        setFiles(list);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const subtitle = !autoBackupSupported
    ? t('Works in the phone app')
    : config?.enabled
      ? config.lastError
        ? t('Needs attention')
        : config.lastAt
          ? t('{a} · last {b}', {
              a: config.frequency === 'weekly' ? t('Every week') : t('Every day'),
              b: whenLabel(config.lastAt),
            })
          : config.frequency === 'weekly'
            ? t('Every week')
            : t('Every day')
      : t('Off');

  const run = async (key: string, work: () => Promise<void>) => {
    setBusy(key);
    try {
      await work();
      await reload();
    } catch (e: any) {
      notify(t('Could not save that'), e?.message || t('Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const savePassword = () =>
    run('password', async () => {
      await setAutoBackupPassword(password);
      setPassword('');
      setEditingPassword(false);
      toast(t('Backup password saved'));
    });

  const toggle = (on: boolean) =>
    run('toggle', async () => {
      await setAutoBackupEnabled(on);
      if (on) {
        const result = await runAutoBackup({ force: true });
        toast(result === 'done' ? t('Automatic backups on. First backup saved.') : t('Automatic backups on'));
      }
    });

  const backUpNow = () =>
    run('now', async () => {
      const result = await runAutoBackup({ force: true });
      if (result === 'done') toast(t('Backup saved'));
    });

  const restore = async (item: AutoBackupFile) => {
    const ok = await confirmAction(
      t('Restore the backup from {a}?', { a: whenLabel(item.createdAt) }),
      t('Every space is replaced with this backup. Changes made since then are lost.'),
      t('Restore'),
      true
    );
    if (!ok) return;
    await run(`restore:${item.name}`, async () => {
      await restoreAutoBackup(item.uri);
      await refreshAll();
      setOpen(false);
      notify(t('Backup restored'), t('Your data has been restored.'));
    });
  };

  const showPasswordField = !hasPassword || editingPassword;

  return (
    <>
      <Row
        leading={<KindTile kind="savings" icon="time-outline" size={36} />}
        title={t('Automatic backups')}
        subtitle={subtitle}
        subtitleColor={config?.enabled && config.lastError ? c.due : undefined}
        onPress={() => {
          reload().catch(() => {});
          setOpen(true);
        }}
      />
      <Sheet visible={open} title={t('Automatic backups')} onClose={() => setOpen(false)}>
        {!autoBackupSupported ? (
          <Text style={s.body}>
            {t('Automatic backups run in the iPhone and Android app. In the browser, use “Create a backup copy” instead.')}
          </Text>
        ) : (
          <>
            <Text style={s.body}>
              {t('A password-locked copy of every space is saved for you. The newest {b} are kept.', { b: KEEP_BACKUPS })}{' '}
              {PHONE_BACKUP_NOTE}
            </Text>

            {showPasswordField ? (
              <View style={{ gap: space.xs }}>
                <Field
                  label={hasPassword ? t('New backup password') : t('Backup password')}
                  hint={t('Write it down. You need it to open these backups on another phone.')}
                  secureTextEntry
                  value={password}
                  onChangeText={setPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                <View style={s.actions}>
                  {hasPassword ? (
                    <Button variant="plain" label={t('Cancel')} onPress={() => setEditingPassword(false)} />
                  ) : null}
                  <Button label={t('Save password')} onPress={savePassword} loading={busy === 'password'} />
                </View>
              </View>
            ) : (
              <View style={s.line}>
                <Text style={[s.body, { flex: 1 }]}>{t('Backup password saved on this phone.')}</Text>
                <Button variant="plain" label={t('Change')} onPress={() => setEditingPassword(true)} />
              </View>
            )}

            <View style={s.line}>
              <View style={{ flex: 1 }}>
                <Text style={s.strong}>{t('Back up automatically')}</Text>
                {!hasPassword ? <Text style={s.hint}>{t('Set a backup password first.')}</Text> : null}
              </View>
              <AppSwitch
                value={!!config?.enabled}
                onValueChange={toggle}
                disabled={!hasPassword || busy === 'toggle'}
                trackColor={{ true: c.tint, false: c.well }}
                ios_backgroundColor={c.well}
                accessibilityLabel={t('Back up automatically')}
              />
            </View>

            {config?.enabled ? (
              <Segmented<BackupFrequency>
                value={config.frequency}
                onChange={(f) => run('freq', () => setAutoBackupFrequency(f))}
                options={[
                  { value: 'daily', label: t('Every day') },
                  { value: 'weekly', label: t('Every week') },
                ]}
              />
            ) : null}

            {Platform.OS === 'android' && config?.enabled ? (
              <View style={s.line}>
                <View style={{ flex: 1 }}>
                  <Text style={s.strong}>{t('Also save to a folder')}</Text>
                  <Text style={s.hint}>
                    {config.folderUri
                      ? decodeURIComponent(config.folderUri.split('/').pop() || '').replace(/^primary:/, '')
                      : t('A folder outside the app keeps backups even if the app is removed.')}
                  </Text>
                </View>
                {config.folderUri ? (
                  <Button variant="plain" label={t('Remove')} onPress={() => run('folder', clearAutoBackupFolder)} />
                ) : null}
                <Button
                  variant="secondary"
                  label={config.folderUri ? t('Change') : t('Choose')}
                  onPress={() => run('folder', async () => void (await pickAutoBackupFolder()))}
                  loading={busy === 'folder'}
                />
              </View>
            ) : null}

            {config?.lastError ? <Text style={s.error}>{config.lastError}</Text> : null}

            <Button
              full
              icon="cloud-upload-outline"
              label={t('Back up now')}
              onPress={backUpNow}
              loading={busy === 'now'}
              disabled={!hasPassword}
            />

            <Text style={s.label}>{t('Saved backups')}</Text>
            {files.length ? (
              <Card padded={false}>
                {files.map((f, i) => (
                  <Row
                    key={f.name}
                    first={i === 0}
                    title={whenLabel(f.createdAt)}
                    subtitle={sizeLabel(f.size)}
                    action={
                      <View style={{ flexDirection: 'row', gap: space.xxs }}>
                        <Button variant="plain" label={t('Save a copy')} onPress={() => run(`share:${f.name}`, () => shareAutoBackup(f))} />
                        <Button
                          variant="secondary"
                          label={t('Restore')}
                          onPress={() => restore(f)}
                          loading={busy === `restore:${f.name}`}
                        />
                      </View>
                    }
                  />
                ))}
              </Card>
            ) : (
              <Text style={s.hint}>{t('No automatic backups yet.')}</Text>
            )}
          </>
        )}
      </Sheet>
    </>
  );
}

const styles = (c: Palette) => ({
  body: { ...type.subhead, color: c.ink2, lineHeight: 20 },
  strong: { ...type.bodyStrong, color: c.ink },
  hint: { ...type.caption, color: c.ink3, marginTop: 2 },
  label: { ...type.footnote, fontWeight: '600' as const, color: c.ink2, marginTop: space.xs },
  error: { ...type.footnote, color: c.due },
  line: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: space.sm, minHeight: 48 },
  actions: { flexDirection: 'row' as const, justifyContent: 'flex-end' as const, gap: space.xs },
});
