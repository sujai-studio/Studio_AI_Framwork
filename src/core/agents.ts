export const AVAILABLE_TOOL_NAMES = [
  'get_studio_status',
  'list_files',
  'read_file',
  'write_file',
  'delete_file',
  'web_search',
  'open_in_chrome',
  'browser_open',
  'browser_search',
  'browser_read_page',
  'browser_list_elements',
  'browser_click',
  'browser_type',
  'browser_select',
  'browser_scroll',
  'browser_back',
  'browser_switch_tab',
  'browser_extract_data',
  'browser_submit',
  'browser_download',
  'browser_close',
  'memory_search',
  'save_memory',
] as const;

export type StudioToolName = (typeof AVAILABLE_TOOL_NAMES)[number];

export const TOOL_LABELS: Record<StudioToolName, string> = {
  get_studio_status: 'Studio Status',
  list_files: 'List Folder Files',
  read_file: 'Read Folder File',
  write_file: 'Create / Edit File',
  delete_file: 'Delete File',
  web_search: 'Web Search',
  open_in_chrome: 'Google Chrome Browser',
  browser_open: 'Browser: Open URL',
  browser_search: 'Browser: Search Web',
  browser_read_page: 'Browser: Read Page',
  browser_list_elements: 'Browser: List Links & Fields',
  browser_click: 'Browser: Click',
  browser_type: 'Browser: Type',
  browser_select: 'Browser: Select Option',
  browser_scroll: 'Browser: Scroll',
  browser_back: 'Browser: Go Back',
  browser_switch_tab: 'Browser: Switch Tab',
  browser_extract_data: 'Browser: Extract Data',
  browser_submit: 'Browser: Submit Form',
  browser_download: 'Browser: Download File',
  browser_close: 'Browser: Close',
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
