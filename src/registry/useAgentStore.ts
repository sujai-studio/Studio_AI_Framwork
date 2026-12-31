import { create } from 'zustand';
import { DEFAULT_AGENT, type AgentProfile } from '../core';

const AGENTS_STORAGE_KEY = 'studio-ai.agents.v1';
const ACTIVE_AGENT_KEY = 'studio-ai.active-agent.v1';

function loadAgents(): AgentProfile[] {
  if (typeof window === 'undefined') {
    return [DEFAULT_AGENT];
  }
  try {
    const raw = window.localStorage.getItem(AGENTS_STORAGE_KEY);
    if (!raw) {
      return [DEFAULT_AGENT];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return [DEFAULT_AGENT];
    }
    return parsed.filter(
      (a): a is AgentProfile =>
        typeof a === 'object' &&
        a !== null &&
        typeof (a as AgentProfile).id === 'string' &&
        typeof (a as AgentProfile).name === 'string' &&
        Array.isArray((a as AgentProfile).allowedTools),
    );
  } catch {
    return [DEFAULT_AGENT];
  }
}

function loadActiveAgentId(): string {
  if (typeof window === 'undefined') {
    return DEFAULT_AGENT.id;
  }
  try {
    return window.localStorage.getItem(ACTIVE_AGENT_KEY) ?? DEFAULT_AGENT.id;
  } catch {
    return DEFAULT_AGENT.id;
  }
}

function saveAgents(agents: readonly AgentProfile[]): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(AGENTS_STORAGE_KEY, JSON.stringify(agents));
  } catch {
    // Ignore storage error
  }
}

export interface AgentStoreState {
  agents: readonly AgentProfile[];
  activeAgentId: string;
  setActiveAgent: (id: string) => void;
  createAgent: (input: Omit<AgentProfile, 'id'>) => AgentProfile;
  updateAgent: (agent: AgentProfile) => void;
  deleteAgent: (id: string) => void;
  getActiveAgent: () => AgentProfile;
}

function persistActiveAgentId(id: string): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(ACTIVE_AGENT_KEY, id);
  } catch {
    // Ignore storage error
  }
}

export const useAgentStore = create<AgentStoreState>()((set, get) => ({
  agents: loadAgents(),
  activeAgentId: loadActiveAgentId(),

  setActiveAgent: (id) => {
    persistActiveAgentId(id);
    set({ activeAgentId: id });
  },

  createAgent: (input) => {
    const created: AgentProfile = {
      id: `agent.${String(Date.now())}`,
      name: input.name.trim() || 'Custom Agent',
      instructions: input.instructions.trim(),
      model: input.model,
      allowedTools: input.allowedTools,
    };
    persistActiveAgentId(created.id);
    set((state) => {
      const next = [...state.agents, created];
      saveAgents(next);
      return { agents: next, activeAgentId: created.id };
    });
    return created;
  },

  updateAgent: (updated) => {
    set((state) => {
      const next = state.agents.map((a) => (a.id === updated.id ? updated : a));
      saveAgents(next);
      return { agents: next };
    });
  },

  deleteAgent: (id) => {
    set((state) => {
      const remaining = state.agents.filter((a) => a.id !== id);
      const nextAgents = remaining.length > 0 ? remaining : [DEFAULT_AGENT];
      const nextActive =
        state.activeAgentId === id ? (nextAgents[0]?.id ?? DEFAULT_AGENT.id) : state.activeAgentId;
      saveAgents(nextAgents);
      persistActiveAgentId(nextActive);
      return { agents: nextAgents, activeAgentId: nextActive };
    });
  },

  getActiveAgent: () => {
    const { agents, activeAgentId } = get();
    return agents.find((a) => a.id === activeAgentId) ?? agents[0] ?? DEFAULT_AGENT;
  },
}));
