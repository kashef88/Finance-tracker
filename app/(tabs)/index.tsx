import React, { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useFinance } from '@/src/context/FinanceContext';
import {
  collectInvestmentYield,
  deleteTransaction,
  payCreditCardStatement,
  payInstallmentSlice,
  recordTransaction,
  updateTransaction,
} from '@/src/services/financeService';
import { Transaction, UpcomingObligationItem } from '@/src/types/finance';
import { formatCurrency, formatDateShort } from '@/src/utils/format';
import {
  Button,
  Card,
  DepartureBoard,
  DepartureRow,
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
import { Palette, radius, space, tabular, type, usePalette, useThemedStyles } from '@/src/ui/theme';
import { confirmAction, notify } from '@/src/ui/dialog';

function countdownPill(days: number, isInflow: boolean): { label: string; tone: 'urgent' | 'soon' | 'normal' | 'income' } {
  if (isInflow) {
    return { label: days <= 0 ? 'TODAY' : `+${days}D`, tone: 'income' };
  }
  if (days < 0) return { label: `${Math.abs(days)}D LATE`, tone: 'urgent' };
  if (days === 0) return { label: 'TODAY', tone: 'urgent' };
  if (days === 1) return { label: '1 DAY', tone: 'urgent' };
  if (days <= 3) return { label: `${days} DAYS`, tone: 'urgent' };
  if (days <= 10) return { label: `${days} DAYS`, tone: 'soon' };
  return { label: `${days} DAYS`, tone: 'normal' };
}

export default function HomeScreen() {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const router = useRouter();
  const { metrics, debitAccounts, creditCards, installmentPlans, upcomingObligations, cashflowProjection, recentTransactions, refreshAll } =
    useFinance();
  const [horizon, setHorizon] = useState<6 | 12>(6);
  const [showAllDue, setShowAllDue] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [txTitle, setTxTitle] = useState('');
  const [txAmount, setTxAmount] = useState('');
  const [txCategory, setTxCategory] = useState('');
  const [txDate, setTxDate] = useState('');
  const [txNotes, setTxNotes] = useState('');
  const [txSaving, setTxSaving] = useState(false);

  const openEditTx = (tx: Transaction) => {
    setEditingTx(tx);
    setTxTitle(tx.title);
    setTxAmount(String(tx.amount));
    setTxCategory(tx.category);
    setTxDate(tx.date);
    setTxNotes(tx.notes || '');
  };

  const handleSaveTx = async () => {
    if (!editingTx) return;
    const amt = Number(txAmount);
    if (!txTitle.trim() || !(amt > 0)) {
      notify('Missing details', 'Enter a title and an amount above zero.');
      return;
    }
    setTxSaving(true);
    try {
      await updateTransaction(editingTx.id, {
        title: txTitle,
        amount: amt,
        category: txCategory,
        date: txDate,
        notes: txNotes,
      });
      setEditingTx(null);
      await refreshAll();
    } catch (e: any) {
      notify('Could not save that', e?.message || 'Please try again.');
    } finally {
      setTxSaving(false);
    }
  };

  const handleDeleteTx = async () => {
    if (!editingTx) return;
    const ok = await confirmAction(
      `Delete ${editingTx.title}?`,
      'This removes the entry and reverses its balance change.',
      'Delete',
      true
    );
    if (!ok) return;
    setTxSaving(true);
    try {
      await deleteTransaction(editingTx.id);
      setEditingTx(null);
      await refreshAll();
    } catch (e: any) {
      notify('Could not delete that', e?.message || 'Please try again.');
    } finally {
      setTxSaving(false);
    }
  };

  if (!metrics) return null;
  const base = metrics.base_currency;

  const pace =
    metrics.dti_ratio_percent < 35
      ? { label: 'Comfortable month', icon: 'leaf' as const }
      : metrics.dti_ratio_percent < 50
      ? { label: 'Busy month', icon: 'alert-circle' as const }
      : { label: 'Heavy bill month', icon: 'warning' as const };

  const settle = async (item: UpcomingObligationItem) => {
    const account = debitAccounts[0];
    if (!account) {
      notify('Add a bank or cash account first', 'Payments come out of your bank or cash account.');
      return;
    }
    const amount = formatCurrency(item.amount, item.currency_code);
    const ok = await confirmAction(
      item.is_inflow ? 'Record this payout?' : 'Mark as paid?',
      item.is_inflow
        ? `${amount} from ${item.title} goes into ${account.name}.`
        : `${amount} for ${item.title} comes out of ${account.name}.`,
      item.is_inflow ? 'Mark received' : 'Mark paid'
    );
    if (!ok) return;
    setBusyId(item.id);
    try {
      if (item.kind === 'cc_statement' && item.credit_card_id) {
        await payCreditCardStatement({
          credit_card_id: item.credit_card_id,
          from_debit_account_id: account.id,
          amount: item.amount,
        });
      } else if (item.schedule_id) {
        await payInstallmentSlice({ schedule_id: item.schedule_id });
      } else if (item.kind === 'cd_yield' && item.investment_id) {
        await collectInvestmentYield({
          investment_id: item.investment_id,
          amount: item.amount,
          target_debit_account_id: account.id,
        });
      } else if (item.kind === 'recurring_income') {
        const dest =
          debitAccounts.find((a) => a.id === item.target_debit_account_id) ?? account;
        await recordTransaction({
          title: item.title,
          type: 'income',
          amount: item.amount,
          currency_code: item.currency_code,
          category: 'Salary',
          date: item.due_date,
          to_account_type: 'debit',
          to_account_id: dest.id,
        });
      }
      await refreshAll();
    } catch (e: any) {
      notify('Could not save that', e?.message || 'Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  const due = showAllDue ? upcomingObligations : upcomingObligations.slice(0, 3);
  const months = cashflowProjection.slice(0, horizon);
  const maxMonth = Math.max(1, ...months.map((m) => m.total_installments_base));
  const plansTotal = metrics.total_microfinance_debt_base + metrics.total_standalone_debt_base;

  return (
    <Screen onRefresh={refreshAll}>
      <NoteHero
        label="Left to spend this month"
        value={formatCurrency(metrics.safe_to_spend_base, base)}
        valueColor={metrics.safe_to_spend_base < 0 ? c.due : undefined}
        badge={<NoteBadge label={pace.label} icon={pace.icon} />}
      >
        <NoteStat label="Income" value={`+${formatCurrency(metrics.monthly_expected_income_base, base, true)}`} color={c.income} />
        <NoteStat label="Bills due" value={formatCurrency(metrics.monthly_obligations_due_base, base, true)} color={metrics.monthly_obligations_due_base > 0 ? c.due : undefined} />
        <NoteStat label="Spent so far" value={formatCurrency(metrics.monthly_daily_expenses_base, base, true)} />
      </NoteHero>

      {debitAccounts.length === 0 || (creditCards.length === 0 && installmentPlans.length === 0) ? (
        <Section title="Get started" detail="Three quick steps and your month is clear">
          <Card padded={false}>
            <Row
              first
              leading={<KindTile kind={debitAccounts.length ? 'income' : 'neutral'} icon={debitAccounts.length ? 'checkmark' : 'wallet-outline'} />}
              title="Add your bank or cash account"
              subtitle="Where your salary arrives"
              onPress={() => router.push('/accounts')}
            />
            <Row
              leading={<KindTile kind={creditCards.length ? 'income' : 'card'} icon={creditCards.length ? 'checkmark' : 'card-outline'} />}
              title="Add a credit card"
              subtitle="See bills before they are due"
              onPress={() => router.push('/accounts')}
            />
            <Row
              leading={<KindTile kind={installmentPlans.length ? 'income' : 'payLater'} icon={installmentPlans.length ? 'checkmark' : 'calendar-outline'} />}
              title="Add a monthly plan"
              subtitle="ValU, Sympl, a loan or a card plan"
              onPress={() => router.push('/installments')}
            />
          </Card>
        </Section>
      ) : null}

      <Split ratio={[1.1, 1]}>
        <DepartureBoard
          title="Next bills due"
          countLabel={
            upcomingObligations.length
              ? `${upcomingObligations.length} UPCOMING`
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
                  {showAllDue ? 'Show less' : `Show all ${upcomingObligations.length} upcoming`}
                </Text>
              </Pressable>
            ) : undefined
          }
        >
          {upcomingObligations.length === 0 ? (
            <View style={{ paddingVertical: space.lg, alignItems: 'center', gap: 4 }}>
              <Text style={{ ...type.bodyStrong, color: c.boardInk }}>Nothing due in the next 45 days</Text>
              <Text style={{ ...type.footnote, color: c.boardInk2, textAlign: 'center' }}>
                Add a credit card or monthly plan to see upcoming due dates here.
              </Text>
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
                  actionLabel={item.is_inflow ? 'Received' : 'Mark paid'}
                  actionLoading={busyId === item.id}
                  onAction={() => settle(item)}
                />
              );
            })
          )}
        </DepartureBoard>

        <View style={{ gap: space.xl }}>
          <Section
            title="Plan payments ahead"
            detail="What your monthly plans take each month"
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
                <Legend color={c.card} label="Card plans" />
                <Legend color={c.payLater} label="Pay-later" />
                <Legend color={c.loan} label="Loans" />
              </View>
              {months.length === 0 ? (
                <EmptyState icon="calendar-clear-outline" title="No plans yet" body="Add a monthly plan to see how payments drop off." />
              ) : (
                months.map((m, i) => (
                  <View key={m.month_key} style={s.month}>
                    <View style={s.monthHead}>
                      <Text style={[s.monthLabel, i === 0 && { color: c.tint, fontWeight: '700' }]}>
                        {i === 0 ? `${m.label} · now` : m.label}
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

          <Section title="What you’re worth">
            <Card>
              <Text style={s.netLabel}>Total after debts</Text>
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
                  <Stat label="You have" value={formatCurrency(metrics.total_assets_base, base, true)} color={c.income} />
                  <Text style={s.statNote}>
                    Cash {formatCurrency(metrics.total_liquid_cash_base, base, true)} · Savings{' '}
                    {formatCurrency(metrics.total_investments_gross_base, base, true)}
                  </Text>
                </Pressable>
                <Pressable onPress={() => router.push('/installments')} style={{ flex: 1 }} accessibilityRole="button">
                  <Stat label="You owe" value={formatCurrency(metrics.total_liabilities_base, base, true)} color={c.due} />
                  <Text style={s.statNote}>
                    Cards {formatCurrency(metrics.total_cc_debt_base, base, true)} · Plans{' '}
                    {formatCurrency(plansTotal, base, true)}
                  </Text>
                </Pressable>
              </View>
            </Card>
          </Section>
        </View>
      </Split>

      <Section title="Recent activity">
        <Card padded={false}>
          {recentTransactions.length === 0 ? (
            <EmptyState
              icon="receipt-outline"
              title="No activity yet"
              body="Add your first expense or income to start tracking."
              action={<Button label="Add entry" icon="add" onPress={() => router.push('/modal')} />}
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
                  title={tx.title}
                  subtitle={`${tx.category} · ${formatDateShort(tx.date)}`}
                  trailing={`${inflow ? '+' : '−'}${formatCurrency(tx.amount, tx.currency_code)}`}
                  trailingColor={inflow ? c.income : undefined}
                  onPress={() => openEditTx(tx)}
                  accessibilityLabel={`Edit ${tx.title}`}
                />
              );
            })
          )}
        </Card>
      </Section>

      <Modal visible={!!editingTx} transparent animationType="fade" onRequestClose={() => setEditingTx(null)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.backdrop}>
          <Pressable style={s.backdropTap} onPress={() => setEditingTx(null)} accessibilityLabel="Close" />
          <ScrollView contentContainerStyle={s.sheetScroll} keyboardShouldPersistTaps="handled" style={{ width: '100%', flexGrow: 0 }}>
            <View style={s.sheet}>
              <Text style={s.sheetTitle} accessibilityRole="header">
                Edit entry
              </Text>
              <Field label="Title" value={txTitle} onChangeText={setTxTitle} />
              <Field
                label={`Amount (${editingTx?.currency_code ?? base})`}
                keyboardType="decimal-pad"
                value={txAmount}
                onChangeText={setTxAmount}
                inputStyle={tabular}
              />
              <Field label="Category" value={txCategory} onChangeText={setTxCategory} />
              <Field label="Date (YYYY-MM-DD)" value={txDate} onChangeText={setTxDate} inputStyle={tabular} />
              <Field label="Notes" value={txNotes} onChangeText={setTxNotes} />
              <View style={s.sheetActions}>
                <Button
                  variant="danger"
                  icon="trash-outline"
                  label="Delete"
                  onPress={handleDeleteTx}
                  loading={txSaving}
                  style={{ marginRight: 'auto' }}
                />
                <Button variant="plain" label="Cancel" onPress={() => setEditingTx(null)} />
                <Button label="Save changes" onPress={handleSaveTx} loading={txSaving} />
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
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
  backdrop: {
    flex: 1,
    backgroundColor: c.overlay,
    justifyContent: 'center' as const,
    alignItems: 'center' as const,
  },
  backdropTap: { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0 },
  sheetScroll: {
    flexGrow: 1,
    justifyContent: 'center' as const,
    alignItems: 'center' as const,
    padding: space.md,
  },
  sheet: {
    width: '100%' as const,
    maxWidth: 480,
    backgroundColor: c.bg,
    borderRadius: radius.xl,
    padding: space.lg,
    gap: space.md,
    borderWidth: 1,
    borderColor: c.separator,
  },
  sheetTitle: { ...type.title2, color: c.ink },
  sheetActions: {
    flexDirection: 'row' as const,
    justifyContent: 'flex-end' as const,
    flexWrap: 'wrap' as const,
    gap: space.xs,
    marginTop: space.xs,
  },
});
