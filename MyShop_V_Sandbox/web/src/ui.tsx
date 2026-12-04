import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ApiError } from './api';

export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const reload = useCallback(() => {
    setLoading(true);
    fn().then(d => { setData(d); setError(undefined); }).catch((e: Error) => setError(e.message)).finally(() => setLoading(false));
  }, deps);
  useEffect(() => { reload(); }, [reload]);
  return { data, error, loading, reload, setData };
}

/** Runs an action, shows its error or success message. */
export function useAction() {
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | undefined>();
  const [busy, setBusy] = useState(false);
  const run = async <T,>(fn: () => Promise<T>, ok?: string | ((r: T) => string)): Promise<T | undefined> => {
    setBusy(true); setMsg(undefined);
    try {
      const r = await fn();
      if (ok) setMsg({ kind: 'ok', text: typeof ok === 'function' ? ok(r) : ok });
      return r;
    } catch (e) {
      const err = e as ApiError;
      setMsg({ kind: 'error', text: err.message || String(e) });
      return undefined;
    } finally { setBusy(false); }
  };
  const node = msg ? <div className={`notice ${msg.kind}`} role="status">{msg.text}</div> : null;
  return { run, busy, node, setMsg };
}

export function Loading({ error, loading }: { error?: string; loading?: boolean }) {
  if (error) return <div className="notice error">{error}</div>;
  if (loading) return <p className="muted">Loading…</p>;
  return null;
}

const fmt = (v: unknown): ReactNode => {
  if (v === null || v === undefined) return <span className="muted">–</span>;
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'number') return Number.isInteger(v) ? v.toLocaleString() : v.toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(v)) return new Date(v.endsWith('Z') ? v : v + 'Z').toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' });
  if (typeof v === 'object') return <span className="code small">{JSON.stringify(v).slice(0, 80)}</span>;
  return String(v);
};

const label = (k: string) => k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase());

/** Generic table over API rows; columns default to the row's keys. */
export function Table<T extends Record<string, any>>({ rows, cols, actions, hide }: {
  rows: T[] | undefined; cols?: (keyof T & string)[]; hide?: string[]; actions?: (r: T) => ReactNode;
}) {
  if (!rows) return null;
  if (rows.length === 0) return <p className="muted">Nothing here yet.</p>;
  const keys = (cols ?? Object.keys(rows[0]).filter(k => !(hide ?? ['tenantId']).includes(k))) as string[];
  return (
    <div className="tablewrap">
      <table>
        <thead><tr>{keys.map(k => <th key={k}>{label(k)}</th>)}{actions && <th />}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{keys.map(k => <td key={k}>{fmt(r[k])}</td>)}{actions && <td className="right">{actions(r)}</td>}</tr>)}</tbody>
      </table>
    </div>
  );
}

export function Kpi({ label: l, value }: { label: string; value: ReactNode }) {
  return <div className="kpi"><div className="v">{value}</div><div className="l">{l}</div></div>;
}

export function Stars({ value }: { value: number | null | undefined }) {
  if (!value) return <span className="muted small">No reviews</span>;
  const n = Math.round(value);
  return <span className="stars" aria-label={`${value} of 5`}>{'★'.repeat(n)}{'☆'.repeat(5 - n)} <span className="muted small">{value}</span></span>;
}

export function Modal({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return <div className="modal" onClick={onClose}><div className="card" onClick={e => e.stopPropagation()}>{children}</div></div>;
}
