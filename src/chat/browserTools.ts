import {
  browserBack,
  browserClick,
  browserClose,
  browserDownload,
  browserExtractData,
  browserListElements,
  browserOpen,
  browserReadPage,
  browserScroll,
  browserSearch,
  browserSelect,
  browserSubmit,
  browserSwitchTab,
  browserType,
  type BrowserPageResult,
  type OllamaToolDefinition,
} from '../adapters';

export const BROWSER_TOOL_NAMES = new Set<string>([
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
]);

export function isBrowserTool(name: string): boolean {
  return BROWSER_TOOL_NAMES.has(name);
}

export const BROWSER_TOOL_DEFINITIONS: readonly OllamaToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'browser_open',
      description:
        'Open a public http/https URL in the isolated Studio AI browser and return page title, URL, text, and elements.',
      parameters: {
        type: 'object',
        properties: { url: { type: 'string', description: 'Public http:// or https:// URL.' } },
        required: ['url'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'browser_search',
      description:
        'Search the web in the isolated Studio AI browser and return the search results page text and links.',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string', description: 'Search query.' } },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'browser_read_page',
      description: 'Read the current browser page URL, title, visible text, and elements.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'browser_list_elements',
      description: 'List visible interactive links, buttons, and form fields on the current page.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'browser_click',
      description: 'Click an element by snapshot ID (e.g. "el_3") and return the updated page.',
      parameters: {
        type: 'object',
        properties: {
          element_id: { type: 'string', description: 'Element ID from the latest snapshot.' },
        },
        required: ['element_id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'browser_type',
      description:
        'Type non-sensitive text into an input/textarea by snapshot ID. Passwords and payment fields are blocked.',
      parameters: {
        type: 'object',
        properties: {
          element_id: { type: 'string', description: 'Element ID from the latest snapshot.' },
          text: { type: 'string', description: 'Text to type.' },
        },
        required: ['element_id', 'text'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'browser_select',
      description: 'Select an option value in a <select> dropdown by snapshot ID.',
      parameters: {
        type: 'object',
        properties: {
          element_id: { type: 'string', description: 'Element ID from the latest snapshot.' },
          value: { type: 'string', description: 'Option value to select.' },
        },
        required: ['element_id', 'value'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'browser_scroll',
      description: 'Scroll the current page up or down.',
      parameters: {
        type: 'object',
        properties: {
          direction: { type: 'string', enum: ['up', 'down'] },
          amount: { type: 'number', description: 'Pixels to scroll (100-2400).' },
        },
        required: ['direction'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'browser_back',
      description: 'Go back to the previous page in browser history.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'browser_switch_tab',
      description: 'Switch the active browser tab by tab_id.',
      parameters: {
        type: 'object',
        properties: { tab_id: { type: 'string', description: 'Tab ID from the latest snapshot.' } },
        required: ['tab_id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'browser_extract_data',
      description: 'Extract visible text from the page or matching CSS selector.',
      parameters: {
        type: 'object',
        properties: { selector: { type: 'string', description: 'Optional CSS selector.' } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'browser_submit',
      description: 'Submit a form or click a submit button (blocked on sensitive/CAPTCHA forms).',
      parameters: {
        type: 'object',
        properties: {
          element_id: { type: 'string', description: 'Optional form or submit button ID.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'browser_download',
      description: 'Download a public http/https file (max 25 MB) into the Downloads folder.',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'Public http:// or https:// file URL.' },
        },
        required: ['url'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'browser_close',
      description: 'Close the isolated Studio AI browser window.',
      parameters: { type: 'object', properties: {} },
    },
  },
];

export function describeBrowserAction(name: string, args: Record<string, unknown>): string {
  const str = (key: string): string => (typeof args[key] === 'string' ? args[key].trim() : '');
  switch (name) {
    case 'browser_open':
      return `Open "${str('url')}"`;
    case 'browser_search':
      return `Search web for "${str('query')}"`;
    case 'browser_read_page':
      return 'Read current page text';
    case 'browser_list_elements':
      return 'List links and fields on page';
    case 'browser_click':
      return `Click element "${str('element_id')}"`;
    case 'browser_type':
      return `Type into "${str('element_id')}"`;
    case 'browser_select':
      return `Select "${str('value')}" on "${str('element_id')}"`;
    case 'browser_scroll':
      return `Scroll ${str('direction') || 'down'}`;
    case 'browser_back':
      return 'Go back in history';
    case 'browser_switch_tab':
      return `Switch to tab "${str('tab_id')}"`;
    case 'browser_extract_data':
      return str('selector') ? `Extract "${str('selector')}"` : 'Extract page data';
    case 'browser_submit':
      return str('element_id') ? `Submit "${str('element_id')}"` : 'Submit form';
    case 'browser_download':
      return `Download "${str('url')}"`;
    case 'browser_close':
      return 'Close browser session';
    default:
      return `Browser action: ${name}`;
  }
}

export function getToolRiskLabel(name: string): 'Read' | 'Interact' | 'Send' {
  switch (name) {
    case 'browser_read_page':
    case 'browser_list_elements':
    case 'browser_extract_data':
    case 'read_file':
    case 'list_files':
    case 'memory_search':
    case 'get_studio_status':
      return 'Read';
    case 'browser_submit':
    case 'browser_download':
    case 'write_file':
    case 'delete_file':
    case 'web_search':
    case 'save_memory':
      return 'Send';
    default:
      return 'Interact';
  }
}

export function getBrowserApprovalTitle(name: string): string {
  switch (name) {
    case 'browser_open':
      return 'Allow Studio AI to open this page?';
    case 'browser_search':
      return 'Allow Studio AI to search in the browser?';
    case 'browser_read_page':
      return 'Allow Studio AI to read this page?';
    case 'browser_list_elements':
      return 'Allow Studio AI to inspect links and fields?';
    case 'browser_click':
      return 'Allow Studio AI to click on the page?';
    case 'browser_type':
      return 'Allow Studio AI to type into this field?';
    case 'browser_select':
      return 'Allow Studio AI to change a dropdown?';
    case 'browser_scroll':
      return 'Allow Studio AI to scroll the page?';
    case 'browser_back':
      return 'Allow Studio AI to go back?';
    case 'browser_switch_tab':
      return 'Allow Studio AI to switch tabs?';
    case 'browser_extract_data':
      return 'Allow Studio AI to extract data from this page?';
    case 'browser_submit':
      return 'Allow Studio AI to submit this form?';
    case 'browser_download':
      return 'Allow Studio AI to download this file?';
    case 'browser_close':
      return 'Allow Studio AI to close the browser?';
    default:
      return 'Allow Studio AI to use the browser?';
  }
}

export interface BrowserExecContext {
  expectedUrl?: string;
  expectedSnapshotId?: string;
  onSnapshot?: (page: BrowserPageResult) => void;
}

export async function executeBrowserTool(
  name: string,
  args: Record<string, unknown>,
  ctx: BrowserExecContext = {},
): Promise<string> {
  const str = (key: string): string => (typeof args[key] === 'string' ? args[key].trim() : '');
  const expUrl = ctx.expectedUrl;
  const expSnap = ctx.expectedSnapshotId;

  let result: BrowserPageResult | null = null;
  switch (name) {
    case 'browser_open':
      result = await browserOpen(str('url'), expUrl, expSnap);
      break;
    case 'browser_search':
      result = await browserSearch(str('query'));
      break;
    case 'browser_read_page':
      result = await browserReadPage(expUrl, expSnap);
      break;
    case 'browser_list_elements':
      result = await browserListElements(expUrl, expSnap);
      break;
    case 'browser_click':
      result = await browserClick(str('element_id'), expUrl, expSnap);
      break;
    case 'browser_type':
      result = await browserType(
        str('element_id'),
        typeof args.text === 'string' ? args.text : '',
        expUrl,
        expSnap,
      );
      break;
    case 'browser_select':
      result = await browserSelect(str('element_id'), str('value'), expUrl, expSnap);
      break;
    case 'browser_scroll': {
      const dir = str('direction') === 'up' ? 'up' : 'down';
      const amt = typeof args.amount === 'number' ? args.amount : undefined;
      result = await browserScroll(dir, amt, expUrl, expSnap);
      break;
    }
    case 'browser_back':
      result = await browserBack(expUrl, expSnap);
      break;
    case 'browser_switch_tab':
      result = await browserSwitchTab(str('tab_id'));
      break;
    case 'browser_extract_data':
      result = await browserExtractData(str('selector') || undefined, expUrl, expSnap);
      break;
    case 'browser_submit':
      result = await browserSubmit(str('element_id') || undefined, expUrl, expSnap);
      break;
    case 'browser_download':
      return browserDownload(str('url'), expUrl, expSnap);
    case 'browser_close':
      return browserClose();
    default:
      throw new Error(`Unknown browser tool "${name}".`);
  }

  ctx.onSnapshot?.(result);
  return JSON.stringify(result);
}
