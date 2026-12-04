import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, qs } from '../api/client';
import type { ChangeView, ClassifyResponse, DefinitionResponse, FieldValue, FormularyItem, PathwayField, PathwayListItem, PathwayView, UpdateItem } from '../api/types';
import { Async, ClassChip, Chip, IllustrativeChip, InlineError, Notice, PageHeader, Padlock } from '../components/ui';
import { useI18n } from '../i18n';
import { changeClassName, sectionLabel } from '../lib/format';
import { PREVIEW_ROLES, roleLabel, Role } from '../lib/roles';
import { toApiError, useAction, useApi } from '../lib/useApi';
import { FieldList } from './Pathways';
import { PathwayLinks } from './Home';
import { ApiError } from '../api/client';

export function BuilderListPage() {
  const state = useApi<PathwayListItem[]>('/api/pathways');
  const updates = useApi<UpdateItem[]>('/api/updates');
  return (
    <>
      <PageHeader title="Pathway builder" lead={<>Choose a pathway from the library to adapt it locally. Locked fields cannot change. <IllustrativeChip /></>} />
      {(updates.data?.length ?? 0) > 0 && (
        <Notice tone="warn" title={`${updates.data!.length} guideline update${updates.data!.length === 1 ? '' : 's'} to review`}>
          <Link to="/updates">Review guideline updates</Link>
        </Notice>
      )}
      <Async state={state} empty={d => d.length === 0}>
        {list => {
          const specialties = Array.from(new Set(list.map(p => p.specialtyCode)));
          return specialties.map(s => (
            <section key={s} className="card section" aria-labelledby={`b-${s}`}>
              <h2 id={`b-${s}`}>{s}</h2>
              <PathwayLinks pathways={list.filter(p => p.specialtyCode === s)} to={p => `/builder/${p.universalPathwayId}`} />
            </section>
          ));
        }}
      </Async>
    </>
  );
}

export function isNumeric(value: string): boolean {
  return /^-?\d+(\.\d+)?$/.test(value.trim());
}

export function BuilderPage() {
  const { id = '' } = useParams();
  const state = useApi<DefinitionResponse>(`/api/pathways/${id}/definition`);
  return <Async state={state}>{d => <BuilderForm def={d} routeId={id} />}</Async>;
}

