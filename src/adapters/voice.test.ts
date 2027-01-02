import { describe, expect, it } from 'vitest';
import { computeRmsEnergy, encodePcm16Wav, extractAudioBands, formatMicError } from './voice';

describe('voice audio band extraction', () => {
  it('returns zeroes for silent spectrum bins', () => {
    const bins = new Uint8Array(128);
    expect(extractAudioBands(bins)).toEqual({ low: 0, mid: 0, high: 0 });
  });

  it('distinguishes bass-heavy and treble-heavy spectra accurately', () => {
    const bass = new Uint8Array(128);
    for (let i = 0; i < 6; i += 1) {
      bass[i] = 255;
    }
    const bassBands = extractAudioBands(bass);
    expect(bassBands.low).toBe(1);
    expect(bassBands.mid).toBe(0);
    expect(bassBands.high).toBe(0);

    const treble = new Uint8Array(128);
    for (let i = 28; i < 72; i += 1) {
      treble[i] = 128;
    }
    const trebleBands = extractAudioBands(treble);
    expect(trebleBands.low).toBe(0);
    expect(trebleBands.mid).toBe(0);
    expect(trebleBands.high).toBeCloseTo(128 / 255, 2);
  });
});

describe('offline STT helpers', () => {
  it('computes RMS energy for silent and loud buffers', () => {
    expect(computeRmsEnergy(new Float32Array(0))).toBe(0);
    expect(computeRmsEnergy(new Float32Array(256))).toBe(0);
    const loud = new Float32Array(256).fill(0.5);
    expect(computeRmsEnergy(loud)).toBeCloseTo(0.5, 4);
  });

  it('encodes 48 kHz mono samples into a valid 16 kHz PCM16 WAV', () => {
    const samples = new Float32Array(4800);
    for (let i = 0; i < samples.length; i += 1) {
      samples[i] = Math.sin((2 * Math.PI * 440 * i) / 48_000) * 0.5;
    }
    const wav = encodePcm16Wav(samples, 48_000, 16_000);
    const view = new DataView(wav.buffer);
    const riff = String.fromCharCode(wav[0] ?? 0, wav[1] ?? 0, wav[2] ?? 0, wav[3] ?? 0);
    const wave = String.fromCharCode(wav[8] ?? 0, wav[9] ?? 0, wav[10] ?? 0, wav[11] ?? 0);

    expect(riff).toBe('RIFF');
    expect(wave).toBe('WAVE');
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getUint32(24, true)).toBe(16_000);
    expect(view.getUint16(34, true)).toBe(16); // bits per sample
    expect(wav.byteLength).toBe(44 + 1600 * 2);
  });

  it('maps microphone errors to clear Windows recovery guidance', () => {
    const denied = new Error('Permission denied');
    denied.name = 'NotAllowedError';
    expect(formatMicError(denied)).toContain('Windows Settings → Privacy & security → Microphone');

    const missing = new Error('Requested device not found');
    missing.name = 'NotFoundError';
    expect(formatMicError(missing)).toContain('No microphone was found');

    const busy = new Error('Could not start audio source');
    busy.name = 'NotReadableError';
    expect(formatMicError(busy)).toContain('busy');
  });
});
