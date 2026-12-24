import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useFinance } from '@/src/context/FinanceContext';
import { parseBankSms } from '@/src/services/bankSmsParser';
import { ParsedVoiceTransaction } from '@/src/services/voiceTransactionParser';
import { VoiceEntry, VoiceEntryHandle } from '@/src/components/VoiceEntry';
import { convertMoney, deleteTransaction, recordTransaction, updateAppSetting } from '@/src/services/financeService';
import { AccountType, PaymentSourceType } from '@/src/types/finance';
import { evaluateAmountExpression, hasMathOperator } from '@/src/utils/calc';
import { categoriesFor } from '@/src/utils/categories';
import { formatCurrency, todayYMD } from '@/src/utils/format';
import { Button, ChoiceChips, Field, Segmented } from '@/src/ui/kit';
import { DateStepper } from '@/src/ui/controls';
import { useToast } from '@/src/ui/toast';
import { Palette, radius, space, tabular, type, usePalette, useThemedStyles } from '@/src/ui/theme';
import { useLayout } from '@/src/ui/layout';
import { displayName, isRTL, t } from '@/src/i18n';

type Mode = 'expense' | 'income' | 'transfer';
type Errors = { amount?: string; title?: string; accounts?: string; save?: string };

function accountPrefix(type: AccountType) {
  if (type === 'cash') return t('Cash');
  if (type === 'wallet') return t('Wallet');
  return t('Bank');
}

