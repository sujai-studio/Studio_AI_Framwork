import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFibonacciGeometry } from './createFibonacciGeometry';
import { OrbDevPanel } from './OrbDevPanel';
import { normalizeProgress, ORB_STATES, QUALITY_TIERS } from './orbStateMachine';
import { ParticleSphere } from './ParticleSphere';
import { useOrbStore } from './useOrbStore';

vi.mock('@react-three/fiber', () => ({
  Canvas: ({
    children,
    frameloop,
  }: {
    children: ReactNode;
    frameloop?: 'always' | 'demand' | 'never';
  }) => (
    <div data-testid="r3f-canvas" data-frameloop={frameloop}>
      {children}
    </div>
  ),
  useFrame: vi.fn(),
  useThree: () => ({ viewport: { width: 5, height: 3 } }),
}));

describe('createFibonacciGeometry', () => {
  it('distributes count points evenly on a sphere with seed and index attributes', () => {
    const count = 200;
    const radius = 1.5;
    const geometry = createFibonacciGeometry(count, radius);

    const positionAttr = geometry.getAttribute('position');
    const seedAttr = geometry.getAttribute('aSeed');
    const indexAttr = geometry.getAttribute('aIndex');

    expect(positionAttr.count).toBe(count);
    expect(seedAttr.count).toBe(count);
    expect(indexAttr.count).toBe(count);
    expect(indexAttr.getX(0)).toBe(0);
    expect(indexAttr.getX(count - 1)).toBe(1);

    for (let i = 0; i < count; i += 1) {
      const length = Math.hypot(positionAttr.getX(i), positionAttr.getY(i), positionAttr.getZ(i));
      expect(length).toBeCloseTo(radius, 4);
    }

    geometry.dispose();
  });
});

describe('orbStateMachine', () => {
  it('defines all six orb states and million-plus ultra quality tier', () => {
    expect(ORB_STATES).toEqual(['idle', 'listening', 'thinking', 'acting', 'speaking', 'error']);
    expect(QUALITY_TIERS.ultra.count).toBeGreaterThanOrEqual(1_000_000);
    expect(normalizeProgress({ step: 2, total: 5, label: 'Test' })).toBeCloseTo(0.4);
    expect(normalizeProgress({ step: 1, total: 0, label: 'Zero' })).toBe(0);
  });
});

describe('ParticleSphere', () => {
  const originalVisibility = Object.getOwnPropertyDescriptor(document, 'visibilityState');

  afterEach(() => {
    if (originalVisibility) {
      Object.defineProperty(document, 'visibilityState', originalVisibility);
    }
    vi.restoreAllMocks();
  });

  it('pauses frameloop when the document is hidden and resumes when visible', () => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });

    render(<ParticleSphere count={128} energy={0.6} color="#0A84FF" />);
    const canvas = screen.getByTestId('r3f-canvas');
    expect(canvas).toHaveAttribute('data-frameloop', 'always');

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(canvas).toHaveAttribute('data-frameloop', 'never');

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(canvas).toHaveAttribute('data-frameloop', 'always');
  });

  it('disposes BufferGeometry and ShaderMaterial on unmount', () => {
    const geometryDisposeSpy = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const materialDisposeSpy = vi.spyOn(THREE.ShaderMaterial.prototype, 'dispose');

    const { unmount } = render(<ParticleSphere count={64} energy={0.3} color="#0A84FF" />);
    expect(geometryDisposeSpy).not.toHaveBeenCalled();
    expect(materialDisposeSpy).not.toHaveBeenCalled();

    unmount();

    expect(geometryDisposeSpy).toHaveBeenCalledTimes(1);
    expect(materialDisposeSpy).toHaveBeenCalledTimes(1);
  });
});

describe('OrbDevPanel', () => {
  beforeEach(() => {
    useOrbStore.setState({
      state: 'idle',
      prevState: 'idle',
      energy: 0.45,
      progress: { step: 2, total: 5, label: 'Synthesizing context' },
      audioBands: { low: 0.35, mid: 0.55, high: 0.25 },
      quality: 'medium',
      fps: 60,
      reducedMotionOverride: null,
      errorNonce: 0,
    });
  });

  it('allows previewing orb states, progress, and quality tiers', () => {
    render(<OrbDevPanel />);

    fireEvent.click(screen.getByRole('button', { name: /Orb: idle/i }));
    expect(screen.getByRole('region', { name: 'Orb dev panel' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'acting' }));
    expect(useOrbStore.getState().state).toBe('acting');

    fireEvent.change(screen.getByRole('slider', { name: 'Task progress step' }), {
      target: { value: '4' },
    });
    expect(useOrbStore.getState().progress.step).toBe(4);

    fireEvent.click(screen.getByRole('button', { name: QUALITY_TIERS.ultra.label }));
    expect(useOrbStore.getState().quality).toBe('ultra');
  });
});
