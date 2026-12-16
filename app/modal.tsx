import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useFinance } from '@/src/context/FinanceContext';
import { recordTransaction } from '@/src/services/financeService';
import { AccountType, PaymentSourceType } from '@/src/types/finance';
import { formatCurrency } from '@/src/utils/format';
import { Button, ChoiceChips, Field, Segmented } from '@/src/ui/kit';
import { Palette, radius, space, tabular, type, usePalette, useThemedStyles } from '@/src/ui/theme';
import { useLayout } from '@/src/ui/layout';

const EXPENSE_CATEGORIES = [
  'Groceries',
  'Food & Dining',
  'Bills & Utilities',
  'Transport & Fuel',
  'Subscriptions',
  'Shopping',
  'Health',
  'Other',
];

const INCOME_CATEGORIES = ['Salary', 'Bonus', 'Freelance', 'Investment Return', 'Other'];

type Mode = 'expense' | 'income' | 'transfer';
type Errors = { amount?: string; title?: string; accounts?: string; save?: string };

function accountPrefix(type: AccountType) {
  if (type === 'cash') return 'Cash';
  if (type === 'wallet') return 'Wallet';
  return 'Bank';
}

export default function QuickEntryModal() {
  const router = useRouter();
  const params = useLocalSearchParams<{ mode?: string; fromAccountId?: string }>();
  const c = usePalette();
  const s = useThemedStyles(styles);
  const { gutter } = useLayout();
  const { debitAccounts, creditCards, settings, refreshAll } = useFinance();

  const initialMode: Mode =
    params.mode === 'income' || params.mode === 'transfer' ? params.mode : 'expense';
  const paramAccountId = typeof params.fromAccountId === 'string' ? params.fromAccountId : '';

  const [mode, setMode] = useState<Mode>(initialMode);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState(
    initialMode === 'income' ? 'Salary' : initialMode === 'transfer' ? 'Transfer' : 'Groceries'
  );
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  // Payment source for expense / transfer
  const [fromType, setFromType] = useState<PaymentSourceType>('debit');
  const [fromId, setFromId] = useState(paramAccountId || debitAccounts[0]?.id || '');

  // Destination for income / transfer
  const [toDebitId, setToDebitId] = useState(
    initialMode === 'income' && paramAccountId
      ? paramAccountId
      : debitAccounts[1]?.id || debitAccounts[0]?.id || ''
  );

  const activeAccountCurrency = (() => {
    if (mode === 'expense') {
      if (fromType === 'credit_card') {
        return creditCards.find((x) => x.id === fromId)?.currency_code || settings.base_currency;
      }
      return debitAccounts.find((x) => x.id === (fromId || debitAccounts[0]?.id))?.currency_code || settings.base_currency;
    }
    if (mode === 'income') {
      return debitAccounts.find((x) => x.id === (toDebitId || debitAccounts[0]?.id))?.currency_code || settings.base_currency;
    }
    return debitAccounts.find((x) => x.id === (fromId || debitAccounts[0]?.id))?.currency_code || settings.base_currency;
  })();

  const base = activeAccountCurrency;

  const changeMode = (m: Mode) => {
    setMode(m);
    setErrors({});
    if (m === 'income') setCategory('Salary');
    else if (m === 'expense') setCategory('Groceries');
    else {
      setCategory('Transfer');
      // Transfers only move money between bank/cash accounts.
      if (fromType === 'credit_card') {
        setFromType('debit');
        setFromId(debitAccounts[0]?.id || '');
      }
    }
  };

  const handleSave = async () => {
    const numAmount = Number(amount.replace(/,/g, ''));
    const next: Errors = {};
    if (!numAmount || numAmount <= 0) next.amount = 'Enter an amount above zero.';
    if (mode !== 'transfer' && !title.trim()) next.title = 'Add a description, like the shop or the payer.';
    if (mode === 'transfer') {
      const from = fromId || debitAccounts[0]?.id;
      const to = toDebitId || debitAccounts[1]?.id;
      if (from && to && from === to) next.accounts = 'Pick two different accounts.';
    }
    setErrors(next);
    if (Object.keys(next).length) return;

    setSaving(true);
    try {
      if (mode === 'expense') {
        await recordTransaction({
          title,
          type: 'expense',
          amount: numAmount,
          currency_code: base,
          category,
          notes,
          from_account_type: fromType,
          from_account_id:
            fromId || (fromType === 'debit' ? debitAccounts[0]?.id : creditCards[0]?.id) || null,
        });
      } else if (mode === 'income') {
        await recordTransaction({
          title,
          type: 'income',
          amount: numAmount,
          currency_code: base,
          category,
          notes,
          to_account_type: 'debit',
          to_account_id: toDebitId || debitAccounts[0]?.id || null,
        });
      } else {
        await recordTransaction({
          title: title.trim() || 'Account Transfer',
          type: 'transfer',
          amount: numAmount,
          currency_code: base,
          category: 'Transfer',
          notes,
          from_account_type: 'debit',
          from_account_id: fromId || debitAccounts[0]?.id || null,
          to_account_type: 'debit',
          to_account_id: toDebitId || debitAccounts[1]?.id || null,
        });
      }

      await refreshAll();
      router.back();
    } catch (e: any) {
      setErrors({ save: e?.message || 'Could not save this entry. Please try again.' });
    } finally {
      setSaving(false);
    }
  };

  const debitOptions = debitAccounts.map((acc) => ({
    value: acc.id,
    label: acc.name,
    sub: `${accountPrefix(acc.account_type)} · ${formatCurrency(acc.current_balance, acc.currency_code, true)}`,
  }));

  const paidWithOptions = [
    ...debitAccounts.map((acc) => ({
      value: `debit:${acc.id}`,
      label: acc.name,
      sub: `${accountPrefix(acc.account_type)} · ${formatCurrency(acc.current_balance, acc.currency_code, true)}`,
    })),
    ...creditCards.map((card) => ({
      value: `credit_card:${card.id}`,
      label: card.name,
      sub: `Card · ${formatCurrency(card.available_limit, card.currency_code, true)} left`,
    })),
  ];
  const paidWithValue = fromId ? `${fromType}:${fromId}` : null;

  const placeholder =
    mode === 'expense'
      ? 'Supermarket or electricity bill'
      : mode === 'income'
      ? 'Monthly bonus or retainer'
      : 'Transfer to savings';

  return (
    <KeyboardAvoidingView
      style={s.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 64 : 0}
    >
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[s.scroll, { paddingHorizontal: gutter }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={s.form}>
          <Segmented
            value={mode}
            onChange={changeMode}
            options={[
              { value: 'expense', label: 'Expense' },
              { value: 'income', label: 'Income' },
              { value: 'transfer', label: 'Transfer' },
            ]}
          />

          {/* Amount */}
          <View style={{ gap: 6 }}>
          <View style={[s.amountBox, errors.amount ? { borderColor: c.due } : null]}>
            <Text style={s.label}>Amount</Text>
            <View style={s.amountRow}>
              <TextInput
                style={[
                  s.amountInput,
                  { color: mode === 'income' ? c.income : c.ink },
                ]}
                keyboardType="decimal-pad"
                value={amount}
                onChangeText={(t) => {
                  setAmount(t);
                  if (errors.amount) setErrors((e) => ({ ...e, amount: undefined }));
                }}
                placeholder="0"
                placeholderTextColor={c.ink3}
                selectionColor={c.tint}
                autoFocus
                accessibilityLabel={`Amount in ${base}`}
              />
              <Text style={s.amountSuffix}>{base}</Text>
            </View>
          </View>
          {errors.amount ? <Text style={s.error}>{errors.amount}</Text> : null}
          </View>

          <View style={{ gap: 6 }}>
            <Field
              label={mode === 'transfer' ? 'Description (optional)' : 'Description'}
              value={title}
              onChangeText={(t) => {
                setTitle(t);
                if (errors.title) setErrors((e) => ({ ...e, title: undefined }));
              }}
              placeholder={placeholder}
              inputStyle={errors.title ? { borderColor: c.due } : undefined}
              returnKeyType="next"
            />
            {errors.title ? <Text style={s.error}>{errors.title}</Text> : null}
          </View>

          {mode !== 'transfer' ? (
            <Group label="Category">
              <ChoiceChips
                value={category}
                onChange={setCategory}
                options={(mode === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES).map((cat) => ({
                  value: cat,
                  label: cat,
                }))}
              />
            </Group>
          ) : null}

          {mode === 'expense' ? (
            <Group label="Paid with">
              {paidWithOptions.length ? (
                <ChoiceChips
                  value={paidWithValue}
                  onChange={(v) => {
                    const [t, ...rest] = v.split(':');
                    setFromType(t as PaymentSourceType);
                    setFromId(rest.join(':'));
                  }}
                  options={paidWithOptions}
                />
              ) : (
                <Text style={s.hint}>Add a bank account or card to choose where it was paid from.</Text>
              )}
            </Group>
          ) : null}

          {mode === 'transfer' ? (
            <Group label="From">
              <ChoiceChips value={fromId} onChange={setFromId} options={debitOptions} />
            </Group>
          ) : null}

          {mode === 'income' || mode === 'transfer' ? (
            <Group label={mode === 'income' ? 'Paid into' : 'To'}>
              <ChoiceChips value={toDebitId} onChange={setToDebitId} options={debitOptions} />
              {errors.accounts ? <Text style={s.error}>{errors.accounts}</Text> : null}
            </Group>
          ) : null}

          {(mode === 'income' || mode === 'transfer') && debitOptions.length === 0 ? (
            <Text style={s.hint}>Add a bank or cash account first.</Text>
          ) : null}

          <Field label="Note (optional)" value={notes} onChangeText={setNotes} placeholder="Add a note" />
        </View>
      </ScrollView>

      <View style={[s.bar, { paddingHorizontal: gutter }]}>
        <View style={s.barInner}>
          {errors.save ? <Text style={[s.error, { marginBottom: space.xs }]}>{errors.save}</Text> : null}
          <Button
            full
            size="lg"
            icon="checkmark"
            label={mode === 'expense' ? 'Save expense' : mode === 'income' ? 'Save income' : 'Save transfer'}
            loading={saving}
            onPress={handleSave}
            disabled={!(Number(amount.replace(/,/g, '')) > 0)}
          />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  const s = useThemedStyles(styles);
  return (
    <View style={{ gap: space.xs }}>
      <Text style={s.label}>{label}</Text>
      {children}
    </View>
  );
}

const styles = (c: Palette) => ({
  screen: { flex: 1, backgroundColor: c.bg },
  scroll: { paddingTop: space.md, paddingBottom: space.xl, alignItems: 'center' as const },
  form: { width: '100%' as const, maxWidth: 560, gap: space.lg },
  label: { ...type.footnote, fontWeight: '600' as const, color: c.ink2 },
  hint: { ...type.footnote, color: c.ink3 },
  error: { ...type.footnote, color: c.due },
  amountBox: {
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.separator,
    borderRadius: radius.lg,
    paddingHorizontal: space.md,
    paddingTop: space.sm,
    paddingBottom: space.xs,
  },
  amountRow: { flexDirection: 'row' as const, alignItems: 'baseline' as const, gap: space.xs },
  amountInput: {
    ...type.display,
    ...tabular,
    flex: 1,
    minWidth: 0,
    paddingVertical: space.xs,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null),
  },
  amountSuffix: { ...type.title3, color: c.ink3 },
  bar: {
    borderTopWidth: 1,
    borderTopColor: c.separator,
    backgroundColor: c.bg,
    paddingTop: space.sm,
    paddingBottom: Platform.OS === 'ios' ? space.xl : space.md,
    alignItems: 'center' as const,
  },
  barInner: { width: '100%' as const, maxWidth: 560 },
});
