import { freshServices } from '@/test-utils/db';
import { restoreClock, setToday } from '@/test-utils/clock';

type Services = Awaited<ReturnType<typeof freshServices>>;
let s: Services;
let bank: string;

beforeEach(async () => {
  setToday('2026-12-16T10:00:00');
  s = await freshServices();
  bank = await s.finance.createDebitAccount({
    name: 'Main',
    bank_name: 'NBE',
    account_type: 'checking',
    currency_code: 'EGP',
    initial_balance: 1000,
  });
});
afterEach(restoreClock);

const balance = async (id = bank) => (await s.finance.getDebitAccounts()).find((a) => a.id === id)!.current_balance;
const card = async (id: string) => (await s.finance.getCreditCardsComputed()).find((c) => c.id === id)!;
const expense = (amount: number, over: Record<string, unknown> = {}) =>
  s.finance.recordTransaction({
    title: 'Groceries',
    type: 'expense',
    amount,
    currency_code: 'EGP',
    category: 'Groceries',
    from_account_type: 'debit',
    from_account_id: bank,
    ...over,
  });
const newCard = () =>
  s.finance.createCreditCard({
    name: 'CIB Visa',
    bank_name: 'CIB',
    last_four: '1234',
    credit_limit: 10000,
    statement_day: 25,
    due_day: 10,
    currency_code: 'EGP',
    current_statement_balance: 0,
    unbilled_balance: 0,
  });

describe('everyday entries and balances', () => {
  test('expense, income and transfer move the right balances', async () => {
    const savings = await s.finance.createDebitAccount({
      name: 'Savings', bank_name: 'CIB', account_type: 'checking', currency_code: 'EGP', initial_balance: 0,
    });
    await expense(200);
    await s.finance.recordTransaction({
      title: 'Salary', type: 'income', amount: 5000, currency_code: 'EGP', category: 'Salary',
      to_account_type: 'debit', to_account_id: bank,
    });
    await s.finance.recordTransaction({
      title: 'Move', type: 'transfer', amount: 300, currency_code: 'EGP', category: 'Transfer',
      from_account_type: 'debit', from_account_id: bank, to_account_type: 'debit', to_account_id: savings,
    });
    expect(await balance()).toBe(1000 - 200 + 5000 - 300);
    expect(await balance(savings)).toBe(300);
  });

  test('card purchase adds to the card, not the bank', async () => {
    const cc = await newCard();
    await expense(150, { from_account_type: 'credit_card', from_account_id: cc });
    expect(await balance()).toBe(1000);
    expect((await card(cc)).unbilled_balance).toBe(150);
    expect((await card(cc)).available_limit).toBe(9850);
  });

  test('editing the amount applies only the difference', async () => {
    const id = await expense(200);
    await s.finance.updateTransaction(id, { title: 'Groceries', amount: 260, category: 'Groceries', date: '2026-12-16' });
    expect(await balance()).toBe(740);
  });

  test('moving an entry to another account fixes both balances', async () => {
    const other = await s.finance.createDebitAccount({
      name: 'Cash', bank_name: '', account_type: 'cash', currency_code: 'EGP', initial_balance: 100,
    });
    const id = await expense(50);
    await s.finance.updateTransaction(id, {
      title: 'Groceries', amount: 50, category: 'Groceries', date: '2026-12-16',
      from_account_type: 'debit', from_account_id: other,
    });
    expect(await balance()).toBe(1000);
    expect(await balance(other)).toBe(50);
  });

  test('moving a card purchase onto the bank clears the card', async () => {
    const cc = await newCard();
    const id = await expense(80, { from_account_type: 'credit_card', from_account_id: cc });
    await s.finance.updateTransaction(id, {
      title: 'Groceries', amount: 80, category: 'Groceries', date: '2026-12-16',
      from_account_type: 'debit', from_account_id: bank,
    });
    expect((await card(cc)).unbilled_balance).toBe(0);
    expect(await balance()).toBe(920);
  });

  test('a transfer cannot be edited to go to the same account', async () => {
    const savings = await s.finance.createDebitAccount({
      name: 'Savings', bank_name: '', account_type: 'checking', currency_code: 'EGP', initial_balance: 0,
    });
    const id = await s.finance.recordTransaction({
      title: 'Move', type: 'transfer', amount: 10, currency_code: 'EGP', category: 'Transfer',
      from_account_type: 'debit', from_account_id: bank, to_account_type: 'debit', to_account_id: savings,
    });
    await expect(
      s.finance.updateTransaction(id, {
        title: 'Move', amount: 10, category: 'Transfer', date: '2026-12-16', to_account_id: bank,
      })
    ).rejects.toThrow();
    expect(await balance()).toBe(990);
  });
});

describe('delete and undo', () => {
  test.each(['expense', 'income', 'transfer'] as const)('deleting a(n) %s reverses it and Undo puts it back', async (type) => {
    const savings = await s.finance.createDebitAccount({
      name: 'Savings', bank_name: '', account_type: 'checking', currency_code: 'EGP', initial_balance: 500,
    });
    const id = await s.finance.recordTransaction({
      title: 'Entry', type, amount: 120, currency_code: 'EGP', category: 'Other',
      from_account_type: type === 'income' ? null : 'debit',
      from_account_id: type === 'income' ? null : bank,
      to_account_type: type === 'expense' ? null : 'debit',
      to_account_id: type === 'expense' ? null : type === 'income' ? bank : savings,
    });
    const after = [await balance(), await balance(savings)];

    await s.finance.deleteTransaction(id);
    expect([await balance(), await balance(savings)]).toEqual([1000, 500]);
    expect((await s.finance.getAllTransactions()).map((t) => t.id)).not.toContain(id);

    await s.finance.restoreTransaction(id);
    expect([await balance(), await balance(savings)]).toEqual(after);
    expect((await s.finance.getAllTransactions()).map((t) => t.id)).toContain(id);
  });

  test('deleting twice or restoring twice changes nothing more', async () => {
    const id = await expense(100);
    await s.finance.deleteTransaction(id);
    await s.finance.deleteTransaction(id);
    expect(await balance()).toBe(1000);
    await s.finance.restoreTransaction(id);
    await s.finance.restoreTransaction(id);
    expect(await balance()).toBe(900);
  });

  test('card purchase delete and Undo restore the card exactly', async () => {
    const cc = await newCard();
    const id = await expense(150, { from_account_type: 'credit_card', from_account_id: cc });
    await s.finance.deleteTransaction(id);
    expect((await card(cc)).unbilled_balance).toBe(0);
    await s.finance.restoreTransaction(id);
    expect((await card(cc)).unbilled_balance).toBe(150);
  });

  test('a card bill payment can be undone by deleting the History entry', async () => {
    const cc = await s.finance.createCreditCard({
      name: 'CIB Visa', bank_name: 'CIB', last_four: '1234', credit_limit: 10000, statement_day: 25, due_day: 10,
      currency_code: 'EGP', current_statement_balance: 400, unbilled_balance: 0,
    });
    await s.finance.payCreditCardStatement({ credit_card_id: cc, from_debit_account_id: bank, amount: 400 });
    expect(await balance()).toBe(600);
    const payment = (await s.finance.getAllTransactions()).find((t) => t.type === 'cc_payment')!;

    await s.finance.deleteTransaction(payment.id);
    expect((await s.finance.getAllTransactions()).some((t) => t.id === payment.id)).toBe(false);
    expect(await balance()).toBe(1000);
    expect((await card(cc)).current_statement_balance).toBe(400);
    expect(s.finance.isLockedEntry('cc_payment')).toBe(true);
    expect(s.finance.canDeleteEntry('cc_payment')).toBe(true);
    expect(s.finance.isLockedEntry('expense')).toBe(false);
  });

  test('a card bill payment amount cannot be edited out of step with the bank', async () => {
    const cc = await s.finance.createCreditCard({
      name: 'CIB Visa', bank_name: 'CIB', last_four: '1234', credit_limit: 10000, statement_day: 25, due_day: 10,
      currency_code: 'EGP', current_statement_balance: 400, unbilled_balance: 0,
    });
    await s.finance.payCreditCardStatement({ credit_card_id: cc, from_debit_account_id: bank, amount: 400 });
    const payment = (await s.finance.getAllTransactions()).find((t) => t.type === 'cc_payment')!;
    await expect(
      s.finance.updateTransaction(payment.id, { title: payment.title, amount: 50, category: payment.category, date: payment.date })
    ).rejects.toThrow(/can’t be changed/);
    // Renaming is still fine, and the recorded amount still matches what left the bank.
    await s.finance.updateTransaction(payment.id, { title: 'Visa bill', amount: 400, category: payment.category, date: payment.date });
    const now = (await s.finance.getAllTransactions()).find((t) => t.id === payment.id)!;
    expect(now.title).toBe('Visa bill');
    expect(1000 - (await balance())).toBe(now.amount);
  });
});

