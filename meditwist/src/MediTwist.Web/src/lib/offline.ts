// Offline department packs: verify the SHA-256 the server returned, then keep the pack in IndexedDB.

import type { CalculatorInfo, PathwayDefinition } from '../api/types';

export interface OfflinePathway {
  pathwayId: string;
  code: string;
  title: string;
  isLocalVariation: boolean;
  versionNo: number;
  definition: PathwayDefinition;
}

export interface OfflinePackContent {
  department: { departmentId: string; name: string; specialtyCode: string };
  createdUtc: string;
  onCallPhone: string;
  sections: string[];
  calculators: CalculatorInfo[];
  pathways: OfflinePathway[];
  notice: string;
}

export interface StoredPack {
  departmentId: string;
  workspaceCode: string;
  contentHash: string;
  createdUtc: string;
  storedUtc: string;
  content: OfflinePackContent;
}

export const STALE_DAYS = 7;

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

/** True when the exact content text hashes to the value the server returned. */
export async function verifyPack(contentJson: string, expectedHash: string): Promise<boolean> {
  return (await sha256Hex(contentJson)) === expectedHash.toLowerCase();
}

export function isStale(createdUtc: string, now: Date = new Date(), days = STALE_DAYS): boolean {
  const created = new Date(createdUtc.endsWith('Z') ? createdUtc : createdUtc + 'Z').getTime();
  return Number.isFinite(created) && now.getTime() - created > days * 24 * 60 * 60 * 1000;
}

const DB = 'meditwist-offline';
const STORE = 'packs';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'departmentId' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = run(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export const savePack = (pack: StoredPack) => tx('readwrite', s => s.put(pack)).then(() => undefined);
export const listPacks = () => tx<StoredPack[]>('readonly', s => s.getAll() as IDBRequest<StoredPack[]>);
export const getPack = (departmentId: string) => tx<StoredPack | undefined>('readonly', s => s.get(departmentId) as IDBRequest<StoredPack | undefined>);
export const deletePack = (departmentId: string) => tx('readwrite', s => s.delete(departmentId)).then(() => undefined);
