import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../api/client';
import type { DepartmentHome, OfflinePackResponse, PathwayListItem } from '../api/types';
import { Async, Chip, Empty, IllustrativeChip, InlineError, Notice, PageHeader } from '../components/ui';
import { useI18n } from '../i18n';
import { formatDate, formatDateTime } from '../lib/format';
import { isStale, getPack, savePack, verifyPack, type OfflinePackContent, type StoredPack } from '../lib/offline';
import { isApprover, isAuthor, isPatientOnly } from '../lib/roles';
import { useAction, useApi } from '../lib/useApi';
import { useSession } from '../state/session';
import { PatientHome } from './Patient';

export function HomePage() {
  const { roles } = useSession();
  return isPatientOnly(roles) ? <PatientHome /> : <DepartmentHomePage />;
}

function DepartmentHomePage() {
  const { departmentId, me } = useSession();
  const state = useApi<DepartmentHome>(departmentId ? `/api/departments/${departmentId}/home` : null);
  if (!departmentId) {
    return (
      <>
        <PageHeader title={me?.tenant?.name ?? 'Home'} />
        <Empty>
          This workspace has no departments yet. A superadmin creates them in the setup wizard (step 4).{' '}
          <Link to="/setup">Open setup</Link>
        </Empty>
      </>
    );
  }
  return <Async state={state}>{home => <HomeTiles home={home} reload={state.reload} />}</Async>;
}

function HomeTiles({ home, reload }: { home: DepartmentHome; reload: () => void }) {
  const { t } = useI18n();
  const { roles } = useSession();
  const tiles: Record<string, React.ReactNode> = {
    search: <SearchTile key="search" />,
    pathways: <PathwaysTile key="pathways" pathways={home.pathways} />,
    updates: <UpdatesTile key="updates" home={home} roles={roles} />,
    tools: (
      <section key="tools" className="tile card" aria-labelledby="tile-tools">
        <h2 id="tile-tools">{t('nav.tools')}</h2>
        {home.calculators.length === 0 ? <p className="muted">{t('home.noCalculators')}</p> : (
          <ul className="link-list">
            {home.calculators.map(c => <li key={c.code}><Link to={`/tools#${c.code}`}>{c.name}</Link></li>)}
          </ul>
        )}
      </section>
    ),
    contacts: (
      <section key="contacts" className="tile card" aria-labelledby="tile-contacts">
        <h2 id="tile-contacts">{t('home.onCall')}</h2>
        <p className="big-number"><a href={`tel:${home.onCallPhone}`} dir="ltr">{home.onCallPhone}</a></p>
        <p className="muted small">{t('home.onCallNote')}</p>
      </section>
    )
  };
  return (
    <>
      <PageHeader
        title={home.department.name}
        lead={<>{home.department.name === home.department.specialtyName ? t('home.departmentHome') : `${home.department.specialtyName} · ${t('home.departmentHome')}`} · {t('home.layoutNote')} <IllustrativeChip /></>}
      />
      <div className="tiles" data-tour="home-tiles">
        {home.layout.filter(k => tiles[k]).map(k => tiles[k])}
      </div>
      {home.recent.length > 0 && (
        <section className="card section" aria-labelledby="recent">
          <h2 id="recent">{t('home.recent')}</h2>
          <PathwayLinks pathways={home.recent} />
        </section>
      )}
      <OfflinePackCard home={home} onExported={reload} />
    </>
  );
}

function SearchTile() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  return (
    <section className="tile card tile-search" aria-labelledby="tile-search">
      <h2 id="tile-search">{t('search.title')}</h2>
      <form role="search" onSubmit={e => { e.preventDefault(); if (q.trim()) navigate(`/search?q=${encodeURIComponent(q.trim())}`); }}>
        <label htmlFor="home-q" className="sr-only">{t('search.label')}</label>
        <div className="input-with-button">
          <input id="home-q" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={t('search.placeholder')} />
          <button type="submit" className="btn btn-primary">{t('search.button')}</button>
        </div>
      </form>
    </section>
  );
}

function PathwaysTile({ pathways }: { pathways: PathwayListItem[] }) {
  const { t } = useI18n();
  return (
    <section className="tile card tile-wide" aria-labelledby="tile-pathways">
      <h2 id="tile-pathways">{t('pathways.title')}</h2>
      {pathways.length === 0 ? <p className="muted">{t('home.noPathways')}</p> : <PathwayLinks pathways={pathways} />}
    </section>
  );
}