describe('regular bills', () => {
  const rent = () =>
    s.finance.createRecurringBill({
      title: 'Rent', category: 'Bills & Utilities', amount: 300, currency_code: 'EGP', day_of_month: 20,
      default_payment_source_type: 'debit', default_payment_source_id: bank,
    });
  const bill = async (id: string) => (await s.finance.getRecurringBills()).find((b) => b.id === id);

  test('first due date is this month when the day is still ahead', async () => {
    expect((await bill(await rent()))!.next_due_date).toBe('2026-12-20');
    expect(s.finance.firstBillDueDate(5)).toBe('2027-01-05');
  });

  test('paying records the expense and moves the bill to next month; Undo reverses both', async () => {
    const id = await rent();
    const paid = await s.finance.payRecurringBill({ bill_id: id, amount: 320, source_type: 'debit', source_id: bank });
    expect(await balance()).toBe(680);
    expect((await bill(id))!.next_due_date).toBe('2027-01-20');

    await s.finance.undoRecurringBillPayment({ bill_id: id, ...paid });
    expect(await balance()).toBe(1000);
    expect((await bill(id))!.next_due_date).toBe('2026-12-20');
    expect(await s.finance.getAllTransactions()).toHaveLength(0);
  });

  test('paying zero is refused', async () => {
    const id = await rent();
    await expect(s.finance.payRecurringBill({ bill_id: id, amount: 0, source_type: 'debit', source_id: bank })).rejects.toThrow();
    expect(await balance()).toBe(1000);
  });

  test('skip and Undo skip', async () => {
    const id = await rent();
    const previous = await s.finance.skipRecurringBill(id);
    expect((await bill(id))!.next_due_date).toBe('2027-01-20');
    await s.finance.setRecurringBillDueDate(id, previous!);
    expect((await bill(id))!.next_due_date).toBe('2026-12-20');
  });

  test('a bill on the 31st keeps its day after a short month', async () => {
    const id = await s.finance.createRecurringBill({
      title: 'Internet', category: 'Bills & Utilities', amount: 50, currency_code: 'EGP', day_of_month: 31,
      next_due_date: '2027-01-31', default_payment_source_type: 'debit', default_payment_source_id: bank,
    });
    await s.finance.skipRecurringBill(id);
    expect((await bill(id))!.next_due_date).toBe('2027-02-28');
    await s.finance.skipRecurringBill(id);
    expect((await bill(id))!.next_due_date).toBe('2027-03-31');
  });

  test('delete and restore', async () => {
    const id = await rent();
    await s.finance.deleteRecurringBill(id);
    expect(await bill(id)).toBeUndefined();
    await s.finance.restoreRecurringBill(id);
    expect(await bill(id)).toBeDefined();
  });
});

describe('salary received and Undo', () => {
  test('marking received remembers the payday; Undo puts back the earlier record', async () => {
    const inc = await s.finance.createRecurringIncome({
      title: 'Salary', source_category: 'salary', amount: 5000, currency_code: 'EGP', day_of_month: 28,
      target_debit_account_id: bank,
    });
    const first = await s.finance.markRecurringIncomeReceived(inc, '2026-11-26');
    expect(first).toBeNull();
    const previous = await s.finance.markRecurringIncomeReceived(inc, '2026-12-28');
    expect(previous).toBe('2026-11-26');

    await s.finance.setRecurringIncomeReceived(inc, previous);
    const upcoming = await s.finance.getUpcomingObligations(45);
    expect(upcoming.some((o) => o.recurring_income_id === inc && o.due_date === '2026-12-28')).toBe(true);
  });
});

describe('"Left to spend" on Home', () => {
  test('income minus bills due minus spending this month', async () => {
    await s.finance.createRecurringIncome({
      title: 'Salary', source_category: 'salary', amount: 5000, currency_code: 'EGP', day_of_month: 28,
      target_debit_account_id: bank,
    });
    const rentId = await s.finance.createRecurringBill({
      title: 'Rent', category: 'Bills & Utilities', amount: 1500, currency_code: 'EGP', day_of_month: 20,
      default_payment_source_type: 'debit', default_payment_source_id: bank,
    });
    await expense(400);
    await expense(999, { date: '2026-11-30' }); // last month: does not count

    let m = await s.finance.getDashboardMetrics();
    expect(m.monthly_expected_income_base).toBe(5000);
    expect(m.monthly_obligations_due_base).toBe(1500);
    expect(m.monthly_daily_expenses_base).toBe(400);
    expect(m.safe_to_spend_base).toBe(5000 - 1500 - 400);

    // Paying the bill moves it from "due" to "spent"; the total left stays the same.
    await s.finance.payRecurringBill({ bill_id: rentId, amount: 1500, source_type: 'debit', source_id: bank });
    m = await s.finance.getDashboardMetrics();
    expect(m.monthly_obligations_due_base).toBe(0);
    expect(m.monthly_daily_expenses_base).toBe(1900);
    expect(m.safe_to_spend_base).toBe(5000 - 1500 - 400);
  });

  test('deleted entries do not count', async () => {
    const id = await expense(400);
    await s.finance.deleteTransaction(id);
    expect((await s.finance.getDashboardMetrics()).monthly_daily_expenses_base).toBe(0);
  });
});

