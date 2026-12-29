import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../store';
import { App } from './App';

vi.mock('../orb/ParticleSphere', () => ({
  ParticleSphere: () => <div data-testid="particle-sphere-mock" />,
}));

describe('App', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useAppStore.setState({
      theme: 'dark',
      activeView: 'home',
      isSheetOpen: false,
      developerMode: false,
      hasCompletedOnboarding: true,
      hasPromptedName: true,
      userName: '',
    });
  });

  it('renders the Home view, left rail, and orb by default with dark theme', () => {
    render(<App />);

    const shell = screen.getByRole('main', { name: 'Studio AI shell' });
    expect(shell).toHaveAttribute('data-theme', 'dark');
    expect(shell).toHaveAttribute('data-view', 'home');

    expect(screen.getByRole('navigation', { name: 'Primary navigation' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Orb area' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Home' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /FPS/i })).not.toBeInTheDocument();
  });

  it('toggles between dark and light themes from Settings drawer', () => {
    render(<App />);

    const shell = screen.getByRole('main', { name: 'Studio AI shell' });
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));

    const themeButton = screen.getByRole('button', { name: 'Switch to light theme' });
    fireEvent.click(themeButton);
    expect(shell).toHaveAttribute('data-theme', 'light');

    const switchBackButton = screen.getByRole('button', { name: 'Switch to dark theme' });
    fireEvent.click(switchBackButton);
    expect(shell).toHaveAttribute('data-theme', 'dark');
  });

  it('toggles the chat bottom sheet state in chat view', () => {
    useAppStore.setState({ activeView: 'chat' });
    render(<App />);

    const chatPanel = screen.getByRole('complementary', { name: 'Chat panel' });
    expect(chatPanel).toHaveAttribute('data-sheet-open', 'false');

    const grabber = screen.getByRole('button', { name: 'Expand chat sheet' });
    fireEvent.click(grabber);

    expect(chatPanel).toHaveAttribute('data-sheet-open', 'true');
  });

  it('shows the FPS developer badge only when developer mode is enabled in Settings', () => {
    render(<App />);

    expect(screen.queryByText('60 FPS')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const devSwitch = screen.getByRole('switch', { name: 'Developer Mode (FPS)' });
    fireEvent.click(devSwitch);

    expect(screen.getByText('60 FPS')).toBeInTheDocument();
  });

  it('prompts upgrading users once for their local name with Skip and allows editing in Settings', () => {
    useAppStore.setState({
      hasCompletedOnboarding: true,
      hasPromptedName: false,
      userName: '',
    });

    render(<App />);

    expect(screen.getByRole('dialog', { name: 'Personalize greeting' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Your Name'), { target: { value: 'Jordan' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(screen.queryByRole('dialog', { name: 'Personalize greeting' })).not.toBeInTheDocument();
    expect(useAppStore.getState().userName).toBe('Jordan');
    expect(useAppStore.getState().hasPromptedName).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const nameInput = screen.getByLabelText('Display name');
    expect(nameInput).toHaveValue('Jordan');
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(useAppStore.getState().userName).toBe('');
  });

  it('toggles Easy-reading font in Settings and sets data-easy-reading', () => {
    render(<App />);

    const shell = screen.getByRole('main', { name: 'Studio AI shell' });
    expect(shell).toHaveAttribute('data-easy-reading', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Easy-reading font' }));

    expect(shell).toHaveAttribute('data-easy-reading', 'true');
    expect(document.documentElement).toHaveAttribute('data-easy-reading', 'true');
  });
});
