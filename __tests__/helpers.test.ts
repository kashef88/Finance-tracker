import { adjustToWorkingDayBefore, computeNextPayday, computeUnpaidPayday } from '@/src/utils/payday';
import { addMonthsYMD, shiftMonthKey } from '@/src/utils/format';
import { evaluateAmountExpression, hasMathOperator } from '@/src/utils/calc';
import { computeGoal, monthsUntil } from '@/src/services/goalsService';
import { buildTransactionsCSV } from '@/src/services/csvExport';
import { parseBankSms } from '@/src/services/bankSmsParser';
import { decryptBackup, encryptBackup, isEncryptedBackup, WrongPassphraseError } from '@/src/services/backupCrypto';
import type { GoalContribution, SavingsGoal, Transaction } from '@/src/types/finance';
import { restoreClock, setToday } from '@/test-utils/clock';

beforeEach(() => setToday('2026-12-16T10:00:00'));
afterEach(restoreClock);

describe('payday working-day rule', () => {
  test('Friday payday moves back to Thursday', () => {
    const r = adjustToWorkingDayBefore('2026-11-27');
    expect(r).toMatchObject({ adjustedDate: '2026-11-26', shifted: true, reason: 'Friday weekend' });
  });

  test('Saturday payday moves back past Friday to Thursday', () => {
    expect(adjustToWorkingDayBefore('2026-11-28').adjustedDate).toBe('2026-11-26');
  });

  test('a custom holiday on the Thursday pushes it to Wednesday', () => {
    expect(adjustToWorkingDayBefore('2026-11-28', ['2026-11-26']).adjustedDate).toBe('2026-11-25');
  });

  test('fixed public holiday on a weekday moves back one day', () => {
    const r = adjustToWorkingDayBefore('2026-10-06');
    expect(r).toMatchObject({ adjustedDate: '2026-10-05', reason: 'Armed Forces Day' });
  });

  test('working day is left alone', () => {
    expect(adjustToWorkingDayBefore('2026-12-28')).toMatchObject({ adjustedDate: '2026-12-28', shifted: false, reason: null });
  });

  test('next payday is this month when still ahead', () => {
    expect(computeNextPayday(28, [], new Date(2026, 11, 16)).adjustedDate).toBe('2026-12-28');
  });

  test('next payday rolls to next month (and year) once passed', () => {
    expect(computeNextPayday(10, [], new Date(2026, 11, 16)).adjustedDate).toBe('2027-01-10');
  });

  test('day 31 is clamped to the end of a short month', () => {
    expect(computeNextPayday(31, [], new Date(2027, 1, 1)).adjustedDate).toBe('2027-02-28');
  });

  test('a missed payday stays until it is recorded', () => {
    expect(computeUnpaidPayday(10, null, [], new Date(2026, 11, 11)).adjustedDate).toBe('2026-12-10');
    expect(computeUnpaidPayday(10, '2026-12-10', [], new Date(2026, 11, 11)).adjustedDate).toBe('2027-01-10');
  });
});

describe('month arithmetic', () => {
  test('Jan 31 + 1 month is the end of February', () => {
    expect(addMonthsYMD('2026-01-31', 1)).toBe('2026-02-28');
  });

  test('keeps the preferred day when the month allows it', () => {
    expect(addMonthsYMD('2027-02-28', 1, 31)).toBe('2027-03-31');
  });

  test('crosses years in both directions', () => {
    expect(addMonthsYMD('2026-11-20', 2, 20)).toBe('2027-01-20');
    expect(addMonthsYMD('2026-03-15', -3)).toBe('2025-12-15');
    expect(shiftMonthKey('2026-01', -1)).toBe('2025-12');
  });
});

