import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import {
  AppSettings,
  CashflowProjectionMonth,
  CreditCardComputed,
  Currency,
  DashboardMetrics,
  DebitAccount,
  EntitlementState,
  InstallmentPlanWithSchedules,
  InvestmentComputed,
  MicrofinanceProviderComputed,
  PremiumFeatureKey,
  RecurringBill,
  SavingsGoalComputed,
  RecurringIncome,
  Transaction,
  UpcomingObligationItem,
  VaultProfile,
} from '@/src/types/finance';
import { currentMonthKey } from '@/src/utils/format';
import {
  createNewVaultProfile,
  deleteVaultProfile,
  getActiveVaultProfile,
  getVaultProfiles,
  renameVaultProfile,
  switchActiveVault,
} from '@/src/db/database';
import {
  getAppSettings,
  getCashflowProjection,
  getCreditCardsComputed,
  getCurrencies,
  getDashboardMetrics,
  getDebitAccounts,
  getInstallmentPlansWithSchedules,
  getInvestmentsComputed,
  getMicrofinanceProvidersComputed,
  getRecentTransactions,
  getRecurringIncomes,
  getRecurringBills,
  getCategorySpend,
  getUpcomingObligations,
  closeDueCreditCardStatements,
} from '@/src/services/financeService';
import { getEntitlementState } from '@/src/services/entitlementService';
import { RatesRefreshResult, refreshMarketRates } from '@/src/services/marketRates';
import {
  authenticateWithBiometrics,
  syncDueNotifications,
} from '@/src/services/systemService';
import { getSavingsGoals } from '@/src/services/goalsService';
import { syncBudgetWidget } from '@/src/widgets/syncWidget';

interface FinanceContextValue {
  isLoading: boolean;
  loadError: string | null;
  isLocked: boolean;
  unlockApp: () => Promise<boolean>;
  refreshAll: () => Promise<void>;
  refreshRates: (force?: boolean) => Promise<RatesRefreshResult>;
  // Multi-Profile Isolated SQLite Vaults
  vaultProfiles: VaultProfile[];
  activeVault: VaultProfile | null;
  switchVault: (vaultId: string) => Promise<void>;
  createVault: (input: {
    name: string;
    color?: string;
  }) => Promise<void>;
  renameVault: (vaultId: string, name: string) => Promise<void>;
  deleteVault: (vaultId: string) => Promise<void>;
  // Entitlement & Paid Feature Privilege Engine
  entitlements: EntitlementState;
  canAccessFeature: (featureKey: PremiumFeatureKey) => boolean;
  // Financial Data for the Active SQLite Vault
  settings: AppSettings;
  currencies: Currency[];
  metrics: DashboardMetrics | null;
  debitAccounts: DebitAccount[];
  creditCards: CreditCardComputed[];
  microfinanceProviders: MicrofinanceProviderComputed[];
  installmentPlans: InstallmentPlanWithSchedules[];
  investments: InvestmentComputed[];
  recurringIncomes: RecurringIncome[];
  recurringBills: RecurringBill[];
  savingsGoals: SavingsGoalComputed[];
  /** This month's spending per expense category, in the main currency. */
  monthCategorySpend: Record<string, number>;
  recentTransactions: Transaction[];
  upcomingObligations: UpcomingObligationItem[];
  cashflowProjection: CashflowProjectionMonth[];
}

const defaultSettings: AppSettings = {
  base_currency: 'EGP',
  biometric_lock_enabled: false,
  notifications_enabled: true,
  reminder_days_before: 3,
  gold_24k_price_base: 4280,
  gold_21k_price_base: 3745,
  auto_rates_enabled: true,
  rates_updated_at: null,
  custom_holidays: [],
  custom_expense_categories: [],
  custom_income_categories: [],
  category_budgets: {},
  onboarding_completed: false,
};

const defaultEntitlements: EntitlementState = {
  all_features_free_mode: true,
  current_tier: 'free',
  unlocked_via_promo_code: null,
  expires_at: null,
  active_feature_flags: {
    multi_profile_vaults: true,
    encrypted_icloud_backup: true,
    early_settlement_simulator: true,
    investments_portfolio: true,
    cashflow_12m_projection: true,
    multi_currency_fx: true,
    unlimited_cards_and_plans: true,
  },
};

