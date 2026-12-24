import { getDatabase } from '@/src/db/database';
import {
  AccountType,
  AppSettings,
  CashflowProjectionMonth,
  CreditCard,
  CreditCardComputed,
  Currency,
  DashboardMetrics,
  DebitAccount,
  InstallmentPlan,
  InstallmentPlanWithSchedules,
  InstallmentSchedule,
  InstallmentSourceType,
  Investment,
  InvestmentAssetType,
  InvestmentComputed,
  InvestmentMetadata,
  MicrofinanceProvider,
  MicrofinanceProviderComputed,
  PaymentSourceType,
  RecurringBill,
  RecurringIncome,
  Transaction,
  UpcomingObligationItem,
} from '@/src/types/finance';
import {
  addMonthsYMD,
  currentMonthKey,
  daysBetweenTodayAnd,
  formatMonthShort,
  generateUUID,
  nowISO,
  todayYMD,
  formatDateShort,
  isolateIfLatin,
} from '@/src/utils/format';
import { computeThisMonthPayday, computeUnpaidPayday } from '@/src/utils/payday';
import { t } from '@/src/i18n';

function computeNextDateForDay(dayOfMonth: number): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const currentDay = now.getDate();

  const thisMonthDate = `${y}-${String(m).padStart(2, '0')}-${String(
    Math.min(dayOfMonth, new Date(y, m, 0).getDate())
  ).padStart(2, '0')}`;

  if (dayOfMonth >= currentDay) {
    return thisMonthDate;
  }
  return addMonthsYMD(thisMonthDate, 1, dayOfMonth);
}

/** Most recent occurrence of this day of the month that is today or earlier. */
function lastDateForDay(dayOfMonth: number, today = todayYMD()): string {
  const [y, m] = today.split('-').map(Number);
  const thisMonth = `${y}-${String(m).padStart(2, '0')}-${String(
    Math.min(dayOfMonth, new Date(y, m, 0).getDate())
  ).padStart(2, '0')}`;
  if (thisMonth <= today) return thisMonth;
  return addMonthsYMD(thisMonth, -1, dayOfMonth);
}

/** Payment due day that follows a statement close. Same month if the due day is later; otherwise next month. */
function dueDateAfterStatement(dueDay: number, statementDate: string): string {
  const sameMonth = addMonthsYMD(statementDate, 0, dueDay);
  if (sameMonth > statementDate) return sameMonth;
  return addMonthsYMD(statementDate, 1, dueDay);
}

/** This month’s statement close date for a card (clamped to days in the month). */
function statementDateThisMonth(statementDay: number, today = todayYMD()): string {
  const [y, m] = today.split('-').map(Number);
  const day = Math.min(statementDay, new Date(y, m, 0).getDate());
  return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Splits a money total into equal monthly parts. Leftover cents land on the last part
 * so the parts always sum back to the original total.
 */
function splitAmountAcrossPeriods(total: number, periods: number): number[] {
  const n = Math.max(1, Math.round(periods));
  const cents = Math.round(Number(total) * 100);
  const base = Math.floor(cents / n);
  const parts: number[] = [];
  let allocated = 0;
  for (let i = 0; i < n - 1; i++) {
    parts.push(base / 100);
    allocated += base;
  }
  parts.push((cents - allocated) / 100);
  return parts;
}

/** Converts an amount using each currency’s rate against the main currency. */
export function convertMoney(
  amount: number,
  fromCode: string,
  toCode: string,
  rates: Record<string, number>
): number {
  if (!fromCode || !toCode || fromCode === toCode) return amount;
  const fromRate = rates[fromCode] || 1;
  const toRate = rates[toCode] || 1;
  if (!(toRate > 0)) return amount;
  return Number(((amount * fromRate) / toRate).toFixed(2));
}

function goldPricePerGram(
  karat: InvestmentMetadata['karat'],
  gold24: number,
  gold21: number
): number {
  if (karat === '21K') return gold21;
  if (karat === '18K') return Number(((gold24 * 18) / 24).toFixed(2));
  return gold24;
}

function parseInvestmentMetadata(raw?: string | null): InvestmentMetadata {
  try {
    return JSON.parse(raw || '{}') as InvestmentMetadata;
  } catch {
    return {};
  }
}

function ymdDaysBetween(from: string, to: string): number {
  const start = new Date(`${from}T00:00:00`).getTime();
  const end = new Date(`${to}T00:00:00`).getTime();
  return Math.round((end - start) / (1000 * 60 * 60 * 24));
}

/** Months in the certificate term, from the start and end dates. */
function certificateTermMonths(start: string, maturity: string): number {
  const [sy, sm] = start.split('-').map(Number);
  const [ey, em] = maturity.split('-').map(Number);
  return Math.max(1, (ey - sy) * 12 + (em - sm));
}

/**
 * A certificate that pays only when it ends keeps its yearly return in the
 * holding. Value grows with the time elapsed, and stops growing on the end date.
 */
export function maturityCertificateValuation(
  principal: number,
  metadata: InvestmentMetadata,
  today = todayYMD()
): number {
  const cost = Math.max(0, Number(principal) || 0);
  if ((metadata.payout_frequency || 'monthly') !== 'maturity') return cost;
  const rate = Math.max(0, Number(metadata.interest_rate_annual) || 0);
  const start = metadata.start_date;
  const maturity = metadata.maturity_date;
  if (!start || !maturity || rate <= 0 || cost <= 0) return cost;
  if (today <= start) return cost;
  const asOf = today > maturity ? maturity : today;
  const termDays = Math.max(1, ymdDaysBetween(start, maturity));
  const elapsed = Math.min(termDays, Math.max(0, ymdDaysBetween(start, asOf)));
  const termYears = certificateTermMonths(start, maturity) / 12;
  const earned = cost * (rate / 100) * termYears * (elapsed / termDays);
  return Number((cost + earned).toFixed(2));
}

function holdingValuation(inv: Investment, metadata: InvestmentMetadata): number {
  if (inv.asset_type === 'cd_tbill' && metadata.payout_frequency === 'maturity') {
    return maturityCertificateValuation(inv.principal_cost, metadata);
  }
  return Math.max(0, Number(inv.current_valuation) || 0);
}

/** Next unpaid certificate payout, including a missed date that is still overdue. */
export function nextCertificatePayoutDate(inv: {
  metadata: InvestmentMetadata;
}): string | null {
  const freq = inv.metadata.payout_frequency || 'monthly';
  if (freq === 'maturity') return null;
  const start = inv.metadata.start_date || todayYMD();
  const maturity = inv.metadata.maturity_date;
  const step = freq === 'quarterly' ? 3 : freq === 'annually' ? 12 : 1;
  const day = Number(start.split('-')[2] || 1);
  const lastCollected = inv.metadata.last_collected_payout_date;
  let next = addMonthsYMD(start, step, day);
  let guard = 0;
  while (lastCollected && next <= lastCollected && guard < 240) {
    next = addMonthsYMD(next, step, day);
    guard += 1;
  }
  // An uncollected payout stays available after the certificate ends, so the cash is not lost.
  if (maturity && next > maturity) return null;
  return next;
}

const clampPayday = (day: number) => Math.min(31, Math.max(1, Math.round(day) || 1));
const clampPlanDay = (day: number) => Math.min(31, Math.max(1, Math.round(day) || 1));

function previousCertificatePayoutDate(meta: InvestmentMetadata, collected: string): string | null {
  const freq = meta.payout_frequency || 'monthly';
  if (freq === 'maturity') return null;
  const start = meta.start_date || todayYMD();
  const step = freq === 'quarterly' ? 3 : freq === 'annually' ? 12 : 1;
  const day = Number(start.split('-')[2] || 1);
  const previous = addMonthsYMD(collected, -step, day);
  return previous > start ? previous : null;
}

/** Amount that left or entered the account, after any currency conversion. */
function accountCharge(tx: Pick<Transaction, 'amount' | 'to_amount'>): number {
  return tx.to_amount && tx.to_amount > 0 ? tx.to_amount : tx.amount;
}

function parseBudgets(raw?: string): Record<string, number> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    const out: Record<string, number> = {};
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'number' && v > 0) out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

/** Sets (amount > 0) or clears (0) monthly budgets, keyed by expense category. */
export async function saveCategoryBudgets(budgets: Record<string, number>): Promise<void> {
  const clean: Record<string, number> = {};
  for (const [k, v] of Object.entries(budgets)) {
    if (k.trim() && Number.isFinite(v) && v > 0) clean[k] = Math.round(v * 100) / 100;
  }
  await updateAppSetting('category_budgets_json', JSON.stringify(clean));
}

/** Spending per expense category for one month ("YYYY-MM"), in the main currency. */
export async function getCategorySpend(monthKey: string): Promise<Record<string, number>> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ category: string; amount: number; exchange_rate: number }>(
    `SELECT category, amount, exchange_rate FROM transactions
     WHERE deleted_at IS NULL AND type = 'expense' AND substr(date, 1, 7) = ?;`,
    [monthKey]
  );
  const out: Record<string, number> = {};
  for (const r of rows) {
    const key = r.category || 'Other';
    out[key] = (out[key] || 0) + r.amount * (r.exchange_rate || 1);
  }
  return out;
}

export async function getAppSettings(): Promise<AppSettings> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ key: string; value: string }>(
    'SELECT key, value FROM app_settings;'
  );
  const map: Record<string, string> = {};
  for (const r of rows) {
    map[r.key] = r.value;
  }
  const parseList = (raw?: string): string[] => {
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        : [];
    } catch {
      return [];
    }
  };

  return {
    base_currency: map.base_currency || 'EGP',
    biometric_lock_enabled: map.biometric_lock_enabled === 'true',
    notifications_enabled: map.notifications_enabled !== 'false',
    reminder_days_before: Number(map.reminder_days_before || 3),
    gold_24k_price_base: Number(map.gold_24k_price_base || 4280),
    gold_21k_price_base: Number(map.gold_21k_price_base || 3745),
    auto_rates_enabled: map.auto_rates_enabled !== 'false',
    rates_updated_at: map.rates_updated_at || null,
    custom_holidays: parseList(map.custom_holidays_json),
    custom_expense_categories: parseList(map.custom_expense_categories_json),
    custom_income_categories: parseList(map.custom_income_categories_json),
    category_budgets: parseBudgets(map.category_budgets_json),
    onboarding_completed: map.onboarding_completed === 'true',
  };
}

export async function updateAppSetting(key: string, value: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    'INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?);',
    [key, value, nowISO()]
  );
}

export async function getCurrencies(): Promise<Currency[]> {
  const db = await getDatabase();
  return db.getAllAsync<Currency>(
    'SELECT * FROM currencies ORDER BY is_base DESC, code ASC;'
  );
}

export async function updateCurrencyRate(code: string, rateToBase: number): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    'UPDATE currencies SET exchange_rate_to_base = ?, updated_at = ? WHERE code = ?;',
    [rateToBase, nowISO(), code]
  );
}

export async function getRateMap(): Promise<Record<string, number>> {
  const currencies = await getCurrencies();
  const map: Record<string, number> = {};
  for (const c of currencies) {
    map[c.code] = c.is_base ? 1 : c.exchange_rate_to_base;
  }
  return map;
}

/**
 * Makes another known currency the main one. Every stored rate is re-expressed
 * against the new main currency (and gold prices with it), so amounts saved in
 * any currency keep the same real value.
 */
export async function setBaseCurrency(code: string): Promise<void> {
  const db = await getDatabase();
  const ts = nowISO();
  const currencies = await getCurrencies();
  const target = currencies.find((c) => c.code === code);
  if (!target) throw new Error(`Unknown currency ${code}`);
  if (target.is_base) return;

  // How much one unit of the new main currency is worth in the old one.
  const pivot = target.exchange_rate_to_base;
  if (!(pivot > 0)) throw new Error(t('Set a rate for {a} first.', { a: code }));

  for (const cur of currencies) {
    const oldRate = cur.is_base ? 1 : cur.exchange_rate_to_base;
    const nextRate = cur.code === code ? 1 : oldRate / pivot;
    await db.runAsync(
      'UPDATE currencies SET exchange_rate_to_base = ?, is_base = ?, updated_at = ? WHERE code = ?;',
      [nextRate, cur.code === code ? 1 : 0, ts, cur.code]
    );
  }

  const settings = await getAppSettings();
  await updateAppSetting('gold_24k_price_base', String(settings.gold_24k_price_base / pivot));
  await updateAppSetting('gold_21k_price_base', String(settings.gold_21k_price_base / pivot));
  await updateAppSetting('base_currency', code);
}

export async function getDebitAccounts(): Promise<DebitAccount[]> {
  const db = await getDatabase();
  return db.getAllAsync<DebitAccount>(
    'SELECT * FROM debit_accounts WHERE deleted_at IS NULL ORDER BY created_at ASC;'
  );
}

export async function createDebitAccount(input: {
  name: string;
  bank_name: string;
  account_type: AccountType;
  currency_code: string;
  initial_balance: number;
  color?: string;
}): Promise<string> {
  const db = await getDatabase();
  const id = generateUUID();
  const ts = nowISO();
  await db.runAsync(
    `INSERT INTO debit_accounts (id, name, bank_name, account_type, currency_code, current_balance, color, icon, created_at, updated_at, sync_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'wallet', ?, ?, 'pending');`,
    [
      id,
      input.name.trim(),
      input.bank_name.trim(),
      input.account_type,
      input.currency_code,
      input.initial_balance,
      input.color || '#0A84FF',
      ts,
      ts,
    ]
  );
  return id;
}

export async function updateDebitAccount(
  id: string,
  input: {
    name: string;
    bank_name: string;
    account_type: AccountType;
    currency_code: string;
    current_balance: number;
  }
): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `UPDATE debit_accounts
     SET name = ?, bank_name = ?, account_type = ?, currency_code = ?, current_balance = ?, updated_at = ?, sync_status = 'pending'
     WHERE id = ?;`,
    [
      input.name.trim(),
      input.bank_name.trim(),
      input.account_type,
      input.currency_code,
      input.current_balance,
      nowISO(),
      id,
    ]
  );
}

