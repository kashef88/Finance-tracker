import { Platform } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import * as Notifications from 'expo-notifications';
import { saveAndShareText } from '@/src/services/csvExport';
import {
  getActiveVaultProfile,
  getDatabase,
  getDatabaseForVault,
  getVaultProfiles,
  replaceVaultProfiles,
} from '@/src/db/database';
import { VaultProfile } from '@/src/types/finance';
import { decryptBackup, encryptBackup } from '@/src/services/backupCrypto';
import { getAppSettings, getUpcomingObligations } from '@/src/services/financeService';
import { formatCurrency, formatDateShort, nowISO, todayYMD } from '@/src/utils/format';
import { t } from '@/src/i18n';

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

export async function authenticateWithBiometrics(): Promise<{
  success: boolean;
  error?: string;
}> {
  if (Platform.OS === 'web') {
    return { success: true };
  }
  try {
    const hasHardware = await LocalAuthentication.hasHardwareAsync();
    const isEnrolled = await LocalAuthentication.isEnrolledAsync();

    if (!hasHardware || !isEnrolled) {
      return {
        success: true,
        error: 'Biometrics not enrolled on this device; proceeding unlocked.',
      };
    }

    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: t('Unlock Finance Tracker'),
      fallbackLabel: t('Use passcode'),
      disableDeviceFallback: false,
    });

    return { success: result.success };
  } catch (err: any) {
    return { success: false, error: err?.message || t('Could not unlock') };
  }
}

/**
 * Calls `onUrl` with the link of a reminder the person tapped: the one that
 * launched the app, then any tapped while it runs. Returns an unsubscribe.
 */
export function subscribeToReminderTaps(onUrl: (url: string) => void): () => void {
  if (Platform.OS === 'web') return () => {};
  const open = (response: Notifications.NotificationResponse | null) => {
    const url = response?.notification.request.content.data?.url;
    if (typeof url === 'string') onUrl(url);
  };
  let active = true;
  Notifications.getLastNotificationResponseAsync()
    .then((response) => {
      if (!active || !response) return;
      open(response);
      return Notifications.clearLastNotificationResponseAsync();
    })
    .catch(() => {});
  const sub = Notifications.addNotificationResponseReceivedListener(open);
  return () => {
    active = false;
    sub.remove();
  };
}

export async function syncDueNotifications(): Promise<number> {
  if (Platform.OS === 'web') {
    return 0;
  }

  try {
    const settings = await getAppSettings();
    await Notifications.cancelAllScheduledNotificationsAsync();

    if (!settings.notifications_enabled) {
      return 0;
    }

    const { status } = await Notifications.requestPermissionsAsync();
    if (status !== 'granted') {
      return 0;
    }

    const obligations = await getUpcomingObligations(30);
    let scheduledCount = 0;

    for (const item of obligations) {
      if (item.is_inflow) continue;

      const targetDate = new Date(item.due_date + 'T09:00:00');
      const reminderDate = new Date(
        targetDate.getTime() - settings.reminder_days_before * 24 * 60 * 60 * 1000
      );

      if (reminderDate.getTime() > Date.now()) {
        await Notifications.scheduleNotificationAsync({
          content: {
            title: t('{a} is due {b}', { a: item.title, b: formatDateShort(item.due_date) }),
            body: t('{a} · {b}. Tap to mark it paid.', { a: formatCurrency(item.amount, item.currency_code), b: item.subtitle }),
            // Opening this link shows the bill's "Mark paid" sheet on Home.
            data: { obligationId: item.id, url: `/?pay=${encodeURIComponent(item.id)}` },
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: reminderDate,
          },
        });
        scheduledCount++;
      }
    }

    return scheduledCount;
  } catch {
    return 0;
  }
}

async function dumpSpaceData(db: Awaited<ReturnType<typeof getDatabase>>) {
  const [
    app_settings,
    currencies,
    debit_accounts,
    credit_cards,
    microfinance_providers,
    installment_plans,
    installment_schedules,
    credit_card_statements,
    transactions,
    investments,
    recurring_incomes,
    recurring_bills,
    savings_goals,
    goal_contributions,
  ] = await Promise.all([
    db.getAllAsync('SELECT * FROM app_settings;'),
    db.getAllAsync('SELECT * FROM currencies;'),
    db.getAllAsync('SELECT * FROM debit_accounts;'),
    db.getAllAsync('SELECT * FROM credit_cards;'),
    db.getAllAsync('SELECT * FROM microfinance_providers;'),
    db.getAllAsync('SELECT * FROM installment_plans;'),
    db.getAllAsync('SELECT * FROM installment_schedules;'),
    db.getAllAsync('SELECT * FROM credit_card_statements;'),
    db.getAllAsync('SELECT * FROM transactions;'),
    db.getAllAsync('SELECT * FROM investments;'),
    db.getAllAsync('SELECT * FROM recurring_incomes;'),
    db.getAllAsync('SELECT * FROM recurring_bills;'),
    db.getAllAsync('SELECT * FROM savings_goals;'),
    db.getAllAsync('SELECT * FROM goal_contributions;'),
  ]);
  return {
    app_settings,
    currencies,
    debit_accounts,
    credit_cards,
    microfinance_providers,
    installment_plans,
    installment_schedules,
    credit_card_statements,
    transactions,
    investments,
    recurring_incomes,
    recurring_bills,
    savings_goals,
    goal_contributions,
  };
}

