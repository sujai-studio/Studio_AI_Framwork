import { Activity, Cpu, Loader2, Plus, Server, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { resolveActiveProviderModel, useChatStore } from '../chat';
import {
  getPresetMeta,
  pluralize,
  PROVIDER_PRESETS,
  type ConnectionTestResult,
  type ProviderPreset,
} from '../core';
import { useAgentStore, useRegistryStore } from '../registry';
import {
  EmptyState,
  FieldError,
  pushToast,
  SavedNotice,
  SelectDropdown,
  StatusBanner,
  StatusChip,
  useSavedNotice,
} from '../ui';
import './WorkspaceViews.css';

const PRESET_OPTIONS = PROVIDER_PRESETS.map((item) => ({
  value: item.preset,
  label: `${item.label} (${item.isLocal ? 'Local' : 'Cloud'})`,
}));

export function ModelsView(): ReactElement {
  const providers = useRegistryStore((s) => s.providers);
  const providerModels = useRegistryStore((s) => s.providerModels);
  const modelsStatus = useRegistryStore((s) => s.modelsStatus);
  const addProvider = useRegistryStore((s) => s.addProvider);
  const updateProvider = useRegistryStore((s) => s.updateProvider);
  const removeProvider = useRegistryStore((s) => s.removeProvider);
  const clearProviderKey = useRegistryStore((s) => s.clearProviderKey);
  const testProvider = useRegistryStore((s) => s.testProvider);
  const refreshAllModels = useRegistryStore((s) => s.refreshAllModels);

  const preferredModel = useChatStore((s) => s.activeModel);
  const setActiveModel = useChatStore((s) => s.setActiveModel);

  const [selectedId, setSelectedId] = useState<string>(providers[0]?.id ?? 'new');
  const [preset, setPreset] = useState<ProviderPreset>('openai');
  const [nameDraft, setNameDraft] = useState('');
  const [urlDraft, setUrlDraft] = useState('');
  const [keyDraft, setKeyDraft] = useState('');
  const [modelSearch, setModelSearch] = useState('');
  const [testResults, setTestResults] = useState<Record<string, ConnectionTestResult>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [addressError, setAddressError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [testingProviderId, setTestingProviderId] = useState<string | null>(null);
  const { savedVisible, triggerSaved, clearSaved } = useSavedNotice();

  const activeAgent = useAgentStore(
    (s) => s.agents.find((a) => a.id === s.activeAgentId) ?? s.agents[0],
  );
  const updateAgent = useAgentStore((s) => s.updateAgent);

  const activeModel = useMemo(
    () => resolveActiveProviderModel(activeAgent?.model ?? preferredModel),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [providerModels, activeAgent?.model, preferredModel],
  );

  const selectedProvider = useMemo(
    () =>
      selectedId === 'new'
        ? null
        : (providers.find((p) => p.id === selectedId) ?? providers[0] ?? null),
    [providers, selectedId],
  );

  useEffect(() => {
    if (selectedProvider) {
      setPreset(selectedProvider.preset);
      setNameDraft(selectedProvider.name);
      setUrlDraft(selectedProvider.baseUrl);
      setKeyDraft('');
      setFormError(null);
      setAddressError(null);
      setConfirmRemove(false);
      clearSaved();
    }
  }, [clearSaved, selectedProvider]);

  const startAdd = (initialPreset: ProviderPreset = 'openai'): void => {
    const meta = getPresetMeta(initialPreset);
    setSelectedId('new');
    setPreset(meta.preset);
    setNameDraft(meta.label);
    setUrlDraft(meta.defaultBaseUrl);
    setKeyDraft('');
    setFormError(null);
    setAddressError(null);
    setConfirmRemove(false);
    clearSaved();
  };

  const handleTest = (providerId: string): void => {
    setFormError(null);
    setTestingProviderId(providerId);
    void testProvider(providerId)
      .then((res) => {
        setTestResults((prev) => ({ ...prev, [providerId]: res }));
        if (res.ok) {
          pushToast({
            variant: 'success',
            message: res.message || `Connected · ${pluralize(res.model_count, 'model')}`,
          });
          void refreshAllModels();
        } else {
          pushToast({ variant: 'error', message: res.message });
        }
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : 'Connection test failed.';
        setTestResults((prev) => ({
          ...prev,
          [providerId]: {
            ok: false,
            status: 'error',
            message,
            model_count: 0,
          },
        }));
        pushToast({ variant: 'error', message });
      })
      .finally(() => {
        setTestingProviderId((curr) => (curr === providerId ? null : curr));
      });
  };

  const handleSave = async (): Promise<void> => {
    if (isSaving) {
      return;
    }
    setFormError(null);
    setAddressError(null);
    const trimmedUrl = urlDraft.trim();
    try {
      const parsed = new URL(trimmedUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        setAddressError('Address must start with http:// or https://.');
        return;
      }
    } catch {
      setAddressError(
        'Enter a valid URL (for example http://localhost:11434 or https://api.openai.com/v1).',
      );
      return;
    }

    setIsSaving(true);
    try {
      if (selectedId === 'new' || !selectedProvider) {
        const created = await addProvider({
          name: nameDraft,
          preset,
          baseUrl: trimmedUrl,
          ...(keyDraft.trim() ? { apiKey: keyDraft } : {}),
        });
        setSelectedId(created.id);
      } else {
        await updateProvider({
          id: selectedProvider.id,
          name: nameDraft,
          preset,
          baseUrl: trimmedUrl,
          enabled: selectedProvider.enabled,
          ...(keyDraft.trim() ? { apiKey: keyDraft } : {}),
        });
      }
      setKeyDraft('');
      await refreshAllModels();
      triggerSaved();
    } catch (err) {
      clearSaved();
      setFormError(err instanceof Error ? err.message : 'Failed to save provider.');
    } finally {
      setIsSaving(false);
    }
  };

  const providerAllModels = useMemo(() => {
    if (!selectedProvider) {
      return [];
    }
    return providerModels.filter((m) => m.providerId === selectedProvider.id);
  }, [providerModels, selectedProvider]);

  const providerSpecificModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    return providerAllModels.filter((m) => (q ? m.name.toLowerCase().includes(q) : true));
  }, [modelSearch, providerAllModels]);

  const selectedTest = selectedProvider ? testResults[selectedProvider.id] : undefined;
  const healthChip = (() => {
    if (!selectedProvider) {
      return null;
    }
    if (!selectedProvider.enabled) {
      return { variant: 'disabled' as const, label: 'Disabled' };
    }
    if (selectedTest && !selectedTest.ok) {
      return { variant: 'error' as const, label: 'Connection error' };
    }
    const count = selectedTest?.ok ? selectedTest.model_count : providerAllModels.length;
    if (count > 0 || selectedTest?.ok) {
      return {
        variant: 'connected' as const,
        label: `Connected · ${pluralize(count, 'model')}`,
      };
    }
    return {
      variant: selectedProvider.isLocal ? ('offline' as const) : ('needs-setup' as const),
      label: selectedProvider.isLocal
        ? 'Offline'
        : selectedProvider.hasKey
          ? 'No models'
          : 'Needs key',
    };
  })();

  return (
    <section className="v2-page" aria-label="Models">
      <header className="v2-page__header">
        <div>
          <div className="v2-page__title-row">
            <h1 className="v2-page__title">Models</h1>
            <span className="v2-count-pill">
              {pluralize(providers.length, 'provider')} ·{' '}
              {pluralize(providerModels.length, 'model')}
            </span>
          </div>
          <p className="v2-page__subtitle">Connect AI services and choose which model answers.</p>
        </div>
        <div className="v2-page__header-actions">
          <button
            type="button"
            className="v2-btn v2-btn--primary"
            onClick={() => {
              startAdd('openai');
            }}
          >
            <Plus size={15} strokeWidth={2} aria-hidden="true" />
            <span>Add provider</span>
          </button>
        </div>
      </header>

      {/* Active model hero panel */}
      <div className="v2-hero-card" aria-label="Active model">
        <div className="v2-hero-card__main">
          <span className="v2-hero-card__icon" aria-hidden="true">
            <Cpu size={20} strokeWidth={1.75} />
          </span>
          <div style={{ minWidth: 0 }}>
            <p className="v2-hero-card__eyebrow">Active model</p>
            <h2 className="v2-hero-card__title">
              {activeModel ? activeModel.name : 'No model connected'}
            </h2>
            <div className="v2-chip-row">
              {activeModel ? (
                <>
                  <StatusChip variant="active" label={activeModel.isLocal ? 'Local' : 'Cloud'} />
                  <span className="v2-chip">{activeModel.providerName}</span>
                  {activeModel.capabilities.tools && <span className="v2-chip">tools</span>}
                  {activeModel.capabilities.reasoning && <span className="v2-chip">thinking</span>}
                  {activeModel.capabilities.vision && <span className="v2-chip">vision</span>}
                </>
              ) : (
                <StatusChip
                  variant={modelsStatus === 'loading' ? 'info' : 'offline'}
                  label={modelsStatus === 'loading' ? 'Checking...' : 'Offline'}
                />
              )}
            </div>
          </div>
        </div>
        <div className="v2-hero-card__actions">
          {activeAgent?.model && (
            <button
              type="button"
              className="v2-btn"
              onClick={() => {
                updateAgent({ ...activeAgent, model: null });
                pushToast({ variant: 'success', message: 'Now using global model' });
              }}
            >
              Use global model
            </button>
          )}
          {activeModel ? (
            <button
              type="button"
              className="v2-btn"
              disabled={testingProviderId === activeModel.providerId}
              onClick={() => {
                handleTest(activeModel.providerId);
              }}
            >
              {testingProviderId === activeModel.providerId ? (
                <Loader2 size={14} strokeWidth={1.75} className="chat-spin" aria-hidden="true" />
              ) : (
                <Activity size={14} strokeWidth={1.75} aria-hidden="true" />
              )}
              <span>
                {testingProviderId === activeModel.providerId ? 'Testing...' : 'Test connection'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              className="v2-btn"
              onClick={() => {
                startAdd('ollama');
              }}
            >
              <Plus size={14} strokeWidth={2} aria-hidden="true" />
              <span>Connect provider</span>
            </button>
          )}
        </div>
      </div>

      {activeAgent?.model && (
        <StatusBanner
          variant="info"
          message={`Active agent "${activeAgent.name}" overrides the model to ${activeAgent.model}.`}
          actionLabel="Use global model"
          onAction={() => {
            updateAgent({ ...activeAgent, model: null });
            pushToast({ variant: 'success', message: 'Now using global model' });
          }}
        />
      )}

      {/* Provider cards grid */}
      <div className="v2-section-head">
        <h2 className="v2-section-label">Connected providers</h2>
      </div>
      {providers.length === 0 ? (
        <EmptyState
          title="No providers configured"
          description="Add a local runtime like Ollama or connect a cloud API key."
          actionLabel="Add provider"
          onAction={() => {
            startAdd('ollama');
          }}
        />
      ) : (
        <div className="v2-card-grid" aria-label="Providers">
          {providers.map((provider) => {
            const count = providerModels.filter((m) => m.providerId === provider.id).length;
            const isSelected = selectedId !== 'new' && selectedProvider?.id === provider.id;
            const test = testResults[provider.id];
            const statusChip = !provider.enabled
              ? { variant: 'disabled' as const, label: 'Disabled' }
              : test && !test.ok
                ? { variant: 'error' as const, label: 'Error' }
                : count > 0 || test?.ok
                  ? {
                      variant: 'connected' as const,
                      label: `Connected · ${pluralize(count, 'model')}`,
                    }
                  : provider.isLocal
                    ? { variant: 'offline' as const, label: 'Offline' }
                    : { variant: 'needs-setup' as const, label: 'Needs key' };
            return (
              <button
                key={provider.id}
                type="button"
                className={`v2-gallery-card v2-gallery-card--interactive${isSelected ? ' v2-gallery-card--active' : ''}`}
                onClick={() => {
                  setSelectedId(provider.id);
                }}
              >
                <div className="v2-gallery-card__top">
                  <div className="v2-gallery-card__identity">
                    <span className="v2-gallery-card__icon" aria-hidden="true">
                      <Server size={16} strokeWidth={1.75} />
                    </span>
                    <span className="v2-gallery-card__title">{provider.name}</span>
                  </div>
                </div>
                <div className="v2-chip-row">
                  <StatusChip variant={statusChip.variant} label={statusChip.label} />
                  <span className="v2-chip">{provider.isLocal ? 'Local' : 'Cloud'}</span>
                </div>
                <span className="v2-gallery-card__desc v2-input--mono" title={provider.baseUrl}>
                  {provider.baseUrl}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Selected provider detail or guided Add provider flow */}
      <div className="v2-detail-card">
        <div className="v2-detail-card__head">
          <div className="v2-detail-card__title-row">
            <h2 className="v2-detail-card__title">
              {selectedId === 'new' ? 'Add provider' : (selectedProvider?.name ?? 'Provider')}
            </h2>
            {healthChip && <StatusChip variant={healthChip.variant} label={healthChip.label} />}
          </div>

          <div className="v2-page__header-actions">
            <SavedNotice visible={savedVisible} />
            {selectedId === 'new' && providers.length > 0 && (
              <button
                type="button"
                className="v2-btn"
                onClick={() => {
                  setSelectedId(providers[0]?.id ?? 'new');
                  setFormError(null);
                  setAddressError(null);
                  clearSaved();
                }}
              >
                Cancel
              </button>
            )}
            {selectedProvider && (
              <button
                type="button"
                className="v2-btn"
                disabled={testingProviderId === selectedProvider.id}
                onClick={() => {
                  handleTest(selectedProvider.id);
                }}
              >
                {testingProviderId === selectedProvider.id ? (
                  <Loader2 size={14} strokeWidth={1.75} className="chat-spin" aria-hidden="true" />
                ) : (
                  <Activity size={14} strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>
                  {testingProviderId === selectedProvider.id ? 'Testing...' : 'Test connection'}
                </span>
              </button>
            )}
            <button
              type="button"
              className="v2-btn v2-btn--primary"
              disabled={!nameDraft.trim() || !urlDraft.trim() || isSaving}
              onClick={() => {
                void handleSave();
              }}
            >
              {isSaving && (
                <Loader2 size={14} strokeWidth={1.75} className="chat-spin" aria-hidden="true" />
              )}
              <span>{isSaving ? 'Saving...' : 'Save'}</span>
            </button>
          </div>
        </div>

        {selectedId === 'new' && (
          <div className="v2-field">
            <span className="v2-field__label">Step 1 · Choose a provider</span>
            <div className="v2-preset-grid">
              {PROVIDER_PRESETS.map((item) => (
                <button
                  key={item.preset}
                  type="button"
                  className={`v2-preset-tile${preset === item.preset ? ' v2-preset-tile--active' : ''}`}
                  onClick={() => {
                    setPreset(item.preset);
                    setNameDraft(item.label);
                    setUrlDraft(item.defaultBaseUrl);
                    setAddressError(null);
                    clearSaved();
                  }}
                >
                  <span className="v2-preset-tile__title">{item.label}</span>
                  <span className="v2-preset-tile__meta">
                    {item.isLocal ? 'Local · No key needed' : 'Cloud · API key'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {formError && <StatusBanner variant="error" message={formError} />}

        {selectedProvider && selectedTest && !selectedTest.ok && (
          <StatusBanner
            variant="error"
            message={selectedTest.message}
            actionLabel="Retry"
            onAction={() => {
              handleTest(selectedProvider.id);
            }}
          />
        )}

        {selectedProvider && (
          <div className="v2-sublist__row v2-sublist">
            <div>
              <span id="provider-enabled-label" className="v2-list-card__title">
                Enabled
              </span>
              <p className="v2-list-card__desc" style={{ margin: '2px 0 0' }}>
                Include this provider when listing and running models
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={selectedProvider.enabled}
              aria-labelledby="provider-enabled-label"
              className={`v2-setting-switch${selectedProvider.enabled ? ' v2-setting-switch--on' : ''}`}
              onClick={() => {
                void updateProvider({
                  id: selectedProvider.id,
                  name: selectedProvider.name,
                  preset: selectedProvider.preset,
                  baseUrl: selectedProvider.baseUrl,
                  enabled: !selectedProvider.enabled,
                })
                  .then(() => refreshAllModels())
                  .catch((err: unknown) => {
                    setFormError(err instanceof Error ? err.message : 'Failed to update provider.');
                  });
              }}
            >
              <span className="v2-setting-switch__thumb" aria-hidden="true" />
            </button>
          </div>
        )}

        {selectedId === 'new' && (
          <span className="v2-field__label">Step 2 · Details</span>
        )}

        <div className="v2-form-grid">
          <div className="v2-field">
            <label htmlFor="provider-name" className="v2-field__label">
              Name
            </label>
            <input
              id="provider-name"
              type="text"
              className="v2-input"
              value={nameDraft}
              onChange={(event) => {
                setNameDraft(event.target.value);
                clearSaved();
              }}
            />
          </div>

          <div className="v2-field">
            <span className="v2-field__label">Type</span>
            <SelectDropdown
              ariaLabel="Provider type"
              value={preset}
              options={PRESET_OPTIONS}
              onChange={(next) => {
                const meta = getPresetMeta(next);
                setPreset(next);
                if (selectedId === 'new') {
                  setNameDraft(meta.label);
                  setUrlDraft(meta.defaultBaseUrl);
                }
                clearSaved();
              }}
            />
          </div>

          <div className="v2-field">
            <label htmlFor="provider-address" className="v2-field__label">
              Address
            </label>
            <input
              id="provider-address"
              type="text"
              className="v2-input v2-input--mono"
              aria-invalid={Boolean(addressError)}
              aria-describedby={addressError ? 'provider-address-error' : undefined}
              value={urlDraft}
              onChange={(event) => {
                setUrlDraft(event.target.value);
                setAddressError(null);
                clearSaved();
              }}
            />
            <FieldError id="provider-address-error" message={addressError} />
          </div>

          <div className="v2-field">
            <label htmlFor="provider-apikey" className="v2-field__label">
              API key
            </label>
            <div className="v2-page__header-actions">
              <input
                id="provider-apikey"
                type="password"
                className="v2-input v2-input--mono"
                placeholder={
                  getPresetMeta(preset).isLocal ? 'Optional for local' : 'Paste API key...'
                }
                value={keyDraft}
                onChange={(event) => {
                  setKeyDraft(event.target.value);
                  clearSaved();
                }}
              />
              {selectedProvider?.hasKey && (
                <button
                  type="button"
                  className="v2-btn"
                  onClick={() => {
                    setFormError(null);
                    void clearProviderKey(selectedProvider.id)
                      .then(() => {
                        pushToast({
                          variant: 'success',
                          message: 'API key removed from OS keychain.',
                        });
                        return refreshAllModels();
                      })
                      .catch((err: unknown) => {
                        setFormError(
                          err instanceof Error
                            ? `Failed to clear API key: ${err.message}`
                            : 'Failed to clear API key from OS keychain.',
                        );
                      });
                  }}
                >
                  Clear key
                </button>
              )}
            </div>
          </div>
        </div>

        {selectedProvider && (
          <>
            <div className="v2-detail-card__head">
              <span className="v2-field__label">Models ({providerAllModels.length})</span>
              <input
                type="search"
                className="v2-page__search"
                style={{ width: 220 }}
                placeholder="Search models"
                aria-label="Search models"
                value={modelSearch}
                onChange={(event) => {
                  setModelSearch(event.target.value);
                }}
              />
            </div>

            <div className="v2-sublist">
              {providerSpecificModels.length === 0 ? (
                providerAllModels.length === 0 ? (
                  <EmptyState
                    title="No models found for this provider"
                    description="Click Test connection above to refresh available models."
                  />
                ) : (
                  <EmptyState title="No matching models" />
                )
              ) : (
                providerSpecificModels.map((model) => {
                  const key = `${model.providerId}::${model.id}`;
                  const isCurrent =
                    activeModel &&
                    activeModel.providerId === model.providerId &&
                    activeModel.id === model.id;
                  return (
                    <div key={key} className="v2-sublist__row">
                      <div>
                        <div className="v2-input--mono">{model.name}</div>
                        <div className="v2-chip-row" style={{ marginTop: 4 }}>
                          {model.capabilities.tools && <span className="v2-chip">tools</span>}
                          {model.capabilities.reasoning && (
                            <span className="v2-chip">thinking</span>
                          )}
                          {model.capabilities.vision && <span className="v2-chip">vision</span>}
                        </div>
                      </div>

                      {isCurrent ? (
                        <StatusChip variant="active" label="Active" />
                      ) : (
                        <button
                          type="button"
                          className="v2-btn"
                          onClick={() => {
                            setActiveModel(key);
                            pushToast({
                              variant: 'success',
                              message: `Active model set to ${model.name}`,
                            });
                          }}
                        >
                          Use
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="v2-detail-footer">
              {confirmRemove ? (
                <div className="v2-page__header-actions">
                  <button
                    type="button"
                    className="v2-btn v2-btn--danger"
                    onClick={() => {
                      setFormError(null);
                      const removedName = selectedProvider.name;
                      void removeProvider(selectedProvider.id)
                        .then(() => {
                          const next = providers.find((p) => p.id !== selectedProvider.id);
                          setSelectedId(next ? next.id : 'new');
                          setConfirmRemove(false);
                          pushToast({ variant: 'success', message: `Removed "${removedName}".` });
                        })
                        .catch((err: unknown) => {
                          setConfirmRemove(false);
                          setFormError(
                            err instanceof Error
                              ? `Failed to remove provider key: ${err.message}`
                              : 'Failed to remove provider key from OS keychain.',
                          );
                        });
                    }}
                  >
                    Confirm remove
                  </button>
                  <button
                    type="button"
                    className="v2-btn"
                    onClick={() => {
                      setConfirmRemove(false);
                    }}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="v2-btn v2-btn--danger-outline"
                  onClick={() => {
                    setConfirmRemove(true);
                  }}
                >
                  <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>Remove</span>
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
