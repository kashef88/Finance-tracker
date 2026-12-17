import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { parseVoiceTransaction, ParsedVoiceTransaction } from '@/src/services/voiceTransactionParser';
import {
  canRecordForBothLanguages,
  fileListenOptions,
  getSpeechRecognition,
  liveListenOptions,
  pickHeardTranscript,
  SpeechChoice,
} from '@/src/services/speechListen';
import { CreditCardComputed, DebitAccount } from '@/src/types/finance';
import { Button, Segmented } from '@/src/ui/kit';
import { Palette, radius, space, type, usePalette, useThemedStyles } from '@/src/ui/theme';
import { getLang, t } from '@/src/i18n';

export type VoiceEntryHandle = {
  start: () => void;
  stop: () => void;
};

type Props = {
  autoStart?: boolean;
  creditCards: CreditCardComputed[];
  debitAccounts: DebitAccount[];
  baseCurrency: string;
  onParsed: (parsed: ParsedVoiceTransaction) => void;
};

type Phase = 'idle' | 'live' | 'en' | 'ar';

export const VoiceEntry = forwardRef<VoiceEntryHandle, Props>(function VoiceEntry(
  { autoStart, creditCards, debitAccounts, baseCurrency, onParsed },
  ref
) {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const bothAvailable = canRecordForBothLanguages();
  const [choice, setChoice] = useState<SpeechChoice>(bothAvailable ? 'both' : getLang() === 'ar' ? 'ar' : 'en');
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const startedOnce = useRef(false);
  const latestTranscript = useRef('');
  const recordingUri = useRef<string | null>(null);
  const candidates = useRef<string[]>([]);
  const phase = useRef<Phase>('idle');
  const liveEnded = useRef(false);
  const choiceRef = useRef(choice);
  const onParsedRef = useRef(onParsed);
  const optionsRef = useRef({ creditCards, debitAccounts, baseCurrency });
  const contextualRef = useRef<string[]>([]);
  const retryBusy = useRef(false);
  const finishRef = useRef<() => void>(() => {});
  const startFilePassRef = useRef<(next: 'en' | 'ar') => void>(() => {});
  const continueBothRef = useRef<() => void>(() => {});
  choiceRef.current = choice;
  onParsedRef.current = onParsed;
  optionsRef.current = { creditCards, debitAccounts, baseCurrency };
  contextualRef.current = [
    ...debitAccounts.flatMap((a) => [a.name, a.bank_name].filter(Boolean) as string[]),
    ...creditCards.flatMap((card) => [card.name, card.bank_name, card.last_four].filter(Boolean) as string[]),
    'groceries',
    'salary',
    'transfer',
    'cash',
    'savings',
    'كاش',
    'توفير',
    'مرتب',
  ];

  const finishWithCandidates = () => {
    const heard = pickHeardTranscript(candidates.current, optionsRef.current);
    candidates.current = [];
    recordingUri.current = null;
    liveEnded.current = false;
    phase.current = 'idle';
    retryBusy.current = false;
    setListening(false);
    if (!heard) {
      setStatus(t('Didn’t catch that. Try again and say the amount.'));
      return;
    }
    setInterim(heard);
    onParsedRef.current(parseVoiceTransaction(heard, optionsRef.current));
  };

  const startFilePass = (next: 'en' | 'ar') => {
    const speech = getSpeechRecognition();
    const uri = recordingUri.current;
    if (!speech || !uri) {
      finishWithCandidates();
      return;
    }
    phase.current = next;
    latestTranscript.current = '';
    const run = () => {
      try {
        speech.ExpoSpeechRecognitionModule.start({
          ...fileListenOptions(uri, next),
          contextualStrings: contextualRef.current,
        });
      } catch {
        if (next === 'en') startFilePass('ar');
        else finishWithCandidates();
      }
    };
    // A new session started in the same tick as the previous end can report busy.
    setTimeout(run, 200);
  };

  const continueBothIfReady = () => {
    if (phase.current !== 'live' || !liveEnded.current) return;
    if (choiceRef.current === 'both' && recordingUri.current) {
      setStatus(t('Checking English and Egyptian Arabic…'));
      startFilePass('en');
      return;
    }
    if (choiceRef.current === 'both' && !recordingUri.current) return;
    finishWithCandidates();
  };

  finishRef.current = finishWithCandidates;
  startFilePassRef.current = startFilePass;
  continueBothRef.current = continueBothIfReady;

  const stopListening = () => {
    const speech = getSpeechRecognition();
    try {
      speech?.ExpoSpeechRecognitionModule.stop();
    } catch {
      // Stopping is best-effort if recognition never started.
    }
  };

  const startListening = async () => {
    const speech = getSpeechRecognition();
    if (!speech) {
      setStatus(t('Voice entry needs a development build of this app. Expo Go cannot hear the microphone for this.'));
      return;
    }
    const { ExpoSpeechRecognitionModule } = speech;
    try {
      if (!ExpoSpeechRecognitionModule.isRecognitionAvailable()) {
        setStatus(
          Platform.OS === 'web'
            ? t('This browser cannot hear speech. Try Chrome or Safari, or type the entry instead.')
            : t('Speech recognition is not available on this device. Turn on Siri and Dictation, then try again.')
        );
        return;
      }
      const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!permission.granted) {
        setStatus(
          Platform.OS === 'web'
            ? t('Allow the microphone in this browser to add by voice.')
            : t('Allow the microphone and speech recognition in Settings to add by voice.')
        );
        return;
      }
      latestTranscript.current = '';
      recordingUri.current = null;
      candidates.current = [];
      liveEnded.current = false;
      retryBusy.current = false;
      setInterim('');
      setStatus(null);
      const mode = choiceRef.current;
      // Live locale is only for the on-screen transcript. Both still transcribes en-US and ar-EG after the clip is saved.
      const liveChoice: 'en' | 'ar' = mode === 'ar' ? 'ar' : mode === 'en' ? 'en' : getLang() === 'ar' ? 'ar' : 'en';
      const recordBoth = mode === 'both' && canRecordForBothLanguages();
      phase.current = 'live';
      ExpoSpeechRecognitionModule.start({
        ...liveListenOptions(liveChoice, recordBoth),
        contextualStrings: contextualRef.current,
      });
    } catch {
      phase.current = 'idle';
      setStatus(t('Voice entry needs a development build of this app. Expo Go cannot hear the microphone for this.'));
    }
  };

  useImperativeHandle(ref, () => ({
    start: () => {
      void startListening();
    },
    stop: stopListening,
  }));

  useEffect(() => {
    const speech = getSpeechRecognition();
    if (!speech) return;
    const { ExpoSpeechRecognitionModule } = speech;
    const startSub = ExpoSpeechRecognitionModule.addListener('start', () => setListening(true));
    const audioSub = ExpoSpeechRecognitionModule.addListener('audioend', (event) => {
      if (phase.current !== 'live' && phase.current !== 'idle') return;
      if (event.uri) recordingUri.current = event.uri;
      continueBothRef.current();
    });
    const endSub = ExpoSpeechRecognitionModule.addListener('end', () => {
      const heard = latestTranscript.current.trim();
      latestTranscript.current = '';
      if (phase.current === 'live') {
        if (heard) candidates.current.push(heard);
        liveEnded.current = true;
        continueBothRef.current();
        if (choiceRef.current === 'both' && !recordingUri.current) {
          setTimeout(() => {
            if (phase.current === 'live' && liveEnded.current && !recordingUri.current) finishRef.current();
          }, 400);
        }
        return;
      }
      if (phase.current === 'en') {
        if (heard) candidates.current.push(heard);
        startFilePassRef.current('ar');
        return;
      }
      if (phase.current === 'ar') {
        if (heard) candidates.current.push(heard);
        finishRef.current();
      }
    });
    const resultSub = ExpoSpeechRecognitionModule.addListener('result', (event) => {
      const text = event.results[0]?.transcript?.trim() || '';
      if (!text) return;
      if (text.length >= latestTranscript.current.length) latestTranscript.current = text;
      if (phase.current === 'live') setInterim(text);
    });
    const errorSub = ExpoSpeechRecognitionModule.addListener('error', (event) => {
      if (event.error === 'aborted') return;
      if (event.error === 'busy' && (phase.current === 'en' || phase.current === 'ar') && !retryBusy.current) {
        retryBusy.current = true;
        startFilePassRef.current(phase.current);
        return;
      }
      if (phase.current === 'en') {
        startFilePassRef.current('ar');
        return;
      }
      if (phase.current === 'ar') {
        finishRef.current();
        return;
      }
      if (
        phase.current === 'live' &&
        choiceRef.current === 'both' &&
        (event.error === 'no-speech' || event.error === 'speech-timeout' || event.error === 'language-not-supported')
      ) {
        liveEnded.current = true;
        continueBothRef.current();
        return;
      }
      setListening(false);
      phase.current = 'idle';
      if (event.error === 'no-speech' || event.error === 'speech-timeout') {
        setStatus(t('Didn’t catch that. Try again and say the amount.'));
        return;
      }
      if (event.error === 'not-allowed') {
        setStatus(
          Platform.OS === 'web'
            ? t('Allow the microphone in this browser to add by voice.')
            : t('Allow the microphone and speech recognition in Settings to add by voice.')
        );
        return;
      }
      if (event.error === 'service-not-allowed' || event.error === 'language-not-supported') {
        setStatus(
          Platform.OS === 'web'
            ? t('This browser cannot hear speech. Try Chrome or Safari, or type the entry instead.')
            : t('Speech recognition is not available on this device. Turn on Siri and Dictation, then try again.')
        );
        return;
      }
      setStatus(t('Could not hear that. Try again.'));
    });
    return () => {
      startSub.remove();
      audioSub.remove();
      endSub.remove();
      resultSub.remove();
      errorSub.remove();
      try {
        ExpoSpeechRecognitionModule.abort();
      } catch {
        // Ignore cleanup failures.
      }
    };
  }, []);

  useEffect(() => {
    if (!autoStart || startedOnce.current) return;
    startedOnce.current = true;
    void startListening();
  }, [autoStart]);

  const languageOptions = bothAvailable
    ? [
        { value: 'both' as const, label: t('Both') },
        { value: 'en' as const, label: t('English') },
        { value: 'ar' as const, label: t('Egyptian Arabic') },
      ]
    : [
        { value: 'en' as const, label: t('English') },
        { value: 'ar' as const, label: t('Egyptian Arabic') },
      ];

  return (
    <View style={s.box}>
      <View style={s.head}>
        <Ionicons name={listening ? 'mic' : 'mic-outline'} size={18} color={c.tint} />
        <Text style={s.title}>{listening ? t('Listening…') : t('Add by voice')}</Text>
      </View>
      <Segmented value={choice} onChange={setChoice} options={languageOptions} />
      <Text style={s.hint}>
        {listening
          ? t('Say something like “Spent 250 on groceries from cash” or “صرفت ٢٥٠ على الأكل من الكاش”.')
          : bothAvailable
          ? t('Speak English or Egyptian Arabic. The app language does not matter. You will check it before it is saved.')
          : t('Choose English or Egyptian Arabic, then speak. You will check it before it is saved.')}
      </Text>
      {interim ? <Text style={s.heard}>{interim}</Text> : null}
      {status ? <Text style={s.status}>{status}</Text> : null}
      <Button
        variant={listening ? 'secondary' : 'primary'}
        icon={listening ? 'stop' : 'mic-outline'}
        label={listening ? t('Stop listening') : t('Start listening')}
        onPress={() => (listening ? stopListening() : void startListening())}
        full
      />
    </View>
  );
});

const styles = (c: Palette) => ({
  box: {
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.separator,
    borderRadius: radius.lg,
    padding: space.md,
    gap: space.sm,
  },
  head: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: space.xs },
  title: { ...type.bodyStrong, color: c.ink },
  hint: { ...type.footnote, color: c.ink2 },
  heard: { ...type.body, color: c.ink },
  status: { ...type.footnote, color: c.due },
});
