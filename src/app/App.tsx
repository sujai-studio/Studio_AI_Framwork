import type { ReactElement } from 'react';
import { ChatPanel } from '../chat';
import { LeftRail } from '../dock';
import { OrbArea } from '../orb';
import { useAppStore } from '../store';
import { FirstRunModal } from './FirstRunModal';
import './App.css';

export function App(): ReactElement {
  const theme = useAppStore((state) => state.theme);

  return (
    <main className="app-shell" data-theme={theme} aria-label="Studio AI shell">
      <LeftRail />

      <div className="app-shell__orb">
        <OrbArea />
      </div>

      <div className="app-shell__chat">
        <ChatPanel />
      </div>

      <FirstRunModal />
    </main>
  );
}
