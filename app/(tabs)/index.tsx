import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useFinance } from '@/src/context/FinanceContext';
import {
  collectInvestmentYield,
  payCreditCardStatement,
  payInstallmentSlice,
} from '@/src/services/financeService';
import { UpcomingObligationItem } from '@/src/types/finance';
import { formatCurrency, formatDateShort, formatDueIn } from '@/src/utils/format';
import {
  Button,
  Card,
  EmptyState,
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
import { MoneyKind, Palette, space, tabular, type, usePalette, useThemedStyles } from '@/src/ui/theme';
import { confirmAction, notify } from '@/src/ui/dialog';

type IconName = React.ComponentProps<typeof KindTile>['icon'];

function obligationKind(item: UpcomingObligationItem): { kind: MoneyKind; label: string; icon: IconName } {
  if (item.is_inflow) return { kind: 'income', label: 'Payout', icon: 'arrow-down' };
  switch (item.kind) {
    case 'cc_statement':
      return { kind: 'card', label: 'Card bill', icon: 'card' };
    case 'cc_installment_slice':
      return { kind: 'card', label: 'Card plan', icon: 'card-outline' };
    case 'microfinance_slice':
      return { kind: 'payLater', label: 'Pay-later', icon: 'bag-handle' };
    default:
      return { kind: 'loan', label: 'Loan', icon: 'car' };
  }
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
        valueColor={metrics.safe_to_spend_base < 0 ? '#FFD1CB' : undefined}
        badge={<NoteBadge label={pace.label} icon={pace.icon} />}
      >
        <NoteStat label="Income" value={`+${formatCurrency(metrics.monthly_expected_income_base, base, true)}`} />
        <NoteStat label="Bills due" value={formatCurrency(metrics.monthly_obligations_due_base, base, true)} />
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
        <Section
          title="Coming up"
          detail={
            upcomingObligations.length
              ? `${upcomingObligations.length} in the next 45 days`
              : undefined
          }
        >
          <Card padded={false}>
            {upcomingObligations.length === 0 ? (
              <EmptyState icon="checkmark-circle-outline" title="Nothing due" body="No bills or plan payments in the next 45 days." />
            ) : (
              due.map((item, i) => {
                const k = obligationKind(item);
                const late = !item.is_inflow && item.days_until_due < 0;
                const soon = !item.is_inflow && item.days_until_due <= 3;
                return (
                  <Row
                    key={item.id}
                    first={i === 0}
                    leading={<KindTile kind={k.kind} icon={k.icon} />}
                    title={item.title}
                    subtitle={`${formatDueIn(item.days_until_due)} · ${formatDateShort(item.due_date)}`}
                    subtitleColor={late || soon ? c.due : undefined}
                    trailing={`${item.is_inflow ? '+' : ''}${formatCurrency(item.amount, item.currency_code)}`}
                    trailingColor={item.is_inflow ? c.income : undefined}
                    action={
                      <Button
                        size="sm"
                        variant={item.is_inflow ? 'secondary' : soon || late ? 'primary' : 'secondary'}
                        color={item.is_inflow ? c.income : undefined}
                        label={item.is_inflow ? 'Mark received' : 'Mark paid'}
                        loading={busyId === item.id}
                        onPress={() => settle(item)}
                        accessibilityLabel={`${item.is_inflow ? 'Mark received' : 'Mark paid'}: ${item.title}`}
                      />
                    }
                  />
                );
              })
            )}
            {upcomingObligations.length > 3 ? (
              <Pressable
                onPress={() => setShowAllDue((v) => !v)}
                accessibilityRole="button"
                style={({ pressed }) => [s.moreRow, pressed && { backgroundColor: c.well }]}
              >
                <Text style={s.moreText}>
                  {showAllDue ? 'Show less' : `Show all ${upcomingObligations.length}`}
                </Text>
              </Pressable>
            ) : null}
          </Card>
        </Section>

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
                />
              );
            })
          )}
        </Card>
      </Section>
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
  moreRow: {
    borderTopWidth: 1,
    borderTopColor: c.separator,
    minHeight: 48,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  moreText: { ...type.callout, fontWeight: '600' as const, color: c.tint },
  legend: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: space.md, marginBottom: space.sm },
  month: { paddingVertical: 7, gap: 6 },
  monthHead: { flexDirection: 'row' as const, justifyContent: 'space-between' as const, alignItems: 'baseline' as const },
  monthLabel: { ...type.subhead, color: c.ink2 },
  monthAmount: { ...type.subhead, ...tabular, fontWeight: '600' as const, color: c.ink },
  netLabel: { ...type.footnote, color: c.ink3 },
  netValue: { ...type.title1, ...tabular, color: c.ink, marginTop: 2 },
  statRow: { flexDirection: 'row' as const, gap: space.md },
  statNote: { ...type.caption, ...tabular, color: c.ink3, marginTop: 4 },
});