export default function QuickEntryModal() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    mode?: string;
    fromAccountId?: string;
    sms?: string;
    autoSave?: string;
    voice?: string;
  }>();
  const c = usePalette();
  const s = useThemedStyles(styles);
  const { gutter } = useLayout();
  const toast = useToast();
  const { debitAccounts, creditCards, settings, currencies, monthCategorySpend, refreshAll } = useFinance();

  const incomingSms = typeof params.sms === 'string' ? params.sms.trim() : '';
  const shouldAutoSave = params.autoSave === '1' || params.autoSave === 'true';
  const startVoice = params.voice === '1' || params.voice === 'true';
  const [voiceOpen, setVoiceOpen] = useState(startVoice);

  const initialParsed = incomingSms
    ? parseBankSms(incomingSms, {
        creditCards,
        debitAccounts,
        baseCurrency: settings.base_currency,
      })
    : null;

  // SMS auto-save only runs when we know which account the money belongs to:
  // a matched account, or the only one there is. Transfers always need a look.
  const autoSaveAccount: { type: PaymentSourceType; id: string } | null = (() => {
    if (!shouldAutoSave || !initialParsed?.amount) return null;
    const matchedDebit = initialParsed.matched_account_type === 'debit' ? initialParsed.matched_account_id : null;
    const onlyDebit = debitAccounts.length === 1 ? debitAccounts[0].id : null;
    if (initialParsed.type === 'expense') {
      if (initialParsed.matched_account_id && initialParsed.matched_account_type) {
        return { type: initialParsed.matched_account_type, id: initialParsed.matched_account_id };
      }
      return debitAccounts.length + creditCards.length === 1 && onlyDebit ? { type: 'debit', id: onlyDebit } : null;
    }
    if (initialParsed.type === 'income') {
      const id = matchedDebit || onlyDebit;
      return id ? { type: 'debit', id } : null;
    }
    return null;
  })();

  const initialMode: Mode =
    initialParsed?.amount
      ? initialParsed.type
      : params.mode === 'income' || params.mode === 'transfer'
      ? params.mode
      : 'expense';
  // Old links (e.g. Shortcuts) to ?mode=installment now open the Plans form.
  useEffect(() => {
    if (params.mode === 'installment') router.replace({ pathname: '/installments', params: { add: 'plan' } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const paramAccountId = typeof params.fromAccountId === 'string' ? params.fromAccountId : '';

  const [mode, setMode] = useState<Mode>(initialMode);
  const [title, setTitle] = useState(initialParsed?.amount ? initialParsed.title : '');
  const [amount, setAmount] = useState(initialParsed?.amount ? initialParsed.amount.toFixed(2) : '');
  const [receivedAmount, setReceivedAmount] = useState('');
  const [category, setCategory] = useState(
    initialParsed?.amount
      ? initialParsed.category
      : initialMode === 'income'
      ? t('Salary')
      : initialMode === 'transfer'
      ? t('Transfer')
      : t('Groceries')
  );
  const [notes, setNotes] = useState(initialParsed?.amount ? initialParsed.raw.slice(0, 140) : '');
  const [txDate, setTxDate] = useState(initialParsed?.amount && initialParsed.date ? initialParsed.date : todayYMD());
  const [showSmsBox, setShowSmsBox] = useState(false);
  const [smsText, setSmsText] = useState(incomingSms);
  const [smsStatus, setSmsStatus] = useState<string | null>(() => {
    if (!incomingSms) return null;
    if (!initialParsed?.amount) {
      return t('Received SMS, but could not detect an amount. Please enter it below.');
    }
    if (shouldAutoSave && !autoSaveAccount) {
      return initialParsed.type === 'transfer'
        ? t('Not saved yet: check which accounts the transfer is between, then tap Save.')
        : t('Not saved yet: we couldn’t tell which account this was. Pick it below, then tap Save.');
    }
    const parts = [
      initialParsed.type.charAt(0).toUpperCase() + initialParsed.type.slice(1),
      formatCurrency(initialParsed.amount, initialParsed.currency_code || settings.base_currency),
      initialParsed.title,
    ];
    if (initialParsed.matched_account_label) {
      parts.push(t('matched {a}', { a: initialParsed.matched_account_label }));
    } else if (initialParsed.last_four) {
      parts.push(t('card •••• {a}', { a: initialParsed.last_four }));
    }
    return t('Auto-parsed: {a}', { a: parts.join(' · ') });
  });
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [showMore, setShowMore] = useState(Boolean(incomingSms));
  const [showCalcPad, setShowCalcPad] = useState(false);
  const [showAddCategory, setShowAddCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [voiceConfirm, setVoiceConfirm] = useState<ParsedVoiceTransaction | null>(null);
  const [entryCurrency, setEntryCurrency] = useState<string | null>(initialParsed?.currency_code || null);
  const voiceRef = useRef<VoiceEntryHandle>(null);

  const expenseCategories = categoriesFor('expense', settings);
  const incomeCategories = categoriesFor('income', settings);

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

    if (!autoSaveAccount) return;
    const acct = autoSaveAccount;
    (async () => {
      try {
        const cur = initialParsed.currency_code || settings.base_currency;
        const smsId = await recordTransaction({
          title: initialParsed.title,
          type: initialParsed.type === 'income' ? 'income' : 'expense',
          amount: initialParsed.amount!,
          currency_code: cur,
          category: initialParsed.category,
          date: initialParsed.date,
          notes: initialParsed.raw.slice(0, 140),
          ...(initialParsed.type === 'income'
            ? { to_account_type: 'debit' as const, to_account_id: acct.id }
            : { from_account_type: acct.type, from_account_id: acct.id }),
        });
        await refreshAll();
        toast(t('Saved from SMS: {a} · {b}', { a: formatCurrency(initialParsed.amount!, cur), b: initialParsed.title }), {
          undo: async () => {
            await deleteTransaction(smsId);
            await refreshAll();
          },
        });
        router.replace('/');
      } catch (e: any) {
        // Leave the form filled so the person can review and tap Save.
        setSmsStatus(t('Couldn’t save automatically ({a}). Check the details and tap Save.', { a: e?.message || t('unknown error') }));
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
  const saveCurrency = entryCurrency || base;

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

  const handleParseSms = () => {
    if (!smsText.trim()) {
      setSmsStatus(t('Paste a bank SMS message first.'));
      return;
    }
    const parsed = parseBankSms(smsText, {
      creditCards,
      debitAccounts,
      baseCurrency: settings.base_currency,
    });
    if (!parsed.amount) {
      setSmsStatus(t('Could not find an amount in that message. Check the text and try again.'));
      return;
    }
    setMode(parsed.type);
    setAmount(parsed.amount.toFixed(2));
    setTitle(parsed.title);
    setCategory(parsed.category);
    setTxDate(parsed.date || todayYMD());
    setNotes(parsed.raw.slice(0, 140));
    setEntryCurrency(parsed.currency_code || null);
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
      parts.push(t('matched {a}', { a: parsed.matched_account_label }));
    } else if (parsed.last_four) {
      parts.push(t('card •••• {a}', { a: parsed.last_four }));
    }
    setSmsStatus(t('Parsed: {a}', { a: parts.join(' · ') }));
    setShowSmsBox(false);
  };

  const applyVoice = (parsed: ParsedVoiceTransaction) => {
    setNotes(parsed.heard.slice(0, 140));
    if (!parsed.amount) {
      setVoiceConfirm(null);
      setSmsStatus(t('Heard: {a}. Could not find an amount. Say the amount, or type it below.', { a: parsed.heard }));
      return;
    }
    setMode(parsed.type);
    setAmount(parsed.amount.toFixed(2));
    setTitle(parsed.title);
    setCategory(parsed.category);
    setTxDate(parsed.date || todayYMD());
    setEntryCurrency(parsed.currency_code || null);
    setErrors({});
    if (parsed.type === 'income' && parsed.to_account_id) {
      setToDebitId(parsed.to_account_id);
    } else if (parsed.type === 'transfer') {
      setFromType('debit');
      if (parsed.from_account_id) setFromId(parsed.from_account_id);
      if (parsed.to_account_id) setToDebitId(parsed.to_account_id);
    } else if (parsed.from_account_id && parsed.from_account_type) {
      setFromType(parsed.from_account_type);
      setFromId(parsed.from_account_id);
    }
    setVoiceConfirm(parsed);
    setSmsStatus(
      parsed.needs_account
        ? t('Heard: {a}. Check the amount and pick the account, then save.', { a: parsed.heard })
        : t('Heard: {a}. Check this, then save.', { a: parsed.heard })
    );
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

  const fromTransfer = debitAccounts.find((a) => a.id === (fromId || debitAccounts[0]?.id));
  const toTransfer = debitAccounts.find((a) => a.id === (toDebitId || debitAccounts[1]?.id || debitAccounts[0]?.id));
  const transferCrossesCurrency =
    mode === 'transfer' && !!fromTransfer && !!toTransfer && fromTransfer.currency_code !== toTransfer.currency_code;
  const rateMap = Object.fromEntries(currencies.map((cur) => [cur.code, cur.is_base ? 1 : cur.exchange_rate_to_base]));

  const handleSave = async () => {
    const numAmount = evaluateAmountExpression(amount) ?? 0;
    const next: Errors = {};
    if (!numAmount || numAmount <= 0) next.amount = t('Enter an amount above zero.');
    if (mode === 'expense' && debitAccounts.length + creditCards.length === 0) {
      next.accounts = t('Add a bank account or card first.');
    }
    if ((mode === 'income' || mode === 'transfer') && debitAccounts.length === 0) {
      next.accounts = t('Add a bank or cash account first.');
    }
    if (mode === 'transfer') {
      const from = fromId || debitAccounts[0]?.id;
      const to = toDebitId || debitAccounts[1]?.id;
      if (from && to && from === to) next.accounts = 'Pick two different accounts.';
    }
    setErrors(next);
    if (Object.keys(next).length) return;

    setSaving(true);
    try {
      let newId: string;
      if (mode === 'expense') {
        newId = await recordTransaction({
          title: title.trim() || category,
          type: 'expense',
          amount: numAmount,
          currency_code: saveCurrency,
          category,
          date: txDate || undefined,
          notes,
          from_account_type: fromType,
          from_account_id:
            fromId || (fromType === 'debit' ? debitAccounts[0]?.id : creditCards[0]?.id) || null,
        });
      } else if (mode === 'income') {
        newId = await recordTransaction({
          title: title.trim() || category,
          type: 'income',
          amount: numAmount,
          currency_code: saveCurrency,
          category,
          date: txDate || undefined,
          notes,
          to_account_type: 'debit',
          to_account_id: toDebitId || debitAccounts[0]?.id || null,
        });
      } else {
        const toAmt = transferCrossesCurrency
          ? evaluateAmountExpression(receivedAmount) ??
            convertMoney(numAmount, fromTransfer!.currency_code, toTransfer!.currency_code, rateMap)
          : undefined;
        newId = await recordTransaction({
          title: title.trim() || t('Account Transfer'),
          type: 'transfer',
          amount: numAmount,
          to_amount: toAmt ?? null,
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
      toast(mode === 'expense' ? t('Expense saved') : mode === 'income' ? t('Income saved') : t('Transfer saved'), {
        undo: async () => {
          await deleteTransaction(newId);
          await refreshAll();
        },
      });
      router.back();
    } catch (e: any) {
      setErrors({ save: e?.message || t('Could not save this entry. Please try again.') });
    } finally {
      setSaving(false);
    }
  };

  const debitOptions = debitAccounts.map((acc) => ({
    value: acc.id,
    label: displayName(acc.name),
    sub: `${accountPrefix(acc.account_type)} · ${formatCurrency(acc.current_balance, acc.currency_code, true)}`,
  }));

  const paidWithOptions = [
    ...debitAccounts.map((acc) => ({
      value: `debit:${acc.id}`,
      label: displayName(acc.name),
      sub: `${accountPrefix(acc.account_type)} · ${formatCurrency(acc.current_balance, acc.currency_code, true)}`,
    })),
    ...creditCards.map((card) => ({
      value: `credit_card:${card.id}`,
      label: card.name,
      sub: t('Card · {a} left', { a: formatCurrency(card.available_limit, card.currency_code, true) }),
    })),
  ];
  const paidWithValue = fromId ? `${fromType}:${fromId}` : null;

  const placeholder =
    mode === 'expense'
      ? t('Supermarket or electricity bill')
      : mode === 'income'
      ? t('Monthly bonus or retainer')
      : t('Transfer to savings');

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
              { value: 'expense', label: t('Expense') },
              { value: 'income', label: t('Income') },
              { value: 'transfer', label: t('Transfer') },
            ]}
          />

          <View style={{ gap: 6 }}>
            <View style={[s.amountBox, errors.amount ? { borderColor: c.due } : null]}>
              <View style={s.amountHead}>
                <Text style={s.label}>{t('Amount')}</Text>
                {showCalcPad ? (
                  <Pressable
                    onPress={() => setShowCalcPad(false)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={t('Hide calculator keypad')}
                    style={({ pressed }) => [
                      s.calcToggle,
                      { backgroundColor: c.tintSoft },
                      pressed && { opacity: 0.72 },
                    ]}
                  >
                    <Ionicons name="calculator-outline" size={16} color={c.tint} />
                    <Text style={[s.calcToggleText, { color: c.tint }]}>{t('Done')}</Text>
                  </Pressable>
                ) : null}
              </View>
              <View style={s.amountRow}>
                <TextInput
                  style={[
                    s.amountInput,
                    { color: mode === 'income' ? c.income : c.ink, textAlign: isRTL() ? 'right' : 'left' },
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
                  autoFocus={!incomingSms && !startVoice}
                  accessibilityLabel={t('Amount in {a}', { a: base })}
                />
                <Text style={s.amountSuffix}>{base}</Text>
              </View>

              {isExpression && evaluatedAmount !== null ? (
                <Pressable
                  onPress={() => appendCalcToken('=')}
                  style={({ pressed }) => [s.calcPreview, pressed && { opacity: 0.75 }]}
                >
                  <Text style={s.calcPreviewText}>= {formatCurrency(evaluatedAmount, base)}</Text>
                  <Text style={s.calcPreviewHint}>{t('Tap to apply')}</Text>
                </Pressable>
              ) : null}

              {showCalcPad ? (
                <>
                  <View style={s.opBar}>
                    {['+', '-', '×', '÷', '='].map((op) => {
                      const isEq = op === '=';
                      return (
                        <Pressable
                          key={op}
                          onPress={() => appendCalcToken(op)}
                          accessibilityRole="button"
                          accessibilityLabel={t('Calculator {a}', { a: op })}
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
                              accessibilityLabel={t('Key {a}', { a: key })}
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
                </>
              ) : null}
            </View>
            {errors.amount ? <Text style={s.error}>{errors.amount}</Text> : null}
          </View>

          {voiceOpen ? (
            <VoiceEntry
              ref={voiceRef}
              autoStart={!incomingSms}
              creditCards={creditCards}
              debitAccounts={debitAccounts}
              baseCurrency={settings.base_currency}
              onParsed={applyVoice}
            />
          ) : (
            <Button
              variant="secondary"
              icon="mic-outline"
              label={t('Add by voice')}
              onPress={() => setVoiceOpen(true)}
              full
            />
          )}

          {voiceConfirm?.amount ? (
            <View style={s.voiceConfirm}>
              <Text style={s.voiceConfirmTitle}>{t('Check this before saving')}</Text>
              <Text style={s.voiceConfirmBody}>
                {[
                  voiceConfirm.type === 'expense' ? t('Expense') : voiceConfirm.type === 'income' ? t('Income') : t('Transfer'),
                  formatCurrency(voiceConfirm.amount, voiceConfirm.currency_code || settings.base_currency),
                  voiceConfirm.title,
                  voiceConfirm.type === 'income'
                    ? voiceConfirm.to_account_label
                    : voiceConfirm.type === 'transfer'
                    ? [voiceConfirm.from_account_label, voiceConfirm.to_account_label].filter(Boolean).join(' → ')
                    : voiceConfirm.from_account_label,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
              <Text style={s.hint}>{t('Heard: {a}', { a: voiceConfirm.heard })}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                <Button
                  size="sm"
                  icon="checkmark"
                  label={
                    voiceConfirm.type === 'expense'
                      ? t('Save expense')
                      : voiceConfirm.type === 'income'
                      ? t('Save income')
                      : t('Save transfer')
                  }
                  loading={saving}
                  onPress={handleSave}
                />
                <Button
                  size="sm"
                  variant="secondary"
                  label={t('Change details')}
                  onPress={() => setVoiceConfirm(null)}
                />
                <Button
                  size="sm"
                  variant="plain"
                  icon="mic-outline"
                  label={t('Say it again')}
                  onPress={() => {
                    setVoiceConfirm(null);
                    voiceRef.current?.start();
                  }}
                />
              </View>
            </View>
          ) : null}

          {smsStatus ? (
            <View style={s.smsBanner}>
              <Text style={s.smsBannerText}>{smsStatus}</Text>
            </View>
          ) : null}

          {mode === 'expense' || mode === 'income' ? (
            <Group label={t('Category')}>
              <ChoiceChips
                value={category}
                onChange={setCategory}
                options={(mode === 'expense' ? expenseCategories : incomeCategories).map((cat) => ({
                  value: cat,
                  label: t(cat),
                }))}
              />
              {mode === 'expense' && settings.category_budgets[category] ? (
                <BudgetHint
                  category={category}
                  limit={settings.category_budgets[category]}
                  spent={monthCategorySpend[category] || 0}
                  base={settings.base_currency}
                  adding={base === settings.base_currency ? evaluatedAmount ?? 0 : 0}
                />
              ) : null}
              {showAddCategory ? (
                <View style={s.addCatRow}>
                  <Field
                    style={{ flex: 1 }}
                    value={newCategoryName}
                    onChangeText={setNewCategoryName}
                    placeholder={mode === 'income' ? t('e.g. Consulting') : t('e.g. Gym, Pets, Kids')}
                    autoFocus
                    returnKeyType="done"
                    onSubmitEditing={handleAddCategory}
                  />
                  <Button size="sm" label={t('Add')} onPress={handleAddCategory} />
                  <Button
                    size="sm"
                    variant="plain"
                    label={t('Cancel')}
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
                    label={t('New category')}
                    onPress={() => setShowAddCategory(true)}
                  />
                </View>
              )}
            </Group>
          ) : null}

          {mode === 'expense' ? (
            <Group label={t('Paid with')}>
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
                <View style={{ gap: space.sm }}>
                  <Text style={s.hint}>{t('Add a bank account or card before you save a spend.')}</Text>
                  <Button
                    icon="add"
                    label={t('Add an account')}
                    onPress={() => router.replace({ pathname: '/accounts', params: { add: 'debit' } })}
                  />
                </View>
              )}
              {errors.accounts && mode === 'expense' ? <Text style={s.error}>{errors.accounts}</Text> : null}
            </Group>
          ) : null}

          {mode === 'transfer' ? (
            <Group label={t('From')}>
              <ChoiceChips value={fromId} onChange={setFromId} options={debitOptions} />
            </Group>
          ) : null}

          {mode === 'income' || mode === 'transfer' ? (
            <Group label={mode === 'income' ? t('Paid into') : t('To')}>
              <ChoiceChips value={toDebitId} onChange={setToDebitId} options={debitOptions} />
              {errors.accounts ? <Text style={s.error}>{errors.accounts}</Text> : null}
            </Group>
          ) : null}

          {transferCrossesCurrency ? (
            <Field
              label={t('They receive ({a})', { a: toTransfer?.currency_code || '' })}
              hint={t('Filled in from today’s rate. Change it if the bank used a different amount.')}
              keyboardType="decimal-pad"
              value={
                receivedAmount ||
                (evaluatedAmount && fromTransfer && toTransfer
                  ? String(convertMoney(evaluatedAmount, fromTransfer.currency_code, toTransfer.currency_code, rateMap))
                  : '')
              }
              onChangeText={setReceivedAmount}
              inputStyle={tabular}
            />
          ) : null}

          {(mode === 'income' || mode === 'transfer') && debitOptions.length === 0 ? (
            <View style={{ gap: space.sm }}>
              <Text style={s.hint}>{t('Add a bank or cash account first.')}</Text>
              <Button
                icon="add"
                label={t('Add an account')}
                onPress={() => router.replace({ pathname: '/accounts', params: { add: 'debit' } })}
              />
              {errors.accounts ? <Text style={s.error}>{errors.accounts}</Text> : null}
            </View>
          ) : null}

          <View style={{ alignItems: 'flex-start' }}>
            <Button
              variant="plain"
              size="sm"
              icon={showMore ? 'chevron-up' : 'chevron-down'}
              label={showMore ? t('Fewer options') : t('More options')}
              onPress={() => setShowMore((v) => !v)}
            />
          </View>

          {showMore ? (
            <View style={{ gap: space.lg }}>
              <Field
                label={t('Description (optional)')}
                value={title}
                onChangeText={setTitle}
                placeholder={placeholder}
                returnKeyType="next"
              />

              <DateStepper value={txDate} onChange={setTxDate} />

              <Field label={t('Note (optional)')} value={notes} onChangeText={setNotes} placeholder={t('Add a note')} />

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                <Button
                  variant="secondary"
                  size="sm"
                  icon="calculator-outline"
                  label={showCalcPad ? t('Hide calculator') : t('Calculator')}
                  onPress={() => {
                    if (!showCalcPad) Keyboard.dismiss();
                    setShowCalcPad((v) => !v);
                  }}
                />
                <Button
                  variant="secondary"
                  size="sm"
                  icon="chatbubble-ellipses-outline"
                  label={showSmsBox ? t('Hide bank SMS') : t('Fill from a bank SMS')}
                  onPress={() => setShowSmsBox((v) => !v)}
                />
              </View>

              {showSmsBox ? (
                <View style={s.smsBox}>
                  <Field
                    label={t('Bank SMS message (English or Arabic)')}
                    multiline
                    value={smsText}
                    onChangeText={setSmsText}
                    placeholder={t('e.g. Your CIB card ending 4821 was charged EGP 1,250.50 at Carrefour on 16/12/2026. Avail Bal: 45,000 EGP')}
                    inputStyle={s.smsInput}
                  />
                  <Button icon="sparkles-outline" label={t('Parse & fill')} onPress={handleParseSms} full />
                </View>
              ) : null}

              {mode === 'expense' ? (
                <View style={{ alignItems: 'flex-start' }}>
                  <Button
                    variant="plain"
                    size="sm"
                    icon="calendar-outline"
                    label={t('Paying monthly? Add it as a plan')}
                    onPress={() => router.replace({ pathname: '/installments', params: { add: 'plan' } })}
                  />
                </View>
              ) : null}
            </View>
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
                ? t('Save expense')
                : mode === 'income'
                ? t('Save income')
                : t('Save transfer')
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

/** "Food & Dining: 180 left of 600 this month · 140 after this". */
function BudgetHint({
  category,
  limit,
  spent,
  base,
  adding,
}: {
  category: string;
  limit: number;
  spent: number;
  base: string;
  adding: number;
}) {
  const c = usePalette();
  const left = limit - spent;
  const after = left - adding;
  const color = after < 0 ? c.due : after < limit * 0.2 ? c.warn : c.ink3;
  return (
    <Text style={{ ...type.caption, ...tabular, color }}>
      {left >= 0
        ? t('{a}: {b} left of {c} this month', { a: t(category), b: formatCurrency(left, base, true), c: formatCurrency(limit, base, true) })
        : t('{a}: {b} over {c} this month', { a: t(category), b: formatCurrency(-left, base, true), c: formatCurrency(limit, base, true) })}
      {adding > 0
        ? ' · ' +
          (after >= 0
            ? t('{a} left after this', { a: formatCurrency(after, base, true) })
            : t('{a} over after this', { a: formatCurrency(-after, base, true) }))
        : ''}
    </Text>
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
  voiceConfirm: {
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.separator,
    borderRadius: radius.lg,
    padding: space.md,
    gap: space.xs,
  },
  voiceConfirmTitle: { ...type.bodyStrong, color: c.ink },
  voiceConfirmBody: { ...type.body, color: c.ink },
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
