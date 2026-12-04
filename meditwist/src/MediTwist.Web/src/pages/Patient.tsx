import { useEffect } from 'react';
import { Link, useParams } from 'react-router';
import { api, qs } from '../api/client';
import type { PathwayListItem, PathwayView } from '../api/types';
import { ListenButton } from '../components/Listen';
import { Async, Chip, Empty, IllustrativeChip, PageHeader } from '../components/ui';
import { LANGUAGES, useI18n } from '../i18n';
import { useApi } from '../lib/useApi';
import { useSession } from '../state/session';

const RECENT = 'mt.patient.recent';

function readRecent(ws: string): { id: string; title: string }[] {
  try { return JSON.parse(localStorage.getItem(`${RECENT}.${ws}`) ?? '[]'); } catch { return []; }
}

/** Patient home: plain-language topics only, large type, no clinical menus. */
export function PatientHome() {
  const { t } = useI18n();
  const state = useApi<PathwayListItem[]>('/api/pathways');
  return (
    <div className="patient">
      <PageHeader title={t('patient.welcome')} lead={t('patient.lead')} />
      <Async state={state} empty={d => d.length === 0}>
        {list => (
          <ul className="patient-topics" data-tour="patient-topics">
            {list.map(p => (
              <li key={p.pathwayId}>
                <Link to={`/patient/${p.universalPathwayId}`} className="card patient-topic">
                  <span className="patient-topic-title">{p.title}</span>
                  <span className="muted">Read or listen →</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Async>
    </div>
  );
}

/** My information: what this device remembers (topics read recently), nothing about the person. */
export function MyInformation() {
  const { t, lang } = useI18n();
  const { context } = useSession();
  const recent = readRecent(context?.workspaceCode ?? '');
  return (
    <div className="patient">
      <PageHeader title={t('nav.myInfo')} lead="Topics you opened on this device. The sandbox stores no personal or health information about you." />
      {recent.length === 0 ? <Empty>You have not opened a topic yet. <Link to="/">See the topics</Link>.</Empty> : (
        <ul className="patient-topics">
          {recent.map(r => <li key={r.id}><Link to={`/patient/${r.id}`} className="card patient-topic"><span className="patient-topic-title">{r.title}</span></Link></li>)}
        </ul>
      )}
      <section className="card section">
        <h2>Settings</h2>
        <p>Language: {LANGUAGES[lang].nativeName}. Listen speed: {context?.voiceSpeed ?? 1}× (set by your hospital).</p>
      </section>
    </div>
  );
}

/** A pathway's plain-language section in large type, with Listen and questions to ask. */
export function PatientPathway() {
  const { id = '' } = useParams();
  const { t, lang } = useI18n();
  const { context } = useSession();
  const state = useApi<PathwayView>(`/api/pathways/${id}${qs({ lang })}`);

  useEffect(() => {
    const d = state.data;
    if (!d || !context) return;
    const list = readRecent(context.workspaceCode).filter(r => r.id !== id);
    localStorage.setItem(`${RECENT}.${context.workspaceCode}`, JSON.stringify([{ id, title: d.title }, ...list].slice(0, 8)));
  }, [state.data, id, context]);

  return (
    <div className="patient">
      <Async state={state}>
        {view => {
          const plain = view.sections.find(s => s.section === 'PlainLanguage')?.fields ?? [];
          if (plain.length === 0) return <Empty>No plain-language information for this topic yet.</Empty>;
          const questions = plain.filter(f => /question/i.test(f.path) || /question/i.test(f.label));
          const text = plain.filter(f => !questions.includes(f));
          const machine = plain.some(f => f.isMachineTranslation);
          const spoken = [view.title, ...text.map(f => f.value ?? ''), ...questions.map(f => f.value ?? '')].join('. ');
          return (
            <article className="patient-article" lang={view.languageCode}>
              <PageHeader title={view.title} lead={<><IllustrativeChip /> {machine && <Chip tone="info">{t('common.machineDraft')}</Chip>}</>} />
              <ListenButton text={spoken} lang={LANGUAGES[lang].speechLang} large onPlay={() => { void api.post(`/api/pathways/${id}/listen${qs({ lang })}`).catch(() => undefined); }} />
              {text.map(f => <p key={f.path} className="patient-text">{f.value}</p>)}
              {questions.length > 0 && (
                <section className="card section" aria-labelledby="questions">
                  <h2 id="questions">{t('patient.questions')}</h2>
                  <ul className="patient-questions">
                    {questions.flatMap(f => (f.value ?? '').split('\n')).filter(Boolean).map(q => <li key={q}>{q}</li>)}
                  </ul>
                </section>
              )}
              <p className="muted">This is illustrative information for a demonstration. It is not advice about your care.</p>
            </article>
          );
        }}
      </Async>
    </div>
  );
}
