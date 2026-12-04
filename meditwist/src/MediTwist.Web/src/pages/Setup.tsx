import { compareVersions } from '../lib/versions';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { api } from '../api/client';
import type { CatalogueRow, DepartmentRow, FormularyItem, FormularyPreview, GoLiveCheck, SetupStatus } from '../api/types';
import { Async, Chip, Empty, InlineError, Notice, PageHeader, StatusChip } from '../components/ui';
import { LANGUAGES, useI18n } from '../i18n';
import { formatDateTime } from '../lib/format';
import { fileToBase64, textToBase64 } from '../lib/files';
import { useAction, useApi, type ApiState } from '../lib/useApi';
import sampleCsv from '../../../../sandbox/samples/formulary-sample.csv?raw';

/** The specialty catalogue (reference data, migration I7_070). */
export const SPECIALTIES: [string, string][] = [
  ['EMERGENCY', 'Emergency medicine'], ['CARDIOLOGY', 'Cardiology'], ['PAEDIATRICS', 'Paediatrics'], ['MEDICINE', 'Internal medicine'],
  ['ICU', 'Intensive care'], ['OBSTETRICS', 'Obstetrics'], ['SURGERY', 'General surgery'], ['ONCOLOGY', 'Oncology'], ['NEUROLOGY', 'Neurology'],
  ['PSYCHIATRY', 'Psychiatry'], ['RESPIRATORY', 'Respiratory medicine'], ['RENAL', 'Renal medicine'], ['ENDOCRINE', 'Endocrinology'],
  ['GERIATRICS', 'Geriatric medicine'], ['INFECTIOUS', 'Infectious diseases'], ['PRIMARYCARE', 'Primary care']
];

/** A copy of the sample formulary with one line removed, one changed and one added, to show the diff. */
export function editedSample(csv: string): string {
  const lines = csv.trim().split(/\r?\n/);
  const [header, ...rows] = lines;
  const changed = rows.map((r, i) => (i === 0 ? r.replace(/,(yes|no)$/i, m => (m.toLowerCase() === ',no' ? ',yes' : ',no')) : r));
  return [header, ...changed.slice(0, -1), 'atorvastatin,Atorvo (fictional),tablet,no'].join('\n') + '\n';
}

export function SetupPage() {
  const [params, setParams] = useSearchParams();
  const status = useApi<SetupStatus>('/api/setup');
  const checks = useApi<GoLiveCheck[]>('/api/setup/checks');
  const refresh = () => { status.reload(); checks.reload(); };
  return (
    <>
      <PageHeader title="Setup wizard" lead="Eight steps take a new organisation live. Steps 1 and 2 were done when the workspace was provisioned." />
      <Async state={status}>
        {s => {
          const firstOpen = s.steps.find(x => !x.done)?.code ?? 'training';
          const active = params.get('step') ?? firstOpen;
          const step = s.steps.find(x => x.code === active) ?? s.steps[0];
          return (
            <div className="wizard">
              <nav aria-label="Setup steps" className="card stepper" data-tour="setup-steps">
                <p className="small">{s.tenantName} <StatusChip status={s.tenantStatus} /></p>
                <ol>
                  {s.steps.map(x => (
                    <li key={x.code}>
                      <button type="button" className={`step ${x.done ? 'is-done' : ''}`} aria-current={x.code === step.code ? 'step' : undefined} onClick={() => setParams({ step: x.code })}>
                        <span className="step-no" aria-hidden="true">{x.done ? '✓' : x.number}</span>
                        <span><span className="step-title">{x.title}</span>{x.detail && <span className="step-detail">{x.detail}</span>}</span>
                        <span className="sr-only">{x.done ? '(done)' : '(to do)'}</span>
                      </button>
                    </li>
                  ))}
                </ol>
              </nav>
              <section className="card section wizard-panel" aria-labelledby="step-h">
                <h2 id="step-h">Step {step.number}: {step.title}</h2>
                {step.done && step.completedUtc && <p className="small muted">Completed {formatDateTime(step.completedUtc)}</p>}
                <StepPanel code={step.code} status={s} onDone={refresh} />
              </section>
              <GoLive status={s} checks={checks} onPublished={refresh} />
            </div>
          );
        }}
      </Async>
    </>
  );
}

