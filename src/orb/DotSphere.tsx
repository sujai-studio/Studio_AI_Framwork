import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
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

  const [angle, setAngle] = useState(0);
  const [pulse, setPulse] = useState(0);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);

  useEffect(() => {
    if (effectiveReducedMotion) {
      setAngle(0);
      setPulse(0);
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
      setAngle((prev) => (prev + dt * speed) % (Math.PI * 2));
      setPulse(Math.sin(now * 0.0025));
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, [effectiveReducedMotion, state]);

  const dots = useMemo(() => {
    const cx = size / 2;
    const cy = size / 2;
    const audioBoost = (audioBands.low * 0.5 + audioBands.mid * 0.35 + audioBands.high * 0.15) * 0.08;
    const breathe =
      effectiveReducedMotion || state === 'idle'
        ? 0
        : pulse * (0.025 + energy * 0.03) + audioBoost;
    const r = size * (0.43 + breathe);
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);

    const rendered: Array<{ key: number; cx: number; cy: number; r: number; opacity: number }> = [];
    for (let i = 0; i < UNIT_POINTS.length; i++) {
      const p = UNIT_POINTS[i];
      if (!p) {
        continue;
      }
      const rx = p.x * cosA - p.z * sinA;
      const rz = p.x * sinA + p.z * cosA;
      if (rz < -0.15) {
        continue;
      }
      const depth = (rz + 1) / 2;
      const dotR = (size / 128) * (0.75 + depth * 1.15);
      const opacity = Number((0.2 + depth * 0.8).toFixed(2));
      rendered.push({
        key: i,
        cx: Number((cx + rx * r).toFixed(1)),
        cy: Number((cy + p.y * r).toFixed(1)),
        r: Number(dotR.toFixed(2)),
        opacity,
      });
    }
    return rendered;
  }, [angle, audioBands.high, audioBands.low, audioBands.mid, effectiveReducedMotion, energy, pulse, size, state]);

  return (
    <svg
      className={`dot-sphere${className ? ` ${className}` : ''}`}
      width={size}
      height={size}
      viewBox={`0 0 ${String(size)} ${String(size)}`}
      aria-hidden="true"
      style={color ? { color } : undefined}
    >
      {dots.map((d) => (
        <circle key={d.key} cx={d.cx} cy={d.cy} r={d.r} fill="currentColor" fillOpacity={d.opacity} />
      ))}
    </svg>
  );
}
