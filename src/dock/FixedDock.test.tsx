import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as adapters from '../adapters';
import { SAMPLE_MANIFESTS, useRegistryStore } from '../registry';
import { FixedDock } from './FixedDock';

describe('FixedDock', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(adapters, 'getAllowedFolder').mockResolvedValue(null);
    vi.spyOn(adapters, 'hasSearchApiKey').mockResolvedValue(false);
    vi.spyOn(adapters, 'listMemories').mockResolvedValue([]);
    useRegistryStore.setState({
      manifests: SAMPLE_MANIFESTS,
      ollamaStatus: 'idle',
      ollamaError: null,
    });
  });

  it('renders the five fixed non-editable blobs', () => {
    render(<FixedDock />);

    for (const label of ['Tools', 'Agents', 'Features', 'Models', 'Memory']) {
      const button = screen.getByRole('button', { name: label });
      expect(button).toBeInTheDocument();
      expect(button).toHaveAttribute('draggable', 'false');
    }
  });

  it('opens a frosted panel on click, filters by search, and toggles manifests', async () => {
    render(<FixedDock />);

    fireEvent.click(screen.getByRole('button', { name: 'Tools' }));

    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Tools registry' })).toBeInTheDocument();
      expect(screen.getByText('Brave API Key: Not set')).toBeInTheDocument();
    });

    expect(screen.getByText('Ollama Tool Calling')).toBeInTheDocument();
    expect(screen.getByText('Brave Web Search')).toBeInTheDocument();

    const searchInput = screen.getByRole('searchbox', { name: 'Search Tools' });
    fireEvent.change(searchInput, { target: { value: 'ollama' } });

    expect(screen.queryByText('Brave Web Search')).not.toBeInTheDocument();
    expect(screen.getByText('Ollama Tool Calling')).toBeInTheDocument();

    const toolToggle = screen.getByRole('switch', { name: 'Toggle Ollama Tool Calling' });
    expect(toolToggle).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(toolToggle);
    expect(toolToggle).toHaveAttribute('aria-checked', 'false');
  });

  it('loads installed Ollama models in the Models blob and shows clear errors', async () => {
    const listSpy = vi
      .spyOn(adapters, 'listOllamaModels')
      .mockResolvedValueOnce([
        {
          name: 'llama3.2:latest',
          size: 2_147_483_648,
          details: { family: 'llama', parameter_size: '3.2B' },
        },
      ])
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(
        new Error('Ollama is not running at http://localhost:11434. Start Ollama and try again.'),
      );

    render(<FixedDock />);

    fireEvent.click(screen.getByRole('button', { name: 'Models' }));

    await waitFor(() => {
      expect(screen.getByText('llama3.2:latest')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('No Ollama models installed');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Ollama is not running');
    });

    expect(listSpy).toHaveBeenCalledTimes(3);
  });

  it('supports arrow-key navigation across blobs and Escape to close', async () => {
    render(<FixedDock />);

    const toolsBtn = screen.getByRole('button', { name: 'Tools' });
    const agentsBtn = screen.getByRole('button', { name: 'Agents' });
    const memoryBtn = screen.getByRole('button', { name: 'Memory' });

    toolsBtn.focus();
    fireEvent.keyDown(toolsBtn, { key: 'ArrowRight' });
    expect(agentsBtn).toHaveFocus();

    fireEvent.keyDown(agentsBtn, { key: 'End' });
    expect(memoryBtn).toHaveFocus();

    fireEvent.keyDown(memoryBtn, { key: 'Home' });
    expect(toolsBtn).toHaveFocus();

    fireEvent.click(toolsBtn);
    const dialog = await screen.findByRole('dialog', { name: 'Tools registry' });
    await waitFor(() => {
      expect(screen.getByText('Brave API Key: Not set')).toBeInTheDocument();
    });

    fireEvent.keyDown(dialog, { key: 'Escape' });

    expect(screen.queryByRole('dialog', { name: 'Tools registry' })).not.toBeInTheDocument();
    expect(toolsBtn).toHaveFocus();
  });
});
