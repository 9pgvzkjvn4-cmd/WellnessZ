import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, ApiError } from '../api/client';
import type { Me, PersonaResult, PersonaView, SandboxContext } from '../api/types';
import { applyDocumentLanguage, chooseLanguage, I18nContext, translate, type Language } from '../i18n';
import { isPlatform } from '../lib/roles';

export type SessionStatus = 'loading' | 'anonymous' | 'ready' | 'offline' | 'error';

export interface Session {
  status: SessionStatus;
  error: ApiError | null;
  context: SandboxContext | null;
  me: Me | null;
  roles: string[];
  isPlatform: boolean;
  language: Language;
  setLanguage: (lang: Language) => void;
  departmentId: string | null;
  setDepartmentId: (id: string) => void;
  /** Personas offered by the access page when a ticket exists (after enter or a workspace reset). */
  pendingPersonas: PersonaView[] | null;
  setPendingPersonas: (p: PersonaView[] | null) => void;
  choosePersona: (code: string) => Promise<void>;
  leave: () => Promise<void>;
  reload: () => Promise<void>;
}

const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}

const DEFAULT_BRAND = '#0B6B57';

/** Applies the workspace colour through a CSS custom property (the CSP forbids inline style attributes). */
export function applyBrand(colour: string | null | undefined, root: HTMLElement = document.documentElement): string {
  const safe = colour && /^#[0-9a-fA-F]{6}$/.test(colour) ? colour : DEFAULT_BRAND;
  root.style.setProperty('--brand', safe);
  return safe;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<SessionStatus>('loading');
  const [error, setError] = useState<ApiError | null>(null);
  const [context, setContext] = useState<SandboxContext | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [language, setLanguageState] = useState<Language>('en');
  const [departmentId, setDepartmentIdState] = useState<string | null>(null);
  const [pendingPersonas, setPendingPersonas] = useState<PersonaView[] | null>(null);

  const load = useCallback(async () => {
    try {
      const ctx = await api.get<SandboxContext>('/sandbox/context', { quiet401: true });
      const [who] = await Promise.all([api.get<Me>('/api/me', { quiet401: true }), api.refreshToken()]);
      setContext(ctx);
      setMe(who);
      const stored = localStorage.getItem(`mt.lang.${ctx.workspaceCode}`);
      setLanguageState(chooseLanguage(stored ?? ctx.language, ctx.languages, ctx.language));
      const savedDept = sessionStorage.getItem(`mt.dept.${ctx.workspaceCode}`);
      const dept = who.departments.find(d => d.departmentId === savedDept) ?? who.department ?? who.departments[0] ?? null;
      setDepartmentIdState(dept?.departmentId ?? null);
      setError(null);
      setStatus('ready');
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError({ title: String(e), code: 'client', status: -1 });
      setContext(null);
      setMe(null);
      if (err.status === 401 || err.status === 403) setStatus('anonymous');
      else if (err.isNetwork) setStatus('offline');
      else {
        setError(err);
        setStatus('error');
      }
    }
  }, []);

  useEffect(() => {
    api.onUnauthorized = () => {
      setContext(null);
      setMe(null);
      setStatus('anonymous');
    };
    void load();
    const online = () => {
      if (status === 'offline') void load();
    };
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  useEffect(() => {
    applyDocumentLanguage(language);
  }, [language]);

  useEffect(() => {
    applyBrand(context?.primaryColour);
    document.title = context ? `${context.displayName} · MediTwist sandbox` : 'MediTwist sandbox';
  }, [context]);

  const setLanguage = useCallback((lang: Language) => {
    setLanguageState(lang);
    if (!context) return;
    localStorage.setItem(`mt.lang.${context.workspaceCode}`, lang);
    // Saved at the User layer as locale.language (brief S5 step 6). Best effort.
    if (!isPlatform(me?.roles ?? [])) void api.put('/api/config', { key: 'locale.language', layer: 'User', value: lang }).catch(() => undefined);
  }, [context, me]);

  const setDepartmentId = useCallback((id: string) => {
    setDepartmentIdState(id);
    if (context) sessionStorage.setItem(`mt.dept.${context.workspaceCode}`, id);
  }, [context]);

  const choosePersona = useCallback(async (code: string) => {
    const result = await api.post<PersonaResult>('/sandbox/persona', { persona: code });
    api.setToken(result.antiforgeryToken);
    setPendingPersonas(null);
    await load();
  }, [load]);

  const leave = useCallback(async () => {
    try {
      await api.post('/sandbox/leave');
    } finally {
      api.setToken(null);
      setContext(null);
      setMe(null);
      setPendingPersonas(null);
      sessionStorage.removeItem('mt.tour');
      setStatus('anonymous');
    }
  }, []);

  const roles = useMemo(() => me?.roles ?? [], [me]);
  const value: Session = {
    status, error, context, me, roles, isPlatform: isPlatform(roles), language, setLanguage, departmentId, setDepartmentId,
    pendingPersonas, setPendingPersonas, choosePersona, leave, reload: load
  };
  const i18n = useMemo(() => ({ lang: language, t: (k: Parameters<typeof translate>[1], v?: Record<string, string | number>) => translate(language, k, v) }), [language]);

  return (
    <SessionContext.Provider value={value}>
      <I18nContext.Provider value={i18n}>{children}</I18nContext.Provider>
    </SessionContext.Provider>
  );
}
