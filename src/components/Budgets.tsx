import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useFinance } from '@/src/context/FinanceContext';
import { saveCategoryBudgets } from '@/src/services/financeService';
import { categoriesFor } from '@/src/utils/categories';
import { formatCurrency } from '@/src/utils/format';
import { Button, Field } from '@/src/ui/kit';
import { Sheet } from '@/src/ui/controls';
import { notify } from '@/src/ui/dialog';
import { useToast } from '@/src/ui/toast';
import { Palette, space, tabular, type, usePalette, useThemedStyles } from '@/src/ui/theme';

/** Plain-language status for one category's budget. */
export function budgetStatus(spent: number, limit: number, currency: string) {
  const left = limit - spent;
  const pct = limit > 0 ? spent / limit : 0;
  return {
    pct,
    over: left < 0,
    warn: left >= 0 && pct >= 0.8,
    label:
      left < 0
        ? `${formatCurrency(-left, currency, true)} over`
        : `${formatCurrency(left, currency, true)} left`,
  };
}

/** One category: name, "x of y", and a bar that turns amber at 80% and red when over. */
export function BudgetRow({
  name,
  spent,
  limit,
  currency,
  first,
  selected,
  onPress,
}: {
  name: string;
  spent: number;
  limit?: number;
  currency: string;
  first?: boolean;
  selected?: boolean;
  onPress?: () => void;
}) {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const status = limit ? budgetStatus(spent, limit, currency) : null;
  const barColor = status?.over ? c.due : status?.warn ? c.warn : selected ? c.tint : c.ink2;
  const width = status ? Math.min(100, Math.max(3, status.pct * 100)) : 100;

  const body = (
    <>
      <View style={s.head}>
        <Text style={[s.name, selected && { color: c.tint }]} numberOfLines={1}>
          {name}
        </Text>
        <Text style={s.value}>
          {formatCurrency(spent, currency, true)}
          {limit ? ` of ${formatCurrency(limit, currency, true)}` : ''}
        </Text>
      </View>
      <View style={s.track}>
        <View style={[s.fill, { width: `${width}%`, backgroundColor: barColor }]} />
      </View>
      {status ? (
        <Text style={[s.status, status.over ? { color: c.due } : status.warn ? { color: c.warn } : null]}>{status.label}</Text>
      ) : null}
    </>
  );

  const rowStyle = [s.row, !first && s.rule, selected && { backgroundColor: c.tintSoft }];
  if (!onPress) return <View style={rowStyle}>{body}</View>;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={`${name}, ${formatCurrency(spent, currency)} spent${status ? `, ${status.label}` : ''}`}
      style={({ pressed }) => [...rowStyle, pressed && !selected && { backgroundColor: c.well }]}
    >
      {body}
    </Pressable>
  );
}

/** Set a monthly limit per expense category. Blank means no budget. */
export function BudgetsSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  return (
    <Sheet visible={visible} title="Monthly budgets" onClose={onClose}>
      {visible ? <BudgetsForm onClose={onClose} /> : null}
    </Sheet>
  );
}

function BudgetsForm({ onClose }: { onClose: () => void }) {
  const c = usePalette();
  const toast = useToast();
  const { settings, monthCategorySpend, refreshAll } = useFinance();
  const base = settings.base_currency;
  const categories = Array.from(
    new Set([...categoriesFor('expense', settings), ...Object.keys(settings.category_budgets)])
  );
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(categories.map((cat) => [cat, settings.category_budgets[cat] ? String(settings.category_budgets[cat]) : '']))
  );
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const next: Record<string, number> = {};
    for (const [cat, raw] of Object.entries(values)) {
      const n = Number(raw.replace(/,/g, ''));
      if (raw.trim() && !(n >= 0)) {
        notify('Check the amounts', `Use numbers only for ${cat}.`);
        return;
      }
      if (n > 0) next[cat] = n;
    }
    setSaving(true);
    try {
      await saveCategoryBudgets(next);
      onClose();
      await refreshAll();
      toast(Object.keys(next).length ? 'Budgets saved' : 'Budgets cleared');
    } catch (e: any) {
      notify('Could not save budgets', e?.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Text style={{ ...type.subhead, color: c.ink2 }}>
        Set how much you want to spend each month, in {base}. Leave a category empty for no limit.
      </Text>
      {categories.map((cat) => (
        <View key={cat} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ ...type.bodyStrong, color: c.ink }} numberOfLines={1}>
              {cat}
            </Text>
            <Text style={{ ...type.caption, ...tabular, color: c.ink3 }}>
              Spent {formatCurrency(monthCategorySpend[cat] || 0, base, true)} this month
            </Text>
          </View>
          <View style={{ width: 130 }}>
            <Field
              value={values[cat]}
              onChangeText={(t) => setValues((v) => ({ ...v, [cat]: t }))}
              keyboardType="decimal-pad"
              placeholder="No limit"
              inputStyle={{ ...tabular, textAlign: 'right' }}
              accessibilityLabel={`${cat} monthly budget`}
            />
          </View>
        </View>
      ))}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.xs, marginTop: space.xs }}>
        <Button variant="plain" label="Cancel" onPress={onClose} />
        <Button label="Save budgets" onPress={save} loading={saving} />
      </View>
    </>
  );
}

const styles = (c: Palette) => ({
  row: { paddingHorizontal: space.md, paddingVertical: 12, gap: 6, minHeight: 56 },
  rule: { borderTopWidth: 1, borderTopColor: c.separator },
  head: { flexDirection: 'row' as const, justifyContent: 'space-between' as const, gap: space.sm },
  name: { ...type.subhead, fontWeight: '600' as const, color: c.ink, flexShrink: 1 },
  value: { ...type.subhead, ...tabular, color: c.ink2 },
  track: { height: 6, borderRadius: 3, backgroundColor: c.well, overflow: 'hidden' as const },
  fill: { height: 6, borderRadius: 3 },
  status: { ...type.caption, ...tabular, color: c.ink3 },
});
