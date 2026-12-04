import { useId, type ReactNode } from 'react';
import type { ApiError } from '../api/client';
import { useI18n } from '../i18n';
import type { ApiState } from '../lib/useApi';

const ICONS: Record<string, string> = {
  home: 'M3 11l9-8 9 8v10h-6v-6H9v6H3z',
  search: 'M10 3a7 7 0 015.6 11.2l5 5-1.4 1.4-5-5A7 7 0 1110 3zm0 2a5 5 0 100 10 5 5 0 000-10z',
  route: 'M6 3a3 3 0 012.8 4H15a4 4 0 010 8H9a2 2 0 000 4h6.2a3 3 0 110 2H9a4 4 0 010-8h6a2 2 0 000-4H8.8A3 3 0 116 3z',
  tool: 'M14 3a5 5 0 014.6 7L21 12.4 18.4 15 16 12.6A5 5 0 018 6l3 3 2-2-3-3a5 5 0 014-1zM3 19l7-7 2 2-7 7z',
  edit: 'M4 17.3V20h2.7l9.9-9.9-2.7-2.7zM18.7 7.4a1 1 0 000-1.4l-1.7-1.7a1 1 0 00-1.4 0l-1.3 1.3 2.7 2.7z',
  refresh: 'M12 4a8 8 0 017.7 6h-2.1A6 6 0 106 12H3l4-4 4 4H8a4 4 0 104-4V4z',
  check: 'M9 16.2l-4.2-4.2-1.4 1.4L9 19 21 7l-1.4-1.4z',
  flag: 'M5 3h2v18H5zm3 1h10l-2 4 2 4H8z',
  layers: 'M12 3l9 5-9 5-9-5zm-7 9l7 4 7-4 2 1.1-9 5-9-5z',
  chart: 'M4 20h16v-2H4zm1-4h3V9H5zm5 0h3V4h-3zm5 0h3v-5h-3z',
  list: 'M4 6h2v2H4zm4 0h12v2H8zM4 11h2v2H4zm4 0h12v2H8zm-4 5h2v2H4zm4 0h12v2H8z',
  grid: 'M4 4h7v7H4zm9 0h7v7h-7zM4 13h7v7H4zm9 0h7v7h-7z',
  play: 'M8 5v14l11-7z',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zm0 2c-4 0-8 2-8 5v1h16v-1c0-3-4-5-8-5z',
  lock: 'M7 10V8a5 5 0 0110 0v2h1v11H6V10zm2 0h6V8a3 3 0 00-6 0z',
  more: 'M5 10a2 2 0 110 4 2 2 0 010-4zm7 0a2 2 0 110 4 2 2 0 010-4zm7 0a2 2 0 110 4 2 2 0 010-4z',
  speaker: 'M4 9h4l5-4v14l-5-4H4zm12.5 3a4.5 4.5 0 00-2.5-4v8a4.5 4.5 0 002.5-4z',
  up: 'M12 4l-6 8h4v8h4v-8h4z',
  down: 'M12 20l6-8h-4V4h-4v8H6z',
  offline: 'M2 4l18 18-1.4 1.4-4.3-4.3-2.3 2.6L2 12.5a14 14 0 014.6-3L.6 5.4zm10 1a14 14 0 0110 4.5l-3.3 3.6-7.5-7.5z'
};

export function Icon({ name, label }: { name: string; label?: string }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden={label ? undefined : true} role={label ? 'img' : undefined} aria-label={label} focusable="false">
      <path d={ICONS[name] ?? ICONS.more} fill="currentColor" />
    </svg>
  );
}

export function Padlock() {
  const { t } = useI18n();
  return (
    <span className="padlock" title={t('common.locked')}>
      <Icon name="lock" label={t('common.locked')} />
    </span>
  );
}

export function PageHeader({ title, lead, actions, tour }: { title: ReactNode; lead?: ReactNode; actions?: ReactNode; tour?: string }) {
  return (
    <header className="page-header" data-tour={tour}>
      <div>
        <h1>{title}</h1>
        {lead && <p className="lead">{lead}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

export function Loading({ label }: { label?: string }) {
  const { t } = useI18n();
  return (
    <div className="state state-loading" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" /> {label ?? t('common.loading')}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: ApiError; onRetry?: () => void }) {
  const { t } = useI18n();
  return (
    <div className="state state-error" role="alert">
      <strong>{error.status === 403 ? 'Not allowed' : t('common.error')}</strong>
      <p>{error.message}</p>
      <p className="muted small">
        {error.code && <>Code <code>{error.code}</code>{error.status > 0 && <> · HTTP {error.status}</>}</>}
        {error.traceId && <> · {t('common.trace')} <code>{error.traceId}</code></>}
      </p>
      {onRetry && <button type="button" className="btn" onClick={onRetry}>{t('common.retry')}</button>}
    </div>
  );
}

export function InlineError({ error }: { error: ApiError | null }) {
  if (!error) return null;
  return (
    <div className="inline-error" role="alert">
      <strong>{error.message}</strong>
      {(error.code || error.traceId) && (
        <span className="muted small">
          {' '}({error.code}{error.status > 0 ? `, ${error.status}` : ''}{error.traceId ? `, trace ${error.traceId}` : ''})
        </span>
      )}
    </div>
  );
}

export function Empty({ children }: { children?: ReactNode }) {
  const { t } = useI18n();
  return <div className="state state-empty">{children ?? t('common.empty')}</div>;
}

/** Renders loading, error and empty states around an API result. */
export function Async<T>({ state, empty, children }: { state: ApiState<T>; empty?: (d: T) => boolean; children: (d: T) => ReactNode }) {
  if (state.loading && !state.data) return <Loading />;
  if (state.error) return <ErrorState error={state.error} onRetry={state.reload} />;
  if (state.data === null) return <Loading />;
  if (empty?.(state.data)) return <Empty />;
  return <>{children(state.data)}</>;
}

export function Chip({ children, tone = 'neutral', title }: { children: ReactNode; tone?: 'neutral' | 'brand' | 'good' | 'warn' | 'bad' | 'info'; title?: string }) {
  return <span className={`chip chip-${tone}`} title={title}>{children}</span>;
}

export function IllustrativeChip() {
  const { t } = useI18n();
  return <Chip tone="warn">{t('common.illustrative')}</Chip>;
}

export function ClassChip({ value }: { value: string }) {
  const tone = value === 'Stricter' ? 'good' : value === 'Looser' ? 'bad' : 'info';
  return <Chip tone={tone}>{value}</Chip>;
}

export function StatusChip({ status }: { status: string }) {
  const tone = status === 'Published' || status === 'Approved' || status === 'Active' || status === 'Live' ? 'good'
    : status === 'Rejected' || status === 'Disabled' || status === 'Suspended' ? 'bad'
    : status === 'Submitted' || status === 'Draft' ? 'warn' : 'neutral';
  return <Chip tone={tone}>{status}</Chip>;
}

export function Field({ label, hint, children, id }: { label: ReactNode; hint?: ReactNode; children: (id: string) => ReactNode; id?: string }) {
  const generated = useId();
  const fieldId = id ?? generated;
  return (
    <div className="field">
      <label htmlFor={fieldId}>{label}</label>
      {children(fieldId)}
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

export function Notice({ tone = 'info', children, title }: { tone?: 'info' | 'warn' | 'good' | 'bad'; children: ReactNode; title?: ReactNode }) {
  return (
    <div className={`notice notice-${tone}`} role={tone === 'bad' ? 'alert' : undefined}>
      {title && <strong className="notice-title">{title}</strong>}
      <div>{children}</div>
    </div>
  );
}
