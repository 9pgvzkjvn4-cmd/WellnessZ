import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../api/client';
import type { EnterResult, PersonaView } from '../api/types';
import { Footer, SandboxBanner } from '../components/Shell';
import { Icon, InlineError, Notice } from '../components/ui';
import { useI18n } from '../i18n';
import { roleLabel } from '../lib/roles';
import { useAction } from '../lib/useApi';
import { useSession } from '../state/session';

/** Sandbox access: notice with a required tick box, access code, then the persona chooser. */
export function AccessPage() {
  const { t } = useI18n();
  const { pendingPersonas, setPendingPersonas, choosePersona } = useSession();
  const navigate = useNavigate();
  const [accepted, setAccepted] = useState(false);
  const [code, setCode] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [workspace, setWorkspace] = useState<EnterResult | null>(null);
  const enter = useAction();
  const pick = useAction();
  const personasHeading = useRef<HTMLHeadingElement>(null);
  const personas: PersonaView[] | null = workspace?.personas ?? pendingPersonas;

  useEffect(() => {
    if (personas) personasHeading.current?.focus();
  }, [personas]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void enter.run(async () => {
      const result = await api.post<EnterResult>('/sandbox/enter', { code: code.trim(), noticeAccepted: accepted });
      setCode('');
      if (result.isPlatform) {
        await choosePersona('platform');
        navigate('/platform');
        return;
      }
      setWorkspace(result);
    });
  };

  return (
    <div className="app access">
      <SandboxBanner />
      <main id="main" className="access-main">
        <div className="access-intro">
          <span className="logo logo-large" aria-hidden="true">MT</span>
          <div>
            <h1>{workspace ? workspace.displayName : t('access.title')}</h1>
            <p className="lead">{t('access.lead')}</p>
          </div>
        </div>

        {!personas && (
          <form className="card access-form" onSubmit={submit} noValidate>
            <h2>{t('access.noticeTitle')}</h2>
            <Notice tone="warn">
              <ul className="notice-list">
                <li>{t('access.notice1')}</li>
                <li>{t('access.notice2')}</li>
                <li>{t('access.notice3')}</li>
              </ul>
            </Notice>
            <div className="check">
              <input id="notice" type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} required aria-required="true" />
              <label htmlFor="notice">{t('access.accept')}</label>
            </div>
            <div className="field">
              <label htmlFor="code">{t('access.code')}</label>
              <div className="input-with-button">
                <input
                  id="code"
                  name="access-code"
                  type={showCode ? 'text' : 'password'}
                  autoComplete="off"
                  spellCheck={false}
                  autoCapitalize="none"
                  value={code}
                  onChange={e => setCode(e.target.value)}
                  aria-describedby="code-hint"
                  placeholder="workspace-XXXX-XXXX-XXXX"
                />
                <button type="button" className="btn btn-quiet" aria-pressed={showCode} onClick={() => setShowCode(s => !s)}>
                  {showCode ? 'Hide' : 'Show'}
                </button>
              </div>
              <p id="code-hint" className="hint">{t('access.codeHint')}</p>
            </div>
            <button type="submit" className="btn btn-primary btn-large" disabled={!accepted || code.trim().length < 6 || enter.busy}>
              {t('access.enter')}
            </button>
            {!accepted && <p className="hint">Tick the box to confirm you have read the notice.</p>}
            <InlineError error={enter.error} />
          </form>
        )}

        {personas && (
          <section aria-labelledby="choose" className="personas">
            <h2 id="choose" tabIndex={-1} ref={personasHeading}>{t('access.choose')}</h2>
            <p className="lead">{t('access.chooseLead')}</p>
            <ul className="persona-grid">
              {personas.map(p => (
                <li key={p.code} className="card persona-card">
                  <div className="persona-card-head">
                    <span className="avatar" aria-hidden="true"><Icon name="user" /></span>
                    <div>
                      <h3>{p.displayName}</h3>
                      <p className="muted small">{t('access.shownAs')}: {p.shownAs}</p>
                    </div>
                  </div>
                  <p><strong>{t('access.shows')}:</strong> {p.usedToShow}</p>
                  <p className="muted small">{p.roles.map(roleLabel).join(', ')}</p>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={pick.busy}
                    data-persona={p.code}
                    onClick={() => void pick.run(async () => {
                      await choosePersona(p.code);
                      setPendingPersonas(null);
                      navigate('/');
                    })}
                  >
                    {t('access.continueAs', { name: p.displayName })}
                  </button>
                </li>
              ))}
            </ul>
            <InlineError error={pick.error} />
          </section>
        )}
      </main>
      <Footer />
    </div>
  );
}