export async function deleteDebitAccount(id: string): Promise<void> {
  const db = await getDatabase();
  const ts = nowISO();
  await db.runAsync(
    `UPDATE debit_accounts SET deleted_at = ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
    [ts, ts, id]
  );
}

export async function getRecurringIncomes(): Promise<RecurringIncome[]> {
  const db = await getDatabase();
  return db.getAllAsync<RecurringIncome>(
    'SELECT * FROM recurring_incomes WHERE deleted_at IS NULL ORDER BY day_of_month ASC;'
  );
}

export async function createRecurringIncome(input: {
  title: string;
  source_category: RecurringIncome['source_category'];
  amount: number;
  currency_code: string;
  day_of_month: number;
  target_debit_account_id: string | null;
}): Promise<string> {
  const db = await getDatabase();
  const id = generateUUID();
  const ts = nowISO();
  await db.runAsync(
    `INSERT INTO recurring_incomes (id, title, source_category, amount, currency_code, day_of_month, target_debit_account_id, is_active, created_at, updated_at, sync_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 'pending');`,
    [
      id,
      input.title.trim(),
      input.source_category,
      input.amount,
      input.currency_code,
      clampPayday(input.day_of_month),
      input.target_debit_account_id,
      ts,
      ts,
    ]
  );
  return id;
}

/** Paydays already recorded, keyed by recurring income id -> payday date. */
export async function getReceivedPaydays(): Promise<Record<string, string>> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM app_settings WHERE key = 'recurring_income_received_json';"
  );
  try {
    const parsed = row?.value ? JSON.parse(row.value) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** Records that a payday arrived. Returns what was recorded before, for undo. */
export async function markRecurringIncomeReceived(incomeId: string, paydayDate: string): Promise<string | null> {
  const map = await getReceivedPaydays();
  const previous = map[incomeId] ?? null;
  map[incomeId] = paydayDate;
  await updateAppSetting('recurring_income_received_json', JSON.stringify(map));
  return previous;
}

/** Undo for "received": puts the earlier payday record back (or clears it). */
export async function setRecurringIncomeReceived(incomeId: string, paydayDate: string | null): Promise<void> {
  const map = await getReceivedPaydays();
  if (paydayDate) map[incomeId] = paydayDate;
  else delete map[incomeId];
  await updateAppSetting('recurring_income_received_json', JSON.stringify(map));
}

export async function updateRecurringIncome(
  id: string,
  input: {
    title: string;
    amount: number;
    day_of_month: number;
    target_debit_account_id: string | null;
    currency_code?: string;
  }
): Promise<void> {
  const db = await getDatabase();
  const day = clampPayday(input.day_of_month);
  if (input.currency_code) {
    await db.runAsync(
      `UPDATE recurring_incomes
       SET title = ?, amount = ?, day_of_month = ?, target_debit_account_id = ?, currency_code = ?, updated_at = ?, sync_status = 'pending'
       WHERE id = ?;`,
      [
        input.title.trim(),
        input.amount,
        day,
        input.target_debit_account_id,
        input.currency_code,
        nowISO(),
        id,
      ]
    );
    return;
  }
  await db.runAsync(
    `UPDATE recurring_incomes
     SET title = ?, amount = ?, day_of_month = ?, target_debit_account_id = ?, updated_at = ?, sync_status = 'pending'
     WHERE id = ?;`,
    [
      input.title.trim(),
      input.amount,
      day,
      input.target_debit_account_id,
      nowISO(),
      id,
    ]
  );
}

/**
 * Adds this salary to the account and records the unpaid payday.
 * Refuses if that payday was already received, so Money cannot add it twice.
 */
export async function depositRecurringIncomeNow(incomeId: string, accountId?: string | null): Promise<{
  transaction_id: string;
  previous_received: string | null;
  payday_date: string;
}> {
  const incomes = await getRecurringIncomes();
  const inc = incomes.find((row) => row.id === incomeId);
  if (!inc) throw new Error(t('This income is no longer here.'));
  const settings = await getAppSettings();
  const received = await getReceivedPaydays();
  const lastReceived = received[incomeId] ?? null;
  const payday = computeUnpaidPayday(inc.day_of_month, lastReceived, settings.custom_holidays);
  const thisMonth = computeThisMonthPayday(inc.day_of_month, settings.custom_holidays);
  if (lastReceived && lastReceived >= thisMonth.adjustedDate && payday.adjustedDate !== thisMonth.adjustedDate) {
    throw new Error(t('This payday was already received.'));
  }
  if (lastReceived && lastReceived >= payday.adjustedDate) {
    throw new Error(t('This payday was already received.'));
  }

  const destId = accountId || inc.target_debit_account_id;
  if (!destId) throw new Error(t('Add a bank or cash account first'));

  const transactionId = await recordTransaction({
    title: inc.title,
    type: 'income',
    amount: inc.amount,
    currency_code: inc.currency_code,
    category: 'Salary',
    date: payday.adjustedDate < todayYMD() ? payday.adjustedDate : todayYMD(),
    to_account_type: 'debit',
    to_account_id: destId,
  });
  const previous = await markRecurringIncomeReceived(incomeId, payday.adjustedDate);
  return { transaction_id: transactionId, previous_received: previous, payday_date: payday.adjustedDate };
}

export async function deleteRecurringIncome(id: string): Promise<void> {
  const db = await getDatabase();
  const ts = nowISO();
  await db.runAsync(
    `UPDATE recurring_incomes SET deleted_at = ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
    [ts, ts, id]
  );
}

/* ------------------------------------------------------------------ */
/* Regular bills: rent, electricity, internet, school fees             */
/* ------------------------------------------------------------------ */

const clampBillDay = (day: number) => Math.min(31, Math.max(1, Math.round(day) || 1));

/** First due date for a new bill: this month if the day hasn't passed, else next month. */
export function firstBillDueDate(dayOfMonth: number): string {
  const today = todayYMD();
  const thisMonth = addMonthsYMD(today, 0, clampBillDay(dayOfMonth));
  return thisMonth >= today ? thisMonth : addMonthsYMD(today, 1, clampBillDay(dayOfMonth));
}

export async function getRecurringBills(): Promise<RecurringBill[]> {
  const db = await getDatabase();
  return db.getAllAsync<RecurringBill>(
    'SELECT * FROM recurring_bills WHERE deleted_at IS NULL ORDER BY next_due_date ASC, title ASC;'
  );
}

export async function createRecurringBill(input: {
  title: string;
  category: string;
  amount: number;
  currency_code: string;
  day_of_month: number;
  next_due_date?: string;
  default_payment_source_type: PaymentSourceType;
  default_payment_source_id: string | null;
}): Promise<string> {
  const db = await getDatabase();
  const id = generateUUID();
  const ts = nowISO();
  const day = clampBillDay(input.day_of_month);
  await db.runAsync(
    `INSERT INTO recurring_bills (id, title, category, amount, currency_code, day_of_month, next_due_date,
       default_payment_source_type, default_payment_source_id, is_active, created_at, updated_at, sync_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 'pending');`,
    [
      id,
      input.title.trim(),
      input.category,
      input.amount,
      input.currency_code,
      day,
      input.next_due_date || firstBillDueDate(day),
      input.default_payment_source_type,
      input.default_payment_source_id,
      ts,
      ts,
    ]
  );
  return id;
}

export async function updateRecurringBill(
  id: string,
  input: {
    title: string;
    category: string;
    amount: number;
    day_of_month: number;
    default_payment_source_type: PaymentSourceType;
    default_payment_source_id: string | null;
    currency_code?: string;
  }
): Promise<void> {
  const db = await getDatabase();
  const existing = await db.getFirstAsync<RecurringBill>('SELECT * FROM recurring_bills WHERE id = ?;', [id]);
  if (!existing) return;
  const day = clampBillDay(input.day_of_month);
  // A new payment day moves the next unpaid bill to that day in the same month.
  const nextDue = day === existing.day_of_month ? existing.next_due_date : addMonthsYMD(existing.next_due_date, 0, day);
  let amount = input.amount;
  let currency = (input.currency_code || existing.currency_code).trim() || existing.currency_code;
  if (currency !== existing.currency_code && Math.abs(input.amount - existing.amount) < 0.001) {
    const rates = await getRateMap();
    amount = convertMoney(existing.amount, existing.currency_code, currency, rates);
  }
  await db.runAsync(
    `UPDATE recurring_bills
     SET title = ?, category = ?, amount = ?, currency_code = ?, day_of_month = ?, next_due_date = ?,
         default_payment_source_type = ?, default_payment_source_id = ?, updated_at = ?, sync_status = 'pending'
     WHERE id = ?;`,
    [
      input.title.trim(),
      input.category,
      amount,
      currency,
      day,
      nextDue,
      input.default_payment_source_type,
      input.default_payment_source_id,
      nowISO(),
      id,
    ]
  );
}

export async function deleteRecurringBill(id: string): Promise<void> {
  const db = await getDatabase();
  const ts = nowISO();
  await db.runAsync(
    `UPDATE recurring_bills SET deleted_at = ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
    [ts, ts, id]
  );
}

/**
 * Pays this month's bill: records it as an expense from the chosen account
 * (the amount can differ, e.g. electricity) and moves the bill to next month.
 */
export async function payRecurringBill(input: {
  bill_id: string;
  amount: number;
  source_type: PaymentSourceType;
  source_id: string | null;
}): Promise<{ transaction_id: string; previous_due_date: string }> {
  const db = await getDatabase();
  const bill = await db.getFirstAsync<RecurringBill>(
    'SELECT * FROM recurring_bills WHERE id = ? AND deleted_at IS NULL;',
    [input.bill_id]
  );
  if (!bill) throw new Error(t('This bill no longer exists.'));
  if (!(input.amount > 0)) throw new Error(t('Enter an amount above zero.'));

  const transactionId = await recordTransaction({
    title: bill.title,
    type: 'expense',
    amount: input.amount,
    currency_code: bill.currency_code,
    category: bill.category,
    notes: t('Regular bill due {a}', { a: formatDateShort(bill.next_due_date) }),
    from_account_type: input.source_type,
    from_account_id: input.source_id,
  });
  await db.runAsync(
    `UPDATE recurring_bills SET next_due_date = ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
    [addMonthsYMD(bill.next_due_date, 1, bill.day_of_month), nowISO(), bill.id]
  );
  return { transaction_id: transactionId, previous_due_date: bill.next_due_date };
}

/** Skips this month's bill without paying (e.g. away for the month). Returns the due date it had. */
export async function skipRecurringBill(id: string): Promise<string | null> {
  const db = await getDatabase();
  const bill = await db.getFirstAsync<RecurringBill>('SELECT * FROM recurring_bills WHERE id = ?;', [id]);
  if (!bill) return null;
  await db.runAsync(
    `UPDATE recurring_bills SET next_due_date = ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
    [addMonthsYMD(bill.next_due_date, 1, bill.day_of_month), nowISO(), id]
  );
  return bill.next_due_date;
}

/** Undo for pay/skip: puts the bill's due date back. */
export async function setRecurringBillDueDate(id: string, dueDate: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `UPDATE recurring_bills SET next_due_date = ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
    [dueDate, nowISO(), id]
  );
}

/** Undo for paying a regular bill: removes the payment and puts the due date back. */
export async function undoRecurringBillPayment(input: {
  bill_id: string;
  transaction_id: string;
  previous_due_date: string;
}): Promise<void> {
  await deleteTransaction(input.transaction_id);
  await setRecurringBillDueDate(input.bill_id, input.previous_due_date);
}

/** Undo for deleting a regular bill. */
export async function restoreRecurringBill(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `UPDATE recurring_bills SET deleted_at = NULL, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
    [nowISO(), id]
  );
}

export async function getCreditCardsComputed(): Promise<CreditCardComputed[]> {
  const db = await getDatabase();
  const cards = await db.getAllAsync<CreditCard>(
    'SELECT * FROM credit_cards WHERE deleted_at IS NULL ORDER BY created_at ASC;'
  );

  // Sum unbilled upcoming installment principal for each card
  // Note: slices already marked 'billed_to_statement' are part of current_statement_balance,
  // while slices marked 'upcoming' lock the remaining principal on the credit card limit.
  const lockedRows = await db.getAllAsync<{
    credit_card_id: string;
    locked_principal: number;
  }>(
    `SELECT p.credit_card_id, COALESCE(SUM(s.principal_amount), 0) as locked_principal
     FROM installment_plans p
     JOIN installment_schedules s ON s.plan_id = p.id
     WHERE p.deleted_at IS NULL
       AND s.deleted_at IS NULL
       AND p.source_type = 'credit_card'
       AND p.status = 'active'
       AND s.status = 'upcoming'
     GROUP BY p.credit_card_id;`
  );

  const lockedMap: Record<string, number> = {};
  for (const r of lockedRows) {
    if (r.credit_card_id) {
      lockedMap[r.credit_card_id] = r.locked_principal;
    }
  }
  // Amount marked as already on installment, and not yet covered by a Card plan.
  for (const card of cards) {
    const marked = Number(card.installment_balance) || 0;
    if (marked > 0) lockedMap[card.id] = (lockedMap[card.id] || 0) + marked;
  }

  const openStatements = await db.getAllAsync<{
    credit_card_id: string;
    due_date: string;
  }>(
    `SELECT credit_card_id, due_date FROM credit_card_statements
     WHERE deleted_at IS NULL AND status IN ('closed_unpaid', 'partial')
     ORDER BY due_date ASC;`
  );
  const dueByCard: Record<string, string> = {};
  for (const row of openStatements) {
    if (!dueByCard[row.credit_card_id]) dueByCard[row.credit_card_id] = row.due_date;
  }

  return cards.map((card) => {
    const lockedPrincipal = lockedMap[card.id] || 0;
    const totalUtilized =
      card.current_statement_balance + card.unbilled_balance + lockedPrincipal;
    const availableLimit = Math.max(0, card.credit_limit - totalUtilized);
    const utilizationPercent =
      card.credit_limit > 0
        ? Math.min(100, Math.round((totalUtilized / card.credit_limit) * 100))
        : 0;

    const unpaidDue =
      card.current_statement_balance > 0
        ? dueByCard[card.id] || lastDateForDay(card.due_day)
        : computeNextDateForDay(card.due_day);

    return {
      ...card,
      locked_installment_principal: lockedPrincipal,
      total_utilized: totalUtilized,
      available_limit: availableLimit,
      utilization_percent: utilizationPercent,
      next_statement_date: computeNextDateForDay(card.statement_day),
      next_due_date: unpaidDue,
    };
  });
}

/**
 * The person can type the full amount the bank shows, then say how much of
 * that is already on installment. The installment part is taken out of new
 * purchases first, then the current bill, so it is not stored twice.
 */
export function splitCardOutstanding(
  currentBill: number,
  newPurchases: number,
  alreadyOnInstallment: number
): { current_statement_balance: number; unbilled_balance: number; installment_marked: number } {
  const bill = Math.max(0, Number(currentBill) || 0);
  const purchases = Math.max(0, Number(newPurchases) || 0);
  const marked = Math.max(0, Number(alreadyOnInstallment) || 0);
  if (marked - (bill + purchases) > 0.001) {
    throw new Error(t('The installment part can’t be more than the bill and new purchases together.'));
  }
  const takeFromPurchases = Math.min(marked, purchases);
  const takeFromBill = marked - takeFromPurchases;
  return {
    current_statement_balance: Number((bill - takeFromBill).toFixed(2)),
    unbilled_balance: Number((purchases - takeFromPurchases).toFixed(2)),
    installment_marked: Number(marked.toFixed(2)),
  };
}

async function planLockedPrincipal(cardId: string): Promise<number> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ locked_principal: number }>(
    `SELECT COALESCE(SUM(s.principal_amount), 0) as locked_principal
     FROM installment_plans p
     JOIN installment_schedules s ON s.plan_id = p.id
     WHERE p.credit_card_id = ?
       AND p.deleted_at IS NULL
       AND s.deleted_at IS NULL
       AND p.source_type = 'credit_card'
       AND p.status = 'active'
       AND s.status = 'upcoming';`,
    [cardId]
  );
  return Number(row?.locked_principal) || 0;
}

/** Keep only the marked installment amount that Card plans do not already hold. */
async function installmentHoldAfterPlans(cardId: string, marked: number): Promise<number> {
  const heldByPlans = await planLockedPrincipal(cardId);
  return Number(Math.max(0, marked - heldByPlans).toFixed(2));
}

export async function createCreditCard(input: {
  name: string;
  bank_name: string;
  last_four: string;
  credit_limit: number;
  statement_day: number;
  due_day: number;
  currency_code: string;
  current_statement_balance: number;
  unbilled_balance: number;
  /** Full amount already on installment, included in the bill and new purchases above. */
  already_on_installment?: number;
  color?: string;
}): Promise<string> {
  const db = await getDatabase();
  const id = generateUUID();
  const ts = nowISO();
  const split =
    input.already_on_installment != null
      ? splitCardOutstanding(input.current_statement_balance, input.unbilled_balance, input.already_on_installment)
      : {
          current_statement_balance: input.current_statement_balance,
          unbilled_balance: input.unbilled_balance,
          installment_marked: 0,
        };
  await db.runAsync(
    `INSERT INTO credit_cards (
      id, name, bank_name, last_four, credit_limit, statement_day, due_day,
      currency_code, current_statement_balance, unbilled_balance, installment_balance, color,
      created_at, updated_at, sync_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending');`,
    [
      id,
      input.name.trim(),
      input.bank_name.trim(),
      input.last_four.trim(),
      input.credit_limit,
      input.statement_day,
      input.due_day,
      input.currency_code,
      split.current_statement_balance,
      split.unbilled_balance,
      split.installment_marked,
      input.color || '#5E5CE6',
      ts,
      ts,
    ]
  );
  return id;
}

export async function updateCreditCard(
  id: string,
  input: {
    name: string;
    bank_name: string;
    last_four: string;
    credit_limit: number;
    statement_day: number;
    due_day: number;
    current_statement_balance: number;
    unbilled_balance: number;
    /** Full amount already on installment, included in the bill and new purchases above. */
    already_on_installment?: number;
    currency_code?: string;
  }
): Promise<void> {
  const db = await getDatabase();
  const split =
    input.already_on_installment != null
      ? splitCardOutstanding(input.current_statement_balance, input.unbilled_balance, input.already_on_installment)
      : null;
  const installmentBalance = split
    ? await installmentHoldAfterPlans(id, split.installment_marked)
    : null;
  await db.runAsync(
    `UPDATE credit_cards
     SET name = ?, bank_name = ?, last_four = ?, credit_limit = ?, statement_day = ?, due_day = ?,
         current_statement_balance = ?, unbilled_balance = ?,
         installment_balance = COALESCE(?, installment_balance),
         currency_code = COALESCE(?, currency_code),
         updated_at = ?, sync_status = 'pending'
     WHERE id = ?;`,
    [
      input.name.trim(),
      input.bank_name.trim(),
      input.last_four.trim(),
      input.credit_limit,
      input.statement_day,
      input.due_day,
      split ? split.current_statement_balance : input.current_statement_balance,
      split ? split.unbilled_balance : input.unbilled_balance,
      installmentBalance,
      input.currency_code || null,
      nowISO(),
      id,
    ]
  );
}