function StepPanel({ code, status, onDone }: { code: string; status: SetupStatus; onDone: () => void }) {
  switch (code) {
    case 'tenant': return <p>The organisation <strong>{status.tenantName}</strong> exists with its first site. Status: <StatusChip status={status.tenantStatus} />.</p>;
    case 'tier': return <TierStep current={status.tier} onDone={onDone} />;
    case 'identity': return <IdentityStep onDone={onDone} />;
    case 'specialties': return <SpecialtiesStep onDone={onDone} />;
    case 'overlays': return <OverlaysStep onDone={onDone} />;
    case 'packs': return <PacksStep onDone={onDone} />;
    case 'governance': return <GovernanceStep onDone={onDone} />;
    case 'training': return <TrainingStep onDone={onDone} />;
    default: return <Empty />;
  }
}

function Saved({ ok }: { ok: string | null }) {
  return ok ? <p role="status" className="saved">✓ {ok}</p> : null;
}

function TierStep({ current, onDone }: { current: string | null; onDone: () => void }) {
  const [tier, setTier] = useState(current ?? 'Standard');
  const [ok, setOk] = useState<string | null>(null);
  const a = useAction();
  return (
    <form onSubmit={e => { e.preventDefault(); void a.run(async () => { await api.post('/api/setup/tier', { tier }); setOk('Tier saved'); onDone(); }); }}>
      <fieldset className="radio-group">
        <legend>Service tier</legend>
        {['Essential', 'Standard', 'Enterprise'].map(x => (
          <label key={x} className="radio"><input type="radio" name="tier" value={x} checked={tier === x} onChange={() => setTier(x)} /> {x}</label>
        ))}
      </fieldset>
      <button className="btn btn-primary" disabled={a.busy}>Save tier</button>
      <Saved ok={ok} /><InlineError error={a.error} />
    </form>
  );
}

function IdentityStep({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState('sandbox-access-codes');
  const [issuer, setIssuer] = useState('');
  const [clientId, setClientId] = useState('');
  const [ok, setOk] = useState<string | null>(null);
  const a = useAction();
  return (
    <form onSubmit={e => { e.preventDefault(); void a.run(async () => { await api.post('/api/setup/identity', { mode, issuer: issuer || null, clientId: clientId || null }); setOk('Identity connected'); onDone(); }); }}>
      <fieldset className="radio-group">
        <legend>How staff sign in</legend>
        <label className="radio"><input type="radio" name="mode" checked={mode === 'sandbox-access-codes'} onChange={() => setMode('sandbox-access-codes')} /> Sandbox access codes (this demo)</label>
        <label className="radio"><input type="radio" name="mode" checked={mode === 'oidc'} onChange={() => setMode('oidc')} /> Hospital identity provider (OpenID Connect)</label>
      </fieldset>
      {mode === 'oidc' && (
        <>
          <div className="field"><label htmlFor="iss">Issuer address (https)</label><input id="iss" type="url" value={issuer} onChange={e => setIssuer(e.target.value)} placeholder="https://login.example.org" /></div>
          <div className="field"><label htmlFor="cid">Client id</label><input id="cid" value={clientId} onChange={e => setClientId(e.target.value)} /></div>
          <p className="hint">Single sign-on is described in the product design; the sandbox records the choice only.</p>
        </>
      )}
      <button className="btn btn-primary" disabled={a.busy}>Connect identity</button>
      <Saved ok={ok} /><InlineError error={a.error} />
    </form>
  );
}

function SpecialtiesStep({ onDone }: { onDone: () => void }) {
  const depts = useApi<DepartmentRow[]>('/api/departments');
  const catalogue = useApi<{ specialtyCode: string; name: string }[]>('/api/specialties');
  const specialties: [string, string][] = catalogue.data?.length ? catalogue.data.map(s => [s.specialtyCode, s.name]) : SPECIALTIES;
  const [chosen, setChosen] = useState<string[]>([]);
  const [langs, setLangs] = useState<string[]>(['en']);
  const [ok, setOk] = useState<string | null>(null);
  const a = useAction();
  useEffect(() => { if (depts.data) setChosen(Array.from(new Set(depts.data.map(d => d.specialtyCode)))); }, [depts.data]);
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter(x => x !== v) : [...list, v]);
  return (
    <form onSubmit={e => { e.preventDefault(); void a.run(async () => { await api.post('/api/setup/specialties', { specialties: chosen, languages: langs }); setOk(`${chosen.length} specialties saved; a department is created for each`); depts.reload(); onDone(); }); }}>
      <fieldset className="check-grid">
        <legend>Specialties (a department is created for each)</legend>
        {specialties.map(([code, name]) => (
          <label key={code} className="check"><input type="checkbox" checked={chosen.includes(code)} onChange={() => setChosen(c => toggle(c, code))} /> {name}</label>
        ))}
      </fieldset>
      <fieldset className="check-grid">
        <legend>Languages offered in the language switch (locale.enabledLanguages)</legend>
        {Object.entries(LANGUAGES).map(([code, l]) => (
          <label key={code} className="check"><input type="checkbox" checked={langs.includes(code)} onChange={() => setLangs(c => toggle(c, code))} /> {l.name} <span lang={code}>({l.nativeName})</span></label>
        ))}
      </fieldset>
      <p className="hint">Knowledge packs exist for Emergency medicine, Cardiology, Paediatrics, Internal medicine and Intensive care. Other specialties fail the go-live check until a pack is installed.</p>
      <button className="btn btn-primary" disabled={a.busy || chosen.length === 0 || langs.length === 0}>Save specialties and languages</button>
      <Saved ok={ok} /><InlineError error={a.error} />
    </form>
  );
}

