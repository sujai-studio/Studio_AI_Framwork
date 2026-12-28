import { useState, type ReactElement } from 'react';
import './ThemePreviewV2.css';

type PreviewView = 'both' | 'dark' | 'light';

interface SwatchItem {
  readonly name: string;
  readonly hex: string;
  readonly cssVar: string;
}

const DARK_SWATCHES: readonly SwatchItem[] = [
  { name: 'Navy Canvas', hex: '#070812', cssVar: 'var(--v2-bg-canvas)' },
  { name: 'Elevated', hex: '#0d1021', cssVar: 'var(--v2-bg-elevated)' },
  { name: '1.0.x Blue', hex: '#0a84ff', cssVar: 'var(--v2-accent-blue)' },
  { name: 'Soft Violet', hex: '#7c5cff', cssVar: 'var(--v2-accent-violet)' },
  { name: 'Soft Pink', hex: '#e879f9', cssVar: 'var(--v2-accent-pink)' },
  { name: 'Primary CTA', hex: '#ffffff', cssVar: 'var(--v2-btn-primary-bg)' },
];

const LIGHT_SWATCHES: readonly SwatchItem[] = [
  { name: 'Canvas', hex: '#f7f8fa', cssVar: 'var(--v2-bg-canvas)' },
  { name: 'White Card', hex: '#ffffff', cssVar: 'var(--v2-bg-elevated)' },
  { name: 'Soft Grey', hex: '#f1f3f6', cssVar: 'var(--v2-surface-card)' },
  { name: '1.0.x Blue', hex: '#0a84ff', cssVar: 'var(--v2-accent-blue)' },
  { name: 'Violet', hex: '#6d4aff', cssVar: 'var(--v2-accent-violet)' },
  { name: 'Black CTA', hex: '#111318', cssVar: 'var(--v2-btn-primary-bg)' },
];

const EXAMPLE_CARDS: readonly string[] = [
  'Summarize my notes into action items',
  'Draft a clear, polite follow-up email',
  'Brainstorm 5 ideas for a product launch',
  'Explain how local models run privately',
];

function ThemeBoard({ mode }: { readonly mode: 'dark' | 'light' }): ReactElement {
  const swatches = mode === 'dark' ? DARK_SWATCHES : LIGHT_SWATCHES;

  return (
    <section
      className="v2-theme-board"
      data-v2-theme={mode}
      aria-label={`${mode === 'dark' ? 'Dark' : 'Light'} theme preview`}
    >
      <div className="v2-theme-board__header">
        <span className="v2-theme-board__badge">
          {mode === 'dark' ? 'Dark Theme — Near-Black Navy & Neon Glow' : 'Light Theme — White, Soft Grey & Black'}
        </span>
      </div>

      <div className="v2-swatch-row">
        {swatches.map((swatch) => (
          <div key={swatch.name} className="v2-swatch">
            <span
              className="v2-swatch__chip"
              style={{ backgroundColor: swatch.cssVar }}
              aria-hidden="true"
            />
            <span className="v2-swatch__meta">
              <span className="v2-swatch__name">{swatch.name}</span>
              <span className="v2-swatch__hex">{swatch.hex}</span>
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
            <span className="v2-pill-btn">Local · Llama 3.2 v</span>
            <div className="v2-mock-topbar__actions">
              <span className="v2-pill-btn">Search chats</span>
              <span className="v2-pill-btn v2-pill-btn--primary">+ New chat</span>
            </div>
          </div>

          <div className="v2-home-center">
            <div className="v2-mini-orb" aria-hidden="true" />
            <h2 className="v2-greeting">
              Good Evening, Alex
              <br />
              What&apos;s on <span className="v2-greeting__accent">your mind?</span>
            </h2>

            <div className="v2-composer">
              <div className="v2-composer__prompt">Ask AI a question or make a request...</div>
              <div className="v2-composer__footer">
                <div className="v2-composer__chips">
                  <span className="v2-chip">
                    Attach <span className="v2-chip__soon">Coming soon</span>
                  </span>
                  <span className="v2-chip">
                    Writing style <span className="v2-chip__soon">Coming soon</span>
                  </span>
                  <span className="v2-chip">
                    Citation <span className="v2-chip__soon">Coming soon</span>
                  </span>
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
            Phase 1 preview (`?preview=v2`). Existing 1.0.x shell and backend remain untouched.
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
