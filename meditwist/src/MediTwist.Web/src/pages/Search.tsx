import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { qs } from '../api/client';
import type { DemoQueries, SearchResponse, SearchResult } from '../api/types';
import { ListenButton } from '../components/Listen';
import { Async, Chip, Empty, IllustrativeChip, PageHeader } from '../components/ui';
import { LANGUAGES, useI18n } from '../i18n';
import { formatDate } from '../lib/format';
import { isPatientOnly } from '../lib/roles';
import { useApi } from '../lib/useApi';
import { useSession } from '../state/session';

const LANG_SECTION: Record<string, string> = { hi: 'Hindi', ar: 'Arabic' };

export function SearchPage() {
  const { t, lang } = useI18n();
  const { me, departmentId } = useSession();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const specialty = params.get('specialty') ?? '';
  const [text, setText] = useState(q);
  useEffect(() => setText(q), [q]);

  const state = useApi<SearchResponse>(q ? `/api/search${qs({ q, lang, specialty, departmentId })}` : null);
  const demo = useApi<DemoQueries>('/sandbox/demo-queries');
  const dept = me?.departments.find(d => d.departmentId === departmentId);
  const specialties = useMemo(() => Array.from(new Set(me?.departments.map(d => d.specialtyCode) ?? [])), [me]);
  const suggestions = useMemo(() => {
    const d = demo.data?.mustReturn;
    if (!d) return [];
    const section = LANG_SECTION[lang] ?? specialty ?? dept?.specialtyCode ?? '';
    return d[section] ?? d[dept?.specialtyCode ?? ''] ?? Object.values(d)[0] ?? [];
  }, [demo.data, lang, specialty, dept]);

  const go = (query: string, spec = specialty) => {
    const next: Record<string, string> = {};
    if (query.trim()) next.q = query.trim();
    if (spec) next.specialty = spec;
    setParams(next);
  };

  return (
    <>
      <PageHeader title={t('search.title')} lead={<>Evidence cards are short original summaries that name their source. <IllustrativeChip /></>} />
      <form role="search" className="search-form card" onSubmit={e => { e.preventDefault(); go(text); }} data-tour="search-box">
        <label htmlFor="q">{t('search.label')}</label>
        <div className="input-with-button">
          <input id="q" type="search" value={text} onChange={e => setText(e.target.value)} placeholder={t('search.placeholder')} lang={lang} />
          <button type="submit" className="btn btn-primary">{t('search.button')}</button>
        </div>
        <div className="search-filters">
          <label htmlFor="spec" className="small">Specialty</label>
          <select id="spec" value={specialty} onChange={e => go(text || q, e.target.value)}>
            <option value="">{t('search.allSpecialties')}</option>
            {specialties.map(s => <option key={s} value={s}>{me?.departments.find(d => d.specialtyCode === s)?.specialtyName ?? s}</option>)}
          </select>
          <span className="small muted">Content language: {LANGUAGES[lang].nativeName}</span>
        </div>
        {suggestions.length > 0 && (
          <p className="suggestions">
            <span className="small muted">{t('search.try')}:</span>
            {suggestions.map(s => <button key={s} type="button" className="chip-button" lang={lang} onClick={() => { setText(s); go(s); }}>{s}</button>)}
          </p>
        )}
      </form>
      {q && (
        <div data-tour="search-results" aria-live="polite">
          <Async state={state}>
            {r => r.results.length === 0 ? <Empty>{t('search.none')}</Empty> : (
              <>
                <p className="muted" role="status">{t('search.results', { count: r.results.length })}</p>
                <ul className="results">{r.results.map(c => <li key={c.cardId}><ResultCard card={c} /></li>)}</ul>
              </>
            )}
          </Async>
        </div>
      )}
    </>
  );
}

export function CardMeta({ card }: { card: SearchResult }) {
  const { t, lang } = useI18n();
  return (
    <div className="card-meta">
      <IllustrativeChip />
      <Chip tone="brand" title={t('common.grade')}>{t('common.grade')} {card.grade}</Chip>
      <Chip tone={card.strength === 'Strong' ? 'good' : 'info'} title={t('common.strength')}>{card.strength}</Chip>
      {card.isMachineDraft && <Chip tone="info">{t('common.machineDraft')}</Chip>}
      <span className="small muted">{t('common.source')}: {card.sourceReference} · {t('common.reviewDue')} {formatDate(card.reviewDue, lang)}</span>
    </div>
  );
}

function ResultCard({ card }: { card: SearchResult }) {
  return (
    <article className="card result" lang={card.languageCode}>
      <h2 className="result-title"><Link to={`/cards/${card.cardId}`}>{card.title}</Link></h2>
      <p>{card.statement}</p>
      <CardMeta card={card} />
    </article>
  );
}

export function CardPage() {
  const { id = '' } = useParams();
  const { t, lang } = useI18n();
  const { roles } = useSession();
  const navigate = useNavigate();
  const state = useApi<SearchResult>(`/api/cards/${id}${qs({ lang })}`);
  return (
    <Async state={state}>
      {card => (
        <article className="card-detail" lang={card.languageCode}>
          <p><button type="button" className="btn-link" onClick={() => navigate(-1)}>← {t('common.back')}</button></p>
          <PageHeader title={card.title} />
          <CardMeta card={card} />
          {!isPatientOnly(roles) && (
            <section className="card section" aria-labelledby="statement">
              <h2 id="statement">Statement</h2>
              <p className="statement">{card.statement}</p>
              <ListenButton text={`${card.title}. ${card.statement}`} lang={LANGUAGES[lang].speechLang} />
            </section>
          )}
          <section className="card section" aria-labelledby="plain">
            <h2 id="plain">In plain language</h2>
            <p className="statement">{card.plainLanguage}</p>
            <ListenButton text={card.plainLanguage} lang={LANGUAGES[lang].speechLang} />
          </section>
          <p className="muted small">Specialty {card.specialtyCode} · pack {card.packCode} · {t('common.notReviewed')}</p>
        </article>
      )}
    </Async>
  );
}