function OverlaysStep({ onDone }: { onDone: () => void }) {
  const current = useApi<FormularyItem[]>('/api/setup/overlays/formulary');
  const [content, setContent] = useState<{ name: string; base64: string } | null>(null);
  const [preview, setPreview] = useState<FormularyPreview | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [phone, setPhone] = useState('');
  const [phoneOk, setPhoneOk] = useState<string | null>(null);
  const a = useAction();
  const p = useAction();

  const load = (name: string, base64: string) => {
    setContent({ name, base64 });
    setSaved(null);
    setPreview(null);
    void a.run(async () => setPreview(await api.post<FormularyPreview>('/api/setup/overlays/formulary/preview', { contentBase64: base64 })));
  };

  return (
    <>
      <h3>Local formulary</h3>
      <p>Upload a CSV with the columns <code>genericName, brandName, form, restricted</code>. Limits: 1 MB, 5,000 rows, UTF-8. A cell that starts with =, +, - or @ is refused. A diff is shown before anything is saved.</p>
      <p className="small muted">Current formulary: {current.data ? `${current.data.length} active lines` : '…'}</p>
      <div className="button-row">
        <label className="btn file-button">
          Choose a CSV file
          <input type="file" accept=".csv,text/csv" className="sr-only" onChange={async e => { const f = e.target.files?.[0]; if (f) load(f.name, await fileToBase64(f)); e.target.value = ''; }} />
        </label>
        <button type="button" className="btn" onClick={() => load('formulary-sample.csv', textToBase64(sampleCsv))}>Use the sample file</button>
        <button type="button" className="btn btn-quiet" onClick={() => load('formulary-sample-edited.csv', textToBase64(editedSample(sampleCsv)))}>Use an edited copy</button>
      </div>
      <InlineError error={a.error} />
      {preview && content && (
        <div className="diff" data-testid="formulary-diff">
          <p><strong>{content.name}</strong>: {preview.lines} lines · <Chip tone="good">{preview.added.length} added</Chip> <Chip tone="warn">{preview.changed.length} changed</Chip> <Chip tone="bad">{preview.removed.length} removed</Chip> <Chip>{preview.unchanged} unchanged</Chip></p>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th scope="col">Change</th><th scope="col">Generic name</th><th scope="col">Brand (fictional)</th><th scope="col">Form</th><th scope="col">Restricted</th></tr></thead>
              <tbody>
                {preview.added.map(x => <tr key={'a' + x.genericName + x.brandName + x.form} className="row-added"><td>Added</td><td>{x.genericName}</td><td>{x.brandName}</td><td>{x.form}</td><td>{x.restricted ? 'yes' : 'no'}</td></tr>)}
                {preview.changed.map(x => <tr key={'c' + x.after.genericName + x.after.brandName + x.after.form} className="row-changed"><td>Changed</td><td>{x.after.genericName}</td><td>{x.after.brandName}</td><td>{x.after.form}</td><td>{x.before.restricted ? 'yes' : 'no'} → {x.after.restricted ? 'yes' : 'no'}</td></tr>)}
                {preview.removed.map(x => <tr key={'r' + x.genericName + x.brandName + x.form} className="row-removed"><td>Removed</td><td>{x.genericName}</td><td>{x.brandName}</td><td>{x.form}</td><td>{x.restricted ? 'yes' : 'no'}</td></tr>)}
              </tbody>
            </table>
          </div>
          <button type="button" className="btn btn-primary" disabled={a.busy} onClick={() => void a.run(async () => {
            const r = await api.post<FormularyPreview>('/api/setup/overlays/formulary', { contentBase64: content.base64 });
            setSaved(`Formulary saved: ${r.added.length} added, ${r.changed.length} changed, ${r.removed.length} removed`);
            setPreview(null);
            current.reload();
            onDone();
          })}>Save this formulary</button>
        </div>
      )}
      <Saved ok={saved} />
      <h3>On-call contact</h3>
      <form onSubmit={e => { e.preventDefault(); void p.run(async () => { await api.post('/api/setup/overlays/contacts', { onCallPhone: phone }); setPhoneOk('On-call number saved at the Site layer (escalation.onCallPhone)'); onDone(); }); }}>
        <div className="field">
          <label htmlFor="phone">On-call phone number for the main site</label>
          <input id="phone" type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="+00 1234 5000" />
          <p className="hint">Use a fictional number in the sandbox.</p>
        </div>
        <button className="btn btn-primary" disabled={p.busy || !phone.trim()}>Save contact</button>
        <Saved ok={phoneOk} /><InlineError error={p.error} />
      </form>
    </>
  );
}

