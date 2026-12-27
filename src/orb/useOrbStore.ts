import { create } from 'zustand';
import {
  detectDefaultQualityTier,
  type AudioBands,
  type OrbState,
  type QualityTier,
  type TaskProgress,
} from './orbStateMachine';

export interface OrbStoreState {
  state: OrbState;
  prevState: OrbState;
  energy: number;
  progress: TaskProgress;
  audioBands: AudioBands;
  quality: QualityTier;
  fps: number;
  reducedMotionOverride: boolean | null;
  errorNonce: number;
  setState: (next: OrbState) => void;
  setEnergy: (energy: number) => void;
  setProgress: (progress: TaskProgress) => void;
  setAudioBands: (bands: AudioBands) => void;
  setQuality: (quality: QualityTier) => void;
  setFps: (fps: number) => void;
  setReducedMotionOverride: (value: boolean | null) => void;
  triggerError: () => void;
}

export const useOrbStore = create<OrbStoreState>()((set) => ({
  state: 'idle',
  prevState: 'idle',
  energy: 0.45,
  progress: {
    step: 2,
    total: 5,
    label: 'Synthesizing context',
  },
  audioBands: {
    low: 0.35,
    mid: 0.55,
    high: 0.25,
  },
  quality: detectDefaultQualityTier(),
  fps: 60,
  reducedMotionOverride: null,
  errorNonce: 0,
  setState: (next) => {
    set((current) => ({
      prevState: current.state,
      state: next,
      errorNonce: next === 'error' ? current.errorNonce + 1 : current.errorNonce,
    }));
  },
  setEnergy: (energy) => {
    set({ energy: Math.max(0, Math.min(1, energy)) });
  },
  setProgress: (progress) => {
    set({ progress });
  },
  setAudioBands: (audioBands) => {
    set({ audioBands });
  },
  setQuality: (quality) => {
    set({ quality });
  },
  setFps: (fps) => {
    set({ fps });
  },
  setReducedMotionOverride: (reducedMotionOverride) => {
    set({ reducedMotionOverride });
  },
  triggerError: () => {
    set((current) => ({
      prevState: current.state,
      state: 'error',
      errorNonce: current.errorNonce + 1,
    }));
  },
}));
