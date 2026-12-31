import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { browserCheckAvailable, checkChromeAvailable, getAllowedFolder, hasSearchApiKey } from '../adapters';
import {
  AVAILABLE_TOOL_NAMES,
  DEFAULT_AGENT,
  TOOL_LABELS,
  type AgentProfile,
} from '../core';
import { isBrowserTool } from '../chat/browserTools';
import { isToolAllowedByManifests } from '../chat/toolRunner';
import { useAgentStore, useRegistryStore } from '../registry';
import {
  EmptyState,
  SavedNotice,
  SelectDropdown,
  StatusBanner,
  StatusChip,
  pushToast,
  useSavedNotice,
} from '../ui';
import './WorkspaceViews.css';

export function AgentsView(): ReactElement {
  const agents = useAgentStore((s) => s.agents);
  const activeAgentId = useAgentStore((s) => s.activeAgentId);
  const setActiveAgent = useAgentStore((s) => s.setActiveAgent);
  const createAgent = useAgentStore((s) => s.createAgent);
  const updateAgent = useAgentStore((s) => s.updateAgent);
  const deleteAgent = useAgentStore((s) => s.deleteAgent);

  const manifests = useRegistryStore((s) => s.manifests);
  const providerModels = useRegistryStore((s) => s.providerModels);

  const [query, setQuery] = useState('');
  const { savedVisible, triggerSaved, clearSaved } = useSavedNotice();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [hasSearchKey, setHasSearchKey] = useState<boolean | null>(null);
  const [hasAllowedFolder, setHasAllowedFolder] = useState<boolean | null>(null);
  const [hasChrome, setHasChrome] = useState<boolean | null>(null);
  const [hasBrowserAgent, setHasBrowserAgent] = useState<boolean | null>(null);
  const [selectedId, setSelectedId] = useState<string>(activeAgentId || DEFAULT_AGENT.id);
  const [nameDraft, setNameDraft] = useState('');
  const [modelDraft, setModelDraft] = useState<string>('');
  const [instructionsDraft, setInstructionsDraft] = useState('');
  const [toolsDraft, setToolsDraft] = useState<string[]>([...AVAILABLE_TOOL_NAMES]);

  useEffect(() => {
    void Promise.all([
      hasSearchApiKey().catch(() => false),
      getAllowedFolder().catch(() => null),
      checkChromeAvailable().catch(() => false),
      browserCheckAvailable().catch(() => false),
    ]).then(([hasKey, folder, chromeOk, browserOk]) => {
      setHasSearchKey(hasKey);
      setHasAllowedFolder(Boolean(folder));
      setHasChrome(chromeOk);
      setHasBrowserAgent(browserOk);
    });
  }, []);

  const filteredAgents = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return agents;
    }
    return agents.filter((a) => a.name.toLowerCase().includes(q));
  }, [agents, query]);

  const selectedAgent = useMemo(
    () => (selectedId === 'new' ? null : agents.find((a) => a.id === selectedId) ?? agents[0] ?? null),
    [agents, selectedId],
  );

  useEffect(() => {
    if (selectedAgent) {
      setNameDraft(selectedAgent.name);
      setModelDraft(selectedAgent.model ?? '');
      setInstructionsDraft(selectedAgent.instructions);
      setToolsDraft([...selectedAgent.allowedTools]);
      setConfirmDelete(false);
    }
  }, [selectedAgent]);

  const modelOptions = useMemo(() => {
    const list = [
      { value: '', label: 'Use current model' },
      ...providerModels.map((m) => ({
        value: `${m.providerId}::${m.id}`,
        label: `${m.name} (${m.isLocal ? 'Local' : 'Cloud'})`,
      })),
    ];
    if (modelDraft && !list.some((opt) => opt.value === modelDraft)) {
      list.push({ value: modelDraft, label: `${modelDraft} (Removed or offline)` });
    }
    return list;
  }, [modelDraft, providerModels]);

  const handleNewAgent = (): void => {
    setSelectedId('new');
    setNameDraft('');
    setModelDraft('');
    setInstructionsDraft('Be calm, concise, and direct.');
    setToolsDraft([...AVAILABLE_TOOL_NAMES]);
    clearSaved();
    setConfirmDelete(false);
  };

  const toggleTool = (toolName: string): void => {
    clearSaved();
    setToolsDraft((prev) =>
      prev.includes(toolName) ? prev.filter((t) => t !== toolName) : [...prev, toolName],
    );
  };

  const handleSave = (): void => {
    const cleanName = nameDraft.trim();
    if (!cleanName) {
      return;
    }
    if (selectedId === 'new' || !selectedAgent) {
      const created = createAgent({
        name: cleanName,
        instructions: instructionsDraft.trim(),
        model: modelDraft || null,
        allowedTools: toolsDraft,
      });
      setSelectedId(created.id);
    } else {
      const updated: AgentProfile = {
        id: selectedAgent.id,
        name: cleanName,
        instructions: instructionsDraft.trim(),
        model: modelDraft || null,
        allowedTools: toolsDraft,
      };
      updateAgent(updated);
    }
    triggerSaved();
  };

  const isDefault = selectedAgent?.id === DEFAULT_AGENT.id;

  return (
    <section className="v2-page" aria-label="Agents">
      <header className="v2-page__header">
        <div>
          <h1 className="v2-page__title">Agents</h1>
          <p className="v2-page__subtitle">Decide how the AI behaves and what it may use.</p>
        </div>
        <div className="v2-page__header-actions">
          <button type="button" className="v2-btn v2-btn--primary" onClick={handleNewAgent}>
            <Plus size={15} strokeWidth={2} aria-hidden="true" />
            <span>New agent</span>
          </button>
        </div>
      </header>

      <div className="v2-page__split">
        <div className="v2-page__list-col">
          <input
            type="search"
            className="v2-page__search"
            placeholder="Search agents"
            aria-label="Search agents"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
            }}
          />

          {filteredAgents.length === 0 ? (
            <EmptyState title="No matching agents" description="Try a different search term." />
          ) : (
            filteredAgents.map((agent) => {
              const isSelected = selectedId !== 'new' && selectedAgent?.id === agent.id;
              const isActive = activeAgentId === agent.id;
              return (
                <button
                  key={agent.id}
                  type="button"
                  className={`v2-list-card${isSelected ? ' v2-list-card--active' : ''}`}
                  onClick={() => {
                    setSelectedId(agent.id);
                    clearSaved();
                    setConfirmDelete(false);
                  }}
                >
                  <div className="v2-list-card__top">
                    <span className="v2-list-card__title">{agent.name}</span>
                    {isActive && <StatusChip variant="active" label="Active" />}
                  </div>
                  <span className="v2-list-card__desc">
                    {agent.model ? agent.model : 'Use current model'}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="v2-detail-card">
          <div className="v2-detail-card__head">
            <div>
              <div className="v2-detail-card__title-row">
                <h2 className="v2-detail-card__title">
                  {selectedId === 'new' ? 'New agent' : selectedAgent?.name ?? 'Agent'}
                </h2>
                {selectedAgent && activeAgentId === selectedAgent.id && (
                  <StatusChip variant="active" label="Active" />
                )}
              </div>
              {isDefault && (
                <p className="v2-detail-card__desc">Default workspace agent. Cannot be deleted.</p>
              )}
            </div>

            {selectedAgent && activeAgentId !== selectedAgent.id && (
              <button
                type="button"
                className="v2-btn"
                onClick={() => {
                  setActiveAgent(selectedAgent.id);
                }}
              >
                Use this agent
              </button>
            )}
          </div>

          {modelDraft &&
            !providerModels.some((m) => `${m.providerId}::${m.id}` === modelDraft) && (
              <StatusBanner
                variant="warning"
                message={`Saved model "${modelDraft}" is removed or offline.`}
                actionLabel="Use current model"
                onAction={() => {
                  setModelDraft('');
                  clearSaved();
                }}
              />
            )}

          <div className="v2-form-grid">
            <div className="v2-field">
              <label htmlFor="agent-name" className="v2-field__label">
                Name
              </label>
              <input
                id="agent-name"
                type="text"
                className="v2-input"
                placeholder="Agent name"
                value={nameDraft}
                onChange={(event) => {
                  setNameDraft(event.target.value);
                  clearSaved();
                }}
              />
            </div>

            <div className="v2-field">
              <span className="v2-field__label">Model</span>
              <SelectDropdown
                ariaLabel="Agent model"
                value={modelDraft}
                options={modelOptions}
                onChange={(next) => {
                  setModelDraft(next);
                  clearSaved();
                }}
              />
            </div>
          </div>

          <div className="v2-field">
            <label htmlFor="agent-instructions" className="v2-field__label">
              Instructions
            </label>
            <textarea
              id="agent-instructions"
              className="v2-textarea"
              placeholder="System instructions for this agent..."
              value={instructionsDraft}
              onChange={(event) => {
                setInstructionsDraft(event.target.value);
                clearSaved();
              }}
            />
          </div>

          <div className="v2-field">
            <span className="v2-field__label">Allowed tools</span>
            <div className="v2-sublist">
              {AVAILABLE_TOOL_NAMES.map((toolName) => {
                const enabled = toolsDraft.includes(toolName);
                const allowedInTools = isToolAllowedByManifests(toolName, manifests);
                const setupStatus = !allowedInTools
                  ? { variant: 'disabled' as const, label: 'Turned off in Tools' }
                  : toolName === 'web_search' && hasSearchKey === false
                    ? { variant: 'needs-setup' as const, label: 'Needs Brave API key' }
                    : toolName === 'open_in_chrome' && hasChrome === false
                      ? { variant: 'needs-setup' as const, label: 'Needs Chrome' }
                      : isBrowserTool(toolName) && hasBrowserAgent === false
                        ? { variant: 'needs-setup' as const, label: 'Needs Chrome or Edge' }
                        : (toolName === 'list_files' || toolName === 'read_file') &&
                            hasAllowedFolder === false
                          ? { variant: 'needs-setup' as const, label: 'Needs folder' }
                          : null;
                return (
                  <button
                    key={toolName}
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    className="v2-sublist__row v2-sublist__btn"
                    onClick={() => {
                      toggleTool(toolName);
                    }}
                  >
                    <span className="v2-list-card__title">{TOOL_LABELS[toolName]}</span>
                    <span className="v2-page__header-actions">
                      {setupStatus && (
                        <StatusChip variant={setupStatus.variant} label={setupStatus.label} />
                      )}
                      <StatusChip
                        variant={enabled ? 'ready' : 'disabled'}
                        label={enabled ? 'On' : 'Off'}
                      />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="v2-detail-footer">
            {confirmDelete && selectedAgent && !isDefault ? (
              <div className="v2-page__header-actions">
                <button
                  type="button"
                  className="v2-btn v2-btn--danger"
                  onClick={() => {
                    deleteAgent(selectedAgent.id);
                    setSelectedId(DEFAULT_AGENT.id);
                    setConfirmDelete(false);
                    clearSaved();
                    pushToast({ variant: 'success', message: 'Agent deleted' });
                  }}
                >
                  Confirm delete
                </button>
                <button
                  type="button"
                  className="v2-btn"
                  onClick={() => {
                    setConfirmDelete(false);
                  }}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="v2-btn"
                disabled={!selectedAgent || isDefault}
                onClick={() => {
                  setConfirmDelete(true);
                }}
              >
                <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>Delete agent</span>
              </button>
            )}

            <span className="ui-save-group">
              <SavedNotice visible={savedVisible} />
              <button
                type="button"
                className="v2-btn v2-btn--primary"
                disabled={!nameDraft.trim()}
                onClick={handleSave}
              >
                Save
              </button>
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
