import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useFinance } from '@/src/context/FinanceContext';
import {
  collectInvestmentYield,
  payCreditCardStatement,
  payInstallmentSlice,
  markRecurringIncomeReceived,
  payRecurringBill,
  skipRecurringBill,
  setRecurringBillDueDate,
  undoRecurringBillPayment,
  setRecurringIncomeReceived,
  deleteTransaction,
  recordTransaction,
  setBaseCurrency,
} from '@/src/services/financeService';
import { PaymentSourceType, Transaction, UpcomingObligationItem } from '@/src/types/finance';
import { formatCurrency, formatDateShort, todayYMD } from '@/src/utils/format';
import {
  Button,
  Card,
  DepartureBoard,
  DepartureRow,
  ChoiceChips,
  EmptyState,
  Field,
  KindTile,
  NoteBadge,
  NoteHero,
  NoteStat,
  Row,
  Screen,
  Section,
  Segmented,
  Split,
  StackBar,
  Stat,
} from '@/src/ui/kit';
import { Palette, space, tabular, type, usePalette, useThemedStyles } from '@/src/ui/theme';
import { notify } from '@/src/ui/dialog';
import { useToast } from '@/src/ui/toast';
import { Sheet } from '@/src/ui/controls';
import { TransactionEditSheet } from '@/src/components/TransactionEditSheet';
import { BudgetRow, BudgetsSheet } from '@/src/components/Budgets';
import { t } from '@/src/i18n';

function countdownPill(days: number, isInflow: boolean): { label: string; tone: 'urgent' | 'soon' | 'normal' | 'income' } {
  if (isInflow) {
    return { label: days <= 0 ? 'TODAY' : `+${days}D`, tone: 'income' };
  }
  if (days < 0) return { label: t('{a}D LATE', { a: Math.abs(days) }), tone: 'urgent' };
  if (days === 0) return { label: t('TODAY'), tone: 'urgent' };
  if (days === 1) return { label: '1 DAY', tone: 'urgent' };
  if (days <= 3) return { label: t('{a} DAYS', { a: days }), tone: 'urgent' };
  if (days <= 10) return { label: t('{a} DAYS', { a: days }), tone: 'soon' };
  return { label: t('{a} DAYS', { a: days }), tone: 'normal' };
}

