import React, { useEffect, useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { RegularBillsSection } from '@/src/components/RegularBillsSection';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFinance } from '@/src/context/FinanceContext';
import {
  createInstallmentPlan,
  createMicrofinanceProvider,
  deleteInstallmentPlan,
  deleteMicrofinanceProvider,
  payInstallmentSlice,
  planChargesFromRates,
  settleInstallmentPlanEarly,
  updateInstallmentPlan,
  updateMicrofinanceProvider,
} from '@/src/services/financeService';
import {
  InstallmentPlanWithSchedules,
  InstallmentSchedule,
  InstallmentSourceType,
  MicrofinanceProviderComputed,
  PaymentSourceType,
} from '@/src/types/finance';
import { daysBetweenTodayAnd, formatCurrency, formatDateShort, formatMonthShort, isolateIfLatin, todayYMD } from '@/src/utils/format';
import {
  Button,
  Card,
  ChipRow,
  ChoiceChips,
  Divider,
  EmptyState,
  Field,
  Grid,
  IconButton,
  KindTile,
  Meter,
  NoteBadge,
  NoteHero,
  NoteStat,
  Pill,
  Screen,
  Section,
  Segmented,
  StackBar,
  Stat,
} from '@/src/ui/kit';
import {
  MoneyKind,
  Palette,
  kindColors,
  noteArt,
  radius,
  space,
  tabular,
  type,
  usePalette,
  useThemedStyles,
} from '@/src/ui/theme';
import { useLayout } from '@/src/ui/layout';
import { confirmAction, notify } from '@/src/ui/dialog';
import { dirIcon, displayName, t } from '@/src/i18n';
import { AppSwitch } from '@/src/ui/appSwitch';
import { useHideFabsWhileVisible } from '@/src/ui/overlay';
import { SheetScroll } from '@/src/ui/sheetScroll';

type IconName = React.ComponentProps<typeof Ionicons>['name'];
type Filter = 'all' | InstallmentSourceType;

const SOURCE_META: Record<InstallmentSourceType, { kind: MoneyKind; label: string; icon: IconName }> = {
  credit_card: { kind: 'card', label: t('Card plan'), icon: 'card' },
  microfinance: { kind: 'payLater', label: t('Pay-later'), icon: 'bag-handle' },
  standalone: { kind: 'loan', label: t('Loan'), icon: 'car' },
};

/** "CC: CIB Visa" -> "Card plan · CIB Visa" */
function sourcePillLabel(plan: InstallmentPlanWithSchedules): string {
  const meta = SOURCE_META[plan.source_type];
  const name = plan.source_label.replace(/^(CC|BNPL):\s*/i, '');
  if (plan.source_type === 'standalone' || name === plan.source_label) return meta.label;
  return `${meta.label} · ${name}`;
}

const isUnpaid = (s: InstallmentSchedule) => s.status === 'upcoming' || s.status === 'billed_to_statement';
// Slices billed to a card statement are paid through the card bill, so they are not "next" here.
const isOpenSlice = (s: InstallmentSchedule) => s.status === 'upcoming';
const isActive = (p: InstallmentPlanWithSchedules) => p.status === 'active' && p.remaining_count > 0;

