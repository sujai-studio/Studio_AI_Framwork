import { useEffect, useMemo, useRef, type ReactElement } from 'react';
import type { AudioBands, OrbState } from './orbStateMachine';
import { usePrefersReducedMotion } from './usePrefersReducedMotion';

export interface DotSphereProps {
  readonly size?: number;
  readonly state?: OrbState;
  readonly energy?: number;
  readonly audioBands?: AudioBands;
  readonly color?: string | null;
  readonly reducedMotion?: boolean | null;
  readonly className?: string;
}

const DOT_COUNT = 210;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

interface SpherePoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

function buildFibonacciUnitPoints(): readonly SpherePoint[] {
  const pts: SpherePoint[] = [];
  for (let i = 0; i < DOT_COUNT; i++) {
    const y = 1 - (i / (DOT_COUNT - 1)) * 2;
    const radiusAtY = Math.sqrt(1 - y * y);
    const theta = GOLDEN_ANGLE * i;
    pts.push({
      x: Math.cos(theta) * radiusAtY,
      y,
      z: Math.sin(theta) * radiusAtY,
    });
  }
  return pts;
}

const UNIT_POINTS = buildFibonacciUnitPoints();

function applySphereGeometry(
  circles: readonly (SVGCircleElement | null)[],
  size: number,
  angle: number,
  pulse: number,
  energy: number,
  audioBands: AudioBands,
  state: OrbState,
  reducedMotion: boolean,
): void {
  const cx = size / 2;
  const cy = size / 2;
  const lowPulse = reducedMotion ? 0 : audioBands.low * 0.12;
  const midWaveAmp = reducedMotion ? 0 : audioBands.mid * 0.09;
  const highShimmerAmp = reducedMotion ? 0 : audioBands.high;
  const breathe =
    reducedMotion || state === 'idle' ? 0 : pulse * (0.02 + energy * 0.025) + lowPulse;
  const baseR = size * (0.42 + breathe);
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);

  for (let i = 0; i < UNIT_POINTS.length; i++) {
    const el = circles[i];
    const p = UNIT_POINTS[i];
    if (!el || !p) {
      continue;
    }
    const rx = p.x * cosA - p.z * sinA;
    const rz = p.x * sinA + p.z * cosA;
    if (rz < -0.15) {
      el.setAttribute('fill-opacity', '0');
      continue;
    }
    const wave =
      midWaveAmp > 0 ? Math.sin(p.y * 7.0 + angle * 5.0 + i * 0.18) * midWaveAmp * size : 0;
    const r = baseR + wave;
    const depth = (rz + 1) / 2;
    const shimmer =
      highShimmerAmp > 0
        ? (0.5 + 0.5 * Math.sin(angle * 12.0 + i * 1.7)) * highShimmerAmp * 0.35
        : 0;
    const dotR = (size / 128) * (0.75 + depth * 1.15 + shimmer);
    const opacity = Math.min(1, 0.2 + depth * 0.8 + shimmer * 0.4).toFixed(2);
    el.setAttribute('cx', (cx + rx * r).toFixed(1));
    el.setAttribute('cy', (cy + p.y * r).toFixed(1));
    el.setAttribute('r', dotR.toFixed(2));
    el.setAttribute('fill-opacity', opacity);
  }
}

export function DotSphere({
  size = 128,
  state = 'idle',
  energy = 0.45,
  audioBands = { low: 0, mid: 0, high: 0 },
  color = null,
  reducedMotion = null,
  className = '',
}: DotSphereProps): ReactElement {
  const osReducedMotion = usePrefersReducedMotion();
  const effectiveReducedMotion = reducedMotion ?? osReducedMotion;

  const circleRefs = useRef<(SVGCircleElement | null)[]>([]);
  const angleRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);
  const propsRef = useRef({ size, energy, audioBands, state, effectiveReducedMotion });
  propsRef.current = { size, energy, audioBands, state, effectiveReducedMotion };

  const initialDots = useMemo(() => {
    const cx = size / 2;
    const cy = size / 2;
    const r = size * 0.43;
    return UNIT_POINTS.map((p, idx) => {
      if (p.z < -0.15) {
        return { key: idx, cx, cy, r: 0, opacity: 0 };
      }
      const depth = (p.z + 1) / 2;
      return {
        key: idx,
        cx: Number((cx + p.x * r).toFixed(1)),
        cy: Number((cy + p.y * r).toFixed(1)),
        r: Number(((size / 128) * (0.75 + depth * 1.15)).toFixed(2)),
        opacity: Number((0.2 + depth * 0.8).toFixed(2)),
      };
    });
  }, [size]);

  useEffect(() => {
    if (effectiveReducedMotion) {
      angleRef.current = 0;
      applySphereGeometry(circleRefs.current, size, 0, 0, energy, audioBands, state, true);
      return undefined;
    }

    const speed =
      state === 'thinking' || state === 'acting'
        ? 0.55
        : state === 'speaking'
          ? 0.42
          : state === 'listening'
            ? 0.35
            : state === 'error'
              ? 0.05
              : 0.16;

    const tick = (now: number): void => {
      if (document.visibilityState === 'hidden') {
        lastTimeRef.current = now;
        rafRef.current = requestAnimationFrame(tick);
        return;
      }

      const dt = lastTimeRef.current ? Math.min(0.05, (now - lastTimeRef.current) / 1000) : 0;
      lastTimeRef.current = now;
      angleRef.current = (angleRef.current + dt * speed) % (Math.PI * 2);
      const pulse = Math.sin(now * 0.0025);
      const p = propsRef.current;
      applySphereGeometry(
        circleRefs.current,
        p.size,
        angleRef.current,
        pulse,
        p.energy,
        p.audioBands,
        p.state,
        p.effectiveReducedMotion,
      );
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, [audioBands, effectiveReducedMotion, energy, size, state]);

  return (
    <svg
      className={`dot-sphere${className ? ` ${className}` : ''}`}
      width={size}
      height={size}
      viewBox={`0 0 ${String(size)} ${String(size)}`}
      aria-hidden="true"
      style={color ? { color } : undefined}
    >
      {state === 'error' && (
        <circle
          cx={size / 2}
          cy={size / 2}
          r={Number((size * 0.47).toFixed(1))}
          fill="none"
          stroke="currentColor"
          strokeOpacity={0.55}
          strokeWidth={1.5}
          strokeDasharray="4 4"
        />
      )}
      {initialDots.map((d, idx) => (
        <circle
          key={d.key}
          ref={(el) => {
            circleRefs.current[idx] = el;
          }}
          cx={d.cx}
          cy={d.cy}
          r={d.r}
          fill="currentColor"
          fillOpacity={d.opacity}
        />
      ))}
    </svg>
  );
}
