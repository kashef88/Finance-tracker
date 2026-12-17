import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { parseVoiceTransaction, ParsedVoiceTransaction } from '@/src/services/voiceTransactionParser';
import { getSpeechRecognition, speechLang } from '@/src/services/speechListen';
import { CreditCardComputed, DebitAccount } from '@/src/types/finance';
import { Button } from '@/src/ui/kit';
import { Palette, radius, space, type, usePalette, useThemedStyles } from '@/src/ui/theme';
import { t } from '@/src/i18n';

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

export const VoiceEntry = forwardRef<VoiceEntryHandle, Props>(function VoiceEntry(
  { autoStart, creditCards, debitAccounts, baseCurrency, onParsed },
  ref
) {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const startedOnce = useRef(false);
  const latestTranscript = useRef('');
  const onParsedRef = useRef(onParsed);
  const optionsRef = useRef({ creditCards, debitAccounts, baseCurrency });
  onParsedRef.current = onParsed;
  optionsRef.current = { creditCards, debitAccounts, baseCurrency };

  const contextualStrings = [
    ...debitAccounts.flatMap((a) => [a.name, a.bank_name].filter(Boolean)),
    ...creditCards.flatMap((card) => [card.name, card.bank_name, card.last_four].filter(Boolean)),
    'groceries',
    'salary',
    'transfer',
    'cash',
  ];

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
      setInterim('');
      setStatus(null);
      ExpoSpeechRecognitionModule.start({
        lang: speechLang(),
        interimResults: true,
        continuous: false,
        iosTaskHint: 'dictation',
        contextualStrings,
      });
    } catch {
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
    const endSub = ExpoSpeechRecognitionModule.addListener('end', () => {
      setListening(false);
      const heard = latestTranscript.current.trim();
      latestTranscript.current = '';
      if (!heard) return;
      onParsedRef.current(parseVoiceTransaction(heard, optionsRef.current));
    });
    const resultSub = ExpoSpeechRecognitionModule.addListener('result', (event) => {
      const text = event.results[0]?.transcript?.trim() || '';
      if (!text) return;
      latestTranscript.current = text;
      setInterim(text);
    });
    const errorSub = ExpoSpeechRecognitionModule.addListener('error', (event) => {
      setListening(false);
      if (event.error === 'aborted') return;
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
      endSub.remove();
      resultSub.remove();
      errorSub.remove();
      try {
        ExpoSpeechRecognitionModule.abort();
      } catch {
        // Ignore cleanup failures.
      }
    };
    // Account lists are read from a ref when a phrase is parsed.
  }, []);

  useEffect(() => {
    if (!autoStart || startedOnce.current) return;
    startedOnce.current = true;
    void startListening();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart]);

  return (
    <View style={s.box}>
      <View style={s.head}>
        <Ionicons name={listening ? 'mic' : 'mic-outline'} size={18} color={c.tint} />
        <Text style={s.title}>{listening ? t('Listening…') : t('Add by voice')}</Text>
      </View>
      <Text style={s.hint}>
        {listening
          ? t('Say something like “Spent 250 on groceries from cash”.')
          : t('Say a spend, income, or transfer. You will check it before it is saved.')}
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