function PacksStep({ onDone }: { onDone: () => void }) {
  const state = useApi<CatalogueRow[]>('/api/setup/packs');
  const [result, setResult] = useState<string | null>(null);
  const a = useAction();
  return (
    <>
      <p>Signed knowledge packs from the catalogue. Each install checks the file's SHA-256 and the publisher's ECDSA P-256 signature before importing. A higher version of an installed pack brings a guideline update.</p>
      <Async state={state} empty={d => d.length === 0}>
        {rows => (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th scope="col">Pack</th><th scope="col">Version</th><th scope="col">Content</th><th scope="col">Source and licence</th><th scope="col">Installed</th><th scope="col"><span className="sr-only">Action</span></th></tr></thead>
              <tbody>
                {rows.map(r => {
                  const installed = r.installedVersion === r.version;
                  const newer = r.installedVersion !== null && compareVersions(r.version, r.installedVersion) > 0;
                  const older = r.installedVersion !== null && compareVersions(r.version, r.installedVersion) < 0;
                  return (
                    <tr key={r.packId}>
                      <th scope="row">{r.title ?? r.packCode}<br /><span className="small muted">{r.specialtyCode} {r.isSandbox && <Chip tone="warn">Not clinically reviewed</Chip>}</span></th>
                      <td>{r.version}</td>
                      <td className="small">{r.cardCount} cards · {r.pathwayCount} pathways<br /><span className="muted">SHA-256 <code>{r.sha256.slice(0, 12)}…</code></span></td>
                      <td className="small">{r.sourceName ?? r.sourceCode}{r.licenceNote && <><br /><span className="muted">{r.licenceNote}</span></>}</td>
                      <td>{r.installedVersion ?? '—'}</td>
                      <td>
                        {installed ? <Chip tone="good">Installed</Chip> : older ? <Chip>Superseded</Chip> : (
                          <button type="button" className="btn btn-small" disabled={a.busy} onClick={() => void a.run(async () => {
                            const res = await api.post<{ packCode: string; version: string; cardsAdded: number; pathwaysAdded: number; versionsAdded: number; previousVersion: string | null }>(`/api/setup/packs/${r.packId}/install`);
                            setResult(`${res.packCode} ${res.version} verified and installed: ${res.cardsAdded} cards, ${res.pathwaysAdded} pathways, ${res.versionsAdded} new pathway versions${res.previousVersion ? ` (upgraded from ${res.previousVersion})` : ''}.`);
                            state.reload();
                            onDone();
                          })}>{newer ? `Upgrade to ${r.version}` : 'Install'}</button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Async>
      <Saved ok={result} /><InlineError error={a.error} />
    </>
  );
}

function GovernanceStep({ onDone }: { onDone: () => void }) {
  const [approvals, setApprovals] = useState(2);
  const [months, setMonths] = useState(12);
  const [ok, setOk] = useState<string | null>(null);
  const a = useAction();
  return (
    <form onSubmit={e => { e.preventDefault(); void a.run(async () => { await api.post('/api/setup/governance', { requiredApprovals: approvals, reviewCycleMonths: months }); setOk('Governance saved'); onDone(); }); }}>
      <div className="field"><label htmlFor="appr">Approvals required for a change (1 to 5)</label><input id="appr" type="number" min={1} max={5} value={approvals} onChange={e => setApprovals(Number(e.target.value))} /></div>
      <div className="field"><label htmlFor="months">Review cycle in months (1 to 60)</label><input id="months" type="number" min={1} max={60} value={months} onChange={e => setMonths(Number(e.target.value))} /></div>
      <p className="hint">A looser change always needs one approval more than this rule. The go-live check expects at least two.</p>
      <button className="btn btn-primary" disabled={a.busy}>Save governance</button>
      <Saved ok={ok} /><InlineError error={a.error} />
    </form>
  );
}

function TrainingStep({ onDone }: { onDone: () => void }) {
  const [done, setDone] = useState(true);
  const [ok, setOk] = useState<string | null>(null);
  const a = useAction();
  return (
    <form onSubmit={e => { e.preventDefault(); void a.run(async () => { await api.post('/api/setup/training', { completed: done }); setOk(done ? 'Training recorded' : 'Training cleared'); onDone(); }); }}>
      <p>Staff take the guided tour in this sandbox. A training academy is part of the product roadmap.</p>
      <label className="check"><input type="checkbox" checked={done} onChange={e => setDone(e.target.checked)} /> The guided tour is done and staff training is planned</label>
      <button className="btn btn-primary" disabled={a.busy}>Save training</button>
      <Saved ok={ok} /><InlineError error={a.error} />
    </form>
  );
}

function GoLive({ status, checks, onPublished }: { status: SetupStatus; checks: ApiState<GoLiveCheck[]>; onPublished: () => void }) {
  const a = useAction();
  const { lang } = useI18n();
  const all = checks.data?.every(c => c.passed) ?? false;
  return (
    <section className="card section golive" aria-labelledby="golive-h" data-tour="setup-checks">
      <h2 id="golive-h">Go-live checks</h2>
      <Async state={checks}>
        {list => (
          <ul className="checks">
            {list.map(c => (
              <li key={c.code} className={c.passed ? 'check-pass' : 'check-fail'}>
                <span aria-hidden="true">{c.passed ? '✓' : '○'}</span> <strong>{c.title}</strong> <span className="small muted">{c.detail}</span>
                <span className="sr-only">{c.passed ? 'passed' : 'not passed'}</span>
              </li>
            ))}
          </ul>
        )}
      </Async>
      {status.tenantStatus === 'Live' ? (
        <Notice tone="good" title="Live">
          {status.tenantName} is live{status.minutesTaken ? `. Configured in ${status.minutesTaken} minute${status.minutesTaken === 1 ? '' : 's'} in this session` : ''}
          {status.completedUtc ? ` (completed ${formatDateTime(status.completedUtc, lang)}).` : '.'}
        </Notice>
      ) : (
        <button type="button" className="btn btn-primary btn-large" disabled={a.busy || !all} onClick={() => void a.run(async () => { await api.post('/api/setup/publish'); onPublished(); })}>
          Publish: go live
        </button>
      )}
      {!all && status.tenantStatus !== 'Live' && <p className="hint">Every check must pass before publishing.</p>}
      <InlineError error={a.error} />
    </section>
  );
}

