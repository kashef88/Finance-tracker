import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import {
  EntitlementState,
  FeaturePrivilegeRule,
  PlanTier,
  PremiumFeatureKey,
} from '@/src/types/finance';
import { t } from '@/src/i18n';

const ENTITLEMENT_STORAGE_KEY = 'finance_entitlement_state_v1';

export const FEATURE_PRIVILEGE_CATALOG: FeaturePrivilegeRule[] = [
  {
    key: 'multi_profile_vaults',
    title: t('Multiple Personal & Family Spaces'),
    description:
      t('Keep separate spaces for your Personal, Business, or Family finances on one device.'),
    requires_pro_when_monetized: true,
  },
  {
    key: 'encrypted_icloud_backup',
    title: t('Password-Protected iCloud Backups'),
    description:
      t('Lock your backups with a private password and save them directly to your personal iCloud Drive.'),
    requires_pro_when_monetized: true,
  },
  {
    key: 'early_settlement_simulator',
    title: t('Early Payoff Savings Calculator'),
    description:
      t('See how much you save by paying off ValU, Sympl, or loan plans early and settle in one tap.'),
    requires_pro_when_monetized: true,
  },
  {
    key: 'investments_portfolio',
    title: t('Savings Certificates, Gold & Property Tracker'),
    description:
      t('Track bank savings certificates, monthly payouts, live 24K/21K gold value, funds, and property.'),
    requires_pro_when_monetized: true,
  },
  {
    key: 'cashflow_12m_projection',
    title: t('12-Month Payment Drop-Off Forecast'),
    description:
      t('See exactly how your monthly bills shrink over the next year as existing payment plans finish.'),
    requires_pro_when_monetized: true,
  },
  {
    key: 'multi_currency_fx',
    title: t('Multi-Currency Accounts'),
    description:
      t('Track USD, EUR, SAR, and AED accounts alongside your main currency automatically.'),
    requires_pro_when_monetized: true,
  },
  {
    key: 'unlimited_cards_and_plans',
    title: t('Unlimited Cards & Payment Plans'),
    description:
      t('Add as many bank accounts, credit cards, shopping limits, and monthly payment plans as you need.'),
    requires_pro_when_monetized: true,
  },
];

// Built-in VIP / Founder promo codes you can hand out to unlock Pro privileges without payment
const VALID_VIP_CODES: Record<string, string> = {
  'PRO-VIP-2026': 'VIP Lifetime Access',
  'FOUNDER-FREE': 'Founder Lifetime Unlock',
  'FINANCE-PRO': 'Complimentary Pro Tier',
};

const DEFAULT_ENTITLEMENT_STATE: EntitlementState = {
  // v1.0 Launch Default: 100% Free for everyone until you turn on Paid Privileges in a future update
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

async function readKeychain(key: string): Promise<string | null> {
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

async function writeKeychain(key: string, value: string): Promise<void> {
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

function computeActiveFlags(
  allFreeMode: boolean,
  tier: PlanTier
): Record<PremiumFeatureKey, boolean> {
  const hasProEntitlement =
    allFreeMode ||
    tier === 'pro_monthly' ||
    tier === 'pro_annual' ||
    tier === 'pro_lifetime' ||
    tier === 'vip_unlocked';

  return {
    multi_profile_vaults: hasProEntitlement,
    encrypted_icloud_backup: hasProEntitlement,
    early_settlement_simulator: hasProEntitlement,
    investments_portfolio: hasProEntitlement,
    cashflow_12m_projection: hasProEntitlement,
    multi_currency_fx: hasProEntitlement,
    unlimited_cards_and_plans: hasProEntitlement,
  };
}

export async function getEntitlementState(): Promise<EntitlementState> {
  const raw = await readKeychain(ENTITLEMENT_STORAGE_KEY);
  if (!raw) {
    return DEFAULT_ENTITLEMENT_STATE;
  }
  try {
    const parsed = JSON.parse(raw) as EntitlementState;
    return {
      ...DEFAULT_ENTITLEMENT_STATE,
      ...parsed,
      active_feature_flags: computeActiveFlags(
        parsed.all_features_free_mode,
        parsed.current_tier
      ),
    };
  } catch {
    return DEFAULT_ENTITLEMENT_STATE;
  }
}

export async function saveEntitlementState(
  next: Partial<EntitlementState>
): Promise<EntitlementState> {
  const current = await getEntitlementState();
  const mergedFreeMode =
    next.all_features_free_mode !== undefined
      ? next.all_features_free_mode
      : current.all_features_free_mode;
  const mergedTier = next.current_tier || current.current_tier;

  const updated: EntitlementState = {
    ...current,
    ...next,
    all_features_free_mode: mergedFreeMode,
    current_tier: mergedTier,
    active_feature_flags: computeActiveFlags(mergedFreeMode, mergedTier),
  };

  await writeKeychain(ENTITLEMENT_STORAGE_KEY, JSON.stringify(updated));
  return updated;
}

/**
 * Simulates or executes an Apple StoreKit / RevenueCat In-App Purchase
 * and persists the verified Pro privilege into the iOS Keychain.
 */
export async function purchaseProTier(
  tier: 'pro_monthly' | 'pro_annual' | 'pro_lifetime'
): Promise<EntitlementState> {
  const expiresAt =
    tier === 'pro_lifetime'
      ? null
      : new Date(
          Date.now() + (tier === 'pro_annual' ? 365 : 30) * 24 * 60 * 60 * 1000
        ).toISOString();

  return saveEntitlementState({
    current_tier: tier,
    expires_at: expiresAt,
  });
}

/**
 * Redeems a VIP / Promo Unlock Code to grant Pro privileges without payment.
 */
export async function redeemVipUnlockCode(code: string): Promise<{
  success: boolean;
  label?: string;
  state?: EntitlementState;
}> {
  const normalized = code.trim().toUpperCase();
  const matchLabel = VALID_VIP_CODES[normalized];

  if (!matchLabel) {
    return { success: false };
  }

  const nextState = await saveEntitlementState({
    current_tier: 'vip_unlocked',
    unlocked_via_promo_code: normalized,
    expires_at: null,
  });

  return {
    success: true,
    label: matchLabel,
    state: nextState,
  };
}

/**
 * Resets to Free tier (useful for testing the paywall in Monetized mode).
 */
export async function resetToFreeTier(
  allFeaturesFreeMode: boolean
): Promise<EntitlementState> {
  return saveEntitlementState({
    all_features_free_mode: allFeaturesFreeMode,
    current_tier: 'free',
    unlocked_via_promo_code: null,
    expires_at: null,
  });
}