export async function createFullBackupJSON(): Promise<string> {
  const profiles = await getVaultProfiles();
  const active = await getActiveVaultProfile();
  const vaults = [];
  for (const profile of profiles) {
    const db = await getDatabaseForVault(profile);
    vaults.push({ profile, data: await dumpSpaceData(db) });
  }
  const activeDump = vaults.find((v) => v.profile.id === active.id)?.data || vaults[0]?.data;

  const payload = {
    schema_version: 2,
    exported_at: nowISO(),
    // Older restores read `data` as the open space. Keep it so those files still load.
    data: activeDump,
    vaults,
  };

  return JSON.stringify(payload, null, 2);
}

export async function exportBackupFile(passphrase?: string): Promise<{
  shared: boolean;
  jsonPreview: string;
  isEncrypted: boolean;
}> {
  const plainJson = await createFullBackupJSON();
  const isEncrypted = Boolean(passphrase && passphrase.trim().length > 0);
  const finalPayload = isEncrypted
    ? await encryptBackup(plainJson, passphrase!.trim())
    : plainJson;

  if (Platform.OS !== 'web') {
    const suffix = isEncrypted ? 'encrypted.vault.json' : 'backup.json';
    const result = await saveAndShareText(
      `finance_${todayYMD()}_${suffix}`,
      finalPayload,
      'application/json',
      isEncrypted ? t('Save locked backup to iCloud Drive') : t('Save Finance Tracker backup')
    );
    if (result === 'shared') return { shared: true, jsonPreview: finalPayload, isEncrypted };
  }

  return { shared: false, jsonPreview: finalPayload, isEncrypted };
}

/**
 * Inserts backup rows into a table, using only columns the table has today so
 * older or newer backups still load.
 */
async function restoreRows(
  db: Awaited<ReturnType<typeof getDatabase>>,
  table: string,
  rows: Record<string, unknown>[] | undefined
): Promise<void> {
  if (!rows?.length) return;
  const cols = (await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table});`)).map((c) => c.name);
  for (const row of rows) {
    const keys = cols.filter((c) => row[c] !== undefined);
    if (!keys.length) continue;
    await db.runAsync(
      `INSERT OR REPLACE INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')});`,
      keys.map((k) => row[k] as any)
    );
  }
}

export async function restoreFromBackupJSON(
  rawJson: string,
  passphrase?: string
): Promise<void> {
  let firstParse: any;
  try {
    firstParse = JSON.parse(rawJson);
  } catch {
    throw new Error(t('This doesn’t look like a backup file. Paste the whole file contents.'));
  }
  const decryptedJson = firstParse?.vault_encrypted
    ? await decryptBackup(rawJson, (passphrase || '').trim())
    : rawJson;

  const parsed = JSON.parse(decryptedJson);
  if (!parsed || (!parsed.data && !parsed.vaults?.length)) {
    throw new Error(t('This doesn’t look like a backup file. Paste the whole file contents.'));
  }

  if (Array.isArray(parsed.vaults) && parsed.vaults.length) {
    const current = await getActiveVaultProfile();
    const profiles: VaultProfile[] = parsed.vaults
      .map((v: { profile?: VaultProfile }) => v.profile)
      .filter((p: VaultProfile | undefined): p is VaultProfile => Boolean(p?.id && p?.db_filename));
    if (!profiles.length) {
      throw new Error(t('This doesn’t look like a backup file. Paste the whole file contents.'));
    }
    await replaceVaultProfiles(profiles, current.id);
    for (const entry of parsed.vaults) {
      if (!entry?.profile?.db_filename || !entry.data) continue;
      const vaultDb = await getDatabaseForVault(entry.profile);
      await restoreSpaceInto(vaultDb, entry.data);
    }
    return;
  }

  const db = await getDatabase();
  const d = parsed.data;

  await restoreSpaceInto(db, d);
}