export async function deleteCreditCard(id: string): Promise<void> {
  const db = await getDatabase();
  const ts = nowISO();
  await db.runAsync(
    `UPDATE credit_cards SET deleted_at = ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
    [ts, ts, id]
  );
}

/**
 * Closes the current billing statement cycle on a Credit Card:
 * - Rolls all unbilled regular spends + any current month 'upcoming' card-linked installment slice
 *   into `current_statement_balance`
 * - Marks those installment slices as `billed_to_statement`
 */
export async function closeCreditCardStatementCycle(creditCardId: string): Promise<void> {
  const db = await getDatabase();
  const ts = nowISO();
  const today = todayYMD();
  const monthKey = currentMonthKey();

  const card = await db.getFirstAsync<CreditCard>(
    'SELECT * FROM credit_cards WHERE id = ? AND deleted_at IS NULL;',
    [creditCardId]
  );
  if (!card) return;

  // Bill card-plan months due on or before this statement’s due day.
  // A plan month due after the card due day stays off this bill.
  const statementDue = dueDateAfterStatement(card.due_day, today);
  const slicesToBill = await db.getAllAsync<InstallmentSchedule>(
    `SELECT s.*
     FROM installment_schedules s
     JOIN installment_plans p ON p.id = s.plan_id
     WHERE p.credit_card_id = ?
       AND p.status = 'active'
       AND p.deleted_at IS NULL
       AND s.deleted_at IS NULL
       AND s.status = 'upcoming'
       AND s.due_date <= ?
     ORDER BY s.due_date ASC;`,
    [creditCardId, statementDue]
  );

  let installmentsTotal = 0;
  for (const slice of slicesToBill) {
    installmentsTotal += slice.total_amount;
    await db.runAsync(
      `UPDATE installment_schedules SET status = 'billed_to_statement', updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
      [ts, slice.id]
    );
  }

  const newStatementAddition = card.unbilled_balance + installmentsTotal;
  const updatedStatementBalance = card.current_statement_balance + newStatementAddition;

  await db.runAsync(
    `UPDATE credit_cards
     SET current_statement_balance = ?, unbilled_balance = 0, updated_at = ?, sync_status = 'pending'
     WHERE id = ?;`,
    [updatedStatementBalance, ts, creditCardId]
  );

  await db.runAsync(
    `INSERT INTO credit_card_statements (
      id, credit_card_id, cycle_month, cycle_end_date, due_date,
      total_spends, total_installments, total_amount_due, paid_amount, status,
      created_at, updated_at, sync_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'closed_unpaid', ?, ?, 'pending');`,
    [
      generateUUID(),
      creditCardId,
      monthKey,
      today,
      dueDateAfterStatement(card.due_day, today),
      card.unbilled_balance,
      installmentsTotal,
      updatedStatementBalance,
      ts,
      ts,
    ]
  );
}

/** Closes any card whose statement day has arrived and has not been closed yet. */
export async function closeDueCreditCardStatements(): Promise<void> {
  const db = await getDatabase();
  const cards = await db.getAllAsync<CreditCard>(
    'SELECT * FROM credit_cards WHERE deleted_at IS NULL;'
  );
  const today = todayYMD();
  for (const card of cards) {
    const thisMonthClose = statementDateThisMonth(card.statement_day, today);
    // Unbilled spend stays as new purchases until this month’s statement day.
    if (today < thisMonthClose) continue;

    const latest = await db.getFirstAsync<{ cycle_end_date: string }>(
      `SELECT cycle_end_date FROM credit_card_statements
       WHERE credit_card_id = ? AND deleted_at IS NULL
       ORDER BY cycle_end_date DESC LIMIT 1;`,
      [card.id]
    );
    if (latest?.cycle_end_date && latest.cycle_end_date >= thisMonthClose) continue;
    const dueSlices = await db.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) as count
       FROM installment_schedules s
       JOIN installment_plans p ON p.id = s.plan_id
       WHERE p.credit_card_id = ? AND p.status = 'active' AND p.deleted_at IS NULL
         AND s.deleted_at IS NULL AND s.status = 'upcoming' AND s.due_date <= ?;`,
      [card.id, dueDateAfterStatement(card.due_day, today)]
    );
    if (card.unbilled_balance <= 0 && !(dueSlices && dueSlices.count > 0)) continue;
    await closeCreditCardStatementCycle(card.id);
  }
}

/**
 * Pays a Credit Card statement from a Debit Account.
 * Also marks any 'billed_to_statement' installment slices on that card as 'paid'
 * and checks if their parent plan is completed.
 */
export async function payCreditCardStatement(input: {
  credit_card_id: string;
  from_debit_account_id: string;
  amount: number;
  date?: string;
}): Promise<void> {
  const db = await getDatabase();
  const ts = nowISO();
  const payDate = input.date || todayYMD();
  const rates = await getRateMap();

  const card = await db.getFirstAsync<CreditCard>(
    'SELECT * FROM credit_cards WHERE id = ?;',
    [input.credit_card_id]
  );
  if (!card) throw new Error(t('Credit card not found'));

  const acc = await db.getFirstAsync<DebitAccount>(
    'SELECT * FROM debit_accounts WHERE id = ? AND deleted_at IS NULL;',
    [input.from_debit_account_id]
  );
  if (!acc) throw new Error(t('Add a bank or cash account first'));

  // Never take more from the bank than the card still owes (statement + new purchases).
  const maxPay = Number((card.current_statement_balance + card.unbilled_balance).toFixed(2));
  const amount = Math.min(Math.max(0, input.amount), Math.max(0, maxPay));
  if (!(amount > 0)) return;

  const debitCharge = convertMoney(amount, card.currency_code, acc.currency_code, rates);
  await db.runAsync(
    `UPDATE debit_accounts
     SET current_balance = current_balance - ?, updated_at = ?, sync_status = 'pending'
     WHERE id = ?;`,
    [debitCharge, ts, input.from_debit_account_id]
  );

  // Reduce statement balance first, then unbilled balance if user overpays statement
  const remainingAfterStatement = Math.max(0, amount - card.current_statement_balance);
  const newStatementBalance = Math.max(0, card.current_statement_balance - amount);
  const newUnbilledBalance = Math.max(0, card.unbilled_balance - remainingAfterStatement);
  const fromUnbilled = Number(remainingAfterStatement.toFixed(2));
  const openStatement = await db.getFirstAsync<{ id: string }>(
    `SELECT id FROM credit_card_statements
     WHERE credit_card_id = ? AND deleted_at IS NULL AND status IN ('closed_unpaid', 'partial')
     ORDER BY due_date ASC LIMIT 1;`,
    [card.id]
  );

  await db.runAsync(
    `UPDATE credit_cards
     SET current_statement_balance = ?, unbilled_balance = ?, updated_at = ?, sync_status = 'pending'
     WHERE id = ?;`,
    [newStatementBalance, newUnbilledBalance, ts, input.credit_card_id]
  );

  const txId = generateUUID();
  await db.runAsync(
    `INSERT INTO transactions (
      id, title, type, amount, to_amount, unbilled_amount, currency_code, exchange_rate, category, date, notes,
      from_account_type, from_account_id, to_account_type, to_account_id, statement_id,
      created_at, updated_at, sync_status
    ) VALUES (?, ?, 'cc_payment', ?, ?, ?, ?, ?, ?, ?, 'Statement settlement', 'debit', ?, 'credit_card', ?, ?, ?, ?, 'pending');`,
    [
      txId,
      `${card.name} Statement Payment`,
      amount,
      acc.currency_code !== card.currency_code ? debitCharge : null,
      fromUnbilled,
      card.currency_code,
      rates[card.currency_code] || 1,
      'Credit Card Settlement',
      payDate,
      input.from_debit_account_id,
      card.id,
      openStatement?.id || null,
      ts,
      ts,
    ]
  );

  if (newStatementBalance === 0) {
    // Mark billed installment slices on this card as paid
    const billedSlices = await db.getAllAsync<{ id: string; plan_id: string }>(
      `SELECT s.id, s.plan_id
       FROM installment_schedules s
       JOIN installment_plans p ON p.id = s.plan_id
       WHERE p.credit_card_id = ? AND s.status = 'billed_to_statement';`,
      [card.id]
    );

    for (const s of billedSlices) {
      await db.runAsync(
        `UPDATE installment_schedules
         SET status = 'paid', paid_at = ?, transaction_id = ?, updated_at = ?, sync_status = 'pending'
         WHERE id = ?;`,
        [ts, txId, ts, s.id]
      );
      await checkAndCompletePlan(s.plan_id);
    }
  }
}

export async function getMicrofinanceProvidersComputed(): Promise<
  MicrofinanceProviderComputed[]
> {
  const db = await getDatabase();
  const providers = await db.getAllAsync<MicrofinanceProvider>(
    'SELECT * FROM microfinance_providers WHERE deleted_at IS NULL ORDER BY created_at ASC;'
  );

  const usageRows = await db.getAllAsync<{
    microfinance_provider_id: string;
    utilized_principal: number;
    active_plans_count: number;
  }>(
    `SELECT p.microfinance_provider_id,
            COALESCE(SUM(s.principal_amount), 0) as utilized_principal,
            COUNT(DISTINCT p.id) as active_plans_count
     FROM installment_plans p
     JOIN installment_schedules s ON s.plan_id = p.id
     WHERE p.deleted_at IS NULL
       AND s.deleted_at IS NULL
       AND p.source_type = 'microfinance'
       AND p.status = 'active'
       AND s.status IN ('upcoming', 'billed_to_statement')
     GROUP BY p.microfinance_provider_id;`
  );

  const usageMap: Record<string, { principal: number; count: number }> = {};
  for (const r of usageRows) {
    if (r.microfinance_provider_id) {
      usageMap[r.microfinance_provider_id] = {
        principal: r.utilized_principal,
        count: r.active_plans_count,
      };
    }
  }

  return providers.map((prov) => {
    const u = usageMap[prov.id] || { principal: 0, count: 0 };
    return {
      ...prov,
      utilized_principal: u.principal,
      available_limit: Math.max(0, prov.total_limit - u.principal),
      active_plans_count: u.count,
    };
  });
}

export async function createMicrofinanceProvider(input: {
  name: string;
  total_limit: number;
  currency_code: string;
  default_payment_account_type: PaymentSourceType;
  default_payment_account_id: string | null;
  color?: string;
}): Promise<string> {
  const db = await getDatabase();
  const id = generateUUID();
  const ts = nowISO();
  await db.runAsync(
    `INSERT INTO microfinance_providers (
      id, name, total_limit, currency_code, default_payment_account_type, default_payment_account_id, color,
      created_at, updated_at, sync_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending');`,
    [
      id,
      input.name.trim(),
      input.total_limit,
      input.currency_code,
      input.default_payment_account_type,
      input.default_payment_account_id,
      input.color || '#00C7BE',
      ts,
      ts,
    ]
  );
  return id;
}

export async function updateMicrofinanceProvider(
  id: string,
  input: {
    name: string;
    total_limit: number;
    currency_code?: string;
  }
): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `UPDATE microfinance_providers
     SET name = ?, total_limit = ?, currency_code = COALESCE(?, currency_code), updated_at = ?, sync_status = 'pending'
     WHERE id = ?;`,
    [input.name.trim(), input.total_limit, input.currency_code || null, nowISO(), id]
  );
}

