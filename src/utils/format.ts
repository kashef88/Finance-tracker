import { getLang, t } from '@/src/i18n';

export function generateUUID(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function nowISO(): string {
  return new Date().toISOString();
}

export function todayYMD(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function currentMonthKey(): string {
  return todayYMD().slice(0, 7);
}

export function addMonthsYMD(ymd: string, monthsToAdd: number, preferredDay?: number): string {
  const parts = ymd.split('-').map(Number);
  const year = parts[0] || new Date().getFullYear();
  const monthIndex = (parts[1] || 1) - 1;
  const day = preferredDay || parts[2] || 1;

  const targetMonthIndex = monthIndex + monthsToAdd;
  const targetYear = year + Math.floor(targetMonthIndex / 12);
  const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;

  const maxDaysInMonth = new Date(targetYear, normalizedMonth + 1, 0).getDate();
  const safeDay = Math.min(day, maxDaysInMonth);

  return `${targetYear}-${String(normalizedMonth + 1).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

export function daysBetweenTodayAnd(targetYMD: string): number {
  const today = new Date(todayYMD() + 'T00:00:00');
  const target = new Date(targetYMD + 'T00:00:00');
  const diffMs = target.getTime() - today.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

/**
 * Keep a Latin name in left-to-right order inside an Arabic sentence.
 * Without this, a merchant such as "Store" can pull nearby day numbers out of
 * an Arabic date, so "Store · 31 يناير 2027" reads in the wrong order.
 */
export function isolateIfLatin(value: string): string {
  if (!isAr || !value) return value;
  return /[A-Za-z]/.test(value) ? `\u2066${value}\u2069` : value;
}

/**
 * In Arabic, amounts are wrapped in a left-to-right isolate so "-1,250.00 EGP"
 * keeps its order inside right-to-left sentences.
 */
export function formatCurrency(amount: number, currencyCode = 'EGP', compact = false): string {
  const out = formatCurrencyRaw(amount, currencyCode, compact);
  return isAr ? `\u2066${out}\u2069` : out;
}

function formatCurrencyRaw(amount: number, currencyCode: string, compact: boolean): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const absVal = Math.abs(safeAmount);
  const sign = safeAmount < 0 ? '-' : '';

  if (compact && absVal >= 1_000_000) {
    return `${sign}${(absVal / 1_000_000).toFixed(2)}M ${currencyCode}`;
  }
  if (compact && absVal >= 10_000) {
    return `${sign}${(absVal / 1_000).toFixed(1)}K ${currencyCode}`;
  }

  const formatted = absVal.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${sign}${formatted} ${currencyCode}`;
}

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Egyptian month names (يناير، فبراير…). Digits stay Western (0-9), as on Egyptian bank apps and SMS.
const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const MONTHS = getLang() === 'ar' ? MONTHS_AR : MONTHS_EN;
const isAr = getLang() === 'ar';

/** "2026-12-05" -> "Dec 5" (adds the year only when it is not this year). */
export function formatDateShort(ymd: string): string {
  if (!ymd) return '';
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return ymd;
  const label = isAr ? `${d} ${MONTHS[(m - 1 + 12) % 12]}` : `${MONTHS[(m - 1 + 12) % 12]} ${d}`;
  // Arabic month names are already RTL, so the surrounding Arabic sentence
  // keeps "31 يناير 2027" in day-month-year order. An LTR isolate would not.
  return y === new Date().getFullYear() ? label : isAr ? `${label} ${y}` : `${label}, ${y}`;
}

/** Plain-language countdown: "Today", "Tomorrow", "In 6 days", "3 days late". */
export function formatDueIn(days: number): string {
  if (days === 0) return t('Today');
  if (days === 1) return t('Tomorrow');
  if (days < 0) return Math.abs(days) === 1 ? t('1 day late') : t('{a} days late', { a: Math.abs(days) });
  return t('In {a} days', { a: days });
}

export function formatMonthShort(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  const mLabel = MONTHS[(m - 1 + 12) % 12] || MONTHS[0];
  return isAr ? `${mLabel} ${y}` : `${mLabel} '${String(y).slice(-2)}`;
}

/** Moves a "YYYY-MM-DD" date by whole days (negative goes back). */
export function shiftDaysYMD(ymd: string, days: number): string {
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
  const date = new Date(y, (m || 1) - 1, (d || 1) + days);
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${mm}-${dd}`;
}

/** Plain-language day label: "Today", "Yesterday", or "Dec 5". */
export function formatDayLabel(ymd: string): string {
  const today = todayYMD();
  if (ymd === today) return t('Today');
  if (ymd === shiftDaysYMD(today, -1)) return t('Yesterday');
  if (ymd === shiftDaysYMD(today, 1)) return t('Tomorrow');
  return formatDateShort(ymd);
}

const MONTHS_LONG = isAr
  ? MONTHS_AR
  : ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "2026-12" -> "December 2026". */
export function formatMonthKey(key: string): string {
  const [y, m] = key.split('-').map(Number);
  if (!y || !m) return key;
  return `${MONTHS_LONG[(m - 1 + 12) % 12]} ${y}`;
}

/** Moves a "YYYY-MM" month key by whole months. */
export function shiftMonthKey(key: string, months: number): string {
  return addMonthsYMD(`${key}-01`, months, 1).slice(0, 7);
}