function BuilderForm({ def, routeId }: { def: DefinitionResponse; routeId: string }) {
  const navigate = useNavigate();
  const { t } = useI18n();
  const formulary = useApi<FormularyItem[]>('/api/setup/overlays/formulary');
  const updates = useApi<UpdateItem[]>('/api/updates');
  const original = useMemo(() => Object.fromEntries(def.definition.fields.map(f => [f.path, f.value ?? ''])), [def]);
  const [values, setValues] = useState<Record<string, string>>(original);
  const [title, setTitle] = useState(`Local adaptation of ${def.definition.code}`);
  const [rationale, setRationale] = useState('');
  const [classification, setClassification] = useState<ClassifyResponse | null>(null);
  const [classifyError, setClassifyError] = useState<ApiError | null>(null);
  const [previewRole, setPreviewRole] = useState<string>(Role.Nurse);
  const submit = useAction();

  const changes: FieldValue[] = useMemo(
    () => def.definition.fields.filter(f => !f.isLocked && (values[f.path] ?? '') !== (original[f.path] ?? '')).map(f => ({ path: f.path, value: values[f.path] })),
    [values, original, def]
  );
  const invalid = def.definition.fields.filter(f => f.kind === 'Threshold' && !f.isLocked && !isNumeric(values[f.path] ?? ''));

  // Classify as you type (debounced).
  useEffect(() => {
    if (changes.length === 0 || invalid.length > 0) { setClassification(null); return; }
    const timer = window.setTimeout(() => {
      api.post<ClassifyResponse>('/api/changes/classify', { pathwayId: def.pathwayId, changes })
        .then(r => { setClassification(r); setClassifyError(null); })
        .catch(e => setClassifyError(toApiError(e)));
    }, 350);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(changes), invalid.length, def.pathwayId]);

  const preview = useApi<PathwayView>(`/api/pathways/${routeId}${qs({ asRole: previewRole })}`);
  const proposedFields: PathwayField[] = def.definition.fields.map(f => ({ ...f, value: values[f.path] ?? f.value }));
  const previewFields = proposedFields.filter(f => preview.data?.allowedSections.includes(f.section));
  const sections = Array.from(new Set(def.definition.fields.map(f => f.section)));
  const drugs = Array.from(new Set((formulary.data ?? []).map(d => d.genericName)));
  const needsRationale = classification?.needsRationale ?? false;
  const min = classification?.minimumRationaleLength ?? 20;
  const pathwayUpdates = (updates.data ?? []).filter(u => u.universalPathwayId === def.universalPathwayId);

  const save = (asDraft: boolean) => submit.run(async () => {
    const cr = await api.post<ChangeView>('/api/changes', { pathwayId: def.pathwayId, changes, rationale: rationale.trim() || null, title, submit: !asDraft });
    navigate(`/approvals/${cr.changeRequestId}`);
  });

  return (
    <>
      <PageHeader
        title={<>Adapt: {def.definition.title}</>}
        lead={<span className="chips"><IllustrativeChip /><Chip>{def.definition.code}</Chip><Chip>{t('common.version')} {def.versionNo}</Chip>{def.isLocalVariation && <Chip tone="brand">{t('common.localVariation')}</Chip>}</span>}
        actions={<Link to={`/pathways/${routeId}`} className="btn btn-quiet">Open pathway</Link>}
      />
      {pathwayUpdates.length > 0 && <Notice tone="warn" title="1 guideline update to review">A newer universal version of this pathway exists. <Link to="/updates">Review the update</Link> before adapting further.</Notice>}
      <div className="builder">
        <form className="builder-form" onSubmit={e => { e.preventDefault(); void save(false); }} data-tour="builder-fields" aria-label="Pathway fields">
          {sections.map(s => (
            <fieldset key={s} className="card section">
              <legend>{sectionLabel(s)}</legend>
              {def.definition.fields.filter(f => f.section === s).map(f => (
                <BuilderField key={f.path} field={f} value={values[f.path] ?? ''} original={original[f.path] ?? ''} drugs={drugs}
                  onChange={v => setValues(prev => ({ ...prev, [f.path]: v }))} />
              ))}
            </fieldset>
          ))}
          <div className="card section">
            <div className="field">
              <label htmlFor="cr-title">Change title</label>
              <input id="cr-title" value={title} onChange={e => setTitle(e.target.value)} maxLength={300} />
            </div>
            {needsRationale && (
              <div className="field">
                <label htmlFor="cr-why">Rationale (required for a looser change, at least {min} characters)</label>
                <textarea id="cr-why" rows={3} value={rationale} onChange={e => setRationale(e.target.value)} aria-describedby="why-count" />
                <p id="why-count" className={`hint ${rationale.trim().length < min ? 'hint-warn' : ''}`}>{rationale.trim().length} / {min} characters</p>
              </div>
            )}
            <div className="button-row">
              <button type="submit" className="btn btn-primary" disabled={submit.busy || changes.length === 0 || invalid.length > 0}>Create and submit for approval</button>
              <button type="button" className="btn" disabled={submit.busy || changes.length === 0 || invalid.length > 0} onClick={() => void save(true)}>Save as draft</button>
              <button type="button" className="btn btn-quiet" disabled={changes.length === 0} onClick={() => setValues(original)}>Undo all edits</button>
            </div>
            <InlineError error={submit.error} />
          </div>
        </form>
        <aside className="builder-side">
          <section className="card section" aria-labelledby="classify-h" data-tour="builder-classify" aria-live="polite">
            <h2 id="classify-h">Classification</h2>
            {changes.length === 0 && <p className="muted">Edit an unlocked field to see whether the change is stricter, neutral or looser.</p>}
            {invalid.length > 0 && <p className="hint-warn">Thresholds must be numbers: {invalid.map(f => f.label).join(', ')}.</p>}
            <InlineError error={classifyError} />
            {classification && changes.length > 0 && (
              <div data-testid="classification">
                <p className="classification"><ClassChip value={classification.classification} /> <strong>{classification.requiredApprovals} approvals required</strong></p>
                {classification.needsRationale && <p className="hint-warn">Looser than the current pathway: a rationale of at least {classification.minimumRationaleLength} characters and one extra approval are needed.</p>}
                <ul className="change-list">
                  {classification.changes.map(c => (
                    <li key={c.path}><ClassChip value={changeClassName(c.class)} /> {c.label}: <del>{c.from ?? '—'}</del> → <ins>{c.to ?? '—'}</ins></li>
                  ))}
                </ul>
              </div>
            )}
          </section>
          <section className="card section" aria-labelledby="preview-h">
            <h2 id="preview-h">Preview as role</h2>
            <label htmlFor="preview-role" className="small">Role</label>
            <select id="preview-role" value={previewRole} onChange={e => setPreviewRole(e.target.value)}>
              {PREVIEW_ROLES.map(r => <option key={r} value={r}>{roleLabel(r)}</option>)}
            </select>
            <Async state={preview}>
              {v => (
                <>
                  <p className="small muted">The server gives this role: {v.allowedSections.map(sectionLabel).join(', ') || 'no sections'}. Shown with your edits.</p>
                  <FieldList fields={previewFields} />
                </>
              )}
            </Async>
          </section>
        </aside>
      </div>
    </>
  );
}

