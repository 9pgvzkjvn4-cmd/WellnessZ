import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { api } from '../api/client';
import { useI18n } from '../i18n';
import { loadProgress, saveProgress, tourFor, tourKey, type Tour } from '../tour/tour';
import { useAction } from '../lib/useApi';
import { useSession } from '../state/session';
import { Icon, InlineError } from './ui';

interface TourApi {
  tour: Tour | null;
  open: boolean;
  index: number;
  start: (from?: number) => void;
  close: () => void;
  toggle: () => void;
}

const TourContext = createContext<TourApi>({ tour: null, open: false, index: 0, start: () => {}, close: () => {}, toggle: () => {} });
export const useTour = () => useContext(TourContext);

export function TourProvider({ children }: { children: ReactNode }) {
  const { context } = useSession();
  const persona = context?.personaCode ?? null;
  const tour = tourFor(persona);
  const key = tourKey(persona);
  const [state, setState] = useState(() => {
    const p = loadProgress();
    return p && p.key === key ? p : { key: key ?? '', index: 0, open: false };
  });

  useEffect(() => {
    if (state.key !== (key ?? '')) setState({ key: key ?? '', index: 0, open: false });
  }, [key, state.key]);

  useEffect(() => {
    saveProgress(state.key ? state : null);
  }, [state]);

  const start = useCallback((from = 0) => setState(s => ({ ...s, index: from, open: true })), []);
  const close = useCallback(() => setState(s => ({ ...s, open: false })), []);
  const toggle = useCallback(() => setState(s => ({ ...s, open: !s.open })), []);

  // Keyboard shortcut for the presenter: "?" shows or hides the tour (not while typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        toggle();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggle]);

  const value: TourApi = { tour, open: state.open && !!tour, index: Math.min(state.index, Math.max(0, (tour?.steps.length ?? 1) - 1)), start, close, toggle };
  return (
    <TourContext.Provider value={value}>
      {children}
      {value.open && tour && <TourOverlay tour={tour} index={value.index} onIndex={i => setState(s => ({ ...s, index: i }))} onClose={close} />}
    </TourContext.Provider>
  );
}

function TourOverlay({ tour, index, onIndex, onClose }: { tour: Tour; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const step = tour.steps[index];
  const last = index === tour.steps.length - 1;

  useEffect(() => {
    if (location.pathname !== step.route) navigate(step.route);
    // Navigate only when the step changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step.id]);

  // Highlight the step's element once the screen has rendered it.
  useEffect(() => {
    if (!step.target) return;
    let el: Element | null = null;
    let tries = 0;
    const timer = window.setInterval(() => {
      el = document.querySelector(`[data-tour="${step.target}"]`);
      if (el || ++tries > 30) {
        window.clearInterval(timer);
        if (el) {
          el.classList.add('tour-target');
          el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
      }
    }, 100);
    return () => {
      window.clearInterval(timer);
      el?.classList.remove('tour-target');
    };
  }, [step.target, step.id, location.pathname]);

  return (
    <aside className="tour" role="dialog" aria-modal="false" aria-labelledby="tour-title" data-testid="tour">
      <div className="tour-head">
        <span className="muted small">{t('tour.title')} · Scene {step.scene} · {t('tour.step', { n: index + 1, total: tour.steps.length })}</span>
        <button type="button" className="btn-icon" onClick={onClose} aria-label={t('tour.skip')}>×</button>
      </div>
      <h2 id="tour-title">{step.title}</h2>
      <p>{step.text}</p>
      <div className="tour-actions">
        <button type="button" className="btn" disabled={index === 0} onClick={() => onIndex(index - 1)}>{t('common.back')}</button>
        {last
          ? <button type="button" className="btn btn-primary" onClick={onClose}>{t('tour.skip')}</button>
          : <button type="button" className="btn btn-primary" onClick={() => onIndex(index + 1)}>{t('common.next')}</button>}
        {!last && <button type="button" className="btn btn-link" onClick={onClose}>{t('tour.skip')}</button>}
      </div>
      <TourFeedback key={step.id} stepId={step.id} />
    </aside>
  );
}

/** Thumbs up or down and a short note per step, stored in sbx.Feedback for the workspace. */
function TourFeedback({ stepId }: { stepId: string }) {
  const { t } = useI18n();
  const [rating, setRating] = useState<1 | -1 | null>(null);
  const [note, setNote] = useState('');
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useAction();

  const send = (r: 1 | -1, withNote: string | null) =>
    run(async () => {
      await api.post('/api/sandbox/feedback', { tourStep: stepId, rating: r, note: withNote });
      setSent(true);
    });

  if (sent) return <p className="tour-feedback muted small" role="status">{t('tour.thanks')}</p>;
  return (
    <div className="tour-feedback">
      <span className="small">{t('tour.helpful')}</span>
      <div className="tour-thumbs">
        <button type="button" className="btn-icon" aria-pressed={rating === 1} aria-label="Thumbs up" onClick={() => setRating(1)}><Icon name="up" /></button>
        <button type="button" className="btn-icon" aria-pressed={rating === -1} aria-label="Thumbs down" onClick={() => setRating(-1)}><Icon name="down" /></button>
      </div>
      {rating !== null && (
        <form onSubmit={e => { e.preventDefault(); void send(rating, note.trim() || null); }}>
          <label className="small" htmlFor={`fb-${stepId}`}>{t('tour.note')}</label>
          <textarea id={`fb-${stepId}`} rows={2} maxLength={500} value={note} onChange={e => setNote(e.target.value)} />
          <button type="submit" className="btn btn-small" disabled={busy}>Send feedback</button>
          <InlineError error={error} />
        </form>
      )}
    </div>
  );
}
