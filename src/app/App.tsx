import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect, type ReactElement } from 'react';
import { isTauriRuntime } from '../adapters';
import { ChatPanel, useChatStore } from '../chat';
import {
  AgentsView,
  HistoryView,
  MemoryView,
  ModelsView,
  SecurityView,
  SettingsView,
  ToolsView,
  WorkspaceSidebar,
} from '../dock';
import { HomeView, SearchChatsModal } from '../home';
import { OrbDevPanel, StageModeOverlay } from '../orb';
import { useRegistryStore } from '../registry';
import { useAppStore } from '../store';
import { ToastViewport } from '../ui';
import { FirstRunModal } from './FirstRunModal';
import { TitleBar } from './TitleBar';
import '../dock/WorkspaceViews.css';
import './App.css';

export function App(): ReactElement {
  const theme = useAppStore((state) => state.theme);
  const easyReadingFont = useAppStore((state) => state.easyReadingFont);
  const activeScreen = useAppStore((state) => state.activeScreen);
  const developerMode = useAppStore((state) => state.developerMode);
  const setActiveScreen = useAppStore((state) => state.setActiveScreen);
  const setSearchChatsOpen = useAppStore((state) => state.setSearchChatsOpen);

  const initializeChatStore = useChatStore((state) => state.initializeChatStore);
  const startNewChat = useChatStore((state) => state.startNewChat);
  const refreshAllModels = useRegistryStore((state) => state.refreshAllModels);

  useEffect(() => {
    void initializeChatStore();
    void refreshAllModels();
  }, [initializeChatStore, refreshAllModels]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.setAttribute('data-easy-reading', String(easyReadingFont));
    if (isTauriRuntime()) {
      void getCurrentWindow()
        .setTheme(theme)
        .catch(() => undefined);
    }
  }, [easyReadingFont, theme]);

  useEffect(() => {
    const handleGlobalKeyDown = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === 'k') {
        event.preventDefault();
        setSearchChatsOpen(!useAppStore.getState().isSearchChatsOpen);
      } else if (key === 'n') {
        event.preventDefault();
        void startNewChat().then(() => {
          setActiveScreen('start');
        });
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
    };
  }, [setActiveScreen, setSearchChatsOpen, startNewChat]);

  return (
    <main
      className="app-shell"
      data-theme={theme}
      data-easy-reading={String(easyReadingFont)}
      data-screen={activeScreen}
      aria-label="Studio AI shell"
    >
      <TitleBar />
      <ToastViewport />

      <div className="v2-workspace-body">
        <WorkspaceSidebar />

        <div className="v2-workspace-main">
          {activeScreen === 'start' && <HomeView />}
          {activeScreen === 'conversation' && <ChatPanel />}
          {activeScreen === 'agents' && <AgentsView />}
          {activeScreen === 'tools' && <ToolsView />}
          {activeScreen === 'models' && <ModelsView />}
          {activeScreen === 'memory' && <MemoryView />}
          {activeScreen === 'history' && <HistoryView />}
          {activeScreen === 'security' && <SecurityView />}
          {activeScreen === 'settings' && <SettingsView />}
        </div>
      </div>

      {developerMode && <OrbDevPanel />}

      <StageModeOverlay />
      <SearchChatsModal />
      <FirstRunModal />
    </main>
  );
}
