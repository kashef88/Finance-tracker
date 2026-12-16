import { AppSettings } from '@/src/types/finance';

export const EXPENSE_CATEGORIES = [
  'Groceries',
  'Food & Dining',
  'Bills & Utilities',
  'Transport & Fuel',
  'Subscriptions',
  'Shopping',
  'Health',
  'Other',
];

export const INCOME_CATEGORIES = ['Salary', 'Bonus', 'Freelance', 'Investment Return', 'Other'];

/** Built-in categories plus the ones the person added, without duplicates. */
export function categoriesFor(
  kind: 'expense' | 'income',
  settings: Pick<AppSettings, 'custom_expense_categories' | 'custom_income_categories'>
): string[] {
  return kind === 'income'
    ? Array.from(new Set([...INCOME_CATEGORIES, ...settings.custom_income_categories]))
    : Array.from(new Set([...EXPENSE_CATEGORIES, ...settings.custom_expense_categories]));
}
