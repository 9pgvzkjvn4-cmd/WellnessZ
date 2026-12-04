import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/**
 * Access codes are secrets. They are read at run time from an environment variable or from the
 * sandbox's code files, never written into a test, a log or a report.
 *   MT_E2E_CODE_<WORKSPACE> (for example MT_E2E_CODE_REHEARSAL), MT_E2E_CODE (harbourview),
 *   MT_E2E_ADMIN_CODE (the vendor console), otherwise <repo>/sandbox/.codes/<workspace>.txt
 *   (MT_E2E_CODES_DIR overrides the folder).
 */
export function accessCode(workspace: string): string {
  const fromEnv =
    process.env[`MT_E2E_CODE_${workspace.toUpperCase()}`] ??
    (workspace === 'platform' ? process.env.MT_E2E_ADMIN_CODE : undefined) ??
    (workspace === 'harbourview' ? process.env.MT_E2E_CODE : undefined);
  if (fromEnv) return fromEnv.trim();
  const dir = process.env.MT_E2E_CODES_DIR ?? resolve(here, '../../../../sandbox/.codes');
  const file = resolve(dir, `${workspace}.txt`);
  if (!existsSync(file)) throw new Error(`No access code for workspace "${workspace}": set MT_E2E_CODE_${workspace.toUpperCase()} or provide ${workspace}.txt in the codes folder.`);
  return readFileSync(file, 'utf8').trim();
}
