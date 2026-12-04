// Configuration: reads .env (if present) and environment variables. No dependencies.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadDotEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

loadDotEnv(path.join(ROOT, '.env'));

const env = (k, d) => (process.env[k] !== undefined && process.env[k] !== '' ? process.env[k] : d);
const bool = (k, d) => {
  const v = env(k, undefined);
  if (v === undefined) return d;
  return ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());
};

const dataDir = path.resolve(ROOT, env('DATA_DIR', './data'));
fs.mkdirSync(dataDir, { recursive: true });

// A stable secret for signing session cookies. Generated once per installation if not supplied.
function sessionSecret() {
  const fromEnv = env('SESSION_SECRET', '');
  if (fromEnv) return fromEnv;
  const f = path.join(dataDir, '.session-secret');
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8').trim();
  const s = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(f, s, { mode: 0o600 });
  return s;
}

export const config = {
  port: Number(env('PORT', 8080)),
  host: env('HOST', '0.0.0.0'),
  publicUrl: env('PUBLIC_URL', ''),
  baseDomain: env('BASE_DOMAIN', 'demo.localhost'),
  dataDir,
  dbFile: path.join(dataDir, env('DB_FILE', 'mediwish.db')),
  uploadsDir: path.join(dataDir, 'uploads'),
  sessionSecret: sessionSecret(),
  sessionDays: Number(env('SESSION_DAYS', 14)),
  secureCookies: bool('SECURE_COOKIES', false),
  platformPasscode: env('PLATFORM_PASSCODE', 'mediwish-presenter'),
  resetEnabled: bool('NIGHTLY_RESET', true),
  resetHour: Number(env('RESET_HOUR', 2)),
  expiredDataGraceDays: Number(env('EXPIRED_DATA_GRACE_DAYS', 30)),
  rateLimitPerMinute: Number(env('RATE_LIMIT_PER_MINUTE', 1200)),
  logRequests: bool('LOG_REQUESTS', false),
  // Content pipeline (optional; never used by learner requests). Claude credentials are read by the
  // Anthropic SDK itself: ANTHROPIC_API_KEY, or a profile from `ant auth login`.
  draftModel: env('CLAUDE_DRAFT_MODEL', 'claude-opus-5-5'),
  ncbiApiKey: env('NCBI_API_KEY', ''),
  pipelineOffline: bool('PIPELINE_OFFLINE', false),
};

export const TRADITIONS = [
  'modern', 'ayurveda', 'tcm', 'unani', 'siddha', 'sowa_rigpa',
  'kampo', 'homeopathy', 'western_herbal', 'naturopathy', 'yoga', 'indigenous',
];
export const BADGES = ['strong', 'moderate', 'limited', 'traditional_use', 'not_supported', 'safety_alert'];
export const BADGE_RANK = { strong: 1, moderate: 2, limited: 3, traditional_use: 4, not_supported: 5, safety_alert: 0 };
export const TIERS = ['A', 'B', 'C', 'D'];
export const LANGUAGES = ['en', 'hi'];
export const PERSONAS = {
  curious: { display_name: 'Curious learner', depth: 'curious', role: 'learner' },
  student: { display_name: 'Student', depth: 'student', role: 'learner' },
  practitioner: { display_name: 'Practitioner', depth: 'practitioner', role: 'learner' },
  researcher: { display_name: 'Researcher', depth: 'researcher', role: 'learner' },
};
export const STAFF_PERSONAS = {
  platform_admin: { display_name: 'Platform admin (demo persona)', platform_role: 'platform_admin' },
  editor: { display_name: 'Content editor (demo persona)', platform_role: 'editor' },
  evidence_reviewer: { display_name: 'Evidence reviewer (demo persona)', platform_role: 'evidence_reviewer' },
  tradition_expert: { display_name: 'Tradition expert (demo persona)', platform_role: 'tradition_expert' },
  safety: { display_name: 'Safety reviewer (demo persona)', platform_role: 'safety' },
  language_reviewer: { display_name: 'Hindi language reviewer (demo persona)', platform_role: 'language_reviewer' },
};