export async function deleteMicrofinanceProvider(id: string): Promise<void> {
  const db = await getDatabase();
  const ts = nowISO();
  await db.runAsync(
    `UPDATE microfinance_providers SET deleted_at = ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
    [ts, ts, id]
  );
}

export async function getInstallmentPlansWithSchedules(): Promise<
  InstallmentPlanWithSchedules[]
> {
  const db = await getDatabase();
  const plans = await db.getAllAsync<InstallmentPlan>(
    'SELECT * FROM installment_plans WHERE deleted_at IS NULL ORDER BY status ASC, created_at DESC;'
  );
  const schedules = await db.getAllAsync<InstallmentSchedule>(
    'SELECT * FROM installment_schedules WHERE deleted_at IS NULL ORDER BY installment_number ASC;'
  );
  const cards = await db.getAllAsync<CreditCard>(
    'SELECT id, name FROM credit_cards WHERE deleted_at IS NULL;'
  );
  const providers = await db.getAllAsync<MicrofinanceProvider>(
    'SELECT id, name FROM microfinance_providers WHERE deleted_at IS NULL;'
  );

  const cardNames: Record<string, string> = {};
  for (const c of cards) cardNames[c.id] = c.name;

  const provNames: Record<string, string> = {};
  for (const p of providers) provNames[p.id] = p.name;

  const schedulesByPlan: Record<string, InstallmentSchedule[]> = {};
  for (const s of schedules) {
    if (!schedulesByPlan[s.plan_id]) schedulesByPlan[s.plan_id] = [];
    schedulesByPlan[s.plan_id].push(s);
  }

  return plans.map((plan) => {
    const planSchedules = schedulesByPlan[plan.id] || [];
    const paidSlices = planSchedules.filter(
      (s) => s.status === 'paid' || s.status === 'settled_early'
    );
    const unpaidSlices = planSchedules.filter(
      (s) => s.status === 'upcoming' || s.status === 'billed_to_statement'
    );

    const remainingPrincipal = unpaidSlices.reduce((acc, s) => acc + s.principal_amount, 0);
    const remainingInterest = unpaidSlices.reduce((acc, s) => acc + s.interest_amount, 0);
    const remainingFees = unpaidSlices.reduce((acc, s) => acc + s.fee_amount, 0);
    const remainingTotal = unpaidSlices.reduce((acc, s) => acc + s.total_amount, 0);
    const monthlyInstallment =
      unpaidSlices[0]?.total_amount || planSchedules[0]?.total_amount || 0;

    let sourceLabel = 'Direct / Standalone Loan';
    if (plan.source_type === 'credit_card' && plan.credit_card_id) {
      sourceLabel = `CC: ${cardNames[plan.credit_card_id] || 'Credit Card'}`;
    } else if (plan.source_type === 'microfinance' && plan.microfinance_provider_id) {
      sourceLabel = `BNPL: ${provNames[plan.microfinance_provider_id] || 'Microfinance'}`;
    }

    return {
      ...plan,
      schedules: planSchedules,
      paid_count: paidSlices.length,
      remaining_count: unpaidSlices.length,
      remaining_principal: remainingPrincipal,
      remaining_interest: remainingInterest,
      remaining_fees: remainingFees,
      remaining_total: remainingTotal,
      monthly_installment: monthlyInstallment,
      source_label: sourceLabel,
    };
  });
}

/**
 * Turns the rates a person entered into the money a plan charges.
 * Interest is a yearly rate spread across the months. The fee is a percent
 * of the amount left to pay after the upfront payment, billed on the first month
 * (matching the schedule), not spread evenly.
 */
export function planChargesFromRates(input: {
  principal: number;
  months: number;
  interest_rate_annual: number;
  fee_rate: number;
}): {
  total_interest: number;
  admin_fees: number;
  monthly_installment: number;
  first_month_installment: number;
} {
  const principal = Math.max(0, Number(input.principal) || 0);
  const months = Math.max(1, Math.round(Number(input.months) || 1));
  const interestRate = Math.max(0, Number(input.interest_rate_annual) || 0);
  const feeRate = Math.max(0, Number(input.fee_rate) || 0);
  const totalInterest = Number((principal * (interestRate / 100) * (months / 12)).toFixed(2));
  const adminFees = Number((principal * (feeRate / 100)).toFixed(2));
  const monthly = Number(((principal + totalInterest) / months).toFixed(2));
  const firstMonth = Number((monthly + adminFees).toFixed(2));
  return {
    total_interest: totalInterest,
    admin_fees: adminFees,
    monthly_installment: monthly,
    first_month_installment: firstMonth,
  };
}

export async function createInstallmentPlan(input: {
  title: string;
  merchant_or_lender: string;
  source_type: InstallmentSourceType;
  credit_card_id?: string | null;
  microfinance_provider_id?: string | null;
  linked_investment_id?: string | null;
  currency_code: string;
  purchase_price: number;
  down_payment: number;
  admin_fees: number;
  total_interest: number;
  /** When set, interest and the fee are calculated from these rates. */
  interest_rate_annual?: number;
  fee_rate?: number;
  cashback_discount: number;
  tenure_months: number;
  start_date: string;
  day_of_month_due: number;
  default_payment_source_type: PaymentSourceType;
  default_payment_source_id: string | null;
  deduct_down_payment_now?: boolean;
  /** Months already paid before this plan was entered. Those months do not take money now. */
  already_paid_months?: number;
}): Promise<string> {
  const db = await getDatabase();
  const planId = generateUUID();
  const ts = nowISO();
  const rates = await getRateMap();

  const totalPrincipal = Math.max(0, input.purchase_price - input.down_payment);
  const dueDay = clampPlanDay(input.day_of_month_due);
  const tenure = Math.max(1, Math.round(input.tenure_months));
  const interestRate = Math.max(0, Number(input.interest_rate_annual) || 0);
  const feeRate = Math.max(0, Number(input.fee_rate) || 0);
  const fromRates =
    input.interest_rate_annual != null || input.fee_rate != null
      ? planChargesFromRates({
          principal: totalPrincipal,
          months: tenure,
          interest_rate_annual: interestRate,
          fee_rate: feeRate,
        })
      : null;
  const adminFees = fromRates ? fromRates.admin_fees : input.admin_fees;
  const totalInterest = fromRates ? fromRates.total_interest : input.total_interest;

  await db.runAsync(
    `INSERT INTO installment_plans (
      id, title, merchant_or_lender, source_type, credit_card_id, microfinance_provider_id, linked_investment_id,
      currency_code, purchase_price, down_payment, total_principal, admin_fees, total_interest,
      interest_rate_annual, fee_rate, cashback_discount,
      tenure_months, start_date, day_of_month_due, default_payment_source_type, default_payment_source_id, status,
      created_at, updated_at, sync_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, 'pending');`,
    [
      planId,
      input.title.trim(),
      input.merchant_or_lender.trim() || 'Merchant',
      input.source_type,
      input.source_type === 'credit_card' ? input.credit_card_id || null : null,
      input.source_type === 'microfinance' ? input.microfinance_provider_id || null : null,
      input.linked_investment_id || null,
      input.currency_code,
      input.purchase_price,
      input.down_payment,
      totalPrincipal,
      adminFees,
      totalInterest,
      interestRate,
      feeRate,
      input.cashback_discount,
      tenure,
      input.start_date,
      dueDay,
      input.default_payment_source_type,
      input.default_payment_source_id,
      ts,
      ts,
    ]
  );

  const principalParts = splitAmountAcrossPeriods(totalPrincipal, tenure);
  const interestParts = splitAmountAcrossPeriods(totalInterest, tenure);
  const alreadyPaid = Math.min(tenure, Math.max(0, Math.round(input.already_paid_months || 0)));

  for (let i = 1; i <= tenure; i++) {
    const dueDate = addMonthsYMD(input.start_date, i, dueDay);
    // Admin fees are billed on the first installment slice if not paid upfront
    const sliceFee = i === 1 ? adminFees : 0;
    const monthlyPrincipal = principalParts[i - 1];
    const monthlyInterest = interestParts[i - 1];
    const totalSlice = Number((monthlyPrincipal + monthlyInterest + sliceFee).toFixed(2));
    const paidAlready = i <= alreadyPaid;

    await db.runAsync(
      `INSERT INTO installment_schedules (
        id, plan_id, installment_number, due_date, principal_amount, interest_amount, fee_amount, total_amount,
        status, paid_at, created_at, updated_at, sync_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending');`,
      [
        generateUUID(),
        planId,
        i,
        dueDate,
        monthlyPrincipal,
        monthlyInterest,
        sliceFee,
        totalSlice,
        paidAlready ? 'paid' : 'upcoming',
        paidAlready ? `${dueDate}T00:00:00.000Z` : null,
        ts,
        ts,
      ]
    );
  }

  if (alreadyPaid >= tenure) {
    await db.runAsync(
      `UPDATE installment_plans SET status = 'completed', updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
      [ts, planId]
    );
  }

  // A Card plan takes over any amount already marked as installment on that card,
  // so the same principal is not held twice.
  if (input.source_type === 'credit_card' && input.credit_card_id && alreadyPaid < tenure) {
    const remainingRow = await db.getFirstAsync<{ principal: number }>(
      `SELECT COALESCE(SUM(principal_amount), 0) as principal
       FROM installment_schedules
       WHERE plan_id = ? AND deleted_at IS NULL AND status = 'upcoming';`,
      [planId]
    );
    const remainingPrincipal = Number(remainingRow?.principal) || 0;
    const card = await db.getFirstAsync<{ installment_balance: number }>(
      'SELECT installment_balance FROM credit_cards WHERE id = ?;',
      [input.credit_card_id]
    );
    const held = Number(card?.installment_balance) || 0;
    if (held > 0) {
      const nextHold = Number(Math.max(0, held - remainingPrincipal).toFixed(2));
      await db.runAsync(
        `UPDATE credit_cards SET installment_balance = ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
        [nextHold, ts, input.credit_card_id]
      );
    }
  }

  // Optional immediate deduction of down payment from linked payment source
  if (input.deduct_down_payment_now && input.down_payment > 0 && input.default_payment_source_id) {
    let downCharge = input.down_payment;
    if (input.default_payment_source_type === 'debit') {
      const acc = await db.getFirstAsync<{ currency_code: string }>(
        'SELECT currency_code FROM debit_accounts WHERE id = ?;',
        [input.default_payment_source_id]
      );
      if (acc) downCharge = convertMoney(input.down_payment, input.currency_code, acc.currency_code, rates);
      await db.runAsync(
        `UPDATE debit_accounts SET current_balance = current_balance - ?, updated_at = ? WHERE id = ?;`,
        [downCharge, ts, input.default_payment_source_id]
      );
    } else {
      const card = await db.getFirstAsync<{ currency_code: string }>(
        'SELECT currency_code FROM credit_cards WHERE id = ?;',
        [input.default_payment_source_id]
      );
      if (card) downCharge = convertMoney(input.down_payment, input.currency_code, card.currency_code, rates);
      await db.runAsync(
        `UPDATE credit_cards SET unbilled_balance = unbilled_balance + ?, updated_at = ? WHERE id = ?;`,
        [downCharge, ts, input.default_payment_source_id]
      );
    }

    await db.runAsync(
      `INSERT INTO transactions (
        id, title, type, amount, to_amount, currency_code, exchange_rate, category, date, notes,
        from_account_type, from_account_id, created_at, updated_at, sync_status
      ) VALUES (?, ?, 'installment_payment', ?, ?, ?, ?, ?, ?, 'Upfront down payment', ?, ?, ?, ?, 'pending');`,
      [
        generateUUID(),
        `${input.title} - Down Payment`,
        input.down_payment,
        downCharge !== input.down_payment ? downCharge : null,
        input.currency_code,
        rates[input.currency_code] || 1,
        'Down Payment',
        input.start_date,
        input.default_payment_source_type,
        input.default_payment_source_id,
        ts,
        ts,
      ]
    );
  }

  return planId;
}

export async function updateInstallmentPlan(
  id: string,
  input: {
    title: string;
    merchant_or_lender: string;
    day_of_month_due: number;
    default_payment_source_type: PaymentSourceType;
    default_payment_source_id: string | null;
    interest_rate_annual?: number;
    fee_rate?: number;
    purchase_price?: number;
    tenure_months?: number;
    start_date?: string;
    already_paid_months?: number;
  }
): Promise<void> {
  const db = await getDatabase();
  const ts = nowISO();
  const dueDay = clampPlanDay(input.day_of_month_due);
  const existing = await db.getFirstAsync<InstallmentPlan>(
    'SELECT * FROM installment_plans WHERE id = ? AND deleted_at IS NULL;',
    [id]
  );
  if (!existing) return;

  const purchasePrice =
    input.purchase_price != null ? Math.max(0, Number(input.purchase_price) || 0) : existing.purchase_price;
  const tenure =
    input.tenure_months != null ? Math.max(1, Math.round(input.tenure_months)) : existing.tenure_months;
  const startDate =
    input.start_date && /^\d{4}-\d{2}-\d{2}$/.test(input.start_date) ? input.start_date : existing.start_date;
  const totalPrincipal = Math.max(0, purchasePrice - existing.down_payment);

  await db.runAsync(
    `UPDATE installment_plans
     SET title = ?, merchant_or_lender = ?, day_of_month_due = ?,
         default_payment_source_type = ?, default_payment_source_id = ?,
         purchase_price = ?, total_principal = ?, tenure_months = ?, start_date = ?,
         updated_at = ?, sync_status = 'pending'
     WHERE id = ?;`,
    [
      input.title.trim(),
      input.merchant_or_lender.trim() || 'Merchant',
      dueDay,
      input.default_payment_source_type,
      input.default_payment_source_id,
      purchasePrice,
      totalPrincipal,
      tenure,
      startDate,
      ts,
      id,
    ]
  );

  const structureChanged =
    input.purchase_price != null ||
    input.tenure_months != null ||
    input.start_date != null ||
    input.already_paid_months != null;

  if (structureChanged) {
    await rebuildPlanSchedule({
      planId: id,
      startDate,
      dueDay,
      tenure,
      alreadyPaidMonths: input.already_paid_months,
      ts,
    });
  } else {
    // Unpaid months follow the new payment day. Paid months keep the date they were paid.
    const openSlices = await db.getAllAsync<InstallmentSchedule>(
      `SELECT * FROM installment_schedules
       WHERE plan_id = ? AND deleted_at IS NULL AND status = 'upcoming';`,
      [id]
    );
    for (const slice of openSlices) {
      const nextDue = addMonthsYMD(slice.due_date, 0, dueDay);
      if (nextDue === slice.due_date) continue;
      await db.runAsync(
        `UPDATE installment_schedules
         SET due_date = ?, updated_at = ?, sync_status = 'pending'
         WHERE id = ?;`,
        [nextDue, ts, slice.id]
      );
    }
  }

  if (input.interest_rate_annual == null && input.fee_rate == null && !structureChanged) return;

  const plan = await db.getFirstAsync<InstallmentPlan>(
    'SELECT * FROM installment_plans WHERE id = ? AND deleted_at IS NULL;',
    [id]
  );
  if (!plan) return;

  const interestRate = Math.max(0, Number(input.interest_rate_annual ?? plan.interest_rate_annual) || 0);
  const feeRate = Math.max(0, Number(input.fee_rate ?? plan.fee_rate) || 0);
  const charges = planChargesFromRates({
    principal: plan.total_principal,
    months: plan.tenure_months,
    interest_rate_annual: interestRate,
    fee_rate: feeRate,
  });

  await db.runAsync(
    `UPDATE installment_plans
     SET interest_rate_annual = ?, fee_rate = ?, total_interest = ?, admin_fees = ?, updated_at = ?, sync_status = 'pending'
     WHERE id = ?;`,
    [interestRate, feeRate, charges.total_interest, charges.admin_fees, ts, id]
  );

  const schedules = await db.getAllAsync<InstallmentSchedule>(
    'SELECT * FROM installment_schedules WHERE plan_id = ? AND deleted_at IS NULL ORDER BY installment_number ASC;',
    [id]
  );
  const upcoming = schedules.filter((slice) => slice.status === 'upcoming');
  if (upcoming.length === 0) {
    await checkAndCompletePlan(id);
    return;
  }

  const untouched = schedules.filter((slice) => slice.status !== 'upcoming');
  const rebuildWholePlan = untouched.length === 0;
  const remainingPrincipal = rebuildWholePlan
    ? plan.total_principal
    : Math.max(
        0,
        Number(
          (
            plan.total_principal - untouched.reduce((sum, slice) => sum + slice.principal_amount, 0)
          ).toFixed(2)
        )
      );
  const monthsLeft = upcoming.length;
  const remainingInterest = rebuildWholePlan
    ? charges.total_interest
    : Number((remainingPrincipal * (interestRate / 100) * (monthsLeft / 12)).toFixed(2));
  const principalParts = splitAmountAcrossPeriods(remainingPrincipal, monthsLeft);
  const interestParts = splitAmountAcrossPeriods(remainingInterest, monthsLeft);
  const firstSlice = schedules[0];
  const feeStillOpen = firstSlice?.status === 'upcoming';

  for (let i = 0; i < upcoming.length; i++) {
    const slice = upcoming[i];
    const monthlyPrincipal = principalParts[i];
    const monthlyInterest = interestParts[i];
    const fee =
      feeStillOpen && slice.installment_number === 1
        ? charges.admin_fees
        : slice.installment_number === 1
          ? slice.fee_amount
          : 0;
    const total = Number((monthlyPrincipal + monthlyInterest + fee).toFixed(2));
    await db.runAsync(
      `UPDATE installment_schedules
       SET principal_amount = ?, interest_amount = ?, fee_amount = ?, total_amount = ?, updated_at = ?, sync_status = 'pending'
       WHERE id = ?;`,
      [monthlyPrincipal, monthlyInterest, fee, total, ts, slice.id]
    );
  }

  const remaining = await db.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) as count FROM installment_schedules
     WHERE plan_id = ? AND deleted_at IS NULL AND status IN ('upcoming', 'billed_to_statement');`,
    [id]
  );
  await db.runAsync(
    `UPDATE installment_plans SET status = ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
    [remaining && remaining.count > 0 ? 'active' : 'completed', ts, id]
  );
}

async function rebuildPlanSchedule(input: {
  planId: string;
  startDate: string;
  dueDay: number;
  tenure: number;
  alreadyPaidMonths?: number;
  ts: string;
}): Promise<void> {
  const db = await getDatabase();
  const schedules = await db.getAllAsync<InstallmentSchedule>(
    'SELECT * FROM installment_schedules WHERE plan_id = ? AND deleted_at IS NULL ORDER BY installment_number ASC;',
    [input.planId]
  );
  const byNumber = new Map(schedules.map((slice) => [slice.installment_number, slice]));
  const paidWithMoney = schedules.filter((slice) => slice.transaction_id).length;
  if (input.tenure < paidWithMoney) {
    throw new Error(t('This plan already has more paid months than that length.'));
  }
  const alreadyPaid = Math.min(
    input.tenure,
    Math.max(paidWithMoney, Math.max(0, Math.round(input.alreadyPaidMonths ?? paidWithMoney)))
  );

  for (const slice of schedules) {
    if (slice.installment_number > input.tenure) {
      if (slice.transaction_id) {
        throw new Error(t('This plan already has more paid months than that length.'));
      }
      await db.runAsync(
        `UPDATE installment_schedules SET deleted_at = ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
        [input.ts, input.ts, slice.id]
      );
    }
  }

  for (let i = 1; i <= input.tenure; i++) {
    const dueDate = addMonthsYMD(input.startDate, i, input.dueDay);
    const existing = byNumber.get(i);
    const shouldBePaid = i <= alreadyPaid;
    if (!existing) {
      await db.runAsync(
        `INSERT INTO installment_schedules (
          id, plan_id, installment_number, due_date, principal_amount, interest_amount, fee_amount, total_amount,
          status, paid_at, created_at, updated_at, sync_status
        ) VALUES (?, ?, ?, ?, 0, 0, 0, 0, ?, ?, ?, ?, 'pending');`,
        [
          generateUUID(),
          input.planId,
          i,
          dueDate,
          shouldBePaid ? 'paid' : 'upcoming',
          shouldBePaid ? `${dueDate}T00:00:00.000Z` : null,
          input.ts,
          input.ts,
        ]
      );
      continue;
    }
    if (existing.transaction_id) {
      continue;
    }
    if (shouldBePaid) {
      await db.runAsync(
        `UPDATE installment_schedules
         SET due_date = ?, status = 'paid', paid_at = ?, updated_at = ?, sync_status = 'pending'
         WHERE id = ?;`,
        [existing.status === 'paid' ? existing.due_date : dueDate, existing.paid_at || `${dueDate}T00:00:00.000Z`, input.ts, existing.id]
      );
    } else {
      await db.runAsync(
        `UPDATE installment_schedules
         SET due_date = ?, status = 'upcoming', paid_at = NULL, transaction_id = NULL, updated_at = ?, sync_status = 'pending'
         WHERE id = ?;`,
        [dueDate, input.ts, existing.id]
      );
    }
  }
}

export async function deleteInstallmentPlan(id: string): Promise<void> {
  const db = await getDatabase();
  const ts = nowISO();
  await db.runAsync(
    `UPDATE installment_plans SET deleted_at = ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
    [ts, ts, id]
  );
  await db.runAsync(
    `UPDATE installment_schedules SET deleted_at = ?, updated_at = ?, sync_status = 'pending' WHERE plan_id = ?;`,
    [ts, ts, id]
  );
}

async function checkAndCompletePlan(planId: string): Promise<void> {
  const db = await getDatabase();
  const remaining = await db.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) as count
     FROM installment_schedules
     WHERE plan_id = ? AND deleted_at IS NULL AND status IN ('upcoming', 'billed_to_statement');`,
    [planId]
  );
  if (!remaining || remaining.count === 0) {
    await db.runAsync(
      `UPDATE installment_plans SET status = 'completed', updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
      [nowISO(), planId]
    );
  }
}

