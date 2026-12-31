import { Check } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import './SavedNotice.css';

export const SAVED_NOTICE_DURATION_MS = 2500;

export interface SavedNoticeState {
  readonly savedVisible: boolean;
  readonly triggerSaved: () => void;
  readonly clearSaved: () => void;
}

export function useSavedNotice(durationMs = SAVED_NOTICE_DURATION_MS): SavedNoticeState {
  const [savedVisible, setSavedVisible] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearSaved = useCallback((): void => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setSavedVisible(false);
  }, []);

  const triggerSaved = useCallback((): void => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
    }
    setSavedVisible(true);
    timerRef.current = setTimeout(() => {
      setSavedVisible(false);
      timerRef.current = null;
    }, durationMs);
  }, [durationMs]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  return { savedVisible, triggerSaved, clearSaved };
}

export interface SavedNoticeProps {
  readonly visible: boolean;
  readonly label?: string;
}

export function SavedNotice({ visible, label = 'Saved' }: SavedNoticeProps): ReactElement {
  return (
    <span
      className={`ui-saved-notice${visible ? ' ui-saved-notice--visible' : ''}`}
      role="status"
      aria-live="polite"
      aria-hidden={!visible}
    >
      <Check size={13} strokeWidth={2.2} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
