import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as adapters from '../adapters';
import { useAppStore } from '../store';
import { HistoryView } from './HistoryView';

describe('HistoryView', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAppStore.setState({ activeScreen: 'history' });
  });

  it('shows honesty notices, retention prune banner, Deleted chat without link, and handles export/clear/retention', async () => {
    const listSpy = vi.spyOn(adapters, 'auditList').mockResolvedValue({
      items: [
        {
          id: 1,
          timestampMs: Date.now(),
          category: 'model',
          eventType: 'model.request',
          actor: 'user_direct',
          status: 'success',
          threadId: null,
          threadTitle: null,
          threadDeleted: true,
          model: 'qwen3:4b',
          isLocal: true,
          destinationHost: 'localhost:11434',
          targetPath: null,
          bytesSent: 240,
          bytesReceived: 1024,
          durationMs: 420,
          summary: 'Completed local request to qwen3:4b',
          errorCode: null,
        },
        {
          id: 2,
          timestampMs: Date.now() - 1000,
          category: 'file',
          eventType: 'file.write',
          actor: 'user_approved',
          status: 'success',
          threadId: 't-active',
          threadTitle: 'Notes review',
          threadDeleted: false,
          model: null,
          isLocal: null,
          destinationHost: null,
          targetPath: 'todo.md',
          bytesSent: 128,
          bytesReceived: null,
          durationMs: null,
          summary: 'Wrote "todo.md" (128 bytes)',
          errorCode: null,
        },
      ],
      totalMatching: 2,
      meta: {
        retentionDays: 90,
        maxEvents: 10000,
        recordingStartedAt: Date.now() - 86_400_000,
        lastPrunedAt: Date.now() - 60_000,
        lastPrunedCount: 4,
        prunedTotal: 4,
        totalEvents: 2,
      },
      availableModels: ['qwen3:4b'],
      availableChats: [{ id: 't-active', title: 'Notes review' }],
    });
    const retentionSpy = vi.spyOn(adapters, 'auditSetRetention').mockResolvedValue({
      retentionDays: 30,
      maxEvents: 10000,
      recordingStartedAt: Date.now(),
      lastPrunedAt: null,
      lastPrunedCount: 0,
      prunedTotal: 4,
      totalEvents: 2,
    });
    const exportSpy = vi.spyOn(adapters, 'auditExport').mockResolvedValue('studio-ai-history.csv');
    const clearSpy = vi.spyOn(adapters, 'auditClear').mockResolvedValue({
      retentionDays: 90,
      maxEvents: 10000,
      recordingStartedAt: Date.now(),
      lastPrunedAt: null,
      lastPrunedCount: 0,
      prunedTotal: 4,
      totalEvents: 0,
    });

    render(<HistoryView />);

    await waitFor(() => {
      expect(
        screen.getByText(/Earlier activity before this update wasn't recorded/i),
      ).toBeVisible();
      expect(screen.getByText(/4 older events were removed automatically/i)).toBeVisible();
      expect(screen.getAllByText('Deleted chat').length).toBeGreaterThanOrEqual(2);
    });

    // Deleted chat must NOT render as a clickable link in the detail pane
    expect(screen.queryByRole('button', { name: 'Deleted chat' })).not.toBeInTheDocument();

    // Selecting the active chat event shows a clickable chat button
    fireEvent.click(screen.getByRole('button', { name: /Notes review/i }));
    expect(screen.getByRole('button', { name: 'Notes review' })).toBeInTheDocument();

    // Change retention to 30 days
    fireEvent.change(screen.getByRole('combobox', { name: 'History retention' }), {
      target: { value: '30' },
    });
    await waitFor(() => {
      expect(retentionSpy).toHaveBeenCalledWith(30);
    });

    // Export CSV
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    await waitFor(() => {
      expect(exportSpy).toHaveBeenCalledWith('csv');
    });

    // Clear with confirmation
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByRole('alertdialog', { name: 'Clear history confirm' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm clear' }));
    await waitFor(() => {
      expect(clearSpy).toHaveBeenCalled();
    });

    expect(listSpy).toHaveBeenCalled();
  });
});