export async function payInstallmentSlice(input: {
  schedule_id: string;
  payment_source_type?: PaymentSourceType;
  payment_source_id?: string | null;
}): Promise<void> {
  const db = await getDatabase();
  const ts = nowISO();
  const rates = await getRateMap();

  const slice = await db.getFirstAsync<InstallmentSchedule>(
    'SELECT * FROM installment_schedules WHERE id = ?;',
    [input.schedule_id]
  );
  if (!slice || slice.status === 'paid' || slice.status === 'settled_early') return;

  const plan = await db.getFirstAsync<InstallmentPlan>(
    'SELECT * FROM installment_plans WHERE id = ?;',
    [slice.plan_id]
  );
  if (!plan) return;

  // If this is a credit-card installment slice that hasn't been billed yet, paying or billing it:
  const sourceType = input.payment_source_type || plan.default_payment_source_type;
  const sourceId = input.payment_source_id !== undefined ? input.payment_source_id : plan.default_payment_source_id;

  let charge = slice.total_amount;
  if (sourceId) {
    if (sourceType === 'debit') {
      const acc = await db.getFirstAsync<{ currency_code: string }>(
        'SELECT currency_code FROM debit_accounts WHERE id = ?;',
        [sourceId]
      );
      if (acc) charge = convertMoney(slice.total_amount, plan.currency_code, acc.currency_code, rates);
      await db.runAsync(
        `UPDATE debit_accounts SET current_balance = current_balance - ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
        [charge, ts, sourceId]
      );
    } else if (sourceType === 'credit_card') {
      const card = await db.getFirstAsync<{ currency_code: string }>(
        'SELECT currency_code FROM credit_cards WHERE id = ?;',
        [sourceId]
      );
      if (card) charge = convertMoney(slice.total_amount, plan.currency_code, card.currency_code, rates);
      await db.runAsync(
        `UPDATE credit_cards SET unbilled_balance = unbilled_balance + ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
        [charge, ts, sourceId]
      );
    }
  }

  // If the slice was previously billed to a credit card statement, also reduce that card's statement balance
  if (plan.source_type === 'credit_card' && plan.credit_card_id && slice.status === 'billed_to_statement') {
    await db.runAsync(
      `UPDATE credit_cards
       SET current_statement_balance = MAX(0, current_statement_balance - ?), updated_at = ?
       WHERE id = ?;`,
      [slice.total_amount, ts, plan.credit_card_id]
    );
  }

  const txId = generateUUID();
  await db.runAsync(
    `INSERT INTO transactions (
      id, title, type, amount, to_amount, currency_code, exchange_rate, category, date, notes,
      from_account_type, from_account_id, installment_schedule_id,
      created_at, updated_at, sync_status
    ) VALUES (?, ?, 'installment_payment', ?, ?, ?, ?, 'Installment', ?, ?, ?, ?, ?, ?, ?, 'pending');`,
    [
      txId,
      `${plan.title} (#${slice.installment_number}/${plan.tenure_months})`,
      slice.total_amount,
      charge !== slice.total_amount ? charge : null,
      plan.currency_code,
      rates[plan.currency_code] || 1,
      todayYMD(),
      `Installment #${slice.installment_number} for ${plan.merchant_or_lender}`,
      sourceType,
      sourceId,
      slice.id,
      ts,
      ts,
    ]
  );

  await db.runAsync(
    `UPDATE installment_schedules
     SET status = 'paid', paid_at = ?, transaction_id = ?, updated_at = ?, sync_status = 'pending'
     WHERE id = ?;`,
    [ts, txId, ts, slice.id]
  );

  await checkAndCompletePlan(plan.id);
}

/**
 * Early Settlement Engine for Microfinance, Credit Card, or Standalone installment plans.
 * Computes payoff amount = remaining principal + remaining interest * (1 - interestRebatePercent/100) + earlyPenaltyFee
 */
export async function settleInstallmentPlanEarly(input: {
  plan_id: string;
  interest_rebate_percent: number; // e.g. 100% waives all remaining future interest, 50% waives half
  early_penalty_fee: number;
  payment_source_type: PaymentSourceType;
  payment_source_id: string;
}): Promise<number> {
  const db = await getDatabase();
  const ts = nowISO();
  const rates = await getRateMap();

  const plan = await db.getFirstAsync<InstallmentPlan>(
    'SELECT * FROM installment_plans WHERE id = ?;',
    [input.plan_id]
  );
  if (!plan) throw new Error(t('Installment plan not found'));

  const unpaidSlices = await db.getAllAsync<InstallmentSchedule>(
    `SELECT * FROM installment_schedules
     WHERE plan_id = ? AND deleted_at IS NULL AND status IN ('upcoming', 'billed_to_statement');`,
    [input.plan_id]
  );

  if (unpaidSlices.length === 0) return 0;

  const remainingPrincipal = unpaidSlices.reduce((acc, s) => acc + s.principal_amount, 0);
  // Interest rebate waives remaining interest only; admin fees stay unless separately waived.
  const remainingInterest = unpaidSlices.reduce((acc, s) => acc + s.interest_amount, 0);
  const remainingFees = unpaidSlices.reduce((acc, s) => acc + s.fee_amount, 0);
  const rebateRatio = Math.min(100, Math.max(0, input.interest_rebate_percent)) / 100;
  const discountedInterest = remainingInterest * (1 - rebateRatio);
  const finalSettlementAmount = Number(
    (remainingPrincipal + discountedInterest + remainingFees + input.early_penalty_fee).toFixed(2)
  );

  let settleCharge = finalSettlementAmount;
  if (input.payment_source_type === 'debit') {
    const acc = await db.getFirstAsync<{ currency_code: string }>(
      'SELECT currency_code FROM debit_accounts WHERE id = ?;',
      [input.payment_source_id]
    );
    if (acc) settleCharge = convertMoney(finalSettlementAmount, plan.currency_code, acc.currency_code, rates);
    await db.runAsync(
      `UPDATE debit_accounts SET current_balance = current_balance - ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
      [settleCharge, ts, input.payment_source_id]
    );
  } else {
    const card = await db.getFirstAsync<{ currency_code: string }>(
      'SELECT currency_code FROM credit_cards WHERE id = ?;',
      [input.payment_source_id]
    );
    if (card) settleCharge = convertMoney(finalSettlementAmount, plan.currency_code, card.currency_code, rates);
    await db.runAsync(
      `UPDATE credit_cards SET unbilled_balance = unbilled_balance + ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
      [settleCharge, ts, input.payment_source_id]
    );
  }

  const txId = generateUUID();
  await db.runAsync(
    `INSERT INTO transactions (
      id, title, type, amount, to_amount, currency_code, exchange_rate, category, date, notes,
      from_account_type, from_account_id, created_at, updated_at, sync_status
    ) VALUES (?, ?, 'installment_payment', ?, ?, ?, ?, 'Early Settlement', ?, ?, ?, ?, ?, ?, 'pending');`,
    [
      txId,
      `${plan.title} (Early Settlement)`,
      finalSettlementAmount,
      settleCharge !== finalSettlementAmount ? settleCharge : null,
      plan.currency_code,
      rates[plan.currency_code] || 1,
      todayYMD(),
      `Settled ${unpaidSlices.length} remaining slices early (${input.interest_rebate_percent}% interest rebate)`,
      input.payment_source_type,
      input.payment_source_id,
      ts,
      ts,
    ]
  );

  for (const s of unpaidSlices) {
    await db.runAsync(
      `UPDATE installment_schedules
       SET status = 'settled_early', paid_at = ?, transaction_id = ?, updated_at = ?, sync_status = 'pending'
       WHERE id = ?;`,
      [ts, txId, ts, s.id]
    );
  }

  await db.runAsync(
    `UPDATE installment_plans SET status = 'settled_early', updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
    [ts, plan.id]
  );

  return finalSettlementAmount;
}

export async function recordTransaction(input: {
  title: string;
  type: 'income' | 'expense' | 'transfer';
  amount: number;
  to_amount?: number | null;
  currency_code: string;
  category: string;
  date?: string;
  notes?: string;
  from_account_type?: PaymentSourceType | null;
  from_account_id?: string | null;
  to_account_type?: PaymentSourceType | null;
  to_account_id?: string | null;
}): Promise<string> {
  const db = await getDatabase();
  const ts = nowISO();
  const txId = generateUUID();
  const rates = await getRateMap();
  const txDate = input.date || todayYMD();
  let credited = input.amount;
  let incomeToAmount: number | null = null;

  if (input.type === 'transfer' && input.from_account_id && input.to_account_id) {
    const fromAcc = await db.getFirstAsync<{ currency_code: string }>(
      'SELECT currency_code FROM debit_accounts WHERE id = ?;',
      [input.from_account_id]
    );
    const toAcc = await db.getFirstAsync<{ currency_code: string }>(
      'SELECT currency_code FROM debit_accounts WHERE id = ?;',
      [input.to_account_id]
    );
    if (fromAcc && toAcc && fromAcc.currency_code === toAcc.currency_code) {
      // Same currency: credit what was debited (ignore a mismatched to_amount).
      credited = input.amount;
    } else if (input.to_amount && input.to_amount > 0) {
      credited = input.to_amount;
    } else if (fromAcc && toAcc) {
      credited = convertMoney(input.amount, fromAcc.currency_code, toAcc.currency_code, rates);
    }
  }

  if (input.type === 'income' && input.to_account_type === 'debit' && input.to_account_id) {
    const acc = await db.getFirstAsync<{ currency_code: string }>(
      'SELECT currency_code FROM debit_accounts WHERE id = ?;',
      [input.to_account_id]
    );
    credited = acc
      ? convertMoney(input.amount, input.currency_code, acc.currency_code, rates)
      : input.amount;
    incomeToAmount = acc && acc.currency_code !== input.currency_code ? credited : null;
    await db.runAsync(
      `UPDATE debit_accounts SET current_balance = current_balance + ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
      [credited, ts, input.to_account_id]
    );
  } else if (input.type === 'expense') {
    if (input.from_account_type === 'debit' && input.from_account_id) {
      const acc = await db.getFirstAsync<{ currency_code: string }>(
        'SELECT currency_code FROM debit_accounts WHERE id = ?;',
        [input.from_account_id]
      );
      const charge = acc
        ? convertMoney(input.amount, input.currency_code, acc.currency_code, rates)
        : input.amount;
      incomeToAmount = acc && acc.currency_code !== input.currency_code ? charge : null;
      await db.runAsync(
        `UPDATE debit_accounts SET current_balance = current_balance - ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
        [charge, ts, input.from_account_id]
      );
    } else if (input.from_account_type === 'credit_card' && input.from_account_id) {
      const card = await db.getFirstAsync<{ currency_code: string }>(
        'SELECT currency_code FROM credit_cards WHERE id = ?;',
        [input.from_account_id]
      );
      const charge = card
        ? convertMoney(input.amount, input.currency_code, card.currency_code, rates)
        : input.amount;
      incomeToAmount = card && card.currency_code !== input.currency_code ? charge : null;
      await db.runAsync(
        `UPDATE credit_cards SET unbilled_balance = unbilled_balance + ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
        [charge, ts, input.from_account_id]
      );
    }
  } else if (input.type === 'transfer') {
    if (input.from_account_type === 'debit' && input.from_account_id) {
      await db.runAsync(
        `UPDATE debit_accounts SET current_balance = current_balance - ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
        [input.amount, ts, input.from_account_id]
      );
    }
    if (input.to_account_type === 'debit' && input.to_account_id) {
      await db.runAsync(
        `UPDATE debit_accounts SET current_balance = current_balance + ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
        [credited, ts, input.to_account_id]
      );
    }
  }

  await db.runAsync(
    `INSERT INTO transactions (
      id, title, type, amount, to_amount, currency_code, exchange_rate, category, date, notes,
      from_account_type, from_account_id, to_account_type, to_account_id,
      created_at, updated_at, sync_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending');`,
    [
      txId,
      input.title.trim(),
      input.type,
      input.amount,
      input.type === 'transfer' ? credited : incomeToAmount,
      input.currency_code,
      rates[input.currency_code] || 1,
      input.category,
      txDate,
      input.notes || '',
      input.from_account_type || null,
      input.from_account_id || null,
      input.to_account_type || null,
      input.to_account_id || null,
      ts,
      ts,
    ]
  );

  return txId;
}

export async function getRecentTransactions(limit = 50): Promise<Transaction[]> {
  const db = await getDatabase();
  return db.getAllAsync<Transaction>(
    'SELECT * FROM transactions WHERE deleted_at IS NULL ORDER BY date DESC, created_at DESC LIMIT ?;',
    [limit]
  );
}

/** Every entry in the active space, newest first, for the history screen. */
export async function getAllTransactions(): Promise<Transaction[]> {
  const db = await getDatabase();
  return db.getAllAsync<Transaction>(
    'SELECT * FROM transactions WHERE deleted_at IS NULL ORDER BY date DESC, created_at DESC;'
  );
}

/**
 * Card bill, plan and savings payments also changed a card statement, plan
 * schedule or holding. The amount stays as recorded; deleting the entry
 * reverses those balances.
 */
const LOCKED_ENTRY_TYPES: Transaction['type'][] = [
  'cc_payment',
  'installment_payment',
  'investment_buy',
  'investment_sell',
];
export function isLockedEntry(type: Transaction['type']): boolean {
  return LOCKED_ENTRY_TYPES.includes(type);
}

/** Buying a holding can still be undone by deleting the holding itself. */
export function canDeleteEntry(type: Transaction['type']): boolean {
  return type !== 'investment_buy';
}

type BalanceSide = Pick<
  Transaction,
  'type' | 'amount' | 'to_amount' | 'from_account_type' | 'from_account_id' | 'to_account_type' | 'to_account_id'
>;

/**
 * Applies (sign 1) or reverses (sign -1) an everyday entry's effect on account
 * balances. Bill and plan payments are left alone, as before.
 */