describe('amount calculator', () => {
  test.each([
    ['1,200 + 300', 1500],
    ['10×3', 30],
    ['100 ÷ 4', 25],
    ['(2+3)*4', 20],
    ['50 − 20', 30],
    ['0.1+0.2', 0.3],
    ['-5+10', 5],
  ])('%s = %d', (input, expected) => {
    expect(evaluateAmountExpression(input)).toBe(expected);
  });

  test.each(['10/0', '2+', 'abc', '1..2', '(1+2', ''])('rejects %p', (input) => {
    expect(evaluateAmountExpression(input)).toBeNull();
  });

  test('a leading minus alone is not a math operator', () => {
    expect(hasMathOperator('-50')).toBe(false);
    expect(hasMathOperator('50-5')).toBe(true);
  });
});

describe('savings goal maths', () => {
  const goal: SavingsGoal = {
    id: 'g1',
    name: 'Emergency fund',
    target_amount: 6000,
    currency_code: 'USD',
    target_date: '2027-11-30',
    icon: 'shield',
    color: '#000',
    created_at: '2026-12-16T10:00:00Z',
    updated_at: '2026-12-16T10:00:00Z',
    deleted_at: null,
    sync_status: 'pending',
  } as SavingsGoal;
  const c = (amount: number, date: string, note = ''): GoalContribution =>
    ({ id: `${amount}-${date}`, goal_id: 'g1', amount, date, note }) as GoalContribution;

  test('months are counted inclusively', () => {
    expect(monthsUntil('2027-03-01', '2026-12-16')).toBe(4);
    expect(monthsUntil('2026-12-31', '2026-12-16')).toBe(1);
  });

  test('starting amount is spread over the months left, not counted as this month', () => {
    const r = computeGoal(goal, [c(1200, '2026-12-16', 'starting')]);
    expect(r).toMatchObject({ saved: 1200, remaining: 4800, months_left: 12, monthly_needed: 400, saved_this_month: 0 });
  });

  test('money put in this month covers this month', () => {
    const r = computeGoal(goal, [c(1200, '2026-12-16', 'starting'), c(400, '2026-12-16')]);
    expect(r.saved).toBe(1600);
    expect(r.monthly_needed).toBe(0);
  });

  test('withdrawals reduce the saved amount but never below zero', () => {
    expect(computeGoal(goal, [c(100, '2026-11-01'), c(-300, '2026-12-01')]).saved).toBe(0);
  });

  test('reaching the target marks it reached with nothing more needed', () => {
    const r = computeGoal(goal, [c(6000, '2026-12-01')]);
    expect(r).toMatchObject({ reached: true, progress: 1, remaining: 0, monthly_needed: null });
  });
});

describe('CSV export', () => {
  const tx = (over: Partial<Transaction>): Transaction =>
    ({
      id: Math.random().toString(),
      title: 'Coffee',
      type: 'expense',
      amount: 50,
      currency_code: 'USD',
      exchange_rate: 1,
      category: 'Food & Dining',
      date: '2026-12-10',
      notes: '',
      from_account_type: 'debit',
      from_account_id: 'a1',
      to_account_type: null,
      to_account_id: null,
      installment_schedule_id: null,
      statement_id: null,
      investment_id: null,
      created_at: '2026-12-10T10:00:00Z',
      updated_at: '2026-12-10T10:00:00Z',
      deleted_at: null,
      sync_status: 'pending',
      ...over,
    }) as Transaction;
  const names = (_t: string | null, id: string | null) => (id === 'a1' ? 'Main' : '');

  test('starts with a byte-order mark and uses CRLF rows', () => {
    const csv = buildTransactionsCSV([tx({})], names, 'USD');
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.split('\r\n')).toHaveLength(3); // header, row, trailing empty
  });

  test('money out is negative, money in positive, newest first', () => {
    const csv = buildTransactionsCSV(
      [tx({ date: '2026-12-01' }), tx({ type: 'income', amount: 500, title: 'Salary', date: '2026-12-05' })],
      names,
      'USD'
    );
    const rows = csv.trim().split('\r\n').slice(1);
    expect(rows[0]).toContain('"Salary"');
    expect(rows[0]).toContain(',500.00,');
    expect(rows[1]).toContain(',-50.00,');
  });

  test('blocks spreadsheet formula injection and escapes quotes', () => {
    const csv = buildTransactionsCSV([tx({ notes: '=HYPERLINK("x")', title: 'Say "hi"' })], names, 'USD');
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain('"Say ""hi"""');
  });

  test('transfers count zero in the main-currency column', () => {
    const csv = buildTransactionsCSV([tx({ type: 'transfer', amount: 100 })], names, 'USD');
    expect(csv.trim().split('\r\n')[1]).toMatch(/,100\.00,USD,0\.00,/);
  });
});

