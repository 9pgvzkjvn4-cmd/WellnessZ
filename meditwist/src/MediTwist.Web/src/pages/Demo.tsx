import { Link, useNavigate } from 'react-router';
import { useState } from 'react';
import { api } from '../api/client';
import type { DemoQueries, PersonaView } from '../api/types';
import { useTour } from '../components/Tour';
import { Async, Chip, InlineError, Notice, PageHeader } from '../components/ui';
import { isSuperAdmin } from '../lib/roles';
import { useAction, useApi } from '../lib/useApi';
import { useSession } from '../state/session';

interface Scene {
  n: number;
  title: string;
  persona: string;
  minutes: number;
  shows: string;
  links: { to: string; label: string }[];
  note?: string;
}

/** The seven scenes of the demo storyline (brief, section F1). */
export const SCENES: Scene[] = [
  { n: 1, title: 'Your own hospital, live in minutes', persona: 'superadmin', minutes: 5, shows: 'The client\'s name and colours. The setup wizard: identity, specialties, signed packs, overlays, governance, go-live checks, publish.', links: [{ to: '/setup', label: 'Setup wizard' }], note: 'Best in a fresh-setup workspace.' },
  { n: 2, title: 'Configure, never code', persona: 'superadmin', minutes: 3, shows: 'One setting through seven layers. Change it for one department and see the impact. A locked value cannot be overridden, and the reason is shown.', links: [{ to: '/config?key=voice.speed', label: 'voice.speed' }, { to: '/config?key=home.layout', label: 'home.layout' }] },
  { n: 3, title: 'Find the evidence', persona: 'doctor', minutes: 3, shows: 'Search a clinical question on a phone. Open a card with grade and source. Switch language. Press Listen.', links: [{ to: '/search?q=sepsis', label: 'Search "sepsis"' }, { to: '/search?q=blood%20pressure', label: 'Search "blood pressure"' }] },
  { n: 4, title: 'Adapt a pathway safely', persona: 'lead', minutes: 5, shows: 'Change a threshold: it is classified, a looser change needs a rationale and a third approver. The author cannot approve their own change.', links: [{ to: '/builder', label: 'Pathway builder' }, { to: '/approvals', label: 'Approvals' }], note: 'Then switch to approver1, approver2 and approver3.' },
  { n: 5, title: 'One pathway, every role', persona: 'nurse', minutes: 3, shows: 'The same pathway as nurse, pharmacist and patient: the sections differ. The patient sees plain language in large type, with Listen.', links: [{ to: '/pathways', label: 'Pathways' }], note: 'As the lead, use "Preview as role" instead of switching.' },
  { n: 6, title: 'The guideline changes, and the network drops', persona: 'lead', minutes: 3, shows: 'A new universal version arrives. Propose a merge: locked wording comes from the guideline, local choices are kept, conflicts go to approvers. Then download the offline pack and go offline.', links: [{ to: '/updates', label: 'Guideline updates' }, { to: '/', label: 'Offline pack (home)' }, { to: '/offline', label: 'Offline page' }] },
  { n: 7, title: 'What leadership sees', persona: 'superadmin', minutes: 3, shows: 'Searches with no answer, top searches, pathway use, local versus universal. Everything done in the demo, in an append-only audit ledger.', links: [{ to: '/insights', label: 'Insights' }, { to: '/audit', label: 'Audit' }], note: 'Close: another client\'s workspace is on this same server, and neither can see the other.' }
];

const LABELS: Record<string, string> = { hi: 'Hindi', ar: 'Arabic' };

