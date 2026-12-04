import { useState } from 'react';
import { qs } from '../api/client';
import type { AuditRow, Chart } from '../api/types';
import { BarChart } from '../components/BarChart';
import { Async, Chip, Notice, PageHeader } from '../components/ui';
import { useI18n } from '../i18n';
import { formatDateTime } from '../lib/format';
import { useApi } from '../lib/useApi';

const CHARTS: { path: string; id: string; unit?: string; note?: string }[] = [
  { path: 'top-searches', id: 'top' },
  { path: 'content-gaps', id: 'gaps', note: 'Phrases staff searched for and found nothing. They show where content is missing.' },
  { path: 'pathway-use', id: 'use' },
  { path: 'local-vs-universal', id: 'local' },
  { path: 'review-due', id: 'review', unit: ' d', note: 'Cards due for review in the next 120 days (days left).' }
];

function ChartCard({ path, id, unit, note }: { path: string; id: string; unit?: string; note?: string }) {
  const state = useApi<Chart>(`/api/insights/${path}`);
  return (
    <section className="card chart-card" aria-label={path}>
      <Async state={state}>{c => <BarChart chart={c} id={id} unit={unit} />}</Async>
      {note && <p className="small muted">{note}</p>}
    </section>
  );
}

export function InsightsPage() {
  const { t } = useI18n();
  return (
    <>
      <PageHeader title="Insights" lead={<>What staff search for and cannot find, which pathways are used, and local versus universal use. <Chip tone="warn">{t('common.sample')}</Chip> The usage behind these charts is generated sample data for the demo, plus anything done in this workspace.</>} />
      <div className="chart-grid" data-tour="insights-charts">
        {CHARTS.map(c => <ChartCard key={c.id} {...c} />)}
      </div>
    </>
  );
}

export function AuditPage() {
  const { lang } = useI18n();
  const [filters, setFilters] = useState({ action: '', entityType: '', from: '', to: '' });
  const [applied, setApplied] = useState(filters);
  const query = qs(applied);
  const state = useApi<AuditRow[]>(`/api/audit${query}`);
  return (
    <>
      <PageHeader title="Audit trail" lead="Every state change in this workspace, newest first (up to 500 rows)." />
      <Notice tone="info" title="An append-only ledger">
        The audit table is a SQL Server ledger table. The application login can only add entries: it cannot change or delete them.
        The CSV export guards every cell against spreadsheet formulas.
      </Notice>
      <form className="card filters" onSubmit={e => { e.preventDefault(); setApplied(filters); }}>
        <div className="form-grid">
          <div className="field"><label htmlFor="a-action">Action starts with</label><input id="a-action" value={filters.action} onChange={e => setFilters(f => ({ ...f, action: e.target.value }))} placeholder="change." /></div>
          <div className="field">
            <label htmlFor="a-entity">Entity type</label>
            <select id="a-entity" value={filters.entityType} onChange={e => setFilters(f => ({ ...f, entityType: e.target.value }))}>
              <option value="">Any</option>
              {['ChangeRequest', 'Pathway', 'ConfigObject', 'Tenant', 'Workspace', 'AppUser', 'OfflinePackExport', 'FormularyItem', 'GovernanceRule', 'KnowledgePack'].map(x => <option key={x}>{x}</option>)}
            </select>
          </div>
          <div className="field"><label htmlFor="a-from">From</label><input id="a-from" type="date" value={filters.from} onChange={e => setFilters(f => ({ ...f, from: e.target.value }))} /></div>
          <div className="field"><label htmlFor="a-to">To</label><input id="a-to" type="date" value={filters.to} onChange={e => setFilters(f => ({ ...f, to: e.target.value }))} /></div>
        </div>
        <div className="button-row">
          <button type="submit" className="btn btn-primary">Filter</button>
          <a className="btn" href={`/api/audit.csv${query}`} download="audit.csv">Download CSV</a>
        </div>
      </form>
      <div data-tour="audit-table">
        <Async state={state} empty={d => d.length === 0}>
          {rows => (
            <div className="table-wrap card">
              <table className="table table-compact">
                <caption className="sr-only">Audit events</caption>
                <thead><tr><th scope="col">#</th><th scope="col">When</th><th scope="col">Actor</th><th scope="col">Action</th><th scope="col">Entity</th><th scope="col">Outcome</th><th scope="col">Details</th></tr></thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={r.auditEventId}>
                      <td>{r.auditEventId}</td>
                      <td className="nowrap">{formatDateTime(r.occurredUtc, lang)}</td>
                      <td className="small">{r.actorUserId}{r.actorRole && r.actorRole !== 'None' ? <><br /><span className="muted">{r.actorRole}</span></> : null}</td>
                      <td><code>{r.action}</code></td>
                      <td className="small">{r.entityType}<br /><span className="muted">{r.entityId && r.entityId.length > 40 ? r.entityId.slice(0, 40) + '…' : r.entityId}</span></td>
                      <td>{r.outcome === 'Success' ? <Chip tone="good">Success</Chip> : <Chip tone="bad">{r.outcome}</Chip>}</td>
                      <td className="small details">{r.detailsJson && r.detailsJson.length > 140 ? r.detailsJson.slice(0, 140) + '…' : r.detailsJson}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Async>
      </div>
    </>
  );
}