describe('bank SMS parser', () => {
  const options = {
    baseCurrency: 'EGP',
    creditCards: [{ id: 'cc1', name: 'CIB Visa', bank_name: 'CIB', last_four: '1234' }] as any,
    debitAccounts: [{ id: 'd1', name: 'NBE Payroll', bank_name: 'NBE' }] as any,
  };

  test('card purchase: amount, currency, merchant, card by last four', () => {
    const r = parseBankSms('CIB: Your credit card ending 1234 was charged EGP 1,250.50 at CARREFOUR on 12/12/2026', options);
    expect(r).toMatchObject({
      type: 'expense',
      amount: 1250.5,
      currency_code: 'EGP',
      title: 'CARREFOUR',
      category: 'Groceries',
      date: '2026-12-12',
      matched_account_type: 'credit_card',
      matched_account_id: 'cc1',
    });
  });

  test('balance figures are not mistaken for the amount', () => {
    const r = parseBankSms('NBE: EGP 300.00 deducted. Available balance EGP 9,999.00', options);
    expect(r.amount).toBe(300);
  });

  test('salary credit is income and matched to the bank account', () => {
    const r = parseBankSms('NBE: Salary of EGP 15,000 credited to your account', options);
    expect(r).toMatchObject({ type: 'income', amount: 15000, matched_account_type: 'debit', matched_account_id: 'd1' });
  });

  test('Arabic digits and Arabic currency are understood', () => {
    const r = parseBankSms('تم خصم ٢٥٠ ج.م من بطاقتك', options);
    expect(r).toMatchObject({ amount: 250, currency_code: 'EGP', type: 'expense' });
  });

  test('no amount found gives null, falls back to the main currency', () => {
    const r = parseBankSms('Hello from your bank', options);
    expect(r.amount).toBeNull();
    expect(r.currency_code).toBe('EGP');
  });
});

describe('backup encryption', () => {
  const data = JSON.stringify({ hello: 'عالم', n: 1 });

  test('round-trips with the right password', async () => {
    const file = await encryptBackup(data, 'correct horse');
    expect(isEncryptedBackup(file)).toBe(true);
    expect(file).not.toContain('hello');
    await expect(decryptBackup(file, 'correct horse')).resolves.toBe(data);
  });

  test('wrong password is rejected', async () => {
    const file = await encryptBackup(data, 'correct horse');
    await expect(decryptBackup(file, 'wrong')).rejects.toBeInstanceOf(WrongPassphraseError);
  });

  test('a changed file is rejected', async () => {
    const env = JSON.parse(await encryptBackup(data, 'pw'));
    const last = env.ciphertext.slice(-2);
    env.ciphertext = env.ciphertext.slice(0, -2) + (last === '00' ? '01' : '00');
    await expect(decryptBackup(JSON.stringify(env), 'pw')).rejects.toBeInstanceOf(WrongPassphraseError);
  });

  test('refuses files asking for absurd key-stretching work', async () => {
    const env = JSON.parse(await encryptBackup(data, 'pw'));
    env.kdf_params.N = 2 ** 30;
    await expect(decryptBackup(JSON.stringify(env), 'pw')).rejects.toThrow(/damaged|newer/);
  });

  test('plain (unencrypted) backups pass straight through', async () => {
    await expect(decryptBackup(data, '')).resolves.toBe(data);
  });
});
