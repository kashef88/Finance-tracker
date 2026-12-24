import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { parseVoiceTransaction, ParsedVoiceTransaction } from '@/src/services/voiceTransactionParser';
import {
  canHearBothLanguages,
  canRecordForBothLanguages,
  defaultSpeechChoice,
  fileListenOptions,
  getSpeechRecognition,
  liveListenOptions,
  pickHeardTranscript,
  resolveSpeechLocale,
  saveSpeechChoice,
  SpeechChoice,
  transcriptsFromResultEvent,
} from '@/src/services/speechListen';
import {
  canReplaySpeechOnWeb,
  requestWebMicrophone,
  startWebClip,
  unlockWebAudio,
  stopMediaStream,
  transcribeBlob,
  WebClipHandle,
  withTimeout,
} from '@/src/services/webSpeechCapture';
import { CreditCardComputed, DebitAccount } from '@/src/types/finance';
import { Button, ChoiceChips } from '@/src/ui/kit';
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

type Phase = 'idle' | 'live' | 'capture' | 'en' | 'ar';

export const VoiceEntry = forwardRef<VoiceEntryHandle, Props>(function VoiceEntry(
  { autoStart, creditCards, debitAccounts, baseCurrency, onParsed },
  ref
) {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const bothAvailable = canHearBothLanguages();
  const [choice, setChoice] = useState<SpeechChoice>(() => defaultSpeechChoice(bothAvailable));
  const [listening, setListening] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [interim, setInterim] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const startedOnce = useRef(false);
  const latestTranscript = useRef('');
  const recordingUri = useRef<string | null>(null);
  const candidates = useRef<string[]>([]);
  const liveHeard = useRef('');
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
  const localeRef = useRef<{ en: string; ar: string }>({ en: 'en-US', ar: 'ar-EG' });
  const webStream = useRef<MediaStream | null>(null);
  const webClip = useRef<WebClipHandle | null>(null);
  const webBusy = useRef(false);
  const webFinishing = useRef(false);
  const recordWait = useRef<ReturnType<typeof setTimeout> | null>(null);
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
    'نقدي',
    'جنيه',
  ];

  const clearRecordWait = () => {
    if (recordWait.current) {
      clearTimeout(recordWait.current);
      recordWait.current = null;
    }
  };

  const releaseWebMic = () => {
    webClip.current?.abort();
    webClip.current = null;
    stopMediaStream(webStream.current);
    webStream.current = null;
    webBusy.current = false;
    webFinishing.current = false;
    setLevel(0);
  };

  const finishWithCandidates = () => {
    const heard = pickHeardTranscript(
      candidates.current.length ? candidates.current : liveHeard.current ? [liveHeard.current] : [],
      optionsRef.current
    );
    candidates.current = [];
    liveHeard.current = '';
    recordingUri.current = null;
    liveEnded.current = false;
    phase.current = 'idle';
    retryBusy.current = false;
    clearRecordWait();
    releaseWebMic();
    setListening(false);
    setProcessing(false);
    setLevel(0);
    if (!heard) {
      setStatus(t('Didn’t catch that. Try again and say the amount.'));
      return;
    }
    if (/\p{Script=Arabic}/u.test(heard)) saveSpeechChoice(choiceRef.current === 'both' ? 'both' : 'ar');
    else if (choiceRef.current !== 'both') saveSpeechChoice(choiceRef.current);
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
    const run = async () => {
      try {
        const lang = localeRef.current[next] || (await resolveSpeechLocale(next));
        localeRef.current[next] = lang;
        speech.ExpoSpeechRecognitionModule.start({
          ...fileListenOptions(uri, next, lang),
          contextualStrings: contextualRef.current,
        });
      } catch {
        if (next === 'en') startFilePass('ar');
        else finishWithCandidates();
      }
    };
    // A new session started in the same tick as the previous end can report busy.
    setTimeout(() => {
      void run();
    }, 250);
  };

  const continueBothIfReady = () => {
    if (phase.current !== 'live' || !liveEnded.current) return;
    if (choiceRef.current === 'both' && recordingUri.current) {
      setProcessing(true);
      setStatus(t('Checking English and Egyptian Arabic…'));
      startFilePass('en');
      return;
    }
    if (choiceRef.current === 'both' && !recordingUri.current) {
      if (!recordWait.current) {
        recordWait.current = setTimeout(() => {
          recordWait.current = null;
          if (phase.current === 'live' && liveEnded.current && !recordingUri.current) finishRef.current();
        }, 2000);
      }
      return;
    }
    finishWithCandidates();
  };

  finishRef.current = finishWithCandidates;
  startFilePassRef.current = startFilePass;
  continueBothRef.current = continueBothIfReady;

  const stopListening = () => {
    if (phase.current === 'capture') {
      const clip = webClip.current;
      if (!clip || webFinishing.current) return;
      webFinishing.current = true;
      void clip.stop().then((blob) => finishWebBoth(blob));
      return;
    }
    const speech = getSpeechRecognition();
    try {
      speech?.ExpoSpeechRecognitionModule.stop();
    } catch {
      // Stopping is best-effort if recognition never started.
    }
  };

  const finishWebBoth = async (blob: Blob) => {
    webFinishing.current = true;
    stopMediaStream(webStream.current);
    webStream.current = null;
    webClip.current = null;
    setLevel(0);
    if (!blob.size) {
      phase.current = 'idle';
      releaseWebMic();
      setListening(false);
      setProcessing(false);
      setStatus(t('Didn’t catch that. Try again and say the amount.'));
      return;
    }
    setProcessing(true);
    setListening(false);
    setStatus(t('Checking English and Egyptian Arabic…'));
    setInterim('');
    const nextCandidates: string[] = [];
    try {
      const enLang = await resolveSpeechLocale('en');
      const arLang = await resolveSpeechLocale('ar');
      localeRef.current = { en: enLang, ar: arLang };
      try {
        const english = await withTimeout(transcribeBlob(blob, enLang), 14000, 'replay-timeout');
        if (english) nextCandidates.push(english);
      } catch {
        // Keep going so Arabic can still be read from the same clip.
      }
      try {
        const arabic = await withTimeout(transcribeBlob(blob, arLang), 14000, 'replay-timeout');
        if (arabic) nextCandidates.push(arabic);
      } catch {
        // English may already have a usable transcript.
      }
    } catch {
      phase.current = 'idle';
      releaseWebMic();
      setListening(false);
      setProcessing(false);
      setStatus(t('Could not hear that. Try again, or type the amount above.'));
      return;
    }
    candidates.current = nextCandidates;
    finishWithCandidates();
  };

  const startWebBoth = async () => {
    webBusy.current = true;
    await unlockWebAudio();
    const stream = await requestWebMicrophone();
    webStream.current = stream;
    latestTranscript.current = '';
    candidates.current = [];
    liveHeard.current = '';
    setInterim('');
    setStatus(null);
    setListening(true);
    phase.current = 'capture';
    webClip.current = startWebClip(stream, {
      onLevel: setLevel,
      onAutoStop: () => {
        const clip = webClip.current;
        if (!clip || webFinishing.current) return;
        webFinishing.current = true;
        void clip.stop().then((blob) => finishWebBoth(blob));
      },
    });
  };

  const startListening = async (fromAuto = false) => {
    if (phase.current !== 'idle' || webBusy.current) return;
    const speech = getSpeechRecognition();
    if (!speech && Platform.OS !== 'web') {
      setStatus(t('Voice entry needs a development build of this app. Expo Go cannot hear the microphone for this.'));
      return;
    }
    try {
      const mode = choiceRef.current;
      if (Platform.OS === 'web' && mode === 'both' && canReplaySpeechOnWeb()) {
        await startWebBoth();
        return;
      }
      if (!speech) {
        setStatus(t('This browser cannot hear speech. Try Chrome or Safari, or type the entry instead.'));
        return;
      }
      const { ExpoSpeechRecognitionModule } = speech;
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
      localeRef.current = {
        en: await resolveSpeechLocale('en'),
        ar: await resolveSpeechLocale('ar'),
      };
      latestTranscript.current = '';
      recordingUri.current = null;
      candidates.current = [];
      liveHeard.current = '';
      liveEnded.current = false;
      retryBusy.current = false;
      clearRecordWait();
      setInterim('');
      setStatus(null);
      // Live locale follows the listen choice, never the app language. Both still re-reads the saved clip.
      const liveChoice: 'en' | 'ar' = mode === 'ar' ? 'ar' : 'en';
      const recordBoth = mode === 'both' && canRecordForBothLanguages();
      phase.current = 'live';
      ExpoSpeechRecognitionModule.start({
        ...liveListenOptions(liveChoice, recordBoth, localeRef.current[liveChoice]),
        contextualStrings: contextualRef.current,
      });
    } catch (error) {
      phase.current = 'idle';
      releaseWebMic();
      setListening(false);
      const name = error instanceof Error ? error.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
        setStatus(
          Platform.OS === 'web'
            ? t('Allow the microphone in this browser to add by voice.')
            : t('Allow the microphone and speech recognition in Settings to add by voice.')
        );
        return;
      }
      if (name === 'NotFoundError' || name === 'NotReadableError') {
        setStatus(t('No microphone was found. You can type the amount above instead.'));
        return;
      }
      // Opening the voice shortcut is not always treated as a tap, so leave Start ready.
      if (fromAuto && Platform.OS === 'web') {
        setStatus(null);
        return;
      }
      setStatus(
        Platform.OS === 'web'
          ? t('This browser cannot hear speech. Try Chrome or Safari, or type the entry instead.')
          : t('Voice entry needs a development build of this app. Expo Go cannot hear the microphone for this.')
      );
    }
  };

  useImperativeHandle(ref, () => ({
    start: () => {
      void startListening(false);
    },
    stop: stopListening,
  }));

  useEffect(() => {
    const speech = getSpeechRecognition();
    if (!speech) return;
    const { ExpoSpeechRecognitionModule } = speech;
    const startSub = ExpoSpeechRecognitionModule.addListener('start', () => {
      if (phase.current === 'live') setListening(true);
    });
    const volumeSub = ExpoSpeechRecognitionModule.addListener('volumechange', (event) => {
      if (phase.current !== 'live') return;
      const value = typeof event.value === 'number' ? event.value : 0;
      setLevel(Math.max(0, Math.min(1, (value + 2) / 12)));
    });
    const audioSub = ExpoSpeechRecognitionModule.addListener('audioend', (event) => {
      if (phase.current !== 'live' && phase.current !== 'idle') return;
      if (event.uri) recordingUri.current = event.uri;
      continueBothRef.current();
    });
    const endSub = ExpoSpeechRecognitionModule.addListener('end', () => {
      const heard = latestTranscript.current.trim();
      latestTranscript.current = '';
      if (phase.current === 'live') {
        if (heard) liveHeard.current = heard;
        if (heard && choiceRef.current !== 'both') candidates.current.push(heard);
        liveEnded.current = true;
        continueBothRef.current();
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
      const texts = transcriptsFromResultEvent(event);
      const text = texts[0] || '';
      if (!text) return;
      if (text.length >= latestTranscript.current.length) latestTranscript.current = text;
      if (phase.current === 'live' && choiceRef.current !== 'both') setInterim(text);
      if (phase.current === 'en' || phase.current === 'ar') {
        for (const extra of texts) {
          if (extra && !candidates.current.includes(extra)) candidates.current.push(extra);
        }
      }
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
        setStatus(t('Didn’t catch that. Try again, or type the amount above.'));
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
      setStatus(t('Could not hear that. Try again, or type the amount above.'));
    });
    return () => {
      startSub.remove();
      volumeSub.remove();
      audioSub.remove();
      endSub.remove();
      resultSub.remove();
      errorSub.remove();
      clearRecordWait();
      releaseWebMic();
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
    void startListening(true);
    // Start once when the voice shortcut opens this form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  const changeChoice = (next: SpeechChoice) => {
    if (listening) stopListening();
    setChoice(next);
    saveSpeechChoice(next);
  };

  return (
    <View style={s.box}>
      <View style={s.head}>
        <Ionicons name={listening ? 'mic' : 'mic-outline'} size={18} color={c.tint} />
        <Text style={s.title}>{processing ? t('Checking English and Egyptian Arabic…') : listening ? t('Listening…') : t('Add by voice')}</Text>
      </View>
      <ChoiceChips value={choice} onChange={changeChoice} options={languageOptions} />
      <Text style={s.hint}>
        {listening
          ? t('Say something like “Spent 250 on groceries from cash” or “صرفت ٢٥٠ على الأكل من الكاش”.')
          : bothAvailable
          ? t('Speak English or Egyptian Arabic. The app language does not matter. You will check it before it is saved.')
          : t('Choose English or Egyptian Arabic, then speak. The app language does not matter. You will check it before it is saved.')}
      </Text>
      {listening ? (
        <View style={s.meterTrack} accessibilityLabel={t('Listening…')}>
          <View style={[s.meterFill, { width: `${Math.max(8, Math.round(level * 100))}%` }]} />
        </View>
      ) : null}
      {interim ? <Text style={s.heard}>{interim}</Text> : null}
      {status ? <Text style={s.status}>{status}</Text> : null}
      <Button
        variant={listening || processing ? 'secondary' : 'primary'}
        icon={listening ? 'stop' : 'mic-outline'}
        label={processing ? t('Checking English and Egyptian Arabic…') : listening ? t('Stop listening') : t('Start listening')}
        onPress={() => (listening ? stopListening() : void startListening(false))}
        disabled={processing}
        loading={processing}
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
  meterTrack: {
    height: 6,
    borderRadius: 99,
    backgroundColor: c.well,
    overflow: 'hidden' as const,
  },
  meterFill: {
    height: 6,
    borderRadius: 99,
    backgroundColor: c.tint,
  },
});