describe('category budgets', () => {
  test('spend per category counts only this month and only expenses', async () => {
    await expense(120);
    await expense(30, { category: 'Food & Dining' });
    await expense(500, { date: '2026-11-02' });
    const spend = await s.finance.getCategorySpend('2026-12');
    expect(spend).toEqual({ Groceries: 120, 'Food & Dining': 30 });
  });
});

describe('savings goals', () => {
  const makeGoal = () =>
    s.goals.createSavingsGoal({
      name: 'Emergency fund', target_amount: 6000, currency_code: 'EGP', target_date: '2027-11-30', icon: 'shield',
      already_saved: 1200,
    });
  const goal = async (id: string) => (await s.goals.getSavingsGoals()).find((g) => g.id === id);

  test('add, take out and Undo', async () => {
    const id = await makeGoal();
    const c = await s.goals.addGoalContribution(id, 400);
    expect((await goal(id))!.saved).toBe(1600);
    await s.goals.deleteGoalContribution(c);
    expect((await goal(id))!.saved).toBe(1200);
    await s.goals.restoreGoalContribution(c);
    expect((await goal(id))!.saved).toBe(1600);
  });

  test('cannot take out more than saved', async () => {
    const id = await makeGoal();
    await expect(s.goals.addGoalContribution(id, -5000)).rejects.toThrow('more_than_saved');
    await s.goals.addGoalContribution(id, -1200);
    expect((await goal(id))!.saved).toBe(0);
  });

  test('deleting a goal and Undo brings back exactly the history it had', async () => {
    const id = await makeGoal();
    const removedEarlier = await s.goals.addGoalContribution(id, 300);
    await s.goals.deleteGoalContribution(removedEarlier); // the person removed this line before
    await s.goals.addGoalContribution(id, 100);

    setToday('2026-12-16T10:00:02'); // the goal is deleted later than that removal
    await s.goals.deleteSavingsGoal(id);
    expect(await goal(id)).toBeUndefined();

    setToday('2026-12-16T10:00:05'); // Undo happens a moment later
    await s.goals.restoreSavingsGoal(id);
    expect((await goal(id))!.saved).toBe(1300); // 1200 starting + 100, not the removed 300
  });
});

describe('feature gaps', () => {
  test('buying a holding takes money out of the chosen account', async () => {
    const id = await s.finance.createInvestment({
      name: 'Gold bar',
      asset_type: 'gold',
      currency_code: 'EGP',
      principal_cost: 200,
      current_valuation: 200,
      metadata: { karat: '24K', weight_grams: 1 },
      deduct_from_debit_account_id: bank,
    });
    expect(await balance()).toBe(800);
    expect((await s.finance.getInvestmentsComputed()).some((i) => i.id === id)).toBe(true);
  });

  test('selling a holding puts the money back and removes it', async () => {
    const id = await s.finance.createInvestment({
      name: 'Fund',
      asset_type: 'stock_fund',
      currency_code: 'EGP',
      principal_cost: 150,
      current_valuation: 180,
      metadata: {},
      deduct_from_debit_account_id: bank,
    });
    await s.finance.sellInvestment({ investment_id: id, amount: 180, target_debit_account_id: bank });
    expect(await balance()).toBe(1030);
    expect(await s.finance.getInvestmentsComputed()).toHaveLength(0);
  });

  test('a plan can start earlier with months already paid, without taking cash', async () => {
    await s.finance.createInstallmentPlan({
      title: 'Phone',
      merchant_or_lender: 'Store',
      source_type: 'standalone',
      currency_code: 'EGP',
      purchase_price: 1200,
      down_payment: 0,
      admin_fees: 0,
      total_interest: 0,
      cashback_discount: 0,
      tenure_months: 12,
      start_date: '2026-09-10',
      day_of_month_due: 10,
      default_payment_source_type: 'debit',
      default_payment_source_id: bank,
      already_paid_months: 3,
    });
    const plan = (await s.finance.getInstallmentPlansWithSchedules())[0];
    expect(plan.paid_count).toBe(3);
    expect(plan.remaining_count).toBe(9);
    expect(await balance()).toBe(1000);
  });

  test('a transfer between two currencies converts the amount that arrives', async () => {
    const usd = await s.finance.createDebitAccount({
      name: 'Dollars', bank_name: 'CIB', account_type: 'checking', currency_code: 'USD', initial_balance: 100,
    });
    await s.finance.recordTransaction({
      title: 'Move', type: 'transfer', amount: 10, currency_code: 'USD', category: 'Transfer',
      from_account_type: 'debit', from_account_id: usd, to_account_type: 'debit', to_account_id: bank,
    });
    expect(await balance(usd)).toBe(90);
    expect(await balance()).toBe(1000 + 10 * 49.5);
  });

  test('card bill closes on the statement day and stays late after the due day', async () => {
    const cc = await s.finance.createCreditCard({
      name: 'CIB Visa', bank_name: 'CIB', last_four: '1234', credit_limit: 10000,
      statement_day: 15, due_day: 10, currency_code: 'EGP',
      current_statement_balance: 0, unbilled_balance: 0,
    });
    await s.finance.recordTransaction({
      title: 'Shop', type: 'expense', amount: 250, currency_code: 'EGP', category: 'Other',
      from_account_type: 'credit_card', from_account_id: cc,
    });
    setToday('2026-12-16T10:00:00');
    await s.finance.closeDueCreditCardStatements();
    const card = await s.finance.getCreditCardsComputed();
    expect(card[0].current_statement_balance).toBe(250);
    expect(card[0].unbilled_balance).toBe(0);

    setToday('2027-01-12T10:00:00');
    const due = (await s.finance.getCreditCardsComputed())[0];
    expect(due.next_due_date < '2027-01-12').toBe(true);
    const upcoming = await s.finance.getUpcomingObligations(45);
    const bill = upcoming.find((o) => o.kind === 'cc_statement');
    expect(bill).toBeTruthy();
    expect(bill!.days_until_due).toBeLessThan(0);
  });

  test('certificate payouts after the last period stay off the board once collected', async () => {
    const id = await s.finance.createInvestment({
      name: 'NBE CD',
      asset_type: 'cd_tbill',
      currency_code: 'EGP',
      principal_cost: 10000,
      current_valuation: 10000,
      metadata: {
        payout_frequency: 'monthly',
        start_date: '2025-12-01',
        maturity_date: '2026-12-01',
        expected_monthly_yield: 200,
        linked_debit_account_id: bank,
        last_collected_payout_date: '2026-12-01',
      },
    });
    const upcoming = await s.finance.getUpcomingObligations(45);
    expect(upcoming.some((o) => o.investment_id === id && o.id.startsWith('cd-yield-'))).toBe(false);
  });

  test('18K gold is valued from the 24K price', async () => {
    await s.finance.createInvestment({
      name: 'Ring',
      asset_type: 'gold',
      currency_code: 'EGP',
      principal_cost: 1000,
      current_valuation: 1000,
      metadata: { karat: '18K', weight_grams: 10 },
    });
    await s.finance.updateGoldAndMarketPrices({ gold_24k_price_base: 4000, gold_21k_price_base: 3500 });
    const gold = (await s.finance.getInvestmentsComputed())[0];
    expect(gold.current_valuation).toBe(30000);
  });

  test('main currency can change after setup', async () => {
    await s.finance.setBaseCurrency('USD');
    expect((await s.finance.getAppSettings()).base_currency).toBe('USD');
  });
});

