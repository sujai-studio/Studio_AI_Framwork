import { useState, type ReactElement } from 'react';
import './ThemePreviewV2.css';

type PreviewView = 'both' | 'dark' | 'light';

interface SwatchItem {
  readonly name: string;
  readonly token: string;
  readonly cssVar: string;
}

const SWATCHES: readonly SwatchItem[] = [
  { name: 'Canvas', token: '--color-bg-canvas', cssVar: 'var(--color-bg-canvas)' },
  { name: 'Rail', token: '--color-bg-rail', cssVar: 'var(--color-bg-rail)' },
  { name: 'Surface', token: '--color-bg-surface', cssVar: 'var(--color-bg-surface)' },
  { name: 'Raised', token: '--color-bg-raised', cssVar: 'var(--color-bg-raised)' },
  { name: 'Selected', token: '--color-bg-selected', cssVar: 'var(--color-bg-selected)' },
  { name: 'Action', token: '--color-action-bg', cssVar: 'var(--color-action-bg)' },
];

const EXAMPLE_CARDS: readonly string[] = [
  'Write a to-do list for a personal project',
  'Draft a polite reply to a job offer',
  'Summarize pasted text in one paragraph',
  'Explain how AI models work',
];

function ThemeBoard({ mode }: { readonly mode: 'dark' | 'light' }): ReactElement {
  return (
    <section
      className="v2-theme-board"
      data-theme={mode}
      aria-label={`${mode === 'dark' ? 'Dark' : 'Light'} theme preview`}
    >
      <div className="v2-theme-board__header">
        <span className="v2-theme-board__badge">
          {mode === 'dark' ? 'Dark Theme — Monochromatic Neutral' : 'Light Theme — Monochromatic Neutral'}
        </span>
      </div>

      <div className="v2-swatch-row">
        {SWATCHES.map((swatch) => (
          <div key={swatch.name} className="v2-swatch">
            <span
              className="v2-swatch__chip"
              style={{ backgroundColor: swatch.cssVar }}
              aria-hidden="true"
            />
            <span className="v2-swatch__meta">
              <span className="v2-swatch__name">{swatch.name}</span>
              <span className="v2-swatch__token">{swatch.token}</span>
            </span>
          </div>
        ))}
      </div>

      <div className="v2-mock-shell">
        <aside className="v2-mock-rail" aria-label="Left icon rail preview">
          <div className="v2-mock-rail__group">
            <span className="v2-mock-rail__dot v2-mock-rail__dot--active" title="Home">
              H
            </span>
            <span className="v2-mock-rail__dot" title="Chats">
              C
            </span>
            <span className="v2-mock-rail__dot" title="Agents">
              A
            </span>
            <span className="v2-mock-rail__dot" title="Tools">
              T
            </span>
            <span className="v2-mock-rail__dot" title="Models">
              M
            </span>
            <span className="v2-mock-rail__dot" title="Memory">
              Me
            </span>
            <span className="v2-mock-rail__dot" title="Features">
              F
            </span>
          </div>
          <div className="v2-mock-rail__group">
            <span className="v2-mock-rail__dot" title="Settings">
              S
            </span>
          </div>
        </aside>

        <div className="v2-mock-stage">
          <div className="v2-mock-topbar">
            <span className="v2-pill-btn">Local · Llama 3.2</span>
            <div className="v2-mock-topbar__actions">
              <span className="v2-pill-btn">Search chats</span>
              <span className="v2-pill-btn v2-pill-btn--primary">+ New chat</span>
            </div>
          </div>

          <div className="v2-home-center">
            <div className="v2-mini-orb" aria-hidden="true" />
            <h2 className="v2-greeting">
              Good evening, Alex
              <br />
              What&apos;s on <span className="v2-greeting__accent">your mind?</span>
            </h2>

            <div className="v2-composer">
              <div className="v2-composer__prompt">Ask AI a question or make a request...</div>
              <div className="v2-composer__footer">
                <div className="v2-composer__chips">
                  <span className="v2-chip">Attach</span>
                  <span className="v2-chip">Writing style</span>
                  <span className="v2-chip">Citation</span>
                </div>
                <span className="v2-pill-btn v2-pill-btn--primary" aria-label="Send">
                  ↑
                </span>
              </div>
            </div>

            <div className="v2-example-grid">
              {EXAMPLE_CARDS.map((card) => (
                <div key={card} className="v2-example-card">
                  {card}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="v2-chat-card" aria-label="Conversation panel preview">
        <div className="v2-chat-card__header">
          <span className="v2-chat-card__title">
            <span
              className="v2-mini-orb"
              style={{ width: 20, height: 20 }}
              aria-hidden="true"
            />
            Project Kickoff
          </span>
          <span className="v2-pill-btn">New chat</span>
        </div>
        <div className="v2-chat-msg">
          Here is a concise 3-step plan for your kickoff, keeping everything on-device.
        </div>
        <div className="v2-chat-msg v2-chat-msg--user">
          Great — turn step 2 into a short checklist.
        </div>
        <div className="v2-chat-pill">
          <span>Ask a follow-up...</span>
          <span className="v2-pill-btn v2-pill-btn--primary">↑</span>
        </div>
      </div>
    </section>
  );
}

export function ThemePreviewV2(): ReactElement {
  const [view, setView] = useState<PreviewView>('both');

  return (
    <main className="v2-preview-page" aria-label="Studio AI v2 Theme Preview">
      <header className="v2-preview-toolbar">
        <div>
          <h1 className="v2-preview-toolbar__title">Studio AI v2.0.0 — Design Tokens &amp; Theme Preview</h1>
          <p className="v2-preview-toolbar__subtitle">
            Monochromatic neutral palette (`?preview=v2`).
          </p>
        </div>

        <div className="v2-preview-toolbar__tabs" role="tablist" aria-label="Theme preview mode">
          {(['both', 'dark', 'light'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={view === tab}
              className={`v2-preview-tab${view === tab ? ' v2-preview-tab--active' : ''}`}
              onClick={() => {
                setView(tab);
              }}
            >
              {tab === 'both' ? 'Side-by-Side' : tab === 'dark' ? 'Dark' : 'Light'}
            </button>
          ))}
        </div>
      </header>

      <div className={`v2-preview-grid${view === 'both' ? ' v2-preview-grid--both' : ''}`}>
        {(view === 'both' || view === 'dark') && <ThemeBoard mode="dark" />}
        {(view === 'both' || view === 'light') && <ThemeBoard mode="light" />}
      </div>
    </main>
  );
}
