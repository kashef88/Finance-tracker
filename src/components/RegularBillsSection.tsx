import React, { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { useFinance } from '@/src/context/FinanceContext';
import {
  createRecurringBill,
  deleteRecurringBill,
  firstBillDueDate,
  restoreRecurringBill,
  updateRecurringBill,
} from '@/src/services/financeService';
import { PaymentSourceType, RecurringBill } from '@/src/types/finance';
import { categoriesFor } from '@/src/utils/categories';
import { formatCurrency, formatDateShort, todayYMD } from '@/src/utils/format';
import { Button, Card, ChoiceChips, EmptyState, Field, KindTile, Row, Section } from '@/src/ui/kit';
import { Sheet } from '@/src/ui/controls';
import { confirmAction, notify } from '@/src/ui/dialog';
import { useToast } from '@/src/ui/toast';
import { space, tabular, type, usePalette } from '@/src/ui/theme';
import { displayName, t } from '@/src/i18n';

const BILL_IDEAS = [t('Rent'), t('Electricity'), t('Internet'), t('Mobile'), t('School fees'), t('Gym'), t('Netflix')];

/** Rent, utilities, school fees: bills that come every month. Lives on the Plans tab. */
export function RegularBillsSection({ openAdd, onOpenedAdd }: { openAdd?: boolean; onOpenedAdd?: () => void }) {
  const c = usePalette();
  const { recurringBills, debitAccounts, creditCards, settings } = useFinance();
  const [editing, setEditing] = useState<RecurringBill | 'new' | null>(null);
  const base = settings.base_currency;

  // Deep link (/installments?add=bill) asks for the add form.
  const [handledOpen, setHandledOpen] = useState(false);
  if (openAdd && !handledOpen) {
    setHandledOpen(true);
    setEditing('new');
    onOpenedAdd?.();
  } else if (!openAdd && handledOpen) {
    setHandledOpen(false);
  }

  const accountName = (bill: RecurringBill) => {
    if (!bill.default_payment_source_id) return null;
    const list = bill.default_payment_source_type === 'credit_card' ? creditCards : debitAccounts;
    return list.find((a) => a.id === bill.default_payment_source_id)?.name ?? null;
  };

  const monthlyTotal = recurringBills
    .filter((b) => b.is_active === 1 && b.currency_code === base)
    .reduce((sum, b) => sum + b.amount, 0);

  return (
    <Section
      title={t('Regular bills')}
      detail={
        recurringBills.length
          ? t('About {a} every month', { a: formatCurrency(monthlyTotal, base, true) })
          : t('Rent, electricity, internet, school fees')
      }
      action={<Button variant="secondary" icon="add" label={t('Add bill')} onPress={() => setEditing('new')} />}
    >
      <Card padded={false}>
        {recurringBills.length === 0 ? (
          <EmptyState
            icon="receipt-outline"
            title={t('No regular bills yet')}
            body={t('Add the bills you pay every month. They show up in “Coming up” and come out of “Left to spend”.')}
            action={<Button icon="add" label={t('Add a bill')} onPress={() => setEditing('new')} />}
          />
        ) : (
          recurringBills.map((bill, i) => {
            const late = bill.next_due_date < todayYMD();
            const from = accountName(bill);
            return (
              <Row
                key={bill.id}
                first={i === 0}
                leading={<KindTile kind="neutral" icon="receipt-outline" />}
                title={bill.title}
                subtitle={`${late ? t('Late since') : t('Next')} ${formatDateShort(bill.next_due_date)}${from ? ` · ${t('from {a}', { a: from })}` : ''}`}
                subtitleColor={late ? c.due : undefined}
                trailing={formatCurrency(bill.amount, bill.currency_code)}
                trailingSub={t(bill.category)}
                onPress={() => setEditing(bill)}
                accessibilityLabel={t('Edit {a}', { a: bill.title })}
              />
            );
          })
        )}
      </Card>

      <BillSheet editing={editing} onClose={() => setEditing(null)} />
    </Section>
  );
}

function BillSheet({
  editing,
  onClose,
}: {
  editing: RecurringBill | 'new' | null;
  onClose: () => void;
}) {
  const form = useRef<{ save: () => void; remove: () => void } | null>(null);
  const [saving, setSaving] = useState(false);
  const bill = editing && editing !== 'new' ? editing : null;
  return (
    <Sheet
      visible={!!editing}
      title={editing === 'new' ? t('Add a regular bill') : t('Edit bill')}
      onClose={onClose}
      footer={
        editing ? (
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: space.xs }}>
            {bill ? (
              <Button
                variant="danger"
                icon="trash-outline"
                label={t('Delete')}
                onPress={() => form.current?.remove()}
                loading={saving}
                style={{ marginRight: 'auto' }}
              />
            ) : null}
            <Button variant="plain" label={t('Cancel')} onPress={onClose} />
            <Button
              label={bill ? t('Save changes') : t('Add bill')}
              onPress={() => form.current?.save()}
              loading={saving}
            />
          </View>
        ) : null
      }
    >
      {editing ? (
        <BillForm
          key={editing === 'new' ? 'new' : editing.id}
          ref={form}
          bill={bill}
          onDone={onClose}
          onSaving={setSaving}
        />
      ) : null}
    </Sheet>
  );
}

