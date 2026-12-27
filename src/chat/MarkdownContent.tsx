import DOMPurify from 'dompurify';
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
  const [fadeLeft, setFadeLeft] = useState(false);
  const [fadeRight, setFadeRight] = useState(false);
  const preRef = useRef<HTMLPreElement>(null);

  const updateFade = useCallback((): void => {
    const el = preRef.current;
    if (!el) {
      return;
    }
    setFadeLeft(el.scrollLeft > 4);
    setFadeRight(el.scrollWidth - el.scrollLeft - el.clientWidth > 4);
  }, []);

  useEffect(() => {
    updateFade();
  }, [code, updateFade]);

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
    fadeLeft ? 'md-code__pre--fade-left' : '',
    fadeRight ? 'md-code__pre--fade-right' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="md-code">
      <div className="md-code__header">
        <span className="md-code__lang">{language}</span>
        <button
          type="button"
          className="md-code__copy"
          title="Copy code"
          aria-label={`Copy ${language} code`}
          onClick={handleCopy}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre ref={preRef} className={preClass} onScroll={updateFade}>
        <code>{code}</code>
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
