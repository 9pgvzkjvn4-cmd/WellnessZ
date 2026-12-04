import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/** The workspace sessions the specs use, and the persona each saved session starts as. */
export const SESSIONS = {
  harbourview: 'doctor',
  desertrose: 'doctor',
  lakeshore: 'superadmin',
  rehearsal: 'lead',
  platform: 'platform'
} as const;

export type Workspace = keyof typeof SESSIONS;

export const statePath = (ws: Workspace) => resolve(here, `../.auth/${ws}.json`);
