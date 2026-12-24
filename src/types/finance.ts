export type SyncStatus = 'pending' | 'synced';

export type AccountType = 'checking' | 'savings' | 'wallet' | 'cash';
export type PaymentSourceType = 'debit' | 'credit_card';
export type InstallmentSourceType = 'credit_card' | 'microfinance' | 'standalone';
export type InstallmentPlanStatus = 'active' | 'settled_early' | 'completed';
export type InstallmentSliceStatus = 'upcoming' | 'billed_to_statement' | 'paid' | 'settled_early';
export type StatementStatus = 'open' | 'closed_unpaid' | 'partial' | 'paid';
export type TransactionType =
  | 'income'
  | 'expense'
  | 'transfer'
  | 'cc_payment'
  | 'installment_payment'
  | 'investment_buy'
  | 'investment_yield'
  | 'investment_sell';
export type InvestmentAssetType = 'cd_tbill' | 'gold' | 'stock_fund' | 'real_estate';

export interface BaseEntity {
  id: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  sync_status: SyncStatus;
}

export interface Currency {
  code: string;
  name: string;
  symbol: string;
  exchange_rate_to_base: number;
  is_base: number; // 1 or 0 in SQLite
  updated_at: string;
}

export interface DebitAccount extends BaseEntity {
  name: string;
  bank_name: string;
  account_type: AccountType;
  currency_code: string;
  current_balance: number;
  color: string;
  icon: string;
}

export interface CreditCard extends BaseEntity {
  name: string;
  bank_name: string;
  last_four: string;
  credit_limit: number;
  statement_day: number; // 1 - 28
  due_day: number; // 1 - 28 (of next month after statement closing)
  currency_code: string;
  current_statement_balance: number; // Closed statement unpaid amount (includes billed installment slices)
  unbilled_balance: number; // Regular card spends in current open cycle
  /** Installment amount marked on the card that is not yet covered by a Card plan. */
  installment_balance: number;
  color: string;
}

export interface CreditCardComputed extends CreditCard {
  locked_installment_principal: number;
  total_utilized: number;
  available_limit: number;
  utilization_percent: number;
  next_statement_date: string;
  next_due_date: string;
}

export interface MicrofinanceProvider extends BaseEntity {
  name: string; // e.g., ValU, Sympl, Souhoola, Contact, Forsa
  total_limit: number;
  currency_code: string;
  default_payment_account_type: PaymentSourceType;
  default_payment_account_id: string | null;
  color: string;
}

export interface MicrofinanceProviderComputed extends MicrofinanceProvider {
  utilized_principal: number;
  available_limit: number;
  active_plans_count: number;
}

export interface InstallmentPlan extends BaseEntity {
  title: string;
  merchant_or_lender: string;
  source_type: InstallmentSourceType;
  credit_card_id: string | null;
  microfinance_provider_id: string | null;
  linked_investment_id: string | null;
  currency_code: string;
  purchase_price: number;
  down_payment: number;
  total_principal: number; // Financed principal (purchase_price - down_payment)
  admin_fees: number;
  total_interest: number;
  /** Yearly interest rate entered for this plan. */
  interest_rate_annual: number;
  /** One-time fee rate, as a percent of the amount left to pay. */
  fee_rate: number;
  cashback_discount: number;
  tenure_months: number;
  start_date: string; // YYYY-MM-DD
  day_of_month_due: number; // 1 - 31; a short month uses its last day
  default_payment_source_type: PaymentSourceType;
  default_payment_source_id: string | null;
  status: InstallmentPlanStatus;
}

export interface InstallmentSchedule extends BaseEntity {
  plan_id: string;
  installment_number: number;
  due_date: string; // YYYY-MM-DD
  principal_amount: number;
  interest_amount: number;
  fee_amount: number;
  total_amount: number;
  status: InstallmentSliceStatus;
  paid_at: string | null;
  transaction_id: string | null;
}

