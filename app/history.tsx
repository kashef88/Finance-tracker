import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useFinance } from '@/src/context/FinanceContext';
import { getAllTransactions } from '@/src/services/financeService';
import { Transaction } from '@/src/types/finance';
import {
  currentMonthKey,
  formatCurrency,
  formatDayLabel,
  formatMonthKey,
  shiftMonthKey,
} from '@/src/utils/format';
import { Button, Card, ChipRow, EmptyState, Field, KindTile, Row, Screen, Section } from '@/src/ui/kit';
import { Palette, radius, space, tabular, type, usePalette, useThemedStyles } from '@/src/ui/theme';
import { TransactionEditSheet } from '@/src/components/TransactionEditSheet';

type Filter = 'all' | 'spent' | 'income' | 'transfer' | 'bills';

const BILL_TYPES = new Set(['cc_payment', 'installment_payment']);
const INFLOW_TYPES = new Set(['income', 'investment_yield']);

function matchesFilter(tx: Transaction, filter: Filter) {
  if (filter === 'all') return true;
  if (filter === 'spent') return tx.type === 'expense';
  if (filter === 'income') return INFLOW_TYPES.has(tx.type);
  if (filter === 'transfer') return tx.type === 'transfer';
  return BILL_TYPES.has(tx.type);
}

/** Amount in the main currency, using the rate saved with the entry. */
const inBase = (tx: Transaction) => tx.amount * (tx.exchange_rate || 1);

