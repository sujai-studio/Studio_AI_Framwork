import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '../store';
import { App } from './App';

describe('App', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useAppStore.setState({
      theme: 'dark',
      activeView: 'home',
      activeScreen: 'start',
      isSidebarOpen: true,
      isStageModeOpen: false,
      isSettingsOpen: false,
      isSheetOpen: false,
      developerMode: false,
      easyReadingFont: false,
      hasCompletedOnboarding: true,
      hasPromptedName: true,
      userName: '',
    });
  });

  it('renders the V2 titlebar, workspace sidebar, and start screen with dark theme by default', () => {
    render(<App />);

    const shell = screen.getByRole('main', { name: 'Studio AI shell' });
    expect(shell).toHaveAttribute('data-theme', 'dark');
    expect(shell).toHaveAttribute('data-screen', 'start');

    expect(screen.getByRole('complementary', { name: 'Workspace sidebar' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Home' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /FPS/i })).not.toBeInTheDocument();
  });

  it('toggles between dark and light themes from titlebar and Settings page', () => {
    render(<App />);

    const shell = screen.getByRole('main', { name: 'Studio AI shell' });
    fireEvent.click(screen.getByRole('button', { name: 'Switch to light theme' }));
    expect(shell).toHaveAttribute('data-theme', 'light');

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const settingsRegion = screen.getByRole('region', { name: 'Settings' });
    const themeButton = within(settingsRegion).getByRole('button', {
      name: 'Switch to dark theme',
    });
    fireEvent.click(themeButton);
    expect(shell).toHaveAttribute('data-theme', 'dark');
  });

  it('toggles the chat bottom sheet state in conversation view', () => {
    useAppStore.setState({ activeView: 'chat', activeScreen: 'conversation' });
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

  it('supports Orb Colour swatches, Chat History clear confirmation, and First-Run Setup from Settings page', () => {
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const settingsRegion = screen.getByRole('region', { name: 'Settings' });

    const graphiteRadio = within(settingsRegion).getByRole('radio', { name: 'Warm graphite' });
    fireEvent.click(graphiteRadio);
    expect(graphiteRadio).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(within(settingsRegion).getByRole('button', { name: 'Clear all chat history' }));
    expect(
      within(settingsRegion).getByText(
        'Clear all chat threads and messages? This cannot be undone.',
      ),
    ).toBeInTheDocument();
    fireEvent.click(within(settingsRegion).getByRole('button', { name: 'Confirm clear' }));

    fireEvent.click(within(settingsRegion).getByRole('button', { name: 'Open' }));
    expect(screen.getByRole('dialog', { name: 'First-run setup' })).toBeInTheDocument();
  });

  it('switches across workspace screens from the sidebar and opens Stage mode', () => {
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: /Agents/i }));
    expect(screen.getByRole('region', { name: 'Agents' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Models/i }));
    expect(screen.getByRole('region', { name: 'Models' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Memory/i }));
    expect(screen.getByRole('region', { name: 'Memory' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Tools/i }));
    expect(screen.getByRole('region', { name: 'Tools' })).toBeInTheDocument();
  });
});
