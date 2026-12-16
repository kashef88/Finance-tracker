/** Everything the home screen widget shows. Text arrives formatted and translated,
 * because the widget runs in its own small runtime without the app's code. */
export type BudgetWidgetProps = {
  label: string;
  amount: string;
  /** True when the month is over budget; the amount is shown in red. */
  negative: boolean;
  /** e.g. "Next: Rent · 300.00 USD · Jan 20" or "No bills in the next 45 days". */
  nextLine: string;
  /** Second line for the bigger size, e.g. "Spent 405.00 USD · Bills due 0.00 USD". */
  detailLine: string;
  /** Tap target on iPhone. */
  url: string;
};

export const EMPTY_WIDGET_PROPS: BudgetWidgetProps = {
  label: 'Left to spend this month',
  amount: '—',
  negative: false,
  nextLine: 'Open Finance Tracker to start',
  detailLine: '',
  url: 'financetracker://',
};
