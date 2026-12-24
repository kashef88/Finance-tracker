import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useFinance } from '@/src/context/FinanceContext';
import {
  collectInvestmentYield,
  sellInvestment,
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
} from '@/src/ui/kit';
import { Palette, space, tabular, type, usePalette, useThemedStyles } from '@/src/ui/theme';
import { notify } from '@/src/ui/dialog';
import { useToast } from '@/src/ui/toast';
import { Sheet } from '@/src/ui/controls';
import { TransactionEditSheet } from '@/src/components/TransactionEditSheet';
import { BudgetRow, BudgetsSheet } from '@/src/components/Budgets';
import { displayName, t, tDayCount } from '@/src/i18n';

function upcomingCountLabel(count: number): string {
  if (count === 1) return t('1 upcoming');
  if (count === 2) return t('2 upcoming');
  return t('{a} UPCOMING', { a: count });
}

function countdownPill(days: number, isInflow: boolean): { label: string; tone: 'urgent' | 'soon' | 'normal' | 'income' } {
  if (isInflow) {
    return { label: days <= 0 ? t('TODAY') : tDayCount(days, 'in'), tone: 'income' };
  }
  if (days < 0) return { label: t('{a}D LATE', { a: Math.abs(days) }), tone: 'urgent' };
  if (days === 0) return { label: t('TODAY'), tone: 'urgent' };
  if (days === 1) return { label: tDayCount(1), tone: 'urgent' };
  if (days <= 3) return { label: tDayCount(days), tone: 'urgent' };
  if (days <= 10) return { label: tDayCount(days), tone: 'soon' };
  return { label: tDayCount(days), tone: 'normal' };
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
    settings,
    monthCategorySpend,
    upcomingObligations,
    recentTransactions,
    refreshAll,
  } = useFinance();
  const [showAllDue, setShowAllDue] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [paying, setPaying] = useState<UpcomingObligationItem | null>(null);
  const [payFrom, setPayFrom] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [showBudgets, setShowBudgets] = useState(false);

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
      label: displayName(a.name),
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

  const resolvePreferredPayFrom = (item: UpcomingObligationItem): string | null => {
    const opts = payOptions(item);
    if (!opts.length) return null;
    const plan = planForSlice(item);
    const preferred =
      item.default_payment_source_id
        ? `${item.default_payment_source_type}:${item.default_payment_source_id}`
        : plan?.default_payment_source_id
        ? `${plan.default_payment_source_type}:${plan.default_payment_source_id}`
        : item.target_debit_account_id
        ? `debit:${item.target_debit_account_id}`
        : '';
    if (preferred && opts.some((o) => o.value === preferred)) return preferred;
    if (opts.length === 1) return opts[0].value;
    return null;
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
    const preferred = resolvePreferredPayFrom(item);
    setPayFrom(preferred ?? opts[0].value);
    setPayAmount(String(item.amount));
    setPaying(item);
  };

  const executeSettle = async (item: UpcomingObligationItem, payFromValue: string, amountOverride?: number) => {
    const [sourceType, ...rest] = payFromValue.split(':');
    const sourceId = rest.join(':');
    setBusyId(item.id);
    try {
      // Undo is offered for regular bills and incomes. Card bills, plan payments
      // and savings cash-outs can be undone by deleting the entry in History.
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
          amount: amountOverride ?? item.amount,
          source_type: sourceType as PaymentSourceType,
          source_id: sourceId,
        });
        undo = () => undoRecurringBillPayment({ bill_id: billId, ...paid });
      } else if (item.kind === 'cd_yield' && item.investment_id) {
        if (item.id.startsWith('cd-mature-')) {
          await sellInvestment({
            investment_id: item.investment_id,
            amount: item.amount,
            target_debit_account_id: sourceId,
          });
        } else {
          await collectInvestmentYield({
            investment_id: item.investment_id,
            amount: item.amount,
            target_debit_account_id: sourceId,
            payout_date: item.due_date,
          });
        }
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

  const handleQuickSettle = async (item: UpcomingObligationItem) => {
    const opts = payOptions(item);
    if (!opts.length) {
      notify(
        t('Add a bank or cash account first'),
        item.is_inflow ? t('Payouts go into your bank or cash account.') : t('Payments come out of your bank or cash account.')
      );
      return;
    }
    const preferred = resolvePreferredPayFrom(item);
    // Bills and salary that are not due yet need a look first, so a tap
    // does not record next month’s payment today by accident.
    if (preferred && item.days_until_due <= 0) {
      await executeSettle(item, preferred);
    } else {
      openSettle(item);
    }
  };

  const confirmSettle = async () => {
    const item = paying;
    if (!item || !payFrom) return;
    const override = item.kind === 'recurring_bill' ? Number(payAmount.replace(/,/g, '')) || item.amount : undefined;
    setPaying(null);
    await executeSettle(item, payFrom, override);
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

  const due = showAllDue ? upcomingObligations : upcomingObligations.slice(0, 3);

  // Budgets closest to (or past) their limit first.
  const budgetRows = Object.entries(settings.category_budgets)
    .sort((a, b) => (monthCategorySpend[b[0]] || 0) / b[1] - (monthCategorySpend[a[0]] || 0) / a[1])
    .slice(0, 4);

  return (
    <Screen onRefresh={refreshAll} clearFabs contentStyle={{ gap: space.xs }}>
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

      <DepartureBoard
        title={t('Coming up')}
        countLabel={
          upcomingObligations.length
            ? upcomingCountLabel(upcomingObligations.length)
            : t('CLEAR')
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
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm, marginTop: space.xs }}>
              <Pressable
                onPress={() => router.push({ pathname: '/installments', params: { add: 'bill' } })}
                accessibilityRole="button"
                hitSlop={8}
                style={({ pressed }) => [pressed && { opacity: 0.7 }]}
              >
                <Text style={s.boardMoreText}>{t('Add a regular bill')}</Text>
              </Pressable>
              <Pressable
                onPress={() => router.push({ pathname: '/accounts', params: { add: 'card' } })}
                accessibilityRole="button"
                hitSlop={8}
                style={({ pressed }) => [pressed && { opacity: 0.7 }]}
              >
                <Text style={s.boardMoreText}>{t('Add a card')}</Text>
              </Pressable>
              <Pressable
                onPress={() => router.push({ pathname: '/installments', params: { add: 'plan' } })}
                accessibilityRole="button"
                hitSlop={8}
                style={({ pressed }) => [pressed && { opacity: 0.7 }]}
              >
                <Text style={s.boardMoreText}>{t('Add a plan')}</Text>
              </Pressable>
            </View>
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
                title={displayName(item.title)}
                subtitle={`${item.subtitle} · ${formatDateShort(item.due_date)}`}
                amount={`${item.is_inflow ? '+' : ''}${formatCurrency(item.amount, item.currency_code)}`}
                amountColor={item.is_inflow ? '#34D399' : undefined}
                actionLabel={item.is_inflow ? t('Mark received') : t('Mark paid')}
                actionLoading={busyId === item.id}
                onPress={() => openSettle(item)}
                onAction={() => handleQuickSettle(item)}
              />
            );
          })
        )}
      </DepartureBoard>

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
      ) : null}

      <Section title={t('Recent activity')}>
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
              const inflow = tx.type === 'income' || tx.type === 'investment_yield' || tx.type === 'investment_sell';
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
          {recentTransactions.length ? (
            <Pressable
              onPress={() => router.push('/history')}
              accessibilityRole="button"
              style={({ pressed }) => [{ paddingHorizontal: space.md, paddingVertical: space.xs }, pressed && { opacity: 0.7 }]}
            >
              <Text style={{ ...type.callout, color: c.tint }}>{t('See all')}</Text>
            </Pressable>
          ) : null}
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
            {paying.days_until_due > 0 ? (
              <Text style={s.payHint}>
                {paying.is_inflow
                  ? t('This is not due yet. You can still record it early.')
                  : t('This is not due yet. Pay it now only if the money already left.')}
              </Text>
            ) : null}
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
  sheetActions: {
    flexDirection: 'row' as const,
    justifyContent: 'flex-end' as const,
    flexWrap: 'wrap' as const,
    gap: space.xs,
    marginTop: space.xs,
  },
  payAmount: { ...type.title1, ...tabular, color: c.ink },
  payLabel: { ...type.footnote, fontWeight: '600' as const, color: c.ink2 },
  payHint: { ...type.subhead, color: c.ink2 },
});
