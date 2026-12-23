import type { CreditCardComputed, DebitAccount, PaymentSourceType } from '@/src/types/finance';
import { todayYMD } from '@/src/utils/format';

export type ParsedVoiceTransaction = {
  type: 'expense' | 'income' | 'transfer';
  amount: number | null;
  currency_code: string | null;
  title: string;
  category: string;
  date: string;
  from_account_type: PaymentSourceType | null;
  from_account_id: string | null;
  from_account_label: string | null;
  to_account_id: string | null;
  to_account_label: string | null;
  heard: string;
  needs_account: boolean;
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

const EN_ONES: Record<string, number> = {
  zero: 0,
  oh: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};

const EN_TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const AR_ONES: Record<string, number> = {
  صفر: 0,
  واحد: 1,
  واحدة: 1,
  اتنين: 2,
  اثنين: 2,
  ثلاثة: 3,
  تلاتة: 3,
  ثلاثه: 3,
  اربعة: 4,
  أربعة: 4,
  اربع: 4,
  خمسة: 5,
  خمسه: 5,
  ستة: 6,
  سته: 6,
  سبعة: 7,
  سبعه: 7,
  ثمانية: 8,
  تمانية: 8,
  تسعة: 9,
  تسعه: 9,
  عشرة: 10,
  عشره: 10,
  عشر: 10,
};

const AR_TENS: Record<string, number> = {
  عشرين: 20,
  ثلاثين: 30,
  تلاتين: 30,
  اربعين: 40,
  أربعين: 40,
  خمسين: 50,
  ستين: 60,
  سبعين: 70,
  ثمانين: 80,
  تمانين: 80,
  تسعين: 90,
};

const AR_TEENS: Record<string, number> = {
  حداشر: 11,
  احداشر: 11,
  اتناشر: 12,
  اثناشر: 12,
  تلتاشر: 13,
  تلاتاشر: 13,
  اربعتاشر: 14,
  خمستاشر: 15,
  خمسطاشر: 15,
  ستاشر: 16,
  سبعتاشر: 17,
  تمنتاشر: 18,
  تسعتاشر: 19,
};

/** Egyptian colloquial fractions: نص = half, ربع = quarter. */
const AR_FRACTIONS: Record<string, number> = {
  نص: 0.5,
  نصف: 0.5,
  ربع: 0.25,
};

const AR_HUNDREDS: Record<string, number> = {
  مية: 100,
  مئه: 100,
  مائة: 100,
  مئة: 100,
  متين: 200,
  ميتين: 200,
  مئتين: 200,
  مئتان: 200,
  تلتمية: 300,
  ثلاثمية: 300,
  ربعمية: 400,
  خمسمية: 500,
  ستمية: 600,
  سبعمية: 700,
  تمنمية: 800,
  تسعمية: 900,
};

function normalizeDigits(text: string): string {
  return text.replace(/[٠-٩٫٬]/g, (ch) => ARABIC_DIGITS[ch] ?? ch);
}

/** Latin spellings English speech recognition often returns for Egyptian Arabic. */
const ARABIZI: Record<string, string> = {
  saraft: 'صرفت',
  sarafti: 'صرفت',
  asraft: 'صرفت',
  sarraft: 'صرفت',
  dafa3t: 'دفعت',
  dafaet: 'دفعت',
  dafaat: 'دفعت',
  dafat: 'دفعت',
  ishtareit: 'اشتريت',
  ishtaret: 'اشتريت',
  eshtaret: 'اشتريت',
  gebt: 'جبت',
  gibt: 'جبت',
  hawelt: 'حولت',
  hawwelt: 'حولت',
  '7awelt': 'حولت',
  abad: 'قبضت',
  abadte: 'قبضت',
  '2abad': 'قبضت',
  abadtt: 'قبضت',
  moratab: 'مرتب',
  muratab: 'مرتب',
  elmoratab: 'المرتب',
  mia: 'مية',
  meya: 'مية',
  maya: 'مية',
  meyya: 'مية',
  metein: 'متين',
  meten: 'متين',
  metin: 'متين',
  nos: 'نص',
  nuss: 'نص',
  ness: 'نص',
  rob3: 'ربع',
  rob: 'ربع',
  reba: 'ربع',
  alf: 'الف',
  alef: 'الف',
  alfein: 'الفين',
  khamseen: 'خمسين',
  khamsin: 'خمسين',
  eshreen: 'عشرين',
  ashreen: 'عشرين',
  talateen: 'تلاتين',
  geneh: 'جنيه',
  gineh: 'جنيه',
  geneih: 'جنيه',
  guinea: 'جنيه',
  elkash: 'كاش',
  elcash: 'كاش',
  tawfeer: 'توفير',
  tawfir: 'توفير',
  elakl: 'الأكل',
  akl: 'أكل',
  men: 'من',
  '3al': 'على',
  '3ala': 'على',
  ala: 'على',
};

export function expandArabizi(text: string): string {
  return text.replace(/[A-Za-z0-9']+/g, (word) => ARABIZI[word.toLowerCase()] ?? word);
}

function detectCurrency(token?: string | null): string | null {
  if (!token) return null;
  const t = token.trim().toLowerCase();
  if (/^(egp|le|l\.e\.?|pound|pounds|جنيه|جنيهات|ج\.?م\.?|جم|geneh|gineh|geneih|guinea)$/i.test(t)) return 'EGP';
  if (/^(usd|\$|us\$|dollar|dollars|دولار)$/i.test(t)) return 'USD';
  if (/^(eur|€|euro|euros|يورو)$/i.test(t)) return 'EUR';
  if (/^(sar|sr|riyal|riyals|ريال)$/i.test(t)) return 'SAR';
  if (/^(aed|dirham|dirhams|درهم)$/i.test(t)) return 'AED';
  return null;
}

function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}.]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function isArabicNumberWord(word: string): boolean {
  return (
    AR_ONES[word] != null ||
    AR_TEENS[word] != null ||
    AR_TENS[word] != null ||
    AR_HUNDREDS[word] != null ||
    AR_FRACTIONS[word] != null ||
    word === 'الف' ||
    word === 'ألف' ||
    word === 'الفين' ||
    word === 'ألفين'
  );
}

function bareArabicNumberWord(word: string): string {
  let current = word;
  for (const prefix of ['وال', 'بال', 'لل', 'ال', 'و', 'ب']) {
    if (current.startsWith(prefix) && current.length > prefix.length && isArabicNumberWord(current.slice(prefix.length))) {
      current = current.slice(prefix.length);
      break;
    }
  }
  return current;
}

/** Splits attached Egyptian prefixes so بمية and للتوفير can be read as words. */
export function splitArabicClitics(text: string): string {
  return text.replace(/\S+/g, (word) => {
    const bareNumber = bareArabicNumberWord(word);
    if (bareNumber !== word) return `${word.slice(0, word.length - bareNumber.length)} ${bareNumber}`;
    if (word.startsWith('لل') && word.length > 3) return `لل ${word.slice(2)}`;
    if (word.startsWith('ال') && word.length > 3) return word;
    return word;
  });
}

function consumeEnglishNumber(words: string[], start: number): { value: number; next: number } | null {
  let total = 0;
  let current = 0;
  let used = false;
  let i = start;
  let fraction: number | null = null;
  let fracDigits = 0;

  const peek = () => words[i];

  while (i < words.length) {
    const w = peek();
    if (fraction !== null) {
      if (EN_ONES[w] != null && EN_ONES[w] < 10) {
        fraction = fraction * 10 + EN_ONES[w];
        fracDigits += 1;
        i += 1;
        continue;
      }
      if (/^\d$/.test(w)) {
        fraction = fraction * 10 + Number(w);
        fracDigits += 1;
        i += 1;
        continue;
      }
      break;
    }

    if (w === 'and' && used) {
      i += 1;
      continue;
    }
    if ((w === 'a' || w === 'an') && !used) {
      const next = words[i + 1];
      if (next === 'hundred' || next === 'thousand' || next === 'million') {
        current += 1;
        used = true;
        i += 1;
        continue;
      }
      break;
    }
    if (EN_ONES[w] != null) {
      current += EN_ONES[w];
      used = true;
      i += 1;
      continue;
    }
    if (EN_TENS[w] != null) {
      current += EN_TENS[w];
      used = true;
      i += 1;
      continue;
    }
    if (w === 'hundred') {
      current = (current || 1) * 100;
      used = true;
      i += 1;
      continue;
    }
    if (w === 'thousand' || w === 'million') {
      const scale = w === 'thousand' ? 1000 : 1_000_000;
      total += (current || 1) * scale;
      current = 0;
      used = true;
      i += 1;
      continue;
    }
    if ((w === 'point' || w === 'dot') && used) {
      fraction = 0;
      i += 1;
      continue;
    }
    break;
  }

  if (!used) return null;
  let value = total + current;
  if (fraction !== null && fracDigits > 0) {
    value += fraction / 10 ** fracDigits;
  }
  return { value, next: i };
}

function arabicScaleValue(word: string): number | null {
  if (AR_HUNDREDS[word] != null) return AR_HUNDREDS[word];
  if (word === 'الف' || word === 'ألف') return 1000;
  if (word === 'الفين' || word === 'ألفين') return 2000;
  return null;
}

function consumeArabicNumber(words: string[], start: number): { value: number; next: number } | null {
  let total = 0;
  let current = 0;
  let used = false;
  let lastScale = 1;
  let i = start;

  const peekBare = (index: number) => {
    if (index >= words.length) return '';
    let w = bareArabicNumberWord(words[index]);
    if (w.startsWith('و') && w.length > 1) w = w.slice(1);
    return w;
  };

  while (i < words.length) {
    let w = bareArabicNumberWord(words[i]);
    if (w.startsWith('و') && w.length > 1 && used) w = w.slice(1);
    if ((w === 'و' || words[i] === 'و' || words[i] === 'ب') && used) {
      i += 1;
      continue;
    }
    if (words[i] === 'ب' && !used) {
      i += 1;
      continue;
    }
    if (AR_FRACTIONS[w] != null) {
      const fraction = AR_FRACTIONS[w];
      if (!used) {
        const nextScale = arabicScaleValue(peekBare(i + 1));
        current += nextScale != null ? fraction * nextScale : fraction;
        used = true;
        lastScale = nextScale != null ? nextScale : 1;
        i += nextScale != null ? 2 : 1;
        continue;
      }
      // After a scale, ونص / وربع is half or a quarter of that scale: ألف ونص = 1500.
      current += fraction * lastScale;
      used = true;
      i += 1;
      continue;
    }
    if (AR_ONES[w] != null) {
      current += AR_ONES[w];
      lastScale = 1;
      used = true;
      i += 1;
      continue;
    }
    if (AR_TEENS[w] != null) {
      current += AR_TEENS[w];
      lastScale = 1;
      used = true;
      i += 1;
      continue;
    }
    if (AR_TENS[w] != null) {
      current += AR_TENS[w];
      lastScale = 1;
      used = true;
      i += 1;
      continue;
    }
    if (AR_HUNDREDS[w] != null) {
      current += AR_HUNDREDS[w];
      lastScale = 100;
      used = true;
      i += 1;
      continue;
    }
    if (w === 'الف' || w === 'ألف') {
      total += (current || 1) * 1000;
      current = 0;
      lastScale = 1000;
      used = true;
      i += 1;
      continue;
    }
    if (w === 'الفين' || w === 'ألفين') {
      total += 2000;
      current = 0;
      lastScale = 1000;
      used = true;
      i += 1;
      continue;
    }
    break;
  }

  if (!used) return null;
  return { value: total + current, next: i };
}

/** Turns spoken number words into digits so amounts can be read the same way as typed numbers. */
export function spokenNumbersToDigits(text: string): string {
  const words = wordsOf(splitArabicClitics(text));
  if (!words.length) return text;
  const out: string[] = [];
  let i = 0;
  while (i < words.length) {
    const en = consumeEnglishNumber(words, i);
    const ar = consumeArabicNumber(words, i);
    const picked = en && ar ? (en.next >= ar.next ? en : ar) : en || ar;
    if (picked && picked.next > i) {
      out.push(String(picked.value));
      i = picked.next;
      continue;
    }
    out.push(words[i]);
    i += 1;
  }
  return out.join(' ');
}

function detectType(text: string): 'expense' | 'income' | 'transfer' {
  const lower = text.toLowerCase();

  const transfer =
    /\b(transfer|transferred|move|moved|send|sent)\b/.test(lower) ||
    /\bfrom\b.+\bto\b/.test(lower) ||
    /(حولت|حوّلت|تحويل|نقلت|انقل|حوّل)/.test(text);
  if (transfer && !/\b(card purchase|bought|spent|paid for)\b/.test(lower)) {
    return 'transfer';
  }

  const income =
    /\b(salary|paycheck|payroll|bonus|refund|cashback|received|deposited|earned|income|got paid)\b/.test(lower) ||
    /\b(got|received)\b.+\b(salary|bonus|refund|pay|payment)\b/.test(lower) ||
    /(راتب|مرتب|مكافأة|مكافاه|استلمت|قبضت|جالي|جالى|مرتبى|مرتبي|دخلي)/.test(text);
  if (income && !/\b(spent|paid for|bought)\b/.test(lower)) {
    return 'income';
  }

  return 'expense';
}

function extractDate(text: string): string {
  const lower = text.toLowerCase();
  const today = todayYMD();
  if (/\byesterday\b/.test(lower) || /أمس|امبارح|امبارح/.test(text)) {
    const d = new Date(`${today}T12:00:00`);
    d.setDate(d.getDate() - 1);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  const iso = text.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  return today;
}

function looksLikeCardTail(text: string, amountText: string, index: number): boolean {
  if (!/^\d{4}$/.test(amountText.replace(/,/g, ''))) return false;
  const before = text.slice(Math.max(0, index - 24), index).toLowerCase();
  return /(card|ending|visa|mastercard|بطاقة|تنتهي)/.test(before);
}

function extractAmountAndCurrency(text: string): { amount: number | null; currency: string | null } {
  const cleaned = text.replace(/\b(balance|remaining|limit|رصيد|الحد)\b[^.]*/gi, ' ');
  const re = /(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/g;
  let match: RegExpExecArray | null;
  const candidates: { amount: number; currency: string | null; index: number }[] = [];

  while ((match = re.exec(cleaned))) {
    const raw = match[1];
    const amount = Number(raw.replace(/,/g, ''));
    if (!Number.isFinite(amount) || amount <= 0) continue;
    if (amount >= 2020 && amount <= 2035 && !raw.includes('.')) continue;
    if (looksLikeCardTail(cleaned, raw, match.index)) continue;
    const after = cleaned.slice(match.index + raw.length, match.index + raw.length + 16);
    const before = cleaned.slice(Math.max(0, match.index - 16), match.index);
    const currency =
      detectCurrency(after.trim().split(/\s+/)[0]) ||
      detectCurrency(before.trim().split(/\s+/).pop()) ||
      null;
    candidates.push({ amount, currency, index: match.index });
  }

  if (!candidates.length) return { amount: null, currency: null };
  const withCurrency = candidates.find((c) => c.currency);
  const picked = withCurrency || candidates[0];
  return { amount: picked.amount, currency: picked.currency };
}

type Alias = {
  needle: string;
  type: PaymentSourceType;
  id: string;
  label: string;
  debitOnly: boolean;
};

function aliasesFor(accounts: DebitAccount[], cards: CreditCardComputed[]): Alias[] {
  const list: Alias[] = [];
  for (const acc of accounts) {
    const names = [acc.name, acc.bank_name, acc.account_type === 'cash' ? 'cash' : '', acc.account_type === 'wallet' ? 'wallet' : '']
      .map((n) => n.trim().toLowerCase())
      .filter((n) => n.length >= 2);
    if (acc.account_type === 'cash') names.push('cash', 'نقدي', 'كاش', 'فلوس');
    if (acc.account_type === 'wallet') names.push('wallet', 'محفظة', 'محفظه');
    if (acc.account_type === 'savings') names.push('savings', 'توفير', 'التوفير');
    if (acc.account_type === 'checking') names.push('checking', 'جاري', 'الجاري');
    for (const needle of Array.from(new Set(names))) {
      list.push({ needle, type: 'debit', id: acc.id, label: acc.name, debitOnly: true });
    }
  }
  for (const card of cards) {
    const names = [card.name, card.bank_name, card.last_four, 'card', 'visa', 'mastercard', 'بطاقة']
      .map((n) => n.trim().toLowerCase())
      .filter((n) => n.length >= 2);
    for (const needle of Array.from(new Set(names))) {
      list.push({ needle, type: 'credit_card', id: card.id, label: card.name, debitOnly: false });
    }
  }
  return list.sort((a, b) => b.needle.length - a.needle.length);
}

function stripArabicArticle(text: string): string {
  return text.replace(/(^|\s)ال/g, '$1');
}

function findAlias(text: string, aliases: Alias[], debitOnly = false): Alias | null {
  if (!text.trim()) return null;
  const hay = ` ${stripArabicArticle(text.toLowerCase())} `;
  for (const alias of aliases) {
    if (debitOnly && !alias.debitOnly) continue;
    const needle = alias.needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|[^\\p{L}\\p{N}])${needle}(?:$|[^\\p{L}\\p{N}])`, 'iu');
    if (re.test(hay)) return alias;
  }
  return null;
}

function untilNextAccountMarker(text: string): string {
  return text.split(/\b(?:to|into|from)\b|(?:إلى|الى|لل|من)|(?:^|\s)ل(?=\s)/i)[0]?.trim() || text.trim();
}

function sliceAfterTo(text: string): string | null {
  return (
    sliceAfter(text, /(?:^|\s)(?:إلى|الى|لل|to|into)\s+/i) ||
    sliceAfter(text, /(?:^|\s)ل\s+/i)
  );
}

function mentionsInOrder(text: string, aliases: Alias[], debitOnly: boolean): Alias[] {
  const hay = stripArabicArticle(text.toLowerCase());
  const found: { alias: Alias; index: number }[] = [];
  const seen = new Set<string>();
  for (const alias of aliases) {
    if (debitOnly && !alias.debitOnly) continue;
    if (seen.has(alias.id)) continue;
    const needle = stripArabicArticle(alias.needle);
    const index = hay.indexOf(needle);
    if (index < 0) continue;
    seen.add(alias.id);
    found.push({ alias, index });
  }
  return found.sort((a, b) => a.index - b.index).map((item) => item.alias);
}

function sliceAfter(text: string, marker: RegExp): string | null {
  const m = text.match(marker);
  if (!m || m.index == null) return null;
  return text.slice(m.index + m[0].length).trim();
}

function guessCategory(title: string, text: string, type: 'expense' | 'income' | 'transfer'): string {
  if (type === 'transfer') return 'Transfer';
  const hay = `${title} ${text}`.toLowerCase();
  if (type === 'income') {
    if (/salary|payroll|paycheck|راتب|مرتب/.test(hay)) return 'Salary';
    if (/bonus|مكافأة|مكافاه/.test(hay)) return 'Bonus';
    if (/freelance|consult/.test(hay)) return 'Freelance';
    if (/dividend|yield|interest|عائد|فائدة/.test(hay)) return 'Investment Return';
    return 'Other';
  }
  if (/grocer|supermarket|carrefour|كارفور|سوق|سوبر|طلبات البيت/.test(hay)) return 'Groceries';
  if (/coffee|cafe|restaurant|lunch|dinner|breakfast|food|مطعم|قهوة|كافيه|اكل|أكل|فطار|غدا|عشا/.test(hay)) return 'Food & Dining';
  if (/uber|careem|taxi|fuel|gas|petrol|metro|bus|مواصلات|بنزين|تاكسي/.test(hay)) return 'Transport & Fuel';
  if (/electric|water|gas bill|internet|phone|bill|كهرباء|مياه|فاتورة|نت/.test(hay)) return 'Bills & Utilities';
  if (/netflix|spotify|subscription|اشتراك/.test(hay)) return 'Subscriptions';
  if (/shop|amazon|noon|clothes|تسوق/.test(hay)) return 'Shopping';
  if (/pharmacy|doctor|hospital|clinic|صيدلية|دكتور|مستشفى/.test(hay)) return 'Health';
  return 'Other';
}

function extractTitle(text: string, type: 'expense' | 'income' | 'transfer', category: string): string {
  if (type === 'transfer') return 'Account transfer';
  if (type === 'income') {
    const hay = `${text} ${text.toLowerCase()}`;
    if (/salary|راتب|مرتب/.test(hay)) return 'Salary';
    if (/bonus|مكافأة|مكافاه/.test(hay)) return 'Bonus';
    return category === 'Other' ? 'Income' : category;
  }
  const after =
    sliceAfter(text, /\b(?:on|for|at)\b\s+/i) ||
    sliceAfter(text, /(?:على|في|عند)\s+/);
  if (after) {
    const cleaned = after
      .replace(/\b(from|with|using|into|to|yesterday|today)\b.*$/i, '')
      .replace(/(من|بواسطة|إلى|الى).*$/, '')
      .replace(/\d+(?:\.\d+)?/g, '')
      .replace(/\b(egp|usd|pounds?|dollars?|جنيه)\b/gi, '')
      .trim();
    if (cleaned.length >= 2) {
      return cleaned.replace(/\b\w/g, (ch) => ch.toUpperCase()).slice(0, 42);
    }
  }
  return category;
}

export function parseVoiceTransaction(
  heard: string,
  options: {
    creditCards: CreditCardComputed[];
    debitAccounts: DebitAccount[];
    baseCurrency: string;
  }
): ParsedVoiceTransaction {
  const raw = heard.trim();
  const hinted = expandArabizi(raw);
  const prepared = splitArabicClitics(normalizeDigits(hinted).replace(/\s+/g, ' ').trim());
  const normalized = spokenNumbersToDigits(prepared);
  const type = detectType(raw + ' ' + hinted + ' ' + prepared + ' ' + normalized);
  const { amount, currency } = extractAmountAndCurrency(normalized);
  const aliases = aliasesFor(options.debitAccounts, options.creditCards);
  const date = extractDate(raw);

  let fromType: PaymentSourceType | null = null;
  let fromId: string | null = null;
  let fromLabel: string | null = null;
  let toId: string | null = null;
  let toLabel: string | null = null;

  if (type === 'transfer') {
    const fromPart = untilNextAccountMarker(
      sliceAfter(normalized, /\bfrom\b\s+/i) || sliceAfter(prepared, /(?:^|\s)من\s+/) || ''
    );
    const toPart = untilNextAccountMarker(
      sliceAfter(normalized, /\b(?:to|into)\b\s+/i) || sliceAfterTo(prepared) || sliceAfterTo(raw) || ''
    );
    const fromHit = findAlias(fromPart, aliases, true);
    const toHit = findAlias(toPart, aliases, true);
    if (fromHit) {
      fromType = 'debit';
      fromId = fromHit.id;
      fromLabel = fromHit.label;
    }
    if (toHit && toHit.id !== fromId) {
      toId = toHit.id;
      toLabel = toHit.label;
    }
    if (!fromId || !toId) {
      const unique = mentionsInOrder(prepared, aliases, true);
      if (!fromId && unique[0]) {
        fromType = 'debit';
        fromId = unique[0].id;
        fromLabel = unique[0].label;
      }
      if (!toId) {
        const other = unique.find((alias) => alias.id !== fromId);
        if (other) {
          toId = other.id;
          toLabel = other.label;
        }
      }
    }
  } else if (type === 'income') {
    const into = sliceAfter(normalized, /\b(?:into|to|in)\b\s+/i) || sliceAfter(raw, /(?:في|على|إلى|الى)\s+/);
    const hit = findAlias(into || normalized, aliases, true);
    if (hit) {
      toId = hit.id;
      toLabel = hit.label;
    }
  } else {
    const paid =
      sliceAfter(normalized, /\b(?:from|with|using|on my|on the)\b\s+/i) ||
      sliceAfter(prepared, /(?:^|\s)(?:من|بال)\s+/) ||
      sliceAfter(prepared, /(?:^|\s)ب(?=\S)/);
    const hit = findAlias(paid || prepared, aliases, false) || findAlias(prepared, aliases, false);
    if (hit) {
      fromType = hit.type;
      fromId = hit.id;
      fromLabel = hit.label;
    }
  }

  const category = guessCategory('', raw + ' ' + hinted + ' ' + prepared + ' ' + normalized, type);
  const title = extractTitle(prepared, type, category);
  const needsAccount =
    type === 'transfer' ? !fromId || !toId : type === 'income' ? !toId : !fromId;

  return {
    type,
    amount,
    currency_code: currency || options.baseCurrency,
    title,
    category: type === 'expense' && category === 'Other' ? guessCategory(title, raw, type) : category,
    date,
    from_account_type: fromType,
    from_account_id: fromId,
    from_account_label: fromLabel,
    to_account_id: toId,
    to_account_label: toLabel,
    heard: raw,
    needs_account: needsAccount,
  };
}
