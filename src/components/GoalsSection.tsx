import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFinance } from '@/src/context/FinanceContext';
import {
  addGoalContribution,
  createSavingsGoal,
  deleteGoalContribution,
  deleteSavingsGoal,
  getGoalContributions,
  restoreGoalContribution,
  restoreSavingsGoal,
  updateSavingsGoal,
} from '@/src/services/goalsService';
import { GoalContribution, SavingsGoalComputed } from '@/src/types/finance';
import { currentMonthKey, formatCurrency, formatDayLabel, formatMonthKey, shiftMonthKey } from '@/src/utils/format';
import { Button, Card, ChoiceChips, EmptyState, Field, KindTile, Section } from '@/src/ui/kit';
import { Sheet } from '@/src/ui/controls';
import { confirmAction, notify } from '@/src/ui/dialog';
import { useToast } from '@/src/ui/toast';
import { Palette, radius, space, tabular, type, usePalette, useThemedStyles } from '@/src/ui/theme';
import { dirIcon, t } from '@/src/i18n';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const GOAL_IDEAS: { name: string; icon: IconName }[] = [
  { name: t('Emergency fund'), icon: 'shield-checkmark-outline' },
  { name: t('Car'), icon: 'car-outline' },
  { name: t('Wedding'), icon: 'heart-outline' },
  { name: t('Travel'), icon: 'airplane-outline' },
  { name: t('Home'), icon: 'home-outline' },
  { name: t('Education'), icon: 'school-outline' },
  { name: t('Hajj or Umrah'), icon: 'moon-outline' },
  { name: t('New phone'), icon: 'phone-portrait-outline' },
];
const ICONS: IconName[] = [
  'flag-outline',
  'shield-checkmark-outline',
  'car-outline',
  'heart-outline',
  'airplane-outline',
  'home-outline',
  'school-outline',
  'moon-outline',
  'phone-portrait-outline',
  'gift-outline',
];

const parseAmount = (raw: string) => Number(raw.replace(/,/g, ''));

/** Goal progress line: when the date is set, how much a month gets there. */
function goalPlan(goal: SavingsGoalComputed): string {
  if (goal.reached) return t('Goal reached');
  if (goal.target_date && goal.monthly_needed !== null) {
    const by = formatMonthKey(goal.target_date.slice(0, 7));
    return goal.monthly_needed > 0
      ? t('Save {a} a month to reach it by {b}', { a: formatCurrency(goal.monthly_needed, goal.currency_code, true), b: by })
      : t('On track for {a}', { a: by });
  }
  return t('{a} to go', { a: formatCurrency(goal.remaining, goal.currency_code, true) });
}

/** Savings goals: lives at the top of the Savings tab. */
export function GoalsSection() {
  const { savingsGoals, settings } = useFinance();
  const s = useThemedStyles(styles);
  const [editing, setEditing] = useState<SavingsGoalComputed | 'new' | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = savingsGoals.find((g) => g.id === openId) ?? null;
  const base = settings.base_currency;

  const totalSaved = savingsGoals.filter((g) => g.currency_code === base).reduce((sum, g) => sum + g.saved, 0);

  return (
    <Section
      title={t('Goals')}
      detail={
        savingsGoals.length
          ? t('{a} set aside', { a: formatCurrency(totalSaved, base, true) })
          : t('Save toward an emergency fund, a car or a trip')
      }
      action={<Button variant="secondary" icon="add" label={t('Add goal')} onPress={() => setEditing('new')} />}
    >
      {savingsGoals.length === 0 ? (
        <Card padded={false}>
          <EmptyState
            icon="flag-outline"
            title={t('No goals yet')}
            body={t('Pick something to save for. We show how much to put aside each month to get there on time.')}
            action={<Button icon="add" label={t('Add a goal')} onPress={() => setEditing('new')} />}
          />
        </Card>
      ) : (
        <View style={s.list}>
          {savingsGoals.map((goal) => (
            <GoalCard key={goal.id} goal={goal} onPress={() => setOpenId(goal.id)} />
          ))}
        </View>
      )}

      <Sheet visible={!!open} title={open?.name ?? ''} onClose={() => setOpenId(null)}>
        {open ? (
          <GoalDetail
            key={open.id}
            goal={open}
            onEdit={() => {
              setOpenId(null);
              setEditing(open);
            }}
          />
        ) : null}
      </Sheet>

      <Sheet
        visible={!!editing}
        title={editing === 'new' ? t('New goal') : t('Edit goal')}
        onClose={() => setEditing(null)}
      >
        {editing ? (
          <GoalForm
            key={editing === 'new' ? 'new' : editing.id}
            goal={editing === 'new' ? null : editing}
            onDone={() => setEditing(null)}
          />
        ) : null}
      </Sheet>
    </Section>
  );
}

