import { useEffect, useState, type ReactElement } from 'react';
import { detectLocalProviders } from '../adapters';
import {
  getPresetMeta,
  pluralize,
  PROVIDER_PRESETS,
  type DetectedLocalProvider,
  type ProviderPreset,
} from '../core';
import { useRegistryStore } from '../registry';
import { useAppStore } from '../store';
import { SelectDropdown } from '../ui';
import './FirstRunModal.css';

const CLOUD_PRESETS = PROVIDER_PRESETS.filter((p) => !p.isLocal && p.preset !== 'custom');
const CLOUD_PRESET_OPTIONS = CLOUD_PRESETS.map((p) => ({ value: p.preset, label: p.label }));

export function FirstRunModal(): ReactElement | null {
  const hasCompletedOnboarding = useAppStore((s) => s.hasCompletedOnboarding);
  const hasPromptedName = useAppStore((s) => s.hasPromptedName);
  const userName = useAppStore((s) => s.userName);
  const setUserName = useAppStore((s) => s.setUserName);
  const dismissNamePrompt = useAppStore((s) => s.dismissNamePrompt);
  const completeOnboarding = useAppStore((s) => s.completeOnboarding);

  const providers = useRegistryStore((s) => s.providers);
  const addProvider = useRegistryStore((s) => s.addProvider);
  const refreshAllModels = useRegistryStore((s) => s.refreshAllModels);

  const [step, setStep] = useState<'name' | 'providers'>(hasPromptedName ? 'providers' : 'name');
  const [nameDraft, setNameDraft] = useState(userName);
  const [detected, setDetected] = useState<DetectedLocalProvider[]>([]);
  const [scanning, setScanning] = useState(true);
  const [cloudPreset, setCloudPreset] = useState<ProviderPreset>('openai');
  const [cloudKey, setCloudKey] = useState('');
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [savingCloud, setSavingCloud] = useState(false);

  const isUpgradeNameOnly = hasCompletedOnboarding && !hasPromptedName;
  const isVisible = !hasCompletedOnboarding || isUpgradeNameOnly;

  useEffect(() => {
    if (!hasCompletedOnboarding && !hasPromptedName) {
      setStep('name');
    } else if (!hasCompletedOnboarding) {
      setStep('providers');
    }
  }, [hasCompletedOnboarding, hasPromptedName]);

  useEffect(() => {
    if (hasCompletedOnboarding || step !== 'providers') {
      return undefined;
    }
    let active = true;
    setScanning(true);
    void detectLocalProviders()
      .then((results) => {
        if (active) {
          setDetected(results);
        }
      })
      .finally(() => {
        if (active) {
          setScanning(false);
        }
      });
    return () => {
      active = false;
    };
  }, [hasCompletedOnboarding, step]);

  useEffect(() => {
    if (!isVisible) {
      return undefined;
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (isUpgradeNameOnly || step === 'name') {
          dismissNamePrompt();
          if (!isUpgradeNameOnly) {
            setStep('providers');
          }
        } else {
          completeOnboarding();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [completeOnboarding, dismissNamePrompt, isUpgradeNameOnly, isVisible, step]);

  if (!isVisible) {
    return null;
  }

  const handleSaveNameAndAdvance = (): void => {
    if (nameDraft.trim()) {
      setUserName(nameDraft);
    } else {
      dismissNamePrompt();
    }
    if (!isUpgradeNameOnly) {
      setStep('providers');
    }
  };

  const handleSkipName = (): void => {
    dismissNamePrompt();
    if (!isUpgradeNameOnly) {
      setStep('providers');
    }
  };

  if (isUpgradeNameOnly || step === 'name') {
    return (
      <div
        className="first-run-backdrop"
        role="dialog"
        aria-modal="true"
        aria-label="Personalize greeting"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            handleSkipName();
          }
        }}
      >
        <div className="first-run-card">
          <h2 className="first-run-card__title">What should we call you?</h2>
          <p className="first-run-card__desc">
            Optional. Your name is stored only on this device to personalize your greeting and is
            never sent to any AI provider. You can edit or remove it anytime in Settings.
          </p>

          <div className="first-run-card__section">
            <label htmlFor="first-run-name-input" className="first-run-card__label">
              Your Name
            </label>
            <input
              id="first-run-name-input"
              type="text"
              className="dock-panel__sub-input"
              placeholder="Enter your name..."
              value={nameDraft}
              onChange={(event) => {
                setNameDraft(event.target.value);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  handleSaveNameAndAdvance();
                }
              }}
            />
          </div>

          <div className="first-run-card__footer">
            <button type="button" className="dock-panel__use-btn" onClick={handleSkipName}>
              Skip
            </button>
            <button
              type="button"
              className="dock-panel__use-btn dock-panel__use-btn--active"
              disabled={!nameDraft.trim()}
              onClick={handleSaveNameAndAdvance}
            >
              {isUpgradeNameOnly ? 'Save' : 'Continue'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleUseLocal = async (item: DetectedLocalProvider): Promise<void> => {
    const alreadyConfigured = providers.some(
      (p) => p.baseUrl.toLowerCase() === item.base_url.toLowerCase(),
    );
    if (!alreadyConfigured) {
      await addProvider({
        name: item.name,
        preset: item.preset,
        baseUrl: item.base_url,
      });
    }
    await refreshAllModels();
    completeOnboarding();
  };

  const handleSaveCloud = async (): Promise<void> => {
    if (!cloudKey.trim()) {
      return;
    }
    setSavingCloud(true);
    setCloudError(null);
    try {
      const meta = getPresetMeta(cloudPreset);
      await addProvider({
        name: meta.label,
        preset: cloudPreset,
        baseUrl: meta.defaultBaseUrl,
        apiKey: cloudKey,
      });
      await refreshAllModels();
      setCloudKey('');
      completeOnboarding();
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : 'Failed to save cloud provider.');
    } finally {
      setSavingCloud(false);
    }
  };

  return (
    <div
      className="first-run-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="First-run setup"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          completeOnboarding();
        }
      }}
    >
      <div className="first-run-card">
        <h2 className="first-run-card__title">Welcome to Studio AI</h2>
        <p className="first-run-card__desc">
          Connect a local model server or add a cloud API key (stored securely in your OS keychain).
        </p>

        <div className="first-run-card__section">
          <span className="first-run-card__label">
            {scanning ? 'Scanning local servers...' : 'Local Servers'}
          </span>
          {!scanning && detected.length === 0 && (
            <div className="first-run-card__row">
              <span>No local servers detected (Ollama, LM Studio, or llama.cpp).</span>
            </div>
          )}
          {detected.map((item) => (
            <div key={item.preset} className="first-run-card__row">
              <span>
                {item.name} ·{' '}
                {item.available ? pluralize(item.model_count, 'model') : 'Not detected'}
              </span>
              {item.available && (
                <button
                  type="button"
                  className="dock-panel__use-btn dock-panel__use-btn--active"
                  onClick={() => {
                    void handleUseLocal(item);
                  }}
                >
                  Use
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="first-run-card__section">
          <span className="first-run-card__label">Or Add a Cloud Provider</span>
          <SelectDropdown
            ariaLabel="Cloud provider preset"
            value={cloudPreset}
            options={CLOUD_PRESET_OPTIONS}
            onChange={(next) => {
              setCloudPreset(next);
            }}
          />
          <div className="dock-panel__sub-row">
            <input
              type="password"
              className="dock-panel__sub-input"
              placeholder="Paste API key (saved to OS keychain)..."
              aria-label="Cloud API key"
              value={cloudKey}
              onChange={(event) => {
                setCloudKey(event.target.value);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && cloudKey.trim() && !savingCloud) {
                  void handleSaveCloud();
                }
              }}
            />
            <button
              type="button"
              className="dock-panel__use-btn dock-panel__use-btn--active"
              disabled={!cloudKey.trim() || savingCloud}
              onClick={() => {
                void handleSaveCloud();
              }}
            >
              {savingCloud ? 'Saving...' : 'Save & Continue'}
            </button>
          </div>
          {cloudError && <span className="dock-panel__sub-desc">{cloudError}</span>}
        </div>

        <div className="first-run-card__footer">
          <button
            type="button"
            className="dock-panel__use-btn"
            onClick={() => {
              void refreshAllModels();
              completeOnboarding();
            }}
          >
            Skip for now
          </button>
        </div>
      </div>
    </div>
  );
}