export default function HomeScreen() {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const router = useRouter();
  const toast = useToast();
  const {
    metrics,
    debitAccounts,
    creditCards,
    installmentPlans,
    recurringIncomes,
    currencies,
    settings,
    monthCategorySpend,
    upcomingObligations,
    cashflowProjection,
    recentTransactions,
    refreshAll,
  } = useFinance();
  const [horizon, setHorizon] = useState<6 | 12>(6);
  const [showAllDue, setShowAllDue] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [paying, setPaying] = useState<UpcomingObligationItem | null>(null);
  const [payFrom, setPayFrom] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [showBudgets, setShowBudgets] = useState(false);
  const [changingCurrency, setChangingCurrency] = useState(false);
  // A tapped bill reminder links here as /?pay=<bill id>.
  const { pay } = useLocalSearchParams<{ pay?: string }>();
  const [handledPay, setHandledPay] = useState<string | undefined>();
  useEffect(() => {
    if (pay) router.setParams({ pay: undefined });
  }, [pay, router]);

  if (!metrics) return null;
  const base = metrics.base_currency;

  const pace =
    metrics.dti_ratio_percent < 35
      ? { label: t('Comfortable month'), icon: 'leaf' as const }
      : metrics.dti_ratio_percent < 50
      ? { label: t('Busy month'), icon: 'alert-circle' as const }
      : { label: t('Heavy bill month'), icon: 'warning' as const };

  const planForSlice = (item: UpcomingObligationItem) =>
    item.schedule_id ? installmentPlans.find((p) => p.schedules.some((sc) => sc.id === item.schedule_id)) : undefined;

  /** Accounts the person can settle this item with, as "type:id" values. */
  const payOptions = (item: UpcomingObligationItem) => {
    const opts = debitAccounts.map((a) => ({
      value: `debit:${a.id}`,
      label: a.name,
      sub: formatCurrency(a.current_balance, a.currency_code, true),
    }));
    if (item.kind === 'recurring_bill') {
      // Regular bills can go on any card (e.g. Netflix).
      for (const card of creditCards) {
        opts.push({
          value: `credit_card:${card.id}`,
          label: card.name,
          sub: t('Card · {a} left', { a: formatCurrency(card.available_limit, card.currency_code, true) }),
        });
      }
      return opts;
    }
    const plan = planForSlice(item);
    if (plan?.default_payment_source_type === 'credit_card' && plan.default_payment_source_id) {
      const card = creditCards.find((cc) => cc.id === plan.default_payment_source_id);
      if (card) {
        opts.push({
          value: `credit_card:${card.id}`,
          label: card.name,
          sub: t('Card · {a} left', { a: formatCurrency(card.available_limit, card.currency_code, true) }),
        });
      }
    }
    return opts;
  };

  const openSettle = (item: UpcomingObligationItem) => {
    const opts = payOptions(item);
    if (!opts.length) {
      notify(
        t('Add a bank or cash account first'),
        item.is_inflow ? t('Payouts go into your bank or cash account.') : t('Payments come out of your bank or cash account.')
      );
      return;
    }
    const plan = planForSlice(item);
    const preferred =
      item.default_payment_source_id
        ? `${item.default_payment_source_type}:${item.default_payment_source_id}`
        : plan?.default_payment_source_id
        ? `${plan.default_payment_source_type}:${plan.default_payment_source_id}`
        : item.target_debit_account_id
        ? `debit:${item.target_debit_account_id}`
        : '';
    setPayFrom(opts.some((o) => o.value === preferred) ? preferred : opts[0].value);
    setPayAmount(String(item.amount));
    setPaying(item);
  };

  const confirmSettle = async () => {
    const item = paying;
    if (!item || !payFrom) return;
    const [sourceType, ...rest] = payFrom.split(':');
    const sourceId = rest.join(':');
    setPaying(null);
    setBusyId(item.id);
    try {
      // Undo is offered for regular bills and incomes; card bills, plan payments
      // and savings payouts change several records and are undone by deleting
      // the entry in History.
      let undo: (() => Promise<void>) | undefined;
      if (item.kind === 'cc_statement' && item.credit_card_id) {
        await payCreditCardStatement({
          credit_card_id: item.credit_card_id,
          from_debit_account_id: sourceId,
          amount: item.amount,
        });
      } else if (item.schedule_id) {
        await payInstallmentSlice({
          schedule_id: item.schedule_id,
          payment_source_type: sourceType as PaymentSourceType,
          payment_source_id: sourceId,
        });
      } else if (item.kind === 'recurring_bill' && item.recurring_bill_id) {
        const billId = item.recurring_bill_id;
        const paid = await payRecurringBill({
          bill_id: billId,
          amount: Number(payAmount.replace(/,/g, '')) || item.amount,
          source_type: sourceType as PaymentSourceType,
          source_id: sourceId,
        });
        undo = () => undoRecurringBillPayment({ bill_id: billId, ...paid });
      } else if (item.kind === 'cd_yield' && item.investment_id) {
        await collectInvestmentYield({
          investment_id: item.investment_id,
          amount: item.amount,
          target_debit_account_id: sourceId,
        });
      } else if (item.kind === 'recurring_income') {
        const incomeTxId = await recordTransaction({
          title: item.title,
          type: 'income',
          amount: item.amount,
          currency_code: item.currency_code,
          category: 'Salary',
          // Received early? Date it today, not on the future payday.
          date: item.due_date < todayYMD() ? item.due_date : todayYMD(),
          to_account_type: 'debit',
          to_account_id: sourceId,
        });
        const incomeId = item.recurring_income_id;
        const previous = incomeId ? await markRecurringIncomeReceived(incomeId, item.due_date) : null;
        undo = async () => {
          await deleteTransaction(incomeTxId);
          if (incomeId) await setRecurringIncomeReceived(incomeId, previous);
        };
      }
      await refreshAll();
      const message = item.is_inflow
        ? t('{a} marked received', { a: item.title })
        : t('{a} marked paid', { a: item.title });
      const undoFn = undo;
      toast(
        message,
        undoFn
          ? {
              undo: async () => {
                await undoFn();
                await refreshAll();
              },
            }
          : undefined
      );
    } catch (e: any) {
      notify(t('Could not save that'), e?.message || t('Please try again.'));
    } finally {
      setBusyId(null);
    }
  };

  if (pay !== handledPay) {
    setHandledPay(pay);
    const item = pay ? upcomingObligations.find((o) => o.id === pay) : undefined;
    if (item && payOptions(item).length) openSettle(item);
  }

  const skipBill = async () => {
    const item = paying;
    if (!item?.recurring_bill_id) return;
    setPaying(null);
    try {
      const billId = item.recurring_bill_id;
      const previousDue = await skipRecurringBill(billId);
      await refreshAll();
      toast(t('{a} skipped this month', { a: item.title }), {
        undo: previousDue
          ? async () => {
              await setRecurringBillDueDate(billId, previousDue);
              await refreshAll();
            }
          : undefined,
      });
    } catch (e: any) {
      notify(t('Could not skip that'), e?.message || t('Please try again.'));
    }
  };

  const chooseCurrency = async (code: string) => {
    if (code === base || changingCurrency) return;
    setChangingCurrency(true);
    try {
      await setBaseCurrency(code);
      await refreshAll();
    } catch (e: any) {
      notify(t('Could not change the currency'), e?.message || t('Please try again.'));
    } finally {
      setChangingCurrency(false);
    }
  };

  const due = showAllDue ? upcomingObligations : upcomingObligations.slice(0, 3);
  const months = cashflowProjection.slice(0, horizon);
  const maxMonth = Math.max(1, ...months.map((m) => m.total_installments_base));
  const plansTotal = metrics.total_microfinance_debt_base + metrics.total_standalone_debt_base;

  // Budgets closest to (or past) their limit first.
  const budgetRows = Object.entries(settings.category_budgets)
    .sort((a, b) => (monthCategorySpend[b[0]] || 0) / b[1] - (monthCategorySpend[a[0]] || 0) / a[1])
    .slice(0, 4);

  const hasAccount = debitAccounts.length > 0;
  const hasIncome = recurringIncomes.length > 0;
  const hasDebts = creditCards.length > 0 || installmentPlans.length > 0;
  const stepsDone = [hasAccount, hasIncome, creditCards.length > 0, installmentPlans.length > 0].filter(Boolean).length;
  const needsSetup = !hasAccount || !hasIncome || !hasDebts;
  // Currency can only be picked before any money is entered.
  const isFreshSpace = !hasAccount && !hasDebts && recentTransactions.length === 0 && currencies.length > 1;

  return (
    <Screen onRefresh={refreshAll}>
      <NoteHero
        label={t('Left to spend this month')}
        value={formatCurrency(metrics.safe_to_spend_base, base)}
        valueColor={metrics.safe_to_spend_base < 0 ? c.due : undefined}
        badge={<NoteBadge label={pace.label} icon={pace.icon} />}
      >
        <NoteStat label={t('Income')} value={`+${formatCurrency(metrics.monthly_expected_income_base, base, true)}`} color={c.income} />
        <NoteStat label={t('Bills due')} value={formatCurrency(metrics.monthly_obligations_due_base, base, true)} color={metrics.monthly_obligations_due_base > 0 ? c.due : undefined} />
        <NoteStat label={t('Spent so far')} value={formatCurrency(metrics.monthly_daily_expenses_base, base, true)} />
      </NoteHero>

      {needsSetup ? (
        <Section title={t('Get started')} detail={t('{a} of 4 done · a few steps and your month is clear', { a: stepsDone })}>
          <Card padded={false}>
            {isFreshSpace ? (
              <View style={s.currencyStep}>
                <Text style={s.currencyTitle}>{t('Your main currency')}</Text>
                <Text style={s.currencySub}>{t('Totals and “Left to spend” are shown in this currency.')}</Text>
                <ChoiceChips
                  value={base}
                  onChange={chooseCurrency}
                  options={[...currencies]
                    .sort((a, b) => a.code.localeCompare(b.code))
                    .map((cur) => ({ value: cur.code, label: cur.code, sub: cur.name }))}
                />
              </View>
            ) : null}
            <Row
              first={!isFreshSpace}
              leading={<KindTile kind={hasAccount ? 'income' : 'neutral'} icon={hasAccount ? 'checkmark' : 'wallet-outline'} />}
              title={t('Add your bank or cash account')}
              subtitle={t('Where your salary arrives')}
              onPress={() => router.push({ pathname: '/accounts', params: { add: 'debit' } })}
            />
            <Row
              leading={<KindTile kind={hasIncome ? 'income' : 'neutral'} icon={hasIncome ? 'checkmark' : 'cash-outline'} />}
              title={t('Add your salary')}
              subtitle={t('So we know what’s left to spend each month')}
              onPress={() => router.push({ pathname: '/accounts', params: { add: 'income' } })}
            />
            <Row
              leading={<KindTile kind={creditCards.length ? 'income' : 'card'} icon={creditCards.length ? 'checkmark' : 'card-outline'} />}
              title={t('Add a credit card')}
              subtitle={t('See bills before they are due')}
              onPress={() => router.push({ pathname: '/accounts', params: { add: 'card' } })}
            />
            <Row
              leading={<KindTile kind={installmentPlans.length ? 'income' : 'payLater'} icon={installmentPlans.length ? 'checkmark' : 'calendar-outline'} />}
              title={t('Add a monthly plan')}
              subtitle={t('ValU, Sympl, a loan or a card plan')}
              onPress={() => router.push({ pathname: '/installments', params: { add: 'plan' } })}
            />
          </Card>
        </Section>
      ) : null}

      <Split ratio={[1.1, 1]}>
        <DepartureBoard
          title={t('Next bills due')}
          countLabel={
            upcomingObligations.length
              ? t('{a} UPCOMING', { a: upcomingObligations.length })
              : 'CLEAR'
          }
          footer={
            upcomingObligations.length > 3 ? (
              <Pressable
                onPress={() => setShowAllDue((v) => !v)}
                accessibilityRole="button"
                style={({ pressed }) => [s.boardMoreRow, pressed && { opacity: 0.72 }]}
              >
                <Text style={s.boardMoreText}>
                  {showAllDue ? t('Show less') : t('Show all {a} upcoming', { a: upcomingObligations.length })}
                </Text>
              </Pressable>
            ) : undefined
          }
        >
          {upcomingObligations.length === 0 ? (
            <View style={{ paddingVertical: space.lg, alignItems: 'center', gap: 4 }}>
              <Text style={{ ...type.bodyStrong, color: c.boardInk }}>{t('Nothing due in the next 45 days')}</Text>
              <Text style={{ ...type.footnote, color: c.boardInk2, textAlign: 'center' }}>
                {t('Add rent, a credit card or a monthly plan to see upcoming due dates here.')}
              </Text>
              <Pressable
                onPress={() => router.push({ pathname: '/installments', params: { add: 'bill' } })}
                accessibilityRole="button"
                hitSlop={8}
                style={({ pressed }) => [{ marginTop: space.xs }, pressed && { opacity: 0.7 }]}
              >
                <Text style={s.boardMoreText}>{t('Add a regular bill')}</Text>
              </Pressable>
            </View>
          ) : (
            due.map((item, i) => {
              const pill = countdownPill(item.days_until_due, item.is_inflow);
              return (
                <DepartureRow
                  key={item.id}
                  first={i === 0}
                  badgeLabel={pill.label}
                  badgeTone={pill.tone}
                  title={item.title}
                  subtitle={`${item.subtitle} · ${formatDateShort(item.due_date)}`}
                  amount={`${item.is_inflow ? '+' : ''}${formatCurrency(item.amount, item.currency_code)}`}
                  amountColor={item.is_inflow ? '#34D399' : undefined}
                  actionLabel={item.is_inflow ? t('Received') : t('Mark paid')}
                  actionLoading={busyId === item.id}
                  onAction={() => openSettle(item)}
                />
              );
            })
          )}
        </DepartureBoard>

        <View style={{ gap: space.xl }}>
          <Section
            title={t('Plan payments ahead')}
            detail={t('What your monthly plans take each month')}
            action={
              <Segmented
                style={{ width: 112 }}
                value={horizon}
                onChange={setHorizon}
                options={[
                  { value: 6, label: '6M' },
                  { value: 12, label: '12M' },
                ]}
              />
            }
          >
            <Card>
              <View style={s.legend}>
                <Legend color={c.card} label={t('Card plans')} />
                <Legend color={c.payLater} label={t('Pay-later')} />
                <Legend color={c.loan} label={t('Loans')} />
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

          <Section title={t('What you’re worth')}>
            <Card>
              <Text style={s.netLabel}>{t('Total after debts')}</Text>
              <Text style={s.netValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                {formatCurrency(metrics.net_worth_base, base)}
              </Text>
              <View style={{ marginVertical: space.md }}>
                <StackBar
                  height={10}
                  total={metrics.total_assets_base + metrics.total_liabilities_base}
                  parts={[
                    { value: metrics.total_assets_base, color: c.income },
                    { value: metrics.total_liabilities_base, color: c.due },
                  ]}
                />
              </View>
              <View style={s.statRow}>
                <Pressable onPress={() => router.push('/investments')} style={{ flex: 1 }} accessibilityRole="button">
                  <Stat label={t('You have')} value={formatCurrency(metrics.total_assets_base, base, true)} color={c.income} />
                  <Text style={s.statNote}>
                    {t('Cash {a} · Savings {b}', {
                      a: formatCurrency(metrics.total_liquid_cash_base, base, true),
                      b: formatCurrency(metrics.total_investments_gross_base, base, true),
                    })}
                  </Text>
                </Pressable>
                <Pressable onPress={() => router.push('/installments')} style={{ flex: 1 }} accessibilityRole="button">
                  <Stat label={t('You owe')} value={formatCurrency(metrics.total_liabilities_base, base, true)} color={c.due} />
                  <Text style={s.statNote}>
                    {t('Cards {a} · Plans {b}', {
                      a: formatCurrency(metrics.total_cc_debt_base, base, true),
                      b: formatCurrency(plansTotal, base, true),
                    })}
                  </Text>
                </Pressable>
              </View>
            </Card>
          </Section>
        </View>
      </Split>

      {budgetRows.length ? (
        <Section
          title={t('Budgets this month')}
          action={<Button variant="plain" size="sm" label={t('Edit')} onPress={() => setShowBudgets(true)} />}
        >
          <Card padded={false}>
            {budgetRows.map(([cat, limit], i) => (
              <BudgetRow
                key={cat}
                first={i === 0}
                name={cat}
                spent={monthCategorySpend[cat] || 0}
                limit={limit}
                currency={base}
                onPress={() => router.push('/history')}
              />
            ))}
          </Card>
        </Section>
      ) : recentTransactions.length ? (
        <Card>
          <View style={s.budgetPrompt}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.budgetPromptTitle}>{t('Set monthly budgets')}</Text>
              <Text style={s.budgetPromptBody}>{t('Get a heads-up before food or shopping runs over.')}</Text>
            </View>
            <Button variant="secondary" size="sm" label={t('Set budgets')} onPress={() => setShowBudgets(true)} />
          </View>
        </Card>
      ) : null}

      <Section
        title={t('Recent activity')}
        action={
          recentTransactions.length ? (
            <Button variant="plain" size="sm" label={t('See all')} onPress={() => router.push('/history')} />
          ) : undefined
        }
      >
        <Card padded={false}>
          {recentTransactions.length === 0 ? (
            <EmptyState
              icon="receipt-outline"
              title={t('No activity yet')}
              body={t('Add your first expense or income to start tracking.')}
              action={<Button label={t('Add entry')} icon="add" onPress={() => router.push('/modal')} />}
            />
          ) : (
            recentTransactions.slice(0, 4).map((tx, i) => {
              const inflow = tx.type === 'income' || tx.type === 'investment_yield';
              const isPayment = tx.type === 'cc_payment' || tx.type === 'installment_payment';
              return (
                <Row
                  key={tx.id}
                  first={i === 0}
                  leading={
                    <KindTile
                      kind={inflow ? 'income' : 'neutral'}
                      icon={inflow ? 'arrow-down' : isPayment ? 'checkmark' : 'arrow-up'}
                    />
                  }
                  title={t(tx.title)}
                  subtitle={`${t(tx.category)} · ${formatDateShort(tx.date)}`}
                  trailing={`${inflow ? '+' : '−'}${formatCurrency(tx.amount, tx.currency_code)}`}
                  trailingColor={inflow ? c.income : undefined}
                  onPress={() => setEditingTx(tx)}
                  accessibilityLabel={t('Edit {a}', { a: tx.title })}
                />
              );
            })
          )}
        </Card>
      </Section>

      <TransactionEditSheet tx={editingTx} onClose={() => setEditingTx(null)} />
      <BudgetsSheet visible={showBudgets} onClose={() => setShowBudgets(false)} />

      <Sheet
        visible={!!paying}
        title={paying ? (paying.is_inflow ? t('Record {a}', { a: paying.title }) : t('Pay {a}', { a: paying.title })) : ''}
        onClose={() => setPaying(null)}
      >
        {paying ? (
          <>
            {paying.kind === 'recurring_bill' ? (
              <Field
                label={t('Amount this month ({a})', { a: paying.currency_code })}
                hint={t('Change it if this month’s bill is different.')}
                keyboardType="decimal-pad"
                value={payAmount}
                onChangeText={setPayAmount}
                inputStyle={tabular}
              />
            ) : (
              <Text style={s.payAmount}>
                {paying.is_inflow ? '+' : ''}
                {formatCurrency(paying.amount, paying.currency_code)}
              </Text>
            )}
            <View style={{ gap: 6 }}>
              <Text style={s.payLabel}>{paying.is_inflow ? t('Paid into') : t('Pay from')}</Text>
              <ChoiceChips value={payFrom} onChange={setPayFrom} options={payOptions(paying)} />
            </View>
            <View style={s.sheetActions}>
              {paying.kind === 'recurring_bill' ? (
                <Button variant="plain" label={t('Skip this month')} onPress={skipBill} style={{ marginRight: 'auto' }} />
              ) : null}
              <Button variant="plain" label={t('Cancel')} onPress={() => setPaying(null)} />
              <Button
                icon="checkmark"
                label={paying.is_inflow ? t('Mark received') : t('Mark paid')}
                onPress={confirmSettle}
              />
            </View>
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  const c = usePalette();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: color }} />
      <Text style={{ ...type.footnote, color: c.ink2 }}>{label}</Text>
    </View>
  );
}

