import { getLang } from '@/src/i18n';

type SpeechModule = typeof import('expo-speech-recognition');

let cached: SpeechModule | null | undefined;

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

export function speechLang(): string {
  return getLang() === 'ar' ? 'ar-EG' : 'en-US';
}
