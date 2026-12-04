import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Chip, IllustrativeChip, Notice, PageHeader, Padlock } from '../components/ui';
import { useI18n } from '../i18n';
import { formatDateTime, sectionLabel } from '../lib/format';
import { deletePack, isStale, listPacks, type OfflinePathway, type StoredPack } from '../lib/offline';
import { useSession } from '../state/session';
import { Calculator } from './Tools';

/**
 * Works without the network: everything comes from the packs stored in IndexedDB on this device.
 * The service worker serves the app shell, so this page opens in flight mode.
 */
export function OfflinePage() {
  const { t, lang } = useI18n();
  const { status } = useSession();
  const [packs, setPacks] = useState<StoredPack[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = () => listPacks().then(setPacks).catch(e => setError(String(e)));
  useEffect(() => { void load(); }, []);

  return (
    <>
      <PageHeader title={t('offline.title')} lead={t('offline.lead')} />
      {status === 'offline' && <Notice tone="warn" title={t('common.offline')}>{t('offline.noNetwork')}</Notice>}
      {error && <Notice tone="bad" title="Storage is not available">{error}</Notice>}
      <div data-tour="offline-list">
        {packs && packs.length === 0 && (
          <Notice tone="info" title={t('offline.none')}>
            {status === 'ready' ? <Link to="/">{t('offline.download')}</Link> : t('offline.noneOffline')}
          </Notice>
        )}
        {packs?.map(p => (
          <section key={p.departmentId} className="card section" aria-labelledby={`pk-${p.departmentId}`}>
            <h2 id={`pk-${p.departmentId}`}>{p.content.department.name}</h2>
            <p className="small muted">
              {t('offline.stored')} · {formatDateTime(p.storedUtc, lang)} · {p.workspaceCode} · SHA-256 <code>{p.contentHash.slice(0, 12)}…</code>
            </p>
            {isStale(p.createdUtc) && <Notice tone="warn">{t('offline.stale')}</Notice>}
            <p className="small">{p.content.notice}</p>
            {p.content.onCallPhone && <p>On call: <a href={`tel:${p.content.onCallPhone}`} dir="ltr">{p.content.onCallPhone}</a></p>}
            <h3>{t('nav.pathways')}</h3>
            <ul className="link-list">
              {p.content.pathways.map(pw => (
                <li key={pw.pathwayId}>
                  <button type="button" className="btn-link" aria-expanded={open === pw.pathwayId} onClick={() => setOpen(o => (o === pw.pathwayId ? null : pw.pathwayId))}>
                    {pw.title}
                  </button>{' '}
                  {pw.isLocalVariation && <Chip tone="brand">{t('pathway.local')}</Chip>} <span className="small muted">v{pw.versionNo}</span>
                  {open === pw.pathwayId && <OfflinePathwayView pathway={pw} sections={p.content.sections} />}
                </li>
              ))}
            </ul>
            {p.content.calculators.length > 0 && (
              <>
                <h3>{t('nav.tools')}</h3>
                <div className="tiles">{p.content.calculators.map(c => <Calculator key={c.code} calc={c} />)}</div>
              </>
            )}
            <button type="button" className="btn btn-quiet" onClick={() => void deletePack(p.departmentId).then(load)}>Remove from this device</button>
          </section>
        ))}
      </div>
    </>
  );
}

function OfflinePathwayView({ pathway, sections }: { pathway: OfflinePathway; sections: string[] }) {
  const shown = sections.filter(s => pathway.definition.fields.some(f => f.section === s));
  return (
    <div className="offline-pathway">
      <p><IllustrativeChip /> {pathway.definition.sourceReference && <span className="small muted">Source: {pathway.definition.sourceReference}</span>}</p>
      {shown.map(s => (
        <div key={s}>
          <h4>{sectionLabel(s)}</h4>
          <dl className="field-list">
            {pathway.definition.fields.filter(f => f.section === s).map(f => (
              <div key={f.path} className="field-row">
                <dt>{f.isLocked && <Padlock />} {f.label}</dt>
                <dd>{f.value ?? '—'}{f.unit ? ` ${f.unit}` : ''}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}

export function NotFoundPage() {
  const { t } = useI18n();
  return (
    <>
      <PageHeader title={t('common.notFound')} />
      <p><Link to="/">{t('nav.home')}</Link></p>
    </>
  );
}

export function NotAllowedPage() {
  const { t } = useI18n();
  return (
    <>
      <PageHeader title={t('common.notAllowed')} lead={t('common.notAllowedLead')} />
      <p><Link to="/">{t('nav.home')}</Link> · <Link to="/demo">{t('nav.demo')}</Link></p>
    </>
  );
}
