import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { speak, speechSupported, stopSpeaking, voicesFor } from '../lib/speech';
import { useSession } from '../state/session';
import { Icon } from './ui';

/** Reads text aloud with the device's voice at the workspace's voice.speed. Hidden when no voice exists. */
/** onPlay runs when playback starts, e.g. to record a PlayAudio usage event. */
export function ListenButton({ text, lang, large, onPlay }: { text: string; lang: string; large?: boolean; onPlay?: () => void }) {
  const { t } = useI18n();
  const { context } = useSession();
  const [available, setAvailable] = useState<boolean | null>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!speechSupported()) { setAvailable(false); return; }
    const check = () => setAvailable(voicesFor(lang, window.speechSynthesis.getVoices()).length > 0);
    check();
    window.speechSynthesis.addEventListener?.('voiceschanged', check);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', check);
      stopSpeaking();
    };
  }, [lang]);

  if (available === null) return null;
  if (!available) return <p className="muted small listen-unavailable" data-tour="listen">{t('listen.noVoice')}</p>;
  return (
    <button
      type="button"
      className={`btn ${large ? 'btn-large' : ''}`}
      data-tour="listen"
      aria-pressed={playing}
      onClick={() => {
        if (playing) { stopSpeaking(); setPlaying(false); return; }
        setPlaying(true);
        onPlay?.();
        speak(text, lang, context?.voiceSpeed ?? 1, () => setPlaying(false));
      }}
    >
      <Icon name="speaker" /> {playing ? t('listen.stop') : t('listen.play')}
    </button>
  );
}
