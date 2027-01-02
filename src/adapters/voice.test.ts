import { describe, expect, it } from 'vitest';
import { extractAudioBands } from './voice';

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
