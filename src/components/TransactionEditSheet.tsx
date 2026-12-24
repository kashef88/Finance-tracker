import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { useFinance } from '@/src/context/FinanceContext';
import { canDeleteEntry, deleteTransaction, isLockedEntry, restoreTransaction, updateTransaction } from '@/src/services/financeService';
import { PaymentSourceType, Transaction } from '@/src/types/finance';
import { categoriesFor } from '@/src/utils/categories';
import { formatCurrency } from '@/src/utils/format';
import { Button, ChoiceChips, Field } from '@/src/ui/kit';
import { DateStepper, Sheet } from '@/src/ui/controls';
import { confirmAction, notify } from '@/src/ui/dialog';
import { useToast } from '@/src/ui/toast';
import { space, tabular, type, usePalette } from '@/src/ui/theme';
import { displayName, t } from '@/src/i18n';

/** Edit or delete one entry. Used by Home's recent activity and the History screen. */
export function TransactionEditSheet({ tx, onClose }: { tx: Transaction | null; onClose: () => void }) {
  if (!tx) {
    return (
      <Sheet visible={false} title={t('Edit entry')} onClose={onClose}>
        {null}
      </Sheet>
    );
  }
  return <EditForm key={tx.id} tx={tx} onClose={onClose} />;
}

function EditForm({ tx, onClose }: { tx: Transaction; onClose: () => void }) {
  const c = usePalette();
  const { settings, debitAccounts, creditCards, refreshAll } = useFinance();
  const toast = useToast();
  const [title, setTitle] = useState(tx.title);
  const [amount, setAmount] = useState(String(tx.amount));
  const [category, setCategory] = useState(tx.category);
  const [date, setDate] = useState(tx.date);
  const [notes, setNotes] = useState(tx.notes || '');
  const [fromValue, setFromValue] = useState(
    tx.from_account_type && tx.from_account_id ? `${tx.from_account_type}:${tx.from_account_id}` : ''
  );
  const [toId, setToId] = useState(tx.to_account_id || '');
  const [saving, setSaving] = useState(false);
  const locked = isLockedEntry(tx.type);
  const allowDelete = canDeleteEntry(tx.type);

  const chipKind = tx.type === 'expense' ? 'expense' : tx.type === 'income' ? 'income' : null;
  const categoryOptions = chipKind
    ? Array.from(new Set([...categoriesFor(chipKind, settings), category].filter(Boolean)))
    : [];

  const debitChips = debitAccounts.map((a) => ({
    value: `debit:${a.id}`,
    label: displayName(a.name),
    sub: formatCurrency(a.current_balance, a.currency_code, true),
  }));
  const cardChips = creditCards.map((cc) => ({
    value: `credit_card:${cc.id}`,
    label: cc.name,
    sub: t('Card · {a} left', { a: formatCurrency(cc.available_limit, cc.currency_code, true) }),
  }));
  const fromChips = tx.type === 'expense' ? [...debitChips, ...cardChips] : tx.type === 'transfer' ? debitChips : [];
  const toChips = tx.type === 'income' || tx.type === 'transfer' ? debitChips.map((d) => ({ ...d, value: d.value.slice(6) })) : [];

  const accountChange = () => {
    const [fromType, ...rest] = fromValue.split(':');
    return {
      ...(fromChips.length && fromValue
        ? { from_account_type: fromType as PaymentSourceType, from_account_id: rest.join(':') }
        : null),
      ...(toChips.length && toId ? { to_account_id: toId } : null),
    };
  };

  const handleSave = async () => {
    const amt = Number(amount);
    if (!title.trim() || !(amt > 0)) {
      notify(t('Missing details'), t('Enter a title and an amount above zero.'));
      return;
    }
    setSaving(true);
    try {
      await updateTransaction(tx.id, { title, amount: amt, category, date, notes, ...accountChange() });
      onClose();
      await refreshAll();
      toast(t('Changes saved'));
    } catch (e: any) {
      notify(t('Could not save that'), e?.message || t('Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    const ok = await confirmAction(
      t('Delete {a}?', { a: tx.title }),
      t('This removes the entry and reverses its balance change.'),
      t('Delete'),
      true
    );
    if (!ok) return;
    setSaving(true);
    try {
      const deletedId = tx.id;
      await deleteTransaction(deletedId);
      onClose();
      await refreshAll();
      toast(t('Entry deleted'), {
        undo: async () => {
          await restoreTransaction(deletedId);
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
    <Sheet
      visible
      title={t('Edit entry')}
      onClose={onClose}
      footer={
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'flex-end',
            flexWrap: 'wrap',
            gap: space.xs,
          }}
        >
          {allowDelete ? (
            <Button
              variant="danger"
              icon="trash-outline"
              label={t('Delete')}
              onPress={handleDelete}
              loading={saving}
              style={{ marginRight: 'auto' }}
            />
          ) : null}
          <Button variant="plain" label={t('Cancel')} onPress={onClose} />
          <Button label={t('Save changes')} onPress={handleSave} loading={saving} />
        </View>
      }
    >
      <Field label={t('Title')} value={title} onChangeText={setTitle} />
      <Field
        label={t('Amount ({a})', { a: tx.currency_code || settings.base_currency })}
        keyboardType="decimal-pad"
        value={amount}
        onChangeText={setAmount}
        inputStyle={tabular}
        editable={!locked}
        hint={locked ? t('This payment also changed a card, plan or savings, so its amount stays as it is.') : undefined}
      />
      {chipKind ? (
        <View style={{ gap: 6 }}>
          <Text style={{ ...type.footnote, fontWeight: '600', color: c.ink2 }}>{t('Category')}</Text>
          <ChoiceChips
            value={category}
            onChange={setCategory}
            options={categoryOptions.map((cat) => ({ value: cat, label: t(cat) }))}
          />
        </View>
      ) : null}
      {fromChips.length ? (
        <View style={{ gap: 6 }}>
          <Text style={{ ...type.footnote, fontWeight: '600', color: c.ink2 }}>
            {tx.type === 'transfer' ? t('From') : t('Paid with')}
          </Text>
          <ChoiceChips value={fromValue} onChange={setFromValue} options={fromChips} />
        </View>
      ) : null}
      {toChips.length ? (
        <View style={{ gap: 6 }}>
          <Text style={{ ...type.footnote, fontWeight: '600', color: c.ink2 }}>
            {tx.type === 'transfer' ? t('To') : t('Paid into')}
          </Text>
          <ChoiceChips value={toId} onChange={setToId} options={toChips} />
        </View>
      ) : null}
      {date ? <DateStepper value={date} onChange={setDate} /> : null}
      <Field label={t('Notes')} value={notes} onChangeText={setNotes} />
    </Sheet>
  );
}
