import { invoke } from '@tauri-apps/api/core';
import type { AudioBands } from '../orb';
import { isTauriRuntime } from './ollama';

export interface VoiceCapabilities {
  hasMicAnalyser: boolean;
  hasSpeechRecognition: boolean;
  hasSpeechSynthesis: boolean;
  hasWindowsTts: boolean;
}

export interface WindowsVoiceInfo {
  id: string;
  name: string;
  language: string;
  gender: string;
  engine: 'onecore' | 'sapi';
}

export interface WindowsVoiceList {
  voices: WindowsVoiceInfo[];
  hasTamilVoice: boolean;
  tamilNotice: string | null;
}

export interface TtsAudioResult {
  wavBytes: number[];
  voiceName: string;
  language: string;
  engine: string;
  truncated: boolean;
}

export function getVoiceCapabilities(): VoiceCapabilities {
  const hasWindowsTts = isTauriRuntime();
  if (typeof window === 'undefined') {
    return {
      hasMicAnalyser: false,
      hasSpeechRecognition: false,
      hasSpeechSynthesis: false,
      hasWindowsTts,
    };
  }

  const win = window as unknown as Record<string, unknown>;
  const hasSpeechRecognition =
    typeof win.SpeechRecognition === 'function' ||
    typeof win.webkitSpeechRecognition === 'function';

  const hasMicAnalyser =
    typeof navigator !== 'undefined' &&
    'mediaDevices' in navigator &&
    typeof navigator.mediaDevices.getUserMedia === 'function' &&
    (typeof window.AudioContext === 'function' || typeof win.webkitAudioContext === 'function');

  const hasSpeechSynthesis =
    hasWindowsTts ||
    ('speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function');

  return {
    hasMicAnalyser,
    hasSpeechRecognition,
    hasSpeechSynthesis,
    hasWindowsTts,
  };
}

export interface MicAudioMonitorHandle {
  stop: () => void;
}

function averageBand(data: Uint8Array, start: number, end: number): number {
  const safeEnd = Math.min(data.length, end);
  if (safeEnd <= start) {
    return 0;
  }
  let sum = 0;
  for (let i = start; i < safeEnd; i += 1) {
    sum += data[i] ?? 0;
  }
  return Math.min(1, sum / ((safeEnd - start) * 255));
}

export function extractAudioBands(bins: Uint8Array): AudioBands {
  return {
    low: averageBand(bins, 0, 6),
    mid: averageBand(bins, 6, 28),
    high: averageBand(bins, 28, 72),
  };
}

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

export async function startMicAudioMonitor(
  onBands: (bands: AudioBands) => void,
): Promise<MicAudioMonitorHandle> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const AudioCtx = getAudioContextConstructor();
  if (!AudioCtx) {
    stream.getTracks().forEach((t) => {
      t.stop();
    });
    throw new Error('Web Audio API is not available in this WebView.');
  }

  const context = new AudioCtx();
  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = 256;
  analyser.smoothingTimeConstant = 0.7;
  source.connect(analyser);

  const bins = new Uint8Array(analyser.frequencyBinCount);
  let rafId = 0;
  let stopped = false;

  const tick = (): void => {
    if (stopped) {
      return;
    }
    analyser.getByteFrequencyData(bins);
    onBands(extractAudioBands(bins));
    rafId = window.requestAnimationFrame(tick);
  };

  rafId = window.requestAnimationFrame(tick);

  return {
    stop: () => {
      stopped = true;
      window.cancelAnimationFrame(rafId);
      source.disconnect();
      void context.close();
      stream.getTracks().forEach((track) => {
        track.stop();
      });
      onBands({ low: 0, mid: 0, high: 0 });
    },
  };
}

export async function listWindowsVoices(): Promise<WindowsVoiceList> {
  if (!isTauriRuntime()) {
    return {
      voices: [],
      hasTamilVoice: false,
      tamilNotice:
        'Windows voice list requires the desktop runtime (run npm run tauri dev). No Tamil voice detected.',
    };
  }
  const res = await invoke<WindowsVoiceList | null>('voice_list_windows_voices');
  return (
    res ?? {
      voices: [],
      hasTamilVoice: false,
      tamilNotice:
        'No Windows Tamil voice is installed on this PC. Install Tamil Speech in Windows Settings → Time & language → Speech to enable Tamil read-aloud.',
    }
  );
}

