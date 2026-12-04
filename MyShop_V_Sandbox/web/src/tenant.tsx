import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, t$ } from './api';
import { LangContext, RTL, type Lang } from './i18n';

export type Me = {
  tenant: { tenantId: number; code: string; name: string; market: string; currency: string; languages: string; status: string } | null;
  userId: number | null; persona: string; roles: string[]; amr: string[]; partnerId: number | null;
  canSwitch: boolean; presenter: boolean; stepUpAt: string | null;
};
export type StoreConfig = {
  tenant: string; displayName: string; market: { country: string; currency: string; languages: string[]; defaultLanguage: string };
  brand: { primaryColour: string; logoPath: string | null; tagline: string | null }; payments: string[];
  delivery: { home: boolean; clickCollect: boolean; lockers: boolean; homeFee: number; freeAbove: number };
  modules: Record<string, boolean>; loyaltyName: string; pointValue: number; attribution: string; searchMode: string; forecaster: string; recommender: string;
};

type Ctx = { code: string; base: string; cfg: StoreConfig; me: Me; reloadMe: () => Promise<void>; has: (...roles: string[]) => boolean };
const TenantCtx = createContext<Ctx | null>(null);
export const useTenant = () => useContext(TenantCtx)!;

export function TenantProvider({ code, children }: { code: string; children: ReactNode }) {
  const [cfg, setCfg] = useState<StoreConfig>();
  const [me, setMe] = useState<Me>();
  const [error, setError] = useState<string>();
  const [lang, setLangState] = useState<Lang>('en');
  const base = t$(code);

  const reloadMe = useCallback(async () => { setMe(await api<Me>(`${base}/me`)); }, [base]);
  useEffect(() => {
    Promise.all([api<StoreConfig>(`${base}/config`), api<Me>(`${base}/me`)])
      .then(([c, m]) => {
        setCfg(c); setMe(m);
        const saved = localStorage.getItem(`ms_lang_${code}`) as Lang | null;
        setLangState(saved ?? (c.market.defaultLanguage as Lang) ?? 'en');
      })
      .catch((e: Error) => setError(e.message));
  }, [base, code]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = RTL.includes(lang) ? 'rtl' : 'ltr';
  }, [lang]);
  useEffect(() => {
    if (cfg) { document.documentElement.style.setProperty('--brand', cfg.brand.primaryColour); document.title = `${cfg.displayName} · Sandbox`; }
  }, [cfg]);

  if (error) return <div className="page"><div className="notice error">{error}</div><p><a href="/">Home</a></p></div>;
  if (!cfg || !me) return <div className="page muted">Loading…</div>;
  const setLang = (l: Lang) => { localStorage.setItem(`ms_lang_${code}`, l); setLangState(l); };
  const has = (...roles: string[]) => roles.some(r => me.roles.includes(r));
  return (
    <LangContext.Provider value={{ lang, setLang }}>
      <TenantCtx.Provider value={{ code, base, cfg, me, reloadMe, has }}>{children}</TenantCtx.Provider>
    </LangContext.Provider>
  );
}