async function applyEntryBalance(db: Awaited<ReturnType<typeof getDatabase>>, tx: BalanceSide, sign: 1 | -1, ts: string) {
  const amt = tx.amount * sign;
  const charged = accountCharge(tx) * sign;
  if (tx.type === 'expense') {
    if (tx.from_account_type === 'debit' && tx.from_account_id) {
      await db.runAsync(
        `UPDATE debit_accounts SET current_balance = current_balance - ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
        [charged, ts, tx.from_account_id]
      );
    } else if (tx.from_account_type === 'credit_card' && tx.from_account_id) {
      await db.runAsync(
        `UPDATE credit_cards SET unbilled_balance = MAX(0, unbilled_balance + ?), updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
        [charged, ts, tx.from_account_id]
      );
    }
  } else if (tx.type === 'income' || tx.type === 'investment_yield') {
    if (tx.to_account_type === 'debit' && tx.to_account_id) {
      const credited =
        (tx.to_amount && tx.to_amount > 0 ? tx.to_amount : tx.amount) * sign;
      await db.runAsync(
        `UPDATE debit_accounts SET current_balance = current_balance + ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
        [credited, ts, tx.to_account_id]
      );
    }
  } else if (tx.type === 'transfer') {
    const credited = (tx.to_amount && tx.to_amount > 0 ? tx.to_amount : tx.amount) * sign;
    if (tx.from_account_id) {
      await db.runAsync(
        `UPDATE debit_accounts SET current_balance = current_balance - ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
        [amt, ts, tx.from_account_id]
      );
    }
    if (tx.to_account_id) {
      await db.runAsync(
        `UPDATE debit_accounts SET current_balance = current_balance + ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
        [credited, ts, tx.to_account_id]
      );
    }
  }
}

export async function updateTransaction(
  id: string,
  input: {
    title: string;
    amount: number;
    category: string;
    date: string;
    notes?: string;
    /** Optional account change, for expense / income / transfer entries. */
    from_account_type?: PaymentSourceType | null;
    from_account_id?: string | null;
    to_account_id?: string | null;
  }
): Promise<void> {
  const db = await getDatabase();
  const ts = nowISO();
  const existing = await db.getFirstAsync<Transaction>(
    'SELECT * FROM transactions WHERE id = ? AND deleted_at IS NULL;',
    [id]
  );
  if (!existing) return;
  if (isLockedEntry(existing.type) && Math.abs(input.amount - existing.amount) > 0.0001) {
    throw new Error(t('The amount of this payment can’t be changed here.'));
  }

  const canMove = existing.type === 'expense' || existing.type === 'income' || existing.type === 'transfer';
  let nextToAmount = existing.to_amount ?? null;
  if (existing.type === 'transfer') {
    const fromId = canMove && input.from_account_id !== undefined ? input.from_account_id : existing.from_account_id;
    const toId = canMove && input.to_account_id !== undefined ? input.to_account_id : existing.to_account_id;
    const fromAcc = fromId
      ? await db.getFirstAsync<{ currency_code: string }>('SELECT currency_code FROM debit_accounts WHERE id = ?;', [fromId])
      : null;
    const toAcc = toId
      ? await db.getFirstAsync<{ currency_code: string }>('SELECT currency_code FROM debit_accounts WHERE id = ?;', [toId])
      : null;
    const rates = await getRateMap();
    nextToAmount =
      fromAcc && toAcc
        ? convertMoney(input.amount, fromAcc.currency_code, toAcc.currency_code, rates)
        : input.amount;
  } else if (existing.type === 'income') {
    const toId = canMove && input.to_account_id !== undefined ? input.to_account_id : existing.to_account_id;
    const toAcc = toId
      ? await db.getFirstAsync<{ currency_code: string }>('SELECT currency_code FROM debit_accounts WHERE id = ?;', [toId])
      : null;
    const rates = await getRateMap();
    const credited = toAcc
      ? convertMoney(input.amount, existing.currency_code, toAcc.currency_code, rates)
      : input.amount;
    nextToAmount = toAcc && toAcc.currency_code !== existing.currency_code ? credited : null;
  } else if (existing.type === 'expense') {
    const fromType =
      canMove && input.from_account_type !== undefined ? input.from_account_type : existing.from_account_type;
    const fromId = canMove && input.from_account_id !== undefined ? input.from_account_id : existing.from_account_id;
    const rates = await getRateMap();
    let sourceCurrency: string | null = null;
    if (fromType === 'debit' && fromId) {
      sourceCurrency =
        (await db.getFirstAsync<{ currency_code: string }>('SELECT currency_code FROM debit_accounts WHERE id = ?;', [fromId]))
          ?.currency_code ?? null;
    } else if (fromType === 'credit_card' && fromId) {
      sourceCurrency =
        (await db.getFirstAsync<{ currency_code: string }>('SELECT currency_code FROM credit_cards WHERE id = ?;', [fromId]))
          ?.currency_code ?? null;
    }
    const charged = sourceCurrency
      ? convertMoney(input.amount, existing.currency_code, sourceCurrency, rates)
      : input.amount;
    nextToAmount = sourceCurrency && sourceCurrency !== existing.currency_code ? charged : null;
  }
  const next: BalanceSide = {
    type: existing.type,
    amount: input.amount,
    to_amount: nextToAmount,
    from_account_type:
      canMove && input.from_account_type !== undefined ? input.from_account_type : existing.from_account_type,
    from_account_id: canMove && input.from_account_id !== undefined ? input.from_account_id : existing.from_account_id,
    to_account_type: existing.to_account_type,
    to_account_id: canMove && input.to_account_id !== undefined ? input.to_account_id : existing.to_account_id,
  };
  if (existing.type === 'transfer' && next.from_account_id && next.from_account_id === next.to_account_id) {
    throw new Error(t('Pick two different accounts.'));
  }
  const moved =
    next.from_account_type !== existing.from_account_type ||
    next.from_account_id !== existing.from_account_id ||
    next.to_account_id !== existing.to_account_id;

  const delta = input.amount - existing.amount;
  if (moved || existing.type === 'transfer') {
    // Undo the old account's change in full, then apply the entry to the new one.
    await applyEntryBalance(db, existing, -1, ts);
    await applyEntryBalance(db, next, 1, ts);
  } else if (delta !== 0) {
    if (existing.type === 'expense') {
      const chargeDelta = accountCharge({ amount: input.amount, to_amount: nextToAmount }) - accountCharge(existing);
      if (existing.from_account_type === 'debit' && existing.from_account_id) {
        await db.runAsync(
          `UPDATE debit_accounts SET current_balance = current_balance - ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
          [chargeDelta, ts, existing.from_account_id]
        );
      } else if (existing.from_account_type === 'credit_card' && existing.from_account_id) {
        await db.runAsync(
          `UPDATE credit_cards SET unbilled_balance = MAX(0, unbilled_balance + ?), updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
          [chargeDelta, ts, existing.from_account_id]
        );
      }
    } else if (existing.type === 'income' || existing.type === 'investment_yield') {
      if (existing.to_account_type === 'debit' && existing.to_account_id) {
        let creditDelta = delta;
        if (existing.type === 'income') {
          const acc = await db.getFirstAsync<{ currency_code: string }>(
            'SELECT currency_code FROM debit_accounts WHERE id = ?;',
            [existing.to_account_id]
          );
          const rates = await getRateMap();
          const oldCredited =
            existing.to_amount && existing.to_amount > 0 ? existing.to_amount : existing.amount;
          const newCredited = acc
            ? convertMoney(input.amount, existing.currency_code, acc.currency_code, rates)
            : input.amount;
          creditDelta = newCredited - oldCredited;
          nextToAmount = acc && acc.currency_code !== existing.currency_code ? newCredited : null;
        }
        await db.runAsync(
          `UPDATE debit_accounts SET current_balance = current_balance + ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
          [creditDelta, ts, existing.to_account_id]
        );
      }
    }
  }

  await db.runAsync(
    `UPDATE transactions
     SET title = ?, amount = ?, to_amount = ?, category = ?, date = ?, notes = ?,
         from_account_type = ?, from_account_id = ?, to_account_id = ?,
         updated_at = ?, sync_status = 'pending'
     WHERE id = ?;`,
    [
      input.title.trim(),
      input.amount,
      existing.type === 'transfer' || existing.type === 'income' || existing.type === 'expense'
        ? nextToAmount
        : existing.to_amount ?? null,
      input.category.trim() || existing.category,
      input.date.trim() || existing.date,
      input.notes ?? existing.notes,
      next.from_account_type,
      next.from_account_id,
      next.to_account_id,
      ts,
      id,
    ]
  );
}

async function reverseCardPayment(db: Awaited<ReturnType<typeof getDatabase>>, tx: Transaction, ts: string) {
  const bankCharge = accountCharge(tx);
  if (tx.from_account_id) {
    await db.runAsync(
      `UPDATE debit_accounts SET current_balance = current_balance + ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
      [bankCharge, ts, tx.from_account_id]
    );
  }
  const cardId = tx.to_account_id;
  if (!cardId) return;
  const fromUnbilled = Math.max(0, Number(tx.unbilled_amount) || 0);
  const fromStatement = Math.max(0, Number((tx.amount - fromUnbilled).toFixed(2)));
  await db.runAsync(
    `UPDATE credit_cards
     SET current_statement_balance = current_statement_balance + ?,
         unbilled_balance = unbilled_balance + ?,
         updated_at = ?, sync_status = 'pending'
     WHERE id = ?;`,
    [fromStatement, fromUnbilled, ts, cardId]
  );
  await db.runAsync(
    `UPDATE installment_schedules
     SET status = 'billed_to_statement', paid_at = NULL, transaction_id = NULL, updated_at = ?, sync_status = 'pending'
     WHERE transaction_id = ? AND deleted_at IS NULL;`,
    [ts, tx.id]
  );
  const plans = await db.getAllAsync<{ plan_id: string }>(
    `SELECT DISTINCT plan_id FROM installment_schedules WHERE deleted_at IS NULL AND status = 'billed_to_statement'
     AND plan_id IN (SELECT id FROM installment_plans WHERE credit_card_id = ?);`,
    [cardId]
  );
  for (const row of plans) {
    await db.runAsync(
      `UPDATE installment_plans SET status = 'active', updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
      [ts, row.plan_id]
    );
  }
}

async function applyCardPayment(db: Awaited<ReturnType<typeof getDatabase>>, tx: Transaction, ts: string) {
  const bankCharge = accountCharge(tx);
  if (tx.from_account_id) {
    await db.runAsync(
      `UPDATE debit_accounts SET current_balance = current_balance - ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
      [bankCharge, ts, tx.from_account_id]
    );
  }
  const cardId = tx.to_account_id;
  if (!cardId) return;
  const fromUnbilled = Math.max(0, Number(tx.unbilled_amount) || 0);
  const fromStatement = Math.max(0, Number((tx.amount - fromUnbilled).toFixed(2)));
  await db.runAsync(
    `UPDATE credit_cards
     SET current_statement_balance = MAX(0, current_statement_balance - ?),
         unbilled_balance = MAX(0, unbilled_balance - ?),
         updated_at = ?, sync_status = 'pending'
     WHERE id = ?;`,
    [fromStatement, fromUnbilled, ts, cardId]
  );
}

async function reversePlanPayment(db: Awaited<ReturnType<typeof getDatabase>>, tx: Transaction, ts: string) {
  const charge = accountCharge(tx);
  if (tx.from_account_type === 'debit' && tx.from_account_id) {
    await db.runAsync(
      `UPDATE debit_accounts SET current_balance = current_balance + ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
      [charge, ts, tx.from_account_id]
    );
  } else if (tx.from_account_type === 'credit_card' && tx.from_account_id) {
    await db.runAsync(
      `UPDATE credit_cards SET unbilled_balance = MAX(0, unbilled_balance - ?), updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
      [charge, ts, tx.from_account_id]
    );
  }
  const slices = await db.getAllAsync<InstallmentSchedule>(
    'SELECT * FROM installment_schedules WHERE transaction_id = ? AND deleted_at IS NULL;',
    [tx.id]
  );
  for (const slice of slices) {
    await db.runAsync(
      `UPDATE installment_schedules
       SET status = 'upcoming', paid_at = NULL, transaction_id = NULL, updated_at = ?, sync_status = 'pending'
       WHERE id = ?;`,
      [ts, slice.id]
    );
    await db.runAsync(
      `UPDATE installment_plans SET status = 'active', updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
      [ts, slice.plan_id]
    );
  }
}

async function applyPlanPayment(db: Awaited<ReturnType<typeof getDatabase>>, tx: Transaction, ts: string) {
  const charge = accountCharge(tx);
  if (tx.from_account_type === 'debit' && tx.from_account_id) {
    await db.runAsync(
      `UPDATE debit_accounts SET current_balance = current_balance - ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
      [charge, ts, tx.from_account_id]
    );
  } else if (tx.from_account_type === 'credit_card' && tx.from_account_id) {
    await db.runAsync(
      `UPDATE credit_cards SET unbilled_balance = unbilled_balance + ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
      [charge, ts, tx.from_account_id]
    );
  }
  if (tx.installment_schedule_id) {
    await db.runAsync(
      `UPDATE installment_schedules
       SET status = 'paid', paid_at = ?, transaction_id = ?, updated_at = ?, sync_status = 'pending'
       WHERE id = ?;`,
      [ts, tx.id, ts, tx.installment_schedule_id]
    );
    const slice = await db.getFirstAsync<InstallmentSchedule>(
      'SELECT * FROM installment_schedules WHERE id = ?;',
      [tx.installment_schedule_id]
    );
    if (slice) await checkAndCompletePlan(slice.plan_id);
    return;
  }
  if (tx.category === 'Early Settlement') {
    const plan = await db.getFirstAsync<InstallmentPlan>(
      `SELECT * FROM installment_plans WHERE deleted_at IS NULL AND title = ? ORDER BY updated_at DESC LIMIT 1;`,
      [tx.title.replace(/ \(Early Settlement\)$/, '')]
    );
    if (!plan) return;
    await db.runAsync(
      `UPDATE installment_schedules
       SET status = 'settled_early', paid_at = ?, transaction_id = ?, updated_at = ?, sync_status = 'pending'
       WHERE plan_id = ? AND deleted_at IS NULL AND status IN ('upcoming', 'billed_to_statement');`,
      [ts, tx.id, ts, plan.id]
    );
    await db.runAsync(
      `UPDATE installment_plans SET status = 'settled_early', updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
      [ts, plan.id]
    );
  }
}

async function reverseInvestmentSell(db: Awaited<ReturnType<typeof getDatabase>>, tx: Transaction, ts: string) {
  const credited = accountCharge(tx);
  if (tx.to_account_id) {
    await db.runAsync(
      `UPDATE debit_accounts SET current_balance = current_balance - ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
      [credited, ts, tx.to_account_id]
    );
  }
  if (!tx.investment_id) return;
  const inv = await db.getFirstAsync<Investment>('SELECT * FROM investments WHERE id = ?;', [tx.investment_id]);
  if (!inv) return;
  if (inv.deleted_at) {
    await db.runAsync(
      `UPDATE investments SET deleted_at = NULL, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
      [ts, inv.id]
    );
    return;
  }
  const acc = tx.to_account_id
    ? await db.getFirstAsync<DebitAccount>('SELECT * FROM debit_accounts WHERE id = ?;', [tx.to_account_id])
    : null;
  const rates = await getRateMap();
  const holdingAmount =
    acc && acc.currency_code !== inv.currency_code
      ? convertMoney(credited, acc.currency_code, inv.currency_code, rates)
      : credited;
  const newValuation = Number((inv.current_valuation + holdingAmount).toFixed(2));
  const ratio = newValuation > 0 ? holdingAmount / newValuation : 0;
  const newPrincipal =
    ratio < 1 ? Number((inv.principal_cost / (1 - ratio)).toFixed(2)) : inv.principal_cost;
  let metadataJson = inv.metadata_json;
  try {
    const meta = JSON.parse(inv.metadata_json || '{}') as InvestmentMetadata;
    if (typeof meta.weight_grams === 'number' && meta.weight_grams > 0 && ratio < 1) {
      meta.weight_grams = Number((meta.weight_grams / (1 - ratio)).toFixed(4));
      metadataJson = JSON.stringify(meta);
    }
  } catch {
    // Keep original metadata if it is not valid JSON.
  }
  await db.runAsync(
    `UPDATE investments
     SET current_valuation = ?, principal_cost = ?, metadata_json = ?, updated_at = ?, sync_status = 'pending'
     WHERE id = ?;`,
    [newValuation, newPrincipal, metadataJson, ts, inv.id]
  );
}

async function applyInvestmentSell(db: Awaited<ReturnType<typeof getDatabase>>, tx: Transaction, ts: string) {
  if (!tx.investment_id || !tx.to_account_id) return;
  const inv = await db.getFirstAsync<Investment>(
    'SELECT * FROM investments WHERE id = ? AND deleted_at IS NULL;',
    [tx.investment_id]
  );
  const credited = accountCharge(tx);
  await db.runAsync(
    `UPDATE debit_accounts SET current_balance = current_balance + ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
    [credited, ts, tx.to_account_id]
  );
  if (!inv) return;
  const metadata = parseInvestmentMetadata(inv.metadata_json);
  const valuation = holdingValuation(inv, metadata);
  const acc = await db.getFirstAsync<DebitAccount>('SELECT * FROM debit_accounts WHERE id = ?;', [tx.to_account_id]);
  const rates = await getRateMap();
  const holdingAmount =
    acc && acc.currency_code !== inv.currency_code
      ? convertMoney(credited, acc.currency_code, inv.currency_code, rates)
      : credited;
  const fullSell = valuation <= 0 || holdingAmount >= valuation - 0.005;
  if (fullSell) {
    await db.runAsync(
      `UPDATE investments SET deleted_at = ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
      [ts, ts, inv.id]
    );
    return;
  }
  const ratio = valuation > 0 ? holdingAmount / valuation : 1;
  const newValuation = Number((valuation - holdingAmount).toFixed(2));
  const newPrincipal = Number((Math.max(0, inv.principal_cost) * (1 - ratio)).toFixed(2));
  await db.runAsync(
    `UPDATE investments
     SET current_valuation = ?, principal_cost = ?, updated_at = ?, sync_status = 'pending'
     WHERE id = ?;`,
    [newValuation, newPrincipal, ts, inv.id]
  );
}

async function clearCollectedPayoutIfNeeded(db: Awaited<ReturnType<typeof getDatabase>>, tx: Transaction, ts: string) {
  if (tx.type !== 'investment_yield' || !tx.investment_id) return;
  const inv = await db.getFirstAsync<Investment>(
    'SELECT * FROM investments WHERE id = ?;',
    [tx.investment_id]
  );
  if (!inv) return;
  const meta = parseInvestmentMetadata(inv.metadata_json);
  if (meta.last_collected_payout_date && meta.last_collected_payout_date === tx.date) {
    const previous = previousCertificatePayoutDate(meta, tx.date);
    if (previous) meta.last_collected_payout_date = previous;
    else delete meta.last_collected_payout_date;
    await db.runAsync(
      `UPDATE investments SET metadata_json = ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
      [JSON.stringify(meta), ts, inv.id]
    );
  }
}

async function remarkCollectedPayout(db: Awaited<ReturnType<typeof getDatabase>>, tx: Transaction, ts: string) {
  if (tx.type !== 'investment_yield' || !tx.investment_id) return;
  const inv = await db.getFirstAsync<Investment>(
    'SELECT * FROM investments WHERE id = ?;',
    [tx.investment_id]
  );
  if (!inv) return;
  const meta = parseInvestmentMetadata(inv.metadata_json);
  if (!meta.last_collected_payout_date || meta.last_collected_payout_date < tx.date) {
    meta.last_collected_payout_date = tx.date;
    await db.runAsync(
      `UPDATE investments SET metadata_json = ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
      [JSON.stringify(meta), ts, inv.id]
    );
  }
}

/** Undo for deleteTransaction: brings the entry back with its balance change. */
export async function restoreTransaction(id: string): Promise<void> {
  const db = await getDatabase();
  const tx = await db.getFirstAsync<Transaction>(
    'SELECT * FROM transactions WHERE id = ? AND deleted_at IS NOT NULL;',
    [id]
  );
  if (!tx) return;
  const ts = nowISO();
  await db.withTransactionAsync(async () => {
    if (['expense', 'income', 'investment_yield', 'transfer'].includes(tx.type)) {
      await applyEntryBalance(db, tx, 1, ts);
      await remarkCollectedPayout(db, tx, ts);
    } else if (tx.type === 'cc_payment') {
      await applyCardPayment(db, tx, ts);
    } else if (tx.type === 'installment_payment') {
      await applyPlanPayment(db, tx, ts);
    } else if (tx.type === 'investment_sell') {
      await applyInvestmentSell(db, tx, ts);
    }
    await db.runAsync(
      `UPDATE transactions SET deleted_at = NULL, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
      [ts, id]
    );
  });
}

