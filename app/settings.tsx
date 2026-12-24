import React, { useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFinance } from '@/src/context/FinanceContext';
import {
  FEATURE_PRIVILEGE_CATALOG,
  purchaseProTier,
  redeemVipUnlockCode,
  resetToFreeTier,
  saveEntitlementState,
} from '@/src/services/entitlementService';
import { clearAllVaultData } from '@/src/db/database';
import { setBaseCurrency, updateAppSetting, updateCurrencyRate } from '@/src/services/financeService';
import {
  authenticateWithBiometrics,
  exportBackupFile,
  restoreFromBackupJSON,
  syncDueNotifications,
} from '@/src/services/systemService';
import { Button, Card, ChoiceChips, Field, IconButton, KindTile, Row, Screen, Section, Segmented } from '@/src/ui/kit';
import { noteArt, Palette, radius, space, tabular, type, usePalette, useThemedStyles } from '@/src/ui/theme';
import { confirmAction, notify } from '@/src/ui/dialog';
import { useAppearance } from '@/src/ui/appearance';
import { displayName, getLangPref, LangPref, setLanguagePref, t } from '@/src/i18n';
import { useHideFabsWhileVisible } from '@/src/ui/overlay';
import { exportTransactionsCSV } from '@/src/services/csvExport';
import { File } from 'expo-file-system';
import { AutoBackupRow } from '@/src/components/AutoBackupRow';

/* Honest platform copy: the backup service writes a file and opens the share
   sheet on iOS/Android (where iCloud Drive is one destination on iOS); on web
   it only returns the backup text for the person to copy. */
const BACKUP_COPY = Platform.select({
  ios: {
    action: t('Back up to iCloud Drive'),
    detail: t('Saves a backup file you can keep in iCloud Drive or Files.'),
  },
  android: {
    action: t('Back up to a file'),
    detail: t('Saves a backup file you can keep in Drive or on your phone.'),
  },
  default: {
    action: t('Create a backup copy'),
    detail: t('Shows your backup as text. Copy it and keep it somewhere safe.'),
  },
});

const LOCK_COPY = Platform.select({
  ios: { title: t('Lock with Face ID'), sub: t('Ask for Face ID or your passcode when the app opens') },
  android: { title: t('Lock with fingerprint or face'), sub: t('Ask for your fingerprint, face or PIN when the app opens') },
  default: { title: t('App lock'), sub: t('Works in the iPhone and Android app') },
});

const REMINDER_DAYS = [1, 2, 3, 5, 7];

