import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useFinance } from '@/src/context/FinanceContext';
import { parseBankSms } from '@/src/services/bankSmsParser';
import { createInstallmentPlan, recordTransaction, updateAppSetting } from '@/src/services/financeService';
import { AccountType, InstallmentSourceType, PaymentSourceType } from '@/src/types/finance';
import { evaluateAmountExpression, hasMathOperator } from '@/src/utils/calc';
import { formatCurrency, todayYMD } from '@/src/utils/format';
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

type Mode = 'expense' | 'income' | 'transfer' | 'installment';
type Errors = { amount?: string; title?: string; accounts?: string; save?: string };

function accountPrefix(type: AccountType) {
  if (type === 'cash') return 'Cash';
  if (type === 'wallet') return 'Wallet';
  return 'Bank';
}

export default function QuickEntryModal() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    mode?: string;
    fromAccountId?: string;
    sms?: string;
    autoSave?: string;
  }>();
  const c = usePalette();
  const s = useThemedStyles(styles);
  const { gutter } = useLayout();
  const { debitAccounts, creditCards, microfinanceProviders, settings, refreshAll } = useFinance();

  const incomingSms = typeof params.sms === 'string' ? params.sms.trim() : '';
  const shouldAutoSave = params.autoSave === '1' || params.autoSave === 'true';

  const initialParsed = incomingSms
    ? parseBankSms(incomingSms, {
        creditCards,
        debitAccounts,
        baseCurrency: settings.base_currency,
      })
    : null;

  const initialMode: Mode =
    initialParsed?.amount
      ? initialParsed.type
      : params.mode === 'income' || params.mode === 'transfer' || params.mode === 'installment'
      ? params.mode
      : 'expense';
  const paramAccountId = typeof params.fromAccountId === 'string' ? params.fromAccountId : '';

  const [mode, setMode] = useState<Mode>(initialMode);
  const [title, setTitle] = useState(initialParsed?.amount ? initialParsed.title : '');
  const [amount, setAmount] = useState(initialParsed?.amount ? initialParsed.amount.toFixed(2) : '');
  const [category, setCategory] = useState(
    initialParsed?.amount
      ? initialParsed.category
      : initialMode === 'income'
      ? 'Salary'
      : initialMode === 'transfer'
      ? 'Transfer'
      : 'Groceries'
  );
  const [notes, setNotes] = useState(initialParsed?.amount ? initialParsed.raw.slice(0, 140) : '');
  const [txDate, setTxDate] = useState(initialParsed?.amount ? initialParsed.date : '');
  const [showSmsBox, setShowSmsBox] = useState(false);
  const [smsText, setSmsText] = useState(incomingSms);
  const [smsStatus, setSmsStatus] = useState<string | null>(() => {
    if (!incomingSms) return null;
    if (!initialParsed?.amount) {
      return 'Received SMS, but could not detect an amount. Please enter it below.';
    }
    const parts = [
      initialParsed.type.charAt(0).toUpperCase() + initialParsed.type.slice(1),
      formatCurrency(initialParsed.amount, initialParsed.currency_code || settings.base_currency),
      initialParsed.title,
    ];
    if (initialParsed.matched_account_label) {
      parts.push(`matched ${initialParsed.matched_account_label}`);
    } else if (initialParsed.last_four) {
      parts.push(`card •••• ${initialParsed.last_four}`);
    }
    return `Auto-parsed: ${parts.join(' · ')}`;
  });
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [showCalcPad, setShowCalcPad] = useState(false);
  const [showAddCategory, setShowAddCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');

  const expenseCategories = Array.from(
    new Set([...EXPENSE_CATEGORIES, ...settings.custom_expense_categories])
  );
  const incomeCategories = Array.from(
    new Set([...INCOME_CATEGORIES, ...settings.custom_income_categories])
  );

  const handleAddCategory = async () => {
    const clean = newCategoryName.trim();
    if (!clean) return;
    const isIncome = mode === 'income';
    const key = isIncome ? 'custom_income_categories_json' : 'custom_expense_categories_json';
    const existing = isIncome ? settings.custom_income_categories : settings.custom_expense_categories;
    const next = Array.from(new Set([...existing, clean]));
    await updateAppSetting(key, JSON.stringify(next));
    setCategory(clean);
    setNewCategoryName('');
    setShowAddCategory(false);
    await refreshAll();
  };

  // Payment source for expense / transfer
  const [fromType, setFromType] = useState<PaymentSourceType>(
    initialParsed?.matched_account_type && initialParsed.type !== 'income'
      ? initialParsed.matched_account_type
      : 'debit'
  );
  const [fromId, setFromId] = useState(
    (initialParsed?.type !== 'income' && initialParsed?.matched_account_id) ||
      paramAccountId ||
      debitAccounts[0]?.id ||
      ''
  );

  // Destination for income / transfer
  const [toDebitId, setToDebitId] = useState(
    (initialParsed?.type === 'income' &&
      initialParsed.matched_account_type === 'debit' &&
      initialParsed.matched_account_id) ||
      (initialMode === 'income' && paramAccountId ? paramAccountId : '') ||
      debitAccounts[1]?.id ||
      debitAccounts[0]?.id ||
      ''
  );

  const autoSavedRef = useRef(false);
  useEffect(() => {
    if (!shouldAutoSave || autoSavedRef.current || !initialParsed?.amount) return;
    autoSavedRef.current = true;
    (async () => {
      try {
        const cur = initialParsed.currency_code || settings.base_currency;
        if (initialParsed.type === 'expense') {
          await recordTransaction({
            title: initialParsed.title,
            type: 'expense',
            amount: initialParsed.amount!,
            currency_code: cur,
            category: initialParsed.category,
            date: initialParsed.date,
            notes: initialParsed.raw.slice(0, 140),
            from_account_type: initialParsed.matched_account_type || 'debit',
            from_account_id: initialParsed.matched_account_id || debitAccounts[0]?.id || null,
          });
        } else if (initialParsed.type === 'income') {
          await recordTransaction({
            title: initialParsed.title,
            type: 'income',
            amount: initialParsed.amount!,
            currency_code: cur,
            category: initialParsed.category,
            date: initialParsed.date,
            notes: initialParsed.raw.slice(0, 140),
            to_account_type: 'debit',
            to_account_id:
              (initialParsed.matched_account_type === 'debit' ? initialParsed.matched_account_id : null) ||
              debitAccounts[0]?.id ||
              null,
          });
        } else {
          await recordTransaction({
            title: initialParsed.title || 'Account Transfer',
            type: 'transfer',
            amount: initialParsed.amount!,
            currency_code: cur,
            category: 'Transfer',
            date: initialParsed.date,
            notes: initialParsed.raw.slice(0, 140),
            from_account_type: 'debit',
            from_account_id:
              (initialParsed.matched_account_type === 'debit' ? initialParsed.matched_account_id : null) ||
              debitAccounts[0]?.id ||
              null,
            to_account_type: 'debit',
            to_account_id: debitAccounts[1]?.id || null,
          });
        }
        await refreshAll();
        router.replace('/');
      } catch {
        // Leave form pre-filled so the user can review and tap Save manually.
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Installment fields
  const [instMerchant, setInstMerchant] = useState('');
  const [instSourceType, setInstSourceType] = useState<InstallmentSourceType>('microfinance');
  const [instCardId, setInstCardId] = useState(creditCards[0]?.id || '');
  const [instProviderId, setInstProviderId] = useState(microfinanceProviders[0]?.id || '');
  const [instDownPayment, setInstDownPayment] = useState('0');
  const [instAdminFee, setInstAdminFee] = useState('0');
  const [instInterest, setInstInterest] = useState('0');
  const [instTenure, setInstTenure] = useState('12');
  const [instDueDay, setInstDueDay] = useState('10');

  const effInstCardId = instCardId || creditCards[0]?.id || '';
  const effInstProviderId = instProviderId || microfinanceProviders[0]?.id || '';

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
    if (mode === 'installment') {
      return settings.base_currency;
    }
    return debitAccounts.find((x) => x.id === (fromId || debitAccounts[0]?.id))?.currency_code || settings.base_currency;
  })();

  const base = activeAccountCurrency;

  const changeMode = (m: Mode) => {
    setMode(m);
    setErrors({});
    if (m === 'income') setCategory('Salary');
    else if (m === 'expense') setCategory('Groceries');
    else if (m === 'installment') {
      setCategory('Installment');
      if (fromType === 'credit_card' && instSourceType !== 'microfinance') {
        setFromType('debit');
        setFromId(debitAccounts[0]?.id || '');
      }
    } else {
      setCategory('Transfer');
      // Transfers only move money between bank/cash accounts.
      if (fromType === 'credit_card') {
        setFromType('debit');
        setFromId(debitAccounts[0]?.id || '');
      }
    }
  };

  const handleParseSms = () => {
    if (!smsText.trim()) {
      setSmsStatus('Paste a bank SMS message first.');
      return;
    }
    const parsed = parseBankSms(smsText, {
      creditCards,
      debitAccounts,
      baseCurrency: settings.base_currency,
    });
    if (!parsed.amount) {
      setSmsStatus('Could not find an amount in that message. Check the text and try again.');
      return;
    }
    setMode(parsed.type);
    setAmount(parsed.amount.toFixed(2));
    setTitle(parsed.title);
    setCategory(parsed.category);
    setTxDate(parsed.date);
    setNotes(parsed.raw.slice(0, 140));
    setErrors({});

    if (parsed.matched_account_id && parsed.matched_account_type) {
      if (parsed.type === 'income' && parsed.matched_account_type === 'debit') {
        setToDebitId(parsed.matched_account_id);
      } else {
        setFromType(parsed.matched_account_type);
        setFromId(parsed.matched_account_id);
      }
    }

    const parts = [
      parsed.type.charAt(0).toUpperCase() + parsed.type.slice(1),
      formatCurrency(parsed.amount, parsed.currency_code || settings.base_currency),
      parsed.title,
    ];
    if (parsed.matched_account_label) {
      parts.push(`matched ${parsed.matched_account_label}`);
    } else if (parsed.last_four) {
      parts.push(`card •••• ${parsed.last_four}`);
    }
    setSmsStatus(`Parsed: ${parts.join(' · ')}`);
    setShowSmsBox(false);
  };

  const evaluatedAmount = evaluateAmountExpression(amount);
  const isExpression = hasMathOperator(amount);

  const appendCalcToken = (token: string) => {
    if (errors.amount) setErrors((e) => ({ ...e, amount: undefined }));
    if (token === 'C') {
      setAmount('');
      return;
    }
    if (token === '⌫') {
      setAmount((prev) => prev.slice(0, -1));
      return;
    }
    if (token === '=') {
      const res = evaluateAmountExpression(amount);
      if (res !== null && res >= 0) {
        setAmount(res.toFixed(2));
      }
      return;
    }
    const isOp = ['+', '-', '×', '÷'].includes(token);
    setAmount((prev) => {
      if (isOp) {
        if (!prev) return '';
        if (/[+\-×÷*/−]$/.test(prev)) {
          return prev.slice(0, -1) + token;
        }
        return prev + token;
      }
      if (token === '.') {
        const lastPart = prev.split(/[+\-×÷*/−]/).pop() || '';
        if (lastPart.includes('.')) return prev;
        return lastPart === '' ? `${prev}0.` : `${prev}.`;
      }
      return prev + token;
    });
  };

  const handleSave = async () => {
    const numAmount = evaluateAmountExpression(amount) ?? 0;
    const next: Errors = {};
    if (!numAmount || numAmount <= 0) next.amount = 'Enter an amount above zero.';
    if (mode !== 'transfer' && !title.trim()) next.title = 'Add a description, like the shop or the payer.';
    if (mode === 'transfer') {
      const from = fromId || debitAccounts[0]?.id;
      const to = toDebitId || debitAccounts[1]?.id;
      if (from && to && from === to) next.accounts = 'Pick two different accounts.';
    }
    if (mode === 'installment') {
      const down = Number(instDownPayment.replace(/,/g, '')) || 0;
      if (down > numAmount) next.amount = 'Upfront payment cannot exceed total price.';
    }
    setErrors(next);
    if (Object.keys(next).length) return;

    setSaving(true);
    try {
      if (mode === 'installment') {
        await createInstallmentPlan({
          title: title.trim(),
          merchant_or_lender: instMerchant.trim() || 'Store',
          source_type: instSourceType,
          credit_card_id: instSourceType === 'credit_card' ? effInstCardId || null : null,
          microfinance_provider_id: instSourceType === 'microfinance' ? effInstProviderId || null : null,
          currency_code: base,
          purchase_price: numAmount,
          down_payment: Number(instDownPayment.replace(/,/g, '')) || 0,
          admin_fees: Number(instAdminFee.replace(/,/g, '')) || 0,
          total_interest: Number(instInterest.replace(/,/g, '')) || 0,
          cashback_discount: 0,
          tenure_months: Math.max(1, Number(instTenure) || 12),
          start_date: todayYMD(),
          day_of_month_due: Math.min(28, Math.max(1, Number(instDueDay) || 10)),
          default_payment_source_type: fromType,
          default_payment_source_id:
            fromId || (fromType === 'debit' ? debitAccounts[0]?.id : creditCards[0]?.id) || null,
          deduct_down_payment_now: false,
        });
      } else if (mode === 'expense') {
        await recordTransaction({
          title,
          type: 'expense',
          amount: numAmount,
          currency_code: base,
          category,
          date: txDate || undefined,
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
          date: txDate || undefined,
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
          date: txDate || undefined,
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
      : mode === 'installment'
      ? 'e.g. iPhone 16 Pro or Home Appliance'
      : 'Transfer to savings';

  const parsedTotal = evaluatedAmount ?? 0;
  const parsedDown = Number(instDownPayment.replace(/,/g, '')) || 0;
  const parsedInterest = Number(instInterest.replace(/,/g, '')) || 0;
  const parsedMonths = Math.max(1, Number(instTenure) || 12);
  const estMonthly = Math.max(0, (Math.max(0, parsedTotal - parsedDown) + parsedInterest) / parsedMonths);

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
              { value: 'installment', label: 'Installment' },
            ]}
          />

          {mode !== 'installment' ? (
            <View style={{ gap: space.xs }}>
              <Button
                variant="secondary"
                size="sm"
                icon="chatbubble-ellipses-outline"
                label={showSmsBox ? 'Hide bank SMS parser' : 'Paste bank SMS to auto-fill'}
                onPress={() => setShowSmsBox((v) => !v)}
              />
              {showSmsBox ? (
                <View style={s.smsBox}>
                  <Field
                    label="Bank SMS message (English or Arabic)"
                    multiline
                    value={smsText}
                    onChangeText={setSmsText}
                    placeholder="e.g. Your CIB card ending 4821 was charged EGP 1,250.50 at Carrefour on 16/12/2026. Avail Bal: 45,000 EGP"
                    inputStyle={s.smsInput}
                  />
                  <Button
                    icon="sparkles-outline"
                    label="Parse & fill"
                    onPress={handleParseSms}
                    full
                  />
                </View>
              ) : null}
              {smsStatus ? (
                <View style={s.smsBanner}>
                  <Text style={s.smsBannerText}>{smsStatus}</Text>
                </View>
              ) : null}
            </View>
          ) : null}

          {/* Amount with inline calculator */}
          <View style={{ gap: 6 }}>
            <View style={[s.amountBox, errors.amount ? { borderColor: c.due } : null]}>
              <View style={s.amountHead}>
                <Text style={s.label}>{mode === 'installment' ? 'Total price' : 'Amount'}</Text>
                <Pressable
                  onPress={() => {
                    if (!showCalcPad) Keyboard.dismiss();
                    setShowCalcPad((v) => !v);
                  }}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={showCalcPad ? 'Hide calculator keypad' : 'Open calculator keypad'}
                  style={({ pressed }) => [
                    s.calcToggle,
                    showCalcPad && { backgroundColor: c.tintSoft },
                    pressed && { opacity: 0.72 },
                  ]}
                >
                  <Ionicons name="calculator-outline" size={16} color={showCalcPad ? c.tint : c.ink2} />
                  <Text style={[s.calcToggleText, showCalcPad && { color: c.tint }]}>
                    {showCalcPad ? 'Done' : 'Calc'}
                  </Text>
                </Pressable>
              </View>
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
                  placeholder="0.00"
                  placeholderTextColor={c.ink3}
                  selectionColor={c.tint}
                  autoFocus={!incomingSms}
                  accessibilityLabel={`Amount in ${base}`}
                />
                <Text style={s.amountSuffix}>{base}</Text>
              </View>

              {isExpression && evaluatedAmount !== null ? (
                <Pressable
                  onPress={() => appendCalcToken('=')}
                  style={({ pressed }) => [s.calcPreview, pressed && { opacity: 0.75 }]}
                >
                  <Text style={s.calcPreviewText}>= {formatCurrency(evaluatedAmount, base)}</Text>
                  <Text style={s.calcPreviewHint}>Tap to apply</Text>
                </Pressable>
              ) : null}

              <View style={s.opBar}>
                {['+', '-', '×', '÷', '='].map((op) => {
                  const isEq = op === '=';
                  return (
                    <Pressable
                      key={op}
                      onPress={() => appendCalcToken(op)}
                      accessibilityRole="button"
                      accessibilityLabel={`Calculator ${op}`}
                      style={({ pressed }) => [
                        s.opBtn,
                        isEq && { backgroundColor: c.tint },
                        pressed && { opacity: 0.72 },
                      ]}
                    >
                      <Text style={[s.opBtnText, isEq && { color: c.onTint }]}>{op}</Text>
                    </Pressable>
                  );
                })}
              </View>

              {showCalcPad ? (
                <View style={s.calcPad}>
                  {[
                    ['7', '8', '9', '⌫'],
                    ['4', '5', '6', 'C'],
                    ['1', '2', '3', '.'],
                    ['0', '00', '='],
                  ].map((row, rIdx) => (
                    <View key={rIdx} style={s.calcRow}>
                      {row.map((key) => {
                        const isEq = key === '=';
                        const isAction = key === '⌫' || key === 'C';
                        return (
                          <Pressable
                            key={key}
                            onPress={() => appendCalcToken(key)}
                            accessibilityRole="button"
                            accessibilityLabel={`Key ${key}`}
                            style={({ pressed }) => [
                              s.calcKey,
                              isEq && { flex: 2, backgroundColor: c.tint },
                              isAction && { backgroundColor: c.well },
                              pressed && { opacity: 0.7 },
                            ]}
                          >
                            <Text
                              style={[
                                s.calcKeyText,
                                isEq && { color: c.onTint },
                                isAction && { color: c.ink2 },
                              ]}
                            >
                              {key}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
            {errors.amount ? <Text style={s.error}>{errors.amount}</Text> : null}
          </View>

          <View style={{ gap: 6 }}>
            <Field
              label={
                mode === 'transfer'
                  ? 'Description (optional)'
                  : mode === 'installment'
                  ? 'What did you buy?'
                  : 'Description'
              }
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

          {mode === 'expense' || mode === 'income' ? (
            <Group label="Category">
              <ChoiceChips
                value={category}
                onChange={setCategory}
                options={(mode === 'expense' ? expenseCategories : incomeCategories).map((cat) => ({
                  value: cat,
                  label: cat,
                }))}
              />
              {showAddCategory ? (
                <View style={s.addCatRow}>
                  <Field
                    style={{ flex: 1 }}
                    value={newCategoryName}
                    onChangeText={setNewCategoryName}
                    placeholder={mode === 'income' ? 'e.g. Consulting' : 'e.g. Gym, Pets, Kids'}
                    autoFocus
                    returnKeyType="done"
                    onSubmitEditing={handleAddCategory}
                  />
                  <Button size="sm" label="Add" onPress={handleAddCategory} />
                  <Button
                    size="sm"
                    variant="plain"
                    label="Cancel"
                    onPress={() => {
                      setShowAddCategory(false);
                      setNewCategoryName('');
                    }}
                  />
                </View>
              ) : (
                <View style={{ alignItems: 'flex-start', marginTop: 2 }}>
                  <Button
                    size="sm"
                    variant="plain"
                    icon="add"
                    label="New category"
                    onPress={() => setShowAddCategory(true)}
                  />
                </View>
              )}
            </Group>
          ) : null}

          {mode === 'installment' ? (
            <>
              <Field
                label="Store or lender"
                value={instMerchant}
                onChangeText={setInstMerchant}
                placeholder="e.g. B.TECH, Tradeline, CIB"
              />
              <Group label="How are you paying?">
                <ChoiceChips<InstallmentSourceType>
                  value={instSourceType}
                  onChange={(t) => {
                    setInstSourceType(t);
                    if (t !== 'microfinance' && fromType === 'credit_card') {
                      setFromType('debit');
                      setFromId(debitAccounts[0]?.id || '');
                    }
                  }}
                  options={[
                    { value: 'microfinance', label: 'Pay-later app' },
                    { value: 'credit_card', label: 'Card plan' },
                    { value: 'standalone', label: 'Loan' },
                  ]}
                />
              </Group>

              {instSourceType === 'microfinance' && microfinanceProviders.length > 0 ? (
                <Group label="Which pay-later app?">
                  <ChoiceChips
                    value={effInstProviderId}
                    onChange={setInstProviderId}
                    options={microfinanceProviders.map((p) => ({
                      value: p.id,
                      label: p.name,
                      sub: `${formatCurrency(p.available_limit, p.currency_code, true)} left`,
                    }))}
                  />
                </Group>
              ) : null}

              {instSourceType === 'credit_card' && creditCards.length > 0 ? (
                <Group label="Which credit card?">
                  <ChoiceChips
                    value={effInstCardId}
                    onChange={setInstCardId}
                    options={creditCards.map((cc) => ({
                      value: cc.id,
                      label: cc.name,
                      sub: `${formatCurrency(cc.available_limit, cc.currency_code, true)} left`,
                    }))}
                  />
                </Group>
              ) : null}

              <View style={s.pairRow}>
                <View style={{ flex: 1 }}>
                  <Field
                    label="Months"
                    keyboardType="numeric"
                    value={instTenure}
                    onChangeText={setInstTenure}
                    placeholder="12"
                    inputStyle={tabular}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Field
                    label="Due day (1–28)"
                    keyboardType="numeric"
                    value={instDueDay}
                    onChangeText={setInstDueDay}
                    placeholder="10"
                    maxLength={2}
                    inputStyle={tabular}
                  />
                </View>
              </View>

              <View style={s.pairRow}>
                <View style={{ flex: 1 }}>
                  <Field
                    label="Paid upfront"
                    keyboardType="decimal-pad"
                    value={instDownPayment}
                    onChangeText={setInstDownPayment}
                    placeholder="0.00"
                    inputStyle={tabular}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Field
                    label="Total interest"
                    keyboardType="decimal-pad"
                    value={instInterest}
                    onChangeText={setInstInterest}
                    placeholder="0.00"
                    inputStyle={tabular}
                  />
                </View>
              </View>

              <Field
                label="One-time admin fee"
                keyboardType="decimal-pad"
                value={instAdminFee}
                onChangeText={setInstAdminFee}
                placeholder="0.00"
                inputStyle={tabular}
              />

              {parsedTotal > 0 ? (
                <View style={s.previewBox}>
                  <Text style={s.hint}>Estimated monthly installment</Text>
                  <Text style={s.previewVal}>
                    {formatCurrency(estMonthly, base)} / mo × {parsedMonths}
                  </Text>
                </View>
              ) : null}

              {debitAccounts.length > 0 || (instSourceType === 'microfinance' && creditCards.length > 0) ? (
                <Group label="Pay each month from">
                  <ChoiceChips
                    value={paidWithValue}
                    onChange={(v) => {
                      const [t, ...rest] = v.split(':');
                      setFromType(t as PaymentSourceType);
                      setFromId(rest.join(':'));
                    }}
                    options={[
                      ...debitAccounts.map((acc) => ({
                        value: `debit:${acc.id}`,
                        label: acc.name,
                        sub: `${accountPrefix(acc.account_type)} · ${formatCurrency(acc.current_balance, acc.currency_code, true)}`,
                      })),
                      ...(instSourceType === 'microfinance'
                        ? creditCards.map((cc) => ({
                            value: `credit_card:${cc.id}`,
                            label: cc.name,
                            sub: `Card · ${formatCurrency(cc.available_limit, cc.currency_code, true)} left`,
                          }))
                        : []),
                    ]}
                  />
                </Group>
              ) : null}
            </>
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

          {mode !== 'installment' ? (
            <Field label="Note (optional)" value={notes} onChangeText={setNotes} placeholder="Add a note" />
          ) : null}
        </View>
      </ScrollView>

      <View style={[s.bar, { paddingHorizontal: gutter }]}>
        <View style={s.barInner}>
          {errors.save ? <Text style={[s.error, { marginBottom: space.xs }]}>{errors.save}</Text> : null}
          <Button
            full
            size="lg"
            icon="checkmark"
            label={
              mode === 'expense'
                ? 'Save expense'
                : mode === 'income'
                ? 'Save income'
                : mode === 'installment'
                ? 'Save installment'
                : 'Save transfer'
            }
            loading={saving}
            onPress={handleSave}
            disabled={!((evaluatedAmount ?? 0) > 0)}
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
    paddingBottom: space.sm,
    gap: space.xs,
  },
  amountHead: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
  },
  calcToggle: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.sm,
    backgroundColor: c.well,
  },
  calcToggleText: { ...type.caption, color: c.ink2 },
  calcPreview: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    backgroundColor: c.tintSoft,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  calcPreviewText: { ...type.bodyStrong, ...tabular, color: c.tint },
  calcPreviewHint: { ...type.caption, color: c.tint },
  opBar: {
    flexDirection: 'row' as const,
    gap: 6,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: c.separator,
  },
  opBtn: {
    flex: 1,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: c.well,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  opBtnText: { fontSize: 18, fontWeight: '700' as const, color: c.ink },
  calcPad: { gap: 6, paddingTop: 4 },
  calcRow: { flexDirection: 'row' as const, gap: 6 },
  calcKey: {
    flex: 1,
    height: 44,
    borderRadius: radius.sm,
    backgroundColor: c.surfaceAlt,
    borderWidth: 1,
    borderColor: c.separator,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  calcKeyText: { fontSize: 18, fontWeight: '600' as const, ...tabular, color: c.ink },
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
  pairRow: { flexDirection: 'row' as const, gap: space.sm },
  previewBox: {
    backgroundColor: c.well,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    gap: 2,
  },
  previewVal: { ...type.title3, ...tabular, color: c.tint },
  smsBox: {
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.separator,
    borderRadius: radius.lg,
    padding: space.md,
    gap: space.sm,
  },
  smsInput: { minHeight: 88, textAlignVertical: 'top' as const },
  smsBanner: {
    backgroundColor: c.tintSoft,
    borderRadius: radius.md,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
  },
  smsBannerText: { ...type.footnote, fontWeight: '600' as const, color: c.tint },
  addCatRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: space.xs,
    marginTop: 4,
  },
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