export default function InstallmentsAndMicrofinanceScreen() {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const {
    installmentPlans,
    microfinanceProviders,
    creditCards,
    debitAccounts,
    currencies,
    settings,
    cashflowProjection,
    refreshAll,
  } = useFinance();

  const base = settings.base_currency;
  const [filterType, setFilterType] = useState<Filter>('all');
  const [horizon, setHorizon] = useState<6 | 12>(6);
  // Keep only the id so the open sheet always shows fresh data after a refresh.
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [showAddPlan, setShowAddPlan] = useState(false);

  const [editingPlan, setEditingPlan] = useState<InstallmentPlanWithSchedules | null>(null);
  const [showAddProvider, setShowAddProvider] = useState(false);
  const [editingProvider, setEditingProvider] = useState<MicrofinanceProviderComputed | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Early payoff calculator
  const [rebatePercent, setRebatePercent] = useState('100');
  const [penaltyFee, setPenaltyFee] = useState('0');
  const [settlementAccountId, setSettlementAccountId] = useState('');

  // New pay-later service form
  const [provName, setProvName] = useState('');
  const [provLimit, setProvLimit] = useState('');

  // New plan form
  const [planTitle, setPlanTitle] = useState('');
  const [planMerchant, setPlanMerchant] = useState('');
  const [planSourceType, setPlanSourceType] = useState<InstallmentSourceType>('microfinance');
  const [planCardId, setPlanCardId] = useState('');
  const [planProviderId, setPlanProviderId] = useState('');
  const [planPrice, setPlanPrice] = useState('');
  const [planDownPayment, setPlanDownPayment] = useState('0');
  const [planInterestRate, setPlanInterestRate] = useState('0');
  const [planHasFee, setPlanHasFee] = useState(false);
  const [planFeeRate, setPlanFeeRate] = useState('0');
  const [planCashback, setPlanCashback] = useState('0');
  const [planTenure, setPlanTenure] = useState('12');
  const [planDueDay, setPlanDueDay] = useState('10');
  const [planPaySourceType, setPlanPaySourceType] = useState<PaymentSourceType>('debit');
  const [planPaySourceId, setPlanPaySourceId] = useState('');
  const [deductDownNow, setDeductDownNow] = useState(true);
  const [planStart, setPlanStart] = useState(todayYMD());
  const [planAlreadyPaid, setPlanAlreadyPaid] = useState('0');
  const [planCurrency, setPlanCurrency] = useState(settings.base_currency);

  // Deep links: /installments?add=plan (Get started, Add entry) or ?add=bill (Home)
  const { add } = useLocalSearchParams<{ add?: string }>();
  const [handledAdd, setHandledAdd] = useState<string | undefined>();
  if (add !== handledAdd) {
    setHandledAdd(add);
    if (add === 'plan') {
      setPlanCurrency(settings.base_currency);
      setPlanStart(todayYMD());
      setPlanAlreadyPaid('0');
      setPlanInterestRate('0');
      setShowAddPlan(true);
    }
  }
  // Clear the link so the same step can be opened again later.
  useEffect(() => {
    if (add) router.setParams({ add: undefined });
  }, [add]);
  const [provCurrency, setProvCurrency] = useState(settings.base_currency);
  const [resumePlanAfterProvider, setResumePlanAfterProvider] = useState(false);
  const [payingSlice, setPayingSlice] = useState<{ plan: InstallmentPlanWithSchedules; slice: InstallmentSchedule } | null>(null);
  const [slicePayFrom, setSlicePayFrom] = useState('');
  const [settlementSourceType, setSettlementSourceType] = useState<PaymentSourceType>('debit');

  // Lists load after first render, so fall back to the first option when nothing is picked yet.
  const effCardId = planCardId || creditCards[0]?.id || '';
  const effProviderId = planProviderId || microfinanceProviders[0]?.id || '';
  const effPaySourceId =
    planPaySourceId ||
    (planPaySourceType === 'debit' ? debitAccounts[0]?.id : creditCards[0]?.id) ||
    '';

  const selectedPlan = selectedPlanId
    ? installmentPlans.find((p) => p.id === selectedPlanId) ?? null
    : null;

  const rateOf = (code: string) =>
    code === base ? 1 : currencies.find((x) => x.code === code)?.exchange_rate_to_base || 1;

  /* ---------------- headline figures ---------------- */
  const summary = useMemo(() => {
    const active = installmentPlans.filter(isActive);
    const monthly = active.reduce((sum, p) => sum + p.monthly_installment * rateOf(p.currency_code), 0);
    const left = active.reduce((sum, p) => sum + p.remaining_total * rateOf(p.currency_code), 0);
    let soonest: { plan: InstallmentPlanWithSchedules; last: string } | null = null;
    let nextDue: string | null = null;
    for (const p of active) {
      const unpaid = p.schedules.filter(isUnpaid);
      const last = unpaid[unpaid.length - 1]?.due_date;
      const next = p.schedules.find(isOpenSlice)?.due_date;
      if (last && (!soonest || last < soonest.last)) soonest = { plan: p, last };
      if (next && (!nextDue || next < nextDue)) nextDue = next;
    }
    return { active, monthly, left, soonest, nextDue };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [installmentPlans, currencies, base]);

  const counts = useMemo(() => {
    const n = { all: installmentPlans.length, microfinance: 0, credit_card: 0, standalone: 0 };
    for (const p of installmentPlans) n[p.source_type] += 1;
    return n;
  }, [installmentPlans]);

  const filteredPlans = useMemo(
    () =>
      installmentPlans
        .filter((p) => (filterType === 'all' ? true : p.source_type === filterType))
        // Plans still running first, finished ones after.
        .sort((a, b) => Number(isActive(b)) - Number(isActive(a))),
    [installmentPlans, filterType]
  );
  const maxTenure = Math.max(1, ...installmentPlans.map((p) => p.tenure_months));

  /* ---------------- actions ---------------- */
  const openPlanDetails = (plan: InstallmentPlanWithSchedules) => {
    setSelectedPlanId(plan.id);
    setRebatePercent(plan.source_type === 'credit_card' ? '100' : '75');
    setPenaltyFee('0');
    if (plan.default_payment_source_type === 'credit_card' && plan.default_payment_source_id) {
      setSettlementSourceType('credit_card');
      setSettlementAccountId(plan.default_payment_source_id);
    } else {
      setSettlementSourceType('debit');
      setSettlementAccountId(
        plan.default_payment_source_id && plan.default_payment_source_type === 'debit'
          ? plan.default_payment_source_id
          : debitAccounts[0]?.id || ''
      );
    }
  };

  const openAddProvider = () => {
    setEditingProvider(null);
    setProvName('');
    setProvLimit('');
    setProvCurrency(base);
    setShowAddProvider(true);
  };

  const openEditProvider = (prov: MicrofinanceProviderComputed) => {
    setEditingProvider(prov);
    setProvName(prov.name);
    setProvLimit(String(prov.total_limit));
    setProvCurrency(prov.currency_code || base);
    setShowAddProvider(true);
  };

  const handleSaveProvider = async () => {
    if (!provName.trim() || !(Number(provLimit) > 0)) {
      notify(t('A couple of details missing'), t('Enter the service name and your total spending limit.'));
      return;
    }
    setBusy('provider');
    try {
      if (editingProvider) {
        await updateMicrofinanceProvider(editingProvider.id, {
          name: provName.trim(),
          total_limit: Number(provLimit) || 0,
          currency_code: provCurrency,
        });
      } else {
        await createMicrofinanceProvider({
          name: provName.trim(),
          total_limit: Number(provLimit) || 0,
          currency_code: provCurrency || base,
          default_payment_account_type: 'debit',
          default_payment_account_id: debitAccounts[0]?.id || null,
        });
      }
      setEditingProvider(null);
      setProvName('');
      setProvLimit('');
      setShowAddProvider(false);
      await refreshAll();
      if (resumePlanAfterProvider) {
        setResumePlanAfterProvider(false);
        setShowAddPlan(true);
      }
    } catch (e: any) {
      notify(t('Could not save that'), e?.message || t('Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const handleDeleteProvider = async () => {
    if (!editingProvider) return;
    const ok = await confirmAction(
      t('Delete {a}?', { a: editingProvider.name }),
      t('This removes the pay-later service from your list.'),
      'Delete',
      true
    );
    if (!ok) return;
    setBusy('provider');
    try {
      await deleteMicrofinanceProvider(editingProvider.id);
      setEditingProvider(null);
      setShowAddProvider(false);
      await refreshAll();
    } catch (e: any) {
      notify(t('Could not delete that'), e?.message || t('Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const openEditPlan = (plan: InstallmentPlanWithSchedules) => {
    setEditingPlan(plan);
    setPlanTitle(plan.title);
    setPlanMerchant(plan.merchant_or_lender);
    setPlanDueDay(String(plan.day_of_month_due));
    setPlanInterestRate(String(plan.interest_rate_annual || 0));
    setPlanHasFee((plan.fee_rate || 0) > 0 || plan.admin_fees > 0);
    setPlanFeeRate(String(plan.fee_rate || 0));
    setPlanPaySourceType(plan.default_payment_source_type);
    setPlanPaySourceId(plan.default_payment_source_id || '');
    setPlanPrice(String(plan.purchase_price));
    setPlanDownPayment(String(plan.down_payment || 0));
    setPlanTenure(String(plan.tenure_months));
    setPlanStart(plan.start_date);
    setPlanAlreadyPaid(String(plan.paid_count));
    setPlanCurrency(plan.currency_code);
    setSelectedPlanId(null);
  };

  const handleSaveEditedPlan = async () => {
    if (!editingPlan) return;
    if (!planTitle.trim()) {
      notify(t('Missing details'), t('Enter a title for this plan.'));
      return;
    }
    if (planInterestRate.trim() === '' || Number.isNaN(Number(planInterestRate))) {
      notify(t('Enter the interest rate'), t('Use 0 if this plan has no interest.'));
      return;
    }
    setBusy('edit-plan');
    try {
      await updateInstallmentPlan(editingPlan.id, {
        title: planTitle.trim(),
        merchant_or_lender: planMerchant.trim() || 'Store',
        day_of_month_due: Math.min(31, Math.max(1, Number(planDueDay) || 10)),
        default_payment_source_type: planPaySourceType,
        default_payment_source_id: effPaySourceId || null,
        interest_rate_annual: Math.max(0, Number(planInterestRate) || 0),
        fee_rate: planHasFee ? Math.max(0, Number(planFeeRate) || 0) : 0,
        purchase_price: Number(planPrice) || editingPlan.purchase_price,
        tenure_months: Math.max(1, Number(planTenure) || editingPlan.tenure_months),
        start_date: /^\d{4}-\d{2}-\d{2}$/.test(planStart) ? planStart : editingPlan.start_date,
        already_paid_months: Math.max(0, Number(planAlreadyPaid) || 0),
      });
      setEditingPlan(null);
      await refreshAll();
    } catch (e: any) {
      notify(t('Could not save that'), e?.message || t('Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const handleDeletePlan = async (plan: InstallmentPlanWithSchedules) => {
    const ok = await confirmAction(
      t('Delete {a}?', { a: plan.title }),
      t('This removes the monthly plan and its remaining schedule.'),
      'Delete',
      true
    );
    if (!ok) return;
    setBusy('delete-plan');
    try {
      await deleteInstallmentPlan(plan.id);
      setSelectedPlanId(null);
      setEditingPlan(null);
      await refreshAll();
    } catch (e: any) {
      notify(t('Could not delete that'), e?.message || t('Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const handleCreatePlan = async () => {
    if (!planTitle.trim() || !(Number(planPrice) > 0)) {
      notify(t('A couple of details missing'), t('Enter a plan name and the total price.'));
      return;
    }
    if ((Number(planDownPayment) || 0) > Number(planPrice)) {
      notify(t('Check the upfront payment'), t('What you paid upfront can’t be more than the total price.'));
      return;
    }
    if (planInterestRate.trim() === '' || Number.isNaN(Number(planInterestRate))) {
      notify(t('Enter the interest rate'), t('Use 0 if this plan has no interest.'));
      return;
    }
    if (planSourceType === 'microfinance' && !microfinanceProviders.length) {
      notify(t('Add a pay-later service first'), t('Then this plan can count against that service’s limit.'));
      return;
    }
    if (planSourceType === 'credit_card' && !creditCards.length) {
      notify(t('Add a credit card first'), t('Open Money, add the card, then come back to this plan.'));
      return;
    }
    if (!effPaySourceId) {
      notify(t('Add a bank or cash account first'), t('Monthly payments come out of a bank or cash account.'));
      return;
    }
    setBusy('plan');
    try {
      await createInstallmentPlan({
        title: planTitle.trim(),
        merchant_or_lender: planMerchant.trim() || 'Store',
        source_type: planSourceType,
        credit_card_id: planSourceType === 'credit_card' ? effCardId || null : null,
        microfinance_provider_id: planSourceType === 'microfinance' ? effProviderId || null : null,
        currency_code: planCurrency || base,
        purchase_price: Number(planPrice) || 0,
        down_payment: Number(planDownPayment) || 0,
        admin_fees: 0,
        total_interest: 0,
        interest_rate_annual: Math.max(0, Number(planInterestRate) || 0),
        fee_rate: planHasFee ? Math.max(0, Number(planFeeRate) || 0) : 0,
        cashback_discount: Number(planCashback) || 0,
        tenure_months: Math.max(1, Number(planTenure) || 12),
        start_date: /^\d{4}-\d{2}-\d{2}$/.test(planStart) ? planStart : todayYMD(),
        day_of_month_due: Math.min(31, Math.max(1, Number(planDueDay) || 10)),
        default_payment_source_type: planPaySourceType,
        default_payment_source_id: effPaySourceId || null,
        deduct_down_payment_now: deductDownNow && Number(planAlreadyPaid) <= 0,
        already_paid_months: Math.max(0, Number(planAlreadyPaid) || 0),
      });
      setPlanTitle('');
      setPlanMerchant('');
      setPlanPrice('');
      setPlanDownPayment('0');
      setPlanInterestRate('0');
      setPlanHasFee(false);
      setPlanFeeRate('0');
      setPlanCashback('0');
      setPlanStart(todayYMD());
      setPlanAlreadyPaid('0');
      setShowAddPlan(false);
      await refreshAll();
    } catch (e: any) {
      notify(t('Could not save that'), e?.message || t('Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const slicePayOptions = (plan: InstallmentPlanWithSchedules) => {
    const opts = debitAccounts.map((a) => ({
      value: `debit:${a.id}`,
      label: displayName(a.name),
      sub: formatCurrency(a.current_balance, a.currency_code, true),
    }));
    if (plan.default_payment_source_type === 'credit_card' || plan.source_type === 'microfinance') {
      for (const card of creditCards) {
        opts.push({
          value: `credit_card:${card.id}`,
          label: card.name,
          sub: t('Card · {a} left', { a: formatCurrency(card.available_limit, card.currency_code, true) }),
        });
      }
    }
    return opts;
  };

  const handlePaySingleSlice = (plan: InstallmentPlanWithSchedules, slice: InstallmentSchedule) => {
    const opts = slicePayOptions(plan);
    if (!opts.length) {
      notify(t('Choose an account'), t('Pick the bank, cash account or card the payment comes out of.'));
      return;
    }
    const preferred = plan.default_payment_source_id
      ? `${plan.default_payment_source_type}:${plan.default_payment_source_id}`
      : opts[0].value;
    setSlicePayFrom(opts.some((o) => o.value === preferred) ? preferred : opts[0].value);
    setPayingSlice({ plan, slice });
  };

  const confirmPaySlice = async () => {
    if (!payingSlice) return;
    const [sourceType, ...rest] = slicePayFrom.split(':');
    const sourceId = rest.join(':');
    setBusy(payingSlice.slice.id);
    try {
      await payInstallmentSlice({
        schedule_id: payingSlice.slice.id,
        payment_source_type: sourceType as PaymentSourceType,
        payment_source_id: sourceId,
      });
      setPayingSlice(null);
      await refreshAll();
    } catch (e: any) {
      notify(t('Could not save that'), e?.message || t('Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  /* ---------------- early payoff preview ---------------- */
  const computedEarlyPayoff = (() => {
    if (!selectedPlan) return 0;
    const rebateRatio = Math.min(100, Math.max(0, Number(rebatePercent) || 0)) / 100;
    const discountedInterest = selectedPlan.remaining_interest * (1 - rebateRatio);
    return Number(
      (
        selectedPlan.remaining_principal +
        discountedInterest +
        selectedPlan.remaining_fees +
        (Number(penaltyFee) || 0)
      ).toFixed(2)
    );
  })();
  const moneySaved = selectedPlan ? Math.max(0, selectedPlan.remaining_total - computedEarlyPayoff) : 0;

  const handleEarlySettlement = async () => {
    if (!selectedPlan) return;
    const payAccount = settlementAccountId || (settlementSourceType === 'debit' ? debitAccounts[0]?.id : creditCards[0]?.id);
    const account =
      settlementSourceType === 'credit_card'
        ? creditCards.find((card) => card.id === payAccount)
        : debitAccounts.find((a) => a.id === payAccount);
    if (!payAccount || !account) {
      notify(t('Choose an account'), t('Pick the bank, cash account or card to pay from.'));
      return;
    }
    const ok = await confirmAction(
      t('Pay off this plan?'),
      t('{a} comes out of {b} and closes {c}.', { a: formatCurrency(computedEarlyPayoff, selectedPlan.currency_code), b: account.name, c: selectedPlan.title }),
      t('Pay off')
    );
    if (!ok) return;
    setBusy('settle');
    try {
      await settleInstallmentPlanEarly({
        plan_id: selectedPlan.id,
        interest_rebate_percent: Number(rebatePercent) || 0,
        early_penalty_fee: Number(penaltyFee) || 0,
        payment_source_type: settlementSourceType,
        payment_source_id: payAccount,
      });
      setSelectedPlanId(null);
      await refreshAll();
    } catch (e: any) {
      notify(t('Could not save that'), e?.message || t('Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const changeSourceType = (t: InstallmentSourceType) => {
    setPlanSourceType(t);
    // Paying by card is only offered for pay-later plans; fall back to the bank account otherwise.
    if (t !== 'microfinance' && planPaySourceType === 'credit_card') {
      setPlanPaySourceType('debit');
      setPlanPaySourceId(debitAccounts[0]?.id || '');
    }
  };

  /* ---------------- render ---------------- */
  return (
    <>
      <Screen onRefresh={refreshAll} clearFabs>
        <NoteHero
          bg={noteArt.payLater}
          label={t('Paid each month for plans')}
          value={formatCurrency(summary.monthly, base)}
          badge={
            summary.nextDue ? (
              <NoteBadge
                icon={summary.nextDue < todayYMD() ? 'alert-circle' : 'calendar-outline'}
                label={
                  summary.nextDue < todayYMD()
                    ? t('Overdue since {a}', { a: formatDateShort(summary.nextDue) })
                    : t('Next due {a}', { a: formatDateShort(summary.nextDue) })
                }
              />
            ) : undefined
          }
        >
          <NoteStat label={t('Left to pay')} value={formatCurrency(summary.left, base, true)} />
          <NoteStat label={t('Active plans')} value={String(summary.active.length)} />
          <NoteStat
            label={t('Next to finish')}
            value={summary.soonest ? formatMonthShort(summary.soonest.last.slice(0, 7)) : '—'}
          />
        </NoteHero>

        {installmentPlans.length > 0 ? (() => {
          const months = cashflowProjection.slice(0, horizon);
          const maxMonth = Math.max(1, ...months.map((m) => m.total_installments_base));
          return (
            <Section
              title={t('Plan payments ahead')}
              detail={t('What your monthly plans take each month')}
              action={
                <Segmented
                  style={{ width: 132 }}
                  value={horizon}
                  onChange={setHorizon}
                  options={[
                    { value: 6, label: t('6 mo') },
                    { value: 12, label: t('12 mo') },
                  ]}
                />
              }
            >
              <Card>
                <View style={s.legend}>
                  <ChartLegend color={c.card} label={t('Card plans')} />
                  <ChartLegend color={c.payLater} label={t('Pay-later')} />
                  <ChartLegend color={c.loan} label={t('Loans')} />
                </View>
                {months.length === 0 ? (
                  <EmptyState icon="calendar-clear-outline" title={t('No plans yet')} body={t('Add a monthly plan to see how payments drop off.')} />
                ) : (
                  months.map((m, i) => (
                    <View key={m.month_key} style={s.month}>
                      <View style={s.monthHead}>
                        <Text style={[s.monthLabel, i === 0 && { color: c.tint, fontWeight: '700' }]}>
                          {i === 0 ? t('{a} · now', { a: m.label }) : m.label}
                        </Text>
                        <Text style={s.monthAmount}>{formatCurrency(m.total_installments_base, base, true)}</Text>
                      </View>
                      <View style={{ width: `${Math.max(4, (m.total_installments_base / maxMonth) * 100)}%` }}>
                        <StackBar
                          height={10}
                          total={Math.max(1, m.total_installments_base)}
                          parts={[
                            { value: m.cc_installments_base, color: c.card },
                            { value: m.microfinance_installments_base, color: c.payLater },
                            { value: m.standalone_installments_base, color: c.loan },
                          ]}
                        />
                      </View>
                    </View>
                  ))
                )}
              </Card>
            </Section>
          );
        })() : null}

        <RegularBillsSection openAdd={add === 'bill'} />

        <Section
          title={t('Pay-later limits')}
          detail={t('ValU, Sympl, Souhoola, Contact and others')}
          action={
            <Button
              size="sm"
              variant="secondary"
              icon="add"
              label={t('Add')}
              accessibilityLabel={t('Add pay-later service')}
              onPress={openAddProvider}
            />
          }
        >
          {microfinanceProviders.length === 0 ? (
            <Card>
              <EmptyState
                icon="bag-handle-outline"
                title={t('No pay-later services yet')}
                body={t('Add ValU, Sympl or another service to track how much of your limit is left.')}
                action={<Button icon="add" label={t('Add a pay-later service')} onPress={openAddProvider} />}
              />
            </Card>
          ) : (
            <Card padded={false}>
              {microfinanceProviders.map((prov, i) => {
                const used = prov.total_limit > 0 ? prov.utilized_principal / prov.total_limit : 0;
                return (
                  <Pressable
                    key={prov.id}
                    onPress={() => openEditProvider(prov)}
                    style={({ pressed }) => [s.provRow, i > 0 && s.provRule, pressed && { opacity: 0.72 }]}
                  >
                    <View style={s.provHead}>
                      <KindTile kind="payLater" icon="bag-handle" size={36} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={s.provName} numberOfLines={1}>
                          {prov.name}
                        </Text>
                        <Text style={s.meta} numberOfLines={2}>
                          {prov.active_plans_count > 0
                            ? t('{a} active · used {b}', { a: prov.active_plans_count, b: formatCurrency(prov.utilized_principal, prov.currency_code, true) })
                            : t('Not in use')}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end', flexShrink: 0 }}>
                        <Text style={s.provValueSm} numberOfLines={1}>
                          {formatCurrency(prov.available_limit, prov.currency_code)}
                        </Text>
                        <Text style={s.meta}>
                          free of {formatCurrency(prov.total_limit, prov.currency_code, true)}
                        </Text>
                      </View>
                      <IconButton
                        icon="create-outline"
                        variant="plain"
                        label={t('Edit {a}', { a: prov.name })}
                        onPress={() => openEditProvider(prov)}
                      />
                    </View>
                    <Meter value={used} color={c.payLater} height={6} />
                  </Pressable>
                );
              })}
            </Card>
          )}
        </Section>

        <Section
          title={t('Monthly plans')}
          detail={t('Bar length shows how long each plan runs')}
          action={
            <Button
              size="sm"
              icon="add"
              label={t('Add plan')}
              onPress={() => {
                setPlanCurrency(base);
                setPlanStart(todayYMD());
                setPlanAlreadyPaid('0');
                setPlanInterestRate('0');
                setShowAddPlan(true);
              }}
            />
          }
        >
          <ChipRow<Filter>
            value={filterType}
            onChange={setFilterType}
            options={[
              { value: 'all', label: t('All'), count: counts.all },
              { value: 'microfinance', label: t('Pay-later'), count: counts.microfinance },
              { value: 'credit_card', label: t('Card plans'), count: counts.credit_card },
              { value: 'standalone', label: t('Loans'), count: counts.standalone },
            ]}
          />

          {filteredPlans.length === 0 ? (
            <Card>
              <EmptyState
                icon="calendar-clear-outline"
                title={filterType === 'all' ? t('No monthly plans yet') : t('Nothing here')}
                body={
                  filterType === 'all'
                    ? t('Add something you’re paying off monthly to see its schedule and payoff options.')
                    : t('No plans of this kind. Try another filter.')
                }
                action={
                  filterType === 'all' ? (
                    <Button
                      icon="add"
                      label={t('Add plan')}
                      onPress={() => {
                        setPlanCurrency(base);
                        setPlanStart(todayYMD());
                        setPlanAlreadyPaid('0');
                        setPlanInterestRate('0');
                        setShowAddPlan(true);
                      }}
                    />
                  ) : undefined
                }
              />
            </Card>
          ) : (
            <Grid min={340}>
              {filteredPlans.map((plan) => (
                <PlanCard key={plan.id} plan={plan} maxTenure={maxTenure} onPress={() => openPlanDetails(plan)} />
              ))}
            </Grid>
          )}
        </Section>
      </Screen>

      {/* Schedule and early payoff */}
      <Sheet
        visible={!!selectedPlan}
        onClose={() => setSelectedPlanId(null)}
        title={selectedPlan?.title ?? ''}
        subtitle={
          selectedPlan
            ? t('{a} · {b} of {c} months paid', { a: isolateIfLatin(selectedPlan.merchant_or_lender), b: selectedPlan.paid_count, c: selectedPlan.tenure_months })
            : undefined
        }
      >
        {selectedPlan ? (
          <>
            <Card>
              <View style={s.statWrap}>
                <Stat
                  label={t('Each month')}
                  value={formatCurrency(selectedPlan.monthly_installment, selectedPlan.currency_code)}
                />
                <Stat
                  label={t('Left to pay')}
                  value={formatCurrency(selectedPlan.remaining_total, selectedPlan.currency_code)}
                />
              </View>
              <View style={{ marginTop: space.sm }}>
                <Meter
                  value={selectedPlan.tenure_months ? selectedPlan.paid_count / selectedPlan.tenure_months : 0}
                  color={kindColors(c, SOURCE_META[selectedPlan.source_type].kind).fg}
                />
              </View>
              <View style={{ flexDirection: 'row', gap: space.xs, marginTop: space.md }}>
                <Button
                  size="sm"
                  variant="secondary"
                  icon="create-outline"
                  label={t('Edit plan')}
                  onPress={() => openEditPlan(selectedPlan)}
                  style={{ flex: 1 }}
                />
                <Button
                  size="sm"
                  variant="danger"
                  icon="trash-outline"
                  label={t('Delete')}
                  loading={busy === 'delete-plan'}
                  onPress={() => handleDeletePlan(selectedPlan)}
                />
              </View>
            </Card>

            {isActive(selectedPlan) ? (
              <View style={{ gap: space.sm }}>
                <Text style={s.sheetHeading}>{t('Pay off early')}</Text>
                <Card>
                  <Text style={s.body}>
                    {t('Paying monthly, you have {a} left, including {b} in interest{c}.', {
                      a: formatCurrency(selectedPlan.remaining_total, selectedPlan.currency_code),
                      b: formatCurrency(selectedPlan.remaining_interest, selectedPlan.currency_code),
                      c:
                        selectedPlan.remaining_fees > 0
                          ? ` ${t('and {a} in fees', {
                              a: formatCurrency(selectedPlan.remaining_fees, selectedPlan.currency_code),
                            })}`
                          : '',
                    })}
                  </Text>
                  <View style={{ marginTop: space.md }}>
                    <Pairs min={130}>
                      <Field
                        label={t('Interest waived (%)')}
                        keyboardType="decimal-pad"
                        value={rebatePercent}
                        onChangeText={setRebatePercent}
                        inputStyle={tabular}
                      />
                      <Field
                        label={t('Early closing fee')}
                        keyboardType="decimal-pad"
                        value={penaltyFee}
                        onChangeText={setPenaltyFee}
                        inputStyle={tabular}
                      />
                    </Pairs>
                  </View>
                  {debitAccounts.length > 0 || creditCards.length > 0 ? (
                    <View style={{ marginTop: space.md, gap: 6 }}>
                      <Text style={s.fieldLabel}>{t('Pay from')}</Text>
                      <ChoiceChips
                        value={`${settlementSourceType}:${settlementAccountId || debitAccounts[0]?.id || creditCards[0]?.id || ''}`}
                        onChange={(v) => {
                          const [kind, ...rest] = v.split(':');
                          setSettlementSourceType(kind as PaymentSourceType);
                          setSettlementAccountId(rest.join(':'));
                        }}
                        options={[
                          ...debitAccounts.map((a) => ({
                            value: `debit:${a.id}`,
                            label: displayName(a.name),
                            sub: formatCurrency(a.current_balance, a.currency_code, true),
                          })),
                          ...(selectedPlan.source_type === 'microfinance' || selectedPlan.default_payment_source_type === 'credit_card'
                            ? creditCards.map((card) => ({
                                value: `credit_card:${card.id}`,
                                label: card.name,
                                sub: t('Card · {a} left', { a: formatCurrency(card.available_limit, card.currency_code, true) }),
                              }))
                            : []),
                        ]}
                      />
                    </View>
                  ) : (
                    <Text style={[s.meta, { marginTop: space.md, color: c.due }]}>
                      {t('Add a bank or cash account to pay off early.')}
                    </Text>
                  )}
                  <View style={{ marginTop: space.md }}>
                    <Divider />
                  </View>
                  <View style={s.payoffRow}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.meta}>{t('One payment of')}</Text>
                      <Text style={s.payoffValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                        {formatCurrency(computedEarlyPayoff, selectedPlan.currency_code)}
                      </Text>
                      {moneySaved > 0 ? (
                        <Text style={[s.meta, { color: c.income, fontWeight: '600' }]}>
                          {t('You save {a}', { a: formatCurrency(moneySaved, selectedPlan.currency_code) })}
                        </Text>
                      ) : null}
                    </View>
                    <Button
                      label={t('Pay off')}
                      icon="checkmark-done"
                      loading={busy === 'settle'}
                      disabled={debitAccounts.length === 0 && creditCards.length === 0}
                      onPress={handleEarlySettlement}
                    />
                  </View>
                </Card>
              </View>
            ) : null}

            <View style={{ gap: space.sm }}>
              <Text style={s.sheetHeading}>{t('Schedule')}</Text>
              <Card padded={false}>
                {selectedPlan.schedules.map((slice, i) => {
                  const paid = slice.status === 'paid' || slice.status === 'settled_early';
                  const billed = slice.status === 'billed_to_statement';
                  const isNext = slice.id === selectedPlan.schedules.find(isUnpaid)?.id;
                  return (
                    <View key={slice.id} style={[s.slice, i > 0 && s.sliceRule]}>
                      <View style={[s.sliceDot, paid ? { backgroundColor: c.incomeSoft } : { backgroundColor: c.well }]}>
                        {paid ? (
                          <Ionicons name="checkmark" size={16} color={c.income} />
                        ) : (
                          <Text style={s.sliceNum}>{slice.installment_number}</Text>
                        )}
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={s.sliceTitle} numberOfLines={1}>
                          {formatDateShort(slice.due_date)}
                        </Text>
                        <Text style={s.meta} numberOfLines={2}>
                          {paid
                            ? slice.status === 'settled_early'
                              ? t('Paid early')
                              : t('Paid')
                            : billed
                            ? t('On your card bill')
                            : t('Month {a}', { a: slice.installment_number })}
                          {slice.fee_amount > 0
                            ? ` ${t('· incl. {a} fee', { a: formatCurrency(slice.fee_amount, selectedPlan.currency_code) })}`
                            : ''}
                        </Text>
                      </View>
                      <View style={s.sliceRight}>
                        <Text
                          style={[s.sliceAmount, paid && { color: c.ink3 }]}
                          numberOfLines={1}
                        >
                          {formatCurrency(slice.total_amount, selectedPlan.currency_code)}
                        </Text>
                        {!paid ? (
                          <Button
                            size="sm"
                            variant={isNext ? 'secondary' : 'plain'}
                            label={t('Mark paid')}
                            loading={busy === slice.id}
                            onPress={() => handlePaySingleSlice(selectedPlan, slice)}
                            accessibilityLabel={t('Mark month {a} paid', { a: slice.installment_number })}
                          />
                        ) : null}
                      </View>
                    </View>
                  );
                })}
              </Card>
            </View>
          </>
        ) : null}
      </Sheet>

      {/* Add plan */}
      <Sheet
        visible={showAddPlan}
        onClose={() => setShowAddPlan(false)}
        title={t('Add a monthly plan')}
        footer={
          <>
            <Button variant="plain" label={t('Cancel')} onPress={() => setShowAddPlan(false)} style={{ flex: 1 }} />
            <Button label={t('Save plan')} loading={busy === 'plan'} onPress={handleCreatePlan} style={{ flex: 1 }} />
          </>
        }
      >
        <FormGroup label={t('How are you paying?')}>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {([
              { value: 'microfinance' as const, label: t('Pay-later app') },
              { value: 'credit_card' as const, label: t('Card plan') },
              { value: 'standalone' as const, label: t('Personal or auto loan') },
            ]).map((opt) => {
              const on = planSourceType === opt.value;
              return (
                <Pressable
                  key={opt.value}
                  onPress={() => changeSourceType(opt.value)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  style={{
                    flex: 1,
                    minHeight: 44,
                    paddingHorizontal: 6,
                    paddingVertical: 8,
                    borderRadius: radius.md,
                    borderWidth: 1.5,
                    borderColor: on ? c.tint : c.border,
                    backgroundColor: on ? c.tintSoft : c.surface,
                    justifyContent: 'center',
                  }}
                >
                  <Text
                    style={{ ...type.footnote, fontWeight: '600', color: on ? c.tint : c.ink, textAlign: 'center' }}
                    numberOfLines={2}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </FormGroup>

        {planSourceType === 'microfinance' ? (
          <FormGroup label={t('Which app?')}>
            {microfinanceProviders.length ? (
              <ChoiceChips
                value={effProviderId}
                onChange={setPlanProviderId}
                options={microfinanceProviders.map((p) => ({
                  value: p.id,
                  label: p.name,
                  sub: t('{a} left', { a: formatCurrency(p.available_limit, p.currency_code, true) }),
                }))}
              />
            ) : (
              <View style={{ gap: space.sm }}>
                <Text style={s.meta}>{t('Add the pay-later app first. After you save it, this plan comes back.')}</Text>
                <Button
                  icon="add"
                  label={t('Add a pay-later service')}
                  onPress={() => {
                    setShowAddPlan(false);
                    setResumePlanAfterProvider(true);
                    openAddProvider();
                  }}
                />
              </View>
            )}
          </FormGroup>
        ) : null}

        {planSourceType === 'credit_card' ? (
          <FormGroup label={t('Which card?')}>
            {creditCards.length ? (
              <ChoiceChips
                value={effCardId}
                onChange={setPlanCardId}
                options={creditCards.map((cc) => ({
                  value: cc.id,
                  label: cc.name,
                  sub: t('{a} left', { a: formatCurrency(cc.available_limit, cc.currency_code, true) }),
                }))}
              />
            ) : (
              <View style={{ gap: space.sm }}>
                <Text style={s.meta}>{t('Add a credit card on Money first.')}</Text>
                <Button
                  icon="add"
                  label={t('Add a card')}
                  onPress={() => {
                    setShowAddPlan(false);
                    router.push({ pathname: '/accounts', params: { add: 'card' } });
                  }}
                />
              </View>
            )}
          </FormGroup>
        ) : null}

        <Pairs min={140}>
          <Field label={t('Plan name')} value={planTitle} onChangeText={setPlanTitle} placeholder={t('e.g. iPhone 16 Pro')} />
          <Field label={t('Store or bank')} value={planMerchant} onChangeText={setPlanMerchant} placeholder={t('e.g. B.TECH')} />
          <Field
            label={t('Total price ({a})', { a: planCurrency || base })}
            keyboardType="decimal-pad"
            value={planPrice}
            onChangeText={setPlanPrice}
            placeholder="0.00"
            inputStyle={tabular}
          />
          <Field
            label={t('Paid upfront')}
            keyboardType="decimal-pad"
            value={planDownPayment}
            onChangeText={setPlanDownPayment}
            placeholder="0.00"
            inputStyle={tabular}
          />
          <Field
            label={t('Interest rate (% a year)')}
            hint={t('Use 0 if this plan has no interest.')}
            keyboardType="decimal-pad"
            value={planInterestRate}
            onChangeText={setPlanInterestRate}
            placeholder="0"
            inputStyle={tabular}
          />
          <Field
            label={t('Months')}
            keyboardType="numeric"
            value={planTenure}
            onChangeText={setPlanTenure}
            placeholder="12"
            inputStyle={tabular}
          />
          <Field
            label={t('Payment day')}
            hint={t('Day of the month, from 1 to 31. A short month uses its last day.')}
            keyboardType="numeric"
            value={planDueDay}
            onChangeText={setPlanDueDay}
            placeholder="10"
            inputStyle={tabular}
          />
          <Field
            label={t('Started on')}
            hint={t('Year-month-day, for example 2026-03-15')}
            value={planStart}
            onChangeText={setPlanStart}
            placeholder="2026-03-15"
            autoCapitalize="none"
          />
          <Field
            label={t('Months already paid')}
            hint={t('Those months stay paid and do not take money now.')}
            keyboardType="numeric"
            value={planAlreadyPaid}
            onChangeText={setPlanAlreadyPaid}
            placeholder="0"
            inputStyle={tabular}
          />
        </Pairs>

        {currencies.length > 1 ? (
          <View style={{ marginTop: 28 }}>
            <FormGroup label={t('Currency')}>
              <ChoiceChips
                value={planCurrency}
                onChange={setPlanCurrency}
                options={currencies.map((cur) => ({ value: cur.code, label: cur.code }))}
              />
            </FormGroup>
          </View>
        ) : null}

        <FormGroup label={t('Pay each month from')}>
          {debitAccounts.length || (planSourceType === 'microfinance' && creditCards.length) ? (
            <ChoiceChips
              value={`${planPaySourceType}:${effPaySourceId}`}
              onChange={(v) => {
                const [t, id] = v.split(':') as [PaymentSourceType, string];
                setPlanPaySourceType(t);
                setPlanPaySourceId(id);
              }}
              options={[
                ...debitAccounts.map((a) => ({ value: `debit:${a.id}`, label: displayName(a.name) })),
                ...(planSourceType === 'microfinance'
                  ? creditCards.map((cc) => ({ value: `credit_card:${cc.id}`, label: `${t('Card')} · ${cc.name}` }))
                  : []),
              ]}
            />
          ) : (
            <View style={{ gap: space.sm }}>
              <Text style={s.meta}>{t('Add a bank or cash account on Money first.')}</Text>
              <Button
                icon="add"
                label={t('Add an account')}
                onPress={() => {
                  setShowAddPlan(false);
                  router.push({ pathname: '/accounts', params: { add: 'debit' } });
                }}
              />
            </View>
          )}
        </FormGroup>

        <View style={s.switchRow}>
          <Text style={[s.body, { flex: 1 }]}>{t('This plan has a fee')}</Text>
          <AppSwitch
            value={planHasFee}
            onValueChange={setPlanHasFee}
            trackColor={{ true: c.tint, false: c.border }}
            thumbColor={Platform.OS === 'android' ? c.surface : undefined}
          />
        </View>
        {planHasFee ? (
          <Field
            label={t('Fee rate (%)')}
            hint={t('Percent of the amount left after what you paid upfront.')}
            keyboardType="decimal-pad"
            value={planFeeRate}
            onChangeText={setPlanFeeRate}
            placeholder="0"
            inputStyle={tabular}
          />
        ) : null}
        {Number(planPrice) > 0 && planInterestRate.trim() !== '' ? (
          <Text style={s.meta}>
            {(() => {
              const charges = planChargesFromRates({
                principal: Math.max(0, (Number(planPrice) || 0) - (Number(planDownPayment) || 0)),
                months: Math.max(1, Number(planTenure) || 12),
                interest_rate_annual: Math.max(0, Number(planInterestRate) || 0),
                fee_rate: planHasFee ? Math.max(0, Number(planFeeRate) || 0) : 0,
              });
              const currency = planCurrency || base;
              if (charges.admin_fees > 0) {
                return t('First month about {a}, then {b}', {
                  a: formatCurrency(charges.first_month_installment, currency),
                  b: formatCurrency(charges.monthly_installment, currency),
                });
              }
              return t('Each month about {a}', {
                a: formatCurrency(charges.monthly_installment, currency),
              });
            })()}
          </Text>
        ) : null}

        {Number(planDownPayment) > 0 ? (
          <View style={s.switchRow}>
            <Text style={[s.body, { flex: 1 }]}>{t('Take the upfront payment from my balance now')}</Text>
            <AppSwitch
              value={deductDownNow}
              onValueChange={setDeductDownNow}
              trackColor={{ true: c.tint, false: c.border }}
              thumbColor={Platform.OS === 'android' ? c.surface : undefined}
            />
          </View>
        ) : null}
      </Sheet>

      {/* Edit plan */}
      <Sheet
        visible={!!editingPlan}
        onClose={() => setEditingPlan(null)}
        title={t('Edit monthly plan')}
        footer={
          <>
            {editingPlan ? (
              <Button
                variant="danger"
                icon="trash-outline"
                label={t('Delete')}
                loading={busy === 'delete-plan'}
                onPress={() => handleDeletePlan(editingPlan)}
              />
            ) : null}
            <Button variant="plain" label={t('Cancel')} onPress={() => setEditingPlan(null)} />
            <Button label={t('Save changes')} loading={busy === 'edit-plan'} onPress={handleSaveEditedPlan} style={{ flexGrow: 1, minWidth: 140 }} />
          </>
        }
      >
        <Pairs min={140}>
          <Field label={t('Plan name')} value={planTitle} onChangeText={setPlanTitle} placeholder={t('e.g. iPhone 16 Pro')} />
          <Field label={t('Store or bank')} value={planMerchant} onChangeText={setPlanMerchant} placeholder={t('e.g. B.TECH')} />
          <Field
            label={t('Price ({a})', { a: planCurrency || base })}
            keyboardType="decimal-pad"
            value={planPrice}
            onChangeText={setPlanPrice}
            placeholder="0.00"
            inputStyle={tabular}
          />
          <Field
            label={t('Months')}
            keyboardType="numeric"
            value={planTenure}
            onChangeText={setPlanTenure}
            placeholder="12"
            inputStyle={tabular}
          />
          <Field
            label={t('Started on')}
            hint={t('Year-month-day, for example 2026-03-15')}
            value={planStart}
            onChangeText={setPlanStart}
            placeholder="2026-03-15"
            autoCapitalize="none"
          />
          <Field
            label={t('Months already paid')}
            hint={t('Those months stay paid and do not take money now.')}
            keyboardType="numeric"
            value={planAlreadyPaid}
            onChangeText={setPlanAlreadyPaid}
            placeholder="0"
            inputStyle={tabular}
          />
          <Field
            label={t('Payment day')}
            hint={t('Day of the month, from 1 to 31. A short month uses its last day.')}
            keyboardType="numeric"
            value={planDueDay}
            onChangeText={setPlanDueDay}
            placeholder="10"
            inputStyle={tabular}
          />
          <Field
            label={t('Interest rate (% a year)')}
            hint={t('Use 0 if this plan has no interest.')}
            keyboardType="decimal-pad"
            value={planInterestRate}
            onChangeText={setPlanInterestRate}
            placeholder="0"
            inputStyle={tabular}
          />
        </Pairs>
        <View style={s.switchRow}>
          <Text style={[s.body, { flex: 1 }]}>{t('This plan has a fee')}</Text>
          <AppSwitch
            value={planHasFee}
            onValueChange={setPlanHasFee}
            trackColor={{ true: c.tint, false: c.border }}
            thumbColor={Platform.OS === 'android' ? c.surface : undefined}
          />
        </View>
        {planHasFee ? (
          <Field
            label={t('Fee rate (%)')}
            hint={t('Percent of the amount left after what you paid upfront.')}
            keyboardType="decimal-pad"
            value={planFeeRate}
            onChangeText={setPlanFeeRate}
            placeholder="0"
            inputStyle={tabular}
          />
        ) : null}
        <FormGroup label={t('Pay each month from')}>
          {debitAccounts.length || (editingPlan?.source_type === 'microfinance' && creditCards.length) ? (
            <ChoiceChips
              value={`${planPaySourceType}:${effPaySourceId}`}
              onChange={(v) => {
                const [t, id] = v.split(':') as [PaymentSourceType, string];
                setPlanPaySourceType(t);
                setPlanPaySourceId(id);
              }}
              options={[
                ...debitAccounts.map((a) => ({ value: `debit:${a.id}`, label: displayName(a.name) })),
                ...(editingPlan?.source_type === 'microfinance'
                  ? creditCards.map((cc) => ({ value: `credit_card:${cc.id}`, label: `${t('Card')} · ${cc.name}` }))
                  : []),
              ]}
            />
          ) : (
            <Text style={s.meta}>{t('Add a bank or cash account on Money first.')}</Text>
          )}
        </FormGroup>
      </Sheet>

      {/* Add / edit pay-later service */}
      <Sheet
        visible={showAddProvider}
        onClose={() => {
          setShowAddProvider(false);
          setEditingProvider(null);
          if (resumePlanAfterProvider) {
            setResumePlanAfterProvider(false);
            setShowAddPlan(true);
          }
        }}
        title={editingProvider ? t('Edit pay-later service') : t('Add a pay-later service')}
        subtitle={t('Track your limit on ValU, Sympl, Souhoola, Contact, Forsa and more.')}
        footer={
          <>
            {editingProvider ? (
              <Button
                variant="danger"
                icon="trash-outline"
                label={t('Delete')}
                loading={busy === 'provider'}
                onPress={handleDeleteProvider}
              />
            ) : null}
            <Button
              variant="plain"
              label={t('Cancel')}
              onPress={() => {
                setShowAddProvider(false);
                setEditingProvider(null);
                if (resumePlanAfterProvider) {
                  setResumePlanAfterProvider(false);
                  setShowAddPlan(true);
                }
              }}
              style={{ flex: 1 }}
            />
            <Button
              label={editingProvider ? t('Save changes') : t('Save service')}
              loading={busy === 'provider'}
              onPress={handleSaveProvider}
              style={{ flex: 1 }}
            />
          </>
        }
      >
        <Field label={t('Service name')} value={provName} onChangeText={setProvName} placeholder={t('e.g. ValU')} />
        <Field
          label={t('Total approved limit ({a})', { a: provCurrency || base })}
          keyboardType="decimal-pad"
          value={provLimit}
          onChangeText={setProvLimit}
          placeholder="0.00"
          inputStyle={tabular}
        />
        {currencies.length > 1 ? (
          <FormGroup label={t('Currency')}>
            <ChoiceChips
              value={provCurrency}
              onChange={setProvCurrency}
              options={currencies.map((cur) => ({ value: cur.code, label: cur.code }))}
            />
          </FormGroup>
        ) : null}
      </Sheet>

      <Sheet
        visible={!!payingSlice}
        onClose={() => setPayingSlice(null)}
        title={t('Mark as paid?')}
        subtitle={
          payingSlice
            ? t('Month {a} of {b}: {c}.', {
                a: payingSlice.slice.installment_number,
                b: payingSlice.plan.title,
                c: formatCurrency(payingSlice.slice.total_amount, payingSlice.plan.currency_code),
              })
            : undefined
        }
        footer={
          <>
            <Button variant="plain" label={t('Cancel')} onPress={() => setPayingSlice(null)} style={{ flex: 1 }} />
            <Button
              label={t('Mark paid')}
              loading={!!payingSlice && busy === payingSlice.slice.id}
              onPress={confirmPaySlice}
              style={{ flex: 1 }}
            />
          </>
        }
      >
        {payingSlice ? (
          <>
            {daysBetweenTodayAnd(payingSlice.slice.due_date) > 0 ? (
              <Text style={s.meta}>{t('This is not due yet. Pay it now only if the money already left.')}</Text>
            ) : null}
            <FormGroup label={t('Pay from')}>
              <ChoiceChips
                value={slicePayFrom}
                onChange={setSlicePayFrom}
                options={slicePayOptions(payingSlice.plan)}
              />
            </FormGroup>
          </>
        ) : null}
      </Sheet>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Plan card                                                           */
/* ------------------------------------------------------------------ */

function PlanCard({
  plan,
  maxTenure,
  onPress,
}: {
  plan: InstallmentPlanWithSchedules;
  maxTenure: number;
  onPress: () => void;
}) {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const meta = SOURCE_META[plan.source_type];
  const k = kindColors(c, meta.kind);
  const active = isActive(plan);
  const next = plan.schedules.find(isOpenSlice);
  const onCardBill = plan.schedules.filter((x) => x.status === 'billed_to_statement').length;
  const progress = plan.tenure_months > 0 ? plan.paid_count / plan.tenure_months : 0;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('{a}, {b} a month. Open schedule and early payoff', { a: plan.title, b: formatCurrency(plan.monthly_installment, plan.currency_code) })}
      style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
    >
      <Card padded={false}>
        <View style={s.planBody}>
          <View style={s.planHead}>
            <KindTile kind={meta.kind} icon={meta.icon} />
            <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
              <Text style={s.planTitle} numberOfLines={2}>
                {plan.title}
              </Text>
              <Pill kind={active ? meta.kind : 'income'} label={active ? sourcePillLabel(plan) : t('Paid off')} />
            </View>
            <View style={s.planAmountCol}>
              <Text style={s.planAmount} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                {formatCurrency(plan.monthly_installment, plan.currency_code)}
              </Text>
              <Text style={s.metaRight}>{t('a month')}</Text>
            </View>
          </View>

          <View style={{ gap: 6 }}>
            <Meter value={progress} color={active ? k.fg : c.income} span={plan.tenure_months} maxSpan={maxTenure} />
            <View style={s.between}>
              <Text style={s.meta}>
                {t('{a} of {b} paid', { a: plan.paid_count, b: plan.tenure_months })}
                {onCardBill > 0 ? ` ${t('· {a} on card bill', { a: onCardBill })}` : ''}
              </Text>
              <Text style={[s.meta, { color: c.ink2, fontWeight: '600' }]} numberOfLines={1}>
                {t('{a} left', { a: formatCurrency(plan.remaining_total, plan.currency_code) })}
              </Text>
            </View>
          </View>
        </View>
        <View style={s.planFoot}>
          <Text style={s.planFootText} numberOfLines={1}>
            {next ? (
              next.due_date < todayYMD() ? (
                <Text style={{ color: c.due, fontWeight: '600' }}>{`${t('Overdue since {a} ·', { a: formatDateShort(next.due_date) })} `}</Text>
              ) : (
                `${t('Next: {a}', { a: formatDateShort(next.due_date) })} · `
              )
            ) : (
              `${t('All paid')} · `
            )}
            <Text style={{ color: c.tint }}>{active ? t('Schedule & early payoff') : t('View schedule')}</Text>
          </Text>
          <Ionicons name={dirIcon('chevron-forward')} size={16} color={c.tint} />
        </View>
      </Card>
    </Pressable>
  );
}

/* ------------------------------------------------------------------ */
/* Sheet: bottom sheet on phones, centred dialog on wide screens        */
/* ------------------------------------------------------------------ */

function Sheet({
  visible,
  onClose,
  title,
  subtitle,
  children,
  footer,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const s = useThemedStyles(styles);
  const { width, height } = useLayout();
  const insets = useSafeAreaInsets();
  const wide = width >= 640;
  useHideFabsWhileVisible(visible);
  const [headH, setHeadH] = useState(68);
  const [footH, setFootH] = useState(footer ? 76 : 0);
  // Use nearly the full phone height so the last fields are not sliced by the actions.
  const sheetMax = wide ? Math.round(height * 0.88) : Math.max(320, height - 2);
  const scrollMax = Math.max(160, sheetMax - headH - (footer ? footH : 0) - 6);

  return (
    <Modal
      visible={visible}
      transparent
      animationType={wide ? 'fade' : 'slide'}
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[s.backdrop, { justifyContent: wide ? 'center' : 'flex-end' }]}
      >
        <Pressable style={s.backdropTap} onPress={onClose} accessibilityLabel={t('Close')} />
        <View
          style={[
            s.sheet,
            { flexDirection: 'column', maxHeight: sheetMax },
            wide
              ? { width: Math.min(560, width - 48), borderRadius: radius.xl }
              : {
                  width: '100%',
                  borderTopLeftRadius: radius.xl,
                  borderTopRightRadius: radius.xl,
                },
          ]}
        >
          <View
            style={[s.sheetHead, { flexShrink: 0 }]}
            onLayout={(e) => {
              const h = Math.round(e.nativeEvent.layout.height);
              if (h > 0 && h !== headH) setHeadH(h);
            }}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.sheetTitle} numberOfLines={2} accessibilityRole="header">
                {title}
              </Text>
              {subtitle ? <Text style={s.meta}>{subtitle}</Text> : null}
            </View>
            <IconButton icon="close" variant="plain" label={t('Close')} onPress={onClose} />
          </View>
          <SheetScroll
            maxHeight={scrollMax}
            contentContainerStyle={{
              padding: space.md,
              paddingTop: 2,
              gap: 6,
              paddingBottom: footer ? space.xxl + 24 : space.md + (wide ? 0 : insets.bottom),
            }}
          >
            {children}
          </SheetScroll>
          {footer ? (
            <View
              style={[s.sheetFoot, { flexShrink: 0, paddingBottom: space.sm + (wide ? 0 : insets.bottom) }]}
              onLayout={(e) => {
                const h = Math.round(e.nativeEvent.layout.height);
                if (h > 0 && h !== footH) setFootH(h);
              }}
            >
              {footer}
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/**
 * Form fields two to a row when both fit at `min` width, stacked otherwise.
 * Uses flex rather than measured pixel widths so rounding can never push the
 * second field onto its own line at half width.
 */
function Pairs({ min, children }: { min: number; children: React.ReactNode }) {
  const [w, setW] = useState(0);
  const items = React.Children.toArray(children).filter(Boolean);
  const two = w >= min * 2 + space.sm;
  const rows: React.ReactNode[][] = [];
  for (let i = 0; i < items.length; i += two ? 2 : 1) rows.push(items.slice(i, i + (two ? 2 : 1)));
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ gap: space.xs }}>
      {rows.map((row, r) => {
        const paired = two && row.length === 2 && row.every((child) => React.isValidElement(child));
        if (!paired) {
          return (
            <View key={r} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'stretch' }}>
              {row.map((child, i) => (
                <View key={i} style={{ flex: 1, minWidth: 0 }}>
                  {React.isValidElement(child)
                    ? React.cloneElement(child as React.ReactElement<{ labelLines?: number }>, { labelLines: two ? 2 : undefined })
                    : child}
                </View>
              ))}
            </View>
          );
        }
        const fields = row as React.ReactElement<{ labelLines?: number; slot?: 'all' | 'label' | 'control' | 'hint'; hint?: string }>[];
        const showHints = fields.some((field) => !!field.props.hint);
        return (
          <View key={r} style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-end' }}>
              {fields.map((field, i) => (
                <View key={`label-${i}`} style={{ flex: 1, minWidth: 0 }}>
                  {React.cloneElement(field, { labelLines: 2, slot: 'label' })}
                </View>
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
              {fields.map((field, i) => (
                <View key={`control-${i}`} style={{ flex: 1, minWidth: 0 }}>
                  {React.cloneElement(field, { slot: 'control' })}
                </View>
              ))}
            </View>
            {showHints ? (
              <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
                {fields.map((field, i) => (
                  <View key={`hint-${i}`} style={{ flex: 1, minWidth: 0 }}>
                    {React.cloneElement(field, { slot: 'hint' })}
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

function FormGroup({ label, children }: { label: string; children: React.ReactNode }) {
  const s = useThemedStyles(styles);
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.fieldLabel}>{label}</Text>
      {children}
    </View>
  );
}

function ChartLegend({ color, label }: { color: string; label: string }) {
  const c = usePalette();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: color }} />
      <Text style={{ ...type.footnote, color: c.ink2 }}>{label}</Text>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Styles                                                              */
/* ------------------------------------------------------------------ */

const styles = (c: Palette) => ({
  legend: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: space.md, marginBottom: space.sm },
  month: { paddingVertical: 7, gap: 6 },
  monthHead: { flexDirection: 'row' as const, justifyContent: 'space-between' as const, alignItems: 'baseline' as const },
  monthLabel: { ...type.subhead, color: c.ink2 },
  monthAmount: { ...type.subhead, ...tabular, fontWeight: '600' as const, color: c.ink },
  between: {
    flexDirection: 'row' as const,
    justifyContent: 'space-between' as const,
    alignItems: 'center' as const,
    gap: space.sm,
  },
  meta: { ...type.footnote, ...tabular, color: c.ink3 },
  metaRight: { ...type.caption, color: c.ink3, textAlign: 'right' as const },
  body: { ...type.subhead, ...tabular, color: c.ink2, lineHeight: 20 },
  bodyStrong: { fontWeight: '700' as const, color: c.ink },
  fieldLabel: { ...type.footnote, fontWeight: '600' as const, color: c.ink2 },

  provRow: { paddingHorizontal: space.md, paddingVertical: space.sm, gap: 10 },
  provRule: { borderTopWidth: 1, borderTopColor: c.separator },
  provValueSm: { ...type.bodyStrong, ...tabular, color: c.ink },
  provHead: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: space.sm },
  provName: { ...type.bodyStrong, color: c.ink },

  planBody: { padding: space.md, gap: space.sm },
  planHead: { flexDirection: 'row' as const, alignItems: 'flex-start' as const, gap: space.sm },
  planTitle: { ...type.bodyStrong, color: c.ink },
  planAmountCol: { alignItems: 'flex-end' as const, flexShrink: 0, maxWidth: '42%' as const },
  planAmount: { ...type.title3, ...tabular, color: c.ink },
  planFoot: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: space.xs,
    minHeight: 44,
    paddingHorizontal: space.md,
    borderTopWidth: 1,
    borderTopColor: c.separator,
    backgroundColor: c.surfaceAlt,
  },
  planFootText: { ...type.footnote, ...tabular, fontWeight: '600' as const, color: c.ink2, flex: 1, minWidth: 0 },

  statWrap: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: space.sm },
  sheetHeading: { ...type.title3, color: c.ink, paddingHorizontal: 2 },
  payoffRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: space.sm,
    flexWrap: 'wrap' as const,
    marginTop: space.md,
  },
  payoffValue: { ...type.title1, ...tabular, color: c.ink, marginVertical: 2 },

  slice: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    minHeight: 60,
  },
  sliceRule: { borderTopWidth: 1, borderTopColor: c.separator },
  sliceDot: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  sliceNum: { ...type.caption, ...tabular, fontWeight: '700' as const, color: c.ink2 },
  sliceTitle: { ...type.bodyStrong, ...tabular, color: c.ink },
  sliceRight: { alignItems: 'flex-end' as const, gap: 6, flexShrink: 0 },
  sliceAmount: { ...type.bodyStrong, ...tabular, color: c.ink },

  switchRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: space.sm,
    minHeight: 44,
  },

  backdrop: { flex: 1, backgroundColor: c.overlay, alignItems: 'center' as const },
  backdropTap: { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0 },
  sheet: { backgroundColor: c.bg, overflow: 'hidden' as const },
  sheetHead: {
    flexDirection: 'row' as const,
    alignItems: 'flex-start' as const,
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingTop: space.sm,
    paddingBottom: space.xs,
  },
  sheetTitle: { ...type.title2, color: c.ink },
  sheetFoot: {
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingTop: space.sm,
    borderTopWidth: 1,
    borderTopColor: c.separator,
    backgroundColor: c.bg,
  },
});