describe('card balance split for installments', () => {
  test('the full amount can mark part as installment without counting it twice', async () => {
    const cc = await s.finance.createCreditCard({
      name: 'CIB Visa',
      bank_name: 'CIB',
      last_four: '1234',
      credit_limit: 100000,
      statement_day: 25,
      due_day: 10,
      currency_code: 'EGP',
      current_statement_balance: 0,
      unbilled_balance: 45000,
      already_on_installment: 38000,
    });
    const card = await s.finance.getCreditCardsComputed().then((rows) => rows.find((c) => c.id === cc)!);
    expect(card.unbilled_balance).toBe(7000);
    expect(card.current_statement_balance).toBe(0);
    expect(card.installment_balance).toBe(38000);
    expect(card.locked_installment_principal).toBe(38000);
    expect(card.total_utilized).toBe(45000);
    expect(card.available_limit).toBe(55000);
  });

  test('the installment part comes out of new purchases, then the current bill', async () => {
    const split = s.finance.splitCardOutstanding(10000, 35000, 38000);
    expect(split).toEqual({
      current_statement_balance: 7000,
      unbilled_balance: 0,
      installment_marked: 38000,
    });
  });

  test('an installment part larger than the card amount is refused', async () => {
    await expect(
      s.finance.createCreditCard({
        name: 'CIB Visa',
        bank_name: 'CIB',
        last_four: '1234',
        credit_limit: 100000,
        statement_day: 25,
        due_day: 10,
        currency_code: 'EGP',
        current_statement_balance: 1000,
        unbilled_balance: 2000,
        already_on_installment: 4000,
      })
    ).rejects.toThrow(/installment part/);
  });

  test('a later card plan takes over the marked installment amount', async () => {
    const cc = await s.finance.createCreditCard({
      name: 'CIB Visa',
      bank_name: 'CIB',
      last_four: '1234',
      credit_limit: 100000,
      statement_day: 25,
      due_day: 10,
      currency_code: 'EGP',
      current_statement_balance: 5000,
      unbilled_balance: 40000,
      already_on_installment: 38000,
    });
    await s.finance.createInstallmentPlan({
      title: 'Laptop',
      merchant_or_lender: 'Store',
      source_type: 'credit_card',
      credit_card_id: cc,
      currency_code: 'EGP',
      purchase_price: 38000,
      down_payment: 0,
      admin_fees: 0,
      total_interest: 0,
      cashback_discount: 0,
      tenure_months: 10,
      start_date: '2026-12-16',
      day_of_month_due: 10,
      default_payment_source_type: 'debit',
      default_payment_source_id: bank,
    });
    const card = (await s.finance.getCreditCardsComputed()).find((c) => c.id === cc)!;
    expect(card.installment_balance).toBe(0);
    expect(card.unbilled_balance).toBe(2000);
    expect(card.current_statement_balance).toBe(5000);
    expect(card.locked_installment_principal).toBe(38000);
    expect(card.total_utilized).toBe(45000);
    expect(card.available_limit).toBe(55000);
  });

  test('saving the card again keeps the split and does not hold the installment twice', async () => {
    const cc = await s.finance.createCreditCard({
      name: 'CIB Visa',
      bank_name: 'CIB',
      last_four: '1234',
      credit_limit: 100000,
      statement_day: 25,
      due_day: 10,
      currency_code: 'EGP',
      current_statement_balance: 0,
      unbilled_balance: 45000,
      already_on_installment: 38000,
    });
    await s.finance.createInstallmentPlan({
      title: 'Laptop',
      merchant_or_lender: 'Store',
      source_type: 'credit_card',
      credit_card_id: cc,
      currency_code: 'EGP',
      purchase_price: 38000,
      down_payment: 0,
      admin_fees: 0,
      total_interest: 0,
      cashback_discount: 0,
      tenure_months: 10,
      start_date: '2026-12-16',
      day_of_month_due: 10,
      default_payment_source_type: 'debit',
      default_payment_source_id: bank,
    });
    const before = (await s.finance.getCreditCardsComputed()).find((c) => c.id === cc)!;
    // Edit form shows the full amount again: ordinary spending plus what plans hold.
    await s.finance.updateCreditCard(cc, {
      name: before.name,
      bank_name: before.bank_name,
      last_four: before.last_four,
      credit_limit: before.credit_limit,
      statement_day: before.statement_day,
      due_day: before.due_day,
      current_statement_balance: before.current_statement_balance,
      unbilled_balance: before.unbilled_balance + before.locked_installment_principal,
      already_on_installment: before.locked_installment_principal,
    });
    const after = (await s.finance.getCreditCardsComputed()).find((c) => c.id === cc)!;
    expect(after.unbilled_balance).toBe(7000);
    expect(after.installment_balance).toBe(0);
    expect(after.locked_installment_principal).toBe(38000);
    expect(after.total_utilized).toBe(45000);
    expect(after.available_limit).toBe(55000);
  });
});

