import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { api, qs } from '../api/client';
import type { ChangeView, CompareResponse, PathwayField, PathwayListItem, PathwayView, VersionDefinition, VersionListItem } from '../api/types';
import { Tabs } from '../components/Tabs';
import { Async, Chip, Empty, IllustrativeChip, InlineError, Notice, PageHeader, Padlock } from '../components/ui';
import { LANGUAGES, isLanguage, useI18n } from '../i18n';
import { formatDate, sectionLabel } from '../lib/format';
import { isAuthor, mayPreviewAsRole, PREVIEW_ROLES, roleLabel, Role } from '../lib/roles';
import { useAction, useApi } from '../lib/useApi';
import { useSession } from '../state/session';
import { PathwayLinks } from './Home';

export function PathwaysPage() {
  const { t } = useI18n();
  const { me, departmentId } = useSession();
  const state = useApi<PathwayListItem[]>('/api/pathways');
  const dept = me?.departments.find(d => d.departmentId === departmentId);
  const [specialty, setSpecialty] = useState<string>('');
  useEffect(() => setSpecialty(dept?.specialtyCode ?? ''), [dept?.specialtyCode]);
  const name = (code: string) => me?.departments.find(d => d.specialtyCode === code)?.specialtyName ?? code;
  return (
    <>
      <PageHeader title={t('pathways.title')} lead={<>Universal pathways from the installed packs, with this organisation's local variations. <IllustrativeChip /></>} />
      <Async state={state} empty={d => d.length === 0}>
        {list => {
          const specialties = Array.from(new Set(list.map(p => p.specialtyCode)));
          const shown = specialty ? list.filter(p => p.specialtyCode === specialty) : list;
          return (
            <>
              <div className="toolbar">
                <label htmlFor="pw-spec">Specialty</label>
                <select id="pw-spec" value={specialty} onChange={e => setSpecialty(e.target.value)}>
                  <option value="">All</option>
                  {specialties.map(s => <option key={s} value={s}>{name(s)}</option>)}
                </select>
              </div>
              {specialties.filter(s => !specialty || s === specialty).map(s => (
                <section key={s} className="card section" aria-labelledby={`sp-${s}`}>
                  <h2 id={`sp-${s}`}>{name(s)}</h2>
                  <PathwayLinks pathways={shown.filter(p => p.specialtyCode === s)} />
                </section>
              ))}
            </>
          );
        }}
      </Async>
    </>
  );
}

export function FieldList({ fields }: { fields: PathwayField[] }) {
  const { t } = useI18n();
  if (fields.length === 0) return <Empty>No fields in this section.</Empty>;
  return (
    <dl className="field-list">
      {fields.map(f => (
        <div key={f.path} className={`field-row ${f.isLocked ? 'is-locked' : ''}`}>
          <dt>
            {f.isLocked && <Padlock />} {f.label}
          </dt>
          <dd>
            <span className="field-value">{f.value ?? '—'}{f.unit ? ` ${f.unit}` : ''}</span>
            {f.isMachineTranslation && <Chip tone="info">{t('common.machineDraft')}</Chip>}
            {f.clinicianSupplied && <Chip tone="neutral">Clinician supplied</Chip>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function SectionTabs({ view, idPrefix, tour }: { view: PathwayView; idPrefix: string; tour?: string }) {
  const { t } = useI18n();
  const [active, setActive] = useState(view.sections[0]?.section ?? '');
  useEffect(() => {
    if (!view.sections.some(s => s.section === active)) setActive(view.sections[0]?.section ?? '');
  }, [view, active]);
  if (view.sections.length === 0) return <Empty>This role receives no sections of this pathway.</Empty>;
  const current = view.sections.find(s => s.section === active) ?? view.sections[0];
  return (
    <Tabs
      tabs={view.sections.map(s => ({ id: s.section, label: sectionLabel(s.section) }))}
      active={current.section}
      onChange={setActive}
      label={t('pathway.sections')}
      idPrefix={idPrefix}
      tour={tour}
    >
      <FieldList fields={current.fields} />
    </Tabs>
  );
}

export function PathwayPage() {
  const { id = '' } = useParams();
  const { t, lang: uiLang } = useI18n();
  const { roles, context } = useSession();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'view';
  const asRole = params.get('asRole') ?? '';
  const langParam = params.get('lang');
  const lang = langParam && isLanguage(langParam) ? langParam : uiLang;
  const preview = mayPreviewAsRole(roles);
  const state = useApi<PathwayView>(`/api/pathways/${id}${qs({ asRole: preview ? asRole : '', lang })}`);
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v); else next.delete(k);
    setParams(next, { replace: true });
  };

  return (
    <Async state={state}>
      {view => {
        const tabs = [
          { id: 'view', label: t('pathway.view') },
          ...(preview ? [{ id: 'roles', label: t('pathway.roles') }] : []),
          ...(view.isLocalVariation ? [{ id: 'compare', label: t('pathway.compare') }] : []),
          { id: 'history', label: t('pathway.history') }
        ];
        const active = tabs.some(x => x.id === tab) ? tab : 'view';
        return (
          <>
            <div data-tour="pathway-header">
              <PageHeader
                title={view.title}
                lead={
                  <span className="chips">
                    <IllustrativeChip />
                    {view.isLocalVariation && <Chip tone="brand">{t('common.localVariation')}</Chip>}
                    <Chip>{view.code}</Chip>
                    <Chip>{t('common.version')} {view.versionNo}</Chip>
                    <span className="small muted">Effective {formatDate(view.effectiveFrom, uiLang)} · {t('common.source')}: {view.sourceReference ?? '—'}</span>
                  </span>
                }
                actions={
                  <>
                    {isAuthor(roles) && <Link className="btn" to={`/builder/${view.universalPathwayId}`}>{t('pathway.adapt')}</Link>}
                    <Link className="btn btn-quiet" to={`/patient/${view.universalPathwayId}`}>{t('pathway.patientView')}</Link>
                  </>
                }
              />
            </div>
            <div className="toolbar">
              {(context?.languages.length ?? 0) > 1 && (
                <>
                  <label htmlFor="pw-lang">Content language</label>
                  <select id="pw-lang" value={lang} onChange={e => set('lang', e.target.value)}>
                    {context!.languages.filter(isLanguage).map(l => <option key={l} value={l}>{LANGUAGES[l].nativeName}</option>)}
                  </select>
                </>
              )}
              {preview && active === 'view' && (
                <>
                  <label htmlFor="pw-role">{t('pathway.previewAs')}</label>
                  <select id="pw-role" value={asRole} onChange={e => set('asRole', e.target.value)} data-testid="preview-role">
                    <option value="">{t('pathway.myView')}</option>
                    {PREVIEW_ROLES.map(r => <option key={r} value={r}>{roleLabel(r)}</option>)}
                  </select>
                </>
              )}
            </div>
            {view.isPreview && <Notice tone="info">Previewing as {view.viewedAsRoles.map(roleLabel).join(', ')}. The server decided these sections: {view.allowedSections.map(sectionLabel).join(', ') || 'none'}.</Notice>}
            <nav className="subnav" aria-label="Pathway views">
              {tabs.map(x => (
                <button key={x.id} type="button" className="subnav-item" aria-current={x.id === active ? 'page' : undefined} onClick={() => set('tab', x.id === 'view' ? '' : x.id)}>
                  {x.label}
                </button>
              ))}
            </nav>
            {active === 'view' && (
              <section aria-label={t('pathway.sections')}>
                <p className="small muted">Sections for {view.viewedAsRoles.map(roleLabel).join(', ')}: {view.allowedSections.map(sectionLabel).join(', ')}</p>
                <SectionTabs view={view} idPrefix="pw" tour="pathway-tabs" />
              </section>
            )}
            {active === 'roles' && <RoleViews id={id} lang={lang} />}
            {active === 'compare' && <CompareView id={id} />}
            {active === 'history' && <History view={view} />}
          </>
        );
      }}
    </Async>
  );
}

function RoleColumn({ id, lang, role, onRole, label }: { id: string; lang: string; role: string; onRole: (r: string) => void; label: string }) {
  const state = useApi<PathwayView>(`/api/pathways/${id}${qs({ asRole: role, lang })}`);
  const all = state.data?.sections.flatMap(s => s.fields.map(f => ({ ...f, section: s.section }))) ?? [];
  return (
    <div className="card role-column">
      <label htmlFor={`rc-${label}`}>{label}</label>
      <select id={`rc-${label}`} value={role} onChange={e => onRole(e.target.value)}>
        {PREVIEW_ROLES.map(r => <option key={r} value={r}>{roleLabel(r)}</option>)}
      </select>
      <Async state={state}>
        {v => (
          <>
            <p className="small muted">Sections: {v.allowedSections.map(sectionLabel).join(', ') || 'none'}</p>
            {v.sections.map(s => (
              <section key={s.section} aria-label={sectionLabel(s.section)}>
                <h3>{sectionLabel(s.section)}</h3>
                <FieldList fields={all.filter(f => f.section === s.section)} />
              </section>
            ))}
          </>
        )}
      </Async>
    </div>
  );
}

function RoleViews({ id, lang }: { id: string; lang: string }) {
  const [a, setA] = useState<string>(Role.Clinician);
  const [b, setB] = useState<string>(Role.Patient);
  return (
    <>
      <p className="muted">The same pathway for two roles side by side. The server decides what each role receives; a patient never receives dose, administration or interactions sections.</p>
      <div className="two-columns">
        <RoleColumn id={id} lang={lang} role={a} onRole={setA} label="Left role" />
        <RoleColumn id={id} lang={lang} role={b} onRole={setB} label="Right role" />
      </div>
    </>
  );
}

function CompareView({ id }: { id: string }) {
  const state = useApi<CompareResponse>(`/api/pathways/${id}/compare`);
  return (
    <Async state={state}>
      {c => (
        <section className="card section" aria-labelledby="cmp">
          <h2 id="cmp">Local variation compared with universal</h2>
          <p className="muted small">Local version {c.localVersionNo}, based on universal version {c.basedOnUniversalVersion ?? '—'}; latest universal version {c.universalVersionNo ?? '—'}. {c.fields.filter(f => f.differs).length} fields differ.</p>
          <div className="table-wrap">
            <table className="table">
              <caption className="sr-only">Fields of the local and universal versions</caption>
              <thead><tr><th scope="col">Field</th><th scope="col">Section</th><th scope="col">Universal</th><th scope="col">Local</th></tr></thead>
              <tbody>
                {c.fields.map(f => (
                  <tr key={f.path} className={f.differs ? 'row-differs' : ''}>
                    <th scope="row">{f.isLocked && <Padlock />} {f.label}{f.differs && <span className="sr-only"> (differs)</span>}</th>
                    <td>{sectionLabel(f.section)}</td>
                    <td>{f.universalValue ?? '—'}{f.unit ? ` ${f.unit}` : ''}</td>
                    <td>{f.differs ? <mark>{f.localValue ?? '—'}{f.unit ? ` ${f.unit}` : ''}</mark> : <>{f.localValue ?? '—'}{f.unit ? ` ${f.unit}` : ''}</>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </Async>
  );
}

function History({ view }: { view: PathwayView }) {
  const { lang } = useI18n();
  const { roles } = useSession();
  const navigate = useNavigate();
  const state = useApi<VersionListItem[]>(`/api/pathways/${view.pathwayId}/versions`);
  const [open, setOpen] = useState<number | null>(null);
  const version = useApi<VersionDefinition>(open !== null ? `/api/pathways/${view.pathwayId}/versions/${open}` : null);
  const [rationale, setRationale] = useState('');
  const restore = useAction();
  const sections = useMemo(() => {
    const fields = version.data?.definition.fields ?? [];
    return Array.from(new Set(fields.map(f => f.section))).map(s => ({ section: s, fields: fields.filter(f => f.section === s) }));
  }, [version.data]);

  return (
    <div className="two-columns history">
      <section className="card section" aria-labelledby="versions">
        <h2 id="versions">{view.isLocalVariation ? 'Local versions' : 'Universal versions'}</h2>
        <Async state={state} empty={d => d.length === 0}>
          {list => (
            <ul className="version-list">
              {list.map(v => (
                <li key={v.versionNo}>
                  <button type="button" className={`version ${open === v.versionNo ? 'is-open' : ''}`} onClick={() => setOpen(v.versionNo)} aria-pressed={open === v.versionNo}>
                    <strong>Version {v.versionNo}</strong> {v.isCurrent && <Chip tone="good">Current</Chip>}
                    <span className="small muted">Effective {formatDate(v.effectiveFrom, lang)} · published by {v.publishedBy}{v.packVersion ? ` · pack ${v.packVersion}` : ''}{v.baseUniversalVersion ? ` · based on universal v${v.baseUniversalVersion}` : ''}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Async>
      </section>
      <section className="card section" aria-labelledby="version-detail">
        <h2 id="version-detail">{open === null ? 'Open a version' : `Version ${open}`}</h2>
        {open === null ? <p className="muted">Choose a version to read it. A local variation's older version can be restored: that creates a new change request, so nothing changes until it is approved.</p> : (
          <Async state={version}>
            {v => (
              <>
                {sections.map(s => (
                  <div key={s.section}>
                    <h3>{sectionLabel(s.section)}</h3>
                    <FieldList fields={s.fields} />
                  </div>
                ))}
                {view.isLocalVariation && !v.isCurrent && isAuthor(roles) && (
                  <form className="restore" onSubmit={e => {
                    e.preventDefault();
                    void restore.run(async () => {
                      const cr = await api.post<ChangeView>(`/api/pathways/${view.pathwayId}/versions/${v.versionNo}/restore`, { rationale: rationale || null });
                      navigate(`/approvals/${cr.changeRequestId}`);
                    });
                  }}>
                    <label htmlFor="restore-why">Rationale (needed if restoring loosens the pathway, at least 20 characters)</label>
                    <textarea id="restore-why" rows={2} value={rationale} onChange={e => setRationale(e.target.value)} />
                    <button type="submit" className="btn btn-primary" disabled={restore.busy}>Restore version {v.versionNo}</button>
                    <InlineError error={restore.error} />
                  </form>
                )}
              </>
            )}
          </Async>
        )}
      </section>
    </div>
  );
}
