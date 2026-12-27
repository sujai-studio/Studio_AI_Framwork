import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { resolveActiveProviderModel, useChatStore } from '../chat';
import { useOrbStore } from '../orb';
import { useRegistryStore } from '../registry';
import { useAppStore } from '../store';
import './LogoCard.css';

export function LogoCard(): ReactElement {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmClearChat, setConfirmClearChat] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const theme = useAppStore((state) => state.theme);
  const toggleTheme = useAppStore((state) => state.toggleTheme);
  const developerMode = useAppStore((state) => state.developerMode);
  const toggleDeveloperMode = useAppStore((state) => state.toggleDeveloperMode);
  const resetOnboarding = useAppStore((state) => state.resetOnboarding);

  const providerModels = useRegistryStore((state) => state.providerModels);
  const preferredModel = useChatStore((state) => state.activeModel);
  const isStreaming = useChatStore((state) => state.isStreaming);
  const clearHistory = useChatStore((state) => state.clearHistory);
  const orbState = useOrbStore((state) => state.state);
  const reducedMotionOverride = useOrbStore((state) => state.reducedMotionOverride);
  const setReducedMotionOverride = useOrbStore((state) => state.setReducedMotionOverride);

  const activeModel = useMemo(
    () => resolveActiveProviderModel(preferredModel),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [providerModels, preferredModel],
  );

  const statusText = useMemo(() => {
    if (isStreaming) {
      if (orbState === 'speaking') {
        return 'Replying...';
      }
      if (orbState === 'acting') {
        return 'Running tool...';
      }
      return 'Thinking...';
    }
    if (activeModel) {
      return `${activeModel.name} • ${activeModel.isLocal ? 'Local' : 'Cloud'}`;
    }
    return 'No model connected';
  }, [activeModel, isStreaming, orbState]);

  useEffect(() => {
    if (!settingsOpen) {
      return undefined;
    }

    const handlePointerDown = (event: MouseEvent): void => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setSettingsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setSettingsOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [settingsOpen]);

  return (
    <div ref={rootRef} className="brand-root">
      <header className="logo-card" aria-label="Brand">
        <div className="logo-card__mark" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="1.75" />
            <circle cx="12" cy="12" r="3" fill="currentColor" />
          </svg>
        </div>

        <div className="logo-card__meta">
          <span className="logo-card__title">Studio AI</span>
          <span className="logo-card__subtitle" title={statusText}>
            {statusText}
          </span>
        </div>

        <div className="logo-card__actions">
          <button
            type="button"
            className="logo-card__theme-btn"
            onClick={toggleTheme}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? 'Light' : 'Dark'}
          </button>

          <button
            type="button"
            className="logo-card__settings-btn"
            aria-expanded={settingsOpen}
            aria-label="Settings"
            title="Settings"
            onClick={() => {
              setSettingsOpen((prev) => !prev);
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.75" />
              <path
                d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"
                stroke="currentColor"
                strokeWidth="1.75"
              />
            </svg>
          </button>
        </div>
      </header>

      {settingsOpen && (
        <section className="settings-popover" role="dialog" aria-label="Settings">
          <h3 className="settings-popover__title">Settings</h3>

          <div className="settings-popover__row">
            <span>Theme</span>
            <button type="button" className="settings-popover__btn" onClick={toggleTheme}>
              {theme === 'dark' ? 'Dark' : 'Light'}
            </button>
          </div>

          <div className="settings-popover__row">
            <span>Developer Mode (FPS)</span>
            <button
              type="button"
              role="switch"
              aria-checked={developerMode}
              className={`settings-popover__btn${developerMode ? ' settings-popover__btn--active' : ''}`}
              onClick={toggleDeveloperMode}
            >
              {developerMode ? 'On' : 'Off'}
            </button>
          </div>

          <div className="settings-popover__row">
            <span>Reduced Motion</span>
            <button
              type="button"
              className={`settings-popover__btn${reducedMotionOverride === true ? ' settings-popover__btn--active' : ''}`}
              onClick={() => {
                setReducedMotionOverride(reducedMotionOverride === true ? null : true);
              }}
            >
              {reducedMotionOverride === true ? 'On' : 'Auto'}
            </button>
          </div>

          <div className="settings-popover__row">
            <span>Chat History</span>
            {confirmClearChat ? (
              <div className="logo-card__actions">
                <button
                  type="button"
                  className="settings-popover__btn settings-popover__btn--active"
                  onClick={() => {
                    clearHistory();
                    setConfirmClearChat(false);
                  }}
                >
                  Confirm
                </button>
                <button
                  type="button"
                  className="settings-popover__btn"
                  onClick={() => {
                    setConfirmClearChat(false);
                  }}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="settings-popover__btn"
                onClick={() => {
                  setConfirmClearChat(true);
                }}
              >
                Clear
              </button>
            )}
          </div>
          <div className="settings-popover__row">
            <span>First-Run Setup</span>
            <button
              type="button"
              className="settings-popover__btn"
              onClick={() => {
                setSettingsOpen(false);
                resetOnboarding();
              }}
            >
              Open
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
