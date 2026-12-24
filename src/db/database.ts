import { Platform } from 'react-native';
import * as SQLite from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';
import { VaultProfile } from '@/src/types/finance';
import { generateUUID, nowISO } from '@/src/utils/format';

const VAULT_REGISTRY_KEY = 'finance_vault_profiles_v1';
const ACTIVE_VAULT_ID_KEY = 'finance_active_vault_id_v1';

const DEFAULT_VAULT: VaultProfile = {
  id: 'default-personal-vault',
  name: 'Personal Vault',
  db_filename: 'finance_tracker_v1.db',
  icon: 'shield-checkmark',
  color: '#0A84FF',
  created_at: '2026-01-01T00:00:00.000Z',
  is_default: true,
};

let dbInstances: Record<string, SQLite.SQLiteDatabase> = {};
let activeVaultCache: VaultProfile | null = null;

async function readSecureKey(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    try {
      return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    } catch {
      return null;
    }
  }
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

async function writeSecureKey(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
    } catch {}
    return;
  }
  try {
    await SecureStore.setItemAsync(key, value);
  } catch {}
}

export async function getVaultProfiles(): Promise<VaultProfile[]> {
  const raw = await readSecureKey(VAULT_REGISTRY_KEY);
  if (!raw) {
    const initial = [DEFAULT_VAULT];
    await writeSecureKey(VAULT_REGISTRY_KEY, JSON.stringify(initial));
    return initial;
  }
  try {
    const parsed = JSON.parse(raw) as VaultProfile[];
    return parsed.length > 0 ? parsed : [DEFAULT_VAULT];
  } catch {
    return [DEFAULT_VAULT];
  }
}

export async function getActiveVaultProfile(): Promise<VaultProfile> {
  if (activeVaultCache) return activeVaultCache;
  const profiles = await getVaultProfiles();
  const activeId = await readSecureKey(ACTIVE_VAULT_ID_KEY);
  const found = profiles.find((p) => p.id === activeId) || profiles[0] || DEFAULT_VAULT;
  activeVaultCache = found;
  return found;
}

export async function switchActiveVault(vaultId: string): Promise<VaultProfile> {
  const profiles = await getVaultProfiles();
  const target = profiles.find((p) => p.id === vaultId);
  if (!target) {
    throw new Error('Vault profile not found');
  }
  await writeSecureKey(ACTIVE_VAULT_ID_KEY, target.id);
  activeVaultCache = target;
  // Ensure target SQLite file is opened and initialized
  await getDatabase();
  return target;
}

export async function renameVaultProfile(vaultId: string, name: string): Promise<VaultProfile> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Enter a name for this space.');
  const profiles = await getVaultProfiles();
  const target = profiles.find((p) => p.id === vaultId);
  if (!target) throw new Error('Space not found');
  const updated = profiles.map((p) => (p.id === vaultId ? { ...p, name: trimmed } : p));
  await writeSecureKey(VAULT_REGISTRY_KEY, JSON.stringify(updated));
  const next = updated.find((p) => p.id === vaultId)!;
  if (activeVaultCache?.id === vaultId) activeVaultCache = next;
  return next;
}

/**
 * Removes a space and its stored data. The last remaining space cannot be
 * deleted. If the open space is removed, another space is opened.
 */
export async function deleteVaultProfile(vaultId: string): Promise<VaultProfile> {
  const profiles = await getVaultProfiles();
  if (profiles.length <= 1) throw new Error('Keep at least one space.');
  const target = profiles.find((p) => p.id === vaultId);
  if (!target) throw new Error('Space not found');

  const remaining = profiles.filter((p) => p.id !== vaultId);
  await writeSecureKey(VAULT_REGISTRY_KEY, JSON.stringify(remaining));

  const cached = dbInstances[target.db_filename];
  if (cached) {
    try {
      await cached.closeAsync();
    } catch {}
    delete dbInstances[target.db_filename];
  }
  try {
    await SQLite.deleteDatabaseAsync(target.db_filename);
  } catch {}

  const activeId = await readSecureKey(ACTIVE_VAULT_ID_KEY);
  if (activeId === vaultId || activeVaultCache?.id === vaultId) {
    activeVaultCache = null;
    return switchActiveVault(remaining[0].id);
  }
  return getActiveVaultProfile();
}