const FinanceContext = createContext<FinanceContextValue>({
  isLoading: true,
  loadError: null,
  isLocked: false,
  unlockApp: async () => true,
  refreshAll: async () => {},
  refreshRates: async () => ({ status: 'skipped' }),
  vaultProfiles: [],
  activeVault: null,
  switchVault: async () => {},
  createVault: async () => {},
  renameVault: async () => {},
  deleteVault: async () => {},
  entitlements: defaultEntitlements,
  canAccessFeature: () => true,
  settings: defaultSettings,
  currencies: [],
  metrics: null,
  debitAccounts: [],
  creditCards: [],
  microfinanceProviders: [],
  installmentPlans: [],
  investments: [],
  recurringIncomes: [],
  recurringBills: [],
  savingsGoals: [],
  monthCategorySpend: {},
  recentTransactions: [],
  upcomingObligations: [],
  cashflowProjection: [],
});

export function FinanceProvider({ children }: { children: React.ReactNode }) {
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLocked, setIsLocked] = useState(false);
  const [vaultProfiles, setVaultProfiles] = useState<VaultProfile[]>([]);
  const [activeVault, setActiveVault] = useState<VaultProfile | null>(null);
  const [entitlements, setEntitlements] =
    useState<EntitlementState>(defaultEntitlements);
  const [settings, setSettings] = useState<AppSettings>(defaultSettings);
  const [currencies, setCurrencies] = useState<Currency[]>([]);
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [debitAccounts, setDebitAccounts] = useState<DebitAccount[]>([]);
  const [creditCards, setCreditCards] = useState<CreditCardComputed[]>([]);
  const [microfinanceProviders, setMicrofinanceProviders] = useState<
    MicrofinanceProviderComputed[]
  >([]);
  const [installmentPlans, setInstallmentPlans] = useState<
    InstallmentPlanWithSchedules[]
  >([]);
  const [investments, setInvestments] = useState<InvestmentComputed[]>([]);
  const [recurringIncomes, setRecurringIncomes] = useState<RecurringIncome[]>([]);
  const [recurringBills, setRecurringBills] = useState<RecurringBill[]>([]);
  const [savingsGoals, setSavingsGoals] = useState<SavingsGoalComputed[]>([]);
  const [monthCategorySpend, setMonthCategorySpend] = useState<Record<string, number>>({});
  const [recentTransactions, setRecentTransactions] = useState<Transaction[]>([]);
  const [upcomingObligations, setUpcomingObligations] = useState<
    UpcomingObligationItem[]
  >([]);
  const [cashflowProjection, setCashflowProjection] = useState<
    CashflowProjectionMonth[]
  >([]);

  const refreshAll = useCallback(async () => {
    try {
      await closeDueCreditCardStatements();
      const [
        loadedVaults,
        loadedActiveVault,
        loadedEntitlements,
        loadedSettings,
        loadedCurrencies,
        loadedMetrics,
        loadedDebits,
        loadedCards,
        loadedProviders,
        loadedPlans,
        loadedInvestments,
        loadedIncomes,
        loadedTxs,
        loadedUpcoming,
        loadedProjection,
        loadedBills,
        loadedCategorySpend,
        loadedGoals,
      ] = await Promise.all([
        getVaultProfiles(),
        getActiveVaultProfile(),
        getEntitlementState(),
        getAppSettings(),
        getCurrencies(),
        getDashboardMetrics(),
        getDebitAccounts(),
        getCreditCardsComputed(),
        getMicrofinanceProvidersComputed(),
        getInstallmentPlansWithSchedules(),
        getInvestmentsComputed(),
        getRecurringIncomes(),
        getRecentTransactions(40),
        getUpcomingObligations(45),
        getCashflowProjection(12),
        getRecurringBills(),
        getCategorySpend(currentMonthKey()),
        getSavingsGoals(),
      ]);

      setVaultProfiles(loadedVaults);
      setActiveVault(loadedActiveVault);
      setEntitlements(loadedEntitlements);
      setSettings(loadedSettings);
      setCurrencies(loadedCurrencies);
      setMetrics(loadedMetrics);
      setDebitAccounts(loadedDebits);
      setCreditCards(loadedCards);
      setMicrofinanceProviders(loadedProviders);
      setInstallmentPlans(loadedPlans);
      setInvestments(loadedInvestments);
      setRecurringIncomes(loadedIncomes);
      setRecentTransactions(loadedTxs);
      setUpcomingObligations(loadedUpcoming);
      setCashflowProjection(loadedProjection);
      setRecurringBills(loadedBills);
      setMonthCategorySpend(loadedCategorySpend);
      setSavingsGoals(loadedGoals);

      setLoadError(null);
      syncBudgetWidget({ metrics: loadedMetrics, upcoming: loadedUpcoming, settings: loadedSettings });
      await syncDueNotifications();
    } catch (err) {
      console.error('Failed to load finance data:', err);
      const msg = String((err as any)?.message ?? err);
      setLoadError(
        /Access Handle|createSyncAccessHandle|NoModificationAllowed/i.test(msg)
          ? 'Finance Tracker is already open in another browser tab. Close that tab, then try again.'
          : 'Your data could not be opened. Try again in a moment.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  const refreshRates = useCallback(
    async (force = false) => {
      const result = await refreshMarketRates(force).catch(
        (e: any): RatesRefreshResult => ({ status: 'failed', message: e?.message || 'Unknown error' })
      );
      if (result.status === 'updated') await refreshAll();
      return result;
    },
    [refreshAll]
  );

  const switchVault = useCallback(
    async (vaultId: string) => {
      await switchActiveVault(vaultId);
      await refreshAll();
    },
    [refreshAll]
  );

  const createVault = useCallback(
    async (input: {
      name: string;
      color?: string;
    }) => {
      await createNewVaultProfile(input);
      await refreshAll();
    },
    [refreshAll]
  );

  const renameVault = useCallback(
    async (vaultId: string, name: string) => {
      await renameVaultProfile(vaultId, name);
      await refreshAll();
    },
    [refreshAll]
  );

  const deleteVault = useCallback(
    async (vaultId: string) => {
      await deleteVaultProfile(vaultId);
      await refreshAll();
    },
    [refreshAll]
  );

  const canAccessFeature = useCallback(
    (featureKey: PremiumFeatureKey): boolean => {
      if (entitlements.all_features_free_mode) return true;
      return Boolean(entitlements.active_feature_flags[featureKey]);
    },
    [entitlements]
  );

  const unlockApp = useCallback(async () => {
    const res = await authenticateWithBiometrics();
    if (res.success) {
      setIsLocked(false);
      return true;
    }
    return false;
  }, []);

  useEffect(() => {
    (async () => {
      await refreshAll();
      // Background: pull fresh currency and gold prices (at most every 6 hours).
      refreshRates();
      const loadedSettings = await getAppSettings();
      if (loadedSettings.biometric_lock_enabled) {
        setIsLocked(true);
        const res = await authenticateWithBiometrics();
        if (res.success) {
          setIsLocked(false);
        }
      }
    })();
  }, [refreshAll, refreshRates]);

  // Coming back to the app later in the day picks up fresh prices too.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshRates();
    });
    return () => sub.remove();
  }, [refreshRates]);

  return (
    <FinanceContext.Provider
      value={{
        isLoading,
        loadError,
        isLocked,
        unlockApp,
        refreshAll,
        refreshRates,
        vaultProfiles,
        activeVault,
        switchVault,
        createVault,
        renameVault,
        deleteVault,
        entitlements,
        canAccessFeature,
        settings,
        currencies,
        metrics,
        debitAccounts,
        creditCards,
        microfinanceProviders,
        installmentPlans,
        investments,
        recurringIncomes,
        recentTransactions,
        recurringBills,
        savingsGoals,
        monthCategorySpend,
        upcomingObligations,
        cashflowProjection,
      }}
    >
      {children}
    </FinanceContext.Provider>
  );
}

export function useFinance(): FinanceContextValue {
  return useContext(FinanceContext);
}
