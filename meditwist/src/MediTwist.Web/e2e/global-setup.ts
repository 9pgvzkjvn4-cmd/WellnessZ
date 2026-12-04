import { request, type FullConfig } from '@playwright/test';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { takeEnterSlot } from './support/budget';
import { accessCode } from './support/codes';
import { SESSIONS, statePath, type Workspace } from './support/workspaces';

const MAX_AGE_MS = 6 * 60 * 60 * 1000; // sessions last 8 hours on the server

/**
 * Enters each workspace once through the API and saves the session (cookies only) to e2e/.auth,
 * which is git-ignored. A saved session that still works is reused, so repeated runs do not spend
 * the entry rate limit.
 */
export default async function globalSetup(config: FullConfig): Promise<void> {
  const baseURL = config.projects[0].use.baseURL as string;
  for (const [ws, persona] of Object.entries(SESSIONS) as [Workspace, string][]) {
    const path = statePath(ws);
    if (existsSync(path) && Date.now() - statSync(path).mtimeMs < MAX_AGE_MS) {
      const ctx = await request.newContext({ baseURL, ignoreHTTPSErrors: true, storageState: path });
      const res = await ctx.get('/sandbox/context');
      await ctx.dispose();
      if (res.ok()) {
        console.log(`[setup] ${ws}: reusing the saved session`);
        continue;
      }
    }
    await enter(baseURL, ws, persona, path);
  }
}

async function enter(baseURL: string, ws: Workspace, persona: string, path: string): Promise<void> {
  const ctx = await request.newContext({ baseURL, ignoreHTTPSErrors: true });
  try {
    for (let attempt = 1; ; attempt++) {
      await takeEnterSlot();
      const res = await ctx.post('/sandbox/enter', { data: { code: accessCode(ws), noticeAccepted: true } });
      if (res.status() === 429 && attempt < 3) {
        console.log(`[setup] ${ws}: rate limited, waiting a minute`);
        await new Promise(r => setTimeout(r, 61_000));
        continue;
      }
      if (!res.ok()) throw new Error(`[setup] entering ${ws} failed with HTTP ${res.status()}`);
      break;
    }
    const af = (await (await ctx.get('/api/antiforgery')).json()) as { token: string; headerName: string };
    const chosen = await ctx.post('/sandbox/persona', { data: { persona }, headers: { [af.headerName]: af.token } });
    if (!chosen.ok()) throw new Error(`[setup] choosing ${persona} in ${ws} failed with HTTP ${chosen.status()}`);
    mkdirSync(dirname(path), { recursive: true });
    await ctx.storageState({ path });
    console.log(`[setup] ${ws}: entered as ${persona}`);
  } finally {
    await ctx.dispose();
  }
}
