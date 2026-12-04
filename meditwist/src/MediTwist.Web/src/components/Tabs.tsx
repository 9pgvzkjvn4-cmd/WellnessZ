import { useRef, type ReactNode } from 'react';

export interface TabDef {
  id: string;
  label: ReactNode;
}

/** Accessible tabs: arrow keys move between tabs, Home and End jump to the ends. */
export function Tabs({ tabs, active, onChange, label, idPrefix, children, tour }: {
  tabs: TabDef[]; active: string; onChange: (id: string) => void; label: string; idPrefix: string; children: ReactNode; tour?: string;
}) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const move = (i: number) => {
    const next = tabs[(i + tabs.length) % tabs.length];
    onChange(next.id);
    refs.current[next.id]?.focus();
  };
  return (
    <div className="tabs" data-tour={tour}>
      <div role="tablist" aria-label={label} className="tablist">
        {tabs.map((t, i) => (
          <button
            key={t.id}
            ref={el => { refs.current[t.id] = el; }}
            type="button"
            role="tab"
            id={`${idPrefix}-tab-${t.id}`}
            aria-selected={t.id === active}
            aria-controls={`${idPrefix}-panel`}
            tabIndex={t.id === active ? 0 : -1}
            className="tab"
            onClick={() => onChange(t.id)}
            onKeyDown={e => {
              const rtl = document.documentElement.dir === 'rtl';
              if (e.key === (rtl ? 'ArrowLeft' : 'ArrowRight')) { e.preventDefault(); move(i + 1); }
              else if (e.key === (rtl ? 'ArrowRight' : 'ArrowLeft')) { e.preventDefault(); move(i - 1); }
              else if (e.key === 'Home') { e.preventDefault(); move(0); }
              else if (e.key === 'End') { e.preventDefault(); move(tabs.length - 1); }
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${idPrefix}-panel`} aria-labelledby={`${idPrefix}-tab-${active}`} className="tabpanel" tabIndex={0}>
        {children}
      </div>
    </div>
  );
}
