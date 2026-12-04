import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { api, qs } from '../api/client';
import type { ChangeView, UpdateItem } from '../api/types';
import { Async, ClassChip, Empty, InlineError, Notice, PageHeader, StatusChip } from '../components/ui';
import { useI18n } from '../i18n';
import { changeClassName, formatDate, formatDateTime } from '../lib/format';
import { isApprover, isAuthor, isSuperAdmin } from '../lib/roles';
import { useAction, useApi } from '../lib/useApi';
import { useSession } from '../state/session';

const FILTERS = ['Submitted', 'Approved', 'Draft', 'Published', 'Rejected', ''];

export function ApprovalsPage() {
  const [params, setParams] = useSearchParams();
  const { roles } = useSession();
  const status = params.get('status') ?? 'Submitted';
  const state = useApi<ChangeView[]>(`/api/changes${qs({ status })}`);
  return (
    <>
      <PageHeader
        title="Changes and approvals"
        lead={isApprover(roles) ? 'Changes waiting for a clinical approver. Nobody approves their own change.' : 'Changes to pathways in this organisation. Approved changes can be published by a department lead or superadmin.'}
      />
      <nav className="subnav" aria-label="Filter by status">
        {FILTERS.map(f => (
          <button key={f || 'all'} type="button" className="subnav-item" aria-current={f === status ? 'page' : undefined} onClick={() => setParams(f ? { status: f } : { status: '' })}>
            {f || 'All'}
          </button>
        ))}
      </nav>
      <div data-tour="approvals-list">
        <Async state={state}>
          {list => list.length === 0 ? <Empty>No {status ? status.toLowerCase() : ''} changes.</Empty> : (
            <ul className="change-cards">
              {list.map(c => (
                <li key={c.changeRequestId}>
                  <Link to={`/approvals/${c.changeRequestId}`} className="card change-card">
                    <span className="change-card-title">{c.title}</span>
                    <span className="chips">
                      <StatusChip status={c.status} /> <ClassChip value={c.classification} />
                      <span className="small">{c.approvals} of {c.requiredApprovals} approvals · {c.kind} · by {c.authorName ?? c.authorUserId} · {formatDate(c.createdUtc)}</span>
                      {c.canDecide && <span className="chip chip-warn">Your decision</span>}
                      {c.canPublish && <span className="chip chip-good">Ready to publish</span>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Async>
      </div>
    </>
  );
}

export function ApprovalDetailPage() {
  const { id = '' } = useParams();
  const state = useApi<ChangeView>(`/api/changes/${id}`);
  return <Async state={state}>{c => <ChangeDetail change={c} onChange={d => state.setData(d)} />}</Async>;
}

function ChangeDetail({ change: c, onChange }: { change: ChangeView; onChange: (c: ChangeView) => void }) {
  const { lang } = useI18n();
  const { roles, me } = useSession();
  const [comment, setComment] = useState('');
  const [effective, setEffective] = useState(new Date().toISOString().slice(0, 10));
  const act = useAction();
  const isAuthorSelf = me?.userId === c.authorUserId;

  const decide = (approve: boolean) => act.run(async () => onChange(await api.post<ChangeView>(`/api/changes/${c.changeRequestId}/decision`, { approve, comment: comment.trim() || null })));
  const publish = () => act.run(async () => onChange(await api.post<ChangeView>(`/api/changes/${c.changeRequestId}/publish`, { effectiveFrom: effective || null })));
  const submit = () => act.run(async () => onChange(await api.post<ChangeView>(`/api/changes/${c.changeRequestId}/submit`)));

  return (
    <>
      <p><Link to="/approvals">← All changes</Link></p>
      <PageHeader
        title={c.title}
        lead={<span className="chips"><StatusChip status={c.status} /> <ClassChip value={c.classification} /> <span>{c.approvals} of {c.requiredApprovals} approvals</span> <span className="small muted">{c.kind} · by {c.authorName ?? c.authorUserId} · created {formatDateTime(c.createdUtc, lang)}</span></span>}
        actions={<Link className="btn btn-quiet" to={`/pathways/${c.publishedPathwayId ?? c.pathwayId}`}>Open pathway</Link>}
      />
      <div className="two-columns">
        <section className="card section" aria-labelledby="fields">
          <h2 id="fields">Proposed changes</h2>
          {c.changes.length === 0 ? <p className="muted">No field differences.</p> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th scope="col">Field</th><th scope="col">From</th><th scope="col">To</th><th scope="col">Class</th></tr></thead>
                <tbody>
                  {c.changes.map(f => (
                    <tr key={f.path}><th scope="row">{f.label}</th><td><del>{f.from ?? '—'}</del></td><td><ins>{f.to ?? '—'}</ins></td><td><ClassChip value={changeClassName(f.class)} /></td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {c.rationale && <><h3>Rationale</h3><p>{c.rationale}</p></>}
          {c.conflicts.length > 0 && (
            <Notice tone="warn" title={`${c.conflicts.length} conflict${c.conflicts.length === 1 ? '' : 's'} for clinical review`}>
              <p>These fields changed both in the guideline and locally. The local value was kept in the proposal; review it before approving.</p>
              <div className="table-wrap">
                <table className="table" data-testid="conflicts">
                  <thead><tr><th scope="col">Field</th><th scope="col">Was (universal)</th><th scope="col">New universal</th><th scope="col">Local</th></tr></thead>
                  <tbody>{c.conflicts.map(x => <tr key={x.path}><th scope="row">{x.label}</th><td>{x.baseValue ?? '—'}</td><td>{x.universalValue ?? '—'}</td><td>{x.localValue ?? '—'}</td></tr>)}</tbody>
                </table>
              </div>
            </Notice>
          )}
        </section>
        <section className="card section" aria-labelledby="decisions">
          <h2 id="decisions">Decisions</h2>
          {c.decisions.length === 0 ? <p className="muted">No decisions yet.</p> : (
            <ul className="decision-list">
              {c.decisions.map(d => (
                <li key={d.approverUserId + d.decidedUtc}>
                  <strong>{d.decision === 'Approve' ? 'Approved' : 'Rejected'}</strong> by {d.approverName ?? d.approverUserId}
                  <span className="small muted"> · {formatDateTime(d.decidedUtc, lang)} · signature <code>{d.signature.slice(0, 12)}…</code></span>
                  {d.comment && <p className="small">“{d.comment}”</p>}
                </li>
              ))}
            </ul>
          )}

          {c.canSubmit && <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={act.busy}>Submit for approval</button>}

          {c.status === 'Submitted' && (isApprover(roles) || isAuthor(roles)) && (
            <div className="decide" data-testid="decide">
              <h3>Your decision</h3>
              {!c.canDecide && (
                <p className="hint">
                  {isAuthorSelf ? 'You wrote this change. ' : ''}
                  {isApprover(roles) ? 'You have already decided on this change.' : 'Only a clinical approver other than the author can decide.'} You can still try: the server checks and explains.
                </p>
              )}
              <label htmlFor="comment">Comment (optional; do not include patient information)</label>
              <textarea id="comment" rows={2} value={comment} maxLength={500} onChange={e => setComment(e.target.value)} />
              <div className="button-row">
                <button type="button" className="btn btn-primary" onClick={() => void decide(true)} disabled={act.busy}>Approve</button>
                <button type="button" className="btn btn-danger" onClick={() => void decide(false)} disabled={act.busy}>Reject</button>
              </div>
            </div>
          )}

          {c.status === 'Approved' && (isAuthor(roles) || isSuperAdmin(roles)) && (
            <form className="publish" onSubmit={e => { e.preventDefault(); void publish(); }}>
              <h3>Publish</h3>
              <label htmlFor="eff">Effective from</label>
              <input id="eff" type="date" value={effective} onChange={e => setEffective(e.target.value)} />
              <button type="submit" className="btn btn-primary" disabled={act.busy || !c.canPublish}>Publish</button>
            </form>
          )}
          {c.status === 'Published' && <Notice tone="good">Published as local version {c.publishedVersionNo}, effective {formatDate(c.effectiveFrom, lang)}.</Notice>}
          {act.error && (
            <div className="refusal" role="alert" data-testid="refusal">
              <strong>{act.error.status === 403 ? 'Refused by the server' : 'Could not complete the action'}</strong>
              <p>{act.error.message}</p>
              <p className="small muted">Code <code>{act.error.code}</code> · HTTP {act.error.status}{act.error.traceId && <> · trace <code>{act.error.traceId}</code></>}. Refusals are written to the audit trail.</p>
            </div>
          )}
        </section>
      </div>
    </>
  );
}

export function UpdatesPage() {
  const { roles } = useSession();
  const state = useApi<UpdateItem[]>('/api/updates');
  const navigate = useNavigate();
  const act = useAction();
  const [proposal, setProposal] = useState<ChangeView | null>(null);
  return (
    <>
      <PageHeader title="Guideline updates" lead="When a newer universal version arrives, a three-way merge keeps local adaptations, takes the new universal text where nothing was changed locally, and flags fields changed on both sides." />
      <div data-tour="updates-list">
        <Async state={state}>
          {list => list.length === 0 ? (
            <Empty>
              No guideline updates for your local variations.
              {isSuperAdmin(roles) && <> A superadmin can install a newer pack version in <Link to="/setup?step=packs">Setup → Knowledge packs</Link> to show one.</>}
            </Empty>
          ) : (
            <ul className="change-cards">
              {list.map(u => (
                <li key={u.localPathwayId} className="card change-card">
                  <span className="change-card-title">{u.title}</span>
                  <span className="small">{u.code}: local variation based on universal version {u.basedOnVersion}; version {u.newVersion} is available{u.packVersion ? ` (pack ${u.packVersion})` : ''}.</span>
                  <div className="button-row">
                    {u.openProposalId
                      ? <Link className="btn" to={`/approvals/${u.openProposalId}`}>Open the proposed merge</Link>
                      : <button type="button" className="btn btn-primary" disabled={act.busy} onClick={() => void act.run(async () => {
                          const cr = await api.post<ChangeView>(`/api/updates/${u.localPathwayId}/merge`);
                          setProposal(cr);
                          state.reload();
                        })}>Propose merge</button>}
                    <Link className="btn btn-quiet" to={`/pathways/${u.localPathwayId}?tab=compare`}>Compare</Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Async>
        <InlineError error={act.error} />
        {proposal && (
          <Notice tone={proposal.conflicts.length ? 'warn' : 'good'} title="Merge proposed">
            <p>{proposal.changes.length} field changes; {proposal.conflicts.length} conflict{proposal.conflicts.length === 1 ? '' : 's'} flagged for clinical review. It needs {proposal.requiredApprovals} approvals.</p>
            <button type="button" className="btn" onClick={() => navigate(`/approvals/${proposal.changeRequestId}`)}>Review the proposal</button>
          </Notice>
        )}
      </div>
    </>
  );
}