describe('plan interest and fee rates', () => {
  test('a yearly interest rate and a fee rate set the monthly amount', () => {
    const charges = s.finance.planChargesFromRates({
      principal: 12000,
      months: 12,
      interest_rate_annual: 12,
      fee_rate: 2,
    });
    expect(charges.total_interest).toBe(1440);
    expect(charges.admin_fees).toBe(240);
    // Fee lands on month 1; later months are principal + interest only.
    expect(charges.monthly_installment).toBe(1120);
    expect(charges.first_month_installment).toBe(1360);
  });

  test('a new plan uses the entered rates for each month and for early payoff', async () => {
    await s.finance.createInstallmentPlan({
      title: 'Phone',
      merchant_or_lender: 'Store',
      source_type: 'microfinance',
      currency_code: 'EGP',
      purchase_price: 12000,
      down_payment: 0,
      admin_fees: 0,
      total_interest: 0,
      interest_rate_annual: 12,
      fee_rate: 2,
      cashback_discount: 0,
      tenure_months: 12,
      start_date: '2026-12-16',
      day_of_month_due: 10,
      default_payment_source_type: 'debit',
      default_payment_source_id: bank,
    });
    const plan = (await s.finance.getInstallmentPlansWithSchedules())[0];
    expect(plan.interest_rate_annual).toBe(12);
    expect(plan.fee_rate).toBe(2);
    expect(plan.total_interest).toBe(1440);
    expect(plan.admin_fees).toBe(240);
    expect(plan.schedules[0].total_amount).toBe(1000 + 120 + 240);
    expect(plan.schedules[1].total_amount).toBe(1000 + 120);
    expect(plan.remaining_interest).toBe(1440);
    expect(plan.remaining_fees).toBe(240);

    const payoff = await s.finance.settleInstallmentPlanEarly({
      plan_id: plan.id,
      interest_rebate_percent: 0,
      early_penalty_fee: 0,
      payment_source_type: 'debit',
      payment_source_id: bank,
    });
    expect(payoff).toBe(12000 + 1440 + 240);
  });

  test('editing the rates updates the monthly amount and what early payoff would charge', async () => {
    const id = await s.finance.createInstallmentPlan({
      title: 'Laptop',
      merchant_or_lender: 'Store',
      source_type: 'credit_card',
      currency_code: 'EGP',
      purchase_price: 12000,
      down_payment: 0,
      admin_fees: 0,
      total_interest: 0,
      interest_rate_annual: 0,
      fee_rate: 0,
      cashback_discount: 0,
      tenure_months: 12,
      start_date: '2026-12-16',
      day_of_month_due: 10,
      default_payment_source_type: 'debit',
      default_payment_source_id: bank,
    });
    await s.finance.updateInstallmentPlan(id, {
      title: 'Laptop',
      merchant_or_lender: 'Store',
      day_of_month_due: 10,
      default_payment_source_type: 'debit',
      default_payment_source_id: bank,
      interest_rate_annual: 12,
      fee_rate: 0,
    });
    const plan = (await s.finance.getInstallmentPlansWithSchedules())[0];
    expect(plan.monthly_installment).toBe(1120);
    expect(plan.remaining_interest).toBe(1440);
    expect(plan.remaining_total).toBe(13440);
  });
});

describe('deep test findings F1–F7', () => {
  test('F1: unbilled card spend is not closed before the statement day', async () => {
    const cc = await s.finance.createCreditCard({
      name: 'CIB Visa',
      bank_name: 'CIB',
      last_four: '9999',
      credit_limit: 10000,
      statement_day: 25,
      due_day: 10,
      currency_code: 'EGP',
      current_statement_balance: 0,
      unbilled_balance: 300,
    });
    setToday('2026-12-16T10:00:00');
    await s.finance.closeDueCreditCardStatements();
    const before = await card(cc);
    expect(before.unbilled_balance).toBe(300);
    expect(before.current_statement_balance).toBe(0);

    setToday('2026-12-25T10:00:00');
    await s.finance.closeDueCreditCardStatements();
    const after = await card(cc);
    expect(after.unbilled_balance).toBe(0);
    expect(after.current_statement_balance).toBe(300);
  });

  test('F2: preparing a bill does not pull in a far-future installment', async () => {
    const cc = await s.finance.createCreditCard({
      name: 'CIB Visa',
      bank_name: 'CIB',
      last_four: '8888',
      credit_limit: 50000,
      statement_day: 25,
      due_day: 10,
      currency_code: 'EGP',
      current_statement_balance: 0,
      unbilled_balance: 500,
    });
    await s.finance.createInstallmentPlan({
      title: 'TV',
      merchant_or_lender: 'Store',
      source_type: 'credit_card',
      credit_card_id: cc,
      currency_code: 'EGP',
      purchase_price: 6000,
      down_payment: 0,
      admin_fees: 0,
      total_interest: 0,
      cashback_discount: 0,
      tenure_months: 6,
      start_date: '2027-06-01',
      day_of_month_due: 10,
      default_payment_source_type: 'debit',
      default_payment_source_id: bank,
    });
    await s.finance.closeCreditCardStatementCycle(cc);
    const plan = (await s.finance.getInstallmentPlansWithSchedules())[0];
    expect(plan.schedules.every((slice) => slice.status === 'upcoming')).toBe(true);
    const closed = await card(cc);
    expect(closed.unbilled_balance).toBe(0);
    expect(closed.current_statement_balance).toBe(500);
  });

  test('F3: selling part of a holding leaves the rest', async () => {
    const id = await s.finance.createInvestment({
      name: 'Gold bar',
      asset_type: 'gold',
      currency_code: 'EGP',
      principal_cost: 10000,
      current_valuation: 12000,
      metadata: { karat: '24K', weight_grams: 4 },
    });
    await s.finance.sellInvestment({ investment_id: id, amount: 3000, target_debit_account_id: bank });
    expect(await balance()).toBe(4000);
    const left = (await s.finance.getInvestmentsComputed()).find((i) => i.id === id)!;
    expect(left.current_valuation).toBe(9000);
    expect(left.principal_cost).toBe(7500);
  });

  test('F4: card payment is capped at statement plus unbilled', async () => {
    const rich = await s.finance.createDebitAccount({
      name: 'Rich',
      bank_name: 'NBE',
      account_type: 'checking',
      currency_code: 'EGP',
      initial_balance: 20000,
    });
    const cc = await s.finance.createCreditCard({
      name: 'CIB Visa',
      bank_name: 'CIB',
      last_four: '7777',
      credit_limit: 10000,
      statement_day: 25,
      due_day: 10,
      currency_code: 'EGP',
      current_statement_balance: 1000,
      unbilled_balance: 200,
    });
    await s.finance.payCreditCardStatement({
      credit_card_id: cc,
      from_debit_account_id: rich,
      amount: 5000,
    });
    expect(await balance(rich)).toBe(18800);
    const paid = await card(cc);
    expect(paid.current_statement_balance).toBe(0);
    expect(paid.unbilled_balance).toBe(0);
  });

  test('F5: 100% interest rebate still charges remaining admin fees', async () => {
    await s.finance.createInstallmentPlan({
      title: 'Phone',
      merchant_or_lender: 'Store',
      source_type: 'microfinance',
      currency_code: 'EGP',
      purchase_price: 12000,
      down_payment: 0,
      admin_fees: 0,
      total_interest: 0,
      interest_rate_annual: 12,
      fee_rate: 2,
      cashback_discount: 0,
      tenure_months: 12,
      start_date: '2026-12-16',
      day_of_month_due: 10,
      default_payment_source_type: 'debit',
      default_payment_source_id: bank,
    });
    const plan = (await s.finance.getInstallmentPlansWithSchedules())[0];
    const payoff = await s.finance.settleInstallmentPlanEarly({
      plan_id: plan.id,
      interest_rebate_percent: 100,
      early_penalty_fee: 0,
      payment_source_type: 'debit',
      payment_source_id: bank,
    });
    expect(payoff).toBe(12240);
  });

  test('F6: slice principals sum to the plan principal', async () => {
    await s.finance.createInstallmentPlan({
      title: 'Gadget',
      merchant_or_lender: 'Store',
      source_type: 'standalone',
      currency_code: 'EGP',
      purchase_price: 10000,
      down_payment: 0,
      admin_fees: 0,
      total_interest: 0,
      cashback_discount: 0,
      tenure_months: 3,
      start_date: '2026-12-16',
      day_of_month_due: 10,
      default_payment_source_type: 'debit',
      default_payment_source_id: bank,
    });
    const plan = (await s.finance.getInstallmentPlansWithSchedules())[0];
    const principalSum = plan.schedules.reduce((sum, slice) => sum + slice.principal_amount, 0);
    expect(Number(principalSum.toFixed(2))).toBe(10000);
  });

  test('F7: rate preview matches fee-on-first-month schedule', () => {
    const charges = s.finance.planChargesFromRates({
      principal: 12000,
      months: 12,
      interest_rate_annual: 12,
      fee_rate: 2,
    });
    expect(charges.first_month_installment).toBe(1360);
    expect(charges.monthly_installment).toBe(1120);
  });

  test('F8: same-currency transfer ignores a lower to_amount', async () => {
    const savings = await s.finance.createDebitAccount({
      name: 'Savings',
      bank_name: 'CIB',
      account_type: 'checking',
      currency_code: 'EGP',
      initial_balance: 0,
    });
    await s.finance.recordTransaction({
      title: 'Move',
      type: 'transfer',
      amount: 300,
      to_amount: 100,
      currency_code: 'EGP',
      category: 'Transfer',
      from_account_type: 'debit',
      from_account_id: bank,
      to_account_type: 'debit',
      to_account_id: savings,
    });
    expect(await balance()).toBe(700);
    expect(await balance(savings)).toBe(300);
  });
});