export default function SettingsScreen() {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const {
    settings,
    currencies,
    vaultProfiles,
    activeVault,
    switchVault,
    createVault,
    renameVault,
    deleteVault,
    entitlements,
    canAccessFeature,
    refreshAll,
    refreshRates,
  } = useFinance();
  const [ratesBusy, setRatesBusy] = useState(false);
  const appearance = useAppearance();

  const exportAllCsv = async () => {
    try {
      const { result, count } = await exportTransactionsCSV({ baseCurrency: settings.base_currency });
      if (result === 'unavailable') notify(t('Could not export'), t('Sharing is not available on this device.'));
      else if (result === 'downloaded') notify(t('Export ready'), t('{a} entries exported', { a: count }));
    } catch (e: any) {
      notify(t('Could not export'), e?.message || t('Please try again.'));
    }
  };

  const changeLanguage = async (pref: LangPref) => {
    if (pref === getLangPref()) return;
    const reloaded = await setLanguagePref(pref);
    if (!reloaded) {
      notify(t('Reopen the app'), t('Close and reopen the app to finish switching language.'));
    }
  };

  const handleToggleAutoRates = async (on: boolean) => {
    await updateAppSetting('auto_rates_enabled', on ? 'true' : 'false');
    await refreshAll();
    if (on) handleUpdateRatesNow();
  };

  const handleUpdateRatesNow = async () => {
    setRatesBusy(true);
    const result = await refreshRates(true);
    setRatesBusy(false);
    if (result.status === 'failed') {
      notify(t('Couldn’t update prices'), t('Check your internet connection and try again. Your last prices are kept.'));
    }
  };

  const [editingRates, setEditingRates] = useState<Record<string, string>>({});
  const [savingRate, setSavingRate] = useState<string | null>(null);
  const [backupPreviewJson, setBackupPreviewJson] = useState<string | null>(null);

  // Backup & restore
  const [backupPassphrase, setBackupPassphrase] = useState('');
  const [exporting, setExporting] = useState(false);
  const [showRestoreModal, setShowRestoreModal] = useState(false);
  // A backup file picked from Files / Drive; used instead of pasted text.
  const [pickedBackup, setPickedBackup] = useState<{ name: string; text: string } | null>(null);
  const [restoreInput, setRestoreInput] = useState('');
  const [restorePassphrase, setRestorePassphrase] = useState('');
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);

  // New space
  const [showCreateVaultModal, setShowCreateVaultModal] = useState(false);
  const [newVaultName, setNewVaultName] = useState('');
  const [vaultError, setVaultError] = useState<string | null>(null);
  const [creatingVault, setCreatingVault] = useState(false);
  const [renamingVault, setRenamingVault] = useState<{ id: string; name: string } | null>(null);
  const [renameValue, setRenameValue] = useState('');

  // Pro membership & gift code
  const [showPaywallModal, setShowPaywallModal] = useState(false);
  const [showBackupSheet, setShowBackupSheet] = useState(false);
  const [vipCodeInput, setVipCodeInput] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [holidayInput, setHolidayInput] = useState('');
  const [catType, setCatType] = useState<'expense' | 'income'>('expense');
  const [catInput, setCatInput] = useState('');

  const handleAddCustomCategory = async () => {
    const clean = catInput.trim();
    if (!clean) {
      notify(t('Enter a name'), t('Type a category name to add.'));
      return;
    }
    const key = catType === 'income' ? 'custom_income_categories_json' : 'custom_expense_categories_json';
    const current = catType === 'income' ? settings.custom_income_categories : settings.custom_expense_categories;
    const next = Array.from(new Set([...current, clean]));
    await updateAppSetting(key, JSON.stringify(next));
    setCatInput('');
    await refreshAll();
  };

  const handleRemoveCustomCategory = async (kind: 'expense' | 'income', name: string) => {
    const key = kind === 'income' ? 'custom_income_categories_json' : 'custom_expense_categories_json';
    const current = kind === 'income' ? settings.custom_income_categories : settings.custom_expense_categories;
    const next = current.filter((x) => x !== name);
    await updateAppSetting(key, JSON.stringify(next));
    await refreshAll();
  };

  const handleAddHoliday = async () => {
    const trimmed = holidayInput.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      notify(t('Use YYYY-MM-DD'), t('Enter a vacation or holiday date like 2027-03-20.'));
      return;
    }
    const next = Array.from(new Set([...settings.custom_holidays, trimmed])).sort();
    await updateAppSetting('custom_holidays_json', JSON.stringify(next));
    setHolidayInput('');
    await refreshAll();
  };

  const handleRemoveHoliday = async (date: string) => {
    const next = settings.custom_holidays.filter((d) => d !== date);
    await updateAppSetting('custom_holidays_json', JSON.stringify(next));
    await refreshAll();
  };

  const handleOpenCreateVault = () => {
    if (!canAccessFeature('multi_profile_vaults')) {
      setShowPaywallModal(true);
      return;
    }
    setVaultError(null);
    setShowCreateVaultModal(true);
  };

  const closeCreateVault = () => {
    setShowCreateVaultModal(false);
    setVaultError(null);
  };

  const handleConfirmCreateVault = async () => {
    if (!newVaultName.trim()) {
      setVaultError(t('Enter a name for the new space.'));
      return;
    }
    setCreatingVault(true);
    try {
      await createVault({
        name: newVaultName,
        color: noteArt.tint,
      });
      setNewVaultName('');
      closeCreateVault();
    } catch (e: any) {
      setVaultError(e?.message || t('Could not create the space. Please try again.'));
    } finally {
      setCreatingVault(false);
    }
  };

  const handleSwitchVault = async (id: string, name: string) => {
    const ok = await confirmAction(
      t('Switch to {a}?', { a: name }),
      t('You will see the accounts, cards and plans in that space. Nothing is deleted.'),
      'Switch'
    );
    if (ok) await switchVault(id);
  };

  const handleRenameVault = async () => {
    if (!renamingVault) return;
    if (!renameValue.trim()) {
      notify(t('Enter a name'), t('Enter a name for this space.'));
      return;
    }
    try {
      await renameVault(renamingVault.id, renameValue);
      setRenamingVault(null);
    } catch (e: any) {
      notify(t('Could not save that'), e?.message || t('Please try again.'));
    }
  };

  const handleDeleteVault = async (id: string, name: string) => {
    if (vaultProfiles.length <= 1) {
      notify(t('Keep at least one space'), t('You need one space for your money.'));
      return;
    }
    const ok = await confirmAction(
      t('Delete {a}?', { a: name }),
      t('Everything in this space is removed from this device. Other spaces stay as they are.'),
      'Delete',
      true
    );
    if (!ok) return;
    try {
      await deleteVault(id);
    } catch (e: any) {
      notify(t('Could not delete that'), e?.message || t('Please try again.'));
    }
  };

  const handleChangeMainCurrency = async (code: string) => {
    if (code === settings.base_currency) return;
    const ok = await confirmAction(
      t('Use {a} as your main currency?', { a: code }),
      t('Totals and “Left to spend” will be shown in {a}. Account amounts stay in their own currencies.', { a: code }),
      t('Change')
    );
    if (!ok) return;
    try {
      await setBaseCurrency(code);
      await refreshAll();
    } catch (e: any) {
      notify(t('Could not change the currency'), e?.message || t('Please try again.'));
    }
  };

  const handleToggleBiometrics = async (enabled: boolean) => {
    if (enabled) {
      const res = await authenticateWithBiometrics();
      if (!res.success) {
        notify(t('Could not verify'), res.error || t('Face ID could not be verified.'));
        return;
      }
    }
    await updateAppSetting('biometric_lock_enabled', enabled ? 'true' : 'false');
    await refreshAll();
  };

  const handleToggleNotifications = async (enabled: boolean) => {
    await updateAppSetting('notifications_enabled', enabled ? 'true' : 'false');
    await refreshAll();
    const count = await syncDueNotifications();
    if (enabled) {
      if (Platform.OS === 'web') {
        notify(t('Reminders on'), t('Reminders are sent by the iPhone and Android app, not in the browser.'));
      } else {
        notify(
          t('Reminders on'),
          count > 0
            ? `You will get a reminder before ${count} upcoming ${count === 1 ? 'bill' : 'bills and plan payments'}.`
            : t('Nothing is due in the next 30 days. New bills will get a reminder.')
        );
      }
    }
  };

  const handleSelectLeadDays = async (days: number) => {
    await updateAppSetting('reminder_days_before', String(days));
    await refreshAll();
  };

  const handleSaveRate = async (code: string, fallback: number) => {
    if (!canAccessFeature('multi_currency_fx')) {
      setShowPaywallModal(true);
      return;
    }
    const val = Number(editingRates[code] ?? fallback);
    if (!val || val <= 0) {
      notify(t('Enter a rate'), t('Enter an exchange rate above zero.'));
      return;
    }
    setSavingRate(code);
    try {
      await updateCurrencyRate(code, val);
      await refreshAll();
      notify(t('Rate updated'), `1 ${code} = ${val} ${settings.base_currency}`);
    } catch (e: any) {
      notify(t('Could not update the rate'), e?.message || t('Please try again.'));
    } finally {
      setSavingRate(null);
    }
  };

  const handleExportBackup = async () => {
    if (backupPassphrase.trim() && !canAccessFeature('encrypted_icloud_backup')) {
      setShowPaywallModal(true);
      return;
    }
    setExporting(true);
    try {
      const res = await exportBackupFile(backupPassphrase);
      if (!res.shared) {
        setBackupPreviewJson(res.jsonPreview);
      }
    } catch (e: any) {
      notify(t('Backup failed'), e?.message || t('Could not save the backup.'));
    } finally {
      setExporting(false);
    }
  };

  const openRestore = () => {
    setRestoreError(null);
    setShowRestoreModal(true);
  };

  const closeRestore = () => {
    setShowRestoreModal(false);
    setRestoreError(null);
    setPickedBackup(null);
  };

  const pickBackupFile = async () => {
    try {
      const picked = await File.pickFileAsync({ mimeTypes: ['application/json', '*/*'] });
      if (picked.canceled) return;
      setPickedBackup({ name: picked.result.name, text: await picked.result.text() });
      setRestoreError(null);
    } catch (e: any) {
      setRestoreError(e?.message || t('Could not open that file.'));
    }
  };

  const handleRestoreBackup = async () => {
    const backupText = pickedBackup?.text ?? restoreInput;
    if (!backupText.trim()) {
      setRestoreError(t('Paste your backup text first.'));
      return;
    }
    const ok = await confirmAction(
      t('Replace every space?'),
      t('Every space is replaced with the backup. Older backups of one space still restore into the open space. This cannot be undone.'),
      'Replace',
      true
    );
    if (!ok) return;
    setRestoring(true);
    setRestoreError(null);
    try {
      await restoreFromBackupJSON(backupText, restorePassphrase);
      setShowRestoreModal(false);
      setRestoreInput('');
      setRestorePassphrase('');
      await refreshAll();
      notify(t('Backup restored'), t('Your data has been restored.'));
    } catch (e: any) {
      setRestoreError(e?.message || t('Check the backup text and password.'));
    } finally {
      setRestoring(false);
    }
  };

  const handleClearAllData = async () => {
    const ok = await confirmAction(
      t('Clear all data in {a}?', { a: friendlyActiveSpaceName }),
      t('All accounts, cards, plans, investments, incomes, and transactions in this space will be permanently deleted. This cannot be undone.'),
      t('Clear all'),
      true
    );
    if (!ok) return;
    try {
      await clearAllVaultData();
      await refreshAll();
      notify(t('Data cleared'), t('{a} is now empty.', { a: friendlyActiveSpaceName }));
    } catch (e: any) {
      notify(t('Could not clear data'), e?.message || t('Please try again.'));
    }
  };

  const handleToggleLaunchFreeMode = async (freeMode: boolean) => {
    if (!freeMode) {
      await resetToFreeTier(false);
    } else {
      await saveEntitlementState({ all_features_free_mode: true });
    }
    await refreshAll();
  };

  const handlePurchaseTier = async (tier: 'pro_monthly' | 'pro_annual' | 'pro_lifetime') => {
    await purchaseProTier(tier);
    await refreshAll();
    setShowPaywallModal(false);
    notify(t('Pro is active'), t('All Pro features are now unlocked on this device.'));
  };

  const handleRedeemCode = async () => {
    if (!vipCodeInput.trim()) {
      setCodeError('Enter a code.');
      return;
    }
    const res = await redeemVipUnlockCode(vipCodeInput);
    if (!res.success) {
      setCodeError(t('That code was not recognized. Try PRO-VIP-2026, FOUNDER-FREE or FINANCE-PRO.'));
      return;
    }
    setVipCodeInput('');
    setCodeError(null);
    await refreshAll();
    setShowPaywallModal(false);
    notify(t('Pro unlocked'), t('Activated: {a}', { a: res.label }));
  };

  const planLabel = entitlements.all_features_free_mode
    ? t('All features free')
    : entitlements.current_tier === 'free'
    ? t('Free plan')
    : t('Pro');

  const friendlyActiveSpaceName = displayName(activeVault?.name || 'Personal');
  const locked = !!backupPassphrase.trim();
  const otherCurrencies = currencies.filter((cur) => !cur.is_base);

  return (
    <Screen onRefresh={refreshAll} contentStyle={s.content}>
      {/* Spaces */}
      <Section title={t('Appearance')}>
        <Card>
          <Segmented
            value={appearance.pref}
            onChange={appearance.setPref}
            options={[
              { value: 'system', label: t('Automatic') },
              { value: 'light', label: t('Light') },
              { value: 'dark', label: t('Dark') },
            ]}
          />
          <Text style={[s.hint, { marginTop: space.xs }]}>
            {appearance.pref === 'system'
              ? t('Follows your phone’s light or dark setting')
              : appearance.pref === 'light'
              ? t('Always light')
              : t('Always dark')}
          </Text>
        </Card>
      </Section>

      <Section title={t('Language')}>
        <Card>
          <Segmented
            value={getLangPref()}
            onChange={changeLanguage}
            options={[
              { value: 'system', label: t('Automatic') },
              { value: 'en', label: t('English') },
              { value: 'ar', label: 'العربية' },
            ]}
          />
          <Text style={[s.hint, { marginTop: space.xs }]}>
            {t('The app restarts to switch language.')}
          </Text>
        </Card>
      </Section>

      <Section
        title={t('Spaces')}
        detail={t('Keep personal, family or business money apart on this device.')}
        action={<Button size="sm" variant="secondary" icon="add" label={t('New space')} onPress={handleOpenCreateVault} />}
      >
        <Card padded={false}>
          {vaultProfiles.length === 0 ? (
            <Row
              first
              leading={<KindTile kind="income" icon="folder-open" size={36} />}
              title={friendlyActiveSpaceName}
              subtitle={t('Current space')}
              action={<Ionicons name="checkmark-circle" size={22} color={c.tint} />}
            />
          ) : null}
          {vaultProfiles.map((vault, i) => {
            const isActive = activeVault?.id === vault.id;
            const cleanName = displayName(vault.name);
            return (
              <Row
                key={vault.id}
                first={i === 0}
                leading={<KindTile kind={isActive ? 'income' : 'neutral'} icon={isActive ? 'folder-open' : 'folder-outline'} size={36} />}
                title={cleanName}
                subtitle={isActive ? t('Current space') : t('Stored on this device')}
                action={
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    {!isActive ? (
                      <Button
                        size="sm"
                        variant="plain"
                        label={t('Switch')}
                        onPress={() => handleSwitchVault(vault.id, cleanName)}
                      />
                    ) : (
                      <Ionicons name="checkmark-circle" size={22} color={c.tint} />
                    )}
                    <Button
                      size="sm"
                      variant="plain"
                      label={t('Rename')}
                      onPress={() => {
                        setRenamingVault({ id: vault.id, name: cleanName });
                        setRenameValue(cleanName);
                      }}
                    />
                    {vaultProfiles.length > 1 ? (
                      <Button
                        size="sm"
                        variant="plain"
                        label={t('Delete')}
                        onPress={() => handleDeleteVault(vault.id, cleanName)}
                      />
                    ) : null}
                  </View>
                }
              />
            );
          })}
        </Card>
      </Section>

      {/* Pro membership and backup: one tap each, details live in their sheets */}
      <Section title={t('Membership and backup')}>
        <Card padded={false}>
          <Row
            first
            leading={<KindTile kind="gold" icon="star" size={36} />}
            title={t('Pro membership')}
            subtitle={planLabel}
            onPress={() => setShowPaywallModal(true)}
          />
          <Row
            leading={<KindTile kind="savings" icon={locked ? 'lock-closed' : 'cloud-upload-outline'} size={36} />}
            title={BACKUP_COPY.action}
            subtitle={t('Saves every space')}
            onPress={() => setShowBackupSheet(true)}
          />
          <AutoBackupRow spaceName={friendlyActiveSpaceName} />
          <Row
            leading={<KindTile kind="neutral" icon="document-text-outline" size={36} />}
            title={t('Export entries as CSV')}
            subtitle={t('Open in Excel or Google Sheets')}
            onPress={exportAllCsv}
          />
          <Row
            leading={<KindTile kind="neutral" icon="refresh" size={36} />}
            title={t('Restore from a backup')}
            subtitle={t('Replaces every space with the backup')}
            onPress={openRestore}
          />
        </Card>
      </Section>

      {/* Security & reminders */}
      <Section title={t('Lock and reminders')}>
        <Card padded={false}>
          <ToggleRow
            first
            title={LOCK_COPY.title}
            sub={LOCK_COPY.sub}
            value={settings.biometric_lock_enabled}
            onChange={handleToggleBiometrics}
          />
          <ToggleRow
            title={t('Bill reminders')}
            sub={t('Remind me before card bills and plan payments are due')}
            value={settings.notifications_enabled}
            onChange={handleToggleNotifications}
          />
          <View style={[s.pad, s.rule]}>
            <Text style={s.label}>{t('Remind me')}</Text>
            <ChoiceChips
              value={settings.reminder_days_before}
              onChange={handleSelectLeadDays}
              options={REMINDER_DAYS.map((d) => ({
                value: d,
                label: d === 1 ? t('1 day') : d === 2 ? t('2 days') : t('{a} days', { a: d }),
              }))}
            />
            <Text style={s.hint}>{t('before the due date')}</Text>
          </View>
        </Card>
      </Section>

      {/* Custom categories */}
      <Section
        title={t('Custom categories')}
        detail={t('Add your own expense or income categories; they appear in Add entry right away.')}
      >
        <Card padded={false}>
          <View style={[s.pad, { gap: space.sm }]}>
            <Segmented
              value={catType}
              onChange={setCatType}
              options={[
                { value: 'expense', label: t('Expense') },
                { value: 'income', label: t('Income') },
              ]}
            />
            <View style={s.codeRow}>
              <Field
                style={{ flex: 1 }}
                label={catType === 'income' ? t('New income category') : t('New expense category')}
                value={catInput}
                onChangeText={setCatInput}
                placeholder={catType === 'income' ? t('e.g. Consulting, Dividends') : t('e.g. Gym, Pets, Kids')}
              />
              <Button label={t('Add')} variant="secondary" onPress={handleAddCustomCategory} style={{ minHeight: 48 }} />
            </View>
          </View>
          {(catType === 'income' ? settings.custom_income_categories : settings.custom_expense_categories).map(
            (name) => (
              <Row
                key={`${catType}-${name}`}
                leading={
                  <KindTile
                    kind={catType === 'income' ? 'income' : 'neutral'}
                    icon={catType === 'income' ? 'arrow-down' : 'pricetag-outline'}
                    size={34}
                  />
                }
                title={name}
                subtitle={catType === 'income' ? t('Income category') : t('Expense category')}
                action={
                  <Button
                    size="sm"
                    variant="plain"
                    icon="trash-outline"
                    label={t('Remove')}
                    onPress={() => handleRemoveCustomCategory(catType, name)}
                  />
                }
              />
            )
          )}
        </Card>
      </Section>

      {/* Payday calendar rule */}
      <Section
        title={t('Salary & holiday dates')}
        detail={t('Fri–Sat weekends and fixed public holidays automatically move salary to the previous working day.')}
      >
        <Card padded={false}>
          <View style={s.pad}>
            <View style={s.codeRow}>
              <Field
                style={{ flex: 1 }}
                label={t('Holiday date')}
                hint={t('Year-month-day, for example 2027-03-20')}
                value={holidayInput}
                onChangeText={setHolidayInput}
                placeholder="2027-03-20"
                inputStyle={tabular}
              />
              <Button label={t('Add')} variant="secondary" onPress={handleAddHoliday} style={{ minHeight: 48 }} />
            </View>
          </View>
          {settings.custom_holidays.map((date) => (
            <Row
              key={date}
              leading={<KindTile kind="gold" icon="calendar-outline" size={34} />}
              title={date}
              subtitle={t('Custom vacation / holiday')}
              action={
                <Button
                  size="sm"
                  variant="plain"
                  icon="trash-outline"
                  label={t('Remove')}
                  onPress={() => handleRemoveHoliday(date)}
                />
              }
            />
          ))}
        </Card>
      </Section>

      {/* Currencies */}
      <Section title={t('Currencies and gold')} detail={t('Prices shown in {a}.', { a: settings.base_currency })}>
        <Card>
          <Text style={s.hint}>{t('Main currency')}</Text>
          <ChoiceChips
            value={settings.base_currency}
            onChange={handleChangeMainCurrency}
            options={currencies.map((cur) => ({ value: cur.code, label: cur.code }))}
          />
          <Text style={[s.hint, { marginTop: space.xs }]}>
            {t('Totals and “Left to spend” are shown in this currency.')}
          </Text>
        </Card>
        <Card padded={false}>
          <ToggleRow
            first
            title={t('Update prices automatically')}
            sub={
              settings.rates_updated_at
                ? t('Last updated {a} · gold uses the world price', { a: formatUpdatedAt(settings.rates_updated_at) })
                : t('Currencies and gold refresh a few times a day')
            }
            value={settings.auto_rates_enabled}
            onChange={handleToggleAutoRates}
          />
          {settings.auto_rates_enabled ? (
            <>
              {otherCurrencies.map((curr) => (
                <Row
                  key={curr.code}
                  title={`1 ${curr.code}`}
                  subtitle={t(curr.name)}
                  trailing={`${Number(curr.exchange_rate_to_base).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${settings.base_currency}`}
                />
              ))}
              <Row
                title={t('Gold, 24K / 21K')}
                subtitle={t('Per gram')}
                trailing={`${settings.gold_24k_price_base.toLocaleString('en-US')} / ${settings.gold_21k_price_base.toLocaleString('en-US')}`}
              />
              <View style={[s.pad, s.rule]}>
                <Button
                  variant="secondary"
                  icon="refresh"
                  label={t('Update now')}
                  loading={ratesBusy}
                  onPress={handleUpdateRatesNow}
                />
              </View>
            </>
          ) : otherCurrencies.length === 0 ? (
            <Row title={t('No other currencies')} subtitle={t('Accounts all use your main currency')} />
          ) : (
            otherCurrencies.map((curr, i) => {
              const currentVal = editingRates[curr.code] ?? String(curr.exchange_rate_to_base);
              return (
                <View key={curr.code} style={[s.fxRow, s.rule]}>
                  <View style={s.fxLeft}>
                    <Text style={s.fxCode} numberOfLines={1}>
                      1 {curr.code}
                    </Text>
                    <Text style={s.fxName} numberOfLines={1}>
                      {t(curr.name)}
                    </Text>
                  </View>
                  <Field
                    style={s.fxField}
                    inputStyle={s.fxInput}
                    keyboardType="decimal-pad"
                    value={currentVal}
                    onChangeText={(txt) => setEditingRates((prev) => ({ ...prev, [curr.code]: txt }))}
                    accessibilityLabel={t('{a} rate in {b}', { a: curr.code, b: settings.base_currency })}
                    selectTextOnFocus
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    label={t('Update')}
                    loading={savingRate === curr.code}
                    onPress={() => handleSaveRate(curr.code, curr.exchange_rate_to_base)}
                    accessibilityLabel={t('Update {a} rate', { a: curr.code })}
                    style={s.fxBtn}
                  />
                </View>
              );
            })
          )}
        </Card>
      </Section>

      <Section title={t('Start over')}>
        <Card padded={false}>
          <Row
            first
            leading={<KindTile kind="due" icon="trash-outline" size={36} />}
            title={t('Clear all data')}
            subtitle={t('Remove all entries in {a} and start fresh', { a: friendlyActiveSpaceName })}
            onPress={handleClearAllData}
          />
        </Card>
      </Section>

      <Sheet visible={!!renamingVault} title={t('Rename space')} onClose={() => setRenamingVault(null)}>
        <Field
          label={t('Space name')}
          value={renameValue}
          onChangeText={setRenameValue}
          autoFocus
        />
        <View style={s.sheetActions}>
          <Button variant="plain" label={t('Cancel')} onPress={() => setRenamingVault(null)} />
          <Button label={t('Save')} onPress={handleRenameVault} />
        </View>
      </Sheet>

      {/* New space */}
      <Sheet visible={showCreateVaultModal} title={t('New space')} onClose={closeCreateVault}>
        <Text style={s.sheetBody}>{t('Keep a separate space for business, family or a side project.')}</Text>
        <Field
          label={t('Space name')}
          value={newVaultName}
          onChangeText={(t) => {
            setNewVaultName(t);
            if (vaultError) setVaultError(null);
          }}
          placeholder={t('Family or Business')}
          autoFocus
        />
        {vaultError ? <Text style={s.error}>{vaultError}</Text> : null}
        <View style={s.sheetActions}>
          <Button variant="plain" label={t('Cancel')} onPress={closeCreateVault} />
          <Button label={t('Create space')} loading={creatingVault} onPress={handleConfirmCreateVault} />
        </View>
      </Sheet>

      {/* Backup */}
      <Sheet visible={showBackupSheet} title={BACKUP_COPY.action} onClose={() => setShowBackupSheet(false)}>
        <Text style={s.sheetBody}>{t('{a} Saves every space.', { a: BACKUP_COPY.detail })}</Text>
        <Field
          label={t('Password (optional)')}
          hint={t('You will need it to restore a locked backup.')}
          secureTextEntry
          value={backupPassphrase}
          onChangeText={setBackupPassphrase}
          placeholder={t('Lock the backup with a password')}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Button
          full
          size="lg"
          icon={locked ? 'lock-closed' : 'cloud-upload-outline'}
          label={locked ? t('Create locked backup') : t('Create backup')}
          loading={exporting}
          onPress={async () => {
            await handleExportBackup();
            setShowBackupSheet(false);
          }}
        />
      </Sheet>

      {/* Pro plans & gift code */}
      <Sheet
        visible={showPaywallModal}
        title={t('Pro membership')}
        onClose={() => {
          setShowPaywallModal(false);
          setCodeError(null);
        }}
      >
        <View style={s.features}>
          {FEATURE_PRIVILEGE_CATALOG.map((rule) => {
            const unlocked = canAccessFeature(rule.key);
            return (
              <View key={rule.key} style={s.feature} accessibilityLabel={`${rule.title}: ${unlocked ? 'included' : 'locked'}`}>
                <Ionicons name={unlocked ? 'checkmark' : 'lock-closed'} size={17} color={unlocked ? c.income : c.ink3} />
                <Text style={[s.featureText, !unlocked && { color: c.ink3 }]} numberOfLines={2}>
                  {rule.title}
                </Text>
              </View>
            );
          })}
        </View>
        <Card padded={false}>
          <ToggleRow
            first
            title={t('All features free')}
            sub={t('Turn off to preview how Pro and gift codes unlock features.')}
            value={entitlements.all_features_free_mode}
            onChange={handleToggleLaunchFreeMode}
          />
        </Card>
        <View style={s.planList}>
          <Row
            first
            title={t('Monthly')}
            subtitle={t('Cancel anytime')}
            trailing="$2.99 / mo"
            onPress={() => handlePurchaseTier('pro_monthly')}
          />
          <Row
            title={t('Yearly')}
            subtitle={t('Save 45% · 7-day free trial')}
            trailing="$19.99 / yr"
            trailingColor={c.tint}
            onPress={() => handlePurchaseTier('pro_annual')}
          />
          <Row
            title={t('Lifetime')}
            subtitle={t('Pay once, keep Pro')}
            trailing="$49.99"
            onPress={() => handlePurchaseTier('pro_lifetime')}
          />
        </View>
        <View style={s.codeRow}>
          <Field
            style={{ flex: 1 }}
            label={t('Gift or promo code')}
            value={vipCodeInput}
            onChangeText={(t) => {
              setVipCodeInput(t);
              if (codeError) setCodeError(null);
            }}
            autoCapitalize="characters"
            autoCorrect={false}
            placeholder={t('PRO-VIP-2026')}
          />
          <Button label={t('Redeem')} variant="secondary" onPress={handleRedeemCode} style={{ minHeight: 48 }} />
        </View>
        {codeError ? <Text style={s.error}>{codeError}</Text> : null}
      </Sheet>

      {/* Backup preview (web, or when sharing is unavailable) */}
      <Sheet visible={!!backupPreviewJson} title={t('Your backup')} onClose={() => setBackupPreviewJson(null)}>
        <Text style={s.sheetBody}>{t('Select all of this text, copy it and keep it somewhere safe. Paste it into Restore to bring it back.')}</Text>
        <ScrollView style={s.codeBox}>
          <Text style={s.codeText} selectable>
            {backupPreviewJson}
          </Text>
        </ScrollView>
        <View style={s.sheetActions}>
          <Button label={t('Done')} onPress={() => setBackupPreviewJson(null)} />
        </View>
      </Sheet>

      {/* Restore */}
      <Sheet visible={showRestoreModal} title={t('Restore backup')} onClose={closeRestore}>
        <Text style={s.sheetBody}>
          {Platform.OS === 'web'
            ? t('Paste your backup below. If you locked it, enter its password too.')
            : t('Choose a backup file or paste its text. If it is locked, enter its password too.')}
        </Text>
        {Platform.OS !== 'web' ? (
          <Button
            variant="secondary"
            icon="document-outline"
            label={pickedBackup ? t('Chosen: {a}', { a: pickedBackup.name }) : t('Choose a backup file')}
            onPress={pickBackupFile}
            full
          />
        ) : null}
        <Field
          label={t('Backup password (if locked)')}
          secureTextEntry
          value={restorePassphrase}
          onChangeText={setRestorePassphrase}
          autoCapitalize="none"
          autoCorrect={false}
        />
        {pickedBackup ? null : (
          <Field
            label={t('Backup text')}
            multiline
            value={restoreInput}
            onChangeText={(t) => {
              setRestoreInput(t);
              if (restoreError) setRestoreError(null);
            }}
            placeholder={t('Paste your backup here')}
            inputStyle={s.multiline}
            autoCapitalize="none"
            autoCorrect={false}
          />
        )}
        {restoreError ? <Text style={s.error}>{restoreError}</Text> : null}
        <View style={s.sheetActions}>
          <Button variant="plain" label={t('Cancel')} onPress={closeRestore} />
          <Button variant="danger" label={t('Restore')} loading={restoring} onPress={handleRestoreBackup} />
        </View>
      </Sheet>
    </Screen>
  );
}