function GoalCard({ goal, onPress }: { goal: SavingsGoalComputed; onPress: () => void }) {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const pct = Math.round(goal.progress * 100);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('{a}, {b} of {c} saved. {d}', {
        a: goal.name,
        b: formatCurrency(goal.saved, goal.currency_code),
        c: formatCurrency(goal.target_amount, goal.currency_code),
        d: goalPlan(goal),
      })}
      style={({ pressed }) => [pressed && { opacity: 0.85 }]}
    >
      <Card>
        <View style={s.cardHead}>
          <KindTile kind={goal.reached ? 'income' : 'savings'} icon={goal.icon as IconName} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.name} numberOfLines={1}>
              {goal.name}
            </Text>
            <Text style={[s.plan, goal.reached && { color: c.income }]} numberOfLines={2}>
              {goalPlan(goal)}
            </Text>
          </View>
          <Ionicons name={dirIcon('chevron-forward')} size={18} color={c.ink3} />
        </View>
        <View style={s.track}>
          <View
            style={[
              s.fill,
              { width: `${Math.max(goal.saved > 0 ? 3 : 0, pct)}%`, backgroundColor: goal.reached ? c.income : c.tint },
            ]}
          />
        </View>
        <View style={s.amounts}>
          <Text style={s.saved}>{formatCurrency(goal.saved, goal.currency_code, true)}</Text>
          <Text style={s.target}>
            {t('{a}% of {b}', { a: pct, b: formatCurrency(goal.target_amount, goal.currency_code, true) })}
          </Text>
        </View>
      </Card>
    </Pressable>
  );
}

