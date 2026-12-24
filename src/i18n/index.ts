/**
 * Tiny translation layer.
 *
 * Strings are written in English and wrapped in t(): t('Left to spend this month').
 * The English text is the key; Arabic comes from ./ar. Anything not yet
 * translated falls back to English, so a missing entry never breaks a screen.
 * Placeholders use braces: t('{a} marked paid', { a: name }).
 *
 * The language is read synchronously when this module loads, so labels built
 * at module level (option lists, type names) come out in the right language.
 * Switching language therefore reloads the app instead of re-rendering it.
 */
import { DevSettings, I18nManager, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { getLocales } from 'expo-localization';
import { AR } from './ar';

export type Lang = 'en' | 'ar';
export type LangPref = 'system' | Lang;

const PREF_KEY = 'finance_language_pref_v1';
const RTL_ATTEMPT_KEY = 'finance_rtl_attempt_v1';

function readRaw(key: string): string | null {
  try {
    if (Platform.OS === 'web') return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    return SecureStore.getItem(key);
  } catch {
    return null;
  }
}

function writeRaw(key: string, value: string | null) {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage === 'undefined') return;
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } else if (value === null) {
      SecureStore.deleteItemAsync(key).catch(() => {});
    } else {
      SecureStore.setItem(key, value);
    }
  } catch {}
}

export function deviceLang(): Lang {
  try {
    return getLocales()[0]?.languageCode === 'ar' ? 'ar' : 'en';
  } catch {
    return 'en';
  }
}

function readPref(): LangPref {
  const raw = readRaw(PREF_KEY);
  return raw === 'en' || raw === 'ar' ? raw : 'system';
}

export function resolveLang(pref: LangPref): Lang {
  return pref === 'system' ? deviceLang() : pref;
}

const currentPref: LangPref = readPref();
const currentLang: Lang = resolveLang(currentPref);

if (Platform.OS === 'web' && typeof document !== 'undefined') {
  document.documentElement.dir = currentLang === 'ar' ? 'rtl' : 'ltr';
  document.documentElement.lang = currentLang;
}

export function getLang(): Lang {
  return currentLang;
}

export function getLangPref(): LangPref {
  return currentPref;
}

export function isRTL(): boolean {
  return currentLang === 'ar';
}

export function t(text: string, params?: Record<string, string | number | null | undefined>): string {
  const out = currentLang === 'ar' ? AR[text] ?? text : text;
  if (!params) return out;
  return out.replace(/\{(\w+)\}/g, (m, k) => (params[k] != null ? String(params[k]) : m));
}

/** Day-count label for badges. Arabic uses the dual and the 11+ singular. */
export function tDayCount(days: number, kind: 'badge' | 'in' = 'badge'): string {
  if (currentLang !== 'ar') {
    if (kind === 'in') return days === 1 ? t('in 1 day') : t('in {a} days', { a: days });
    return days === 1 ? t('1 DAY') : t('{a} DAYS', { a: days });
  }
  if (kind === 'in') {
    if (days === 1) return 'بعد يوم';
    if (days === 2) return 'بعد يومين';
    if (days >= 3 && days <= 10) return `بعد ${days} أيام`;
    return `بعد ${days} يومًا`;
  }
  if (days === 1) return t('1 DAY');
  if (days === 2) return 'يومان';
  if (days >= 3 && days <= 10) return `${days} أيام`;
  return `${days} يومًا`;
}

/** Show stored default names in the current language. Custom names stay as typed. */
export function displayName(name: string): string {
  const cleaned = name.replace(/\s*Vault$/i, '').trim();
  if (cleaned === 'Personal' || cleaned === 'Cash' || cleaned === 'Salary') return t(cleaned);
  return cleaned || name;
}

/** Icons that point "forward" or "back" swap sides in Arabic. */
export function dirIcon<T extends string>(name: T): T {
  if (currentLang !== 'ar') return name;
  if (name.includes('back')) return name.replace('back', 'forward') as T;
  if (name.includes('forward')) return name.replace('forward', 'back') as T;
  return name;
}

async function reloadApp(): Promise<boolean> {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') window.location.reload();
    return true;
  }
  try {
    const Updates = await import('expo-updates');
    await Updates.reloadAsync();
    return true;
  } catch {
    if (__DEV__) {
      DevSettings.reload();
      return true;
    }
    return false;
  }
}

function setNativeDirection(lang: Lang) {
  if (Platform.OS === 'web') return;
  const rtl = lang === 'ar';
  I18nManager.allowRTL(rtl);
  I18nManager.forceRTL(rtl);
}

/**
 * Native layout direction follows I18nManager, which only applies after a
 * reload. If it doesn't match the language (first launch on an Arabic phone,
 * or the phone's language changed), fix it once. The attempt flag stops a
 * reload loop where the override is ignored, such as in Expo Go.
 */
export async function alignLayoutDirection(): Promise<void> {
  if (Platform.OS === 'web') return;
  const wantRTL = currentLang === 'ar';
  if (I18nManager.isRTL === wantRTL) {
    writeRaw(RTL_ATTEMPT_KEY, null);
    return;
  }
  if (readRaw(RTL_ATTEMPT_KEY) === currentLang) return;
  writeRaw(RTL_ATTEMPT_KEY, currentLang);
  setNativeDirection(currentLang);
  await reloadApp();
}

/**
 * Saves the choice and reloads so every label and the layout direction switch.
 * Returns false if the app could not reload itself; the person then needs to
 * reopen it.
 */
export async function setLanguagePref(pref: LangPref): Promise<boolean> {
  writeRaw(PREF_KEY, pref === 'system' ? null : pref);
  writeRaw(RTL_ATTEMPT_KEY, null);
  setNativeDirection(resolveLang(pref));
  return reloadApp();
}