const styles = (c: Palette) => ({
  boardMoreRow: {
    borderTopWidth: 1,
    borderTopColor: c.boardLine,
    minHeight: 44,
    marginTop: 4,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  boardMoreText: { ...type.callout, color: '#60A5FA' },
  legend: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: space.md, marginBottom: space.sm },
  month: { paddingVertical: 7, gap: 6 },
  monthHead: { flexDirection: 'row' as const, justifyContent: 'space-between' as const, alignItems: 'baseline' as const },
  monthLabel: { ...type.subhead, color: c.ink2 },
  monthAmount: { ...type.subhead, ...tabular, fontWeight: '600' as const, color: c.ink },
  netLabel: { ...type.footnote, color: c.ink3 },
  netValue: { ...type.title1, ...tabular, color: c.ink, marginTop: 2 },
  statRow: { flexDirection: 'row' as const, gap: space.md },
  statNote: { ...type.caption, ...tabular, color: c.ink3, marginTop: 4 },
  sheetActions: {
    flexDirection: 'row' as const,
    justifyContent: 'flex-end' as const,
    flexWrap: 'wrap' as const,
    gap: space.xs,
    marginTop: space.xs,
  },
  payAmount: { ...type.title1, ...tabular, color: c.ink },
  payLabel: { ...type.footnote, fontWeight: '600' as const, color: c.ink2 },
  currencyStep: { padding: space.md, gap: space.xs },
  budgetPrompt: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: space.sm },
  budgetPromptTitle: { ...type.bodyStrong, color: c.ink },
  budgetPromptBody: { ...type.footnote, color: c.ink3, marginTop: 2 },
  currencyTitle: { ...type.bodyStrong, color: c.ink },
  currencySub: { ...type.footnote, color: c.ink3, marginBottom: 4 },
});