export async function deleteTransaction(id: string): Promise<void> {
  const db = await getDatabase();
  const ts = nowISO();
  const existing = await db.getFirstAsync<Transaction>(
    'SELECT * FROM transactions WHERE id = ? AND deleted_at IS NULL;',
    [id]
  );
  if (!existing) return;
  if (!canDeleteEntry(existing.type)) {
    throw new Error(t('This purchase stays with the holding. Delete the holding if you need to undo it.'));
  }

  if (existing.type === 'expense') {
    const charged = accountCharge(existing);
    if (existing.from_account_type === 'debit' && existing.from_account_id) {
      await db.runAsync(
        `UPDATE debit_accounts SET current_balance = current_balance + ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
        [charged, ts, existing.from_account_id]
      );
    } else if (existing.from_account_type === 'credit_card' && existing.from_account_id) {
      await db.runAsync(
        `UPDATE credit_cards SET unbilled_balance = MAX(0, unbilled_balance - ?), updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
        [charged, ts, existing.from_account_id]
      );
    }
  } else if (existing.type === 'income' || existing.type === 'investment_yield') {
    if (existing.to_account_type === 'debit' && existing.to_account_id) {
      const credited =
        existing.to_amount && existing.to_amount > 0 ? existing.to_amount : existing.amount;
      await db.runAsync(
        `UPDATE debit_accounts SET current_balance = current_balance - ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
        [credited, ts, existing.to_account_id]
      );
    }
    await clearCollectedPayoutIfNeeded(db, existing, ts);
  } else if (existing.type === 'transfer') {
    const credited = existing.to_amount && existing.to_amount > 0 ? existing.to_amount : existing.amount;
    if (existing.from_account_id) {
      await db.runAsync(
        `UPDATE debit_accounts SET current_balance = current_balance + ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
        [existing.amount, ts, existing.from_account_id]
      );
    }
    if (existing.to_account_id) {
      await db.runAsync(
        `UPDATE debit_accounts SET current_balance = current_balance - ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
        [credited, ts, existing.to_account_id]
      );
    }
  } else if (existing.type === 'cc_payment') {
    await reverseCardPayment(db, existing, ts);
  } else if (existing.type === 'installment_payment') {
    await reversePlanPayment(db, existing, ts);
  } else if (existing.type === 'investment_sell') {
    await reverseInvestmentSell(db, existing, ts);
  }

  await db.runAsync(
    `UPDATE transactions SET deleted_at = ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
    [ts, ts, id]
  );
}

export async function getInvestmentsComputed(): Promise<InvestmentComputed[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<Investment>(
    'SELECT * FROM investments WHERE deleted_at IS NULL ORDER BY created_at DESC;'
  );
  const plans = await getInstallmentPlansWithSchedules();
  const planMap: Record<string, InstallmentPlanWithSchedules> = {};
  for (const p of plans) {
    planMap[p.id] = p;
  }

  return rows.map((inv) => {
    let metadata: InvestmentMetadata = {};
    try {
      metadata = JSON.parse(inv.metadata_json || '{}');
    } catch {
      metadata = {};
    }

    const valuation = holdingValuation(inv, metadata);
    const unrealizedPnl = valuation - inv.principal_cost;
    const unrealizedPnlPercent =
      inv.principal_cost > 0
        ? Number(((unrealizedPnl / inv.principal_cost) * 100).toFixed(2))
        : 0;

    const linkedPlanId = metadata.linked_installment_plan_id;
    const linkedLiability =
      linkedPlanId && planMap[linkedPlanId] ? planMap[linkedPlanId].remaining_total : 0;

    return {
      ...inv,
      current_valuation: valuation,
      metadata,
      unrealized_pnl: unrealizedPnl,
      unrealized_pnl_percent: unrealizedPnlPercent,
      linked_liability_remaining: linkedLiability,
      net_equity: Math.max(0, valuation - linkedLiability),
    };
  });
}

export async function createInvestment(input: {
  name: string;
  asset_type: InvestmentAssetType;
  currency_code: string;
  principal_cost: number;
  current_valuation: number;
  metadata: InvestmentMetadata;
  deduct_from_debit_account_id?: string | null;
}): Promise<string> {
  const db = await getDatabase();
  const id = generateUUID();
  const ts = nowISO();
  const rates = await getRateMap();

  await db.runAsync(
    `INSERT INTO investments (
      id, name, asset_type, currency_code, principal_cost, current_valuation, metadata_json,
      created_at, updated_at, sync_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending');`,
    [
      id,
      input.name.trim(),
      input.asset_type,
      input.currency_code,
      input.principal_cost,
      input.current_valuation,
      JSON.stringify(input.metadata || {}),
      ts,
      ts,
    ]
  );

  if (input.deduct_from_debit_account_id && input.principal_cost > 0) {
    const acc = await db.getFirstAsync<DebitAccount>(
      'SELECT * FROM debit_accounts WHERE id = ?;',
      [input.deduct_from_debit_account_id]
    );
    const charge = acc
      ? convertMoney(input.principal_cost, input.currency_code, acc.currency_code, rates)
      : input.principal_cost;
    await db.runAsync(
      `UPDATE debit_accounts SET current_balance = current_balance - ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
      [charge, ts, input.deduct_from_debit_account_id]
    );
    const meta = { ...(input.metadata || {}), paid_from_debit_account_id: input.deduct_from_debit_account_id };
    await db.runAsync(
      `UPDATE investments SET metadata_json = ? WHERE id = ?;`,
      [JSON.stringify(meta), id]
    );
    await db.runAsync(
      `INSERT INTO transactions (
        id, title, type, amount, currency_code, exchange_rate, category, date, notes,
        from_account_type, from_account_id, investment_id, created_at, updated_at, sync_status
      ) VALUES (?, ?, 'investment_buy', ?, ?, ?, 'Investment Purchase', ?, 'Capital deployment', 'debit', ?, ?, ?, ?, 'pending');`,
      [
        generateUUID(),
        `Buy ${input.name}`,
        charge,
        acc?.currency_code || input.currency_code,
        rates[acc?.currency_code || input.currency_code] || 1,
        todayYMD(),
        input.deduct_from_debit_account_id,
        id,
        ts,
        ts,
      ]
    );
  }

  return id;
}

export async function updateInvestment(
  id: string,
  input: {
    name: string;
    principal_cost: number;
    current_valuation: number;
    metadata: InvestmentMetadata;
    currency_code?: string;
  }
): Promise<void> {
  const db = await getDatabase();
  const existing = await db.getFirstAsync<Investment>(
    'SELECT * FROM investments WHERE id = ? AND deleted_at IS NULL;',
    [id]
  );
  if (!existing) return;
  const currency = (input.currency_code || existing.currency_code).trim() || existing.currency_code;
  let principal = input.principal_cost;
  let valuation = input.current_valuation;
  const metadata = { ...(input.metadata || {}) };
  if (currency !== existing.currency_code) {
    const sameCost = Math.abs(input.principal_cost - existing.principal_cost) < 0.001;
    const sameValue = Math.abs(input.current_valuation - existing.current_valuation) < 0.001;
    if (sameCost && sameValue) {
      const rates = await getRateMap();
      principal = convertMoney(existing.principal_cost, existing.currency_code, currency, rates);
      valuation = convertMoney(existing.current_valuation, existing.currency_code, currency, rates);
      if (typeof metadata.expected_monthly_yield === 'number') {
        metadata.expected_monthly_yield = convertMoney(
          metadata.expected_monthly_yield,
          existing.currency_code,
          currency,
          rates
        );
      }
      if (typeof metadata.buy_price_per_gram === 'number') {
        metadata.buy_price_per_gram = convertMoney(metadata.buy_price_per_gram, existing.currency_code, currency, rates);
      }
      if (typeof metadata.current_price_per_gram === 'number') {
        metadata.current_price_per_gram = convertMoney(
          metadata.current_price_per_gram,
          existing.currency_code,
          currency,
          rates
        );
      }
      if (typeof metadata.average_buy_price === 'number') {
        metadata.average_buy_price = convertMoney(metadata.average_buy_price, existing.currency_code, currency, rates);
      }
      if (typeof metadata.current_unit_price === 'number') {
        metadata.current_unit_price = convertMoney(metadata.current_unit_price, existing.currency_code, currency, rates);
      }
    }
  }
  await db.runAsync(
    `UPDATE investments
     SET name = ?, principal_cost = ?, current_valuation = ?, currency_code = ?, metadata_json = ?, updated_at = ?, sync_status = 'pending'
     WHERE id = ?;`,
    [
      input.name.trim(),
      principal,
      valuation,
      currency,
      JSON.stringify(metadata),
      nowISO(),
      id,
    ]
  );
}

export async function deleteInvestment(id: string, opts?: { putMoneyBack?: boolean }): Promise<void> {
  const db = await getDatabase();
  const ts = nowISO();
  const inv = await db.getFirstAsync<Investment>(
    'SELECT * FROM investments WHERE id = ? AND deleted_at IS NULL;',
    [id]
  );
  if (!inv) return;

  if (opts?.putMoneyBack !== false) {
    let meta: InvestmentMetadata = {};
    try {
      meta = JSON.parse(inv.metadata_json || '{}');
    } catch {
      meta = {};
    }
    const paidFrom = meta.paid_from_debit_account_id;
    if (paidFrom && inv.principal_cost > 0) {
      const acc = await db.getFirstAsync<DebitAccount>(
        'SELECT * FROM debit_accounts WHERE id = ? AND deleted_at IS NULL;',
        [paidFrom]
      );
      if (acc) {
        const rates = await getRateMap();
        const refund = convertMoney(inv.principal_cost, inv.currency_code, acc.currency_code, rates);
        await db.runAsync(
          `UPDATE debit_accounts SET current_balance = current_balance + ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
          [refund, ts, paidFrom]
        );
      }
    }
  }

  await db.runAsync(
    `UPDATE investments SET deleted_at = ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
    [ts, ts, id]
  );
}

/**
 * Sells, cashes out, or takes a matured holding back into a bank or cash account.
 * A full cash-out removes the holding; a partial amount leaves the rest at a
 * proportionally lower value (and cost).
 */
export async function sellInvestment(input: {
  investment_id: string;
  amount: number;
  target_debit_account_id: string;
}): Promise<void> {
  const db = await getDatabase();
  const ts = nowISO();
  const rates = await getRateMap();
  const inv = await db.getFirstAsync<Investment>(
    'SELECT * FROM investments WHERE id = ? AND deleted_at IS NULL;',
    [input.investment_id]
  );
  if (!inv) throw new Error(t('This item is no longer here.'));
  if (!(input.amount > 0)) throw new Error(t('Enter an amount above zero.'));

  const acc = await db.getFirstAsync<DebitAccount>(
    'SELECT * FROM debit_accounts WHERE id = ? AND deleted_at IS NULL;',
    [input.target_debit_account_id]
  );
  if (!acc) throw new Error(t('Add a bank or cash account first'));

  const metadata = parseInvestmentMetadata(inv.metadata_json);
  const valuation = holdingValuation(inv, metadata);
  const sellAmount = Math.min(input.amount, valuation > 0 ? valuation : input.amount);
  const fullSell = valuation <= 0 || sellAmount >= valuation - 0.005;

  const credited = convertMoney(sellAmount, inv.currency_code, acc.currency_code, rates);
  await db.runAsync(
    `UPDATE debit_accounts SET current_balance = current_balance + ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
    [credited, ts, acc.id]
  );
  await db.runAsync(
    `INSERT INTO transactions (
      id, title, type, amount, currency_code, exchange_rate, category, date, notes,
      to_account_type, to_account_id, investment_id, created_at, updated_at, sync_status
    ) VALUES (?, ?, 'investment_sell', ?, ?, ?, 'Savings cash-out', ?, ?, 'debit', ?, ?, ?, ?, 'pending');`,
    [
      generateUUID(),
      `${inv.name} cash-out`,
      credited,
      acc.currency_code,
      rates[acc.currency_code] || 1,
      todayYMD(),
      t('Sold or cashed out'),
      acc.id,
      inv.id,
      ts,
      ts,
    ]
  );

  if (fullSell) {
    await db.runAsync(
      `UPDATE investments SET deleted_at = ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
      [ts, ts, inv.id]
    );
    return;
  }

  const ratio = valuation > 0 ? sellAmount / valuation : 1;
  const newValuation = Number((valuation - sellAmount).toFixed(2));
  const newPrincipal = Number((Math.max(0, inv.principal_cost) * (1 - ratio)).toFixed(2));
  let metadataJson = inv.metadata_json;
  try {
    const meta = JSON.parse(inv.metadata_json || '{}') as InvestmentMetadata;
    if (typeof meta.weight_grams === 'number' && meta.weight_grams > 0) {
      meta.weight_grams = Number((meta.weight_grams * (1 - ratio)).toFixed(4));
      metadataJson = JSON.stringify(meta);
    }
  } catch {
    // Keep original metadata if it is not valid JSON.
  }
  await db.runAsync(
    `UPDATE investments
     SET current_valuation = ?, principal_cost = ?, metadata_json = ?, updated_at = ?, sync_status = 'pending'
     WHERE id = ?;`,
    [newValuation, newPrincipal, metadataJson, ts, inv.id]
  );
}

export async function collectInvestmentYield(input: {
  investment_id: string;
  amount: number;
  target_debit_account_id: string;
  payout_date?: string;
}): Promise<void> {
  const db = await getDatabase();
  const ts = nowISO();
  const rates = await getRateMap();

  const inv = await db.getFirstAsync<Investment>(
    'SELECT * FROM investments WHERE id = ? AND deleted_at IS NULL;',
    [input.investment_id]
  );
  if (!inv) return;

  const meta = parseInvestmentMetadata(inv.metadata_json);
  const due = nextCertificatePayoutDate({ metadata: meta });
  if (!due) {
    throw new Error(t('There is no payout to add right now.'));
  }
  if (input.payout_date && input.payout_date !== due) {
    throw new Error(t('This payout was already added.'));
  }
  if (!input.payout_date && due > todayYMD()) {
    throw new Error(t('This payout is not due yet.'));
  }

  const acc = await db.getFirstAsync<DebitAccount>(
    'SELECT * FROM debit_accounts WHERE id = ?;',
    [input.target_debit_account_id]
  );
  const credited = acc
    ? convertMoney(input.amount, inv.currency_code, acc.currency_code, rates)
    : input.amount;

  await db.runAsync(
    `UPDATE debit_accounts SET current_balance = current_balance + ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
    [credited, ts, input.target_debit_account_id]
  );

  await db.runAsync(
    `INSERT INTO transactions (
      id, title, type, amount, currency_code, exchange_rate, category, date, notes,
      to_account_type, to_account_id, investment_id, created_at, updated_at, sync_status
    ) VALUES (?, ?, 'investment_yield', ?, ?, ?, 'Investment Yield', ?, 'Periodic return payout', 'debit', ?, ?, ?, ?, 'pending');`,
    [
      generateUUID(),
      `${inv.name} - Yield Payout`,
      credited,
      acc?.currency_code || inv.currency_code,
      rates[acc?.currency_code || inv.currency_code] || 1,
      due,
      input.target_debit_account_id,
      inv.id,
      ts,
      ts,
    ]
  );

  meta.last_collected_payout_date = due;
  await db.runAsync(
    `UPDATE investments SET metadata_json = ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
    [JSON.stringify(meta), ts, inv.id]
  );
}

export async function updateGoldAndMarketPrices(input: {
  gold_24k_price_base: number;
  gold_21k_price_base: number;
}): Promise<void> {
  const db = await getDatabase();
  const ts = nowISO();

  await updateAppSetting('gold_24k_price_base', String(input.gold_24k_price_base));
  await updateAppSetting('gold_21k_price_base', String(input.gold_21k_price_base));

  const goldInvestments = await db.getAllAsync<Investment>(
    `SELECT * FROM investments WHERE asset_type = 'gold' AND deleted_at IS NULL;`
  );

  for (const inv of goldInvestments) {
    let meta: InvestmentMetadata = {};
    try {
      meta = JSON.parse(inv.metadata_json || '{}');
    } catch {
      meta = {};
    }
    const weight = meta.weight_grams || 0;
    const karat = meta.karat || '24K';
    const rates = await getRateMap();
    const settings = await getAppSettings();
    const priceInBase = goldPricePerGram(karat, input.gold_24k_price_base, input.gold_21k_price_base);
    const pricePerGram = convertMoney(priceInBase, settings.base_currency, inv.currency_code, rates);

    if (weight > 0) {
      meta.current_price_per_gram = pricePerGram;
      const newVal = Number((weight * pricePerGram).toFixed(2));
      await db.runAsync(
        `UPDATE investments SET current_valuation = ?, metadata_json = ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
        [newVal, JSON.stringify(meta), ts, inv.id]
      );
    }
  }
}