/* ------------------------------------------------------------------ */

function AppSwitch({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  const c = usePalette();
  return (
    <View style={Platform.OS === 'web' ? ({ direction: 'ltr' } as object) : undefined}>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ true: c.tint, false: c.well }}
        thumbColor={Platform.OS === 'android' ? (value ? c.surface : c.surfaceAlt) : undefined}
        ios_backgroundColor={c.well}
        accessibilityLabel={label}
      />
    </View>
  );
}

function ToggleRow({
  title,
  sub,
  value,
  onChange,
  first,
}: {
  title: string;
  sub?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  first?: boolean;
}) {
  const s = useThemedStyles(styles);
  return (
    <View style={[s.toggleRow, !first && s.rule]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.toggleTitle}>{title}</Text>
        {sub ? <Text style={s.toggleSub}>{sub}</Text> : null}
      </View>
      <AppSwitch value={value} onChange={onChange} label={title} />
    </View>
  );
}

function Sheet({
  visible,
  title,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const s = useThemedStyles(styles);
  useHideFabsWhileVisible(visible);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={s.backdrop}>
        <Pressable style={StyleFill} onPress={onClose} accessibilityLabel={t('Close')} />
        <View style={s.sheet}>
          <ScrollView contentContainerStyle={s.sheetInner} keyboardShouldPersistTaps="handled">
            <View style={s.sheetHead}>
              <Text style={s.sheetTitle} accessibilityRole="header" numberOfLines={2}>
                {title}
              </Text>
              <IconButton icon="close" variant="plain" label={t('Close')} onPress={onClose} />
            </View>
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const StyleFill = { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0 };

const styles = (c: Palette) => ({
  content: { maxWidth: 680, gap: space.xl },
  pad: { padding: space.md, gap: space.xs },
  rule: { borderTopWidth: 1, borderTopColor: c.separator },
  label: { ...type.footnote, fontWeight: '600' as const, color: c.ink2 },
  hint: { ...type.caption, color: c.ink3 },
  error: { ...type.footnote, color: c.due },

  toggleRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    minHeight: 64,
  },
  toggleTitle: { ...type.bodyStrong, color: c.ink },
  toggleSub: { ...type.footnote, color: c.ink3, marginTop: 2 },

  features: {
    borderTopWidth: 1,
    borderTopColor: c.separator,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
  },
  feature: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: space.sm,
    minHeight: 34,
    paddingVertical: 4,
  },
  featureText: { ...type.subhead, color: c.ink, flex: 1 },

  fxRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: space.xs,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    minHeight: 64,
  },
  fxLeft: { flex: 1, minWidth: 0 },
  fxCode: { ...type.bodyStrong, ...tabular, color: c.ink },
  fxName: { ...type.footnote, color: c.ink3, marginTop: 2 },
  fxField: { width: 92 },
  fxInput: { ...tabular, textAlign: 'right' as const, minHeight: 44, paddingVertical: 8, paddingHorizontal: 10 },
  fxBtn: { minHeight: 44 },

  backdrop: {
    flex: 1,
    backgroundColor: c.overlay,
    justifyContent: 'center' as const,
    alignItems: 'center' as const,
    padding: space.md,
  },
  sheet: {
    width: '100%' as const,
    maxWidth: 520,
    maxHeight: '90%' as const,
    backgroundColor: c.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: c.separator,
    overflow: 'hidden' as const,
  },
  sheetInner: { padding: space.lg, gap: space.md },
  sheetHead: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    gap: space.sm,
    marginRight: -space.xs,
  },
  sheetTitle: { ...type.title2, color: c.ink, flex: 1 },
  sheetBody: { ...type.subhead, color: c.ink2, lineHeight: 20 },
  sheetActions: { flexDirection: 'row' as const, justifyContent: 'flex-end' as const, gap: space.xs, marginTop: space.xs },
  inlineToggle: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: space.sm, minHeight: 44 },
  inlineToggleText: { ...type.subhead, color: c.ink2, flex: 1 },
  planList: {
    marginHorizontal: -space.lg,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: c.separator,
  },
  codeRow: { flexDirection: 'row' as const, alignItems: 'flex-end' as const, gap: space.xs },
  codeBox: { backgroundColor: c.well, borderRadius: radius.md, padding: space.sm, maxHeight: 360 },
  codeText: { ...type.caption, fontWeight: '400' as const, color: c.ink2, fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }) },
  multiline: { height: 130, textAlignVertical: 'top' as const },
});

function formatUpdatedAt(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay ? t('today {a}', { a: time }) : `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} ${time}`;
}
