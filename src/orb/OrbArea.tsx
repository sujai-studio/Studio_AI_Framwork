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

function getHomeOrbScale(): number {
  if (typeof window === 'undefined' || window.innerHeight <= 0) {
    return 0.27;
  }
  // Base sphere diameter is ~45% of viewport height; target ~96px diameter on Home.
  const basePx = window.innerHeight * 0.45;
  return Math.min(0.45, Math.max(0.2, 96 / basePx));
}

function getHomeVerticalShiftRatio(): number {
  if (typeof window === 'undefined' || window.innerHeight <= 0) {
    return 0.25;
  }
  // Place the 96px orb cleanly above the centered greeting block.
  return window.innerHeight < 700 ? 0.27 : 0.24;
}

function getDefaultOrbColorFromTokens(): string {
  if (typeof window === 'undefined') {
    return '';
  }
  const val = window
    .getComputedStyle(document.documentElement)
    .getPropertyValue('--color-orb-default')
    .trim();
  return val;
}

export function OrbArea(props: OrbAreaProps): ReactElement {
  const [chatShiftRatio, setChatShiftRatio] = useState<number>(getWideScreenShiftRatio);
  const [homeOrbScale, setHomeOrbScale] = useState<number>(getHomeOrbScale);
  const [homeVerticalShift, setHomeVerticalShift] = useState<number>(getHomeVerticalShiftRatio);

  const theme = useAppStore((s) => s.theme);
  const activeView = useAppStore((s) => s.activeView);
  const state = useOrbStore((s) => s.state);
  const energy = useOrbStore((s) => s.energy);
  const progress = useOrbStore((s) => s.progress);
  const audioBands = useOrbStore((s) => s.audioBands);
  const quality = useOrbStore((s) => s.quality);
  const reducedMotionOverride = useOrbStore((s) => s.reducedMotionOverride);
  const customOrbColor = useOrbStore((s) => s.customOrbColor);
  const errorNonce = useOrbStore((s) => s.errorNonce);
  const setFps = useOrbStore((s) => s.setFps);
  const developerMode = useAppStore((s) => s.developerMode);
  const [tokenOrbColor, setTokenOrbColor] = useState<string>(getDefaultOrbColorFromTokens);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setTokenOrbColor(getDefaultOrbColorFromTokens());
    });
    return () => {
      cancelAnimationFrame(id);
    };
  }, [theme]);

  useEffect(() => {
    const handleResize = (): void => {
      setChatShiftRatio(getWideScreenShiftRatio());
      setHomeOrbScale(getHomeOrbScale());
      setHomeVerticalShift(getHomeVerticalShiftRatio());
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  const tier = QUALITY_TIERS[quality];
  const normalizedProgress = normalizeProgress(progress);
  const resolvedReducedMotion = props.reducedMotion ?? reducedMotionOverride;
  const isHome = activeView === 'home';

  return (
    <section className="orb-area" data-view={activeView} aria-label="Orb area">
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
          horizontalShiftRatio={props.horizontalShiftRatio ?? (isHome ? 0 : chatShiftRatio)}
          verticalShiftRatio={props.verticalShiftRatio ?? (isHome ? homeVerticalShift : 0)}
          orbScale={props.orbScale ?? (isHome ? homeOrbScale : 1)}
          variant={props.variant ?? (isHome ? 'home' : 'particles')}
          errorNonce={props.errorNonce ?? errorNonce}
          onFpsUpdate={props.onFpsUpdate ?? setFps}
          color={props.color ?? customOrbColor ?? tokenOrbColor}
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
