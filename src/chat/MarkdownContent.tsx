import DOMPurify from 'dompurify';
import { Check, Code2, Copy, WrapText } from 'lucide-react';
import { marked } from 'marked';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import './MarkdownContent.css';

interface MarkdownSegment {
  kind: 'prose' | 'code';
  content: string;
  language?: string;
}

const FENCE_REGEX = /```([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)```/g;

function splitMarkdownSegments(markdown: string): MarkdownSegment[] {
  const segments: MarkdownSegment[] = [];
  let lastIndex = 0;

  for (const match of markdown.matchAll(FENCE_REGEX)) {
    const matchIndex = match.index;
    if (matchIndex > lastIndex) {
      const prose = markdown.slice(lastIndex, matchIndex);
      if (prose.trim().length > 0) {
        segments.push({ kind: 'prose', content: prose });
      }
    }

    const language = match[1]?.trim() || 'text';
    const code = (match[2] ?? '').replace(/\n$/, '');
    segments.push({ kind: 'code', content: code, language });
    lastIndex = matchIndex + match[0].length;
  }

  if (lastIndex < markdown.length) {
    const tail = markdown.slice(lastIndex);
    if (tail.trim().length > 0) {
      segments.push({ kind: 'prose', content: tail });
    }
  }

  return segments;
}

function CodeBlock({ code, language }: { code: string; language: string }): ReactElement {
  const [copied, setCopied] = useState(false);
  const [wrapLines, setWrapLines] = useState(false);
  const [fadeLeft, setFadeLeft] = useState(false);
  const [fadeRight, setFadeRight] = useState(false);
  const preRef = useRef<HTMLPreElement>(null);

  const lines = useMemo(() => code.split(/\r?\n/), [code]);
  const lineCountLabel = lines.length === 1 ? '1 line' : `${String(lines.length)} lines`;

  const updateFade = useCallback((): void => {
    const el = preRef.current;
    if (!el || wrapLines) {
      setFadeLeft(false);
      setFadeRight(false);
      return;
    }
    setFadeLeft(el.scrollLeft > 4);
    setFadeRight(el.scrollWidth - el.scrollLeft - el.clientWidth > 4);
  }, [wrapLines]);

  useEffect(() => {
    updateFade();
  }, [code, wrapLines, updateFade]);

  const handleCopy = (): void => {
    void navigator.clipboard.writeText(code).then(() => {
      setCopied(true);
      window.setTimeout(() => {
        setCopied(false);
      }, 1500);
    });
  };

  const preClass = [
    'md-code__pre',
    wrapLines ? 'md-code__pre--wrap' : '',
    fadeLeft ? 'md-code__pre--fade-left' : '',
    fadeRight ? 'md-code__pre--fade-right' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="md-code">
      <div className="md-code__header">
        <div className="md-code__meta">
          <Code2 size={13} strokeWidth={1.75} aria-hidden="true" className="md-code__lang-icon" />
          <span className="md-code__lang">{language}</span>
          <span className="md-code__count">{lineCountLabel}</span>
        </div>
        <div className="md-code__actions">
          <button
            type="button"
            className={`md-code__action-btn${wrapLines ? ' md-code__action-btn--active' : ''}`}
            aria-pressed={wrapLines}
            title={wrapLines ? 'Disable word wrap' : 'Enable word wrap'}
            aria-label={wrapLines ? 'Disable word wrap' : 'Enable word wrap'}
            onClick={() => {
              setWrapLines((prev) => !prev);
            }}
          >
            <WrapText size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>Wrap</span>
          </button>
          <button
            type="button"
            className="md-code__action-btn md-code__copy"
            title="Copy code"
            aria-label={`Copy ${language} code`}
            onClick={handleCopy}
          >
            {copied ? (
              <Check size={13} strokeWidth={2} aria-hidden="true" />
            ) : (
              <Copy size={13} strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </div>
      <pre ref={preRef} className={preClass} onScroll={updateFade}>
        <code className="md-code__body">
          {lines.map((line, idx) => (
            <span key={idx} className="md-code__line">
              <span className="md-code__ln" aria-hidden="true">
                {String(idx + 1)}
              </span>
              <span className="md-code__text">{line.length > 0 ? line : ' '}</span>
            </span>
          ))}
        </code>
      </pre>
    </div>
  );
}

function ProseBlock({ text }: { text: string }): ReactElement {
  const sanitizedHtml = useMemo(() => {
    const rawHtml = marked.parse(text, { gfm: true, breaks: true, async: false });
    return DOMPurify.sanitize(rawHtml);
  }, [text]);

  return (
    <div
      className="md-prose"
      // Sanitized with DOMPurify before rendering
      dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
    />
  );
}

export function MarkdownContent({ content }: { content: string }): ReactElement {
  const segments = useMemo(() => splitMarkdownSegments(content), [content]);

  return (
    <>
      {segments.map((segment, index) =>
        segment.kind === 'code' ? (
          <CodeBlock
            key={`${String(index)}-${segment.language ?? 'code'}`}
            code={segment.content}
            language={segment.language ?? 'text'}
          />
        ) : (
          <ProseBlock key={`${String(index)}-prose`} text={segment.content} />
        ),
      )}
    </>
  );
}