/** Replaces the space list after a backup of every space is restored. */
export async function replaceVaultProfiles(profiles: VaultProfile[], activeId?: string): Promise<void> {
  const next = profiles.length > 0 ? profiles : [DEFAULT_VAULT];
  await writeSecureKey(VAULT_REGISTRY_KEY, JSON.stringify(next));
  const want = next.find((p) => p.id === activeId) || next[0];
  await writeSecureKey(ACTIVE_VAULT_ID_KEY, want.id);
  activeVaultCache = want;
}

export async function createNewVaultProfile(input: {
  name: string;
  color?: string;
  icon?: string;
}): Promise<VaultProfile> {
  const profiles = await getVaultProfiles();
  const id = generateUUID();
  const slug = input.name
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '_')
    .slice(0, 18);
  const dbFilename = `finance_vault_${slug}_${id.slice(0, 6)}.db`;

  const newVault: VaultProfile = {
    id,
    name: input.name.trim(),
    db_filename: dbFilename,
    icon: input.icon || 'briefcase',
    color: input.color || '#30D158',
    created_at: nowISO(),
    is_default: false,
  };

  const updated = [...profiles, newVault];
  await writeSecureKey(VAULT_REGISTRY_KEY, JSON.stringify(updated));

  await switchActiveVault(newVault.id);

  return newVault;
}

export async function clearAllVaultData(): Promise<void> {
  const db = await getDatabase();
  await clearFinancialTables(db);
}

async function clearFinancialTables(db: SQLite.SQLiteDatabase): Promise<void> {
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
}

export async function getDatabaseForVault(vault: VaultProfile): Promise<SQLite.SQLiteDatabase> {
  const filename = vault.db_filename;

  if (dbInstances[filename]) {
    return dbInstances[filename];
  }

  // Many callers ask for the database in parallel on first load. Share one
  // open + schema-init promise per file so the file is only opened once.
  if (!dbOpening[filename]) {
    dbOpening[filename] = (async () => {
      const db = await SQLite.openDatabaseAsync(filename);
      await initializeSchema(db);
      dbInstances[filename] = db;
      return db;
    })().finally(() => {
      delete dbOpening[filename];
    });
  }
  return dbOpening[filename];
}

export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  return getDatabaseForVault(await getActiveVaultProfile());
}

const dbOpening: Record<string, Promise<SQLite.SQLiteDatabase>> = {};