function BuilderField({ field, value, original, drugs, onChange }: { field: PathwayField; value: string; original: string; drugs: string[]; onChange: (v: string) => void }) {
  const id = `f-${field.path.replace(/\W/g, '-')}`;
  const changed = value !== original;
  if (field.isLocked) {
    return (
      <div className="field field-locked">
        <span className="label"><Padlock /> {field.label}</span>
        <p className="locked-value">{field.value}{field.unit ? ` ${field.unit}` : ''}</p>
        <p className="hint">Locked: set by the guideline, cannot be changed locally.</p>
      </div>
    );
  }
  const numericError = field.kind === 'Threshold' && !isNumeric(value);
  return (
    <div className={`field ${changed ? 'field-changed' : ''}`}>
      <label htmlFor={id}>{field.label}{field.unit ? ` (${field.unit})` : ''}{changed && <Chip tone="brand">Edited</Chip>}</label>
      {field.kind === 'Threshold' ? (
        <input id={id} inputMode="decimal" value={value} onChange={e => onChange(e.target.value)} aria-invalid={numericError} aria-describedby={`${id}-hint`} />
      ) : field.kind === 'Drug' ? (
        <>
          <input id={id} list={`${id}-list`} value={value} onChange={e => onChange(e.target.value)} aria-describedby={`${id}-hint`} />
          <datalist id={`${id}-list`}>{drugs.map(d => <option key={d} value={d} />)}</datalist>
        </>
      ) : (
        <textarea id={id} rows={2} value={value} onChange={e => onChange(e.target.value)} aria-describedby={`${id}-hint`} />
      )}
      <p id={`${id}-hint`} className={`hint ${numericError ? 'hint-warn' : ''}`}>
        {numericError ? 'Enter a number.' : field.kind === 'Threshold' ? `Stricter when ${field.stricterWhen.toLowerCase()}. Was ${original} ${field.unit ?? ''}.`
          : field.kind === 'Drug' ? (drugs.length ? `Choose from the local formulary (${drugs.length} entries). Dose stays per local formulary.` : 'No local formulary uploaded yet.')
          : `Was: ${original || '—'}`}
      </p>
    </div>
  );
}
