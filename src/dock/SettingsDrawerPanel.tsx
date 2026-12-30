import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { resolveActiveProviderModel, useChatStore } from '../chat';
import { useOrbStore } from '../orb';
import { useRegistryStore } from '../registry';
import { useAppStore } from '../store';

export function SettingsDrawerPanel(): ReactElement {
  const [confirmClearChat, setConfirmClearChat] = useState(false);

  const theme = useAppStore((s) => s.theme);
  const toggleTheme = useAppStore((s) => s.toggleTheme);
  const developerMode = useAppStore((s) => s.developerMode);
  const toggleDeveloperMode = useAppStore((s) => s.toggleDeveloperMode);
  const easyReadingFont = useAppStore((s) => s.easyReadingFont);
  const toggleEasyReadingFont = useAppStore((s) => s.toggleEasyReadingFont);
  const resetOnboarding = useAppStore((s) => s.resetOnboarding);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const userName = useAppStore((s) => s.userName);
  const setUserName = useAppStore((s) => s.setUserName);

  const [nameDraft, setNameDraft] = useState(userName);
  const [nameSavedNote, setNameSavedNote] = useState<string | null>(null);

  useEffect(() => {
    setNameDraft(userName);
  }, [userName]);

  const providerModels = useRegistryStore((s) => s.providerModels);
  const preferredModel = useChatStore((s) => s.activeModel);
  const isStreaming = useChatStore((s) => s.isStreaming);
  const clearHistory = useChatStore((s) => s.clearHistory);
  const orbState = useOrbStore((s) => s.state);
  const reducedMotionOverride = useOrbStore((s) => s.reducedMotionOverride);
  const setReducedMotionOverride = useOrbStore((s) => s.setReducedMotionOverride);
  const customOrbColor = useOrbStore((s) => s.customOrbColor);
  const setCustomOrbColor = useOrbStore((s) => s.setCustomOrbColor);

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
      return `${activeModel.name} · ${activeModel.isLocal ? 'Local' : 'Cloud'}`;
    }
    return 'No model connected';
  }, [activeModel, isStreaming, orbState]);

  const handleSaveName = (): void => {
    setUserName(nameDraft);
    setNameSavedNote(nameDraft.trim() ? 'Saved locally.' : 'Name removed.');
  };

  const handleClearName = (): void => {
    setNameDraft('');
    setUserName('');
    setNameSavedNote('Name removed.');
  };

  return (
    <div className="dock-panel__subsection">
      <div className="dock-panel__item">
        <div className="dock-panel__item-top">
          <div className="dock-panel__item-info">
            <span className="dock-panel__item-name">Status</span>
            <span className="dock-panel__item-desc">{statusText}</span>
          </div>
        </div>
      </div>

      <div className="dock-panel__item">
        <div className="dock-panel__item-info">
          <span className="dock-panel__item-name">Your Name (Local Only)</span>
          <span className="dock-panel__item-desc">
            Stored only on this device for greetings. Never sent to any AI model.
          </span>
        </div>
        <div className="dock-panel__sub-row">
          <input
            type="text"
            className="dock-panel__sub-input"
            placeholder="Enter your name..."
            aria-label="Display name"
            value={nameDraft}
            onChange={(event) => {
              setNameDraft(event.target.value);
              setNameSavedNote(null);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                handleSaveName();
              }
            }}
          />
          <button
            type="button"
            className="dock-panel__use-btn dock-panel__use-btn--active"
            onClick={handleSaveName}
          >
            Save
          </button>
          {userName && (
            <button type="button" className="dock-panel__use-btn" onClick={handleClearName}>
              Remove
            </button>
          )}
        </div>
        {nameSavedNote && <span className="dock-panel__sub-desc">{nameSavedNote}</span>}
      </div>

      <div className="dock-panel__item">
        <div className="dock-panel__item-top">
          <div className="dock-panel__item-info">
            <span className="dock-panel__item-name">Appearance</span>
            <span className="dock-panel__item-desc">Switch between Dark and Light themes</span>
          </div>
          <button
            type="button"
            className="dock-panel__use-btn"
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            onClick={toggleTheme}
          >
            {theme === 'dark' ? 'Dark' : 'Light'}
          </button>
        </div>
      </div>

      <div className="dock-panel__item">
        <div className="dock-panel__item-top">
          <div className="dock-panel__item-info">
            <span className="dock-panel__item-name">Orb Colour</span>
            <span className="dock-panel__item-desc">
              {customOrbColor ? `Custom (${customOrbColor})` : 'Default neutral'}
            </span>
          </div>
          <div className="dock-panel__sub-row">
            <input
              type="color"
              aria-label="Custom orb colour"
              value={
                customOrbColor ??
                (typeof window !== 'undefined'
                  ? window
                      .getComputedStyle(document.documentElement)
                      .getPropertyValue('--color-orb-default')
                      .trim()
                  : '')
              }
              onChange={(event) => {
                setCustomOrbColor(event.target.value);
              }}
            />
            {customOrbColor && (
              <button
                type="button"
                className="dock-panel__use-btn"
                onClick={() => {
                  setCustomOrbColor(null);
                }}
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="dock-panel__item">
        <div className="dock-panel__item-top">
          <div className="dock-panel__item-info">
            <span className="dock-panel__item-name">Easy-reading font</span>
            <span className="dock-panel__item-desc">Use Atkinson Hyperlegible for UI and reading</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={easyReadingFont}
            aria-label="Easy-reading font"
            className={`dock-switch${easyReadingFont ? ' dock-switch--on' : ''}`}
            onClick={toggleEasyReadingFont}
          >
            <span className="dock-switch__thumb" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="dock-panel__item">
        <div className="dock-panel__item-top">
          <div className="dock-panel__item-info">
            <span className="dock-panel__item-name">Developer Mode (FPS)</span>
            <span className="dock-panel__item-desc">Show live orb FPS and state controls</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={developerMode}
            aria-label="Developer Mode (FPS)"
            className={`dock-switch${developerMode ? ' dock-switch--on' : ''}`}
            onClick={toggleDeveloperMode}
          >
            <span className="dock-switch__thumb" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="dock-panel__item">
        <div className="dock-panel__item-top">
          <div className="dock-panel__item-info">
            <span className="dock-panel__item-name">Reduced Motion</span>
            <span className="dock-panel__item-desc">Minimize particle and UI transitions</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={reducedMotionOverride === true}
            aria-label="Reduced Motion"
            className={`dock-switch${reducedMotionOverride === true ? ' dock-switch--on' : ''}`}
            onClick={() => {
              setReducedMotionOverride(reducedMotionOverride === true ? null : true);
            }}
          >
            <span className="dock-switch__thumb" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="dock-panel__item">
        <div className="dock-panel__item-top">
          <div className="dock-panel__item-info">
            <span className="dock-panel__item-name">Chat History</span>
            <span className="dock-panel__item-desc">Clear messages in the active thread</span>
          </div>
          {confirmClearChat ? (
            <div className="dock-panel__sub-row">
              <button
                type="button"
                className="dock-panel__use-btn dock-panel__use-btn--active"
                onClick={() => {
                  clearHistory();
                  setConfirmClearChat(false);
                }}
              >
                Confirm
              </button>
              <button
                type="button"
                className="dock-panel__use-btn"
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
              className="dock-panel__use-btn"
              onClick={() => {
                setConfirmClearChat(true);
              }}
            >
              Clear
            </button>
          )}
        </div>
      </div>

      <div className="dock-panel__item">
        <div className="dock-panel__item-top">
          <div className="dock-panel__item-info">
            <span className="dock-panel__item-name">First-Run Setup</span>
            <span className="dock-panel__item-desc">Re-open local server and provider setup</span>
          </div>
          <button
            type="button"
            className="dock-panel__use-btn"
            onClick={() => {
              setSettingsOpen(false);
              resetOnboarding();
            }}
          >
            Open
          </button>
        </div>
      </div>
    </div>
  );
}