async function restoreSpaceInto(
  db: Awaited<ReturnType<typeof getDatabase>>,
  d: any
): Promise<void> {
  // All or nothing: if any row fails, the current data is kept as it was.
  await db.withTransactionAsync(async () => {
    await db.execAsync(`
      DELETE FROM transactions;
      DELETE FROM installment_schedules;
      DELETE FROM installment_plans;
      DELETE FROM credit_card_statements;
      DELETE FROM credit_cards;
      DELETE FROM microfinance_providers;
      DELETE FROM debit_accounts;
      DELETE FROM investments;
      DELETE FROM recurring_incomes;
      DELETE FROM recurring_bills;
      DELETE FROM goal_contributions;
      DELETE FROM savings_goals;
    `);

    for (const row of d.debit_accounts || []) {
      await db.runAsync(
        `INSERT OR REPLACE INTO debit_accounts (id, name, bank_name, account_type, currency_code, current_balance, color, icon, created_at, updated_at, deleted_at, sync_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          row.id,
          row.name,
          row.bank_name,
          row.account_type,
          row.currency_code,
          row.current_balance,
          row.color,
          row.icon || 'wallet',
          row.created_at,
          row.updated_at,
          row.deleted_at || null,
          'pending',
        ]
      );
    }

    for (const row of d.credit_cards || []) {
      await db.runAsync(
        `INSERT OR REPLACE INTO credit_cards (id, name, bank_name, last_four, credit_limit, statement_day, due_day, currency_code, current_statement_balance, unbilled_balance, installment_balance, color, created_at, updated_at, deleted_at, sync_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          row.id,
          row.name,
          row.bank_name,
          row.last_four,
          row.credit_limit,
          row.statement_day,
          row.due_day,
          row.currency_code,
          row.current_statement_balance,
          row.unbilled_balance,
          row.installment_balance || 0,
          row.color,
          row.created_at,
          row.updated_at,
          row.deleted_at || null,
          'pending',
        ]
      );
    }

    for (const row of d.microfinance_providers || []) {
      await db.runAsync(
        `INSERT OR REPLACE INTO microfinance_providers (id, name, total_limit, currency_code, default_payment_account_type, default_payment_account_id, color, created_at, updated_at, deleted_at, sync_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          row.id,
          row.name,
          row.total_limit,
          row.currency_code,
          row.default_payment_account_type,
          row.default_payment_account_id,
          row.color,
          row.created_at,
          row.updated_at,
          row.deleted_at || null,
          'pending',
        ]
      );
    }

    for (const row of d.installment_plans || []) {
      await db.runAsync(
        `INSERT OR REPLACE INTO installment_plans (
          id, title, merchant_or_lender, source_type, credit_card_id, microfinance_provider_id, linked_investment_id,
          currency_code, purchase_price, down_payment, total_principal, admin_fees, total_interest,
          interest_rate_annual, fee_rate, cashback_discount,
          tenure_months, start_date, day_of_month_due, default_payment_source_type, default_payment_source_id, status,
          created_at, updated_at, deleted_at, sync_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          row.id,
          row.title,
          row.merchant_or_lender,
          row.source_type,
          row.credit_card_id,
          row.microfinance_provider_id,
          row.linked_investment_id,
          row.currency_code,
          row.purchase_price,
          row.down_payment,
          row.total_principal,
          row.admin_fees,
          row.total_interest,
          row.interest_rate_annual || 0,
          row.fee_rate || 0,
          row.cashback_discount,
          row.tenure_months,
          row.start_date,
          row.day_of_month_due,
          row.default_payment_source_type,
          row.default_payment_source_id,
          row.status,
          row.created_at,
          row.updated_at,
          row.deleted_at || null,
          'pending',
        ]
      );
    }

    for (const row of d.installment_schedules || []) {
      await db.runAsync(
        `INSERT OR REPLACE INTO installment_schedules (
          id, plan_id, installment_number, due_date, principal_amount, interest_amount, fee_amount, total_amount,
          status, paid_at, transaction_id, created_at, updated_at, deleted_at, sync_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          row.id,
          row.plan_id,
          row.installment_number,
          row.due_date,
          row.principal_amount,
          row.interest_amount,
          row.fee_amount,
          row.total_amount,
          row.status,
          row.paid_at,
          row.transaction_id,
          row.created_at,
          row.updated_at,
          row.deleted_at || null,
          'pending',
        ]
      );
    }

    for (const row of d.investments || []) {
      await db.runAsync(
        `INSERT OR REPLACE INTO investments (
          id, name, asset_type, currency_code, principal_cost, current_valuation, metadata_json,
          created_at, updated_at, deleted_at, sync_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          row.id,
          row.name,
          row.asset_type,
          row.currency_code,
          row.principal_cost,
          row.current_valuation,
          row.metadata_json,
          row.created_at,
          row.updated_at,
          row.deleted_at || null,
          'pending',
        ]
      );
    }

    for (const row of d.recurring_incomes || []) {
      await db.runAsync(
        `INSERT OR REPLACE INTO recurring_incomes (
          id, title, source_category, amount, currency_code, day_of_month, target_debit_account_id, is_active,
          created_at, updated_at, deleted_at, sync_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          row.id,
          row.title,
          row.source_category,
          row.amount,
          row.currency_code,
          row.day_of_month,
          row.target_debit_account_id,
          row.is_active,
          row.created_at,
          row.updated_at,
          row.deleted_at || null,
          'pending',
        ]
      );
    }

    // Entries, card statements, settings and rates were backed up but never put back.
    await restoreRows(db, 'credit_card_statements', d.credit_card_statements);
    await restoreRows(db, 'transactions', d.transactions);
    await restoreRows(db, 'recurring_bills', d.recurring_bills);
    await restoreRows(db, 'savings_goals', d.savings_goals);
    await restoreRows(db, 'goal_contributions', d.goal_contributions);
    if (d.currencies?.length) await db.runAsync('UPDATE currencies SET is_base = 0;'); // keep one main currency
    await restoreRows(db, 'currencies', d.currencies);
    await restoreRows(db, 'app_settings', d.app_settings);
  });
}
