import { useMemo } from 'react';
import { Platform, StyleSheet, useColorScheme } from 'react-native';
import { useAppearance } from './appearance';

/**
 * Banknote Security Print palette.
 *
 * Grounds are cool security paper (never cream, never pure black). Each kind
 * of money wears its own note colour everywhere it appears:
 *   card      -> violet      (credit card bills and card payment plans)
 *   payLater  -> petrol blue (ValU, Sympl, Souhoola, Contact)
 *   loan      -> sienna      (personal and auto loans)
 *   savings   -> blue        (certificates, funds, property)
 *   gold      -> ochre
 *   income    -> green, due/negative -> red
 */
export type Palette = {
  scheme: 'light' | 'dark';
  bg: string;
  surface: string;
  surfaceAlt: string;
  well: string;
  separator: string;
  border: string;
  ink: string;
  ink2: string;
  ink3: string;
  tint: string;
  tintSoft: string;
  onTint: string;
  note: string; // headline note field
  noteInk: string;
  noteInk2: string;
  noteLine: string;
  income: string;
  incomeSoft: string;
  due: string;
  dueSoft: string;
  warn: string;
  warnSoft: string;
  card: string;
  cardSoft: string;
  payLater: string;
  payLaterSoft: string;
  loan: string;
  loanSoft: string;
  savings: string;
  savingsSoft: string;
  gold: string;
  goldSoft: string;
  fund: string;
  fundSoft: string;
  property: string;
  propertySoft: string;
  shadow: string;
  overlay: string;
};

const light: Palette = {
  scheme: 'light',
  bg: '#F1F4F0',
  surface: '#FFFFFF',
  surfaceAlt: '#F7F9F6',
  well: '#E6ECE6',
  separator: '#E1E7E1',
  border: '#D5DDD5',
  ink: '#13211D',
  ink2: '#46564F',
  ink3: '#5E6E68',
  tint: '#1A6B57',
  tintSoft: '#DCEDE6',
  onTint: '#FFFFFF',
  note: '#1A6B57',
  noteInk: '#FFFFFF',
  noteInk2: '#CFE6DC',
  noteLine: 'rgba(255,255,255,0.22)',
  income: '#17784A',
  incomeSoft: '#DDF1E5',
  due: '#BF3129',
  dueSoft: '#FBE4E1',
  warn: '#9A5A0B',
  warnSoft: '#F8EBD3',
  card: '#6A3EA1',
  cardSoft: '#EEE6F8',
  payLater: '#17708F',
  payLaterSoft: '#DDEFF5',
  loan: '#AD4D24',
  loanSoft: '#F8E6DC',
  savings: '#2C4FA6',
  savingsSoft: '#E2E9FA',
  gold: '#8C6210',
  goldSoft: '#F5ECD3',
  fund: '#2F6FBF',
  fundSoft: '#E0EBF8',
  property: '#5B6820',
  propertySoft: '#ECEFD8',
  shadow: '#0B1A15',
  overlay: 'rgba(10,20,16,0.45)',
};

const dark: Palette = {
  scheme: 'dark',
  bg: '#0D1512',
  surface: '#16201C',
  surfaceAlt: '#1A2521',
  well: '#22302A',
  separator: '#25332D',
  border: '#2E3E37',
  ink: '#E9F0EC',
  ink2: '#B0BFB8',
  ink3: '#8C9C95',
  tint: '#56C09F',
  tintSoft: '#1D3A30',
  onTint: '#062118',
  note: '#14473A',
  noteInk: '#F2FAF6',
  noteInk2: '#A9D6C4',
  noteLine: 'rgba(200,255,230,0.16)',
  income: '#5CCB8F',
  incomeSoft: '#173326',
  due: '#F27A6E',
  dueSoft: '#3A1D1A',
  warn: '#E2A64C',
  warnSoft: '#35280F',
  card: '#B395E8',
  cardSoft: '#2A2140',
  payLater: '#62BCD9',
  payLaterSoft: '#14303A',
  loan: '#E89268',
  loanSoft: '#38231A',
  savings: '#8DA6F0',
  savingsSoft: '#1D2640',
  gold: '#DDB459',
  goldSoft: '#33290F',
  fund: '#7EAEEB',
  fundSoft: '#172A3F',
  property: '#B9C66C',
  propertySoft: '#2A3014',
  shadow: '#000000',
  overlay: 'rgba(0,0,0,0.6)',
};

