import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { AudioBands } from '../orb';
import { isTauriRuntime } from './ollama';

export type SttLanguage = 'auto' | 'en' | 'ta';

export interface SttModelInfo {
  id: string;
  name: string;
  filename: string;
  sizeBytes: number;
  sha256: string;
  languages: string;
  recommendedForTamil: boolean;
  notes: string;
  installed: boolean;
  sizeOnDisk: number;
}

export interface SttModelsStatus {
  models: SttModelInfo[];
  whisperCliAvailable: boolean;
  whisperCliPath: string | null;
  modelsDir: string;
}

export interface SttDownloadProgressEvent {
  modelId: string;
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
}

export interface SttTranscriptionResult {
  text: string;
  modelId: string;
  language: string;
  durationMs: number;
}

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

export function formatMicError(err: unknown): string {
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err);
  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    /denied|not allowed|permission/i.test(msg)
  ) {
    return 'Microphone permission was denied. Enable it in Windows Settings → Privacy & security → Microphone, then try again.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || /not found/i.test(msg)) {
    return 'No microphone was found. Connect a microphone and try again.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || /busy|in use/i.test(msg)) {
    return 'Your microphone is busy or being used by another app. Close the other app and try again.';
  }
  return msg || 'Microphone access failed.';
}

export function computeRmsEnergy(samples: Float32Array): number {
  if (samples.length === 0) {
    return 0;
  }
  let sumSq = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i] ?? 0;
    sumSq += s * s;
  }
  return Math.sqrt(sumSq / samples.length);
}

/**
 * Downsample mono Float32 PCM samples to 16 kHz mono PCM16 RIFF/WAVE bytes.
 */
export function encodePcm16Wav(
  samples: Float32Array,
  sampleRate: number,
  targetSampleRate = 16_000,
): Uint8Array {
  const safeRate = sampleRate > 0 ? sampleRate : targetSampleRate;
  let mono: Float32Array;
  if (safeRate === targetSampleRate) {
    mono = samples;
  } else {
    const ratio = safeRate / targetSampleRate;
    const outLen = Math.max(1, Math.round(samples.length / ratio));
    mono = new Float32Array(outLen);
    for (let i = 0; i < outLen; i += 1) {
      const srcIdx = i * ratio;
      const idx0 = Math.floor(srcIdx);
      const idx1 = Math.min(samples.length - 1, idx0 + 1);
      const frac = srcIdx - idx0;
      const v0 = samples[idx0] ?? 0;
      const v1 = samples[idx1] ?? v0;
      mono[i] = v0 + (v1 - v0) * frac;
    }
  }

  const dataLen = mono.length * 2;
  const buffer = new ArrayBuffer(44 + dataLen);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string): void => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataLen, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, targetSampleRate, true);
  view.setUint32(28, targetSampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(36, 'data');
  view.setUint32(40, dataLen, true);

  let offset = 44;
  for (let i = 0; i < mono.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, mono[i] ?? 0));
    const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    view.setInt16(offset, Math.round(int16), true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}

export interface OfflineMicRecorderHandle {
  stopAndGetWav: () => Promise<Uint8Array>;
  cancel: () => void;
}

