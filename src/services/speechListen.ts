import { parseVoiceTransaction, ParsedVoiceTransaction } from '@/src/services/voiceTransactionParser';
import type { CreditCardComputed, DebitAccount } from '@/src/types/finance';
import type { ExpoSpeechRecognitionOptions } from 'expo-speech-recognition';

type SpeechModule = typeof import('expo-speech-recognition');

export type SpeechChoice = 'both' | 'en' | 'ar';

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

/** Speech locales are independent of the app language. */
export function speechLocale(choice: 'en' | 'ar'): string {
  return choice === 'ar' ? 'ar-EG' : 'en-US';
}

export function canRecordForBothLanguages(): boolean {
  const speech = getSpeechRecognition();
  try {
    return !!speech?.ExpoSpeechRecognitionModule.supportsRecording();
  } catch {
    return false;
  }
}

/** Live microphone pass. When Both is selected, the clip is saved so each locale can transcribe it. */
export function liveListenOptions(choice: 'en' | 'ar', recordBoth: boolean): ExpoSpeechRecognitionOptions {
  return {
    lang: speechLocale(choice),
    interimResults: true,
    continuous: false,
    iosTaskHint: 'dictation',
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

/** Second pass over the saved clip. Network recognition is allowed so ar-EG still works if the on-device model is missing. */
export function fileListenOptions(uri: string, choice: 'en' | 'ar'): ExpoSpeechRecognitionOptions {
  const speech = getSpeechRecognition();
  return {
    lang: speechLocale(choice),
    interimResults: false,
    continuous: false,
    requiresOnDeviceRecognition: false,
    audioSource: {
      uri,
      audioChannels: 1,
      audioEncoding: speech?.AudioEncodingAndroid.ENCODING_PCM_16BIT,
      sampleRate: 16000,
    },
  };
}

function scoreHeard(
  text: string,
  options: { creditCards: CreditCardComputed[]; debitAccounts: DebitAccount[]; baseCurrency: string }
): { parsed: ParsedVoiceTransaction; score: number } {
  const parsed = parseVoiceTransaction(text, options);
  let score = 0;
  if (parsed.amount) score += 10;
  if (!parsed.needs_account) score += 4;
  if (parsed.category !== 'Other') score += 1;
  const hasArabic = /\p{Script=Arabic}/u.test(text);
  const hasLatin = /[A-Za-z]/.test(text);
  if (parsed.amount && hasArabic && !hasLatin) score += 2;
  if (parsed.amount && hasLatin && !hasArabic) score += 2;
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
