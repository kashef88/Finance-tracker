import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { parseVoiceTransaction, ParsedVoiceTransaction } from '@/src/services/voiceTransactionParser';
import { canReplaySpeechOnWeb } from '@/src/services/webSpeechCapture';
import { deviceLang } from '@/src/i18n';
import type { CreditCardComputed, DebitAccount } from '@/src/types/finance';
import type { ExpoSpeechRecognitionOptions } from 'expo-speech-recognition';

type SpeechModule = typeof import('expo-speech-recognition');

export type SpeechChoice = 'both' | 'en' | 'ar';

const SPEECH_PREF_KEY = 'finance_speech_choice_v1';

let cached: SpeechModule | null | undefined;
let localeCache: { en?: string; ar?: string } = {};

/** Loads speech recognition only when needed, so Expo Go can still open the rest of the app. */
export function getSpeechRecognition(): SpeechModule | null {
  if (cached !== undefined) return cached;
  try {
    // Native module is missing in Expo Go; a development build or store build includes it.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cached = require('expo-speech-recognition') as SpeechModule;
  } catch {
    cached = null;
  }
  return cached;
}

/** Speech locales are independent of the app language. */
export function speechLocale(choice: 'en' | 'ar'): string {
  return choice === 'ar' ? 'ar-EG' : 'en-US';
}

function localeCandidates(choice: 'en' | 'ar'): string[] {
  return choice === 'ar' ? ['ar-EG', 'ar-SA', 'ar-AE', 'ar'] : ['en-US', 'en-GB', 'en-AU', 'en'];
}

function normalizeLocale(locale: string): string {
  return locale.replace(/_/g, '-');
}

/** Picks a locale the device actually supports, still ignoring the app UI language. */
export async function resolveSpeechLocale(choice: 'en' | 'ar'): Promise<string> {
  if (localeCache[choice]) return localeCache[choice]!;
  const preferred = speechLocale(choice);
  if (Platform.OS === 'web') {
    localeCache[choice] = preferred;
    return preferred;
  }
  const speech = getSpeechRecognition();
  try {
    const supported = await speech?.ExpoSpeechRecognitionModule.getSupportedLocales({});
    const locales = (supported?.locales ?? []).map(normalizeLocale);
    if (locales.length) {
      const lower = locales.map((locale) => locale.toLowerCase());
      for (const candidate of localeCandidates(choice)) {
        const index = lower.findIndex(
          (locale) => locale === candidate.toLowerCase() || locale.startsWith(`${candidate.toLowerCase()}-`)
        );
        if (index >= 0) {
          localeCache[choice] = locales[index];
          return locales[index];
        }
      }
      const prefix = choice === 'ar' ? 'ar' : 'en';
      const fallback = locales.find((locale) => locale.toLowerCase() === prefix || locale.toLowerCase().startsWith(`${prefix}-`));
      if (fallback) {
        localeCache[choice] = fallback;
        return fallback;
      }
    }
  } catch {
    // Keep the preferred Egyptian Arabic / US English tags.
  }
  localeCache[choice] = preferred;
  return preferred;
}

export function canRecordForBothLanguages(): boolean {
  const speech = getSpeechRecognition();
  try {
    return !!speech?.ExpoSpeechRecognitionModule.supportsRecording();
  } catch {
    return false;
  }
}

/** Both languages from one utterance: native clip replay, or desktop web clip replay. */
export function canHearBothLanguages(): boolean {
  if (Platform.OS === 'web') return canReplaySpeechOnWeb();
  return canRecordForBothLanguages();
}

function readSpeechPref(): SpeechChoice | null {
  try {
    const raw =
      Platform.OS === 'web'
        ? typeof localStorage !== 'undefined'
          ? localStorage.getItem(SPEECH_PREF_KEY)
          : null
        : SecureStore.getItem(SPEECH_PREF_KEY);
    return raw === 'both' || raw === 'en' || raw === 'ar' ? raw : null;
  } catch {
    return null;
  }
}

