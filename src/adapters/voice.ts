import type { AudioBands } from '../orb';

export interface VoiceCapabilities {
  hasMicAnalyser: boolean;
  hasSpeechRecognition: boolean;
  hasSpeechSynthesis: boolean;
}

export function getVoiceCapabilities(): VoiceCapabilities {
  if (typeof window === 'undefined') {
    return {
      hasMicAnalyser: false,
      hasSpeechRecognition: false,
      hasSpeechSynthesis: false,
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
    'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function';

  return {
    hasMicAnalyser,
    hasSpeechRecognition,
    hasSpeechSynthesis,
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

export async function startMicAudioMonitor(
  onBands: (bands: AudioBands) => void,
): Promise<MicAudioMonitorHandle> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const AudioCtx = win.AudioContext ?? win.webkitAudioContext;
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
  analyser.smoothingTimeConstant = 0.72;
  source.connect(analyser);

  const bins = new Uint8Array(analyser.frequencyBinCount);
  let rafId = 0;
  let stopped = false;

  const tick = (): void => {
    if (stopped) {
      return;
    }
    analyser.getByteFrequencyData(bins);
    onBands({
      low: averageBand(bins, 0, 6),
      mid: averageBand(bins, 6, 24),
      high: averageBand(bins, 24, 64),
    });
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

export function speakReplyText(
  text: string,
  callbacks?: {
    onStart?: () => void;
    onEnd?: () => void;
    onError?: () => void;
  },
): boolean {
  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    typeof window.SpeechSynthesisUtterance !== 'function'
  ) {
    return false;
  }

  const clean = text.trim();
  if (!clean) {
    return false;
  }

  window.speechSynthesis.cancel();
  const utterance = new window.SpeechSynthesisUtterance(clean);
  utterance.onstart = () => {
    callbacks?.onStart?.();
  };
  utterance.onend = () => {
    callbacks?.onEnd?.();
  };
  utterance.onerror = () => {
    callbacks?.onError?.();
  };
  window.speechSynthesis.speak(utterance);
  return true;
}

export function stopSpeakingReply(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}
