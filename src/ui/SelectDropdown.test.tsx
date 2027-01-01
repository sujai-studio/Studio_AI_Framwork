import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SelectDropdown } from './SelectDropdown';

const OPTIONS = [
  { value: 'ollama', label: 'Ollama' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic' },
] as const;

describe('SelectDropdown', () => {
  it('opens on click, supports keyboard navigation, Enter selection, and Escape close', () => {
    const onChange = vi.fn();
    render(
      <SelectDropdown
        ariaLabel="Provider preset"
        value="ollama"
        options={OPTIONS}
        onChange={onChange}
      />,
    );

    const trigger = screen.getByRole('combobox', { name: 'Provider preset' });
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });

    expect(screen.getByRole('listbox', { name: 'Provider preset' })).toBeInTheDocument();

    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(trigger, { key: 'Enter' });

    expect(onChange).toHaveBeenCalledWith('openai');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    fireEvent.click(trigger);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('anchors upward popover 8px above the trigger button even inside a composer container', () => {
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });

    const { container } = render(
      <div className="v2-composer">
        <SelectDropdown
          ariaLabel="Active agent"
          value="ollama"
          options={OPTIONS}
          onChange={vi.fn()}
        />
      </div>,
    );

    const composer = container.querySelector('.v2-composer') as HTMLElement;
    const trigger = screen.getByRole('combobox', { name: 'Active agent' });

    vi.spyOn(composer, 'getBoundingClientRect').mockReturnValue({
      top: 660,
      bottom: 780,
      left: 100,
      right: 700,
      width: 600,
      height: 120,
      x: 100,
      y: 660,
      toJSON: () => ({}),
    });
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue({
      top: 720,
      bottom: 752,
      left: 120,
      right: 260,
      width: 140,
      height: 32,
      x: 120,
      y: 720,
      toJSON: () => ({}),
    });

    fireEvent.click(trigger);
    const listbox = screen.getByRole('listbox', { name: 'Active agent' });
    // window.innerHeight (800) - trigger.top (720) + 8 = 88px (NOT 800 - 660 + 8 = 148px)
    expect(listbox.style.bottom).toBe('88px');
  });
});
