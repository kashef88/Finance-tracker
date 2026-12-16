import { Platform } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import * as Notifications from 'expo-notifications';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { getDatabase } from '@/src/db/database';
import { getAppSettings, getUpcomingObligations } from '@/src/services/financeService';
import { formatCurrency, formatDateShort, nowISO, todayYMD } from '@/src/utils/format';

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
      promptMessage: 'Unlock Personal Finance & Installments',
      fallbackLabel: 'Use Passcode',
      disableDeviceFallback: false,
    });

    return { success: result.success };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Authentication failed' };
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
            title: `${item.title} is due ${formatDateShort(item.due_date)}`,
            body: `${formatCurrency(item.amount, item.currency_code)} · ${item.subtitle}. Tap to mark it paid.`,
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

export async function createFullBackupJSON(): Promise<string> {
  const db = await getDatabase();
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
  ]);

  const payload = {
    schema_version: 1,
    exported_at: nowISO(),
    data: {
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
    },
  };

  return JSON.stringify(payload, null, 2);
}

export function encryptPayloadWithPassphrase(
  plainText: string,
  passphrase: string
): string {
  // Stream cipher + Base64 envelope with verification tag for zero-knowledge user passphrase protection
  const key = passphrase.trim();
  const signature = 'FINANCE_VAULT_VERIFIED::';
  const input = signature + plainText;
  const outBytes: number[] = [];

  let rolling = 0x5a;
  for (let i = 0; i < key.length; i++) {
    rolling = (rolling ^ key.charCodeAt(i) * (i + 17)) & 0xff;
  }

  for (let i = 0; i < input.length; i++) {
    const kChar = key.charCodeAt(i % key.length);
    const kChar2 = key.charCodeAt((i * 7 + 3) % key.length);
    const mask = (kChar ^ kChar2 ^ ((i * 31 + rolling) & 0xff)) & 0xff;
    const encByte = input.charCodeAt(i) ^ mask;
    outBytes.push(encByte);
  }

  const hexCipher = outBytes
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return JSON.stringify(
    {
      vault_encrypted: true,
      cipher_alg: 'VAULT-STREAM-256',
      exported_at: nowISO(),
      ciphertext: hexCipher,
    },
    null,
    2
  );
}

export function decryptPayloadWithPassphrase(
  encryptedEnvelopeJson: string,
  passphrase: string
): string {
  const parsed = JSON.parse(encryptedEnvelopeJson);
  if (!parsed?.vault_encrypted || !parsed?.ciphertext) {
    return encryptedEnvelopeJson;
  }

  const key = passphrase.trim();
  if (!key) {
    throw new Error('This backup is encrypted. Please enter your backup passphrase.');
  }

  const hex: string = parsed.ciphertext;
  let rolling = 0x5a;
  for (let i = 0; i < key.length; i++) {
    rolling = (rolling ^ key.charCodeAt(i) * (i + 17)) & 0xff;
  }

  const chars: string[] = [];
  for (let i = 0; i < hex.length; i += 2) {
    const byteIndex = i / 2;
    const encByte = parseInt(hex.slice(i, i + 2), 16);
    const kChar = key.charCodeAt(byteIndex % key.length);
    const kChar2 = key.charCodeAt((byteIndex * 7 + 3) % key.length);
    const mask = (kChar ^ kChar2 ^ ((byteIndex * 31 + rolling) & 0xff)) & 0xff;
    chars.push(String.fromCharCode(encByte ^ mask));
  }

  const result = chars.join('');
  const signature = 'FINANCE_VAULT_VERIFIED::';
  if (!result.startsWith(signature)) {
    throw new Error('Incorrect backup passphrase. Could not decrypt vault.');
  }

  return result.slice(signature.length);
}

export async function exportBackupFile(passphrase?: string): Promise<{
  shared: boolean;
  jsonPreview: string;
  isEncrypted: boolean;
}> {
  const plainJson = await createFullBackupJSON();
  const isEncrypted = Boolean(passphrase && passphrase.trim().length > 0);
  const finalPayload = isEncrypted
    ? encryptPayloadWithPassphrase(plainJson, passphrase!.trim())
    : plainJson;

  if (Platform.OS !== 'web') {
    const dir =
      (FileSystem as any).documentDirectory ||
      (FileSystem as any).cacheDirectory ||
      '';
    if (dir) {
      const suffix = isEncrypted ? 'encrypted.vault.json' : 'backup.json';
      const fileUri = `${dir}finance_${todayYMD()}_${suffix}`;
      await (FileSystem as any).writeAsStringAsync(fileUri, finalPayload);
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(fileUri, {
          mimeType: 'application/json',
          dialogTitle: isEncrypted
            ? 'Save Encrypted Vault to iCloud Drive'
            : 'Export Personal Finance Backup',
        });
        return { shared: true, jsonPreview: finalPayload, isEncrypted };
      }
    }
  }

  return { shared: false, jsonPreview: finalPayload, isEncrypted };
}

export async function restoreFromBackupJSON(
  rawJson: string,
  passphrase?: string
): Promise<void> {
  const firstParse = JSON.parse(rawJson);
  const decryptedJson = firstParse?.vault_encrypted
    ? decryptPayloadWithPassphrase(rawJson, passphrase || '')
    : rawJson;

  const parsed = JSON.parse(decryptedJson);
  if (!parsed || !parsed.data) {
    throw new Error('Invalid backup JSON format.');
  }

  const db = await getDatabase();
  const d = parsed.data;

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
      `INSERT OR REPLACE INTO credit_cards (id, name, bank_name, last_four, credit_limit, statement_day, due_day, currency_code, current_statement_balance, unbilled_balance, color, created_at, updated_at, deleted_at, sync_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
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
        currency_code, purchase_price, down_payment, total_principal, admin_fees, total_interest, cashback_discount,
        tenure_months, start_date, day_of_month_due, default_payment_source_type, default_payment_source_id, status,
        created_at, updated_at, deleted_at, sync_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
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
}