export interface InstallmentPlanWithSchedules extends InstallmentPlan {
  schedules: InstallmentSchedule[];
  paid_count: number;
  remaining_count: number;
  remaining_principal: number;
  remaining_interest: number;
  remaining_fees: number;
  remaining_total: number;
  monthly_installment: number;
  source_label: string;
}

export interface CreditCardStatement extends BaseEntity {
  credit_card_id: string;
  cycle_month: string; // YYYY-MM
  cycle_end_date: string;
  due_date: string;
  total_spends: number;
  total_installments: number;
  total_amount_due: number;
  paid_amount: number;
  status: StatementStatus;
}

/** Money the person is putting aside for something. Tracking only: no account balance moves. */
export interface SavingsGoal extends BaseEntity {
  name: string;
  target_amount: number;
  currency_code: string;
  target_date: string | null; // YYYY-MM-DD
  icon: string;
}

export interface GoalContribution extends BaseEntity {
  goal_id: string;
  amount: number; // negative when money was taken out
  date: string;
  note: string;
}

export interface SavingsGoalComputed extends SavingsGoal {
  saved: number;
  remaining: number;
  progress: number; // 0..1
  reached: boolean;
  months_left: number | null;
  monthly_needed: number | null;
  saved_this_month: number;
}

export interface Transaction extends BaseEntity {
  title: string;
  type: TransactionType;
  amount: number;
  /** Amount that arrived in the destination account, when a transfer crosses currencies.
   * Also the converted charge that left a bank account when a payment crosses currencies. */
  to_amount?: number | null;
  /** Card-bill payment: how much of this payment reduced new purchases, not the closed bill. */
  unbilled_amount?: number | null;
  currency_code: string;
  exchange_rate: number;
  category: string;
  date: string; // YYYY-MM-DD
  notes: string;
  from_account_type: PaymentSourceType | null;
  from_account_id: string | null;
  to_account_type: PaymentSourceType | null;
  to_account_id: string | null;
  installment_schedule_id: string | null;
  statement_id: string | null;
  investment_id: string | null;
}

export interface InvestmentMetadata {
  // CD / Treasury Bills
  bank_name?: string;
  interest_rate_annual?: number;
  payout_frequency?: 'monthly' | 'quarterly' | 'annually' | 'maturity';
  start_date?: string;
  maturity_date?: string;
  linked_debit_account_id?: string | null;
  /** Account the purchase was taken from, when money left a bank or cash account. */
  paid_from_debit_account_id?: string | null;
  expected_monthly_yield?: number;
  /** Last payout date already added to an account, so the same period is not collected twice. */
  last_collected_payout_date?: string;

  // Gold & Precious Metals
  karat?: '24K' | '21K' | '18K';
  weight_grams?: number;
  buy_price_per_gram?: number;
  current_price_per_gram?: number;

  // Stocks, ETFs & Mutual Funds
  ticker?: string;
  units?: number;
  average_buy_price?: number;
  current_unit_price?: number;
  dividends_received?: number;

  // Real Estate / Physical Assets
  location_or_project?: string;
  linked_installment_plan_id?: string | null;
}

export interface Investment extends BaseEntity {
  name: string;
  asset_type: InvestmentAssetType;
  currency_code: string;
  principal_cost: number;
  current_valuation: number;
  metadata_json: string;
}

export interface InvestmentComputed extends Investment {
  metadata: InvestmentMetadata;
  unrealized_pnl: number;
  unrealized_pnl_percent: number;
  linked_liability_remaining: number;
  net_equity: number;
}

export interface RecurringIncome extends BaseEntity {
  title: string;
  source_category: 'salary' | 'freelance' | 'rental' | 'cd_yield' | 'other';
  amount: number;
  currency_code: string;
  day_of_month: number;
  target_debit_account_id: string | null;
  is_active: number;
}