export function saveSpeechChoice(choice: SpeechChoice) {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') localStorage.setItem(SPEECH_PREF_KEY, choice);
      return;
    }
    SecureStore.setItem(SPEECH_PREF_KEY, choice);
  } catch {
    // Preference is optional.
  }
}

/** Default listen language never follows the in-app English/Arabic switch. */
export function defaultSpeechChoice(bothAvailable: boolean): SpeechChoice {
  const saved = readSpeechPref();
  if (bothAvailable) return saved === 'en' || saved === 'ar' ? saved : 'both';
  if (saved === 'en' || saved === 'ar') return saved;
  return deviceLang() === 'ar' ? 'ar' : 'en';
}

/** Live microphone pass. When Both is selected, the clip is saved so each locale can transcribe it. */
export function liveListenOptions(choice: 'en' | 'ar', recordBoth: boolean, lang = speechLocale(choice)): ExpoSpeechRecognitionOptions {
  return {
    lang,
    interimResults: true,
    continuous: false,
    maxAlternatives: 5,
    iosTaskHint: 'dictation',
    requiresOnDeviceRecognition: false,
    volumeChangeEventOptions: { enabled: true, intervalMillis: 80 },
    ...(recordBoth
      ? {
          recordingOptions: {
            persist: true,
            outputSampleRate: 16000,
            outputEncoding: 'pcmFormatInt16' as const,
          },
        }
      : null),
  };
}

/** Second pass over the saved clip. Network recognition is allowed so Arabic still works if the on-device model is missing. */
export function fileListenOptions(uri: string, choice: 'en' | 'ar', lang = speechLocale(choice)): ExpoSpeechRecognitionOptions {
  const speech = getSpeechRecognition();
  return {
    lang,
    interimResults: false,
    continuous: false,
    maxAlternatives: 5,
    requiresOnDeviceRecognition: false,
    audioSource: {
      uri,
      audioChannels: 1,
      audioEncoding: speech?.AudioEncodingAndroid.ENCODING_PCM_16BIT,
      sampleRate: 16000,
    },
  };
}

const FINANCE_HINT =
  /\b(spent|paid|bought|salary|transfer|cash|groceries|received)\b|صرفت|دفعت|اشتريت|جبت|قبضت|حولت|كاش|مرتب|جنيه|أكل|اكل/i;

function scoreHeard(
  text: string,
  options: { creditCards: CreditCardComputed[]; debitAccounts: DebitAccount[]; baseCurrency: string }
): { parsed: ParsedVoiceTransaction; score: number } {
  const parsed = parseVoiceTransaction(text, options);
  let score = 0;
  if (parsed.amount) score += 10;
  if (!parsed.needs_account) score += 4;
  if (parsed.category !== 'Other') score += 2;
  if (FINANCE_HINT.test(text)) score += 3;
  const hasArabic = /\p{Script=Arabic}/u.test(text);
  const hasLatin = /[A-Za-z]/.test(text);
  if (parsed.amount && hasArabic && !hasLatin) score += 3;
  if (parsed.amount && hasLatin && !hasArabic && FINANCE_HINT.test(text)) score += 2;
  if (parsed.title && parsed.title !== parsed.category && parsed.title !== 'Account transfer') score += 1;
  return { parsed, score };
}

/** Keeps the transcript that turns into a usable transaction, English or Egyptian Arabic. */
export function pickHeardTranscript(
  candidates: string[],
  options: { creditCards: CreditCardComputed[]; debitAccounts: DebitAccount[]; baseCurrency: string }
): string {
  let best = '';
  let bestScore = -1;
  for (const candidate of candidates) {
    const text = candidate.trim();
    if (!text) continue;
    const { score } = scoreHeard(text, options);
    if (score > bestScore) {
      best = text;
      bestScore = score;
    }
  }
  return best;
}

export function transcriptsFromResultEvent(event: {
  results?: { transcript?: string | null }[] | null;
}): string[] {
  return (event.results ?? [])
    .map((result) => result.transcript?.trim() || '')
    .filter(Boolean);
}