export function DemoPage() {
  const { context, roles, choosePersona, setPendingPersonas, reload } = useSession();
  const tour = useTour();
  const navigate = useNavigate();
  const queries = useApi<DemoQueries>('/sandbox/demo-queries');
  const switchAct = useAction();
  const resetAct = useAction();
  const [confirmReset, setConfirmReset] = useState(false);
  const personas = context?.personas ?? [];
  const byCode = (c: string) => personas.find(p => p.code === c);

  const switchTo = (code: string, to: string) => void switchAct.run(async () => {
    if (context?.personaCode !== code) await choosePersona(code);
    navigate(to);
  });

  const reset = () => void resetAct.run(async () => {
    const result = await api.post<{ personas?: PersonaView[] }>('/api/sandbox/reset');
    setPendingPersonas(result.personas ?? null);
    api.setToken(null);
    await reload();
    navigate('/');
  });

  return (
    <>
      <PageHeader
        title="Presenter run-sheet"
        lead={<>The demo storyline in seven scenes, about 25 minutes. Press <kbd>?</kbd> anywhere to show or hide the guided tour.</>}
        actions={tour.tour && <button type="button" className="btn" onClick={() => tour.start(0)}>Start the tour</button>}
      />
      <ol className="scenes" data-tour="demo-scenes">
        {SCENES.map(s => {
          const p = byCode(s.persona);
          return (
            <li key={s.n} className="card scene">
              <div className="scene-head">
                <span className="scene-n" aria-hidden="true">{s.n}</span>
                <h2><span className="sr-only">Scene {s.n}: </span>{s.title}</h2>
                <Chip>{s.minutes} min</Chip>
              </div>
              <p>{s.shows}</p>
              {s.note && <p className="small muted">{s.note}</p>}
              <div className="button-row">
                {p && (
                  <button type="button" className="btn btn-primary" disabled={switchAct.busy} onClick={() => switchTo(s.persona, s.links[0].to)}>
                    {context?.personaCode === s.persona ? `Open as ${p.displayName}` : `Switch to ${p.displayName} (${p.shownAs})`}
                  </button>
                )}
                {s.links.map(l => <Link key={l.to} className="btn" to={l.to}>{l.label}</Link>)}
              </div>
            </li>
          );
        })}
      </ol>
      <InlineError error={switchAct.error} />

      <section className="card section" aria-labelledby="dq-h">
        <h2 id="dq-h">Demo search phrases</h2>
        <p className="small muted">Checked automatically against this content. Phrases in the second column show a content gap on purpose.</p>
        <Async state={queries}>
          {q => (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th scope="col">Specialty or language</th><th scope="col">Finds an answer</th><th scope="col">Finds nothing (content gap)</th></tr></thead>
                <tbody>
                  {Object.keys({ ...q.mustReturn, ...q.mustReturnNothing }).map(k => (
                    <tr key={k}>
                      <th scope="row">{LABELS[k] ?? k}</th>
                      <td>{(q.mustReturn[k] ?? []).map(x => <Link key={x} className="query-link" to={`/search?q=${encodeURIComponent(x)}`} lang={LABELS[k] ? k : undefined}>{x}</Link>)}</td>
                      <td>{(q.mustReturnNothing[k] ?? []).map(x => <Link key={x} className="query-link" to={`/search?q=${encodeURIComponent(x)}`}>{x}</Link>)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Async>
      </section>

      {isSuperAdmin(roles) && (
        <section className="card section" aria-labelledby="reset-h">
          <h2 id="reset-h">Reset this workspace</h2>
          <p>Builds a fresh copy of this workspace from its template, for the next demo. Everyone signed in is signed out. Other workspaces are untouched. The access code does not change.</p>
          {!confirmReset
            ? <button type="button" className="btn btn-danger" onClick={() => setConfirmReset(true)}>Reset this workspace…</button>
            : (
              <Notice tone="warn" title="Reset now?">
                <p>All changes made in this workspace since the last reset are discarded (the old copy is kept, suspended).</p>
                <div className="button-row">
                  <button type="button" className="btn btn-danger" disabled={resetAct.busy} onClick={reset}>{resetAct.busy ? 'Resetting…' : 'Yes, reset'}</button>
                  <button type="button" className="btn" onClick={() => setConfirmReset(false)}>Cancel</button>
                </div>
              </Notice>
            )}
          <InlineError error={resetAct.error} />
        </section>
      )}
    </>
  );
}