export async function synthesizeWindowsSpeech(
  text: string,
  voiceId?: string | null,
  language?: string | null,
): Promise<TtsAudioResult> {
  if (!isTauriRuntime()) {
    throw new Error('Windows TTS requires the Tauri desktop runtime.');
  }
  return invoke<TtsAudioResult>('voice_synthesize_windows', {
    text,
    voiceId: voiceId ?? null,
    language: language ?? null,
  });
}

export function cancelWindowsTts(): void {
  if (isTauriRuntime()) {
    void invoke('voice_cancel_tts').catch(() => undefined);
  }
}

interface ActivePlayback {
  stop: () => void;
}

let activePlayback: ActivePlayback | null = null;
let playbackNonce = 0;

export async function playWavWithOrbSync(
  wavBytes: readonly number[],
  callbacks?: {
    onBands?: (bands: AudioBands) => void;
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (err: string) => void;
  },
): Promise<void> {
  const AudioCtx = getAudioContextConstructor();
  if (!AudioCtx) {
    throw new Error('Web Audio API is not available in this WebView.');
  }

  stopSpeakingReply();
  const context = new AudioCtx();
  const arrayBuffer = new Uint8Array(wavBytes).buffer;
  const audioBuffer = await context.decodeAudioData(arrayBuffer);

  const source = context.createBufferSource();
  source.buffer = audioBuffer;
  const analyser = context.createAnalyser();
  analyser.fftSize = 256;
  analyser.smoothingTimeConstant = 0.68;

  source.connect(analyser);
  analyser.connect(context.destination);

  const bins = new Uint8Array(analyser.frequencyBinCount);
  let rafId = 0;
  let stopped = false;

  const cleanup = (): void => {
    if (stopped) {
      return;
    }
    stopped = true;
    window.cancelAnimationFrame(rafId);
    try {
      source.stop();
    } catch {
      // Already stopped
    }
    source.disconnect();
    analyser.disconnect();
    void context.close();
    callbacks?.onBands?.({ low: 0, mid: 0, high: 0 });
    if (activePlayback?.stop === cleanup) {
      activePlayback = null;
    }
  };

  activePlayback = { stop: cleanup };

  const tick = (): void => {
    if (stopped) {
      return;
    }
    analyser.getByteFrequencyData(bins);
    callbacks?.onBands?.(extractAudioBands(bins));
    rafId = window.requestAnimationFrame(tick);
  };

  source.onended = () => {
    cleanup();
    callbacks?.onEnd?.();
  };

  callbacks?.onStart?.();
  source.start(0);
  rafId = window.requestAnimationFrame(tick);
}

export function speakReplyText(
  text: string,
  callbacks?: {
    voiceId?: string | null;
    language?: string | null;
    onBands?: (bands: AudioBands) => void;
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (message?: string) => void;
  },
): boolean {
  const clean = text.trim();
  if (!clean) {
    return false;
  }

  stopSpeakingReply();
  const myNonce = ++playbackNonce;

  if (isTauriRuntime()) {
    void synthesizeWindowsSpeech(clean, callbacks?.voiceId ?? null, callbacks?.language ?? null)
      .then((res) => {
        if (myNonce !== playbackNonce) {
          return;
        }
        return playWavWithOrbSync(res.wavBytes, callbacks);
      })
      .catch((err: unknown) => {
        if (myNonce !== playbackNonce) {
          return;
        }
        callbacks?.onBands?.({ low: 0, mid: 0, high: 0 });
        callbacks?.onError?.(err instanceof Error ? err.message : 'Speech playback failed.');
      });
    return true;
  }

  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    typeof window.SpeechSynthesisUtterance !== 'function'
  ) {
    return false;
  }

  const utterance = new window.SpeechSynthesisUtterance(clean);
  utterance.onstart = () => {
    callbacks?.onStart?.();
  };
  utterance.onend = () => {
    callbacks?.onBands?.({ low: 0, mid: 0, high: 0 });
    callbacks?.onEnd?.();
  };
  utterance.onerror = () => {
    callbacks?.onBands?.({ low: 0, mid: 0, high: 0 });
    callbacks?.onError?.('Speech synthesis failed.');
  };
  window.speechSynthesis.speak(utterance);
  return true;
}

export function stopSpeakingReply(): void {
  playbackNonce += 1;
  cancelWindowsTts();
  if (activePlayback) {
    activePlayback.stop();
    activePlayback = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}
