import { useCallback, useEffect, useRef, useState } from 'react';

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
