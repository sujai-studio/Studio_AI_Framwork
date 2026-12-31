export { DotSphere } from './DotSphere';
export type { DotSphereProps } from './DotSphere';
export { StageModeOverlay } from './StageModeOverlay';
export { OrbDevPanel } from './OrbDevPanel';
export {
  ORB_STATES,
  ORB_STATE_IDS,
  QUALITY_TIERS,
  detectDefaultQualityTier,
  normalizeProgress,
} from './orbStateMachine';
export type {
  AudioBands,
  OrbState,
  QualityTier,
  QualityTierConfig,
  TaskProgress,
} from './orbStateMachine';
export { useOrbStore } from './useOrbStore';
export type { OrbStoreState } from './useOrbStore';
