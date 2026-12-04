import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { KNOWN_ROUTES, loadProgress, matchesRoute, saveProgress, TOURS, tourFor, tourKey, validateTour, type Tour } from './tour';

const PERSONAS = ['superadmin', 'lead', 'approver', 'doctor', 'nurse', 'pharmacist', 'patient'];
const srcDir = resolve(__dirname, '..');

/** Every data-tour value written in the source code. */
function tourTargetsInSource(): Set<string> {
  const found = new Set<string>();
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = resolve(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx$/.test(e.name)) for (const m of readFileSync(p, 'utf8').matchAll(/(?:data-tour|tour)="([a-z0-9-]+)"/g)) found.add(m[1]);
    }
  };
  walk(srcDir);
  return found;
}

describe('tour scripts', () => {
  it('there is one tour per persona', () => {
    expect(Object.keys(TOURS).sort()).toEqual([...PERSONAS].sort());
  });

  it.each(PERSONAS)('the %s tour is valid', persona => {
    expect(validateTour(TOURS[persona])).toEqual([]);
  });

  it('every highlighted element exists in the screens', () => {
    const targets = tourTargetsInSource();
    for (const tour of Object.values(TOURS))
      for (const step of tour.steps) if (step.target) expect(targets, `${tour.persona}/${step.id}`).toContain(step.target);
  });

  it('step ids are unique across tours (feedback is stored per step id)', () => {
    const ids = Object.values(TOURS).flatMap(t => t.steps.map(s => s.id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('the superadmin tour follows the scenes in order', () => {
    const scenes = TOURS.superadmin.steps.map(s => s.scene);
    expect(scenes).toEqual([...scenes].sort((a, b) => a - b));
  });

  it('validation reports broken scripts', () => {
    const bad: Tour = { persona: 'x', title: 't', steps: [
      { id: 'a', scene: 9, title: 'A', text: 'a', route: '/nowhere' },
      { id: 'a', scene: 1, title: '', text: 'b', route: '/' }
    ] };
    const problems = validateTour(bad);
    expect(problems.some(p => p.includes('unknown route'))).toBe(true);
    expect(problems.some(p => p.includes('duplicate'))).toBe(true);
    expect(problems.some(p => p.includes('scene 9'))).toBe(true);
    expect(problems.some(p => p.includes('lacks'))).toBe(true);
  });
});

describe('tour lookup and progress', () => {
  it('approver 1, 2 and 3 share the approver tour', () => {
    expect(tourKey('approver1')).toBe('approver');
    expect(tourKey('approver3')).toBe('approver');
    expect(tourFor('approver2')?.persona).toBe('approver');
    expect(tourFor('platform')).toBeNull();
    expect(tourFor(null)).toBeNull();
  });

  it('matches routes with parameters and ignores query strings', () => {
    expect(matchesRoute('/pathways/abc', '/pathways/:id')).toBe(true);
    expect(matchesRoute('/config?key=voice.speed', '/config')).toBe(true);
    expect(matchesRoute('/pathways', '/pathways/:id')).toBe(false);
    expect(KNOWN_ROUTES).toContain('/demo');
  });

  it('remembers progress for the session', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
    saveProgress({ key: 'lead', index: 3, open: true }, storage);
    expect(loadProgress(storage)).toEqual({ key: 'lead', index: 3, open: true });
    saveProgress(null, storage);
    expect(loadProgress(storage)).toBeNull();
    store.set('mt.tour', '{not json');
    expect(loadProgress(storage)).toBeNull();
  });
});
