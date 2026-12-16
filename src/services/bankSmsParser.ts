import type { CreditCardComputed, DebitAccount } from '@/src/types/finance';
import { todayYMD } from '@/src/utils/format';

export type ParsedBankSms = {
  type: 'expense' | 'income' | 'transfer';
  amount: number | null;
  currency_code: string | null;
  title: string;
  category: string;
  date: string;
  last_four: string | null;
  bank_hint: string | null;
  matched_account_type: 'debit' | 'credit_card' | null;
  matched_account_id: string | null;
  matched_account_label: string | null;
  raw: string;
};

const ARABIC_DIGITS: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '٫': '.',
  '٬': ',',
};

function normalizeDigits(text: string): string {
  return text.replace(/[٠-٩٫٬]/g, (ch) => ARABIC_DIGITS[ch] ?? ch);
}

function detectCurrency(token?: string): string | null {
  if (!token) return null;
  const t = token.trim().toUpperCase();
  if (/^(EGP|LE|L\.E\.?|ج\.?م\.?|جنيه|جم)$/i.test(t)) return 'EGP';
  if (/^(USD|\$|US\$|دولار)$/i.test(t)) return 'USD';
  if (/^(EUR|€|يورو)$/i.test(t)) return 'EUR';
  if (/^(SAR|SR|ريال)$/i.test(t)) return 'SAR';
  if (/^(AED|درهم)$/i.test(t)) return 'AED';
  return null;
}

function detectType(text: string): 'expense' | 'income' | 'transfer' {
  const lower = text.toLowerCase();

  // Strong income signals
  if (
    /\b(credited|deposited|received|salary|payroll|refund|cashback|inward transfer)\b/i.test(lower) ||
    /(تم إيداع|تم ايداع|إضافة|اضافة|تم استلام|تحويل وارد|راتب|مرتب|استرداد|مستلم)/i.test(text)
  ) {
    return 'income';
  }

  // Transfer signals (only if not explicitly a card purchase)
  if (
    /\b(instapay transfer|transferred to|outbound transfer|fund transfer)\b/i.test(lower) ||
    /(تم تحويل|تحويل إلى|تحويل الى|تحويل إنستاباي|تحويل انستاباي)/i.test(text)
  ) {
    return 'transfer';
  }

  return 'expense';
}

