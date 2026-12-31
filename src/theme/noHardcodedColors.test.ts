import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC_ROOT = resolve(__dirname, '..');
const TOKENS_FILE = resolve(__dirname, 'tokens.css');

const HEX_COLOR_RE = /#[0-9a-fA-F]{3,8}\b/g;
const FUNC_COLOR_RE = /\b(?:rgba?|hsla?)\s*\(/gi;
const NAMED_COLOR_PROP_RE =
  /(?:^|[;{]\s*)(?:color|background|background-color|border-color|outline-color|fill|stroke|stop-color)\s*:\s*(?:white|black|red|blue|green|purple|pink|violet|navy|gray|grey|orange|yellow|cyan|magenta)\b/gi;

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      results.push(...collectSourceFiles(fullPath));
    } else if (
      /\.(css|ts|tsx)$/.test(entry) &&
      !entry.endsWith('.test.ts') &&
      !entry.endsWith('.test.tsx') &&
      fullPath !== TOKENS_FILE
    ) {
      results.push(fullPath);
    }
  }
  return results;
}

describe('Design Token Colour Enforcement', () => {
  it('forbids hardcoded hex, rgb, hsl, or named colours outside src/theme/tokens.css', () => {
    const files = collectSourceFiles(SRC_ROOT);
    const violations: string[] = [];

    for (const filePath of files) {
      const rel = relative(SRC_ROOT, filePath).replace(/\\/g, '/');
      const content = readFileSync(filePath, 'utf8');
      const lines = content.split(/\r?\n/);

      lines.forEach((line, index) => {
        const lineNum = String(index + 1);
        const hexMatches = line.match(HEX_COLOR_RE);
        if (hexMatches) {
          violations.push(`${rel}:${lineNum} hex colour (${hexMatches.join(', ')})`);
        }
        const funcMatches = line.match(FUNC_COLOR_RE);
        if (funcMatches) {
          violations.push(`${rel}:${lineNum} rgb/hsl colour (${funcMatches.join(', ')})`);
        }
        const namedMatches = line.match(NAMED_COLOR_PROP_RE);
        if (namedMatches) {
          violations.push(`${rel}:${lineNum} named colour (${namedMatches.join(', ')})`);
        }
      });
    }

    expect(violations).toEqual([]);
  });

  it('defines --status-success and --status-error in both dark and light theme blocks', () => {
    const tokens = readFileSync(TOKENS_FILE, 'utf8');
    const darkBlock = /\[data-theme='dark'\][\s\S]*?\{([\s\S]*?)\}/.exec(tokens)?.[1] ?? '';
    const lightBlock = /\[data-theme='light'\][\s\S]*?\{([\s\S]*?)\}/.exec(tokens)?.[1] ?? '';

    expect(darkBlock).toContain('--status-success:');
    expect(darkBlock).toContain('--status-error:');
    expect(darkBlock).toContain('--status-error-fg:');
    expect(lightBlock).toContain('--status-success:');
    expect(lightBlock).toContain('--status-error:');
    expect(lightBlock).toContain('--status-error-fg:');
  });
});
