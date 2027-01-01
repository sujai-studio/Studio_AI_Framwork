import { getCurrentWindow } from '@tauri-apps/api/window';
import { Minus, Moon, PanelLeft, Search, Square, Sun, X } from 'lucide-react';
import type { ReactElement } from 'react';
import { isTauriRuntime } from '../adapters';
import { useChatStore } from '../chat';
import { useAppStore } from '../store';
import './TitleBar.css';

export function TitleBar(): ReactElement {
  const theme = useAppStore((s) => s.theme);
  const toggleTheme = useAppStore((s) => s.toggleTheme);
  const isSidebarOpen = useAppStore((s) => s.isSidebarOpen);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  const setActiveScreen = useAppStore((s) => s.setActiveScreen);
  const setSearchChatsOpen = useAppStore((s) => s.setSearchChatsOpen);

  const handleMinimize = (): void => {
    if (isTauriRuntime()) {
      void getCurrentWindow().minimize();
    }
  };

  const handleMaximize = (): void => {
    if (isTauriRuntime()) {
      void getCurrentWindow().toggleMaximize();
    }
  };

  const handleClose = (): void => {
    if (isTauriRuntime()) {
      void getCurrentWindow().close();
    }
  };

  return (
    <header className="v2-titlebar">
      <div className="v2-titlebar__left">
        <button
          type="button"
          className="v2-titlebar__icon-btn"
          aria-label="Toggle sidebar"
          aria-expanded={isSidebarOpen}
          title="Toggle sidebar"
          onClick={toggleSidebar}
        >
          <PanelLeft size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>

        <button
          type="button"
          className="v2-titlebar__brand"
          onClick={() => {
            const chat = useChatStore.getState();
            if (!chat.isStreaming && !chat.isSending) {
              if (chat.pendingCloudConsent) {
                chat.respondToCloudConsent(false);
              }
              if (chat.messages.length > 0) {
                useChatStore.setState({ activeThreadId: null, messages: [] });
              }
            }
            if (typeof window !== 'undefined' && window.innerWidth < 960) {
              useAppStore.getState().setSidebarOpen(false);
            }
            setActiveScreen('start');
          }}
        >
          Studio AI
        </button>
      </div>

      <div className="v2-titlebar__center" data-tauri-drag-region>
        <button
          type="button"
          className="v2-titlebar__search-btn"
          aria-label="Search chats"
          title="Search chats (Ctrl+K)"
          onClick={() => {
            setSearchChatsOpen(true);
          }}
        >
          <Search size={14} strokeWidth={1.75} aria-hidden="true" />
          <span>Search chats, Ctrl K</span>
        </button>
      </div>

      <div className="v2-titlebar__right">
        <button
          type="button"
          className="v2-titlebar__icon-btn"
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          onClick={toggleTheme}
        >
          {theme === 'dark' ? (
            <Sun size={16} strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <Moon size={16} strokeWidth={1.75} aria-hidden="true" />
          )}
        </button>

        <span className="v2-titlebar__divider" aria-hidden="true" />

        <button
          type="button"
          className="v2-titlebar__icon-btn"
          aria-label="Minimize window"
          title="Minimize window"
          onClick={handleMinimize}
        >
          <Minus size={14} strokeWidth={1.75} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="v2-titlebar__icon-btn"
          aria-label="Maximize window"
          title="Maximize window"
          onClick={handleMaximize}
        >
          <Square size={12} strokeWidth={1.75} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="v2-titlebar__icon-btn"
          aria-label="Close window"
          title="Close window"
          onClick={handleClose}
        >
          <X size={14} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