function GoalDetail({ goal, onEdit }: { goal: SavingsGoalComputed; onEdit: () => void }) {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const toast = useToast();
  const { refreshAll } = useFinance();
  const [amount, setAmount] = useState(goal.monthly_needed ? String(goal.monthly_needed) : '');
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<GoalContribution[] | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    getGoalContributions(goal.id)
      .then((rows) => alive && setHistory(rows))
      .catch(() => alive && setHistory([]));
    return () => {
      alive = false;
    };
  }, [goal.id, version]);

  const move = async (direction: 1 | -1) => {
    const n = parseAmount(amount);
    if (!(n > 0)) {
      notify(t('Enter an amount'), t('Enter an amount above zero.'));
      return;
    }
    setBusy(true);
    try {
      const contributionId = await addGoalContribution(goal.id, direction * n);
      await refreshAll();
      setVersion((v) => v + 1);
      setAmount('');
      const reachedNow = direction === 1 && !goal.reached && goal.saved + n >= goal.target_amount;
      toast(
        reachedNow
          ? t('{a} reached!', { a: goal.name })
          : direction === 1
          ? t('{a} added to {b}', { a: formatCurrency(n, goal.currency_code), b: goal.name })
          : t('{a} taken out of {b}', { a: formatCurrency(n, goal.currency_code), b: goal.name }),
        {
          undo: async () => {
            await deleteGoalContribution(contributionId);
            await refreshAll();
            setVersion((v) => v + 1);
          },
        }
      );
    } catch (e: any) {
      notify(
        t('Could not save that'),
        e?.message === 'more_than_saved'
          ? t('You can take out up to {a}.', { a: formatCurrency(goal.saved, goal.currency_code) })
          : e?.message || t('Please try again.')
      );
    } finally {
      setBusy(false);
    }
  };

  const undo = async (row: GoalContribution) => {
    const ok = await confirmAction(
      t('Remove this entry?'),
      t('{a} on {b} will no longer count toward this goal.', {
        a: formatCurrency(row.amount, goal.currency_code),
        b: formatDayLabel(row.date),
      }),
      t('Remove'),
      true
    );
    if (!ok) return;
    try {
      await deleteGoalContribution(row.id);
      await refreshAll();
      setVersion((v) => v + 1);
      toast(t('Entry removed'), {
        undo: async () => {
          await restoreGoalContribution(row.id);
          await refreshAll();
          setVersion((v) => v + 1);
        },
      });
    } catch (e: any) {
      notify(t('Could not delete that'), e?.message || t('Please try again.'));
    }
  };

  return (
    <>
      <View style={s.detailHead}>
        <Text style={s.detailSaved}>{formatCurrency(goal.saved, goal.currency_code)}</Text>
        <Text style={s.target}>
          {t('of {a}', { a: formatCurrency(goal.target_amount, goal.currency_code) })}
        </Text>
      </View>
      <View style={s.track}>
        <View
          style={[
            s.fill,
            { width: `${Math.round(goal.progress * 100)}%`, backgroundColor: goal.reached ? c.income : c.tint },
          ]}
        />
      </View>
      <Text style={[s.plan, goal.reached && { color: c.income }]}>{goalPlan(goal)}</Text>

      <Field
        label={t('Amount ({a})', { a: goal.currency_code })}
        keyboardType="decimal-pad"
        value={amount}
        onChangeText={setAmount}
        placeholder="0.00"
        inputStyle={tabular}
      />
      <Text style={s.note}>
        {t('This only tracks what you set aside. Your account balances don’t change.')}
      </Text>
      <View style={s.actions}>
        <Button
          variant="plain"
          icon="remove"
          label={t('Take out')}
          onPress={() => move(-1)}
          loading={busy}
          disabled={goal.saved <= 0}
        />
        <Button icon="add" label={t('Add money')} onPress={() => move(1)} loading={busy} />
      </View>

      <Text style={s.heading}>{t('History')}</Text>
      {history === null ? null : history.length === 0 ? (
        <Text style={s.note}>{t('Nothing added yet.')}</Text>
      ) : (
        <View style={s.historyBox}>
          {history.slice(0, 12).map((row, i) => (
            <Pressable
              key={row.id}
              onLongPress={() => undo(row)}
              onPress={() => undo(row)}
              accessibilityRole="button"
              accessibilityLabel={t('Remove {a} from {b}', {
                a: formatCurrency(row.amount, goal.currency_code),
                b: formatDayLabel(row.date),
              })}
              style={[s.historyRow, i > 0 && s.rule]}
            >
              <Text style={s.historyDate}>
                {formatDayLabel(row.date)}
                {row.note === 'starting' ? ` · ${t('Already saved')}` : row.note ? ` · ${row.note}` : ''}
              </Text>
              <Text style={[s.historyAmount, { color: row.amount < 0 ? c.due : c.income }]}>
                {row.amount > 0 ? '+' : ''}
                {formatCurrency(row.amount, goal.currency_code)}
              </Text>
            </Pressable>
          ))}
        </View>
      )}

      <View style={[s.actions, { marginTop: space.xs }]}>
        <Button variant="secondary" icon="create-outline" label={t('Edit goal')} onPress={onEdit} />
      </View>
    </>
  );
}