describe('remaining money gaps', () => {
  test('a certificate payout is remembered, and a missed payout stays overdue', async () => {
    const id = await s.finance.createInvestment({
      name: 'NBE CD',
      asset_type: 'cd_tbill',
      currency_code: 'EGP',
      principal_cost: 10000,
      current_valuation: 10000,
      metadata: {
        payout_frequency: 'monthly',
        start_date: '2026-10-16',
        maturity_date: '2027-10-16',
        expected_monthly_yield: 200,
        linked_debit_account_id: bank,
      },
    });

    let upcoming = await s.finance.getUpcomingObligations(45);
    const missed = upcoming.find((o) => o.investment_id === id && o.id.startsWith('cd-yield-'));
    expect(missed).toBeTruthy();
    expect(missed!.due_date).toBe('2026-11-16');
    expect(missed!.days_until_due).toBeLessThan(0);

    await s.finance.collectInvestmentYield({
      investment_id: id,
      amount: 200,
      target_debit_account_id: bank,
      payout_date: '2026-11-16',
    });
    expect(await balance()).toBe(1200);

    await expect(
      s.finance.collectInvestmentYield({
        investment_id: id,
        amount: 200,
        target_debit_account_id: bank,
        payout_date: '2026-11-16',
      })
    ).rejects.toThrow(/already added/);
    expect(await balance()).toBe(1200);

    upcoming = await s.finance.getUpcomingObligations(45);
    const next = upcoming.find((o) => o.investment_id === id && o.id.startsWith('cd-yield-'));
    expect(next?.due_date).toBe('2026-12-16');
  });

  test('a certificate that pays when it ends adds the yearly return', async () => {
    const id = await s.finance.createInvestment({
      name: 'T-bill',
      asset_type: 'cd_tbill',
      currency_code: 'EGP',
      principal_cost: 10000,
      current_valuation: 10000,
      metadata: {
        payout_frequency: 'maturity',
        start_date: '2025-12-16',
        maturity_date: '2026-12-16',
        interest_rate_annual: 20,
        expected_monthly_yield: 0,
      },
    });
    const holding = (await s.finance.getInvestmentsComputed()).find((inv) => inv.id === id)!;
    expect(holding.current_valuation).toBe(12000);

    await s.finance.sellInvestment({
      investment_id: id,
      amount: holding.current_valuation,
      target_debit_account_id: bank,
    });
    expect(await balance()).toBe(13000);
  });

  test('paying a card bill from another currency converts the bank amount', async () => {
    const rich = await s.finance.createDebitAccount({
      name: 'Payroll',
      bank_name: 'NBE',
      account_type: 'checking',
      currency_code: 'EGP',
      initial_balance: 10000,
    });
    const cc = await s.finance.createCreditCard({
      name: 'USD Visa',
      bank_name: 'CIB',
      last_four: '9999',
      credit_limit: 5000,
      statement_day: 25,
      due_day: 10,
      currency_code: 'USD',
      current_statement_balance: 100,
      unbilled_balance: 0,
    });
    await s.finance.payCreditCardStatement({
      credit_card_id: cc,
      from_debit_account_id: rich,
      amount: 100,
    });
    expect(await balance(rich)).toBe(5050);
    expect((await card(cc)).current_statement_balance).toBe(0);
  });

  test('editing a plan payment day moves unpaid months and leaves paid ones', async () => {
    const id = await s.finance.createInstallmentPlan({
      title: 'Phone',
      merchant_or_lender: 'Store',
      source_type: 'standalone',
      currency_code: 'EGP',
      purchase_price: 1200,
      down_payment: 0,
      admin_fees: 0,
      total_interest: 0,
      cashback_discount: 0,
      tenure_months: 4,
      start_date: '2026-09-10',
      day_of_month_due: 10,
      default_payment_source_type: 'debit',
      default_payment_source_id: bank,
      already_paid_months: 1,
    });
    await s.finance.updateInstallmentPlan(id, {
      title: 'Phone',
      merchant_or_lender: 'Store',
      day_of_month_due: 15,
      default_payment_source_type: 'debit',
      default_payment_source_id: bank,
    });
    const plan = (await s.finance.getInstallmentPlansWithSchedules()).find((p) => p.id === id)!;
    expect(plan.day_of_month_due).toBe(15);
    expect(plan.schedules[0].due_date).toBe('2026-10-10');
    expect(plan.schedules[0].status).toBe('paid');
    expect(plan.schedules.slice(1).map((slice) => slice.due_date)).toEqual([
      '2026-11-15',
      '2026-12-15',
      '2027-01-15',
    ]);
  });

  test('salary in another currency converts into the receiving account', async () => {
    const txId = await s.finance.recordTransaction({
      title: 'Salary',
      type: 'income',
      amount: 100,
      currency_code: 'USD',
      category: 'Salary',
      to_account_type: 'debit',
      to_account_id: bank,
    });
    expect(await balance()).toBe(5950);
    await s.finance.deleteTransaction(txId);
    expect(await balance()).toBe(1000);
  });

  test('editing a holding currency converts the amount', async () => {
    const id = await s.finance.createInvestment({
      name: 'Fund',
      asset_type: 'stock_fund',
      currency_code: 'EGP',
      principal_cost: 4950,
      current_valuation: 4950,
      metadata: { ticker: 'FUND' },
    });
    await s.finance.updateInvestment(id, {
      name: 'Fund',
      principal_cost: 4950,
      current_valuation: 4950,
      currency_code: 'USD',
      metadata: { ticker: 'FUND' },
    });
    const holding = (await s.finance.getInvestmentsComputed()).find((inv) => inv.id === id)!;
    expect(holding.currency_code).toBe('USD');
    expect(holding.principal_cost).toBe(100);
    expect(holding.current_valuation).toBe(100);
  });
});

