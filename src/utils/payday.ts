import { getLang, t } from '@/src/i18n';

/**
 * Payday / salary working-day adjustment rule:
 * If the scheduled payday falls on a weekend (Friday or Saturday) or a public
 * holiday / custom vacation date, move backward to the first working day before.
 *
 * Examples:
 * - 28th is Friday   -> Thursday 27th
 * - 28th is Saturday -> Thursday 26th
 * - 28th is Saturday and Thursday 26th is a holiday -> Wednesday 25th
 */

/** Fixed annual Egyptian public holidays (MM-DD). */
export const FIXED_HOLIDAYS_MD: Record<string, string> = {
  '01-07': 'Coptic Christmas',
  '01-25': 'Revolution Day',
  '04-25': 'Sinai Liberation Day',
  '05-01': 'Labor Day',
  '06-30': 'June 30 Revolution',
  '07-23': 'July 23 Revolution',
  '10-06': 'Armed Forces Day',
};

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export type AdjustedPayday = {
  scheduledDate: string; // YYYY-MM-DD before adjustment
  adjustedDate: string;  // YYYY-MM-DD after rolling back past weekend/holidays
  shifted: boolean;
  reason: string | null; // e.g. "Fri weekend", "Sat weekend", "Labor Day", "Vacation"
};

function toYMD(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseLocalYMD(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function nonWorkingReason(d: Date, customHolidaySet: Set<string>): string | null {
  const dow = d.getDay();
  if (dow === 5) return t('Friday weekend');
  if (dow === 6) return t('Saturday weekend');
  const ymd = toYMD(d);
  if (customHolidaySet.has(ymd)) return t('vacation/holiday');
  const md = ymd.slice(5);
  if (FIXED_HOLIDAYS_MD[md]) return t(FIXED_HOLIDAYS_MD[md]);
  return null;
}

/**
 * Given a scheduled YYYY-MM-DD date, rolls backward to the first working day
 * if it lands on Friday, Saturday, a fixed holiday, or a custom vacation date.
 */
export function adjustToWorkingDayBefore(
  scheduledYmd: string,
  customHolidays: string[] = []
): AdjustedPayday {
  const customSet = new Set(customHolidays.map((x) => x.trim()).filter(Boolean));
  const cursor = parseLocalYMD(scheduledYmd);
  let firstReason: string | null = null;
  let shifted = false;

  // Guard against infinite loops (at most 14 consecutive non-working days)
  for (let guard = 0; guard < 14; guard++) {
    const reason = nonWorkingReason(cursor, customSet);
    if (!reason) break;
    if (!firstReason) firstReason = reason;
    shifted = true;
    cursor.setDate(cursor.getDate() - 1);
  }

  return {
    scheduledDate: scheduledYmd,
    adjustedDate: toYMD(cursor),
    shifted,
    reason: firstReason,
  };
}

function scheduledDateInMonth(year: number, monthIndex0: number, dayOfMonth: number): string {
  const maxDay = new Date(year, monthIndex0 + 1, 0).getDate();
  const clamped = Math.min(Math.max(1, dayOfMonth), maxDay);
  return `${year}-${String(monthIndex0 + 1).padStart(2, '0')}-${String(clamped).padStart(2, '0')}`;
}

/** This month’s payday, rolled back past weekends and holidays. */
export function computeThisMonthPayday(
  dayOfMonth: number,
  customHolidays: string[] = [],
  referenceDate: Date = new Date()
): AdjustedPayday {
  return adjustToWorkingDayBefore(
    scheduledDateInMonth(referenceDate.getFullYear(), referenceDate.getMonth(), dayOfMonth),
    customHolidays
  );
}

/**
 * The payday that still needs recording.
 * A missed payday stays until it is marked received. After that, this is the next month.
 * Days 1–31 are allowed; a short month uses its last day.
 */
export function computeUnpaidPayday(
  dayOfMonth: number,
  lastReceived: string | null | undefined,
  customHolidays: string[] = [],
  referenceDate: Date = new Date()
): AdjustedPayday {
  if (lastReceived) {
    const received = parseLocalYMD(lastReceived);
    let year = received.getFullYear();
    let month = received.getMonth();
    for (let i = 0; i < 36; i++) {
      const candidate = adjustToWorkingDayBefore(
        scheduledDateInMonth(year, month, dayOfMonth),
        customHolidays
      );
      if (candidate.adjustedDate > lastReceived) return candidate;
      month += 1;
      if (month > 11) {
        month = 0;
        year += 1;
      }
    }
  }
  return computeThisMonthPayday(dayOfMonth, customHolidays, referenceDate);
}

/**
 * Computes the next upcoming working-day payday for a given day_of_month (1-31).
 * If this month's adjusted payday is today or in the future, returns it;
 * otherwise returns next month's adjusted payday.
 */
export function computeNextPayday(
  dayOfMonth: number,
  customHolidays: string[] = [],
  referenceDate: Date = new Date()
): AdjustedPayday {
  const today = toYMD(referenceDate);
  const y = referenceDate.getFullYear();
  const m = referenceDate.getMonth();

  const thisMonth = adjustToWorkingDayBefore(
    scheduledDateInMonth(y, m, dayOfMonth),
    customHolidays
  );
  if (thisMonth.adjustedDate >= today) {
    return thisMonth;
  }

  const nextMonthDate = new Date(y, m + 1, 1);
  return adjustToWorkingDayBefore(
    scheduledDateInMonth(nextMonthDate.getFullYear(), nextMonthDate.getMonth(), dayOfMonth),
    customHolidays
  );
}

/** Formats YYYY-MM-DD as "Thu, Dec 26", in the app language. */
export function formatPaydayShort(ymd: string): string {
  if (!ymd) return '—';
  const d = parseLocalYMD(ymd);
  if (getLang() === 'ar') {
    return d.toLocaleDateString('ar-EG', { weekday: 'short', month: 'short', day: 'numeric' });
  }
  return `${WEEKDAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
}
