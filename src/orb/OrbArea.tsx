import { useEffect, useState, type ReactElement } from 'react';
import { useAppStore } from '../store';
import { OrbDevPanel } from './OrbDevPanel';
import { normalizeProgress, QUALITY_TIERS } from './orbStateMachine';
import { ParticleSphere, type ParticleSphereProps } from './ParticleSphere';
import { useOrbStore } from './useOrbStore';
import './OrbArea.css';

export type OrbAreaProps = ParticleSphereProps;

function getWideScreenShiftRatio(): number {
  if (typeof window === 'undefined') {
    return -0.15;
  }
  const w = window.innerWidth;
  if (w <= 900 || w <= 0) {
    return 0;
  }
  const chatWidth = Math.min(390, Math.max(320, w * 0.28));
  return -(chatWidth + 24) / (2 * w);
}

export function OrbArea(props: OrbAreaProps): ReactElement {
  const [shiftRatio, setShiftRatio] = useState<number>(getWideScreenShiftRatio);

  const state = useOrbStore((s) => s.state);
  const energy = useOrbStore((s) => s.energy);
  const progress = useOrbStore((s) => s.progress);
  const audioBands = useOrbStore((s) => s.audioBands);
  const quality = useOrbStore((s) => s.quality);
  const reducedMotionOverride = useOrbStore((s) => s.reducedMotionOverride);
  const errorNonce = useOrbStore((s) => s.errorNonce);
  const setFps = useOrbStore((s) => s.setFps);
  const developerMode = useAppStore((s) => s.developerMode);

  useEffect(() => {
    const handleResize = (): void => {
      setShiftRatio(getWideScreenShiftRatio());
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  const tier = QUALITY_TIERS[quality];
  const normalizedProgress = normalizeProgress(progress);
  const resolvedReducedMotion = props.reducedMotion ?? reducedMotionOverride;

  return (
    <section className="orb-area" aria-label="Orb area">
      <div className="orb-area__glow" aria-hidden="true" />
      <div className="orb-area__canvas" data-testid="orb-stage">
        <ParticleSphere
          count={props.count ?? tier.count}
          energy={props.energy ?? energy}
          state={props.state ?? state}
          progress={props.progress ?? normalizedProgress}
          audioBands={props.audioBands ?? audioBands}
          sizeScale={props.sizeScale ?? tier.pointSizeScale}
          alphaScale={props.alphaScale ?? tier.alphaScale}
          dpr={props.dpr ?? tier.dpr}
          horizontalShiftRatio={props.horizontalShiftRatio ?? shiftRatio}
          errorNonce={props.errorNonce ?? errorNonce}
          onFpsUpdate={props.onFpsUpdate ?? setFps}
          {...(props.color !== undefined ? { color: props.color } : {})}
          {...(resolvedReducedMotion !== null ? { reducedMotion: resolvedReducedMotion } : {})}
        />
      </div>

      {state === 'acting' && (
        <div className="orb-area__progress" role="status" aria-label="Task progress">
          <span>{progress.label}</span>
          <span className="orb-area__progress-count">
            {progress.step}/{progress.total}
          </span>
        </div>
      )}

      {developerMode && <OrbDevPanel />}
    </section>
  );
}
