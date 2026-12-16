import { Platform } from 'react-native';
import { t } from '@/src/i18n';
import type { AppSettings, DashboardMetrics, UpcomingObligationItem } from '@/src/types/finance';
import { formatCurrency, formatDayLabel } from '@/src/utils/format';
import BudgetWidget from './BudgetWidget';
import type { BudgetWidgetProps } from './types';

let lastSent = '';

/**
 * Sends Home's numbers to the home screen widget. Cheap to call after every
 * refresh: it only talks to the widget when something it shows changed.
 */
export function syncBudgetWidget(input: {
  metrics: DashboardMetrics | null;
  upcoming: UpcomingObligationItem[];
  settings: AppSettings | null;
}): void {
  if (Platform.OS === 'web' || !input.metrics || !input.settings) return;
  const { metrics, upcoming, settings } = input;
  const base = settings.base_currency;

  let props: BudgetWidgetProps;
  if (settings.biometric_lock_enabled) {
    // The app is locked with Face ID / fingerprint, so the home screen must not show money either.
    props = {
      label: t('Left to spend this month'),
      amount: '•••',
      negative: false,
      nextLine: t('Open the app to see your numbers'),
      detailLine: '',
      url: 'financetracker://',
    };
  } else {
    const next = upcoming.find((o) => !o.is_inflow);
    props = {
      label: t('Left to spend this month'),
      amount: formatCurrency(metrics.safe_to_spend_base, base),
      negative: metrics.safe_to_spend_base < 0,
      nextLine: next
        ? t('Next: {a} · {b} · {c}', {
            a: t(next.title),
            b: formatCurrency(next.amount, next.currency_code, true),
            c: formatDayLabel(next.due_date),
          })
        : t('No bills coming up'),
      detailLine: t('Spent {a} · Bills due {b}', {
        a: formatCurrency(metrics.monthly_daily_expenses_base, base, true),
        b: formatCurrency(metrics.monthly_obligations_due_base, base, true),
      }),
      url: 'financetracker://',
    };
  }

  const key = JSON.stringify(props);
  if (key === lastSent) return;
  try {
    BudgetWidget.updateSnapshot(props);
    lastSent = key;
  } catch {
    // No widget support in this build (e.g. Expo Go). The app works the same without it.
  }
}