async function initializeSchema(db: SQLite.SQLiteDatabase): Promise<void> {
  if (Platform.OS !== 'web') {
    await db.execAsync('PRAGMA journal_mode = WAL;');
    await db.execAsync('PRAGMA foreign_keys = ON;');
  }

  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS currencies (
      code TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      symbol TEXT NOT NULL,
      exchange_rate_to_base REAL NOT NULL DEFAULT 1,
      is_base INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS debit_accounts (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      bank_name TEXT NOT NULL,
      account_type TEXT NOT NULL,
      currency_code TEXT NOT NULL DEFAULT 'EGP',
      current_balance REAL NOT NULL DEFAULT 0,
      color TEXT NOT NULL DEFAULT '#0A84FF',
      icon TEXT NOT NULL DEFAULT 'wallet',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT,
      sync_status TEXT NOT NULL DEFAULT 'pending'
    );

    CREATE TABLE IF NOT EXISTS credit_cards (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      bank_name TEXT NOT NULL,
      last_four TEXT NOT NULL DEFAULT '0000',
      credit_limit REAL NOT NULL DEFAULT 0,
      statement_day INTEGER NOT NULL DEFAULT 25,
      due_day INTEGER NOT NULL DEFAULT 15,
      currency_code TEXT NOT NULL DEFAULT 'EGP',
      current_statement_balance REAL NOT NULL DEFAULT 0,
      unbilled_balance REAL NOT NULL DEFAULT 0,
      installment_balance REAL NOT NULL DEFAULT 0,
      color TEXT NOT NULL DEFAULT '#5E5CE6',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT,
      sync_status TEXT NOT NULL DEFAULT 'pending'
    );

    CREATE TABLE IF NOT EXISTS microfinance_providers (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      total_limit REAL NOT NULL DEFAULT 0,
      currency_code TEXT NOT NULL DEFAULT 'EGP',
      default_payment_account_type TEXT NOT NULL DEFAULT 'debit',
      default_payment_account_id TEXT,
      color TEXT NOT NULL DEFAULT '#FF9F0A',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT,
      sync_status TEXT NOT NULL DEFAULT 'pending'
    );

    CREATE TABLE IF NOT EXISTS installment_plans (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      merchant_or_lender TEXT NOT NULL,
      source_type TEXT NOT NULL,
      credit_card_id TEXT,
      microfinance_provider_id TEXT,
      linked_investment_id TEXT,
      currency_code TEXT NOT NULL DEFAULT 'EGP',
      purchase_price REAL NOT NULL DEFAULT 0,
      down_payment REAL NOT NULL DEFAULT 0,
      total_principal REAL NOT NULL DEFAULT 0,
      admin_fees REAL NOT NULL DEFAULT 0,
      total_interest REAL NOT NULL DEFAULT 0,
      interest_rate_annual REAL NOT NULL DEFAULT 0,
      fee_rate REAL NOT NULL DEFAULT 0,
      cashback_discount REAL NOT NULL DEFAULT 0,
      tenure_months INTEGER NOT NULL DEFAULT 12,
      start_date TEXT NOT NULL,
      day_of_month_due INTEGER NOT NULL DEFAULT 1,
      default_payment_source_type TEXT NOT NULL DEFAULT 'debit',
      default_payment_source_id TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT,
      sync_status TEXT NOT NULL DEFAULT 'pending'
    );

    CREATE TABLE IF NOT EXISTS installment_schedules (
      id TEXT PRIMARY KEY NOT NULL,
      plan_id TEXT NOT NULL,
      installment_number INTEGER NOT NULL,
      due_date TEXT NOT NULL,
      principal_amount REAL NOT NULL DEFAULT 0,
      interest_amount REAL NOT NULL DEFAULT 0,
      fee_amount REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'upcoming',
      paid_at TEXT,
      transaction_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT,
      sync_status TEXT NOT NULL DEFAULT 'pending'
    );

    CREATE TABLE IF NOT EXISTS credit_card_statements (
      id TEXT PRIMARY KEY NOT NULL,
      credit_card_id TEXT NOT NULL,
      cycle_month TEXT NOT NULL,
      cycle_end_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      total_spends REAL NOT NULL DEFAULT 0,
      total_installments REAL NOT NULL DEFAULT 0,
      total_amount_due REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT,
      sync_status TEXT NOT NULL DEFAULT 'pending'
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      type TEXT NOT NULL,
      amount REAL NOT NULL,
      currency_code TEXT NOT NULL DEFAULT 'EGP',
      exchange_rate REAL NOT NULL DEFAULT 1,
      category TEXT NOT NULL,
      date TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      from_account_type TEXT,
      from_account_id TEXT,
      to_account_type TEXT,
      to_account_id TEXT,
      installment_schedule_id TEXT,
      statement_id TEXT,
      investment_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT,
      sync_status TEXT NOT NULL DEFAULT 'pending'
    );

    CREATE TABLE IF NOT EXISTS investments (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      asset_type TEXT NOT NULL,
      currency_code TEXT NOT NULL DEFAULT 'EGP',
      principal_cost REAL NOT NULL DEFAULT 0,
      current_valuation REAL NOT NULL DEFAULT 0,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT,
      sync_status TEXT NOT NULL DEFAULT 'pending'
    );

    CREATE TABLE IF NOT EXISTS recurring_bills (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Bills & Utilities',
      amount REAL NOT NULL DEFAULT 0,
      currency_code TEXT NOT NULL DEFAULT 'EGP',
      day_of_month INTEGER NOT NULL DEFAULT 1,
      next_due_date TEXT NOT NULL,
      default_payment_source_type TEXT NOT NULL DEFAULT 'debit',
      default_payment_source_id TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT,
      sync_status TEXT NOT NULL DEFAULT 'pending'
    );

    CREATE TABLE IF NOT EXISTS savings_goals (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      target_amount REAL NOT NULL DEFAULT 0,
      currency_code TEXT NOT NULL DEFAULT 'EGP',
      target_date TEXT,
      icon TEXT NOT NULL DEFAULT 'flag',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT,
      sync_status TEXT NOT NULL DEFAULT 'pending'
    );

    CREATE TABLE IF NOT EXISTS goal_contributions (
      id TEXT PRIMARY KEY NOT NULL,
      goal_id TEXT NOT NULL,
      amount REAL NOT NULL,
      date TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT,
      sync_status TEXT NOT NULL DEFAULT 'pending'
    );

    CREATE TABLE IF NOT EXISTS recurring_incomes (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      source_category TEXT NOT NULL DEFAULT 'salary',
      amount REAL NOT NULL DEFAULT 0,
      currency_code TEXT NOT NULL DEFAULT 'EGP',
      day_of_month INTEGER NOT NULL DEFAULT 1,
      target_debit_account_id TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT,
      sync_status TEXT NOT NULL DEFAULT 'pending'
    );
  `);

  const txCols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(transactions);');
  if (!txCols.some((c) => c.name === 'to_amount')) {
    await db.execAsync('ALTER TABLE transactions ADD COLUMN to_amount REAL;');
  }
  if (!txCols.some((c) => c.name === 'unbilled_amount')) {
    await db.execAsync('ALTER TABLE transactions ADD COLUMN unbilled_amount REAL;');
  }

  const cardCols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(credit_cards);');
  if (!cardCols.some((c) => c.name === 'installment_balance')) {
    await db.execAsync('ALTER TABLE credit_cards ADD COLUMN installment_balance REAL NOT NULL DEFAULT 0;');
  }

  const planCols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(installment_plans);');
  if (!planCols.some((c) => c.name === 'interest_rate_annual')) {
    await db.execAsync('ALTER TABLE installment_plans ADD COLUMN interest_rate_annual REAL NOT NULL DEFAULT 0;');
    await db.execAsync(`
      UPDATE installment_plans
      SET interest_rate_annual = CASE
        WHEN total_principal > 0 AND tenure_months > 0
        THEN total_interest * 1200.0 / (total_principal * tenure_months)
        ELSE 0
      END;
    `);
  }
  if (!planCols.some((c) => c.name === 'fee_rate')) {
    await db.execAsync('ALTER TABLE installment_plans ADD COLUMN fee_rate REAL NOT NULL DEFAULT 0;');
    await db.execAsync(`
      UPDATE installment_plans
      SET fee_rate = CASE
        WHEN total_principal > 0 THEN admin_fees * 100.0 / total_principal
        ELSE 0
      END;
    `);
  }

  const existingCurrency = await db.getFirstAsync<{ count: number }>(
    'SELECT COUNT(*) as count FROM currencies;'
  );

  if (!existingCurrency || existingCurrency.count === 0) {
    await seedInitialData(db);
  } else {
    const clearedFlag = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_settings WHERE key = 'sample_data_cleared_v1';"
    );
    if (!clearedFlag) {
      await clearFinancialTables(db);
      await db.runAsync(
        `INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('sample_data_cleared_v1', 'true', ?);`,
        [nowISO()]
      );
    }
  }
}

async function seedInitialData(db: SQLite.SQLiteDatabase): Promise<void> {
  const ts = nowISO();

  // Default Settings
  await db.runAsync(
    `INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES
      ('base_currency', 'EGP', ?),
      ('biometric_lock_enabled', 'false', ?),
      ('notifications_enabled', 'true', ?),
      ('reminder_days_before', '3', ?),
      ('gold_24k_price_base', '4280', ?),
      ('gold_21k_price_base', '3745', ?),
      ('sample_data_cleared_v1', 'true', ?);`,
    [ts, ts, ts, ts, ts, ts, ts]
  );

  // Default Currencies
  await db.runAsync(
    `INSERT OR REPLACE INTO currencies (code, name, symbol, exchange_rate_to_base, is_base, updated_at) VALUES
      ('EGP', 'Egyptian Pound', 'EGP', 1.0, 1, ?),
      ('USD', 'US Dollar', '$', 49.5, 0, ?),
      ('EUR', 'Euro', '€', 53.2, 0, ?),
      ('SAR', 'Saudi Riyal', 'SAR', 13.2, 0, ?),
      ('AED', 'UAE Dirham', 'AED', 13.48, 0, ?);`,
    [ts, ts, ts, ts, ts]
  );
}
