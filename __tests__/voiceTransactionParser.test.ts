import { parseVoiceTransaction, spokenNumbersToDigits } from '@/src/services/voiceTransactionParser';
import { defaultSpeechChoice, pickHeardTranscript, speechLocale } from '@/src/services/speechListen';
import { restoreClock, setToday } from '@/test-utils/clock';

beforeEach(() => setToday('2026-12-16T10:00:00'));
afterEach(restoreClock);

const options = {
  baseCurrency: 'EGP',
  creditCards: [{ id: 'cc1', name: 'CIB Visa', bank_name: 'CIB', last_four: '1234' }] as any,
  debitAccounts: [
    { id: 'cash', name: 'Cash', bank_name: '', account_type: 'cash' },
    { id: 'nbe', name: 'NBE Payroll', bank_name: 'NBE', account_type: 'checking' },
    { id: 'save', name: 'Savings', bank_name: 'CIB', account_type: 'savings' },
  ] as any,
};

describe('spoken number words', () => {
  test.each([
    ['two hundred fifty', '250'],
    ['fifteen thousand', '15000'],
    ['a hundred and twenty', '120'],
    ['twenty five point five', '25.5'],
    ['مية وخمسين', '150'],
    ['متين', '200'],
    ['خمستاشر ألف', '15000'],
    ['بمية', '100'],
    ['واحد ونص', '1.5'],
    ['ربع مية', '25'],
    ['نص مية', '50'],
    ['مية ونص', '150'],
    ['الف ونص', '1500'],
  ])('%s -> %s', (input, expected) => {
    expect(spokenNumbersToDigits(input)).toBe(expected);
  });
});

describe('voice transaction parser', () => {
  test('everyday spend with an amount and category', () => {
    const r = parseVoiceTransaction('spent 250 on groceries from cash', options);
    expect(r).toMatchObject({
      type: 'expense',
      amount: 250,
      category: 'Groceries',
      from_account_id: 'cash',
      date: '2026-12-16',
    });
  });

  test('spoken amount words become a number', () => {
    const r = parseVoiceTransaction('I paid two hundred fifty pounds for coffee', options);
    expect(r).toMatchObject({ type: 'expense', amount: 250, currency_code: 'EGP', category: 'Food & Dining' });
  });

  test('card name is matched and the last four is not the amount', () => {
    const r = parseVoiceTransaction('spent 80 on my CIB Visa card ending 1234 for lunch', options);
    expect(r).toMatchObject({
      type: 'expense',
      amount: 80,
      from_account_type: 'credit_card',
      from_account_id: 'cc1',
    });
  });

  test('salary is income into the named account', () => {
    const r = parseVoiceTransaction('got 15000 salary into NBE Payroll', options);
    expect(r).toMatchObject({
      type: 'income',
      amount: 15000,
      category: 'Salary',
      to_account_id: 'nbe',
    });
  });

  test('got paid is income, not a coffee run', () => {
    expect(parseVoiceTransaction('got paid 5000', options).type).toBe('income');
    expect(parseVoiceTransaction('got coffee for 40', options)).toMatchObject({ type: 'expense', amount: 40 });
  });

  test('transfer names both accounts', () => {
    const r = parseVoiceTransaction('moved 1000 from cash to savings', options);
    expect(r).toMatchObject({
      type: 'transfer',
      amount: 1000,
      from_account_id: 'cash',
      to_account_id: 'save',
      category: 'Transfer',
    });
  });

  test('Arabic digits and a spend phrase', () => {
    const r = parseVoiceTransaction('صرفت ٢٥٠ على الأكل من الكاش', options);
    expect(r.amount).toBe(250);
    expect(r.type).toBe('expense');
    expect(r.from_account_id).toBe('cash');
  });

  test('Egyptian amounts and wording become a transaction', () => {
    expect(parseVoiceTransaction('دفعت متين جنيه', options)).toMatchObject({ type: 'expense', amount: 200 });
    expect(parseVoiceTransaction('قبضت المرتب خمستاشر ألف', options)).toMatchObject({
      type: 'income',
      amount: 15000,
      category: 'Salary',
    });
    expect(parseVoiceTransaction('اشتريت من كارفور بمية جنيه', options)).toMatchObject({
      type: 'expense',
      amount: 100,
      category: 'Groceries',
    });
    expect(parseVoiceTransaction('صرفت واحد ونص جنيه من الكاش', options)).toMatchObject({
      type: 'expense',
      amount: 1.5,
      from_account_id: 'cash',
    });
    expect(parseVoiceTransaction('دفعت ربع مية جنيه', options)).toMatchObject({
      type: 'expense',
      amount: 25,
    });
  });

  test('للتوفير is the savings account', () => {
    const r = parseVoiceTransaction('حولت ألف من الكاش للتوفير', options);
    expect(r).toMatchObject({
      type: 'transfer',
      amount: 1000,
      from_account_id: 'cash',
      to_account_id: 'save',
    });
  });

  test('من الكاش لل Savings keeps cash as the source', () => {
    const r = parseVoiceTransaction('حولت 1000 من الكاش لل Savings', options);
    expect(r).toMatchObject({
      type: 'transfer',
      amount: 1000,
      from_account_id: 'cash',
      to_account_id: 'save',
    });
  });

  test('English recognition of Egyptian Arabic still finds the spend', () => {
    const r = parseVoiceTransaction('saraft metein geneh men cash', options);
    expect(r).toMatchObject({
      type: 'expense',
      amount: 200,
      from_account_id: 'cash',
    });
  });

  test('نقدي is the cash wallet', () => {
    const r = parseVoiceTransaction('صرفت 80 من نقدي على الأكل', {
      ...options,
      debitAccounts: [{ id: 'cash', name: 'نقدي', bank_name: '', account_type: 'cash' }] as any,
    });
    expect(r).toMatchObject({ amount: 80, from_account_id: 'cash', category: 'Food & Dining' });
  });

  test('yesterday is stored as the previous day', () => {
    const r = parseVoiceTransaction('spent 30 on coffee yesterday', options);
    expect(r.date).toBe('2026-12-15');
  });

  test('no amount leaves the entry unsaved until the person fills it', () => {
    const r = parseVoiceTransaction('bought groceries', options);
    expect(r.amount).toBeNull();
    expect(r.heard).toBe('bought groceries');
  });
});

describe('speech language choice', () => {
  test('English and Egyptian Arabic locales do not follow the app language', () => {
    expect(speechLocale('en')).toBe('en-US');
    expect(speechLocale('ar')).toBe('ar-EG');
  });

  test('Both is the default whenever one recording can be heard in both languages', () => {
    expect(defaultSpeechChoice(true)).toBe('both');
  });

  test('the transcript that makes a transaction wins', () => {
    const heard = pickHeardTranscript(
      ['spent groceries', 'صرفت متين جنيه على الأكل من الكاش'],
      options
    );
    expect(heard).toContain('متين');
  });

  test('an English transcript still wins when it is the usable one', () => {
    const heard = pickHeardTranscript(
      ['كلام مش مفهوم', 'spent 250 on groceries from cash'],
      options
    );
    expect(heard).toContain('250');
  });

  test('a full Arabic spend beats a short English mishear of the same clip', () => {
    const heard = pickHeardTranscript(
      ['spent 50', 'صرفت متين جنيه على الأكل من الكاش'],
      options
    );
    expect(heard).toContain('متين');
  });
});