export const palettes = { light, dark };

export function usePalette(): Palette {
  const system = useColorScheme();
  const { forced } = useAppearance();
  const scheme = forced ?? system;
  return scheme === 'dark' ? dark : light;
}

/** Build a StyleSheet from the active palette; rebuilt only when the scheme flips. */
export function useThemedStyles<T extends Record<string, object>>(
  factory: (c: Palette) => T
): T {
  const c = usePalette();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => StyleSheet.create(factory(c) as any) as T, [c]);
}

export const space = { xxs: 4, xs: 8, sm: 12, md: 16, lg: 20, xl: 28, xxl: 40 };
export const radius = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 };

/** Type scale (pt). Body 16 keeps Android and iOS close; 11 is the floor. */
export const type = {
  display: { fontSize: 44, fontWeight: '700' as const, letterSpacing: -1.2 },
  title1: { fontSize: 28, fontWeight: '700' as const, letterSpacing: -0.5 },
  title2: { fontSize: 22, fontWeight: '700' as const, letterSpacing: -0.3 },
  title3: { fontSize: 18, fontWeight: '600' as const, letterSpacing: -0.2 },
  body: { fontSize: 16, fontWeight: '400' as const },
  bodyStrong: { fontSize: 16, fontWeight: '600' as const },
  callout: { fontSize: 15, fontWeight: '500' as const },
  subhead: { fontSize: 14, fontWeight: '400' as const },
  footnote: { fontSize: 13, fontWeight: '400' as const },
  caption: { fontSize: 12, fontWeight: '500' as const },
};

export const tabular = { fontVariant: ['tabular-nums' as const] };

export function softShadow(c: Palette) {
  return Platform.select({
    ios: {
      shadowColor: c.shadow,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: c.scheme === 'dark' ? 0.4 : 0.1,
      shadowRadius: 20,
    },
    android: { elevation: 6 },
    default: {
      shadowColor: c.shadow,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: c.scheme === 'dark' ? 0.4 : 0.1,
      shadowRadius: 20,
    },
  });
}

export type MoneyKind =
  | 'card'
  | 'payLater'
  | 'loan'
  | 'savings'
  | 'gold'
  | 'fund'
  | 'property'
  | 'income'
  | 'due'
  | 'neutral';

export function kindColors(c: Palette, kind: MoneyKind): { fg: string; bg: string } {
  switch (kind) {
    case 'card':
      return { fg: c.card, bg: c.cardSoft };
    case 'payLater':
      return { fg: c.payLater, bg: c.payLaterSoft };
    case 'loan':
      return { fg: c.loan, bg: c.loanSoft };
    case 'savings':
      return { fg: c.savings, bg: c.savingsSoft };
    case 'gold':
      return { fg: c.gold, bg: c.goldSoft };
    case 'fund':
      return { fg: c.fund, bg: c.fundSoft };
    case 'property':
      return { fg: c.property, bg: c.propertySoft };
    case 'income':
      return { fg: c.income, bg: c.incomeSoft };
    case 'due':
      return { fg: c.due, bg: c.dueSoft };
    default:
      return { fg: c.ink2, bg: c.well };
  }
}

/** Fixed note hues used for card art (same in both schemes, white text on top). */
export const noteArt = {
  card: '#4E2D80',
  payLater: '#0F5670',
  loan: '#86391A',
  savings: '#1F3C86',
  gold: '#6E4C0C',
  tint: '#14574A',
};
