import { useState } from 'react';
import { api } from '../api/client';
import type { FeedbackRow, IssuedCode, WorkspaceView } from '../api/types';
import { Async, Chip, InlineError, Notice, PageHeader, StatusChip } from '../components/ui';
import { LANGUAGES } from '../i18n';
import { formatDate, formatDateTime } from '../lib/format';
import { useAction, useApi } from '../lib/useApi';

type Pending = { code: string; action: 'reset' | 'rotate' | 'extend' | 'disable' } | null;

const EXPLAIN: Record<string, string> = {
  reset: 'Creates a new tenant from the template and points the workspace at it. The old tenant is suspended (nothing is deleted). Everyone signed in to this workspace is signed out. Other workspaces are untouched.',
  rotate: 'Issues a new access code. The old code stops working at once. The new code is shown once.',
  extend: 'Moves the expiry date. Entry is refused after expiry.',
  disable: 'Stops all entry to this workspace. Signed-in users are signed out.'
};

export function PlatformPage() {
  const state = useApi<WorkspaceView[]>('/api/platform/workspaces');
  const feedback = useApi<FeedbackRow[]>('/api/platform/feedback');
  const [issued, setIssued] = useState<IssuedCode | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [extendTo, setExtendTo] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const act = useAction();

  const confirm = () => {
    if (!pending) return;
    const { code, action } = pending;
    void act.run(async () => {
      if (action === 'rotate') setIssued(await api.post<IssuedCode>(`/api/platform/workspaces/${code}/rotate`));
      else if (action === 'extend') await api.post(`/api/platform/workspaces/${code}/extend`, { expiresOn: extendTo });
      else await api.post(`/api/platform/workspaces/${code}/${action}`);
      setDone(`${action} done for ${code}.`);
      setPending(null);
      state.reload();
    });
  };

  return (
    <>
      <PageHeader title="Workspace console" lead="Vendor-only. One workspace per client: create, reset, rotate the access code, extend and disable." />
      {issued && <IssuedCodePanel code={issued} onClose={() => setIssued(null)} />}
      {done && <p role="status" className="saved">✓ {done}</p>}
      <section className="card section" aria-labelledby="ws-h">
        <h2 id="ws-h">Workspaces</h2>
        <Async state={state} empty={d => d.length === 0}>
          {list => (
            <div className="table-wrap">
              <table className="table" data-testid="workspaces">
                <caption className="sr-only">Sandbox workspaces</caption>
                <thead>
                  <tr><th scope="col">Workspace</th><th scope="col">Template</th><th scope="col">Status</th><th scope="col">Expires</th><th scope="col">Last entered</th><th scope="col">Last reset</th><th scope="col">Feedback</th><th scope="col">Actions</th></tr>
                </thead>
                <tbody>
                  {list.map(w => (
                    <tr key={w.code}>
                      <th scope="row">
                        <span className="swatch" style={{ backgroundColor: w.primaryColour }} aria-hidden="true" /> <code>{w.code}</code><br />
                        <span className="small">{w.displayName}</span><br /><span className="small muted">{w.clientName} · {w.countryCode} · {(JSON.parse(w.languagesJson) as string[]).join(', ')}</span>
                      </th>
                      <td>{w.templateCode}</td>
                      <td><StatusChip status={w.status} /></td>
                      <td className="nowrap">{formatDate(w.expiresUtc)}</td>
                      <td className="small">{w.lastEnteredUtc ? formatDateTime(w.lastEnteredUtc) : '—'}</td>
                      <td className="small">{w.lastResetUtc ? formatDateTime(w.lastResetUtc) : '—'}</td>
                      <td>{w.feedbackCount}</td>
                      <td>
                        <div className="action-row">
                          {(['reset', 'rotate', 'extend', 'disable'] as const).map(a => (
                            <button key={a} type="button" className={`btn btn-small ${a === 'disable' ? 'btn-danger' : ''}`} disabled={w.status === 'Disabled' && a !== 'extend'}
                              onClick={() => { setPending({ code: w.code, action: a }); setExtendTo(w.expiresUtc.slice(0, 10)); setDone(null); }}
                              aria-label={`${a} ${w.code}`}>
                              {a[0].toUpperCase() + a.slice(1)}
                            </button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Async>
        {pending && (
          <div className="confirm" role="alertdialog" aria-labelledby="confirm-h" aria-describedby="confirm-d">
            <h3 id="confirm-h">{pending.action[0].toUpperCase() + pending.action.slice(1)} workspace {pending.code}?</h3>
            <p id="confirm-d">{EXPLAIN[pending.action]}</p>
            {pending.action === 'extend' && (
              <div className="field"><label htmlFor="ext">New expiry date</label><input id="ext" type="date" value={extendTo} onChange={e => setExtendTo(e.target.value)} /></div>
            )}
            <div className="button-row">
              <button type="button" className={`btn ${pending.action === 'disable' || pending.action === 'reset' ? 'btn-danger' : 'btn-primary'}`} disabled={act.busy} onClick={confirm}>Confirm</button>
              <button type="button" className="btn" onClick={() => setPending(null)}>Cancel</button>
            </div>
          </div>
        )}
        <InlineError error={act.error} />
      </section>
      <CreateWorkspace onCreated={c => { setIssued(c); state.reload(); }} />
      <section className="card section" aria-labelledby="fb-h">
        <h2 id="fb-h">Feedback from guided tours</h2>
        <Async state={feedback}>
          {rows => rows.length === 0 ? <p className="muted">No feedback yet.</p> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th scope="col">When</th><th scope="col">Workspace</th><th scope="col">Persona</th><th scope="col">Tour step</th><th scope="col">Rating</th><th scope="col">Note</th></tr></thead>
                <tbody>{rows.map((r, i) => <tr key={i}><td className="small">{formatDateTime(r.createdUtc)}</td><td>{r.workspaceCode}</td><td>{r.personaCode}</td><td><code>{r.tourStep}</code></td><td>{r.rating > 0 ? <Chip tone="good">Up</Chip> : <Chip tone="bad">Down</Chip>}</td><td className="small">{r.note}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </Async>
      </section>
    </>
  );
}

function IssuedCodePanel({ code, onClose }: { code: IssuedCode; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Notice tone="warn" title={`Access code for ${code.workspaceCode}: shown once`}>
      <p>Copy it now and send it to the client by a different channel from the sandbox address. It is stored only as a salted hash and cannot be shown again.</p>
      <p className="issued-code" data-testid="issued-code"><code>{code.accessCode}</code></p>
      <p className="small">Expires {formatDate(code.expiresUtc)}.</p>
      <div className="button-row">
        <button type="button" className="btn" onClick={() => void navigator.clipboard?.writeText(code.accessCode).then(() => setCopied(true))}>{copied ? 'Copied' : 'Copy'}</button>
        <button type="button" className="btn btn-primary" onClick={onClose}>I have stored it: hide the code</button>
      </div>
    </Notice>
  );
}

function CreateWorkspace({ onCreated }: { onCreated: (c: IssuedCode) => void }) {
  const inMonth = new Date(Date.now() + 28 * 86400000).toISOString().slice(0, 10);
  const [f, setF] = useState({ code: '', clientName: '', template: 'general-hospital', country: 'GB', timeZone: 'Europe/London', displayName: '', primaryColour: '#0B6B57', expiresOn: inMonth });
  const [langs, setLangs] = useState<string[]>(['en']);
  const act = useAction();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF(p => ({ ...p, [k]: e.target.value }));
  return (
    <section className="card section" aria-labelledby="create-h">
      <h2 id="create-h">Create a workspace</h2>
      <form onSubmit={e => { e.preventDefault(); void act.run(async () => onCreated(await api.post<IssuedCode>('/api/platform/workspaces', { ...f, languages: langs }))); }}>
        <div className="form-grid">
          <div className="field"><label htmlFor="c-code">Code (lower-case letters and digits)</label><input id="c-code" value={f.code} onChange={set('code')} pattern="[a-z0-9]+" required /></div>
          <div className="field"><label htmlFor="c-client">Client name (placeholder, no real names)</label><input id="c-client" value={f.clientName} onChange={set('clientName')} required /></div>
          <div className="field"><label htmlFor="c-display">Display name</label><input id="c-display" value={f.displayName} onChange={set('displayName')} required /></div>
          <div className="field">
            <label htmlFor="c-template">Template</label>
            <select id="c-template" value={f.template} onChange={set('template')}>
              <option value="general-hospital">general-hospital (live, five specialties)</option>
              <option value="specialty-clinic">specialty-clinic (live, cardiology)</option>
              <option value="fresh-setup">fresh-setup (setup wizard not started)</option>
            </select>
          </div>
          <div className="field"><label htmlFor="c-country">Country (two letters)</label><input id="c-country" value={f.country} maxLength={2} onChange={set('country')} required /></div>
          <div className="field"><label htmlFor="c-tz">Time zone</label><input id="c-tz" value={f.timeZone} onChange={set('timeZone')} required /></div>
          <div className="field"><label htmlFor="c-colour">Primary colour</label><input id="c-colour" type="color" value={f.primaryColour} onChange={set('primaryColour')} /></div>
          <div className="field"><label htmlFor="c-exp">Expires on</label><input id="c-exp" type="date" value={f.expiresOn} onChange={set('expiresOn')} required /></div>
        </div>
        <fieldset className="check-grid">
          <legend>Languages</legend>
          {Object.entries(LANGUAGES).map(([c, l]) => (
            <label key={c} className="check"><input type="checkbox" checked={langs.includes(c)} onChange={() => setLangs(x => (x.includes(c) ? x.filter(y => y !== c) : [...x, c]))} /> {l.name}</label>
          ))}
        </fieldset>
        <p className="hint">The colour falls back to the default if its contrast against white is below 4.5 to 1.</p>
        <button type="submit" className="btn btn-primary" disabled={act.busy}>{act.busy ? 'Creating (this takes a few seconds)…' : 'Create workspace'}</button>
        <InlineError error={act.error} />
      </form>
    </section>
  );
}