export async function startOfflineMicRecorder(options?: {
  onBands?: (bands: AudioBands) => void;
  onAutoStop?: (wavBytes: Uint8Array) => void;
  maxDurationMs?: number;
  silenceThreshold?: number;
  silenceDurationMs?: number;
}): Promise<OfflineMicRecorderHandle> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('MediaRecorder is not available in this WebView.');
  }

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

  const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'].find((t) =>
    MediaRecorder.isTypeSupported(t),
  );
  const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);

  const chunks: Blob[] = [];
  const maxDurationMs = options?.maxDurationMs ?? 30_000;
  const silenceThreshold = options?.silenceThreshold ?? 0.015;
  const silenceDurationMs = options?.silenceDurationMs ?? 2_000;

  let heardSpeech = false;
  let lastLoudAt = Date.now();
  const startedAt = Date.now();
  let stopped = false;
  let cancelled = false;
  let rafId = 0;

  const freqBins = new Uint8Array(analyser.frequencyBinCount);
  const timeBins = new Float32Array(analyser.fftSize);

  const stopPromise = new Promise<Blob>((resolve) => {
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) {
        chunks.push(ev.data);
      }
    };
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }));
    };
  });

  const teardownMedia = (): void => {
    window.cancelAnimationFrame(rafId);
    try {
      analyser.disconnect();
      source.disconnect();
    } catch {
      // Already disconnected
    }
    stream.getTracks().forEach((t) => {
      t.stop();
    });
    options?.onBands?.({ low: 0, mid: 0, high: 0 });
  };

  const stopAndDecode = async (): Promise<Uint8Array> => {
    if (stopped) {
      return new Uint8Array(0);
    }
    stopped = true;
    teardownMedia();

    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
    const blob = await stopPromise;

    try {
      if (cancelled || blob.size === 0) {
        return new Uint8Array(0);
      }
      const raw = await blob.arrayBuffer();
      const decoded = await context.decodeAudioData(raw);
      return encodePcm16Wav(decoded.getChannelData(0), decoded.sampleRate, 16_000);
    } finally {
      void context.close();
    }
  };

  const tick = (): void => {
    if (stopped) {
      return;
    }
    analyser.getByteFrequencyData(freqBins);
    options?.onBands?.(extractAudioBands(freqBins));

    analyser.getFloatTimeDomainData(timeBins);
    const rms = computeRmsEnergy(timeBins);
    const now = Date.now();
    if (rms >= silenceThreshold) {
      heardSpeech = true;
      lastLoudAt = now;
    }

    const hitMax = now - startedAt >= maxDurationMs;
    const hitSilence = heardSpeech && now - lastLoudAt >= silenceDurationMs;
    if ((hitMax || hitSilence) && options?.onAutoStop) {
      void stopAndDecode()
        .then((wav) => {
          options.onAutoStop?.(wav);
        })
        .catch(() => {
          options.onAutoStop?.(new Uint8Array(0));
        });
      return;
    }

    rafId = window.requestAnimationFrame(tick);
  };

  recorder.start(250);
  rafId = window.requestAnimationFrame(tick);

  return {
    stopAndGetWav: stopAndDecode,
    cancel: () => {
      cancelled = true;
      void stopAndDecode().catch(() => undefined);
    },
  };
}

export async function listSttModels(): Promise<SttModelsStatus> {
  if (!isTauriRuntime()) {
    return {
      models: [],
      whisperCliAvailable: false,
      whisperCliPath: null,
      modelsDir: '',
    };
  }
  const res = await invoke<SttModelsStatus | null>('voice_list_stt_models');
  return (
    res ?? {
      models: [],
      whisperCliAvailable: false,
      whisperCliPath: null,
      modelsDir: '',
    }
  );
}

export async function downloadSttModel(modelId: string): Promise<SttModelInfo> {
  if (!isTauriRuntime()) {
    throw new Error('Model downloads require the Tauri desktop runtime.');
  }
  return invoke<SttModelInfo>('voice_download_stt_model', { modelId });
}

export function cancelSttModelDownload(modelId: string): void {
  if (isTauriRuntime()) {
    void invoke('voice_cancel_model_download', { modelId }).catch(() => undefined);
  }
}

export async function deleteSttModel(modelId: string): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error('Model deletion requires the Tauri desktop runtime.');
  }
  await invoke('voice_delete_stt_model', { modelId });
}

export async function transcribeWavOffline(
  wavBytes: Uint8Array,
  modelId: string,
  language: SttLanguage,
): Promise<SttTranscriptionResult> {
  if (!isTauriRuntime()) {
    throw new Error('Offline speech-to-text requires the Tauri desktop runtime.');
  }
  return invoke<SttTranscriptionResult>('voice_transcribe_wav', {
    wavBytes: Array.from(wavBytes),
    modelId,
    language,
  });
}

export function cancelStt(): void {
  if (isTauriRuntime()) {
    void invoke('voice_cancel_stt').catch(() => undefined);
  }
}

export async function listenSttDownloadProgress(
  onProgress: (event: SttDownloadProgressEvent) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) {
    return () => undefined;
  }
  return listen<SttDownloadProgressEvent>('voice://download-progress', (ev) => {
    onProgress(ev.payload);
  });
}
