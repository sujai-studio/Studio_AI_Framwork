import type { Manifest } from './manifest';

export const SAMPLE_MANIFESTS: readonly Manifest[] = [
  // Tools
  {
    id: 'tool.ollama-tools',
    type: 'tools',
    name: 'Tool Calling',
    icon: 'terminal',
    permissions: ['tools'],
    settingsSchema: {},
    enabled: true,
    description: 'Enable multi-step tool loop with user approval.',
  },
  {
    id: 'tool.workspace-files',
    type: 'tools',
    name: 'Connected Folder Access',
    icon: 'folder',
    permissions: ['fs:read', 'fs:write', 'fs:delete'],
    settingsSchema: {},
    enabled: true,
    description:
      'List, read, create, edit, and delete files inside your chosen folder. Every action requires approval.',
  },
  {
    id: 'tool.web-search',
    type: 'tools',
    name: 'Brave Web Search',
    icon: 'globe',
    permissions: ['network:search', 'keychain:read'],
    settingsSchema: {},
    enabled: true,
    description: 'Search the web using an API key stored in the OS keychain.',
  },
  {
    id: 'tool.chrome-browser',
    type: 'tools',
    name: 'Google Chrome Browser',
    icon: 'globe',
    permissions: ['browser:open'],
    settingsSchema: {},
    enabled: true,
    description:
      'Open verified http/https URLs or Google searches in Google Chrome after approval.',
  },
  {
    id: 'tool.browser-agent',
    type: 'tools',
    name: 'Browser Agent (CDP)',
    icon: 'globe',
    permissions: ['browser:control', 'browser:read'],
    settingsSchema: {},
    enabled: true,
    description:
      'Control an isolated Chrome/Edge profile to search, read, click, type, extract data, and cite pages. Every action requires approval.',
  },

  // Agents
  {
    id: 'agent.assistant',
    type: 'agents',
    name: 'Studio Assistant',
    icon: 'layers',
    permissions: ['chat', 'memory:read'],
    settingsSchema: {},
    enabled: true,
    description: 'Conversational assistant supporting local and cloud models.',
  },

  // Features
  {
    id: 'feature.developer-mode',
    type: 'features',
    name: 'Developer Mode',
    icon: 'spark',
    permissions: ['ui:devtools'],
    settingsSchema: {},
    enabled: false,
    description: 'Show FPS badge and orb state preview controls.',
  },
  {
    id: 'feature.reduced-motion',
    type: 'features',
    name: 'Reduced Motion',
    icon: 'spark',
    permissions: ['ui:a11y'],
    settingsSchema: {},
    enabled: false,
    description: 'Minimize orb motion and spring animations.',
  },

  // Memory
  {
    id: 'memory.sqlite',
    type: 'memory',
    name: 'SQLite Fact Memory',
    icon: 'database',
    permissions: ['sqlite:read', 'sqlite:write'],
    settingsSchema: {},
    enabled: true,
    description: 'Persistent facts injected into relevant replies.',
  },
] as const;
