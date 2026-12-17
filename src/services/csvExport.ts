import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { getAllTransactions, getCreditCardsComputed, getDebitAccounts } from '@/src/services/financeService';
import { t } from '@/src/i18n';
import { Transaction, TransactionType } from '@/src/types/finance';
import { todayYMD } from '@/src/utils/format';

/**
 * Saves text as a file and hands it to the person: the share sheet on a phone
 * (Files, Drive, email…), a download in the browser.
 */
export async function saveAndShareText(
  fileName: string,
  content: string,
  mimeType: string,
  dialogTitle: string
): Promise<'shared' | 'downloaded' | 'unavailable'> {
  if (Platform.OS === 'web') {
    if (typeof document === 'undefined') return 'unavailable';
    const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return 'downloaded';
  }
  if (!(await Sharing.isAvailableAsync())) return 'unavailable';
  const file = new File(Paths.cache, fileName);
  file.create({ overwrite: true });
  await file.write(content);
  await Sharing.shareAsync(file.uri, { mimeType, dialogTitle });
  return 'shared';
}

// Money leaving the person's accounts is negative in the sheet.
const OUTFLOW: TransactionType[] = ['expense', 'cc_payment', 'installment_payment', 'investment_buy'];

const TYPE_LABEL: Record<TransactionType, string> = {
  income: 'Income',
  expense: 'Expense',
  transfer: 'Transfer',
  cc_payment: 'Card bill',
  installment_payment: 'Plan payment',
  investment_buy: 'Savings',
  investment_yield: 'Payout',
  investment_sell: 'Cash-out',
};

/** Quotes a cell and stops spreadsheet apps from running text as a formula. */
function textCell(value: string): string {
  let v = value ?? '';
  if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`;
  return `"${v.replace(/"/g, '""')}"`;
}

function numberCell(n: number): string {
  return Number.isFinite(n) ? (Math.round(n * 100) / 100).toFixed(2) : '';
}

export function buildTransactionsCSV(
  txs: Transaction[],
  accountName: (type: string | null, id: string | null) => string,
  baseCurrency: string
): string {
  const header = [
    t('Date'),
    t('Type'),
    t('Title'),
    t('Category'),
    t('Amount'),
    t('Currency'),
    t('Amount in {a}', { a: baseCurrency }),
    t('From'),
    t('To'),
    t('Notes'),
  ];
  const rows = [...txs]
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.created_at.localeCompare(a.created_at)))
    .map((tx) => {
      const sign = OUTFLOW.includes(tx.type) ? -1 : 1;
      const amount = sign * Math.abs(tx.amount);
      const rate = tx.exchange_rate > 0 ? tx.exchange_rate : 1;
      return [
        tx.date,
        textCell(t(TYPE_LABEL[tx.type] ?? tx.type)),
        textCell(t(tx.title)),
        textCell(t(tx.category)),
        numberCell(amount),
        tx.currency_code,
        numberCell(tx.type === 'transfer' ? 0 : amount * rate),
        textCell(accountName(tx.from_account_type, tx.from_account_id)),
        textCell(accountName(tx.to_account_type, tx.to_account_id)),
        textCell(tx.notes || ''),
      ].join(',');
    });
  // The byte-order mark lets Excel open Arabic text correctly.
  return '﻿' + [header.map(textCell).join(','), ...rows].join('\r\n') + '\r\n';
}

/**
 * Exports entries as a CSV file. Pass a "YYYY-MM" month to export only that
 * month; leave it out for everything.
 */
export async function exportTransactionsCSV(opts: { month?: string; baseCurrency: string }) {
  const [all, accounts, cards] = await Promise.all([getAllTransactions(), getDebitAccounts(), getCreditCardsComputed()]);
  const txs = opts.month ? all.filter((tx) => tx.date.startsWith(opts.month!)) : all;
  const names = new Map<string, string>();
  for (const a of accounts) names.set(`debit:${a.id}`, a.name);
  for (const c of cards) names.set(`credit_card:${c.id}`, c.name);
  const accountName = (type: string | null, id: string | null) => (type && id ? names.get(`${type}:${id}`) ?? '' : '');

  const csv = buildTransactionsCSV(txs, accountName, opts.baseCurrency);
  const fileName = `finance_${opts.month ?? `all_${todayYMD()}`}.csv`;
  const result = await saveAndShareText(fileName, csv, 'text/csv', t('Export entries'));
  return { result, count: txs.length };
}
