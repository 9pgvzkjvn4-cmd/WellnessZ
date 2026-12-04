import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/**
 * POST /sandbox/enter is rate-limited to 5 a minute per address (a 6th attempt gets 429). Every
 * entry made by the tests goes through this budget, shared across runs through a small file, so the
 * suite never makes more than MAX entries in any WINDOW.
 */
const LOG = resolve(here, '../.auth/enter-log.json');
const MAX = 4;
const WINDOW_MS = 62_000;

function read(): number[] {
  try {
    return existsSync(LOG) ? (JSON.parse(readFileSync(LOG, 'utf8')) as number[]) : [];
  } catch {
    return [];
  }
}

export async function takeEnterSlot(): Promise<void> {
  for (;;) {
    const now = Date.now();
    const recent = read().filter(t => now - t < WINDOW_MS);
    if (recent.length < MAX) {
      mkdirSync(dirname(LOG), { recursive: true });
      writeFileSync(LOG, JSON.stringify([...recent, now]));
      return;
    }
    const wait = WINDOW_MS - (now - Math.min(...recent)) + 250;
    console.log(`[enter budget] waiting ${Math.ceil(wait / 1000)} s before the next entry (rate limit 5 a minute)`);
    await new Promise(r => setTimeout(r, wait));
  }
}
