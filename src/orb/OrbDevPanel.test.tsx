import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { OrbDevPanel } from './OrbDevPanel';
import { QUALITY_TIERS } from './orbStateMachine';
import { useOrbStore } from './useOrbStore';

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

  it('formats audio bands to two decimals and closes on Escape', () => {
    render(<OrbDevPanel />);

    fireEvent.click(screen.getByRole('button', { name: /Orb: idle/i }));
    expect(screen.getByRole('region', { name: 'Orb dev panel' })).toBeInTheDocument();
    expect(screen.getByText('0.35 / 0.55 / 0.25')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Orb dev panel' })).not.toBeInTheDocument();
  });
});
