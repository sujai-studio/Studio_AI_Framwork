import { X } from 'lucide-react';
import { useEffect, type ReactElement } from 'react';
import { SettingsDrawerPanel } from '../dock/SettingsDrawerPanel';
import { useAppStore } from '../store';
import './SettingsModal.css';

export function SettingsModal(): ReactElement | null {
  const isOpen = useAppStore((s) => s.isSettingsOpen);
  const setOpen = useAppStore((s) => s.setSettingsOpen);

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, setOpen]);

  if (!isOpen) {
    return null;
  }

  return (
    <div
      className="v2-settings-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          setOpen(false);
        }
      }}
    >
      <section
        className="v2-settings-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
      >
        <header className="v2-settings-modal__header">
          <h2 className="v2-settings-modal__title">Settings</h2>
          <button
            type="button"
            className="v2-titlebar__icon-btn"
            aria-label="Close settings"
            onClick={() => {
              setOpen(false);
            }}
          >
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </header>
        <div className="v2-settings-modal__body">
          <SettingsDrawerPanel />
        </div>
      </section>
    </div>
  );
}
