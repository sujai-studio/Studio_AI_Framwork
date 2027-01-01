import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as adapters from '../adapters';
import { useChatStore } from '../chat';
import { useAppStore } from '../store';
import { WorkspaceSidebar } from './WorkspaceSidebar';

describe('WorkspaceSidebar thread menu', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(adapters, 'listMemories').mockResolvedValue([]);
    useAppStore.setState({ isSidebarOpen: true, activeScreen: 'conversation' });
    useChatStore.setState({
      threads: [
        {
          id: 't-1',
          title: 'Project Plan',
          created_at: Date.now() - 10_000,
          updated_at: Date.now() - 5_000,
        },
      ],
      activeThreadId: 't-1',
      messages: [
        {
          id: 'm-1',
          role: 'user',
          content: 'Hello',
          createdAt: Date.now() - 5_000,
          status: 'complete',
        },
      ],
      isStreaming: false,
      isSending: false,
    });
  });

  it('renames, clears, and deletes a chat from the 2-dot hover menu', async () => {
    const renameSpy = vi.spyOn(adapters, 'chatRenameThread').mockResolvedValueOnce(undefined);
    const clearSpy = vi.spyOn(adapters, 'chatClearThread').mockResolvedValueOnce(undefined);
    const deleteSpy = vi.spyOn(adapters, 'chatDeleteThread').mockResolvedValueOnce(undefined);

    render(<WorkspaceSidebar />);

    // Open 2-dot menu and rename
    fireEvent.click(screen.getByRole('button', { name: 'Chat actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename chat' }));
    const renameInput = screen.getByRole('textbox', { name: 'Rename chat' });
    fireEvent.change(renameInput, { target: { value: 'Renamed Plan' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(renameSpy).toHaveBeenCalledWith('t-1', 'Renamed Plan');
      expect(useChatStore.getState().threads[0]?.title).toBe('Renamed Plan');
    });

    // Open 2-dot menu and clear
    fireEvent.click(screen.getByRole('button', { name: 'Chat actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Clear chat' }));
    expect(
      screen.getByRole('alertdialog', { name: 'Clear chat confirmation' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => {
      expect(clearSpy).toHaveBeenCalledWith('t-1');
      expect(useChatStore.getState().messages).toHaveLength(0);
    });

    // Open 2-dot menu and delete (last/active chat navigates to Home)
    fireEvent.click(screen.getByRole('button', { name: 'Chat actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete chat' }));
    expect(
      screen.getByRole('alertdialog', { name: 'Delete chat confirmation' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith('t-1');
      expect(useChatStore.getState().threads).toHaveLength(0);
      expect(useAppStore.getState().activeScreen).toBe('start');
    });
  });
});
