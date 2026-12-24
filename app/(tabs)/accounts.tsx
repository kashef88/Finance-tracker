import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useFinance } from '@/src/context/FinanceContext';
import {
  closeCreditCardStatementCycle,
  createCreditCard,
  createDebitAccount,
  createRecurringIncome,
  deleteCreditCard,
  deleteDebitAccount,
  deleteRecurringIncome,
  depositRecurringIncomeNow,
  getReceivedPaydays,
  setRecurringIncomeReceived,
  deleteTransaction,
  payCreditCardStatement,
  updateCreditCard,
  updateDebitAccount,
  updateRecurringIncome,
} from '@/src/services/financeService';
import { AccountType, CreditCardComputed, DebitAccount, RecurringIncome } from '@/src/types/finance';
import { formatCurrency, formatDateShort } from '@/src/utils/format';
import { computeNextPayday, computeThisMonthPayday, computeUnpaidPayday, formatPaydayShort } from '@/src/utils/payday';
import {
  Button,
  Card,
  ChoiceChips,
  EmptyState,
  Field,
  Grid,
  KindTile,
  NoteHero,
  NoteStat,
  Screen,
  Section,
  StackBar,
} from '@/src/ui/kit';
import { MoneyKind, Palette, noteArt, radius, space, tabular, type, usePalette, useThemedStyles } from '@/src/ui/theme';
import { confirmAction, notify } from '@/src/ui/dialog';
import { useLayout } from '@/src/ui/layout';
import { displayName, t } from '@/src/i18n';
import { useHideFabsWhileVisible } from '@/src/ui/overlay';
import { SheetScroll } from '@/src/ui/sheetScroll';
import { useToast } from '@/src/ui/toast';
import { InvestmentsSection } from '@/src/components/InvestmentsSection';

type IconName = React.ComponentProps<typeof KindTile>['icon'];

const ACCOUNT_TYPES: { value: AccountType; label: string; icon: IconName; kind: MoneyKind }[] = [
  { value: 'checking', label: t('Bank account'), icon: 'business', kind: 'neutral' },
  { value: 'savings', label: t('Savings'), icon: 'trending-up', kind: 'savings' },
  { value: 'wallet', label: t('Mobile wallet'), icon: 'phone-portrait', kind: 'payLater' },
  { value: 'cash', label: t('Cash wallet'), icon: 'cash', kind: 'income' },
];

const isWalletType = (t: AccountType) => t === 'cash' || t === 'wallet';

const accountTypeInfo = (t: AccountType) => ACCOUNT_TYPES.find((a) => a.value === t) ?? ACCOUNT_TYPES[0];

/** Whole-number days in range, falling back when blank or invalid. */
const clampDay = (raw: string, fallback: number, max = 28) => Math.min(max, Math.max(1, Number(raw) || fallback));

/** Headline figure: whole units so it fits one line; very large totals go compact. */
function heroAmount(amount: number, code: string) {
  const full = formatCurrency(amount, code);
  return full.length > 16 ? formatCurrency(amount, code, true) : full;
}

