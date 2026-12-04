import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { api, qs } from '../api/client';
import type { HistoryRow, PreviewResponse, ResolvedView } from '../api/types';
import { Async, Chip, InlineError, Notice, PageHeader, Padlock } from '../components/ui';
import { useI18n } from '../i18n';
import { ConfigValueError, displayJson, parseConfigInput, toInputText } from '../lib/configValue';
import { formatDateTime } from '../lib/format';
import { isSuperAdmin } from '../lib/roles';
import { useAction, useApi } from '../lib/useApi';
import { useSession } from '../state/session';
import { ApiError } from '../api/client';

export const LAYERS = ['Universal', 'Country', 'Organisation', 'Site', 'Specialty', 'Department', 'User'];

export function ConfigPage() {
  const { departmentId, me } = useSession();
  const [params, setParams] = useSearchParams();
  const state = useApi<ResolvedView[]>(`/api/config${qs({ departmentId })}`);
  const dept = me?.departments.find(d => d.departmentId === departmentId);
  const selected = params.get('key') ?? 'escalation.onCallPhone';
  return (
    <>
      <PageHeader title="Configuration explorer" lead={<>Configure, never code: every setting resolves through seven layers. Showing the context of {dept ? <strong>{dept.name}</strong> : 'the organisation'} (change the department in the header).</>} />
      <Async state={state}>
        {list => {
          const item = list.find(k => k.key === selected) ?? list[0];
          return (
            <div className="config">
              <nav className="card key-list" aria-label="Configuration keys">
                <ul>
                  {list.map(k => (
                    <li key={k.key}>
                      <button type="button" className="key-item" aria-current={k.key === item.key ? 'true' : undefined} onClick={() => setParams({ key: k.key })}>
                        <code>{k.key}</code>
                        <span className="small muted">{displayJson(JSON.stringify(k.value))} · {k.sourceLayer}{k.isLocked ? ' · locked' : ''}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </nav>
              <KeyDetail key={item.key + departmentId} item={item} departmentId={departmentId} onSaved={state.reload} />
            </div>
          );
        }}
      </Async>
    </>
  );
}

function LayerStack({ item, testId }: { item: ResolvedView; testId?: string }) {
  return (
    <ol className="layers" data-testid={testId}>
      {[...item.layers].sort((a, b) => a.layerId - b.layerId).map(l => (
        <li key={l.layer} className={`layer ${l.isSource ? 'is-source' : ''} ${l.allowed ? '' : 'not-allowed'} ${l.ignoredReason ? 'is-ignored' : ''}`}>
          <span className="layer-name">{l.layerId}. {l.layer}</span>
          <span className="layer-value">{l.valueJson !== null ? displayJson(l.valueJson) : <span className="muted">not set</span>}</span>
          <span className="layer-flags">
            {l.isSource && <Chip tone="brand">Supplies the value</Chip>}
            {l.isLocked && <><Padlock /> <Chip tone="warn">Locked here</Chip></>}
            {!l.allowed && <Chip>Not settable at this layer</Chip>}
            {l.ignoredReason && <Chip tone="bad" title={l.ignoredReason}>Ignored</Chip>}
          </span>
          {l.ignoredReason && <span className="layer-reason small">{l.ignoredReason}</span>}
          {l.modifiedBy && l.valueJson !== null && <span className="layer-meta small muted">by {l.modifiedBy}</span>}
        </li>
      ))}
    </ol>
  );
}

function KeyDetail({ item, departmentId, onSaved }: { item: ResolvedView; departmentId: string | null; onSaved: () => void }) {
  const { roles } = useSession();
  const { lang } = useI18n();
  const allowedLayers = item.layers.filter(l => l.allowed && l.layer !== 'Universal' && l.layer !== 'Country').map(l => l.layer);
  const [layer, setLayer] = useState(allowedLayers.includes('Department') ? 'Department' : allowedLayers[allowedLayers.length - 1] ?? 'Organisation');
  const [text, setText] = useState(toInputText(item.value));
  const [lock, setLock] = useState(false);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [inputError, setInputError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [historyLayer, setHistoryLayer] = useState(item.sourceLayer === 'Universal' ? layer : item.sourceLayer);
  const history = useApi<HistoryRow[]>(`/api/config/${encodeURIComponent(item.key)}/history${qs({ layer: historyLayer, departmentId })}`);
  const act = useAction();
  useEffect(() => { setPreview(null); setSaved(null); }, [layer, text, lock]);

  const body = () => {
    try {
      const value = parseConfigInput(item.valueType, text);
      setInputError(null);
      return { key: item.key, layer, value, isLocked: lock, departmentId };
    } catch (e) {
      setInputError(e instanceof ConfigValueError ? e.message : String(e));
      return null;
    }
  };

  return (
    <section className="card section key-detail" aria-labelledby="key-h">
      <h2 id="key-h"><code>{item.key}</code></h2>
      <p>{item.description}. Type <code>{item.valueType}</code>; settable from {item.minLayer} to {item.maxLayer}.</p>
      <p className="resolved">
        Resolved value: <strong data-testid="resolved-value">{displayJson(JSON.stringify(item.value))}</strong> from the <strong>{item.sourceLayer}</strong> layer
        {item.isLocked && <> · <Padlock /> locked at {item.lockedAt}</>}
      </p>
      <div data-tour="config-layers">
        <h3>The seven layers</h3>
        <LayerStack item={item} testId="layer-stack" />
      </div>
      {item.ignoredOverrides.length > 0 && (
        <Notice tone="warn" title="Ignored overrides">
          <ul>{item.ignoredOverrides.map((o, i) => <li key={i}>{typeof o.layer === 'number' ? LAYERS[o.layer - 1] : o.layer}: {displayJson(o.valueJson)} — {o.reason}</li>)}</ul>
        </Notice>
      )}

      <div className="tryit" data-tour="config-tryit">
        <h3>Try it</h3>
        <form onSubmit={e => { e.preventDefault(); const b = body(); if (b) void act.run(async () => setPreview(await api.post<PreviewResponse>('/api/config/preview', b))); }}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="try-layer">Layer</label>
              <select id="try-layer" value={layer} onChange={e => setLayer(e.target.value)}>
                {allowedLayers.map(l => <option key={l} value={l}>{l}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="try-value">Value{item.valueType === 'stringList' ? ' (comma-separated)' : ''}</label>
              <input id="try-value" value={text} onChange={e => setText(e.target.value)} aria-invalid={!!inputError} />
            </div>
            {isSuperAdmin(roles) && (
              <label className="check"><input type="checkbox" checked={lock} onChange={e => setLock(e.target.checked)} /> Lock at this layer</label>
            )}
          </div>
          {inputError && <p className="hint-warn" role="alert">{inputError}</p>}
          <div className="button-row">
            <button type="submit" className="btn btn-primary" disabled={act.busy}>Preview</button>
            <button type="button" className="btn" disabled={act.busy || !preview || !!preview.wouldBeRefusedBecause} onClick={() => {
              const b = body();
              if (b) void act.run(async () => { await api.put('/api/config', b); setSaved(`Saved at the ${layer} layer.`); setPreview(null); onSaved(); history.reload(); });
            }}>Save</button>
          </div>
          {!preview && <p className="hint">Preview first: it shows the result and how many departments the change reaches. Save is enabled after a preview that would be accepted.</p>}
        </form>
        <InlineError error={act.error as ApiError | null} />
        {saved && <p role="status" className="saved">✓ {saved}</p>}
        {preview && (
          <div className="preview" data-testid="config-preview" aria-live="polite">
            {preview.wouldBeRefusedBecause
              ? <Notice tone="bad" title="This change would be refused">{preview.wouldBeRefusedBecause}</Notice>
              : <Notice tone="good" title="This change would be accepted">Result: <strong>{displayJson(JSON.stringify(preview.tryIt.value))}</strong> from the {preview.tryIt.sourceLayer} layer.</Notice>}
            {preview.tryIt.ignoredOverrides.length > 0 && (
              <Notice tone="warn" title="Ignored in the result">
                <ul>{preview.tryIt.ignoredOverrides.map((o, i) => <li key={i}>{typeof o.layer === 'number' ? LAYERS[o.layer - 1] : o.layer}: {displayJson(o.valueJson)} — {o.reason}</li>)}</ul>
              </Notice>
            )}
            <p><strong>Impact:</strong> {preview.departmentsAffected} of {preview.departmentsTotal} departments on {preview.sitesAffected} site{preview.sitesAffected === 1 ? '' : 's'} would change.</p>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th scope="col">Department</th><th scope="col">Site</th><th scope="col">Before</th><th scope="col">After</th><th scope="col">From layer</th></tr></thead>
                <tbody>
                  {preview.impact.map(r => (
                    <tr key={r.departmentId} className={r.changes ? 'row-differs' : ''}>
                      <th scope="row">{r.department}</th><td>{r.site}</td><td>{displayJson(r.before)}</td><td>{r.changes ? <mark>{displayJson(r.after)}</mark> : displayJson(r.after)}</td><td>{r.sourceAfter}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      <div className="history-box">
        <h3>History</h3>
        <label htmlFor="hist-layer" className="small">Layer</label>{' '}
        <select id="hist-layer" value={historyLayer} onChange={e => setHistoryLayer(e.target.value)}>
          {LAYERS.slice(2).map(l => <option key={l} value={l}>{l}</option>)}
        </select>
        <Async state={history}>
          {rows => rows.length === 0 ? <p className="muted">No values stored at the {historyLayer} layer for this context.</p> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th scope="col">Value</th><th scope="col">From</th><th scope="col">Until</th><th scope="col">By</th></tr></thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i}><td>{displayJson(r.valueJson)} {r.isLocked && <Padlock />} {r.isCurrent && <Chip tone="good">Current</Chip>}</td><td>{formatDateTime(r.validFrom, lang)}</td><td>{r.validTo ? formatDateTime(r.validTo, lang) : '—'}</td><td className="small">{r.modifiedBy}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Async>
      </div>
    </section>
  );
}
