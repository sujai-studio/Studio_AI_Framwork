export type OrbState = 'idle' | 'listening' | 'thinking' | 'acting' | 'speaking' | 'error';

export const ORB_STATES: readonly OrbState[] = [
  'idle',
  'listening',
  'thinking',
  'acting',
  'speaking',
  'error',
] as const;

export const ORB_STATE_IDS: Record<OrbState, number> = {
  idle: 0,
  listening: 1,
  thinking: 2,
  acting: 3,
  speaking: 4,
  error: 5,
};

export interface TaskProgress {
  step: number;
  total: number;
  label: string;
}

export interface AudioBands {
  low: number;
  mid: number;
  high: number;
}

export type QualityTier = 'low' | 'medium' | 'high' | 'ultra';

export interface QualityTierConfig {
  label: string;
  count: number;
  dpr: [number, number];
  pointSizeScale: number;
  alphaScale: number;
}

export const QUALITY_TIERS: Record<QualityTier, QualityTierConfig> = {
  low: {
    label: 'Low (35K)',
    count: 35_000,
    dpr: [1, 1],
    pointSizeScale: 1.0,
    alphaScale: 0.72,
  },
  medium: {
    label: 'Medium (150K)',
    count: 150_000,
    dpr: [1, 1.5],
    pointSizeScale: 0.7,
    alphaScale: 0.45,
  },
  high: {
    label: 'High (500K)',
    count: 500_000,
    dpr: [1, 2],
    pointSizeScale: 0.5,
    alphaScale: 0.28,
  },
  ultra: {
    label: 'Ultra (1.5M)',
    count: 1_500_000,
    dpr: [1, 2],
    pointSizeScale: 0.36,
    alphaScale: 0.16,
  },
};

export const ORB_STATE_COLORS: Record<OrbState, string> = {
  idle: '#0A84FF',
  listening: '#30D158',
  thinking: '#BF5AF2',
  acting: '#0A84FF',
  speaking: '#64D2FF',
  error: '#FF453A',
};

export function detectDefaultQualityTier(): QualityTier {
  if (typeof navigator === 'undefined') {
    return 'medium';
  }

  const cores = navigator.hardwareConcurrency || 4;
  if (cores >= 12) {
    return 'high';
  }
  if (cores >= 6) {
    return 'medium';
  }
  return 'low';
}

export function normalizeProgress(progress: TaskProgress): number {
  if (progress.total <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(1, progress.step / progress.total));
}
