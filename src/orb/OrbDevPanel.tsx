import { SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useState, type ReactElement } from 'react';
import { ORB_STATES, QUALITY_TIERS, type OrbState, type QualityTier } from './orbStateMachine';
import { useOrbStore } from './useOrbStore';
import { usePrefersReducedMotion } from './usePrefersReducedMotion';
import './OrbDevPanel.css';

const QUALITY_KEYS: readonly QualityTier[] = ['low', 'medium', 'high', 'ultra'];

export function OrbDevPanel(): ReactElement {
  const [isOpen, setIsOpen] = useState(false);

  const state = useOrbStore((s) => s.state);
  const energy = useOrbStore((s) => s.energy);
  const progress = useOrbStore((s) => s.progress);
  const audioBands = useOrbStore((s) => s.audioBands);
  const quality = useOrbStore((s) => s.quality);
  const fps = useOrbStore((s) => s.fps);
  const reducedMotionOverride = useOrbStore((s) => s.reducedMotionOverride);

  const setState = useOrbStore((s) => s.setState);
  const setEnergy = useOrbStore((s) => s.setEnergy);
  const setProgress = useOrbStore((s) => s.setProgress);
  const setAudioBands = useOrbStore((s) => s.setAudioBands);
  const setQuality = useOrbStore((s) => s.setQuality);
  const setReducedMotionOverride = useOrbStore((s) => s.setReducedMotionOverride);
  const triggerError = useOrbStore((s) => s.triggerError);

  const osReducedMotion = usePrefersReducedMotion();
  const effectiveReducedMotion = reducedMotionOverride ?? osReducedMotion;

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [isOpen]);

  const handleStateClick = (next: OrbState): void => {
    if (next === 'error') {
      triggerError();
      return;
    }
    setState(next);
  };

  return (
    <div className="orb-dev" aria-label="Orb developer controls">
      {isOpen && (
        <div className="orb-dev__panel" role="region" aria-label="Orb dev panel">
          <div className="orb-dev__header">
            <div className="orb-dev__header-left">
              <SlidersHorizontal size={13} strokeWidth={1.75} aria-hidden="true" />
              <span className="orb-dev__title">Orb Controls</span>
            </div>
            <div className="orb-dev__header-right">
              <span className="orb-dev__fps-pill">{fps} FPS</span>
              <button
                type="button"
                className="orb-dev__close"
                aria-label="Close orb controls"
                onClick={() => {
                  setIsOpen(false);
                }}
              >
                <X size={13} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="orb-dev__section">
            <div className="orb-dev__label">
              <span>State</span>
              <span className="orb-dev__value">
                {QUALITY_TIERS[quality].count.toLocaleString()} pts
              </span>
            </div>
            <div className="orb-dev__grid-3">
              {ORB_STATES.map((orbState) => (
                <button
                  key={orbState}
                  type="button"
                  className={`orb-dev__chip${state === orbState ? ' orb-dev__chip--active' : ''}`}
                  onClick={() => {
                    handleStateClick(orbState);
                  }}
                >
                  {orbState}
                </button>
              ))}
            </div>
          </div>

          <div className="orb-dev__section">
            <div className="orb-dev__label">
              <span>Task Progress</span>
              <span className="orb-dev__value">
                {progress.step}/{progress.total}
              </span>
            </div>
            <input
              type="range"
              className="orb-dev__slider"
              min={0}
              max={Math.max(1, progress.total)}
              step={1}
              value={progress.step}
              aria-label="Task progress step"
              onChange={(event) => {
                setProgress({
                  ...progress,
                  step: Number(event.target.value),
                });
              }}
            />
            <input
              type="text"
              className="orb-dev__input"
              value={progress.label}
              aria-label="Task progress label"
              onChange={(event) => {
                setProgress({
                  ...progress,
                  label: event.target.value,
                });
              }}
            />
          </div>

          <div className="orb-dev__section">
            <div className="orb-dev__label">
              <span>Energy</span>
              <span className="orb-dev__value">{energy.toFixed(2)}</span>
            </div>
            <input
              type="range"
              className="orb-dev__slider"
              min={0}
              max={1}
              step={0.01}
              value={energy}
              aria-label="Orb energy"
              onChange={(event) => {
                setEnergy(Number(event.target.value));
              }}
            />
          </div>

          <div className="orb-dev__section">
            <div className="orb-dev__label">
              <span>Audio Bands</span>
              <span className="orb-dev__value">
                {audioBands.low.toFixed(2)} / {audioBands.mid.toFixed(2)} /{' '}
                {audioBands.high.toFixed(2)}
              </span>
            </div>
            <div className="orb-dev__bands">
              <div className="orb-dev__band">
                <span className="orb-dev__band-label">Low</span>
                <input
                  type="range"
                  className="orb-dev__slider"
                  min={0}
                  max={1}
                  step={0.05}
                  value={audioBands.low}
                  aria-label="Low audio band"
                  onChange={(event) => {
                    setAudioBands({ ...audioBands, low: Number(event.target.value) });
                  }}
                />
              </div>
              <div className="orb-dev__band">
                <span className="orb-dev__band-label">Mid</span>
                <input
                  type="range"
                  className="orb-dev__slider"
                  min={0}
                  max={1}
                  step={0.05}
                  value={audioBands.mid}
                  aria-label="Mid audio band"
                  onChange={(event) => {
                    setAudioBands({ ...audioBands, mid: Number(event.target.value) });
                  }}
                />
              </div>
              <div className="orb-dev__band">
                <span className="orb-dev__band-label">High</span>
                <input
                  type="range"
                  className="orb-dev__slider"
                  min={0}
                  max={1}
                  step={0.05}
                  value={audioBands.high}
                  aria-label="High audio band"
                  onChange={(event) => {
                    setAudioBands({ ...audioBands, high: Number(event.target.value) });
                  }}
                />
              </div>
            </div>
          </div>

          <div className="orb-dev__section">
            <div className="orb-dev__label">
              <span>Quality Tier</span>
            </div>
            <div className="orb-dev__grid-2">
              {QUALITY_KEYS.map((tier) => (
                <button
                  key={tier}
                  type="button"
                  className={`orb-dev__chip${quality === tier ? ' orb-dev__chip--active' : ''}`}
                  onClick={() => {
                    setQuality(tier);
                  }}
                >
                  {QUALITY_TIERS[tier].label}
                </button>
              ))}
            </div>
          </div>

          <div className="orb-dev__section">
            <div className="orb-dev__label">
              <span>Motion</span>
              <span className="orb-dev__value">{effectiveReducedMotion ? 'Reduced' : 'Full'}</span>
            </div>
            <div className="orb-dev__grid-3">
              <button
                type="button"
                className={`orb-dev__chip${reducedMotionOverride === null ? ' orb-dev__chip--active' : ''}`}
                onClick={() => {
                  setReducedMotionOverride(null);
                }}
              >
                Auto
              </button>
              <button
                type="button"
                className={`orb-dev__chip${reducedMotionOverride === true ? ' orb-dev__chip--active' : ''}`}
                onClick={() => {
                  setReducedMotionOverride(true);
                }}
              >
                Reduced
              </button>
              <button
                type="button"
                className={`orb-dev__chip${reducedMotionOverride === false ? ' orb-dev__chip--active' : ''}`}
                onClick={() => {
                  setReducedMotionOverride(false);
                }}
              >
                Full
              </button>
            </div>
          </div>
        </div>
      )}

      <button
        type="button"
        className="orb-dev__toggle"
        aria-expanded={isOpen}
        onClick={() => {
          setIsOpen((prev) => !prev);
        }}
      >
        <SlidersHorizontal size={12} strokeWidth={1.75} aria-hidden="true" />
        <span>Orb: {state}</span>
        <span className="orb-dev__fps">{fps} FPS</span>
      </button>
    </div>
  );
}