function extractAmountAndCurrency(text: string): { amount: number | null; currency: string | null } {
  // Strip trailing balance clauses so we never capture remaining balance as the transaction amount
  const cleaned = text.replace(
    /(?:avail(?:able)?\s*bal(?:ance)?|bal(?:ance)?|remaining|limit|الرصيد(?:\s*المتاح)?|رصيدك(?:\s*الحالي)?|الحد\s*المتاح)[^.\n;]*/gi,
    ' '
  );

  const patterns: RegExp[] = [
    // Currency before amount: EGP 1,250.50 | USD 45.20 | $12.99
    /\b(EGP|LE|L\.E\.?|USD|EUR|SAR|AED|\$|€)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i,
    // Amount before currency: 1,250.50 EGP | 450 ج.م | 1200 جنيه
    /([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(EGP|LE|L\.E\.?|USD|EUR|SAR|AED|ج\.?م\.?|جنيه|ريال|درهم|دولار)/i,
    // Labelled amount without currency: Amount: 450.25 | مبلغ 450.25
    /(?:amount|amt|sum|value|مبلغ|بقيمة|بمبلغ)\s*[:\-]?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i,
  ];

  for (const re of patterns) {
    const m = cleaned.match(re);
    if (!m) continue;
    // Pattern 1: group 1 currency, group 2 amount
    if (re === patterns[0]) {
      const amt = Number(m[2].replace(/,/g, ''));
      if (Number.isFinite(amt) && amt > 0) {
        return { amount: amt, currency: detectCurrency(m[1]) };
      }
    } else if (re === patterns[1]) {
      const amt = Number(m[1].replace(/,/g, ''));
      if (Number.isFinite(amt) && amt > 0) {
        return { amount: amt, currency: detectCurrency(m[2]) };
      }
    } else {
      const amt = Number(m[1].replace(/,/g, ''));
      if (Number.isFinite(amt) && amt > 0) {
        return { amount: amt, currency: null };
      }
    }
  }

  return { amount: null, currency: null };
}

function extractLastFour(text: string): string | null {
  const patterns = [
    /(?:card|ending(?:\s+in|\s+with)?|acct|account|بطاقة|البطاقة|تنتهي\s*بـ?|رقم)\s*(?:no\.?|#|:)?\s*(?:x+|\*+)?(\d{4})\b/i,
    /(?:\*{2,}|x{2,}|X{2,})(\d{4})\b/,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m?.[1]) return m[1];
  }
  return null;
}

function extractDate(text: string): string {
  // YYYY-MM-DD or YYYY/MM/DD
  const iso = text.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  }
  // DD/MM/YYYY or DD-MM-YYYY or DD/MM/YY
  const dmy = text.match(/\b(\d{1,2})[-/](\d{1,2})[-/](20\d{2}|\d{2})\b/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  return todayYMD();
}

function extractMerchant(text: string, type: 'expense' | 'income' | 'transfer'): string {
  const patterns = [
    /(?:\bat\b|\bmerchant\b\s*[:\-]?|\bpaid to\b|\bto\b)\s+([A-Za-z0-9\u0600-\u06FF &.'/-]{2,42}?)(?=\s+(?:on|date|for|with|using|card|bal|avail|ref|egp|usd|في|بتاريخ|الرصيد|رصيدك)|[.,;\n]|$)/i,
    /(?:لدى|من|إلى|الى|لـ)\s+([A-Za-z0-9\u0600-\u06FF &.'/-]{2,42}?)(?=\s+(?:في|بتاريخ|بمبلغ|بقيمة|الرصيد|رصيدك|ج\.?م|جنيه)|[.,;\n]|$)/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    const candidate = m?.[1]?.trim();
    if (candidate && candidate.length >= 2 && !/^\d+$/.test(candidate)) {
      return candidate;
    }
  }

  if (/atm|سحب نقدي|ماكينة صراف/i.test(text)) return 'ATM Withdrawal';
  if (/instapay|إنستاباي|انستاباي/i.test(text)) {
    return type === 'income' ? 'InstaPay Received' : 'InstaPay Transfer';
  }
  if (/vodafone cash|فودافون كاش/i.test(text)) {
    return type === 'income' ? 'Vodafone Cash Received' : 'Vodafone Cash Payment';
  }
  if (type === 'income') return 'Bank Credit';
  if (type === 'transfer') return 'Bank Transfer';
  return 'Card Purchase';
}

const BANK_HINTS: { re: RegExp; label: string }[] = [
  { re: /\bCIB\b|التجاري الدولي/i, label: 'CIB' },
  { re: /\bNBE\b|الأهلي المصري|الاهلي المصري/i, label: 'NBE' },
  { re: /\bQNB\b|قطر الوطني/i, label: 'QNB' },
  { re: /\bHSBC\b/i, label: 'HSBC' },
  { re: /Banque Misr|بنك مصر/i, label: 'Banque Misr' },
  { re: /\bAAIB\b|العربي الإفريقي|العربي الافريقي/i, label: 'AAIB' },
  { re: /\bADIB\b|أبوظبي الإسلامي/i, label: 'ADIB' },
  { re: /AlexBank|بنك الإسكندرية|بنك الاسكندرية/i, label: 'AlexBank' },
  { re: /Vodafone Cash|فودافون كاش/i, label: 'Vodafone Cash' },
  { re: /Orange Cash|أورنج كاش/i, label: 'Orange Cash' },
  { re: /Etisalat Cash|اتصالات كاش|e& money/i, label: 'Etisalat Cash' },
  { re: /InstaPay|إنستاباي|انستاباي/i, label: 'InstaPay' },
  { re: /\bValU\b|فاليو/i, label: 'ValU' },
];

function detectBankHint(text: string): string | null {
  for (const b of BANK_HINTS) {
    if (b.re.test(text)) return b.label;
  }
  return null;
}

function guessCategory(title: string, text: string, type: 'expense' | 'income' | 'transfer'): string {
  if (type === 'transfer') return 'Transfer';
  const hay = `${title} ${text}`.toLowerCase();

  if (type === 'income') {
    if (/salary|payroll|راتب|مرتب/i.test(hay)) return 'Salary';
    if (/bonus|مكافأة/i.test(hay)) return 'Bonus';
    if (/dividend|yield|interest|عائد|فائدة/i.test(hay)) return 'Investment Return';
    return 'Other';
  }

  if (/carrefour|gourmet|spinneys|hyper|metro|kazyon|oscar|seoudi|supermarket|grocery|سوبر ماركت/i.test(hay)) {
    return 'Groceries';
  }
  if (/talabat|breadfast|uber eats|mcdonald|starbucks|costa|kfc|cafe|coffee|restaurant|مطعم|كافيه/i.test(hay)) {
    return 'Food & Dining';
  }
  if (/uber|careem|indrive|total|mobil|chillout|wataniya|fuel|gas|petrol|بنزين/i.test(hay)) {
    return 'Transport & Fuel';
  }
  if (/fawry|telecom|we |vodafone|orange|etisalat|electricity|water|gas bill|كهرباء|مياه|غاز|فاتورة/i.test(hay)) {
    return 'Bills & Utilities';
  }
  if (/netflix|spotify|apple\.com|google|youtube|shahid|anghami|openai|icloud/i.test(hay)) {
    return 'Subscriptions';
  }
  if (/amazon|noon|jumia|zara|h&m|ikea|b\.?tech|tradeline|mall|store/i.test(hay)) {
    return 'Shopping';
  }
  if (/pharmacy|ezaby|seif|19011|hospital|clinic|lab|صيدلية|مستشفى|عيادة/i.test(hay)) {
    return 'Health';
  }
  return 'Other';
}

export function parseBankSms(
  rawText: string,
  options: {
    creditCards: CreditCardComputed[];
    debitAccounts: DebitAccount[];
    baseCurrency: string;
  }
): ParsedBankSms {
  const normalized = normalizeDigits(rawText).replace(/\s+/g, ' ').trim();
  const type = detectType(normalized);
  const { amount, currency } = extractAmountAndCurrency(normalized);
  const lastFour = extractLastFour(normalized);
  const bankHint = detectBankHint(normalized);
  const date = extractDate(normalized);
  const title = extractMerchant(normalized, type);
  const category = guessCategory(title, normalized, type);

  let matchedType: 'debit' | 'credit_card' | null = null;
  let matchedId: string | null = null;
  let matchedLabel: string | null = null;

  // 1. Match credit card by last 4 digits first
  if (lastFour) {
    const cardByLast4 = options.creditCards.find((c) => c.last_four === lastFour);
    if (cardByLast4) {
      matchedType = 'credit_card';
      matchedId = cardByLast4.id;
      matchedLabel = cardByLast4.name;
    }
  }

  // 2. Match credit card vs debit/wallet by bank hint + card keywords
  if (!matchedId && bankHint) {
    const mentionsCredit = /\bcredit\b|بطاقة ائتمان|مشتريات/i.test(normalized);
    if (mentionsCredit) {
      const card = options.creditCards.find(
        (c) =>
          c.bank_name.toLowerCase().includes(bankHint.toLowerCase()) ||
          c.name.toLowerCase().includes(bankHint.toLowerCase())
      );
      if (card) {
        matchedType = 'credit_card';
        matchedId = card.id;
        matchedLabel = card.name;
      }
    }
    if (!matchedId) {
      const acc = options.debitAccounts.find(
        (a) =>
          a.bank_name.toLowerCase().includes(bankHint.toLowerCase()) ||
          a.name.toLowerCase().includes(bankHint.toLowerCase())
      );
      if (acc) {
        matchedType = 'debit';
        matchedId = acc.id;
        matchedLabel = acc.name;
      }
    }
    if (!matchedId && type === 'expense') {
      const card = options.creditCards.find(
        (c) =>
          c.bank_name.toLowerCase().includes(bankHint.toLowerCase()) ||
          c.name.toLowerCase().includes(bankHint.toLowerCase())
      );
      if (card) {
        matchedType = 'credit_card';
        matchedId = card.id;
        matchedLabel = card.name;
      }
    }
  }

  return {
    type,
    amount,
    currency_code: currency || options.baseCurrency,
    title,
    category,
    date,
    last_four: lastFour,
    bank_hint: bankHint,
    matched_account_type: matchedType,
    matched_account_id: matchedId,
    matched_account_label: matchedLabel,
    raw: rawText.trim(),
  };
}
