import { useMemo } from 'react';
import { Platform, StyleSheet, useColorScheme } from 'react-native';
import { useAppearance } from './appearance';

/**
 * Transit Timetable palette.
 *
 * Cool alabaster enamel surfaces, deep obsidian departure boards, electric
 * cobalt primary signal, and high-contrast tabular money roles:
 *   card      -> indigo      (credit card bills and card payment plans)
 *   payLater  -> cyan-blue   (ValU, Sympl, Souhoola, Contact)
 *   loan      -> terracotta  (personal and auto loans)
 *   savings   -> cobalt      (certificates, savings)
 *   gold      -> amber
 *   income    -> emerald, due/urgent -> vermilion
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
  board: string;
  boardSurface: string;
  boardInk: string;
  boardInk2: string;
  boardLine: string;
  note: string;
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
  bg: '#F4F5F7',
  surface: '#FFFFFF',
  surfaceAlt: '#ECEFF3',
  well: '#EBEEF2',
  separator: '#DFE3EA',
  border: '#CDD4DF',
  ink: '#0F1115',
  ink2: '#475061',
  ink3: '#647084',
  tint: '#1D4ED8',
  tintSoft: '#DBEAFE',
  onTint: '#FFFFFF',
  board: '#0F1115',
  boardSurface: '#1B202B',
  boardInk: '#F8FAFC',
  boardInk2: '#94A3B8',
  boardLine: '#232836',
  note: '#FFFFFF',
  noteInk: '#0F1115',
  noteInk2: '#525A69',
  noteLine: '#DFE3EA',
  income: '#059669',
  incomeSoft: '#D1FAE5',
  due: '#E11D48',
  dueSoft: '#FFE4E6',
  warn: '#D97706',
  warnSoft: '#FEF3C7',
  card: '#4F46E5',
  cardSoft: '#E0E7FF',
  payLater: '#0284C7',
  payLaterSoft: '#E0F2FE',
  loan: '#C2410C',
  loanSoft: '#FFEDD5',
  savings: '#1D4ED8',
  savingsSoft: '#DBEAFE',
  gold: '#B45309',
  goldSoft: '#FEF3C7',
  fund: '#0369A1',
  fundSoft: '#E0F2FE',
  property: '#4D7C0F',
  propertySoft: '#ECFCCB',
  shadow: '#0F1115',
  overlay: 'rgba(15,17,21,0.48)',
};

const dark: Palette = {
  scheme: 'dark',
  bg: '#0B0E14',
  surface: '#141821',
  surfaceAlt: '#181E29',
  well: '#1E2533',
  separator: '#242C3D',
  border: '#313C52',
  ink: '#F1F5F9',
  ink2: '#94A3B8',
  ink3: '#64748B',
  tint: '#60A5FA',
  tintSoft: '#172554',
  onTint: '#081226',
  board: '#161C28',
  boardSurface: '#222B3C',
  boardInk: '#F8FAFC',
  boardInk2: '#94A3B8',
  boardLine: '#293347',
  note: '#141821',
  noteInk: '#F8FAFC',
  noteInk2: '#94A3B8',
  noteLine: '#242C3D',
  income: '#34D399',
  incomeSoft: '#064E3B',
  due: '#FB7185',
  dueSoft: '#4C0519',
  warn: '#FBBF24',
  warnSoft: '#451A03',
  card: '#818CF8',
  cardSoft: '#1E1B4B',
  payLater: '#38BDF8',
  payLaterSoft: '#082F49',
  loan: '#FB923C',
  loanSoft: '#431407',
  savings: '#60A5FA',
  savingsSoft: '#172554',
  gold: '#FBBF24',
  goldSoft: '#451A03',
  fund: '#38BDF8',
  fundSoft: '#082F49',
  property: '#A3E635',
  propertySoft: '#1A2E05',
  shadow: '#000000',
  overlay: 'rgba(0,0,0,0.64)',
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
export const radius = { sm: 8, md: 12, lg: 16, xl: 20, pill: 999 };

/** Swiss transit-inspired type scale (pt). */
export const type = {
  display: { fontSize: 42, fontWeight: '800' as const, letterSpacing: -1.4 },
  title1: { fontSize: 28, fontWeight: '800' as const, letterSpacing: -0.7 },
  title2: { fontSize: 20, fontWeight: '700' as const, letterSpacing: -0.4 },
  title3: { fontSize: 17, fontWeight: '700' as const, letterSpacing: -0.2 },
  body: { fontSize: 16, fontWeight: '400' as const },
  bodyStrong: { fontSize: 15, fontWeight: '600' as const },
  callout: { fontSize: 14, fontWeight: '600' as const },
  subhead: { fontSize: 14, fontWeight: '400' as const },
  footnote: { fontSize: 13, fontWeight: '400' as const },
  caption: { fontSize: 12, fontWeight: '600' as const },
};

export const tabular = { fontVariant: ['tabular-nums' as const] };

export function softShadow(c: Palette) {
  return Platform.select({
    ios: {
      shadowColor: c.shadow,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: c.scheme === 'dark' ? 0.45 : 0.08,
      shadowRadius: 20,
    },
    android: { elevation: 6 },
    default: {
      shadowColor: c.shadow,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: c.scheme === 'dark' ? 0.45 : 0.08,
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

/** Fixed accent hues for card faces and section markers (always legible with white ink). */
export const noteArt = {
  card: '#111827',
  payLater: '#0C4A6E',
  loan: '#7C2D12',
  savings: '#1E3A8A',
  gold: '#78350F',
  tint: '#1D4ED8',
};