const BillForm = forwardRef<
  { save: () => void; remove: () => void },
  { bill: RecurringBill | null; onDone: () => void; onSaving: (v: boolean) => void }
>(function BillForm({ bill, onDone, onSaving }, ref) {
  const c = usePalette();
  const toast = useToast();
  const { debitAccounts, creditCards, settings, refreshAll } = useFinance();
  const [title, setTitle] = useState(bill?.title ?? '');
  const [amount, setAmount] = useState(bill ? String(bill.amount) : '');
  const [category, setCategory] = useState(bill?.category ?? 'Bills & Utilities');
  const [day, setDay] = useState(bill ? String(bill.day_of_month) : '1');
  const defaultSource =
    bill?.default_payment_source_id
      ? `${bill.default_payment_source_type}:${bill.default_payment_source_id}`
      : debitAccounts[0]
      ? `debit:${debitAccounts[0].id}`
      : '';
  const [source, setSource] = useState(defaultSource);
  const setBusy = (v: boolean) => {
    onSaving(v);
  };

  const categories = Array.from(new Set([...categoriesFor('expense', settings), category]));
  const sourceOptions = [
    ...debitAccounts.map((a) => ({
      value: `debit:${a.id}`,
      label: displayName(a.name),
      sub: formatCurrency(a.current_balance, a.currency_code, true),
    })),
    ...creditCards.map((cc) => ({
      value: `credit_card:${cc.id}`,
      label: cc.name,
      sub: t('Card · {a} left', { a: formatCurrency(cc.available_limit, cc.currency_code, true) }),
    })),
  ];
  const dayNum = Number(day);
  const dayValid = Number.isInteger(dayNum) && dayNum >= 1 && dayNum <= 31;

  const save = async () => {
    const amt = Number(amount.replace(/,/g, ''));
    if (!title.trim() || !(amt > 0) || !dayValid) {
      notify(t('A couple of details missing'), t('Enter a name, the usual amount, and a payment day from 1 to 31.'));
      return;
    }
    const [type, ...rest] = source.split(':');
    const sourceId = rest.join(':') || null;
    const sourceType = (type === 'credit_card' ? 'credit_card' : 'debit') as PaymentSourceType;
    const currency =
      (sourceType === 'credit_card'
        ? creditCards.find((x) => x.id === sourceId)?.currency_code
        : debitAccounts.find((x) => x.id === sourceId)?.currency_code) || settings.base_currency;
    setBusy(true);
    try {
      if (bill) {
        await updateRecurringBill(bill.id, {
          title,
          category,
          amount: amt,
          day_of_month: dayNum,
          default_payment_source_type: sourceType,
          default_payment_source_id: sourceId,
          currency_code: currency,
        });
      } else {
        await createRecurringBill({
          title,
          category,
          amount: amt,
          currency_code: currency,
          day_of_month: dayNum,
          default_payment_source_type: sourceType,
          default_payment_source_id: sourceId,
        });
      }
      onDone();
      await refreshAll();
      toast(bill ? t('Bill updated') : t('{a} added', { a: title.trim() }));
    } catch (e: any) {
      notify(t('Could not save that'), e?.message || t('Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!bill) return;
    const ok = await confirmAction(
      t('Delete {a}?', { a: bill.title }),
      t('It stops showing in your upcoming bills. Payments you already recorded stay in History.'),
      t('Delete'),
      true
    );
    if (!ok) return;
    setBusy(true);
    try {
      const billId = bill.id;
      await deleteRecurringBill(billId);
      onDone();
      await refreshAll();
      toast(t('Bill deleted'), {
        undo: async () => {
          await restoreRecurringBill(billId);
          await refreshAll();
        },
      });
    } catch (e: any) {
      notify(t('Could not delete that'), e?.message || t('Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  useImperativeHandle(ref, () => ({ save, remove }));

  const label = { ...type.footnote, fontWeight: '600' as const, color: c.ink2 };

  return (
    <>
      <Field label={t('What is it?')} value={title} onChangeText={setTitle} placeholder={t('e.g. Rent or Internet')} />
      {!bill && !title ? (
        <ChoiceChips value={null} onChange={setTitle} options={BILL_IDEAS.map((x) => ({ value: x, label: x }))} />
      ) : null}
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <View style={{ flex: 1 }}>
          <Field
            label={t('Usual amount')}
            keyboardType="decimal-pad"
            value={amount}
            onChangeText={setAmount}
            placeholder="0.00"
            inputStyle={tabular}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Field
            label={t('Due on day (1–31)')}
            keyboardType="numeric"
            value={day}
            onChangeText={setDay}
            maxLength={2}
            inputStyle={tabular}
          />
        </View>
      </View>
      {!bill && dayValid ? (
        <Text style={{ ...type.caption, color: c.ink3 }}>
          {t('First one due {a}. Short months use their last day.', { a: formatDateShort(firstBillDueDate(dayNum)) })}
        </Text>
      ) : null}
      <View style={{ gap: 6 }}>
        <Text style={label}>{t('Category')}</Text>
        <ChoiceChips value={category} onChange={setCategory} options={categories.map((x) => ({ value: x, label: t(x) }))} />
      </View>
      {sourceOptions.length ? (
        <View style={{ gap: 6 }}>
          <Text style={label}>{t('Usually paid from')}</Text>
          <ChoiceChips value={source} onChange={setSource} options={sourceOptions} />
        </View>
      ) : null}
    </>
  );
});