export async function updateInvestmentValuation(
  investmentId: string,
  newValuation: number,
  updatedUnitPrice?: number
): Promise<void> {
  const db = await getDatabase();
  const inv = await db.getFirstAsync<Investment>(
    'SELECT * FROM investments WHERE id = ?;',
    [investmentId]
  );
  if (!inv) return;

  let meta: InvestmentMetadata = {};
  try {
    meta = JSON.parse(inv.metadata_json || '{}');
  } catch {
    meta = {};
  }
  if (updatedUnitPrice !== undefined) {
    meta.current_unit_price = updatedUnitPrice;
  }

  await db.runAsync(
    `UPDATE investments SET current_valuation = ?, metadata_json = ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
    [newValuation, JSON.stringify(meta), nowISO(), investmentId]
  );
}

export async function getUpcomingObligations(daysHorizon = 45): Promise<
  UpcomingObligationItem[]
> {
  const rates = await getRateMap();
  const settings = await getAppSettings();
  const cards = await getCreditCardsComputed();
  const plans = await getInstallmentPlansWithSchedules();
  const investments = await getInvestmentsComputed();
  const recurringIncomes = await getRecurringIncomes();
  const recurringBills = await getRecurringBills();

  const items: UpcomingObligationItem[] = [];

  // 0. Regular bills (rent, utilities, school fees); overdue ones stay listed
  for (const bill of recurringBills) {
    if (bill.is_active !== 1 || bill.amount <= 0) continue;
    const daysUntil = daysBetweenTodayAnd(bill.next_due_date);
    if (daysUntil > daysHorizon) continue;
    items.push({
      id: `bill-${bill.id}`,
      kind: 'recurring_bill',
      title: bill.title,
      subtitle: t('{a} · day {b}', { a: t(bill.category), b: bill.day_of_month }),
      due_date: bill.next_due_date,
      days_until_due: daysUntil,
      amount: bill.amount,
      currency_code: bill.currency_code,
      amount_in_base: bill.amount * (rates[bill.currency_code] || 1),
      is_inflow: false,
      source_id: bill.id,
      recurring_bill_id: bill.id,
      default_payment_source_type: bill.default_payment_source_type,
      default_payment_source_id: bill.default_payment_source_id,
    });
  }

  // 1. Unpaid Credit Card Statements
  for (const card of cards) {
    if (card.current_statement_balance > 0) {
      const daysUntil = daysBetweenTodayAnd(card.next_due_date);
      if (daysUntil <= daysHorizon) {
        const rate = rates[card.currency_code] || 1;
        items.push({
          id: `cc-stmt-${card.id}`,
          kind: 'cc_statement',
          title: t('{a} bill', { a: isolateIfLatin(card.name) }),
          subtitle: card.last_four
            ? `${isolateIfLatin(card.bank_name)} •••• ${card.last_four}`
            : isolateIfLatin(card.bank_name),
          due_date: card.next_due_date,
          days_until_due: daysUntil,
          amount: card.current_statement_balance,
          currency_code: card.currency_code,
          amount_in_base: card.current_statement_balance * rate,
          is_inflow: false,
          source_id: card.id,
          credit_card_id: card.id,
        });
      }
    }
  }

  // 2. Upcoming Installment Slices (Microfinance, Standalone, and Upcoming CC slices)
  for (const plan of plans) {
    if (plan.status !== 'active') continue;
    const rate = rates[plan.currency_code] || 1;

    for (const slice of plan.schedules) {
      if (slice.status !== 'upcoming') continue;
      const daysUntil = daysBetweenTodayAnd(slice.due_date);
      if (daysUntil >= -30 && daysUntil <= daysHorizon) {
        const kind =
          plan.source_type === 'microfinance'
            ? 'microfinance_slice'
            : plan.source_type === 'credit_card'
            ? 'cc_installment_slice'
            : 'standalone_slice';

        items.push({
          id: `slice-${slice.id}`,
          kind,
          title: t('{a}, payment {b} of {c}', {
            a: isolateIfLatin(plan.title),
            b: slice.installment_number,
            c: plan.tenure_months,
          }),
          subtitle: t('{a} · {b}', {
            a: plan.source_label.replace(/^CC:\s*/, t('Card') + ' · ').replace(/^BNPL:\s*/, '').replace('Direct / Standalone Loan', t('Personal loan')),
            b: isolateIfLatin(plan.merchant_or_lender),
          }),
          due_date: slice.due_date,
          days_until_due: daysUntil,
          amount: slice.total_amount,
          currency_code: plan.currency_code,
          amount_in_base: slice.total_amount * rate,
          is_inflow: false,
          source_id: plan.id,
          schedule_id: slice.id,
        });
      }
    }
  }

  // 3. Expected certificate payouts, until the certificate ends
  for (const inv of investments) {
    if (inv.asset_type !== 'cd_tbill') continue;
    const maturity = inv.metadata.maturity_date;
    if (maturity && daysBetweenTodayAnd(maturity) <= daysHorizon) {
      const daysUntil = daysBetweenTodayAnd(maturity);
      const rate = rates[inv.currency_code] || 1;
      items.push({
        id: `cd-mature-${inv.id}`,
        kind: 'cd_yield',
        title: t('{a} ends', { a: inv.name }),
        subtitle: t('Cash out the certificate'),
        due_date: maturity,
        days_until_due: daysUntil,
        amount: inv.current_valuation,
        currency_code: inv.currency_code,
        amount_in_base: inv.current_valuation * rate,
        is_inflow: true,
        source_id: inv.id,
        investment_id: inv.id,
      });
    }
    if (inv.metadata.expected_monthly_yield) {
      const nextYieldDate = nextCertificatePayoutDate(inv);
      if (!nextYieldDate) continue;
      const daysUntil = daysBetweenTodayAnd(nextYieldDate);
      // Missed payouts stay listed as overdue. Future ones stay within the horizon.
      if (daysUntil <= daysHorizon) {
        const rate = rates[inv.currency_code] || 1;
        items.push({
          id: `cd-yield-${inv.id}`,
          kind: 'cd_yield',
          title: t('{a} payout', { a: inv.name }),
          subtitle: t('{a} ({b}% a year)', { a: inv.metadata.bank_name || t('Bank certificate'), b: inv.metadata.interest_rate_annual }),
          due_date: nextYieldDate,
          days_until_due: daysUntil,
          amount: inv.metadata.expected_monthly_yield,
          currency_code: inv.currency_code,
          amount_in_base: inv.metadata.expected_monthly_yield * rate,
          is_inflow: true,
          source_id: inv.id,
          investment_id: inv.id,
        });
      }
    }
  }

  // 4. Recurring Incomes / Salary (adjusted backward for Fri-Sat weekends & holidays)
  const receivedPaydays = await getReceivedPaydays();
  for (const inc of recurringIncomes) {
    if (inc.is_active !== 1 || inc.amount <= 0) continue;
    const payday = computeUnpaidPayday(inc.day_of_month, receivedPaydays[inc.id], settings.custom_holidays);
    const daysUntil = daysBetweenTodayAnd(payday.adjustedDate);
    // A missed payday stays listed as overdue until it is recorded.
    if (daysUntil <= daysHorizon) {
      const rate = rates[inc.currency_code] || 1;
      items.push({
        id: `income-${inc.id}`,
        kind: 'recurring_income',
        title: inc.title,
        subtitle: payday.shifted
          ? t('Moved early from day {a} ({b})', { a: inc.day_of_month, b: payday.reason })
          : t('Payday on day {a}', { a: inc.day_of_month }),
        due_date: payday.adjustedDate,
        days_until_due: daysUntil,
        amount: inc.amount,
        currency_code: inc.currency_code,
        amount_in_base: inc.amount * rate,
        is_inflow: true,
        source_id: inc.id,
        recurring_income_id: inc.id,
        target_debit_account_id: inc.target_debit_account_id,
      });
    }
  }

  return items.sort((a, b) => a.due_date.localeCompare(b.due_date));
}

export async function getCashflowProjection(monthsCount = 12): Promise<
  CashflowProjectionMonth[]
> {
  const rates = await getRateMap();
  const recurringIncomes = await getRecurringIncomes();
  const plans = await getInstallmentPlansWithSchedules();

  const monthlyExpectedIncomeBase = recurringIncomes
    .filter((inc) => inc.is_active === 1)
    .reduce((acc, inc) => acc + inc.amount * (rates[inc.currency_code] || 1), 0);

  const today = todayYMD();
  const projection: CashflowProjectionMonth[] = [];

  for (let i = 0; i < monthsCount; i++) {
    const monthDate = addMonthsYMD(today, i, 1);
    const monthKey = monthDate.slice(0, 7);

    let ccInst = 0;
    let mfInst = 0;
    let standaloneInst = 0;

    for (const plan of plans) {
      if (plan.status !== 'active') continue;
      const rate = rates[plan.currency_code] || 1;
      for (const slice of plan.schedules) {
        if (slice.status === 'paid' || slice.status === 'settled_early') continue;
        if (slice.due_date.slice(0, 7) === monthKey) {
          const valBase = slice.total_amount * rate;
          if (plan.source_type === 'credit_card') ccInst += valBase;
          else if (plan.source_type === 'microfinance') mfInst += valBase;
          else standaloneInst += valBase;
        }
      }
    }

    const totalInst = ccInst + mfInst + standaloneInst;
    projection.push({
      month_key: monthKey,
      label: formatMonthShort(monthKey),
      expected_income_base: monthlyExpectedIncomeBase,
      cc_installments_base: ccInst,
      microfinance_installments_base: mfInst,
      standalone_installments_base: standaloneInst,
      total_installments_base: totalInst,
      projected_free_cashflow_base: monthlyExpectedIncomeBase - totalInst,
    });
  }

  return projection;
}

export async function getDashboardMetrics(): Promise<DashboardMetrics> {
  const db = await getDatabase();
  const settings = await getAppSettings();
  const rates = await getRateMap();
  const debitAccounts = await getDebitAccounts();
  const creditCards = await getCreditCardsComputed();
  const plans = await getInstallmentPlansWithSchedules();
  const investments = await getInvestmentsComputed();
  const recurringIncomes = await getRecurringIncomes();
  const recurringBills = await getRecurringBills();

  const totalLiquidCashBase = debitAccounts.reduce(
    (acc, a) => acc + a.current_balance * (rates[a.currency_code] || 1),
    0
  );

  const totalInvestmentsGrossBase = investments.reduce(
    (acc, inv) => acc + inv.current_valuation * (rates[inv.currency_code] || 1),
    0
  );

  const totalAssetsBase = totalLiquidCashBase + totalInvestmentsGrossBase;

  // Liabilities breakdown
  // 1. Credit card current statement + unbilled regular spends + upcoming card-linked installment principal
  const totalCcDebtBase = creditCards.reduce(
    (acc, c) => acc + c.total_utilized * (rates[c.currency_code] || 1),
    0
  );

  // 2. Microfinance remaining total
  const totalMicrofinanceDebtBase = plans
    .filter((p) => p.status === 'active' && p.source_type === 'microfinance')
    .reduce((acc, p) => acc + p.remaining_total * (rates[p.currency_code] || 1), 0);

  // 3. Standalone installments remaining total
  const totalStandaloneDebtBase = plans
    .filter((p) => p.status === 'active' && p.source_type === 'standalone')
    .reduce((acc, p) => acc + p.remaining_total * (rates[p.currency_code] || 1), 0);

  const totalLiabilitiesBase =
    totalCcDebtBase + totalMicrofinanceDebtBase + totalStandaloneDebtBase;

  const netWorthBase = totalAssetsBase - totalLiabilitiesBase;

  // Monthly Cashflow, DTI & Safe-to-Spend
  const monthlyExpectedIncomeBase = recurringIncomes
    .filter((inc) => inc.is_active === 1)
    .reduce((acc, inc) => acc + inc.amount * (rates[inc.currency_code] || 1), 0);

  const monthKey = currentMonthKey();

  // Obligations due this month:
  // Unpaid CC statements + this month's unpaid microfinance & standalone slices
  const unpaidCcStatementsBase = creditCards.reduce(
    (acc, c) => acc + c.current_statement_balance * (rates[c.currency_code] || 1),
    0
  );

  let thisMonthMfAndLoanUnpaidBase = 0;
  let thisMonthAllObligationsPaidBase = 0;

  for (const plan of plans) {
    const rate = rates[plan.currency_code] || 1;
    for (const s of plan.schedules) {
      if (s.due_date.slice(0, 7) === monthKey) {
        if (s.status === 'paid' || s.status === 'settled_early') {
          thisMonthAllObligationsPaidBase += s.total_amount * rate;
        } else if (plan.source_type !== 'credit_card') {
          thisMonthMfAndLoanUnpaidBase += s.total_amount * rate;
        }
      }
    }
  }

  // Regular bills still unpaid for this month (or overdue). Paid ones are
  // recorded as expenses, so they already count in spending below.
  const monthEnd = addMonthsYMD(`${monthKey}-01`, 1, 1);
  const unpaidBillsBase = recurringBills
    .filter((b) => b.is_active === 1 && b.next_due_date < monthEnd)
    .reduce((acc, b) => acc + b.amount * (rates[b.currency_code] || 1), 0);

  const monthlyDebtDueBase = unpaidCcStatementsBase + thisMonthMfAndLoanUnpaidBase;
  const monthlyObligationsDueBase = monthlyDebtDueBase + unpaidBillsBase;

  // Daily expenses logged this month
  const expenseRows = await db.getAllAsync<{
    amount: number;
    currency_code: string;
  }>(
    `SELECT amount, currency_code
     FROM transactions
     WHERE deleted_at IS NULL
       AND type = 'expense'
       AND substr(date, 1, 7) = ?;`,
    [monthKey]
  );

  const monthlyDailyExpensesBase = expenseRows.reduce(
    (acc, r) => acc + r.amount * (rates[r.currency_code] || 1),
    0
  );

  const totalMonthlyDebtCommitment =
    monthlyDebtDueBase + thisMonthAllObligationsPaidBase;

  const dtiRatioPercent =
    monthlyExpectedIncomeBase > 0
      ? Math.min(
          100,
          Math.round((totalMonthlyDebtCommitment / monthlyExpectedIncomeBase) * 100)
        )
      : 0;

  const safeToSpendBase =
    monthlyExpectedIncomeBase -
    totalMonthlyDebtCommitment -
    unpaidBillsBase -
    monthlyDailyExpensesBase;

  return {
    base_currency: settings.base_currency,
    total_liquid_cash_base: totalLiquidCashBase,
    total_investments_gross_base: totalInvestmentsGrossBase,
    total_assets_base: totalAssetsBase,
    total_cc_debt_base: totalCcDebtBase,
    total_microfinance_debt_base: totalMicrofinanceDebtBase,
    total_standalone_debt_base: totalStandaloneDebtBase,
    total_liabilities_base: totalLiabilitiesBase,
    net_worth_base: netWorthBase,
    monthly_expected_income_base: monthlyExpectedIncomeBase,
    monthly_obligations_due_base: monthlyObligationsDueBase,
    monthly_paid_obligations_base: thisMonthAllObligationsPaidBase,
    monthly_daily_expenses_base: monthlyDailyExpensesBase,
    safe_to_spend_base: safeToSpendBase,
    dti_ratio_percent: dtiRatioPercent,
  };
}