export default function AccountsAndCardsScreen() {
  const router = useRouter();
  const c = usePalette();
  const s = useThemedStyles(styles);
  const { debitAccounts, creditCards, recurringIncomes, currencies, settings, metrics, refreshAll } = useFinance();
  const toast = useToast();

  const [busyId, setBusyId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [receivedPaydays, setReceivedPaydays] = useState<Record<string, string>>({});

  useEffect(() => {
    getReceivedPaydays().then(setReceivedPaydays).catch(() => setReceivedPaydays({}));
  }, [recurringIncomes, metrics]);

  // Sheets
  const [showAddDebit, setShowAddDebit] = useState(false);
  const [editingDebit, setEditingDebit] = useState<DebitAccount | null>(null);
  const [showAddCard, setShowAddCard] = useState(false);
  const [editingCard, setEditingCard] = useState<CreditCardComputed | null>(null);
  const [showAddIncome, setShowAddIncome] = useState(false);
  const [editingIncome, setEditingIncome] = useState<RecurringIncome | null>(null);
  const [payingCard, setPayingCard] = useState<CreditCardComputed | null>(null);

  // Add account form
  const [debitName, setDebitName] = useState('');
  const [debitBank, setDebitBank] = useState('');
  const [debitType, setDebitType] = useState<AccountType>('checking');
  const [debitCurrency, setDebitCurrency] = useState(settings.base_currency);
  const [debitBalance, setDebitBalance] = useState('');

  // Add card form
  const [cardName, setCardName] = useState('');
  const [cardBank, setCardBank] = useState('');
  const [cardLastFour, setCardLastFour] = useState('');
  const [cardLimit, setCardLimit] = useState('');
  const [cardStmtDay, setCardStmtDay] = useState('25');
  const [cardDueDay, setCardDueDay] = useState('15');
  const [cardStmtBalance, setCardStmtBalance] = useState('0');
  const [cardUnbilled, setCardUnbilled] = useState('0');
  const [cardInstallment, setCardInstallment] = useState('0');
  const [showCardBalances, setShowCardBalances] = useState(false);
  const [cardCurrency, setCardCurrency] = useState(settings.base_currency);
  const [incCurrency, setIncCurrency] = useState(settings.base_currency);

  // Add / edit income form
  const [incTitle, setIncTitle] = useState('');
  const [incAmount, setIncAmount] = useState('');
  const [incDay, setIncDay] = useState('31');
  const [incTargetDebitId, setIncTargetDebitId] = useState('');

  // Pay card bill form
  const [payAmount, setPayAmount] = useState('');
  const [selectedDebitId, setSelectedDebitId] = useState('');

  const base = metrics?.base_currency ?? settings.base_currency;
  const rateOf = (code: string) => {
    const cur = currencies.find((x) => x.code === code);
    return !cur || cur.is_base ? 1 : cur.exchange_rate_to_base || 1;
  };
  const toBase = (amount: number, code: string) => amount * rateOf(code);

  const cashBase =
    metrics?.total_liquid_cash_base ??
    debitAccounts.reduce((sum, a) => sum + toBase(a.current_balance, a.currency_code), 0);

  /* ---------------------------- actions ---------------------------- */

  const run = async (work: () => Promise<void>, onDone?: () => void) => {
    setSaving(true);
    try {
      await work();
      onDone?.();
      await refreshAll();
    } catch (e: any) {
      notify(t('Could not save that'), e?.message || t('Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  const openAddWallet = () => {
    setEditingDebit(null);
    setDebitName('');
    setDebitBank('');
    setDebitType('cash');
    setDebitCurrency(settings.base_currency);
    setDebitBalance('');
    setShowAddDebit(true);
  };

  const openAddDebit = () => {
    setEditingDebit(null);
    setDebitName('');
    setDebitBank('');
    setDebitType('checking');
    setDebitCurrency(settings.base_currency);
    setDebitBalance('');
    setShowAddDebit(true);
  };

  const openEditDebit = (acc: DebitAccount) => {
    setEditingDebit(acc);
    setDebitName(acc.name);
    setDebitBank(acc.bank_name);
    setDebitType(acc.account_type);
    setDebitCurrency(acc.currency_code);
    setDebitBalance(String(acc.current_balance));
    setShowAddDebit(true);
  };

  const handleSaveDebit = () => {
    const walletMode = isWalletType(debitType);
    const resolvedBank =
      debitBank.trim() ||
      (debitType === 'cash' ? 'Cash' : debitType === 'wallet' ? 'Mobile wallet' : debitName.trim());
    if (!debitName.trim()) {
      notify(
        t('Missing details'),
        walletMode
          ? t('Please enter a wallet name (e.g. Pocket Cash or Vodafone Cash).')
          : t('Please enter an account name.')
      );
      return;
    }
    const target = editingDebit;
    run(
      () =>
        target
          ? updateDebitAccount(target.id, {
              name: debitName,
              bank_name: resolvedBank,
              account_type: debitType,
              currency_code: debitCurrency || settings.base_currency,
              current_balance: Number(debitBalance) || 0,
            })
          : createDebitAccount({
              name: debitName,
              bank_name: resolvedBank,
              account_type: debitType,
              currency_code: debitCurrency || settings.base_currency,
              initial_balance: Number(debitBalance) || 0,
            }).then(() => undefined),
      () => {
        setEditingDebit(null);
        setDebitName('');
        setDebitBank('');
        setDebitBalance('');
        setShowAddDebit(false);
      }
    );
  };

  const handleDeleteDebit = async () => {
    if (!editingDebit) return;
    const ok = await confirmAction(
      t('Delete {a}?', { a: editingDebit.name }),
      t('This removes the account from your list. Existing transaction history stays intact.'),
      'Delete',
      true
    );
    if (!ok) return;
    const id = editingDebit.id;
    run(
      () => deleteDebitAccount(id),
      () => {
        setEditingDebit(null);
        setShowAddDebit(false);
      }
    );
  };

  const openAddCard = () => {
    setEditingCard(null);
    setCardName('');
    setCardBank('');
    setCardLastFour('');
    setCardLimit('');
    setCardStmtDay('25');
    setCardDueDay('15');
    setCardStmtBalance('0');
    setCardUnbilled('0');
    setCardInstallment('0');
    setShowCardBalances(false);
    setCardCurrency(settings.base_currency);
    setShowAddCard(true);
  };

  const openEditCard = (card: CreditCardComputed) => {
    setEditingCard(card);
    setCardName(card.name);
    setCardBank(card.bank_name);
    setCardLastFour(card.last_four);
    setCardLimit(String(card.credit_limit));
    setCardStmtDay(String(card.statement_day));
    setCardDueDay(String(card.due_day));
    // Show the full amount again: bill, new purchases, and the part held by plans.
    const held = card.locked_installment_principal || 0;
    setCardStmtBalance(String(card.current_statement_balance));
    setCardUnbilled(String(Number((card.unbilled_balance + held).toFixed(2))));
    setCardInstallment(String(held));
    setShowCardBalances(true);
    setCardCurrency(card.currency_code || settings.base_currency);
    setShowAddCard(true);
  };

  const handleSaveCard = () => {
    if (!cardName.trim() || !cardLimit) {
      notify(t('Missing details'), t('Please enter a card name and the total card limit.'));
      return;
    }
    const fullBill = Number(cardStmtBalance) || 0;
    const fullPurchases = Number(cardUnbilled) || 0;
    const installmentPart = Number(cardInstallment) || 0;
    if (installmentPart > fullBill + fullPurchases) {
      notify(
        t('Check the installment part'),
        t('The installment part can’t be more than the bill and new purchases together.')
      );
      return;
    }
    const target = editingCard;
    run(
      () =>
        target
          ? updateCreditCard(target.id, {
              name: cardName,
              bank_name: cardBank.trim() || cardName.trim(),
              last_four: cardLastFour.trim(),
              credit_limit: Number(cardLimit) || 0,
              statement_day: clampDay(cardStmtDay, 25),
              due_day: clampDay(cardDueDay, 15),
              current_statement_balance: fullBill,
              unbilled_balance: fullPurchases,
              already_on_installment: installmentPart,
              currency_code: cardCurrency || settings.base_currency,
            })
          : createCreditCard({
              name: cardName,
              bank_name: cardBank.trim() || cardName.trim(),
              last_four: cardLastFour.trim(),
              credit_limit: Number(cardLimit) || 0,
              statement_day: clampDay(cardStmtDay, 25),
              due_day: clampDay(cardDueDay, 15),
              currency_code: cardCurrency || settings.base_currency,
              current_statement_balance: fullBill,
              unbilled_balance: fullPurchases,
              already_on_installment: installmentPart,
            }).then(() => undefined),
      () => {
        setEditingCard(null);
        setCardName('');
        setCardBank('');
        setCardLastFour('');
        setCardLimit('');
        setCardStmtBalance('0');
        setCardUnbilled('0');
        setCardInstallment('0');
        setShowAddCard(false);
      }
    );
  };

  const handleDeleteCard = async () => {
    if (!editingCard) return;
    const ok = await confirmAction(
      t('Delete {a}?', { a: editingCard.name }),
      t('This removes the credit card from your list.'),
      'Delete',
      true
    );
    if (!ok) return;
    const id = editingCard.id;
    run(
      () => deleteCreditCard(id),
      () => {
        setEditingCard(null);
        setShowAddCard(false);
      }
    );
  };

  const openAddIncome = () => {
    setEditingIncome(null);
    setIncTitle('');
    setIncAmount('');
    setIncDay('31');
    setIncTargetDebitId(debitAccounts[0]?.id || '');
    setIncCurrency(debitAccounts[0]?.currency_code || settings.base_currency);
    setShowAddIncome(true);
  };

  const openEditIncome = (inc: RecurringIncome) => {
    setEditingIncome(inc);
    setIncTitle(displayName(inc.title));
    setIncAmount(String(inc.amount));
    setIncDay(String(inc.day_of_month));
    setIncTargetDebitId(inc.target_debit_account_id || debitAccounts[0]?.id || '');
    setIncCurrency(inc.currency_code || settings.base_currency);
    setShowAddIncome(true);
  };

  const handleSaveIncome = () => {
    if (!incTitle.trim() || !incAmount) {
      notify(t('Missing details'), t('Please enter a name and the monthly amount.'));
      return;
    }
    const target = editingIncome;
    const destId = incTargetDebitId || debitAccounts[0]?.id || null;
    run(
      () =>
        target
          ? updateRecurringIncome(target.id, {
              title: incTitle,
              amount: Number(incAmount) || 0,
              day_of_month: clampDay(incDay, 31, 31),
              target_debit_account_id: destId,
              currency_code: incCurrency || settings.base_currency,
            })
          : createRecurringIncome({
              title: incTitle,
              source_category: 'salary',
              amount: Number(incAmount) || 0,
              currency_code: incCurrency || settings.base_currency,
              day_of_month: clampDay(incDay, 31, 31),
              target_debit_account_id: destId,
            }).then(() => undefined),
      () => {
        setEditingIncome(null);
        setIncTitle('');
        setIncAmount('');
        setShowAddIncome(false);
      }
    );
  };

  const handleDeleteIncome = async () => {
    if (!editingIncome) return;
    const ok = await confirmAction(
      t('Delete {a}?', { a: editingIncome.title }),
      t('This removes this recurring income source.'),
      'Delete',
      true
    );
    if (!ok) return;
    const id = editingIncome.id;
    run(
      () => deleteRecurringIncome(id),
      () => {
        setEditingIncome(null);
        setShowAddIncome(false);
      }
    );
  };

  const openPayModal = (card: CreditCardComputed) => {
    if (card.current_statement_balance <= 0 && card.unbilled_balance <= 0) {
      notify(t('Nothing to pay yet'), t('This card has no bill and no new purchases.'));
      return;
    }
    setPayingCard(card);
    setPayAmount(
      String(card.current_statement_balance > 0 ? card.current_statement_balance : card.unbilled_balance)
    );
    setSelectedDebitId(debitAccounts[0]?.id || '');
  };

  const handleConfirmCardPayment = () => {
    if (!payingCard) return;
    if (!selectedDebitId) {
      notify(t('Choose an account'), t('Pick the bank or cash account the payment comes out of.'));
      return;
    }
    const amt = Number(payAmount);
    if (!amt || amt <= 0) {
      notify(t('Enter an amount'), t('Please enter how much you are paying.'));
      return;
    }
    run(
      () =>
        payCreditCardStatement({
          credit_card_id: payingCard.id,
          from_debit_account_id: selectedDebitId,
          amount: amt,
        }),
      () => setPayingCard(null)
    );
  };

  const handleCloseStatementCycle = async (card: CreditCardComputed) => {
    const ok = await confirmAction(
      t('Add new purchases to the {a} bill?', { a: card.name }),
      t('New purchases of {a} and this month’s plan payments move into the bill you need to pay.', { a: formatCurrency(card.unbilled_balance, card.currency_code) }),
      t('Add new purchases to the bill')
    );
    if (!ok) return;
    setBusyId(`prep-${card.id}`);
    try {
      await closeCreditCardStatementCycle(card.id);
      await refreshAll();
    } catch (e: any) {
      notify(t('Could not prepare the bill'), e?.message || t('Please try again.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDepositIncomeNow = async (
    id: string,
    title: string,
    amount: number,
    currency: string,
    targetDebitId: string | null
  ) => {
    const dest = debitAccounts.find((a) => a.id === targetDebitId) ?? debitAccounts[0];
    if (!dest) {
      notify(t('Add a bank or cash account first'), t('Income goes into one of your bank or cash accounts.'));
      return;
    }
    const ok = await confirmAction(
      t('Add this income now?'),
      t('{a} from {b} goes into {c}.', { a: formatCurrency(amount, currency), b: title, c: dest.name }),
      t('Add income')
    );
    if (!ok) return;
    setBusyId(`inc-${id}`);
    try {
      const deposited = await depositRecurringIncomeNow(id, dest.id);
      await refreshAll();
      toast(t('{a} added to {b}', { a: formatCurrency(amount, currency), b: dest.name }), {
        undo: async () => {
          await deleteTransaction(deposited.transaction_id);
          await setRecurringIncomeReceived(id, deposited.previous_received);
          await refreshAll();
        },
      });
    } catch (e: any) {
      notify(t('Could not save that'), e?.message || t('Please try again.'));
    } finally {
      setBusyId(null);
    }
  };

  // Deep link: /accounts?add=debit|card|wallet|income
  const { add } = useLocalSearchParams<{ add?: string }>();
  const [handledAdd, setHandledAdd] = useState<string | undefined>();
  if (add !== handledAdd) {
    setHandledAdd(add);
    if (add === 'debit') {
      openAddDebit();
    } else if (add === 'wallet') {
      openAddWallet();
    } else if (add === 'card') {
      openAddCard();
    } else if (add === 'income') {
      openAddIncome();
    }
  }
  // Clear the link so the same step can be opened again later.
  useEffect(() => {
    if (add) router.setParams({ add: undefined });
  }, [add, router]);

  /* ----------------------------- hero ------------------------------ */

  const netWorthBase = metrics?.net_worth_base ?? cashBase;
  const investmentsBase = metrics?.total_investments_gross_base ?? 0;
  const liabilitiesBase = metrics?.total_liabilities_base ?? 0;

  /* ----------------------------- render ---------------------------- */

  return (
    <>
      <Screen onRefresh={refreshAll} clearFabs>
        <NoteHero
          label={t('Net worth')}
          value={heroAmount(netWorthBase, base)}
          valueColor={netWorthBase < 0 ? c.due : undefined}
        >
          <NoteStat label={t('Cash & Banks')} value={formatCurrency(cashBase, base, true)} color={c.income} />
          <NoteStat label={t('Savings & Gold')} value={formatCurrency(investmentsBase, base, true)} />
          <NoteStat label={t('You owe')} value={formatCurrency(liabilitiesBase, base, true)} color={liabilitiesBase > 0 ? c.due : undefined} />
        </NoteHero>

        <Section
          title={t('Cash & Banks')}
          detail={
            debitAccounts.length
              ? `${formatCurrency(cashBase, base, true)} · ${
                  debitAccounts.length === 1 ? t('1 account') : t('{a} accounts', { a: debitAccounts.length })
                }`
              : t('Bank accounts, cash and mobile wallets')
          }
          action={<Button variant="secondary" icon="add" label={t('Add account')} onPress={openAddDebit} />}
        >
          <Card padded={false}>
            {debitAccounts.length === 0 ? (
              <EmptyState
                icon="wallet-outline"
                title={t('No accounts yet')}
                body={t('Add a bank account, cash wallet or mobile wallet to track your balances.')}
                action={<Button icon="add" label={t('Add account')} onPress={openAddDebit} />}
              />
            ) : (
              debitAccounts.map((acc, i) => {
                const info = accountTypeInfo(acc.account_type);
                return (
                  <ListRow
                    key={acc.id}
                    first={i === 0}
                    leading={<KindTile kind={info.kind} icon={info.icon} />}
                    title={displayName(acc.name)}
                    subtitle={`${acc.bank_name ? `${acc.bank_name} · ` : ''}${info.label}`}
                    trailing={formatCurrency(acc.current_balance, acc.currency_code)}
                    trailingColor={acc.current_balance < 0 ? c.due : undefined}
                    onPress={() => openEditDebit(acc)}
                    action={
                      <View style={{ flexDirection: 'row', gap: 4 }}>
                        <Button
                          size="sm"
                          variant="plain"
                          icon="create-outline"
                          label={t('Edit')}
                          onPress={() => openEditDebit(acc)}
                          accessibilityLabel={t('Edit {a}', { a: acc.name })}
                        />
                        {isWalletType(acc.account_type) ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            icon="add"
                            label={t('Add spend')}
                            onPress={() =>
                              router.push({
                                pathname: '/modal',
                                params: { mode: 'expense', fromAccountId: acc.id },
                              })
                            }
                            accessibilityLabel={t('Record cash transaction from {a}', { a: acc.name })}
                          />
                        ) : null}
                      </View>
                    }
                  />
                );
              })
            )}
          </Card>
        </Section>

        <Section
          title={t('Credit cards')}
          detail={
            creditCards.length
              ? creditCards.length === 1
                ? t('1 card')
                : t('{a} cards', { a: creditCards.length })
              : undefined
          }
          action={<Button variant="secondary" icon="add" label={t('Add card')} onPress={openAddCard} />}
        >
          {creditCards.length === 0 ? (
            <Card padded={false}>
              <EmptyState
                icon="card-outline"
                title={t('No cards yet')}
                body={t('Add a credit card to track its bill, new purchases and what is left to spend.')}
                action={<Button icon="add" label={t('Add card')} onPress={openAddCard} />}
              />
            </Card>
          ) : (
            <Grid min={340} max={3}>
              {creditCards.map((card) => (
                <CreditCardPanel
                  key={card.id}
                  card={card}
                  preparing={busyId === `prep-${card.id}`}
                  onPay={() => openPayModal(card)}
                  onPrepare={() => handleCloseStatementCycle(card)}
                  onEdit={() => openEditCard(card)}
                />
              ))}
            </Grid>
          )}
        </Section>

        <Section
          title={t('Monthly Income')}
          detail={
            recurringIncomes.length
              ? recurringIncomes.length === 1
                ? t('1 source')
                : t('{a} sources', { a: recurringIncomes.length })
              : undefined
          }
          action={
            <Button variant="secondary" icon="add" label={t('Add salary')} onPress={openAddIncome} />
          }
        >
          <Card padded={false}>
            {recurringIncomes.length === 0 ? (
              <EmptyState
                icon="arrow-down-circle-outline"
                title={t('No regular income yet')}
                body={t('Add your salary or other money that arrives every month.')}
                action={<Button icon="add" label={t('Add salary')} onPress={openAddIncome} />}
              />
            ) : (
              recurringIncomes.map((inc, i) => {
                const payday = computeUnpaidPayday(
                  inc.day_of_month,
                  receivedPaydays[inc.id],
                  settings.custom_holidays
                );
                const thisMonth = computeThisMonthPayday(inc.day_of_month, settings.custom_holidays);
                const alreadyReceived = Boolean(
                  receivedPaydays[inc.id] && receivedPaydays[inc.id] >= thisMonth.adjustedDate
                );
                const dateNote = payday.shifted
                  ? t('Next: {a} ({b})', { a: formatDateShort(payday.adjustedDate), b: payday.reason })
                  : t('Next: {a}', { a: formatDateShort(payday.adjustedDate) });
                return (
                  <ListRow
                    key={inc.id}
                    first={i === 0}
                    leading={<KindTile kind="income" icon="arrow-down" />}
                    title={displayName(inc.title)}
                    subtitle={dateNote}
                    trailing={`+${formatCurrency(inc.amount, inc.currency_code)}`}
                    trailingColor={c.income}
                    onPress={() => openEditIncome(inc)}
                    action={
                      alreadyReceived ? undefined : (
                      <View style={{ flexDirection: 'row', gap: 4 }}>
                        <Button
                          size="sm"
                          variant="secondary"
                          color={c.income}
                          icon="add"
                          label={t('Add now')}
                          loading={busyId === `inc-${inc.id}`}
                          accessibilityLabel={t('Add {a} to your balance now', { a: inc.title })}
                          onPress={() =>
                            handleDepositIncomeNow(
                              inc.id,
                              inc.title,
                              inc.amount,
                              inc.currency_code,
                              inc.target_debit_account_id
                            )
                          }
                        />
                      </View>
                      )
                    }
                  />
                );
              })
            )}
          </Card>
        </Section>

        <InvestmentsSection />
      </Screen>

      {/* Pay card bill */}
      <FormSheet
        visible={!!payingCard}
        title={payingCard ? t('Pay {a} bill', { a: payingCard.name }) : t('Pay card bill')}
        subtitle={t('The money comes out of the account you pick and your card limit frees up straight away.')}
        confirmLabel="Pay bill"
        saving={saving}
        onCancel={() => setPayingCard(null)}
        onConfirm={handleConfirmCardPayment}
      >
        {payingCard ? (
          <>
            {payingCard.current_statement_balance > 0 || payingCard.unbilled_balance > 0 ? (
              <View style={{ gap: 6 }}>
                <Text style={s.label}>{t('Quick amount')}</Text>
                <ChoiceChips
                  value={
                    Number(payAmount) === payingCard.current_statement_balance
                      ? 'bill'
                      : Number(payAmount) === payingCard.current_statement_balance + payingCard.unbilled_balance
                      ? 'all'
                      : null
                  }
                  onChange={(v) =>
                    setPayAmount(
                      String(
                        v === 'bill'
                          ? payingCard.current_statement_balance
                          : payingCard.current_statement_balance + payingCard.unbilled_balance
                      )
                    )
                  }
                  options={[
                    ...(payingCard.current_statement_balance > 0
                      ? [
                          {
                            value: 'bill' as const,
                            label: t('Bill'),
                            sub: formatCurrency(payingCard.current_statement_balance, payingCard.currency_code),
                          },
                        ]
                      : []),
                    ...(payingCard.unbilled_balance > 0
                      ? [
                          {
                            value: 'all' as const,
                            label: t('Bill and new purchases'),
                            sub: formatCurrency(
                              payingCard.current_statement_balance + payingCard.unbilled_balance,
                              payingCard.currency_code
                            ),
                          },
                        ]
                      : []),
                  ]}
                />
              </View>
            ) : null}
            <Field
              label={t('Amount ({a})', { a: payingCard.currency_code })}
              keyboardType="decimal-pad"
              value={payAmount}
              onChangeText={setPayAmount}
              placeholder="0.00"
              inputStyle={tabular}
            />
            <View style={{ gap: 6 }}>
              <Text style={s.label}>{t('Pay from')}</Text>
              {debitAccounts.length === 0 ? (
                <Text style={s.help}>{t('Add a bank or cash account first, then come back to pay this bill.')}</Text>
              ) : (
                <ChoiceChips
                  value={selectedDebitId}
                  onChange={setSelectedDebitId}
                  options={debitAccounts.map((acc) => ({
                    value: acc.id,
                    label: displayName(acc.name),
                    sub: formatCurrency(acc.current_balance, acc.currency_code, true),
                  }))}
                />
              )}
            </View>
          </>
        ) : null}
      </FormSheet>

      {/* Add / edit credit card */}
      <FormSheet
        visible={showAddCard}
        title={editingCard ? t('Edit credit card') : t('Add credit card')}
        confirmLabel={editingCard ? t('Save changes') : t('Save card')}
        saving={saving}
        onCancel={() => {
          setShowAddCard(false);
          setEditingCard(null);
        }}
        onConfirm={handleSaveCard}
        onDelete={editingCard ? handleDeleteCard : undefined}
        deleteLabel="Delete card"
      >
        <Field label={t('Card name')} value={cardName} onChangeText={setCardName} placeholder={t('e.g. CIB Titanium')} />
        <FieldPair>
          <Field label={t('Bank (optional)')} value={cardBank} onChangeText={setCardBank} placeholder={t('e.g. CIB')} />
          <Field
            label={t('Last 4 digits (optional)')}
            value={cardLastFour}
            onChangeText={setCardLastFour}
            maxLength={4}
            keyboardType="numeric"
            placeholder={t('e.g. 4821')}
            inputStyle={tabular}
          />
        </FieldPair>
        <Field
          label={t('Total card limit ({a})', { a: cardCurrency || settings.base_currency })}
          keyboardType="decimal-pad"
          value={cardLimit}
          onChangeText={setCardLimit}
          placeholder="0.00"
          inputStyle={tabular}
        />
        <FieldPair>
          <Field
            label={t('Bill is ready on day')}
            hint={t('The day the bank closes this month’s bill.')}
            keyboardType="numeric"
            value={cardStmtDay}
            onChangeText={setCardStmtDay}
            placeholder="25"
            maxLength={2}
            inputStyle={tabular}
          />
          <Field
            label={t('Payment due on day')}
            keyboardType="numeric"
            value={cardDueDay}
            onChangeText={setCardDueDay}
            placeholder="15"
            maxLength={2}
            inputStyle={tabular}
          />
        </FieldPair>
        {!editingCard && !showCardBalances ? (
          <Button
            variant="plain"
            label={t('Card already has a bill or plan')}
            onPress={() => setShowCardBalances(true)}
          />
        ) : (
          <>
            <FieldPair>
              <Field
                label={t('Bill to pay now')}
                hint={t('Leave 0 if the bank has not closed a bill yet.')}
                keyboardType="decimal-pad"
                value={cardStmtBalance}
                onChangeText={setCardStmtBalance}
                inputStyle={tabular}
              />
              <Field
                label={t('New purchases')}
                hint={t('Spending since the last bill.')}
                keyboardType="decimal-pad"
                value={cardUnbilled}
                onChangeText={setCardUnbilled}
                inputStyle={tabular}
              />
            </FieldPair>
            <Field
              label={t('Part already on a monthly plan')}
              hint={t('Leave 0 if nothing on this card is split into months.')}
              keyboardType="decimal-pad"
              value={cardInstallment}
              onChangeText={setCardInstallment}
              inputStyle={tabular}
            />
            <Text style={s.help}>
              {t('Enter the full amount the bank shows. The monthly-plan part is taken out of the bill and new purchases so it is counted once.')}
            </Text>
          </>
        )}
        {currencies.length > 1 ? (
          <View style={{ gap: 6 }}>
            <Text style={s.label}>{t('Currency')}</Text>
            <ChoiceChips
              value={cardCurrency}
              onChange={setCardCurrency}
              options={currencies.map((cur) => ({ value: cur.code, label: cur.code }))}
            />
          </View>
        ) : null}
        <Text style={s.help}>{t('Days run from 1 to 28 so the bill lands every month.')}</Text>
      </FormSheet>

      {/* Add / edit bank account or wallet */}
      <FormSheet
        visible={showAddDebit}
        title={
          editingDebit
            ? isWalletType(debitType)
              ? t('Edit wallet')
              : t('Edit account')
            : isWalletType(debitType)
            ? t('Add cash or mobile wallet')
            : t('Add bank account')
        }
        confirmLabel={editingDebit ? t('Save changes') : isWalletType(debitType) ? t('Save wallet') : t('Save account')}
        saving={saving}
        onCancel={() => {
          setShowAddDebit(false);
          setEditingDebit(null);
        }}
        onConfirm={handleSaveDebit}
        onDelete={editingDebit ? handleDeleteDebit : undefined}
        deleteLabel={isWalletType(debitType) ? t('Delete wallet') : t('Delete account')}
      >
        <Field
          label={isWalletType(debitType) ? t('Wallet name') : t('Account name')}
          value={debitName}
          onChangeText={setDebitName}
          placeholder={isWalletType(debitType) ? t('e.g. Pocket Cash, Vodafone Cash') : t('e.g. Salary account')}
        />
        <Field
          label={isWalletType(debitType) ? t('Provider or label (optional)') : t('Bank (optional)')}
          value={debitBank}
          onChangeText={setDebitBank}
          placeholder={isWalletType(debitType) ? t('e.g. Cash on hand, Vodafone, Orange') : t('e.g. NBE, CIB, QNB')}
        />
        <View style={{ gap: 6 }}>
          <Text style={s.label}>{t('Type')}</Text>
          <ChoiceChips
            value={debitType}
            onChange={setDebitType}
            options={ACCOUNT_TYPES.map((t) => ({ value: t.value, label: t.label }))}
          />
        </View>
        {currencies.length > 0 ? (
          <View style={{ gap: 6 }}>
            <Text style={s.label}>{t('Currency')}</Text>
            <ChoiceChips
              value={debitCurrency}
              onChange={setDebitCurrency}
              options={currencies.map((cur) => ({ value: cur.code, label: cur.code }))}
            />
          </View>
        ) : null}
        <Field
          label={t('Current balance')}
          keyboardType="decimal-pad"
          value={debitBalance}
          onChangeText={setDebitBalance}
          placeholder="0.00"
          inputStyle={tabular}
        />
      </FormSheet>

      {/* Add / edit monthly income */}
      <FormSheet
        visible={showAddIncome}
        title={editingIncome ? t('Edit monthly income') : t('Add monthly income')}
        confirmLabel={editingIncome ? t('Save changes') : t('Save income')}
        saving={saving}
        onCancel={() => {
          setShowAddIncome(false);
          setEditingIncome(null);
        }}
        onConfirm={handleSaveIncome}
        onDelete={editingIncome ? handleDeleteIncome : undefined}
        deleteLabel={t('Delete income')}
      >
        <Field label={t('Name')} value={incTitle} onChangeText={setIncTitle} placeholder={t('e.g. Monthly salary')} />
        <FieldPair>
          <Field
            label={t('Amount ({a})', { a: incCurrency || settings.base_currency })}
            keyboardType="decimal-pad"
            value={incAmount}
            onChangeText={setIncAmount}
            placeholder="0.00"
            inputStyle={tabular}
          />
          <Field
            label={t('Arrives on day')}
            keyboardType="numeric"
            value={incDay}
            onChangeText={setIncDay}
            placeholder="31"
            maxLength={2}
            inputStyle={tabular}
          />
        </FieldPair>
        {(() => {
          const preview = computeNextPayday(clampDay(incDay, 31, 31), settings.custom_holidays);
          return (
            <Text style={s.help}>
              {t('Next payday: {a}', { a: formatPaydayShort(preview.adjustedDate) })}
              {preview.shifted
                ? ` ${t('(moved earlier from day {a} due to {b})', { a: clampDay(incDay, 31, 31), b: preview.reason })}`
                : ` · ${t('Fri–Sat weekends and fixed public holidays automatically move salary to the previous working day.')}`}
            </Text>
          );
        })()}
        {debitAccounts.length > 0 ? (
          <View style={{ gap: 6 }}>
            <Text style={s.label}>{t('Goes into')}</Text>
            <ChoiceChips
              value={incTargetDebitId || debitAccounts[0]?.id || ''}
              onChange={(id) => {
                setIncTargetDebitId(id);
                const acc = debitAccounts.find((a) => a.id === id);
                if (acc) setIncCurrency(acc.currency_code);
              }}
              options={debitAccounts.map((acc) => ({ value: acc.id, label: displayName(acc.name) }))}
            />
          </View>
        ) : null}
        {currencies.length > 1 ? (
          <View style={{ gap: 6 }}>
            <Text style={s.label}>{t('Currency')}</Text>
            <ChoiceChips
              value={incCurrency}
              onChange={setIncCurrency}
              options={currencies.map((cur) => ({ value: cur.code, label: cur.code }))}
            />
          </View>
        ) : null}
      </FormSheet>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Credit card panel: wallet-style art + what the limit is made of     */
/* ------------------------------------------------------------------ */

function CreditCardPanel({
  card,
  preparing,
  onPay,
  onPrepare,
  onEdit,
}: {
  card: CreditCardComputed;
  preparing: boolean;
  onPay: () => void;
  onPrepare: () => void;
  onEdit: () => void;
}) {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const parts = [
    {
      key: 'bill',
      label: card.next_due_date ? t('Bill due {a}', { a: formatDateShort(card.next_due_date) }) : t('Bill'),
      value: card.current_statement_balance,
      color: c.due,
    },
    { key: 'new', label: t('New purchases'), value: card.unbilled_balance, color: c.ink3 },
    { key: 'plans', label: t('Held by plans'), value: card.locked_installment_principal, color: c.card },
  ];

  return (
    <Card style={{ gap: space.md }}>
      <View
        style={s.art}
        accessibilityLabel={
          card.last_four
            ? t('{a} {b} ending {c}', { a: card.bank_name, b: card.name, c: card.last_four })
            : `${card.bank_name} ${card.name}`
        }
      >
        <View style={[s.artTop, { justifyContent: 'flex-end' }]}>
          <View style={s.artBadge}>
            <Text style={[s.artBadgeText, tabular]}>{card.utilization_percent}% used</Text>
          </View>
        </View>
        <Text style={s.artName} numberOfLines={2}>
          {card.name}
        </Text>
        <View style={s.artBottom}>
          {card.last_four ? <Text style={[s.artPan, tabular]}>•••• {card.last_four}</Text> : <View />}
          <View style={s.artLeft}>
            <Text style={s.artLeftLabel}>{t('Left to spend')}</Text>
            <Text style={[s.artLeftValue, tabular]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
              {formatCurrency(card.available_limit, card.currency_code)}
            </Text>
          </View>
        </View>
      </View>

      <View style={{ gap: space.xs }}>
        <StackBar height={10} total={card.credit_limit} parts={parts} />
        <View style={s.legend}>
          {parts.map((p) => (
            <View key={p.key} style={s.legendRow}>
              <View style={[s.dot, { backgroundColor: p.color }]} />
              <Text style={s.legendLabel} numberOfLines={1}>
                {p.label}
              </Text>
              <Text style={[s.legendValue, p.key === 'bill' && p.value > 0 ? { color: c.due } : null]}>
                {formatCurrency(p.value, card.currency_code)}
              </Text>
            </View>
          ))}
          <View style={s.legendRow}>
            <View style={[s.dot, { backgroundColor: c.well, borderWidth: 1, borderColor: c.border }]} />
            <Text style={s.legendLabel} numberOfLines={1}>
              {t('Card limit')}
            </Text>
            <Text style={s.legendValue}>{formatCurrency(card.credit_limit, card.currency_code)}</Text>
          </View>
        </View>
      </View>

      <View style={s.actions}>
        <Button label={t('Pay card bill')} icon="checkmark-circle" onPress={onPay} style={s.action} />
        <Button
          label={t('Add to bill')}
          icon="document-text-outline"
          variant="secondary"
          onPress={onPrepare}
          loading={preparing}
          style={s.action}
        />
        <Button
          label={t('Edit')}
          icon="create-outline"
          variant="plain"
          onPress={onEdit}
          accessibilityLabel={t('Edit {a}', { a: card.name })}
        />
      </View>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Form sheet: fits 360pt wide, scrolls, keyboard aware                */
/* ------------------------------------------------------------------ */

function FormSheet({
  visible,
  title,
  subtitle,
  confirmLabel,
  saving,
  onCancel,
  onConfirm,
  onDelete,
  deleteLabel,
  children,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
  confirmLabel: string;
  saving?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  onDelete?: () => void;
  deleteLabel?: string;
  children: React.ReactNode;
}) {
  const s = useThemedStyles(styles);
  const { hasSidebar, isCompact, height } = useLayout();
  useHideFabsWhileVisible(visible);
  const [headH, setHeadH] = useState(36);
  const [footH, setFootH] = useState(onDelete ? 120 : 64);
  const sheetMax = Math.min(Math.round(height * 0.94), Math.max(320, height - space.xl * 2));
  const pad = isCompact ? space.md : space.lg;
  const scrollMax = Math.max(160, sheetMax - headH - footH - pad * 2 - space.md * 2 - 6);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.backdrop}>
        <Pressable style={s.backdropTap} onPress={onCancel} accessibilityLabel={t('Close')} />
        <View style={[s.sheet, isCompact && { padding: space.md }, { maxHeight: sheetMax, flexDirection: 'column' }]}>
          <View
            style={{ gap: 4, flexShrink: 0 }}
            onLayout={(e) => {
              const h = Math.round(e.nativeEvent.layout.height);
              if (h > 0 && h !== headH) setHeadH(h);
            }}
          >
            <Text style={s.sheetTitle} accessibilityRole="header">
              {title}
            </Text>
            {subtitle ? <Text style={s.sheetSub}>{subtitle}</Text> : null}
          </View>
          <SheetScroll maxHeight={scrollMax} contentContainerStyle={{ gap: space.md, paddingBottom: space.xl }}>
            {children}
          </SheetScroll>
          <View
            style={[s.sheetActions, { flexShrink: 0 }, !hasSidebar && onDelete ? s.sheetActionsStack : null]}
            onLayout={(e) => {
              const h = Math.round(e.nativeEvent.layout.height);
              if (h > 0 && h !== footH) setFootH(h);
            }}
          >
            {!hasSidebar && onDelete ? (
              <>
                <Button label={confirmLabel} onPress={onConfirm} loading={saving} full />
                <View style={s.sheetActionsRow}>
                  <Button
                    variant="danger"
                    icon="trash-outline"
                    label={deleteLabel || t('Delete')}
                    onPress={onDelete}
                  />
                  <Button variant="plain" label={t('Cancel')} onPress={onCancel} />
                </View>
              </>
            ) : (
              <>
                {onDelete ? (
                  <Button
                    variant="danger"
                    icon="trash-outline"
                    label={deleteLabel || t('Delete')}
                    onPress={onDelete}
                    style={{ marginRight: 'auto' }}
                  />
                ) : null}
                <Button variant="plain" label={t('Cancel')} onPress={onCancel} />
                <Button label={confirmLabel} onPress={onConfirm} loading={saving} />
              </>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Kit-style list row whose name and details wrap instead of being cut off. */
function ListRow({
  leading,
  title,
  subtitle,
  trailing,
  trailingColor,
  action,
  onPress,
  first,
}: {
  leading?: React.ReactNode;
  title: string;
  subtitle?: string;
  trailing: string;
  trailingColor?: string;
  action?: React.ReactNode;
  onPress?: () => void;
  first?: boolean;
}) {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const inner = (
    <View style={[s.row, !first && s.rowRule]}>
      <View style={s.rowMain}>
        {leading}
        <View style={s.rowCenter}>
          <Text style={s.rowTitle}>{title}</Text>
          {subtitle ? (
            <Text style={s.rowSub} numberOfLines={2}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        <Text style={[s.rowAmount, { color: trailingColor ?? c.ink }]} numberOfLines={1}>
          {trailing}
        </Text>
      </View>
      {action ? <View style={s.rowActions}>{action}</View> : null}
    </View>
  );
  if (!onPress) return inner;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.72 : 1 })}>
      {inner}
    </Pressable>
  );
}

/** Two fields side by side; each shrinks rather than overflowing. */
function FieldPair({ children }: { children: [React.ReactNode, React.ReactNode] }) {
  return (
    <View style={{ flexDirection: 'row', gap: space.sm }}>
      <View style={{ flex: 1, minWidth: 0 }}>{children[0]}</View>
      <View style={{ flex: 1, minWidth: 0 }}>{children[1]}</View>
    </View>
  );
}

const ART_INK = '#FFFFFF';
const ART_INK2 = 'rgba(255,255,255,0.74)';

const styles = (c: Palette) => ({
  /* card art */
  art: {
    backgroundColor: noteArt.card,
    borderRadius: radius.lg,
    padding: space.md,
    gap: space.sm,
    minHeight: 168,
    justifyContent: 'space-between' as const,
  },
  artTop: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    gap: space.xs,
  },
  artBadge: {
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  artBadgeText: { ...type.caption, color: ART_INK },
  artName: { ...type.title3, color: ART_INK },
  artBottom: {
    flexDirection: 'row' as const,
    alignItems: 'flex-end' as const,
    justifyContent: 'space-between' as const,
    flexWrap: 'wrap' as const,
    gap: space.xs,
  },
  artPan: { ...type.callout, letterSpacing: 1.5, color: ART_INK2 },
  artLeft: { alignItems: 'flex-end' as const, flexShrink: 1, minWidth: 0, marginLeft: 'auto' as const },
  artLeftLabel: { ...type.caption, color: ART_INK2 },
  artLeftValue: { ...type.title2, color: ART_INK },

  /* breakdown */
  legend: { gap: 6, marginTop: 4 },
  legendRow: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: space.xs, minHeight: 24 },
  dot: { width: 10, height: 10, borderRadius: 3 },
  legendLabel: { ...type.subhead, color: c.ink2, flex: 1, minWidth: 0 },
  legendValue: { ...type.subhead, ...tabular, fontWeight: '600' as const, color: c.ink },

  /* list rows */
  row: {
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    minHeight: 64,
  },
  rowMain: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: space.sm,
  },
  rowRule: { borderTopWidth: 1, borderTopColor: c.separator },
  rowCenter: { flex: 1, minWidth: 0 },
  rowTitle: { ...type.bodyStrong, color: c.ink },
  rowSub: { ...type.footnote, ...tabular, color: c.ink3, marginTop: 2 },
  rowAmount: { ...type.bodyStrong, ...tabular, flexShrink: 0 },
  rowActions: { flexDirection: 'row' as const, justifyContent: 'flex-end' as const, flexWrap: 'wrap' as const, gap: 4 },

  actions: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: space.xs },
  action: { flexGrow: 1, flexBasis: 140 },

  /* forms */
  label: { ...type.footnote, fontWeight: '600' as const, color: c.ink2 },
  help: { ...type.footnote, color: c.ink3 },

  /* sheet */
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
    padding: space.sm,
    paddingVertical: space.xl,
  },
  sheet: {
    width: '100%' as const,
    maxWidth: 520,
    maxHeight: '94%' as const,
    backgroundColor: c.bg,
    borderRadius: radius.xl,
    padding: space.lg,
    gap: space.md,
    borderWidth: 1,
    borderColor: c.separator,
    overflow: 'hidden' as const,
  },
  sheetTitle: { ...type.title2, color: c.ink },
  sheetSub: { ...type.subhead, color: c.ink3 },
  sheetActions: {
    flexDirection: 'row' as const,
    justifyContent: 'flex-end' as const,
    flexWrap: 'wrap' as const,
    gap: space.xs,
    marginTop: space.xs,
    paddingTop: space.sm,
    backgroundColor: c.bg,
  },
  sheetActionsStack: {
    flexDirection: 'column' as const,
    alignItems: 'stretch' as const,
  },
  sheetActionsRow: {
    flexDirection: 'row' as const,
    justifyContent: 'flex-end' as const,
    flexWrap: 'wrap' as const,
    gap: space.xs,
  },
});