export function PathwayLinks({ pathways, to }: { pathways: PathwayListItem[]; to?: (p: PathwayListItem) => string }) {
  const { t } = useI18n();
  return (
    <ul className="pathway-list">
      {pathways.map(p => (
        <li key={p.pathwayId}>
          <Link to={to ? to(p) : `/pathways/${p.pathwayId}`} className="pathway-link">
            <span className="pathway-title">{p.title}</span>
            <span className="pathway-meta">
              <code>{p.code}</code> · {t('common.version')} {p.versionNo}
              {p.isLocalVariation && <Chip tone="brand">{t('common.localVariation')}</Chip>}
              {p.hasGuidelineUpdate && <Chip tone="warn">{t('home.guidelineUpdate')}</Chip>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function UpdatesTile({ home, roles }: { home: DepartmentHome; roles: string[] }) {
  const { t } = useI18n();
  const items: React.ReactNode[] = [];
  if (isAuthor(roles) && home.guidelineUpdates > 0)
    items.push(<li key="u"><Link to="/updates">{t('home.guidelineUpdates', { n: home.guidelineUpdates })}</Link></li>);
  if (isApprover(roles) && home.approvalsWaiting > 0)
    items.push(<li key="a"><Link to="/approvals">{t('home.approvalsWaiting', { n: home.approvalsWaiting })}</Link></li>);
  return (
    <section className="tile card" aria-labelledby="tile-updates">
      <h2 id="tile-updates">{t('home.updates')}</h2>
      {items.length ? <ul className="link-list">{items}</ul> : <p className="muted">{t('home.nothing')}</p>}
    </section>
  );
}

function OfflinePackCard({ home, onExported }: { home: DepartmentHome; onExported: () => void }) {
  const { t, lang } = useI18n();
  const { context } = useSession();
  const [stored, setStored] = useState<StoredPack | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const { busy, error, setError, run } = useAction();
  const deptId = home.department.departmentId;

  useEffect(() => {
    getPack(deptId).then(p => setStored(p ?? null)).catch(() => setStored(null));
  }, [deptId]);

  const download = () => run(async () => {
    const pack = await api.post<OfflinePackResponse>(`/api/departments/${deptId}/offline-pack`);
    if (!(await verifyPack(pack.contentJson, pack.contentHash))) {
      setError(null);
      setResult(t('offline.mismatch'));
      return;
    }
    const record: StoredPack = {
      departmentId: deptId, workspaceCode: context?.workspaceCode ?? '', contentHash: pack.contentHash, createdUtc: pack.createdUtc,
      storedUtc: new Date().toISOString(), content: JSON.parse(pack.contentJson) as OfflinePackContent
    };
    await savePack(record);
    setStored(record);
    setResult(t('offline.verified', { hash: pack.contentHash.slice(0, 16) }));
    onExported();
  });

  return (
    <section className="card section" aria-labelledby="offline-h" data-tour="home-offline">
      <h2 id="offline-h">{t('offline.pack')}</h2>
      <p className="muted">
        {t('offline.packLead', { codes: home.offlinePathwayCodes.join(', ') || '—' })}
      </p>
      {home.lastExport && (
        <p className="small">
          Last export {formatDateTime(home.lastExport.createdUtc, lang)} · {home.lastExport.pathwayCount} pathways · SHA-256 <code className="hash">{home.lastExport.contentHash.slice(0, 16)}…</code>
        </p>
      )}
      {stored ? (
        <p className="small">
          <Chip tone="good">{t('offline.stored')}</Chip> {formatDate(stored.createdUtc, lang)} · <Link to="/offline">{t('offline.open')}</Link>
        </p>
      ) : <p className="small muted">{t('offline.notStored')}</p>}
      {stored && isStale(stored.createdUtc) && <Notice tone="warn">{t('offline.stale')}</Notice>}
      <button type="button" className="btn btn-primary" onClick={() => void download()} disabled={busy}>{t('offline.download')}</button>
      {result && <p role="status" className="small" data-testid="offline-result">{result}</p>}
      <InlineError error={error} />
    </section>
  );
}
