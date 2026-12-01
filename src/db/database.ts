import { Platform } from 'react-native';
import * as SQLite from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';
import { VaultProfile } from '@/src/types/finance';
import { addMonthsYMD, generateUUID, nowISO, todayYMD } from '@/src/utils/format';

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
let shouldSeedEmptyOnCreate = false;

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

export async function createNewVaultProfile(input: {
  name: string;
  color?: string;
  icon?: string;
  seedWithSampleData?: boolean;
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

  shouldSeedEmptyOnCreate = !input.seedWithSampleData;
  await switchActiveVault(newVault.id);
  shouldSeedEmptyOnCreate = false;

  return newVault;
}

export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  const activeVault = await getActiveVaultProfile();
  const filename = activeVault.db_filename;

  if (dbInstances[filename]) {
    return dbInstances[filename];
  }

  // Many callers ask for the database in parallel on first load. Share one
  // open + schema-init promise per file so the file is only opened once.
  if (!dbOpening[filename]) {
    dbOpening[filename] = (async () => {
      const db = await SQLite.openDatabaseAsync(filename);
      await initializeSchema(db, shouldSeedEmptyOnCreate);
      dbInstances[filename] = db;
      return db;
    })().finally(() => {
      delete dbOpening[filename];
    });
  }
  return dbOpening[filename];
}

const dbOpening: Record<string, Promise<SQLite.SQLiteDatabase>> = {};

async function initializeSchema(
  db: SQLite.SQLiteDatabase,
  seedMinimalOnly = false
): Promise<void> {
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

  const existingCurrency = await db.getFirstAsync<{ count: number }>(
    'SELECT COUNT(*) as count FROM currencies;'
  );

  if (!existingCurrency || existingCurrency.count === 0) {
    await seedInitialData(db, seedMinimalOnly);
  }
}

