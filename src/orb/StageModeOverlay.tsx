import { Square, X } from 'lucide-react';
import { useEffect, useMemo, type ReactElement } from 'react';
import { stopSpeakingReply } from '../adapters';
import { resolveActiveProviderModel, useChatStore } from '../chat';
import { useAgentStore, useRegistryStore } from '../registry';
import { useAppStore } from '../store';
import { DotSphere } from './DotSphere';
import { useOrbStore } from './useOrbStore';
import './StageModeOverlay.css';

export function StageModeOverlay(): ReactElement | null {
  const isOpen = useAppStore((s) => s.isStageModeOpen);
  const setOpen = useAppStore((s) => s.setStageModeOpen);

  const providerModels = useRegistryStore((s) => s.providerModels);
  const preferredModel = useChatStore((s) => s.activeModel);
  const isStreaming = useChatStore((s) => s.isStreaming);
  const stopStreaming = useChatStore((s) => s.stopStreaming);

  const orbState = useOrbStore((s) => s.state);
  const orbEnergy = useOrbStore((s) => s.energy);
  const audioBands = useOrbStore((s) => s.audioBands);
  const customOrbColor = useOrbStore((s) => s.customOrbColor);
  const reducedMotionOverride = useOrbStore((s) => s.reducedMotionOverride);
  const setAudioBands = useOrbStore((s) => s.setAudioBands);
  const setOrbState = useOrbStore((s) => s.setState);

  const activeAgentForModel = useAgentStore(
    (s) => s.agents.find((a) => a.id === s.activeAgentId) ?? s.agents[0],
  );
  const activeModel = useMemo(
    () => resolveActiveProviderModel(activeAgentForModel?.model ?? preferredModel),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [providerModels, activeAgentForModel?.model, preferredModel],
  );

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        stopSpeakingReply();
        setAudioBands({ low: 0, mid: 0, high: 0 });
        if (!isStreaming) {
          setOrbState('idle');
        }
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, isStreaming, setAudioBands, setOpen, setOrbState]);

  if (!isOpen) {
    return null;
  }

  const statusText =
    !activeModel && !isStreaming
      ? 'No model connected'
      : orbState === 'listening'
        ? 'Listening for your next instruction'
        : orbState === 'thinking'
          ? 'Thinking through your request'
          : orbState === 'acting'
            ? 'Running workspace tool'
            : orbState === 'speaking'
              ? 'Speaking response'
              : orbState === 'error'
                ? 'Something went wrong'
                : 'Ready';

  return (
    <div className="v2-stage-mode" role="dialog" aria-modal="true" aria-label="Stage mode">
      <header className="v2-stage-mode__top">
        <span className="v2-stage-mode__model">
          {activeModel ? `${activeModel.name}, ${activeModel.isLocal ? 'Local' : 'Cloud'}` : ''}
        </span>
        <button
          type="button"
          className="v2-titlebar__icon-btn"
          aria-label="Close stage mode"
          onClick={() => {
            setOpen(false);
          }}
        >
          <X size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </header>

      <div className="v2-stage-mode__center">
        <DotSphere
          size={256}
          state={orbState}
          energy={orbEnergy}
          audioBands={audioBands}
          color={customOrbColor}
          reducedMotion={reducedMotionOverride}
        />
        <p className="v2-stage-mode__caption">{statusText}</p>
      </div>

      <footer className="v2-stage-mode__actions">
        <button
          type="button"
          className="v2-stage-mode__btn v2-stage-mode__btn--primary"
          disabled={!isStreaming && orbState !== 'speaking'}
          onClick={() => {
            stopSpeakingReply();
            setAudioBands({ low: 0, mid: 0, high: 0 });
            if (isStreaming) {
              stopStreaming();
            } else {
              setOrbState('idle');
            }
            setOpen(false);
          }}
        >
          <Square size={12} strokeWidth={2} aria-hidden="true" />
          <span>Stop</span>
        </button>
        <button
          type="button"
          className="v2-stage-mode__btn"
          onClick={() => {
            setOpen(false);
          }}
        >
          Close
        </button>
      </footer>
    </div>
  );
}
