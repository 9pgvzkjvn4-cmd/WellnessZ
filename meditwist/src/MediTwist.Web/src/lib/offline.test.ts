import { describe, expect, it } from 'vitest';
import { isStale, sha256Hex, STALE_DAYS, verifyPack } from './offline';

describe('offline packs', () => {
  it('hashes text with SHA-256 as lower-case hex', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('verifies the exact content against the server hash, case-insensitively', async () => {
    const hash = await sha256Hex('{"a":1}');
    expect(await verifyPack('{"a":1}', hash.toUpperCase())).toBe(true);
    expect(await verifyPack('{"a":2}', hash)).toBe(false);
  });

  it('marks a pack stale after seven days', () => {
    const now = new Date('2026-12-10T12:00:00Z');
    expect(STALE_DAYS).toBe(7);
    expect(isStale('2026-12-04T12:00:00', now)).toBe(false);
    expect(isStale('2026-12-03T11:59:00Z', now)).toBe(true);
    expect(isStale('not a date', now)).toBe(false);
  });
});