function GoalForm({ goal, onDone }: { goal: SavingsGoalComputed | null; onDone: () => void }) {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const toast = useToast();
  const { settings, refreshAll } = useFinance();
  const [name, setName] = useState(goal?.name ?? '');
  const [icon, setIcon] = useState<IconName>((goal?.icon as IconName) ?? 'flag-outline');
  const [target, setTarget] = useState(goal ? String(goal.target_amount) : '');
  const [already, setAlready] = useState('');
  const thisMonth = currentMonthKey();
  const [hasDate, setHasDate] = useState(goal ? !!goal.target_date : true);
  const [month, setMonth] = useState(goal?.target_date?.slice(0, 7) ?? shiftMonthKey(thisMonth, 11));
  const [saving, setSaving] = useState(false);
  const currency = goal?.currency_code ?? settings.base_currency;

  const targetNum = parseAmount(target);
  const alreadyNum = parseAmount(already) || 0;
  const monthsLeft = hasDate ? Math.max(1, monthsBetween(thisMonth, month) + 1) : null;
  const preview =
    monthsLeft && targetNum > 0 && !goal
      ? Math.ceil(Math.max(0, targetNum - alreadyNum) / monthsLeft)
      : null;

  const save = async () => {
    if (!name.trim() || !(targetNum > 0)) {
      notify(t('A couple of details missing'), t('Enter a name and how much you want to save.'));
      return;
    }
    if (!goal && (alreadyNum < 0 || Number.isNaN(alreadyNum))) {
      notify(t('Check the amounts'), t('Use numbers only for {a}.', { a: t('Already saved') }));
      return;
    }
    // Last day of the chosen month.
    const targetDate = hasDate ? `${shiftMonthKey(month, 1)}-01` : null;
    const endOfMonth = targetDate ? lastDayBefore(targetDate) : null;
    setSaving(true);
    try {
      if (goal) {
        await updateSavingsGoal(goal.id, { name, target_amount: targetNum, target_date: endOfMonth, icon });
      } else {
        await createSavingsGoal({
          name,
          target_amount: targetNum,
          currency_code: currency,
          target_date: endOfMonth,
          icon,
          already_saved: alreadyNum,
        });
      }
      onDone();
      await refreshAll();
      toast(goal ? t('Goal updated') : t('{a} added', { a: name.trim() }));
    } catch (e: any) {
      notify(t('Could not save that'), e?.message || t('Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!goal) return;
    const ok = await confirmAction(
      t('Delete {a}?', { a: goal.name }),
      t('The goal and its history are removed. Your account balances don’t change.'),
      t('Delete'),
      true
    );
    if (!ok) return;
    setSaving(true);
    try {
      const goalId = goal.id;
      await deleteSavingsGoal(goalId);
      onDone();
      await refreshAll();
      toast(t('Goal deleted'), {
        undo: async () => {
          await restoreSavingsGoal(goalId);
          await refreshAll();
        },
      });
    } catch (e: any) {
      notify(t('Could not delete that'), e?.message || t('Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Field label={t('What are you saving for?')} value={name} onChangeText={setName} placeholder={t('e.g. Emergency fund')} />
      {!goal && !name ? (
        <ChoiceChips
          value={null}
          onChange={(v) => {
            setName(v);
            const idea = GOAL_IDEAS.find((g) => g.name === v);
            if (idea) setIcon(idea.icon);
          }}
          options={GOAL_IDEAS.map((g) => ({ value: g.name, label: g.name }))}
        />
      ) : null}

      <View style={s.iconRow} accessibilityRole="radiogroup" accessibilityLabel={t('Icon')}>
        {ICONS.map((ic) => {
          const on = ic === icon;
          return (
            <Pressable
              key={ic}
              onPress={() => setIcon(ic)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={ic.replace('-outline', '')}
              hitSlop={4}
              style={[s.iconChip, on && { backgroundColor: c.tintSoft, borderColor: c.tint }]}
            >
              <Ionicons name={ic} size={20} color={on ? c.tint : c.ink2} />
            </Pressable>
          );
        })}
      </View>

      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <View style={{ flex: 1 }}>
          <Field
            label={t('Target ({a})', { a: currency })}
            keyboardType="decimal-pad"
            value={target}
            onChangeText={setTarget}
            placeholder="0.00"
            inputStyle={tabular}
          />
        </View>
        {!goal ? (
          <View style={{ flex: 1 }}>
            <Field
              label={t('Already saved')}
              keyboardType="decimal-pad"
              value={already}
              onChangeText={setAlready}
              placeholder="0.00"
              inputStyle={tabular}
            />
          </View>
        ) : null}
      </View>

      <View style={{ gap: 6 }}>
        <Text style={s.label}>{t('When do you need it?')}</Text>
        <ChoiceChips
          value={hasDate ? 'date' : 'none'}
          onChange={(v) => setHasDate(v === 'date')}
          options={[
            { value: 'date', label: t('By a month') },
            { value: 'none', label: t('No deadline') },
          ]}
        />
        {hasDate ? (
          <View style={s.monthRow}>
            <Pressable
              onPress={() => setMonth((m) => (m > thisMonth ? shiftMonthKey(m, -1) : m))}
              disabled={month <= thisMonth}
              accessibilityRole="button"
              accessibilityLabel={t('Previous month')}
              hitSlop={8}
              style={[s.monthBtn, month <= thisMonth && { opacity: 0.35 }]}
            >
              <Ionicons name={dirIcon('chevron-back')} size={20} color={c.ink} />
            </Pressable>
            <Text style={s.monthText}>{formatMonthKey(month)}</Text>
            <Pressable
              onPress={() => setMonth((m) => shiftMonthKey(m, 1))}
              accessibilityRole="button"
              accessibilityLabel={t('Next month')}
              hitSlop={8}
              style={s.monthBtn}
            >
              <Ionicons name={dirIcon('chevron-forward')} size={20} color={c.ink} />
            </Pressable>
          </View>
        ) : null}
        {preview !== null && monthsLeft ? (
          <Text style={s.note}>
            {t('That’s about {a} a month for {b} months.', { a: formatCurrency(preview, currency, true), b: monthsLeft })}
          </Text>
        ) : null}
      </View>

      <View style={s.actions}>
        {goal ? (
          <Button
            variant="danger"
            icon="trash-outline"
            label={t('Delete')}
            onPress={remove}
            loading={saving}
            style={{ marginRight: 'auto' }}
          />
        ) : null}
        <Button variant="plain" label={t('Cancel')} onPress={onDone} />
        <Button label={goal ? t('Save changes') : t('Add goal')} onPress={save} loading={saving} />
      </View>
    </>
  );
}

function monthsBetween(fromKey: string, toKey: string): number {
  const [fy, fm] = fromKey.split('-').map(Number);
  const [ty, tm] = toKey.split('-').map(Number);
  return (ty - fy) * 12 + (tm - fm);
}

/** "2027-04-01" -> "2027-03-31". */
function lastDayBefore(ymd: string): string {
  const [y, m] = ymd.split('-').map(Number);
  const d = new Date(y, m - 1, 0);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const styles = (c: Palette) => ({
  list: { gap: space.sm },
  cardHead: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: space.sm },
  name: { ...type.bodyStrong, color: c.ink },
  plan: { ...type.footnote, color: c.ink2, marginTop: 2 },
  track: { height: 8, borderRadius: 4, backgroundColor: c.well, overflow: 'hidden' as const, marginTop: space.sm },
  fill: { height: 8, borderRadius: 4 },
  amounts: { flexDirection: 'row' as const, justifyContent: 'space-between' as const, marginTop: 6 },
  saved: { ...type.subhead, ...tabular, fontWeight: '600' as const, color: c.ink },
  target: { ...type.footnote, ...tabular, color: c.ink3 },
  detailHead: { flexDirection: 'row' as const, alignItems: 'baseline' as const, gap: space.xs, flexWrap: 'wrap' as const },
  detailSaved: { ...type.title2, ...tabular, color: c.ink },
  note: { ...type.caption, color: c.ink3 },
  label: { ...type.footnote, fontWeight: '600' as const, color: c.ink2 },
  heading: { ...type.subhead, fontWeight: '600' as const, color: c.ink, marginTop: space.xs },
  actions: {
    flexDirection: 'row' as const,
    justifyContent: 'flex-end' as const,
    flexWrap: 'wrap' as const,
    gap: space.xs,
  },
  historyBox: { borderRadius: radius.md, borderWidth: 1, borderColor: c.separator, overflow: 'hidden' as const },
  historyRow: {
    flexDirection: 'row' as const,
    justifyContent: 'space-between' as const,
    alignItems: 'center' as const,
    paddingHorizontal: space.sm,
    minHeight: 44,
    gap: space.sm,
  },
  rule: { borderTopWidth: 1, borderTopColor: c.separator },
  historyDate: { ...type.footnote, color: c.ink2, flexShrink: 1 },
  historyAmount: { ...type.footnote, ...tabular, fontWeight: '600' as const },
  iconRow: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: space.xs },
  iconChip: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.separator,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  monthRow: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: space.sm },
  monthBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    backgroundColor: c.well,
  },
  monthText: { ...type.bodyStrong, color: c.ink, minWidth: 130, textAlign: 'center' as const },
});