describe('remaining gaps after merge', () => {
  test('a missed salary stays on Home until it is recorded', async () => {
    setToday('2026-12-11T10:00:00');
    const inc = await s.finance.createRecurringIncome({
      title: 'Salary',
      source_category: 'salary',
      amount: 5000,
      currency_code: 'EGP',
      day_of_month: 10,
      target_debit_account_id: bank,
    });
    const upcoming = await s.finance.getUpcomingObligations(45);
    const salary = upcoming.find((o) => o.recurring_income_id === inc);
    expect(salary?.due_date).toBe('2026-12-10');
    expect(salary!.days_until_due).toBeLessThan(0);
  });

  test('Money Add now records the unpaid payday and refuses a second add', async () => {
    setToday('2026-12-11T10:00:00');
    const inc = await s.finance.createRecurringIncome({
      title: 'Salary',
      source_category: 'salary',
      amount: 5000,
      currency_code: 'EGP',
      day_of_month: 10,
      target_debit_account_id: bank,
    });
    const first = await s.finance.depositRecurringIncomeNow(inc, bank);
    expect(first.payday_date).toBe('2026-12-10');
    expect(await balance()).toBe(6000);

    await expect(s.finance.depositRecurringIncomeNow(inc, bank)).rejects.toThrow(/already received/);
    expect(await balance()).toBe(6000);

    setToday('2027-01-10T10:00:00');
    const upcoming = await s.finance.getUpcomingObligations(45);
    expect(upcoming.some((o) => o.recurring_income_id === inc && o.due_date === '2027-01-10')).toBe(true);
  });

  test('plan payment day can be 31 and uses the last day of a short month', async () => {
    const id = await s.finance.createInstallmentPlan({
      title: 'Phone',
      merchant_or_lender: 'Store',
      source_type: 'standalone',
      currency_code: 'EGP',
      purchase_price: 900,
      down_payment: 0,
      admin_fees: 0,
      total_interest: 0,
      cashback_discount: 0,
      tenure_months: 3,
      start_date: '2026-12-24',
      day_of_month_due: 31,
      default_payment_source_type: 'debit',
      default_payment_source_id: bank,
    });
    const created = (await s.finance.getInstallmentPlansWithSchedules()).find((p) => p.id === id)!;
    expect(created.day_of_month_due).toBe(31);
    expect(created.schedules.map((slice) => slice.due_date)).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
    ]);
    await s.finance.updateInstallmentPlan(id, {
      title: 'Phone',
      merchant_or_lender: 'Store',
      day_of_month_due: 31,
      default_payment_source_type: 'debit',
      default_payment_source_id: bank,
    });
    const updated = (await s.finance.getInstallmentPlansWithSchedules()).find((p) => p.id === id)!;
    expect(updated.day_of_month_due).toBe(31);
  });

  test('salary payday can be day 31 and uses the last day of a short month', async () => {
    const inc = await s.finance.createRecurringIncome({
      title: 'Salary',
      source_category: 'salary',
      amount: 5000,
      currency_code: 'EGP',
      day_of_month: 31,
      target_debit_account_id: bank,
    });
    const saved = (await s.finance.getRecurringIncomes()).find((row) => row.id === inc)!;
    expect(saved.day_of_month).toBe(31);
    setToday('2027-02-01T10:00:00');
    const upcoming = await s.finance.getUpcomingObligations(45);
    expect(upcoming.find((o) => o.recurring_income_id === inc)?.due_date).toBe('2027-02-28');
  });

  test('deleting a plan payment and a savings cash-out reverses the balances', async () => {
    await s.finance.createInstallmentPlan({
      title: 'Phone',
      merchant_or_lender: 'Store',
      source_type: 'standalone',
      currency_code: 'EGP',
      purchase_price: 1200,
      down_payment: 0,
      admin_fees: 0,
      total_interest: 0,
      cashback_discount: 0,
      tenure_months: 4,
      start_date: '2026-09-10',
      day_of_month_due: 10,
      default_payment_source_type: 'debit',
      default_payment_source_id: bank,
    });
    const plan = (await s.finance.getInstallmentPlansWithSchedules())[0];
    const slice = plan.schedules.find((row) => row.status === 'upcoming')!;
    await s.finance.payInstallmentSlice({ schedule_id: slice.id, payment_source_id: bank, payment_source_type: 'debit' });
    expect(await balance()).toBe(700);
    const planPay = (await s.finance.getAllTransactions()).find((t) => t.type === 'installment_payment')!;
    await s.finance.deleteTransaction(planPay.id);
    expect(await balance()).toBe(1000);
    const reopened = (await s.finance.getInstallmentPlansWithSchedules())[0];
    expect(reopened.schedules.find((row) => row.id === slice.id)?.status).toBe('upcoming');

    const holding = await s.finance.createInvestment({
      name: 'Fund',
      asset_type: 'stock_fund',
      currency_code: 'EGP',
      principal_cost: 150,
      current_valuation: 180,
      metadata: {},
    });
    await s.finance.sellInvestment({ investment_id: holding, amount: 180, target_debit_account_id: bank });
    expect(await balance()).toBe(1180);
    const cashOut = (await s.finance.getAllTransactions()).find((t) => t.type === 'investment_sell')!;
    await s.finance.deleteTransaction(cashOut.id);
    expect(await balance()).toBe(1000);
    expect((await s.finance.getInvestmentsComputed()).some((inv) => inv.id === holding)).toBe(true);
  });

  test('a bill, plan down payment, and foreign spend convert across currencies', async () => {
    const usd = await s.finance.createDebitAccount({
      name: 'Dollars',
      bank_name: 'CIB',
      account_type: 'checking',
      currency_code: 'USD',
      initial_balance: 200,
    });
    const billId = await s.finance.createRecurringBill({
      title: 'Rent',
      category: 'Bills & Utilities',
      amount: 495,
      currency_code: 'EGP',
      day_of_month: 20,
      default_payment_source_type: 'debit',
      default_payment_source_id: usd,
    });
    await s.finance.payRecurringBill({ bill_id: billId, amount: 495, source_type: 'debit', source_id: usd });
    expect(await balance(usd)).toBe(190);

    await s.finance.updateRecurringBill(billId, {
      title: 'Rent',
      category: 'Bills & Utilities',
      amount: 495,
      day_of_month: 20,
      default_payment_source_type: 'debit',
      default_payment_source_id: usd,
      currency_code: 'USD',
    });
    const bill = (await s.finance.getRecurringBills()).find((row) => row.id === billId)!;
    expect(bill.currency_code).toBe('USD');
    expect(bill.amount).toBe(10);

    await s.finance.recordTransaction({
      title: 'USD shop',
      type: 'expense',
      amount: 10,
      currency_code: 'USD',
      category: 'Groceries',
      from_account_type: 'debit',
      from_account_id: bank,
    });
    expect(await balance()).toBe(505);

    await s.finance.createInstallmentPlan({
      title: 'Laptop',
      merchant_or_lender: 'Store',
      source_type: 'standalone',
      currency_code: 'USD',
      purchase_price: 200,
      down_payment: 100,
      admin_fees: 0,
      total_interest: 0,
      cashback_discount: 0,
      tenure_months: 4,
      start_date: '2026-12-16',
      day_of_month_due: 10,
      default_payment_source_type: 'debit',
      default_payment_source_id: bank,
      deduct_down_payment_now: true,
    });
    expect(await balance()).toBe(505 - 4950);
  });

  test('closing a card bill skips a plan month due after the card due day', async () => {
    setToday('2026-12-25T10:00:00');
    const cc = await s.finance.createCreditCard({
      name: 'CIB Visa',
      bank_name: 'CIB',
      last_four: '5555',
      credit_limit: 50000,
      statement_day: 25,
      due_day: 10,
      currency_code: 'EGP',
      current_statement_balance: 0,
      unbilled_balance: 500,
    });
    await s.finance.createInstallmentPlan({
      title: 'TV',
      merchant_or_lender: 'Store',
      source_type: 'credit_card',
      credit_card_id: cc,
      currency_code: 'EGP',
      purchase_price: 6000,
      down_payment: 0,
      admin_fees: 0,
      total_interest: 0,
      cashback_discount: 0,
      tenure_months: 6,
      start_date: '2026-12-20',
      day_of_month_due: 20,
      default_payment_source_type: 'debit',
      default_payment_source_id: bank,
    });
    await s.finance.closeCreditCardStatementCycle(cc);
    const plan = (await s.finance.getInstallmentPlansWithSchedules())[0];
    expect(plan.schedules[0].due_date).toBe('2027-01-20');
    expect(plan.schedules[0].status).toBe('upcoming');
    expect((await card(cc)).current_statement_balance).toBe(500);
  });

  test('deleting a certificate payout lets that period be collected again', async () => {
    const id = await s.finance.createInvestment({
      name: 'NBE CD',
      asset_type: 'cd_tbill',
      currency_code: 'EGP',
      principal_cost: 10000,
      current_valuation: 10000,
      metadata: {
        payout_frequency: 'monthly',
        start_date: '2026-10-16',
        maturity_date: '2027-10-16',
        expected_monthly_yield: 200,
        linked_debit_account_id: bank,
      },
    });
    await s.finance.collectInvestmentYield({
      investment_id: id,
      amount: 200,
      target_debit_account_id: bank,
      payout_date: '2026-11-16',
    });
    const payout = (await s.finance.getAllTransactions()).find((t) => t.type === 'investment_yield')!;
    await s.finance.deleteTransaction(payout.id);
    expect(await balance()).toBe(1000);
    const upcoming = await s.finance.getUpcomingObligations(45);
    expect(upcoming.find((o) => o.investment_id === id && o.id.startsWith('cd-yield-'))?.due_date).toBe('2026-11-16');
    await s.finance.collectInvestmentYield({
      investment_id: id,
      amount: 200,
      target_debit_account_id: bank,
      payout_date: '2026-11-16',
    });
    expect(await balance()).toBe(1200);
  });

  test('an uncollected payout stays collectable after the certificate ends', async () => {
    setToday('2026-12-20T10:00:00');
    const id = await s.finance.createInvestment({
      name: 'NBE CD',
      asset_type: 'cd_tbill',
      currency_code: 'EGP',
      principal_cost: 10000,
      current_valuation: 10000,
      metadata: {
        payout_frequency: 'monthly',
        start_date: '2026-10-16',
        maturity_date: '2026-12-16',
        expected_monthly_yield: 200,
        linked_debit_account_id: bank,
        last_collected_payout_date: '2026-11-16',
      },
    });
    const holding = (await s.finance.getInvestmentsComputed()).find((inv) => inv.id === id)!;
    expect(s.finance.nextCertificatePayoutDate(holding)).toBe('2026-12-16');
    const upcoming = await s.finance.getUpcomingObligations(45);
    expect(upcoming.find((o) => o.investment_id === id && o.id.startsWith('cd-yield-'))?.due_date).toBe('2026-12-16');
    await s.finance.collectInvestmentYield({
      investment_id: id,
      amount: 200,
      target_debit_account_id: bank,
      payout_date: '2026-12-16',
    });
    expect(await balance()).toBe(1200);
  });

  test('editing a saved plan updates price, length, start date, and months already paid', async () => {
    const id = await s.finance.createInstallmentPlan({
      title: 'Phone',
      merchant_or_lender: 'Store',
      source_type: 'standalone',
      currency_code: 'EGP',
      purchase_price: 1200,
      down_payment: 0,
      admin_fees: 0,
      total_interest: 0,
      cashback_discount: 0,
      tenure_months: 4,
      start_date: '2026-09-10',
      day_of_month_due: 10,
      default_payment_source_type: 'debit',
      default_payment_source_id: bank,
      already_paid_months: 1,
    });
    await s.finance.updateInstallmentPlan(id, {
      title: 'Phone',
      merchant_or_lender: 'Store',
      day_of_month_due: 10,
      default_payment_source_type: 'debit',
      default_payment_source_id: bank,
      interest_rate_annual: 0,
      fee_rate: 0,
      purchase_price: 1800,
      tenure_months: 6,
      start_date: '2026-08-10',
      already_paid_months: 2,
    });
    const plan = (await s.finance.getInstallmentPlansWithSchedules()).find((p) => p.id === id)!;
    expect(plan.purchase_price).toBe(1800);
    expect(plan.tenure_months).toBe(6);
    expect(plan.start_date).toBe('2026-08-10');
    expect(plan.paid_count).toBe(2);
    expect(plan.remaining_count).toBe(4);
    expect(plan.remaining_principal).toBe(1200);
    expect(plan.schedules[2].due_date).toBe('2026-11-10');
  });
});