async function seedInitialData(
  db: SQLite.SQLiteDatabase,
  seedMinimalOnly = false
): Promise<void> {
  const ts = nowISO();
  const today = todayYMD();

  // Default Settings
  await db.runAsync(
    `INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES
      ('base_currency', 'EGP', ?),
      ('biometric_lock_enabled', 'false', ?),
      ('notifications_enabled', 'true', ?),
      ('reminder_days_before', '3', ?),
      ('gold_24k_price_base', '4280', ?),
      ('gold_21k_price_base', '3745', ?);`,
    [ts, ts, ts, ts, ts, ts]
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

  if (seedMinimalOnly) {
    return;
  }

  // Sample Debit Accounts
  const cibDebitId = generateUUID();
  const nbeSavingsId = generateUUID();
  const usdAccountId = generateUUID();

  await db.runAsync(
    `INSERT INTO debit_accounts (id, name, bank_name, account_type, currency_code, current_balance, color, icon, created_at, updated_at, sync_status)
     VALUES
      (?, 'Primary Payroll Account', 'CIB', 'checking', 'EGP', 68500, '#0A84FF', 'building', ?, ?, 'pending'),
      (?, 'High-Yield Savings & InstaPay', 'NBE', 'savings', 'EGP', 42000, '#30D158', 'wallet', ?, ?, 'pending'),
      (?, 'USD Foreign Account', 'QNB', 'savings', 'USD', 1500, '#BF5AF2', 'globe', ?, ?, 'pending');`,
    [cibDebitId, ts, ts, nbeSavingsId, ts, ts, usdAccountId, ts, ts]
  );

  // Sample Recurring Incomes
  await db.runAsync(
    `INSERT INTO recurring_incomes (id, title, source_category, amount, currency_code, day_of_month, target_debit_account_id, is_active, created_at, updated_at, sync_status)
     VALUES
      (?, 'Monthly Net Salary', 'salary', 55000, 'EGP', 28, ?, 1, ?, ?, 'pending'),
      (?, 'NBE 27% CD Monthly Yield', 'cd_yield', 6750, 'EGP', 5, ?, 1, ?, ?, 'pending');`,
    [generateUUID(), cibDebitId, ts, ts, generateUUID(), nbeSavingsId, ts, ts]
  );

  // Sample Credit Cards
  const cibCardId = generateUUID();
  const hsbcCardId = generateUUID();

  await db.runAsync(
    `INSERT INTO credit_cards (id, name, bank_name, last_four, credit_limit, statement_day, due_day, currency_code, current_statement_balance, unbilled_balance, color, created_at, updated_at, sync_status)
     VALUES
      (?, 'CIB Titanium Rewards', 'CIB', '4821', 120000, 25, 15, 'EGP', 9250, 3400, '#5E5CE6', ?, ?, 'pending'),
      (?, 'HSBC Cashback Platinum', 'HSBC', '9104', 80000, 1, 22, 'EGP', 4100, 1250, '#FF375F', ?, ?, 'pending');`,
    [cibCardId, ts, ts, hsbcCardId, ts, ts]
  );

  // Sample Microfinance Providers
  const valuId = generateUUID();
  const symplId = generateUUID();
  const souhoolaId = generateUUID();

  await db.runAsync(
    `INSERT INTO microfinance_providers (id, name, total_limit, currency_code, default_payment_account_type, default_payment_account_id, color, created_at, updated_at, sync_status)
     VALUES
      (?, 'ValU', 90000, 'EGP', 'debit', ?, '#00C7BE', ?, ?, 'pending'),
      (?, 'Sympl', 45000, 'EGP', 'credit_card', ?, '#FF2D55', ?, ?, 'pending'),
      (?, 'Souhoola', 60000, 'EGP', 'debit', ?, '#FF9F0A', ?, ?, 'pending');`,
    [valuId, cibDebitId, ts, ts, symplId, cibCardId, ts, ts, souhoolaId, cibDebitId, ts, ts]
  );

  // Sample Installment Plan 1: Credit Card Linked (MacBook Pro on CIB Card - 12m 0% interest)
  const ccPlanId = generateUUID();
  const ccStart = addMonthsYMD(today, -3, 25);
  await db.runAsync(
    `INSERT INTO installment_plans (
      id, title, merchant_or_lender, source_type, credit_card_id, microfinance_provider_id, linked_investment_id,
      currency_code, purchase_price, down_payment, total_principal, admin_fees, total_interest, cashback_discount,
      tenure_months, start_date, day_of_month_due, default_payment_source_type, default_payment_source_id, status,
      created_at, updated_at, sync_status
    ) VALUES (?, 'MacBook Pro M3 (0% Plan)', 'Tradeline Stores', 'credit_card', ?, NULL, NULL,
      'EGP', 72000, 0, 72000, 1440, 0, 0, 12, ?, 15, 'debit', ?, 'active', ?, ?, 'pending');`,
    [ccPlanId, cibCardId, ccStart, cibDebitId, ts, ts]
  );

  for (let i = 1; i <= 12; i++) {
    const sliceDue = addMonthsYMD(ccStart, i, 15);
    const fee = i === 1 ? 1440 : 0;
    const isPaid = i <= 2;
    const isBilled = i === 3;
    const status = isPaid ? 'paid' : isBilled ? 'billed_to_statement' : 'upcoming';
    await db.runAsync(
      `INSERT INTO installment_schedules (
        id, plan_id, installment_number, due_date, principal_amount, interest_amount, fee_amount, total_amount,
        status, paid_at, created_at, updated_at, sync_status
      ) VALUES (?, ?, ?, ?, 6000, 0, ?, ?, ?, ?, ?, ?, 'pending');`,
      [generateUUID(), ccPlanId, i, sliceDue, fee, 6000 + fee, status, isPaid ? ts : null, ts, ts]
    );
  }

  // Sample Installment Plan 2: Microfinance (ValU Home Appliances - 12m with down payment & interest)
  const valuPlanId = generateUUID();
  const valuStart = addMonthsYMD(today, -2, 10);
  await db.runAsync(
    `INSERT INTO installment_plans (
      id, title, merchant_or_lender, source_type, credit_card_id, microfinance_provider_id, linked_investment_id,
      currency_code, purchase_price, down_payment, total_principal, admin_fees, total_interest, cashback_discount,
      tenure_months, start_date, day_of_month_due, default_payment_source_type, default_payment_source_id, status,
      created_at, updated_at, sync_status
    ) VALUES (?, 'LG Smart Inverter AC & Fridge', 'B.TECH via ValU', 'microfinance', NULL, ?, NULL,
      'EGP', 54000, 6000, 48000, 960, 7200, 1500, 12, ?, 10, 'debit', ?, 'active', ?, ?, 'pending');`,
    [valuPlanId, valuId, valuStart, cibDebitId, ts, ts]
  );

  for (let i = 1; i <= 12; i++) {
    const sliceDue = addMonthsYMD(valuStart, i, 10);
    const isPaid = i <= 2;
    await db.runAsync(
      `INSERT INTO installment_schedules (
        id, plan_id, installment_number, due_date, principal_amount, interest_amount, fee_amount, total_amount,
        status, paid_at, created_at, updated_at, sync_status
      ) VALUES (?, ?, ?, ?, 4000, 600, 0, 4600, ?, ?, ?, ?, 'pending');`,
      [generateUUID(), valuPlanId, i, sliceDue, isPaid ? 'paid' : 'upcoming', isPaid ? ts : null, ts, ts]
    );
  }

  // Sample Installment Plan 3: Standalone (Car Loan / Property Installment)
  const carLoanId = generateUUID();
  const carStart = addMonthsYMD(today, -4, 5);
  await db.runAsync(
    `INSERT INTO installment_plans (
      id, title, merchant_or_lender, source_type, credit_card_id, microfinance_provider_id, linked_investment_id,
      currency_code, purchase_price, down_payment, total_principal, admin_fees, total_interest, cashback_discount,
      tenure_months, start_date, day_of_month_due, default_payment_source_type, default_payment_source_id, status,
      created_at, updated_at, sync_status
    ) VALUES (?, 'Auto Loan Installment', 'CIB Auto Finance', 'standalone', NULL, NULL, NULL,
      'EGP', 650000, 290000, 360000, 3600, 72000, 0, 24, ?, 5, 'debit', ?, 'active', ?, ?, 'pending');`,
    [carLoanId, carStart, cibDebitId, ts, ts]
  );

  for (let i = 1; i <= 24; i++) {
    const sliceDue = addMonthsYMD(carStart, i, 5);
    const isPaid = i <= 4;
    await db.runAsync(
      `INSERT INTO installment_schedules (
        id, plan_id, installment_number, due_date, principal_amount, interest_amount, fee_amount, total_amount,
        status, paid_at, created_at, updated_at, sync_status
      ) VALUES (?, ?, ?, ?, 15000, 3000, 0, 18000, ?, ?, ?, ?, 'pending');`,
      [generateUUID(), carLoanId, i, sliceDue, isPaid ? 'paid' : 'upcoming', isPaid ? ts : null, ts, ts]
    );
  }

  // Sample Investments
  await db.runAsync(
    `INSERT INTO investments (id, name, asset_type, currency_code, principal_cost, current_valuation, metadata_json, created_at, updated_at, sync_status)
     VALUES
      (?, 'NBE 27% Annual Platinum CD', 'cd_tbill', 'EGP', 300000, 300000, ?, ?, ?, 'pending'),
      (?, 'BTC 24K Gold Ingot (50g)', 'gold', 'EGP', 165000, 214000, ?, ?, ?, 'pending'),
      (?, 'EGX30 & AZ-Gold Mutual Fund', 'stock_fund', 'EGP', 85000, 104500, ?, ?, ?, 'pending'),
      (?, 'New Cairo Commercial Studio', 'real_estate', 'EGP', 1450000, 1850000, ?, ?, ?, 'pending');`,
    [
      generateUUID(),
      JSON.stringify({
        bank_name: 'National Bank of Egypt',
        interest_rate_annual: 27,
        payout_frequency: 'monthly',
        start_date: '2026-02-05',
        maturity_date: '2027-02-05',
        linked_debit_account_id: nbeSavingsId,
        expected_monthly_yield: 6750,
      }),
      ts,
      ts,
      generateUUID(),
      JSON.stringify({
        karat: '24K',
        weight_grams: 50,
        buy_price_per_gram: 3300,
        current_price_per_gram: 4280,
      }),
      ts,
      ts,
      generateUUID(),
      JSON.stringify({
        ticker: 'AZ-GOLD / CI30',
        units: 500,
        average_buy_price: 170,
        current_unit_price: 209,
        dividends_received: 3200,
      }),
      ts,
      ts,
      generateUUID(),
      JSON.stringify({
        location_or_project: '5th Settlement, New Cairo',
        linked_installment_plan_id: null,
      }),
      ts,
      ts,
    ]
  );

  // Sample Current Month Transactions
  await db.runAsync(
    `INSERT INTO transactions (
      id, title, type, amount, currency_code, exchange_rate, category, date, notes,
      from_account_type, from_account_id, to_account_type, to_account_id, created_at, updated_at, sync_status
    ) VALUES
      (?, 'Monthly Net Salary', 'income', 55000, 'EGP', 1, 'Salary', ?, 'Payroll deposit', NULL, NULL, 'debit', ?, ?, ?, 'pending'),
      (?, 'Gourmet & Groceries', 'expense', 3400, 'EGP', 1, 'Groceries', ?, 'Weekly supermarket', 'credit_card', ?, NULL, NULL, ?, ?, 'pending'),
      (?, 'Fuel & Maintenance', 'expense', 1250, 'EGP', 1, 'Transport', ?, '95 Octane', 'credit_card', ?, NULL, NULL, ?, ?, 'pending'),
      (?, 'Home Internet & Utilities', 'expense', 1850, 'EGP', 1, 'Bills & Utilities', ?, 'Electricity & Fiber', 'debit', ?, NULL, NULL, ?, ?, 'pending');`,
    [
      generateUUID(),
      today,
      cibDebitId,
      ts,
      ts,
      generateUUID(),
      today,
      cibCardId,
      ts,
      ts,
      generateUUID(),
      today,
      hsbcCardId,
      ts,
      ts,
      generateUUID(),
      today,
      cibDebitId,
      ts,
      ts,
    ]
  );
}
