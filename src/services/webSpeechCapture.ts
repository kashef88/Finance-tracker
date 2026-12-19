/**
 * Browser-only microphone capture and clip transcription.
 *
 * Native builds record through expo-speech-recognition. On the web that
 * recording API is missing, so Both-language listening records here and
 * replays the clip into SpeechRecognition when the browser can take an
 * audio track. Speech language is never taken from the page language.
 */

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: (track?: MediaStreamTrack) => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
};

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export type WebClipHandle = {
  stop: () => Promise<Blob>;
  abort: () => void;
};

function speechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const scope = window as typeof window & {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return scope.SpeechRecognition || scope.webkitSpeechRecognition || null;
}

function audioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const scope = window as typeof window & { webkitAudioContext?: typeof AudioContext };
  return window.AudioContext || scope.webkitAudioContext || null;
}

let sharedAudio: AudioContext | null = null;

export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(label)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

/** Browsers keep audio locked until a tap. Call this from Start listening. */
export async function unlockWebAudio(): Promise<AudioContext | null> {
  const AudioCtx = audioContextCtor();
  if (!AudioCtx) return null;
  if (!sharedAudio || sharedAudio.state === 'closed') sharedAudio = new AudioCtx();
  if (sharedAudio.state === 'suspended') {
    await withTimeout(sharedAudio.resume(), 2000, 'audio-locked').catch(() => {});
  }
  return sharedAudio;
}

export function webSpeechAvailable(): boolean {
  return !!speechCtor();
}

/** Desktop Chromium can replay a clip; iPhone, iPad, Android, and Safari cannot. */
export function canReplaySpeechOnWeb(): boolean {
  if (!speechCtor() || typeof MediaRecorder === 'undefined') return false;
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return false;
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod|Android/i.test(ua)) return false;
  if (/Safari/i.test(ua) && !/Chrome|Chromium|Edg/i.test(ua)) return false;
  return true;
}

export async function requestWebMicrophone(): Promise<MediaStream> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('microphone-unavailable');
  }
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
  });
}

function pickRecorderMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return undefined;
  const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  return types.find((type) => MediaRecorder.isTypeSupported(type));
}

function rmsLevel(analyser: AnalyserNode, buffer: Uint8Array<ArrayBuffer>): number {
  analyser.getByteTimeDomainData(buffer);
  let sum = 0;
  for (let i = 0; i < buffer.length; i += 1) {
    const centered = (buffer[i] - 128) / 128;
    sum += centered * centered;
  }
  return Math.sqrt(sum / buffer.length);
}

/**
 * Records until Stop, a pause after speech, or the time limit.
 * `onLevel` is 0–1 for the listening meter.
 */
export function startWebClip(
  stream: MediaStream,
  options: {
    onLevel?: (level: number) => void;
    onAutoStop?: () => void;
    maxMs?: number;
    silenceMs?: number;
  } = {}
): WebClipHandle {
  const ctx = sharedAudio && sharedAudio.state !== 'closed' ? sharedAudio : audioContextCtor() ? new (audioContextCtor()!)() : null;
  if (!ctx) throw new Error('microphone-unavailable');
  sharedAudio = ctx;
  void ctx.resume().catch(() => {});
  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  source.connect(analyser);
  const samples = new Uint8Array(new ArrayBuffer(analyser.fftSize)) as Uint8Array<ArrayBuffer>;

  const mimeType = pickRecorderMime();
  const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) chunks.push(event.data);
  };

  const maxMs = options.maxMs ?? 12000;
  const silenceMs = options.silenceMs ?? 1400;
  const startedAt = Date.now();
  let heardSpeech = false;
  let silentFor = 0;
  let stopped = false;
  let settle: ((blob: Blob) => void) | null = null;
  let fail: ((error: Error) => void) | null = null;

  const finished = new Promise<Blob>((resolve, reject) => {
    settle = resolve;
    fail = reject;
  });

  const cleanupMeter = () => {
    window.clearInterval(meter);
    try {
      source.disconnect();
      analyser.disconnect();
    } catch {
      // Meter nodes can already be gone after abort.
    }
    // Keep the unlocked audio context so the clip can be replayed after the tap.
  };

  const finishRecorder = () => {
    if (recorder.state === 'inactive') {
      const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
      settle?.(blob);
      return;
    }
    recorder.stop();
  };

  recorder.onstop = () => {
    cleanupMeter();
    settle?.(new Blob(chunks, { type: recorder.mimeType || mimeType || 'audio/webm' }));
  };
  recorder.onerror = () => {
    cleanupMeter();
    fail?.(new Error('record-failed'));
  };

  const meter = window.setInterval(() => {
    if (stopped) return;
    const level = rmsLevel(analyser, samples);
    options.onLevel?.(Math.min(1, level * 4));
    if (level > 0.035) {
      heardSpeech = true;
      silentFor = 0;
    } else if (heardSpeech) {
      silentFor += 80;
    }
    const elapsed = Date.now() - startedAt;
    if ((heardSpeech && silentFor >= silenceMs) || elapsed >= maxMs || (!heardSpeech && elapsed >= 8000)) {
      stopped = true;
      options.onLevel?.(0);
      finishRecorder();
      options.onAutoStop?.();
    }
  }, 80);

  void ctx.resume().catch(() => {});
  recorder.start(100);

  return {
    stop: () => {
      if (!stopped) {
        stopped = true;
        options.onLevel?.(0);
        finishRecorder();
      }
      return finished;
    },
    abort: () => {
      stopped = true;
      options.onLevel?.(0);
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        cleanupMeter();
      }
    },
  };
}

