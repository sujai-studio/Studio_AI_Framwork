export const AVAILABLE_TOOL_NAMES = [
  'get_studio_status',
  'list_files',
  'read_file',
  'web_search',
  'open_in_chrome',
  'memory_search',
  'save_memory',
] as const;

export type StudioToolName = (typeof AVAILABLE_TOOL_NAMES)[number];

export const TOOL_LABELS: Record<StudioToolName, string> = {
  get_studio_status: 'Studio Status',
  list_files: 'List Folder Files',
  read_file: 'Read Folder File',
  web_search: 'Web Search',
  open_in_chrome: 'Google Chrome Browser',
  memory_search: 'Search Memory',
  save_memory: 'Save Memory',
};

export interface AgentProfile {
  readonly id: string;
  readonly name: string;
  readonly instructions: string;
  readonly model: string | null;
  readonly allowedTools: readonly string[];
}

export const DEFAULT_AGENT: AgentProfile = {
  id: 'agent.default',
  name: 'Studio Assistant',
  instructions: 'Be calm, concise, and accurate.',
  model: null,
  allowedTools: [...AVAILABLE_TOOL_NAMES],
};
