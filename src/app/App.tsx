import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect, type ReactElement } from 'react';
import { isTauriRuntime } from '../adapters';
import { ChatPanel, useChatStore } from '../chat';
import { LeftRail } from '../dock';
import { HomeView, SearchChatsModal } from '../home';
import { OrbArea } from '../orb';
import { useRegistryStore } from '../registry';
import { useAppStore } from '../store';
import { FirstRunModal } from './FirstRunModal';
import './App.css';

export function App(): ReactElement {
  const theme = useAppStore((state) => state.theme);
  const easyReadingFont = useAppStore((state) => state.easyReadingFont);
  const activeView = useAppStore((state) => state.activeView);
  const setActiveView = useAppStore((state) => state.setActiveView);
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
        setSearchChatsOpen(true);
      } else if (key === 'n') {
        event.preventDefault();
        void startNewChat().then(() => {
          setActiveView('home');
        });
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
    };
  }, [setActiveView, setSearchChatsOpen, startNewChat]);

  return (
    <main
      className="app-shell"
      data-theme={theme}
      data-easy-reading={String(easyReadingFont)}
      data-view={activeView}
      aria-label="Studio AI shell"
    >
      <LeftRail />

      <div className="app-shell__orb">
        <OrbArea />
      </div>

      {activeView === 'home' ? (
        <HomeView />
      ) : (
        <div className="app-shell__chat">
          <ChatPanel />
        </div>
      )}

      <SearchChatsModal />
      <FirstRunModal />
    </main>
  );
}