export default function HistoryScreen() {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const router = useRouter();
  const { settings, recentTransactions, refreshAll } = useFinance();
  const base = settings.base_currency;

  const [all, setAll] = useState<Transaction[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [month, setMonth] = useState(currentMonthKey());
  const [filter, setFilter] = useState<Filter>('all');
  const [category, setCategory] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);

  // recentTransactions changes after every refreshAll, so this keeps the list
  // in step with edits made here or anywhere else in the app.
  useEffect(() => {
    let alive = true;
    getAllTransactions()
      .then((rows) => alive && setAll(rows))
      .finally(() => alive && setLoaded(true));
    return () => {
      alive = false;
    };
  }, [recentTransactions]);

  const thisMonth = currentMonthKey();
  const inMonth = useMemo(() => all.filter((tx) => tx.date.startsWith(month)), [all, month]);

  const totals = useMemo(() => {
    let spent = 0;
    let income = 0;
    let bills = 0;
    for (const tx of inMonth) {
      if (tx.type === 'expense') spent += inBase(tx);
      else if (INFLOW_TYPES.has(tx.type)) income += inBase(tx);
      else if (BILL_TYPES.has(tx.type)) bills += inBase(tx);
    }
    return { spent, income, bills };
  }, [inMonth]);

  const byCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const tx of inMonth) {
      if (tx.type !== 'expense') continue;
      const key = tx.category || 'Other';
      map.set(key, (map.get(key) || 0) + inBase(tx));
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [inMonth]);
  const topCategory = byCategory[0]?.[1] || 1;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return inMonth.filter((tx) => {
      if (!matchesFilter(tx, filter)) return false;
      if (category && (tx.category || 'Other') !== category) return false;
      if (!q) return true;
      return (
        tx.title.toLowerCase().includes(q) ||
        tx.category.toLowerCase().includes(q) ||
        (tx.notes || '').toLowerCase().includes(q)
      );
    });
  }, [inMonth, filter, category, query]);

  const days = useMemo(() => {
    const groups: { date: string; items: Transaction[] }[] = [];
    for (const tx of visible) {
      const last = groups[groups.length - 1];
      if (last && last.date === tx.date) last.items.push(tx);
      else groups.push({ date: tx.date, items: [tx] });
    }
    return groups;
  }, [visible]);

  const counts = useMemo(
    () => ({
      all: inMonth.length,
      spent: inMonth.filter((tx) => matchesFilter(tx, 'spent')).length,
      income: inMonth.filter((tx) => matchesFilter(tx, 'income')).length,
      transfer: inMonth.filter((tx) => matchesFilter(tx, 'transfer')).length,
      bills: inMonth.filter((tx) => matchesFilter(tx, 'bills')).length,
    }),
    [inMonth]
  );

  const changeMonth = (delta: number) => {
    setMonth((m) => shiftMonthKey(m, delta));
    setCategory(null);
  };

  const filtersOn = filter !== 'all' || !!category || !!query.trim();

  return (
    <Screen onRefresh={refreshAll}>
      <View style={s.monthBar}>
        <Pressable
          onPress={() => changeMonth(-1)}
          accessibilityRole="button"
          accessibilityLabel="Previous month"
          style={({ pressed }) => [s.monthBtn, pressed && { opacity: 0.6 }]}
        >
          <Ionicons name="chevron-back" size={22} color={c.ink} />
        </Pressable>
        <Text style={s.monthTitle} accessibilityRole="header">
          {formatMonthKey(month)}
        </Text>
        <Pressable
          onPress={() => month < thisMonth && changeMonth(1)}
          disabled={month >= thisMonth}
          accessibilityRole="button"
          accessibilityLabel="Next month"
          accessibilityState={{ disabled: month >= thisMonth }}
          style={({ pressed }) => [s.monthBtn, month >= thisMonth && { opacity: 0.3 }, pressed && { opacity: 0.6 }]}
        >
          <Ionicons name="chevron-forward" size={22} color={c.ink} />
        </Pressable>
      </View>

      <Card>
        <View style={s.totals}>
          <Total label="Spent" value={formatCurrency(totals.spent, base, true)} />
          <Total label="Income" value={`+${formatCurrency(totals.income, base, true)}`} color={c.income} />
          <Total label="Bills paid" value={formatCurrency(totals.bills, base, true)} />
        </View>
      </Card>

      {byCategory.length ? (
        <Section title="Where it went" detail={category ? 'Tap again to show everything' : 'Tap a category to see its entries'}>
          <Card padded={false}>
            {byCategory.map(([name, value], i) => {
              const on = category === name;
              const pct = totals.spent > 0 ? Math.round((value / totals.spent) * 100) : 0;
              return (
                <Pressable
                  key={name}
                  onPress={() => {
                    setCategory(on ? null : name);
                    if (!on) setFilter('all');
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${name}, ${formatCurrency(value, base)}, ${pct} percent`}
                  style={({ pressed }) => [
                    s.catRow,
                    i > 0 && s.catRule,
                    on && { backgroundColor: c.tintSoft },
                    pressed && !on && { backgroundColor: c.well },
                  ]}
                >
                  <View style={s.catHead}>
                    <Text style={[s.catName, on && { color: c.tint }]} numberOfLines={1}>
                      {name}
                    </Text>
                    <Text style={s.catValue}>
                      {formatCurrency(value, base, true)} · {pct}%
                    </Text>
                  </View>
                  <View style={s.catTrack}>
                    <View
                      style={[
                        s.catFill,
                        { width: `${Math.max(3, (value / topCategory) * 100)}%`, backgroundColor: on ? c.tint : c.ink2 },
                      ]}
                    />
                  </View>
                </Pressable>
              );
            })}
          </Card>
        </Section>
      ) : null}

      <Section title="Entries">
        <Field
          value={query}
          onChangeText={setQuery}
          placeholder="Search by name, category or note"
          returnKeyType="search"
          clearButtonMode="while-editing"
          accessibilityLabel="Search entries"
        />
        <ChipRow
          value={filter}
          onChange={(f) => {
            setFilter(f);
            if (f !== 'all' && f !== 'spent') setCategory(null);
          }}
          options={[
            { value: 'all', label: 'All', count: counts.all },
            { value: 'spent', label: 'Spent', count: counts.spent },
            { value: 'income', label: 'Income', count: counts.income },
            { value: 'bills', label: 'Bills paid', count: counts.bills },
            { value: 'transfer', label: 'Transfers', count: counts.transfer },
          ]}
        />

        {!loaded ? null : days.length === 0 ? (
          <Card padded={false}>
            <EmptyState
              icon={filtersOn ? 'search-outline' : 'receipt-outline'}
              title={filtersOn ? 'Nothing matches' : `Nothing in ${formatMonthKey(month)}`}
              body={filtersOn ? 'Try another search or filter.' : 'Entries you add will show up here.'}
              action={
                filtersOn ? (
                  <Button
                    variant="secondary"
                    label="Clear filters"
                    onPress={() => {
                      setFilter('all');
                      setCategory(null);
                      setQuery('');
                    }}
                  />
                ) : (
                  <Button icon="add" label="Add entry" onPress={() => router.push('/modal')} />
                )
              }
            />
          </Card>
        ) : (
          days.map((day) => {
            const net = day.items.reduce(
              (sum, tx) => sum + (INFLOW_TYPES.has(tx.type) ? inBase(tx) : tx.type === 'transfer' ? 0 : -inBase(tx)),
              0
            );
            return (
              <View key={day.date} style={{ gap: space.xs }}>
                <View style={s.dayHead}>
                  <Text style={s.dayLabel}>{formatDayLabel(day.date)}</Text>
                  <Text style={s.dayNet}>
                    {net > 0 ? '+' : ''}
                    {formatCurrency(net, base, true)}
                  </Text>
                </View>
                <Card padded={false}>
                  {day.items.map((tx, i) => {
                    const inflow = INFLOW_TYPES.has(tx.type);
                    const isPayment = BILL_TYPES.has(tx.type);
                    return (
                      <Row
                        key={tx.id}
                        first={i === 0}
                        leading={
                          <KindTile
                            kind={inflow ? 'income' : 'neutral'}
                            icon={inflow ? 'arrow-down' : isPayment ? 'checkmark' : tx.type === 'transfer' ? 'swap-horizontal' : 'arrow-up'}
                          />
                        }
                        title={tx.title}
                        subtitle={tx.notes ? `${tx.category} · ${tx.notes}` : tx.category}
                        trailing={`${inflow ? '+' : tx.type === 'transfer' ? '' : '−'}${formatCurrency(tx.amount, tx.currency_code)}`}
                        trailingColor={inflow ? c.income : undefined}
                        onPress={() => setEditingTx(tx)}
                        accessibilityLabel={`Edit ${tx.title}`}
                      />
                    );
                  })}
                </Card>
              </View>
            );
          })
        )}
      </Section>

      <TransactionEditSheet tx={editingTx} onClose={() => setEditingTx(null)} />
    </Screen>
  );
}

function Total({ label, value, color }: { label: string; value: string; color?: string }) {
  const c = usePalette();
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ ...type.footnote, color: c.ink3 }}>{label}</Text>
      <Text
        style={{ ...type.title3, ...tabular, color: color ?? c.ink, marginTop: 2 }}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = (c: Palette) => ({
  monthBar: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    gap: space.sm,
  },
  monthBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
  },
  monthTitle: { ...type.title2, color: c.ink, flex: 1, textAlign: 'center' as const },
  totals: { flexDirection: 'row' as const, gap: space.md },
  catRow: { paddingHorizontal: space.md, paddingVertical: 12, gap: 8, minHeight: 56 },
  catRule: { borderTopWidth: 1, borderTopColor: c.separator },
  catHead: { flexDirection: 'row' as const, justifyContent: 'space-between' as const, gap: space.sm },
  catName: { ...type.subhead, fontWeight: '600' as const, color: c.ink, flexShrink: 1 },
  catValue: { ...type.subhead, ...tabular, color: c.ink2 },
  catTrack: { height: 6, borderRadius: 3, backgroundColor: c.well, overflow: 'hidden' as const },
  catFill: { height: 6, borderRadius: 3 },
  dayHead: {
    flexDirection: 'row' as const,
    justifyContent: 'space-between' as const,
    alignItems: 'baseline' as const,
    paddingHorizontal: 2,
    marginTop: space.xs,
  },
  dayLabel: { ...type.footnote, fontWeight: '600' as const, color: c.ink2 },
  dayNet: { ...type.footnote, ...tabular, color: c.ink3 },
});