/** A bill that comes every month: rent, electricity, internet, school fees. */
export interface RecurringBill extends BaseEntity {
  title: string;
  category: string;
  amount: number;
  currency_code: string;
  day_of_month: number;
  next_due_date: string; // YYYY-MM-DD of the next unpaid bill
  default_payment_source_type: PaymentSourceType;
  default_payment_source_id: string | null;
  is_active: number;
}

export interface AppSettings {
  base_currency: string;
  biometric_lock_enabled: boolean;
  notifications_enabled: boolean;
  reminder_days_before: number;
  gold_24k_price_base: number;
  gold_21k_price_base: number;
  auto_rates_enabled: boolean;
  rates_updated_at: string | null;
  custom_holidays: string[];
  custom_expense_categories: string[];
  custom_income_categories: string[];
  /** Monthly spending limit per expense category, in the main currency. */
  category_budgets: Record<string, number>;
  onboarding_completed: boolean;
}

export interface UpcomingObligationItem {
  id: string;
  kind:
    | 'cc_statement'
    | 'microfinance_slice'
    | 'standalone_slice'
    | 'cc_installment_slice'
    | 'cd_yield'
    | 'recurring_income'
    | 'recurring_bill';
  title: string;
  subtitle: string;
  due_date: string;
  days_until_due: number;
  amount: number;
  currency_code: string;
  amount_in_base: number;
  is_inflow: boolean;
  source_id: string;
  schedule_id?: string;
  credit_card_id?: string;
  investment_id?: string;
  recurring_income_id?: string;
  recurring_bill_id?: string;
  default_payment_source_type?: PaymentSourceType;
  default_payment_source_id?: string | null;
  target_debit_account_id?: string | null;
}

export interface CashflowProjectionMonth {
  month_key: string; // YYYY-MM
  label: string; // e.g., "Dec 26"
  expected_income_base: number;
  cc_installments_base: number;
  microfinance_installments_base: number;
  standalone_installments_base: number;
  total_installments_base: number;
  projected_free_cashflow_base: number;
}

export interface DashboardMetrics {
  base_currency: string;
  total_liquid_cash_base: number;
  total_investments_gross_base: number;
  total_assets_base: number;
  total_cc_debt_base: number;
  total_microfinance_debt_base: number;
  total_standalone_debt_base: number;
  total_liabilities_base: number;
  net_worth_base: number;
  monthly_expected_income_base: number;
  monthly_obligations_due_base: number;
  monthly_paid_obligations_base: number;
  monthly_daily_expenses_base: number;
  safe_to_spend_base: number;
  dti_ratio_percent: number;
}

// --- Multi-Profile Isolated SQLite Vaults & Feature Privilege Engine ---

export interface VaultProfile {
  id: string;
  name: string; // e.g., "Personal Vault", "Business Ledger", "Family Vault"
  db_filename: string; // e.g., "finance_vault_personal.db"
  icon: string;
  color: string;
  created_at: string;
  is_default: boolean;
}

export type PremiumFeatureKey =
  | 'multi_profile_vaults'
  | 'encrypted_icloud_backup'
  | 'early_settlement_simulator'
  | 'investments_portfolio'
  | 'cashflow_12m_projection'
  | 'multi_currency_fx'
  | 'unlimited_cards_and_plans';

export type PlanTier = 'free' | 'pro_monthly' | 'pro_annual' | 'pro_lifetime' | 'vip_unlocked';

export interface FeaturePrivilegeRule {
  key: PremiumFeatureKey;
  title: string;
  description: string;
  requires_pro_when_monetized: boolean;
}

export interface EntitlementState {
  /**
   * Launch mode: When `all_features_free_mode` is true (default for v1.0 launch),
   * every user gets full access to all features for free.
   * When you push an update or toggle monetization ON, features marked
   * `requires_pro_when_monetized` require an active Pro tier or VIP unlock code.
   */
  all_features_free_mode: boolean;
  current_tier: PlanTier;
  unlocked_via_promo_code: string | null;
  expires_at: string | null;
  active_feature_flags: Record<PremiumFeatureKey, boolean>;
}