function collectTranscript(event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }): string {
  const parts: string[] = [];
  for (let i = 0; i < event.results.length; i += 1) {
    const result = event.results[i];
    const text = result?.[0]?.transcript?.trim();
    if (text) parts.push(text);
  }
  return parts.join(' ').trim();
}

/** Replays a recorded clip into the browser recognizer for one locale. */
export async function transcribeBlob(blob: Blob, lang: string): Promise<string> {
  const Ctor = speechCtor();
  const AudioCtx = audioContextCtor();
  if (!Ctor || !AudioCtx) throw new Error('replay-unavailable');
  if (!blob.size) return '';

  const ctx = (await unlockWebAudio()) || new AudioCtx();
  await withTimeout(ctx.resume().catch(() => {}), 2000, 'replay-unavailable').catch(() => {});
  const bytes = await withTimeout(blob.arrayBuffer(), 4000, 'replay-unavailable');
  const buffer = await withTimeout(ctx.decodeAudioData(bytes.slice(0)), 8000, 'replay-unavailable');
  const dest = ctx.createMediaStreamDestination();
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(dest);
  const track = dest.stream.getAudioTracks()[0];
  if (!track) {
    throw new Error('replay-unavailable');
  }

  return new Promise<string>((resolve, reject) => {
    const recognition = new Ctor();
    recognition.lang = lang;
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.maxAlternatives = 5;

    let transcript = '';
    let settled = false;
    const seconds = Number.isFinite(buffer.duration) && buffer.duration > 0 ? buffer.duration : 12;
    const timeout = window.setTimeout(() => finish(transcript), Math.min(12000, Math.ceil(seconds * 1000) + 2500));

    const cleanup = () => {
      window.clearTimeout(timeout);
      try {
        source.stop();
      } catch {
        // Source may already have ended.
      }
      track.stop();
    };

    const finish = (text: string, error?: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve(text);
    };

    recognition.onresult = (event) => {
      const next = collectTranscript(event);
      if (next.length >= transcript.length) transcript = next;
    };
    recognition.onerror = (event) => {
      if (event.error === 'aborted' || event.error === 'no-speech' || event.error === 'speech-timeout') {
        finish(transcript);
        return;
      }
      if (event.error === 'language-not-supported') {
        finish('');
        return;
      }
      finish(transcript, new Error(event.error || 'replay-failed'));
    };
    recognition.onend = () => finish(transcript);

    try {
      recognition.start(track);
      source.start();
      source.onended = () => {
        window.setTimeout(() => {
          try {
            recognition.stop();
          } catch {
            finish(transcript);
          }
        }, 350);
      };
    } catch (error) {
      finish('', error instanceof Error ? error : new Error('replay-unavailable'));
    }
  });
}

export function stopMediaStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}
