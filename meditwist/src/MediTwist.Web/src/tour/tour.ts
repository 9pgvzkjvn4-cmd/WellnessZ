// Guided tours: one JSON script per persona in this folder. Each step names its screen (route) and
// the element to highlight (a data-tour attribute value). Progress is kept for the session.

export interface TourStep {
  id: string;
  scene: number;
  title: string;
  text: string;
  route: string;
  target?: string | null;
}

export interface Tour {
  persona: string;
  title: string;
  steps: TourStep[];
}

const modules = import.meta.glob<{ default: Tour }>('./*.json', { eager: true });

export const TOURS: Record<string, Tour> = Object.fromEntries(
  Object.values(modules).map(m => [m.default.persona, m.default])
);

/** Approver 1, 2 and 3 share one tour. */
export function tourKey(personaCode: string | null | undefined): string | null {
  if (!personaCode) return null;
  return /^approver\d*$/.test(personaCode) ? 'approver' : personaCode;
}

export function tourFor(personaCode: string | null | undefined): Tour | null {
  const key = tourKey(personaCode);
  return key ? TOURS[key] ?? null : null;
}

/** Route patterns the app knows; used to check that every tour step leads somewhere. */
export const KNOWN_ROUTES = [
  '/', '/search', '/cards/:id', '/pathways', '/pathways/:id', '/builder', '/builder/:id', '/approvals', '/approvals/:id', '/updates',
  '/tools', '/setup', '/config', '/insights', '/audit', '/platform', '/demo', '/patient', '/patient/:id', '/offline'
];

export function matchesRoute(path: string, pattern: string): boolean {
  const a = path.split('?')[0].split('/').filter(Boolean);
  const b = pattern.split('/').filter(Boolean);
  return a.length === b.length && b.every((seg, i) => seg.startsWith(':') || seg === a[i]);
}

/** Problems with a tour script: missing fields, duplicate ids, unknown routes. Empty when valid. */
export function validateTour(tour: Tour): string[] {
  const problems: string[] = [];
  if (!tour.persona) problems.push('persona is missing');
  if (!tour.steps?.length) problems.push('no steps');
  const ids = new Set<string>();
  for (const s of tour.steps ?? []) {
    if (!s.id || !s.title || !s.text) problems.push(`step ${s.id ?? '?'} lacks id, title or text`);
    if (ids.has(s.id)) problems.push(`duplicate step id ${s.id}`);
    ids.add(s.id);
    if (s.id.length > 64) problems.push(`step id ${s.id} is longer than 64 characters`);
    if (!(s.scene >= 1 && s.scene <= 7)) problems.push(`step ${s.id} has scene ${s.scene}`);
    if (!KNOWN_ROUTES.some(r => matchesRoute(s.route, r))) problems.push(`step ${s.id} has unknown route ${s.route}`);
  }
  return problems;
}

const STORAGE = 'mt.tour';

export interface TourProgress {
  key: string;
  index: number;
  open: boolean;
}

export function loadProgress(storage: Pick<Storage, 'getItem'> = sessionStorage): TourProgress | null {
  try {
    const v = JSON.parse(storage.getItem(STORAGE) ?? 'null') as TourProgress | null;
    return v && typeof v.index === 'number' && typeof v.key === 'string' ? v : null;
  } catch {
    return null;
  }
}

export function saveProgress(p: TourProgress | null, storage: Pick<Storage, 'setItem' | 'removeItem'> = sessionStorage): void {
  if (p) storage.setItem(STORAGE, JSON.stringify(p));
  else storage.removeItem(STORAGE);
}
